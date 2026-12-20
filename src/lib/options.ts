import type { OptionQuote, OptionsSnapshot } from "@/lib/types";

const DAY_MS = 86_400_000;
const YEAR_DAYS = 365;

/** Patas call y put de una misma cadena (un vencimiento). */
export type OptionChain = Pick<OptionsSnapshot, "calls" | "puts">;

export interface PutCallTotals {
  callVolume: number;
  putVolume: number;
  /** Ratio put/call de volumen; null si no hay volumen en calls. */
  volumeRatio: number | null;
  callOpenInterest: number;
  putOpenInterest: number;
  /** Ratio put/call de interés abierto; null si no hay OI en calls. */
  oiRatio: number | null;
}

export interface AtmStraddle {
  strike: number;
  callPrice: number | null;
  putPrice: number | null;
  /** Prima del straddle (call + put); null si falta alguna pata. */
  price: number | null;
  /** IV ATM en porcentaje: media de las patas disponibles. */
  iv: number | null;
}

function finite(value: number | null | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** Normaliza una IV a porcentaje (0,245 → 24,5). */
export function normalizeIv(value: number | null | undefined): number | null {
  const v = finite(value);
  if (v == null || v <= 0) return null;
  return v <= 3 ? v * 100 : v;
}

/** Precio utilizable de una prima: último si es positivo; si no, punto medio bid/ask. */
export function optionPrice(quote: OptionQuote | null | undefined): number | null {
  if (!quote) return null;
  const last = finite(quote.lastPrice);
  if (last != null && last > 0) return last;
  const bid = finite(quote.bid);
  const ask = finite(quote.ask);
  if (bid != null && ask != null && bid > 0 && ask > 0) return (bid + ask) / 2;
  if (bid != null && bid > 0) return bid;
  if (ask != null && ask > 0) return ask;
  return null;
}

/** Variación porcentual del contrato; deriva desde `change` si falta `percentChange`. */
export function quoteChangePct(quote: OptionQuote | null | undefined): number | null {
  if (!quote) return null;
  const pct = finite(quote.percentChange);
  if (pct != null) return pct;
  const last = finite(quote.lastPrice);
  const change = finite(quote.change);
  if (last == null || change == null) return null;
  const previous = last - change;
  return previous > 0 ? (change / previous) * 100 : null;
}

function uniqueStrikes(quotes: OptionChain): number[] {
  const set = new Set<number>();
  for (const quote of [...quotes.calls, ...quotes.puts]) {
    const strike = finite(quote.strike);
    if (strike != null && strike > 0) set.add(strike);
  }
  return [...set].sort((a, b) => a - b);
}

/** Vencimientos únicos, ordenados de más cercano a más lejano (máx. `limit`). */
export function pickExpiries(expirations: readonly number[], limit = 4): number[] {
  const set = new Set<number>();
  for (const value of expirations) {
    const t = finite(value);
    if (t != null && t > 0) set.add(t);
  }
  return [...set]
    .sort((a, b) => a - b)
    .slice(0, Math.max(0, Math.floor(limit)));
}

/** Días naturales que faltan hasta el vencimiento (0 si ya venció). */
export function daysToExpiry(expiration: number, now: number = Date.now()): number {
  if (!Number.isFinite(expiration) || !Number.isFinite(now)) return 0;
  const target = new Date(expiration);
  const today = new Date(now);
  const targetDay = Date.UTC(target.getFullYear(), target.getMonth(), target.getDate());
  const todayDay = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  return Math.max(0, Math.round((targetDay - todayDay) / DAY_MS));
}

/** Strike más cercano al spot; sin spot válido usa el strike mediano. */
export function nearestStrike(
  quotes: OptionChain,
  spot: number | null | undefined,
): number | null {
  const strikes = uniqueStrikes(quotes);
  if (strikes.length === 0) return null;
  const target = finite(spot);
  if (target == null || target <= 0) {
    return strikes[Math.floor((strikes.length - 1) / 2)] ?? null;
  }
  let best: number | null = null;
  let bestDistance = Infinity;
  for (const strike of strikes) {
    const distance = Math.abs(strike - target);
    if (distance < bestDistance) {
      best = strike;
      bestDistance = distance;
    }
  }
  return best;
}

/** Contrato de una pata en el strike exacto indicado; null si no existe. */
export function quoteAtStrike(
  quotes: readonly OptionQuote[],
  strike: number,
): OptionQuote | null {
  for (const quote of quotes) {
    const s = finite(quote.strike);
    if (s != null && Math.abs(s - strike) < 1e-6) return quote;
  }
  return null;
}

/** Strike más cercano al spot que tiene a la vez call y put. */
function nearestCommonStrike(
  quotes: OptionChain,
  spot: number | null | undefined,
): number | null {
  const callStrikes = new Set<number>();
  for (const quote of quotes.calls) {
    const strike = finite(quote.strike);
    if (strike != null && strike > 0) callStrikes.add(strike);
  }
  const common = new Set<number>();
  for (const quote of quotes.puts) {
    const strike = finite(quote.strike);
    if (strike != null && strike > 0 && callStrikes.has(strike)) common.add(strike);
  }
  if (common.size === 0) return null;
  const sorted = [...common].sort((a, b) => a - b);
  const target = finite(spot);
  if (target == null || target <= 0) {
    return sorted[Math.floor((sorted.length - 1) / 2)] ?? null;
  }
  let best: number | null = null;
  let bestDistance = Infinity;
  for (const strike of sorted) {
    const distance = Math.abs(strike - target);
    if (distance < bestDistance) {
      best = strike;
      bestDistance = distance;
    }
  }
  return best;
}

/** Straddle ATM: call + put del strike más cercano al spot con ambas patas. */
export function atmStraddle(
  quotes: OptionChain,
  spot: number | null | undefined,
): AtmStraddle | null {
  const strike = nearestCommonStrike(quotes, spot) ?? nearestStrike(quotes, spot);
  if (strike == null) return null;
  const call = quoteAtStrike(quotes.calls, strike);
  const put = quoteAtStrike(quotes.puts, strike);
  const callPrice = optionPrice(call);
  const putPrice = optionPrice(put);
  const price = callPrice != null && putPrice != null ? callPrice + putPrice : null;
  const ivs: number[] = [];
  const callIv = normalizeIv(call?.impliedVolatility);
  const putIv = normalizeIv(put?.impliedVolatility);
  if (callIv != null) ivs.push(callIv);
  if (putIv != null) ivs.push(putIv);
  const iv = ivs.length > 0 ? ivs.reduce((sum, value) => sum + value, 0) / ivs.length : null;
  return { strike, callPrice, putPrice, price, iv };
}

/**
 * IV ATM aproximada a partir de la prima del straddle (Brenner–Subrahmanyam):
 * IV ≈ (straddle / spot) · √(π / (2 · T)). Devuelve porcentaje.
 */
export function deriveAtmIv(
  straddlePrice: number | null | undefined,
  spot: number | null | undefined,
  expiration: number | null | undefined,
  now: number = Date.now(),
): number | null {
  const price = finite(straddlePrice);
  const underlying = finite(spot);
  const expiry = finite(expiration);
  if (price == null || price <= 0 || underlying == null || underlying <= 0 || expiry == null) {
    return null;
  }
  const years = Math.max((expiry - now) / (YEAR_DAYS * DAY_MS), 1 / (YEAR_DAYS * 24));
  const iv = (price / underlying) * Math.sqrt(Math.PI / (2 * years));
  if (!Number.isFinite(iv) || iv <= 0) return null;
  return iv * 100;
}

function sumField(quotes: readonly OptionQuote[], field: "volume" | "openInterest"): number {
  let total = 0;
  for (const quote of quotes) {
    const value = finite(quote[field]);
    if (value != null && value > 0) total += value;
  }
  return total;
}

/** Totales y ratios put/call de volumen e interés abierto. */
export function putCallTotals(quotes: OptionChain): PutCallTotals {
  const callVolume = sumField(quotes.calls, "volume");
  const putVolume = sumField(quotes.puts, "volume");
  const callOpenInterest = sumField(quotes.calls, "openInterest");
  const putOpenInterest = sumField(quotes.puts, "openInterest");
  return {
    callVolume,
    putVolume,
    volumeRatio: callVolume > 0 ? putVolume / callVolume : null,
    callOpenInterest,
    putOpenInterest,
    oiRatio: callOpenInterest > 0 ? putOpenInterest / callOpenInterest : null,
  };
}

function openInterestByStrike(quotes: readonly OptionQuote[]): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (const quote of quotes) {
    const strike = finite(quote.strike);
    const oi = finite(quote.openInterest);
    if (strike == null || strike <= 0 || oi == null || oi <= 0) continue;
    out.push([strike, oi]);
  }
  return out;
}

