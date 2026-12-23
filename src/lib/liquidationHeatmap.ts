import type { ChartBar } from "@/lib/chartTime";

/**
 * Modelo del mapa de calor de liquidaciones (versión de prueba).
 *
 * Reproduce el enfoque de los heatmaps de liquidaciones basados en Open Interest:
 * cada vela con OI creciente abre posiciones nuevas (en dólares) que se reparten
 * entre largos y cortos, se distribuyen en varios precios de entrada dentro de la
 * vela y en una mezcla de apalancamientos; cada tramo coloca su precio de liquidación
 * (entrada ± margen) formando niveles que se pintan como celdas de precio × tiempo.
 * Un nivel desaparece cuando una mecha posterior lo atraviesa (barrido) y decae con
 * una vida media configurable. Sin Open Interest se usa un proxy de volumen.
 */

export type LiqSourceOption = "Auto OI" | "Solo OI" | "Volumen";
export type LiqSplitOption = "Vela" | "Cierre" | "Mitad";
export type LiqMixOption = "3x–25x" | "5x–100x" | "20x–125x";
export type LiqFallOption = "Dejar" | "Cerrar";
export type LiqPaletteOption = "Viridis" | "Magma" | "Inferno" | "Plasma" | "Cividis";

export const LIQ_SOURCE_OPTIONS: LiqSourceOption[] = [
  "Auto OI",
  "Solo OI",
  "Volumen",
];
export const LIQ_SPLIT_OPTIONS: LiqSplitOption[] = [
  "Vela",
  "Cierre",
  "Mitad",
];
export const LIQ_MIX_OPTIONS: LiqMixOption[] = [
  "3x–25x",
  "5x–100x",
  "20x–125x",
];
export const LIQ_FALL_OPTIONS: LiqFallOption[] = ["Dejar", "Cerrar"];
export const LIQ_PALETTE_OPTIONS: LiqPaletteOption[] = [
  "Viridis",
  "Magma",
  "Inferno",
  "Plasma",
  "Cividis",
];

export interface LeverageTier {
  leverage: number;
  /** Peso relativo (se normaliza a 1 entre todas las capas). */
  weight: number;
}

/** Mezclas de apalancamiento de referencia (pesos en %). */
export const LIQ_MIX_TIERS: Record<LiqMixOption, LeverageTier[]> = {
  "3x–25x": [
    { leverage: 3, weight: 15 },
    { leverage: 5, weight: 25 },
    { leverage: 10, weight: 35 },
    { leverage: 20, weight: 15 },
    { leverage: 25, weight: 10 },
  ],
  "5x–100x": [
    { leverage: 5, weight: 10 },
    { leverage: 10, weight: 25 },
    { leverage: 25, weight: 30 },
    { leverage: 50, weight: 20 },
    { leverage: 100, weight: 15 },
  ],
  "20x–125x": [
    { leverage: 20, weight: 15 },
    { leverage: 25, weight: 25 },
    { leverage: 50, weight: 30 },
    { leverage: 100, weight: 20 },
    { leverage: 125, weight: 10 },
  ],
};

/** Número de precios de entrada por vela (reparto uniforme entre mínimo y máximo). */
export const LIQ_ENTRY_SPREAD = 5;
/** Fracción del giro (precio × volumen) que se asume como posiciones nuevas con proxy. */
export const LIQ_VOLUME_PROXY_SHARE = 0.04;
/** Mantenimiento por defecto del modelo, en porcentaje. */
export const LIQ_DEFAULT_MM_PCT = 0.5;
const MAX_ROWS = 280;
const MIN_CELL_FRACTION = 1 / 3000;

