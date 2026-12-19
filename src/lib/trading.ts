import { sanitizeChartDrawings } from "@/lib/drawings";
import { formatMoney, formatQuantity } from "@/lib/format";
import { sanitizeIndicators, sanitizeScripts } from "@/lib/indicators";
import { DEFAULT_WATCHLIST, sanitizeChartPrefs } from "@/lib/market";
import type {
  AppStateData,
  Fill,
  Order,
  OrderSide,
  OrderType,
  Position,
  Quote,
} from "@/lib/types";

export const STARTING_CASH = 100_000;
export const STATE_VERSION = 1;

export function uid(prefix: string): string {
  const rand =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `${prefix}_${rand}`;
}

const SEED_POSITIONS: Array<{
  symbol: string;
  name: string;
  quantity: number;
  avgPrice: number;
}> = [
  { symbol: "AAPL", name: "Apple Inc.", quantity: 24, avgPrice: 214.8 },
  { symbol: "NVDA", name: "NVIDIA Corporation", quantity: 18, avgPrice: 171.3 },
  { symbol: "MSFT", name: "Microsoft Corporation", quantity: 8, avgPrice: 438.5 },
  { symbol: "BTC-USD", name: "Bitcoin", quantity: 0.12, avgPrice: 88_400 },
];

/** Cartera de práctica inicial: 4 posiciones compradas de los 100.000 $ iniciales. */
export function defaultState(): AppStateData {
  const now = Date.now();
  const positions: Position[] = SEED_POSITIONS.map((seed) => ({
    id: uid("pos"),
    ...seed,
    openedAt: now - 86_400_000 * 6,
  }));
  const invested = positions.reduce((sum, p) => sum + p.quantity * p.avgPrice, 0);
  const cash = Math.round((STARTING_CASH - invested) * 100) / 100;
  return {
    version: STATE_VERSION,
    startingCash: STARTING_CASH,
    cash,
    positions,
    orders: [],
    fills: [],
    watchlist: DEFAULT_WATCHLIST.map((item) => ({ ...item })),
    equityHistory: [],
    dayHistory: [],
    settings: {
      lastSymbol: "AAPL",
      lastRange: "6M",
      lastInterval: "1d",
      chartPrefs: {},
      chartDrawings: {},
      indicators: [],
      scripts: [],
    },
  };
}

export function normalizeState(raw: Partial<AppStateData>): AppStateData {
  const base = defaultState();
  return {
    ...base,
    ...raw,
    startingCash:
      typeof raw.startingCash === "number" ? raw.startingCash : base.startingCash,
    cash: typeof raw.cash === "number" ? raw.cash : base.cash,
    positions: Array.isArray(raw.positions) ? raw.positions : base.positions,
    orders: Array.isArray(raw.orders) ? raw.orders : [],
    fills: Array.isArray(raw.fills) ? raw.fills : [],
    watchlist: Array.isArray(raw.watchlist) ? raw.watchlist : base.watchlist,
    equityHistory: Array.isArray(raw.equityHistory) ? raw.equityHistory : [],
    dayHistory: Array.isArray(raw.dayHistory) ? raw.dayHistory : [],
    settings: {
      ...base.settings,
      ...(raw.settings ?? {}),
      chartPrefs: sanitizeChartPrefs(raw.settings?.chartPrefs),
      chartDrawings: sanitizeChartDrawings(raw.settings?.chartDrawings),
      indicators: sanitizeIndicators(raw.settings?.indicators),
      scripts: sanitizeScripts(raw.settings?.scripts),
    },
  };
}

export interface PositionView extends Position {
  price: number | null;
  value: number | null;
  cost: number;
  pnl: number | null;
  pnlPercent: number | null;
  dayPnl: number | null;
}

export interface PortfolioMetrics {
  equity: number;
  cash: number;
  positionsValue: number;
  costBasis: number;
  totalPnl: number;
  totalPnlPercent: number;
  dayPnl: number;
  dayPnlPercent: number;
  cashPercent: number;
  exposurePercent: number;
  positions: PositionView[];
  openOrders: Order[];
}

