/// <reference types="node" />
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  clampCursor,
  datasetValidationError,
  describeLabEvent,
  describeLabFlags,
  equityPointsUpTo,
  eventsAtBar,
  eventsUpToBar,
  formatAccountSummary,
  formatLabPrice,
  formatLabSignedPercent,
  formatCostsSummary,
  formatLeverage,
  formatLotSize,
  formatSideRule,
  formatStopRule,
  labSplit,
  metricsAtCursor,
  nextRelevantBar,
  openTradeAt,
  replayIntervalMs,
} from "../../src/lib/lab/replay.ts";
import { makeDemoBars } from "../../src/lib/lab/demoBars.ts";
import type {
  LabBars,
  LabEvent,
  LabMetrics,
  LabRun,
  LabTrade,
} from "../../src/lib/lab/engine/types.ts";

const HOUR = 3600;
const T0 = 1_700_000_000;
const IS_BARS = 7;

function makeBars(count = 10): LabBars {
  const closes = [100, 101, 102, 101, 100, 99, 101, 103, 104, 105];
  const t: number[] = [];
  const o: number[] = [];
  const h: number[] = [];
  const l: number[] = [];
  const c: number[] = [];
  const v: number[] = [];
  for (let i = 0; i < count; i += 1) {
    const close = closes[i] ?? 105 + i;
    const open = close - 0.5;
    t.push(T0 + i * HOUR);
    o.push(open);
    h.push(close + 1);
    l.push(open - 1);
    c.push(close);
    v.push(100 + i);
  }
  return { t, o, h, l, c, v };
}

function makeTrade(overrides: Partial<LabTrade>): LabTrade {
  return {
    entryBar: 1,
    exitBar: 3,
    entryTime: T0 + HOUR,
    exitTime: T0 + 3 * HOUR,
    side: "long",
    qty: 2,
    entryPrice: 100,
    exitPrice: 102,
    stopPrice: 98,
    riskAmount: 4,
    pnl: 4,
    pnlR: 1,
    fees: 0.2,
    exitReason: "signal",
    sizedDown: false,
    ...overrides,
  };
}

function makeEvents(): LabEvent[] {
  return [
    { kind: "signal", bar: 1, time: T0 + HOUR, side: "long", price: 101 },
    {
      kind: "entry",
      bar: 2,
      time: T0 + 2 * HOUR,
      side: "long",
      qty: 2,
      price: 100,
      stop: 98,
      riskAmount: 4,
      riskPct: 1,
      fee: 0.1,
      sizedDown: false,
    },
    {
      kind: "exit",
      bar: 4,
      time: T0 + 4 * HOUR,
      side: "long",
      qty: 2,
      price: 102,
      reason: "signal",
      fee: 0.1,
      pnl: 4,
      pnlR: 1,
      durationBars: 2,
    },
    { kind: "blocked", bar: 5, time: T0 + 5 * HOUR, reason: "short" },
    { kind: "cooldown", bar: 5, time: T0 + 5 * HOUR, bars: 3 },
    {
      kind: "exit",
      bar: 6,
      time: T0 + 6 * HOUR,
      side: "long",
      qty: 3,
      price: 97,
      reason: "safety_stop",
      fee: 0.15,
      pnl: -6.3,
      pnlR: -0.7,
      durationBars: 1,
    },
    { kind: "end", bar: 6, time: T0 + 6 * HOUR, openPosition: false },
  ];
}

