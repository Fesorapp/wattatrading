import { test } from "node:test";
import assert from "node:assert/strict";
import {
  computeMetrics,
  meanStepSeconds,
  medianStepSeconds,
  type LabMetricsInput,
} from "../../src/lib/lab/engine/metrics.ts";
import type { LabTrade } from "../../src/lib/lab/engine/types.ts";

function approx(actual: number | null, expected: number, eps = 1e-6, message?: string): void {
  assert.ok(
    actual !== null && Number.isFinite(actual) && Math.abs(actual - expected) <= eps,
    `${message ?? "valor"}: esperado ${expected}, recibido ${actual}`,
  );
}

function makeTrade(partial: Partial<LabTrade> & { pnl: number }): LabTrade {
  const entryTime = 1_700_000_000;
  const exitTime = entryTime + 7200;
  return {
    entryBar: 0,
    exitBar: 2,
    entryTime,
    exitTime,
    side: "long",
    qty: 1,
    entryPrice: 100,
    exitPrice: 100,
    stopPrice: 95,
    riskAmount: 5,
    pnl: 0,
    pnlR: 0,
    fees: 0,
    exitReason: "signal",
    sizedDown: false,
    ...partial,
  };
}

function makeInput(overrides: Partial<LabMetricsInput> = {}): LabMetricsInput {
  return {
    bars: { t: [1_700_000_000, 1_700_003_600, 1_700_007_200], o: [100, 100, 100], c: [100, 100, 100] },
    tradeFromBar: 0,
    initialCapital: 1000,
    commissionBps: 5,
    halfSpreadBps: 1,
    slippageBps: 2,
    equity: [1000],
    drawdownPct: [0],
    trades: [],
    exposureBars: 0,
    evaluatedBars: 1,
    feesPaid: 0,
    spreadCost: 0,
    slippageCost: 0,
    halted: false,
    positionOpenAtEnd: false,
    ...overrides,
  };
}

test("drawdown 100 → 60 → 52.5 = 47,5 % con pico y valle", () => {
  const { metrics } = computeMetrics(
    makeInput({
      initialCapital: 100,
      bars: { t: [10, 20, 30], o: [100, 100, 100], c: [100, 200, 300] },
      equity: [100, 60, 52.5],
      drawdownPct: [0, 40, 47.5],
      evaluatedBars: 3,
    }),
  );
  approx(metrics.maxDrawdownPct, 47.5, 1e-9, "maxDrawdownPct");
  approx(metrics.maxDrawdownAbs, 47.5, 1e-9, "maxDrawdownAbs");
  assert.equal(metrics.maxDrawdownStartBar, 0);
  assert.equal(metrics.maxDrawdownEndBar, 2);
  assert.equal(metrics.maxDrawdownStartTime, 10);
  assert.equal(metrics.maxDrawdownEndTime, 30);
  approx(metrics.finalEquity, 52.5, 1e-9, "finalEquity");
  approx(metrics.netPnl, -47.5, 1e-9, "netPnl");
  approx(metrics.returnPct, -47.5, 1e-9, "returnPct");
});

test("drawdown con pico intermedio: el pico previo al valle es el máximo corrido", () => {
  const dd = ((110 - 60) / 110) * 100;
  const { metrics } = computeMetrics(
    makeInput({
      initialCapital: 100,
      bars: { t: [10, 20, 30], o: [100, 100, 100], c: [100, 200, 300] },
      equity: [100, 110, 60],
      drawdownPct: [0, 0, dd],
      evaluatedBars: 3,
    }),
  );
  approx(metrics.maxDrawdownPct, dd, 1e-9, "maxDrawdownPct");
  approx(metrics.maxDrawdownAbs, 50, 1e-9, "maxDrawdownAbs en dinero");
  assert.equal(metrics.maxDrawdownStartBar, 1);
  assert.equal(metrics.maxDrawdownEndBar, 2);
  assert.equal(metrics.maxDrawdownStartTime, 20);
  assert.equal(metrics.maxDrawdownEndTime, 30);
});

