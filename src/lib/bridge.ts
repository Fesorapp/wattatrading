/**
 * Puente entre el servidor MCP (Rust, `wattatrading.exe --mcp`) y la interfaz
 * de WATATRADING.
 *
 * El backend reenvía las órdenes que no son de datos de mercado con un evento
 * de Tauri (`wata-bridge-request`); este módulo las ejecuta contra el estado
 * real de la app (los mismos setters que usan los botones) y devuelve el
 * resultado con el comando `bridge_reply`.
 */
import * as React from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { api, isTauri } from "@/lib/api";
import { prepareBars, type ChartBar } from "@/lib/chartTime";
import { formatMoney, formatQuantity, formatQuotePrice } from "@/lib/format";
import { intervalsForSymbol, prettySymbol } from "@/lib/catalog";
import { INTERVAL_SECONDS, RANGES, rangeDef, rangeForInterval, sectionForSymbol } from "@/lib/market";
import { runScript } from "@/lib/script";
import { cancelOrder, placeOrder, portfolioMetrics, uid } from "@/lib/trading";
import type {
  AppInfo,
  AppStateData,
  IntervalKey,
  Quote,
  RangeKey,
  ScriptConfig,
  ToastTone,
  WatchItem,
} from "@/lib/types";
import { WRUN_CATALOG, WRUN_CATALOG_CATEGORIES } from "@/lib/wrun/catalog";
import { compileWrun } from "@/lib/wrun/compiler";
import { convertPineToWrun } from "@/lib/wrun/pine";
import { runWrun, type WrunParamValues } from "@/lib/wrun/runtime";
import { isWrunSource, parseWrunSource, type WrunMeta, type WrunParamDef } from "@/lib/wrun/source";
import type { StrategyRunResult } from "@/lib/wrun/strategy";
import {
  labAvailableDatasets,
  labExperimentGet,
  labExperimentsList,
} from "@/lib/lab/history";
import { createLabToolHandlers } from "@/lib/lab/tools";
import { revealExperimentOos, runExperiment } from "@/lib/lab/service";

export interface BridgeRequest {
  id: number;
  method: string;
  params: Record<string, unknown>;
}

export interface BridgeView {
  symbol: string;
  range: RangeKey;
  interval: IntervalKey;
  viewerOpen: boolean;
}

export interface BridgeDialogRequest {
  id: number;
  tab: "indicators" | "scripts";
  scriptId: string | null;
}

export interface BridgeContext {
  getState(): AppStateData | null;
  applyState(next: AppStateData): void;
  getQuotes(): Record<string, Quote>;
  getView(): BridgeView;
  applyView(next: Pick<BridgeView, "symbol" | "range" | "interval">): void;
  setViewerOpen(open: boolean): void;
  openDialog(tab: "indicators" | "scripts", scriptId?: string | null): void;
  pushToast(tone: ToastTone, title: string, description?: string): void;
  getAppInfo(): AppInfo | null;
  isLive(): boolean;
  openLab?(): void;
}

type BridgeHandler = (
  method: string,
  params: Record<string, unknown>,
) => Promise<unknown>;

const MAX_SCRIPTS = 20;
const MAX_SOURCE_CHARS = 16_000;
const MAX_NAME_CHARS = 60;

/* ------------------------------- utilidades ------------------------------- */

function asString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function asNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function asBoolean(value: unknown): boolean | undefined {
  return typeof value === "boolean" ? value : undefined;
}

function round(value: number, digits = 2): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function isoFromSeconds(seconds: number): string | null {
  if (!Number.isFinite(seconds)) return null;
  try {
    return new Date(seconds * 1000).toISOString();
  } catch {
    return null;
  }
}

function requireState(ctx: BridgeContext): AppStateData {
  const state = ctx.getState();
  if (!state) throw new Error("La cartera de WATATRADING aún se está cargando. Espera un momento.");
  return state;
}

function parseRange(value: unknown, current: RangeKey): RangeKey {
  if (value === undefined || value === null) return current;
  if (typeof value !== "string") {
    throw new Error("'range' debe ser texto: 1D, 5D, 1M, 3M, 6M, YTD, 1A, 5A o MAX.");
  }
  const found = RANGES.find((range) => range.key === value.trim().toUpperCase());
  if (!found) {
    throw new Error(`Rango no válido: ${value}. Usa 1D, 5D, 1M, 3M, 6M, YTD, 1A, 5A o MAX.`);
  }
  return found.key;
}

function parseInterval(value: unknown, current: IntervalKey): IntervalKey {
  if (value === undefined || value === null) return current;
  if (typeof value !== "string") {
    throw new Error("'interval' debe ser texto: 1m, 2m, 5m, 15m, 30m, 60m, 90m, 1d, 1wk o 1mo.");
  }
  let key = value.trim().toLowerCase();
  if (key === "1h") key = "60m";
  if (key in INTERVAL_SECONDS) return key as IntervalKey;
  throw new Error(`Intervalo no válido: ${value}. Usa 1m, 2m, 5m, 15m, 30m, 60m, 90m, 1d, 1wk o 1mo.`);
}

