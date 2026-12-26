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
import { syntheticOrderBook, type OrderBookResponse } from "@/lib/orderBook";
import type { UpdateStatus } from "@/lib/update";
import type {
  AppStateData,
  CalendarEvent,
  Candle,
  ChartEvent,
  ChartResponse,
  ExportResult,
  FinancialPeriod,
  Financials,
  Fundamentals,
  IntervalKey,
  MarketMovers,
  MarketNewsItem,
  MoverRow,
  NewsItem,
  OpenInterestPoint,
  OptionQuote,
  OptionsSnapshot,
  Quote,
  RangeKey,
  SaveInfo,
  ScreenerRow,
  SearchResult,
  SectorRow,
  SparkSeries,
  WebhookResult,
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

  const dailyLike = step >= 86_400;
  const events: ChartEvent[] = [];
  if (dailyLike && bars >= 20) {
    const addEvent = (type: ChartEvent["type"], label: string, index: number, value?: number) => {
      const bar = candles[Math.max(0, Math.min(candles.length - 1, index))];
      events.push({ time: bar.time, type, label, value: value ?? null });
    };
    addEvent("earnings", "Resultados", Math.floor(bars * 0.24));
    addEvent("dividend", `Dividendo ${(target * 0.002).toFixed(2)} $`, Math.floor(bars * 0.48), target * 0.002);
    addEvent("earnings", "Resultados", Math.floor(bars * 0.72));
    addEvent("dividend", `Dividendo ${(target * 0.0022).toFixed(2)} $`, Math.floor(bars * 0.9), target * 0.0022);
  }
  const adjClose = candles.map((candle, index) =>
    index === candles.length - 1
      ? candle.close
      : candle.close * (0.97 + (0.03 * index) / Math.max(1, candles.length - 1)),
  );

  // Open interest sintético (dólares) para el heatmap de liquidaciones en modo demo:
  // nivel típico proporcional al giro negociado y flujos ligados a la dirección de la vela.
  const oiRng = mulberry32(hashString(`${symbol}|open-interest`));
  const turnovers = candles.map((candle) => candle.close * candle.volume).sort((a, b) => a - b);
  const medianTurnover = turnovers[Math.floor(turnovers.length / 2)] ?? 0;
  const baseOi = Math.max(50_000_000, medianTurnover * (step >= 86_400 ? 0.5 : 18));
  let oi = baseOi;
  const openInterest: OpenInterestPoint[] = candles.map((candle) => {
    const turnover = candle.close * candle.volume;
    const bias = candle.close >= candle.open ? 1 : -1;
    // Flujo mixto: la mayoría sigue el color de la vela y una parte abre en contra,
    // para que la demo muestre niveles largos y cortos como los datos reales.
    const direction = oiRng() < 0.68 ? bias : -bias;
    const flow = turnover * 0.04 * (0.35 + oiRng() * 1.3) * direction * (step >= 86_400 ? 0.5 : 1);
    oi = Math.max(baseOi * 0.3, oi + flow - (oi - baseOi) * 0.06);
    return { time: candle.time, value: oi };
  });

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
    openInterest,
    cache: "demo",
    age: 0,
    events,
    adjClose,
    fiftyDayAverage: target * 0.985,
    twoHundredDayAverage: target * 0.94,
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

/* ------------------------------------------------------------------ */
/* Datos demo para los módulos de investigación                        */
/* ------------------------------------------------------------------ */

const SECTOR_DEFS: Array<{ symbol: string; name: string }> = [
  { symbol: "XLK", name: "Tecnología" },
  { symbol: "XLF", name: "Financiero" },
  { symbol: "XLV", name: "Salud" },
  { symbol: "XLY", name: "Consumo discrecional" },
  { symbol: "XLP", name: "Consumo básico" },
  { symbol: "XLE", name: "Energía" },
  { symbol: "XLI", name: "Industrial" },
  { symbol: "XLB", name: "Materiales" },
  { symbol: "XLRE", name: "Inmobiliario" },
  { symbol: "XLU", name: "Servicios públicos" },
  { symbol: "XLC", name: "Comunicaciones" },
];

const INDUSTRY_NAMES = [
  "Software",
  "Semiconductores",
  "Servicios financieros",
  "Salud y farmacia",
  "Comercio electrónico",
  "Energía renovable",
  "Automatización industrial",
  "Medios y entretenimiento",
];

const DAY_MS = 86_400_000;

function seededRandom(symbol: string, salt: string): () => number {
  return mulberry32(hashString(`${salt}|${symbol}`));
}

function roundTo(value: number, digits = 2): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function demoFundamentals(symbol: string): Fundamentals {
  const quote = demoQuote(symbol);
  const asset = assetFor(symbol);
  const rng = seededRandom(symbol, "fund");
  const now = Date.now();
  const price = quote.price;
  const isEquity = asset.type === "EQUITY";
  const isFund = asset.type === "ETF" || asset.type === "MUTUALFUND";
  const marketCap = quote.marketCap ?? (isEquity || isFund ? price * (4e8 + rng() * 9e9) : null);
  const pe = isEquity ? roundTo(11 + rng() * 32) : null;
  const eps = pe ? roundTo(price / pe) : null;
  const revenue = isEquity && marketCap ? marketCap * (0.18 + rng() * 0.25) : null;
  const margin = 0.08 + rng() * 0.28;
  return {
    symbol,
    asOf: now,
    name: asset.name,
    sector: isEquity || isFund ? SECTOR_DEFS[Math.floor(rng() * SECTOR_DEFS.length)].name : null,
    industry: isEquity ? INDUSTRY_NAMES[Math.floor(rng() * INDUSTRY_NAMES.length)] : null,
    country: isEquity ? "Estados Unidos" : null,
    employees: isEquity ? Math.round(800 + rng() * 180_000) : null,
    summary: isEquity
      ? `${asset.name} opera en el sector de ${SECTOR_DEFS[Math.floor(rng() * SECTOR_DEFS.length)].name.toLowerCase()}. Este resumen es un dato de demostración para el modo navegador.`
      : null,
    quoteType: asset.type,
    currency: quote.currency ?? "USD",
    exchange: quote.exchange,
    marketCap,
    enterpriseValue: marketCap ? marketCap * (1.02 + rng() * 0.18) : null,
    trailingPE: pe,
    forwardPE: pe ? roundTo(pe * (0.78 + rng() * 0.16)) : null,
    pegRatio: pe ? roundTo(0.8 + rng() * 1.8) : null,
    priceToBook: isEquity ? roundTo(1.2 + rng() * 9) : null,
    priceToSales: isEquity ? roundTo(1 + rng() * 10) : null,
    epsTrailing: eps,
    epsForward: eps ? roundTo(eps * (1.05 + rng() * 0.18)) : null,
    dividendRate: isEquity || isFund ? roundTo(price * 0.003 + rng()) : null,
    dividendYield: isEquity || isFund ? roundTo(0.4 + rng() * 3.2) : null,
    payoutRatio: isEquity ? roundTo(0.12 + rng() * 0.55) : null,
    exDividendDate: isEquity || isFund ? now + Math.round(6 + rng() * 50) * DAY_MS : null,
    fiveYearAvgDividendYield: isFund ? roundTo(1.2 + rng() * 1.6) : null,
    beta: roundTo(0.65 + rng() * 1.1),
    fiftyTwoWeekHigh: quote.fiftyTwoWeekHigh ?? price * 1.2,
    fiftyTwoWeekLow: quote.fiftyTwoWeekLow ?? price * 0.75,
    fiftyDayAverage: price * (0.97 + rng() * 0.05),
    twoHundredDayAverage: price * (0.9 + rng() * 0.12),
    sharesOutstanding: marketCap ? Math.round(marketCap / price) : null,
    floatShares: marketCap ? Math.round((marketCap / price) * (0.7 + rng() * 0.25)) : null,
    heldPercentInsiders: isEquity ? roundTo(rng() * 12) : null,
    heldPercentInstitutions: isEquity ? roundTo(45 + rng() * 45) : null,
    shortPercentOfFloat: isEquity ? roundTo(rng() * 6) : null,
    shortRatio: isEquity ? roundTo(0.8 + rng() * 5) : null,
    avgVolume: quote.volume ? Math.round(quote.volume * (0.7 + rng() * 0.8)) : null,
    volume: quote.volume,
    revenue,
    revenueGrowth: isEquity ? roundTo((rng() - 0.3) * 28) : null,
    grossMargins: isEquity ? roundTo(0.25 + rng() * 0.45) : null,
    operatingMargins: isEquity ? roundTo(margin) : null,
    profitMargins: isEquity ? roundTo(margin * (0.65 + rng() * 0.3)) : null,
    ebitda: revenue ? revenue * (0.12 + rng() * 0.25) : null,
    returnOnEquity: isEquity ? roundTo(0.04 + rng() * 0.32) : null,
    returnOnAssets: isEquity ? roundTo(0.02 + rng() * 0.16) : null,
    totalCash: isEquity && marketCap ? marketCap * (0.03 + rng() * 0.12) : null,
    totalDebt: isEquity && marketCap ? marketCap * (0.05 + rng() * 0.35) : null,
    debtToEquity: isEquity ? roundTo(15 + rng() * 140) : null,
    currentRatio: isEquity ? roundTo(0.9 + rng() * 2.2) : null,
    quickRatio: isEquity ? roundTo(0.7 + rng() * 1.8) : null,
    freeCashflow: revenue ? revenue * (0.04 + rng() * 0.16) : null,
    operatingCashflow: revenue ? revenue * (0.08 + rng() * 0.18) : null,
    bookValue: isEquity ? roundTo(price * (0.15 + rng() * 0.4)) : null,
    recommendationKey: isEquity ? ["buy", "hold", "strong_buy", "underperform"][Math.floor(rng() * 4)] : null,
    recommendationMean: isEquity ? roundTo(1.5 + rng() * 2.2) : null,
    numberOfAnalystOpinions: isEquity ? Math.round(4 + rng() * 30) : null,
    targetMean: isEquity ? roundTo(price * (0.95 + rng() * 0.35)) : null,
    targetHigh: isEquity ? roundTo(price * (1.15 + rng() * 0.35)) : null,
    targetLow: isEquity ? roundTo(price * (0.72 + rng() * 0.2)) : null,
    targetMedian: isEquity ? roundTo(price * (1 + rng() * 0.25)) : null,
    earningsDate: isEquity ? now + Math.round(3 + rng() * 40) * DAY_MS : null,
    revenueEstimate: revenue ? revenue * (1.02 + rng() * 0.12) : null,
    earningsEstimate: eps ? eps * (1.03 + rng() * 0.14) : null,
    netAssets: isFund && marketCap ? marketCap : null,
    expenseRatio: isFund ? roundTo(0.03 + rng() * 0.6) : null,
    category: isFund ? "Índice amplio" : null,
    navPrice: isFund ? price : null,
    totalHoldings: isFund ? Math.round(50 + rng() * 450) : null,
  };
}

function demoFinancials(symbol: string): Financials {
  const quote = demoQuote(symbol);
  const rng = seededRandom(symbol, "fin");
  const baseRevenue = quote.price * (4e7 + rng() * 8e9);
  const now = new Date();
  const annual: FinancialPeriod[] = [];
  for (let i = 0; i < 4; i++) {
    const year = now.getUTCFullYear() - 4 + i;
    const growth = 1 + (i - 3) * (0.045 + rng() * 0.03);
    const revenue = baseRevenue * growth;
    const netIncome = revenue * (0.08 + rng() * 0.16);
    annual.push({
      date: `${year}-12-31`,
      revenue: roundTo(revenue, 0),
      netIncome: roundTo(netIncome, 0),
      eps: roundTo(netIncome / (quote.marketCap && quote.price > 0 ? quote.marketCap / quote.price : 1e8)),
      grossProfit: roundTo(revenue * (0.32 + rng() * 0.3), 0),
      operatingIncome: roundTo(revenue * (0.12 + rng() * 0.18), 0),
      ebitda: roundTo(revenue * (0.17 + rng() * 0.2), 0),
      freeCashFlow: roundTo(revenue * (0.05 + rng() * 0.14), 0),
      operatingCashFlow: roundTo(revenue * (0.1 + rng() * 0.15), 0),
    });
  }
  const quarterly: FinancialPeriod[] = [];
  for (let i = 0; i < 8; i++) {
    const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (7 - i) * 3, 28));
    const revenue = (baseRevenue / 4) * (0.88 + i * 0.02 + rng() * 0.05);
    const netIncome = revenue * (0.07 + rng() * 0.15);
    quarterly.push({
      date: date.toISOString().slice(0, 10),
      revenue: roundTo(revenue, 0),
      netIncome: roundTo(netIncome, 0),
      eps: roundTo((netIncome / baseRevenue) * 2.4, 2),
      grossProfit: roundTo(revenue * (0.3 + rng() * 0.3), 0),
      operatingIncome: roundTo(revenue * (0.1 + rng() * 0.18), 0),
      ebitda: roundTo(revenue * (0.16 + rng() * 0.18), 0),
      freeCashFlow: roundTo(revenue * (0.05 + rng() * 0.12), 0),
      operatingCashFlow: roundTo(revenue * (0.09 + rng() * 0.14), 0),
    });
  }
  const epsHistory = quarterly.map((period) => ({
    date: period.date,
    eps: period.eps ?? 0,
  }));
  const earningsSurprises = quarterly.slice(-4).map((period) => {
    const estimate = (period.eps ?? 0.5) * (0.92 + rng() * 0.1);
    const actual = period.eps ?? 0.5;
    return {
      date: period.date,
      actual: roundTo(actual),
      estimate: roundTo(estimate),
      surprisePct: estimate !== 0 ? roundTo(((actual - estimate) / Math.abs(estimate)) * 100) : 0,
    };
  });
  const total = 24 + Math.floor(rng() * 12);
  const strongBuy = Math.round(total * 0.3);
  const buy = Math.round(total * 0.35);
  const hold = Math.round(total * 0.22);
  const sell = Math.max(0, total - strongBuy - buy - hold - 1);
  return {
    symbol,
    annual,
    quarterly,
    epsHistory,
    earningsSurprises,
    recommendations: [
      { period: "Actual", strongBuy, buy, hold, sell, strongSell: 1 },
      { period: "Hace 1 mes", strongBuy: strongBuy + 1, buy: buy - 1, hold, sell, strongSell: 1 },
      { period: "Hace 3 meses", strongBuy, buy, hold: hold + 1, sell: Math.max(0, sell - 1), strongSell: 1 },
    ],
    targets: {
      current: quote.price,
      low: quote.price * 0.8,
      median: quote.price * 1.08,
      high: quote.price * 1.3,
    },
  };
}

