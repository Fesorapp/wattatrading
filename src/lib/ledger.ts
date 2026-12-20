import { uid } from "@/lib/trading";
import type {
  LedgerAccount,
  LedgerAccountKind,
  LedgerEntry,
  LedgerEntryType,
  LedgerSettings,
  Quote,
} from "@/lib/types";

/* ------------------------------------------------------------------ */
/* Cartera contable: lógica pura (sin React, sin DOM, sin red)         */
/* ------------------------------------------------------------------ */

const DAY_MS = 86_400_000;
const YEAR_MS = 365 * DAY_MS;
const EPS = 1e-9;
const MAX_CSV_ERRORS = 50;

/* ---------- utilidades numéricas y de texto ---------- */

function round(value: number, digits = 6): number {
  if (!Number.isFinite(value)) return value;
  const factor = 10 ** digits;
  const scaled = value * factor;
  const rounded = Math.round(scaled + Math.sign(scaled) * 1e-9) / factor;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function finiteOrNull(value: number | null | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function numOr0(value: number | null | undefined): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function normalizeText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeSymbol(value: string | null | undefined): string {
  return typeof value === "string" ? value.trim().toUpperCase() : "";
}

function dayStartUtc(ms: number): number {
  return Math.floor(ms / DAY_MS) * DAY_MS;
}

/* ---------- tipos públicos ---------- */

export interface LedgerPosition {
  symbol: string;
  name: string | null;
  quantity: number;
  avgCost: number;
  costBasis: number;
  price: number | null;
  marketValue: number | null;
  unrealizedPnl: number | null;
  unrealizedPct: number | null;
  weightPct: number | null;
}

export interface RealizedBreakdown {
  symbol: string;
  shortTerm: number;
  longTerm: number;
  total: number;
}

export interface LedgerSummary {
  cash: number;
  marketValue: number;
  totalValue: number;
  costBasis: number;
  unrealizedPnl: number;
  realizedShortTerm: number;
  realizedLongTerm: number;
  realizedTotal: number;
  dividends: number;
  interest: number;
  fees: number;
  deposits: number;
  withdrawals: number;
  simpleReturnPct: number | null;
  yieldOnCostPct: number | null;
  annualDividendIncome: number | null;
  xirr: number | null;
  twr: number | null;
  positions: LedgerPosition[];
  realizedBySymbol: RealizedBreakdown[];
  allocation: Array<{ symbol: string; label: string; value: number; weightPct: number }>;
}

export interface LedgerPoint {
  date: number;
  value: number;
  invested: number;
}

export interface CsvImportResult {
  rows: LedgerEntry[];
  errors: string[];
  detectedColumns: Record<string, string>;
  skippedDuplicates: number;
  skipped: number;
  totalDataRows: number;
}

/* ---------- fábricas y validación ---------- */

export function newLedgerAccount(input: {
  name: string;
  kind: LedgerAccountKind;
  currency?: string;
}): LedgerAccount {
  const currency = (input.currency ?? "").trim().toUpperCase();
  return {
    id: uid("acc"),
    name: input.name.trim() || "Cuenta",
    kind: input.kind,
    currency: currency || "USD",
    createdAt: Date.now(),
  };
}

export function newLedgerEntry(
  input: Partial<LedgerEntry> & { accountId: string; type: LedgerEntryType; date: number },
): LedgerEntry {
  const symbol = normalizeSymbol(input.symbol);
  const name = typeof input.name === "string" ? input.name.trim() : "";
  const note = typeof input.note === "string" ? input.note.trim() : "";
  const id = typeof input.id === "string" && input.id.trim() ? input.id.trim() : uid("led");
  return {
    id,
    accountId: input.accountId,
    type: input.type,
    date: input.date,
    symbol: symbol || null,
    name: name || null,
    quantity: finiteOrNull(input.quantity),
    price: finiteOrNull(input.price),
    amount: finiteOrNull(input.amount),
    ratio: finiteOrNull(input.ratio),
    fee: finiteOrNull(input.fee),
    note: note || null,
  };
}

export const DEFAULT_LEDGER_SETTINGS: LedgerSettings = {
  benchmark: "SPY",
};

export function validateLedgerEntry(entry: LedgerEntry, accounts: LedgerAccount[]): string[] {
  const errors: string[] = [];
  if (!accounts.some((account) => account.id === entry.accountId)) {
    errors.push("La cuenta contable no existe.");
  }
  if (!Number.isFinite(entry.date) || entry.date <= 0) {
    errors.push("La fecha no es válida.");
  }
  const symbol = normalizeSymbol(entry.symbol);
  const quantity = finiteOrNull(entry.quantity);
  const price = finiteOrNull(entry.price);
  const amount = finiteOrNull(entry.amount);
  const ratio = finiteOrNull(entry.ratio);
  switch (entry.type) {
    case "buy":
    case "sell":
      if (!symbol) errors.push("El símbolo es obligatorio.");
      if (quantity == null || quantity <= 0) errors.push("La cantidad debe ser mayor que 0.");
      if (price == null || price <= 0) errors.push("El precio debe ser mayor que 0.");
      break;
    case "dividend":
    case "deposit":
    case "withdraw":
    case "fee":
    case "interest":
      if (amount == null || amount <= 0) errors.push("El importe debe ser mayor que 0.");
      break;
    case "split":
      if (!symbol) errors.push("El símbolo es obligatorio.");
      if (ratio == null || ratio <= 0) errors.push("El ratio del split debe ser mayor que 0.");
      break;
    default:
      break;
  }
  return errors;
}

/** Fecha corta en formato dd/mm/aaaa (es-ES), en UTC para no desplazar el día. */
export function formatLedgerDate(ms: number): string {
  if (!Number.isFinite(ms)) return "—";
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return "—";
  const day = String(date.getUTCDate()).padStart(2, "0");
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const year = String(date.getUTCFullYear()).padStart(4, "0");
  return `${day}/${month}/${year}`;
}

/* ---------- motor contable (efectivo + lotes FIFO) ---------- */

interface Lot {
  qty: number;
  unitCost: number;
  date: number;
}

interface Book {
  symbol: string;
  longs: Lot[];
  shorts: Lot[];
}

interface RealizedBucket {
  shortTerm: number;
  longTerm: number;
}

interface DividendItem {
  date: number;
  amount: number;
}

interface EngineState {
  cash: number;
  books: Map<string, Book>;
  lastPrice: Map<string, number>;
  names: Map<string, string>;
  realized: Map<string, RealizedBucket>;
  dividends: number;
  interest: number;
  fees: number;
  deposits: number;
  withdrawals: number;
  dividendItems: DividendItem[];
}

function createEngine(): EngineState {
  return {
    cash: 0,
    books: new Map<string, Book>(),
    lastPrice: new Map<string, number>(),
    names: new Map<string, string>(),
    realized: new Map<string, RealizedBucket>(),
    dividends: 0,
    interest: 0,
    fees: 0,
    deposits: 0,
    withdrawals: 0,
    dividendItems: [],
  };
}

function bookKey(accountId: string, symbol: string): string {
  return `${accountId}\u0000${symbol}`;
}

function getBook(state: EngineState, accountId: string, symbol: string): Book {
  const key = bookKey(accountId, symbol);
  let book = state.books.get(key);
  if (!book) {
    book = { symbol, longs: [], shorts: [] };
    state.books.set(key, book);
  }
  return book;
}

function getRealizedBucket(state: EngineState, symbol: string): RealizedBucket {
  let bucket = state.realized.get(symbol);
  if (!bucket) {
    bucket = { shortTerm: 0, longTerm: 0 };
    state.realized.set(symbol, bucket);
  }
  return bucket;
}

function isShortTerm(sellDate: number, buyDate: number): boolean {
  return sellDate - buyDate <= YEAR_MS;
}

/**
 * Aplica una entrada al estado contable.
 * - Compras/ventas consumen lotes FIFO del par (cuenta, símbolo).
 * - Si una venta excede lo comprado, el excedente abre un corto (lote negativo)
 *   con coste = precio de venta; las compras posteriores lo cierran FIFO.
 * - Los splits ajustan los lotes abiertos del símbolo (cantidad × ratio,
 *   coste unitario ÷ ratio) y también el último precio conocido del símbolo.
 * - Las comisiones de compra/venta salen del efectivo como gasto separado y no
 *   forman parte del coste del lote.
 */
function applyEntry(state: EngineState, entry: LedgerEntry): void {
  const fee = numOr0(entry.fee);
  const amount = numOr0(entry.amount);
  const symbol = normalizeSymbol(entry.symbol);
  const accountId = entry.accountId;
  if (symbol && typeof entry.name === "string" && entry.name.trim()) {
    state.names.set(symbol, entry.name.trim());
  }
  switch (entry.type) {
    case "deposit":
      state.cash += amount;
      state.deposits += amount;
      break;
    case "withdraw":
      state.cash -= amount;
      state.withdrawals += amount;
      break;
    case "dividend":
      state.cash += amount;
      state.dividends += amount;
      state.dividendItems.push({ date: entry.date, amount });
      break;
    case "interest":
      state.cash += amount;
      state.interest += amount;
      break;
    case "fee":
      state.cash -= amount;
      state.fees += amount;
      break;
    case "buy": {
      const qty = numOr0(entry.quantity);
      const price = numOr0(entry.price);
      if (!symbol || !(qty > 0) || !(price > 0)) break;
      state.cash -= qty * price + fee;
      state.fees += fee;
      state.lastPrice.set(symbol, price);
      const book = getBook(state, accountId, symbol);
      const bucket = getRealizedBucket(state, symbol);
      let remaining = qty;
      while (remaining > EPS && book.shorts.length > 0) {
        const lot = book.shorts[0];
        if (!lot) break;
        const take = Math.min(remaining, lot.qty);
        const pnl = (lot.unitCost - price) * take;
        if (isShortTerm(entry.date, lot.date)) bucket.shortTerm += pnl;
        else bucket.longTerm += pnl;
        lot.qty -= take;
        remaining -= take;
        if (lot.qty <= EPS) book.shorts.shift();
      }
      if (remaining > EPS) {
        book.longs.push({ qty: remaining, unitCost: price, date: entry.date });
      }
      break;
    }
    case "sell": {
      const qty = numOr0(entry.quantity);
      const price = numOr0(entry.price);
      if (!symbol || !(qty > 0) || !(price > 0)) break;
      state.cash += qty * price - fee;
      state.fees += fee;
      state.lastPrice.set(symbol, price);
      const book = getBook(state, accountId, symbol);
      const bucket = getRealizedBucket(state, symbol);
      let remaining = qty;
      while (remaining > EPS && book.longs.length > 0) {
        const lot = book.longs[0];
        if (!lot) break;
        const take = Math.min(remaining, lot.qty);
        const pnl = (price - lot.unitCost) * take;
        if (isShortTerm(entry.date, lot.date)) bucket.shortTerm += pnl;
        else bucket.longTerm += pnl;
        lot.qty -= take;
        remaining -= take;
        if (lot.qty <= EPS) book.longs.shift();
      }
      if (remaining > EPS) {
        book.shorts.push({ qty: remaining, unitCost: price, date: entry.date });
      }
      break;
    }
    case "split": {
      const ratio = numOr0(entry.ratio);
      if (!symbol || !(ratio > 0)) break;
      for (const book of state.books.values()) {
        if (book.symbol !== symbol) continue;
        for (const lot of book.longs) {
          lot.qty *= ratio;
          lot.unitCost /= ratio;
        }
        for (const lot of book.shorts) {
          lot.qty *= ratio;
          lot.unitCost /= ratio;
        }
      }
      const last = state.lastPrice.get(symbol);
      if (last != null) state.lastPrice.set(symbol, last / ratio);
      break;
    }
    default:
      break;
  }
}

function bookNetQty(book: Book): number {
  let qty = 0;
  for (const lot of book.longs) qty += lot.qty;
  for (const lot of book.shorts) qty -= lot.qty;
  return qty;
}

function bookCostBasis(book: Book): number {
  let cost = 0;
  for (const lot of book.longs) cost += lot.qty * lot.unitCost;
  for (const lot of book.shorts) cost -= lot.qty * lot.unitCost;
  return cost;
}

/** Selecciona y ordena (fecha ascendente, orden estable) las entradas a considerar. */
function selectEntries(
  entries: LedgerEntry[],
  accounts: LedgerAccount[],
  accountId: string | null,
): LedgerEntry[] {
  const known = accounts.length > 0 ? new Set(accounts.map((account) => account.id)) : null;
  const filtered = entries.filter((entry) => {
    if (accountId != null) return entry.accountId === accountId;
    return known ? known.has(entry.accountId) : true;
  });
  return filtered
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) => a.entry.date - b.entry.date || a.index - b.index)
    .map((item) => item.entry);
}