function parseSymbol(value: unknown): string {
  const raw = asString(value);
  if (!raw) throw new Error("Falta 'symbol' (ticker, p. ej. AAPL o BINANCE:BTCUSDT).");
  const symbol = raw.toUpperCase();
  if (symbol.length > 40 || /\s/.test(symbol) || /[^A-Z0-9^.=&\-+:_]/.test(symbol)) {
    throw new Error("El símbolo no es válido. Usa un ticker (AAPL, NVDA, BTC-USD, ^GSPC, EURUSD=X) o un símbolo con exchange (BINANCE:BTCUSDT, BINANCE_FUTURES:BTCUSDT, COINBASE:BTC-USD, BYBIT:BTCUSDT).");
  }
  return symbol;
}

/* --------------------------------- scripts -------------------------------- */

function scriptMeta(source: string): { meta: WrunMeta | null; parseError: string | null } {
  if (!isWrunSource(source)) return { meta: null, parseError: null };
  try {
    return { meta: parseWrunSource(source).meta, parseError: null };
  } catch (error) {
    return { meta: null, parseError: error instanceof Error ? error.message : String(error) };
  }
}

function describeScript(script: ScriptConfig, includeSource = false) {
  const { meta, parseError } = scriptMeta(script.source);
  return {
    id: script.id,
    name: script.name,
    enabled: script.enabled,
    ...(script.catalogId ? { catalogId: script.catalogId } : {}),
    ...(script.origin ? { origin: script.origin } : {}),
    language: isWrunSource(script.source) ? "wrun-ts" : "legacy",
    params: script.params ?? {},
    plotStyles: script.plotStyles ?? {},
    ...(meta
      ? {
          paramsDef: meta.params.map((param) => ({
            name: param.name,
            kind: param.kind,
            default: param.default,
            ...(param.min !== undefined ? { min: param.min } : {}),
            ...(param.max !== undefined ? { max: param.max } : {}),
            ...(param.choices ? { choices: param.choices } : {}),
            ...(param.description ? { description: param.description } : {}),
          })),
          outputs: meta.outputs.map((output) => ({
            name: output.name,
            title: output.title,
            color: output.color,
            width: output.width,
            plotStyle: output.plotStyle,
            panel: output.panel,
            overlay: output.overlay,
          })),
          strategy: meta.strategy ?? null,
        }
      : {}),
    ...(parseError ? { parseError } : {}),
    ...(includeSource ? { source: script.source } : {}),
  };
}

function summarizeMeta(meta: WrunMeta) {
  return {
    params: meta.params.map((param) => ({
      name: param.name,
      kind: param.kind,
      default: param.default,
      ...(param.min !== undefined ? { min: param.min } : {}),
      ...(param.max !== undefined ? { max: param.max } : {}),
      ...(param.choices ? { choices: param.choices } : {}),
      ...(param.description ? { description: param.description } : {}),
    })),
    outputs: meta.outputs.map((output) => ({
      name: output.name,
      title: output.title,
      color: output.color,
      width: output.width,
      plotStyle: output.plotStyle,
      panel: output.panel,
      overlay: output.overlay,
    })),
    strategy: meta.strategy ?? null,
  };
}

function findScript(state: AppStateData, params: Record<string, unknown>): ScriptConfig {
  const id = asString(params.id);
  const catalogId = asString(params.catalogId);
  if (!id && !catalogId) throw new Error("Indica 'id' o 'catalogId' del script.");
  const found = state.settings.scripts.find((script) =>
    id ? script.id === id : script.catalogId === catalogId,
  );
  if (!found) {
    throw new Error(
      `No hay ningún script instalado con ${id ? `id "${id}"` : `catalogId "${catalogId}"`}.`,
    );
  }
  return found;
}

function normalizeParamValue(def: WrunParamDef, raw: unknown): number | boolean {
  if (def.kind === "bool") {
    if (typeof raw === "boolean") return raw;
    throw new Error(`El parámetro "${def.name}" es booleano: usa true o false.`);
  }
  if (def.kind === "choice") {
    const choices = def.choices ?? [];
    if (typeof raw === "string") {
      const index = choices.findIndex(
        (choice) => choice.toLowerCase() === raw.trim().toLowerCase(),
      );
      if (index >= 0) return index;
      throw new Error(
        `Valor no válido para "${def.name}": ${raw}. Opciones: ${choices.join(", ")}.`,
      );
    }
    if (typeof raw === "number" && Number.isFinite(raw)) {
      const index = Math.round(raw);
      if (index < 0 || index >= choices.length) {
        throw new Error(
          `Índice fuera de rango para "${def.name}": usa ${choices
            .map((choice, i) => `${i}=${choice}`)
            .join(", ")}.`,
        );
      }
      return index;
    }
    throw new Error(
      `El parámetro "${def.name}" es choice: usa el índice o el texto de una opción (${choices.join(", ")}).`,
    );
  }
  if (typeof raw !== "number" || !Number.isFinite(raw)) {
    throw new Error(`El parámetro "${def.name}" es numérico.`);
  }
  let value = raw;
  if (def.min !== undefined) value = Math.max(def.min, value);
  if (def.max !== undefined) value = Math.min(def.max, value);
  return def.kind === "int" ? Math.round(value) : value;
}

