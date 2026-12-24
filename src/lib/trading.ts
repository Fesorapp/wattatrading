import { sanitizeChartDrawings } from "@/lib/drawings";
import { formatMoney, formatQuantity } from "@/lib/format";
import { sanitizeIndicators, sanitizeScripts } from "@/lib/indicators";
import {
  DEFAULT_TIMEFRAMES,
  DEFAULT_WATCHLIST,
  SECTIONS,
  TICKER_SYMBOLS,
  normalizeWatchSection,
  sanitizeChartPrefs,
  sanitizeTimeframes,
} from "@/lib/market";
import type {
  AlertChannel,
  AlertChannelSettings,
  AlertLogEntry,
  AlertRule,
  AppearanceSettings,
  AppStateData,
  ChartDisplaySettings,
  ChartLayout,
  DrawingToolSettings,
  Fill,
  HeatmapPeriod,
  HeatmapWeight,
  ChartTemplate,
  IndicatorTemplate,
  LedgerAccount,
  LedgerEntry,
  LedgerSettings,
  NoteEntry,
  Order,
  OrderSide,
  OrderType,
  Position,
  Quote,
  SavedScreen,
  Settings,
  ThesisEntry,
  WatchItem,
  WatchList,
} from "@/lib/types";

export const STARTING_CASH = 100_000;
export const STATE_VERSION = 1;

export const DEFAULT_APPEARANCE: AppearanceSettings = {
  theme: "cyber",
  colorScheme: "classic",
  density: "normal",
  radius: "soft",
  glow: true,
};

export const DEFAULT_CHART_DISPLAY: ChartDisplaySettings = {
  chartType: "candles",
  scaleMode: "auto",
  invertScale: false,
  extendedHours: false,
  timezone: "exchange",
  showVolume: true,
  showGrid: true,
  showEvents: true,
  showCountdown: false,
  totalReturn: false,
  autoLevels: false,
};

export const DEFAULT_ALERT_CHANNELS: AlertChannelSettings = {
  toast: true,
  desktop: false,
  sound: true,
  title: false,
  telegramEnabled: false,
  telegramToken: "",
  telegramChatId: "",
  discordEnabled: false,
  discordWebhookUrl: "",
};

export const DEFAULT_LEDGER_SETTINGS: LedgerSettings = { benchmark: "SPY" };

export const DEFAULT_DRAWING_TOOLS: DrawingToolSettings = {
  magnet: false,
  stayInMode: false,
};

const THEME_IDS = ["cyber", "midnight", "light", "gold", "abyss"] as const;
const COLOR_SCHEMES = ["classic", "colorblind", "mono"] as const;
const DENSITIES = ["compact", "normal", "spacious"] as const;
const RADII = ["sharp", "soft", "round"] as const;
const CHART_TYPES = [
  "candles",
  "hollow",
  "heikin_ashi",
  "bars",
  "hlc",
  "line",
  "line_markers",
  "step",
  "area",
  "baseline",
  "columns",
] as const;
const SCALE_MODES = ["auto", "log", "percent", "indexed"] as const;
const TIMEZONES = ["exchange", "local", "utc"] as const;
const ALERT_TYPES = [
  "price_cross",
  "percent_change",
  "indicator_cross",
  "week52",
  "volume_multiple",
  "drawing_cross",
  "date_reminder",
] as const;
const ALERT_CHANNELS = ["toast", "desktop", "sound", "title", "telegram", "discord"] as const;
const RECURRENCES = ["once", "once_per_session", "always"] as const;
const WATCH_VIEWS = ["list", "table", "heatmap"] as const;
const HEATMAP_PERIODS = ["1D", "1W", "1M", "YTD", "1Y"] as const;
const HEATMAP_WEIGHTS = ["cap", "equal"] as const;

function pickOne<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return typeof value === "string" && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : fallback;
}

