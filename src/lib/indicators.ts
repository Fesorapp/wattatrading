import type { ChartBar } from "@/lib/chartTime";
import { INTERVAL_SECONDS } from "@/lib/market";
import type {
  IndicatorConfig,
  IndicatorKind,
  IntervalKey,
  ScriptConfig,
} from "@/lib/types";

export type SeriesValues = Array<number | null>;

export interface PriceLineSpec {
  price: number;
  color: string;
}

export interface LineSpec {
  key: string;
  title: string;
  color: string;
  values: SeriesValues;
  kind: "line" | "histogram";
  pane: "main" | "pane";
  format: "price" | "plain";
  digits?: number;
  /** Grosor de la línea (1 a 4). */
  width?: number;
  priceLines?: PriceLineSpec[];
}

export interface IndicatorParamMeta {
  key: string;
  label: string;
  min: number;
  max: number;
  step: number;
  default: number;
  integer?: boolean;
}

export interface IndicatorMeta {
  kind: IndicatorKind;
  name: string;
  short: string;
  description: string;
  pane: boolean;
  params: IndicatorParamMeta[];
}

export const INDICATOR_META: IndicatorMeta[] = [
  {
    kind: "sma",
    name: "Media móvil simple",
    short: "SMA",
    description: "Media aritmética del cierre en N velas. Se dibuja sobre el precio.",
    pane: false,
    params: [{ key: "length", label: "Periodo", min: 2, max: 400, step: 1, default: 20, integer: true }],
  },
  {
    kind: "ema",
    name: "Media móvil exponencial",
    short: "EMA",
    description: "Da más peso a las velas recientes. Se dibuja sobre el precio.",
    pane: false,
    params: [{ key: "length", label: "Periodo", min: 2, max: 400, step: 1, default: 20, integer: true }],
  },
  {
    kind: "boll",
    name: "Bandas de Bollinger",
    short: "BOLL",
    description: "Media de N velas con bandas a ±N desviaciones típicas.",
    pane: false,
    params: [
      { key: "length", label: "Periodo", min: 2, max: 400, step: 1, default: 20, integer: true },
      { key: "mult", label: "Desviaciones", min: 0.5, max: 5, step: 0.5, default: 2 },
    ],
  },
  {
    kind: "vwap",
    name: "VWAP",
    short: "VWAP",
    description: "Precio medio ponderado por volumen; se reinicia cada sesión en intradía.",
    pane: false,
    params: [],
  },
  {
    kind: "rsi",
    name: "Índice de fuerza relativa",
    short: "RSI",
    description: "Oscilador 0–100 con niveles de sobrecompra (70) y sobreventa (30).",
    pane: true,
    params: [{ key: "length", label: "Periodo", min: 2, max: 100, step: 1, default: 14, integer: true }],
  },
  {
    kind: "macd",
    name: "MACD",
    short: "MACD",
    description: "Diferencia entre dos EMAs, su línea de señal y el histograma.",
    pane: true,
    params: [
      { key: "fast", label: "Rápida", min: 2, max: 100, step: 1, default: 12, integer: true },
      { key: "slow", label: "Lenta", min: 3, max: 200, step: 1, default: 26, integer: true },
      { key: "signal", label: "Señal", min: 2, max: 100, step: 1, default: 9, integer: true },
    ],
  },
];

export function indicatorMeta(kind: IndicatorKind): IndicatorMeta {
  return INDICATOR_META.find((meta) => meta.kind === kind) ?? INDICATOR_META[0];
}

function defaultParams(meta: IndicatorMeta): Record<string, number> {
  const params: Record<string, number> = {};
  for (const param of meta.params) params[param.key] = param.default;
  return params;
}

export function defaultIndicator(kind: IndicatorKind, id: string): IndicatorConfig {
  const meta = indicatorMeta(kind);
  return { id, kind, params: defaultParams(meta), enabled: true };
}

function paramValue(config: IndicatorConfig, key: string): number {
  const meta = indicatorMeta(config.kind);
  const def = meta.params.find((param) => param.key === key);
  const raw = config.params[key];
  const value = Number.isFinite(raw) ? raw : (def?.default ?? 1);
  const clamped = Math.min(def?.max ?? 1000, Math.max(def?.min ?? 1, value));
  return def?.integer ? Math.round(clamped) : clamped;
}

