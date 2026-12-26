/// <reference types="node" />
import { test } from "node:test";
import assert from "node:assert/strict";
import { compileWrun, getCompiledWrun } from "../../src/lib/wrun/compiler.ts";
import { cancelLabRun } from "../../src/lib/lab/engine/client.ts";
import {
  describeStrategy,
  disposeLabWorker,
  LAB_COSTS,
  LAB_LIMITS,
  runLab,
  runLabInWorker,
  wilderAtr,
} from "../../src/lib/lab/engine/index.ts";
import type {
  LabBars,
  LabEvent,
  LabExecution,
  LabExitReason,
  LabRun,
  LabRunInput,
} from "../../src/lib/lab/engine/types.ts";

/* ---------------------- Utilidades ---------------------- */

const BASE_TIME = 1_700_000_000;
const HOUR = 3600;
const SLOW = { timeout: 120_000 };

interface BarSpec {
  o: number;
  h: number;
  l: number;
  c: number;
  v?: number;
}

function barsFrom(specs: BarSpec[], step = HOUR, start = BASE_TIME): LabBars {
  return {
    t: specs.map((_, index) => start + index * step),
    o: specs.map((spec) => spec.o),
    h: specs.map((spec) => spec.h),
    l: specs.map((spec) => spec.l),
    c: specs.map((spec) => spec.c),
    v: specs.map((spec) => (spec.v === undefined ? 10 : spec.v)),
  };
}

function flatBars(count: number, price = 100, step = HOUR): LabBars {
  const specs: BarSpec[] = [];
  for (let i = 0; i < count; i += 1) specs.push({ o: price, h: price, l: price, c: price });
  return barsFrom(specs, step);
}

const BASE_EXECUTION: LabExecution = {
  initialCapital: 10_000,
  commissionBps: 5,
  halfSpreadBps: 1,
  slippageBps: 2,
  sizing: { type: "risk", riskPct: 1 },
  safetyStop: { mode: "pct", value: 5 },
  maxDrawdownPercent: 20,
  fillTiming: "next_open",
  allowedSide: "long",
};

function makeInput(
  source: string,
  bars: LabBars,
  overrides: {
    execution?: Partial<LabExecution>;
    params?: Record<string, number | boolean>;
    tradeFromBar?: number;
    id?: string;
    version?: string;
  } = {},
): LabRunInput {
  const input: LabRunInput = {
    schemaVersion: 1,
    strategy: {
      id: overrides.id ?? "test",
      version: overrides.version ?? "0.1.0",
      source,
      params: overrides.params ?? {},
    },
    bars,
    execution: { ...BASE_EXECUTION, ...overrides.execution },
  };
  if (overrides.tradeFromBar !== undefined) input.tradeFromBar = overrides.tradeFromBar;
  return input;
}

function approx(actual: number | null, expected: number, eps = 1e-6, message?: string): void {
  assert.ok(
    actual !== null && Number.isFinite(actual) && Math.abs(actual - expected) <= eps,
    `${message ?? "valor"}: esperado ${expected}, recibido ${actual}`,
  );
}

function eventsOf<K extends LabEvent["kind"]>(
  run: LabRun,
  kind: K,
): Extract<LabEvent, { kind: K }>[] {
  return run.events.filter((event): event is Extract<LabEvent, { kind: K }> => event.kind === kind);
}

/** Precio de compra a mercado con deslizamiento y medio spread adversos. */
function buyPrice(raw: number, slippageBps: number, halfSpreadBps: number): number {
  return raw * (1 + slippageBps / 10_000) * (1 + halfSpreadBps / 10_000);
}

/** Precio de venta a mercado con deslizamiento y medio spread adversos. */
function sellPrice(raw: number, slippageBps: number, halfSpreadBps: number): number {
  return raw * (1 - slippageBps / 10_000) * (1 - halfSpreadBps / 10_000);
}

/* ---------------------- Estrategias mínimas ---------------------- */

// Declara strategy(...) a propósito: el motor debe ignorarla y usar execution.
const GOLDEN_SOURCE = `//@lang=wrun-ts
strategy({ initialCapital: 1, qtyType: "fixed", qtyValue: 1, commissionPercent: 0, slippageBps: 0 });
function onStart(): void {}
function onBar(): void {
  if (bar.index() == 0) strategy.long("T").send();
  if (bar.index() == 2) strategy.closeAll();
}
`;

const CLOSE_AT_1_SOURCE = `//@lang=wrun-ts
strategy({ initialCapital: 1 });
function onBar(): void {
  if (bar.index() == 0) strategy.long("T").send();
  if (bar.index() == 1) strategy.closeAll();
}
`;

const SHORT_SOURCE = `//@lang=wrun-ts
strategy({ initialCapital: 1 });
function onBar(): void {
  if (bar.index() == 0) strategy.short("S").send();
}
`;

const COOLDOWN_SOURCE = `//@lang=wrun-ts
strategy({ initialCapital: 1 });
function onBar(): void {
  const i: i32 = bar.index();
  if (i == 0 || i == 2 || i == 4 || i == 5 || i == 7) strategy.long("T").send();
  if (i == 8) strategy.closeAll();
}
`;

const RUIN_SOURCE = `//@lang=wrun-ts
strategy({ initialCapital: 1 });
function onBar(): void {
  const i: i32 = bar.index();
  if (i == 0 || i == 2 || i == 4) strategy.long("T").send();
}
`;

const OPEN_SOURCE = `//@lang=wrun-ts
strategy({ initialCapital: 1 });
function onBar(): void {
  if (bar.index() == 0) strategy.long("T").send();
}
`;

const TF_SOURCE = `//@lang=wrun-ts
strategy({ initialCapital: 1 });
function onBar(): void {
  const i: i32 = bar.index();
  if (i == 0 || i == 4) strategy.long("T").send();
  if (i == 5) strategy.closeAll();
}
`;

const ATR_SOURCE = `//@lang=wrun-ts
strategy({ initialCapital: 1 });
function onBar(): void {
  const i: i32 = bar.index();
  if (i == 0 || i == 13) strategy.long("T").send();
}
`;

const PARAM_SOURCE = `//@lang=wrun-ts
strategy({ initialCapital: 999999, qtyType: "fixed", qtyValue: 1, commissionPercent: 0, slippageBps: 0 });
param.int("entrada", 1, { min: 0, max: 3 });
param.bool("activo", true);
function onBar(): void {
  if (pb_activo()) {
    const i: i32 = bar.index();
    if (i == i32(p_entrada())) strategy.long("T").send();
    if (i == i32(p_entrada()) + 2) strategy.closeAll();
  }
}
`;

/* ---------------------- 1. Golden ---------------------- */