function normalizeParams(meta: WrunMeta, raw: unknown): Record<string, number | boolean> {
  if (raw === undefined || raw === null) return {};
  if (typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("'params' debe ser un objeto { nombre: valor }.");
  }
  const entries = Object.entries(raw as Record<string, unknown>);
  if (entries.length === 0) return {};
  if (meta.params.length === 0) {
    throw new Error("Este script no declara parámetros configurables (param).");
  }
  const normalized: Record<string, number | boolean> = {};
  for (const [name, value] of entries) {
    const def = meta.params.find((param) => param.name === name);
    if (!def) {
      throw new Error(
        `El script no tiene el parámetro "${name}". Disponibles: ${meta.params
          .map((param) => param.name)
          .join(", ")}.`,
      );
    }
    normalized[name] = normalizeParamValue(def, value);
  }
  return normalized;
}

function normalizePlotStyles(
  meta: WrunMeta,
  raw: unknown,
): Record<string, { color?: string; visible?: boolean }> {
  if (raw === undefined || raw === null) return {};
  if (typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("'plotStyles' debe ser un objeto { salida: { color, visible } }.");
  }
  const entries = Object.entries(raw as Record<string, unknown>);
  if (entries.length === 0) return {};
  if (meta.outputs.length === 0) {
    throw new Error("Este script no declara salidas configurables (output).");
  }
  const out: Record<string, { color?: string; visible?: boolean }> = {};
  for (const [name, styleRaw] of entries) {
    if (!meta.outputs.some((output) => output.name === name)) {
      throw new Error(
        `El script no tiene la salida "${name}". Salidas: ${meta.outputs
          .map((output) => output.name)
          .join(", ")}.`,
      );
    }
    if (!styleRaw || typeof styleRaw !== "object" || Array.isArray(styleRaw)) {
      throw new Error(`El estilo de "${name}" debe ser { color, visible }.`);
    }
    const style = styleRaw as { color?: unknown; visible?: unknown };
    const entry: { color?: string; visible?: boolean } = {};
    if (style.color !== undefined) {
      if (typeof style.color !== "string" || !/^#[0-9a-fA-F]{6}$/.test(style.color.trim())) {
        throw new Error(`Color no válido para "${name}": usa #RRGGBB.`);
      }
      entry.color = style.color.trim().toUpperCase();
    }
    if (style.visible !== undefined) {
      if (typeof style.visible !== "boolean") {
        throw new Error(`'visible' de "${name}" debe ser true o false.`);
      }
      entry.visible = style.visible;
    }
    if (Object.keys(entry).length === 0) {
      throw new Error(`El estilo de "${name}" necesita 'color' o 'visible'.`);
    }
    out[name] = entry;
  }
  return out;
}

function resolveEffectiveParams(
  meta: WrunMeta,
  overrides: WrunParamValues,
): Record<string, number | boolean | string> {
  const out: Record<string, number | boolean | string> = {};
  for (const def of meta.params) {
    const raw = overrides[def.name];
    if (def.kind === "bool") {
      out[def.name] = typeof raw === "boolean" ? raw : def.default === true;
    } else if (def.kind === "choice") {
      const choices = def.choices ?? [];
      let index =
        typeof raw === "number" && Number.isFinite(raw)
          ? Math.round(raw)
          : typeof def.default === "number"
            ? Math.round(def.default)
            : 0;
      index = Math.min(Math.max(0, index), Math.max(0, choices.length - 1));
      out[def.name] = choices[index] ?? index;
    } else {
      let value =
        typeof raw === "number" && Number.isFinite(raw)
          ? raw
          : typeof def.default === "number"
            ? def.default
            : 0;
      if (def.min !== undefined) value = Math.max(def.min, value);
      if (def.max !== undefined) value = Math.min(def.max, value);
      if (def.kind === "int") value = Math.round(value);
      out[def.name] = value;
    }
  }
  return out;
}

function summarizeValues(values: Array<number | null>) {
  let points = 0;
  let first: number | null = null;
  let last: number | null = null;
  let min = Infinity;
  let max = -Infinity;
  for (const value of values) {
    if (value === null || !Number.isFinite(value)) continue;
    if (first === null) first = value;
    last = value;
    points += 1;
    if (value < min) min = value;
    if (value > max) max = value;
  }
  return {
    points,
    first: first !== null ? round(first, 6) : null,
    last: last !== null ? round(last, 6) : null,
    min: points > 0 ? round(min, 6) : null,
    max: points > 0 ? round(max, 6) : null,
  };
}

function strategySummary(result: StrategyRunResult | null, tradeLimit: number) {
  if (!result) return null;
  const shown = result.trades.slice(-tradeLimit).map((trade) => ({
    index: trade.index,
    exitIndex: trade.exitIndex,
    side: trade.side,
    qty: round(trade.qty, 8),
    entryPrice: round(trade.entryPrice, 6),
    exitPrice: round(trade.exitPrice, 6),
    entryTime: trade.entryTime,
    exitTime: trade.exitTime,
    entryIso: isoFromSeconds(trade.entryTime),
    exitIso: isoFromSeconds(trade.exitTime),
    pnl: round(trade.pnl),
    pnlPercent: round(trade.pnlPercent),
    fees: round(trade.fees),
    exitReason: trade.exitReason,
  }));
  return {
    config: result.config,
    stats: result.stats,
    halted: result.halted,
    openPosition: result.openPosition,
    tradesTotal: result.trades.length,
    tradesShown: shown.length,
    tradesNote:
      result.trades.length > shown.length
        ? `Se muestran las últimas ${shown.length} operaciones cerradas de ${result.trades.length} (sube tradeLimit para ver más).`
        : "Todas las operaciones cerradas.",
    trades: shown,
    equity: summarizeValues(result.equity),
  };
}

