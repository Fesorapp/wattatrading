// Proveedor de demostración: se usa solo cuando la interfaz corre en un navegador
// (sin Tauri). En la app de escritorio todos los comandos van al backend Rust.

import {
  ASSET_CATEGORIES,
  EXCHANGE_LABELS,
  EXCHANGES,
  POPULAR_RESULTS,
  categoryForSymbol,
  exchangeIdForSymbol,
  exchangeLabelForSymbol,
  filterPopular,
  prettySymbol,
  rawSymbol,
  typeDispForSymbol,
  type AssetCategory,
  type ExchangeId,
} from "@/lib/catalog";
import { rangeDef } from "@/lib/market";
import type {
  AppStateData,
  Candle,
  ChartResponse,
  IntervalKey,
  Quote,
  RangeKey,
  SaveInfo,
  SearchResult,
  SparkSeries,
} from "@/lib/types";

interface DemoAsset {
  price: number;
  name: string;
  chg: number;
  vol: number;
  type: string;
  exchange: string;
  currency?: string;
}

const ASSETS: Record<string, DemoAsset> = {
  AAPL: { price: 231.5, name: "Apple Inc.", chg: 1.24, vol: 0.015, type: "EQUITY", exchange: "NasdaqGS" },
  NVDA: { price: 178.4, name: "NVIDIA Corporation", chg: 2.1, vol: 0.024, type: "EQUITY", exchange: "NasdaqGS" },
  MSFT: { price: 452.3, name: "Microsoft Corporation", chg: -0.35, vol: 0.012, type: "EQUITY", exchange: "NasdaqGS" },
  TSLA: { price: 412.8, name: "Tesla, Inc.", chg: 2.86, vol: 0.03, type: "EQUITY", exchange: "NasdaqGS" },
  AMZN: { price: 224.6, name: "Amazon.com, Inc.", chg: 0.74, vol: 0.016, type: "EQUITY", exchange: "NasdaqGS" },
  META: { price: 612.5, name: "Meta Platforms, Inc.", chg: -0.52, vol: 0.017, type: "EQUITY", exchange: "NasdaqGS" },
  GOOGL: { price: 198.75, name: "Alphabet Inc.", chg: 0.92, vol: 0.014, type: "EQUITY", exchange: "NasdaqGS" },
  SPY: { price: 688.2, name: "SPDR S&P 500 ETF", chg: 0.41, vol: 0.008, type: "ETF", exchange: "NYSEArca" },
  "^GSPC": { price: 6892.4, name: "S&P 500", chg: 0.42, vol: 0.008, type: "INDEX", exchange: "SNP" },
  "^IXIC": { price: 23248.1, name: "Nasdaq Composite", chg: 0.68, vol: 0.01, type: "INDEX", exchange: "NasdaqGS" },
  "^DJI": { price: 48120.5, name: "Dow Jones Industrial Average", chg: 0.21, vol: 0.007, type: "INDEX", exchange: "DJI" },
  "^RUT": { price: 2524.8, name: "Russell 2000", chg: -0.18, vol: 0.011, type: "INDEX", exchange: "RUT" },
  "^VIX": { price: 14.82, name: "CBOE Volatility Index", chg: -3.1, vol: 0.05, type: "INDEX", exchange: "CBOE" },
  "^TNX": { price: 4.182, name: "Bono EEUU 10 años", chg: 0.55, vol: 0.01, type: "INDEX", exchange: "CBOE" },
  "BTC-USD": { price: 94520, name: "Bitcoin USD", chg: 1.65, vol: 0.03, type: "CRYPTOCURRENCY", exchange: "CCC" },
  "ETH-USD": { price: 3214.5, name: "Ethereum USD", chg: 2.35, vol: 0.035, type: "CRYPTOCURRENCY", exchange: "CCC" },
  "SOL-USD": { price: 185.4, name: "Solana USD", chg: -1.15, vol: 0.045, type: "CRYPTOCURRENCY", exchange: "CCC" },
  "EURUSD=X": { price: 1.0842, name: "EUR/USD", chg: -0.12, vol: 0.004, type: "CURRENCY", exchange: "CCY" },
  "GC=F": { price: 4124.6, name: "Oro (futuro)", chg: 0.58, vol: 0.011, type: "FUTURE", exchange: "COMEX" },
  "CL=F": { price: 68.42, name: "Petróleo WTI", chg: -0.84, vol: 0.022, type: "FUTURE", exchange: "NYMEX" },
  AMD: { price: 214.3, name: "Advanced Micro Devices, Inc.", chg: 1.42, vol: 0.026, type: "EQUITY", exchange: "NasdaqGS" },
  NFLX: { price: 912.6, name: "Netflix, Inc.", chg: 0.65, vol: 0.018, type: "EQUITY", exchange: "NasdaqGS" },
  JPM: { price: 268.4, name: "JPMorgan Chase & Co.", chg: 0.33, vol: 0.012, type: "EQUITY", exchange: "NYSE" },
  V: { price: 342.1, name: "Visa Inc.", chg: -0.08, vol: 0.01, type: "EQUITY", exchange: "NYSE" },
  COIN: { price: 318.7, name: "Coinbase Global, Inc.", chg: 3.4, vol: 0.04, type: "EQUITY", exchange: "NasdaqGS" },
  PLTR: { price: 92.4, name: "Palantir Technologies Inc.", chg: 2.2, vol: 0.035, type: "EQUITY", exchange: "NasdaqGS" },
  KO: { price: 71.2, name: "The Coca-Cola Company", chg: 0.15, vol: 0.008, type: "EQUITY", exchange: "NYSE" },
  QQQ: { price: 618.9, name: "Invesco QQQ Trust", chg: 0.72, vol: 0.011, type: "ETF", exchange: "NasdaqGM" },
  IWM: { price: 252.4, name: "iShares Russell 2000 ETF", chg: -0.16, vol: 0.012, type: "ETF", exchange: "NYSEArca" },
  "DOGE-USD": { price: 0.384, name: "Dogecoin USD", chg: 4.1, vol: 0.06, type: "CRYPTOCURRENCY", exchange: "CCC" },
  "GBPUSD=X": { price: 1.2715, name: "GBP/USD", chg: 0.09, vol: 0.004, type: "CURRENCY", exchange: "CCY" },
  "SI=F": { price: 48.7, name: "Plata (futuro)", chg: 0.95, vol: 0.018, type: "FUTURE", exchange: "COMEX" },
};

