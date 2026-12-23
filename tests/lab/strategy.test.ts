import { test } from "node:test";
import assert from "node:assert/strict";
import type { ChartBar } from "../../src/lib/chartTime.ts";
import type { WrunStrategyDef } from "../../src/lib/wrun/source.ts";
import { StrategyBroker, type BrokerProtection, type StrategyRunResult } from "../../src/lib/wrun/strategy.ts";

const BASE_TIME = 1_700_000_000;

function bar(i: number, open: number, high: number, low: number, close: number): ChartBar {
  const time = (BASE_TIME + i * 3600) as ChartBar["time"];
  return { time, raw: BASE_TIME + i * 3600, open, high, low, close, volume: 100 };
}

function flat(i: number, price = 100): ChartBar {
  return bar(i, price, price, price, price);
}

function cfg(overrides: Partial<WrunStrategyDef> = {}): WrunStrategyDef {
  return {
    initialCapital: 100_000,
    currency: "USD",
    commissionPercent: 0,
    slippageBps: 0,
    qtyType: "fixed",
    qtyValue: 10,
    pyramiding: 0,
    allowEntryIn: "both",
    maxDrawdownPercent: 0,
    processOrdersOnClose: false,
    ...overrides,
  };
}

function makeBroker(
  bars: ChartBar[],
  overrides: Partial<WrunStrategyDef> = {},
  protection?: BrokerProtection,
): StrategyBroker {
  return new StrategyBroker(cfg(overrides), bars, protection);
}

type Hook = (index: number, broker: StrategyBroker) => void;

/** Simula el bucle del motor: setMarket → beforeBar → onBar → afterBar. */
function run(broker: StrategyBroker, bars: ChartBar[], onBar?: Hook, beforeAfterBar?: Hook): void {
  for (let i = 0; i < bars.length; i += 1) {
    const b = bars[i];
    broker.setMarket(i, b);
    broker.beforeBar(i, b);
    onBar?.(i, broker);
    beforeAfterBar?.(i, broker);
    broker.afterBar(b);
  }
}

function approx(actual: number, expected: number, eps = 1e-6, message?: string): void {
  assert.ok(
    Number.isFinite(actual) && Math.abs(actual - expected) <= eps,
    `${message ?? "valor"}: esperado ${expected}, recibido ${actual}`,
  );
}

function only(result: StrategyRunResult, index = 0) {
  assert.ok(result.trades.length > index, `se esperaban al menos ${index + 1} trades, hay ${result.trades.length}`);
  return result.trades[index];
}

// Op 1: entrada. a = lado (>= 0 largo, < 0 corto), b = id, c = qtyMode, d = limit, e = stop.
function enterLong(broker: StrategyBroker, id: number, qtyMode = NaN): void {
  broker.command(1, 1, id, qtyMode, NaN, NaN, NaN, NaN, NaN);
}

function enterShort(broker: StrategyBroker, id: number, qtyMode = NaN): void {
  broker.command(1, -1, id, qtyMode, NaN, NaN, NaN, NaN, NaN);
}

// Op 2: salida. a = id, b = from, c = qty, d = limit, e = stop, f = profit, g = loss, h = trail.
function exitOrder(
  broker: StrategyBroker,
  id: number,
  from: number,
  qty: number,
  stop: number,
  profit = NaN,
  limit = NaN,
  trail = NaN,
): void {
  broker.command(2, id, from, qty, limit, stop, profit, NaN, trail);
}

/* ------------------------------ 1. Salida en vela de entrada ------------------------------ */

test("salida en la vela de entrada: stop tocado el mismo día cierra el trade", () => {
  const bars = [flat(0), bar(1, 100, 101, 94, 96)];
  const broker = makeBroker(bars);
  run(broker, bars, (i) => {
    if (i !== 0) return;
    enterLong(broker, 10, 10);
    exitOrder(broker, 1, 10, NaN, 95);
  });
  const result = broker.finish();
  assert.equal(result.trades.length, 1);
  const trade = only(result);
  assert.equal(trade.index, 1);
  assert.equal(trade.exitIndex, 1);
  assert.equal(trade.exitReason, "stop");
  approx(trade.exitPrice, 95, 1e-6, "precio de salida");
  assert.equal(result.openPosition, null);
  assert.equal(broker.hasPosition(), false);
});

