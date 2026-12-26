/// <reference types="node" />
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  applyOosReveal,
  createExperimentRecord,
  rankLabExperiments,
  summarizeExperiment,
  type LabExperimentRecord,
} from "../../src/lib/lab/experiments.ts";
import type { LabExecution, LabRun } from "../../src/lib/lab/engine/types.ts";
import { makeDemoBars } from "../../src/lib/lab/demoBars.ts";
import { createLabService } from "../../src/lib/lab/serviceCore.ts";
import { createLabToolHandlers } from "../../src/lib/lab/tools.ts";

function fakeRun(inputHash: string, returnPct: number, maxDrawdownPct = 10): LabRun {
  return {
    schemaVersion: 1,
    engineVersion: "0.1.0",
    inputHash,
    flags: [],
    warnings: [],
    events: [],
    fills: [],
    trades: [],
    equity: [10000],
    drawdownPct: [0],
    metrics: {
      status: "ok",
      bars: 100,
      initialCapital: 10000,
      finalEquity: 10000 * (1 + returnPct / 100),
      netPnl: 10000 * (returnPct / 100),
      returnPct,
      grossProfit: 0,
      grossLoss: 0,
      profitFactor: returnPct > 0 ? 1.5 : 0.8,
      trades: 12,
      wins: 6,
      losses: 6,
      breakeven: 0,
      winRatePct: 50,
      avgWin: 1,
      avgLoss: -1,
      expectancy: 0,
      expectancyR: 0.1,
      maxDrawdownPct,
      maxDrawdownAbs: 0,
      maxDrawdownStartBar: null,
      maxDrawdownEndBar: null,
      maxDrawdownStartTime: null,
      maxDrawdownEndTime: null,
      avgDurationBars: null,
      avgDurationHours: null,
      exposurePct: 0,
      feesPaid: 0,
      spreadCost: 0,
      slippageCost: 0,
      buyHoldGrossPct: 0,
      buyHoldNetPct: 0,
      sharpe: 0.5,
      tradesSizedDown: 0,
    },
  } as LabRun;
}

function record(
  id: string,
  returnPct: number,
  options: { datasetId?: string; templateId?: string; maxDrawdownPct?: number } = {},
): LabExperimentRecord {
  const run = fakeRun(id, returnPct, options.maxDrawdownPct ?? 10);
  return createExperimentRecord({
    run,
    strategy: {
      id: options.templateId ?? "custom",
      name: "Prueba",
      version: "0.1.0",
      source: "//@lang=wrun-ts\nfunction onBar() {}",
      custom: !options.templateId,
    },
    templateId: options.templateId ?? null,
    params: { rapida: 20 },
    dataset: {
      schemaVersion: 1,
      id: options.datasetId ?? "demo-BTCUSDT-1h",
      exchange: "demo",
      symbol: "BTCUSDT",
      interval: "1h",
      kind: "spot",
      from: 1,
      to: 100,
      bars: 100,
      first: 1,
      last: 100,
      sha256: "demo",
      source: "demo",
      fetchedAt: "2025-01-01T00:00:00Z",
      quality: {
        gaps: 0,
        duplicates: 0,
        dropped: 0,
        gapsPolicy: "reject",
        closedOnly: true,
      },
    },
    split: 70,
    execution: {
      initialCapital: 10000,
      commissionBps: 5,
      halfSpreadBps: 1,
      slippageBps: 2,
      sizing: { type: "risk", riskPct: 1 },
      safetyStop: { mode: "pct", value: 4 },
      maxDrawdownPercent: 20,
      fillTiming: "next_open",
      allowedSide: "long",
    },
    origin: "ui",
    sweep: null,
    previous: null,
    now: "2026-12-23T10:00:00.000Z",
  });
}

test("createExperimentRecord identifica por inputHash y conserva el OOS al repetir", () => {
  const first = record("a".repeat(64), 5);
  assert.equal(first.id, "a".repeat(64));
  assert.equal(first.oos.revealedAt, null);
  const revealed = applyOosReveal(
    first,
    fakeRun("b".repeat(64), 2),
    "2026-12-23T11:00:00.000Z",
  );
  assert.equal(revealed.oos.revealedAt, "2026-12-23T11:00:00.000Z");
  assert.equal(revealed.oos.metrics?.returnPct, 2);

  const rerun = createExperimentRecord({
    run: fakeRun("a".repeat(64), 6),
    strategy: {
      id: first.strategy.id,
      name: first.strategy.name,
      version: first.strategy.version,
      source: first.strategy.source,
      custom: first.strategy.custom,
    },
    templateId: first.templateId,
    params: first.params,
    dataset: first.dataset,
    split: first.split,
    execution: first.execution,
    origin: "sweep",
    sweep: { groupId: "g1", varied: ["rapida"] },
    previous: revealed,
    now: "2026-12-23T12:00:00.000Z",
  });
  assert.equal(rerun.createdAt, "2026-12-23T10:00:00.000Z");
  assert.equal(rerun.updatedAt, "2026-12-23T12:00:00.000Z");
  assert.equal(rerun.oos.revealedAt, "2026-12-23T11:00:00.000Z");
  assert.equal(rerun.is.metrics.returnPct, 6);
  assert.equal(rerun.sweep?.groupId, "g1");
});