/**
 * Max Pain: strike de vencimiento que minimiza el valor intrínseco total
 * de calls y puts (lo que más "duele" a los compradores). Null sin OI.
 */
export function maxPain(quotes: OptionChain): number | null {
  const strikes = uniqueStrikes(quotes);
  if (strikes.length === 0) return null;
  const calls = openInterestByStrike(quotes.calls);
  const puts = openInterestByStrike(quotes.puts);
  let totalOi = 0;
  for (const [, oi] of calls) totalOi += oi;
  for (const [, oi] of puts) totalOi += oi;
  if (totalOi <= 0) return null;
  let bestStrike: number | null = null;
  let bestPain = Infinity;
  for (const expiryStrike of strikes) {
    let pain = 0;
    for (const [strike, oi] of calls) {
      if (expiryStrike > strike) pain += (expiryStrike - strike) * oi;
    }
    for (const [strike, oi] of puts) {
      if (expiryStrike < strike) pain += (strike - expiryStrike) * oi;
    }
    if (pain < bestPain - 1e-9) {
      bestPain = pain;
      bestStrike = expiryStrike;
    }
  }
  return bestStrike;
}

/**
 * Ventana de hasta `2 · count + 1` strikes centrada en el más cercano al spot
 * (o en el mediano si no hay spot), ordenada de menor a mayor.
 */