test("salida en vela de entrada: pesimista, si toca stop y objetivo manda el stop", () => {
  const bars = [flat(0), bar(1, 100, 110, 94, 108)];
  const broker = makeBroker(bars);
  run(broker, bars, (i) => {
    if (i !== 0) return;
    enterLong(broker, 10, 10);
    exitOrder(broker, 1, 10, NaN, 95, 10);
  });
  const result = broker.finish();
  const trade = only(result);
  assert.equal(trade.exitReason, "stop");
  approx(trade.exitPrice, 95, 1e-6, "precio de salida");
});

/* ------------------------------ 2. exit.qty / porcentaje ------------------------------ */

test("exit.qty positivo: dos cierres parciales y la posición sigue viva", () => {
  const bars = [flat(0), bar(1, 100, 100, 94, 96), bar(2, 96, 96, 91, 92), flat(3, 92)];
  const broker = makeBroker(bars);
  run(broker, bars, (i) => {
    if (i !== 0) return;
    enterLong(broker, 10, 10);
    exitOrder(broker, 1, 10, 3, 95);
    exitOrder(broker, 2, 10, 3, 92);
  });
  const result = broker.finish();
  assert.equal(result.trades.length, 2);
  approx(only(result, 0).qty, 3, 1e-9, "qty parcial 1");
  approx(only(result, 1).qty, 3, 1e-9, "qty parcial 2");
  assert.equal(only(result, 0).exitReason, "stop");
  assert.equal(only(result, 1).exitReason, "stop");
  // La salida 2 seguía pendiente (la 1 se consumió) y disparó en la vela 2.
  assert.equal(only(result, 1).exitIndex, 2);
  assert.ok(result.openPosition, "la posición debe seguir abierta");
  approx(result.openPosition!.qty, 4, 1e-9, "remanente");
  assert.equal(broker.hasPosition(), true);
});

test("exit.qty igual a la posición: cierre total limpia la posición y las salidas pendientes", () => {
  const bars = [flat(0), bar(1, 100, 100, 94, 96), bar(2, 90, 90, 80, 85)];
  const broker = makeBroker(bars);
  run(broker, bars, (i) => {
    if (i !== 0) return;
    enterLong(broker, 10, 10);
    exitOrder(broker, 1, 10, 10, 95);
    exitOrder(broker, 2, 10, 10, 92);
  });
  const result = broker.finish();
  assert.equal(result.trades.length, 1);
  approx(only(result).qty, 10, 1e-9, "qty total");
  assert.equal(result.openPosition, null);
  assert.equal(broker.hasPosition(), false);
  // La vela 2 tocó 80: si la salida 2 siguiera pendiente habría otro trade.
  assert.equal(result.trades.length, 1);
});

test("exit.qty negativo: porcentaje de la posición", () => {
  const bars = [flat(0), bar(1, 100, 100, 94, 96), flat(2, 96)];
  const broker = makeBroker(bars);
  run(broker, bars, (i) => {
    if (i !== 0) return;
    enterLong(broker, 10, 10);
    exitOrder(broker, 1, 10, -40, 95);
  });
  const result = broker.finish();
  assert.equal(result.trades.length, 1);
  approx(only(result).qty, 4, 1e-9, "40 % de 10 unidades");
  assert.ok(result.openPosition);
  approx(result.openPosition!.qty, 6, 1e-9, "remanente");
});

/* ------------------------------ 3. Inversión conserva el stop nuevo ------------------------------ */

test("inversión: conserva las salidas .from de la nueva entrada y descarta las demás", () => {
  const bars = [flat(0), bar(1, 100, 101, 99, 100), bar(2, 100, 101, 99, 100), bar(3, 100, 106, 99, 105)];
  const broker = makeBroker(bars);
  let afterBar2Trades = -1;
  let afterBar2Position = false;
  run(
    broker,
    bars,
    (i) => {
      if (i === 0) {
        enterLong(broker, 100, 10);
        exitOrder(broker, 1, 100, NaN, 90);
      } else if (i === 1) {
        // Salida sin .from (se descarta) y salida de la nueva entrada short.
        exitOrder(broker, 3, 0, NaN, 101);
        exitOrder(broker, 2, 200, NaN, 105);
        enterShort(broker, 200, 10);
      }
    },
    (i) => {
      if (i === 2) {
        afterBar2Trades = broker.currentTrades();
        afterBar2Position = broker.hasPosition();
      }
    },
  );
  assert.equal(afterBar2Trades, 1, "solo el cierre por inversión");
  assert.equal(afterBar2Position, true, "el short debe seguir abierto en la vela 2");

  const result = broker.finish();
  assert.equal(result.trades.length, 2);
  assert.equal(only(result, 0).exitReason, "inversión");
  assert.equal(only(result, 0).side, "long");
  // El stop de la nueva entrada (105, corto) sigue vivo y dispara en la vela 3.
  assert.equal(only(result, 1).exitReason, "stop");
  assert.equal(only(result, 1).side, "short");
  assert.equal(only(result, 1).exitIndex, 3);
  assert.equal(only(result, 1).entryPrice, 100);
  approx(only(result, 1).exitPrice, 105, 1e-9, "stop nuevo");
  assert.equal(result.openPosition, null);
  assert.equal(result.fills.length, 4);
});

