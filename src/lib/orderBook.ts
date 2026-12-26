/**
 * Lógica pura del libro de órdenes (DOM / Depth of Market, solo lectura).
 * Calcula profundidad acumulada, spread exacto sin ruido de punto flotante
 * (p. ej. 0.10000000000582077 → 0.1) e imbalance bid/ask en [-1, 1].
 */

export interface RawOrderBookLevel {
  price: number;
  size: number;
}

export interface OrderBookLevel {
  price: number;
  size: number;
  cumulative: number;
}

export interface OrderBookResponse {
  symbol: string;
  exchange: string;
  bids: RawOrderBookLevel[];
  asks: RawOrderBookLevel[];
  timestampMs: number;
}

export interface OrderBookSnapshot {
  symbol: string;
  exchange: string;
  bids: OrderBookLevel[];
  asks: OrderBookLevel[];
  spread: number | null;
  spreadPct: number | null;
  mid: number | null;
  imbalance: number;
  maxCumulative: number;
  timestampMs: number;
}

/** Resta segura sin artefactos IEEE-754 (redondea según la precisión real de ambos operandos). */
function exactDiff(a: number, b: number): number {
  const decimals = (v: number): number => {
    const s = v.toString();
    if (s.includes("e-")) {
      const [mantissa, exp] = s.split("e-");
      const frac = mantissa.split(".")[1]?.length ?? 0;
      return frac + Number(exp);
    }
    const dot = s.indexOf(".");
    return dot === -1 ? 0 : s.length - dot - 1;
  };
  const scale = Math.min(12, Math.max(decimals(a), decimals(b)));
  const factor = 10 ** scale;
  return Math.round((a - b) * factor) / factor;
}

export function buildOrderBookSnapshot(
  raw: OrderBookResponse,
  maxLevels = 14,
): OrderBookSnapshot {
  const limit = Math.max(1, Math.min(50, Math.floor(maxLevels)));
  const cleanSide = (rows: RawOrderBookLevel[], sortDesc: boolean): OrderBookLevel[] => {
    const valid = rows.filter(
      (r) =>
        Number.isFinite(r.price) &&
        r.price > 0 &&
        Number.isFinite(r.size) &&
        r.size >= 0,
    );
    valid.sort((a, b) => (sortDesc ? b.price - a.price : a.price - b.price));
    let cumulative = 0;
    return valid.slice(0, limit).map((row) => {
      cumulative += row.size;
      return { price: row.price, size: row.size, cumulative };
    });
  };

  const bids = cleanSide(raw.bids, true);
  const asks = cleanSide(raw.asks, false);

  const bestBid = bids[0]?.price ?? null;
  const bestAsk = asks[0]?.price ?? null;
  const spread =
    bestBid != null && bestAsk != null && bestAsk >= bestBid
      ? exactDiff(bestAsk, bestBid)
      : null;
  const mid = bestBid != null && bestAsk != null ? (bestBid + bestAsk) / 2 : null;
  const spreadPct = spread != null && mid != null && mid > 0 ? (spread / mid) * 100 : null;

  const totalBid = bids.length > 0 ? bids[bids.length - 1].cumulative : 0;
  const totalAsk = asks.length > 0 ? asks[asks.length - 1].cumulative : 0;
  const total = totalBid + totalAsk;
  const imbalance = total > 0 ? (totalBid - totalAsk) / total : 0;
  const maxCumulative = Math.max(totalBid, totalAsk, 0);

  return {
    symbol: raw.symbol,
    exchange: raw.exchange,
    bids,
    asks,
    spread,
    spreadPct,
    mid,
    imbalance,
    maxCumulative,
    timestampMs: raw.timestampMs,
  };
}

/** Determina si un símbolo admite libro L2 público (exchanges cripto). */
export function supportsOrderBook(symbol: string): boolean {
  const upper = symbol.trim().toUpperCase();
  return (
    upper.startsWith("BINANCE:") ||
    upper.startsWith("BINANCE_FUTURES:") ||
    upper.startsWith("COINBASE:") ||
    upper.startsWith("BYBIT:") ||
    upper.startsWith("BYBIT_FUTURES:")
  );
}

/** Genera un libro L2 sintético determinista para el modo demo. */
export function syntheticOrderBook(
  symbol: string,
  midPrice: number,
  levels = 14,
  nowMs = Date.now(),
): OrderBookResponse {
  const price = Number.isFinite(midPrice) && midPrice > 0 ? midPrice : 100;
  const tick =
    price >= 10_000 ? 0.1 : price >= 100 ? 0.01 : price >= 1 ? 0.001 : 0.0001;
  const decimals = tick >= 0.1 ? 1 : tick >= 0.01 ? 2 : tick >= 0.001 ? 3 : 4;
  const factor = 10 ** decimals;
  const roundedMid = Math.round(price / tick) * tick;

  const hash = (seed: number): number => {
    let x = seed >>> 0;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return ((x >>> 0) % 10_000) / 10_000;
  };
  let symHash = 2166136261;
  for (let i = 0; i < symbol.length; i += 1) {
    symHash ^= symbol.charCodeAt(i);
    symHash = Math.imul(symHash, 16777619);
  }
  const bucket = Math.floor(nowMs / 2000);
  const bids: RawOrderBookLevel[] = [];
  const asks: RawOrderBookLevel[] = [];
  for (let i = 0; i < levels; i += 1) {
    const step = (i + 1) * tick;
    const bidPrice = Math.max(tick, Math.round((roundedMid - step) * factor) / factor);
    const askPrice = Math.round((roundedMid + step) * factor) / factor;
    const base = (i + 1) * 0.45;
    bids.push({
      price: bidPrice,
      size: Math.round((base + hash(symHash + bucket * 31 + i * 7) * 2.4) * 1000) / 1000,
    });
    asks.push({
      price: askPrice,
      size: Math.round((base + hash(symHash ^ 0x5a5a5a5a + bucket * 17 + i * 13) * 2.4) * 1000) / 1000,
    });
  }
  return {
    symbol,
    exchange: "demo",
    bids,
    asks,
    timestampMs: nowMs,
  };
}