export interface LiquidationHeatmapConfig {
  showMap: boolean;
  source: LiqSourceOption;
  split: LiqSplitOption;
  mix: LiqMixOption;
  halfLife: number;
  oiFall: LiqFallOption;
  mmPct: number;
  width: number;
  /** Ventana de precio alrededor del último cierre (± %). */
  bandPct: number;
  palette: LiqPaletteOption;
  contrast: number;
  opacity: number;
  /** Umbral de intensidad 0–95 %: oculta las celdas débiles y deja solo las fuertes. */
  thresholdPct: number;
  smooth: boolean;
  showProfile: boolean;
  profileBars: number;
  showLabels: boolean;
  labelsPerSide: number;
  showLegend: boolean;
  showSweeps: boolean;
  sweepFactor: number;
}

export const DEFAULT_LIQ_HEATMAP: LiquidationHeatmapConfig = {
  showMap: true,
  source: "Auto OI",
  split: "Vela",
  mix: "5x–100x",
  halfLife: 200,
  oiFall: "Dejar",
  mmPct: LIQ_DEFAULT_MM_PCT,
  width: 400,
  bandPct: 10,
  palette: "Magma",
  contrast: 1.5,
  opacity: 0.9,
  thresholdPct: 0,
  smooth: false,
  showProfile: true,
  profileBars: 12,
  showLabels: true,
  labelsPerSide: 2,
  showLegend: true,
  showSweeps: true,
  sweepFactor: 3,
};

export interface LiquidationProfileRow {
  row: number;
  ratio: number;
  color: string;
}

export interface LiquidationClusterLabel {
  row: number;
  side: "long" | "short";
  text: string;
}

export interface LiquidationSweepMark {
  col: number;
  side: "long" | "short";
  ratio: number;
  amount: number;
}

export interface LiquidationHeatmapResult {
  mode: "oi" | "proxy" | "mixed";
  startBar: number;
  cols: number;
  rows: number;
  /** Precio inferior de la fila 0. */
  rowLow: number;
  rowHeight: number;
  /** RGBA por celda, fila 0 de la imagen = precio más alto. */
  pixels: Uint8ClampedArray;
  /** Valores exactos (dólares) por fila × columna, fila 0 = precio más bajo. */
  grid: Float64Array;
  maxValue: number;
  minValue: number;
  profile: LiquidationProfileRow[];
  labels: LiquidationClusterLabel[];
  sweeps: LiquidationSweepMark[];
  legend: {
    colors: string[];
    minText: string;
    maxText: string;
    modeLabel: string;
    aboveText?: string;
    belowText?: string;
  };
}

const PALETTE_STOPS: Record<LiqPaletteOption, string[]> = {
  Viridis: [
    "#440154", "#482878", "#3E4989", "#31688E", "#26828E",
    "#1F9E89", "#35B779", "#6DCD59", "#B4DE2C", "#FDE725",
  ],
  Magma: [
    "#000004", "#1B0C41", "#4A0C6B", "#781C6D", "#A52C60",
    "#CF4446", "#ED6925", "#FB9A06", "#F7D03C", "#FCFDBF",
  ],
  Inferno: [
    "#000004", "#1B0C41", "#4A0C6B", "#781C6D", "#A52C60",
    "#CF4446", "#ED6925", "#FB9A06", "#F7D03C", "#FCFFA4",
  ],
  Plasma: [
    "#0D0887", "#46039F", "#7201A8", "#9C179E", "#BD3786",
    "#D8576B", "#ED7953", "#FB9F3A", "#FDCA26", "#F0F921",
  ],
  Cividis: [
    "#00204C", "#003366", "#344A6E", "#575E77", "#757B7F",
    "#96998A", "#B6B88F", "#D7D59B", "#F5F5A9", "#FFFFE0",
  ],
};

const RGB_CACHE = new Map<string, [number, number, number]>();

function hexRgb(hex: string): [number, number, number] {
  const cached = RGB_CACHE.get(hex);
  if (cached) return cached;
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  const rgb: [number, number, number] = [r, g, b];
  RGB_CACHE.set(hex, rgb);
  return rgb;
}

