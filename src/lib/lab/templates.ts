/**
 * Plantillas de estrategia del Laboratorio.
 *
 * Cada plantilla es la fuente de verdad de una estrategia semilla: su código
 * wrun-ts (sin `strategy(...)`: la ejecución la impone el motor con
 * `LabExecution`), su perfil de ejecución por defecto, sus parámetros editables
 * y las frases en español que muestra la Consola de Decisiones.
 *
 * El texto de `source` es exactamente el de `lab/strategies/<id>/strategy.wrun.ts`.
 */
import type { LabAllowedSide, LabForexSpec, LabSafetyStopMode } from "./engine/types.ts";

export interface LabTemplateParam {
  name: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
}

export interface LabTemplateExecution {
  /** Capital inicial por defecto de la plantilla (p. ej. estrategias locales guardadas). */
  initialCapital?: number;
  riskPct: number;
  /** Tamaño por margen cripto (% del capital × apalancamiento); si existe, sustituye al riesgo. */
  marginSizing?: { capitalPct: number; leverage: number };
  safetyStop: { mode: LabSafetyStopMode; value: number };
  maxDrawdownPercent: number;
  allowedSide: LabAllowedSide;
  commissionBps: number;
  halfSpreadBps: number;
  slippageBps: number;
  /** Forex: tamaño del pip en moneda cotizada y costes equivalentes en pips. */
  pipSize?: number;
  halfSpreadPips?: number;
  slippagePips?: number;
  /** Forex con margen: apalancamiento por defecto y contrato (lotes, margen). */
  leverage?: number;
  forex?: LabForexSpec;
}

export interface LabTemplateDatasetRule {
  kind: "forex";
  symbol: string;
  interval: string;
}

export interface LabTemplate {
  id: string;
  name: string;
  version: string;
  description: string;
  family: "cruce-emas" | "reversion" | "ruptura" | "tokio-fix" | "personalizada";
  hypothesisId: string;
  source: string;
  execution: LabTemplateExecution;
  /** Si existe, la plantilla solo se ejecuta con ese tipo de dataset. */
  requiresDataset?: LabTemplateDatasetRule;
  params: LabTemplateParam[];
  rules: { entry: string; exit: string; stop: string };
}

const CRYPTO_COSTS = {
  commissionBps: 5,
  halfSpreadBps: 1,
  slippageBps: 2,
};

const CRUCE_EMAS_2ATR_SOURCE = `//@lang=wrun-ts
// Cruce de EMAs solo largo: entra cuando la EMA rápida cruza al alza la
// lenta y sale cuando la cruza a la baja. El stop de seguridad (2 × ATR)
// lo aplica el motor del Laboratorio.
param.int("rapida", 20, { min: 2, max: 200, description: "Periodo de la EMA rápida" });
param.int("lenta", 50, { min: 3, max: 400, description: "Periodo de la EMA lenta" });
output("rapida", line, overlay, { color: "#22D3EE", width: 2, description: "EMA rápida" });
output("lenta", line, overlay, { color: "#F472B6", width: 2, description: "EMA lenta" });

let emaRapida = new Ema(20);
let emaLenta = new Ema(50);
let cruce = new Cross();

function onStart(): void {
  emaRapida = new Ema(i32(p_rapida()));
  emaLenta = new Ema(i32(p_lenta()));
  cruce = new Cross();
}

function onBar(): void {
  const cierre = bar.close();
  const rapida = emaRapida.update(cierre);
  const lenta = emaLenta.update(cierre);
  if (isNaN(rapida) || isNaN(lenta)) return;
  out_rapida(rapida);
  out_lenta(lenta);
  const cruceValor = cruce.update(rapida, lenta);
  if (cruceValor == 1 && strategy.positionSize() <= 0) strategy.long("Cruce").send();
  if (cruceValor == -1 && strategy.positionSize() > 0) strategy.closeAll();
}
`;