function findQuote(symbol: string, quotes: Record<string, Quote> | null | undefined): Quote | undefined {
  if (!quotes) return undefined;
  const direct = quotes[symbol];
  if (direct) return direct;
  const upper = symbol.toUpperCase();
  for (const key of Object.keys(quotes)) {
    if (key.toUpperCase() === upper) return quotes[key];
  }
  return undefined;
}

function quotePrice(symbol: string, quotes: Record<string, Quote> | null | undefined): number | null {
  const quote = findQuote(symbol, quotes);
  const price = quote?.price;
  return typeof price === "number" && Number.isFinite(price) && price > 0 ? price : null;
}

/**
 * Valor total (efectivo + posiciones) del estado.
 * Si `quotes` se pasa, cada símbolo se valora con su cotización actual cuando es
 * válida; en caso contrario (o si `quotes` es null) se usa el último precio de
 * compra/venta conocido.
 */
function totalValueOf(state: EngineState, quotes: Record<string, Quote> | null): number {
  let value = state.cash;
  for (const book of state.books.values()) {
    const qty = bookNetQty(book);
    if (Math.abs(qty) <= EPS) continue;
    const price =
      (quotes ? quotePrice(book.symbol, quotes) : null) ?? state.lastPrice.get(book.symbol) ?? 0;
    value += qty * price;
  }
  return value;
}

