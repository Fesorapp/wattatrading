/**
 * Núcleo de ejecución del Laboratorio.
 *
 * Compila la estrategia wrun-ts a WebAssembly, recorre las velas con el
 * `StrategyBroker` como mecánica de órdenes y la capa de riesgo del
 * Laboratorio (lado configurable, tamaño por riesgo, stop de seguridad anclado,
 * costes obligatorios en bps y/o pips, ruina y enfriamiento), y devuelve un
 * `LabRun` determinista con eventos, llenados, operaciones, curva de capital y métricas.
 */
import type { ChartBar } from "../../chartTime.ts";
import {
  parseWrunSource,
  type WrunParamDef,
  type WrunStrategyDef,
} from "../../wrun/source.ts";
import {
  StrategyBroker,
  type BrokerProtection,
  type StrategyExitReason,
  type WrunTrade,
} from "../../wrun/strategy.ts";
import { computeMetrics } from "./metrics.ts";
import type {
  LabBars,
  LabEvent,
  LabExecution,
  LabExitReason,
  LabFill,
  LabRun,
  LabRunInput,
  LabTrade,
} from "./types.ts";

export const LAB_LIMITS = {
  defaultRiskPct: 1,
  maxRiskPct: 2,
  defaultRuinPct: 20,
  defaultCapital: 100,
  minCapital: 10,
  maxCapital: 1_000_000,
  defaultLeverage: 100,
  maxLeverage: 500,
  /** Apalancamiento máximo del tamaño por margen en cripto (10 = 10x). */
  maxMarginLeverage: 100,
};

export const LAB_COSTS = {
  commissionBps: 5,
  halfSpreadBps: 1,
  slippageBps: 2,
};

export const LAB_ENGINE_VERSION = "0.4.0";

const EPS = 1e-9;
const ATR_PERIOD = 14;
const COOLDOWN_BARS = 3;

/* ---------------------- Preflight ---------------------- */

function fail(message: string): never {
  throw new Error(message);
}

function validateInput(input: LabRunInput, tradeFromBar: number): void {
  if (!input || typeof input !== "object") fail("Faltan los datos de la simulación.");
  const bars = input.bars;
  if (!bars || !Array.isArray(bars.t)) fail("Faltan las velas de la simulación.");
  const n = bars.t.length;
  if (n === 0) fail("Las velas están vacías: no hay nada que simular.");
  const columns = [bars.o, bars.h, bars.l, bars.c, bars.v];
  if (columns.some((column) => !Array.isArray(column) || column.length !== n)) {
    fail("Las columnas de velas no tienen la misma longitud.");
  }
  for (let i = 0; i < n; i += 1) {
    const t = bars.t[i];
    if (!Number.isFinite(t)) fail(`Tiempo inválido en la vela ${i}.`);
    if (i > 0 && !(t > bars.t[i - 1])) {
      fail(
        `Los tiempos de las velas no son estrictamente crecientes: la vela ${i} no es posterior a la vela ${i - 1}.`,
      );
    }
    const o = bars.o[i];
    const h = bars.h[i];
    const l = bars.l[i];
    const c = bars.c[i];
    const v = bars.v[i];
    if (![o, h, l, c, v].every((value) => Number.isFinite(value))) {
      fail(`OHLCV inválido en la vela ${i}: hay valores no finitos.`);
    }
    if (o <= 0 || h <= 0 || l <= 0 || c <= 0) {
      fail(`OHLC inválido en la vela ${i}: los precios deben ser mayores que cero.`);
    }
    if (h < Math.max(o, c)) {
      fail(`OHLC inválido en la vela ${i}: el máximo (${h}) es menor que la apertura o el cierre.`);
    }
    if (l > Math.min(o, c)) {
      fail(`OHLC inválido en la vela ${i}: el mínimo (${l}) es mayor que la apertura o el cierre.`);
    }
    if (v < 0) fail(`Volumen inválido en la vela ${i}: no puede ser negativo.`);
  }

  if (!Number.isInteger(tradeFromBar) || tradeFromBar < 0 || tradeFromBar > n) {
    fail(`tradeFromBar debe ser un entero entre 0 y ${n} (recibido ${tradeFromBar}).`);
  }

  if (!input.execution) fail("Falta la configuración de ejecución.");
  validateExecution(input.execution);
  if (!input.strategy || typeof input.strategy.source !== "string" || !input.strategy.source.trim()) {
    fail("La fuente de la estrategia está vacía.");
  }
}