export function strikesAround(
  quotes: OptionChain,
  spot: number | null | undefined,
  count = 10,
): number[] {
  const strikes = uniqueStrikes(quotes);
  const n = strikes.length;
  if (n === 0) return [];
  const radius = Math.max(0, Math.floor(count));
  const target = finite(spot);
  let center = Math.floor((n - 1) / 2);
  if (target != null && target > 0) {
    let bestDistance = Infinity;
    for (let i = 0; i < n; i += 1) {
      const strike = strikes[i];
      if (strike == null) continue;
      const distance = Math.abs(strike - target);
      if (distance < bestDistance) {
        bestDistance = distance;
        center = i;
      }
    }
  }
  const windowSize = radius * 2 + 1;
  const start = Math.min(Math.max(0, center - radius), Math.max(0, n - windowSize));
  return strikes.slice(start, start + windowSize);
}

const compactFormatter = new Intl.NumberFormat("es-ES", {
  notation: "compact",
  maximumFractionDigits: 1,
});
const strikeFormatter = new Intl.NumberFormat("es-ES", { maximumFractionDigits: 2 });

/** Número compacto en es-ES ("12 mil", "1,5 M"); null → "—". */
export function formatCompact(value: number | null | undefined): string {
  const v = finite(value);
  return v == null ? "—" : compactFormatter.format(v);
}

/** Porcentaje en es-ES; null → "—". Con `signed`, antepone "+" a positivos. */
export function formatPct(
  value: number | null | undefined,
  digits = 1,
  signed = false,
): string {
  const v = finite(value);
  if (v == null) return "—";
  const body = new Intl.NumberFormat("es-ES", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(Math.abs(v));
  const sign = v < 0 ? "-" : v > 0 && signed ? "+" : "";
  return `${sign}${body}%`;
}

/** Precio con decimales fijos en es-ES; null → "—". */
export function formatPrice(value: number | null | undefined, digits = 2): string {
  const v = finite(value);
  if (v == null) return "—";
  return new Intl.NumberFormat("es-ES", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(v);
}

/** Strike en es-ES sin ceros de más ("150", "2,5"); null → "—". */
export function formatStrike(value: number | null | undefined): string {
  const v = finite(value);
  return v == null ? "—" : strikeFormatter.format(v);
}
