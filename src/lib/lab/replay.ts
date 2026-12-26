/**
 * Lógica pura del reproductor y de la telemetría del Laboratorio.
 *
 * Sin React, sin DOM, sin imports con alias `@/` y sin acceso a red o
 * almacenamiento: se puede probar directamente en Node con `tsx`.
 *
 * Convenciones del contrato UI ↔ motor:
 * - `cursor` es el número de velas visibles del tramo en muestra (1..isBars).
 * - La vela «actual» es `cursor - 1` (índice absoluto sobre el dataset).
 * - `run.equity[i]` y `run.drawdownPct[i]` corresponden a la vela
 *   `tradeFromBar + i`.
 */
import type {
  LabAllowedSide,
  LabBars,
  LabEvent,
  LabExecution,
  LabForexSpec,
  LabRun,
  LabTrade,
} from "./engine/types.ts";

/* ---------------------- Textos de ejecución ---------------------- */

export function formatSideRule(side: LabAllowedSide): string {
  if (side === "long") return "Solo largo";
  if (side === "short") return "Solo corto";
  return "Largo y corto";
}

export function formatStopRule(
  stop: { mode: string; value: number },
  pipSize?: number,
): string {
  const amount = formatLabCompact(stop.value);
  if (stop.mode === "atr") return `${amount} × ATR(14) anclado a la entrada`;
  if (stop.mode === "price") {
    if (pipSize && pipSize > 0) {
      const pips = stop.value / pipSize;
      const pipText = formatLabNumber(pips, Math.abs(pips - Math.round(pips)) < 1e-6 ? 0 : 1);
      return `${pipText} pips (${formatLabCompact(stop.value, 4)}) desde la entrada`;
    }
    return `${amount} desde la entrada`;
  }
  return `${amount} % desde la entrada`;
}

export function formatLeverage(leverage?: number | null): string {
  if (leverage == null || !Number.isFinite(leverage) || leverage <= 0) return "Sin apalancamiento";
  return `1:${formatLabInteger(leverage)}`;
}

/** Resumen de capital, apalancamiento y contrato para la ficha y el editor. */
export function formatAccountSummary(execution: {
  initialCapital: number;
  leverage?: number;
  forex?: LabForexSpec;
  sizing?: LabExecution["sizing"];
}): string {
  const capital = `Capital ${formatLabMoney(execution.initialCapital)}`;
  if (!execution.forex) {
    const sizing = execution.sizing;
    if (sizing?.type === "margin") {
      const margin = (execution.initialCapital * sizing.capitalPct) / 100;
      const notional = margin * sizing.leverage;
      return `${capital} · margen ${formatLabCompact(sizing.capitalPct)} % × ${formatLabCompact(sizing.leverage)} = ${formatLabMoney(notional)} de posición (${formatLabMoney(margin)} de garantía)`;
    }
    return `${capital} · spot sin apalancamiento`;
  }
  const fx = execution.forex;
  return `${capital} · apalancamiento ${formatLeverage(execution.leverage)} · lote mínimo ${formatLabNumber(fx.minLot, fx.lotStep < 0.01 ? 3 : 2)} · margen máx. ${formatLabNumber(fx.maxMarginPercent, 0)} %`;
}

export function formatLotSize(
  qty: number,
  forex: Pick<LabForexSpec, "contractSize" | "lotStep">,
): string {
  const lots = qty / forex.contractSize;
  const digits = forex.lotStep < 0.01 ? 3 : forex.lotStep < 1 ? 2 : 0;
  return `${formatLabNumber(lots, digits)} ${lots === 1 ? "lote" : "lotes"}`;
}