test("golden: entrada en la apertura siguiente con costes, salida por señal y hash estable", SLOW, async () => {
  const bars = barsFrom([
    { o: 100, h: 100.5, l: 99.5, c: 100 },
    { o: 100, h: 101, l: 99, c: 100 },
    { o: 100, h: 105, l: 100, c: 105 },
    { o: 106, h: 107, l: 105, c: 106 },
  ]);
  const input = makeInput(GOLDEN_SOURCE, bars);
  const progress: number[] = [];
  const run = await runLab(input, (pct) => progress.push(pct));

  assert.equal(run.schemaVersion, 1);
  assert.equal(run.engineVersion, "0.4.0");
  assert.match(run.inputHash, /^[0-9a-f]{64}$/);

  // Progreso: i = 0 (0 % 256 == 0) y última vela.
  assert.deepEqual(progress, [25, 100]);

  // Cálculo a mano.
  const entryPrice = buyPrice(100, 2, 1); // 100,030002
  const stopPrice = entryPrice * 0.95;
  const riskObjective = 100; // 10.000 × 1 %
  const qty = riskObjective / (entryPrice - stopPrice);
  const entryFee = (qty * entryPrice * (5 / 100)) / 100;
  const exitPrice = sellPrice(106, 2, 1);
  const exitFee = (qty * exitPrice * (5 / 100)) / 100;
  const pnl = (exitPrice - entryPrice) * qty - entryFee - exitFee;
  const riskAmount = qty * (entryPrice - stopPrice);

  approx(entryPrice, 100.030002, 1e-9, "precio de entrada teórico");
  approx(qty, 19.9940017593, 1e-6, "unidades por riesgo");

  // Eventos.
  const signals = eventsOf(run, "signal");
  assert.equal(signals.length, 1);
  assert.equal(signals[0].bar, 0);
  assert.equal(signals[0].time, bars.t[0]);
  assert.equal(signals[0].side, "long");
  assert.equal(signals[0].price, 100);

  const entries = eventsOf(run, "entry");
  assert.equal(entries.length, 1);
  assert.equal(entries[0].bar, 1);
  assert.equal(entries[0].time, bars.t[1]);
  approx(entries[0].qty, qty, 1e-9, "qty del evento entry");
  approx(entries[0].price, entryPrice, 1e-9, "precio del evento entry");
  approx(entries[0].stop, stopPrice, 1e-9, "stop del evento entry");
  approx(entries[0].riskAmount, riskAmount, 1e-9, "riesgo del evento entry");
  assert.equal(entries[0].riskPct, 1);
  approx(entries[0].fee, entryFee, 1e-9, "comisión del evento entry");
  assert.equal(entries[0].sizedDown, false);

  const exits = eventsOf(run, "exit");
  assert.equal(exits.length, 1);
  assert.equal(exits[0].bar, 3);
  assert.equal(exits[0].time, bars.t[3]);
  assert.equal(exits[0].reason, "signal");
  approx(exits[0].price, exitPrice, 1e-9, "precio del evento exit");
  approx(exits[0].qty, qty, 1e-9, "qty del evento exit");
  approx(exits[0].pnl, pnl, 1e-9, "pnl del evento exit");
  approx(exits[0].pnlR, pnl / riskAmount, 1e-9, "pnlR del evento exit");
  approx(exits[0].fee, entryFee + exitFee, 1e-9, "comisión del evento exit");
  assert.equal(exits[0].durationBars, 2);

  const ends = eventsOf(run, "end");
  assert.equal(ends.length, 1);
  assert.equal(ends[0].bar, 3);
  assert.equal(ends[0].time, bars.t[3]);
  assert.equal(ends[0].openPosition, false);
  assert.equal(run.events[run.events.length - 1].kind, "end");

  // Llenados.
  assert.equal(run.fills.length, 2);
  assert.deepEqual(run.fills[0], {
    bar: 1,
    time: bars.t[1],
    price: run.fills[0].price,
    side: "buy",
    kind: "entry",
    reason: "signal",
  });
  approx(run.fills[0].price, entryPrice, 1e-9, "fill de entrada");
  assert.deepEqual(run.fills[1], {
    bar: 3,
    time: bars.t[3],
    price: run.fills[1].price,
    side: "sell",
    kind: "exit",
    reason: "signal",
  });
  approx(run.fills[1].price, exitPrice, 1e-9, "fill de salida");

  // Operaciones.
  assert.equal(run.trades.length, 1);
  const trade = run.trades[0];
  assert.equal(trade.entryBar, 1);
  assert.equal(trade.exitBar, 3);
  assert.equal(trade.entryTime, bars.t[1]);
  assert.equal(trade.exitTime, bars.t[3]);
  assert.equal(trade.side, "long");
  approx(trade.qty, qty, 1e-9, "qty del trade");
  approx(trade.entryPrice, entryPrice, 1e-9, "entryPrice");
  approx(trade.exitPrice, exitPrice, 1e-9, "exitPrice");
  approx(trade.stopPrice, stopPrice, 1e-9, "stopPrice");
  approx(trade.riskAmount, riskAmount, 1e-9, "riskAmount");
  approx(trade.pnl, pnl, 1e-9, "pnl");
  approx(trade.pnlR, pnl / riskAmount, 1e-9, "pnlR");
  approx(trade.fees, entryFee + exitFee, 1e-9, "fees");
  assert.equal(trade.exitReason, "signal");
  assert.equal(trade.sizedDown, false);

  // Curva y métricas.
  assert.equal(run.equity.length, 4);
  assert.equal(run.drawdownPct.length, 4);
  approx(run.equity[0], 10_000, 1e-9, "equity en la vela 0");
  approx(run.metrics.finalEquity, run.equity[3], 1e-9, "finalEquity = última equity");
  approx(run.metrics.finalEquity, 10_000 + pnl, 1e-6, "equity final = capital + pnl");
  approx(run.metrics.netPnl, pnl, 1e-6, "netPnl");
  approx(run.metrics.feesPaid, entryFee + exitFee, 1e-9, "feesPaid");
  approx(run.metrics.exposurePct, 50, 1e-9, "exposurePct (velas 1 y 2)");
  approx(run.metrics.avgDurationBars, 2, 1e-9, "avgDurationBars");
  approx(run.metrics.avgDurationHours, 2, 1e-9, "avgDurationHours");
  approx(run.metrics.buyHoldGrossPct, 6, 1e-9, "buyHoldGrossPct");
  assert.ok(run.metrics.spreadCost > 0);
  assert.ok(run.metrics.slippageCost > 0);
  assert.notEqual(run.metrics.spreadCost, run.metrics.slippageCost);
  assert.ok(run.flags.includes("insufficient_sample"));
  assert.ok(run.warnings.some((warning) => warning.includes("Muestra insuficiente")));

  // Determinismo: dos ejecuciones idénticas.
  const again = await runLab(input);
  assert.deepEqual(again, run);

  // Hash sensible a params, ejecución, estrategia y tramo.
  const otherParams = await runLab(makeInput(GOLDEN_SOURCE, bars, { params: { sesgo: 1 } }));
  assert.notEqual(otherParams.inputHash, run.inputHash);
  const otherExecution = await runLab(
    makeInput(GOLDEN_SOURCE, bars, { execution: { sizing: { type: "risk", riskPct: 1.5 } } }),
  );
  assert.notEqual(otherExecution.inputHash, run.inputHash);
  const otherTf = await runLab(makeInput(GOLDEN_SOURCE, bars, { tradeFromBar: 1 }));
  assert.notEqual(otherTf.inputHash, run.inputHash);
  const otherVersion = await runLab(makeInput(GOLDEN_SOURCE, bars, { version: "0.1.1" }));
  assert.notEqual(otherVersion.inputHash, run.inputHash);
});

/* ---------------------- 2. Stop de seguridad en la vela de entrada ---------------------- */

