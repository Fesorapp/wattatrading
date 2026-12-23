/// <reference types="node" />
import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_LIQ_HEATMAP,
  buildLiquidationHeatmap,
  liquidationPrice,
  longShareFor,
  type LiquidationHeatmapConfig,
} from "../../src/lib/liquidationHeatmap.ts";
import type { ChartBar } from "../../src/lib/chartTime.ts";

const T0 = 1_700_000_000;

function must<T>(value: T | null, message = "resultado nulo"): T {
  if (value === null) throw new Error(message);
  return value;
}

function makeBars(
  count: number,
  priceAt: (i: number) => { open: number; high: number; low: number; close: number },
  oiAt?: (i: number) => number | undefined,
  volume = 1000,
): ChartBar[] {
  const bars: ChartBar[] = [];
  for (let i = 0; i < count; i += 1) {
    const ohlc = priceAt(i);
    const oi = oiAt ? oiAt(i) : undefined;
    bars.push({
      time: (T0 + i * 3600) as unknown as ChartBar["time"],
      raw: T0 + i * 3600,
      ...ohlc,
      volume,
      ...(oi != null ? { openInterest: oi } : {}),
    });
  }
  return bars;
}

function flat(_i: number, price = 100) {
  return { open: price, high: price + 1, low: price - 1, close: price + 0.2 };
}

function cfg(overrides: Partial<LiquidationHeatmapConfig> = {}): LiquidationHeatmapConfig {
  return { ...DEFAULT_LIQ_HEATMAP, width: 40, ...overrides };
}

test("precio de liquidación con margen de mantenimiento", () => {
  assert.ok(Math.abs((liquidationPrice(100, 10, 0.5, "long") ?? 0) - 90.5) < 1e-9);
  assert.ok(Math.abs((liquidationPrice(100, 10, 0.5, "short") ?? 0) - 109.5) < 1e-9);
  // 3x: 32.83 % por debajo de la entrada (1 - 1/3 + 0.005).
  assert.ok(Math.abs((liquidationPrice(100, 3, 0.5, "long") ?? 0) - 67.1666667) < 1e-6);
  assert.ok(Math.abs((liquidationPrice(100, 125, 0.5, "short") ?? 0) - 100.3) < 1e-9);
  // Mantenimiento mayor que 1/apalancamiento invalida el nivel.
  assert.equal(liquidationPrice(100, 100, 2, "long"), null);
  assert.equal(liquidationPrice(0, 10, 0.5, "long"), null);
});

test("reparto largo/corto según el modo", () => {
  const green = { open: 10, high: 12, low: 9, close: 11 };
  const red = { open: 11, high: 12, low: 9, close: 10 };
  assert.equal(longShareFor("Vela", green), 1);
  assert.equal(longShareFor("Vela", red), 0);
  assert.equal(longShareFor("Mitad", green), 0.5);
  assert.equal(longShareFor("Cierre", { open: 10, high: 12, low: 9, close: 12 }), 1);
  assert.equal(longShareFor("Cierre", { open: 10, high: 12, low: 9, close: 9 }), 0);
  assert.ok(Math.abs(longShareFor("Cierre", { open: 10, high: 12, low: 8, close: 10 }) - 0.5) < 1e-9);
});

test("modo proxy sin OI genera mapa y perfil", () => {
  const bars = makeBars(30, (i) => flat(i));
  const result = must(buildLiquidationHeatmap(bars, cfg({ source: "Volumen", width: 30 })));
  assert.equal(result.mode, "proxy");
  assert.ok(result.maxValue > 0);
  assert.ok(result.profile.length > 0);
  assert.equal(result.pixels.length, result.cols * result.rows * 4);
  let lit = 0;
  for (let i = 3; i < result.pixels.length; i += 4) if (result.pixels[i] > 0) lit += 1;
  assert.ok(lit > 0);
  assert.equal(result.cols, 30);
  assert.ok(result.legend.modeLabel.includes("proxy"));
});