export function portfolioMetrics(
  state: AppStateData,
  quotes: Record<string, Quote>,
): PortfolioMetrics {
  const positions: PositionView[] = state.positions.map((position) => {
    const quote = quotes[position.symbol];
    const price =
      quote && Number.isFinite(quote.price) ? quote.price : null;
    const cost = position.quantity * position.avgPrice;
    const value = price != null ? position.quantity * price : null;
    const pnl = value != null ? value - cost : null;
    const pnlPercent = pnl != null && cost > 0 ? (pnl / cost) * 100 : null;
    const dayPnl =
      quote?.change != null && price != null
        ? quote.change * position.quantity
        : null;
    return { ...position, price, value, cost, pnl, pnlPercent, dayPnl };
  });

  const positionsValue = positions.reduce(
    (sum, p) => sum + (p.value ?? p.cost),
    0,
  );
  const costBasis = positions.reduce((sum, p) => sum + p.cost, 0);
  const equity = state.cash + positionsValue;
  const totalPnl = equity - state.startingCash;
  const totalPnlPercent =
    state.startingCash > 0 ? (totalPnl / state.startingCash) * 100 : 0;
  const dayPnl = positions.reduce((sum, p) => sum + (p.dayPnl ?? 0), 0);
  const prevEquity = equity - dayPnl;
  const dayPnlPercent = prevEquity > 0 ? (dayPnl / prevEquity) * 100 : 0;
  const cashPercent = equity > 0 ? (state.cash / equity) * 100 : 0;
  const exposurePercent = equity > 0 ? (positionsValue / equity) * 100 : 0;

  return {
    equity,
    cash: state.cash,
    positionsValue,
    costBasis,
    totalPnl,
    totalPnlPercent,
    dayPnl,
    dayPnlPercent,
    cashPercent,
    exposurePercent,
    positions,
    openOrders: state.orders.filter((o) => o.status === "open"),
  };
}

export interface OrderInput {
  symbol: string;
  name: string;
  side: OrderSide;
  type: OrderType;
  quantity: number;
  limitPrice?: number | null;
}

function applyFill(
  state: AppStateData,
  order: Order,
  price: number,
  at: number,
): AppStateData {
  const total = order.quantity * price;
  let cash = state.cash;
  let positions = state.positions.map((p) => ({ ...p }));

  if (order.side === "buy") {
    cash -= total;
    const existing = positions.find((p) => p.symbol === order.symbol);
    if (existing) {
      const newQty = existing.quantity + order.quantity;
      existing.avgPrice =
        (existing.quantity * existing.avgPrice + total) / newQty;
      existing.quantity = newQty;
    } else {
      positions.push({
        id: uid("pos"),
        symbol: order.symbol,
        name: order.name,
        quantity: order.quantity,
        avgPrice: price,
        openedAt: at,
      });
    }
  } else {
    cash += total;
    const existing = positions.find((p) => p.symbol === order.symbol);
    if (existing) {
      existing.quantity -= order.quantity;
      if (existing.quantity <= 1e-9) {
        positions = positions.filter((p) => p.id !== existing.id);
      }
    }
  }

  const fill: Fill = {
    id: uid("fill"),
    symbol: order.symbol,
    side: order.side,
    quantity: order.quantity,
    price,
    total,
    at,
    orderType: order.type,
  };
  const orders = state.orders.map((o) =>
    o.id === order.id
      ? { ...o, status: "filled" as const, filledAt: at, filledPrice: price }
      : o,
  );

  return {
    ...state,
    cash,
    positions,
    orders,
    fills: [fill, ...state.fills].slice(0, 50),
  };
}

function assertCanSell(state: AppStateData, symbol: string, quantity: number) {
  const held = state.positions.find((p) => p.symbol === symbol)?.quantity ?? 0;
  if (quantity > held + 1e-9) {
    throw new Error(
      `Solo tienes ${formatQuantity(held)} ${symbol} disponibles para vender.`,
    );
  }
}