test("stop de seguridad en la vela de entrada: safety_stop con pérdida ≈ riesgo + costes", SLOW, async () => {
  const bars = barsFrom([
    { o: 100, h: 100.5, l: 99.5, c: 100 },
    { o: 100, h: 101, l: 94, c: 96 },
  ]);
  const run = await runLab(makeInput(GOLDEN_SOURCE, bars));

  const entryPrice = buyPrice(100, 2, 1);
  const stopPrice = entryPrice * 0.95;
  const qty = 100 / (entryPrice - stopPrice);
  const entryFee = (qty * entryPrice * (5 / 100)) / 100;
  const exitPrice = sellPrice(stopPrice, 2, 1);
  const exitFee = (qty * exitPrice * (5 / 100)) / 100;
  const pnl = (exitPrice - entryPrice) * qty - entryFee - exitFee;

  assert.equal(run.trades.length, 1);
  const trade = run.trades[0];
  assert.equal(trade.entryBar, 1);
  assert.equal(trade.exitBar, 1);
  assert.equal(trade.exitReason, "safety_stop");
  approx(trade.stopPrice, stopPrice, 1e-9, "stopPrice");
  approx(trade.riskAmount, 100, 1e-9, "riskAmount ≈ riesgo objetivo");
  approx(trade.exitPrice, exitPrice, 1e-9, "exitPrice");
  approx(trade.pnl, pnl, 1e-9, "pnl");
  approx(trade.pnlR, pnl / 100, 1e-9, "pnlR");
  assert.ok(trade.pnlR < -1, "el pnlR incluye los costes");
  assert.ok(trade.pnl < -100, "la pérdida supera el riesgo objetivo por los costes");

  const order = run.events.map((event) => `${event.kind}@${event.bar}`);
  assert.deepEqual(order, ["signal@0", "entry@1", "exit@1", "end@1"]);

  const exits = eventsOf(run, "exit");
  assert.equal(exits[0].reason, "safety_stop");
  assert.equal(exits[0].durationBars, 0);
  approx(exits[0].fee, entryFee + exitFee, 1e-9, "comisión del exit");

  const entries = eventsOf(run, "entry");
  approx(entries[0].stop, stopPrice, 1e-9, "stop del entry");
  approx(entries[0].fee, entryFee, 1e-9, "comisión del entry");
  approx(entries[0].riskAmount, 100, 1e-9, "riesgo del entry");

  const ends = eventsOf(run, "end");
  assert.equal(ends[0].openPosition, false);
  assert.ok(!run.flags.includes("position_open_at_end"));
  approx(run.metrics.finalEquity, 10_000 + pnl, 1e-6, "equity final");
});

/* ---------------------- 3. Tamaño por riesgo y sizedDown ---------------------- */

test("tamaño por riesgo: stop muy estrecho limita por capital y marca sizedDown", SLOW, async () => {
  const bars = barsFrom([
    { o: 100, h: 100.5, l: 99.5, c: 100 },
    { o: 100, h: 100.2, l: 99.99, c: 100.1 },
    { o: 100.1, h: 100.2, l: 100.0, c: 100.1 },
  ]);
  const run = await runLab(
    makeInput(CLOSE_AT_1_SOURCE, bars, {
      execution: { safetyStop: { mode: "pct", value: 0.05 } },
    }),
  );

  const entryPrice = buyPrice(100, 2, 1);
  const stopPrice = entryPrice * 0.9995;
  const capitalUnits = 10_000 / entryPrice;
  const riskUnits = 100 / (entryPrice - stopPrice);
  assert.ok(capitalUnits < 0.8 * riskUnits, "el stop estrecho pide más capital del disponible");

  assert.equal(run.trades.length, 1);
  const trade = run.trades[0];
  approx(trade.qty, capitalUnits, 1e-9, "unidades limitadas por capital");
  approx(trade.stopPrice, stopPrice, 1e-9, "stopPrice");
  approx(trade.riskAmount, capitalUnits * (entryPrice - stopPrice), 1e-6, "riesgo real");
  assert.ok(trade.riskAmount < 10, "el riesgo real queda muy por debajo del 1 %");
  assert.equal(trade.sizedDown, true);

  const entries = eventsOf(run, "entry");
  assert.equal(entries[0].sizedDown, true);
  approx(entries[0].riskAmount, trade.riskAmount, 1e-9, "riskAmount del entry");

  assert.equal(run.metrics.tradesSizedDown, 1);
  assert.ok(run.flags.includes("sizedDown"));
  assert.ok(run.warnings.some((warning) => warning.includes("20 %")));
});

/* ---------------------- 4. Cortos bloqueados ---------------------- */

test("cortos bloqueados: evento blocked short, sin señal ni operación", SLOW, async () => {
  const run = await runLab(makeInput(SHORT_SOURCE, flatBars(3)));
  assert.equal(run.trades.length, 0);
  assert.equal(run.fills.length, 0);
  assert.equal(eventsOf(run, "signal").length, 0);
  assert.equal(eventsOf(run, "entry").length, 0);

  const blocked = eventsOf(run, "blocked");
  assert.equal(blocked.length, 1);
  assert.equal(blocked[0].bar, 0);
  assert.equal(blocked[0].reason, "short");

  const ends = eventsOf(run, "end");
  assert.equal(ends[0].openPosition, false);
  assert.equal(run.metrics.trades, 0);
  assert.equal(run.metrics.profitFactor, null);
  assert.equal(run.metrics.status, "insufficient_sample");
  assert.ok(run.equity.every((value) => value === 10_000));
});

/* ---------------------- 5. Enfriamiento tras 2 pérdidas ---------------------- */

test("cooldown: dos pérdidas seguidas bloquean las 3 velas siguientes", SLOW, async () => {
  const bars = barsFrom([
    { o: 100, h: 100.5, l: 99.5, c: 100 },
    { o: 100, h: 100.2, l: 90, c: 92 },
    { o: 92, h: 92.5, l: 91.5, c: 92 },
    { o: 92, h: 92.2, l: 80, c: 85 },
    { o: 85, h: 85, l: 85, c: 85 },
    { o: 85, h: 85, l: 85, c: 85 },
    { o: 85, h: 85, l: 85, c: 85 },
    { o: 85, h: 85, l: 85, c: 85 },
    { o: 85, h: 85, l: 85, c: 85 },
    { o: 85, h: 85, l: 85, c: 85 },
  ]);
  const run = await runLab(makeInput(COOLDOWN_SOURCE, bars));

  assert.equal(run.trades.length, 3);
  assert.deepEqual(
    run.trades.map((trade) => trade.exitReason),
    ["safety_stop", "safety_stop", "signal"],
  );
  assert.ok(run.trades[0].pnl < 0);
  assert.ok(run.trades[1].pnl < 0);

  const signals = eventsOf(run, "signal");
  assert.deepEqual(
    signals.map((event) => event.bar),
    [0, 2, 7],
  );

  const blocked = eventsOf(run, "blocked");
  assert.deepEqual(
    blocked.map((event) => [event.bar, event.reason]),
    [
      [4, "cooldown"],
      [5, "cooldown"],
    ],
  );

  const cooldowns = eventsOf(run, "cooldown");
  assert.equal(cooldowns.length, 1);
  assert.equal(cooldowns[0].bar, 3);
  assert.equal(cooldowns[0].time, bars.t[3]);
  assert.equal(cooldowns[0].bars, 3);

  assert.deepEqual(
    eventsOf(run, "entry").map((event) => event.bar),
    [1, 3, 8],
  );
  assert.equal(run.trades[2].entryBar, 8);
  assert.equal(run.trades[2].exitBar, 9);
});

/* ---------------------- 6. Ruina ---------------------- */

test("ruina: el límite de caída máxima detiene la simulación y emite halt", SLOW, async () => {
  const bars = barsFrom([
    { o: 100, h: 100.5, l: 99.5, c: 100 },
    { o: 100, h: 100.2, l: 90, c: 92 },
    { o: 92, h: 92, l: 92, c: 92 },
    { o: 92, h: 92.2, l: 80, c: 85 },
    { o: 85, h: 85, l: 85, c: 85 },
    { o: 85, h: 85, l: 85, c: 85 },
    { o: 85, h: 85, l: 85, c: 85 },
  ]);
  const run = await runLab(
    makeInput(RUIN_SOURCE, bars, {
      execution: { sizing: { type: "risk", riskPct: 2 }, maxDrawdownPercent: 3 },
    }),
  );

  assert.equal(run.trades.length, 2);
  assert.ok(run.trades.every((trade) => trade.exitBar <= 3));

  const halts = eventsOf(run, "halt");
  assert.equal(halts.length, 1);
  assert.equal(halts[0].bar, 3);
  assert.equal(halts[0].reason, "ruina");
  assert.ok(halts[0].drawdownPct >= 3, `drawdown ${halts[0].drawdownPct} debe alcanzar el 3 %`);

  // La vela 4 ya está en enfriamiento y el broker detenido no abre nada más.
  const entries = eventsOf(run, "entry");
  assert.equal(entries.length, 2);
  assert.ok(entries.every((event) => event.bar <= 3));

  assert.ok(run.flags.includes("halted"));
  assert.ok(run.flags.includes("insufficient_sample"));
  assert.equal(run.metrics.status, "halted");
  assert.ok(run.warnings.some((warning) => warning.includes("límite de caída máxima")));
  assert.ok(run.warnings.some((warning) => warning.includes("Muestra insuficiente")));
  assert.equal(run.equity.length, bars.t.length);
  assert.equal(run.drawdownPct.length, bars.t.length);
  const ends = eventsOf(run, "end");
  assert.equal(ends[0].openPosition, false);
});