/* ------------------------------ 4. Drawdown porcentual ------------------------------ */

test("maxDrawdownPercent es el máximo independiente por vela (100 → 60 → 52.5 = 47.5 %)", () => {
  const bars = [flat(0, 1), flat(1, 1), bar(2, 1, 1, 0.6, 0.6), bar(3, 0.6, 0.6, 0.525, 0.525)];
  const broker = makeBroker(bars, { initialCapital: 100 });
  run(broker, bars, (i) => {
    if (i === 0) enterLong(broker, 1, 100);
  });
  const result = broker.finish();
  approx(result.stats.maxDrawdownPercent, 47.5, 1e-9, "drawdown porcentual");
  approx(result.stats.maxDrawdown, 47.5, 1e-9, "drawdown absoluto");
  approx(broker.currentEquity(), 52.5, 1e-9, "equity actual");
  assert.deepEqual(
    result.equity.map((v: number | null) => Number(v)),
    [100, 100, 60, 52.5],
  );
});

/* ------------------------------ Protección ------------------------------ */

test("protección: el stop de seguridad gana a un stop de estrategia más lejano y marca safety_stop", () => {
  const bars = [flat(0), bar(1, 100, 101, 99, 100), bar(2, 100, 100, 94, 96)];
  const broker = makeBroker(bars, { initialCapital: 10_000 }, { safetyStop: { mode: "pct", value: 5 } });
  let stopAtEntry = NaN;
  run(broker, bars, (i) => {
    if (i === 0) {
      enterLong(broker, 1, 10);
      exitOrder(broker, 2, 1, NaN, 90);
    } else if (i === 1) {
      stopAtEntry = broker.positionStop();
    }
  });
  approx(stopAtEntry, 95, 1e-9, "positionStop tras la entrada");
  const result = broker.finish();
  const trade = only(result);
  assert.equal(trade.exitReason, "safety_stop");
  approx(trade.exitPrice, 95, 1e-9, "precio de salida safety_stop");
  approx(trade.stopPrice ?? NaN, 95, 1e-9, "stopPrice");
  approx(trade.riskAmount ?? NaN, 50, 1e-9, "riskAmount");
  approx(trade.pnl, -50, 1e-9, "pnl");
  approx(trade.pnlR ?? NaN, -1, 1e-9, "pnlR");
  assert.equal(trade.sizedDown, false);
  assert.equal(broker.hasPosition(), false);
  assert.ok(Number.isNaN(broker.positionStop()));
});

test("protección: si el stop de la estrategia es más cercano, dispara el de la estrategia con 'stop'", () => {
  const bars = [flat(0), bar(1, 100, 101, 99, 100), bar(2, 100, 100, 96, 97)];
  const broker = makeBroker(bars, {}, { safetyStop: { mode: "pct", value: 5 } });
  run(broker, bars, (i) => {
    if (i !== 0) return;
    enterLong(broker, 1, 10);
    exitOrder(broker, 2, 1, NaN, 97);
  });
  const trade = only(broker.finish());
  assert.equal(trade.exitReason, "stop");
  approx(trade.exitPrice, 97, 1e-9, "precio de salida");
  approx(trade.stopPrice ?? NaN, 95, 1e-9, "stopPrice de seguridad anclado");
});