test("rankLabExperiments ordena por métrica, desempata y filtra", () => {
  const low = record("1".repeat(64), 2, { maxDrawdownPct: 5, templateId: "t1" });
  const high = record("2".repeat(64), 12, { maxDrawdownPct: 15, templateId: "t1" });
  const mid = record("3".repeat(64), 7, {
    maxDrawdownPct: 9,
    templateId: "t2",
    datasetId: "otro",
  });

  const byReturn = rankLabExperiments([low, high, mid]);
  assert.deepEqual(
    byReturn.map((item) => item.id),
    [high.id, mid.id, low.id],
  );

  const byDrawdown = rankLabExperiments([low, high, mid], { metric: "maxDrawdownPct" });
  assert.deepEqual(
    byDrawdown.map((item) => item.id),
    [low.id, mid.id, high.id],
  );

  assert.deepEqual(
    rankLabExperiments([low, high, mid], { templateId: "t1" }).map((item) => item.id),
    [high.id, low.id],
  );
  assert.deepEqual(
    rankLabExperiments([low, high, mid], { datasetId: "otro" }).map((item) => item.id),
    [mid.id],
  );
});

test("summarizeExperiment oculta el OOS hasta que se revela", () => {
  const first = record("c".repeat(64), 3);
  const hidden = summarizeExperiment(first);
  assert.equal(hidden.oos.revealed, false);
  assert.equal("metrics" in hidden.oos, false);

  const revealed = applyOosReveal(first, fakeRun("d".repeat(64), 4));
  const shown = summarizeExperiment(revealed);
  assert.equal(shown.oos.revealed, true);
  assert.equal(shown.oos.metrics?.returnPct, 4);
});

