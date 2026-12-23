/**
 * Plantillas de estrategia del Laboratorio.
 *
 * Cada plantilla es la fuente de verdad de una estrategia semilla: su código
 * wrun-ts (solo largo, sin `strategy(...)`: la ejecución la impone el motor
 * con `LabExecution`), sus parámetros editables, el stop de seguridad y las
 * frases en español que muestra la Consola de Decisiones.
 *
 * El texto de `source` es exactamente el de `lab/strategies/<id>/strategy.wrun.ts`.
 */

export interface LabTemplateParam {
  name: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
}

export interface LabTemplate {
  id: string;
  name: string;
  version: string;
  description: string;
  family: "cruce-emas" | "reversion" | "ruptura";
  hypothesisId: string;
  source: string;
  safetyStop: { mode: "pct" | "atr"; value: number };
  maxDrawdownPercent: number;
  params: LabTemplateParam[];
  rules: { entry: string; exit: string; stop: string };
}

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
    safetyStop: { mode: "atr", value: 2.0 },
    maxDrawdownPercent: 20,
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
    safetyStop: { mode: "pct", value: 4.0 },
    maxDrawdownPercent: 20,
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
    safetyStop: { mode: "atr", value: 2.0 },
    maxDrawdownPercent: 20,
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
];

export function getLabTemplate(id: string): LabTemplate | undefined {
  return LAB_TEMPLATES.find((template) => template.id === id);
}