/** Valida la configuración de ejecución completa (la usan el motor y las estrategias personalizadas). */
export function validateExecution(ex: LabExecution): void {
  if (!ex || typeof ex !== "object") fail("Falta la configuración de ejecución.");
  if (!Number.isFinite(ex.initialCapital) || ex.initialCapital <= 0) {
    fail("El capital inicial debe ser mayor que cero.");
  }
  const sizing = ex.sizing;
  if (!sizing || (sizing.type !== "risk" && sizing.type !== "margin")) {
    fail('El tamaño de posición debe ser por riesgo (sizing.type = "risk") o por margen (sizing.type = "margin").');
  }
  if (sizing.type === "risk") {
    if (
      !Number.isFinite(sizing.riskPct) ||
      !(sizing.riskPct > 0) ||
      sizing.riskPct > LAB_LIMITS.maxRiskPct
    ) {
      fail(`El riesgo por operación debe estar entre 0 y ${LAB_LIMITS.maxRiskPct} % (sin incluir 0).`);
    }
  } else {
    if (ex.forex !== undefined) {
      fail("El tamaño por margen es para cripto spot; las plantillas forex usan tamaño por riesgo.");
    }
    if (!Number.isFinite(sizing.capitalPct) || !(sizing.capitalPct > 0) || sizing.capitalPct > 100) {
      fail("El margen por operación debe ser mayor que 0 y como máximo el 100 % del capital.");
    }
    if (
      !Number.isInteger(sizing.leverage) ||
      sizing.leverage < 1 ||
      sizing.leverage > LAB_LIMITS.maxMarginLeverage
    ) {
      fail(
        `El apalancamiento debe ser un entero entre 1 y ${LAB_LIMITS.maxMarginLeverage} (p. ej. 10 = 10x).`,
      );
    }
  }
  const costs: Array<[string, number]> = [
    ["comisión", ex.commissionBps],
    ["medio spread", ex.halfSpreadBps],
    ["deslizamiento", ex.slippageBps],
  ];
  for (const [label, value] of costs) {
    if (!Number.isFinite(value) || value < 0) {
      fail(`El coste de ${label} no puede ser negativo ni no finito.`);
    }
  }
  const hasPipFields =
    ex.pipSize !== undefined || ex.halfSpreadPips !== undefined || ex.slippagePips !== undefined;
  let pipCostPips = 0;
  if (hasPipFields) {
    if (!Number.isFinite(ex.pipSize) || !((ex.pipSize ?? 0) > 0)) {
      fail("El tamaño del pip (pipSize) debe ser mayor que cero.");
    }
    const pipCosts: Array<[string, number]> = [
      ["medio spread en pips", ex.halfSpreadPips ?? 0],
      ["deslizamiento en pips", ex.slippagePips ?? 0],
    ];
    for (const [label, value] of pipCosts) {
      if (!Number.isFinite(value) || value < 0) {
        fail(`El coste de ${label} no puede ser negativo ni no finito.`);
      }
    }
    pipCostPips = (ex.halfSpreadPips ?? 0) + (ex.slippagePips ?? 0);
  }
  if (!(ex.commissionBps + ex.halfSpreadBps + ex.slippageBps + pipCostPips > 0)) {
    fail("Los costes deben ser mayores que cero: el Laboratorio no simula ejecución sin fricción.");
  }
  if (ex.forex !== undefined) {
    const fx = ex.forex;
    if (fx.quoteCurrency !== "JPY") {
      fail('Cotización forex no soportada: por ahora solo se admite "JPY" (USDJPY).');
    }
    if (!Number.isFinite(fx.contractSize) || !(fx.contractSize > 0)) {
      fail("El tamaño del contrato forex debe ser mayor que cero.");
    }
    if (!Number.isFinite(fx.minLot) || !(fx.minLot > 0)) {
      fail("El lote mínimo debe ser mayor que cero.");
    }
    if (!Number.isFinite(fx.lotStep) || !(fx.lotStep > 0)) {
      fail("El paso de lote debe ser mayor que cero.");
    }
    if (!Number.isFinite(fx.maxLot) || fx.maxLot < fx.minLot) {
      fail("El lote máximo debe ser mayor o igual que el lote mínimo.");
    }
    if (
      !Number.isFinite(fx.maxMarginPercent) ||
      fx.maxMarginPercent < 0 ||
      fx.maxMarginPercent > 100
    ) {
      fail("El margen máximo por operación debe estar entre 0 y 100 %.");
    }
    if (
      !Number.isFinite(ex.leverage) ||
      (ex.leverage ?? 0) < 1 ||
      (ex.leverage ?? 0) > LAB_LIMITS.maxLeverage
    ) {
      fail(`El apalancamiento debe estar entre 1 y ${LAB_LIMITS.maxLeverage} (p. ej. 100 = 1:100).`);
    }
  } else if (ex.leverage !== undefined && ex.leverage !== 1) {
    fail("El apalancamiento solo se admite en plantillas forex con margen.");
  }
  const stop = ex.safetyStop;
  if (!stop || (stop.mode !== "pct" && stop.mode !== "atr" && stop.mode !== "price")) {
    fail('Stop de seguridad inválido: el modo debe ser "pct", "atr" o "price".');
  }
  if (!Number.isFinite(stop.value)) {
    fail("Stop de seguridad inválido: el valor debe ser un número finito.");
  }
  if (stop.mode === "pct" && !(stop.value > 0 && stop.value < 100)) {
    fail("Stop de seguridad inválido: el porcentaje debe estar entre 0 y 100 (sin incluir los extremos).");
  }
  if (stop.mode === "atr" && !(stop.value > 0)) {
    fail("Stop de seguridad inválido: el múltiplo de ATR debe ser mayor que cero.");
  }
  if (stop.mode === "price" && !(stop.value > 0)) {
    fail("Stop de seguridad inválido: la distancia en precio debe ser mayor que cero.");
  }
  if (
    !Number.isFinite(ex.maxDrawdownPercent) ||
    !(ex.maxDrawdownPercent > 0) ||
    ex.maxDrawdownPercent > 100
  ) {
    fail("La caída máxima debe estar entre 0 y 100 % (sin incluir 0).");
  }
  if (ex.allowedSide !== "long" && ex.allowedSide !== "short" && ex.allowedSide !== "both") {
    fail('El lado permitido debe ser "long", "short" o "both".');
  }
  if (ex.fillTiming !== "next_open") {
    fail("Esta versión del laboratorio solo admite llenado en la apertura siguiente (next_open).");
  }
}