/* ------------------------------ datos de velas ----------------------------- */

async function loadBars(
  symbol: string,
  range: RangeKey,
  interval: IntervalKey,
): Promise<ChartBar[]> {
  const response = await api.fetchChart(symbol, rangeDef(range).range, interval);
  return prepareBars(response.candles, INTERVAL_SECONDS[interval] < 86_400);
}

/* ------------------------------ métodos del puente ------------------------- */

function stateGet(ctx: BridgeContext) {
  const state = requireState(ctx);
  const quotes = ctx.getQuotes();
  const metrics = portfolioMetrics(state, quotes);
  const view = ctx.getView();
  const app = ctx.getAppInfo();
  const symbols = new Set<string>([view.symbol]);
  for (const item of state.watchlist) symbols.add(item.symbol);
  for (const position of state.positions) symbols.add(position.symbol);
  const quoteList = Array.from(symbols).map((symbol) => {
    const quote = quotes[symbol];
    if (!quote) return { symbol, price: null };
    return {
      symbol,
      name: quote.name,
      price: quote.price,
      change: quote.change,
      changePercent: quote.changePercent,
      marketState: quote.marketState,
      currency: quote.currency,
    };
  });
  return {
    source: "app",
    app: app
      ? {
          name: app.name,
          version: app.version,
          dataDir: app.dataDir,
          stateFile: app.stateFile,
          platform: app.platform,
          backend: app.backend,
        }
      : null,
    view: {
      symbol: view.symbol,
      range: view.range,
      interval: view.interval,
      viewerOpen: view.viewerOpen,
      live: ctx.isLive(),
    },
    portfolio: {
      startingCash: state.startingCash,
      cash: round(state.cash),
      equity: round(metrics.equity),
      positionsValue: round(metrics.positionsValue),
      totalPnl: round(metrics.totalPnl),
      totalPnlPercent: round(metrics.totalPnlPercent),
      dayPnl: round(metrics.dayPnl),
      exposurePercent: round(metrics.exposurePercent),
      positions: metrics.positions.map((position) => ({
        id: position.id,
        symbol: position.symbol,
        name: position.name,
        quantity: position.quantity,
        avgPrice: position.avgPrice,
        price: position.price,
        value: position.value !== null ? round(position.value) : null,
        pnl: position.pnl !== null ? round(position.pnl) : null,
        pnlPercent: position.pnlPercent !== null ? round(position.pnlPercent) : null,
      })),
      openOrders: metrics.openOrders,
      recentFills: state.fills.slice(0, 10),
    },
    watchlist: state.watchlist,
    quotes: quoteList,
    indicators: state.settings.indicators,
    scripts: state.settings.scripts.map((script) => describeScript(script)),
  };
}

function uiNavigate(ctx: BridgeContext, params: Record<string, unknown>) {
  const view = ctx.getView();
  const symbol =
    params.symbol !== undefined && params.symbol !== null
      ? parseSymbol(params.symbol)
      : view.symbol;
  let range = parseRange(params.range, view.range);
  let interval = parseInterval(params.interval, view.interval);
  const explicitInterval = params.interval !== undefined && params.interval !== null;
  if (
    params.range !== undefined &&
    params.range !== null &&
    !explicitInterval &&
    !rangeDef(range).intervals.includes(interval)
  ) {
    interval = rangeDef(range).defaultInterval;
  }
  if (explicitInterval && !rangeDef(range).intervals.includes(interval)) {
    range = rangeForInterval(interval);
  }
  // El exchange puede no dar el intervalo pedido: los cripto no tienen 2m ni 90m.
  const allowed = intervalsForSymbol(symbol);
  if (!allowed.includes(interval)) {
    if (explicitInterval) {
      throw new Error(
        `El intervalo ${interval} no está disponible para ${prettySymbol(symbol)}. Usa: ${allowed.join(", ")}.`,
      );
    }
    const fitting = allowed.filter((item) => rangeDef(range).intervals.includes(item));
    if (fitting.length > 0) {
      interval = fitting.includes("15m") ? "15m" : fitting[0];
    } else {
      interval = allowed.includes("15m") ? "15m" : allowed[0];
      range = rangeForInterval(interval);
    }
  }
  const viewer = asBoolean(params.viewer);
  ctx.applyView({ symbol, range, interval });
  if (viewer !== undefined) ctx.setViewerOpen(viewer);
  return {
    view: {
      symbol,
      range,
      interval,
      viewerOpen: viewer !== undefined ? viewer : view.viewerOpen,
    },
  };
}

function uiOpenPanel(ctx: BridgeContext, params: Record<string, unknown>) {
  const panel = asString(params.panel)?.toLowerCase();
  if (!panel) throw new Error("Falta 'panel': dashboard, viewer, scripts, indicators o lab.");
  if (panel === "dashboard") {
    ctx.setViewerOpen(false);
    return { panel };
  }
  if (panel === "viewer") {
    ctx.setViewerOpen(true);
    return { panel };
  }
  if (panel === "lab") {
    if (!ctx.openLab) throw new Error("El Laboratorio no está disponible en esta ventana.");
    ctx.openLab();
    return { panel };
  }
  if (panel === "scripts" || panel === "indicators") {
    let targetId: string | null = null;
    const requestedId = asString(params.scriptId);
    if (requestedId) {
      const state = requireState(ctx);
      const script = state.settings.scripts.find(
        (item) => item.id === requestedId || item.catalogId === requestedId,
      );
      if (!script) throw new Error(`No hay ningún script instalado con id "${requestedId}".`);
      targetId = script.id;
    }
    ctx.setViewerOpen(true);
    ctx.openDialog(panel, targetId);
    return { panel, scriptId: targetId };
  }
  throw new Error("panel debe ser dashboard, viewer, scripts, indicators o lab.");
}