function normalizeAppearance(raw: unknown): AppearanceSettings {
  const value = (raw && typeof raw === "object" ? raw : {}) as Partial<AppearanceSettings>;
  return {
    theme: pickOne(value.theme, THEME_IDS, DEFAULT_APPEARANCE.theme),
    colorScheme: pickOne(value.colorScheme, COLOR_SCHEMES, DEFAULT_APPEARANCE.colorScheme),
    density: pickOne(value.density, DENSITIES, DEFAULT_APPEARANCE.density),
    radius: pickOne(value.radius, RADII, DEFAULT_APPEARANCE.radius),
    glow: value.glow !== false,
  };
}

function normalizeChartDisplay(raw: unknown): ChartDisplaySettings {
  const value = (raw && typeof raw === "object" ? raw : {}) as Partial<ChartDisplaySettings>;
  return {
    chartType: pickOne(value.chartType, CHART_TYPES, DEFAULT_CHART_DISPLAY.chartType),
    scaleMode: pickOne(value.scaleMode, SCALE_MODES, DEFAULT_CHART_DISPLAY.scaleMode),
    invertScale: value.invertScale === true,
    extendedHours: value.extendedHours === true,
    timezone: pickOne(value.timezone, TIMEZONES, DEFAULT_CHART_DISPLAY.timezone),
    showVolume: value.showVolume !== false,
    showGrid: value.showGrid !== false,
    showEvents: value.showEvents !== false,
    showCountdown: value.showCountdown === true,
    totalReturn: value.totalReturn === true,
    autoLevels: value.autoLevels === true,
  };
}

function normalizeAlertChannels(raw: unknown): AlertChannelSettings {
  const value = (raw && typeof raw === "object" ? raw : {}) as Partial<AlertChannelSettings>;
  return {
    toast: value.toast !== false,
    desktop: value.desktop === true,
    sound: value.sound !== false,
    title: value.title === true,
    telegramEnabled: value.telegramEnabled === true,
    telegramToken: typeof value.telegramToken === "string" ? value.telegramToken : "",
    telegramChatId: typeof value.telegramChatId === "string" ? value.telegramChatId : "",
    discordEnabled: value.discordEnabled === true,
    discordWebhookUrl:
      typeof value.discordWebhookUrl === "string" ? value.discordWebhookUrl : "",
  };
}

function normalizeAlerts(raw: unknown): AlertRule[] {
  if (!Array.isArray(raw)) return [];
  const out: AlertRule[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const alert = item as Partial<AlertRule>;
    const condition = alert.condition;
    if (typeof alert.symbol !== "string" || !condition || typeof condition !== "object") continue;
    if (!(ALERT_TYPES as readonly string[]).includes(condition.type)) continue;
    const channels = Array.isArray(alert.channels)
      ? alert.channels.filter((c): c is AlertChannel =>
          (ALERT_CHANNELS as readonly string[]).includes(c),
        )
      : (["toast"] as AlertChannel[]);
    out.push({
      id: typeof alert.id === "string" ? alert.id : uid("alr"),
      symbol: alert.symbol.toUpperCase(),
      name: typeof alert.name === "string" ? alert.name : alert.symbol.toUpperCase(),
      condition: { ...condition },
      recurrence: pickOne(alert.recurrence, RECURRENCES, "once"),
      cooldownSec:
        typeof alert.cooldownSec === "number" && alert.cooldownSec >= 0
          ? alert.cooldownSec
          : 60,
      channels: channels.length > 0 ? channels : ["toast"],
      enabled: alert.enabled !== false,
      createdAt: typeof alert.createdAt === "number" ? alert.createdAt : Date.now(),
      lastTriggeredAt:
        typeof alert.lastTriggeredAt === "number" ? alert.lastTriggeredAt : null,
      lastFiredKey: typeof alert.lastFiredKey === "string" ? alert.lastFiredKey : null,
      triggerCount: typeof alert.triggerCount === "number" ? alert.triggerCount : 0,
    });
    if (out.length >= 200) break;
  }
  return out;
}