export function indicatorTitle(config: IndicatorConfig): string {
  switch (config.kind) {
    case "sma":
      return `SMA ${paramValue(config, "length")}`;
    case "ema":
      return `EMA ${paramValue(config, "length")}`;
    case "boll":
      return `Bollinger ${paramValue(config, "length")}`;
    case "vwap":
      return "VWAP";
    case "rsi":
      return `RSI ${paramValue(config, "length")}`;
    case "macd":
      return `MACD ${paramValue(config, "fast")}, ${paramValue(config, "slow")}, ${paramValue(config, "signal")}`;
  }
}

/* ------------------------------------------------------------------ */
/* Matemáticas de series (también las usa el mini-lenguaje de scripts) */
/* ------------------------------------------------------------------ */

function emptySeries(length: number): SeriesValues {
  return new Array<number | null>(length).fill(null);
}

export function smaSeries(values: SeriesValues, period: number): SeriesValues {
  const n = Math.max(1, Math.floor(period));
  const out = emptySeries(values.length);
  let sum = 0;
  let valid = 0;
  for (let i = 0; i < values.length; i += 1) {
    const value = values[i];
    const leaving = i >= n ? values[i - n] : null;
    if (leaving != null) {
      sum -= leaving;
      valid -= 1;
    }
    if (value != null) {
      sum += value;
      valid += 1;
    }
    if (i >= n - 1 && valid === n) out[i] = sum / n;
  }
  return out;
}

export function emaSeries(values: SeriesValues, period: number): SeriesValues {
  const n = Math.max(1, Math.floor(period));
  const out = emptySeries(values.length);
  const alpha = 2 / (n + 1);
  let seedSum = 0;
  let seedCount = 0;
  let previous: number | null = null;
  for (let i = 0; i < values.length; i += 1) {
    const value = values[i];
    if (value == null) continue;
    if (previous == null) {
      seedSum += value;
      seedCount += 1;
      if (seedCount === n) {
        previous = seedSum / n;
        out[i] = previous;
      }
      continue;
    }
    previous = (value - previous) * alpha + previous;
    out[i] = previous;
  }
  return out;
}

export function rsiSeries(values: SeriesValues, period: number): SeriesValues {
  const n = Math.max(1, Math.floor(period));
  const out = emptySeries(values.length);
  if (values.length <= n) return out;
  let avgGain = 0;
  let avgLoss = 0;
  let prev = values[0];
  for (let i = 1; i <= n; i += 1) {
    const value = values[i];
    if (value == null || prev == null) return out;
    const delta = value - prev;
    if (delta > 0) avgGain += delta;
    else avgLoss -= delta;
    prev = value;
  }
  avgGain /= n;
  avgLoss /= n;
  out[n] = avgLoss === 0 ? (avgGain === 0 ? 50 : 100) : 100 - 100 / (1 + avgGain / avgLoss);
  for (let i = n + 1; i < values.length; i += 1) {
    const value = values[i];
    const last = values[i - 1];
    if (value == null || last == null) continue;
    const delta = value - last;
    const gain = delta > 0 ? delta : 0;
    const loss = delta < 0 ? -delta : 0;
    avgGain = (avgGain * (n - 1) + gain) / n;
    avgLoss = (avgLoss * (n - 1) + loss) / n;
    out[i] = avgLoss === 0 ? (avgGain === 0 ? 50 : 100) : 100 - 100 / (1 + avgGain / avgLoss);
  }
  return out;
}

export function stdevSeries(values: SeriesValues, period: number): SeriesValues {
  const n = Math.max(1, Math.floor(period));
  const out = emptySeries(values.length);
  let sum = 0;
  let sumSq = 0;
  let valid = 0;
  for (let i = 0; i < values.length; i += 1) {
    const value = values[i];
    const leaving = i >= n ? values[i - n] : null;
    if (leaving != null) {
      sum -= leaving;
      sumSq -= leaving * leaving;
      valid -= 1;
    }
    if (value != null) {
      sum += value;
      sumSq += value * value;
      valid += 1;
    }
    if (i >= n - 1 && valid === n) {
      const mean = sum / n;
      out[i] = Math.sqrt(Math.max(0, sumSq / n - mean * mean));
    }
  }
  return out;
}

export function highestSeries(values: SeriesValues, period: number): SeriesValues {
  const n = Math.max(1, Math.floor(period));
  const out = emptySeries(values.length);
  for (let i = n - 1; i < values.length; i += 1) {
    let best: number | null = null;
    for (let j = i - n + 1; j <= i; j += 1) {
      const value = values[j];
      if (value == null) {
        best = null;
        break;
      }
      if (best == null || value > best) best = value;
    }
    out[i] = best;
  }
  return out;
}