/* ---------------------- 7. Posición abierta al final ---------------------- */

test("posición abierta al final: se cierra al último cierre, flag y evento end", SLOW, async () => {
  const bars = barsFrom([
    { o: 100, h: 100.5, l: 99.5, c: 100 },
    { o: 100, h: 102, l: 99, c: 101 },
    { o: 101, h: 103, l: 100, c: 102 },
  ]);
  const run = await runLab(makeInput(OPEN_SOURCE, bars));

  assert.equal(run.trades.length, 1);
  const trade = run.trades[0];
  assert.equal(trade.entryBar, 1);
  assert.equal(trade.exitBar, 2);
  assert.equal(trade.exitReason, "end");
  const entryPrice = buyPrice(100, 2, 1);
  const exitPrice = sellPrice(102, 2, 1);
  approx(trade.entryPrice, entryPrice, 1e-9, "entryPrice");
  approx(trade.exitPrice, exitPrice, 1e-9, "exitPrice");
  approx(trade.exitTime, bars.t[2], 1e-9, "exitTime");

  assert.equal(run.fills.length, 2);
  assert.equal(run.fills[1].kind, "exit");
  assert.equal(run.fills[1].side, "sell");
  assert.equal(run.fills[1].reason, "end");
  assert.equal(run.fills[1].bar, 2);

  const exits = eventsOf(run, "exit");
  assert.equal(exits.length, 1);
  assert.equal(exits[0].reason, "end");
  assert.equal(exits[0].bar, 2);
  assert.equal(exits[0].durationBars, 1);

  const ends = eventsOf(run, "end");
  assert.equal(ends.length, 1);
  assert.equal(ends[0].bar, 2);
  assert.equal(ends[0].openPosition, true);

  assert.ok(run.flags.includes("position_open_at_end"));
  assert.ok(run.warnings.some((warning) => warning.includes("seguía abierta al final")));
  assert.equal(run.metrics.finalEquity, run.equity[2]);
  approx(run.metrics.netPnl, trade.pnl, 1e-6, "netPnl refleja los costes de cierre final");
  approx(run.metrics.finalEquity, 10_000 + trade.pnl, 1e-6, "finalEquity coincide con capital + pnl");
  assert.equal(run.equity.length, 3);
});

/* ---------------------- 8. tradeFromBar ---------------------- */

test("tradeFromBar: ignora órdenes previas y mide solo el tramo evaluado", SLOW, async () => {
  const bars = flatBars(7, 100);
  const run = await runLab(makeInput(TF_SOURCE, bars, { tradeFromBar: 3 }));
  const full = await runLab(makeInput(TF_SOURCE, bars));

  // Sin eventos de barras anteriores a 3 (el end es de la barra 6).
  assert.ok(run.events.every((event) => event.bar >= 3));
  assert.deepEqual(
    run.events.map((event) => `${event.kind}@${event.bar}`),
    ["signal@4", "entry@5", "exit@6", "end@6"],
  );

  assert.equal(run.trades.length, 1);
  assert.equal(run.trades[0].entryBar, 5);
  assert.equal(run.trades[0].exitBar, 6);
  assert.equal(run.trades[0].exitReason, "signal");

  assert.equal(run.equity.length, 4);
  assert.equal(run.drawdownPct.length, 4);
  assert.equal(run.metrics.bars, 4);
  approx(run.equity[0], 10_000, 1e-9, "la curva empieza en tradeFromBar");
  approx(run.metrics.exposurePct, 25, 1e-9, "1 de 4 velas con posición");
  approx(run.metrics.buyHoldGrossPct, 0, 1e-9, "buy & hold del tramo plano");

  // El mismo input desde la vela 0 entra antes (barra 1), no en la 5.
  assert.equal(full.trades.length, 1);
  assert.equal(full.trades[0].entryBar, 1);
  assert.equal(full.trades[0].exitBar, 6);
  assert.ok(full.events.some((event) => event.kind === "signal" && event.bar === 0));
});

/* ---------------------- 9. Stop por ATR ---------------------- */

test("stop por ATR: el ATR de Wilder bloquea el calentamiento y ancla el stop en la entrada", SLOW, async () => {
  const specs: BarSpec[] = [];
  for (let i = 0; i < 16; i += 1) specs.push({ o: 100, h: 101, l: 99, c: 100 });
  const bars = barsFrom(specs);

  const atr = wilderAtr(bars, 14);
  assert.equal(atr.length, 16);
  assert.ok(atr.slice(0, 13).every((value) => Number.isNaN(value)));
  assert.equal(atr[13], 2);
  approx(atr[14], 2, 1e-9, "ATR en la vela de llenado");
  approx(atr[15], 2, 1e-9, "ATR estable");

  const run = await runLab(
    makeInput(ATR_SOURCE, bars, { execution: { safetyStop: { mode: "atr", value: 2 } } }),
  );

  const blocked = eventsOf(run, "blocked");
  assert.equal(blocked.length, 1);
  assert.equal(blocked[0].bar, 0);
  assert.equal(blocked[0].reason, "atr_warmup");

  const signals = eventsOf(run, "signal");
  assert.deepEqual(
    signals.map((event) => event.bar),
    [13],
  );

  const entryPrice = buyPrice(100, 2, 1);
  const stopPrice = entryPrice - 2 * 2;
  const qty = 100 / (entryPrice - stopPrice);

  const entries = eventsOf(run, "entry");
  assert.equal(entries.length, 1);
  assert.equal(entries[0].bar, 14);
  approx(entries[0].stop, stopPrice, 1e-9, "stop ATR = entrada − 2 × ATR");
  approx(entries[0].qty, qty, 1e-9, "unidades por riesgo");
  approx(entries[0].riskAmount, 100, 1e-9, "riesgo objetivo");

  assert.equal(run.trades.length, 1);
  assert.equal(run.trades[0].entryBar, 14);
  assert.equal(run.trades[0].exitReason, "end");
  approx(run.trades[0].stopPrice, stopPrice, 1e-9, "stopPrice del trade");
  assert.ok(run.flags.includes("position_open_at_end"));

  // Sin lookahead: un pico extremo en la propia vela 14 no cambia el stop anclado (usa ATR de vela 13 = 2).
  const spikedSpecs = specs.map((s) => ({ ...s }));
  spikedSpecs[14] = { o: 100, h: 120, l: 98, c: 115 };
  const spikedRun = await runLab(
    makeInput(ATR_SOURCE, barsFrom(spikedSpecs), { execution: { safetyStop: { mode: "atr", value: 2 } } }),
  );
  approx(spikedRun.trades[0].stopPrice, stopPrice, 1e-9, "stop ATR usa vela previa (sin lookahead)");
});

/* ---------------------- 10. Compilación real y parámetros ---------------------- */