test("protección: tamaño por riesgo (riesgo / distancia al stop) y campos del trade", () => {
  const bars = [flat(0), bar(1, 100, 105, 99, 105)];
  const broker = makeBroker(
    bars,
    { initialCapital: 10_000, qtyType: "fixed", qtyValue: 1000 },
    { riskPct: 1, safetyStop: { mode: "pct", value: 5 } },
  );
  run(
    broker,
    bars,
    (i) => {
      if (i === 0) enterLong(broker, 1); // sin cantidad pedida: manda el riesgo
    },
    (i) => {
      if (i === 1) broker.closePositionAtMarket("cierre");
    },
  );
  const result = broker.finish();
  const trade = only(result);
  // equity 10.000 × 1 % = 100 de riesgo; distancia 5 → 20 unidades.
  approx(trade.qty, 20, 1e-9, "unidades por riesgo");
  approx(trade.entryPrice, 100, 1e-9, "entrada");
  approx(trade.exitPrice, 105, 1e-9, "salida");
  approx(trade.pnl, 100, 1e-9, "pnl");
  approx(trade.stopPrice ?? NaN, 95, 1e-9, "stopPrice");
  approx(trade.riskAmount ?? NaN, 100, 1e-9, "riskAmount");
  approx(trade.pnlR ?? NaN, 1, 1e-9, "pnlR");
  assert.equal(trade.sizedDown, false);
  assert.equal(result.openPosition, null);
});

test("protección: si el script pide cantidad, unidades = min(pedidas, riesgo, capital)", () => {
  const bars = [flat(0), bar(1, 100, 101, 99, 100)];
  const make = (qtyMode: number) => {
    const broker = makeBroker(
      bars,
      { initialCapital: 10_000, qtyType: "fixed", qtyValue: 1000 },
      { riskPct: 1, safetyStop: { mode: "pct", value: 5 } },
    );
    run(
      broker,
      bars,
      (i) => {
        if (i === 0) enterLong(broker, 1, qtyMode);
      },
      (i) => {
        if (i === 1) broker.closePositionAtMarket("cierre");
      },
    );
    return only(broker.finish()).qty;
  };
  approx(make(5), 5, 1e-9, "manda lo pedido");
  approx(make(500), 20, 1e-9, "manda el riesgo");
});

test("protección: sizedDown cuando el capital impide alcanzar el 80 % del riesgo objetivo", () => {
  const bars = [flat(0), bar(1, 100, 100.5, 99.95, 100.2)];
  const broker = makeBroker(
    bars,
    { initialCapital: 10_000, qtyType: "fixed", qtyValue: 1000 },
    { riskPct: 10, safetyStop: { mode: "pct", value: 0.1 } },
  );
  run(
    broker,
    bars,
    (i) => {
      if (i === 0) enterLong(broker, 1);
    },
    (i) => {
      if (i === 1) broker.closePositionAtMarket("cierre");
    },
  );
  const trade = only(broker.finish());
  // Stop a 0,1 % → distancia 0,1; con 10.000 de capital solo 100 unidades (10.000 $).
  approx(trade.qty, 100, 1e-6, "unidades limitadas por capital");
  approx(trade.stopPrice ?? NaN, 99.9, 1e-9, "stopPrice");
  approx(trade.riskAmount ?? NaN, 10, 1e-6, "riskAmount");
  assert.equal(trade.sizedDown, true);
  assert.equal(broker.hasPosition(), false);
});

test("protección: costes de medio spread separados del deslizamiento", () => {
  const bars = [flat(0), bar(1, 100, 100.5, 99.5, 100)];
  const broker = makeBroker(
    bars,
    { initialCapital: 100_000, commissionPercent: 0.1, slippageBps: 10, qtyType: "fixed", qtyValue: 10 },
    { halfSpreadBps: 20 },
  );
  run(
    broker,
    bars,
    (i) => {
      if (i === 0) enterLong(broker, 1, 10);
    },
    (i) => {
      if (i === 1) broker.closePositionAtMarket("cierre");
    },
  );
  const result = broker.finish();
  const trade = only(result);
  // Entrada: 100 × 1,001 × 1,002 = 100,3002; salida: 100 × 0,999 × 0,998 = 99,7002.
  approx(trade.entryPrice, 100.3002, 1e-9, "entrada con costes");
  approx(trade.exitPrice, 99.7002, 1e-9, "salida con costes");
  approx(broker.slippageCostTotal(), 2, 1e-9, "coste de deslizamiento");
  approx(broker.spreadCostTotal(), 4, 1e-9, "coste de spread");
  approx(broker.feesPaidTotal(), trade.fees, 1e-9, "comisiones");
  assert.ok(broker.feesPaidTotal() > 0);
  assert.notEqual(broker.slippageCostTotal(), broker.spreadCostTotal());
});