function makeRun(): LabRun {
  const equity = [10_000, 10_020, 10_040, 10_050, 10_030, 10_010, 10_060, 10_080];
  const drawdownPct = [0, 0, 0, 0, 0.2, 0.4, 0, 0];
  const trades: LabTrade[] = [
    makeTrade({}),
    makeTrade({
      entryBar: 4,
      exitBar: 6,
      entryTime: T0 + 4 * HOUR,
      exitTime: T0 + 6 * HOUR,
      qty: 3,
      entryPrice: 99,
      exitPrice: 97,
      stopPrice: 96,
      riskAmount: 9,
      pnl: -6.3,
      pnlR: -0.7,
      exitReason: "safety_stop",
    }),
    makeTrade({
      entryBar: 8,
      exitBar: 9,
      entryTime: T0 + 8 * HOUR,
      exitTime: T0 + 9 * HOUR,
      qty: 1,
      entryPrice: 104,
      exitPrice: 105,
      stopPrice: 102,
      riskAmount: 2,
      pnl: 1,
      pnlR: 0.5,
      exitReason: "end",
    }),
  ];
  const metrics = { initialCapital: 10_000 } as LabMetrics;
  return {
    schemaVersion: 1,
    engineVersion: "0.1.0",
    inputHash: "test",
    flags: [],
    warnings: [],
    events: makeEvents(),
    fills: [],
    trades,
    equity,
    drawdownPct,
    metrics,
  };
}

/* ---------------------- Reparto y validación ---------------------- */

test("labSplit reparte 70/30 con el OOS al final", () => {
  assert.deepEqual(labSplit(520), { split: 364, isBars: 364, oosBars: 156 });
  assert.deepEqual(labSplit(100), { split: 70, isBars: 70, oosBars: 30 });
  assert.deepEqual(labSplit(0), { split: 0, isBars: 0, oosBars: 0 });
});

test("datasetValidationError exige 90 velas y tramos IS >= 60 / OOS >= 30", () => {
  assert.match(datasetValidationError(89) ?? "", /al menos 90/);
  assert.match(datasetValidationError(90) ?? "", /fuera de muestra.*se necesitan al menos 30/);
  assert.equal(datasetValidationError(100), null);
  assert.equal(datasetValidationError(520), null);
  assert.equal(datasetValidationError(90_000), null);
});

test("clampCursor y la velocidad del reproductor", () => {
  assert.equal(clampCursor(0, 10), 1);
  assert.equal(clampCursor(-5, 10), 1);
  assert.equal(clampCursor(5.2, 10), 5);
  assert.equal(clampCursor(999, 10), 10);
  assert.equal(clampCursor(Number.NaN, 10), 1);
  assert.equal(replayIntervalMs(1), 600);
  assert.equal(replayIntervalMs(2), 300);
  assert.equal(replayIntervalMs(8), 75);
  assert.equal(replayIntervalMs(0.5), 1200);
  assert.equal(replayIntervalMs(0), 600);
});

/* ---------------------- Eventos y operaciones ---------------------- */

test("openTradeAt detecta la operación abierta al cierre de cada vela", () => {
  const run = makeRun();
  assert.equal(openTradeAt(run, 0), null);
  assert.equal(openTradeAt(run, 1)?.entryBar, 1);
  assert.equal(openTradeAt(run, 2)?.entryBar, 1);
  assert.equal(openTradeAt(run, 3), null, "la vela de salida ya no está abierta");
  assert.equal(openTradeAt(run, 4)?.entryBar, 4);
  assert.equal(openTradeAt(run, 5)?.entryBar, 4);
  assert.equal(openTradeAt(run, 6), null);
  assert.equal(openTradeAt(run, 8)?.entryBar, 8);
  assert.equal(openTradeAt(run, 9), null);
});

test("eventsUpToBar y eventsAtBar filtran por vela", () => {
  const run = makeRun();
  assert.equal(eventsUpToBar(run, -1).length, 0);
  assert.equal(eventsUpToBar(run, 1).length, 1);
  assert.equal(eventsUpToBar(run, 4).length, 3);
  assert.equal(eventsUpToBar(run, 6).length, 7);
  assert.deepEqual(
    eventsAtBar(run, 5).map((event) => event.kind),
    ["blocked", "cooldown"],
  );
  assert.deepEqual(eventsAtBar(run, 0), []);
});

test("nextRelevantBar salta a señal/entrada/salida/ruina dentro del tramo jugable", () => {
  const run = makeRun();
  assert.equal(nextRelevantBar(run, 0, IS_BARS), 1);
  assert.equal(nextRelevantBar(run, 1, IS_BARS), 2);
  assert.equal(nextRelevantBar(run, 2, IS_BARS), 4, "ignora blocked/cooldown de la vela 5");
  assert.equal(nextRelevantBar(run, 4, IS_BARS), 6);
  assert.equal(nextRelevantBar(run, 6, IS_BARS), null);
  // Con menos velas jugables, la salida de la vela 6 queda fuera.
  assert.equal(nextRelevantBar(run, 2, 5), 4);
  assert.equal(nextRelevantBar(run, 4, 5), null);
});