test("modo OI usa los deltas de open interest y no inventa flujos", () => {
  // OI constante: no hay posiciones nuevas, solo el nivel del primer punto no cuenta.
  const flatOi = makeBars(20, (i) => flat(i), () => 2_000_000_000);
  assert.equal(buildLiquidationHeatmap(flatOi, cfg({ source: "Auto OI" })), null);

  // OI creciente en cada vela: flujo positivo en todas menos la primera.
  const rising = makeBars(20, (i) => flat(i), (i) => 2_000_000_000 + i * 50_000_000);
  const result = must(
    buildLiquidationHeatmap(rising, cfg({ source: "Solo OI", mix: "3x–25x", width: 20 })),
  );
  assert.equal(result.mode, "oi");
  assert.ok(result.legend.modeLabel.includes("Open Interest"));
  // Velas verdes (close >= open) => todo largo, niveles por debajo del precio.
  assert.ok(result.labels.length > 0);
  assert.ok(result.labels.every((label) => label.side === "long"));
  const maxCenter = result.rowLow + result.rows * result.rowHeight;
  assert.ok(maxCenter > 90);
});

test("sin OI y en modo Solo Open Interest no se dibuja nada", () => {
  const bars = makeBars(20, (i) => flat(i));
  assert.equal(buildLiquidationHeatmap(bars, cfg({ source: "Solo OI" })), null);
  const auto = must(buildLiquidationHeatmap(bars, cfg({ source: "Auto OI" })));
  assert.equal(auto.mode, "proxy");
});

test("un barrido elimina los niveles atravesados y marca la vela", () => {
  // Vela 1 abre largos con OI creciente; la vela 3 se desploma hasta 80 y barre los niveles.
  const bars = makeBars(12, (i) => {
    if (i === 3) return { open: 100, high: 100.5, low: 80, close: 82 };
    return flat(i);
  }, (i) => (i === 0 ? 1_000_000_000 : 1_100_000_000));
  const swept = must(
    buildLiquidationHeatmap(
      bars,
      cfg({
        source: "Solo OI",
        width: 12,
        halfLife: 0,
        sweepFactor: 0.5,
        mix: "5x–100x",
        bandPct: 25,
      }),
    ),
  );
  assert.ok(swept.sweeps.length > 0);
  assert.equal(swept.sweeps[0].side, "long");
  // La caída a 80 liquida los niveles de 10x (~89–91), 25x (~95,5) y superiores;
  // el 5x más profundo (~79,7) queda fuera del alcance de la mecha.
  const lastCol = swept.cols - 1;
  let remainingBand = 0;
  for (let row = 0; row < swept.rows; row += 1) {
    const center = swept.rowLow + (row + 0.5) * swept.rowHeight;
    if (center > 84 && center < 93) remainingBand += swept.grid[row * swept.cols + lastCol];
  }
  assert.equal(remainingBand, 0);
  let remainingDeep = 0;
  for (let row = 0; row < swept.rows; row += 1) {
    const center = swept.rowLow + (row + 0.5) * swept.rowHeight;
    if (center > 77 && center < 82) remainingDeep += swept.grid[row * swept.cols + lastCol];
  }
  assert.ok(remainingDeep > 0);
});

test("ventana ±% recorta el mapa y usa filas finas", () => {
  const bars = makeBars(30, (i) => flat(i));
  const result = must(buildLiquidationHeatmap(bars, cfg({ source: "Volumen", width: 30, bandPct: 5 })));
  const lastClose = 100.2;
  assert.ok(Math.abs(result.rowLow - lastClose * 0.95) < 1e-6);
  const top = result.rowLow + result.rows * result.rowHeight;
  assert.ok(Math.abs(top - lastClose * 1.05) < 1e-6);
  assert.ok(result.rows > 100 && result.rows <= 280);
  // Solo hay largos (velas verdes): nada cerca del borde superior de la ventana (+5 %).
  let highArea = 0;
  for (let row = 0; row < result.rows; row += 1) {
    const center = result.rowLow + (row + 0.5) * result.rowHeight;
    if (center < 102.2) continue;
    for (let col = 0; col < result.cols; col += 1) highArea += result.grid[row * result.cols + col];
  }
  assert.equal(highArea, 0);
  // El 25x (~95,5–97,5) es el apalancamiento más bajo que entra en ±5 % y pinta celdas.
  let inside25x = 0;
  for (let row = 0; row < result.rows; row += 1) {
    const center = result.rowLow + (row + 0.5) * result.rowHeight;
    if (center > 95.2 && center < 97.6) {
      for (let col = 0; col < result.cols; col += 1) inside25x += result.grid[row * result.cols + col];
    }
  }
  assert.ok(inside25x > 0);
});