test("compilación real con compileWrun, parámetros, bool y describeStrategy", SLOW, async () => {
  const compiled = await compileWrun(PARAM_SOURCE);
  assert.ok(compiled.wasmBytes.length > 0);
  assert.ok(compiled.module instanceof WebAssembly.Module);
  assert.equal(compiled.meta.params.length, 2);

  const described = describeStrategy(PARAM_SOURCE);
  assert.equal(described.hasStrategy, true);
  assert.deepEqual(
    described.params.map((param) => [param.name, param.kind, param.default]),
    [
      ["entrada", "int", 1],
      ["activo", "bool", true],
    ],
  );
  assert.equal(described.params[0].min, 0);
  assert.equal(described.params[0].max, 3);

  const plotOnly = `//@lang=wrun-ts
output("x", line);
function onBar(): void {}
`;
  const plotDescribed = describeStrategy(plotOnly);
  assert.equal(plotDescribed.hasStrategy, false);
  assert.deepEqual(plotDescribed.params, []);

  const specs: BarSpec[] = [];
  for (let i = 0; i < 6; i += 1) specs.push({ o: 100, h: 101, l: 99, c: 100 });
  const bars = barsFrom(specs);

  // Por defecto: entrada = 1, activo = true; capital y costes salen de execution.
  const base = await runLab(makeInput(PARAM_SOURCE, bars));
  assert.equal(base.trades.length, 1);
  assert.equal(base.trades[0].entryBar, 2);
  assert.equal(base.trades[0].exitBar, 4);
  const entryPrice = buyPrice(100, 2, 1);
  approx(base.trades[0].qty, 100 / (entryPrice * 0.05), 1e-6, "tamaño por riesgo con 10.000 $");
  assert.ok(base.trades[0].qty < 20.1, "se ignora el initialCapital de strategy(...)");
  approx(base.trades[0].riskAmount, 100, 1e-6, "riesgo objetivo del 1 %");
  assert.ok(base.trades[0].fees > 0, "se aplican las comisiones de execution");

  // activo = false: no hay señales ni operaciones.
  const inactive = await runLab(makeInput(PARAM_SOURCE, bars, { params: { activo: false } }));
  assert.equal(inactive.trades.length, 0);
  assert.equal(eventsOf(inactive, "signal").length, 0);
  assert.deepEqual(
    inactive.events.map((event) => event.kind),
    ["end"],
  );

  // entrada = 2 desplaza la señal y cambia el hash.
  const shifted = await runLab(makeInput(PARAM_SOURCE, bars, { params: { entrada: 2 } }));
  assert.notEqual(shifted.inputHash, base.inputHash);
  assert.equal(shifted.trades.length, 1);
  assert.equal(shifted.trades[0].entryBar, 3);
  assert.equal(shifted.trades[0].exitBar, 5);
});

/* ---------------------- 11. Preflight ---------------------- */

test("preflight: errores claros en español para entradas inválidas", async () => {
  const goodBars = barsFrom([
    { o: 100, h: 101, l: 99, c: 100 },
    { o: 100, h: 101, l: 99, c: 100 },
  ]);

  await assert.rejects(
    runLab(makeInput(GOLDEN_SOURCE, { t: [], o: [], h: [], l: [], c: [], v: [] })),
    /vacías/,
  );

  const nonIncreasing = barsFrom([
    { o: 100, h: 101, l: 99, c: 100 },
    { o: 100, h: 101, l: 99, c: 100 },
  ]);
  nonIncreasing.t[1] = nonIncreasing.t[0];
  await assert.rejects(runLab(makeInput(GOLDEN_SOURCE, nonIncreasing)), /estrictamente crecientes/);

  const badHigh = structuredClone(goodBars);
  badHigh.h[0] = 99.5;
  await assert.rejects(runLab(makeInput(GOLDEN_SOURCE, badHigh)), /OHLC inválido/);

  const badLow = structuredClone(goodBars);
  badLow.l[0] = 100.5;
  await assert.rejects(runLab(makeInput(GOLDEN_SOURCE, badLow)), /OHLC inválido/);

  const zeroPrice = structuredClone(goodBars);
  zeroPrice.o[0] = 0;
  await assert.rejects(runLab(makeInput(GOLDEN_SOURCE, zeroPrice)), /mayores que cero/);

  const nanPrice = structuredClone(goodBars);
  nanPrice.h[0] = NaN;
  await assert.rejects(runLab(makeInput(GOLDEN_SOURCE, nanPrice)), /no finitos/);

  const negativeVolume = structuredClone(goodBars);
  negativeVolume.v[0] = -1;
  await assert.rejects(runLab(makeInput(GOLDEN_SOURCE, negativeVolume)), /Volumen inválido/);

  const mismatched = structuredClone(goodBars);
  mismatched.o.pop();
  await assert.rejects(runLab(makeInput(GOLDEN_SOURCE, mismatched)), /misma longitud/);

  await assert.rejects(
    runLab(makeInput(GOLDEN_SOURCE, goodBars, { execution: { initialCapital: 0 } })),
    /capital inicial/,
  );
  await assert.rejects(
    runLab(makeInput(GOLDEN_SOURCE, goodBars, { execution: { sizing: { type: "risk", riskPct: 0 } } })),
    /riesgo por operación/,
  );
  await assert.rejects(
    runLab(makeInput(GOLDEN_SOURCE, goodBars, { execution: { sizing: { type: "risk", riskPct: 2.5 } } })),
    /riesgo por operación/,
  );
  await assert.rejects(
    runLab(makeInput(GOLDEN_SOURCE, goodBars, { execution: { commissionBps: -1 } })),
    /no puede ser negativo/,
  );
  await assert.rejects(
    runLab(makeInput(GOLDEN_SOURCE, goodBars, { execution: { slippageBps: NaN } })),
    /no puede ser negativo ni no finito/,
  );
  await assert.rejects(
    runLab(makeInput(GOLDEN_SOURCE, goodBars, { execution: { safetyStop: { mode: "pct", value: 0 } } })),
    /Stop de seguridad inválido/,
  );
  await assert.rejects(
    runLab(makeInput(GOLDEN_SOURCE, goodBars, { execution: { safetyStop: { mode: "pct", value: 100 } } })),
    /Stop de seguridad inválido/,
  );
  await assert.rejects(
    runLab(makeInput(GOLDEN_SOURCE, goodBars, { execution: { safetyStop: { mode: "atr", value: 0 } } })),
    /Stop de seguridad inválido/,
  );
  await assert.rejects(
    runLab(
      makeInput(GOLDEN_SOURCE, goodBars, {
        execution: {
          safetyStop: { mode: "raro", value: 1 } as unknown as LabExecution["safetyStop"],
        },
      }),
    ),
    /Stop de seguridad inválido/,
  );
  await assert.rejects(
    runLab(makeInput(GOLDEN_SOURCE, goodBars, { execution: { maxDrawdownPercent: 0 } })),
    /caída máxima/,
  );
  await assert.rejects(
    runLab(makeInput(GOLDEN_SOURCE, goodBars, { execution: { maxDrawdownPercent: 101 } })),
    /caída máxima/,
  );
  await assert.rejects(
    runLab(
      makeInput(GOLDEN_SOURCE, goodBars, {
        execution: { allowedSide: "raro" as unknown as LabExecution["allowedSide"] },
      }),
    ),
    /^Error: El lado permitido debe ser "long", "short" o "both"\.$/,
  );
  await assert.rejects(
    runLab(
      makeInput(GOLDEN_SOURCE, goodBars, {
        execution: { commissionBps: 0, halfSpreadBps: 0, slippageBps: 0 },
      }),
    ),
    /Los costes deben ser mayores que cero/,
  );
  await assert.rejects(
    runLab(
      makeInput(GOLDEN_SOURCE, goodBars, {
        execution: { fillTiming: "close" as unknown as LabExecution["fillTiming"] },
      }),
    ),
    /apertura siguiente/,
  );
  await assert.rejects(
    runLab(makeInput(GOLDEN_SOURCE, goodBars, { tradeFromBar: -1 })),
    /tradeFromBar/,
  );
  await assert.rejects(
    runLab(makeInput(GOLDEN_SOURCE, goodBars, { tradeFromBar: 3 })),
    /tradeFromBar/,
  );
  await assert.rejects(
    runLab(makeInput(GOLDEN_SOURCE, goodBars, { tradeFromBar: 1.5 })),
    /tradeFromBar/,
  );
  await assert.rejects(runLab(makeInput("   ", goodBars)), /fuente de la estrategia está vacía/);
  await assert.rejects(
    runLab(
      makeInput(GOLDEN_SOURCE, goodBars, {
        execution: {
          sizing: { type: "fixed", riskPct: 1 } as unknown as LabExecution["sizing"],
        },
      }),
    ),
    /sizing\.type/,
  );
});