/* ---------------------- Telemetría en el cursor ---------------------- */

test("metricsAtCursor devuelve equity, caída, P&L abierta y posición", () => {
  const run = makeRun();
  const bars = makeBars();

  const first = metricsAtCursor(run, bars, 1);
  assert.equal(first.bar, 0);
  assert.equal(first.equity, 10_000);
  assert.equal(first.drawdownPct, 0);
  assert.equal(first.openTrade, null);
  assert.equal(first.openPnl, null);

  const second = metricsAtCursor(run, bars, 2);
  assert.equal(second.bar, 1);
  assert.equal(second.equity, 10_020);
  assert.equal(second.openTrade?.entryBar, 1);
  assert.equal(second.openPnl, 2 * (bars.c[1] - 100));

  const fifth = metricsAtCursor(run, bars, 5);
  assert.equal(fifth.bar, 4);
  assert.equal(fifth.equity, 10_030);
  assert.equal(fifth.drawdownPct, 0.2);
  assert.equal(fifth.openTrade?.entryBar, 4);
  assert.equal(fifth.openPnl, 3 * (bars.c[4] - 99));

  const last = metricsAtCursor(run, bars, IS_BARS);
  assert.equal(last.bar, 6);
  assert.equal(last.equity, 10_060);
  assert.equal(last.openTrade, null);
  assert.equal(last.openPnl, null);
});

test("equityPointsUpTo recorta la curva hasta el cursor", () => {
  const run = makeRun();
  assert.deepEqual(equityPointsUpTo(run, 1), [10_000]);
  assert.deepEqual(equityPointsUpTo(run, 3), [10_000, 10_020, 10_040]);
  assert.deepEqual(equityPointsUpTo(run, 99, 0), run.equity);
  assert.deepEqual(equityPointsUpTo(run, 4, 2), [10_000, 10_020]);
  assert.deepEqual(equityPointsUpTo(run, Number.NaN), [10_000]);
  assert.deepEqual(equityPointsUpTo(run, Number.POSITIVE_INFINITY), [10_000]);
  assert.deepEqual(equityPointsUpTo(run, Number.NaN, 2), [10_000]);
});

/* ---------------------- Textos de la consola ---------------------- */

const RULES = {
  entry: "cruce de EMA rápida sobre lenta",
  exit: "cruce inverso de las EMAs",
  stop: "Stop de seguridad a 2 × ATR(14) desde la entrada",
};

