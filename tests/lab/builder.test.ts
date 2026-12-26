/// <reference types="node" />
import { test } from "node:test";
import assert from "node:assert/strict";
import { runLab } from "../../src/lib/lab/engine/index.ts";
import type { LabBars, LabExecution } from "../../src/lib/lab/engine/types.ts";
import {
  buildLocalStrategySource,
  defaultLocalStrategyConfig,
  executionFromLocalConfig,
  localStrategyMoneySummary,
  localTargetPricePct,
  templateFromLocalConfig,
  validateLocalStrategyConfig,
  type LocalStrategyConfig,
} from "../../src/lib/lab/builder.ts";
import { compileWrun } from "../../src/lib/wrun/compiler.ts";
import {
  deleteLocalStrategy,
  duplicateLocalStrategy,
  listLocalStrategies,
  saveLocalStrategy,
} from "../../src/lib/lab/localStrategies.ts";

const SLOW = { timeout: 60_000 };
const HOUR = 3600;
const BASE_TIME = 1_700_000_000;

function barsFrom(specs: Array<{ o: number; h: number; l: number; c: number }>): LabBars {
  return {
    t: specs.map((_, index) => BASE_TIME + index * HOUR),
    o: specs.map((s) => s.o),
    h: specs.map((s) => s.h),
    l: specs.map((s) => s.l),
    c: specs.map((s) => s.c),
    v: specs.map(() => 10),
  };
}

/** Escenario RSI: calentamiento plano, caída sostenida y rebote del 2,5 % por vela. */
function rsiScenario(): LabBars {
  const specs: Array<{ o: number; h: number; l: number; c: number }> = [];
  for (let i = 0; i < 20; i += 1) specs.push({ o: 100, h: 100, l: 100, c: 100 });
  let price = 100;
  for (let i = 0; i < 8; i += 1) {
    const next = price * 0.99;
    specs.push({ o: price, h: price, l: next, c: next });
    price = next;
  }
  for (let i = 0; i < 8; i += 1) {
    const next = price * 1.025;
    specs.push({ o: price, h: next, l: price, c: next });
    price = next;
  }
  return barsFrom(specs);
}

async function run(config: LocalStrategyConfig, bars: LabBars) {
  const template = templateFromLocalConfig({ id: "local-test", name: config.name, config });
  const execution: LabExecution = executionFromLocalConfig(config);
  return runLab({
    schemaVersion: 1,
    strategy: { id: template.id, version: template.version, source: template.source, params: {} },
    bars,
    execution,
    tradeFromBar: 0,
  });
}

test("builder: la configuración por defecto (RSI 30, margen 5 % × 10, stop 3 %, objetivo 50 % del margen) es válida", () => {
  const config = defaultLocalStrategyConfig();
  assert.deepEqual(validateLocalStrategyConfig(config), []);
  assert.equal(localTargetPricePct(config), 5, "50 % sobre el margen con 10x = 5 % de precio");
  const money = localStrategyMoneySummary(config);
  assert.equal(money.capital, 100);
  assert.equal(money.margin, 5);
  assert.equal(money.notional, 50);
  assert.equal(money.leverage, 10);
  assert.ok(Math.abs(money.riskAmount - 1.5) < 1e-9, "stop 3 % de 50 $ = 1,50 $");
  assert.ok(Math.abs(money.riskPct - 1.5) < 1e-9);
  assert.ok(Math.abs((money.targetAmount ?? 0) - 2.5) < 1e-9, "objetivo 5 % de 50 $ = 2,50 $");
  assert.ok(Math.abs((money.targetMarginPct ?? 0) - 50) < 1e-9);
  assert.ok(Math.abs((money.rewardRisk ?? 0) - 5 / 3) < 1e-9);
  const template = templateFromLocalConfig({ id: "local-rsi", name: config.name, config });
  assert.equal(template.family, "personalizada");
  assert.equal(template.execution.marginSizing?.capitalPct, 5);
  assert.equal(template.execution.marginSizing?.leverage, 10);
  assert.equal(template.execution.safetyStop.value, 3);
  assert.equal(template.params.length, 0);
  assert.match(template.rules.entry, /RSI\(14\) ≤ 30/);
  assert.match(template.rules.exit, /50 % sobre el margen/);
});