/* ---------- resumen de la cartera ---------- */

interface RawPosition {
  symbol: string;
  name: string | null;
  quantity: number;
  avgCost: number;
  costBasis: number;
  price: number | null;
  marketValue: number | null;
  unrealizedPnl: number | null;
  unrealizedPct: number | null;
}

/**
 * Construye las posiciones netas por símbolo sumando los libros FIFO de todas
 * las cuentas seleccionadas. Una posición corta neta tiene cantidad y coste
 * negativos (su P&L no realizado es marketValue − costBasis).
 */
function buildRawPositions(
  state: EngineState,
  quotes: Record<string, Quote> | undefined,
): RawPosition[] {
  const bySymbol = new Map<string, { quantity: number; costBasis: number }>();
  for (const book of state.books.values()) {
    const qty = bookNetQty(book);
    const cost = bookCostBasis(book);
    if (Math.abs(qty) <= EPS) continue;
    let acc = bySymbol.get(book.symbol);
    if (!acc) {
      acc = { quantity: 0, costBasis: 0 };
      bySymbol.set(book.symbol, acc);
    }
    acc.quantity += qty;
    acc.costBasis += cost;
  }
  const out: RawPosition[] = [];
  for (const [symbol, acc] of bySymbol) {
    if (Math.abs(acc.quantity) <= EPS) continue;
    const quote = findQuote(symbol, quotes);
    const price = quotePrice(symbol, quotes) ?? state.lastPrice.get(symbol) ?? null;
    const quantity = acc.quantity;
    const costBasis = acc.costBasis;
    const avgCost = quantity !== 0 ? costBasis / quantity : 0;
    const marketValue = price != null ? quantity * price : null;
    const unrealizedPnl = marketValue != null ? marketValue - costBasis : null;
    const unrealizedPct =
      unrealizedPnl != null && Math.abs(costBasis) > EPS
        ? (unrealizedPnl / Math.abs(costBasis)) * 100
        : null;
    const quoteName =
      typeof quote?.name === "string" && quote.name.trim() ? quote.name.trim() : null;
    const name = state.names.get(symbol) ?? quoteName;
    out.push({
      symbol,
      name,
      quantity,
      avgCost,
      costBasis,
      price,
      marketValue,
      unrealizedPnl,
      unrealizedPct,
    });
  }
  out.sort((a, b) => {
    const av = a.marketValue;
    const bv = b.marketValue;
    if (av == null && bv == null) return a.symbol.localeCompare(b.symbol);
    if (av == null) return 1;
    if (bv == null) return -1;
    if (bv !== av) return bv - av;
    return a.symbol.localeCompare(b.symbol);
  });
  return out;
}

/**
 * XIRR: suma cf_i / (1 + r)^((t_i − t_0) / 365 días) = 0.
 * Flujos desde el punto de vista del inversor: depósito = −importe (aporta
 * capital), retirada = +importe (recupera capital) y flujo terminal
 * +totalValue en `now`. Las operaciones internas (compras, ventas, dividendos,
 * intereses y comisiones) no se añaden como flujos sueltos para no duplicar
 * capital: ya están reflejadas en el efectivo y en el valor final.
 * Bisección en (−0.9999, 10) y refinado. Devuelve tasa decimal (0.12 = 12 %)
 * o null si no hay flujos de ambos signos o no converge.
 */