test("drawdown con tradeFromBar suma el desplazamiento absoluto de las barras", () => {
  const { metrics } = computeMetrics(
    makeInput({
      initialCapital: 100,
      tradeFromBar: 5,
      bars: { t: [1, 2, 3, 4, 5, 6, 7, 8], o: [1, 1, 1, 1, 1, 1, 1, 1], c: [1, 1, 1, 1, 1, 1, 1, 1] },
      equity: [100, 60],
      drawdownPct: [0, 40],
      evaluatedBars: 2,
    }),
  );
  approx(metrics.maxDrawdownPct, 40, 1e-9, "maxDrawdownPct");
  approx(metrics.maxDrawdownAbs, 40, 1e-9, "maxDrawdownAbs");
  assert.equal(metrics.maxDrawdownStartBar, 5);
  assert.equal(metrics.maxDrawdownEndBar, 6);
  assert.equal(metrics.maxDrawdownStartTime, 6);
  assert.equal(metrics.maxDrawdownEndTime, 7);
});

test("sin drawdown las barras del máximo son null", () => {
  const { metrics } = computeMetrics(
    makeInput({ equity: [1000, 1010], drawdownPct: [0, 0], evaluatedBars: 2 }),
  );
  approx(metrics.maxDrawdownPct, 0, 1e-9, "maxDrawdownPct");
  approx(metrics.maxDrawdownAbs, 0, 1e-9, "maxDrawdownAbs");
  assert.equal(metrics.maxDrawdownStartBar, null);
  assert.equal(metrics.maxDrawdownEndBar, null);
  assert.equal(metrics.maxDrawdownStartTime, null);
  assert.equal(metrics.maxDrawdownEndTime, null);
});

test("profit factor normal, win rate, medias y expectancyR", () => {
  const trades = [
    makeTrade({ pnl: 100, pnlR: 2 }),
    makeTrade({ pnl: -50, pnlR: -1 }),
    makeTrade({ pnl: 20, pnlR: 0.8 }),
    makeTrade({ pnl: -10, pnlR: -0.5 }),
  ];
  const { metrics, flags, warnings } = computeMetrics(
    makeInput({
      equity: [1000, 1060],
      drawdownPct: [0, 0],
      evaluatedBars: 2,
      trades,
    }),
  );
  approx(metrics.grossProfit, 120, 1e-9, "grossProfit");
  approx(metrics.grossLoss, -60, 1e-9, "grossLoss");
  approx(metrics.profitFactor, 2, 1e-9, "profitFactor");
  assert.equal(metrics.trades, 4);
  assert.equal(metrics.wins, 2);
  assert.equal(metrics.losses, 2);
  assert.equal(metrics.breakeven, 0);
  approx(metrics.winRatePct, 50, 1e-9, "winRatePct");
  approx(metrics.avgWin, 60, 1e-9, "avgWin");
  approx(metrics.avgLoss, -30, 1e-9, "avgLoss");
  approx(metrics.expectancy, 15, 1e-9, "expectancy");
  approx(metrics.expectancyR, 0.325, 1e-9, "expectancyR");
  approx(metrics.avgDurationBars, 2, 1e-9, "avgDurationBars");
  approx(metrics.avgDurationHours, 2, 1e-9, "avgDurationHours");
  approx(metrics.finalEquity, 1060, 1e-9, "finalEquity");
  approx(metrics.netPnl, 60, 1e-9, "netPnl");
  approx(metrics.returnPct, 6, 1e-9, "returnPct");
  assert.equal(metrics.status, "insufficient_sample");
  assert.ok(flags.includes("insufficient_sample"));
  assert.ok(!flags.includes("pf_infinite"));
  assert.ok(!flags.includes("short_sample"));
  assert.ok(warnings.some((warning) => warning.includes("Muestra insuficiente")));
});