export function formatCostsSummary(execution: {
  commissionBps: number;
  halfSpreadBps: number;
  slippageBps: number;
  pipSize?: number;
  halfSpreadPips?: number;
  slippagePips?: number;
}): string {
  if (execution.pipSize !== undefined) {
    const halfSpread = execution.halfSpreadPips ?? 0;
    const slippage = execution.slippagePips ?? 0;
    const parts: string[] = [];
    parts.push(
      halfSpread > 0
        ? `spread ${formatLabNumber(halfSpread, 2)} ${halfSpread === 1 ? "pip" : "pips"}/lado (${formatLabNumber(halfSpread * 2, 2)} ida y vuelta)`
        : "spread 0 pips",
    );
    parts.push(`desliz. ${formatLabNumber(slippage, 2)} pips`);
    if (execution.commissionBps > 0) {
      parts.push(`comisión ${formatLabNumber(execution.commissionBps, 2)} bps`);
    }
    return parts.join(" · ");
  }
  return `comisión ${formatLabNumber(execution.commissionBps, 2)} bps · spread ${formatLabNumber(execution.halfSpreadBps, 2)} bps/lado · desliz. ${formatLabNumber(execution.slippageBps, 2)} bps`;
}

/* ---------------------- Reparto en muestra / fuera de muestra ---------------------- */

export const LAB_MIN_BARS = 90;
export const LAB_MIN_IS_BARS = 60;
export const LAB_MIN_OOS_BARS = 30;

export interface LabSplit {
  /** Vela absoluta donde empieza el fuera de muestra. */
  split: number;
  isBars: number;
  oosBars: number;
}

/** Split cronológico 70/30: el fuera de muestra son los últimos 30 %. */
export function labSplit(totalBars: number): LabSplit {
  const n = Math.max(0, Math.floor(Number.isFinite(totalBars) ? totalBars : 0));
  const split = Math.floor(n * 0.7);
  return { split, isBars: split, oosBars: n - split };
}

/** Devuelve un error en español si el dataset no permite un experimento válido. */
export function datasetValidationError(totalBars: number): string | null {
  const n = Math.floor(Number.isFinite(totalBars) ? totalBars : 0);
  if (n < LAB_MIN_BARS) {
    return `El dataset tiene ${formatLabInteger(n)} velas; se necesitan al menos ${LAB_MIN_BARS} para dividir en 70/30.`;
  }
  const { split, oosBars } = labSplit(n);
  if (split < LAB_MIN_IS_BARS) {
    return `El tramo en muestra (70 %) tiene ${formatLabInteger(split)} velas; se necesitan al menos ${LAB_MIN_IS_BARS}.`;
  }
  if (oosBars < LAB_MIN_OOS_BARS) {
    return `El tramo fuera de muestra (30 %) tiene ${formatLabInteger(oosBars)} velas; se necesitan al menos ${LAB_MIN_OOS_BARS}.`;
  }
  return null;
}

/* ---------------------- Navegación por velas ---------------------- */

export const LAB_REPLAY_BASE_MS = 600;
export const LAB_REPLAY_SPEEDS = [0.5, 1, 2, 4, 8] as const;
export type LabReplaySpeed = (typeof LAB_REPLAY_SPEEDS)[number];

/** Milisegundos entre velas para una velocidad (1× ≈ 600 ms/vela). */
export function replayIntervalMs(speed: number): number {
  const safe = Number.isFinite(speed) && speed > 0 ? speed : 1;
  return Math.max(20, Math.round(LAB_REPLAY_BASE_MS / safe));
}

/** Limita el cursor al rango [1, isBars]. */
export function clampCursor(cursor: number, isBars: number): number {
  const max = Math.max(1, Math.floor(Number.isFinite(isBars) ? isBars : 1));
  if (!Number.isFinite(cursor)) return 1;
  return Math.min(max, Math.max(1, Math.round(cursor)));
}

/** Eventos del run hasta la vela `bar` (incluida), en el orden del motor. */
export function eventsUpToBar(run: Pick<LabRun, "events">, bar: number): LabEvent[] {
  if (!Number.isFinite(bar)) return [];
  return run.events.filter((event) => event.bar <= bar);
}

/** Eventos ocurridos exactamente en la vela `bar`. */
export function eventsAtBar(run: Pick<LabRun, "events">, bar: number): LabEvent[] {
  return run.events.filter((event) => event.bar === bar);
}

/**
 * Operación abierta al cierre de la vela `bar` (entrada ya ejecutada y salida
 * todavía no ejecutada), o `null` si no hay posición abierta.
 */