function computeXirr(entries: LedgerEntry[], terminalValue: number, now: number): number | null {
  const flows: Array<{ time: number; amount: number }> = [];
  for (const entry of entries) {
    if (!Number.isFinite(entry.date)) continue;
    let amount = 0;
    if (entry.type === "deposit") amount = -numOr0(entry.amount);
    else if (entry.type === "withdraw") amount = numOr0(entry.amount);
    if (Math.abs(amount) > 1e-9) flows.push({ time: entry.date, amount });
  }
  if (Math.abs(terminalValue) > 1e-9) flows.push({ time: now, amount: terminalValue });
  if (flows.length < 2) return null;
  let hasPositive = false;
  let hasNegative = false;
  let minTime = Infinity;
  let maxTime = -Infinity;
  for (const flow of flows) {
    if (flow.amount > 0) hasPositive = true;
    else hasNegative = true;
    if (flow.time < minTime) minTime = flow.time;
    if (flow.time > maxTime) maxTime = flow.time;
  }
  if (!hasPositive || !hasNegative) return null;
  if (!Number.isFinite(minTime) || !Number.isFinite(maxTime) || maxTime <= minTime) return null;
  const t0 = minTime;
  const timed = flows.map((flow) => ({
    t: (flow.time - t0) / YEAR_MS,
    amount: flow.amount,
  }));
  const npv = (rate: number): number => {
    const base = 1 + rate;
    if (base <= 0) return NaN;
    let sum = 0;
    for (const flow of timed) {
      sum += flow.amount / Math.pow(base, flow.t);
    }
    return sum;
  };
  let lo = -0.9999;
  let hi = 10;
  let flo = npv(lo);
  const fhi = npv(hi);
  if (!Number.isFinite(flo)) {
    // Historiales muy largos pueden desbordar en el extremo inferior: acercamos lo.
    lo = -0.99;
    flo = npv(lo);
  }
  if (!Number.isFinite(flo) || !Number.isFinite(fhi)) return null;
  if (Math.abs(flo) < 1e-12) return round(lo, 6);
  if (Math.abs(fhi) < 1e-12) return round(hi, 6);
  if ((flo > 0) === (fhi > 0)) return null;
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    const fm = npv(mid);
    if (!Number.isFinite(fm)) return null;
    if (Math.abs(fm) < 1e-10) {
      lo = mid;
      hi = mid;
      break;
    }
    if ((flo > 0) === (fm > 0)) {
      lo = mid;
      flo = fm;
    } else {
      hi = mid;
    }
    if (hi - lo < 1e-12) break;
  }
  const rate = (lo + hi) / 2;
  return Number.isFinite(rate) ? round(rate, 6) : null;
}

/** Valor de la cartera en una fecha límite (entradas < limit o ≤ limit). */
function valueAtDate(
  sortedEntries: LedgerEntry[],
  limit: number,
  inclusive: boolean,
  quotes: Record<string, Quote> | null,
): number {
  const state = createEngine();
  for (const entry of sortedEntries) {
    const stop = inclusive ? entry.date > limit : entry.date >= limit;
    if (stop) break;
    applyEntry(state, entry);
  }
  return totalValueOf(state, quotes);
}

/**
 * TWR APROXIMADO (documentado): encadena subperiodos entre fechas de flujos
 * externos (depósitos y retiradas). En cada frontera se valora la cartera con
 * las entradas anteriores a esa fecha usando, por símbolo, el último precio de
 * compra/venta conocido hasta entonces; en el punto final se usa la cotización
 * actual si existe. No se conoce el precio de mercado histórico de cada día,
 * así que el resultado es una aproximación, no un TWR exacto. Devuelve null
 * si no hay flujos externos o datos suficientes.
 */
function computeTwr(
  sortedEntries: LedgerEntry[],
  quotes: Record<string, Quote> | undefined,
  now: number,
): number | null {
  const external = new Map<number, number>();
  for (const entry of sortedEntries) {
    if (!Number.isFinite(entry.date)) continue;
    const amount =
      entry.type === "deposit"
        ? numOr0(entry.amount)
        : entry.type === "withdraw"
          ? -numOr0(entry.amount)
          : 0;
    if (amount === 0) continue;
    external.set(entry.date, (external.get(entry.date) ?? 0) + amount);
  }
  const flowDates = [...external.keys()].filter((date) => date <= now).sort((a, b) => a - b);
  if (flowDates.length === 0) return null;
  let factor = 1;
  let base = 0;
  let started = false;
  for (const date of flowDates) {
    const flow = external.get(date) ?? 0;
    const before = valueAtDate(sortedEntries, date, false, null);
    if (!Number.isFinite(before) || before < 0) return null;
    if (started) {
      if (base <= EPS) {
        started = false;
        base = 0;
      } else {
        factor *= before / base;
      }
    }
    const next = before + flow;
    if (next > EPS) {
      base = next;
      started = true;
    } else {
      base = 0;
      started = false;
    }
  }
  if (!started || base <= EPS) return null;
  const final = valueAtDate(sortedEntries, now, true, quotes ?? null);
  if (!Number.isFinite(final) || final < 0) return null;
  factor *= final / base;
  const twr = factor - 1;
  return Number.isFinite(twr) ? round(twr, 6) : null;
}