test("describeLabEvent construye las frases en español", () => {
  const signal = describeLabEvent(
    { kind: "signal", bar: 1, time: T0, side: "long", price: 100 },
    RULES,
  );
  assert.match(signal.text, /^Señal de entrada: cruce de EMA rápida sobre lenta\./);
  assert.match(signal.text, /apertura de la vela siguiente/);

  const entry = describeLabEvent(
    {
      kind: "entry",
      bar: 2,
      time: T0,
      side: "long",
      qty: 0.5,
      price: 100_000,
      stop: 98_000,
      riskAmount: 100,
      riskPct: 1,
      fee: 0.2,
      sizedDown: true,
    },
    RULES,
  );
  assert.equal(entry.tone, "up");
  assert.match(entry.text, /^Compra simulada: /);
  assert.match(entry.text, /Stop de seguridad en /);
  assert.match(entry.text, /\(objetivo 1 % del capital\)/);
  assert.match(entry.text, /Tamaño reducido por el tope de capital\./);

  const stopExit = describeLabEvent(
    {
      kind: "exit",
      bar: 4,
      time: T0,
      side: "long",
      qty: 1,
      price: 98_000,
      reason: "safety_stop",
      fee: 0.2,
      pnl: -100,
      pnlR: -1,
      durationBars: 2,
    },
    RULES,
  );
  assert.equal(stopExit.tone, "down");
  assert.match(stopExit.text, /^Stop de seguridad ejecutado a /);
  assert.match(stopExit.text, /\(Stop de seguridad a 2 × ATR\(14\) desde la entrada\)/);
  assert.match(stopExit.text, /Resultado: .* \(-1,00 R\)\./);

  const signalExit = describeLabEvent(
    {
      kind: "exit",
      bar: 5,
      time: T0,
      side: "long",
      qty: 1,
      price: 102_000,
      reason: "signal",
      fee: 0.2,
      pnl: 200,
      pnlR: 2,
      durationBars: 3,
    },
    RULES,
  );
  assert.equal(signalExit.tone, "up");
  assert.match(signalExit.text, /^Cierre por señal: cruce inverso de las EMAs\./);
  assert.match(signalExit.text, /\(\+2,00 R\)\./);

  const blockedShort = describeLabEvent(
    { kind: "blocked", bar: 3, time: T0, reason: "short" },
    RULES,
  );
  assert.match(blockedShort.text, /^Orden de venta descartada: esta ejecución solo opera en largo\./);

  const blockedLong = describeLabEvent(
    { kind: "blocked", bar: 3, time: T0, reason: "long" },
    RULES,
  );
  assert.equal(blockedLong.title, "Orden de compra descartada");
  assert.match(blockedLong.text, /^Orden de compra descartada: esta ejecución solo opera en corto\./);

  const blockedCooldown = describeLabEvent(
    { kind: "blocked", bar: 3, time: T0, reason: "cooldown" },
    RULES,
  );
  assert.match(blockedCooldown.text, /pausa tras dos pérdidas consecutivas/);

  const blockedAtr = describeLabEvent(
    { kind: "blocked", bar: 3, time: T0, reason: "atr_warmup" },
    RULES,
  );
  assert.match(blockedAtr.text, /el ATR todavía se está calentando/);

  const cooldown = describeLabEvent(
    { kind: "cooldown", bar: 4, time: T0, bars: 3 },
    RULES,
  );
  assert.match(cooldown.text, /^Pausa de 3 velas tras dos pérdidas consecutivas\./);

  const halt = describeLabEvent(
    { kind: "halt", bar: 6, time: T0, reason: "ruina", drawdownPct: 20 },
    RULES,
  );
  assert.equal(halt.tone, "down");
  assert.match(halt.text, /^Simulación detenida: se alcanzó la caída máxima permitida \(20,00 %\)\./);

  const end = describeLabEvent(
    { kind: "end", bar: 7, time: T0, openPosition: false },
    RULES,
  );
  assert.equal(end.text, "Fin de los datos simulados.");
});

test("describeLabEvent describe una entrada en corto con tono de bajada", () => {
  const shortEntry = describeLabEvent(
    {
      kind: "entry",
      bar: 2,
      time: T0,
      side: "short",
      qty: 600,
      price: 150.01,
      stop: 150.16,
      riskAmount: 90,
      riskPct: 0.5,
      fee: 0,
      sizedDown: false,
    },
    RULES,
  );
  assert.equal(shortEntry.tone, "down");
  assert.equal(shortEntry.title, "Venta en corto simulada");
  assert.match(shortEntry.text, /^Venta en corto simulada: 600 unidades a 150,01\./);
  assert.match(shortEntry.text, /Stop de seguridad en 150,16/);
  assert.match(shortEntry.text, /\(objetivo 0,5 % del capital\)/);
});

test("helpers de ejecución: lado, stop en pips y costes", () => {
  assert.equal(formatSideRule("long"), "Solo largo");
  assert.equal(formatSideRule("short"), "Solo corto");
  assert.equal(formatSideRule("both"), "Largo y corto");
  assert.equal(formatStopRule({ mode: "atr", value: 2 }, undefined), "2 × ATR(14) anclado a la entrada");
  assert.equal(formatStopRule({ mode: "pct", value: 4 }, undefined), "4 % desde la entrada");
  assert.equal(formatStopRule({ mode: "price", value: 0.15 }, 0.01), "15 pips (0,15) desde la entrada");
  assert.equal(formatStopRule({ mode: "price", value: 0.14 }, 0.01), "14 pips (0,14) desde la entrada");
  assert.equal(formatStopRule({ mode: "price", value: 0.145 }, 0.01), "14,5 pips (0,145) desde la entrada");
  assert.equal(
    formatCostsSummary({
      commissionBps: 0,
      halfSpreadBps: 0,
      slippageBps: 0,
      pipSize: 0.01,
      halfSpreadPips: 1,
      slippagePips: 0,
    }),
    "spread 1,00 pip/lado (2,00 ida y vuelta) · desliz. 0,00 pips",
  );
  assert.equal(
    formatCostsSummary({ commissionBps: 5, halfSpreadBps: 1, slippageBps: 2 }),
    "comisión 5,00 bps · spread 1,00 bps/lado · desliz. 2,00 bps",
  );
});