export function openTradeAt(run: Pick<LabRun, "trades">, bar: number): LabTrade | null {
  if (!Number.isFinite(bar)) return null;
  for (let i = run.trades.length - 1; i >= 0; i -= 1) {
    const trade = run.trades[i];
    if (trade.entryBar <= bar && trade.exitBar > bar) return trade;
  }
  return null;
}

/** Tipos de evento que justifican parar en «Siguiente operación». */
export const LAB_RELEVANT_EVENT_KINDS: ReadonlyArray<LabEvent["kind"]> = [
  "signal",
  "entry",
  "exit",
  "halt",
];

/**
 * Siguiente vela (índice absoluto) con un evento relevante (señal, entrada,
 * salida o ruina), posterior a `bar` y dentro del tramo jugable [0, isBars-1].
 * Devuelve `null` si no queda ninguna.
 */
export function nextRelevantBar(
  run: Pick<LabRun, "events">,
  bar: number,
  isBars: number,
): number | null {
  const limit = Math.max(0, Math.floor(isBars)) - 1;
  let best: number | null = null;
  for (const event of run.events) {
    if (!LAB_RELEVANT_EVENT_KINDS.includes(event.kind)) continue;
    if (event.bar <= bar || event.bar > limit) continue;
    if (best === null || event.bar < best) best = event.bar;
  }
  return best;
}

/* ---------------------- Telemetría en el cursor ---------------------- */

export interface LabCursorState {
  /** Índice absoluto de la vela actual (`cursor - 1` con tradeFromBar = 0). */
  bar: number;
  /** Capital simulado al cierre de la vela actual. */
  equity: number;
  /** Caída desde el máximo previo, en %. */
  drawdownPct: number;
  /** Cierre de la vela actual. */
  close: number;
  /** Operación abierta al cierre de la vela, si la hay. */
  openTrade: LabTrade | null;
  /** P&L abierta (sin costes de salida) de la posición abierta; null sin posición. */
  openPnl: number | null;
}

/**
 * Estado de la telemetría para un cursor (1..isBars) sobre las velas del
 * dataset. `tradeFromBar` es la primera vela evaluada del run (0 para IS).
 */
export function metricsAtCursor(
  run: Pick<LabRun, "equity" | "drawdownPct" | "trades" | "metrics">,
  bars: Pick<LabBars, "c">,
  cursor: number,
  options: { tradeFromBar?: number; execution?: Pick<LabExecution, "forex"> } = {},
): LabCursorState {
  const fromBar = Math.max(
    0,
    Math.floor(Number.isFinite(options.tradeFromBar) ? (options.tradeFromBar as number) : 0),
  );
  const relative = Math.max(0, Math.round(Number.isFinite(cursor) ? cursor : 1) - 1);
  const bar = fromBar + relative;
  const equityIndex = relative;
  const initialCapital = run.metrics?.initialCapital ?? 100;
  const equityRaw = run.equity[equityIndex];
  const equity = Number.isFinite(equityRaw)
    ? equityRaw
    : run.equity.length > 0
      ? run.equity[Math.min(equityIndex, run.equity.length - 1)]
      : initialCapital;
  const ddRaw = run.drawdownPct[equityIndex];
  const drawdownPct = Number.isFinite(ddRaw) ? ddRaw : 0;
  const closeRaw = bars.c[bar];
  const close = Number.isFinite(closeRaw) ? closeRaw : NaN;
  const openTrade = openTradeAt(run, bar);
  let openPnl: number | null = null;
  if (openTrade && Number.isFinite(close)) {
    const gross =
      openTrade.side === "short"
        ? openTrade.qty * (openTrade.entryPrice - close)
        : openTrade.qty * (close - openTrade.entryPrice);
    // USDJPY cotiza en yenes: el P&L abierto se convierte a dólares al precio actual.
    const forex = options.execution?.forex;
    openPnl = forex ? (close > 0 ? gross / close : NaN) : gross;
  }
  return { bar, equity, drawdownPct, close, openTrade, openPnl };
}