test("builder: valida rangos y coherencias en español", () => {
  const base = defaultLocalStrategyConfig();
  const withChange = (mutate: (config: LocalStrategyConfig) => void): string[] => {
    const config: LocalStrategyConfig = JSON.parse(JSON.stringify(base));
    mutate(config);
    return validateLocalStrategyConfig(config);
  };
  assert.match(withChange((c) => (c.name = "  ")).join(" "), /nombre/);
  assert.match(withChange((c) => (c.entry.rsiPeriod = 1)).join(" "), /Periodo del RSI/);
  assert.match(withChange((c) => (c.entry.rsiLevel = 120)).join(" "), /Nivel de sobreventa/);
  assert.match(withChange((c) => (c.exit.stopPct = 0)).join(" "), /Stop de seguridad/);
  assert.match(withChange((c) => (c.exit.stopPct = 80)).join(" "), /Stop de seguridad/);
  assert.match(withChange((c) => ((c.sizing as { leverage: number }).leverage = 0)).join(" "), /Apalancamiento/);
  assert.match(withChange((c) => ((c.sizing as { capitalPct: number }).capitalPct = 150)).join(" "), /Margen por operación/);
  assert.match(
    withChange((c) => {
      c.sizing = { mode: "risk", riskPct: 2.5 };
    }).join(" "),
    /Riesgo por operación/,
  );
  assert.match(
    withChange((c) => {
      c.sizing = { mode: "risk", riskPct: 1 };
    }).join(" "),
    /% del margen necesita tamaño por margen/,
  );
  assert.match(
    withChange((c) => {
      c.entry.kind = "ma_cross";
      c.entry.maFast = 50;
      c.entry.maSlow = 20;
    }).join(" "),
    /media rápida debe ser menor/,
  );
  assert.match(
    withChange((c) => {
      c.execution.commissionBps = 0;
      c.execution.halfSpreadBps = 0;
      c.execution.slippageBps = 0;
    }).join(" "),
    /costes deben ser mayores que cero/,
  );
});

test("builder: el código generado compila para RSI y para cruce de medias", SLOW, async () => {
  const rsi = buildLocalStrategySource(defaultLocalStrategyConfig());
  assert.match(rsi, /^\/\/@lang=wrun-ts/);
  const compiledRsi = await compileWrun(rsi);
  assert.ok(compiledRsi.wasmBytes.length > 0);

  const ma: LocalStrategyConfig = {
    ...defaultLocalStrategyConfig(),
    name: "Cruce EMA",
    entry: { ...defaultLocalStrategyConfig().entry, kind: "ma_cross", maFast: 20, maSlow: 50, trend: "ema", trendPeriod: 200 },
    side: "both",
    exit: { ...defaultLocalStrategyConfig().exit, targetEnabled: false, exitOnSignal: true, maxBars: 30 },
    sizing: { mode: "risk", riskPct: 1.5 },
    execution: { ...defaultLocalStrategyConfig().execution, maxDrawdownPercent: 20 },
  };
  assert.deepEqual(validateLocalStrategyConfig(ma), []);
  const compiledMa = await compileWrun(buildLocalStrategySource(ma));
  assert.ok(compiledMa.wasmBytes.length > 0);
});

test("builder: la estrategia de Teachme entra al tocar sobreventa y sale en el objetivo del 50 % del margen", SLOW, async () => {
  const config = defaultLocalStrategyConfig();
  const runResult = await run(config, rsiScenario());
  assert.ok(runResult.trades.length >= 1, "debe operar al tocar RSI ≤ 30");
  // En la caída compra al tocar 30 y el stop del 3 % corta; en el rebote entra
  // de nuevo y sale en el objetivo del 50 % sobre el margen (+5 % de precio).
  assert.ok(
    runResult.trades.some((item) => item.exitReason === "safety_stop"),
    "el stop del 3 % protege en la caída",
  );
  const trade = runResult.trades.find((item) => item.exitReason === "target");
  assert.ok(trade, "alguna operación sale en el objetivo +5 % de precio");
  assert.equal(trade.side, "long");
  // 50 $ de posición (5 $ de margen × 10) y beneficio ≈ 2,50 $ menos costes.
  assert.ok(trade.qty > 0.4 && trade.qty < 0.8, `unidades coherentes con 50 $ (${trade.qty})`);
  assert.ok(trade.pnl > 2.2 && trade.pnl < 2.6, `ganancia ≈ 2,50 $ menos costes (${trade.pnl})`);
  // El margen es el 5 % del capital de ese momento: tras el stop previo ronda 1,45 $.
  assert.ok(
    trade.riskAmount !== undefined && trade.riskAmount > 1.2 && trade.riskAmount < 1.6,
    `riesgo al stop ≈ 1,5 % del capital (${trade.riskAmount})`,
  );
  const entryEvent = runResult.events.find((event) => event.kind === "entry");
  assert.ok(entryEvent && entryEvent.kind === "entry");
  assert.deepEqual(entryEvent.margin, { capitalPct: 5, leverage: 10 });
  assert.ok(entryEvent.riskPct > 1.4 && entryEvent.riskPct < 1.6, "riesgo real ≈ 1,5 %");
});