function normalizeAlertLog(raw: unknown): AlertLogEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (item): item is AlertLogEntry =>
        !!item &&
        typeof item === "object" &&
        typeof (item as AlertLogEntry).id === "string" &&
        typeof (item as AlertLogEntry).title === "string",
    )
    .slice(0, 200);
}

function normalizeArray<T>(raw: unknown): T[] {
  return Array.isArray(raw) ? (raw.filter((item) => item && typeof item === "object") as T[]) : [];
}

function normalizeTheses(raw: unknown): Record<string, ThesisEntry> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, ThesisEntry> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!value || typeof value !== "object") continue;
    const entry = value as Partial<ThesisEntry>;
    out[key.toUpperCase()] = {
      why: typeof entry.why === "string" ? entry.why : "",
      target: typeof entry.target === "string" ? entry.target : "",
      exit: typeof entry.exit === "string" ? entry.exit : "",
      ...(typeof entry.notes === "string" && entry.notes ? { notes: entry.notes } : {}),
      updatedAt: typeof entry.updatedAt === "number" ? entry.updatedAt : Date.now(),
    };
  }
  return out;
}

function normalizeLedgerSettings(raw: unknown): LedgerSettings {
  const value = (raw && typeof raw === "object" ? raw : {}) as Partial<LedgerSettings>;
  return {
    benchmark:
      typeof value.benchmark === "string" && value.benchmark.trim()
        ? value.benchmark.trim().toUpperCase()
        : DEFAULT_LEDGER_SETTINGS.benchmark,
  };
}

function normalizeDrawingTools(raw: unknown): DrawingToolSettings {
  const value = (raw && typeof raw === "object" ? raw : {}) as Partial<DrawingToolSettings>;
  return { magnet: value.magnet === true, stayInMode: value.stayInMode === true };
}

function normalizeStringList(raw: unknown, fallback: string[], max = 40): string[] {
  if (!Array.isArray(raw)) return fallback;
  const out = raw
    .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
    .map((item) => item.trim().toUpperCase());
  return out.length > 0 ? Array.from(new Set(out)).slice(0, max) : fallback;
}

export function defaultSettings(): Settings {
  return {
    lastSymbol: "AAPL",
    lastRange: "6M",
    lastInterval: "1d",
    chartPrefs: {},
    chartDrawings: {},
    indicators: [],
    scripts: [],
    appearance: { ...DEFAULT_APPEARANCE },
    chartDisplay: { ...DEFAULT_CHART_DISPLAY },
    compareSymbols: [],
    alerts: [],
    alertLog: [],
    alertChannels: { ...DEFAULT_ALERT_CHANNELS },
    notes: [],
    theses: {},
    ledgerAccounts: [
      {
        id: "acc_main",
        name: "Cartera principal",
        kind: "broker",
        currency: "USD",
        createdAt: 0,
      },
    ],
    ledgerEntries: [],
    ledgerSettings: { ...DEFAULT_LEDGER_SETTINGS },
    layouts: [],
    activeLayoutId: null,
    savedScreens: [],
    watchlistView: "list",
    heatmapPeriod: "1D",
    heatmapWeight: "cap",
    watchLists: [],
    activeWatchListId: null,
    indicatorTemplates: [],
    chartTemplates: [],
    drawingTools: { ...DEFAULT_DRAWING_TOOLS },
    stripSymbols: [...TICKER_SYMBOLS],
    timeframes: [...DEFAULT_TIMEFRAMES],
  };
}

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
    settings: defaultSettings(),
  };
}

