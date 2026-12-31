/**
 * Sistema de alertas de WATATRADING: motor puro de evaluación, descripciones en
 * español, entrega por canales (toast, escritorio, sonido, título, Telegram y
 * Discord) y hook `useAlerts` que conecta todo con las cotizaciones del padre.
 *
 * El motor (`evaluateAlertRules`) no toca el DOM, ni red, ni muta las reglas que
 * recibe: devuelve una lista nueva con las reglas disparadas actualizadas. Los
 * efectos secundarios (notificaciones, sonido, webhooks) viven en el hook y
 * están protegidos para no romper SSR ni tests.
 */
import * as React from "react";
import { api } from "@/lib/api";
import { prepareBars, type ChartBar } from "@/lib/chartTime";
import {
  formatCompact,
  formatDateTime,
  formatMoney,
  formatQuotePrice,
  formatSignedPercent,
} from "@/lib/format";
import { emaSeries, rsiSeries, smaSeries } from "@/lib/indicators";
import { uid } from "@/lib/trading";
import type {
  AlertChannel,
  AlertChannelSettings,
  AlertCondition,
  AlertConditionType,
  AlertDirection,
  AlertLogEntry,
  AlertRecurrence,
  AlertRule,
  Drawing,
  DrawingKind,
  DrawingPoint,
  IntervalKey,
  Quote,
  ToastTone,
  WebhookInput,
  WebhookResult,
} from "@/lib/types";

/* -------------------------------------------------------------------------- */
/* Constantes y etiquetas                                                     */
/* -------------------------------------------------------------------------- */

export const MAX_ALERTS = 200;
export const MAX_ALERT_LOG = 200;
export const DEFAULT_ALERT_COOLDOWN_SEC = 60;
export const ALERT_TITLE_PREFIX = "Alerta";

/** Caché en memoria de velas diarias para las alertas de indicador. */
const DAILY_BARS_TTL_MS = 5 * 60_000;
const DAILY_BARS_INTERVAL = "1d";
/** Con ~126 sesiones en 6 meses, pedimos 2 años cuando el periodo es mayor. */
const DAILY_BARS_SHORT_RANGE = "6mo";
const DAILY_BARS_LONG_RANGE = "2y";
const DAILY_BARS_LONG_NEED = 130;
/** Título de ventana: duración del parpadeo del aviso. */
const TITLE_FLASH_MS = 8000;
/** Recordatorios de fecha: comprobación periódica aunque no cambien las cotizaciones. */
const REMINDER_TICK_MS = 15_000;

export const ALERT_TYPE_LABELS: Record<AlertConditionType, string> = {
  price_cross: "Cruce de precio",
  percent_change: "Variación diaria (%)",
  indicator_cross: "Cruce de indicador",
  week52: "Máximo/mínimo de 52 semanas",
  volume_multiple: "Volumen inusual",
  drawing_cross: "Cruce de línea dibujada",
  date_reminder: "Recordatorio de fecha",
};

export const ALERT_DIRECTION_LABELS: Record<AlertDirection, string> = {
  above: "Por encima",
  below: "Por debajo",
  either: "Cualquier dirección",
};

export const ALERT_RECURRENCE_LABELS: Record<AlertRecurrence, string> = {
  once: "Una vez",
  once_per_session: "Una vez al día",
  always: "Siempre",
};

export const ALERT_RECURRENCE_HINTS: Record<AlertRecurrence, string> = {
  once: "Se desactiva tras dispararse.",
  once_per_session: "Como máximo un aviso por día local.",
  always: "Respeta el enfriamiento entre avisos.",
};

export const ALERT_CHANNEL_LABELS: Record<AlertChannel, string> = {
  toast: "Aviso en pantalla",
  desktop: "Notificación de escritorio",
  sound: "Sonido",
  title: "Parpadeo del título",
  telegram: "Telegram",
  discord: "Discord",
};

export const ALERT_CHANNELS: AlertChannel[] = [
  "toast",
  "desktop",
  "sound",
  "title",
  "telegram",
  "discord",
];