export function computeLedgerSummary(args: {
  accounts: LedgerAccount[];
  entries: LedgerEntry[];
  quotes?: Record<string, Quote>;
  accountId?: string | null;
  now?: number;
}): LedgerSummary {
  const now = args.now ?? Date.now();
  const selected = selectEntries(args.entries, args.accounts, args.accountId ?? null);
  const state = createEngine();
  for (const entry of selected) applyEntry(state, entry);

  const rawPositions = buildRawPositions(state, args.quotes);

  let marketValue = 0;
  let costBasis = 0;
  let unrealizedPnl = 0;
  let pricedMarketValue = 0;
  for (const position of rawPositions) {
    costBasis += position.costBasis;
    if (position.marketValue != null) {
      marketValue += position.marketValue;
      pricedMarketValue += position.marketValue;
    }
    if (position.unrealizedPnl != null) unrealizedPnl += position.unrealizedPnl;
  }
  const cash = state.cash;
  const totalValue = cash + marketValue;

  const positions: LedgerPosition[] = rawPositions.map((position) => {
    const weightPct =
      position.marketValue != null && pricedMarketValue > EPS
        ? (position.marketValue / pricedMarketValue) * 100
        : null;
    return {
      symbol: position.symbol,
      name: position.name,
      quantity: round(position.quantity),
      avgCost: round(position.avgCost),
      costBasis: round(position.costBasis),
      price: position.price != null ? round(position.price) : null,
      marketValue: position.marketValue != null ? round(position.marketValue) : null,
      unrealizedPnl: position.unrealizedPnl != null ? round(position.unrealizedPnl) : null,
      unrealizedPct: position.unrealizedPct != null ? round(position.unrealizedPct) : null,
      weightPct: weightPct != null ? round(weightPct) : null,
    };
  });

  let realizedShortTerm = 0;
  let realizedLongTerm = 0;
  const realizedBySymbol: RealizedBreakdown[] = [];
  const realizedEntries = [...state.realized.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  for (const [symbol, bucket] of realizedEntries) {
    realizedShortTerm += bucket.shortTerm;
    realizedLongTerm += bucket.longTerm;
    realizedBySymbol.push({
      symbol,
      shortTerm: round(bucket.shortTerm),
      longTerm: round(bucket.longTerm),
      total: round(bucket.shortTerm + bucket.longTerm),
    });
  }
  const realizedTotal = realizedShortTerm + realizedLongTerm;

  // Dividendos de los últimos 365 días respecto a `now` (ventana [now-365d, now]).
  let dividendsLastYear = 0;
  for (const item of state.dividendItems) {
    if (item.date >= now - YEAR_MS && item.date <= now) dividendsLastYear += item.amount;
  }
  // annualDividendIncome: null si no existe ninguna entrada de dividendo en la
  // selección; si existe alguna, es la suma de dividendos de los últimos 365
  // días (0 si ninguno cae en la ventana).
  const annualDividendIncome =
    state.dividendItems.length > 0 ? round(dividendsLastYear) : null;
  const yieldOnCostPct =
    costBasis > EPS ? round((dividendsLastYear / costBasis) * 100) : null;
  const simpleReturnPct =
    state.deposits > EPS
      ? round(
          ((unrealizedPnl + realizedTotal + state.dividends + state.interest - state.fees) /
            state.deposits) *
            100,
        )
      : null;

  const allocation: LedgerSummary["allocation"] = [];
  for (const position of rawPositions) {
    if (position.marketValue == null) continue;
    allocation.push({
      symbol: position.symbol,
      label: position.name ?? position.symbol,
      value: round(position.marketValue),
      weightPct:
        totalValue > EPS ? round((position.marketValue / totalValue) * 100) : 0,
    });
  }
  if (cash > EPS) {
    allocation.push({
      symbol: "CASH",
      label: "Efectivo",
      value: round(cash),
      weightPct: totalValue > EPS ? round((cash / totalValue) * 100) : 0,
    });
  }

  return {
    cash: round(cash),
    marketValue: round(marketValue),
    totalValue: round(totalValue),
    costBasis: round(costBasis),
    unrealizedPnl: round(unrealizedPnl),
    realizedShortTerm: round(realizedShortTerm),
    realizedLongTerm: round(realizedLongTerm),
    realizedTotal: round(realizedTotal),
    dividends: round(state.dividends),
    interest: round(state.interest),
    fees: round(state.fees),
    deposits: round(state.deposits),
    withdrawals: round(state.withdrawals),
    simpleReturnPct,
    yieldOnCostPct,
    annualDividendIncome,
    xirr: computeXirr(selected, totalValue, now),
    twr: computeTwr(selected, args.quotes, now),
    positions,
    realizedBySymbol,
    allocation,
  };
}

/* ---------- serie temporal de la cartera ---------- */

function seriesBucketKey(date: number, monthly: boolean): number {
  if (!monthly) return dayStartUtc(date);
  const d = new Date(date);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
}

/**
 * Recorre las entradas por fecha y emite un punto por día UTC (o por mes UTC si
 * el rango supera ~180 días) con value = efectivo + Σ qty × último precio
 * conocido. El último punto usa la cotización actual cuando existe. Se omiten
 * los puntos sin cambios en value/invested. invested = depósitos − retiradas
 * acumulados.
 */
export function computeLedgerSeries(args: {
  accounts: LedgerAccount[];
  entries: LedgerEntry[];
  quotes?: Record<string, Quote>;
  accountId?: string | null;
  now?: number;
}): LedgerPoint[] {
  const selected = selectEntries(args.entries, args.accounts, args.accountId ?? null);
  if (selected.length === 0) return [];
  const first = selected[0];
  const last = selected[selected.length - 1];
  if (!first || !last) return [];
  const monthly = last.date - first.date > 180 * DAY_MS;
  const state = createEngine();
  const out: LedgerPoint[] = [];
  let index = 0;
  while (index < selected.length) {
    const startEntry = selected[index];
    if (!startEntry) break;
    const bucket = seriesBucketKey(startEntry.date, monthly);
    while (index < selected.length) {
      const entry = selected[index];
      if (!entry) break;
      if (seriesBucketKey(entry.date, monthly) !== bucket) break;
      applyEntry(state, entry);
      index++;
    }
    const isLastBucket = index >= selected.length;
    const value = totalValueOf(state, isLastBucket ? (args.quotes ?? null) : null);
    const invested = state.deposits - state.withdrawals;
    const previous = out[out.length - 1];
    if (
      previous &&
      Math.abs(previous.value - value) <= 1e-6 &&
      Math.abs(previous.invested - invested) <= 1e-6
    ) {
      continue;
    }
    out.push({ date: bucket, value: round(value), invested: round(invested) });
  }
  return out;
}

/* ---------- importación CSV de brókeres ---------- */

type CsvColumn =
  | "date"
  | "type"
  | "symbol"
  | "name"
  | "quantity"
  | "price"
  | "amount"
  | "fee"
  | "note";

const CSV_COLUMNS: CsvColumn[] = [
  "date",
  "type",
  "symbol",
  "name",
  "quantity",
  "price",
  "amount",
  "fee",
  "note",
];

const COLUMN_SYNONYMS: Record<CsvColumn, string[]> = {
  date: [
    "fecha",
    "date",
    "fecha operación",
    "fecha operacion",
    "fecha de ejecución",
    "fecha de ejecucion",
  ],
  type: ["tipo", "type", "acción", "accion", "action", "side", "operación", "operacion"],
  symbol: ["símbolo", "simbolo", "ticker", "symbol", "activo", "instrumento"],
  name: ["nombre", "name", "descripción", "descripcion"],
  quantity: ["cantidad", "quantity", "qty", "shares", "unidades", "títulos", "titulos"],
  price: ["precio", "price", "precio unitario", "precio de ejecución", "precio de ejecucion"],
  amount: ["importe", "amount", "total", "monto"],
  fee: ["comisión", "comision", "fee", "comisiones", "commission"],
  note: ["nota", "note", "observaciones"],
};

const SYNONYM_TO_COLUMN = new Map<string, CsvColumn>();
for (const column of CSV_COLUMNS) {
  for (const synonym of COLUMN_SYNONYMS[column]) {
    SYNONYM_TO_COLUMN.set(normalizeText(synonym), column);
  }
}

const TYPE_SYNONYMS: Record<string, LedgerEntryType> = {
  buy: "buy",
  compra: "buy",
  compras: "buy",
  bought: "buy",
  b: "buy",
  comprar: "buy",
  purchase: "buy",
  sell: "sell",
  venta: "sell",
  ventas: "sell",
  sold: "sell",
  s: "sell",
  vender: "sell",
  sale: "sell",
  dividend: "dividend",
  dividends: "dividend",
  dividendo: "dividend",
  dividendos: "dividend",
  div: "dividend",
  split: "split",
  splits: "split",
  deposit: "deposit",
  deposits: "deposit",
  deposito: "deposit",
  depositos: "deposit",
  ingreso: "deposit",
  ingresos: "deposit",
  withdraw: "withdraw",
  withdrawals: "withdraw",
  withdrawal: "withdraw",
  retirada: "withdraw",
  retiradas: "withdraw",
  retiro: "withdraw",
  retiros: "withdraw",
  fee: "fee",
  fees: "fee",
  comision: "fee",
  comisiones: "fee",
  commission: "fee",
  commissions: "fee",
  interest: "interest",
  interests: "interest",
  interes: "interest",
  intereses: "interest",
};

/** Detecta el delimitador (`,` `;` o tabulador) contando fuera de comillas en la primera línea. */
function detectDelimiter(firstLine: string): string {
  const counts = new Map<string, number>([
    [",", 0],
    [";", 0],
    ["\t", 0],
  ]);
  let inQuotes = false;
  for (let i = 0; i < firstLine.length; i++) {
    const ch = firstLine[i];
    if (ch === '"') {
      if (inQuotes && firstLine[i + 1] === '"') {
        i++;
        continue;
      }
      inQuotes = !inQuotes;
      continue;
    }
    if (!inQuotes && (ch === "," || ch === ";" || ch === "\t")) {
      counts.set(ch, (counts.get(ch) ?? 0) + 1);
    }
  }
  let best = ",";
  let bestCount = 0;
  for (const candidate of [",", ";", "\t"]) {
    const count = counts.get(candidate) ?? 0;
    if (count > bestCount) {
      best = candidate;
      bestCount = count;
    }
  }
  return best;
}

/** Parser CSV con comillas dobles escapadas (""), saltos de línea dentro de comillas y CRLF. */
function parseCsvRows(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i++;
        continue;
      }
      field += ch ?? "";
      i++;
      continue;
    }
    if (ch === '"' && field.length === 0) {
      inQuotes = true;
      i++;
      continue;
    }
    if (ch === '"') {
      field += ch;
      i++;
      continue;
    }
    if (ch === delimiter) {
      row.push(field);
      field = "";
      i++;
      continue;
    }
    if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      i++;
      continue;
    }
    field += ch ?? "";
    i++;
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function makeUtcDate(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
  ms: number,
): number | null {
  const parts = [year, month, day, hour, minute, second, ms];
  if (!parts.every((n) => Number.isFinite(n))) return null;
  if (year < 1000 || year > 9999) return null;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59 || second < 0 || second > 59) return null;
  const t = Date.UTC(year, month - 1, day, hour, minute, second, ms);
  const d = new Date(t);
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) {
    return null;
  }
  return t;
}