/** Puntos de equity hasta el cursor (incluido), para la mini curva SVG. */
export function equityPointsUpTo(
  run: Pick<LabRun, "equity">,
  cursor: number,
  tradeFromBar = 0,
): number[] {
  const from = Math.max(0, Math.floor(Number.isFinite(tradeFromBar) ? tradeFromBar : 0));
  const safeCursor = Math.round(Number.isFinite(cursor) ? cursor : from + 1);
  const end = Math.max(0, Math.min(run.equity.length, safeCursor - from));
  return run.equity.slice(0, end);
}

/* ---------------------- Formato (es-ES) ---------------------- */

const formatterCache = new Map<string, Intl.NumberFormat>();

function numberFormatter(minDigits: number, maxDigits: number): Intl.NumberFormat {
  const key = `${minDigits}:${maxDigits}`;
  const cached = formatterCache.get(key);
  if (cached) return cached;
  const created = new Intl.NumberFormat("es-ES", {
    minimumFractionDigits: minDigits,
    maximumFractionDigits: maxDigits,
    useGrouping: true,
  });
  formatterCache.set(key, created);
  return created;
}

const DASH = "—";

export function formatLabInteger(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return DASH;
  return numberFormatter(0, 0).format(value);
}

export function formatLabNumber(
  value: number | null | undefined,
  digits = 2,
): string {
  if (value == null || !Number.isFinite(value)) return DASH;
  return numberFormatter(digits, digits).format(value);
}

/** Número con entre 0 y `maxDigits` decimales (para porcentajes de riesgo, etc.). */
export function formatLabCompact(
  value: number | null | undefined,
  maxDigits = 2,
): string {
  if (value == null || !Number.isFinite(value)) return DASH;
  return numberFormatter(0, maxDigits).format(value);
}

export function formatLabPrice(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return DASH;
  const abs = Math.abs(value);
  const digits = abs >= 100 ? 2 : abs >= 1 ? 4 : 6;
  return numberFormatter(digits, digits).format(value);
}

export function formatLabMoney(
  value: number | null | undefined,
  digits = 2,
): string {
  if (value == null || !Number.isFinite(value)) return DASH;
  return `${numberFormatter(digits, digits).format(value)} $`;
}

export function formatLabSignedMoney(
  value: number | null | undefined,
  digits = 2,
): string {
  if (value == null || !Number.isFinite(value)) return DASH;
  const sign = value > 0 ? "+" : "";
  return `${sign}${numberFormatter(digits, digits).format(value)} $`;
}

export function formatLabPercent(
  value: number | null | undefined,
  digits = 2,
): string {
  if (value == null || !Number.isFinite(value)) return DASH;
  return `${numberFormatter(digits, digits).format(value)} %`;
}

export function formatLabSignedPercent(
  value: number | null | undefined,
  digits = 2,
): string {
  if (value == null || !Number.isFinite(value)) return DASH;
  const sign = value > 0 ? "+" : "";
  return `${sign}${numberFormatter(digits, digits).format(value)} %`;
}

export function formatLabQty(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return DASH;
  return numberFormatter(0, 6).format(value);
}

/** Múltiplo de riesgo en R; con signo + en positivos. */
export function formatLabR(value: number | null | undefined, signed = true): string {
  if (value == null || !Number.isFinite(value)) return DASH;
  const sign = signed && value > 0 ? "+" : "";
  return `${sign}${numberFormatter(2, 2).format(value)} R`;
}

/** Fecha y hora UTC compacta en es-ES (p. ej. «12 mar 2025, 15:00 UTC»). */
export function formatLabTime(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds)) return DASH;
  try {
    return `${new Intl.DateTimeFormat("es-ES", {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "UTC",
    }).format(new Date(seconds * 1000))} UTC`;
  } catch {
    return DASH;
  }
}

/** Hora UTC corta (HH:mm) para etiquetas de vela. */
export function formatLabHour(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds)) return DASH;
  try {
    return new Intl.DateTimeFormat("es-ES", {
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "UTC",
    }).format(new Date(seconds * 1000));
  } catch {
    return DASH;
  }
}