test("createLabService: valida integridad de dataset, bloqueo concurrente OOS, compatibilidad kind, barrido y progreso", async () => {
  const demo = makeDemoBars();
  const forexMeta = {
    ...demo.meta,
    id: "candlreplay-USDJPY-5m",
    exchange: "candlreplay",
    symbol: "USDJPY",
    interval: "5m",
    kind: "forex" as const,
  };
  const records = new Map<string, LabExperimentRecord>();
  let currentBars = demo.bars;
  let runCounter = 0;
  let slowRevealGate: (() => void) | null = null;

  const service = createLabService({
    async runInput(input, onProgress) {
      onProgress?.(0);
      if (slowRevealGate && input.tradeFromBar > 0) {
        await new Promise<void>((resolve) => {
          const release = slowRevealGate!;
          slowRevealGate = null;
          release();
          setTimeout(resolve, 20);
        });
      }
      onProgress?.(100);
      runCounter += 1;
      const hash = input.tradeFromBar > 0 ? "b".repeat(64) : "a".repeat(64);
      const run = fakeRun(hash, 3);
      run.trades = [
        {
          entryBar: 1,
          exitBar: 2,
          entryTime: 1,
          exitTime: 2,
          side: "long",
          qty: 1,
          entryPrice: 100,
          exitPrice: 101,
          stopPrice: 99,
          riskAmount: 1,
          pnl: 1,
          pnlR: 1,
          fees: 0.1,
          exitReason: "signal",
          sizedDown: false,
        },
        {
          entryBar: 3,
          exitBar: 4,
          entryTime: 3,
          exitTime: 4,
          side: "long",
          qty: 1,
          entryPrice: 101,
          exitPrice: 103,
          stopPrice: 99,
          riskAmount: 1,
          pnl: 2,
          pnlR: 2,
          fees: 0.1,
          exitReason: "signal",
          sizedDown: false,
        },
      ];
      return run;
    },
    async getRecord(id) {
      return records.get(id) ?? null;
    },
    async saveRecord(rec) {
      records.set(rec.id, rec);
    },
    async listDatasets() {
      return [demo.meta, forexMeta];
    },
    async readBars(meta) {
      if (meta.id === forexMeta.id) {
        return { ...currentBars, meta: forexMeta };
      }
      return currentBars;
    },
  });

  // 1. cruce-emas-2atr rechaza rapida >= lenta
  await assert.rejects(
    () => service.runExperiment({ templateId: "cruce-emas-2atr", params: { rapida: 50, lenta: 20 } }),
    /EMA rápida debe ser menor/,
  );

  // 2. Compatibilidad de dataset kind para estrategias custom (source)
  await assert.rejects(
    () =>
      service.runExperiment({
        source: "//@lang=wrun-ts\nfunction onBar(): void {}",
        datasetId: forexMeta.id,
      }),
    /no es compatible con el dataset forex/,
  );
  const forexExec: LabExecution = {
    initialCapital: 100,
    commissionBps: 0,
    halfSpreadBps: 0,
    slippageBps: 0,
    pipSize: 0.01,
    halfSpreadPips: 1,
    slippagePips: 0,
    leverage: 100,
    forex: {
      quoteCurrency: "JPY",
      contractSize: 100_000,
      minLot: 0.01,
      lotStep: 0.01,
      maxLot: 1,
      maxMarginPercent: 30,
    },
    sizing: { type: "risk", riskPct: 1 },
    safetyStop: { mode: "price", value: 0.15 },
    maxDrawdownPercent: 20,
    fillTiming: "next_open",
    allowedSide: "short",
  };
  await assert.rejects(
    () =>
      service.runExperiment({
        source: "//@lang=wrun-ts\nfunction onBar(): void {}",
        execution: forexExec,
        datasetId: demo.meta.id,
      }),
    /necesita un dataset forex/,
  );

  // 3. Barrido rechaza axesText vacío y genera groupId únicos
  await assert.rejects(
    () =>
      service.runExperimentSweep({
        templateId: "cruce-emas-2atr",
        baseParams: { rapida: 20, lenta: 50 },
        axesText: {},
      }),
    /al menos un parámetro/,
  );
  const s1 = await service.runExperimentSweep({
    templateId: "cruce-emas-2atr",
    baseParams: { rapida: 20, lenta: 50 },
    axesText: { rapida: "10" },
  });
  const s2 = await service.runExperimentSweep({
    templateId: "cruce-emas-2atr",
    baseParams: { rapida: 20, lenta: 50 },
    axesText: { rapida: "10" },
  });
  assert.notEqual(s1.groupId, s2.groupId);

  // 4. Bloqueo concurrente en revealExperimentOos + no resucitar registros borrados
  const res = await service.runExperiment({ templateId: "cruce-emas-2atr" });
  const deletedRec = { ...res.record, id: "f".repeat(64) };
  await assert.rejects(() => service.revealExperimentOos(deletedRec), /ya no existe en el registro/);

  let gateReached!: () => void;
  const gatePromise = new Promise<void>((resolve) => {
    gateReached = resolve;
  });
  slowRevealGate = gateReached;
  const p1 = service.revealExperimentOos(res.record);
  await gatePromise;
  await assert.rejects(() => service.revealExperimentOos(res.record), /ya se está revelando/);
  const revealed = await p1;
  assert.ok(revealed.record.oos.revealedAt);

  // 5. loadExperimentForReplay emite progreso 0-50 (IS) y 50-100 (OOS), y exige oos.inputHash estricto
  const progressEvents: number[] = [];
  await service.loadExperimentForReplay(revealed.record, (pct) => progressEvents.push(pct));
  assert.deepEqual(progressEvents, [0, 50, 50, 100]);

  const missingOosHash: LabExperimentRecord = {
    ...revealed.record,
    oos: { ...revealed.record.oos, inputHash: null },
  };
  await assert.rejects(() => service.loadExperimentForReplay(missingOosHash), /no es reproducible/);

  // 6. Integridad de sha256 del dataset en revealExperimentOos y loadExperimentForReplay
  currentBars = { ...demo.bars, meta: { ...demo.meta, sha256: "mutated" } };
  await assert.rejects(() => service.loadExperimentForReplay(revealed.record), /dataset cambió/);

  // 7. Tools: kind en datasets, últimos trades, next tras OOS revelado, prefijo >= 8
  currentBars = demo.bars;
  const tools = createLabToolHandlers({
    service,
    listDatasets: async () => [demo.meta, forexMeta],
    listExperiments: async () => [...records.values()],
    getExperiment: async (id) => records.get(id) ?? null,
  });
  const tplOut = (await tools.templates()) as { datasets: Array<{ id: string; kind: string }> };
  assert.equal(tplOut.datasets[0].kind, "spot");
  assert.equal(tplOut.datasets[1].kind, "forex");

  const runOut = (await tools.run({ templateId: "cruce-emas-2atr", tradeLimit: 1 })) as {
    trades: Array<{ entryBar: number }>;
    next: string;
  };
  assert.equal(runOut.trades.length, 1);
  assert.equal(runOut.trades[0].entryBar, 3, "devuelve las últimas operaciones");
  assert.match(runOut.next, /ya se reveló/, "next no contradice un OOS ya revelado");

  await assert.rejects(
    () => tools.revealOos({ experimentId: "aaaa" }),
    /prefijo.*demasiado corto/,
  );
  assert.ok(runCounter > 0);
});
