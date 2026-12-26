/// <reference types="node" />
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  LAB_TEMPLATES,
  getLabTemplate,
  validateTemplateParamCoherence,
  type LabTemplate,
} from "../../src/lib/lab/templates.ts";
import {
  makeExecution,
  resolveExecutionOverrides,
  strategyFromTemplate,
  templateDatasetError,
} from "../../src/lib/lab/harness.ts";
import { describeStrategy, runLab } from "../../src/lib/lab/engine/index.ts";
import type { LabBars, LabExecution, LabRunInput } from "../../src/lib/lab/engine/types.ts";
import type { LabDatasetMeta } from "../../src/lib/lab/history.ts";

const SLOW = { timeout: 120_000 };

function sha256Hex(text: string): string {
  return createHash("sha256").update(Buffer.from(text, "utf8")).digest("hex");
}

function strategyDir(template: LabTemplate): string {
  return join(process.cwd(), "lab", "strategies", template.id);
}

/* ---------------------- Datos sintéticos ---------------------- */

const HOUR = 3600;
const BASE_TIME = 1_700_000_000;

/**
 * 300 velas horarias deterministas: tendencia con retrocesos marcados y una
 * oscilación suave para que crucen las EMAs, el RSI salga de sobreventa y el
 * cierre rompa máximos/mínimos previos. OHLC coherente, sin huecos.
 */
function syntheticBars(count = 300): LabBars {
  const anchors: Array<[number, number]> = [
    [0, 100],
    [60, 132],
    [90, 108],
    [150, 175],
    [182, 134],
    [242, 212],
    [270, 170],
    [count - 1, 228],
  ];
  const t: number[] = [];
  const o: number[] = [];
  const h: number[] = [];
  const l: number[] = [];
  const c: number[] = [];
  const v: number[] = [];
  let previousClose = 100;
  for (let i = 0; i < count; i += 1) {
    let segment = 0;
    while (segment < anchors.length - 2 && i > anchors[segment + 1][0]) segment += 1;
    const [i0, p0] = anchors[segment];
    const [i1, p1] = anchors[segment + 1];
    const ratio = i1 === i0 ? 0 : (i - i0) / (i1 - i0);
    const base = p0 + (p1 - p0) * ratio;
    const wiggle = 0.009 * Math.sin(i * 0.8) + 0.005 * Math.cos(i * 1.9);
    const close = base * (1 + wiggle);
    const open = i === 0 ? close * 0.999 : previousClose;
    const wick = Math.max(0.05, close * 0.006 + 0.04 * Math.abs(Math.sin(i * 1.3)));
    const high = Math.max(open, close) + wick;
    const low = Math.min(open, close) - wick;
    t.push(BASE_TIME + i * HOUR);
    o.push(open);
    h.push(high);
    l.push(low);
    c.push(close);
    v.push(1000 + 200 * Math.abs(Math.sin(i * 0.37)));
    previousClose = close;
  }
  return { t, o, h, l, c, v };
}

function executionFor(template: LabTemplate): LabExecution {
  return makeExecution(template);
}

/* ---------------------- 1. Coherencia de archivos ---------------------- */