function normalizeWatchlist(raw: unknown): WatchItem[] | null {
  if (!Array.isArray(raw)) return null;
  const list = normalizeArray<WatchItem & { section?: string }>(raw).filter(
    (item) => typeof item.symbol === "string" && item.symbol.length > 0,
  );
  const legacy = list.some(
    (item) => !(SECTIONS as readonly string[]).includes(item.section ?? ""),
  );
  if (!legacy) return list as WatchItem[];
  // Migración de secciones antiguas (Favoritos / Índices / Macro): reorganiza y
  // completa las categorías nuevas con la lista por defecto (cripto primero).
  const merged: WatchItem[] = list.map((item) => ({
    ...item,
    name: item.name || item.symbol,
    section: normalizeWatchSection(item.section, item.symbol),
  }));
  const seen = new Set(merged.map((item) => item.symbol));
  for (const item of DEFAULT_WATCHLIST) {
    if (seen.has(item.symbol)) continue;
    merged.push({ ...item });
    seen.add(item.symbol);
  }
  const order = new Map(DEFAULT_WATCHLIST.map((item, index) => [item.symbol, index]));
  merged.sort(
    (a, b) => (order.get(a.symbol) ?? 999) - (order.get(b.symbol) ?? 999),
  );
  return merged;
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
    watchlist: normalizeWatchlist(raw.watchlist) ?? base.watchlist,
    equityHistory: Array.isArray(raw.equityHistory) ? raw.equityHistory : [],
    dayHistory: Array.isArray(raw.dayHistory) ? raw.dayHistory : [],
    settings: {
      ...base.settings,
      ...(raw.settings ?? {}),
      chartPrefs: sanitizeChartPrefs(raw.settings?.chartPrefs),
      chartDrawings: sanitizeChartDrawings(raw.settings?.chartDrawings),
      indicators: sanitizeIndicators(raw.settings?.indicators),
      scripts: sanitizeScripts(raw.settings?.scripts),
      appearance: normalizeAppearance(raw.settings?.appearance),
      chartDisplay: normalizeChartDisplay(raw.settings?.chartDisplay),
      compareSymbols: normalizeStringList(raw.settings?.compareSymbols, [], 4),
      alerts: normalizeAlerts(raw.settings?.alerts),
      alertLog: normalizeAlertLog(raw.settings?.alertLog),
      alertChannels: normalizeAlertChannels(raw.settings?.alertChannels),
      notes: normalizeArray<NoteEntry>(raw.settings?.notes),
      theses: normalizeTheses(raw.settings?.theses),
      ledgerAccounts:
        Array.isArray(raw.settings?.ledgerAccounts) && raw.settings.ledgerAccounts.length > 0
          ? normalizeArray<LedgerAccount>(raw.settings.ledgerAccounts)
          : base.settings.ledgerAccounts,
      ledgerEntries: normalizeArray<LedgerEntry>(raw.settings?.ledgerEntries),
      ledgerSettings: normalizeLedgerSettings(raw.settings?.ledgerSettings),
      layouts: normalizeArray<ChartLayout>(raw.settings?.layouts),
      activeLayoutId:
        typeof raw.settings?.activeLayoutId === "string" ? raw.settings.activeLayoutId : null,
      savedScreens: normalizeArray<SavedScreen>(raw.settings?.savedScreens),
      watchlistView: pickOne(raw.settings?.watchlistView, WATCH_VIEWS, "list"),
      heatmapPeriod: pickOne(raw.settings?.heatmapPeriod, HEATMAP_PERIODS, "1D") as HeatmapPeriod,
      heatmapWeight: pickOne(raw.settings?.heatmapWeight, HEATMAP_WEIGHTS, "cap") as HeatmapWeight,
      watchLists: normalizeArray<WatchList>(raw.settings?.watchLists),
      activeWatchListId:
        typeof raw.settings?.activeWatchListId === "string"
          ? raw.settings.activeWatchListId
          : null,
      indicatorTemplates: normalizeArray<IndicatorTemplate>(raw.settings?.indicatorTemplates),
      chartTemplates: normalizeArray<ChartTemplate>(raw.settings?.chartTemplates),
      drawingTools: normalizeDrawingTools(raw.settings?.drawingTools),
      stripSymbols: normalizeStringList(
        raw.settings?.stripSymbols,
        [...TICKER_SYMBOLS],
        24,
      ),
      timeframes: sanitizeTimeframes(raw.settings?.timeframes),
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
