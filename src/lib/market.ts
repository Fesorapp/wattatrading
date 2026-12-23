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
    intervals: ["5m", "15m", "30m", "60m", "90m", "4h", "1d"],
  },
  {
    key: "3M",
    range: "3mo",
    defaultInterval: "1d",
    intervals: ["15m", "30m", "60m", "90m", "4h", "1d"],
  },
  {
    key: "6M",
    range: "6mo",
    defaultInterval: "1d",
    intervals: ["30m", "60m", "90m", "4h", "1d"],
  },
  {
    key: "YTD",
    range: "ytd",
    defaultInterval: "1d",
    intervals: ["60m", "90m", "4h", "1d", "1wk"],
  },
  {
    key: "1A",
    range: "1y",
    defaultInterval: "1d",
    intervals: ["60m", "90m", "4h", "1d", "1wk", "1mo"],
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
  "4h": "4 horas",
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
  "4h": 14400,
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
  "4h",
  "1d",
  "1wk",
  "1mo",
];

/** Temporalidades visibles por defecto en la barra de la cabecera. */
export const DEFAULT_TIMEFRAMES: IntervalKey[] = [
  "5m",
  "15m",
  "60m",
  "4h",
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
  "4h": "4h",
  "1d": "D",
  "1wk": "S",
  "1mo": "M",
};

/**
 * Histórico que carga la app para cada temporalidad. No hay selector de rango:
 * el intervalo es la única medida y el rango se deriva de él. Yahoo Finance
 * limita las velas intradía (1 min ≈ 7 días; 5–30 min ≈ 60 días; 60 min ≈ 2 años),
 * así que 5 min solo cabe en 1D y 5D.
 */
export const INTERVAL_PREFERRED_RANGE: Record<IntervalKey, RangeKey> = {
  "1m": "1D",
  "2m": "1D",
  "5m": "5D",
  "15m": "1M",
  "30m": "1M",
  "60m": "3M",
  "90m": "6M",
  "4h": "6M",
  "1d": "6M",
  "1wk": "1A",
  "1mo": "MAX",
};