/* -------------------------------------------------------------------------- */
/* Utilidades internas                                                        */
/* -------------------------------------------------------------------------- */

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function normalizeSymbol(symbol: string | null | undefined): string {
  return String(symbol ?? "").trim().toUpperCase();
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

/** Día local "AAAA-MM-DD" (clave de sesión para la recurrencia diaria). */
function localDayKey(nowMs: number): string {
  const d = new Date(nowMs);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function trimNumber(value: number, digits = 2): string {
  if (!Number.isFinite(value)) return "—";
  if (Number.isInteger(value)) return String(value);
  return value
    .toFixed(digits)
    .replace(/0+$/, "")
    .replace(/\.$/, "");
}

/** Precio con el formato del activo cuando se conoce el símbolo. */
function priceText(symbol: string | undefined, value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "—";
  const sym = symbol ? normalizeSymbol(symbol) : "";
  if (sym) return formatQuotePrice(sym, value);
  return formatMoney(value);
}

function quoteFor(quotes: Record<string, Quote>, symbol: string): Quote | undefined {
  const upper = normalizeSymbol(symbol);
  return quotes[symbol] ?? quotes[upper] ?? quotes[symbol.trim()];
}

function previousPriceFor(
  previousPrices: Record<string, number>,
  symbol: string,
): number | undefined {
  const value = previousPrices[symbol] ?? previousPrices[normalizeSymbol(symbol)];
  return isFiniteNumber(value) ? value : undefined;
}

function normalizeDirection(
  direction: AlertDirection | undefined | null,
  fallback: AlertDirection,
): AlertDirection {
  return direction === "above" || direction === "below" || direction === "either"
    ? direction
    : fallback;
}

function directionPhrase(direction: AlertDirection): string {
  if (direction === "above") return "por encima de";
  if (direction === "below") return "por debajo de";
  return "el nivel de";
}

/* -------------------------------------------------------------------------- */
/* Cruces                                                                     */
/* -------------------------------------------------------------------------- */

type Side = -1 | 0 | 1;

function sideOf(value: number, level: number): Side {
  if (value > level) return 1;
  if (value < level) return -1;
  return 0;
}

/**
 * Detecta un cruce entre el estado anterior (`prevValue` frente a `prevLevel`)
 * y el actual (`currValue` frente a `currLevel`).
 * - above: estaba por debajo y ahora está en el nivel o por encima.
 * - below: estaba por encima y ahora está en el nivel o por debajo.
 * - either: cualquiera de los dos.
 */
function crossesDirection(
  prevValue: number,
  currValue: number,
  prevLevel: number,
  currLevel: number,
  direction: AlertDirection,
): boolean {
  const prevSide = sideOf(prevValue, prevLevel);
  const currSide = sideOf(currValue, currLevel);
  // Tocar el nivel cuenta como cruce (de debajo al nivel, o del nivel a encima),
  // pero quedarse justo en el nivel no dispara nada.
  const up = (prevSide <= 0 && currSide > 0) || (prevSide < 0 && currSide >= 0);
  const down = (prevSide >= 0 && currSide < 0) || (prevSide > 0 && currSide <= 0);
  if (direction === "above") return up;
  if (direction === "below") return down;
  return up || down;
}

/* -------------------------------------------------------------------------- */
/* Dibujos: precio de la línea en el instante actual                          */
/* -------------------------------------------------------------------------- */

/** Tipos de dibujo que son una línea horizontal (precio del primer punto). */
const HORIZONTAL_LINE_KINDS: ReadonlySet<DrawingKind> = new Set<DrawingKind>([
  "horizontal",
  "horizontal_ray",
  "crossline",
]);

/** Dibujos que no representan una línea de precio (anotaciones, trazos, verticales). */
const NON_LINE_KINDS: ReadonlySet<DrawingKind> = new Set<DrawingKind>([
  "vertical",
  "text",
  "note",
  "callout",
  "price_label",
  "price_note",
  "arrow_marker",
  "flag_mark",
  "signpost",
  "brush",
  "highlighter",
  "fib_time_zone",
  "cyclic_lines",
  "time_cycles",
  "fib_time",
  "divergence",
]);

const DRAWING_KIND_LABELS: Partial<Record<DrawingKind, string>> = {
  horizontal: "línea horizontal",
  horizontal_ray: "rayo horizontal",
  trend: "línea de tendencia",
  linear_pencil: "lápiz lineal",
  ray: "rayo",
  extended: "línea extendida",
  trend_angle: "línea de ángulo",
  arrow: "línea con flecha",
  info_line: "línea de información",
  crossline: "línea cruz",
  parallel_channel: "canal paralelo",
  disjoint_channel: "canal disjunto",
  flat_top_bottom: "canal plano",
  fib: "línea de Fibonacci",
  fib_channel: "canal de Fibonacci",
  fib_extension: "extensión de Fibonacci",
  regression: "línea de regresión",
  pitchfork: "pitchfork",
  schiff: "línea de Schiff",
  schiff_mod: "línea de Schiff modificada",
  pitchfork_inside: "pitchfork interior",
  anchored_vwap: "VWAP anclado",
  gann_fan: "abanico de Gann",
  fib_fan: "abanico de Fibonacci",
  pitchfan: "abanico de pitchfork",
  sine_line: "línea senoidal",
  curve: "curva",
  polyline: "polilínea",
};

/** Convierte la marca temporal de un punto del dibujo a segundos UTC. */
function pointTimeSeconds(time: DrawingPoint["time"] | null | undefined): number | null {
  if (isFiniteNumber(time)) return time;
  if (typeof time === "string") {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(time.trim());
    if (!match) return null;
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    if (!year || !month || !day) return null;
    return Date.UTC(year, month - 1, day) / 1000;
  }
  if (time && typeof time === "object") {
    const obj = time as { year?: unknown; month?: unknown; day?: unknown };
    if (
      typeof obj.year === "number" &&
      typeof obj.month === "number" &&
      typeof obj.day === "number"
    ) {
      return Date.UTC(obj.year, obj.month - 1, obj.day) / 1000;
    }
  }
  return null;
}

/**
 * Precio de la línea de un dibujo en el instante `nowMs`.
 * - Horizontales (`horizontal`, `horizontal_ray`, `crossline`): precio del primer punto.
 * - Resto de líneas: recta por los dos primeros puntos con precio numérico,
 *   interpolando o extrapolando por tiempo (segundos UTC o "AAAA-MM-DD").
 * Devuelve null si el dibujo no es una línea o no tiene puntos suficientes.
 */
export function drawingPriceAt(drawing: Drawing | null | undefined, nowMs: number): number | null {
  if (!drawing || drawing.pane || !Array.isArray(drawing.points)) return null;
  const kind = drawing.kind;
  if (NON_LINE_KINDS.has(kind)) return null;
  const priced = drawing.points.filter(
    (point): point is DrawingPoint => !!point && isFiniteNumber(point.price),
  );
  if (HORIZONTAL_LINE_KINDS.has(kind)) {
    return priced.length > 0 ? priced[0].price : null;
  }
  if (priced.length < 2) return null;
  const first = priced[0];
  const second = priced[1];
  const t1 = pointTimeSeconds(first.time);
  const t2 = pointTimeSeconds(second.time);
  if (t1 == null || t2 == null) return null;
  const nowSec = nowMs / 1000;
  if (kind === "ray" || kind === "trend_angle") {
    // El rayo nace en el primer punto y sigue hacia la derecha.
    if (t2 >= t1 ? nowSec < t1 : nowSec > t1) return null;
  }
  if (t2 === t1) return second.price;
  const ratio = (nowSec - t1) / (t2 - t1);
  return first.price + (second.price - first.price) * ratio;
}

/** Busca un dibujo por id entre los dibujos del símbolo (cualquier intervalo). */
export function findDrawing(
  drawingsByChart: Record<string, Drawing[]> | undefined,
  symbol: string,
  drawingId: string | null | undefined,
): Drawing | null {
  if (!drawingsByChart || !drawingId) return null;
  const wanted = normalizeSymbol(symbol);
  if (!wanted) return null;
  let fallback: Drawing | null = null;
  for (const [key, list] of Object.entries(drawingsByChart)) {
    if (!Array.isArray(list)) continue;
    const chartSymbol = normalizeSymbol(key.split("|")[0]);
    if (chartSymbol !== wanted) continue;
    const found = list.find((drawing) => drawing && drawing.id === drawingId);
    if (found) {
      if (key.includes("|")) return found;
      fallback = found;
    }
  }
  return fallback;
}

/** Descripción legible de un dibujo para el selector y los avisos. */
export function drawingLabel(drawing: Drawing | null | undefined, symbol?: string): string {
  if (!drawing) return "línea dibujada";
  const kindLabel = DRAWING_KIND_LABELS[drawing.kind] ?? "línea dibujada";
  const points = Array.isArray(drawing.points) ? drawing.points : [];
  const priced = points.filter((point): point is DrawingPoint => !!point && isFiniteNumber(point.price));
  if (HORIZONTAL_LINE_KINDS.has(drawing.kind) && priced.length > 0) {
    const level = priceText(symbol, priced[0].price);
    const custom = drawing.text?.trim();
    return custom ? `${kindLabel} en ${level} («${custom}»)` : `${kindLabel} en ${level}`;
  }
  const custom = drawing.text?.trim();
  if (custom) return `${kindLabel} «${custom}»`;
  if (priced.length >= 2) {
    const a = priceText(symbol, priced[0].price);
    const b = priceText(symbol, priced[1].price);
    return `${kindLabel} (${a} → ${b})`;
  }
  return kindLabel;
}

/* -------------------------------------------------------------------------- */
/* Indicadores sobre velas diarias                                            */
/* -------------------------------------------------------------------------- */

function sameLocalDay(epochMs: number, nowMs: number): boolean {
  const a = new Date(epochMs);
  const b = new Date(nowMs);
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function dailyCloses(bars: ChartBar[]): number[] {
  const out: number[] = [];
  for (const bar of bars) {
    if (bar && isFiniteNumber(bar.close)) out.push(bar.close);
  }
  return out;
}

/**
 * Cierres diarios con el precio vivo como último cierre: sustituye el último
 * cierre si la última vela es de hoy y, si no, lo añade como nueva vela.
 */
function closesWithLive(bars: ChartBar[], livePrice: number | null, nowMs: number): number[] {
  const closes = dailyCloses(bars);
  if (!isFiniteNumber(livePrice)) return closes;
  if (closes.length === 0) return [livePrice];
  const lastBar = bars[bars.length - 1];
  const lastIsToday =
    !!lastBar && isFiniteNumber(lastBar.raw) && sameLocalDay(lastBar.raw * 1000, nowMs);
  if (lastIsToday) {
    const out = closes.slice();
    out[out.length - 1] = livePrice;
    return out;
  }
  return [...closes, livePrice];
}

function lastFinite(series: Array<number | null>): number | null {
  for (let i = series.length - 1; i >= 0; i -= 1) {
    const value = series[i];
    if (isFiniteNumber(value)) return value;
  }
  return null;
}

function normalizedPeriod(condition: AlertCondition, fallback: number): number {
  const raw = condition.period;
  return isFiniteNumber(raw) && raw > 0 ? Math.round(raw) : fallback;
}

function barsHigh(bars: ChartBar[]): number | null {
  let high: number | null = null;
  for (const bar of bars.slice(-252)) {
    if (isFiniteNumber(bar.high) && (high == null || bar.high > high)) high = bar.high;
  }
  return high;
}

function barsLow(bars: ChartBar[]): number | null {
  let low: number | null = null;
  for (const bar of bars.slice(-252)) {
    if (isFiniteNumber(bar.low) && (low == null || bar.low < low)) low = bar.low;
  }
  return low;
}

/** Media de los volúmenes de las últimas ~63 velas diarias (3 meses). */
function averageVolumeFromBars(bars: ChartBar[] | undefined): number | null {
  if (!bars || bars.length === 0) return null;
  let sum = 0;
  let count = 0;
  for (const bar of bars.slice(-63)) {
    if (bar && isFiniteNumber(bar.volume) && bar.volume > 0) {
      sum += bar.volume;
      count += 1;
    }
  }
  return count > 0 ? sum / count : null;
}

function barsFor(
  barsBySymbol: Record<string, ChartBar[]> | undefined,
  symbol: string,
): ChartBar[] | undefined {
  if (!barsBySymbol) return undefined;
  const upper = normalizeSymbol(symbol);
  const bars = barsBySymbol[symbol] ?? barsBySymbol[upper];
  return Array.isArray(bars) && bars.length > 0 ? bars : undefined;
}

/* -------------------------------------------------------------------------- */
/* Descripciones en español                                                   */
/* -------------------------------------------------------------------------- */

/**
 * Texto humano de una condición. Si se pasa `symbol`, incluye el activo
 * (p. ej. "AAPL cruza por encima de $250.00"); para RSI el símbolo va dentro.
 */
export function describeCondition(condition: AlertCondition, symbol?: string): string {
  const sym = normalizeSymbol(symbol);
  const prefix = sym ? `${sym} ` : "";
  switch (condition.type) {
    case "price_cross": {
      const level = isFiniteNumber(condition.level)
        ? priceText(sym || undefined, condition.level)
        : "el nivel";
      const dir = normalizeDirection(condition.direction, "above");
      if (dir === "below") return `${prefix}cruza por debajo de ${level}`;
      if (dir === "either") return `${prefix}cruza ${level}`;
      return `${prefix}cruza por encima de ${level}`;
    }
    case "percent_change": {
      const pct = isFiniteNumber(condition.pct)
        ? trimNumber(Math.abs(condition.pct))
        : "?";
      const dir = normalizeDirection(condition.direction, "above");
      if (dir === "below") return `${prefix}cae al menos ${pct} % en el día`;
      if (dir === "either") return `${prefix}varía al menos ${pct} % en el día`;
      return `${prefix}sube al menos ${pct} % en el día`;
    }
    case "indicator_cross": {
      const indicator = condition.indicator ?? "sma";
      const dir = normalizeDirection(condition.direction, "above");
      if (indicator === "rsi") {
        const period = normalizedPeriod(condition, 14);
        const level = isFiniteNumber(condition.level) ? trimNumber(condition.level) : "?";
        const dirText = dir === "above" ? " al alza" : dir === "below" ? " a la baja" : "";
        const who = sym ? ` de ${sym}` : "";
        return `RSI(${period})${who} cruza ${level}${dirText}`;
      }
      const period = normalizedPeriod(condition, 50);
      const label = indicator === "ema" ? "EMA" : "SMA";
      if (dir === "below") return `${prefix}cruza por debajo de la ${label}(${period})`;
      if (dir === "either") return `${prefix}cruza la ${label}(${period})`;
      return `${prefix}cruza por encima de la ${label}(${period})`;
    }
    case "week52": {
      const low = condition.extreme === "low";
      return `${prefix}${low ? "nuevo mínimo" : "nuevo máximo"} de 52 semanas`;
    }
    case "volume_multiple": {
      const multiple = isFiniteNumber(condition.multiple)
        ? trimNumber(condition.multiple)
        : "2";
      return `${prefix}volumen ≥ ${multiple}× la media diaria`;
    }
    case "drawing_cross": {
      const dir = normalizeDirection(condition.direction, "either");
      if (dir === "above") return `${prefix}cruza por encima de la línea dibujada`;
      if (dir === "below") return `${prefix}cruza por debajo de la línea dibujada`;
      return `${prefix}cruza la línea dibujada`;
    }
    case "date_reminder": {
      const when = isFiniteNumber(condition.level)
        ? formatDateTime(condition.level)
        : "la fecha indicada";
      const text = condition.text?.trim();
      const who = sym ? `${sym}: ` : "";
      return `${who}recordatorio el ${when}${text ? ` · «${text}»` : ""}`;
    }
    default:
      return `${prefix}alerta`;
  }
}

/**
 * Descripción de una regla: usa el nombre personalizado si difiere de la
 * descripción generada; si no, la condición en palabras.
 */
export function describeAlert(rule: AlertRule): string {
  const generated = describeCondition(rule.condition, rule.symbol);
  const custom = typeof rule.name === "string" ? rule.name.trim() : "";
  const sym = normalizeSymbol(rule.symbol);
  if (custom && custom !== sym && custom !== generated) return custom;
  return generated;
}

/* -------------------------------------------------------------------------- */
/* Canales                                                                    */
/* -------------------------------------------------------------------------- */

/** ¿Está el canal activo en la configuración global (y con credenciales)? */
export function isChannelConfigured(
  channel: AlertChannel,
  settings: AlertChannelSettings,
): boolean {
  switch (channel) {
    case "toast":
      return settings.toast === true;
    case "desktop":
      return settings.desktop === true;
    case "sound":
      return settings.sound === true;
    case "title":
      return settings.title === true;
    case "telegram":
      return (
        settings.telegramEnabled === true &&
        settings.telegramToken.trim() !== "" &&
        settings.telegramChatId.trim() !== ""
      );
    case "discord":
      return (
        settings.discordEnabled === true &&
        settings.discordWebhookUrl.trim() !== ""
      );
    default:
      return false;
  }
}

/**
 * Canales efectivos de una alerta: los elegidos en la regla cuyo interruptor
 * global está activo (Telegram/Discord además con credenciales completas).
 */
export function effectiveChannels(
  ruleChannels: AlertChannel[],
  settings: AlertChannelSettings,
): AlertChannel[] {
  const seen = new Set<AlertChannel>();
  for (const channel of Array.isArray(ruleChannels) ? ruleChannels : []) {
    if (seen.has(channel)) continue;
    if (isChannelConfigured(channel, settings)) seen.add(channel);
  }
  return ALERT_CHANNELS.filter((channel) => seen.has(channel));
}

/* -------------------------------------------------------------------------- */
/* Creación de reglas                                                         */
/* -------------------------------------------------------------------------- */

export function createAlertRule(partial: {
  symbol: string;
  name?: string;
  condition: AlertCondition;
  channels?: AlertChannel[];
  recurrence?: AlertRecurrence;
  cooldownSec?: number;
}): AlertRule {
  const symbol = normalizeSymbol(partial.symbol);
  const condition: AlertCondition = { ...partial.condition };
  const recurrence: AlertRecurrence =
    partial.recurrence === "once" ||
    partial.recurrence === "once_per_session" ||
    partial.recurrence === "always"
      ? partial.recurrence
      : "once";
  const rawCooldown = isFiniteNumber(partial.cooldownSec)
    ? partial.cooldownSec
    : DEFAULT_ALERT_COOLDOWN_SEC;
  const cooldownSec = Math.max(0, Math.round(rawCooldown));
  const requested: AlertChannel[] = Array.isArray(partial.channels)
    ? partial.channels
    : ["toast"];
  const channels: AlertChannel[] = Array.from(
    new Set(requested.filter((channel) => ALERT_CHANNELS.includes(channel))),
  );
  const name = partial.name?.trim() || describeCondition(condition, symbol);
  return {
    id: uid("alr"),
    symbol,
    name,
    condition,
    recurrence,
    cooldownSec,
    channels: channels.length > 0 ? channels : ["toast"],
    enabled: true,
    createdAt: Date.now(),
    lastTriggeredAt: null,
    lastFiredKey: null,
    triggerCount: 0,
  };
}

/* -------------------------------------------------------------------------- */
/* Motor puro                                                                 */
/* -------------------------------------------------------------------------- */

export interface FiredAlert {
  rule: AlertRule;
  title: string;
  detail: string;
  price: number | null;
  fireKey: string;
}

export interface EvaluateArgs {
  rules: AlertRule[];
  quotes: Record<string, Quote>;
  previousPrices: Record<string, number>;
  barsBySymbol?: Record<string, ChartBar[]>;
  drawingsByChart?: Record<string, Drawing[]>;
  now: number;
}

interface EvalContext {
  quotes: Record<string, Quote>;
  previousPrices: Record<string, number>;
  barsBySymbol?: Record<string, ChartBar[]>;
  drawingsByChart?: Record<string, Drawing[]>;
  now: number;
}

interface FiredOutcome {
  updatedRule: AlertRule;
  title: string;
  detail: string;
  price: number | null;
  fireKey: string;
}

function evaluateRule(rule: AlertRule, ctx: EvalContext): FiredOutcome | null {
  const condition = rule.condition;
  if (!condition) return null;
  const symbol = normalizeSymbol(rule.symbol);
  if (!symbol) return null;

  const quote = quoteFor(ctx.quotes, symbol);
  const quotePrice =
    quote && isFiniteNumber(quote.price) && quote.price > 0 ? quote.price : null;
  const prevPrice = previousPriceFor(ctx.previousPrices, symbol);
  const bars = barsFor(ctx.barsBySymbol ?? undefined, symbol);
  const dayKey = localDayKey(ctx.now);

  // Recurrencia: puertas comunes.
  if (rule.recurrence === "once_per_session" && rule.lastFiredKey === dayKey) {
    return null;
  }
  if (rule.recurrence === "always") {
    const cooldownMs =
      Math.max(0, isFiniteNumber(rule.cooldownSec) ? rule.cooldownSec : 0) * 1000;
    if (
      rule.lastTriggeredAt != null &&
      (ctx.now <= rule.lastTriggeredAt || ctx.now - rule.lastTriggeredAt < cooldownMs)
    ) {
      return null;
    }
  }

  let detail = "";
  let price: number | null = quotePrice;

  switch (condition.type) {
    case "price_cross": {
      const level = condition.level;
      if (!isFiniteNumber(level) || level <= 0) return null;
      // Sin precio previo no se puede detectar un cruce (primer tick).
      if (quotePrice == null || prevPrice == null) return null;
      const dir = normalizeDirection(condition.direction, "above");
      if (!crossesDirection(prevPrice, quotePrice, level, level, dir)) return null;
      detail = `${symbol} cotiza a ${priceText(symbol, quotePrice)} y cruza ${directionPhrase(
        dir,
      )} ${priceText(symbol, level)}.`;
      break;
    }

    case "percent_change": {
      const pct = condition.pct;
      if (!isFiniteNumber(pct) || pct <= 0) return null;
      const changePct = quote?.changePercent;
      if (!isFiniteNumber(changePct)) return null;
      const dir = normalizeDirection(condition.direction, "above");
      const absPct = Math.abs(pct);
      const hit =
        dir === "below"
          ? changePct <= -absPct
          : dir === "above"
            ? changePct >= absPct
            : Math.abs(changePct) >= absPct;
      if (!hit) return null;
      const threshold =
        dir === "below" ? `−${trimNumber(absPct)} %` : dir === "above" ? `+${trimNumber(absPct)} %` : `±${trimNumber(absPct)} %`;
      detail = `${symbol} varía ${formatSignedPercent(changePct)} en el día (umbral ${threshold}).`;
      break;
    }

    case "indicator_cross": {
      if (quotePrice == null || prevPrice == null) return null;
      if (!bars || bars.length === 0) return null;
      const indicator = condition.indicator ?? "sma";
      const dir = normalizeDirection(condition.direction, "above");
      const histCloses = dailyCloses(bars);
      const liveCloses = closesWithLive(bars, quotePrice, ctx.now);
      // Si la vela de hoy ya está en el histórico (gráfico diario en vivo), el valor
      // anterior es el de la serie sin esa última vela.
      const prevCloses =
        liveCloses.length === histCloses.length ? histCloses.slice(0, -1) : histCloses;
      if (indicator === "rsi") {
        const period = normalizedPeriod(condition, 14);
        const level = condition.level;
        if (!isFiniteNumber(level) || level <= 0 || level >= 100) return null;
        if (prevCloses.length < period + 1 || liveCloses.length < period + 1) return null;
        const prevRsi = lastFinite(rsiSeries(prevCloses, period));
        const currRsi = lastFinite(rsiSeries(liveCloses, period));
        if (prevRsi == null || currRsi == null) return null;
        if (!crossesDirection(prevRsi, currRsi, level, level, dir)) return null;
        detail = `RSI(${period}) = ${currRsi.toFixed(1)} cruza ${directionPhrase(
          dir,
        )} ${trimNumber(level)} en ${symbol} (precio ${priceText(symbol, quotePrice)}).`;
        break;
      }
      const period = normalizedPeriod(condition, 50);
      if (period < 2) return null;
      if (prevCloses.length < period || liveCloses.length < period) return null;
      const series = indicator === "ema" ? emaSeries : smaSeries;
      const prevMa = lastFinite(series(prevCloses, period));
      const currMa = lastFinite(series(liveCloses, period));
      if (prevMa == null || currMa == null) return null;
      if (!crossesDirection(prevPrice, quotePrice, prevMa, currMa, dir)) return null;
      const label = indicator === "ema" ? "EMA" : "SMA";
      detail = `${symbol} cotiza a ${priceText(symbol, quotePrice)} y cruza ${directionPhrase(
        dir,
      )} la ${label}(${period}) situada en ${priceText(symbol, currMa)}.`;
      break;
    }

    case "week52": {
      if (quotePrice == null || prevPrice == null) return null;
      const low = condition.extreme === "low";
      let extreme: number | null = null;
      const fromQuote = quote ? (low ? quote.fiftyTwoWeekLow : quote.fiftyTwoWeekHigh) : null;
      if (isFiniteNumber(fromQuote) && fromQuote > 0) extreme = fromQuote;
      if (extreme == null && bars) extreme = low ? barsLow(bars) : barsHigh(bars);
      if (extreme == null || extreme <= 0) return null;
      // "Nuevo" extremo: en el nivel del proveedor (o más allá) y superando el
      // precio anterior; así no se repite mientras el precio no haga un nuevo extremo.
      const hit = low
        ? quotePrice <= extreme && quotePrice < prevPrice
        : quotePrice >= extreme && quotePrice > prevPrice;
      if (!hit) return null;
      detail = `${symbol} marca un nuevo ${low ? "mínimo" : "máximo"} de 52 semanas a ${priceText(
        symbol,
        quotePrice,
      )} (${low ? "mínimo" : "máximo"} de referencia ${priceText(symbol, extreme)}).`;
      break;
    }

    case "volume_multiple": {
      const multiple = condition.multiple;
      if (!isFiniteNumber(multiple) || multiple <= 0) return null;
      const volume = quote?.volume;
      if (!isFiniteNumber(volume) || volume <= 0) return null;
      let avg = quote?.averageDailyVolume;
      if (!isFiniteNumber(avg) || avg <= 0) avg = averageVolumeFromBars(bars);
      if (!isFiniteNumber(avg) || avg <= 0) return null;
      if (volume < multiple * avg) return null;
      const ratio = volume / avg;
      detail = `${symbol}: volumen de ${formatCompact(volume)} (${ratio.toFixed(
        2,
      )}× la media diaria; umbral ${trimNumber(multiple)}×).`;
      break;
    }

    case "drawing_cross": {
      if (quotePrice == null || prevPrice == null) return null;
      const drawing = findDrawing(ctx.drawingsByChart, symbol, condition.drawingId);
      if (!drawing) return null;
      const linePrice = drawingPriceAt(drawing, ctx.now);
      if (linePrice == null || !Number.isFinite(linePrice) || linePrice <= 0) return null;
      const dir = normalizeDirection(condition.direction, "either");
      if (!crossesDirection(prevPrice, quotePrice, linePrice, linePrice, dir)) return null;
      detail = `${symbol} cotiza a ${priceText(symbol, quotePrice)} y cruza ${directionPhrase(
        dir,
      )} ${drawingLabel(drawing, symbol)} (nivel ${priceText(symbol, linePrice)}).`;
      break;
    }

    case "date_reminder": {
      const level = condition.level;
      if (!isFiniteNumber(level)) return null;
      if (ctx.now < level) return null;
      price = quotePrice;
      const text = condition.text?.trim();
      detail = `${symbol}: recordatorio para el ${formatDateTime(level)}${
        text ? ` · ${text}` : ""
      }${quotePrice != null ? ` · cotiza a ${priceText(symbol, quotePrice)}` : ""}.`;
      break;
    }

    default:
      return null;
  }

  const fireKey = dayKey;
  const updatedRule: AlertRule = {
    ...rule,
    lastTriggeredAt: ctx.now,
    triggerCount: (isFiniteNumber(rule.triggerCount) ? rule.triggerCount : 0) + 1,
    lastFiredKey: fireKey,
    enabled: rule.recurrence === "once" ? false : rule.enabled,
  };
  const title = `${ALERT_TITLE_PREFIX} · ${describeCondition(condition, symbol)}`;
  return { updatedRule, title, detail, price, fireKey };
}

/**
 * Evalúa todas las reglas con las cotizaciones actuales.
 *
 * - Devuelve `rules` actualizadas (las disparadas con `lastTriggeredAt`,
 *   `triggerCount`, `lastFiredKey` y `enabled` ajustado) sin mutar las originales.
 * - Cruces (`price_cross`, `indicator_cross`, `drawing_cross`, `week52`) no
 *   disparan si no hay precio previo del símbolo en `previousPrices`.
 * - `percent_change` y `volume_multiple` pueden disparar en el primer tick.
 * - `date_reminder` dispara cuando `now >= level`.
 */
export function evaluateAlertRules(args: EvaluateArgs): {
  rules: AlertRule[];
  fired: FiredAlert[];
} {
  const { rules, quotes, previousPrices, barsBySymbol, drawingsByChart, now } = args;
  const ctx: EvalContext = {
    quotes: quotes ?? {},
    previousPrices: previousPrices ?? {},
    barsBySymbol,
    drawingsByChart,
    now,
  };
  let changed = false;
  const fired: FiredAlert[] = [];
  const out = (Array.isArray(rules) ? rules : []).map((rule) => {
    if (!rule || !rule.enabled) return rule;
    const outcome = evaluateRule(rule, ctx);
    if (!outcome) return rule;
    changed = true;
    fired.push({
      rule: outcome.updatedRule,
      title: outcome.title,
      detail: outcome.detail,
      price: outcome.price,
      fireKey: outcome.fireKey,
    });
    return outcome.updatedRule;
  });
  return { rules: changed ? out : rules, fired };
}

/* -------------------------------------------------------------------------- */
/* Canales: webhook (Telegram/Discord)                                        */
/* -------------------------------------------------------------------------- */

/**
 * Envía un mensaje de prueba o aviso por Telegram/Discord. Nunca lanza: los
 * errores de red se devuelven como `{ ok: false, error }`.
 */
export async function sendAlertWebhook(
  channel: "telegram" | "discord",
  text: string,
  settings: AlertChannelSettings,
): Promise<WebhookResult> {
  try {
    const input: WebhookInput =
      channel === "telegram"
        ? {
            channel: "telegram",
            token: settings.telegramToken.trim(),
            chatId: settings.telegramChatId.trim(),
            text,
          }
        : {
            channel: "discord",
            webhookUrl: settings.discordWebhookUrl.trim(),
            text,
          };
    const result = await api.sendWebhook(input);
    if (!result || typeof result.ok !== "boolean") {
      return { ok: false, error: "Respuesta no válida del servicio." };
    }
    return result;
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

/* -------------------------------------------------------------------------- */
/* Canales: efectos en el cliente (solo navegador)                            */
/* -------------------------------------------------------------------------- */

let alertAudioContext: AudioContext | null = null;

/** Pitido breve (880 → 660 Hz) con Web Audio; ignora si no está disponible. */
function playAlertSound(): void {
  if (typeof window === "undefined") return;
  try {
    const Ctor =
      window.AudioContext ??
      (window as typeof window & { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!Ctor) return;
    if (!alertAudioContext) alertAudioContext = new Ctor();
    const ctx = alertAudioContext;
    if (ctx.state === "suspended") {
      void ctx.resume().catch(() => undefined);
    }
    const start = ctx.currentTime + 0.02;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(880, start);
    osc.frequency.exponentialRampToValueAtTime(660, start + 0.22);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.08, start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.28);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + 0.3);
  } catch {
    /* audio no disponible */
  }
}

/** Notificación de escritorio con permiso; si está en "default", lo solicita. */
function showDesktopNotification(title: string, body: string): void {
  if (typeof window === "undefined" || typeof Notification === "undefined") return;
  try {
    if (Notification.permission === "granted") {
      new Notification(title, { body });
    } else if (Notification.permission === "default") {
      const request = Notification.requestPermission();
      if (request && typeof request.catch === "function") {
        request.catch(() => undefined);
      }
    }
  } catch {
    /* notificaciones no disponibles */
  }
}

let titleFlashTimer: number | null = null;
let titleFlashInterval: number | null = null;
let titleOriginal: string | null = null;

/** Parpadea el título de la ventana con "● " delante durante ~8 s y lo restaura. */
function flashWindowTitle(text: string): void {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  try {
    if (titleOriginal === null) titleOriginal = document.title;
    const base = titleOriginal;
    const flash = `● ${text}`;
    if (titleFlashTimer !== null) window.clearTimeout(titleFlashTimer);
    if (titleFlashInterval !== null) window.clearInterval(titleFlashInterval);
    let visible = true;
    const paint = () => {
      try {
        document.title = visible ? flash : base;
      } catch {
        /* sin título */
      }
      visible = !visible;
    };
    paint();
    titleFlashInterval = window.setInterval(paint, 1000);
    titleFlashTimer = window.setTimeout(() => {
      if (titleFlashInterval !== null) {
        window.clearInterval(titleFlashInterval);
        titleFlashInterval = null;
      }
      titleFlashTimer = null;
      titleOriginal = null;
      try {
        document.title = base;
      } catch {
        /* sin título */
      }
    }, TITLE_FLASH_MS);
  } catch {
    /* título no disponible */
  }
}

async function deliverWebhookAlert(
  channel: "telegram" | "discord",
  text: string,
  settings: AlertChannelSettings,
  pushToast: (tone: ToastTone, title: string, description?: string) => void,
): Promise<void> {
  const label = channel === "telegram" ? "Telegram" : "Discord";
  const result = await sendAlertWebhook(channel, text, settings);
  if (!result.ok) {
    pushToast(
      "error",
      `No se pudo enviar la alerta a ${label}`,
      result.error ?? "Revisa la configuración del canal.",
    );
  }
}

function deliverFiredAlert(
  fired: FiredAlert,
  channels: AlertChannel[],
  settings: AlertChannelSettings,
  pushToast: (tone: ToastTone, title: string, description?: string) => void,
): void {
  if (channels.length === 0) return;
  const text = `${fired.title}\n${fired.detail}`;
  for (const channel of channels) {
    switch (channel) {
      case "toast":
        pushToast("warning", fired.title, fired.detail);
        break;
      case "desktop":
        showDesktopNotification(fired.title, fired.detail);
        break;
      case "sound":
        playAlertSound();
        break;
      case "title":
        flashWindowTitle(fired.title);
        break;
      case "telegram":
        void deliverWebhookAlert("telegram", text, settings, pushToast);
        break;
      case "discord":
        void deliverWebhookAlert("discord", text, settings, pushToast);
        break;
      default:
        break;
    }
  }
}

/* -------------------------------------------------------------------------- */
/* Velas diarias: caché en memoria por símbolo (5 min)                        */
/* -------------------------------------------------------------------------- */

interface DailyBarsEntry {
  bars: ChartBar[];
  at: number;
  range: string;
}

const dailyBarsCache = new Map<string, DailyBarsEntry>();
const dailyBarsInflight = new Set<string>();
const dailyBarsFailedAt = new Map<string, number>();
/** Tope de símbolos con velas diarias en memoria; se descarta el más antiguo. */
const DAILY_BARS_CACHE_MAX = 24;

function desiredRangeFor(neededBars: number): string {
  return neededBars > DAILY_BARS_LONG_NEED ? DAILY_BARS_LONG_RANGE : DAILY_BARS_SHORT_RANGE;
}

/**
 * Pide velas diarias del símbolo si la caché no sirve. Devuelve true si hay
 * una petición en curso (o se acaba de lanzar) para ese símbolo y false si ya
 * hay datos suficientes o el último intento falló hace menos de 5 min.
 */
function ensureDailyBars(
  symbol: string,
  now: number,
  neededBars: number,
  onSettled: () => void,
): boolean {
  const sym = normalizeSymbol(symbol);
  if (!sym) return false;
  const range = desiredRangeFor(neededBars);
  const cached = dailyBarsCache.get(sym);
  if (cached && now - cached.at < DAILY_BARS_TTL_MS) {
    if (cached.range === range || cached.bars.length >= neededBars) return false;
  }
  if (dailyBarsInflight.has(sym)) return true;
  const failedAt = dailyBarsFailedAt.get(sym);
  if (failedAt != null && now - failedAt < DAILY_BARS_TTL_MS) return false;
  dailyBarsInflight.add(sym);
  void api
    .fetchChart(sym, range, DAILY_BARS_INTERVAL)
    .then((response) => {
      const candles = Array.isArray(response?.candles) ? response.candles : [];
      const bars = prepareBars(candles, false);
      if (bars.length > 0) {
        dailyBarsCache.delete(sym);
        dailyBarsCache.set(sym, { bars, at: Date.now(), range });
        while (dailyBarsCache.size > DAILY_BARS_CACHE_MAX) {
          const oldest = dailyBarsCache.keys().next().value;
          if (oldest == null) break;
          dailyBarsCache.delete(oldest);
        }
        dailyBarsFailedAt.delete(sym);
      } else {
        dailyBarsFailedAt.set(sym, Date.now());
      }
    })
    .catch(() => {
      dailyBarsFailedAt.set(sym, Date.now());
    })
    .finally(() => {
      dailyBarsInflight.delete(sym);
      onSettled();
    });
  return true;
}

/** Barras diarias necesarias por símbolo para las alertas de indicador activas. */
function neededIndicatorBars(rules: AlertRule[]): Map<string, number> {
  const needed = new Map<string, number>();
  for (const rule of rules) {
    if (!rule || !rule.enabled || rule.condition?.type !== "indicator_cross") continue;
    const sym = normalizeSymbol(rule.symbol);
    if (!sym) continue;
    const indicator = rule.condition.indicator ?? "sma";
    const period = normalizedPeriod(rule.condition, indicator === "rsi" ? 14 : 50);
    const need = indicator === "rsi" ? period + 1 : period;
    needed.set(sym, Math.max(needed.get(sym) ?? 0, need));
  }
  return needed;
}

/* -------------------------------------------------------------------------- */
/* Hook                                                                       */
/* -------------------------------------------------------------------------- */

export interface UseAlertsOptions {
  rules: AlertRule[];
  channels: AlertChannelSettings;
  quotes: Record<string, Quote>;
  currentSymbol: string;
  currentInterval: IntervalKey;
  currentBars?: ChartBar[];
  drawingsByChart?: Record<string, Drawing[]>;
  pushToast: (tone: ToastTone, title: string, description?: string) => void;
  onRulesChange: (rules: AlertRule[]) => void;
  onLogAppend: (entry: AlertLogEntry) => void;
}

function quoteSignature(quotes: Record<string, Quote>): string {
  if (!quotes) return "";
  return Object.keys(quotes)
    .sort()
    .map((key) => {
      const q = quotes[key];
      if (!q) return `${key}:`;
      return `${key}:${q.price}:${q.changePercent}:${q.volume}:${q.averageDailyVolume}:${q.fiftyTwoWeekHigh}:${q.fiftyTwoWeekLow}`;
    })
    .join("|");
}

function rulesSignature(rules: AlertRule[]): string {
  if (!Array.isArray(rules)) return "";
  return rules
    .map(
      (rule) =>
        `${rule.id}:${rule.enabled ? 1 : 0}:${rule.recurrence}:${rule.cooldownSec}:${JSON.stringify(
          rule.condition,
        )}:${Array.isArray(rule.channels) ? rule.channels.join(",") : ""}`,
    )
    .join("|");
}

/**
 * Hook que evalúa las alertas cuando cambian las cotizaciones (o las reglas),
 * pide las velas diarias que falten para las alertas de indicador (caché de
 * 5 min) y entrega cada disparo por los canales efectivos.
 *
 * Al dispararse una o varias reglas llama a `onRulesChange` UNA vez con todas
 * las reglas actualizadas y a `onLogAppend` una vez por cada disparo, en orden.
 * El log no se recorta aquí: el padre debe mantenerlo en `MAX_ALERT_LOG` (200).
 */
export function useAlerts(options: UseAlertsOptions): void {
  const optsRef = React.useRef<UseAlertsOptions>(options);

  // Reglas "vivas": se sincronizan con la prop cuando cambia su identidad y se
  // actualizan de forma optimista tras un disparo para no disparar dos veces
  // entre el aviso al padre y su siguiente render.
  const rulesRef = React.useRef<AlertRule[]>(options.rules);
  const propsRulesRef = React.useRef<AlertRule[]>(options.rules);

  const previousPricesRef = React.useRef<Record<string, number>>({});
  const evaluateRef = React.useRef<(now: number) => void>(() => undefined);

  const evaluate = React.useCallback((now: number) => {
    const opts = optsRef.current;
    const rules = rulesRef.current;
    const prevPrices = previousPricesRef.current;
    const needed = neededIndicatorBars(rules);

    // Reúne velas diarias disponibles (gráfico actual si es diario, o caché).
    const barsBySymbol: Record<string, ChartBar[]> = {};
    const pendingFetch = new Set<string>();
    const curSym = normalizeSymbol(opts.currentSymbol);
    const currentDaily =
      opts.currentInterval === "1d" && opts.currentBars && opts.currentBars.length > 0
        ? opts.currentBars
        : undefined;

    for (const [sym, need] of needed) {
      const cached = dailyBarsCache.get(sym);
      const fresh = cached && now - cached.at < DAILY_BARS_TTL_MS ? cached : undefined;
      let bars: ChartBar[] | undefined;
      if (sym === curSym && currentDaily && currentDaily.length >= need) {
        bars = currentDaily;
      } else if (fresh && fresh.bars.length >= need) {
        bars = fresh.bars;
      } else if (sym === curSym && currentDaily) {
        bars = currentDaily;
      } else if (fresh) {
        bars = fresh.bars;
      }
      if (bars && bars.length > 0) barsBySymbol[sym] = bars;
      const asked = ensureDailyBars(sym, now, need, () => evaluateRef.current(Date.now()));
      if (asked) pendingFetch.add(sym);
    }

    // Caché fresca para cualquier otro símbolo (respaldo de volumen/52 semanas).
    for (const [sym, entry] of dailyBarsCache) {
      if (!barsBySymbol[sym] && now - entry.at < DAILY_BARS_TTL_MS && entry.bars.length > 0) {
        barsBySymbol[sym] = entry.bars;
      }
    }
    if (currentDaily && !barsBySymbol[curSym]) barsBySymbol[curSym] = currentDaily;

    const result = evaluateAlertRules({
      rules,
      quotes: opts.quotes,
      previousPrices: prevPrices,
      barsBySymbol,
      drawingsByChart: opts.drawingsByChart,
      now,
    });

    if (result.fired.length > 0) {
      rulesRef.current = result.rules;
      opts.onRulesChange(result.rules);
      for (const fired of result.fired) {
        const channels = effectiveChannels(fired.rule.channels, opts.channels);
        const entry: AlertLogEntry = {
          id: uid("log"),
          ruleId: fired.rule.id,
          symbol: fired.rule.symbol,
          title: fired.title,
          detail: fired.detail,
          price: fired.price,
          at: now,
          channels,
        };
        opts.onLogAppend(entry);
        deliverFiredAlert(fired, channels, opts.channels, opts.pushToast);
      }
    }

    // Avanza los precios previos DESPUÉS de evaluar. Si un símbolo está
    // esperando velas diarias para sus alertas de indicador, se conserva su
    // precio previo hasta que lleguen (así no se pierde el cruce de ese tick).
    const nextPrev: Record<string, number> = { ...prevPrices };
    for (const [key, quote] of Object.entries(opts.quotes ?? {})) {
      if (!quote || !isFiniteNumber(quote.price)) continue;
      const sym = normalizeSymbol(key);
      const need = needed.get(sym);
      const hasBars = (barsBySymbol[sym]?.length ?? 0) > 0;
      if (need && !hasBars && pendingFetch.has(sym)) continue;
      nextPrev[sym] = quote.price;
    }
    previousPricesRef.current = nextPrev;
  }, []);

  // Mantiene las referencias al día después de cada render (antes de los
  // efectos de evaluación, que se declaran más abajo).
  React.useEffect(() => {
    optsRef.current = options;
    evaluateRef.current = evaluate;
    if (propsRulesRef.current !== options.rules) {
      propsRulesRef.current = options.rules;
      rulesRef.current = options.rules;
    }
  });

  // Evaluar cuando cambian las cotizaciones o las reglas (altas, ediciones,
  // activaciones). La firma evita reevaluar por cambios de identidad sin datos.
  const quotesSig = quoteSignature(options.quotes);
  const rulesSig = rulesSignature(options.rules);
  React.useEffect(() => {
    evaluate(Date.now());
  }, [quotesSig, rulesSig, evaluate]);

  // Pedir velas diarias cuando cambian las reglas o el gráfico actual (aunque
  // las cotizaciones estén congeladas). La evaluación llega al resolver.
  const currentBarsSig =
    options.currentBars && options.currentBars.length > 0
      ? `${options.currentSymbol}|${options.currentInterval}|${options.currentBars.length}|${String(
          options.currentBars[options.currentBars.length - 1]?.raw ?? "",
        )}`
      : `${options.currentSymbol}|${options.currentInterval}|0`;
  React.useEffect(() => {
    const opts = optsRef.current;
    const now = Date.now();
    const needed = neededIndicatorBars(rulesRef.current);
    const curSym = normalizeSymbol(opts.currentSymbol);
    const currentDaily =
      opts.currentInterval === "1d" && opts.currentBars && opts.currentBars.length > 0
        ? opts.currentBars
        : undefined;
    for (const [sym, need] of needed) {
      if (sym === curSym && currentDaily && currentDaily.length >= need) continue;
      const cached = dailyBarsCache.get(sym);
      if (
        cached &&
        now - cached.at < DAILY_BARS_TTL_MS &&
        (cached.range === desiredRangeFor(need) || cached.bars.length >= need)
      ) {
        continue;
      }
      ensureDailyBars(sym, now, need, () => evaluateRef.current(Date.now()));
    }
  }, [rulesSig, currentBarsSig, evaluate]);

  // Recordatorios de fecha: comprobación periódica aunque no haya cotizaciones.
  const hasReminders = Array.isArray(options.rules)
    ? options.rules.some(
        (rule) => rule && rule.enabled && rule.condition?.type === "date_reminder",
      )
    : false;
  React.useEffect(() => {
    if (!hasReminders) return;
    if (typeof window === "undefined") return;
    const timer = window.setInterval(() => {
      evaluateRef.current(Date.now());
    }, REMINDER_TICK_MS);
    return () => window.clearInterval(timer);
  }, [hasReminders]);
}
