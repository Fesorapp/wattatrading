// Catálogo de mercados del explorador: categorías, exchanges, símbolos
// canónicos con prefijo de proveedor y funciones puras de normalización.
// No importa React ni api.ts (solo tipos) para evitar ciclos.

import type { IntervalKey, SearchResult } from "@/lib/types";

export type AssetCategory =
  | "todas"
  | "acciones"
  | "futuros"
  | "cripto"
  | "materias-primas"
  | "indices"
  | "divisas";

export type ExchangeId =
  | "todos"
  | "yahoo"
  | "binance"
  | "binance_futures"
  | "coinbase"
  | "bybit"
  | "bybit_futures";

export const ASSET_CATEGORIES: { id: AssetCategory; label: string }[] = [
  { id: "todas", label: "Todas" },
  { id: "acciones", label: "Acciones" },
  { id: "futuros", label: "Futuros" },
  { id: "cripto", label: "Cripto" },
  { id: "materias-primas", label: "Materias primas" },
  { id: "indices", label: "Índices" },
  { id: "divisas", label: "Divisas" },
];

export interface ExchangeDef {
  id: ExchangeId;
  label: string;
  short: string;
  categories: AssetCategory[];
  /** Clase Tailwind de color de texto para el distintivo del exchange. */
  tint: string;
}

const ALL_CATEGORIES: AssetCategory[] = [
  "todas",
  "acciones",
  "futuros",
  "cripto",
  "materias-primas",
  "indices",
  "divisas",
];

export const EXCHANGES: ExchangeDef[] = [
  {
    id: "todos",
    label: "Todos los exchanges",
    short: "··",
    categories: [...ALL_CATEGORIES],
    tint: "text-muted",
  },
  {
    id: "yahoo",
    label: "Yahoo Finance",
    short: "YF",
    categories: [...ALL_CATEGORIES],
    tint: "text-[#7B61FF]",
  },
  {
    id: "binance",
    label: "Binance",
    short: "BN",
    categories: ["todas", "cripto"],
    tint: "text-[#F0B90B]",
  },
  {
    id: "binance_futures",
    label: "Binance Futuros",
    short: "BNF",
    categories: ["todas", "futuros"],
    tint: "text-[#F0B90B]",
  },
  {
    id: "coinbase",
    label: "Coinbase",
    short: "CB",
    categories: ["todas", "cripto"],
    tint: "text-[#1652F0]",
  },
  {
    id: "bybit",
    label: "Bybit",
    short: "BY",
    categories: ["todas", "cripto"],
    tint: "text-[#F7A600]",
  },
  {
    id: "bybit_futures",
    label: "Bybit Futuros",
    short: "BYF",
    categories: ["todas", "futuros"],
    tint: "text-[#F7A600]",
  },
];

/** id -> etiqueta visible del exchange. */
export const EXCHANGE_LABELS: Record<string, string> = Object.fromEntries(
  EXCHANGES.map((exchange) => [exchange.id, exchange.label]),
);

type ProviderExchange = Exclude<ExchangeId, "todos">;

const PREFIX_TO_EXCHANGE: Record<string, ProviderExchange> = {
  BINANCE: "binance",
  BINANCE_FUTURES: "binance_futures",
  COINBASE: "coinbase",
  BYBIT: "bybit",
  BYBIT_FUTURES: "bybit_futures",
};

const PROVIDER_EXCHANGES: ProviderExchange[] = [
  "yahoo",
  "binance",
  "binance_futures",
  "coinbase",
  "bybit",
  "bybit_futures",
];

const EXCHANGE_ID_SET = new Set<string>(PROVIDER_EXCHANGES);

const COMMODITY_ROOTS = new Set([
  "CL",
  "GC",
  "SI",
  "NG",
  "HG",
  "ZC",
  "ZW",
  "ZS",
  "BZ",
  "LE",
  "HE",
  "KC",
  "CT",
  "SB",
  "CC",
  "OJ",
  "PL",
  "PA",
]);