test("profit factor sin pérdidas: null y flag pf_infinite", () => {
  const trades = [makeTrade({ pnl: 10, pnlR: 1 }), makeTrade({ pnl: 20, pnlR: 2 })];
  const { metrics, flags, warnings } = computeMetrics(
    makeInput({ equity: [1000, 1030], drawdownPct: [0, 0], evaluatedBars: 2, trades }),
  );
  assert.equal(metrics.profitFactor, null);
  assert.equal(metrics.grossProfit, 30);
  assert.equal(metrics.grossLoss, 0);
  assert.equal(metrics.avgLoss, null);
  approx(metrics.avgWin, 15, 1e-9, "avgWin");
  approx(metrics.winRatePct, 100, 1e-9, "winRatePct");
  approx(metrics.expectancyR, 1.5, 1e-9, "expectancyR");
  assert.ok(flags.includes("pf_infinite"));
  assert.ok(warnings.some((warning) => warning.includes("factor de beneficio es infinito")));
  assert.equal(metrics.status, "insufficient_sample");
});

test("breakeven con tolerancia 1e-9 no cuenta como ganancia ni pérdida", () => {
  const trades = [makeTrade({ pnl: 0 }), makeTrade({ pnl: 1e-12 }), makeTrade({ pnl: -1e-12 })];
  const { metrics, flags } = computeMetrics(
    makeInput({ equity: [1000], drawdownPct: [0], evaluatedBars: 1, trades }),
  );
  assert.equal(metrics.trades, 3);
  assert.equal(metrics.wins, 0);
  assert.equal(metrics.losses, 0);
  assert.equal(metrics.breakeven, 3);
  assert.equal(metrics.grossProfit, 0);
  assert.equal(metrics.grossLoss, 0);
  assert.equal(metrics.profitFactor, 0);
  assert.equal(metrics.avgWin, null);
  assert.equal(metrics.avgLoss, null);
  approx(metrics.winRatePct, 0, 1e-9, "winRatePct");
  assert.ok(!flags.includes("pf_infinite"));
});

test("sin operaciones: todo null, sin pf_infinite y equity vacía = capital inicial", () => {
  const { metrics, flags } = computeMetrics(
    makeInput({ equity: [], drawdownPct: [], evaluatedBars: 0, initialCapital: 5000 }),
  );
  assert.equal(metrics.trades, 0);
  assert.equal(metrics.profitFactor, null);
  assert.equal(metrics.winRatePct, null);
  assert.equal(metrics.avgWin, null);
  assert.equal(metrics.avgLoss, null);
  assert.equal(metrics.expectancy, null);
  assert.equal(metrics.expectancyR, null);
  assert.equal(metrics.avgDurationBars, null);
  assert.equal(metrics.avgDurationHours, null);
  approx(metrics.finalEquity, 5000, 1e-9, "finalEquity");
  approx(metrics.netPnl, 0, 1e-9, "netPnl");
  approx(metrics.exposurePct, 0, 1e-9, "exposurePct");
  assert.ok(flags.includes("insufficient_sample"));
  assert.ok(!flags.includes("pf_infinite"));
  assert.ok(!flags.includes("sizedDown"));
  assert.equal(metrics.status, "insufficient_sample");
});

test("buy & hold bruto y neto del tramo evaluado con los mismos costes", () => {
  const { metrics } = computeMetrics(
    makeInput({
      tradeFromBar: 1,
      bars: { t: [10, 20, 30], o: [50, 100, 120], c: [60, 105, 110] },
      equity: [1000, 1000],
      drawdownPct: [0, 0],
      evaluatedBars: 2,
    }),
  );
  approx(metrics.buyHoldGrossPct, 10, 1e-9, "buyHoldGrossPct");
  const costBps = 1 + 2;
  const commBps = 5;
  const entry = 100 * (1 + costBps / 10_000) * (1 + commBps / 10_000);
  const exit = 110 * (1 - costBps / 10_000) * (1 - commBps / 10_000);
  approx(metrics.buyHoldNetPct, (exit / entry - 1) * 100, 1e-9, "buyHoldNetPct");
  assert.ok(metrics.buyHoldNetPct < metrics.buyHoldGrossPct);
});