/* ---------------------- 11-bis. v2: cortos, stop en precio y pips ---------------------- */

const SHORT_PRICE_SOURCE = `//@lang=wrun-ts
strategy({ initialCapital: 10000 });
param.int("entrada", 1);
param.int("salida", 3);
function onBar(): void {
  const i: i32 = bar.index();
  if (i == i32(p_entrada())) strategy.short("Corto").send();
  if (i == i32(p_salida())) strategy.closeAll();
}
`;

const SHORT_EXECUTION: Partial<LabExecution> = {
  commissionBps: 0,
  halfSpreadBps: 0,
  slippageBps: 0,
  pipSize: 0.01,
  halfSpreadPips: 1,
  slippagePips: 0,
  safetyStop: { mode: "price", value: 0.15 },
  allowedSide: "short",
  sizing: { type: "risk", riskPct: 1 },
};

test("v2: un corto con stop en precio y costes en pips entra, sale y calcula PnL", SLOW, async () => {
  const bars = barsFrom([
    { o: 100, h: 100.02, l: 99.98, c: 100 },
    { o: 100, h: 100.02, l: 99.98, c: 100 },
    { o: 100, h: 100.05, l: 99.9, c: 99.95 },
    { o: 99.95, h: 100.1, l: 99.78, c: 99.8 },
    { o: 99.8, h: 99.9, l: 99.7, c: 99.75 },
    { o: 99.75, h: 99.8, l: 99.7, c: 99.78 },
  ]);
  const run = await runLab(
    makeInput(SHORT_PRICE_SOURCE, bars, {
      params: { entrada: 1, salida: 3 },
      execution: SHORT_EXECUTION,
    }),
  );

  assert.equal(run.trades.length, 1);
  const trade = run.trades[0];
  assert.equal(trade.side, "short");
  assert.equal(trade.entryBar, 2);
  assert.equal(trade.exitBar, 4);
  assert.equal(trade.exitReason, "signal");
  approx(trade.entryPrice, 99.99, 1e-9, "venta en corto con medio spread de 1 pip");
  approx(trade.exitPrice, 99.81, 1e-9, "recompra con medio spread de 1 pip");
  approx(trade.stopPrice, 100.14, 1e-9, "stop 0,15 por encima de la entrada");
  // Sin apalancamiento, el tope de capital (10.000 $ / 99,99) manda sobre el riesgo.
  approx(trade.qty, 10_000 / 99.99, 1e-6, "tamaño limitado por el capital disponible");
  assert.equal(trade.sizedDown, true, "el tope de capital reduce el tamaño y marca sizedDown");
  approx(trade.pnlR, (99.99 - 99.81) / 0.15, 1e-9, "R del corto");

  const entryFill = run.fills.find((fill) => fill.kind === "entry");
  const exitFill = run.fills.find((fill) => fill.kind === "exit");
  assert.equal(entryFill?.side, "sell");
  assert.equal(exitFill?.side, "buy");
  const entryEvent = run.events.find((event) => event.kind === "entry");
  assert.equal(entryEvent?.kind === "entry" ? entryEvent.side : null, "short");
  assert.ok(!run.events.some((event) => event.kind === "blocked"));
});

test("v2: el stop de seguridad de un corto salta con el alto de la vela", SLOW, async () => {
  const bars = barsFrom([
    { o: 100, h: 100.02, l: 99.98, c: 100 },
    { o: 100, h: 100.02, l: 99.98, c: 100 },
    { o: 100, h: 100.05, l: 99.9, c: 99.95 },
    { o: 99.95, h: 100.3, l: 99.78, c: 99.8 },
    { o: 99.8, h: 99.9, l: 99.7, c: 99.75 },
  ]);
  const run = await runLab(
    makeInput(SHORT_PRICE_SOURCE, bars, {
      params: { entrada: 1, salida: 3 },
      execution: SHORT_EXECUTION,
    }),
  );

  assert.equal(run.trades.length, 1);
  const trade = run.trades[0];
  assert.equal(trade.side, "short");
  assert.equal(trade.exitReason, "safety_stop");
  assert.ok(trade.exitBar === 3, "el stop salta en la vela que supera 100,14");
  assert.ok(trade.pnl < 0, "el stop en un corto produce pérdida");
  assert.ok(trade.exitPrice >= 100.14 && trade.exitPrice <= 100.16, `salida en el stop: ${trade.exitPrice}`);
});

test("v2: el motor exige costes positivos también con campos en pips", async () => {
  const bars = flatBars(5);
  await assert.rejects(
    runLab(
      makeInput(GOLDEN_SOURCE, bars, {
        execution: {
          commissionBps: 0,
          halfSpreadBps: 0,
          slippageBps: 0,
          pipSize: 0.01,
          halfSpreadPips: 0,
          slippagePips: 0,
        },
      }),
    ),
    /Los costes deben ser mayores que cero/,
  );
  await assert.rejects(
    runLab(
      makeInput(GOLDEN_SOURCE, bars, {
        execution: { pipSize: 0, halfSpreadPips: 1 },
      }),
    ),
    /pipSize/,
  );
});

test("v2: allowedSide both deja pasar largos y cortos, y short bloquea la compra", SLOW, async () => {
  const bothSource = `//@lang=wrun-ts
strategy({ initialCapital: 10000 });
function onBar(): void {
  const i: i32 = bar.index();
  if (i == 0) strategy.long("L").send();
  if (i == 2) strategy.closeAll();
  if (i == 3) strategy.short("S").send();
  if (i == 5) strategy.closeAll();
}
`;
  const bars = flatBars(7, 100);
  const both = await runLab(
    makeInput(bothSource, bars, {
      execution: {
        commissionBps: 0,
        halfSpreadBps: 0,
        slippageBps: 0,
        pipSize: 0.01,
        halfSpreadPips: 1,
        safetyStop: { mode: "price", value: 2 },
        allowedSide: "both",
      },
    }),
  );
  assert.deepEqual(
    both.trades.map((trade) => trade.side),
    ["long", "short"],
  );

  const shortOnly = await runLab(
    makeInput(bothSource, bars, {
      execution: {
        commissionBps: 0,
        halfSpreadBps: 0,
        slippageBps: 0,
        halfSpreadPips: 1,
        pipSize: 0.01,
        safetyStop: { mode: "price", value: 2 },
        allowedSide: "short",
      },
    }),
  );
  assert.ok(shortOnly.trades.every((trade) => trade.side === "short"));
  assert.ok(shortOnly.events.some((event) => event.kind === "blocked" && event.reason === "long"));
});

/* ---------------------- 11-ter. v3: cuenta forex realista ---------------------- */

const USDJPY_FOREX = {
  quoteCurrency: "JPY",
  contractSize: 100_000,
  minLot: 0.01,
  lotStep: 0.01,
  maxLot: 1.0,
  maxMarginPercent: 30,
} as const;

const USDJPY_EXECUTION: Partial<LabExecution> = {
  initialCapital: 100,
  commissionBps: 0,
  halfSpreadBps: 0,
  slippageBps: 0,
  pipSize: 0.01,
  halfSpreadPips: 1,
  slippagePips: 0,
  safetyStop: { mode: "price", value: 0.15 },
  allowedSide: "short",
  sizing: { type: "risk", riskPct: 1.5 },
  leverage: 100,
  forex: USDJPY_FOREX,
};