test("builder: las tres variantes de entrada (tocar, cruce al alza y cruce a la baja) operan", SLOW, async () => {
  const bars = rsiScenario();
  const results: Record<string, { trades: number; firstEntryBar: number }> = {};
  for (const mode of ["below", "cross_up", "cross_down"] as const) {
    const config = defaultLocalStrategyConfig();
    config.entry.rsiMode = mode;
    const runResult = await run(config, bars);
    const entry = runResult.events.find((event) => event.kind === "entry");
    results[mode] = {
      trades: runResult.trades.length,
      firstEntryBar: entry && entry.kind === "entry" ? entry.bar : -1,
    };
  }
  assert.ok(results.below.trades >= 1, "tocar 30 opera");
  assert.ok(results.cross_down.trades >= 1, "cruce a la baja de 30 opera");
  assert.ok(results.cross_up.trades >= 1, "cruce al alza de 30 opera");
  assert.ok(
    results.below.firstEntryBar > 0 && results.cross_up.firstEntryBar > 0,
    "las tres variantes registran entrada",
  );
  assert.ok(
    results.below.firstEntryBar <= results.cross_up.firstEntryBar,
    "tocar sobreventa entra antes o igual que esperar a que cruce al alza",
  );
});

test("builder: stop del 3 % y liquidación con margen", SLOW, async () => {
  const config = defaultLocalStrategyConfig();
  const specs: Array<{ o: number; h: number; l: number; c: number }> = [];
  for (let i = 0; i < 20; i += 1) specs.push({ o: 100, h: 100, l: 100, c: 100 });
  let price = 100;
  for (let i = 0; i < 8; i += 1) {
    const next = price * 0.99;
    specs.push({ o: price, h: price, l: next, c: next });
    price = next;
  }
  // Desplome fuerte tras la entrada: toca stop del 3 % (la liquidación al 10 % queda detrás).
  specs.push({ o: price, h: price, l: price * 0.95, c: price * 0.95 });
  specs.push({ o: price * 0.95, h: price * 0.95, l: price * 0.95, c: price * 0.95 });
  const stopped = await run(config, barsFrom(specs));
  assert.ok(stopped.trades.length >= 1);
  assert.equal(stopped.trades[0].exitReason, "safety_stop");
  assert.ok(
    stopped.trades[0].pnl < -1.3 && stopped.trades[0].pnl > -1.8,
    `pierde ≈ 1,50 $ + costes (${stopped.trades[0].pnl})`,
  );
});

test("builder: con stop 3 % y 10x, una caída del 12 % en una vela sin gap cierra por stop, no por liquidación", SLOW, async () => {
  const config = defaultLocalStrategyConfig();
  const specs: Array<{ o: number; h: number; l: number; c: number }> = [];
  for (let i = 0; i < 20; i += 1) specs.push({ o: 100, h: 100, l: 100, c: 100 });
  let price = 100;
  for (let i = 0; i < 8; i += 1) {
    const next = price * 0.99;
    specs.push({ o: price, h: price, l: next, c: next });
    price = next;
  }
  // Vela que abre por encima del stop y del precio de liquidación, pero cae un 12 %.
  specs.push({ o: price, h: price, l: price * 0.88, c: price * 0.9 });
  specs.push({ o: price * 0.9, h: price * 0.9, l: price * 0.9, c: price * 0.9 });
  const runResult = await run(config, barsFrom(specs));
  assert.ok(runResult.trades.length >= 1);
  assert.equal(runResult.trades[0].exitReason, "safety_stop");
  assert.ok(!runResult.trades.some((trade) => trade.exitReason === "liquidation"));
});