function demoNews(symbols: string[]): NewsItem[] {
  const targets = symbols.length > 0 ? symbols : ["SPY"];
  const now = Date.now();
  const templates = [
    "Lo que el mercado espera de sus próximos resultados",
    "Analistas ajustan su precio objetivo",
    "Claves del movimiento reciente y niveles a vigilar",
    "Nuevos datos del sector y su impacto en la acción",
    "Resumen de la sesión: volumen y flujo de opciones",
    "Guía para inversores: qué mirar esta semana",
  ];
  const publishers = ["Reuters", "Bloomberg", "MarketWatch", "Yahoo Finance", "Barron's"];
  const items: NewsItem[] = [];
  for (const symbol of targets.slice(0, 8)) {
    const rng = seededRandom(symbol, "news");
    for (let i = 0; i < 3; i++) {
      const title = templates[Math.floor(rng() * templates.length)];
      items.push({
        id: `news_${symbol}_${i}`,
        title: `${prettySymbol(symbol)} · ${title}`,
        publisher: publishers[Math.floor(rng() * publishers.length)],
        link: `https://finance.yahoo.com/quote/${encodeURIComponent(symbol)}/news`,
        publishedAt: now - (i * 4 + 1 + Math.floor(rng() * 3)) * 3_600_000,
        symbols: [symbol],
        thumbnail: null,
      });
    }
  }
  return items.sort((a, b) => b.publishedAt - a.publishedAt).slice(0, 80);
}

