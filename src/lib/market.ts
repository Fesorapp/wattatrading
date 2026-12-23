import { categoryForSymbol, prettySymbol } from "@/lib/catalog";
import type {
  ChartPref,
  IntervalKey,
  Quote,
  RangeKey,
  WatchItem,
} from "@/lib/types";

export interface RangeDef {
  key: RangeKey;
  range: string;
  defaultInterval: IntervalKey;
  intervals: IntervalKey[];
}

export const RANGES: RangeDef[] = [
  {
    key: "1D",
    range: "1d",
    defaultInterval: "5m",
    intervals: ["1m", "2m", "5m", "15m", "30m", "60m", "90m"],
  },
  {
    key: "5D",
    range: "5d",
    defaultInterval: "15m",
    intervals: ["1m", "2m", "5m", "15m", "30m", "60m", "90m"],
  },
  {
    key: "1M",
    range: "1mo",
    defaultInterval: "60m",
    intervals: ["5m", "15m", "30m", "60m", "90m", "1d"],
  },
  {
    key: "3M",
    range: "3mo",
    defaultInterval: "1d",
    intervals: ["15m", "30m", "60m", "90m", "1d"],
  },
  {
    key: "6M",
    range: "6mo",
    defaultInterval: "1d",
    intervals: ["30m", "60m", "90m", "1d"],
  },
  {
    key: "YTD",
    range: "ytd",
    defaultInterval: "1d",
    intervals: ["60m", "90m", "1d", "1wk"],
  },
  {
    key: "1A",
    range: "1y",
    defaultInterval: "1d",
    intervals: ["60m", "90m", "1d", "1wk", "1mo"],
  },
  {
    key: "5A",
    range: "5y",
    defaultInterval: "1wk",
    intervals: ["1d", "1wk", "1mo"],
  },
  {
    key: "MAX",
    range: "max",
    defaultInterval: "1mo",
    intervals: ["1wk", "1mo"],
  },
];

export function rangeDef(key: RangeKey): RangeDef {
  return RANGES.find((r) => r.key === key) ?? RANGES[4];
}

/** Texto del botón de rango: en palabras para no confundirlo con las velas (D, S, M). */
export const RANGE_LABELS: Record<RangeKey, string> = {
  "1D": "1 día",
  "5D": "5 días",
  "1M": "1 mes",
  "3M": "3 meses",
  "6M": "6 meses",
  YTD: "YTD",
  "1A": "1 año",
  "5A": "5 años",
  MAX: "Máx",
};

/** Ayuda emergente de cada rango. */
export const RANGE_HINTS: Record<RangeKey, string> = {
  "1D": "Último día",
  "5D": "Últimos 5 días",
  "1M": "Último mes",
  "3M": "Últimos 3 meses",
  "6M": "Últimos 6 meses",
  YTD: "Año en curso",
  "1A": "Último año",
  "5A": "Últimos 5 años",
  MAX: "Todo el histórico",
};

export const INTERVAL_LABELS: Record<IntervalKey, string> = {
  "1m": "1 min",
  "2m": "2 min",
  "5m": "5 min",
  "15m": "15 min",
  "30m": "30 min",
  "60m": "1 hora",
  "90m": "90 min",
  "1d": "1 día",
  "1wk": "1 semana",
  "1mo": "1 mes",
};

export const INTERVAL_SECONDS: Record<IntervalKey, number> = {
  "1m": 60,
  "2m": 120,
  "5m": 300,
  "15m": 900,
  "30m": 1800,
  "60m": 3600,
  "90m": 5400,
  "1d": 86400,
  "1wk": 604800,
  "1mo": 2592000,
};

/** Intervalos que se muestran como botones directos en la cabecera, estilo TradingView. */
export const INTERVAL_BAR: IntervalKey[] = [
  "1m",
  "2m",
  "5m",
  "15m",
  "30m",
  "60m",
  "90m",
  "1d",
  "1wk",
  "1mo",
];

/** Temporalidades visibles por defecto en la barra de la cabecera (las cinco más usadas). */
export const DEFAULT_TIMEFRAMES: IntervalKey[] = [
  "5m",
  "15m",
  "60m",
  "1d",
  "1wk",
];

/** Etiquetas cortas de la barra: 1h = 60 min, D = día, S = semana, M = mes. */
export const INTERVAL_SHORT_LABELS: Record<IntervalKey, string> = {
  "1m": "1m",
  "2m": "2m",
  "5m": "5m",
  "15m": "15m",
  "30m": "30m",
  "60m": "1h",
  "90m": "90m",
  "1d": "D",
  "1wk": "S",
  "1mo": "M",
};

/**
 * Rango al que salta la app si pides un intervalo que el rango activo no admite.
 * Yahoo Finance limita las velas intradía (1 min ≈ 7 días; 5–30 min ≈ 60 días;
 * 60 min ≈ 2 años), así que 5 min solo cabe en 1D y 5D.
 */
export const INTERVAL_PREFERRED_RANGE: Record<IntervalKey, RangeKey> = {
  "1m": "1D",
  "2m": "1D",
  "5m": "5D",
  "15m": "1M",
  "30m": "1M",
  "60m": "3M",
  "90m": "6M",
  "1d": "6M",
  "1wk": "1A",
  "1mo": "MAX",
};