test("builder: el almacén local guarda, edita, duplica y elimina en wata.lab.ui.v1", () => {
  const store = new Map<string, string>();
  const fakeStorage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => store.clear(),
    key: () => null,
    length: 0,
  };
  const previous = (globalThis as { localStorage?: unknown }).localStorage;
  (globalThis as { localStorage?: unknown }).localStorage = fakeStorage;
  try {
    const config = defaultLocalStrategyConfig();
    assert.throws(() => saveLocalStrategy({ config: { ...config, name: "  " } }), /nombre/);
    const first = saveLocalStrategy({ config, now: "2026-12-24T10:00:00.000Z" });
    assert.equal(first.id, "local-reversion-rsi-10x");
    assert.equal(first.name, "Reversión RSI 10x");
    assert.ok(store.has("wata.lab.ui.v1"), "se guarda en la clave de UI del Laboratorio");
    assert.equal(listLocalStrategies().length, 1);
    const edited = saveLocalStrategy({
      id: first.id,
      config: { ...first.config, name: "RSI 10x editada", entry: { ...first.config.entry, rsiMode: "cross_up" } },
      now: "2026-12-24T11:00:00.000Z",
    });
    assert.equal(edited.id, first.id, "editar conserva el id");
    assert.equal(edited.createdAt, first.createdAt);
    assert.equal(edited.updatedAt, "2026-12-24T11:00:00.000Z");
    assert.equal(listLocalStrategies().length, 1);
    const copy = duplicateLocalStrategy(first.id);
    assert.ok(copy);
    assert.notEqual(copy.id, first.id);
    assert.match(copy.name, /\(copia\)/);
    assert.equal(listLocalStrategies().length, 2);
    deleteLocalStrategy(first.id);
    assert.equal(listLocalStrategies().length, 1);
    assert.equal(listLocalStrategies()[0].id, copy.id);
  } finally {
    (globalThis as { localStorage?: unknown }).localStorage = previous;
  }
});

test("builder: el redondeo y la descripción del tamaño para la ficha", () => {
  const config = defaultLocalStrategyConfig();
  const template = templateFromLocalConfig({ id: "local-teachme", name: config.name, config });
  assert.match(template.rules.stop, /3 % desde la entrada/);
  assert.match(template.rules.exit, /objetivo 5 % de precio \(50 % sobre el margen\)/);
  const riskConfig: LocalStrategyConfig = {
    ...config,
    sizing: { mode: "risk", riskPct: 1 },
    exit: { ...config.exit, targetEnabled: false },
  };
  assert.deepEqual(validateLocalStrategyConfig(riskConfig), []);
  assert.equal(localTargetPricePct(riskConfig), null);
  const riskTemplate = templateFromLocalConfig({ id: "local-risk", name: "Riesgo", config: riskConfig });
  assert.equal(riskTemplate.execution.marginSizing, undefined);
  assert.equal(riskTemplate.execution.riskPct, 1);
  assert.match(riskTemplate.rules.exit, /solo stop de seguridad/);
});