test("metricsAtCursor valora el P&L abierto de un corto con signo inverso", () => {
  const shortTrade = makeTrade({ side: "short", entryPrice: 100, exitPrice: 98, qty: 2 });
  const run = {
    equity: [10_000, 10_050],
    drawdownPct: [0, 0],
    trades: [shortTrade],
    metrics: { initialCapital: 10_000 },
  } as unknown as LabRun;
  const bars = makeBars(4);
  bars.c[2] = 98;
  const state = metricsAtCursor(run, bars, 3);
  assert.equal(state.openTrade?.side, "short");
  assert.equal(state.openPnl, 4);
});

test("metricsAtCursor convierte el P&L abierto de USDJPY a dólares y usa 100 $ por defecto", () => {
  const shortTrade = makeTrade({ side: "short", qty: 1_000, entryPrice: 150, exitPrice: 149, riskAmount: 1 });
  const run = {
    equity: [100, 100],
    drawdownPct: [0, 0],
    trades: [shortTrade],
    metrics: { initialCapital: 100 },
  } as unknown as LabRun;
  const bars = makeBars(4);
  bars.c[2] = 149;
  const spot = metricsAtCursor(run, bars, 3);
  assert.equal(spot.openPnl, 1_000, "sin especificación forex se mantiene el cálculo spot");
  const forex = metricsAtCursor(run, bars, 3, {
    execution: {
      forex: {
        quoteCurrency: "JPY",
        contractSize: 100_000,
        minLot: 0.01,
        lotStep: 0.01,
        maxLot: 1,
        maxMarginPercent: 30,
      },
    },
  });
  assert.ok(Math.abs((forex.openPnl ?? 0) - 1_000 / 149) < 1e-9, `P&L abierto en USD: ${forex.openPnl}`);

  const empty = { equity: [], drawdownPct: [], trades: [] } as unknown as LabRun;
  assert.equal(metricsAtCursor(empty, bars, 1).equity, 100, "capital por defecto de 100 $");
});

test("describeLabEvent y helpers muestran lotes, apalancamiento y cuenta forex", () => {
  const forex = {
    quoteCurrency: "JPY" as const,
    contractSize: 100_000,
    minLot: 0.01,
    lotStep: 0.01,
    maxLot: 1,
    maxMarginPercent: 30,
  };
  const entry = describeLabEvent(
    {
      kind: "entry",
      bar: 2,
      time: T0,
      side: "short",
      qty: 1_000,
      price: 149.99,
      stop: 150.14,
      riskAmount: 1,
      riskPct: 1.5,
      fee: 0,
      sizedDown: false,
    },
    RULES,
    { forex },
  );
  assert.match(entry.text, /^Venta en corto simulada: 0,01 lotes \(1\.000 USD\) a 149,99\./);
  assert.match(entry.text, /riesgo 1,00 \$/);
  assert.equal(formatLotSize(1_000, forex), "0,01 lotes");
  assert.equal(formatLotSize(100_000, forex), "1,00 lote");
  assert.equal(formatLeverage(100), "1:100");
  assert.equal(formatLeverage(undefined), "Sin apalancamiento");
  assert.equal(
    formatAccountSummary({ initialCapital: 100, leverage: 100, forex }),
    "Capital 100,00 $ · apalancamiento 1:100 · lote mínimo 0,01 · margen máx. 30 %",
  );
  assert.equal(
    formatAccountSummary({ initialCapital: 100 }),
    "Capital 100,00 $ · spot sin apalancamiento",
  );
});