/** Conserva el rango actual si admite el intervalo; si no, salta al preferido. */
export function rangeForInterval(
  interval: IntervalKey,
  current: RangeKey,
): RangeKey {
  if (rangeDef(current).intervals.includes(interval)) return current;
  const preferred = INTERVAL_PREFERRED_RANGE[interval];
  return rangeDef(preferred).intervals.includes(interval) ? preferred : "5D";
}

export function sanitizeChartPref(value: unknown): ChartPref | null {
  if (!value || typeof value !== "object") return null;
  const candidate = value as { range?: unknown; interval?: unknown };
  const def = RANGES.find((range) => range.key === candidate.range);
  if (!def) return null;
  const interval = def.intervals.includes(candidate.interval as IntervalKey)
    ? (candidate.interval as IntervalKey)
    : def.defaultInterval;
  return { range: def.key, interval };
}

export function sanitizeChartPrefs(value: unknown): Record<string, ChartPref> {
  const prefs: Record<string, ChartPref> = {};
  if (!value || typeof value !== "object") return prefs;
  for (const [symbol, raw] of Object.entries(value as Record<string, unknown>)) {
    const pref = sanitizeChartPref(raw);
    if (pref) prefs[symbol.toUpperCase()] = pref;
  }
  return prefs;
}

/** Selección de temporalidades de la barra: claves válidas, sin duplicados y en orden de barra. */
export function sanitizeTimeframes(value: unknown): IntervalKey[] {
  const picked = Array.isArray(value)
    ? value.filter((item): item is IntervalKey => {
        return (
          typeof item === "string" &&
          (INTERVAL_BAR as string[]).includes(item)
        );
      })
    : [];
  const ordered = INTERVAL_BAR.filter((key) => picked.includes(key));
  return ordered.length > 0 ? ordered : [...DEFAULT_TIMEFRAMES];
}

export const SECTIONS = ["Favoritos", "Índices", "Cripto", "Macro"] as const;

export const DEFAULT_WATCHLIST: WatchItem[] = [
  { symbol: "AAPL", name: "Apple Inc.", section: "Favoritos" },
  { symbol: "NVDA", name: "NVIDIA Corporation", section: "Favoritos" },
  { symbol: "MSFT", name: "Microsoft Corporation", section: "Favoritos" },
  { symbol: "TSLA", name: "Tesla, Inc.", section: "Favoritos" },
  { symbol: "AMZN", name: "Amazon.com, Inc.", section: "Favoritos" },
  { symbol: "META", name: "Meta Platforms, Inc.", section: "Favoritos" },
  { symbol: "GOOGL", name: "Alphabet Inc.", section: "Favoritos" },
  { symbol: "SPY", name: "SPDR S&P 500 ETF", section: "Favoritos" },
  { symbol: "^GSPC", name: "S&P 500", section: "Índices" },
  { symbol: "^IXIC", name: "Nasdaq Composite", section: "Índices" },
  { symbol: "^DJI", name: "Dow Jones Industrial", section: "Índices" },
  { symbol: "^RUT", name: "Russell 2000", section: "Índices" },
  { symbol: "^VIX", name: "Índice VIX", section: "Índices" },
  { symbol: "BTC-USD", name: "Bitcoin", section: "Cripto" },
  { symbol: "ETH-USD", name: "Ethereum", section: "Cripto" },
  { symbol: "SOL-USD", name: "Solana", section: "Cripto" },
  { symbol: "EURUSD=X", name: "EUR/USD", section: "Macro" },
  { symbol: "GC=F", name: "Oro (futuro)", section: "Macro" },
  { symbol: "CL=F", name: "Petróleo WTI", section: "Macro" },
  { symbol: "^TNX", name: "Bono EEUU 10 años", section: "Macro" },
];

export const TICKER_SYMBOLS = [
  "^GSPC",
  "^IXIC",
  "^DJI",
  "^RUT",
  "^VIX",
  "^TNX",
  "BTC-USD",
  "ETH-USD",
  "EURUSD=X",
  "GC=F",
  "CL=F",
  "AAPL",
  "NVDA",
  "MSFT",
  "TSLA",
];

/** Los índices y rendimientos no se compran: solo se siguen. */
export function isTradable(symbol: string, quote?: Quote | null): boolean {
  if (symbol.startsWith("^")) return false;
  if (quote?.quoteType === "INDEX") return false;
  return true;
}

export function sectionForSymbol(symbol: string): string {
  const upper = symbol.toUpperCase();
  if (upper.includes(":")) {
    const category = categoryForSymbol(upper);
    return category === "cripto" || category === "futuros"
      ? "Cripto"
      : "Favoritos";
  }
  if (upper.startsWith("^")) return "Índices";
  if (upper.endsWith("-USD")) return "Cripto";
  if (upper.endsWith("=X") || upper.endsWith("=F")) return "Macro";
  return "Favoritos";
}

export function displayName(symbol: string): string {
  if (symbol.includes(":")) return prettySymbol(symbol);
  return symbol.replace("-USD", " / USD").replace("=X", "").replace("=F", "");
}