test("exposurePct y costes informados", () => {
  const { metrics } = computeMetrics(
    makeInput({
      exposureBars: 1,
      evaluatedBars: 4,
      feesPaid: 12.5,
      spreadCost: 3.25,
      slippageCost: 6.5,
    }),
  );
  approx(metrics.exposurePct, 25, 1e-9, "exposurePct");
  assert.equal(metrics.feesPaid, 12.5);
  assert.equal(metrics.spreadCost, 3.25);
  assert.equal(metrics.slippageCost, 6.5);
  assert.equal(metrics.bars, 4);
});

test("muestra insuficiente, muestra corta y muestra suficiente (intradía y diario)", () => {
  const make = (count: number, stepSeconds: number) => {
    const trades = Array.from({ length: count }, (_, index) =>
      makeTrade({ pnl: index % 2 === 0 ? 10 : -5, pnlR: index % 2 === 0 ? 1 : -0.5 }),
    );
    const bars = {
      t: [0, stepSeconds, stepSeconds * 2],
      o: [100, 100, 100],
      c: [100, 100, 100],
    };
    return computeMetrics(
      makeInput({
        bars,
        equity: [1000, 1100],
        drawdownPct: [0, 0],
        evaluatedBars: 3,
        trades,
      }),
    );
  };

  const nine = make(9, 3600);
  assert.equal(nine.metrics.status, "insufficient_sample");
  assert.ok(nine.flags.includes("insufficient_sample"));
  assert.ok(!nine.flags.includes("short_sample"));
  assert.ok(nine.warnings.some((warning) => warning.includes("menos de 10")));

  const tenHourly = make(10, 3600);
  assert.equal(tenHourly.metrics.status, "ok");
  assert.ok(!tenHourly.flags.includes("insufficient_sample"));
  assert.ok(tenHourly.flags.includes("short_sample"));
  assert.ok(tenHourly.warnings.some((warning) => warning.includes("Muestra corta")));

  const ninetyNineHourly = make(99, 3600);
  assert.ok(ninetyNineHourly.flags.includes("short_sample"));
  const hundredHourly = make(100, 3600);
  assert.ok(!hundredHourly.flags.includes("short_sample"));
  assert.ok(!hundredHourly.flags.includes("insufficient_sample"));
  assert.deepEqual(hundredHourly.warnings, []);

  const tenDaily = make(10, 86400);
  assert.ok(tenDaily.flags.includes("short_sample"));
  const twentyNineDaily = make(29, 86400);
  assert.ok(twentyNineDaily.flags.includes("short_sample"));
  const thirtyDaily = make(30, 86400);
  assert.ok(!thirtyDaily.flags.includes("short_sample"));
  assert.deepEqual(thirtyDaily.warnings, []);
});

test("flag sizedDown: más del 20 % de operaciones reducidas por capital", () => {
  const make = (sizedDownCount: number) => {
    const trades = Array.from({ length: 5 }, (_, index) =>
      makeTrade({ pnl: index % 2 === 0 ? 10 : -5, sizedDown: index < sizedDownCount }),
    );
    return computeMetrics(makeInput({ trades, equity: [1000, 1025], drawdownPct: [0, 0], evaluatedBars: 2 }));
  };
  const exact = make(1); // 20 % justo: no dispara
  assert.equal(exact.metrics.tradesSizedDown, 1);
  assert.ok(!exact.flags.includes("sizedDown"));
  const over = make(2); // 40 %
  assert.equal(over.metrics.tradesSizedDown, 2);
  assert.ok(over.flags.includes("sizedDown"));
  assert.ok(over.warnings.some((warning) => warning.includes("20 %")));
});

test("halted manda en el estado aunque haya muestra insuficiente", () => {
  const { metrics, flags, warnings } = computeMetrics(
    makeInput({
      halted: true,
      trades: [makeTrade({ pnl: -50, pnlR: -1 }), makeTrade({ pnl: -40, pnlR: -0.8 })],
      equity: [1000, 910],
      drawdownPct: [0, 9],
      evaluatedBars: 2,
    }),
  );
  assert.equal(metrics.status, "halted");
  assert.ok(flags.includes("halted"));
  assert.ok(flags.includes("insufficient_sample"));
  assert.ok(warnings.some((warning) => warning.includes("límite de caída máxima")));
});