function watchlistAdd(ctx: BridgeContext, params: Record<string, unknown>) {
  const state = requireState(ctx);
  const symbol = parseSymbol(params.symbol);
  if (state.watchlist.some((item) => item.symbol === symbol)) {
    throw new Error(`${prettySymbol(symbol)} ya está en la lista de seguimiento.`);
  }
  const quote = ctx.getQuotes()[symbol];
  const name = asString(params.name) ?? quote?.name ?? symbol;
  const section = asString(params.section) ?? sectionForSymbol(symbol);
  const item: WatchItem = { symbol, name, section };
  const next = { ...state, watchlist: [...state.watchlist, item] };
  ctx.applyState(next);
  ctx.pushToast(
    "success",
    `${prettySymbol(symbol)} añadido a ${section}`,
    name !== symbol ? name : undefined,
  );
  return { added: true, item, watchlist: next.watchlist };
}

function watchlistRemove(ctx: BridgeContext, params: Record<string, unknown>) {
  const state = requireState(ctx);
  const symbol = parseSymbol(params.symbol);
  if (!state.watchlist.some((item) => item.symbol === symbol)) {
    throw new Error(`${prettySymbol(symbol)} no está en la lista de seguimiento.`);
  }
  const next = {
    ...state,
    watchlist: state.watchlist.filter((item) => item.symbol !== symbol),
  };
  ctx.applyState(next);
  ctx.pushToast("info", `${prettySymbol(symbol)} quitado de la lista`);
  return { removed: true, watchlist: next.watchlist };
}

async function portfolioOrder(ctx: BridgeContext, params: Record<string, unknown>) {
  const state = requireState(ctx);
  const symbol = parseSymbol(params.symbol);
  const side = asString(params.side)?.toLowerCase();
  if (side !== "buy" && side !== "sell") throw new Error("'side' debe ser 'buy' o 'sell'.");
  const type = asString(params.type)?.toLowerCase();
  if (type !== "market" && type !== "limit") throw new Error("'type' debe ser 'market' o 'limit'.");
  const quantity = asNumber(params.quantity);
  if (quantity === undefined || quantity <= 0) {
    throw new Error("'quantity' debe ser un número mayor que cero.");
  }
  const limitPrice = asNumber(params.limitPrice);
  if (type === "limit" && (limitPrice === undefined || limitPrice <= 0)) {
    throw new Error("Una orden limit necesita 'limitPrice' mayor que cero.");
  }
  let quote: Quote | undefined = ctx.getQuotes()[symbol];
  if (!quote) {
    try {
      const fetched = await api.fetchQuotes([symbol]);
      quote = fetched.find((item) => item.symbol.toUpperCase() === symbol);
    } catch {
      quote = undefined;
    }
  }
  const result = placeOrder(
    state,
    {
      symbol,
      name: quote?.name ?? symbol,
      side,
      type,
      quantity,
      limitPrice: limitPrice ?? null,
    },
    quote,
  );
  ctx.applyState(result.state);
  if (result.fill) {
    const fill = result.fill;
    ctx.pushToast(
      "success",
      `${side === "buy" ? "Compra" : "Venta"} ejecutada · ${formatQuantity(fill.quantity)} ${fill.symbol}`,
      `A ${formatQuotePrice(fill.symbol, fill.price)} · Importe ${formatMoney(fill.total)}`,
    );
  } else {
    ctx.pushToast(
      "info",
      "Orden límite colocada",
      `${side === "buy" ? "Compra" : "Venta"} de ${formatQuantity(result.order.quantity)} ${result.order.symbol} a ${formatQuotePrice(result.order.symbol, result.order.limitPrice)} o mejor precio.`,
    );
  }
  return {
    order: result.order,
    fill: result.fill,
    portfolio: {
      cash: round(result.state.cash),
      positions: result.state.positions,
      openOrders: result.state.orders.filter((order) => order.status === "open"),
    },
  };
}

function portfolioCancelOrder(ctx: BridgeContext, params: Record<string, unknown>) {
  const state = requireState(ctx);
  const orderId = asString(params.orderId);
  if (!orderId) throw new Error("Falta 'orderId'.");
  const order = state.orders.find((item) => item.id === orderId);
  if (!order) throw new Error(`No existe la orden "${orderId}".`);
  if (order.status !== "open") {
    throw new Error(`La orden "${orderId}" no está abierta (estado: ${order.status}).`);
  }
  const next = cancelOrder(state, orderId);
  ctx.applyState(next);
  ctx.pushToast("info", "Orden cancelada");
  return {
    cancelled: true,
    order: next.orders.find((item) => item.id === orderId) ?? order,
  };
}