/** Gradiente CSS de la paleta (de morado a amarillo) para el slider de umbral. */
export function liquidationPaletteGradient(palette: unknown): string {
  const name = typeof palette === "string" ? palette : DEFAULT_LIQ_HEATMAP.palette;
  const stops: string[] = [];
  for (let i = 0; i < 9; i += 1) {
    const t = i / 8;
    const [r, g, b] = paletteRgb(name, 0.12 + 0.88 * t);
    stops.push(`rgb(${r}, ${g}, ${b}) ${(t * 100).toFixed(1)}%`);
  }
  return `linear-gradient(90deg, ${stops.join(", ")})`;
}

/** Color de la paleta para t en [0, 1]. */
export function paletteRgb(palette: string, t: number): [number, number, number] {
  const stops = PALETTE_STOPS[(palette as LiqPaletteOption) in PALETTE_STOPS
    ? (palette as LiqPaletteOption)
    : "Viridis"];
  const clamped = Math.min(1, Math.max(0, t));
  const pos = clamped * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(pos));
  const f = pos - i;
  const a = hexRgb(stops[i]);
  const b = hexRgb(stops[i + 1]);
  return [
    Math.round(a[0] + (b[0] - a[0]) * f),
    Math.round(a[1] + (b[1] - a[1]) * f),
    Math.round(a[2] + (b[2] - a[2]) * f),
  ];
}