/* ---------------------- Textos de la Consola de Decisiones ---------------------- */

export interface LabEventRuleText {
  entry: string;
  exit: string;
  stop: string;
}

export type LabEventTone = "up" | "down" | "warn" | "brand" | "neutral";

export interface LabEventDescription {
  kind: LabEvent["kind"];
  tone: LabEventTone;
  title: string;
  text: string;
  /** Motivo corto para estilos/iconos (p. ej. «safety_stop», «cooldown»). */
  detail: string;
}

function exitReasonTitle(reason: string): string {
  switch (reason) {
    case "liquidation":
      return "Liquidación";
    case "safety_stop":
      return "Stop de seguridad";
    case "signal":
      return "Cierre por señal";
    case "trail":
      return "Trailing stop";
    case "target":
      return "Objetivo";
    case "stop":
      return "Stop de la estrategia";
    case "end":
      return "Cierre al final de los datos";
    default:
      return "Salida";
  }
}

function exitResultText(pnl: number, pnlR: number): string {
  return `Resultado: ${formatLabSignedMoney(pnl)} (${formatLabR(pnlR, true)}).`;
}

/**
 * Convierte un evento del motor en título, tono y frase en español para la
 * Consola de Decisiones, usando las reglas de la plantilla seleccionada.
 */
export function describeLabEvent(
  event: LabEvent,
  rules: LabEventRuleText,
  execution?: { forex?: LabForexSpec },
): LabEventDescription {
  switch (event.kind) {
    case "signal":
      return {
        kind: "signal",
        tone: "brand",
        title: "Señal de entrada",
        text: `Señal de entrada: ${rules.entry}. La orden se llenará en la apertura de la vela siguiente.`,
        detail: "signal",
      };
    case "entry": {
      const sized = event.sizedDown ? " Tamaño reducido por el tope de capital." : "";
      const short = event.side === "short";
      const margin = event.margin;
      if (margin) {
        const notional = event.qty * event.price;
        const guarantee = notional / margin.leverage;
        return {
          kind: "entry",
          tone: short ? "down" : "up",
          title: short ? "Venta en corto simulada" : "Compra simulada",
          text:
            `${short ? "Venta en corto" : "Compra"} simulada: margen ${formatLabMoney(guarantee)} × ${formatLabInteger(margin.leverage)} = ${formatLabMoney(notional)} de posición (${formatLabQty(event.qty)} unidades) a ${formatLabPrice(event.price)}. ` +
            `Stop de seguridad en ${formatLabPrice(event.stop)}; riesgo ${formatLabMoney(event.riskAmount)} (${formatLabCompact(event.riskPct)} % del capital).${sized}`,
          detail: "entry",
        };
      }
      const forex = execution?.forex;
      const qtyText = forex
        ? `${formatLotSize(event.qty, forex)} (${formatLabInteger(event.qty)} USD)`
        : `${formatLabQty(event.qty)} unidades`;
      return {
        kind: "entry",
        tone: short ? "down" : "up",
        title: short ? "Venta en corto simulada" : "Compra simulada",
        text:
          `${short ? "Venta en corto" : "Compra"} simulada: ${qtyText} a ${formatLabPrice(event.price)}. ` +
          `Stop de seguridad en ${formatLabPrice(event.stop)}; riesgo ${formatLabMoney(event.riskAmount)} ` +
          `(objetivo ${formatLabCompact(event.riskPct)} % del capital).${sized}`,
        detail: "entry",
      };
    }
    case "exit": {
      const price = formatLabPrice(event.price);
      const result = exitResultText(event.pnl, event.pnlR);
      let text: string;
      switch (event.reason) {
        case "safety_stop":
          text = `Stop de seguridad ejecutado a ${price} (${rules.stop}). ${result}`;
          break;
        case "liquidation":
          text = `Liquidación forzada a ${price}: la pérdida agotó la garantía de la posición. ${result}`;
          break;
        case "signal":
          text = `Cierre por señal: ${rules.exit}. ${result}`;
          break;
        case "trail":
          text = `Trailing stop ejecutado a ${price}. ${result}`;
          break;
        case "target":
          text = `Objetivo ejecutado a ${price}. ${result}`;
          break;
        case "stop":
          text = `Stop de la estrategia ejecutado a ${price}. ${result}`;
          break;
        case "end":
          text = `Posición cerrada al final de los datos a ${price}. ${result}`;
          break;
        default:
          text = `Salida ejecutada a ${price}. ${result}`;
      }
      return {
        kind: "exit",
        tone: event.pnl > 0 ? "up" : event.pnl < 0 ? "down" : "neutral",
        title: exitReasonTitle(event.reason),
        text,
        detail: event.reason,
      };
    }
    case "blocked": {
      let text: string;
      let title = "Entrada bloqueada";
      switch (event.reason) {
        case "short":
          title = "Orden de venta descartada";
          text = "Orden de venta descartada: esta ejecución solo opera en largo.";
          break;
        case "long":
          title = "Orden de compra descartada";
          text = "Orden de compra descartada: esta ejecución solo opera en corto.";
          break;
        case "cooldown":
          text = "Entrada bloqueada por la pausa tras dos pérdidas consecutivas.";
          break;
        case "atr_warmup":
          text = "Entrada bloqueada: el ATR todavía se está calentando.";
          break;
        default:
          text = "Entrada bloqueada: los indicadores todavía se están calentando.";
          break;
      }
      return {
        kind: "blocked",
        tone: "warn",
        title,
        text,
        detail: event.reason,
      };
    }
    case "cooldown":
      return {
        kind: "cooldown",
        tone: "warn",
        title: "Pausa por racha",
        text: `Pausa de ${formatLabInteger(event.bars)} velas tras dos pérdidas consecutivas.`,
        detail: "cooldown",
      };
    case "halt":
      return {
        kind: "halt",
        tone: "down",
        title: "Simulación detenida",
        text: `Simulación detenida: se alcanzó la caída máxima permitida (${formatLabPercent(event.drawdownPct)}).`,
        detail: "halt",
      };
    case "end":
      return {
        kind: "end",
        tone: "neutral",
        title: "Fin de los datos simulados",
        text: "Fin de los datos simulados.",
        detail: "end",
      };
  }
}