function scriptCatalog(ctx: BridgeContext, params: Record<string, unknown>) {
  const state = requireState(ctx);
  const query = asString(params.query)?.toLowerCase();
  const category = asString(params.category);
  if (
    category &&
    category !== "Todas" &&
    !(WRUN_CATALOG_CATEGORIES as readonly string[]).includes(category)
  ) {
    throw new Error(
      `Categoría no válida: ${category}. Usa ${WRUN_CATALOG_CATEGORIES.join(", ")}.`,
    );
  }
  const includeSource = asBoolean(params.includeSource) === true;
  const items = WRUN_CATALOG.filter((item) => {
    if (category && category !== "Todas" && item.category !== category) return false;
    if (query && !`${item.name} ${item.description} ${item.category} ${item.id}`.toLowerCase().includes(query)) {
      return false;
    }
    return true;
  }).map((item) => {
    const installed = state.settings.scripts.find((script) => script.catalogId === item.id);
    return {
      id: item.id,
      name: item.name,
      description: item.description,
      category: item.category,
      installed: installed != null,
      installedId: installed?.id ?? null,
      ...(includeSource ? { source: item.source } : {}),
    };
  });
  return {
    total: items.length,
    installed: state.settings.scripts.filter((script) => script.catalogId).length,
    categories: WRUN_CATALOG_CATEGORIES,
    items,
  };
}

function scriptInstall(ctx: BridgeContext, params: Record<string, unknown>) {
  const state = requireState(ctx);
  const catalogId = asString(params.catalogId);
  if (!catalogId) throw new Error("Falta 'catalogId'.");
  const item = WRUN_CATALOG.find((entry) => entry.id === catalogId);
  if (!item) throw new Error(`No existe en la Biblioteca: ${catalogId}.`);
  const existing = state.settings.scripts.find((script) => script.catalogId === item.id);
  if (existing) {
    return { installed: false, alreadyInstalled: true, script: describeScript(existing) };
  }
  if (state.settings.scripts.length >= MAX_SCRIPTS) {
    throw new Error(`Ya hay ${MAX_SCRIPTS} scripts instalados; quita alguno antes de instalar otro.`);
  }
  const script: ScriptConfig = {
    id: uid("scr"),
    name: item.name,
    source: item.source,
    enabled: true,
    catalogId: item.id,
    origin: "catalog",
  };
  const next = {
    ...state,
    settings: { ...state.settings, scripts: [...state.settings.scripts, script] },
  };
  ctx.applyState(next);
  ctx.pushToast("success", "Script instalado", `${item.name} · ${item.category}`);
  return { installed: true, script: describeScript(script) };
}

function scriptUninstall(ctx: BridgeContext, params: Record<string, unknown>) {
  const state = requireState(ctx);
  const catalogId = asString(params.catalogId);
  if (!catalogId) throw new Error("Falta 'catalogId'.");
  const target = state.settings.scripts.find((script) => script.catalogId === catalogId);
  if (!target) {
    throw new Error(`No hay ningún script de la Biblioteca instalado con catalogId "${catalogId}".`);
  }
  const next = {
    ...state,
    settings: {
      ...state.settings,
      scripts: state.settings.scripts.filter((script) => script.catalogId !== catalogId),
    },
  };
  ctx.applyState(next);
  ctx.pushToast("info", "Script desinstalado", target.name);
  return { removed: true, removedId: catalogId, removedScriptId: target.id };
}

function scriptToggle(ctx: BridgeContext, params: Record<string, unknown>) {
  const state = requireState(ctx);
  const enabled = asBoolean(params.enabled);
  if (enabled === undefined) throw new Error("Falta 'enabled' (true o false).");
  const target = findScript(state, params);
  const next = {
    ...state,
    settings: {
      ...state.settings,
      scripts: state.settings.scripts.map((script) =>
        script.id === target.id ? { ...script, enabled } : script,
      ),
    },
  };
  ctx.applyState(next);
  return { script: describeScript({ ...target, enabled }) };
}

async function scriptSave(ctx: BridgeContext, params: Record<string, unknown>) {
  const state = requireState(ctx);
  const name = asString(params.name);
  if (!name) throw new Error("Falta 'name' (nombre visible del script).");
  if (name.length > MAX_NAME_CHARS) {
    throw new Error(`El nombre no puede superar ${MAX_NAME_CHARS} caracteres.`);
  }
  const sourceRaw = params.source;
  if (typeof sourceRaw !== "string" || !sourceRaw.trim()) {
    throw new Error("Falta 'source' con el código del script.");
  }
  const source = sourceRaw.replace(/\r\n?/g, "\n");
  if (source.length > MAX_SOURCE_CHARS) {
    throw new Error(`El código supera los ${MAX_SOURCE_CHARS} caracteres permitidos.`);
  }
  const id = asString(params.id);
  const catalogId = asString(params.catalogId);
  const existing = id ? state.settings.scripts.find((script) => script.id === id) : undefined;
  if (id && !existing) throw new Error(`No hay ningún script instalado con id "${id}".`);
  if (!existing && state.settings.scripts.length >= MAX_SCRIPTS) {
    throw new Error(`Ya hay ${MAX_SCRIPTS} scripts instalados; borra alguno antes de crear otro.`);
  }

  const view = ctx.getView();
  let bars: ChartBar[] = [];
  try {
    bars = await loadBars(view.symbol, view.range, view.interval);
  } catch {
    bars = [];
  }
  if (isWrunSource(source)) {
    const compiled = await compileWrun(source);
    runWrun(compiled, bars);
  } else {
    runScript(source, bars);
  }

  let saved: ScriptConfig;
  if (existing) {
    saved = { ...existing, name, source, enabled: true };
  } else {
    saved = {
      id: uid("scr"),
      name,
      source,
      enabled: true,
      ...(catalogId ? { catalogId, origin: "user" as const } : {}),
    };
  }
  const scripts = existing
    ? state.settings.scripts.map((script) => (script.id === saved.id ? saved : script))
    : [...state.settings.scripts, saved];
  ctx.applyState({ ...state, settings: { ...state.settings, scripts } });
  ctx.pushToast("success", existing ? "Script actualizado" : "Script guardado", saved.name);
  return {
    saved: existing ? "updated" : "created",
    script: describeScript(saved),
    validated: { bars: bars.length, symbol: view.symbol, range: view.range, interval: view.interval },
  };
}