const RSI_REVERSION_SOURCE = `//@lang=wrun-ts
// Reversión RSI solo largo: entra cuando el RSI cruza al alza la sobreventa,
// sale al cruzar al alza la salida o al cumplir el máximo de velas en posición.
param.int("periodo", 14, { min: 2, max: 100, description: "Periodo del RSI" });
param("sobreventa", 30, { min: 5, max: 45, description: "Nivel de sobreventa" });
param("salida", 55, { min: 50, max: 95, description: "Nivel de salida" });
param.int("maxVelas", 20, { min: 2, max: 200, description: "Máximo de velas en posición" });
output("rsi", line, lower, { color: "#F472B6", description: "RSI" });

let rsi = new Rsi(14);
let senalEntrada = new Cross();
let senalSalida = new Cross();
let velasEnPosicion: i32 = 0;

function onStart(): void {
  rsi = new Rsi(i32(p_periodo()));
  senalEntrada = new Cross();
  senalSalida = new Cross();
  velasEnPosicion = 0;
}

function onBar(): void {
  const valor = rsi.update(bar.close());
  if (isNaN(valor)) return;
  out_rsi(valor);
  const entra = senalEntrada.update(valor, p_sobreventa());
  const sale = senalSalida.update(valor, p_salida());
  const tamano = strategy.positionSize();
  if (tamano > 0) {
    velasEnPosicion += 1;
    if (sale == 1 || velasEnPosicion >= i32(p_maxVelas())) {
      strategy.closeAll();
      velasEnPosicion = 0;
    }
  } else {
    velasEnPosicion = 0;
    if (entra == 1) strategy.long("Reversion").send();
  }
}
`;

const DONCHIAN_RUPTURA_SOURCE = `//@lang=wrun-ts
// Ruptura Donchian solo largo: entra cuando el cierre supera el máximo previo
// del canal, sale cuando el cierre pierde el mínimo previo de salida y
// reenvía un trailing por ATR mientras hay posición.
param.int("canal", 20, { min: 5, max: 200, description: "Velas del canal de entrada" });
param.int("salida", 10, { min: 2, max: 100, description: "Velas del canal de salida" });
param.int("atrPeriodo", 14, { min: 2, max: 100, description: "Periodo del ATR" });
param("factor", 2.0, { min: 0.5, max: 10.0, description: "Multiplicador del ATR para el trailing" });
output("maximo", line, overlay, { color: "#22C55E", description: "Máximo del canal" });
output("minimo", line, overlay, { color: "#EF4444", description: "Mínimo del canal" });

let maximoCanal = new Highest(20);
let minimoCanal = new Lowest(20);
let minimoSalida = new Lowest(10);
let atr = new Atr(14);
let maximoPrevio = NaN;
let minimoSalidaPrevio = NaN;

function onStart(): void {
  maximoCanal = new Highest(i32(p_canal()));
  minimoCanal = new Lowest(i32(p_canal()));
  minimoSalida = new Lowest(i32(p_salida()));
  atr = new Atr(i32(p_atrPeriodo()));
  maximoPrevio = NaN;
  minimoSalidaPrevio = NaN;
}

function onBar(): void {
  const alto = bar.high();
  const bajo = bar.low();
  const cierre = bar.close();
  const maximo = maximoCanal.update(alto);
  const minimo = minimoCanal.update(bajo);
  const salida = minimoSalida.update(bajo);
  const rango = atr.update(alto, bajo, cierre);
  if (!isNaN(maximo)) out_maximo(maximo);
  if (!isNaN(minimo)) out_minimo(minimo);
  if (
    isNaN(maximo) ||
    isNaN(minimo) ||
    isNaN(salida) ||
    isNaN(rango) ||
    isNaN(maximoPrevio) ||
    isNaN(minimoSalidaPrevio)
  ) {
    maximoPrevio = maximo;
    minimoSalidaPrevio = salida;
    return;
  }
  const tamano = strategy.positionSize();
  if (tamano <= 0) {
    if (cierre > maximoPrevio) strategy.long("Ruptura").send();
  } else {
    if (cierre < minimoSalidaPrevio) strategy.closeAll();
    strategy.exit("Trailing").from("Ruptura").trail(p_factor() * rango, 0.0).send();
  }
  maximoPrevio = maximo;
  minimoSalidaPrevio = salida;
}
`;

