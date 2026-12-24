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
import type { LabRun } from "../../src/lib/lab/engine/types.ts";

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