/* ---------------------- ATR de Wilder ---------------------- */

/**
 * ATR de Wilder desde la primera vela (verdadero rango con el cierre previo).
 * Devuelve un valor por vela; `NaN` durante las primeras `period` velas.
 */
export function wilderAtr(bars: LabBars, period = ATR_PERIOD): number[] {
  const n = bars.t.length;
  const out = new Array<number>(n).fill(NaN);
  if (n === 0) return out;
  const p = Math.max(1, Math.floor(period));
  let prevClose = bars.c[0];
  let trSum = 0;
  let atr = NaN;
  for (let i = 0; i < n; i += 1) {
    const high = bars.h[i];
    const low = bars.l[i];
    const tr =
      i === 0
        ? high - low
        : Math.max(high - low, Math.abs(high - prevClose), Math.abs(low - prevClose));
    if (i < p) {
      trSum += tr;
      if (i === p - 1) {
        atr = trSum / p;
        out[i] = atr;
      }
    } else {
      atr = (atr * (p - 1) + tr) / p;
      out[i] = atr;
    }
    prevClose = bars.c[i];
  }
  return out;
}

/* ---------------------- Utilidades del host WASM ---------------------- */

function defaultParams(defs: WrunParamDef[], overrides?: Record<string, number | boolean>): number[] {
  return defs.map((def) => {
    const raw = overrides?.[def.name];
    if (def.kind === "bool") {
      const value = typeof raw === "boolean" ? raw : def.default === true;
      return value ? 1 : 0;
    }
    let value =
      typeof raw === "number" && Number.isFinite(raw)
        ? raw
        : typeof def.default === "number"
          ? def.default
          : 0;
    if (def.min !== undefined) value = Math.max(def.min, value);
    if (def.max !== undefined) value = Math.min(def.max, value);
    return value;
  });
}