function tokyoFixSource(soloGotobi: boolean): string {
  return `//@lang=wrun-ts
// @ts-nocheck
// Tokyo Fix USDJPY (${soloGotobi ? "Gotobi" : "Control"}): corto en USDJPY tras el
// fixing de Tokio según el calendario de la variante. Cierre programado a las
// 02:00 UTC; el stop de seguridad en pips lo aplica el motor del Laboratorio.
// Reglas publicadas por EA ForexLab (open-source-forex-ea); implementación propia.
// Pensada para velas de 5 minutos en UTC.

output("senal", line, overlay, { color: "#0EA5E9", description: "Cierre de la vela 00:50 UTC" });
const SOLO_GOTOBI = ${soloGotobi ? "true" : "false"};

let gDia: number = 1.0;
let gMes: number = 1.0;
let gUltimoDia: number = 31.0;
let gDiaSemana: number = 4.0;
let ultimaFechaOperada: number = -1.0;

function cargaFecha(segundos: number): void {
  const dias = Math.floor(segundos / 86400.0);
  gDiaSemana = dias - Math.floor(dias / 7.0) * 7.0 + 4.0;
  if (gDiaSemana >= 7.0) gDiaSemana -= 7.0;
  const z = dias + 719468.0;
  const era = Math.floor(z / 146097.0);
  const doe = z - era * 146097.0;
  const yoe = Math.floor(
    (doe - Math.floor(doe / 1460.0) + Math.floor(doe / 36524.0) - Math.floor(doe / 146096.0)) /
      365.0,
  );
  let anio = yoe + era * 400.0;
  const doy = doe - (365.0 * yoe + Math.floor(yoe / 4.0) - Math.floor(yoe / 100.0));
  const mp = Math.floor((5.0 * doy + 2.0) / 153.0);
  const dia = doy - Math.floor((153.0 * mp + 2.0) / 5.0) + 1.0;
  const mes = mp < 10.0 ? mp + 3.0 : mp - 9.0;
  if (mes <= 2.0) anio += 1.0;
  gDia = dia;
  gMes = mes;
  let ultimo = 31.0;
  if (mes == 4.0 || mes == 6.0 || mes == 9.0 || mes == 11.0) {
    ultimo = 30.0;
  } else if (mes == 2.0) {
    const div4 = Math.floor(anio / 4.0) * 4.0 == anio;
    const div100 = Math.floor(anio / 100.0) * 100.0 == anio;
    const div400 = Math.floor(anio / 400.0) * 400.0 == anio;
    const bisiesto = (div4 && !div100) || div400;
    ultimo = bisiesto ? 29.0 : 28.0;
  }
  gUltimoDia = ultimo;
}

function esDiaGotobi(): boolean {
  return (
    gDia == 5.0 ||
    gDia == 10.0 ||
    gDia == 15.0 ||
    gDia == 20.0 ||
    gDia == 25.0 ||
    gDia == 30.0 ||
    gDia == gUltimoDia
  );
}

function onStart(): void {
  ultimaFechaOperada = -1.0;
}

function onBar(): void {
  const t = bar.time();
  const diaEntero = Math.floor(t / 86400.0);
  const segundosDia = t - diaEntero * 86400.0;
  // Cierre de la vela 01:55 UTC (o la primera disponible si falta esa vela o cambia de día):
  // la salida se llena en la apertura de la vela siguiente (02:00 UTC en flujo continuo).
  if (strategy.positionSize() != 0.0 && (segundosDia >= 6900.0 || diaEntero > ultimaFechaOperada)) {
    strategy.closeAll();
  }
  // Cierre de la vela 00:50 UTC: la orden entra en la apertura de 00:55 UTC.
  if (segundosDia == 3000.0) {
    out_senal(bar.close());
    cargaFecha(t);
    const finDeSemana = gDiaSemana == 0.0 || gDiaSemana == 6.0;
    const gotobi = esDiaGotobi();
    const tocaOperar = SOLO_GOTOBI ? gotobi : !gotobi;
    if (
      !finDeSemana &&
      tocaOperar &&
      strategy.positionSize() == 0.0 &&
      diaEntero != ultimaFechaOperada
    ) {
      strategy.short("TokioFix").send();
      ultimaFechaOperada = diaEntero;
    }
    return;
  }
}
`;
}