export function lowestSeries(values: SeriesValues, period: number): SeriesValues {
  const n = Math.max(1, Math.floor(period));
  const out = emptySeries(values.length);
  for (let i = n - 1; i < values.length; i += 1) {
    let best: number | null = null;
    for (let j = i - n + 1; j <= i; j += 1) {
      const value = values[j];
      if (value == null) {
        best = null;
        break;
      }
      if (best == null || value < best) best = value;
    }
    out[i] = best;
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Indicadores integrados                                              */
/* ------------------------------------------------------------------ */

const RSI_LEVEL_LINES: PriceLineSpec[] = [
  { price: 70, color: "rgba(239,68,68,0.35)" },
  { price: 50, color: "rgba(255,255,255,0.10)" },
  { price: 30, color: "rgba(34,197,94,0.35)" },
];

export function computeIndicator(
  config: IndicatorConfig,
  bars: ChartBar[],
  intraday = true,
): LineSpec[] {
  const closes = bars.map((bar) => bar.close);
  switch (config.kind) {
    case "sma": {
      const length = paramValue(config, "length");
      return [
        {
          key: "sma",
          title: `SMA ${length}`,
          color: "#3B82F6",
          values: smaSeries(closes, length),
          kind: "line",
          pane: "main",
          format: "price",
        },
      ];
    }
    case "ema": {
      const length = paramValue(config, "length");
      return [
        {
          key: "ema",
          title: `EMA ${length}`,
          color: "#F59E0B",
          values: emaSeries(closes, length),
          kind: "line",
          pane: "main",
          format: "price",
        },
      ];
    }
    case "boll": {
      const length = paramValue(config, "length");
      const mult = paramValue(config, "mult");
      const mid = smaSeries(closes, length);
      const deviation = stdevSeries(closes, length);
      const upper = mid.map((value, i) =>
        value != null && deviation[i] != null ? value + mult * (deviation[i] as number) : null,
      );
      const lower = mid.map((value, i) =>
        value != null && deviation[i] != null ? value - mult * (deviation[i] as number) : null,
      );
      return [
        {
          key: "boll-mid",
          title: `Bollinger ${length}`,
          color: "#A78BFA",
          values: mid,
          kind: "line",
          pane: "main",
          format: "price",
        },
        {
          key: "boll-upper",
          title: "Banda superior",
          color: "rgba(167,139,250,0.55)",
          values: upper,
          kind: "line",
          pane: "main",
          format: "price",
        },
        {
          key: "boll-lower",
          title: "Banda inferior",
          color: "rgba(167,139,250,0.55)",
          values: lower,
          kind: "line",
          pane: "main",
          format: "price",
        },
      ];
    }
    case "vwap": {
      const out = emptySeries(bars.length);
      let sumPriceVolume = 0;
      let sumVolume = 0;
      let currentDay: number | null = null;
      for (let i = 0; i < bars.length; i += 1) {
        const bar = bars[i];
        if (intraday) {
          const day = Math.floor(bar.raw / 86_400);
          if (currentDay != null && day !== currentDay) {
            sumPriceVolume = 0;
            sumVolume = 0;
          }
          currentDay = day;
        }
        const typical = (bar.high + bar.low + bar.close) / 3;
        sumPriceVolume += typical * bar.volume;
        sumVolume += bar.volume;
        out[i] = sumVolume > 0 ? sumPriceVolume / sumVolume : null;
      }
      return [
        {
          key: "vwap",
          title: "VWAP",
          color: "#22D3EE",
          values: out,
          kind: "line",
          pane: "main",
          format: "price",
        },
      ];
    }
    case "rsi": {
      const length = paramValue(config, "length");
      return [
        {
          key: "rsi",
          title: `RSI ${length}`,
          color: "#E879F9",
          values: rsiSeries(closes, length),
          kind: "line",
          pane: "pane",
          format: "plain",
          digits: 1,
          priceLines: RSI_LEVEL_LINES,
        },
      ];
    }
    case "macd": {
      const fast = paramValue(config, "fast");
      const slow = Math.max(fast, paramValue(config, "slow"));
      const signalPeriod = paramValue(config, "signal");
      const fastLine = emaSeries(closes, fast);
      const slowLine = emaSeries(closes, slow);
      const macd = fastLine.map((value, i) =>
        value != null && slowLine[i] != null ? value - (slowLine[i] as number) : null,
      );
      const signal = emaSeries(macd, signalPeriod);
      const histogram = macd.map((value, i) =>
        value != null && signal[i] != null ? value - (signal[i] as number) : null,
      );
      return [
        {
          key: "macd",
          title: "MACD",
          color: "#3B82F6",
          values: macd,
          kind: "line",
          pane: "pane",
          format: "price",
        },
        {
          key: "macd-signal",
          title: "Señal",
          color: "#F59E0B",
          values: signal,
          kind: "line",
          pane: "pane",
          format: "price",
        },
        {
          key: "macd-hist",
          title: "Histograma",
          color: "#94A3B8",
          values: histogram,
          kind: "histogram",
          pane: "pane",
          format: "price",
        },
      ];
    }
  }
}

export function lastValue(values: SeriesValues): number | null {
  for (let i = values.length - 1; i >= 0; i -= 1) {
    const value = values[i];
    if (value != null && Number.isFinite(value)) return value;
  }
  return null;
}

export function sanitizeIndicators(value: unknown): IndicatorConfig[] {
  if (!Array.isArray(value)) return [];
  const kinds = new Set(INDICATOR_META.map((meta) => meta.kind));
  const out: IndicatorConfig[] = [];
  const seen = new Set<string>();
  value.slice(0, 16).forEach((raw, index) => {
    if (!raw || typeof raw !== "object") return;
    const item = raw as Partial<IndicatorConfig>;
    if (typeof item.kind !== "string" || !kinds.has(item.kind as IndicatorKind)) return;
    const meta = indicatorMeta(item.kind as IndicatorKind);
    let id = typeof item.id === "string" && item.id ? item.id : `ind_${index}`;
    while (seen.has(id)) id = `${id}_${index}`;
    seen.add(id);
    const params: Record<string, number> = {};
    for (const param of meta.params) {
      const rawValue = item.params && typeof item.params === "object" ? item.params[param.key] : undefined;
      const finite = typeof rawValue === "number" && Number.isFinite(rawValue) ? rawValue : param.default;
      const clamped = Math.min(param.max, Math.max(param.min, finite));
      params[param.key] = param.integer ? Math.round(clamped) : clamped;
    }
    out.push({
      id,
      kind: item.kind as IndicatorKind,
      params,
      enabled: item.enabled !== false,
    });
  });
  return out;
}

export function sanitizeScripts(value: unknown): ScriptConfig[] {
  if (!Array.isArray(value)) return [];
  const out: ScriptConfig[] = [];
  const seen = new Set<string>();
  value.slice(0, 20).forEach((raw, index) => {
    if (!raw || typeof raw !== "object") return;
    const item = raw as Partial<ScriptConfig>;
    if (typeof item.source !== "string") return;
    let id = typeof item.id === "string" && item.id ? item.id : `scr_${index}`;
    while (seen.has(id)) id = `${id}_${index}`;
    seen.add(id);
    const name =
      typeof item.name === "string" && item.name.trim()
        ? item.name.trim().slice(0, 60)
        : `Script ${index + 1}`;
    const origin =
      item.origin === "catalog" || item.origin === "pine" || item.origin === "user"
        ? item.origin
        : undefined;
    const catalogId =
      typeof item.catalogId === "string" && item.catalogId.trim()
        ? item.catalogId.trim().slice(0, 60)
        : undefined;
    const params: Record<string, number | boolean> = {};
    if (item.params && typeof item.params === "object" && !Array.isArray(item.params)) {
      let count = 0;
      for (const [key, rawValue] of Object.entries(item.params)) {
        if (count >= 32) break;
        if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
        if (typeof rawValue === "number" && Number.isFinite(rawValue)) {
          params[key] = rawValue;
          count += 1;
        } else if (typeof rawValue === "boolean") {
          params[key] = rawValue;
          count += 1;
        }
      }
    }
    const plotStyles: Record<string, { color?: string; visible?: boolean }> = {};
    if (
      item.plotStyles &&
      typeof item.plotStyles === "object" &&
      !Array.isArray(item.plotStyles)
    ) {
      let count = 0;
      for (const [key, rawStyle] of Object.entries(item.plotStyles)) {
        if (count >= 16) break;
        if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
        if (!rawStyle || typeof rawStyle !== "object") continue;
        const style = rawStyle as { color?: unknown; visible?: unknown };
        const entry: { color?: string; visible?: boolean } = {};
        if (typeof style.color === "string" && /^#[0-9a-fA-F]{6}$/.test(style.color)) {
          entry.color = style.color.toUpperCase();
        }
        if (typeof style.visible === "boolean") entry.visible = style.visible;
        if (entry.color || entry.visible !== undefined) {
          plotStyles[key] = entry;
          count += 1;
        }
      }
    }
    out.push({
      id,
      name,
      source: item.source.slice(0, 16000),
      enabled: item.enabled !== false,
      ...(catalogId ? { catalogId } : {}),
      ...(origin ? { origin } : {}),
      ...(Object.keys(params).length > 0 ? { params } : {}),
      ...(Object.keys(plotStyles).length > 0 ? { plotStyles } : {}),
    });
  });
  return out;
}

/* ------------------------------------------------------------------ */
/* Métricas del periodo                                                */
/* ------------------------------------------------------------------ */

export interface ChartMetrics {
  bars: number;
  last: number | null;
  change: number | null;
  changePercent: number | null;
  open: number | null;
  high: number | null;
  low: number | null;
  totalVolume: number;
  avgVolume: number | null;
  avgRangePercent: number | null;
  atr: number | null;
  atrPercent: number | null;
  volatility: number | null;
}

function periodsPerYear(interval: IntervalKey): number {
  const seconds = INTERVAL_SECONDS[interval];
  if (seconds >= 86_400 * 28) return 12;
  if (seconds >= 86_400 * 7) return 52;
  if (seconds >= 86_400) return 252;
  return 252 * ((6.5 * 3600) / seconds);
}

export function computeMetrics(bars: ChartBar[], interval: IntervalKey): ChartMetrics {
  if (bars.length === 0) {
    return {
      bars: 0,
      last: null,
      change: null,
      changePercent: null,
      open: null,
      high: null,
      low: null,
      totalVolume: 0,
      avgVolume: null,
      avgRangePercent: null,
      atr: null,
      atrPercent: null,
      volatility: null,
    };
  }

  const first = bars[0];
  const last = bars[bars.length - 1];
  let high = -Infinity;
  let low = Infinity;
  let totalVolume = 0;
  let volumeBars = 0;
  let rangeSum = 0;

  for (const bar of bars) {
    if (bar.high > high) high = bar.high;
    if (bar.low < low) low = bar.low;
    if (bar.volume > 0) {
      totalVolume += bar.volume;
      volumeBars += 1;
    }
    if (bar.close > 0) rangeSum += (bar.high - bar.low) / bar.close;
  }

  const change = last.close - first.open;
  const changePercent = first.open > 0 ? (change / first.open) * 100 : null;
  const avgRangePercent = bars.length > 0 ? (rangeSum / bars.length) * 100 : null;
  const avgVolume = volumeBars > 0 ? totalVolume / volumeBars : null;

  // ATR de Wilder (14 periodos).
  let atr: number | null = null;
  if (bars.length > 14) {
    let sum = 0;
    for (let i = 1; i <= 14; i += 1) {
      const bar = bars[i];
      const prevClose = bars[i - 1].close;
      sum += Math.max(
        bar.high - bar.low,
        Math.abs(bar.high - prevClose),
        Math.abs(bar.low - prevClose),
      );
    }
    let current = sum / 14;
    for (let i = 15; i < bars.length; i += 1) {
      const bar = bars[i];
      const prevClose = bars[i - 1].close;
      const tr = Math.max(
        bar.high - bar.low,
        Math.abs(bar.high - prevClose),
        Math.abs(bar.low - prevClose),
      );
      current = (current * 13 + tr) / 14;
    }
    atr = current;
  }
  const atrPercent = atr != null && last.close > 0 ? (atr / last.close) * 100 : null;

  // Volatilidad anualizada estimada a partir de retornos logarítmicos.
  let volatility: number | null = null;
  if (bars.length >= 3) {
    const returns: number[] = [];
    for (let i = 1; i < bars.length; i += 1) {
      const prev = bars[i - 1].close;
      const current = bars[i].close;
      if (prev > 0 && current > 0) returns.push(Math.log(current / prev));
    }
    if (returns.length >= 2) {
      const mean = returns.reduce((sum, value) => sum + value, 0) / returns.length;
      const variance =
        returns.reduce((sum, value) => sum + (value - mean) ** 2, 0) / returns.length;
      volatility = Math.sqrt(variance) * Math.sqrt(periodsPerYear(interval)) * 100;
    }
  }

  return {
    bars: bars.length,
    last: last.close,
    change,
    changePercent,
    open: first.open,
    high,
    low,
    totalVolume,
    avgVolume,
    avgRangePercent,
    atr,
    atrPercent,
    volatility,
  };
}