function barSeconds(bar: ChartBar): number {
  if (Number.isFinite(bar.raw)) return bar.raw;
  if (typeof bar.time === "number") return bar.time;
  if (typeof bar.time === "string") {
    const [year, month, day] = bar.time.split("-").map(Number);
    return Date.UTC(year, (month ?? 1) - 1, day ?? 1) / 1000;
  }
  const time = bar.time as { year?: number; month?: number; day?: number };
  return Date.UTC(time.year ?? 1970, (time.month ?? 1) - 1, time.day ?? 1) / 1000;
}

function trapMessage(error: unknown): string {
  if (error instanceof Error) {
    if (error.message.includes("unreachable")) return "operación inválida (unreachable)";
    if (error.message.includes("memory access out of bounds")) return "acceso fuera de memoria";
    if (error.message.includes("division by zero")) return "división entre cero";
    return error.message;
  }
  return String(error);
}

/** Traduce los motivos del broker (español) al contrato del Laboratorio. */
export function mapExitReason(reason: StrategyExitReason | string): LabExitReason {
  switch (reason) {
    case "objetivo":
      return "target";
    case "señal":
    case "cierre":
    case "inversión":
      return "signal";
    case "fin":
      return "end";
    case "stop":
      return "stop";
    case "safety_stop":
      return "safety_stop";
    case "liquidación":
      return "liquidation";
    case "trail":
      return "trail";
    default:
      return "signal";
  }
}

function toChartBars(bars: LabBars): ChartBar[] {
  const n = bars.t.length;
  const out = new Array<ChartBar>(n);
  for (let i = 0; i < n; i += 1) {
    const t = bars.t[i];
    out[i] = {
      time: t as unknown as ChartBar["time"],
      raw: t,
      open: bars.o[i],
      high: bars.h[i],
      low: bars.l[i],
      close: bars.c[i],
      volume: bars.v[i],
    };
  }
  return out;
}

function buildStrategyConfig(input: LabRunInput): WrunStrategyDef {
  const ex = input.execution;
  return {
    initialCapital: ex.initialCapital,
    currency: "USD",
    commissionPercent: ex.commissionBps / 100,
    slippageBps: ex.slippageBps,
    qtyType: "percentOfEquity",
    qtyValue: 100,
    pyramiding: 1,
    allowEntryIn: ex.allowedSide,
    maxDrawdownPercent: ex.maxDrawdownPercent,
    processOrdersOnClose: false,
  };
}

/* ---------------------- Huella de la entrada ---------------------- */

function canonicalInput(input: LabRunInput, tradeFromBar: number): string {
  const ex = input.execution;
  const bars = input.bars;
  const rawParams = input.strategy.params ?? {};
  const orderedParams: Record<string, number | boolean> = {};
  for (const key of Object.keys(rawParams).sort()) {
    orderedParams[key] = rawParams[key];
  }
  const strings = (values: number[]): string[] => values.map((value) => String(value));
  const payload = {
    v: 1,
    strategy: {
      id: input.strategy.id,
      version: input.strategy.version,
      source: input.strategy.source,
    },
    params: orderedParams,
    execution: {
      initialCapital: ex.initialCapital,
      commissionBps: ex.commissionBps,
      halfSpreadBps: ex.halfSpreadBps,
      slippageBps: ex.slippageBps,
      sizing:
        ex.sizing.type === "risk"
          ? { type: "risk", riskPct: ex.sizing.riskPct }
          : { type: "margin", capitalPct: ex.sizing.capitalPct, leverage: ex.sizing.leverage },
      safetyStop: { mode: ex.safetyStop.mode, value: ex.safetyStop.value },
      maxDrawdownPercent: ex.maxDrawdownPercent,
      fillTiming: ex.fillTiming,
      allowedSide: ex.allowedSide,
      ...(ex.pipSize !== undefined
        ? {
            pipSize: ex.pipSize,
            halfSpreadPips: ex.halfSpreadPips ?? 0,
            slippagePips: ex.slippagePips ?? 0,
          }
        : {}),
      ...(ex.forex !== undefined
        ? {
            leverage: ex.leverage,
            forex: {
              quoteCurrency: ex.forex.quoteCurrency,
              contractSize: ex.forex.contractSize,
              minLot: ex.forex.minLot,
              lotStep: ex.forex.lotStep,
              maxLot: ex.forex.maxLot,
              maxMarginPercent: ex.forex.maxMarginPercent,
            },
          }
        : {}),
    },
    tradeFromBar,
    bars: {
      n: bars.t.length,
      t: strings(bars.t),
      o: strings(bars.o),
      h: strings(bars.h),
      l: strings(bars.l),
      c: strings(bars.c),
      v: strings(bars.v),
    },
  };
  return JSON.stringify(payload);
}