const TOKYO_FIX_GOTOBI_SOURCE = tokyoFixSource(true);
const TOKYO_FIX_CONTROL_SOURCE = tokyoFixSource(false);

function createTokyoFixExecution(): LabTemplateExecution {
  return {
    // Perfil micro operable con 100 $: con 0,5 % el lote pedido (~0,005) no llega
    // al mínimo de 0,01 y se saltaría el día; 1,5 % lo alcanza en todo el rango
    // histórico de USDJPY (máximo 2 %).
    riskPct: 1.5,
    safetyStop: { mode: "price", value: 0.15 },
    maxDrawdownPercent: 20,
    allowedSide: "short",
    commissionBps: 0,
    halfSpreadBps: 0,
    slippageBps: 0,
    pipSize: 0.01,
    halfSpreadPips: 1,
    slippagePips: 0,
    leverage: 100,
    forex: {
      quoteCurrency: "JPY",
      contractSize: 100_000,
      minLot: 0.01,
      lotStep: 0.01,
      maxLot: 1.0,
      maxMarginPercent: 30,
    },
  };
}

export const LAB_TEMPLATES: LabTemplate[] = [
  {
    id: "cruce-emas-2atr",
    name: "Cruce de EMAs",
    version: "0.1.0",
    description:
      "Cruce de EMA rápida sobre EMA lenta, solo largo, con stop de seguridad a 2 × ATR(14).",
    family: "cruce-emas",
    hypothesisId: "H-001",
    source: CRUCE_EMAS_2ATR_SOURCE,
    execution: {
      riskPct: 1,
      safetyStop: { mode: "atr", value: 2.0 },
      maxDrawdownPercent: 20,
      allowedSide: "long",
      ...CRYPTO_COSTS,
    },
    params: [
      { name: "rapida", label: "EMA rápida", value: 20, min: 2, max: 200, step: 1 },
      { name: "lenta", label: "EMA lenta", value: 50, min: 3, max: 400, step: 1 },
    ],
    rules: {
      entry: "La EMA rápida cruza por encima de la lenta",
      exit: "La EMA rápida cruza por debajo de la lenta",
      stop: "Stop de seguridad a 2 × ATR(14) desde la entrada",
    },
  },
  {
    id: "rsi-reversion",
    name: "Reversión RSI",
    version: "0.1.0",
    description:
      "Compra cuando el RSI sale de sobreventa, cierra al recuperar la salida o al agotar el máximo de velas, con stop de seguridad del 4 %.",
    family: "reversion",
    hypothesisId: "H-002",
    source: RSI_REVERSION_SOURCE,
    execution: {
      riskPct: 1,
      safetyStop: { mode: "pct", value: 4.0 },
      maxDrawdownPercent: 20,
      allowedSide: "long",
      ...CRYPTO_COSTS,
    },
    params: [
      { name: "periodo", label: "Periodo RSI", value: 14, min: 2, max: 100, step: 1 },
      { name: "sobreventa", label: "Sobreventa", value: 30, min: 5, max: 45, step: 1 },
      { name: "salida", label: "Salida", value: 55, min: 50, max: 95, step: 1 },
      { name: "maxVelas", label: "Máximo de velas", value: 20, min: 2, max: 200, step: 1 },
    ],
    rules: {
      entry: "El RSI cruza al alza el nivel de sobreventa",
      exit: "El RSI cruza al alza el nivel de salida o se cumplen las velas máximas en posición",
      stop: "Stop de seguridad del 4 % desde la entrada",
    },
  },
  {
    id: "donchian-ruptura",
    name: "Ruptura Donchian",
    version: "0.1.0",
    description:
      "Ruptura del máximo previo del canal de Donchian con salida por mínimo previo y trailing por ATR.",
    family: "ruptura",
    hypothesisId: "H-003",
    source: DONCHIAN_RUPTURA_SOURCE,
    execution: {
      riskPct: 1,
      safetyStop: { mode: "atr", value: 2.0 },
      maxDrawdownPercent: 20,
      allowedSide: "long",
      ...CRYPTO_COSTS,
    },
    params: [
      { name: "canal", label: "Canal de entrada", value: 20, min: 5, max: 200, step: 1 },
      { name: "salida", label: "Canal de salida", value: 10, min: 2, max: 100, step: 1 },
      { name: "atrPeriodo", label: "Periodo ATR", value: 14, min: 2, max: 100, step: 1 },
      { name: "factor", label: "Factor ATR", value: 2.0, min: 0.5, max: 10.0, step: 0.1 },
    ],
    rules: {
      entry: "El cierre supera el máximo previo del canal de Donchian",
      exit: "El cierre pierde el mínimo previo de las velas de salida",
      stop: "Stop de seguridad a 2 × ATR(14) con trailing del mismo múltiplo",
    },
  },
  {
    id: "tokyo-fix-gotobi",
    name: "Tokyo Fix USDJPY (Gotobi)",
    version: "0.1.0",
    description:
      "Corto en USDJPY tras el fixing de Tokio en fechas Gotobi (5, 10, 15, 20, 25, 30 o último día), con stop de 15 pips y cierre a las 02:00 UTC.",
    family: "tokio-fix",
    hypothesisId: "H-004",
    source: TOKYO_FIX_GOTOBI_SOURCE,
    execution: createTokyoFixExecution(),
    requiresDataset: { kind: "forex", symbol: "USDJPY", interval: "5m" },
    params: [],
    rules: {
      entry: "Corto en USDJPY a las 00:55 UTC si la fecha de Tokio es Gotobi y día laborable",
      exit: "Cierre a las 02:00 UTC del mismo día (11:00 JST)",
      stop: "Stop de seguridad anclado a la entrada (15 pips por defecto, editable en Ejecución)",
    },
  },
  {
    id: "tokyo-fix-control",
    name: "Tokyo Fix USDJPY (Control)",
    version: "0.1.0",
    description:
      "Mismo corto de Tokyo Fix, pero solo en días laborables que no son Gotobi. Sirve de base para medir si el calendario aporta ventaja.",
    family: "tokio-fix",
    hypothesisId: "H-005",
    source: TOKYO_FIX_CONTROL_SOURCE,
    execution: createTokyoFixExecution(),
    requiresDataset: { kind: "forex", symbol: "USDJPY", interval: "5m" },
    params: [],
    rules: {
      entry: "Corto en USDJPY a las 00:55 UTC si la fecha de Tokio es laborable y no es Gotobi",
      exit: "Cierre a las 02:00 UTC del mismo día (11:00 JST)",
      stop: "Stop de seguridad anclado a la entrada (15 pips por defecto, editable en Ejecución)",
    },
  },
];

export function getLabTemplate(id: string): LabTemplate | undefined {
  return LAB_TEMPLATES.find((template) => template.id === id);
}

/** Comprueba reglas de coherencia entre parámetros de una plantilla (vacío = válido). */
export function validateTemplateParamCoherence(
  template: Pick<LabTemplate, "id" | "params">,
  params: Record<string, number>,
): string | null {
  if (template.id === "cruce-emas-2atr") {
    const defaultFast = template.params.find((p) => p.name === "rapida")?.value;
    const defaultSlow = template.params.find((p) => p.name === "lenta")?.value;
    const rapida = params.rapida ?? defaultFast;
    const lenta = params.lenta ?? defaultSlow;
    if (
      typeof rapida === "number" &&
      typeof lenta === "number" &&
      Number.isFinite(rapida) &&
      Number.isFinite(lenta) &&
      rapida >= lenta
    ) {
      return "La EMA rápida debe ser menor que la EMA lenta.";
    }
  }
  return null;
}