test("posición abierta al final: flag y aviso", () => {
  const { flags, warnings } = computeMetrics(makeInput({ positionOpenAtEnd: true }));
  assert.ok(flags.includes("position_open_at_end"));
  assert.ok(warnings.some((warning) => warning.includes("seguía abierta al final")));
});

test("Sharpe: null con pocos puntos o desviación cero y valor informativo con retornos", () => {
  const two = computeMetrics(makeInput({ equity: [1000, 1010], drawdownPct: [0, 0], evaluatedBars: 2 }));
  assert.equal(two.metrics.sharpe, null);
  const flat = computeMetrics(
    makeInput({
      bars: { t: [0, 3600, 7200], o: [100, 100, 100], c: [100, 100, 100] },
      equity: [1000, 1000, 1000],
      drawdownPct: [0, 0, 0],
      evaluatedBars: 3,
    }),
  );
  assert.equal(flat.metrics.sharpe, null);

  const equity = [1000, 1010, 1005];
  const res = computeMetrics(
    makeInput({
      bars: { t: [0, 3600, 7200], o: [100, 100, 100], c: [100, 100, 100] },
      equity,
      drawdownPct: [0, 0, (5 / 1010) * 100],
      evaluatedBars: 3,
    }),
  );
  const returns = [(1010 - 1000) / 1000, (1005 - 1010) / 1010];
  const mean = (returns[0] + returns[1]) / 2;
  const variance = (returns.reduce((sum, value) => sum + (value - mean) ** 2, 0) / 1);
  const expected = (mean / Math.sqrt(variance)) * Math.sqrt(365.25 * 24);
  approx(res.metrics.sharpe, expected, 1e-9, "sharpe");
});

test("meanStepSeconds usa el tramo evaluado y cae al tramo completo si hace falta", () => {
  const t = [0, 3600, 7200, 10800, 18000];
  approx(meanStepSeconds(t, 0), 4500, 1e-9, "paso medio completo");
  approx(meanStepSeconds(t, 3), 7200, 1e-9, "paso medio del tramo");
  assert.equal(meanStepSeconds([0], 0), 0);
});

test("medianStepSeconds ignora huecos de fin de semana en forex 5m y estabiliza el Sharpe", () => {
  // 5 velas de 5m + hueco de fin de semana de 48h + 5 velas de 5m.
  const t: number[] = [];
  let cur = 1_700_000_000;
  for (let i = 0; i < 6; i += 1) {
    t.push(cur);
    cur += 300;
  }
  cur += 48 * 3600;
  for (let i = 0; i < 6; i += 1) {
    t.push(cur);
    cur += 300;
  }
  approx(medianStepSeconds(t, 0), 300, 1e-9, "mediana 5m sin distorsión por fin de semana");
  assert.ok(meanStepSeconds(t, 0) > 10_000, "la media sí se distorsionaba por el hueco");
  assert.equal(medianStepSeconds([0], 0), 0);

  const equity = t.map((_, idx) => 1000 + (idx % 2 === 0 ? idx * 2 : idx * 2 - 1));
  const continuousT = t.map((_, idx) => 1_700_000_000 + idx * 300);
  const withGap = computeMetrics(
    makeInput({
      bars: { t, o: t.map(() => 100), c: t.map(() => 100) },
      equity,
      drawdownPct: equity.map(() => 0),
      evaluatedBars: t.length,
    }),
  );
  const withoutGap = computeMetrics(
    makeInput({
      bars: { t: continuousT, o: t.map(() => 100), c: t.map(() => 100) },
      equity,
      drawdownPct: equity.map(() => 0),
      evaluatedBars: t.length,
    }),
  );
  approx(withGap.metrics.sharpe, withoutGap.metrics.sharpe!, 1e-9, "Sharpe idéntico con hueco de fin de semana");
});