async function sha256Hex(text: string): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error("No se puede calcular el hash de la entrada: crypto.subtle no está disponible.");
  }
  const digest = await subtle.digest("SHA-256", new TextEncoder().encode(text));
  const bytes = new Uint8Array(digest);
  let hex = "";
  for (const byte of bytes) hex += byte.toString(16).padStart(2, "0");
  return hex;
}

/** Huella sha256 estable de una entrada (mismos datos → mismo hash). */
export async function hashLabInput(input: LabRunInput, tradeFromBar?: number): Promise<string> {
  const tf = tradeFromBar ?? input.tradeFromBar ?? 0;
  return sha256Hex(canonicalInput(input, tf));
}

/* ---------------------- API pública ---------------------- */

/** Valida la entrada y devuelve el `tradeFromBar` efectivo; lanza error en español si algo falla. */
export function validateLabInput(input: LabRunInput): number {
  const tradeFromBar = input?.tradeFromBar === undefined ? 0 : input.tradeFromBar;
  validateInput(input, tradeFromBar);
  return tradeFromBar;
}

/** Parámetros declarados y si el script declara `strategy(...)`. */
export function describeStrategy(source: string): { params: WrunParamDef[]; hasStrategy: boolean } {
  const prepared = parseWrunSource(source);
  return { params: prepared.meta.params, hasStrategy: prepared.hasStrategy };
}

/**
 * Ejecuta la simulación con un módulo WASM ya compilado y sus parámetros.
 * Es el núcleo compartido por `runLab` (hilo principal / Node) y el worker.
 */