function demoMarketNews(): MarketNewsItem[] {
  const now = Date.now();
  const sample: Array<{ source: string; title: string; summary: string; link: string }> = [
    {
      source: "coindesk",
      title: "Bitcoin se mantiene sobre soporte clave mientras el mercado espera datos de inflación",
      summary: "Los operadores vigilan el volumen y la reacción de las réplicas ante la próxima cita macro.",
      link: "https://www.coindesk.com/markets",
    },
    {
      source: "investing",
      title: "Los índices europeos abren con cautela pendientes de los bancos centrales",
      summary: "El apetito por el riesgo sigue limitado y el foco se desplaza a los próximos discursos oficiales.",
      link: "https://es.investing.com/news/stock-market-news",
    },
    {
      source: "fxstreet",
      title: "El dólar se estabiliza antes del PCE de EE. UU. y el euro recupera terreno",
      summary: "La volatilidad se concentra en los pares principales a la espera de referencias de inflación.",
      link: "https://www.fxstreet.es/noticias/",
    },
  ];
  return sample.map((item, index) => ({
    id: `mnews_demo_${index}`,
    source: item.source,
    title: item.title,
    link: item.link,
    publishedAt: now - (index + 1) * 25 * 60_000,
    summary: item.summary,
    image: null,
  }));
}