/**
 * Fechas admitidas: ISO (yyyy-mm-dd, con hora y zona opcionales), yyyymmdd y
 * dd/mm/aaaa o mm/dd/aaaa (con `/`, `-` o `.`). Si el primer número es > 12 se
 * toma como día; si no, dd/mm salvo que el segundo sea > 12. Devuelve ms UTC.
 */
function parseCsvDate(raw: string): number | null {
  const s = raw.trim();
  if (!s) return null;
  let m = /^(\d{4})(\d{2})(\d{2})$/.exec(s);
  if (m) {
    return makeUtcDate(Number(m[1]), Number(m[2]), Number(m[3]), 0, 0, 0, 0);
  }
  m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?)?\s*(Z|[+-]\d{2}:?\d{2})?$/i.exec(
    s,
  );
  if (m) {
    const year = Number(m[1]);
    const month = Number(m[2]);
    const day = Number(m[3]);
    const hour = m[4] != null ? Number(m[4]) : 0;
    const minute = m[5] != null ? Number(m[5]) : 0;
    const second = m[6] != null ? Number(m[6]) : 0;
    const ms = m[7] != null ? Number(m[7].padEnd(3, "0")) : 0;
    let t = makeUtcDate(year, month, day, hour, minute, second, ms);
    if (t == null) return null;
    const tz = m[8];
    if (tz && tz.toUpperCase() !== "Z") {
      const sign = tz.startsWith("-") ? -1 : 1;
      const digits = tz.slice(1).replace(":", "");
      const offHours = Number(digits.slice(0, 2));
      const offMinutes = Number(digits.slice(2, 4));
      if (Number.isFinite(offHours) && Number.isFinite(offMinutes)) {
        t -= sign * (offHours * 60 + offMinutes) * 60_000;
      }
    }
    return t;
  }
  m = /^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(s);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    let day: number;
    let month: number;
    if (a > 12) {
      day = a;
      month = b;
    } else if (b > 12) {
      month = a;
      day = b;
    } else {
      day = a;
      month = b;
    }
    const yearRaw = m[3] ?? "";
    let year = Number(yearRaw);
    if (yearRaw.length === 2) year += 2000;
    const hour = m[4] != null ? Number(m[4]) : 0;
    const minute = m[5] != null ? Number(m[5]) : 0;
    const second = m[6] != null ? Number(m[6]) : 0;
    return makeUtcDate(year, month, day, hour, minute, second, 0);
  }
  return null;
}