function usdjpyBars(): LabBars {
  return barsFrom([
    { o: 150, h: 150.02, l: 149.98, c: 150 },
    { o: 150, h: 150.02, l: 149.98, c: 150 },
    { o: 150, h: 150.05, l: 149.9, c: 149.95 },
    { o: 149.95, h: 150.1, l: 149.78, c: 149.8 },
    { o: 149.8, h: 149.9, l: 149.7, c: 149.75 },
    { o: 149.75, h: 149.8, l: 149.7, c: 149.78 },
  ]);
}

test("v3: USDJPY opera 0,01 lotes con 100 $ y convierte el P&L a dólares", SLOW, async () => {
  const run = await runLab(
    makeInput(SHORT_PRICE_SOURCE, usdjpyBars(), {
      params: { entrada: 1, salida: 3 },
      execution: USDJPY_EXECUTION,
    }),
  );

  assert.equal(run.trades.length, 1);
  const trade = run.trades[0];
  assert.equal(run.metrics.initialCapital, 100);
  assert.equal(trade.side, "short");
  approx(trade.entryPrice, 149.99, 1e-9, "venta en corto con 1 pip de medio spread");
  approx(trade.exitPrice, 149.81, 1e-9, "recompra con 1 pip de medio spread");
  assert.equal(trade.qty, 1_000, "0,01 lotes de 100.000 USD");
  assert.equal(trade.sizedDown, false, "el redondeo a la baja no marca sizedDown");

  const risk = (1_000 * 0.15) / 149.99;
  const pnl = (1_000 * (149.99 - 149.81)) / 149.81;
  approx(trade.riskAmount, risk, 1e-9, "riesgo en dólares al precio de entrada");
  approx(trade.pnl, pnl, 1e-9, "P&L en yenes convertido a dólares al precio de salida");
  approx(trade.pnlR, pnl / risk, 1e-9, "R sobre el riesgo en dólares");
  approx(run.metrics.netPnl, pnl, 1e-9, "neto del experimento en dólares");
  approx(run.equity[run.equity.length - 1], 100 + pnl, 1e-9, "capital final");
});

test("v3: salta la entrada si no llega al lote mínimo o el margen no cabe", SLOW, async () => {
  const lowRisk = await runLab(
    makeInput(SHORT_PRICE_SOURCE, usdjpyBars(), {
      params: { entrada: 1, salida: 3 },
      execution: { ...USDJPY_EXECUTION, sizing: { type: "risk", riskPct: 0.5 } },
    }),
  );
  assert.equal(lowRisk.trades.length, 0, "riesgo 0,5 % con 100 $ no alcanza 0,01 lotes");
  assert.ok(lowRisk.events.some((event) => event.kind === "signal"), "la señal sí existe");
  assert.ok(!lowRisk.events.some((event) => event.kind === "entry"), "no se abre posición");

  const noMargin = await runLab(
    makeInput(SHORT_PRICE_SOURCE, usdjpyBars(), {
      params: { entrada: 1, salida: 3 },
      execution: { ...USDJPY_EXECUTION, leverage: 10 },
    }),
  );
  assert.equal(noMargin.trades.length, 0, "margen de 0,01 lotes a 1:10 = 100 $ > 30 % de 100 $");
  assert.ok(!noMargin.events.some((event) => event.kind === "entry"));
});

test("v3: el tope de lote máximo recorta el tamaño y marca sizedDown", SLOW, async () => {
  const run = await runLab(
    makeInput(SHORT_PRICE_SOURCE, usdjpyBars(), {
      params: { entrada: 1, salida: 3 },
      execution: {
        ...USDJPY_EXECUTION,
        initialCapital: 100_000,
        sizing: { type: "risk", riskPct: 2 },
      },
    }),
  );
  assert.equal(run.trades.length, 1);
  const trade = run.trades[0];
  assert.equal(trade.qty, 100_000, "1,0 lote máximo");
  assert.equal(trade.sizedDown, true, "el tope de lote reduce el 2 % objetivo");
  approx(trade.riskAmount, (100_000 * 0.15) / 149.99, 1e-9, "riesgo real de 1,0 lote");
});

test("v3: valida apalancamiento solo en forex", async () => {
  const bars = flatBars(5);
  await assert.rejects(
    runLab(makeInput(GOLDEN_SOURCE, bars, { execution: { leverage: 100 } })),
    /solo se admite en plantillas forex/,
  );
  await assert.rejects(
    runLab(makeInput(SHORT_PRICE_SOURCE, bars, { execution: { ...USDJPY_EXECUTION, leverage: 0 } })),
    /apalancamiento/,
  );
  await assert.rejects(
    runLab(
      makeInput(SHORT_PRICE_SOURCE, bars, {
        execution: { ...USDJPY_EXECUTION, forex: { ...USDJPY_FOREX, minLot: 0 } },
      }),
    ),
    /lote mínimo/,
  );
});

/* ---------------------- 12. Constantes y worker ---------------------- */

test("constantes públicas del laboratorio", () => {
  assert.deepEqual(LAB_LIMITS, {
    defaultRiskPct: 1,
    maxRiskPct: 2,
    defaultRuinPct: 20,
    defaultCapital: 100,
    minCapital: 10,
    maxCapital: 1_000_000,
    defaultLeverage: 100,
    maxLeverage: 500,
    maxMarginLeverage: 100,
  });
  assert.deepEqual(LAB_COSTS, { commissionBps: 5, halfSpreadBps: 1, slippageBps: 2 });
});

test("v4: margen 5 % × 10 con 100 $ abre 50 $ de posición y liquida el P&L sobre el margen", SLOW, async () => {
  const source = `//@lang=wrun-ts
output("x", line);
function onStart(): void {}
function onBar(): void {
  if (bar.index() == 1) strategy.long("T").send();
  if (bar.index() == 3) strategy.closeAll();
}
`;
  const bars = barsFrom([
    { o: 100, h: 100, l: 100, c: 100 },
    { o: 100, h: 100, l: 100, c: 100 },
    { o: 100, h: 110, l: 99, c: 110 },
    { o: 110, h: 111, l: 109, c: 110 },
    { o: 110, h: 110, l: 110, c: 110 },
    { o: 110, h: 110, l: 110, c: 110 },
  ]);
  const marginExecution: LabExecution = {
    initialCapital: 100,
    commissionBps: 5,
    halfSpreadBps: 1,
    slippageBps: 2,
    sizing: { type: "margin", capitalPct: 5, leverage: 10 },
    safetyStop: { mode: "pct", value: 3 },
    maxDrawdownPercent: 20,
    fillTiming: "next_open",
    allowedSide: "long",
  };
  const run = await runLab(makeInput(source, bars, { execution: marginExecution }));
  assert.equal(run.trades.length, 1);
  const trade = run.trades[0];
  const entry = buyPrice(100, 2, 1);
  const exit = sellPrice(110, 2, 1);
  const units = 50 / entry;
  approx(trade.qty, units, 1e-9, "nocional 50 $ / precio de entrada");
  approx(trade.entryPrice, entry, 1e-9, "precio de entrada con costes");
  approx(trade.stopPrice ?? NaN, entry * 0.97, 1e-9, "stop anclado al 3 % de la entrada");
  approx(trade.riskAmount ?? NaN, 1.5, 1e-9, "riesgo al stop = 50 $ × 3 %");
  const feeIn = 50 * 0.0005;
  const feeOut = units * exit * 0.0005;
  const pnl = (exit - entry) * units - feeIn - feeOut;
  approx(trade.pnl, pnl, 1e-9, "P&L neto");
  approx(run.equity[run.equity.length - 1], 100 + pnl, 1e-9, "capital final");
  const entries = eventsOf(run, "entry");
  assert.deepEqual(entries[0].margin, { capitalPct: 5, leverage: 10 });
  approx(entries[0].riskPct, 1.5, 1e-9, "riesgo real al stop (% del capital)");
  assert.ok(!run.flags.includes("sizedDown"));
});