function demoCalendar(symbols: string[]): CalendarEvent[] {
  const targets = symbols.length > 0 ? symbols : ["SPY"];
  const now = Date.now();
  const events: CalendarEvent[] = [];
  for (const symbol of targets.slice(0, 40)) {
    const asset = assetFor(symbol);
    const rng = seededRandom(symbol, "cal");
    const name = asset.name;
    if (asset.type === "EQUITY") {
      const date = now + Math.round(1 + rng() * 38) * DAY_MS;
      events.push({
        id: `cal_earn_${symbol}`,
        symbol,
        name,
        type: "earnings",
        date,
        time: rng() > 0.5 ? "post" : "pre",
        estimate: roundTo(0.8 + rng() * 4),
        detail: "Resultados trimestrales",
      });
      if (rng() > 0.35) {
        const exDate = now + Math.round(2 + rng() * 40) * DAY_MS;
        const amount = roundTo(0.2 + rng() * 1.8);
        events.push({
          id: `cal_exdiv_${symbol}`,
          symbol,
          name,
          type: "ex_dividend",
          date: exDate,
          amount,
          detail: "Fecha ex-dividendo",
        });
        events.push({
          id: `cal_div_${symbol}`,
          symbol,
          name,
          type: "dividend",
          date: exDate + 14 * DAY_MS,
          amount,
          detail: "Pago de dividendo",
        });
      }
    }
  }
  return events.sort((a, b) => a.date - b.date);
}