test("las plantillas coinciden con lab/strategies: fuente, params y sha256", () => {
  assert.equal(LAB_TEMPLATES.length, 5);
  assert.equal(getLabTemplate("cruce-emas-2atr")?.family, "cruce-emas");
  assert.equal(getLabTemplate("rsi-reversion")?.family, "reversion");
  assert.equal(getLabTemplate("donchian-ruptura")?.family, "ruptura");
  assert.equal(getLabTemplate("tokyo-fix-gotobi")?.family, "tokio-fix");
  assert.equal(getLabTemplate("tokyo-fix-control")?.family, "tokio-fix");
  assert.equal(getLabTemplate("no-existe"), undefined);

  const ids = new Set<string>();
  for (const template of LAB_TEMPLATES) {
    assert.ok(!ids.has(template.id), `id duplicado: ${template.id}`);
    ids.add(template.id);
    assert.equal(getLabTemplate(template.id), template);

    const dir = strategyDir(template);
    const wrun = readFileSync(join(dir, "strategy.wrun.ts"), "utf8");
    assert.equal(wrun, template.source, `${template.id}: strategy.wrun.ts debe ser el texto exacto de source`);
    assert.ok(wrun.startsWith("//@lang=wrun-ts"), `${template.id}: falta el marcador //@lang=wrun-ts`);
    assert.ok(!/\bstrategy\s*\(/.test(wrun), `${template.id}: no debe declarar strategy(...)`);
    if (template.family === "tokio-fix") {
      assert.ok(/\bstrategy\.short\b/.test(wrun), `${template.id}: debe usar strategy.short`);
      assert.ok(!/\bstrategy\.long\b/.test(wrun), `${template.id}: no debe abrir largos`);
    } else {
      assert.ok(!/\bstrategy\.short\b/.test(wrun), `${template.id}: solo largo, sin strategy.short`);
    }

    const described = describeStrategy(template.source);
    assert.equal(described.hasStrategy, false, `${template.id}: el motor impone la ejecución`);
    assert.deepEqual(
      described.params.map((param) => param.name),
      template.params.map((param) => param.name),
      `${template.id}: nombres de parámetros`,
    );
    template.params.forEach((param, index) => {
      const declared = described.params[index];
      assert.equal(declared.default, param.value, `${template.id}/${param.name}: valor por defecto`);
      assert.equal(declared.min, param.min, `${template.id}/${param.name}: min`);
      assert.equal(declared.max, param.max, `${template.id}/${param.name}: max`);
      assert.ok(param.value >= param.min && param.value <= param.max, `${template.id}/${param.name}: rango`);
    });

    const strategy = JSON.parse(readFileSync(join(dir, "strategy.json"), "utf8")) as {
      schemaVersion: number;
      id: string;
      name: string;
      version: string;
      family: string;
      hypothesisId: string;
      execution: {
        initialCapital: number;
        sizing: { type: string; riskPct: number };
        safetyStop: LabTemplate["execution"]["safetyStop"];
        allowedSide: string;
        maxDrawdownPercent: number;
        commissionBps: number;
        halfSpreadBps: number;
        slippageBps: number;
        pipSize?: number;
        halfSpreadPips?: number;
        slippagePips?: number;
        leverage?: number;
        forex?: LabTemplate["execution"]["forex"];
      };
      requiresDataset?: LabTemplate["requiresDataset"];
      params: { default: Record<string, number> };
      code: { file: string; sha256: string };
      ruleset: string;
    };
    assert.equal(strategy.schemaVersion, 1);
    assert.equal(strategy.id, template.id);
    assert.equal(strategy.name, template.name);
    assert.equal(strategy.version, template.version);
    assert.equal(strategy.family, template.family);
    assert.equal(strategy.hypothesisId, template.hypothesisId);
    const expectedRuleset = template.family === "tokio-fix" ? "lab-rules-v3" : "lab-rules-v1";
    assert.equal(strategy.ruleset, expectedRuleset);
    assert.equal(strategy.code.file, "strategy.wrun.ts");
    assert.equal(strategy.code.sha256, sha256Hex(wrun), `${template.id}: sha256 de strategy.json`);
    assert.deepEqual(strategy.execution.safetyStop, template.execution.safetyStop);
    assert.equal(strategy.execution.allowedSide, template.execution.allowedSide);
    assert.equal(strategy.execution.maxDrawdownPercent, template.execution.maxDrawdownPercent);
    assert.equal(strategy.execution.sizing.riskPct, template.execution.riskPct);
    assert.equal(strategy.execution.initialCapital, 100);
    assert.equal(strategy.execution.leverage, template.execution.leverage);
    assert.deepEqual(strategy.execution.forex, template.execution.forex);
    assert.equal(strategy.execution.commissionBps, template.execution.commissionBps);
    assert.equal(strategy.execution.halfSpreadBps, template.execution.halfSpreadBps);
    assert.equal(strategy.execution.slippageBps, template.execution.slippageBps);
    if (template.execution.pipSize !== undefined) {
      assert.equal(strategy.execution.pipSize, template.execution.pipSize);
      assert.equal(strategy.execution.halfSpreadPips, template.execution.halfSpreadPips);
      assert.equal(strategy.execution.slippagePips, template.execution.slippagePips);
    }
    assert.deepEqual(strategy.requiresDataset, template.requiresDataset);

    const profile = template.execution;
    if (template.family === "tokio-fix") {
      assert.equal(profile.riskPct, 1.5);
      assert.equal(profile.allowedSide, "short");
      assert.deepEqual(profile.safetyStop, { mode: "price", value: 0.15 });
      assert.equal(profile.pipSize, 0.01);
      assert.equal(profile.halfSpreadPips, 1);
      assert.equal(profile.slippagePips, 0);
      assert.equal(profile.commissionBps, 0);
      assert.equal(profile.leverage, 100);
      assert.deepEqual(profile.forex, {
        quoteCurrency: "JPY",
        contractSize: 100_000,
        minLot: 0.01,
        lotStep: 0.01,
        maxLot: 1.0,
        maxMarginPercent: 30,
      });
      assert.deepEqual(template.requiresDataset, { kind: "forex", symbol: "USDJPY", interval: "5m" });
      assert.equal(template.params.length, 0);
    } else {
      assert.equal(profile.riskPct, 1);
      assert.equal(profile.allowedSide, "long");
      assert.equal(profile.commissionBps, 5);
      assert.equal(profile.halfSpreadBps, 1);
      assert.equal(profile.slippageBps, 2);
      assert.equal(profile.pipSize, undefined);
      assert.equal(profile.leverage, undefined);
      assert.equal(profile.forex, undefined);
      assert.equal(template.requiresDataset, undefined);
    }
    const defaultExecution = makeExecution(template);
    assert.equal(defaultExecution.initialCapital, 100, `${template.id}: capital inicial por defecto`);
    if (template.family === "tokio-fix") {
      assert.equal(defaultExecution.leverage, 100);
      assert.deepEqual(defaultExecution.forex, profile.forex);
      assert.notEqual(defaultExecution.forex, profile.forex, "copia defensiva del contrato");
    } else {
      assert.equal(defaultExecution.leverage, undefined);
      assert.equal(defaultExecution.forex, undefined);
    }
    assert.deepEqual(
      strategy.params.default,
      Object.fromEntries(template.params.map((param) => [param.name, param.value])),
    );

    const changelog = readFileSync(join(dir, "CHANGELOG.md"), "utf8");
    assert.ok(changelog.includes("## 0.1.0 — versión inicial"), `${template.id}: CHANGELOG`);
  }
});

/* ---------------------- 2. Ejecución real sobre 300 velas ---------------------- */

test("las plantillas compilan, terminan y respetan su lado permitido en 300 velas sintéticas", SLOW, async (t) => {
  const withTrades: string[] = [];

  for (const template of LAB_TEMPLATES) {
    const isShort = template.execution.allowedSide === "short";
    const bars = syntheticBars(300);
    const params = Object.fromEntries(template.params.map((param) => [param.name, param.value]));
    const input: LabRunInput = {
      schemaVersion: 1,
      strategy: { id: template.id, version: template.version, source: template.source, params },
      bars,
      execution: executionFor(template),
      tradeFromBar: 0,
    };

    const run = await runLab(input);

    assert.equal(run.schemaVersion, 1);
    assert.equal(run.engineVersion, "0.4.0");
    assert.equal(run.equity.length, 300, `${template.id}: curva de capital completa`);
    assert.equal(run.drawdownPct.length, 300, `${template.id}: drawdown completo`);
    assert.ok(
      run.events.some((event) => event.kind === "end"),
      `${template.id}: debe emitir un evento end`,
    );
    assert.ok(run.metrics.status !== "halted", `${template.id}: no debe detenerse por ruina`);

    for (const trade of run.trades) {
      assert.equal(trade.side, isShort ? "short" : "long", `${template.id}: lado de la operación`);
      assert.ok(trade.qty > 0, `${template.id}: cantidad positiva`);
      assert.ok(trade.riskAmount > 0, `${template.id}: riesgo positivo`);
    }
    for (const fill of run.fills) {
      if (fill.kind === "entry") {
        assert.equal(fill.side, isShort ? "sell" : "buy", `${template.id}: fill de entrada`);
      }
      if (fill.kind === "exit") {
        assert.equal(fill.side, isShort ? "buy" : "sell", `${template.id}: fill de salida`);
      }
    }
    for (const event of run.events) {
      if (event.kind === "signal" || event.kind === "entry") {
        assert.equal(event.side, isShort ? "short" : "long", `${template.id}: señal/entrada`);
      }
      if (event.kind === "blocked") {
        const blockedReason = isShort ? "long" : "short";
        assert.notEqual(event.reason, blockedReason, `${template.id}: no debe intentar el lado opuesto`);
      }
    }

    if (!isShort && run.trades.length >= 1) withTrades.push(template.id);
    t.diagnostic(`${template.id}: ${run.trades.length} operaciones, ${run.flags.join(",") || "sin flags"}`);
  }

  assert.ok(
    withTrades.length >= 2,
    `al menos 2 de 3 plantillas cripto deben operar; operaron: ${withTrades.join(", ") || "ninguna"}`,
  );
});

/* ---------------------- 3. v2: ejecución editable, dataset y Tokyo Fix ---------------------- */

test("resolveExecutionOverrides valida, aplica y exige costes no nulos", () => {
  const template = getLabTemplate("tokyo-fix-gotobi")!;
  const overrides = resolveExecutionOverrides(template, {
    riskPct: 0.75,
    allowedSide: "both",
    safetyStop: { mode: "price", value: 0.2 },
    commissionBps: 0.5,
    halfSpreadPips: 1.5,
    slippagePips: 0.25,
  });
  const execution = makeExecution(template, overrides);
  assert.equal((execution.sizing as { riskPct: number }).riskPct, 0.75);
  assert.equal(execution.allowedSide, "both");
  assert.deepEqual(execution.safetyStop, { mode: "price", value: 0.2 });
  assert.equal(execution.commissionBps, 0.5);
  assert.equal(execution.halfSpreadPips, 1.5);
  assert.equal(execution.slippagePips, 0.25);
  assert.equal(execution.pipSize, 0.01);
  assert.equal(execution.initialCapital, 100);
  assert.equal(execution.leverage, 100);

  const spec = strategyFromTemplate(template, {}, overrides);
  assert.equal((spec.execution?.sizing as { riskPct: number }).riskPct, 0.75);

  const accountOverrides = resolveExecutionOverrides(template, {
    initialCapital: 250,
    leverage: 50,
  });
  const accountExecution = makeExecution(template, accountOverrides);
  assert.equal(accountExecution.initialCapital, 250);
  assert.equal(accountExecution.leverage, 50);
  assert.equal(accountExecution.forex?.minLot, 0.01);
  assert.throws(
    () => resolveExecutionOverrides(template, { initialCapital: 5 }),
    /capital inicial debe estar entre/,
  );
  assert.throws(
    () => resolveExecutionOverrides(template, { initialCapital: 2_000_000 }),
    /capital inicial debe estar entre/,
  );
  assert.throws(() => resolveExecutionOverrides(template, { leverage: 0 }), /apalancamiento/);
  assert.throws(() => resolveExecutionOverrides(template, { leverage: 12.5 }), /apalancamiento/);
  assert.throws(() => resolveExecutionOverrides(template, { leverage: 501 }), /apalancamiento/);

  assert.throws(() => resolveExecutionOverrides(template, "x"), /debe ser un objeto/);
  assert.throws(() => resolveExecutionOverrides(template, { unknown: 1 }), /no permite editar/);
  assert.throws(() => resolveExecutionOverrides(template, { riskPct: 0 }), /riesgo por operación/);
  assert.throws(() => resolveExecutionOverrides(template, { riskPct: 3 }), /riesgo por operación/);
  assert.throws(() => resolveExecutionOverrides(template, { allowedSide: "raro" }), /lado permitido/);
  assert.throws(
    () => resolveExecutionOverrides(template, { safetyStop: { mode: "pct", value: 1 } }),
    /modo del stop/,
  );
  assert.throws(
    () => resolveExecutionOverrides(template, { safetyStop: { mode: "price", value: 0 } }),
    /fuera de rango/,
  );
  assert.throws(() => resolveExecutionOverrides(template, { halfSpreadBps: 1 }), /costes en pips/);
  assert.throws(
    () => resolveExecutionOverrides(template, { commissionBps: 0, halfSpreadPips: 0, slippagePips: 0 }),
    /costes deben ser mayores que cero/,
  );
  assert.throws(() => resolveExecutionOverrides(template, { halfSpreadPips: -1 }), /no puede ser negativo/);

  const crypto = getLabTemplate("cruce-emas-2atr")!;
  assert.throws(() => resolveExecutionOverrides(crypto, { halfSpreadPips: 1 }), /no usa costes en pips/);
  assert.throws(() => resolveExecutionOverrides(crypto, { leverage: 10 }), /plantillas forex/);
  assert.equal(makeExecution(crypto).initialCapital, 100);
  assert.throws(
    () => resolveExecutionOverrides(crypto, { commissionBps: 0, halfSpreadBps: 0, slippageBps: 0 }),
    /costes deben ser mayores que cero/,
  );
  const cryptoEdited = makeExecution(crypto, resolveExecutionOverrides(crypto, { allowedSide: "both", riskPct: 1.5 }));
  assert.equal(cryptoEdited.allowedSide, "both");
  assert.equal((cryptoEdited.sizing as { riskPct: number }).riskPct, 1.5);
  assert.equal(cryptoEdited.commissionBps, 5);
});

test("templateDatasetError separa cripto spot de forex USDJPY 5M", () => {
  const forexTemplate = getLabTemplate("tokyo-fix-gotobi")!;
  const crypto = getLabTemplate("cruce-emas-2atr")!;
  const forexMeta = { kind: "forex", symbol: "USDJPY", interval: "5m" } as unknown as LabDatasetMeta;
  const spotMeta = { kind: "spot", symbol: "BTCUSDT", interval: "1h" } as unknown as LabDatasetMeta;
  const otherForex = { kind: "forex", symbol: "EURUSD", interval: "5m" } as unknown as LabDatasetMeta;
  assert.equal(templateDatasetError(forexTemplate, forexMeta), null);
  assert.equal(templateDatasetError(crypto, spotMeta), null);
  assert.match(templateDatasetError(forexTemplate, spotMeta) ?? "", /dataset forex/);
  assert.match(templateDatasetError(forexTemplate, otherForex) ?? "", /USDJPY/);
  assert.match(templateDatasetError(crypto, forexMeta) ?? "", /cripto spot/);
});

/** Velas de 5M continuas entre dos fechas UTC (2026-01-04 22:00 → 2026-01-31 02:10). */
function syntheticUsdjpy5m(): LabBars {
  const start = Date.UTC(2026, 0, 4, 22, 0, 0) / 1000;
  const end = Date.UTC(2026, 0, 31, 2, 10, 0) / 1000;
  const step = 300;
  const count = Math.floor((end - start) / step) + 1;
  const t: number[] = [];
  const o: number[] = [];
  const h: number[] = [];
  const l: number[] = [];
  const c: number[] = [];
  const v: number[] = [];
  let close = 150;
  for (let i = 0; i < count; i += 1) {
    const open = close;
    close = open - 0.0005;
    t.push(start + i * step);
    o.push(open);
    h.push(Math.max(open, close) + 0.002);
    l.push(Math.min(open, close) - 0.002);
    c.push(close);
    v.push(0);
  }
  return { t, o, h, l, c, v };
}

function dateKeyUtc(seconds: number): string {
  return new Date(seconds * 1000).toISOString().slice(0, 10);
}

function isGotobiUtcDate(seconds: number): boolean {
  const date = new Date(seconds * 1000);
  const day = date.getUTCDate();
  const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  return day === 5 || day === 10 || day === 15 || day === 20 || day === 25 || day === 30 || day === last;
}

test("Tokyo Fix Gotobi y Control: calendario, horario, solo corto y stop de 15 pips en 5M", SLOW, async () => {
  const bars = syntheticUsdjpy5m();
  const gotobi = getLabTemplate("tokyo-fix-gotobi")!;
  const control = getLabTemplate("tokyo-fix-control")!;

  const gotobiRun = await runLab({
    schemaVersion: 1,
    strategy: { id: gotobi.id, version: gotobi.version, source: gotobi.source, params: {} },
    bars,
    execution: makeExecution(gotobi),
    tradeFromBar: 0,
  });
  const controlRun = await runLab({
    schemaVersion: 1,
    strategy: { id: control.id, version: control.version, source: control.source, params: {} },
    bars,
    execution: makeExecution(control),
    tradeFromBar: 0,
  });

  for (const [label, run] of [
    ["Gotobi", gotobiRun],
    ["Control", controlRun],
  ] as const) {
    assert.ok(run.events.every((event) => event.kind !== "halt"), `${label}: sin halt`);
    for (const trade of run.trades) {
      assert.equal(trade.side, "short", `${label}: solo cortos`);
      assert.equal(trade.exitReason, "signal", `${label}: cierre programado`);
      assert.equal(trade.exitBar - trade.entryBar, 13, `${label}: 65 minutos de posición`);
      assert.equal(new Date(trade.entryTime * 1000).toISOString().slice(11, 19), "00:55:00");
      assert.equal(new Date(trade.exitTime * 1000).toISOString().slice(11, 19), "02:00:00");
      assert.equal(dateKeyUtc(trade.entryTime), dateKeyUtc(trade.exitTime));
      const weekday = new Date(trade.entryTime * 1000).getUTCDay();
      assert.ok(weekday >= 1 && weekday <= 5, `${label}: solo entre semana`);
      assert.ok(trade.stopPrice !== undefined && trade.stopPrice > trade.entryPrice);
      assert.ok(
        trade.stopPrice !== undefined && Math.abs(trade.stopPrice - trade.entryPrice - 0.15) < 1e-9,
        `${label}: stop 15 pips desde la entrada`,
      );
    }
  }

  // 5M: la señal se emite al cierre de 00:50 y el llenado entra en la apertura de 00:55;
  // la salida se emite al cierre de 01:55 y se llena en la apertura de 02:00.
  const gotobiDates = gotobiRun.trades.map((trade) => dateKeyUtc(trade.entryTime));
  assert.deepEqual(gotobiDates, ["2026-01-05", "2026-01-15", "2026-01-20", "2026-01-30"]);
  const controlDates = controlRun.trades.map((trade) => dateKeyUtc(trade.entryTime));
  assert.equal(controlDates.length, 16);
  assert.ok(controlDates.every((date) => !gotobiDates.includes(date)));
  for (const trade of controlRun.trades) {
    assert.equal(isGotobiUtcDate(trade.entryTime), false, `control no opera Gotobi: ${dateKeyUtc(trade.entryTime)}`);
  }
  for (const trade of gotobiRun.trades) {
    assert.ok(isGotobiUtcDate(trade.entryTime), `Gotobi solo opera Gotobi: ${dateKeyUtc(trade.entryTime)}`);
  }
  // Fines de semana Gotobi (10, 25 y 31 de enero de 2026) se saltan, no se trasladan.
  assert.ok(gotobiDates.every((date) => date !== "2026-01-10" && date !== "2026-01-25" && date !== "2026-01-31"));

  // Copias independientes entre Gotobi y Control (sin objetos anidados compartidos).
  assert.notEqual(gotobi.execution, control.execution);
  assert.notEqual(gotobi.execution.safetyStop, control.execution.safetyStop);
  assert.notEqual(gotobi.execution.forex, control.execution.forex);
});

test("Tokyo Fix cierra aunque falte la vela exacta de las 01:55 UTC y cruce-emas exige rapida < lenta", SLOW, async () => {
  const full = syntheticUsdjpy5m();
  // Eliminamos todas las velas de las 01:55 UTC para simular huecos de datos.
  const keepIdx: number[] = [];
  for (let i = 0; i < full.t.length; i += 1) {
    const secs = full.t[i] % 86400;
    if (secs !== 6900) keepIdx.push(i);
  }
  const gapped: LabBars = {
    t: keepIdx.map((i) => full.t[i]),
    o: keepIdx.map((i) => full.o[i]),
    h: keepIdx.map((i) => full.h[i]),
    l: keepIdx.map((i) => full.l[i]),
    c: keepIdx.map((i) => full.c[i]),
    v: keepIdx.map((i) => full.v[i]),
  };
  const gotobi = getLabTemplate("tokyo-fix-gotobi")!;
  const run = await runLab({
    schemaVersion: 1,
    strategy: { id: gotobi.id, version: gotobi.version, source: gotobi.source, params: {} },
    bars: gapped,
    execution: makeExecution(gotobi),
    tradeFromBar: 0,
  });
  assert.equal(run.trades.length, 4);
  for (const trade of run.trades) {
    assert.equal(trade.exitReason, "signal");
    assert.equal(dateKeyUtc(trade.entryTime), dateKeyUtc(trade.exitTime));
    // Sin vela 01:55, cierra al cierre de 02:00 y llena en la apertura de 02:05.
    assert.equal(new Date(trade.exitTime * 1000).toISOString().slice(11, 19), "02:05:00");
  }

  const cruce = getLabTemplate("cruce-emas-2atr")!;
  assert.equal(validateTemplateParamCoherence(cruce, { rapida: 20, lenta: 50 }), null);
  assert.match(validateTemplateParamCoherence(cruce, { rapida: 50, lenta: 50 }) ?? "", /menor/);
  assert.match(validateTemplateParamCoherence(cruce, { rapida: 60, lenta: 50 }) ?? "", /menor/);
});