/** Sufijos de cotización reconocidos en símbolos de exchanges cripto. */
const QUOTE_SUFFIXES = [
  "FDUSD",
  "USDT",
  "USDC",
  "BUSD",
  "USD",
  "BTC",
  "ETH",
  "EUR",
  "TRY",
];

export function exchangeIdForSymbol(symbol: string): ProviderExchange {
  const idx = symbol.indexOf(":");
  if (idx < 0) return "yahoo";
  const prefix = symbol.slice(0, idx).trim().toUpperCase();
  return PREFIX_TO_EXCHANGE[prefix] ?? "yahoo";
}

export function exchangeLabelForSymbol(symbol: string): string {
  return EXCHANGE_LABELS[exchangeIdForSymbol(symbol)] ?? "Yahoo Finance";
}

export function rawSymbol(symbol: string): string {
  const idx = symbol.indexOf(":");
  return idx >= 0 ? symbol.slice(idx + 1) : symbol;
}

export function prettySymbol(symbol: string): string {
  const idx = symbol.indexOf(":");
  // Yahoo Finance: el símbolo se muestra tal cual (AAPL, BTC-USD, GC=F, ^GSPC).
  if (idx < 0) return symbol;
  const raw = symbol.slice(idx + 1);
  const dash = raw.indexOf("-");
  if (dash > 0 && dash < raw.length - 1) {
    return `${raw.slice(0, dash)}/${raw.slice(dash + 1)}`;
  }
  const upper = raw.toUpperCase();
  for (const quote of QUOTE_SUFFIXES) {
    if (upper.length > quote.length && upper.endsWith(quote)) {
      return `${raw.slice(0, raw.length - quote.length)}/${quote}`;
    }
  }
  return raw;
}

function commodityRoot(symbol: string): string {
  const raw = rawSymbol(symbol).toUpperCase();
  return raw.split("=")[0];
}

function isCommodityRoot(symbol: string): boolean {
  return COMMODITY_ROOTS.has(commodityRoot(symbol));
}

export function categoryLabel(id: string | null | undefined): string {
  switch (id) {
    case "todas":
      return "Todas";
    case "acciones":
      return "Acciones";
    case "futuros":
      return "Futuros";
    case "cripto":
      return "Cripto";
    case "materias-primas":
      return "Materias primas";
    case "indices":
      return "Índices";
    case "divisas":
      return "Divisas";
    default:
      return "Otro";
  }
}

export function categoryForSymbol(
  symbol: string,
  quoteType?: string | null,
): string {
  const idx = symbol.indexOf(":");
  if (idx >= 0) {
    const prefix = symbol.slice(0, idx).trim().toUpperCase();
    const exchange = PREFIX_TO_EXCHANGE[prefix];
    if (exchange === "binance_futures" || exchange === "bybit_futures") {
      return "futuros";
    }
    if (exchange) return "cripto";
  }

  const type = (quoteType ?? "").trim().toUpperCase();
  if (type === "EQUITY" || type === "ETF") return "acciones";
  if (type === "CRYPTOCURRENCY") return "cripto";
  if (type === "INDEX") return "indices";
  if (type === "CURRENCY") return "divisas";
  if (type === "FUTURE") {
    return isCommodityRoot(symbol) ? "materias-primas" : "futuros";
  }

  // Sin quoteType: heurística por formato del símbolo Yahoo.
  if (symbol.startsWith("^")) return "indices";
  const raw = rawSymbol(symbol).toUpperCase();
  if (raw.endsWith("=X")) return "divisas";
  if (raw.endsWith("=F")) {
    return isCommodityRoot(symbol) ? "materias-primas" : "futuros";
  }
  if (raw.endsWith("-USD")) return "cripto";
  return "acciones";
}

export function categoryForResult(r: {
  symbol: string;
  category?: string | null;
  quoteType?: string | null;
}): string {
  const given = r.category?.trim();
  if (given) return given.toLowerCase();
  return categoryForSymbol(r.symbol, r.quoteType);
}