function normCdf(x: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const density = 0.3989423 * Math.exp((-x * x) / 2);
  const tail =
    density * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return x > 0 ? 1 - tail : tail;
}

function blackScholes(
  spot: number,
  strike: number,
  years: number,
  vol: number,
  rate: number,
  isCall: boolean,
): number {
  if (years <= 0 || spot <= 0 || strike <= 0) {
    return Math.max(0, isCall ? spot - strike : strike - spot);
  }
  const root = vol * Math.sqrt(years);
  const d1 = (Math.log(spot / strike) + (rate + (vol * vol) / 2) * years) / root;
  const d2 = d1 - root;
  return isCall
    ? spot * normCdf(d1) - strike * Math.exp(-rate * years) * normCdf(d2)
    : strike * Math.exp(-rate * years) * normCdf(-d2) - spot * normCdf(-d1);
}

function nextFridays(now: number, count: number): number[] {
  const out: number[] = [];
  const cursor = new Date(now);
  cursor.setUTCHours(20, 0, 0, 0);
  while (out.length < count) {
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    if (cursor.getUTCDay() === 5) out.push(cursor.getTime());
  }
  return out;
}

function demoOptions(symbol: string, expiration: number | null): OptionsSnapshot {
  const quote = demoQuote(symbol);
  const now = Date.now();
  const expirations = nextFridays(now, 4);
  const chosen =
    expiration && expirations.includes(expiration) ? expiration : expirations[0];
  const rng = seededRandom(`${symbol}|${chosen}`, "opt");
  const spot = quote.price;
  const step =
    spot > 1000 ? 50 : spot > 250 ? 10 : spot > 100 ? 5 : spot > 25 ? 2.5 : spot > 5 ? 1 : 0.25;
  const atm = Math.round(spot / step) * step;
  const years = Math.max(1 / 365, (chosen - now) / (365 * DAY_MS));
  const calls: OptionQuote[] = [];
  const puts: OptionQuote[] = [];
  for (let offset = -10; offset <= 10; offset++) {
    const strike = Math.max(step, roundTo(atm + offset * step, 2));
    const moneyness = Math.log(strike / spot);
    const ivCall = Math.max(0.08, 0.24 + moneyness * 0.25 + (rng() - 0.5) * 0.03);
    const ivPut = Math.max(0.08, 0.26 - moneyness * 0.3 + (rng() - 0.5) * 0.03);
    const callMid = Math.max(0.01, blackScholes(spot, strike, years, ivCall, 0.04, true));
    const putMid = Math.max(0.01, blackScholes(spot, strike, years, ivPut, 0.04, false));
    const spread = Math.max(0.02, callMid * 0.04);
    const putSpread = Math.max(0.02, putMid * 0.04);
    calls.push({
      contractSymbol: `${symbol}${chosen}${strike}C`,
      strike,
      lastPrice: roundTo(callMid),
      bid: roundTo(Math.max(0.01, callMid - spread / 2)),
      ask: roundTo(callMid + spread / 2),
      change: roundTo((rng() - 0.5) * callMid * 0.3),
      percentChange: roundTo((rng() - 0.5) * 30),
      volume: Math.round(rng() * 2500),
      openInterest: Math.round(100 + rng() * 6000),
      impliedVolatility: roundTo(ivCall),
      inTheMoney: strike < spot,
    });
    puts.push({
      contractSymbol: `${symbol}${chosen}${strike}P`,
      strike,
      lastPrice: roundTo(putMid),
      bid: roundTo(Math.max(0.01, putMid - putSpread / 2)),
      ask: roundTo(putMid + putSpread / 2),
      change: roundTo((rng() - 0.5) * putMid * 0.3),
      percentChange: roundTo((rng() - 0.5) * 30),
      volume: Math.round(rng() * 2500),
      openInterest: Math.round(100 + rng() * 6000),
      impliedVolatility: roundTo(ivPut),
      inTheMoney: strike > spot,
    });
  }
  return {
    symbol,
    underlyingPrice: spot,
    expirations,
    expiration: chosen,
    calls,
    puts,
    fetchedAt: now,
  };
}