function rgba(rgb: [number, number, number], alpha: number): string {
  return `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${Math.round(Math.min(1, Math.max(0, alpha)) * 1000) / 1000})`;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Precio de liquidación de una entrada según apalancamiento y mantenimiento (%). */
export function liquidationPrice(
  entry: number,
  leverage: number,
  mmPct: number,
  side: "long" | "short",
): number | null {
  if (!(entry > 0) || !(leverage > 0)) return null;
  const mm = clamp(mmPct, 0, 5) / 100;
  if (side === "long") {
    const price = entry * (1 - 1 / leverage + mm);
    return price > 0 && price < entry ? price : null;
  }
  const price = entry * (1 + 1 / leverage - mm);
  return price > entry ? price : null;
}

/** Reparto largo/corto (0 = todo corto, 1 = todo largo) según el modo elegido. */
export function longShareFor(
  split: LiqSplitOption,
  bar: Pick<ChartBar, "open" | "high" | "low" | "close">,
): number {
  if (split === "Mitad") return 0.5;
  if (split === "Vela") return bar.close >= bar.open ? 1 : 0;
  const range = bar.high - bar.low;
  if (!(range > 0)) return 0.5;
  const clv = (bar.close - bar.low - (bar.high - bar.close)) / range;
  return clamp(0.5 + 0.5 * clv, 0, 1);
}

/** Paso temporal típico entre velas (segundos), robusto ante huecos. */
function typicalStep(bars: readonly ChartBar[]): number {
  const diffs: number[] = [];
  for (let i = Math.max(1, bars.length - 60); i < bars.length; i += 1) {
    const diff = bars[i].raw - bars[i - 1].raw;
    if (diff > 0) diffs.push(diff);
  }
  if (diffs.length === 0) return 3600;
  diffs.sort((a, b) => a - b);
  return diffs[Math.floor(diffs.length / 2)];
}

export function formatUsdCompact(value: number): string {
  if (!Number.isFinite(value)) return "—";
  const abs = Math.abs(value);
  const fmt = (v: number, digits: number) =>
    v.toLocaleString("es-ES", { minimumFractionDigits: 0, maximumFractionDigits: digits });
  if (abs >= 1e12) return `${fmt(value / 1e12, 2)} B$`;
  if (abs >= 1e9) return `${fmt(value / 1e9, 2)} MM$`;
  if (abs >= 1e6) return `${fmt(value / 1e6, 2)} M$`;
  if (abs >= 1e3) return `${fmt(value / 1e3, 1)} K$`;
  return `${fmt(value, 0)} $`;
}

function formatPrice(value: number): string {
  const abs = Math.abs(value);
  const digits = abs >= 1000 ? 0 : abs >= 10 ? 2 : abs >= 0.1 ? 4 : 6;
  return value.toLocaleString("es-ES", { maximumFractionDigits: digits });
}

interface Level {
  price: number;
  side: 0 | 1;
  born: number;
  amount: number;
}

/**
 * Calcula el mapa completo. Devuelve null si no hay flujos suficientes para dibujar.
 */
export function buildLiquidationHeatmap(
  bars: readonly ChartBar[],
  cfg: LiquidationHeatmapConfig,
): LiquidationHeatmapResult | null {
  const n = bars.length;
  if (n < 5) return null;
  const width = Math.round(clamp(cfg.width, 10, 2000));
  const start = Math.max(0, n - width);
  const cols = n - start;

  // --- Flujos de posiciones nuevas (dólares) por vela -------------------------------------
  const longFlow = new Float64Array(n);
  const shortFlow = new Float64Array(n);
  const fallShare = new Float64Array(n);
  const step = typicalStep(bars);
  let oiPoints = 0;
  for (let i = 0; i < n; i += 1) {
    const oi = bars[i].openInterest;
    if (oi != null && Number.isFinite(oi) && oi > 0) oiPoints += 1;
  }
  const wantOi = cfg.source !== "Volumen" && oiPoints >= 3;
  const allowProxy = cfg.source !== "Solo OI";
  if (cfg.source === "Solo OI" && !wantOi) return null;

  let prevOi: number | null = null;
  let prevRaw = 0;
  let proxyBars = 0;
  let oiBarsUsed = 0;
  for (let i = 0; i < n; i += 1) {
    const bar = bars[i];
    const oi = bar.openInterest;
    const hasOi = oi != null && Number.isFinite(oi) && oi > 0;
    let deltaUsed = false;
    if (wantOi && hasOi && oi != null) {
      if (prevOi != null && bar.raw - prevRaw <= step * 2.5) {
        const delta = oi - prevOi;
        if (delta > 0) {
          const share = longShareFor(cfg.split, bar);
          longFlow[i] = delta * share;
          shortFlow[i] = delta * (1 - share);
          if (i >= start && (longFlow[i] > 0 || shortFlow[i] > 0)) oiBarsUsed += 1;
          deltaUsed = true;
        } else if (delta < 0) {
          fallShare[i] = clamp(-delta / prevOi, 0, 0.999);
          deltaUsed = true;
        }
      }
      prevOi = oi;
      prevRaw = bar.raw;
    } else if (!hasOi) {
      prevOi = null;
    }
    // Proxy de volumen: modo forzado o huecos sin OI cuando el modo es automático.
    const proxyHere = allowProxy && (cfg.source === "Volumen" || !hasOi);
    if (!deltaUsed && proxyHere) {
      const turnover = Math.max(0, bar.close) * Math.max(0, bar.volume);
      const flow = turnover * LIQ_VOLUME_PROXY_SHARE;
      if (flow > 0) {
        const share = longShareFor(cfg.split, bar);
        longFlow[i] = flow * share;
        shortFlow[i] = flow * (1 - share);
        if (i >= start) proxyBars += 1;
      }
    }
  }

  // --- Niveles de liquidación dentro de la ventana de precio ------------------------------
  const tiers = LIQ_MIX_TIERS[cfg.mix] ?? LIQ_MIX_TIERS["5x–100x"];
  const totalWeight = tiers.reduce((sum, tier) => sum + Math.max(0, tier.weight), 0) || 1;
  const lastClose = bars[n - 1].close;
  const band = clamp(cfg.bandPct, 2, 50) / 100;
  let windowLow = Infinity;
  let windowHigh = -Infinity;
  for (let i = start; i < n; i += 1) {
    const bar = bars[i];
    if (bar.low < windowLow) windowLow = bar.low;
    if (bar.high > windowHigh) windowHigh = bar.high;
  }
  // La ventana cubre al menos ±bandPct alrededor del último cierre y todo el recorrido
  // de las velas visibles cuando es más ancho (tendencias largas en 6M/1A).
  const bandLow = Math.min(lastClose * (1 - band), windowLow);
  const bandHigh = Math.max(lastClose * (1 + band), windowHigh);
  const levels: Level[] = [];
  for (let i = start; i < n; i += 1) {
    const lf = longFlow[i];
    const sf = shortFlow[i];
    if (!(lf > 0) && !(sf > 0)) continue;
    const bar = bars[i];
    const high = Math.max(bar.high, bar.low);
    const low = Math.min(bar.high, bar.low);
    const entries: number[] = [];
    if (high > low) {
      for (let k = 0; k < LIQ_ENTRY_SPREAD; k += 1) {
        entries.push(low + ((high - low) * k) / (LIQ_ENTRY_SPREAD - 1));
      }
    } else {
      entries.push(bar.close);
    }
    for (const tier of tiers) {
      const weight = Math.max(0, tier.weight) / totalWeight;
      if (!(weight > 0)) continue;
      for (const entry of entries) {
        const amountPerEntry = 1 / entries.length;
        if (lf > 0) {
          const price = liquidationPrice(entry, tier.leverage, cfg.mmPct, "long");
          if (price != null && price >= bandLow && price <= bandHigh) {
            levels.push({ price, side: 0, born: i, amount: lf * weight * amountPerEntry });
          }
        }
        if (sf > 0) {
          const price = liquidationPrice(entry, tier.leverage, cfg.mmPct, "short");
          if (price != null && price >= bandLow && price <= bandHigh) {
            levels.push({ price, side: 1, born: i, amount: sf * weight * amountPerEntry });
          }
        }
      }
    }
  }
  if (levels.length === 0) return null;

  // --- Rejilla de filas (precio): bandas finas dentro de la ventana ±bandPct --------------
  const bandSpan = Math.max(bandHigh - bandLow, lastClose * 0.001);
  const targetCell = Math.max(lastClose * 0.0008, 1e-9);
  const rows = Math.round(clamp(bandSpan / targetCell, 30, MAX_ROWS));
  const rowLow = bandLow;
  const rowHeight = bandSpan / rows;

  const grid = new Float64Array(rows * cols);
  const longSweep = new Float64Array(cols);
  const shortSweep = new Float64Array(cols);
  const halfLife = Math.max(0, cfg.halfLife);
  const shrinkByEven = cfg.oiFall === "Cerrar";
  const shrink = new Float64Array(cols).fill(1);
  if (shrinkByEven) {
    let acc = 1;
    for (let col = 0; col < cols; col += 1) {
      const f = fallShare[start + col];
      if (f > 0) acc *= 1 - f;
      shrink[col] = acc;
    }
  }
  const decayAt = (age: number): number =>
    halfLife > 0 ? Math.pow(0.5, Math.max(0, age) / halfLife) : 1;

  for (const level of levels) {
    const bornCol = level.born - start;
    // Primera vela posterior que atraviesa el precio de liquidación.
    let death = n;
    if (level.side === 0) {
      for (let j = level.born + 1; j < n; j += 1) {
        if (bars[j].low <= level.price) {
          death = j;
          break;
        }
      }
    } else {
      for (let j = level.born + 1; j < n; j += 1) {
        if (bars[j].high >= level.price) {
          death = j;
          break;
        }
      }
    }
    const row = clamp(Math.floor((level.price - rowLow) / rowHeight), 0, rows - 1);
    const stopCol = death >= n ? cols - 1 : Math.min(cols - 1, death - 1 - start);
    const baseShrink = shrinkByEven ? shrink[bornCol] || 1 : 1;
    if (stopCol >= bornCol) {
      for (let col = bornCol; col <= stopCol; col += 1) {
        const decay = decayAt(col - bornCol);
        const scale = shrinkByEven ? shrink[col] / baseShrink : 1;
        grid[row * cols + col] += level.amount * decay * scale;
      }
    }
    if (death < n) {
      const deathCol = death - start;
      if (deathCol >= 0 && deathCol < cols) {
        const decay = decayAt(death - level.born);
        const scale = shrinkByEven ? shrink[Math.min(cols - 1, deathCol)] / baseShrink : 1;
        const swept = level.amount * decay * scale;
        if (level.side === 0) longSweep[deathCol] += swept;
        else shortSweep[deathCol] += swept;
      }
    }
  }

  // --- Normalización, color y píxeles -----------------------------------------------------
  let maxValue = 0;
  for (let i = 0; i < grid.length; i += 1) {
    if (grid[i] > maxValue) maxValue = grid[i];
  }
  if (!(maxValue > 0)) return null;
  const minValue = maxValue * MIN_CELL_FRACTION;
  const logMin = Math.log(minValue);
  const logSpan = Math.max(1e-9, Math.log(maxValue) - logMin);
  const contrast = clamp(cfg.contrast, 0.1, 5);
  const opacity = clamp(cfg.opacity, 0.05, 1);
  const palette = cfg.palette;
  const tone = (value: number): number => {
    const raw = clamp((Math.log(Math.max(value, minValue)) - logMin) / logSpan, 0, 1);
    return Math.pow(raw, contrast);
  };
  const thresholdPct = clamp(cfg.thresholdPct, 0, 95);
  const minTone = thresholdPct / 100;
  // Valor mínimo visible: tone(v) = umbral ⇒ v = min·(max/min)^(umbral^(1/contraste)).
  const minVisible =
    minTone > 0
      ? minValue * Math.pow(maxValue / minValue, Math.pow(minTone, 1 / contrast))
      : minValue;

  const visual = new Float64Array(grid);
  if (cfg.smooth) {
    for (let row = 1; row < rows - 1; row += 1) {
      for (let col = 0; col < cols; col += 1) {
        const r = row * cols + col;
        visual[r] = (grid[r - cols] + 2 * grid[r] + grid[r + cols]) / 4;
      }
    }
  }
  const pixels = new Uint8ClampedArray(cols * rows * 4);
  for (let row = 0; row < rows; row += 1) {
    const y = rows - 1 - row;
    for (let col = 0; col < cols; col += 1) {
      const value = visual[row * cols + col];
      if (value < minVisible) continue;
      const t = tone(value);
      const [r, g, b] = paletteRgb(palette, 0.12 + 0.88 * t);
      const alpha = Math.round(255 * opacity * (0.45 + 0.55 * t));
      const idx = (y * cols + col) * 4;
      pixels[idx] = r;
      pixels[idx + 1] = g;
      pixels[idx + 2] = b;
      pixels[idx + 3] = alpha;
    }
  }

  // --- Perfil vivo (niveles abiertos en la última vela) -----------------------------------
  const lastCol = cols - 1;
  const lastValues = new Float64Array(rows);
  let profileMax = 0;
  for (let row = 0; row < rows; row += 1) {
    const value = grid[row * cols + lastCol];
    lastValues[row] = value;
    if (value > profileMax) profileMax = value;
  }
  const profile: LiquidationProfileRow[] = [];
  if (profileMax > 0) {
    for (let row = 0; row < rows; row += 1) {
      const value = lastValues[row];
      if (!(value >= minVisible)) continue;
      const t = tone(value);
      profile.push({
        row,
        ratio: value / profileMax,
        color: rgba(paletteRgb(palette, 0.12 + 0.88 * t), 0.3 + 0.65 * t),
      });
    }
  }

  // --- Etiquetas de los mayores clústeres abiertos por encima/debajo ----------------------
  const labels: LiquidationClusterLabel[] = [];
  const labelCount = Math.round(clamp(cfg.labelsPerSide, 0, 4));
  if (labelCount > 0 && profileMax > 0) {
    const above: Array<{ row: number; value: number }> = [];
    const below: Array<{ row: number; value: number }> = [];
    for (let row = 0; row < rows; row += 1) {
      const value = lastValues[row];
      if (!(value >= minVisible)) continue;
      const center = rowLow + (row + 0.5) * rowHeight;
      if (center >= lastClose) above.push({ row, value });
      else below.push({ row, value });
    }
    above.sort((a, b) => b.value - a.value);
    below.sort((a, b) => b.value - a.value);
    for (const item of above.slice(0, labelCount)) {
      const center = rowLow + (item.row + 0.5) * rowHeight;
      labels.push({
        row: item.row,
        side: "short",
        text: `${formatPrice(center)} · ${formatUsdCompact(item.value)}`,
      });
    }
    for (const item of below.slice(0, labelCount)) {
      const center = rowLow + (item.row + 0.5) * rowHeight;
      labels.push({
        row: item.row,
        side: "long",
        text: `${formatPrice(center)} · ${formatUsdCompact(item.value)}`,
      });
    }
  }

  // --- Barridos destacados (burbujas) -----------------------------------------------------
  const sweeps: LiquidationSweepMark[] = [];
  let sweepSum = 0;
  let sweepCount = 0;
  for (let col = 0; col < cols; col += 1) {
    const total = longSweep[col] + shortSweep[col];
    if (total > 0) {
      sweepSum += total;
      sweepCount += 1;
    }
  }
  const typicalSweep = sweepCount > 0 ? sweepSum / sweepCount : 0;
  const threshold = Math.max(0.5, cfg.sweepFactor);
  if (cfg.showSweeps && typicalSweep > 0) {
    for (let col = 0; col < cols; col += 1) {
      const longValue = longSweep[col];
      const shortValue = shortSweep[col];
      const total = longValue + shortValue;
      if (total < typicalSweep * threshold) continue;
      sweeps.push({
        col,
        side: longValue >= shortValue ? "long" : "short",
        ratio: total / typicalSweep,
        amount: total,
      });
    }
  }

  // --- Leyenda ----------------------------------------------------------------------------
  let aboveTotal = 0;
  let belowTotal = 0;
  for (let row = 0; row < rows; row += 1) {
    const value = lastValues[row];
    if (!(value >= minVisible)) continue;
    const center = rowLow + (row + 0.5) * rowHeight;
    if (center >= lastClose) aboveTotal += value;
    else belowTotal += value;
  }
  const legendColors: string[] = [];
  for (let i = 0; i < 28; i += 1) {
    const t = i / 27;
    legendColors.push(rgba(paletteRgb(palette, 0.12 + 0.88 * t), Math.max(0.45, opacity)));
  }
  const mode: LiquidationHeatmapResult["mode"] =
    oiBarsUsed > 0 && proxyBars > 0 ? "mixed" : oiBarsUsed > 0 ? "oi" : "proxy";
  const baseModeLabel =
    mode === "oi"
      ? "Open Interest · Binance"
      : mode === "mixed"
        ? "OI + volumen (proxy)"
        : "Volumen (proxy)";
  const modeLabel =
    thresholdPct > 0 ? `${baseModeLabel} · umbral ${Math.round(thresholdPct)} %` : baseModeLabel;

  return {
    mode,
    startBar: start,
    cols,
    rows,
    rowLow,
    rowHeight,
    pixels,
    grid,
    maxValue,
    minValue,
    profile,
    labels,
    sweeps,
    legend: {
      colors: legendColors,
      minText: formatUsdCompact(minVisible),
      maxText: formatUsdCompact(maxValue),
      modeLabel,
      aboveText: formatUsdCompact(aboveTotal),
      belowText: formatUsdCompact(belowTotal),
    },
  };
}