export function exchangeIdForResult(r: {
  symbol: string;
  source?: string | null;
}): ProviderExchange {
  const source = r.source?.trim().toLowerCase();
  if (source && source !== "todos" && EXCHANGE_ID_SET.has(source)) {
    return source as ProviderExchange;
  }
  return exchangeIdForSymbol(r.symbol);
}

export function typeDispForSymbol(
  symbol: string,
  quoteType?: string | null,
): string {
  const type = (quoteType ?? "").trim().toUpperCase();
  if (type === "EQUITY") return "Acción";
  if (type === "ETF") return "ETF";
  if (type === "FUTURE") return isCommodityRoot(symbol) ? "Materia prima" : "Futuro";
  if (type === "CRYPTOCURRENCY") return "Cripto";
  if (type === "INDEX") return "Índice";
  if (type === "CURRENCY") return "Divisa";

  switch (categoryForSymbol(symbol, quoteType)) {
    case "acciones":
      return "Acción";
    case "futuros":
      return "Futuro";
    case "cripto":
      return "Cripto";
    case "materias-primas":
      return "Materia prima";
    case "indices":
      return "Índice";
    case "divisas":
      return "Divisa";
    default:
      return "Acción";
  }
}

const YAHOO_INTERVALS: IntervalKey[] = [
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

const CRYPTO_INTERVALS: IntervalKey[] = [
  "1m",
  "5m",
  "15m",
  "30m",
  "60m",
  "4h",
  "1d",
  "1wk",
  "1mo",
];

export function intervalsForSymbol(symbol: string): IntervalKey[] {
  return exchangeIdForSymbol(symbol) === "yahoo"
    ? [...YAHOO_INTERVALS]
    : [...CRYPTO_INTERVALS];
}

type PopularCategory = Exclude<AssetCategory, "todas">;

function popular(
  symbol: string,
  name: string,
  exchange: string,
  quoteType: string,
  source: ProviderExchange,
  category: PopularCategory,
): SearchResult {
  return {
    symbol,
    name,
    exchange,
    quoteType,
    typeDisp: typeDispForSymbol(symbol, quoteType),
    source,
    category,
    display: prettySymbol(symbol),
  };
}

// Catálogo curado. El orden coloca primero una muestra representativa de
// todas las categorías y exchanges para que el límite de 40 de filterPopular
// no deje fuera a ningún proveedor en la vista "Todas / Todos los exchanges".
export const POPULAR_RESULTS: SearchResult[] = [
  // Acciones (Yahoo Finance)
  popular("AAPL", "Apple Inc.", "NASDAQ", "EQUITY", "yahoo", "acciones"),
  popular("NVDA", "NVIDIA Corporation", "NASDAQ", "EQUITY", "yahoo", "acciones"),
  popular("MSFT", "Microsoft Corporation", "NASDAQ", "EQUITY", "yahoo", "acciones"),
  popular("TSLA", "Tesla, Inc.", "NASDAQ", "EQUITY", "yahoo", "acciones"),
  popular("AMZN", "Amazon.com, Inc.", "NASDAQ", "EQUITY", "yahoo", "acciones"),
  popular("META", "Meta Platforms, Inc.", "NASDAQ", "EQUITY", "yahoo", "acciones"),
  popular("GOOGL", "Alphabet Inc.", "NASDAQ", "EQUITY", "yahoo", "acciones"),
  popular("SPY", "SPDR S&P 500 ETF", "NYSEArca", "ETF", "yahoo", "acciones"),
  popular("QQQ", "Invesco QQQ Trust", "NASDAQ", "ETF", "yahoo", "acciones"),
  popular("JPM", "JPMorgan Chase & Co.", "NYSE", "EQUITY", "yahoo", "acciones"),
  popular("AMD", "Advanced Micro Devices, Inc.", "NASDAQ", "EQUITY", "yahoo", "acciones"),
  popular("NFLX", "Netflix, Inc.", "NASDAQ", "EQUITY", "yahoo", "acciones"),

  // Futuros de índices (Yahoo Finance)
  popular("ES=F", "Futuro S&P 500", "CBOT", "FUTURE", "yahoo", "futuros"),
  popular("NQ=F", "Futuro Nasdaq 100", "CBOT", "FUTURE", "yahoo", "futuros"),
  popular("YM=F", "Futuro Dow Jones", "CBOT", "FUTURE", "yahoo", "futuros"),
  popular("RTY=F", "Futuro Russell 2000", "CBOT", "FUTURE", "yahoo", "futuros"),
  popular("ZB=F", "Futuro Bono 30 años", "CBOT", "FUTURE", "yahoo", "futuros"),
  popular("ZN=F", "Futuro Bono 10 años", "CBOT", "FUTURE", "yahoo", "futuros"),

  // Materias primas (Yahoo Finance)
  popular("CL=F", "Petróleo WTI", "NYMEX", "FUTURE", "yahoo", "materias-primas"),
  popular("GC=F", "Oro", "COMEX", "FUTURE", "yahoo", "materias-primas"),
  popular("SI=F", "Plata", "COMEX", "FUTURE", "yahoo", "materias-primas"),
  popular("NG=F", "Gas natural", "NYMEX", "FUTURE", "yahoo", "materias-primas"),
  popular("HG=F", "Cobre", "COMEX", "FUTURE", "yahoo", "materias-primas"),
  popular("ZC=F", "Maíz", "CBOT", "FUTURE", "yahoo", "materias-primas"),
  popular("ZW=F", "Trigo", "CBOT", "FUTURE", "yahoo", "materias-primas"),
  popular("ZS=F", "Soja", "CBOT", "FUTURE", "yahoo", "materias-primas"),
  popular("BZ=F", "Petróleo Brent", "NYMEX", "FUTURE", "yahoo", "materias-primas"),

  // Índices (Yahoo Finance)
  popular("^GSPC", "S&P 500", "SNP", "INDEX", "yahoo", "indices"),
  popular("^IXIC", "Nasdaq Composite", "NASDAQ", "INDEX", "yahoo", "indices"),
  popular("^DJI", "Dow Jones Industrial Average", "DJI", "INDEX", "yahoo", "indices"),
  popular("^RUT", "Russell 2000", "RUT", "INDEX", "yahoo", "indices"),

  // Divisas (Yahoo Finance)
  popular("EURUSD=X", "EUR/USD", "CCY", "CURRENCY", "yahoo", "divisas"),
  popular("GBPUSD=X", "GBP/USD", "CCY", "CURRENCY", "yahoo", "divisas"),
  popular("USDJPY=X", "USD/JPY", "CCY", "CURRENCY", "yahoo", "divisas"),

  // Cripto: variantes del mismo activo por exchange, intercaladas.
  popular("BTC-USD", "Bitcoin", "CCC", "CRYPTOCURRENCY", "yahoo", "cripto"),
  popular("BINANCE:BTCUSDT", "Bitcoin / USDT", "Binance", "CRYPTOCURRENCY", "binance", "cripto"),
  popular("BINANCE_FUTURES:BTCUSDT", "Bitcoin / USDT", "Binance Futuros", "FUTURE", "binance_futures", "futuros"),
  popular("COINBASE:BTC-USD", "Bitcoin / USD", "Coinbase", "CRYPTOCURRENCY", "coinbase", "cripto"),
  popular("BYBIT:BTCUSDT", "Bitcoin / USDT", "Bybit", "CRYPTOCURRENCY", "bybit", "cripto"),
  popular("BYBIT_FUTURES:BTCUSDT", "Bitcoin / USDT", "Bybit Futuros", "FUTURE", "bybit_futures", "futuros"),

  popular("ETH-USD", "Ethereum", "CCC", "CRYPTOCURRENCY", "yahoo", "cripto"),
  popular("BINANCE:ETHUSDT", "Ethereum / USDT", "Binance", "CRYPTOCURRENCY", "binance", "cripto"),
  popular("BINANCE_FUTURES:ETHUSDT", "Ethereum / USDT", "Binance Futuros", "FUTURE", "binance_futures", "futuros"),
  popular("COINBASE:ETH-USD", "Ethereum / USD", "Coinbase", "CRYPTOCURRENCY", "coinbase", "cripto"),
  popular("BYBIT:ETHUSDT", "Ethereum / USDT", "Bybit", "CRYPTOCURRENCY", "bybit", "cripto"),
  popular("BYBIT_FUTURES:ETHUSDT", "Ethereum / USDT", "Bybit Futuros", "FUTURE", "bybit_futures", "futuros"),

  popular("SOL-USD", "Solana", "CCC", "CRYPTOCURRENCY", "yahoo", "cripto"),
  popular("BINANCE:SOLUSDT", "Solana / USDT", "Binance", "CRYPTOCURRENCY", "binance", "cripto"),
  popular("BINANCE_FUTURES:SOLUSDT", "Solana / USDT", "Binance Futuros", "FUTURE", "binance_futures", "futuros"),
  popular("COINBASE:SOL-USD", "Solana / USD", "Coinbase", "CRYPTOCURRENCY", "coinbase", "cripto"),
  popular("BYBIT:SOLUSDT", "Solana / USDT", "Bybit", "CRYPTOCURRENCY", "bybit", "cripto"),

  popular("XRP-USD", "XRP", "CCC", "CRYPTOCURRENCY", "yahoo", "cripto"),
  popular("BINANCE:XRPUSDT", "XRP / USDT", "Binance", "CRYPTOCURRENCY", "binance", "cripto"),
  popular("BINANCE_FUTURES:XRPUSDT", "XRP / USDT", "Binance Futuros", "FUTURE", "binance_futures", "futuros"),
  popular("COINBASE:XRP-USD", "XRP / USD", "Coinbase", "CRYPTOCURRENCY", "coinbase", "cripto"),
  popular("BYBIT:XRPUSDT", "XRP / USDT", "Bybit", "CRYPTOCURRENCY", "bybit", "cripto"),

  popular("DOGE-USD", "Dogecoin", "CCC", "CRYPTOCURRENCY", "yahoo", "cripto"),
  popular("BINANCE:DOGEUSDT", "Dogecoin / USDT", "Binance", "CRYPTOCURRENCY", "binance", "cripto"),
  popular("BINANCE_FUTURES:DOGEUSDT", "Dogecoin / USDT", "Binance Futuros", "FUTURE", "binance_futures", "futuros"),

  popular("BINANCE:BNBUSDT", "BNB / USDT", "Binance", "CRYPTOCURRENCY", "binance", "cripto"),
  popular("BINANCE:ADAUSDT", "Cardano / USDT", "Binance", "CRYPTOCURRENCY", "binance", "cripto"),
  popular("BINANCE:LINKUSDT", "Chainlink / USDT", "Binance", "CRYPTOCURRENCY", "binance", "cripto"),
  popular("COINBASE:ADA-USD", "Cardano / USD", "Coinbase", "CRYPTOCURRENCY", "coinbase", "cripto"),
];

function normalizeText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function searchableFields(result: SearchResult): string[] {
  return [
    result.symbol,
    result.display ?? "",
    result.name,
    rawSymbol(result.symbol),
  ];
}

export function filterPopular(
  query: string,
  category: AssetCategory,
  exchange: ExchangeId,
): SearchResult[] {
  const q = normalizeText(query.trim());
  const matches = POPULAR_RESULTS.filter((result) => {
    if (category !== "todas" && categoryForResult(result) !== category) {
      return false;
    }
    if (exchange !== "todos" && exchangeIdForResult(result) !== exchange) {
      return false;
    }
    if (!q) return true;
    return searchableFields(result).some((field) =>
      normalizeText(field).includes(q),
    );
  });
  if (!q) return matches.slice(0, 40);
  return matches
    .map((result, index) => ({
      result,
      index,
      rank: searchableFields(result).some((field) =>
        normalizeText(field).startsWith(q),
      )
        ? 0
        : 1,
    }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .slice(0, 40)
    .map((entry) => entry.result);
}