export function placeOrder(
  state: AppStateData,
  input: OrderInput,
  quote: Quote | undefined,
): { state: AppStateData; order: Order; fill: Fill | null } {
  const { symbol, side, type, quantity } = input;
  if (!Number.isFinite(quantity) || quantity <= 0) {
    throw new Error("Introduce una cantidad mayor que cero.");
  }
  if (quantity > 1_000_000) {
    throw new Error("La cantidad es demasiado grande.");
  }
  if (symbol.startsWith("^")) {
    throw new Error(
      "Los índices son solo de seguimiento y no se pueden operar.",
    );
  }
  const now = Date.now();

  if (type === "market") {
    if (!quote || !Number.isFinite(quote.price) || quote.price <= 0) {
      throw new Error("Todavía no hay precio de mercado para este activo.");
    }
    const price = quote.price;
    if (side === "buy") {
      const cost = quantity * price;
      if (cost > state.cash + 1e-6) {
        throw new Error(
          `Poder de compra insuficiente: necesitas ${formatMoney(cost)} y tienes ${formatMoney(state.cash)}.`,
        );
      }
    } else {
      assertCanSell(state, symbol, quantity);
    }
    const order: Order = {
      id: uid("ord"),
      symbol,
      name: input.name,
      side,
      type: "market",
      quantity,
      limitPrice: null,
      status: "filled",
      createdAt: now,
      filledAt: now,
      filledPrice: price,
      cancelledAt: null,
    };
    const withOrder: AppStateData = {
      ...state,
      orders: [order, ...state.orders].slice(0, 100),
    };
    const next = applyFill(withOrder, order, price, now);
    return {
      state: next,
      order: next.orders.find((o) => o.id === order.id) ?? order,
      fill: next.fills[0] ?? null,
    };
  }

  const limitPrice = input.limitPrice ?? 0;
  if (!Number.isFinite(limitPrice) || limitPrice <= 0) {
    throw new Error("Introduce un precio límite válido.");
  }
  if (side === "buy" && quantity * limitPrice > state.cash + 1e-6) {
    throw new Error("El importe de la orden supera tu poder de compra.");
  }
  if (side === "sell") {
    assertCanSell(state, symbol, quantity);
  }
  const order: Order = {
    id: uid("ord"),
    symbol,
    name: input.name,
    side,
    type: "limit",
    quantity,
    limitPrice,
    status: "open",
    createdAt: now,
    filledAt: null,
    filledPrice: null,
    cancelledAt: null,
  };
  return {
    state: { ...state, orders: [order, ...state.orders].slice(0, 100) },
    order,
    fill: null,
  };
}

/** Ejecuta las órdenes límite abiertas cuyo precio ya se cruzó con el mercado. */
export function processLimitOrders(
  state: AppStateData,
  quotes: Record<string, Quote>,
): { state: AppStateData; fills: Fill[]; orders: Order[] } {
  let next = state;
  const fills: Fill[] = [];
  const orders: Order[] = [];
  const now = Date.now();

  for (const order of state.orders) {
    if (order.status !== "open" || order.limitPrice == null) continue;
    const quote = quotes[order.symbol];
    if (!quote || !Number.isFinite(quote.price)) continue;
    const crosses =
      order.side === "buy"
        ? quote.price <= order.limitPrice
        : quote.price >= order.limitPrice;
    if (!crosses) continue;

    if (order.side === "buy") {
      if (order.quantity * quote.price > next.cash + 1e-6) continue;
    } else {
      const held =
        next.positions.find((p) => p.symbol === order.symbol)?.quantity ?? 0;
      if (order.quantity > held + 1e-9) continue;
    }

    const price =
      order.side === "buy"
        ? Math.min(quote.price, order.limitPrice)
        : Math.max(quote.price, order.limitPrice);
    next = applyFill(next, order, price, now);
    const fill = next.fills[0];
    if (fill) fills.push(fill);
    const filled = next.orders.find((o) => o.id === order.id);
    if (filled) orders.push(filled);
  }

  return { state: next, fills, orders };
}

export function cancelOrder(state: AppStateData, orderId: string): AppStateData {
  return {
    ...state,
    orders: state.orders.map((o) =>
      o.id === orderId && o.status === "open"
        ? { ...o, status: "cancelled" as const, cancelledAt: Date.now() }
        : o,
    ),
  };
}

/** Añade una instantánea de la cartera como máximo cada 45 s (máx. 240 puntos). */
export function appendHistory(
  state: AppStateData,
  equity: number,
  dayPnl: number,
): AppStateData {
  const now = Date.now();
  const last = state.equityHistory[state.equityHistory.length - 1];
  if (last && now - last.t < 45_000) return state;
  return {
    ...state,
    equityHistory: [
      ...state.equityHistory,
      { t: now, v: Math.round(equity * 100) / 100 },
    ].slice(-240),
    dayHistory: [...state.dayHistory, { t: now, v: Math.round(dayPnl * 100) / 100 }].slice(
      -240,
    ),
  };
}