test("builder: conserva initialCapital, sanitiza saltos de línea, valida maKind/rsiExitLevel y acota resumen", SLOW, async () => {
  const config = defaultLocalStrategyConfig();
  config.execution.initialCapital = 500;
  config.name = "Línea 1\nstrategy.short('evil').send();";
  config.entry.trend = "ema";
  config.entry.trendPeriod = 10;

  const template = templateFromLocalConfig({ id: "local-cap", name: config.name, config });
  assert.equal(template.execution.initialCapital, 500);

  // El nombre con salto de línea no rompe el comentario de cabecera y compila en wrun-ts.
  const source = buildLocalStrategySource(config);
  const headerLine = source.split("\n")[1];
  assert.match(headerLine, /^\/\/ Línea 1 strategy\.short\('evil'\)\.send\(\);$/);
  assert.match(source, /output\("tendencia", line, overlay, \{ color: "#F59E0B", width: 1\.5/);
  // tendencia.update(cierre) debe ejecutarse antes del return de calentamiento del RSI.
  assert.ok(
    source.indexOf("tendencia.update(cierre)") < source.indexOf("if (isNaN(valor)) return;"),
    "RSI actualiza filtro de tendencia antes del return de calentamiento",
  );
  const compiledRsi = await compileWrun(source);
  assert.ok(compiledRsi.wasmBytes.length > 0);

  // MA cross con filtro de tendencia y exitOnSignal con rsiExitLevel fuera de rango:
  // rsiExitLevel no se valida en ma_cross, y maKind se valida siempre.
  const maConfig: LocalStrategyConfig = {
    ...defaultLocalStrategyConfig(),
    entry: {
      ...defaultLocalStrategyConfig().entry,
      kind: "ma_cross",
      maKind: "ema",
      maFast: 5,
      maSlow: 15,
      trend: "sma",
      trendPeriod: 20,
    },
    side: "both",
    exit: {
      ...defaultLocalStrategyConfig().exit,
      targetEnabled: false,
      exitOnSignal: true,
      rsiExitLevel: 10,
    },
  };
  assert.deepEqual(validateLocalStrategyConfig(maConfig), []);
  const maSource = buildLocalStrategySource(maConfig);
  assert.match(maSource, /output\("tendencia", line, overlay, \{ color: "#F59E0B", width: 1\.5/);
  assert.ok(
    maSource.indexOf("tendencia.update(cierre)") <
      maSource.indexOf("if (isNaN(valorRapida) || isNaN(valorLenta)) return;"),
    "MA cross actualiza filtro de tendencia antes del return de calentamiento",
  );
  const compiledMa = await compileWrun(maSource);
  assert.ok(compiledMa.wasmBytes.length > 0);

  const badMaKind: LocalStrategyConfig = {
    ...maConfig,
    entry: { ...maConfig.entry, maKind: "wma" as unknown as "ema" },
    exit: { ...maConfig.exit, exitOnSignal: false },
  };
  assert.match(validateLocalStrategyConfig(badMaKind).join(" "), /Tipo de media no válido/);

  // Guardas de división por cero y topes en localTargetPricePct y localStrategyMoneySummary.
  const zeroLev: LocalStrategyConfig = {
    ...defaultLocalStrategyConfig(),
    sizing: { mode: "margin", capitalPct: 5, leverage: 0 },
  };
  assert.equal(localTargetPricePct(zeroLev), null);
  const zeroLevMoney = localStrategyMoneySummary(zeroLev);
  assert.equal(zeroLevMoney.notional, 0);
  assert.equal(zeroLevMoney.riskAmount, 0);

  // En modo margen, si el stop supera 100/leverage, la pérdida máxima se acota a la garantía (margin).
  const wideStopMargin: LocalStrategyConfig = {
    ...defaultLocalStrategyConfig(),
    sizing: { mode: "margin", capitalPct: 5, leverage: 10 },
    exit: { ...defaultLocalStrategyConfig().exit, stopPct: 20 },
  };
  assert.deepEqual(validateLocalStrategyConfig(wideStopMargin), []);
  const wideMoney = localStrategyMoneySummary(wideStopMargin);
  assert.equal(wideMoney.margin, 5);
  assert.equal(wideMoney.riskAmount, 5, "riesgo acotado a la garantía aportada");

  // En modo riesgo, el nocional se acota al capital y stopPct = 0 no produce Infinity/NaN.
  const tightRisk: LocalStrategyConfig = {
    ...defaultLocalStrategyConfig(),
    sizing: { mode: "risk", riskPct: 2 },
    exit: { ...defaultLocalStrategyConfig().exit, targetEnabled: false, stopPct: 0.5 },
  };
  const tightMoney = localStrategyMoneySummary(tightRisk);
  assert.equal(tightMoney.notional, 100, "nocional acotado al capital en modo riesgo");
  assert.ok(Math.abs(tightMoney.riskAmount - 0.5) < 1e-9);

  const zeroStopRisk: LocalStrategyConfig = {
    ...tightRisk,
    exit: { ...tightRisk.exit, stopPct: 0 },
  };
  const zeroStopMoney = localStrategyMoneySummary(zeroStopRisk);
  assert.equal(zeroStopMoney.notional, null);
  assert.equal(zeroStopMoney.riskAmount, 0);
});