test("Auto OI con velas sin OI usa volumen como proxy (modo mixto)", () => {
  const bars = makeBars(30, (i) => flat(i), (i) =>
    i >= 20 ? 2_000_000_000 + (i - 20) * 50_000_000 : undefined,
  );
  const result = must(buildLiquidationHeatmap(bars, cfg({ source: "Auto OI", width: 30 })));
  assert.equal(result.mode, "mixed");
  assert.ok(result.legend.modeLabel.includes("OI + volumen"));
  let early = 0;
  for (let row = 0; row < result.rows; row += 1) early += result.grid[row * result.cols + 2];
  assert.ok(early > 0);
});

test("umbral de intensidad oculta las celdas débiles y conserva las fuertes", () => {
  const bars = makeBars(30, (i) => flat(i));
  const base = cfg({ source: "Volumen", width: 30, contrast: 1 });
  const all = must(buildLiquidationHeatmap(bars, base));
  const filtered = must(buildLiquidationHeatmap(bars, { ...base, thresholdPct: 70 }));
  const lit = (result: typeof all) => {
    let count = 0;
    for (let i = 3; i < result.pixels.length; i += 4) if (result.pixels[i] > 0) count += 1;
    return count;
  };
  assert.ok(lit(all) > 0);
  assert.ok(lit(filtered) > 0);
  assert.ok(lit(filtered) < lit(all));
  assert.ok(filtered.profile.length > 0 && filtered.profile.length <= all.profile.length);
  assert.notEqual(filtered.legend.minText, all.legend.minText);
  assert.ok(filtered.legend.modeLabel.includes("umbral 70 %"));
  // Las celdas más fuertes siguen pintadas (el máximo, por encima del umbral).
  let strongestVisible = false;
  for (let i = 3, cell = 0; i < filtered.pixels.length; i += 4, cell += 1) {
    const row = filtered.rows - 1 - Math.floor(cell / filtered.cols);
    const col = cell % filtered.cols;
    if (filtered.grid[row * filtered.cols + col] === filtered.maxValue) {
      strongestVisible = filtered.pixels[i] > 0;
    }
  }
  assert.ok(strongestVisible);
});

test("vida media: cada vida media reduce el peso a la mitad", () => {
  // Un único flujo en la vela 1; después OI constante.
  const bars = makeBars(16, (i) => flat(i), (i) => (i <= 1 ? 1_000_000_000 + i * 100_000_000 : 1_100_000_000));
  const base = cfg({ source: "Solo OI", width: 16, sweepFactor: 99 });
  const noDecay = must(buildLiquidationHeatmap(bars, { ...base, halfLife: 0 }));
  const decay = must(buildLiquidationHeatmap(bars, { ...base, halfLife: 10 }));
  const lastCol = 15;
  const maxAt = (result: typeof noDecay, col: number) => {
    let max = 0;
    for (let row = 0; row < result.rows; row += 1) {
      max = Math.max(max, result.grid[row * result.cols + col]);
    }
    return max;
  };
  // edad = 15 - 1 = 14 velas => 0.5^(14/10)
  const expected = Math.pow(0.5, 14 / 10);
  const ratio = maxAt(decay, lastCol) / maxAt(noDecay, lastCol);
  assert.ok(Math.abs(ratio - expected) < 0.02, `ratio ${ratio} vs ${expected}`);
  // La primera columna del nivel (recién nacido) no decae.
  assert.ok(Math.abs(maxAt(decay, 1) - maxAt(noDecay, 2)) < 1e-6);
});

test("caída de OI proporcional reduce los niveles abiertos", () => {
  const bars = makeBars(10, (i) => flat(i), (i) => {
    if (i === 0) return 1_000_000_000;
    if (i === 1) return 1_100_000_000; // +100M largos
    if (i === 2) return 1_100_000_000;
    if (i >= 3) return 550_000_000; // cierre del 50 %
    return 1_100_000_000;
  });
  const base = cfg({ source: "Solo OI", width: 10, halfLife: 0, sweepFactor: 99 });
  const keep = must(buildLiquidationHeatmap(bars, { ...base, oiFall: "Dejar" }));
  const even = must(buildLiquidationHeatmap(bars, { ...base, oiFall: "Cerrar" }));
  const colSum = (result: typeof keep, col: number) => {
    let sum = 0;
    for (let row = 0; row < result.rows; row += 1) sum += result.grid[row * result.cols + col];
    return sum;
  };
  assert.ok(Math.abs(colSum(even, 2) - colSum(keep, 2)) < 1e-3);
  assert.ok(Math.abs(colSum(even, 5) / colSum(keep, 5) - 0.5) < 1e-6);
});