function demoScreener(symbols: string[]): ScreenerRow[] {
  const now = Date.now();
  return symbols.map((symbol) => {
    const quote = demoQuote(symbol, now);
    const asset = assetFor(symbol);
    const rng = seededRandom(symbol, "screen");
    const price = quote.price;
    const perf1m = roundTo((rng() - 0.42) * 16);
    const perf1w = roundTo(perf1m * 0.3 + (rng() - 0.5) * 4);
    const perf1y = roundTo((rng() - 0.3) * 55);
    const perfYtd = roundTo((rng() - 0.35) * 32);
    const dist50 = roundTo((rng() - 0.5) * 14);
    const dist200 = roundTo((rng() - 0.5) * 28);
    const pe = asset.type === "EQUITY" ? roundTo(9 + rng() * 34) : null;
    const dividendYield = asset.type === "EQUITY" || asset.type === "ETF" ? roundTo(rng() * 3.4) : null;
    const marketCap = quote.marketCap ?? (asset.type === "EQUITY" ? price * (3e8 + rng() * 8e10) : null);
    const avgVolume = quote.volume ? Math.round(quote.volume * (0.55 + rng() * 0.9)) : null;
    const relVolume =
      quote.volume && avgVolume ? roundTo(quote.volume / Math.max(1, avgVolume)) : null;
    return {
      symbol,
      name: quote.name,
      price,
      changePct: quote.changePercent,
      perf1w,
      perf1m,
      perfYtd,
      perf1y,
      rsi14: roundTo(28 + rng() * 48),
      sma50: roundTo(price / (1 + dist50 / 100)),
      sma200: roundTo(price / (1 + dist200 / 100)),
      dist50,
      dist200,
      off52High: -roundTo(rng() * 22),
      pe,
      dividendYield,
      marketCap,
      avgVolume,
      relVolume,
      nextEarnings:
        asset.type === "EQUITY" ? now + Math.round(2 + rng() * 35) * DAY_MS : null,
      spark: demoSpark(symbol).closes,
    };
  });
}