export async function executeLab(
  input: LabRunInput,
  tradeFromBar: number,
  module: WebAssembly.Module,
  paramDefs: WrunParamDef[],
  onProgress?: (pct: number) => void,
): Promise<LabRun> {
  const n = input.bars.t.length;
  const ex = input.execution;
  const t = input.bars.t;

  const inputHash = await sha256Hex(canonicalInput(input, tradeFromBar));

  const chartBars = toChartBars(input.bars);
  const atr = ex.safetyStop.mode === "atr" ? wilderAtr(input.bars, ATR_PERIOD) : undefined;
  const margin = ex.sizing.type === "margin" ? ex.sizing : null;
  const protection: BrokerProtection = {
    riskPct: ex.sizing.type === "risk" ? ex.sizing.riskPct : undefined,
    safetyStop: ex.safetyStop,
    atr,
    halfSpreadBps: ex.halfSpreadBps,
    allowedSide: ex.allowedSide,
    pipSize: ex.pipSize,
    halfSpreadPips: ex.halfSpreadPips,
    slippagePips: ex.slippagePips,
    leverage: ex.leverage,
    forex: ex.forex,
    margin: margin ? { capitalPct: margin.capitalPct, leverage: margin.leverage } : undefined,
  };
  const broker = new StrategyBroker(buildStrategyConfig(input), chartBars, protection);

  const paramValues = defaultParams(paramDefs, input.strategy.params);
  const events: LabEvent[] = [];
  const equity: number[] = [];
  const drawdownPct: number[] = [];

  let currentBar: ChartBar | null = null;
  let currentIndex = -1;
  let peakEquity = ex.initialCapital;
  let peakEquityBeforeLast = ex.initialCapital;
  let evaluatedBars = 0;
  let exposureBars = 0;
  let seenFills = 0;
  let seenTrades = 0;
  let consecutiveLosses = 0;
  let cooldownUntilBar = -1;
  let haltedSeen = false;

  const registerClosedTrade = (trade: WrunTrade, reason: LabExitReason, barIndex: number): void => {
    if (reason === "end") return;
    if (trade.pnl > EPS) {
      consecutiveLosses = 0;
      return;
    }
    if (trade.pnl < -EPS) {
      consecutiveLosses += 1;
    } else {
      // Breakeven (|pnl| <= 1e-9): no rompe la racha.
      return;
    }
    if (consecutiveLosses >= 2) {
      consecutiveLosses = 0;
      cooldownUntilBar = barIndex + COOLDOWN_BARS;
      if (barIndex >= tradeFromBar && barIndex < n - 1) {
        events.push({
          kind: "cooldown",
          bar: barIndex,
          time: t[barIndex],
          bars: COOLDOWN_BARS,
        });
      }
    }
  };

  /** Emite los eventos de los llenados/operaciones nuevos tras `beforeBar`. */
  const processBrokerChanges = (barIndex: number): void => {
    const fills = broker.fillsList();
    const allTrades = broker.tradesList();
    const newTrades = allTrades.slice(seenTrades);
    let tradeCursor = 0;

    for (let f = seenFills; f < fills.length; f += 1) {
      const fill = fills[f];
      if (fill.kind === "entry") {
        const info = broker.openPositionInfo();
        let qty = typeof fill.qty === "number" && Number.isFinite(fill.qty) ? fill.qty : NaN;
        let stop = NaN;
        let riskAmount = NaN;
        let sizedDown = false;
        let fee = typeof fill.fee === "number" && Number.isFinite(fill.fee) ? fill.fee : 0;
        if (info && info.entryIndex === fill.index && info.avgPrice === fill.price) {
          if (!Number.isFinite(qty)) qty = info.qty;
          stop = info.safetyStop;
          riskAmount = info.riskAmount;
          sizedDown = info.sizedDown;
          fee = info.entryFee;
        } else {
          // La posición se abrió y cerró en la misma vela: los datos salen del
          // trade recién creado.
          const match = newTrades.find(
            (trade) =>
              trade.index === fill.index &&
              trade.entryPrice === fill.price &&
              (!Number.isFinite(qty) || Math.abs(trade.qty - qty) <= 1e-9),
          );
          if (match) {
            if (!Number.isFinite(qty)) qty = match.qty;
            stop = match.stopPrice ?? NaN;
            riskAmount = match.riskAmount ?? NaN;
            sizedDown = match.sizedDown ?? false;
          }
        }
        if (barIndex >= tradeFromBar) {
          let riskPctValue: number;
          if (margin) {
            const refEquity = equity.length > 0 ? equity[equity.length - 1] : ex.initialCapital;
            riskPctValue =
              refEquity > 0 && Number.isFinite(riskAmount) ? (riskAmount / refEquity) * 100 : 0;
          } else {
            riskPctValue = ex.sizing.type === "risk" ? ex.sizing.riskPct : 0;
          }
          events.push({
            kind: "entry",
            bar: barIndex,
            time: fill.time,
            side: fill.side === "sell" ? "short" : "long",
            qty: Number.isFinite(qty) ? Math.abs(qty) : 0,
            price: fill.price,
            stop: Number.isFinite(stop) ? stop : 0,
            riskAmount: Number.isFinite(riskAmount) ? riskAmount : 0,
            riskPct: riskPctValue,
            ...(margin ? { margin: { capitalPct: margin.capitalPct, leverage: margin.leverage } } : {}),
            fee,
            sizedDown,
          });
        }
      } else {
        const trade = newTrades[tradeCursor];
        if (!trade) continue;
        tradeCursor += 1;
        const reason = mapExitReason(trade.exitReason);
        if (barIndex >= tradeFromBar) {
          events.push({
            kind: "exit",
            bar: barIndex,
            time: fill.time,
            side: trade.side,
            qty: trade.qty,
            price: trade.exitPrice,
            reason,
            fee: trade.fees,
            pnl: trade.pnl,
            pnlR: trade.pnlR ?? 0,
            durationBars: trade.exitIndex - trade.index,
          });
        }
        registerClosedTrade(trade, reason, barIndex);
      }
    }

    seenFills = fills.length;
    seenTrades = allTrades.length;
  };

  const readBar = (field: number): number => {
    const bar = currentBar;
    if (!bar) return NaN;
    switch (field) {
      case 0:
        return bar.open;
      case 1:
        return bar.high;
      case 2:
        return bar.low;
      case 3:
        return bar.close;
      case 4:
        return bar.volume;
      case 5:
        return barSeconds(bar);
      case 6:
        return currentIndex;
      case 7:
        return currentIndex === n - 1 ? 1 : 0;
      case 8:
        return n;
      case 9:
        return currentIndex < n - 1 ? 1 : 0;
      default:
        return NaN;
    }
  };

  const handleCommand = (
    op: number,
    a: number,
    b: number,
    c: number,
    d: number,
    e: number,
    f: number,
    g: number,
    h: number,
  ): void => {
    if (currentIndex < tradeFromBar) return; // calentamiento: se ignora toda orden
    if (op === 1) {
      const isLong = a >= 0;
      const side = isLong ? "long" : "short";
      if (isLong && ex.allowedSide === "short") {
        events.push({ kind: "blocked", bar: currentIndex, time: t[currentIndex], reason: "long" });
        return;
      }
      if (!isLong && ex.allowedSide === "long") {
        events.push({ kind: "blocked", bar: currentIndex, time: t[currentIndex], reason: "short" });
        return;
      }
      if (currentIndex <= cooldownUntilBar) {
        events.push({
          kind: "blocked",
          bar: currentIndex,
          time: t[currentIndex],
          reason: "cooldown",
        });
        return;
      }
      if (ex.safetyStop.mode === "atr" && atr !== undefined && !Number.isFinite(atr[currentIndex])) {
        events.push({
          kind: "blocked",
          bar: currentIndex,
          time: t[currentIndex],
          reason: "atr_warmup",
        });
        return;
      }
      events.push({
        kind: "signal",
        bar: currentIndex,
        time: t[currentIndex],
        side,
        price: input.bars.c[currentIndex],
      });
    }
    broker.command(op, a, b, c, d, e, f, g, h);
  };

  const imports: WebAssembly.Imports = {
    env: {
      abort: () => {
        throw new Error("el script llamó a abort()");
      },
      __wata_param: (index: number): number => paramValues[index] ?? NaN,
      __wata_out: (): void => {},
      __wata_bar: readBar,
      __wata_cmd: handleCommand,
      __wata_pos: (field: number): number => broker.position(field),
    },
  };

  let exports: WebAssembly.Exports;
  try {
    exports = new WebAssembly.Instance(module, imports).exports;
  } catch (error) {
    throw new Error(`No se pudo iniciar el script: ${trapMessage(error)}`);
  }
  const onStart = exports.__wata_onStart as (() => void) | undefined;
  const onBar = exports.__wata_onBar as (() => void) | undefined;
  if (typeof onBar !== "function") {
    throw new Error("El script compilado no exporta onBar().");
  }

  try {
    onStart?.();
  } catch (error) {
    throw new Error(`Error en onStart(): ${trapMessage(error)}`);
  }

  for (let i = 0; i < n; i += 1) {
    const bar = chartBars[i];
    currentIndex = i;
    currentBar = bar;
    broker.setMarket(i, bar);
    broker.beforeBar(i, bar);
    processBrokerChanges(i);

    try {
      onBar();
    } catch (error) {
      throw new Error(`Error en onBar() en la vela ${i + 1}: ${trapMessage(error)}`);
    }

    broker.afterBar(bar);
    if (i >= tradeFromBar) {
      const eq = broker.currentEquity();
      equity.push(eq);
      peakEquityBeforeLast = peakEquity;
      if (eq > peakEquity) peakEquity = eq;
      const dd = peakEquity > 0 ? Math.max(0, ((peakEquity - eq) / peakEquity) * 100) : 0;
      drawdownPct.push(dd);
      evaluatedBars += 1;
      if (broker.hasPosition()) exposureBars += 1;
    }
    if (broker.isHalted() && !haltedSeen) {
      haltedSeen = true;
      if (i >= tradeFromBar) {
        events.push({
          kind: "halt",
          bar: i,
          time: t[i],
          reason: "ruina",
          drawdownPct: drawdownPct[drawdownPct.length - 1] ?? 0,
        });
      }
    }

    if (onProgress && (i % 256 === 0 || i === n - 1)) {
      onProgress(Math.round(((i + 1) / n) * 100));
    }
  }

  const hadPosition = broker.hasPosition();
  if (hadPosition) {
    broker.closePositionAtMarket("fin");
    processBrokerChanges(n - 1);
    if (equity.length > 0) {
      const eq = broker.currentEquity();
      equity[equity.length - 1] = eq;
      peakEquity = Math.max(peakEquityBeforeLast, eq);
      const dd = peakEquity > 0 ? Math.max(0, ((peakEquity - eq) / peakEquity) * 100) : 0;
      drawdownPct[drawdownPct.length - 1] = dd;
    }
  }
  events.push({
    kind: "end",
    bar: n - 1,
    time: t[n - 1],
    openPosition: hadPosition,
  });

  const finished = broker.finish();

  const trades: LabTrade[] = finished.trades.map((trade) => ({
    entryBar: trade.index,
    exitBar: trade.exitIndex,
    entryTime: trade.entryTime,
    exitTime: trade.exitTime,
    side: trade.side,
    qty: trade.qty,
    entryPrice: trade.entryPrice,
    exitPrice: trade.exitPrice,
    stopPrice: trade.stopPrice ?? 0,
    riskAmount: trade.riskAmount ?? 0,
    pnl: trade.pnl,
    pnlR: trade.pnlR ?? 0,
    fees: trade.fees,
    exitReason: mapExitReason(trade.exitReason),
    sizedDown: trade.sizedDown ?? false,
  }));

  const fills: LabFill[] = finished.fills.map((fill) => ({
    bar: fill.index,
    time: fill.time,
    price: fill.price,
    side: fill.side,
    kind: fill.kind,
    reason: mapExitReason(fill.reason),
  }));

  const halted = broker.isHalted();
  const { metrics, flags, warnings } = computeMetrics({
    bars: { t: input.bars.t, o: input.bars.o, c: input.bars.c },
    tradeFromBar,
    initialCapital: ex.initialCapital,
    commissionBps: ex.commissionBps,
    halfSpreadBps: ex.halfSpreadBps,
    slippageBps: ex.slippageBps,
    pipSize: ex.pipSize,
    halfSpreadPips: ex.halfSpreadPips,
    slippagePips: ex.slippagePips,
    equity,
    drawdownPct,
    trades,
    exposureBars,
    evaluatedBars,
    feesPaid: broker.feesPaidTotal(),
    spreadCost: broker.spreadCostTotal(),
    slippageCost: broker.slippageCostTotal(),
    halted,
    positionOpenAtEnd: hadPosition,
  });

  return {
    schemaVersion: 1,
    engineVersion: LAB_ENGINE_VERSION,
    inputHash,
    flags,
    warnings,
    events,
    fills,
    trades,
    equity,
    drawdownPct,
    metrics,
  };
}

/**
 * Ejecuta la simulación a partir de un WASM ya compilado (lo usa el worker,
 * que no arrastra el compilador de AssemblyScript).
 */
export async function runLabFromWasm(
  input: LabRunInput,
  wasmBytes: Uint8Array<ArrayBuffer>,
  onProgress?: (pct: number) => void,
): Promise<LabRun> {
  const tradeFromBar = validateLabInput(input);
  const prepared = parseWrunSource(input.strategy.source);
  let module: WebAssembly.Module;
  try {
    module = await WebAssembly.compile(wasmBytes);
  } catch (error) {
    throw new Error(`El WebAssembly generado no es válido: ${trapMessage(error)}`);
  }
  return executeLab(input, tradeFromBar, module, prepared.meta.params, onProgress);
}