// Precios semilla para activos sintéticos de exchanges con prefijo.
const BASE_PRICES: Record<string, number> = {
  BTC: 94520,
  ETH: 3214.5,
  SOL: 185.4,
  BNB: 650,
  XRP: 2.2,
  DOGE: 0.38,
  ADA: 0.9,
  LINK: 22,
};

const BASE_NAMES: Record<string, string> = {
  BTC: "Bitcoin",
  ETH: "Ethereum",
  SOL: "Solana",
  BNB: "BNB",
  XRP: "XRP",
  DOGE: "Dogecoin",
  ADA: "Cardano",
  LINK: "Chainlink",
};

const DELAY_MS = 160;
const STORAGE_KEY = "wattatrading:demo-state";

function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Divide la parte visible de un símbolo con prefijo ("BTC/USDT") en base y cotización. */
function splitPair(symbol: string): { base: string; quote: string } {
  const display = prettySymbol(symbol);
  const slash = display.indexOf("/");
  if (slash < 0) return { base: display, quote: "" };
  return { base: display.slice(0, slash), quote: display.slice(slash + 1) };
}

function currencyForQuote(quote: string): string {
  const upper = quote.toUpperCase();
  return upper === "USDT" || upper === "USDC" ? "USDT" : "USD";
}

function assetFor(symbol: string): DemoAsset {
  const known = ASSETS[symbol];
  if (known) return known;

  if (symbol.includes(":")) {
    const exchange = exchangeIdForSymbol(symbol);
    const exchangeLabel =
      EXCHANGE_LABELS[exchange] ?? exchangeLabelForSymbol(symbol);
    const isFuture =
      exchange === "binance_futures" || exchange === "bybit_futures";
    const raw = rawSymbol(symbol);
    const knownRaw = ASSETS[raw];
    const { base, quote } = splitPair(symbol);
    const currency = currencyForQuote(quote);
    if (knownRaw) {
      return {
        ...knownRaw,
        type: isFuture
          ? "FUTURE"
          : exchange === "yahoo"
            ? knownRaw.type
            : "CRYPTOCURRENCY",
        exchange: exchangeLabel,
        currency,
      };
    }
    const key = base.toUpperCase();
    const baseName = BASE_NAMES[key] ?? base;
    const hash = hashString(symbol);
    return {
      price: BASE_PRICES[key] ?? 35 + (hash % 24_000) / 100,
      name: quote ? `${baseName} / ${quote}` : baseName,
      chg: ((hash >>> 5) % 500) / 100 - 2.5,
      vol: isFuture ? 0.04 : 0.032,
      type: isFuture
        ? "FUTURE"
        : exchange === "yahoo"
          ? "EQUITY"
          : "CRYPTOCURRENCY",
      exchange: exchangeLabel,
      currency,
    };
  }

  const hash = hashString(symbol);
  return {
    price: 35 + (hash % 24_000) / 100,
    name: symbol,
    chg: ((hash >>> 5) % 500) / 100 - 2.5,
    vol: 0.02,
    type: "EQUITY",
    exchange: "NASDAQ",
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function livePrice(symbol: string, asset: DemoAsset, now: number): number {
  const phase = (hashString(symbol) % 1000) / 1000 * Math.PI * 2;
  const wave = 0.0012 * Math.sin(now / 41_000 + phase);
  return asset.price * (1 + wave);
}

function demoQuote(symbol: string, now = Date.now()): Quote {
  const asset = assetFor(symbol);
  const price = livePrice(symbol, asset, now);
  const previousClose = asset.price / (1 + asset.chg / 100);
  const change = price - previousClose;
  const hash = hashString(symbol);
  const volumeBase =
    asset.type === "CRYPTOCURRENCY"
      ? 220_000_000
      : asset.type === "CURRENCY"
        ? 45_000_000
        : asset.type === "INDEX"
          ? 1_200_000_000
          : 38_000_000;
  return {
    symbol,
    name: asset.name,
    price,
    previousClose,
    change,
    changePercent: (price / previousClose - 1) * 100,
    dayHigh: Math.max(price, asset.price) * 1.004,
    dayLow: Math.min(price, asset.price) * 0.994,
    volume: Math.round(volumeBase * (0.55 + (hash % 90) / 100)),
    currency: asset.currency ?? "USD",
    exchange: symbol.includes(":")
      ? exchangeLabelForSymbol(symbol)
      : asset.exchange,
    marketState: "REGULAR",
    quoteType: asset.type,
    fiftyTwoWeekHigh: asset.price * 1.22,
    fiftyTwoWeekLow: asset.price * 0.68,
    marketCap:
      asset.type === "EQUITY" ? (hash % 900 + 100) * 1_000_000_000 : null,
    fallback: false,
  };
}

const RANGE_SECONDS: Record<string, number> = {
  "1d": 23_400,
  "5d": 117_000,
  "1mo": 2_592_000,
  "3mo": 7_776_000,
  "6mo": 15_552_000,
  "1y": 31_536_000,
  "5y": 157_680_000,
  "max": 25 * 31_536_000,
};

function demoChart(
  symbol: string,
  range: string,
  interval: string,
): ChartResponse {
  const asset = assetFor(symbol);
  const now = Date.now();
  const nowSec = Math.floor(now / 1000);
  const stepMap: Record<string, number> = {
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
  const step = stepMap[interval] ?? 86_400;
  const windowSec =
    range === "ytd"
      ? Math.max(86_400, nowSec - Date.UTC(new Date(now).getUTCFullYear(), 0, 1) / 1000)
      : (RANGE_SECONDS[range] ?? RANGE_SECONDS["6mo"]);
  const bars = Math.min(320, Math.max(12, Math.floor(windowSec / step)));
  const end = Math.floor(nowSec / step) * step;
  const rng = mulberry32(hashString(`${symbol}|${range}|${interval}`));
  const target = livePrice(symbol, asset, now);
  const dayScale = Math.sqrt(step / 86400);
  const sigma = asset.vol * dayScale;

  let price = 100;
  const closes: number[] = [];
  for (let i = 0; i < bars; i++) {
    const shock = (rng() + rng() + rng() - 1.5) * 1.35 * sigma;
    const drift = 0.00035 * dayScale;
    price = price * (1 + Math.max(-0.2, Math.min(0.2, shock + drift)));
    closes.push(price);
  }
  const scale = target / closes[closes.length - 1];
  const baseVolume =
    asset.type === "CRYPTOCURRENCY"
      ? 2600
      : asset.type === "CURRENCY"
        ? 8000
        : step >= 86_400
          ? 62_000_000
          : 1_400_000;

  const candles: Candle[] = [];
  for (let i = 0; i < bars; i++) {
    const close = closes[i] * scale;
    const prevClose = i === 0 ? close * (1 - sigma * 0.4) : closes[i - 1] * scale;
    const open = prevClose;
    const hi = Math.max(open, close) * (1 + rng() * 0.45 * sigma);
    const lo = Math.min(open, close) * (1 - rng() * 0.45 * sigma);
    const volume =
      baseVolume * (0.45 + rng() * 1.1) * (step >= 86400 ? 1 : Math.max(0.08, dayScale));
    candles.push({
      time: end - (bars - 1 - i) * step,
      open,
      high: hi,
      low: lo,
      close,
      volume: Math.round(volume),
    });
  }
  const last = candles[candles.length - 1];
  last.close = target;
  last.high = Math.max(last.high, target, last.open);
  last.low = Math.min(last.low, target, last.open);

  return {
    symbol,
    name: asset.name,
    currency: asset.currency ?? "USD",
    exchange: symbol.includes(":")
      ? exchangeLabelForSymbol(symbol)
      : asset.exchange,
    timezone: "America/New_York",
    instrumentType: asset.type,
    regularMarketPrice: target,
    previousClose: asset.price / (1 + asset.chg / 100),
    fiftyTwoWeekHigh: asset.price * 1.22,
    fiftyTwoWeekLow: asset.price * 0.68,
    dayHigh: Math.max(target, asset.price) * 1.004,
    dayLow: Math.min(target, asset.price) * 0.994,
    volume: demoQuote(symbol, now).volume,
    candles,
    cache: "demo",
    age: 0,
  };
}

function demoSpark(symbol: string): SparkSeries {
  const asset = assetFor(symbol);
  const quote = demoQuote(symbol);
  const rng = mulberry32(hashString(`spark|${symbol}`));
  const points: number[] = [quote.price];
  let value = quote.price;
  for (let i = 0; i < 41; i++) {
    const step = (rng() - 0.48) * asset.vol * 0.55;
    value = value / (1 + step);
    points.push(value);
  }
  points.reverse();
  return {
    symbol,
    closes: points,
    previousClose: asset.price / (1 + asset.chg / 100),
  };
}

const POPULAR_SYMBOLS = new Set(POPULAR_RESULTS.map((result) => result.symbol));

function demoSearchResult(symbol: string, asset: DemoAsset): SearchResult {
  return {
    symbol,
    name: asset.name,
    exchange: asset.exchange,
    quoteType: asset.type,
    typeDisp: typeDispForSymbol(symbol, asset.type),
    source: exchangeIdForSymbol(symbol),
    category: categoryForSymbol(symbol, asset.type),
    display: prettySymbol(symbol),
  };
}

function demoSearch(
  query: string,
  category: AssetCategory = "todas",
  exchange: ExchangeId = "todos",
): SearchResult[] {
  const popular = filterPopular(query, category, exchange);
  const q = query.trim().toLowerCase();
  // Con la búsqueda vacía se devuelve el catálogo popular filtrado.
  if (!q) return popular;

  const extras = Object.entries(ASSETS)
    .filter(([symbol]) => !POPULAR_SYMBOLS.has(symbol))
    .map(([symbol, asset]) => demoSearchResult(symbol, asset))
    .filter((result) => {
      if (category !== "todas" && result.category !== category) return false;
      if (exchange !== "todos" && result.source !== exchange) return false;
      return [
        result.symbol,
        result.display ?? "",
        result.name,
        rawSymbol(result.symbol),
      ].some((field) => field.toLowerCase().includes(q));
    });

  const rankOf = (result: SearchResult) => {
    const starts = (
      [
        result.symbol,
        result.display ?? "",
        result.name,
        rawSymbol(result.symbol),
      ] as string[]
    ).some((field) => field.toLowerCase().startsWith(q));
    return starts ? 0 : 1;
  };

  return [...popular, ...extras]
    .map((result, index) => ({ result, index, rank: rankOf(result) }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .slice(0, 40)
    .map((entry) => entry.result);
}

function loadDemoState(): AppStateData | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as AppStateData) : null;
  } catch {
    return null;
  }
}

function saveDemoState(state: AppStateData): SaveInfo {
  const body = JSON.stringify(state);
  try {
    localStorage.setItem(STORAGE_KEY, body);
  } catch {
    // almacenamiento no disponible: seguimos en memoria
  }
  return {
    path: "localStorage:wattatrading:demo-state",
    bytes: body.length,
    backups: 0,
    savedAt: Date.now(),
  };
}

export async function demoCall<T>(
  command: string,
  args?: Record<string, unknown>,
): Promise<T> {
  switch (command) {
    case "fetch_chart": {
      await sleep(DELAY_MS);
      return demoChart(
        String(args?.symbol),
        String(args?.range),
        String(args?.interval),
      ) as T;
    }
    case "fetch_quotes": {
      await sleep(90);
      const symbols = (args?.symbols as string[]) ?? [];
      return symbols.map((s) => demoQuote(s)) as T;
    }
    case "fetch_sparks": {
      await sleep(70);
      const symbols = (args?.symbols as string[]) ?? [];
      return symbols.map((s) => demoSpark(s)) as T;
    }
    case "search_symbols": {
      await sleep(140);
      const category = ASSET_CATEGORIES.some(
        (item) => item.id === args?.category,
      )
        ? (args?.category as AssetCategory)
        : "todas";
      const exchange = EXCHANGES.some((item) => item.id === args?.exchange)
        ? (args?.exchange as ExchangeId)
        : "todos";
      return demoSearch(String(args?.query ?? ""), category, exchange) as T;
    }
    case "fetch_fred": {
      await sleep(100);
      return [
        { date: "2026-12-15", value: 4.32 },
        { date: "2026-12-16", value: 4.35 },
        { date: "2026-12-17", value: 4.31 },
        { date: "2026-12-18", value: 4.29 },
      ] as T;
    }
    case "load_state":
      return loadDemoState() as T;
    case "save_state":
      return saveDemoState(args?.stateJson as AppStateData) as T;
    case "app_info":
      return {
        name: "WATATRADING",
        version: "0.1.0",
        dataDir: "navegador (modo demo)",
        stateFile: "localStorage",
        platform: "web",
        backend: "demo",
      } as T;
    default:
      throw new Error(`Comando desconocido: ${command}`);
  }
}

export function demoDefaultRange(): { range: RangeKey; interval: IntervalKey } {
  const def = rangeDef("6M");
  return { range: def.key, interval: def.defaultInterval };
}