function demoMarketMovers(): MarketMovers {
  const now = Date.now();
  const rows: MoverRow[] = Object.keys(ASSETS)
    .filter((symbol) => ASSETS[symbol].type === "EQUITY" || ASSETS[symbol].type === "ETF")
    .map((symbol) => {
      const quote = demoQuote(symbol, now);
      return {
        symbol,
        name: quote.name,
        price: quote.price,
        changePct: quote.changePercent,
        volume: quote.volume,
        marketCap: quote.marketCap,
      };
    });
  const byChange = [...rows].sort((a, b) => (b.changePct ?? 0) - (a.changePct ?? 0));
  const byVolume = [...rows].sort((a, b) => (b.volume ?? 0) - (a.volume ?? 0));
  const sectors: SectorRow[] = SECTOR_DEFS.map((sector) => {
    const rng = seededRandom(sector.symbol, "sector");
    return {
      symbol: sector.symbol,
      name: sector.name,
      changePct: roundTo((rng() - 0.42) * 3.4),
    };
  });
  return {
    gainers: byChange.slice(0, 8),
    losers: byChange.slice(-8).reverse(),
    active: byVolume.slice(0, 8),
    trending: byChange.slice(0, 4).concat(byChange.slice(-2)),
    sectors,
    fetchedAt: now,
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
        version: "0.3.7",
        dataDir: "navegador (modo demo)",
        stateFile: "localStorage",
        platform: "web",
        backend: "demo",
      } as T;
    case "fetch_fundamentals": {
      await sleep(DELAY_MS);
      const result: Fundamentals = demoFundamentals(String(args?.symbol ?? "AAPL"));
      return result as T;
    }
    case "fetch_financials": {
      await sleep(DELAY_MS);
      const result: Financials = demoFinancials(String(args?.symbol ?? "AAPL"));
      return result as T;
    }
    case "fetch_news": {
      await sleep(120);
      const result: NewsItem[] = demoNews((args?.symbols as string[]) ?? []);
      return result as T;
    }
    case "fetch_market_news": {
      await sleep(180);
      const result: MarketNewsItem[] = demoMarketNews();
      return result as T;
    }
    case "fetch_calendar": {
      await sleep(120);
      const result: CalendarEvent[] = demoCalendar((args?.symbols as string[]) ?? []);
      return result as T;
    }
    case "fetch_options": {
      await sleep(DELAY_MS);
      const expiration =
        typeof args?.expiration === "number" ? (args.expiration as number) : null;
      const result: OptionsSnapshot = demoOptions(String(args?.symbol ?? "AAPL"), expiration);
      return result as T;
    }
    case "fetch_screener": {
      await sleep(DELAY_MS);
      const result: ScreenerRow[] = demoScreener((args?.symbols as string[]) ?? []);
      return result as T;
    }
    case "fetch_market_movers": {
      await sleep(120);
      const result: MarketMovers = demoMarketMovers();
      return result as T;
    }
    case "fetch_order_book": {
      await sleep(60);
      const symbol = String(args?.symbol ?? "BINANCE:BTCUSDT");
      const levels = typeof args?.levels === "number" ? args.levels : 14;
      const baseQuote = demoQuote(symbol);
      const result: OrderBookResponse = syntheticOrderBook(
        symbol,
        baseQuote.price,
        levels,
        Date.now(),
      );
      return result as T;
    }
    case "send_webhook": {
      await sleep(80);
      const result: WebhookResult = {
        ok: false,
        error:
          "Los avisos externos (Telegram/Discord) solo se envían desde la app de escritorio.",
      };
      return result as T;
    }
    case "account_status":
      return { configured: false, signedIn: false, user: null } as T;
    case "account_sign_out":
      return null as T;
    case "account_sign_up":
    case "account_sign_in":
    case "account_delete_cloud_data":
    case "account_link_start":
    case "account_link_poll":
    case "account_link_approve":
    case "sync_pull":
    case "sync_push":
      throw new Error("Las cuentas en la nube no están configuradas.");
    case "update_check": {
      await sleep(80);
      const result: UpdateStatus = {
        currentVersion: "0.0.0",
        available: false,
        latestVersion: null,
        highlights: [],
        notes: null,
        pubDate: null,
      };
      return result as T;
    }
    case "update_install":
      throw new Error("Las actualizaciones solo están disponibles en la app instalada.");
    case "save_export": {
      await sleep(30);
      const fileName = String(args?.fileName ?? "export.txt").replace(/[\\/:*?"<>|]/g, "_");
      const content = String(args?.content ?? "");
      if (typeof document !== "undefined") {
        try {
          const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
          const url = URL.createObjectURL(blob);
          const anchor = document.createElement("a");
          anchor.href = url;
          anchor.download = fileName;
          document.body.appendChild(anchor);
          anchor.click();
          anchor.remove();
          window.setTimeout(() => URL.revokeObjectURL(url), 1500);
        } catch {
          // Sin descarga disponible: devolvemos la ruta simulada igualmente.
        }
      }
      const result: ExportResult = { path: `Descargas (navegador)/${fileName}` };
      return result as T;
    }
    default:
      throw new Error(`Comando desconocido: ${command}`);
  }
}

export function demoDefaultRange(): { range: RangeKey; interval: IntervalKey } {
  const def = rangeDef("6M");
  return { range: def.key, interval: def.defaultInterval };
}