/** Números con coma o punto decimal y separadores de miles ("1.234,56" / "1,234.56" / "12,5"). */
function parseCsvNumber(raw: string | null | undefined): number | null {
  if (raw == null) return null;
  let s = raw.trim();
  if (!s) return null;
  let negative = false;
  if (s.startsWith("(") && s.endsWith(")")) {
    negative = true;
    s = s.slice(1, -1);
  }
  s = s.replace(/[^\d.,+-]/g, "");
  if (!s) return null;
  const lastComma = s.lastIndexOf(",");
  const lastDot = s.lastIndexOf(".");
  let normalized = s;
  if (lastComma >= 0 && lastDot >= 0) {
    normalized =
      lastComma > lastDot ? s.replace(/\./g, "").replace(/,/g, ".") : s.replace(/,/g, "");
  } else if (lastComma >= 0) {
    const parts = s.split(",");
    const intPart = parts[0] ?? "";
    const allGroupsOfThree =
      parts.length > 1 &&
      /^[+-]?\d{1,3}$/.test(intPart) &&
      !/^[+-]?0+$/.test(intPart) &&
      parts.slice(1).every((part) => /^\d{3}$/.test(part));
    normalized = parts.length > 2 || allGroupsOfThree ? s.replace(/,/g, "") : s.replace(/,/g, ".");
  } else if (lastDot >= 0) {
    const parts = s.split(".");
    const intPart = parts[0] ?? "";
    const allGroupsOfThree =
      parts.length > 2 &&
      /^[+-]?\d{1,3}$/.test(intPart) &&
      !/^[+-]?0+$/.test(intPart) &&
      parts.slice(1).every((part) => /^\d{3}$/.test(part));
    if (allGroupsOfThree) {
      normalized = s.replace(/\./g, "");
    } else if (parts.length > 2) {
      normalized = `${parts.slice(0, -1).join("")}.${parts[parts.length - 1] ?? ""}`;
    }
  }
  if (negative && !normalized.startsWith("-") && !normalized.startsWith("+")) {
    normalized = `-${normalized}`;
  }
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(normalized)) return null;
  const value = Number(normalized);
  return Number.isFinite(value) ? value : null;
}

function isBlankish(raw: string): boolean {
  const s = raw.trim();
  if (!s) return true;
  if (/^[-—–]+$/.test(s)) return true;
  const lower = s.toLowerCase();
  return lower === "n/a" || lower === "na" || lower === "null" || lower === "none";
}

function readCsvNumber(raw: string, label: string, reasons: string[]): number | null {
  if (isBlankish(raw)) return null;
  const value = parseCsvNumber(raw);
  if (value == null) reasons.push(`${label} ("${raw}")`);
  return value;
}

function numbersClose(a: number | null | undefined, b: number | null | undefined): boolean {
  const na = finiteOrNull(a);
  const nb = finiteOrNull(b);
  if (na == null && nb == null) return true;
  if (na == null || nb == null) return false;
  return Math.abs(na - nb) <= 1e-6;
}

/**
 * Duplicado: misma cuenta, tipo, día UTC (redondeado a medianoche), símbolo en
 * mayúsculas y quantity/price/amount/ratio iguales con tolerancia 1e-6 (null-safe).
 */
function isDuplicateEntry(entry: LedgerEntry, existing: LedgerEntry[]): boolean {
  const day = dayStartUtc(entry.date);
  const symbol = normalizeSymbol(entry.symbol);
  return existing.some((other) => {
    if (other.accountId !== entry.accountId || other.type !== entry.type) return false;
    if (!Number.isFinite(other.date) || dayStartUtc(other.date) !== day) return false;
    if (normalizeSymbol(other.symbol) !== symbol) return false;
    return (
      numbersClose(other.quantity, entry.quantity) &&
      numbersClose(other.price, entry.price) &&
      numbersClose(other.amount, entry.amount) &&
      numbersClose(other.ratio, entry.ratio)
    );
  });
}

function pushCsvError(errors: string[], message: string): void {
  if (errors.length < MAX_CSV_ERRORS) errors.push(message);
}

/**
 * Importa un CSV de bróker (con cabecera) a entradas contables de la cuenta
 * indicada. `detectedColumns` mapea columna canónica → cabecera original.
 * Las filas con error se cuentan en `skipped` (y se describen en `errors`,
 * máximo 50 mensajes) y los duplicados de `existingEntries` o repetidos dentro
 * del propio archivo en `skippedDuplicates`; ninguno de los dos se incluye en `rows`.
 */