test("describeLabFlags traduce los flags conocidos y omite los desconocidos", () => {
  const notices = describeLabFlags(
    ["sizedDown", "insufficient_sample", "short_sample", "position_open_at_end", "halted", "otro"],
    2,
  );
  assert.equal(notices.length, 5);
  assert.match(notices[0].text, /2 operación/);
  assert.match(notices[1].text, /Muestra insuficiente/);
  assert.match(notices[2].text, /Muestra corta/);
  assert.match(notices[3].text, /seguía abierta al final/);
  assert.equal(notices[4].tone, "down");
  assert.deepEqual(describeLabFlags([], 0), []);
  const pfInf = describeLabFlags(["pf_infinite"]);
  assert.equal(pfInf.length, 1);
  assert.equal(pfInf[0].flag, "pf_infinite");
  assert.match(pfInf[0].text, /Profit factor infinito/);
});

test("formato es-ES para precios y porcentajes", () => {
  assert.match(formatLabPrice(100_000), /^100\.000,00$/);
  assert.equal(formatLabSignedPercent(1.5), "+1,50 %");
  assert.equal(formatLabSignedPercent(-2), "-2,00 %");
});

/* ---------------------- Dataset de demostración ---------------------- */

test("makeDemoBars es determinista, coherente y termina en una fecha fija UTC", () => {
  const first = makeDemoBars();
  const second = makeDemoBars();

  assert.equal(first.meta.exchange, "demo");
  assert.equal(first.meta.symbol, "BTCUSDT");
  assert.equal(first.meta.interval, "1h");
  assert.equal(first.meta.id, "demo-BTCUSDT-1h");
  assert.equal(first.meta.sha256, "demo");
  assert.deepEqual(first.meta.quality, {
    gaps: 0,
    duplicates: 0,
    dropped: 0,
    gapsPolicy: "reject",
    closedOnly: true,
  });
  assert.equal(first.meta.bars, first.bars.t.length);
  assert.equal(first.meta.first, first.bars.t[0]);
  assert.equal(first.meta.last, first.bars.t[first.bars.t.length - 1]);

  const n = first.bars.t.length;
  assert.ok(n >= 500 && n <= 540, `velas de demostración: ${n}`);
  assert.equal(first.meta.bars, n);
  assert.equal(new Date(first.bars.t[n - 1] * 1000).toISOString(), "2025-03-12T15:00:00.000Z");
  for (let i = 1; i < n; i += 1) {
    assert.equal(first.bars.t[i] - first.bars.t[i - 1], HOUR, `hueco en la vela ${i}`);
  }
  for (let i = 0; i < n; i += 1) {
    const { o, h, l, c, v } = first.bars;
    assert.ok(o[i] > 0 && h[i] > 0 && l[i] > 0 && c[i] > 0, `precio positivo en vela ${i}`);
    assert.ok(h[i] >= Math.max(o[i], c[i]) && l[i] <= Math.min(o[i], c[i]), `OHLC coherente en vela ${i}`);
    assert.ok(v[i] > 0, `volumen positivo en vela ${i}`);
  }
  const closes = first.bars.c;
  const min = Math.min(...closes);
  const max = Math.max(...closes);
  const avg = closes.reduce((sum, value) => sum + value, 0) / n;
  assert.ok(min > 70_000 && max < 150_000, `rango de precios razonable: ${min}–${max}`);
  assert.ok(Math.abs(avg - 100_000) < 10_000, `precio medio cerca de 100 000: ${avg}`);

  assert.deepEqual(first.bars.t, second.bars.t);
  assert.deepEqual(first.bars.o, second.bars.o);
  assert.deepEqual(first.bars.h, second.bars.h);
  assert.deepEqual(first.bars.l, second.bars.l);
  assert.deepEqual(first.bars.c, second.bars.c);
  assert.deepEqual(first.bars.v, second.bars.v);
  assert.deepEqual(first.meta, second.meta);
  assert.notEqual(first.bars, second.bars, "cada llamada devuelve una copia nueva");
});