test("protección: allowedSide 'long' ignora las entradas short", () => {
  const bars = [flat(0), flat(1, 100)];
  const broker = makeBroker(bars, {}, { allowedSide: "long" });
  run(broker, bars, (i) => {
    if (i !== 0) return;
    enterShort(broker, 1, 10);
    enterLong(broker, 2, 10);
  });
  const result = broker.finish();
  assert.equal(result.fills.length, 1);
  assert.equal(result.fills[0].side, "buy");
  assert.equal(result.openPosition?.qty, 10);

  const shortOnly = makeBroker(bars, {}, { allowedSide: "long" });
  run(shortOnly, bars, (i) => {
    if (i === 0) enterShort(shortOnly, 1, 10);
  });
  assert.equal(shortOnly.hasPosition(), false);
  assert.equal(shortOnly.currentFills(), 0);
  assert.equal(shortOnly.finish().openPosition, null);
});

test("protección: stop de seguridad en la vela de entrada", () => {
  const bars = [flat(0), bar(1, 100, 101, 94, 96)];
  const broker = makeBroker(
    bars,
    { initialCapital: 10_000, qtyType: "fixed", qtyValue: 10 },
    { riskPct: 1, safetyStop: { mode: "pct", value: 5 } },
  );
  run(broker, bars, (i) => {
    if (i === 0) enterLong(broker, 1, 10);
  });
  const result = broker.finish();
  const trade = only(result);
  assert.equal(trade.index, 1);
  assert.equal(trade.exitIndex, 1);
  assert.equal(trade.exitReason, "safety_stop");
  approx(trade.exitPrice, 95, 1e-9, "salida");
  approx(trade.qty, 10, 1e-9, "unidades pedidas");
  approx(trade.stopPrice ?? NaN, 95, 1e-9, "stopPrice");
  approx(trade.riskAmount ?? NaN, 50, 1e-9, "riskAmount");
  approx(trade.pnlR ?? NaN, -1, 1e-9, "pnlR");
  assert.equal(result.openPosition, null);
  assert.equal(broker.hasPosition(), false);
  approx(broker.currentEquity(), 9950, 1e-9, "equity final");
});

test("protección: stop de seguridad en modo ATR y entrada bloqueada si el ATR no es finito", () => {
  const bars = [flat(0), bar(1, 100, 101, 99, 100), flat(2, 100)];
  const withAtr = makeBroker(bars, {}, { safetyStop: { mode: "atr", value: 2 }, atr: [NaN, 1.5, 1] });
  let stop = NaN;
  run(withAtr, bars, (i) => {
    if (i === 0) enterLong(withAtr, 1, 10);
    if (i === 1) stop = withAtr.positionStop();
  });
  approx(stop, 97, 1e-9, "stop ATR = 100 − 2 × 1,5");
  assert.equal(withAtr.hasPosition(), true);

  const withoutAtr = makeBroker(bars, {}, { safetyStop: { mode: "atr", value: 2 }, atr: [NaN, NaN, 1] });
  run(withoutAtr, bars, (i) => {
    if (i === 0) enterLong(withoutAtr, 1, 10);
  });
  assert.equal(withoutAtr.hasPosition(), false);
  assert.equal(withoutAtr.currentFills(), 0);
  assert.equal(withoutAtr.finish().openPosition, null);
});

test("closePositionAtMarket cierra la posición al cierre de la vela actual", () => {
  const bars = [flat(0), bar(1, 100, 101, 99, 102)];
  const broker = makeBroker(bars);
  let haltedBefore = true;
  let hasPosBefore = false;
  run(
    broker,
    bars,
    (i) => {
      if (i === 0) enterLong(broker, 1, 10);
    },
    (i) => {
      if (i !== 1) return;
      hasPosBefore = broker.hasPosition();
      haltedBefore = broker.isHalted();
      broker.closePositionAtMarket("fin");
      broker.closePositionAtMarket("fin"); // idempotente
    },
  );
  assert.equal(hasPosBefore, true);
  assert.equal(haltedBefore, false);
  const result = broker.finish();
  assert.equal(result.trades.length, 1);
  const trade = only(result);
  assert.equal(trade.exitReason, "fin");
  approx(trade.exitPrice, 102, 1e-9, "cierre a mercado");
  assert.equal(trade.exitIndex, 1);
  assert.equal(result.openPosition, null);
  assert.equal(broker.currentTrades(), 1);
  assert.equal(broker.currentFills(), 2);
});