test("v4: el stop del 3 % corta antes que la liquidación y pierde ≈ 1,5 $", SLOW, async () => {
  const source = `//@lang=wrun-ts
output("x", line);
function onStart(): void {}
function onBar(): void {
  if (bar.index() == 1) strategy.long("T").send();
}
`;
  const bars = barsFrom([
    { o: 100, h: 100, l: 100, c: 100 },
    { o: 100, h: 100, l: 100, c: 100 },
    { o: 100, h: 100, l: 96, c: 96 },
    { o: 96, h: 96, l: 96, c: 96 },
    { o: 96, h: 96, l: 96, c: 96 },
  ]);
  const run = await runLab(
    makeInput(source, bars, {
      execution: {
        initialCapital: 100,
        commissionBps: 5,
        halfSpreadBps: 1,
        slippageBps: 2,
        sizing: { type: "margin", capitalPct: 5, leverage: 10 },
        safetyStop: { mode: "pct", value: 3 },
        maxDrawdownPercent: 20,
        fillTiming: "next_open",
        allowedSide: "long",
      },
    }),
  );
  assert.equal(run.trades.length, 1);
  const trade = run.trades[0];
  assert.equal(trade.exitReason, "safety_stop", "manda el stop del 3 % antes que la liquidación del 10 %");
  assert.ok(trade.pnl < -1.4 && trade.pnl > -1.75, `pérdida ≈ 1,5 $ + costes (fue ${trade.pnl})`);
  approx(run.equity[run.equity.length - 1], 100 + trade.pnl, 1e-9);
});

test("v4: liquidación cuando la vela agota la garantía (stop más lejano que 1/apalancamiento)", SLOW, async () => {
  const source = `//@lang=wrun-ts
output("x", line);
function onStart(): void {}
function onBar(): void {
  if (bar.index() == 1) strategy.long("T").send();
}
`;
  const bars = barsFrom([
    { o: 100, h: 100, l: 100, c: 100 },
    { o: 100, h: 100, l: 100, c: 100 },
    { o: 100, h: 100, l: 85, c: 86 },
    { o: 86, h: 86, l: 86, c: 86 },
  ]);
  const run = await runLab(
    makeInput(source, bars, {
      execution: {
        initialCapital: 100,
        commissionBps: 5,
        halfSpreadBps: 1,
        slippageBps: 2,
        sizing: { type: "margin", capitalPct: 5, leverage: 10 },
        safetyStop: { mode: "pct", value: 15 },
        maxDrawdownPercent: 20,
        fillTiming: "next_open",
        allowedSide: "long",
      },
    }),
  );
  assert.equal(run.trades.length, 1);
  const trade = run.trades[0];
  assert.equal(trade.exitReason, "liquidation");
  const exits = eventsOf(run, "exit");
  assert.equal(exits[0].reason, "liquidation");
  assert.ok(trade.pnl < -4.7 && trade.pnl > -5.3, `pierde la garantía (5 $) más costes (fue ${trade.pnl})`);
  approx(run.equity[run.equity.length - 1], 100 + trade.pnl, 1e-9);
});

test("v4: valida el tamaño por margen (margen, apalancamiento y solo cripto)", async () => {
  const bars = flatBars(5);
  const base: LabExecution = {
    ...BASE_EXECUTION,
    initialCapital: 100,
    sizing: { type: "margin", capitalPct: 5, leverage: 10 },
  };
  await assert.rejects(
    runLab(makeInput(GOLDEN_SOURCE, bars, { execution: { ...base, sizing: { type: "margin", capitalPct: 0, leverage: 10 } } })),
    /margen por operación/,
  );
  await assert.rejects(
    runLab(makeInput(GOLDEN_SOURCE, bars, { execution: { ...base, sizing: { type: "margin", capitalPct: 101, leverage: 10 } } })),
    /margen por operación/,
  );
  await assert.rejects(
    runLab(makeInput(GOLDEN_SOURCE, bars, { execution: { ...base, sizing: { type: "margin", capitalPct: 5, leverage: 0 } } })),
    /apalancamiento/,
  );
  await assert.rejects(
    runLab(makeInput(GOLDEN_SOURCE, bars, { execution: { ...base, sizing: { type: "margin", capitalPct: 5, leverage: 101 } } })),
    /apalancamiento/,
  );
  await assert.rejects(
    runLab(makeInput(GOLDEN_SOURCE, bars, { execution: { ...base, sizing: { type: "margin", capitalPct: 5, leverage: 2.5 } } })),
    /apalancamiento/,
  );
  await assert.rejects(
    runLab(makeInput(SHORT_PRICE_SOURCE, flatBars(5), { execution: { ...USDJPY_EXECUTION, sizing: { type: "margin", capitalPct: 5, leverage: 10 } } })),
    /margen es para cripto spot/,
  );
});

test("runLabInWorker cae a la ejecución directa si no hay Worker (Node) y soporta AbortSignal", SLOW, async () => {
  const bars = barsFrom([
    { o: 100, h: 100.5, l: 99.5, c: 100 },
    { o: 100, h: 101, l: 99, c: 100 },
    { o: 100, h: 105, l: 100, c: 105 },
    { o: 106, h: 107, l: 105, c: 106 },
  ]);
  const input = makeInput(GOLDEN_SOURCE, bars);
  const direct = await runLab(input);
  const viaWorker = await runLabInWorker(input);
  assert.deepEqual(viaWorker, direct);
  const reasons: LabExitReason[] = viaWorker.trades.map((trade) => trade.exitReason);
  assert.deepEqual(reasons, ["signal"]);

  const controller = new AbortController();
  controller.abort();
  await assert.rejects(runLabInWorker(input, undefined, controller.signal), { name: "AbortError" });
  assert.equal(cancelLabRun(999_999), false);
  disposeLabWorker();
});

test("compileWrun normaliza CRLF en caché y rechaza scripts con error de compilación", SLOW, async () => {
  const lf = GOLDEN_SOURCE.replace(/\r\n/g, "\n");
  const crlf = lf.replace(/\n/g, "\r\n");
  const first = await compileWrun(lf);
  const second = await compileWrun(crlf);
  assert.equal(second, first, "CRLF y LF comparten la misma entrada de caché");
  assert.equal(getCompiledWrun(crlf), first);

  await assert.rejects(
    compileWrun(`//@lang=wrun-ts\noutput("x", line);\nfunction onBar(): void { const x: i32 = "no"; }\n`),
    /Línea|Error de compilación|No se pudo compilar/,
  );
});

test("v4: liquidación con capitalPct 100 % y hueco fuerte no deja equity negativa", SLOW, async () => {
  const source = `//@lang=wrun-ts
output("x", line);
function onStart(): void {}
function onBar(): void {
  if (bar.index() == 0) strategy.long("T").send();
}
`;
  const bars = barsFrom([
    { o: 100, h: 100, l: 100, c: 100 },
    { o: 100, h: 100, l: 100, c: 100 },
    { o: 50, h: 50, l: 45, c: 48 },
  ]);
  const run = await runLab(
    makeInput(source, bars, {
      execution: {
        initialCapital: 100,
        commissionBps: 5,
        halfSpreadBps: 1,
        slippageBps: 2,
        sizing: { type: "margin", capitalPct: 100, leverage: 10 },
        safetyStop: { mode: "pct", value: 15 },
        maxDrawdownPercent: 20,
        fillTiming: "next_open",
        allowedSide: "long",
      },
    }),
  );
  assert.equal(run.trades.length, 1);
  assert.equal(run.trades[0].exitReason, "liquidation");
  assert.ok(run.metrics.finalEquity >= 0, `finalEquity no negativa: ${run.metrics.finalEquity}`);
  approx(run.metrics.finalEquity, 100 + run.trades[0].pnl, 1e-6);
});