export function parseBrokerCsv(
  text: string,
  accountId: string,
  existingEntries: LedgerEntry[],
): CsvImportResult {
  const result: CsvImportResult = {
    rows: [],
    errors: [],
    detectedColumns: {},
    skippedDuplicates: 0,
    skipped: 0,
    totalDataRows: 0,
  };
  const clean = text.replace(/^\uFEFF/, "");
  if (!clean.trim()) {
    result.errors.push("El CSV está vacío.");
    return result;
  }
  const firstLine = clean.split(/\r\n|\n|\r/, 1)[0] ?? "";
  const delimiter = detectDelimiter(firstLine);
  const parsedRows = parseCsvRows(clean, delimiter).filter((row) =>
    row.some((value) => value.trim() !== ""),
  );
  if (parsedRows.length === 0) {
    result.errors.push("El CSV está vacío.");
    return result;
  }
  const headerRow = parsedRows[0] ?? [];
  const dataRows = parsedRows.slice(1);
  result.totalDataRows = dataRows.length;

  const headerIndex = new Map<CsvColumn, number>();
  for (let i = 0; i < headerRow.length; i++) {
    const original = (headerRow[i] ?? "").trim();
    if (!original) continue;
    const column = SYNONYM_TO_COLUMN.get(normalizeText(original));
    if (!column) continue;
    if (!headerIndex.has(column)) {
      headerIndex.set(column, i);
      result.detectedColumns[column] = original;
    }
  }
  if (headerIndex.size === 0) {
    result.errors.push("No se reconoció ninguna columna en la cabecera del CSV.");
    return result;
  }

  for (let rowIndex = 0; rowIndex < dataRows.length; rowIndex++) {
    const row = dataRows[rowIndex] ?? [];
    const rowNumber = rowIndex + 2;
    const cell = (column: CsvColumn): string => {
      const idx = headerIndex.get(column);
      if (idx == null) return "";
      return (row[idx] ?? "").trim();
    };

    const typeRaw = cell("type");
    const type = TYPE_SYNONYMS[normalizeText(typeRaw)];
    if (!type) {
      result.skipped++;
      const reason = typeRaw ? `tipo no reconocido ("${typeRaw}")` : "falta el tipo de operación";
      pushCsvError(result.errors, `Fila ${rowNumber}: ${reason}.`);
      continue;
    }

    const reasons: string[] = [];
    const dateRaw = cell("date");
    const date = parseCsvDate(dateRaw);
    if (date == null) {
      reasons.push(dateRaw ? `fecha inválida ("${dateRaw}")` : "falta la fecha");
    }
    const symbol = normalizeSymbol(cell("symbol"));
    const name = cell("name") || null;
    const note = cell("note") || null;

    const rawQuantity = cell("quantity");
    const rawPrice = cell("price");
    const rawAmount = cell("amount");
    const rawFee = cell("fee");
    const qty = readCsvNumber(rawQuantity, "cantidad inválida", reasons);
    const price = readCsvNumber(rawPrice, "precio inválido", reasons);
    const amount = readCsvNumber(rawAmount, "importe inválido", reasons);
    const fee = readCsvNumber(rawFee, "comisión inválida", reasons);

    let entryQuantity: number | null = null;
    let entryPrice: number | null = null;
    let entryAmount: number | null = null;
    let entryRatio: number | null = null;
    let entryFee: number | null = null;
    let entrySymbol: string | null = symbol || null;

    if (type === "buy" || type === "sell") {
      if (!symbol) reasons.push("falta el símbolo");
      let quantity = qty;
      let unitPrice = price;
      if (quantity == null && unitPrice == null) {
        reasons.push("faltan cantidad y precio");
      } else {
        if (unitPrice == null && quantity != null && amount != null && quantity > 0) {
          unitPrice = Math.abs(amount) / quantity;
        }
        if (quantity == null && unitPrice != null && amount != null && unitPrice > 0) {
          quantity = Math.abs(amount) / unitPrice;
        }
        if (quantity == null) reasons.push("falta la cantidad");
        else if (!(quantity > EPS)) reasons.push("la cantidad debe ser mayor que 0");
        if (unitPrice == null) reasons.push("falta el precio");
        else if (!(unitPrice > EPS)) reasons.push("el precio debe ser mayor que 0");
      }
      entryQuantity = quantity;
      entryPrice = unitPrice;
      entryFee = fee;
    } else if (type === "split") {
      if (!symbol) reasons.push("falta el símbolo");
      let ratio: number | null;
      if (!isBlankish(rawQuantity)) ratio = qty;
      else if (!isBlankish(rawAmount)) ratio = amount;
      else ratio = price;
      if (ratio == null) reasons.push("falta el ratio del split");
      else if (!(ratio > EPS)) reasons.push("el ratio del split debe ser mayor que 0");
      entryRatio = ratio;
    } else {
      if (amount == null) reasons.push("falta el importe");
      else if (!(amount > EPS)) reasons.push("el importe debe ser mayor que 0");
      entryAmount = amount;
      if (type === "deposit" || type === "withdraw" || type === "fee" || type === "interest") {
        entrySymbol = null;
      }
    }

    if (reasons.length > 0) {
      result.skipped++;
      pushCsvError(result.errors, `Fila ${rowNumber}: ${reasons.join("; ")}.`);
      continue;
    }
    if (date == null) continue;

    const entry = newLedgerEntry({
      accountId,
      type,
      date,
      symbol: entrySymbol,
      name,
      quantity: entryQuantity,
      price: entryPrice,
      amount: entryAmount,
      ratio: entryRatio,
      fee: entryFee,
      note,
    });
    if (isDuplicateEntry(entry, existingEntries) || isDuplicateEntry(entry, result.rows)) {
      result.skippedDuplicates++;
      continue;
    }
    result.rows.push(entry);
  }

  return result;
}