/* ---------------------- Flags y avisos ---------------------- */

export interface LabFlagNotice {
  flag: string;
  text: string;
  tone: "warn" | "down" | "neutral";
}

/** Traduce los `flags` del motor a avisos legibles en español. */
export function describeLabFlags(
  flags: ReadonlyArray<string>,
  tradesSizedDown = 0,
): LabFlagNotice[] {
  const notices: LabFlagNotice[] = [];
  for (const flag of flags) {
    switch (flag) {
      case "sizedDown":
        notices.push({
          flag,
          tone: "warn",
          text:
            tradesSizedDown > 0
              ? `Tamaño reducido por el tope de capital en ${formatLabInteger(tradesSizedDown)} operación(es).`
              : "Alguna operación se redujo por el tope de capital.",
        });
        break;
      case "insufficient_sample":
        notices.push({
          flag,
          tone: "warn",
          text: "Muestra insuficiente: hay pocas operaciones cerradas para extraer conclusiones.",
        });
        break;
      case "short_sample":
        notices.push({
          flag,
          tone: "warn",
          text: "Muestra corta: interpreta el resultado con cautela.",
        });
        break;
      case "position_open_at_end":
        notices.push({
          flag,
          tone: "warn",
          text: "La posición seguía abierta al final de los datos y se cerró al último precio.",
        });
        break;
      case "halted":
        notices.push({
          flag,
          tone: "down",
          text: "La simulación se detuvo al alcanzar la caída máxima permitida.",
        });
        break;
      case "pf_infinite":
        notices.push({
          flag,
          tone: "neutral",
          text: "Profit factor infinito: no hubo operaciones perdedoras en el tramo.",
        });
        break;
      default:
        break;
    }
  }
  return notices;
}