/** Rango válido para un intervalo (siempre el preferido, acotado a lo que admite). */
export function rangeForInterval(interval: IntervalKey): RangeKey {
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

export const SECTIONS = [
  "Cripto",
  "Acciones",
  "Índices y ETF",
  "Materias primas",
  "Divisas",
  "Renta fija",
] as const;

export const DEFAULT_WATCHLIST: WatchItem[] = [
  { symbol: "BTC-USD", name: "Bitcoin", section: "Cripto" },
  { symbol: "ETH-USD", name: "Ethereum", section: "Cripto" },
  { symbol: "SOL-USD", name: "Solana", section: "Cripto" },
  { symbol: "BNB-USD", name: "BNB", section: "Cripto" },
  { symbol: "XRP-USD", name: "XRP", section: "Cripto" },
  { symbol: "DOGE-USD", name: "Dogecoin", section: "Cripto" },
  { symbol: "ADA-USD", name: "Cardano", section: "Cripto" },
  { symbol: "AVAX-USD", name: "Avalanche", section: "Cripto" },
  { symbol: "LINK-USD", name: "Chainlink", section: "Cripto" },
  { symbol: "LTC-USD", name: "Litecoin", section: "Cripto" },
  { symbol: "DOT-USD", name: "Polkadot", section: "Cripto" },
  { symbol: "BCH-USD", name: "Bitcoin Cash", section: "Cripto" },
  { symbol: "AAPL", name: "Apple Inc.", section: "Acciones" },
  { symbol: "NVDA", name: "NVIDIA Corporation", section: "Acciones" },
  { symbol: "MSFT", name: "Microsoft Corporation", section: "Acciones" },
  { symbol: "TSLA", name: "Tesla, Inc.", section: "Acciones" },
  { symbol: "AMZN", name: "Amazon.com, Inc.", section: "Acciones" },
  { symbol: "META", name: "Meta Platforms, Inc.", section: "Acciones" },
  { symbol: "GOOGL", name: "Alphabet Inc.", section: "Acciones" },
  { symbol: "^GSPC", name: "S&P 500", section: "Índices y ETF" },
  { symbol: "^IXIC", name: "Nasdaq Composite", section: "Índices y ETF" },
  { symbol: "^DJI", name: "Dow Jones Industrial", section: "Índices y ETF" },
  { symbol: "^RUT", name: "Russell 2000", section: "Índices y ETF" },
  { symbol: "^VIX", name: "Índice VIX", section: "Índices y ETF" },
  { symbol: "SPY", name: "SPDR S&P 500 ETF", section: "Índices y ETF" },
  { symbol: "QQQ", name: "Invesco QQQ Trust", section: "Índices y ETF" },
  { symbol: "GC=F", name: "Oro (futuro)", section: "Materias primas" },
  { symbol: "CL=F", name: "Petróleo WTI", section: "Materias primas" },
  { symbol: "SI=F", name: "Plata (futuro)", section: "Materias primas" },
  { symbol: "HG=F", name: "Cobre (futuro)", section: "Materias primas" },
  { symbol: "NG=F", name: "Gas natural", section: "Materias primas" },
  { symbol: "EURUSD=X", name: "EUR/USD", section: "Divisas" },
  { symbol: "GBPUSD=X", name: "GBP/USD", section: "Divisas" },
  { symbol: "USDJPY=X", name: "USD/JPY", section: "Divisas" },
  { symbol: "AUDUSD=X", name: "AUD/USD", section: "Divisas" },
  { symbol: "USDCAD=X", name: "USD/CAD", section: "Divisas" },
  { symbol: "^TNX", name: "Bono EEUU 10 años", section: "Renta fija" },
  { symbol: "^FVX", name: "Bono EEUU 5 años", section: "Renta fija" },
  { symbol: "^TYX", name: "Bono EEUU 30 años", section: "Renta fija" },
  { symbol: "TLT", name: "iShares 20+ Year Treasury", section: "Renta fija" },
  { symbol: "IEF", name: "iShares 7-10 Year Treasury", section: "Renta fija" },
  { symbol: "AGG", name: "iShares Core U.S. Aggregate Bond", section: "Renta fija" },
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

const BOND_SYMBOLS = new Set([
  "^TNX",
  "^FVX",
  "^TYX",
  "^IRX",
  "TLT",
  "IEF",
  "SHY",
  "AGG",
  "LQD",
  "HYG",
  "BND",
]);
const INDEX_ETF_SYMBOLS = new Set([
  "SPY",
  "QQQ",
  "DIA",
  "IWM",
  "VTI",
  "VOO",
  "GLD",
  "SLV",
  "USO",
  "XLF",
  "XLK",
  "XLE",
  "ARKK",
]);
const INDEX_FUTURES = new Set(["ES=F", "NQ=F", "YM=F", "RTY=F"]);

/** Sección de la lista de seguimiento a partir del símbolo. */
export function sectionForSymbol(symbol: string): string {
  const upper = symbol.toUpperCase();
  if (upper.includes(":")) {
    const category = categoryForSymbol(upper);
    return category === "cripto" || category === "futuros" ? "Cripto" : "Acciones";
  }
  if (upper.startsWith("^")) return BOND_SYMBOLS.has(upper) ? "Renta fija" : "Índices y ETF";
  if (upper.endsWith("-USD")) return "Cripto";
  if (upper.endsWith("=X")) return "Divisas";
  if (upper.endsWith("=F")) {
    return INDEX_FUTURES.has(upper) ? "Índices y ETF" : "Materias primas";
  }
  if (BOND_SYMBOLS.has(upper)) return "Renta fija";
  if (INDEX_ETF_SYMBOLS.has(upper)) return "Índices y ETF";
  return "Acciones";
}

/** Reescribe secciones antiguas ("Favoritos", "Índices", "Macro") a las actuales. */
export function normalizeWatchSection(
  section: string | null | undefined,
  symbol: string,
): string {
  const raw = (section ?? "").trim();
  if ((SECTIONS as readonly string[]).includes(raw)) return raw;
  if (raw === "Índices") return "Índices y ETF";
  if (raw && raw !== "Favoritos" && raw !== "Macro") return raw;
  return sectionForSymbol(symbol);
}

export function displayName(symbol: string): string {
  if (symbol.includes(":")) return prettySymbol(symbol);
  return symbol.replace("-USD", " / USD").replace("=X", "").replace("=F", "");
}