function scriptDelete(ctx: BridgeContext, params: Record<string, unknown>) {
  const state = requireState(ctx);
  const id = asString(params.id);
  if (!id) throw new Error("Falta 'id' del script.");
  const target = state.settings.scripts.find((script) => script.id === id);
  if (!target) throw new Error(`No hay ningún script instalado con id "${id}".`);
  const next = {
    ...state,
    settings: {
      ...state.settings,
      scripts: state.settings.scripts.filter((script) => script.id !== id),
    },
  };
  ctx.applyState(next);
  ctx.pushToast("info", "Script eliminado", target.name);
  return { removed: true, removedId: id, removedName: target.name };
}

function scriptConfigure(ctx: BridgeContext, params: Record<string, unknown>) {
  const state = requireState(ctx);
  const target = findScript(state, params);
  const reset = asBoolean(params.reset) === true;
  let updated: ScriptConfig;
  if (reset) {
    updated = {
      id: target.id,
      name: target.name,
      source: target.source,
      enabled: target.enabled,
      ...(target.catalogId ? { catalogId: target.catalogId } : {}),
      ...(target.origin ? { origin: target.origin } : {}),
    };
  } else {
    const { meta } = scriptMeta(target.source);
    if (!meta) {
      throw new Error("Este script no declara param(...) ni output(...) configurables.");
    }
    const normalizedParams = normalizeParams(meta, params.params);
    const normalizedStyles = normalizePlotStyles(meta, params.plotStyles);
    if (
      Object.keys(normalizedParams).length === 0 &&
      Object.keys(normalizedStyles).length === 0
    ) {
      throw new Error("Indica 'params', 'plotStyles' o reset=true.");
    }
    const mergedParams = { ...(target.params ?? {}), ...normalizedParams };
    const mergedStyles: Record<string, { color?: string; visible?: boolean }> = {
      ...(target.plotStyles ?? {}),
    };
    for (const [name, style] of Object.entries(normalizedStyles)) {
      mergedStyles[name] = { ...(mergedStyles[name] ?? {}), ...style };
    }
    updated = {
      ...target,
      ...(Object.keys(mergedParams).length > 0 ? { params: mergedParams } : {}),
      ...(Object.keys(mergedStyles).length > 0 ? { plotStyles: mergedStyles } : {}),
    };
  }
  const next = {
    ...state,
    settings: {
      ...state.settings,
      scripts: state.settings.scripts.map((script) =>
        script.id === target.id ? updated : script,
      ),
    },
  };
  ctx.applyState(next);
  return {
    reset,
    script: describeScript(updated),
    effectiveParams: metaEffective(updated),
  };
}

function metaEffective(script: ScriptConfig): Record<string, number | boolean | string> {
  const { meta } = scriptMeta(script.source);
  if (!meta) return {};
  return resolveEffectiveParams(meta, script.params ?? {});
}

async function scriptRun(ctx: BridgeContext, params: Record<string, unknown>) {
  const state = requireState(ctx);
  const view = ctx.getView();
  const sourceParam = params.source;
  const id = asString(params.id);
  const catalogId = asString(params.catalogId);
  let script: ScriptConfig | undefined;
  if (typeof sourceParam !== "string" || !sourceParam.trim()) {
    if (!id && !catalogId) {
      throw new Error("Indica el código en 'source' o un script instalado con 'id'/'catalogId'.");
    }
    script = findScript(state, params);
  }
  const source =
    typeof sourceParam === "string" && sourceParam.trim()
      ? sourceParam.replace(/\r\n?/g, "\n")
      : (script?.source ?? "");
  if (!isWrunSource(source)) {
    throw new Error("wata_script_run solo ejecuta scripts wrun-ts (marca //@lang=wrun-ts).");
  }
  const symbol = params.symbol !== undefined && params.symbol !== null ? parseSymbol(params.symbol) : view.symbol;
  const range = parseRange(params.range, view.range);
  const interval = parseInterval(params.interval, view.interval);
  const def = rangeDef(range);
  if (!def.intervals.includes(interval)) {
    throw new Error(
      `El intervalo ${interval} no cabe en el rango ${range}. El rango ${range} admite: ${def.intervals.join(", ")}.`,
    );
  }
  const tradeLimitRaw = asNumber(params.tradeLimit) ?? 30;
  const tradeLimit = Math.min(200, Math.max(1, Math.round(tradeLimitRaw)));
  const overrides = normalizeParamsForRun(source, params.params);
  const compiled = await compileWrun(source);
  const mergedParams: WrunParamValues = { ...(script?.params ?? {}), ...overrides };
  const bars = await loadBars(symbol, range, interval);
  if (bars.length === 0) {
    throw new Error(`No hay velas para ${symbol} (${range}, ${interval}).`);
  }
  const result = runWrun(compiled, bars, mergedParams);
  const meta = compiled.meta;
  const outputs = meta.outputs.map((output, index) => ({
    name: output.name,
    title: output.title,
    plotStyle: output.plotStyle,
    panel: output.panel,
    overlay: output.overlay,
    color: output.color,
    ...summarizeValues(result.plots[index]?.values ?? []),
  }));
  const lastValues: Record<string, number | null> = {};
  meta.outputs.forEach((output, index) => {
    const values = result.plots[index]?.values ?? [];
    for (let i = values.length - 1; i >= 0; i -= 1) {
      const value = values[i];
      if (value !== null && Number.isFinite(value)) {
        lastValues[output.name] = round(value, 6);
        break;
      }
      if (i === 0) lastValues[output.name] = null;
    }
    if (values.length === 0) lastValues[output.name] = null;
  });
  const firstBar = bars[0];
  const lastBar = bars[bars.length - 1];
  return {
    script: {
      id: script?.id ?? null,
      name: script?.name ?? null,
      from: script ? (id ? "installed" : "catalog") : "source",
      symbol,
      range,
      interval,
      bars: bars.length,
      firstTime: firstBar?.raw ?? null,
      lastTime: lastBar?.raw ?? null,
    },
    params: resolveEffectiveParams(meta, mergedParams),
    meta: summarizeMeta(meta),
    outputs,
    lastValues,
    strategy: strategySummary(result.strategy, tradeLimit),
  };
}

function normalizeParamsForRun(
  source: string,
  raw: unknown,
): Record<string, number | boolean> {
  if (raw === undefined || raw === null) return {};
  const { meta } = scriptMeta(source);
  if (!meta) throw new Error("El script no se pudo analizar para leer sus parámetros.");
  return normalizeParams(meta, raw);
}

function pineConvert(_ctx: BridgeContext, params: Record<string, unknown>) {
  const sourceRaw = params.source;
  if (typeof sourceRaw !== "string" || !sourceRaw.trim()) {
    throw new Error("Falta 'source' con el código Pine Script a convertir.");
  }
  const conversion = convertPineToWrun(sourceRaw);
  return {
    title: conversion.title,
    overlay: conversion.overlay,
    warnings: conversion.warnings,
    source: conversion.source,
  };
}

/* ------------------------------ manejador raíz ----------------------------- */

export function createBridgeHandler(ctx: BridgeContext): BridgeHandler {
  const labTools = createLabToolHandlers({
    service: { runExperiment, revealExperimentOos },
    listDatasets: labAvailableDatasets,
    listExperiments: labExperimentsList,
    getExperiment: labExperimentGet,
  });
  return async (method, params) => {
    const args = params && typeof params === "object" ? params : {};
    switch (method) {
      case "state.get":
        return stateGet(ctx);
      case "ui.navigate":
        return uiNavigate(ctx, args);
      case "ui.open_panel":
        return uiOpenPanel(ctx, args);
      case "watchlist.add":
        return watchlistAdd(ctx, args);
      case "watchlist.remove":
        return watchlistRemove(ctx, args);
      case "portfolio.order":
        return portfolioOrder(ctx, args);
      case "portfolio.cancel_order":
        return portfolioCancelOrder(ctx, args);
      case "script.catalog":
        return scriptCatalog(ctx, args);
      case "script.install":
        return scriptInstall(ctx, args);
      case "script.uninstall":
        return scriptUninstall(ctx, args);
      case "script.toggle":
        return scriptToggle(ctx, args);
      case "script.save":
        return scriptSave(ctx, args);
      case "script.delete":
        return scriptDelete(ctx, args);
      case "script.configure":
        return scriptConfigure(ctx, args);
      case "script.run":
        return scriptRun(ctx, args);
      case "pine.convert":
        return pineConvert(ctx, args);
      case "lab.templates":
        return labTools.templates(args);
      case "lab.run":
        return labTools.run(args);
      case "lab.results":
        return labTools.results(args);
      case "lab.reveal_oos":
        return labTools.revealOos(args);
      default:
        throw new Error(`Método de puente no soportado: ${method}`);
    }
  };
}

export function useMcpBridge(handler: BridgeHandler): void {
  const handlerRef = React.useRef(handler);
  React.useEffect(() => {
    handlerRef.current = handler;
  }, [handler]);

  React.useEffect(() => {
    if (!isTauri()) return;
    let disposed = false;
    let unlisten: (() => void) | null = null;
    const setup = async () => {
      const off = await listen<BridgeRequest>("wata-bridge-request", async (event) => {
        const request = event.payload;
        try {
          const result = await handlerRef.current(request.method, request.params ?? {});
          await invoke("bridge_reply", {
            id: request.id,
            ok: true,
            result: result ?? null,
            error: null,
          });
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          try {
            await invoke("bridge_reply", {
              id: request.id,
              ok: false,
              result: null,
              error: message,
            });
          } catch {
            // La app se está cerrando: no hay a quién responder.
          }
        }
      });
      if (disposed) {
        off();
        return;
      }
      unlisten = off;
      try {
        await invoke("bridge_ready");
      } catch {
        // Sin puente (modo demo/navegador): nada que anunciar.
      }
    };
    void setup().catch(() => {});
    return () => {
      disposed = true;
      if (unlisten) unlisten();
    };
  }, []);
}
