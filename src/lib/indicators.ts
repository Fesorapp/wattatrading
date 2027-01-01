import type { ChartBar } from "@/lib/chartTime";
import type { HeatmapLayerData } from "@/lib/heatmapPrimitive";
import type { DivergenceLayerData } from "@/lib/divergencePrimitive";
import {
  DEFAULT_DIVERGENCE_CONFIG,
  DIV_OSC_PANE_OPTIONS,
  DIV_SOURCE_OPTIONS,
  buildDivergences,
  type DivOscPaneOption,
  type DivSourceOption,
  type DivergenceConfig,
  type DivergenceEngineResult,
  type DivergenceOscId,
} from "@/lib/divergenceEngine";
import {
  DEFAULT_LIQ_HEATMAP,
  LIQ_FALL_OPTIONS,
  LIQ_MIX_OPTIONS,
  LIQ_PALETTE_OPTIONS,
  LIQ_SOURCE_OPTIONS,
  LIQ_SPLIT_OPTIONS,
  buildLiquidationHeatmap,
  type LiqFallOption,
  type LiqMixOption,
  type LiqPaletteOption,
  type LiqSourceOption,
  type LiqSplitOption,
  type LiquidationHeatmapConfig,
} from "@/lib/liquidationHeatmap";
import { INTERVAL_SECONDS } from "@/lib/market";
import type {
  IndicatorConfig,
  IndicatorKind,
  IntervalKey,
  ScriptConfig,
} from "@/lib/types";

export type SeriesValues = Array<number | null>;

export interface PriceLineSpec {
  price: number;
  color: string;
}

export interface LineSpec {
  key: string;
  title: string;
  color: string;
  values: SeriesValues;
  kind: "line" | "histogram" | "area" | "band";
  pane: "main" | "pane";
  format: "price" | "plain";
  digits?: number;
  /** Grosor de la línea (1 a 4). */
  width?: number;
  priceLines?: PriceLineSpec[];
  /** Color por vela (líneas, áreas e histogramas); si falta se usa `color`. */
  colors?: Array<string | null>;
  /** Línea discontinua (niveles y bandas). */
  dashed?: boolean;
  /** Marca cada vela con valor como un punto, sin trazo de línea. */
  dots?: boolean;
  /** Radio de los puntos en píxeles (por defecto 2,5). */
  dotRadius?: number;
  /** Opacidad del relleno superior e inferior en áreas (0 a 1). */
  fillTop?: number;
  fillBottom?: number;
  /** Muestra el último valor en el eje derecho (por defecto sí en líneas y áreas). */
  showLast?: boolean;
  /** Banda inferior de un relleno `kind: "band"` (se pinta entre `lower` y `values`). */
  lower?: SeriesValues;
  /** Escalón (`plot.style_stepline`): la línea avanza en horizontal y salta en vertical. */
  step?: boolean;
  /** Marcas sobre las velas del panel principal (plotshape / plotchar del Pine). */
  markers?: OverlayMarker[];
  /** Fondo de color por vela (`bgcolor()` del Pine), indexado por vela. */
  tints?: Array<{ index: number; color: string }>;
  /** Capa de mapa de calor (celdas precio × tiempo) dibujada detrás de las velas. */
  heatmap?: HeatmapLayerData;
  /** Capa de divergencias profesionales con líneas, etiquetas, niveles y popups. */
  divergences?: DivergenceLayerData;
  /** Capa de líneas de divergencia sobre el sub-panel del oscilador de momentum. */
  oscDivergences?: {
    oscId: DivergenceOscId;
    result: DivergenceEngineResult;
    config: DivergenceConfig;
  };
  /** Serie auxiliar: no aparece en la leyenda ni en la lista lateral. */
  aux?: boolean;
}

export interface OverlayMarker {
  index: number;
  text: string;
  color: string;
  shape: "circle" | "square" | "arrowUp" | "arrowDown";
  position: "aboveBar" | "belowBar";
}

export interface IndicatorParamMeta {
  key: string;
  label: string;
  min: number;
  max: number;
  step: number;
  default: number | string;
  integer?: boolean;
  /** Interruptor sí/no: se guarda como 0 o 1 y se dibuja como chip. */
  boolean?: boolean;
  /** Control de color hexadecimal #RRGGBB (los indicadores compuestos como LPWN lo usan). */
  color?: boolean;
  /** Desplegable: se guarda como texto y debe ser una de las opciones. */
  options?: string[];
  /** Deslizador continuo en la ventana de configuración (en lugar de campo numérico). */
  slider?: boolean;
  /** Módulo al que pertenece el parámetro en indicadores compuestos. */
  module?: string;
}

export interface IndicatorModuleMeta {
  id: string;
  label: string;
  description?: string;
  /** Clave del interruptor que enciende o apaga el módulo; los módulos base no lo tienen. */
  toggle?: string;
}

export interface IndicatorMeta {
  kind: IndicatorKind;
  category: string;
  name: string;
  short: string;
  description: string;
  pane: boolean;
  params: IndicatorParamMeta[];
  /** Módulos configurables por separado (indicadores compuestos como LPWN). */
  modules?: IndicatorModuleMeta[];
}

function P(
  key: string,
  label: string,
  min: number,
  max: number,
  step: number,
  def: number,
  integer = true,
): IndicatorParamMeta {
  return { key, label, min, max, step, default: def, ...(integer ? { integer: true } : {}) };
}

function B(key: string, label: string, def: number): IndicatorParamMeta {
  return { key, label, min: 0, max: 1, step: 1, default: def, integer: true, boolean: true };
}

/** Igual que P y B pero adscritos a un módulo de un indicador compuesto. */
function PM(
  module: string,
  key: string,
  label: string,
  min: number,
  max: number,
  step: number,
  def: number,
  integer = true,
): IndicatorParamMeta {
  return { ...P(key, label, min, max, step, def, integer), module };
}

function BM(module: string, key: string, label: string, def: number): IndicatorParamMeta {
  return { ...B(key, label, def), module };
}

/** Deslizador de un módulo: rango continuo con el valor visible. */
function SM(
  module: string,
  key: string,
  label: string,
  min: number,
  max: number,
  step: number,
  def: number,
  integer = false,
): IndicatorParamMeta {
  return { ...P(key, label, min, max, step, def, integer), module, slider: true };
}

function C(module: string, key: string, label: string, def: string): IndicatorParamMeta {
  return { key, label, min: 0, max: 0, step: 0, default: def.toUpperCase(), color: true, module };
}

/** Desplegable de un módulo (tipo de media móvil, etc.). */
function Sel(
  module: string,
  key: string,
  label: string,
  options: string[],
  def: string,
): IndicatorParamMeta {
  return { key, label, min: 0, max: 0, step: 0, default: def, options, module };
}

const HEX_COLOR = /^#[0-9A-Fa-f]{6}$/;

/** Tipos de media móvil aceptados por `Multiple Indicators [LPWN]` (mismo orden que el Pine). */
const MA_TYPE_OPTIONS = [
  "SMA",
  "EMA",
  "WMA",
  "LSMA",
  "ALMA",
  "HMA",
  "KAMA",
  "RMA",
  "DEMA",
  "TEMA",
  "VWMA",
  "SWMA",
  "Wild",
];

/** Convierte #RRGGBB en rgba(r,g,b,alpha) para trazos translúcidos configurables. */
function hexAlpha(hex: string, alpha: number): string {
  const value = HEX_COLOR.test(hex) ? hex.slice(1) : "FFFFFF";
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

export const INDICATOR_CATEGORIES = [
  "Estrategias",
  "Medias",
  "Bandas",
  "Tendencia",
  "Osciladores",
  "Volumen",
  "Otros",
] as const;

export const INDICATOR_META: IndicatorMeta[] = [
  // Estrategias
  {
    kind: "lupown",
    category: "Estrategias",
    name: "Multi-estrategias LPWN (Lupown)",
    short: "LPWN",
    description:
      "Monitor compuesto de Lupown: Squeeze Momentum (área), estado de compresión, ADX, RSI, RSI+MFI, Cipher (WaveTrend) y divergencias; módulos opcionales AO, MACD, estocástico, Koncorde, CCI y ballena escalados en un mismo panel.",
    pane: true,
    modules: [
      {
        id: "squeeze",
        label: "Squeeze Momentum",
        toggle: "showSqueeze",
        description: "Momento principal: área de color que abre y cierra con la tendencia.",
      },
      {
        id: "compression",
        label: "Compresión BB/KC",
        toggle: "showSqzState",
        description:
          "Puntos que indican si las Bollinger están dentro de Keltner (comprimido), fuera (expandido) o neutro.",
      },
      {
        id: "adx",
        label: "ADX",
        toggle: "showAdx",
        description: "Fuerza de tendencia escalada alrededor del nivel configurado.",
      },
      {
        id: "rsi",
        label: "RSI",
        toggle: "showRsi",
        description: "RSI con colores por zona y bandas de sobrecompra y sobreventa.",
      },
      {
        id: "mfi",
        label: "RSI+MFI",
        toggle: "showMfi",
        description: "Presión compradora media dibujada como área.",
      },
      {
        id: "cipher",
        label: "Cipher",
        toggle: "showCipher",
        description: "Puntos sobre el Squeeze cuando WaveTrend cruza el cero.",
      },
      {
        id: "div",
        label: "Divergencias",
        toggle: "showDiv",
        description: "Marcas de divergencia entre precio y oscilador en los pivotes.",
      },
      {
        id: "rsi2",
        label: "Diverg. RSI",
        toggle: "showRsi2",
        description: "Diferencia entre RSI rápida y lenta, visible cuando el RSI principal está oculto.",
      },
      {
        id: "di",
        label: "DI ±",
        toggle: "showDi",
        description: "Líneas direccionales +DI y −DI del ADX.",
      },
      {
        id: "ao",
        label: "AO",
        toggle: "showAo",
        description: "Awesome Oscillator desplazado en la parte baja del panel.",
      },
      {
        id: "macd",
        label: "MACD",
        toggle: "showMacd",
        description: "Histograma MACD en la parte baja del panel.",
      },
      {
        id: "macdLines",
        label: "Líneas MACD",
        toggle: "showMacdLines",
        description: "Línea MACD y su señal superpuestas al histograma.",
      },
      {
        id: "stoch",
        label: "Estocástico",
        toggle: "showStoch",
        description: "%K y %D con bandas de sobrecompra y sobreventa.",
      },
      {
        id: "koncorde",
        label: "Koncorde",
        toggle: "showKoncorde",
        description: "Koncorde con sus cuatro líneas y diamantes de cruce.",
      },
      {
        id: "cci",
        label: "CCI",
        toggle: "showCci",
        description: "Commodity Channel Index con bandas de nivel.",
      },
      {
        id: "whale",
        label: "Ballena",
        toggle: "showWhale",
        description: "Histograma de acumulación en mínimos relevantes.",
      },
    ],
    params: [
      // Squeeze Momentum (base)
      BM("squeeze", "showSqueeze", "Squeeze Momentum", 1),
      PM("squeeze", "lengthM", "MOM", 5, 100, 1, 20),
      PM("squeeze", "scale", "Escala", 10, 300, 1, 75),
      PM("squeeze", "szWidth", "Grosor", 1, 4, 1, 1),
      C("squeeze", "szUpStrongC", "Alcista fuerte", "#00FF00"),
      C("squeeze", "szUpWeakC", "Alcista débil", "#008000"),
      C("squeeze", "szDownWeakC", "Bajista débil", "#800000"),
      C("squeeze", "szDownStrongC", "Bajista fuerte", "#FF0000"),

      // Compresión BB/KC
      BM("compression", "showSqzState", "Estado de compresión", 1),
      PM("compression", "length", "BB/KC", 5, 100, 1, 20),
      PM("compression", "multKC", "Mult KC", 0.5, 4, 0.1, 1.5, false),
      C("compression", "sqzOnC", "Comprimido", "#F1F5F9"),
      C("compression", "sqzOffC", "Expandido", "#94A3B8"),
      C("compression", "sqzMidC", "Neutro", "#3B82F6"),

      // ADX
      BM("adx", "showAdx", "ADX", 1),
      PM("adx", "adxLen", "Periodo", 2, 100, 1, 14),
      PM("adx", "keyLevel", "Nivel", 5, 60, 1, 23),
      PM("adx", "adxWidth", "Grosor", 1, 4, 1, 2),
      C("adx", "adxUpC", "Subiendo", "#FFFFFF"),
      C("adx", "adxDownC", "Bajando", "#A09A9A"),

      // RSI
      BM("rsi", "showRsi", "RSI", 1),
      PM("rsi", "rsiLen", "Periodo", 2, 100, 1, 14),
      PM("rsi", "rsiApart", "Separación", -50, 50, 1, 0),
      PM("rsi", "rsiOver", "Sobrecompra", 50, 100, 1, 70),
      PM("rsi", "rsiUnder", "Sobreventa", 0, 50, 1, 30),
      PM("rsi", "rsiWidth", "Grosor", 1, 4, 1, 1),
      BM("rsi", "rsiBands", "Bandas de niveles", 1),
      BM("rsi", "rsiBg", "Fondo púrpura", 1),
      C("rsi", "rsiOverC", "Sobrecompra", "#EF4444"),
      C("rsi", "rsiMidC", "Zona media", "#DA00FF"),
      C("rsi", "rsiUnderC", "Sobreventa", "#22C55E"),

      // RSI+MFI
      BM("mfi", "showMfi", "RSI+MFI", 1),
      PM("mfi", "mfiLen", "Periodo", 2, 200, 1, 60),
      PM("mfi", "mfiLevel", "Línea cero", 0, 20, 0.5, 2.5, false),
      PM("mfi", "mfiWidth", "Grosor", 1, 4, 1, 1),
      C("mfi", "mfiUpC", "Alcista", "#F8FAFC"),
      C("mfi", "mfiDownC", "Bajista", "#CBD5E1"),

      // Cipher (WaveTrend)
      BM("cipher", "showCipher", "Cipher", 1),
      PM("cipher", "cipherChannel", "Canal", 2, 100, 1, 9),
      PM("cipher", "cipherAverage", "Media", 2, 100, 1, 12),
      PM("cipher", "cipherSmooth", "Suavizado", 1, 50, 1, 3),
      PM("cipher", "cipherDot", "Punto", 1, 8, 0.5, 3.5, false),
      C("cipher", "cipherUpC", "Cruce alcista", "#00FF00"),
      C("cipher", "cipherDownC", "Cruce bajista", "#FF0000"),

      // Divergencias
      BM("div", "showDiv", "Divergencias", 1),
      PM("div", "divRange", "Rango máximo", 5, 300, 1, 60),
      PM("div", "divDot", "Punto", 1, 8, 0.5, 3, false),
      C("div", "divUpC", "Alcista fuerte", "#1BFF00"),
      C("div", "divUpWeakC", "Alcista débil", "#A4FF99"),
      C("div", "divDownC", "Bajista fuerte", "#FF0000"),
      C("div", "divDownWeakC", "Bajista débil", "#FF9E9E"),

      // Diverg. RSI
      BM("rsi2", "showRsi2", "Diverg. RSI", 1),
      PM("rsi2", "rsi2Fast", "RSI rápida", 2, 100, 1, 5),
      PM("rsi2", "rsi2Slow", "RSI lenta", 2, 100, 1, 14),
      PM("rsi2", "rsi2Width", "Grosor", 1, 4, 1, 1),
      C("rsi2", "rsi2UpC", "Alcista", "#00FF00"),
      C("rsi2", "rsi2DownC", "Bajista", "#FF0000"),

      // DI ±
      BM("di", "showDi", "DI ±", 0),
      PM("di", "diWidth", "Grosor", 1, 4, 1, 1),
      C("di", "diPlusC", "+DI", "#22C55E"),
      C("di", "diMinusC", "−DI", "#F87171"),

      // AO
      BM("ao", "showAo", "AO", 0),
      PM("ao", "aoFast", "Rápida", 2, 100, 1, 5),
      PM("ao", "aoSlow", "Lenta", 2, 200, 1, 34),
      PM("ao", "aoWidth", "Grosor", 1, 4, 1, 1),
      C("ao", "aoUpC", "Alcista", "#26A69A"),
      C("ao", "aoUpSoftC", "Alcista suave", "#B2DFDB"),
      C("ao", "aoDownSoftC", "Bajista suave", "#FFCDD2"),
      C("ao", "aoDownC", "Bajista", "#EF5350"),

      // MACD
      BM("macd", "showMacd", "MACD", 0),
      PM("macd", "macdFast", "Rápida", 2, 100, 1, 12),
      PM("macd", "macdSlow", "Lenta", 3, 200, 1, 26),
      PM("macd", "macdSignal", "Señal", 2, 100, 1, 9),
      PM("macd", "macdScale", "Escala", 0.5, 6, 0.5, 2, false),
      PM("macd", "macdWidth", "Grosor", 1, 4, 1, 1),
      C("macd", "macdUpC", "Alcista", "#26A69A"),
      C("macd", "macdUpSoftC", "Alcista suave", "#B2DFDB"),
      C("macd", "macdDownSoftC", "Bajista suave", "#FFCDD2"),
      C("macd", "macdDownC", "Bajista", "#EF5350"),

      // Líneas MACD
      BM("macdLines", "showMacdLines", "Líneas MACD", 0),
      PM("macdLines", "macdLineWidth", "Grosor", 1, 4, 1, 1),
      C("macdLines", "macdLineUpC", "Alcista", "#22C55E"),
      C("macdLines", "macdLineDownC", "Bajista", "#EF4444"),
      C("macdLines", "macdSignalC", "Señal", "#FB923C"),

      // Estocástico
      BM("stoch", "showStoch", "Estocástico", 0),
      PM("stoch", "stochK", "Periodo %K", 2, 100, 1, 14),
      PM("stoch", "stochSmooth", "Suavizado %D", 1, 50, 1, 3),
      PM("stoch", "stochOver", "Banda superior", 50, 100, 1, 80),
      PM("stoch", "stochUnder", "Banda inferior", 0, 50, 1, 20),
      PM("stoch", "stochWidth", "Grosor", 1, 4, 1, 1),
      C("stoch", "stochKC", "%K", "#2962FF"),
      C("stoch", "stochDC", "%D", "#FF6D00"),

      // Koncorde
      BM("koncorde", "showKoncorde", "Koncorde", 0),
      PM("koncorde", "kRange", "Rango", 20, 300, 1, 90),
      PM("koncorde", "kSmooth", "Suavizado EMA", 2, 100, 1, 15),
      PM("koncorde", "kScale", "Escala", 1, 50, 1, 8),
      PM("koncorde", "kWidth", "Grosor", 1, 4, 1, 2),
      C("koncorde", "kMarronC", "Marrón", "#FFCC99"),
      C("koncorde", "kVerdeC", "Verde", "#66FF66"),
      C("koncorde", "kAzulC", "Azul", "#38BDF8"),
      C("koncorde", "kMediaC", "Media", "#F87171"),
      C("koncorde", "kDiamondUpC", "Diamante alcista", "#A3E635"),
      C("koncorde", "kDiamondDownC", "Diamante bajista", "#FB7185"),

      // CCI
      BM("cci", "showCci", "CCI", 0),
      PM("cci", "cciLen", "Periodo", 2, 200, 1, 14),
      PM("cci", "cciLevel", "Nivel de bandas", 10, 300, 1, 100),
      PM("cci", "cciWidth", "Grosor", 1, 4, 1, 2),
      C("cci", "cciC", "Color", "#3B82F6"),

      // Ballena
      BM("whale", "showWhale", "Ballena", 0),
      C("whale", "whaleC", "Color", "#FDE047"),
    ],
  },
  {
    kind: "lpwn_overlay",
    category: "Estrategias",
    name: "Multiple Indicators [LPWN] (sobre velas)",
    short: "MULTI LPWN",
    description:
      "Indicador superpuesto de Lupown: 4 medias móviles con tipo configurable, cruces EMA (fondo), tendencia, señales Buy/Sell (pivotes de Squeeze/ADX), señales Koncorde, ballena y ballena invertida, Heikin Buy/Sell, VWAP, Parabolic SAR, Bollinger, ATR, Ichimoku, divergencias del Squeeze y bandas Nadaraya-Watson. Se dibuja sobre las velas.",
    pane: false,
    modules: [
      {
        id: "emas",
        label: "Medias móviles",
        toggle: "showEmas",
        description: "Cuatro medias sobre el cierre; la 3 y la 4 cambian de color con ShowTrend.",
      },
      {
        id: "cross",
        label: "Cruces EMA",
        toggle: "showCross",
        description: "Fondo de color en la vela donde dos medias se cruzan.",
      },
      {
        id: "trend",
        label: "ShowTrend",
        toggle: "st",
        description: "Colorea MA3/MA4 según MA3 ≥ MA4, rellena entre MA1 y MA2 y marca triángulos de entrada.",
      },
      {
        id: "tl",
        label: "Señales Buy/Sell TL",
        toggle: "showTl",
        description: "Cuadrados Buy/Sell en los pivotes de Squeeze Momentum y ADX.",
      },
      {
        id: "ksignal",
        label: "Señales Buy/Sell Koncorde",
        toggle: "showTlK",
        description: "Triángulos Buy/Sell en el cruce de Koncorde con su media.",
      },
      {
        id: "whale",
        label: "Ballena / invertida",
        toggle: "showWhale",
        description: "Detector de ballena de blackcat1404: acumulación en mínimos (abajo) y su inverso (arriba).",
      },
      {
        id: "heikin",
        label: "Heikin Buy/Sell",
        toggle: "showHbs",
        description: "BUY/SELL por cruce de dos TMA (estilo Heikin) calculadas sobre OHLC4 y HLC3.",
      },
      {
        id: "vwap",
        label: "VWAP",
        toggle: "showVwap",
        description: "Precio medio ponderado por volumen de la sesión.",
      },
      {
        id: "psar",
        label: "Parabolic SAR",
        toggle: "showPs",
        description: "Puntos de stop and reverse parabólico.",
      },
      {
        id: "boll",
        label: "Bollinger",
        toggle: "showBB",
        description: "Bandas de Bollinger sobre el cierre con relleno.",
      },
      {
        id: "atr",
        label: "ATR Stops",
        toggle: "showAtr",
        description: "Stop corto = cierre + ATR × mult; stop largo = cierre − ATR × mult (línea escalón).",
      },
      {
        id: "ichimoku",
        label: "Ichimoku",
        toggle: "showIch",
        description: "Tenkan, kijun, span A/B desplazados, kumo y chikou.",
      },
      {
        id: "div",
        label: "Divergencias",
        toggle: "showDiv",
        description: "Divergencias regulares y ocultas del Squeeze Momentum en los pivotes.",
      },
      {
        id: "nadaraya",
        label: "Nadaraya-Watson",
        toggle: "showNadaraya",
        description: "Bandas envolventes gaussianas de las últimas N velas y señales ▼▲ en los cruces.",
      },
    ],
    params: [
      // Medias
      BM("emas", "showEmas", "Medias móviles", 1),
      PM("emas", "ma1", "Periodo 1", 1, 500, 1, 10),
      Sel("emas", "t1", "Tipo 1", MA_TYPE_OPTIONS, "EMA"),
      C("emas", "c1", "Color 1", "#3B78EB"),
      PM("emas", "ma2", "Periodo 2", 1, 500, 1, 55),
      Sel("emas", "t2", "Tipo 2", MA_TYPE_OPTIONS, "EMA"),
      C("emas", "c2", "Color 2", "#B45F04"),
      PM("emas", "ma3", "Periodo 3", 1, 500, 1, 100),
      Sel("emas", "t3", "Tipo 3", MA_TYPE_OPTIONS, "EMA"),
      C("emas", "c3", "Color 3", "#B83D27"),
      PM("emas", "ma4", "Periodo 4", 1, 500, 1, 200),
      Sel("emas", "t4", "Tipo 4", MA_TYPE_OPTIONS, "EMA"),
      C("emas", "c4", "Color 4", "#B83D27"),

      // Cruces EMA
      BM("cross", "showCross", "Cruces EMA", 1),
      BM("cross", "ec12", "Cruce 1–2 (rojo)", 0),
      BM("cross", "ec13", "Cruce 1–3 (verde)", 0),
      BM("cross", "ec23", "Cruce 2–3 (púrpura)", 0),
      BM("cross", "ec24", "Cruce 2–4 (amarillo)", 0),

      // Tendencia
      BM("trend", "st", "ShowTrend", 0),

      // Señales TL
      BM("tl", "showTl", "Señales Buy/Sell TL", 1),
      PM("tl", "tlKeyLevel", "Nivel clave ADX", 1, 100, 1, 23),

      // Señales Koncorde
      BM("ksignal", "showTlK", "Señales Buy/Sell Koncorde", 0),

      // Ballena
      BM("whale", "showWhale", "Ballena", 0),
      BM("whale", "showWhaleInv", "Ballena invertida", 0),
      PM("whale", "whaleLen", "Periodo ballena", 5, 200, 1, 30),

      // Heikin Buy/Sell
      BM("heikin", "showHbs", "Heikin Buy/Sell", 0),
      PM("heikin", "hbsLen", "Periodo EMA", 5, 200, 1, 55),

      // VWAP
      BM("vwap", "showVwap", "VWAP", 0),

      // Parabolic SAR
      BM("psar", "showPs", "Parabolic SAR", 0),
      PM("psar", "psarStart", "Start", 0.005, 0.2, 0.005, 0.02, false),
      PM("psar", "psarInc", "Increment", 0.005, 0.2, 0.005, 0.02, false),
      PM("psar", "psarMax", "Max Value", 0.05, 1, 0.05, 0.2, false),

      // Bollinger
      BM("boll", "showBB", "Bollinger", 0),
      PM("boll", "bbLen", "Periodo", 2, 400, 1, 20),
      PM("boll", "bbMult", "Desviaciones", 0.5, 5, 0.5, 2, false),
      PM("boll", "bbOffset", "Desplazamiento", -200, 200, 1, 0),

      // ATR Stops
      BM("atr", "showAtr", "ATR Stops", 0),
      PM("atr", "atrLen", "Periodo ATR", 2, 100, 1, 14),
      PM("atr", "atrMult", "Multiplicador", 0.1, 10, 0.1, 1.6, false),

      // Ichimoku
      BM("ichimoku", "showIch", "Ichimoku", 0),
      PM("ichimoku", "ichTenkan", "Tenkan", 1, 100, 1, 9),
      PM("ichimoku", "ichKijun", "Kijun", 1, 200, 1, 26),
      PM("ichimoku", "ichSpanB", "Span B", 1, 400, 1, 52),
      PM("ichimoku", "ichChikou", "Chikou", 1, 200, 1, 26),

      // Divergencias
      BM("div", "showDiv", "Divergencias", 0),

      // Nadaraya-Watson
      BM("nadaraya", "showNadaraya", "Bandas Nadaraya", 0),
      BM("nadaraya", "showNada", "Señales Nadaraya", 0),
      PM("nadaraya", "nadaLen", "Ventana", 20, 500, 10, 500),
      PM("nadaraya", "nadaH", "Ancho de banda", 1, 50, 0.5, 8, false),
      PM("nadaraya", "nadaMult", "Multiplicador", 0.5, 10, 0.5, 3, false),
    ],
  },
  {
    kind: "liq_heatmap",
    category: "Estrategias",
    name: "Mapa de calor de liquidaciones (test)",
    short: "Liq. Heatmap",
    description:
      "Versión de prueba del mapa de calor de liquidaciones: estima con el Open Interest (o el volumen como proxy) las posiciones abiertas en cada vela, las reparte entre largos y cortos, precios de entrada y apalancamientos, y dibuja sus precios de liquidación como bandas finas de precio × tiempo detrás y alrededor de las velas. El eje de precio se ajusta a la ventana del mapa para que siempre sea visible por encima y por debajo del precio. Los niveles desaparecen cuando una mecha los atraviesa y decaen con el tiempo.",
    pane: false,
    modules: [
      {
        id: "map",
        label: "Mapa de calor",
        toggle: "showMap",
        description:
          "Modelo de liquidez y bandas del mapa. Ventana % amplía el mapa al menos a ese porcentaje alrededor del último precio (el eje se ajusta para mostrarlo). Reparto: Vela = color de la vela; Cierre = posición del cierre en el rango; Mitad = 50/50. Si baja OI: Dejar mantiene los niveles abiertos; Cerrar los reduce en proporción a la caída. Umbral filtra las bandas débiles (moradas) y deja solo las de más liquidez (amarillas).",
      },
      {
        id: "profile",
        label: "Perfil en vivo",
        toggle: "showProfile",
        description: "Barras a la derecha de la última vela con los niveles que siguen abiertos.",
      },
      {
        id: "labels",
        label: "Etiquetas y leyenda",
        toggle: "showLabels",
        description: "Los mayores clústeres de liquidez por encima y por debajo del precio.",
      },
      {
        id: "sweeps",
        label: "Barridos",
        toggle: "showSweeps",
        description: "Burbujas en las velas cuya mecha liquida niveles por encima de lo habitual.",
      },
    ],
    params: [
      BM("map", "showMap", "Mapa de calor", 1),
      Sel("map", "source", "Datos", [...LIQ_SOURCE_OPTIONS], DEFAULT_LIQ_HEATMAP.source),
      Sel("map", "mix", "Palanca", [...LIQ_MIX_OPTIONS], DEFAULT_LIQ_HEATMAP.mix),
      Sel("map", "split", "Reparto", [...LIQ_SPLIT_OPTIONS], DEFAULT_LIQ_HEATMAP.split),
      Sel("map", "oiFall", "OI baja", [...LIQ_FALL_OPTIONS], DEFAULT_LIQ_HEATMAP.oiFall),
      PM("map", "halfLife", "Vida media", 0, 2000, 10, DEFAULT_LIQ_HEATMAP.halfLife),
      PM("map", "mmPct", "Mant. %", 0, 2, 0.1, DEFAULT_LIQ_HEATMAP.mmPct, false),
      PM("map", "width", "Velas mapa", 30, 1500, 10, DEFAULT_LIQ_HEATMAP.width),
      PM("map", "bandPct", "Ventana %", 2, 30, 1, DEFAULT_LIQ_HEATMAP.bandPct),
      Sel("map", "palette", "Paleta", [...LIQ_PALETTE_OPTIONS], DEFAULT_LIQ_HEATMAP.palette),
      PM("map", "contrast", "Contraste", 0.3, 3, 0.1, DEFAULT_LIQ_HEATMAP.contrast, false),
      PM("map", "opacity", "Opacidad", 0.1, 1, 0.05, DEFAULT_LIQ_HEATMAP.opacity, false),
      SM("map", "threshold", "Umbral", 0, 95, 1, DEFAULT_LIQ_HEATMAP.thresholdPct, true),
      BM("map", "smooth", "Suavizar filas", 0),
      BM("profile", "showProfile", "Perfil en vivo", 1),
      PM("profile", "profileBars", "Ancho", 2, 30, 1, DEFAULT_LIQ_HEATMAP.profileBars),
      BM("labels", "showLabels", "Etiquetas", 1),
      PM("labels", "labelsPerSide", "Clústeres", 0, 4, 1, DEFAULT_LIQ_HEATMAP.labelsPerSide),
      BM("labels", "showLegend", "Leyenda", 1),
      BM("sweeps", "showSweeps", "Barridos", 1),
      PM("sweeps", "sweepFactor", "Umbral ×", 1, 10, 0.5, DEFAULT_LIQ_HEATMAP.sweepFactor, false),
    ],
  },
  {
    kind: "pro_divergence",
    category: "Estrategias",
    name: "Divergencias Pro (Multi-Osc + SFP)",
    short: "Div. Pro",
    description:
      "Motor cuantitativo causal de divergencias regulares, ocultas, exageradas y múltiples (2×/3×+) con detección EN FORMACIÓN en tiempo real. Cruza RSI (Constance Brown), MACD Hist (regla de cruce cero de Elder), MACD línea, Estocástico, OBV, CVD aprox. y MFI; evalúa barridos de liquidez (SFP), CHoCH/MSS, Failure Swings, régimen ADX y riesgo de saturación parabólica. Haz clic en cualquier etiqueta o línea para abrir el popup con el POR QUÉ, el CÓMO, niveles (gatillo/stop/TP) y el checklist de 8 puntos.",
    pane: false,
    modules: [
      {
        id: "detection",
        label: "Detección y pivotes",
        description:
          "Ventanas causales izquierda/derecha, separación entre pivotes y consistencia de cierres frente a mechas.",
      },
      {
        id: "signals",
        label: "Tipos de divergencia",
        description:
          "Activa divergencias regulares (reversión), ocultas (continuación), exageradas (doble techo/suelo) y alertas en formación.",
      },
      {
        id: "oscillators",
        label: "Osciladores (confluencia)",
        description:
          "Combina momentum, volumen y flujo aproximado. Cuando varios coinciden en el mismo pivote se agrupan en una sola señal de mayor puntuación.",
      },
      {
        id: "filters",
        label: "Filtros institucionales",
        description:
          "Umbrales normalizados para descartar ruido, zonas extremas RSI, regla de Elder en MACD Hist y colchón ATR de stop.",
      },
      {
        id: "visual",
        label: "Visualización y colores",
        description:
          "Etiquetas, niveles tácticos (CHoCH/Stop/TP1), marca SFP, píldora de alerta en formación y paleta.",
      },
    ],
    params: [
      PM("detection", "leftBars", "Pivote izq.", 1, 10, 1, DEFAULT_DIVERGENCE_CONFIG.leftBars),
      PM("detection", "rightBars", "Pivote der.", 1, 10, 1, DEFAULT_DIVERGENCE_CONFIG.rightBars),
      PM("detection", "minBars", "Mín. velas", 3, 25, 1, DEFAULT_DIVERGENCE_CONFIG.minBars),
      PM("detection", "maxBars", "Máx. velas", 15, 160, 5, DEFAULT_DIVERGENCE_CONFIG.maxBars),
      Sel("detection", "source", "Trazado", [...DIV_SOURCE_OPTIONS], DEFAULT_DIVERGENCE_CONFIG.source),
      BM("detection", "strictObstruction", "Sin obstrucción", 1),
      SM("detection", "minScore", "Score mínimo", 0, 85, 5, DEFAULT_DIVERGENCE_CONFIG.minScore, true),
      PM("detection", "maxSignals", "Máx. señales", 3, 40, 1, DEFAULT_DIVERGENCE_CONFIG.maxSignals),

      BM("signals", "showRegular", "Regulares (giro)", 1),
      BM("signals", "showHidden", "Ocultas (tendencia)", 1),
      BM("signals", "showExaggerated", "Exageradas (plana)", 1),
      BM("signals", "showForming", "En formación (live)", 1),
      BM("signals", "showInvalidated", "Ver invalidadas", 0),

      BM("oscillators", "useRsi", "RSI (Brown)", 1),
      BM("oscillators", "useMacdHist", "MACD Hist (Elder)", 1),
      BM("oscillators", "useMacdLine", "MACD Línea", 0),
      BM("oscillators", "useStoch", "Estocástico (rango)", 0),
      BM("oscillators", "useObv", "OBV (volumen)", 1),
      BM("oscillators", "useCvd", "CVD aprox.", 0),
      BM("oscillators", "useMfi", "MFI (flujo)", 0),

      PM("filters", "rsiLen", "Periodo RSI", 2, 50, 1, DEFAULT_DIVERGENCE_CONFIG.rsiLen),
      PM("filters", "rsiExtremeHigh", "RSI techo", 55, 85, 1, DEFAULT_DIVERGENCE_CONFIG.rsiExtremeHigh),
      PM("filters", "rsiExtremeLow", "RSI suelo", 15, 45, 1, DEFAULT_DIVERGENCE_CONFIG.rsiExtremeLow),
      PM("filters", "minRsiDelta", "Δ mín. RSI", 0.5, 15, 0.5, DEFAULT_DIVERGENCE_CONFIG.minRsiDelta, false),
      BM("filters", "requireElderZeroCross", "Exigir cruce 0 (Elder)", 0),
      PM("filters", "exagAtrTol", "Tol. plana (ATR)", 0.05, 0.8, 0.05, DEFAULT_DIVERGENCE_CONFIG.exagAtrTol, false),
      PM("filters", "stopAtrMult", "Colchón Stop (ATR)", 0.1, 1.5, 0.05, DEFAULT_DIVERGENCE_CONFIG.stopAtrMult, false),

      BM("visual", "showLabels", "Etiquetas y score", 1),
      BM("visual", "showLevels", "Niveles CHoCH/SL/TP", 1),
      BM("visual", "showSfp", "Marca SFP", 1),
      BM("visual", "showFormingPill", "Aviso en formación", 1),
      BM("visual", "showOscPane", "Panel de momentum", 1),
      Sel("visual", "oscPaneMode", "Oscilador del panel", [...DIV_OSC_PANE_OPTIONS], DEFAULT_DIVERGENCE_CONFIG.oscPaneMode),
      C("visual", "bullColor", "Reg. alcista", DEFAULT_DIVERGENCE_CONFIG.bullColor),
      C("visual", "bearColor", "Reg. bajista", DEFAULT_DIVERGENCE_CONFIG.bearColor),
      C("visual", "hiddenBullColor", "Oculta alcista", DEFAULT_DIVERGENCE_CONFIG.hiddenBullColor),
      C("visual", "hiddenBearColor", "Oculta bajista", DEFAULT_DIVERGENCE_CONFIG.hiddenBearColor),
    ],
  },

  // Medias
  { kind: "sma", category: "Medias", name: "Media móvil simple", short: "SMA", description: "Media aritmética del cierre en N velas. Se dibuja sobre el precio.", pane: false, params: [P("length", "Periodo", 2, 400, 1, 20)] },
  { kind: "ema", category: "Medias", name: "Media móvil exponencial", short: "EMA", description: "Da más peso a las velas recientes.", pane: false, params: [P("length", "Periodo", 2, 400, 1, 20)] },
  { kind: "wma", category: "Medias", name: "Media móvil ponderada", short: "WMA", description: "Pesos lineales crecientes hacia la vela más reciente.", pane: false, params: [P("length", "Periodo", 2, 400, 1, 20)] },
  { kind: "smma", category: "Medias", name: "Media móvil suavizada", short: "SMMA", description: "Media de Wilder (RMA), suavizado lento usado en ADX y ATR.", pane: false, params: [P("length", "Periodo", 2, 400, 1, 20)] },
  { kind: "dema", category: "Medias", name: "Doble EMA", short: "DEMA", description: "2·EMA − EMA(EMA): sigue el precio con menos retraso.", pane: false, params: [P("length", "Periodo", 2, 400, 1, 20)] },
  { kind: "tema", category: "Medias", name: "Triple EMA", short: "TEMA", description: "3·EMA − 3·EMA(EMA) + EMA(EMA(EMA)).", pane: false, params: [P("length", "Periodo", 2, 400, 1, 20)] },
  { kind: "hma", category: "Medias", name: "Media de Hull", short: "HMA", description: "WMA de la diferencia de dos WMA; muy ágil y suave.", pane: false, params: [P("length", "Periodo", 2, 400, 1, 20)] },
  { kind: "alma", category: "Medias", name: "Media de Arnaud Legoux", short: "ALMA", description: "Media gaussiana suave y centrada.", pane: false, params: [P("length", "Periodo", 2, 200, 1, 9), P("offset", "Desplazamiento", 0, 1, 0.05, 0.85, false), P("sigma", "Sigma", 1, 20, 0.5, 6, false)] },
  { kind: "vwma", category: "Medias", name: "Media ponderada por volumen", short: "VWMA", description: "Media del cierre ponderada por el volumen de cada vela.", pane: false, params: [P("length", "Periodo", 2, 400, 1, 20)] },
  { kind: "kama", category: "Medias", name: "Media adaptativa de Kaufman", short: "KAMA", description: "Se acelera con tendencia clara y se frena en lateral.", pane: false, params: [P("length", "Eficiencia", 2, 200, 1, 10), P("fast", "Rápida", 2, 100, 1, 2), P("slow", "Lenta", 3, 200, 1, 30)] },
  { kind: "mcginley", category: "Medias", name: "McGinley Dynamic", short: "McGINLEY", description: "Media que se ajusta sola a la velocidad del mercado.", pane: false, params: [P("length", "Periodo", 2, 400, 1, 14)] },
  { kind: "lsma", category: "Medias", name: "Regresión lineal (LSMA)", short: "LSMA", description: "Recta de mínimos cuadrados proyectada sobre el cierre actual.", pane: false, params: [P("length", "Periodo", 2, 400, 1, 25)] },
  { kind: "linreg_slope", category: "Medias", name: "Pendiente de regresión lineal", short: "PENDIENTE", description: "Inclinación de la recta de regresión en el panel inferior.", pane: true, params: [P("length", "Periodo", 2, 400, 1, 20)] },
  { kind: "ma2", category: "Medias", name: "Media móvil doble", short: "SMA×2", description: "Dos medias simples superpuestas.", pane: false, params: [P("first", "Periodo 1", 2, 400, 1, 20), P("second", "Periodo 2", 2, 400, 1, 50)] },
  { kind: "ma3", category: "Medias", name: "Media móvil triple", short: "SMA×3", description: "Tres medias simples superpuestas.", pane: false, params: [P("first", "Periodo 1", 2, 400, 1, 20), P("second", "Periodo 2", 2, 400, 1, 50), P("third", "Periodo 3", 2, 600, 1, 200)] },
  { kind: "guppy", category: "Medias", name: "Guppy múltiple (MME)", short: "GUPPY", description: "12 EMAs: grupo rápido (3–15) y lento (30–60).", pane: false, params: [] },

  // Bandas y volatilidad
  { kind: "boll", category: "Bandas", name: "Bandas de Bollinger", short: "BOLL", description: "Media de N velas con bandas a ±N desviaciones típicas.", pane: false, params: [P("length", "Periodo", 2, 400, 1, 20), P("mult", "Desviaciones", 0.5, 5, 0.5, 2, false)] },
  { kind: "envelopes", category: "Bandas", name: "Envolventes", short: "ENV", description: "Media simple desplazada un porcentaje arriba y abajo.", pane: false, params: [P("length", "Periodo", 2, 400, 1, 20), P("percent", "Porcentaje", 0.5, 50, 0.5, 10, false)] },
  { kind: "keltner", category: "Bandas", name: "Canales de Keltner", short: "KELTNER", description: "EMA central con bandas a ±N ATR.", pane: false, params: [P("length", "Periodo", 2, 400, 1, 20), P("mult", "ATR ×", 0.5, 5, 0.5, 2, false), P("atrLength", "ATR", 2, 100, 1, 10)] },
  { kind: "donchian", category: "Bandas", name: "Canal de Donchian", short: "DONCHIAN", description: "Máximo y mínimo de N velas con línea media.", pane: false, params: [P("length", "Periodo", 2, 400, 1, 20)] },
  { kind: "price_channel", category: "Bandas", name: "Canal de precio", short: "PRICE CH", description: "Máximo y mínimo de N velas.", pane: false, params: [P("length", "Periodo", 2, 400, 1, 20)] },
  { kind: "ma_channel", category: "Bandas", name: "Canal de medias móviles", short: "MA CH", description: "SMA de los máximos y SMA de los mínimos.", pane: false, params: [P("length", "Periodo", 2, 400, 1, 20)] },
  { kind: "bbw", category: "Bandas", name: "Ancho de Bollinger (BBW)", short: "BBW", description: "Distancia entre bandas de Bollinger en % de la media.", pane: true, params: [P("length", "Periodo", 2, 400, 1, 20), P("mult", "Desviaciones", 0.5, 5, 0.5, 2, false)] },
  { kind: "bbp", category: "Bandas", name: "Bollinger %B", short: "%B", description: "Posición del cierre dentro de las bandas (0–100).", pane: true, params: [P("length", "Periodo", 2, 400, 1, 20), P("mult", "Desviaciones", 0.5, 5, 0.5, 2, false)] },
  { kind: "std_err", category: "Bandas", name: "Bandas de error estándar", short: "STD ERR", description: "Regresión lineal ± N errores estándar de estimación.", pane: false, params: [P("length", "Periodo", 2, 400, 1, 20), P("mult", "Error ×", 0.5, 5, 0.5, 2, false)] },
  { kind: "stdev", category: "Bandas", name: "Desviación estándar", short: "STDEV", description: "Volatilidad en puntos de precio del cierre.", pane: true, params: [P("length", "Periodo", 2, 400, 1, 20)] },
  { kind: "hist_vol", category: "Bandas", name: "Volatilidad histórica", short: "HVOL", description: "Desviación de los retornos logarítmicos anualizada (%).", pane: true, params: [P("length", "Periodo", 2, 400, 1, 10), P("periods", "Periodos/año", 30, 365, 1, 365)] },
  { kind: "atr", category: "Bandas", name: "Average True Range", short: "ATR", description: "Rango verdadero medio de Wilder.", pane: true, params: [P("length", "Periodo", 2, 400, 1, 14)] },
  { kind: "weeks52", category: "Bandas", name: "Máximo y mínimo de 52 semanas", short: "52 SEM", description: "Extremos de los últimos 365 días.", pane: false, params: [] },

  // Tendencia
  { kind: "supertrend", category: "Tendencia", name: "SuperTrend", short: "SUPERTREND", description: "Seguimiento de tendencia basado en ATR.", pane: false, params: [P("factor", "Factor", 0.5, 10, 0.1, 3, false), P("length", "ATR", 2, 100, 1, 10)] },
  { kind: "psar", category: "Tendencia", name: "Parabólico SAR", short: "PSAR", description: "Stop and reverse parabólico de Wilder.", pane: false, params: [P("step", "Incremento", 0.005, 0.2, 0.005, 0.02, false), P("max", "Máximo", 0.05, 1, 0.05, 0.2, false)] },
  { kind: "ichimoku", category: "Tendencia", name: "Nube de Ichimoku", short: "ICHIMOKU", description: "Tenkan, kijun, nube senkou y línea chikou.", pane: false, params: [P("conversion", "Tenkan", 2, 100, 1, 9), P("base", "Kijun", 2, 200, 1, 26), P("spanB", "Senkou B", 2, 400, 1, 52), P("displace", "Desplazamiento", 2, 200, 1, 26)] },
  { kind: "alligator", category: "Tendencia", name: "Alligator de Williams", short: "ALLIGATOR", description: "Tres SMMA desplazadas: mandíbula, dientes y labios.", pane: false, params: [P("jaw", "Mandíbula", 2, 200, 1, 13), P("jawShift", "Desp. mandíbula", 0, 100, 1, 8), P("teeth", "Dientes", 2, 200, 1, 8), P("teethShift", "Desp. dientes", 0, 100, 1, 5), P("lips", "Labios", 2, 200, 1, 5), P("lipsShift", "Desp. labios", 0, 100, 1, 3)] },
  { kind: "adx", category: "Tendencia", name: "Average Directional Index", short: "ADX", description: "Fuerza de tendencia con +DI y −DI.", pane: true, params: [P("length", "Periodo", 2, 100, 1, 14)] },
  { kind: "aroon", category: "Tendencia", name: "Aroon", short: "AROON", description: "Tiempo desde el máximo y el mínimo recientes (0–100).", pane: true, params: [P("length", "Periodo", 2, 200, 1, 14)] },
  { kind: "vortex", category: "Tendencia", name: "Vortex Indicator", short: "VORTEX", description: "Movimiento direccional VI+ y VI−.", pane: true, params: [P("length", "Periodo", 2, 200, 1, 14)] },
  { kind: "choppiness", category: "Tendencia", name: "Choppiness Index", short: "CHOP", description: "Mide si el mercado está lateral (100) o en tendencia (0).", pane: true, params: [P("length", "Periodo", 2, 200, 1, 14)] },
  { kind: "mass_index", category: "Tendencia", name: "Mass Index", short: "MASS", description: "Detecta giros por ensanchamiento del rango.", pane: true, params: [P("ema", "EMA", 2, 50, 1, 9), P("sum", "Suma", 2, 100, 1, 25)] },
  { kind: "chande_kroll", category: "Tendencia", name: "Chande Kroll Stop", short: "CK STOP", description: "Stops largos y cortos basados en rango y ATR.", pane: false, params: [P("p", "Periodo", 2, 100, 1, 10), P("x", "ATR ×", 0.5, 10, 0.5, 1, false), P("q", "Suavizado", 1, 50, 1, 9)] },
  { kind: "chandelier", category: "Tendencia", name: "Chandelier Exit", short: "CHANDELIER", description: "Stop largo = máximo − ATR × multiplicador; stop corto = mínimo + ATR × multiplicador.", pane: false, params: [P("length", "Periodo", 2, 200, 1, 22), P("mult", "Multiplicador", 0.5, 10, 0.5, 3, false)] },
  { kind: "vstop", category: "Tendencia", name: "Volatility Stop", short: "VSTOP", description: "Stop que solo avanza a favor de la tendencia, basado en ATR.", pane: false, params: [P("length", "Periodo", 2, 200, 1, 20), P("mult", "Multiplicador", 0.5, 10, 0.5, 2, false)] },
  { kind: "asi", category: "Tendencia", name: "Accumulative Swing Index", short: "ASI", description: "Índice acumulado de swings de Wilder.", pane: true, params: [P("limite", "Límite %", 0.05, 20, 0.05, 0.5, false)] },
  { kind: "pivot", category: "Tendencia", name: "Puntos pivote estándar", short: "PIVOTE", description: "Pivote central y soportes/resistencias R1–R3 y S1–S3.", pane: false, params: [] },
  { kind: "pivot_fib", category: "Tendencia", name: "Puntos pivote Fibonacci", short: "PIVOTE FIB", description: "Pivote central con niveles a 0,382, 0,618 y 1 del rango previo.", pane: false, params: [] },
  { kind: "zigzag", category: "Tendencia", name: "Zig Zag", short: "ZIGZAG", description: "Une máximos y mínimos significativos según una desviación %.", pane: false, params: [P("desviacion", "Desviación %", 0.1, 50, 0.1, 5, false)] },

  // Osciladores
  { kind: "rsi", category: "Osciladores", name: "Índice de fuerza relativa", short: "RSI", description: "Oscilador 0–100 con sobrecompra (70) y sobreventa (30).", pane: true, params: [P("length", "Periodo", 2, 100, 1, 14)] },
  { kind: "macd", category: "Osciladores", name: "MACD", short: "MACD", description: "Diferencia entre dos EMAs, su señal y el histograma.", pane: true, params: [P("fast", "Rápida", 2, 100, 1, 12), P("slow", "Lenta", 3, 200, 1, 26), P("signal", "Señal", 2, 100, 1, 9)] },
  { kind: "stoch", category: "Osciladores", name: "Estocástico", short: "ESTOCÁSTICO", description: "%K suavizado y %D en el rango de N velas.", pane: true, params: [P("k", "%K", 1, 200, 1, 14), P("smoothK", "Suavizado K", 1, 50, 1, 3), P("d", "%D", 1, 50, 1, 3)] },
  { kind: "stoch_rsi", category: "Osciladores", name: "Estocástico RSI", short: "STOCH RSI", description: "Estocástico aplicado al RSI.", pane: true, params: [P("rsiLength", "RSI", 2, 100, 1, 14), P("stochLength", "Estocástico", 2, 100, 1, 14), P("k", "%K", 1, 50, 1, 3), P("d", "%D", 1, 50, 1, 3)] },
  { kind: "cci", category: "Osciladores", name: "Commodity Channel Index", short: "CCI", description: "Desviación del precio típico respecto a su media.", pane: true, params: [P("length", "Periodo", 2, 200, 1, 20)] },
  { kind: "wpr", category: "Osciladores", name: "Williams %R", short: "Williams %R", description: "Posición del cierre entre el máximo y el mínimo de N velas.", pane: true, params: [P("length", "Periodo", 2, 200, 1, 14)] },
  { kind: "cmo", category: "Osciladores", name: "Chande Momentum Oscillator", short: "CMO", description: "Momentum de subidas frente a bajadas (−100 a 100).", pane: true, params: [P("length", "Periodo", 2, 200, 1, 14)] },
  { kind: "mom", category: "Osciladores", name: "Momentum", short: "MOMENTUM", description: "Diferencia de cierre frente a hace N velas.", pane: true, params: [P("length", "Periodo", 2, 400, 1, 10)] },
  { kind: "roc", category: "Osciladores", name: "Rate of Change", short: "ROC", description: "Cambio porcentual del cierre frente a hace N velas.", pane: true, params: [P("length", "Periodo", 2, 400, 1, 9)] },
  { kind: "trix", category: "Osciladores", name: "TRIX", short: "TRIX", description: "Cambio porcentual de una triple EMA con su señal.", pane: true, params: [P("length", "Periodo", 2, 200, 1, 15), P("signal", "Señal", 2, 100, 1, 9)] },
  { kind: "ultimate", category: "Osciladores", name: "Ultimate Oscillator", short: "ULTIMATE", description: "Combina tres marcos temporales de presión compradora.", pane: true, params: [P("p1", "Periodo 1", 2, 100, 1, 7), P("p2", "Periodo 2", 2, 100, 1, 14), P("p3", "Periodo 3", 2, 200, 1, 28)] },
  { kind: "awesome", category: "Osciladores", name: "Awesome Oscillator", short: "AO", description: "SMA(5) − SMA(34) del precio medio (HL2).", pane: true, params: [P("fast", "Rápida", 2, 100, 1, 5), P("slow", "Lenta", 2, 200, 1, 34)] },
  { kind: "accelerator", category: "Osciladores", name: "Accelerator Oscillator", short: "AC", description: "AO menos su media de 5 periodos.", pane: true, params: [P("fast", "Rápida", 2, 100, 1, 5), P("slow", "Lenta", 2, 200, 1, 34), P("signal", "Señal", 2, 50, 1, 5)] },
  { kind: "fisher", category: "Osciladores", name: "Fisher Transform", short: "FISHER", description: "Transforma el precio en una distribución gaussiana.", pane: true, params: [P("length", "Periodo", 2, 100, 1, 9)] },
  { kind: "kst", category: "Osciladores", name: "Know Sure Thing", short: "KST", description: "Suma ponderada de cuatro ROC suavizados.", pane: true, params: [P("r1", "ROC 1", 2, 200, 1, 10), P("r2", "ROC 2", 2, 200, 1, 15), P("r3", "ROC 3", 2, 200, 1, 20), P("r4", "ROC 4", 2, 300, 1, 30), P("s1", "SMA 1", 2, 100, 1, 10), P("s2", "SMA 2", 2, 100, 1, 10), P("s3", "SMA 3", 2, 100, 1, 10), P("s4", "SMA 4", 2, 100, 1, 15), P("signal", "Señal", 2, 100, 1, 9)] },
  { kind: "klinger", category: "Osciladores", name: "Klinger Oscillator", short: "KLINGER", description: "Volumen y dirección del precio combinados con EMAs.", pane: true, params: [P("fast", "Rápida", 2, 200, 1, 34), P("slow", "Lenta", 2, 300, 1, 55), P("signal", "Señal", 2, 100, 1, 13)] },
  { kind: "rvi", category: "Osciladores", name: "Relative Vigor Index", short: "RVI", description: "Cierre menos apertura frente al rango de la vela.", pane: true, params: [P("length", "Periodo", 2, 100, 1, 10), P("signal", "Señal", 2, 50, 1, 4)] },
  { kind: "tsi", category: "Osciladores", name: "True Strength Indicator", short: "TSI", description: "Momentum doblemente suavizado con su señal.", pane: true, params: [P("long", "Largo", 2, 200, 1, 25), P("short", "Corto", 2, 100, 1, 13), P("signal", "Señal", 2, 100, 1, 13)] },
  { kind: "connors_rsi", category: "Osciladores", name: "Connors RSI", short: "CRSI", description: "Media de RSI(3), RSI de rachas y percentil del ROC.", pane: true, params: [P("rsi", "RSI", 2, 50, 1, 3), P("streak", "Racha", 2, 50, 1, 2), P("rank", "Rank", 10, 500, 1, 100)] },
  { kind: "ulcer", category: "Osciladores", name: "Ulcer Index", short: "ULCER", description: "Profundidad y duración de las caídas desde máximos recientes (0–100).", pane: true, params: [P("length", "Periodo", 2, 200, 1, 14)] },
  { kind: "adr", category: "Osciladores", name: "Average Day Range", short: "ADR", description: "Rango medio diario (máximo/mínimo − 1) en porcentaje.", pane: true, params: [P("length", "Periodo", 2, 200, 1, 14)] },
  { kind: "coppock", category: "Osciladores", name: "Coppock Curve", short: "COPPOCK", description: "WMA de la suma de dos ROC.", pane: true, params: [P("wma", "WMA", 2, 100, 1, 10), P("roc1", "ROC 1", 2, 200, 1, 14), P("roc2", "ROC 2", 2, 200, 1, 11)] },
  { kind: "dpo", category: "Osciladores", name: "Detrended Price Oscillator", short: "DPO", description: "Ciclo del precio eliminando la tendencia.", pane: true, params: [P("length", "Periodo", 2, 200, 1, 21)] },
  { kind: "price_osc", category: "Osciladores", name: "Price Oscillator", short: "PO", description: "Diferencia porcentual entre dos EMAs.", pane: true, params: [P("fast", "Rápida", 2, 100, 1, 12), P("slow", "Lenta", 2, 200, 1, 26)] },
  { kind: "bop", category: "Osciladores", name: "Balance of Power", short: "BOP", description: "Fuerza de compradores frente a vendedores por vela.", pane: true, params: [P("length", "Periodo", 1, 100, 1, 14)] },
  { kind: "smi", category: "Osciladores", name: "SMI Ergodic", short: "SMI", description: "Oscilador ergódico de Blau con señal.", pane: true, params: [P("length", "Periodo", 2, 100, 1, 5), P("smooth", "Suavizado", 1, 50, 1, 3), P("signal", "Señal", 1, 50, 1, 3)] },
  { kind: "chaikin_vol", category: "Osciladores", name: "Chaikin Volatility", short: "CHV", description: "Cambio porcentual de la EMA del rango.", pane: true, params: [P("length", "EMA", 2, 100, 1, 10), P("roc", "ROC", 2, 100, 1, 10)] },

  // Volumen
  { kind: "vwap", category: "Volumen", name: "VWAP", short: "VWAP", description: "Precio medio ponderado por volumen; en intradía reinicia cada sesión.", pane: false, params: [P("bandas", "Bandas σ", 0, 4, 0.25, 1, false)] },
  { kind: "obv", category: "Volumen", name: "On Balance Volume", short: "OBV", description: "Volumen acumulado sumando en subidas y restando en bajadas.", pane: true, params: [] },
  { kind: "mfi", category: "Volumen", name: "Money Flow Index", short: "MFI", description: "RSI ponderado por volumen (0–100).", pane: true, params: [P("length", "Periodo", 2, 200, 1, 14)] },
  { kind: "adl", category: "Volumen", name: "Acumulación/Distribución", short: "ADL", description: "Línea de acumulación y distribución de Chaikin.", pane: true, params: [] },
  { kind: "chaikin_osc", category: "Volumen", name: "Oscilador de Chaikin", short: "CHAIKIN", description: "EMA(3) − EMA(10) de la línea ADL.", pane: true, params: [P("fast", "Rápida", 2, 50, 1, 3), P("slow", "Lenta", 2, 100, 1, 10)] },
  { kind: "cmf", category: "Volumen", name: "Chaikin Money Flow", short: "CMF", description: "Flujo de dinero de N velas sobre el volumen total.", pane: true, params: [P("length", "Periodo", 2, 200, 1, 20)] },
  { kind: "eom", category: "Volumen", name: "Ease of Movement", short: "EOM", description: "Facilidad de movimiento del precio con el volumen.", pane: true, params: [P("length", "Periodo", 2, 200, 1, 14)] },
  { kind: "efi", category: "Volumen", name: "Elder's Force Index", short: "EFI", description: "Cambio de precio multiplicado por volumen, suavizado.", pane: true, params: [P("length", "Periodo", 2, 200, 1, 13)] },
  { kind: "pvt", category: "Volumen", name: "Price Volume Trend", short: "PVT", description: "Volumen acumulado según el cambio porcentual del cierre.", pane: true, params: [] },
  { kind: "net_volume", category: "Volumen", name: "Volumen neto", short: "NET VOL", description: "Volumen positivo en velas alcistas y negativo en bajistas.", pane: true, params: [] },
  { kind: "cvd", category: "Volumen", name: "Delta acumulado (CVD aprox.)", short: "CVD", description: "Suma acumulada del volumen de velas alcistas menos el de bajistas.", pane: true, params: [] },
  { kind: "nvi", category: "Volumen", name: "Negative Volume Index", short: "NVI", description: "Índice que solo varía en velas con menos volumen que la anterior.", pane: true, params: [] },
  { kind: "pvi", category: "Volumen", name: "Positive Volume Index", short: "PVI", description: "Índice que solo varía en velas con más volumen que la anterior.", pane: true, params: [] },
  { kind: "volume", category: "Volumen", name: "Volumen", short: "VOLUMEN", description: "Volumen negociado en cada vela.", pane: true, params: [] },
  { kind: "volume_osc", category: "Volumen", name: "Volume Oscillator", short: "VOL OSC", description: "Diferencia porcentual entre dos medias de volumen.", pane: true, params: [P("short", "Corta", 2, 100, 1, 5), P("long", "Larga", 2, 200, 1, 10)] },

  // Otros
  { kind: "avg_price", category: "Otros", name: "Precio medio", short: "AVG", description: "Media de apertura, máximo, mínimo y cierre.", pane: false, params: [] },
  { kind: "typical_price", category: "Otros", name: "Precio típico", short: "HLC3", description: "(máximo + mínimo + cierre) / 3.", pane: false, params: [] },
  { kind: "median_price", category: "Otros", name: "Precio mediano", short: "HL2", description: "(máximo + mínimo) / 2.", pane: false, params: [] },
];

export function indicatorMeta(kind: IndicatorKind): IndicatorMeta {
  return INDICATOR_META.find((meta) => meta.kind === kind) ?? INDICATOR_META[0];
}

function defaultParams(meta: IndicatorMeta): Record<string, number | string> {
  const params: Record<string, number | string> = {};
  for (const param of meta.params) params[param.key] = param.default;
  return params;
}

export function defaultIndicator(kind: IndicatorKind, id: string): IndicatorConfig {
  const meta = indicatorMeta(kind);
  return { id, kind, params: defaultParams(meta), enabled: true };
}

function paramValue(config: IndicatorConfig, key: string): number {
  const meta = indicatorMeta(config.kind);
  const def = meta.params.find((param) => param.key === key);
  const raw = config.params[key];
  const fallback = typeof def?.default === "number" ? def.default : 1;
  const value = typeof raw === "number" && Number.isFinite(raw) ? raw : fallback;
  const clamped = Math.min(def?.max ?? 1000, Math.max(def?.min ?? 1, value));
  return def?.integer ? Math.round(clamped) : clamped;
}

/** Valor de un parámetro de tipo desplegable; si falta o no es válido, usa el de por defecto. */
function selectValue(config: IndicatorConfig, key: string): string {
  const meta = indicatorMeta(config.kind);
  const def = meta.params.find((param) => param.key === key);
  const options = def?.options ?? [];
  const fallback = typeof def?.default === "string" ? def.default : (options[0] ?? "");
  const raw = config.params[key];
  return typeof raw === "string" && options.includes(raw) ? raw : fallback;
}

function colorValue(config: IndicatorConfig, key: string): string {
  const meta = indicatorMeta(config.kind);
  const def = meta.params.find((param) => param.key === key);
  const fallback =
    typeof def?.default === "string" && HEX_COLOR.test(def.default) ? def.default.toUpperCase() : "#FFFFFF";
  const raw = config.params[key];
  return typeof raw === "string" && HEX_COLOR.test(raw) ? raw.toUpperCase() : fallback;
}

const TITLE_OVERRIDES: Partial<Record<IndicatorKind, string>> = {
  boll: "Bollinger",
  vwap: "VWAP",
  guppy: "Guppy",
  pivot: "Pivote",
  pivot_fib: "Pivote Fib",
  weeks52: "52 semanas",
  cvd: "CVD",
  ulcer: "Ulcer",
  adr: "ADR",
  vstop: "VStop",
  chandelier: "Chandelier",
  lupown: "LPWN",
  lpwn_overlay: "MULTI LPWN",
  liq_heatmap: "Liq. Heatmap",
  pro_divergence: "Div. Pro",
};

/** Indicadores cuyo título solo resume ciertos parámetros (el resto se edita en el diálogo). */
const TITLE_PARAMS: Partial<Record<IndicatorKind, string[]>> = {
  lupown: ["lengthM", "length", "multKC", "scale"],
  lpwn_overlay: ["ma1", "ma2", "ma3", "ma4"],
  liq_heatmap: ["width"],
  pro_divergence: ["leftBars", "rightBars", "minScore"],
};

export function indicatorTitle(config: IndicatorConfig): string {
  const meta = indicatorMeta(config.kind);
  const override = TITLE_OVERRIDES[config.kind];
  if (meta.params.length === 0) return override ?? meta.short;
  if (config.kind === "vwap") return "VWAP";
  const only = TITLE_PARAMS[config.kind];
  const ordered = only
    ? only
        .map((key) => meta.params.find((param) => param.key === key))
        .filter((param): param is IndicatorParamMeta => Boolean(param))
    : meta.params;
  const values = ordered
    .filter((param) => !param.color && !param.boolean && !param.options)
    .map((param) => {
      const raw = config.params[param.key];
      const fallback = typeof param.default === "number" ? param.default : 0;
      const value = typeof raw === "number" && Number.isFinite(raw) ? raw : fallback;
      return param.integer ? String(Math.round(value)) : String(Math.round(value * 1000) / 1000);
    })
    .join(", ");
  const head = override ?? meta.short;
  return values.length > 0 ? `${head} ${values}` : head;
}

/* ------------------------------------------------------------------ */
/* Matemáticas de series (también las usa el mini-lenguaje de scripts) */
/* ------------------------------------------------------------------ */

function emptySeries(length: number): SeriesValues {
  return new Array<number | null>(length).fill(null);
}

export function smaSeries(values: SeriesValues, period: number): SeriesValues {
  const n = Math.max(1, Math.floor(period));
  const out = emptySeries(values.length);
  let sum = 0;
  let valid = 0;
  for (let i = 0; i < values.length; i += 1) {
    const value = values[i];
    const leaving = i >= n ? values[i - n] : null;
    if (leaving != null) {
      sum -= leaving;
      valid -= 1;
    }
    if (value != null) {
      sum += value;
      valid += 1;
    }
    if (i >= n - 1 && valid === n) out[i] = sum / n;
  }
  return out;
}

export function emaSeries(values: SeriesValues, period: number): SeriesValues {
  const n = Math.max(1, Math.floor(period));
  const out = emptySeries(values.length);
  const alpha = 2 / (n + 1);
  let seedSum = 0;
  let seedCount = 0;
  let previous: number | null = null;
  for (let i = 0; i < values.length; i += 1) {
    const value = values[i];
    if (value == null) continue;
    if (previous == null) {
      seedSum += value;
      seedCount += 1;
      if (seedCount === n) {
        previous = seedSum / n;
        out[i] = previous;
      }
      continue;
    }
    previous = (value - previous) * alpha + previous;
    out[i] = previous;
  }
  return out;
}

export function rsiSeries(values: SeriesValues, period: number): SeriesValues {
  const n = Math.max(1, Math.floor(period));
  const out = emptySeries(values.length);
  if (values.length <= n) return out;
  let avgGain = 0;
  let avgLoss = 0;
  let prev = values[0];
  for (let i = 1; i <= n; i += 1) {
    const value = values[i];
    if (value == null || prev == null) return out;
    const delta = value - prev;
    if (delta > 0) avgGain += delta;
    else avgLoss -= delta;
    prev = value;
  }
  avgGain /= n;
  avgLoss /= n;
  out[n] = avgLoss === 0 ? (avgGain === 0 ? 50 : 100) : 100 - 100 / (1 + avgGain / avgLoss);
  for (let i = n + 1; i < values.length; i += 1) {
    const value = values[i];
    const last = values[i - 1];
    if (value == null || last == null) continue;
    const delta = value - last;
    const gain = delta > 0 ? delta : 0;
    const loss = delta < 0 ? -delta : 0;
    avgGain = (avgGain * (n - 1) + gain) / n;
    avgLoss = (avgLoss * (n - 1) + loss) / n;
    out[i] = avgLoss === 0 ? (avgGain === 0 ? 50 : 100) : 100 - 100 / (1 + avgGain / avgLoss);
  }
  return out;
}

export function stdevSeries(values: SeriesValues, period: number): SeriesValues {
  const n = Math.max(1, Math.floor(period));
  const out = emptySeries(values.length);
  let sum = 0;
  let sumSq = 0;
  let valid = 0;
  for (let i = 0; i < values.length; i += 1) {
    const value = values[i];
    const leaving = i >= n ? values[i - n] : null;
    if (leaving != null) {
      sum -= leaving;
      sumSq -= leaving * leaving;
      valid -= 1;
    }
    if (value != null) {
      sum += value;
      sumSq += value * value;
      valid += 1;
    }
    if (i >= n - 1 && valid === n) {
      const mean = sum / n;
      out[i] = Math.sqrt(Math.max(0, sumSq / n - mean * mean));
    }
  }
  return out;
}

export function highestSeries(values: SeriesValues, period: number): SeriesValues {
  const n = Math.max(1, Math.floor(period));
  const out = emptySeries(values.length);
  for (let i = n - 1; i < values.length; i += 1) {
    let best: number | null = null;
    for (let j = i - n + 1; j <= i; j += 1) {
      const value = values[j];
      if (value == null) {
        best = null;
        break;
      }
      if (best == null || value > best) best = value;
    }
    out[i] = best;
  }
  return out;
}

export function lowestSeries(values: SeriesValues, period: number): SeriesValues {
  const n = Math.max(1, Math.floor(period));
  const out = emptySeries(values.length);
  for (let i = n - 1; i < values.length; i += 1) {
    let best: number | null = null;
    for (let j = i - n + 1; j <= i; j += 1) {
      const value = values[j];
      if (value == null) {
        best = null;
        break;
      }
      if (best == null || value < best) best = value;
    }
    out[i] = best;
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Indicadores integrados                                              */
/* ------------------------------------------------------------------ */

const PAL = {
  blue: "#3B82F6", amber: "#F59E0B", violet: "#A78BFA", cyan: "#22D3EE", pink: "#E879F9",
  green: "#34D399", red: "#F87171", slate: "#94A3B8", lime: "#A3E635", orange: "#FB923C",
  sky: "#38BDF8", rose: "#FB7185", teal: "#2DD4BF", yellow: "#FDE047",
};

const LEVEL = (price: number) => ({ price, color: "rgba(255,255,255,0.12)" });
const RSI_LEVELS: PriceLineSpec[] = [
  { price: 70, color: "rgba(239,68,68,0.35)" },
  { price: 50, color: "rgba(255,255,255,0.10)" },
  { price: 30, color: "rgba(34,197,94,0.35)" },
];

function zip(a: SeriesValues, b: SeriesValues, fn: (x: number, y: number) => number): SeriesValues {
  const out = emptySeries(Math.min(a.length, b.length));
  for (let i = 0; i < out.length; i += 1) {
    const x = a[i];
    const y = b[i];
    if (x != null && y != null && Number.isFinite(x) && Number.isFinite(y)) out[i] = fn(x, y);
  }
  return out;
}

function mapS(values: SeriesValues, fn: (x: number) => number): SeriesValues {
  return values.map((x) => (x != null && Number.isFinite(x) ? fn(x) : null));
}

function rmaSeries(values: SeriesValues, period: number): SeriesValues {
  const p = Math.max(1, Math.floor(period));
  const out = emptySeries(values.length);
  let sum = 0;
  let count = 0;
  let previous: number | null = null;
  for (let i = 0; i < values.length; i += 1) {
    const x = values[i];
    if (x == null || !Number.isFinite(x)) continue;
    if (previous == null) {
      sum += x;
      count += 1;
      if (count === p) {
        previous = sum / p;
        out[i] = previous;
      }
      continue;
    }
    previous = (previous * (p - 1) + x) / p;
    out[i] = previous;
  }
  return out;
}

function wmaSeries(values: SeriesValues, period: number): SeriesValues {
  const p = Math.max(1, Math.floor(period));
  const out = emptySeries(values.length);
  const denom = (p * (p + 1)) / 2;
  for (let i = p - 1; i < values.length; i += 1) {
    let sum = 0;
    let ok = true;
    for (let k = 0; k < p; k += 1) {
      const x = values[i - k];
      if (x == null || !Number.isFinite(x)) {
        ok = false;
        break;
      }
      sum += x * (p - k);
    }
    if (ok) out[i] = sum / denom;
  }
  return out;
}

function almaSeries(values: SeriesValues, period: number, offset: number, sigma: number): SeriesValues {
  const p = Math.max(1, Math.floor(period));
  const m = offset * (p - 1);
  const s = p / Math.max(0.5, sigma);
  const weights: number[] = [];
  let total = 0;
  for (let i = 0; i < p; i += 1) {
    const w = Math.exp(-((i - m) ** 2) / (2 * s * s));
    weights.push(w);
    total += w;
  }
  const out = emptySeries(values.length);
  for (let i = p - 1; i < values.length; i += 1) {
    let sum = 0;
    let ok = true;
    for (let k = 0; k < p; k += 1) {
      const x = values[i - (p - 1) + k];
      if (x == null || !Number.isFinite(x)) {
        ok = false;
        break;
      }
      sum += x * weights[k];
    }
    if (ok && total > 0) out[i] = sum / total;
  }
  return out;
}

function trSeries(high: SeriesValues, low: SeriesValues, close: SeriesValues): SeriesValues {
  const out = emptySeries(close.length);
  for (let i = 0; i < close.length; i += 1) {
    const h = high[i];
    const l = low[i];
    if (h == null || l == null) continue;
    const prev = i > 0 ? close[i - 1] : null;
    out[i] = prev == null ? h - l : Math.max(h - l, Math.abs(h - prev), Math.abs(l - prev));
  }
  return out;
}

function atrSeries(high: SeriesValues, low: SeriesValues, close: SeriesValues, period: number): SeriesValues {
  return rmaSeries(trSeries(high, low, close), period);
}

function rocSeries(values: SeriesValues, period: number): SeriesValues {
  const p = Math.max(1, Math.floor(period));
  const out = emptySeries(values.length);
  for (let i = p; i < values.length; i += 1) {
    const a = values[i];
    const b = values[i - p];
    if (a != null && b != null && b !== 0) out[i] = ((a - b) / b) * 100;
  }
  return out;
}

function rollingSumSeries(values: SeriesValues, period: number): SeriesValues {
  const p = Math.max(1, Math.floor(period));
  const out = emptySeries(values.length);
  for (let i = p - 1; i < values.length; i += 1) {
    let sum = 0;
    let ok = true;
    for (let k = i - p + 1; k <= i; k += 1) {
      const x = values[k];
      if (x == null || !Number.isFinite(x)) {
        ok = false;
        break;
      }
      sum += x;
    }
    if (ok) out[i] = sum;
  }
  return out;
}

function percentRankSeries(values: SeriesValues, period: number): SeriesValues {
  const p = Math.max(1, Math.floor(period));
  const out = emptySeries(values.length);
  for (let i = p; i < values.length; i += 1) {
    const current = values[i];
    if (current == null) continue;
    let lower = 0;
    let total = 0;
    let ok = true;
    for (let k = i - p; k < i; k += 1) {
      const x = values[k];
      if (x == null) {
        ok = false;
        break;
      }
      total += 1;
      if (x < current) lower += 1;
    }
    if (ok && total > 0) out[i] = (lower / total) * 100;
  }
  return out;
}

function linreg(values: SeriesValues, period: number) {
  const p = Math.max(2, Math.floor(period));
  const line = emptySeries(values.length);
  const slope = emptySeries(values.length);
  const se = emptySeries(values.length);
  for (let i = p - 1; i < values.length; i += 1) {
    let sumX = 0;
    let sumY = 0;
    let sumXX = 0;
    let sumXY = 0;
    let ok = true;
    for (let k = 0; k < p; k += 1) {
      const y = values[i - p + 1 + k];
      if (y == null || !Number.isFinite(y)) {
        ok = false;
        break;
      }
      sumX += k;
      sumY += y;
      sumXX += k * k;
      sumXY += k * y;
    }
    if (!ok) continue;
    const denom = p * sumXX - sumX * sumX;
    if (denom === 0) continue;
    const b = (p * sumXY - sumX * sumY) / denom;
    const a = (sumY - b * sumX) / p;
    line[i] = a + b * (p - 1);
    slope[i] = b;
    let sse = 0;
    for (let k = 0; k < p; k += 1) {
      const y = values[i - p + 1 + k] as number;
      const e = y - (a + b * k);
      sse += e * e;
    }
    se[i] = p > 2 ? Math.sqrt(sse / (p - 2)) : 0;
  }
  return { line, slope, se };
}

function Ls(
  key: string,
  title: string,
  color: string,
  values: SeriesValues,
  extra: Partial<LineSpec> = {},
): LineSpec {
  return { key, title, color, values, kind: "line", pane: "main", format: "price", ...extra };
}

function Hs(
  key: string,
  title: string,
  color: string,
  values: SeriesValues,
  extra: Partial<LineSpec> = {},
): LineSpec {
  return { key, title, color, values, kind: "histogram", pane: "pane", format: "plain", ...extra };
}

/* ------------------------------------------------------------------ */
/* Multi-estrategias LPWN (Lupown)                                     */
/* ------------------------------------------------------------------ */

function lupownLines(config: IndicatorConfig, bars: ChartBar[]): LineSpec[] {
  const n = bars.length;
  if (n === 0) return [];
  const CL: number[] = bars.map((bar) => bar.close);
  const OP: number[] = bars.map((bar) => bar.open);
  const HI: number[] = bars.map((bar) => bar.high);
  const LO: number[] = bars.map((bar) => bar.low);
  const VOL: number[] = bars.map((bar) => bar.volume);
  const HL2: number[] = bars.map((bar) => (bar.high + bar.low) / 2);
  const HLC3: number[] = bars.map((bar) => (bar.high + bar.low + bar.close) / 3);
  const OHLC4: number[] = bars.map(
    (bar) => (bar.open + bar.high + bar.low + bar.close) / 4,
  );

  const v = (key: string) => paramValue(config, key);
  const enabled = (key: string) => v(key) >= 0.5;
  const PANE = { pane: "pane" as const, format: "plain" as const };
  const comm = (x: number | null | undefined): x is number => x != null && Number.isFinite(x);
  const clean = (values: SeriesValues): SeriesValues =>
    values.map((x) => (comm(x) ? x : null));

  const col = (key: string) => colorValue(config, key);
  const lengthM = Math.round(v("lengthM"));
  const length = Math.round(v("length"));
  const multKC = v("multKC");
  const scale = Math.max(1, v("scale"));
  const szWidth = Math.round(v("szWidth"));
  const adxLen = Math.round(v("adxLen"));
  const keyLevel = v("keyLevel");
  const adxWidth = Math.round(v("adxWidth"));
  const diWidth = Math.round(v("diWidth"));
  const rsiLen = Math.round(v("rsiLen"));
  const rsiApart = v("rsiApart");
  const rsiOver = v("rsiOver");
  const rsiUnder = v("rsiUnder");
  const rsiWidth = Math.round(v("rsiWidth"));

  const lines: LineSpec[] = [];

  /* Squeeze Momentum (LazyBear): linreg(close − avg(avg(highest, lowest), sma), lengthM, 0) */
  const midline = zip(highestSeries(HI, lengthM), lowestSeries(LO, lengthM), (h, l) => (h + l) / 2);
  const avgM = zip(midline, smaSeries(CL, lengthM), (a, b) => (a + b) / 2);
  const sz = linreg(zip(CL, avgM, (c, a) => c - a), lengthM).line;

  // ni = máximo acumulado del Squeeze (biggest() en el Pine original). Se usa |ni| para
  // que la escala no se invierta si todo el histórico de momentum fuera negativo.
  const ni: SeriesValues = emptySeries(n);
  let runningMax: number | null = null;
  for (let i = 0; i < n; i += 1) {
    const value = sz[i];
    if (comm(value)) runningMax = runningMax == null ? value : Math.max(runningMax, value);
    ni[i] = runningMax;
  }
  const unitAt = (i: number): number => {
    const value = ni[i];
    return comm(value) && value !== 0 ? Math.abs(value) / scale : 0;
  };

  const szColors: Array<string | null> = new Array<string | null>(n).fill(null);
  for (let i = 0; i < n; i += 1) {
    const value = sz[i];
    if (!comm(value)) continue;
    const previous = sz[i - 1];
    const rising = !comm(previous) || value >= previous;
    if (value >= 0) szColors[i] = rising ? col("szUpStrongC") : col("szUpWeakC");
    else szColors[i] = rising ? col("szDownWeakC") : col("szDownStrongC");
  }
  if (enabled("showSqueeze")) {
    lines.push(
      Ls("lpwn-sqz", "Squeeze Mom.", col("szUpStrongC"), sz, {
        ...PANE,
        kind: "area",
        colors: szColors,
        width: szWidth,
        fillTop: 0.92,
        fillBottom: 0.92,
        showLast: true,
        digits: 2,
      }),
    );
  }

  /* Estado de compresión: cruces en cero (comprimido, expandido o neutro) */
  if (enabled("showSqzState")) {
    const basis = smaSeries(CL, length);
    const bbDev = mapS(stdevSeries(CL, length), (d) => multKC * d);
    const upperBB = zip(basis, bbDev, (b, d) => b + d);
    const lowerBB = zip(basis, bbDev, (b, d) => b - d);
    const rangeAvg = smaSeries(trSeries(HI, LO, CL), length);
    const upperKC = zip(basis, rangeAvg, (m, r) => m + r * multKC);
    const lowerKC = zip(basis, rangeAvg, (m, r) => m - r * multKC);
    const squeezeCross = emptySeries(n);
    const squeezeColors: Array<string | null> = new Array<string | null>(n).fill(null);
    for (let i = 0; i < n; i += 1) {
      const lb = lowerBB[i];
      const ub = upperBB[i];
      const lk = lowerKC[i];
      const uk = upperKC[i];
      if (!comm(lb) || !comm(ub) || !comm(lk) || !comm(uk)) continue;
      const sqzOn = lb > lk && ub < uk;
      const sqzOff = lb < lk && ub > uk;
      squeezeCross[i] = 0;
      squeezeColors[i] = sqzOn ? col("sqzOnC") : sqzOff ? col("sqzOffC") : col("sqzMidC");
    }
    if (squeezeColors.some((color) => color != null)) {
      lines.push(
        Ls("lpwn-sqz-state", "Estado de compresión", col("sqzMidC"), squeezeCross, {
          ...PANE,
          dots: true,
          dotRadius: 2,
          colors: squeezeColors,
          aux: true,
        }),
      );
    }
  }

  /* ADX con escala: (ADX − nivel) × ni/scale × 2; blanco si sube, gris si baja */
  if (enabled("showAdx")) {
    const tr = trSeries(HI, LO, CL);
    const plusDm = emptySeries(n);
    const minusDm = emptySeries(n);
    for (let i = 1; i < n; i += 1) {
      const up = HI[i] - HI[i - 1];
      const down = LO[i - 1] - LO[i];
      plusDm[i] = up > down && up > 0 ? up : 0;
      minusDm[i] = down > up && down > 0 ? down : 0;
    }
    const trSmooth = rmaSeries(tr, adxLen);
    const diPlus = zip(rmaSeries(plusDm, adxLen), trSmooth, (p, t) => (t > 0 ? (100 * p) / t : 0));
    const diMinus = zip(rmaSeries(minusDm, adxLen), trSmooth, (m, t) => (t > 0 ? (100 * m) / t : 0));
    const dx = zip(diPlus, diMinus, (p, m) => (p + m > 0 ? (100 * Math.abs(p - m)) / (p + m) : 0));
    const adxValue = rmaSeries(dx, adxLen);
    const adxScaled = emptySeries(n);
    const adxColors: Array<string | null> = new Array<string | null>(n).fill(null);
    const diPlusScaled = emptySeries(n);
    const diMinusScaled = emptySeries(n);
    for (let i = 0; i < n; i += 1) {
      const value = adxValue[i];
      const unit = unitAt(i);
      if (!comm(value) || unit === 0) continue;
      adxScaled[i] = (value - keyLevel) * unit * 2;
      const previous = adxValue[i - 1];
      adxColors[i] = comm(previous) && value <= previous ? col("adxDownC") : col("adxUpC");
      const plus = diPlus[i];
      const minus = diMinus[i];
      if (comm(plus)) diPlusScaled[i] = (plus - keyLevel) * unit * 2;
      if (comm(minus)) diMinusScaled[i] = (minus - keyLevel) * unit * 2;
    }
    lines.push(
      Ls("lpwn-adx", "ADX", col("adxUpC"), adxScaled, {
        ...PANE,
        width: adxWidth,
        colors: adxColors,
        digits: 2,
      }),
    );
    if (enabled("showDi")) {
      lines.push(
        Ls("lpwn-di-plus", "+DI", col("diPlusC"), diPlusScaled, {
          ...PANE,
          width: diWidth,
          aux: true,
          digits: 2,
        }),
      );
      lines.push(
        Ls("lpwn-di-minus", "−DI", col("diMinusC"), diMinusScaled, {
          ...PANE,
          width: diWidth,
          aux: true,
          digits: 2,
        }),
      );
    }
  }

  /* RSI: (RSI + separación) × ni/scale; verde ≤ 30, rojo ≥ 70, magenta en zona media */
  const rsiScaled = emptySeries(n);
  if (enabled("showRsi")) {
    const rsi = rsiSeries(CL, rsiLen);
    const rsiColors: Array<string | null> = new Array<string | null>(n).fill(null);
    for (let i = 0; i < n; i += 1) {
      const value = rsi[i];
      const unit = unitAt(i);
      if (!comm(value) || unit === 0) continue;
      rsiScaled[i] = (value + rsiApart) * unit;
      rsiColors[i] =
        value <= rsiUnder ? col("rsiUnderC") : value >= rsiOver ? col("rsiOverC") : col("rsiMidC");
    }
    lines.push(
      Ls("lpwn-rsi", "RSI", col("rsiMidC"), rsiScaled, {
        ...PANE,
        width: rsiWidth,
        colors: rsiColors,
        digits: 2,
      }),
    );
    if (enabled("rsiBands")) {
      const rsiBand = (level: number): SeriesValues => {
        const out = emptySeries(n);
        for (let i = 0; i < n; i += 1) {
          const unit = unitAt(i);
          if (unit > 0) out[i] = (level + rsiApart) * unit;
        }
        return out;
      };
      const bandMid = (rsiUnder + rsiOver) / 2;
      if (enabled("rsiBg")) {
        // Fondo púrpura entre las bandas (fill(band1, band0, color.purple, transp=90) del Pine).
        lines.push(
          Ls("lpwn-rsi-bg", "Fondo RSI", "rgba(156,39,176,0.14)", rsiBand(rsiOver), {
            ...PANE,
            kind: "band",
            lower: rsiBand(rsiUnder),
            aux: true,
          }),
        );
      }
      lines.push(
        Ls("lpwn-rsi-up", `Banda ${rsiOver}`, "rgba(255,255,255,0.42)", rsiBand(rsiOver), {
          ...PANE,
          width: 1,
          dashed: true,
          aux: true,
        }),
        Ls("lpwn-rsi-mid", `Banda ${Math.round(bandMid)}`, "rgba(255,255,255,0.26)", rsiBand(bandMid), {
          ...PANE,
          width: 1,
          dashed: true,
          aux: true,
        }),
        Ls("lpwn-rsi-low", `Banda ${rsiUnder}`, "rgba(255,255,255,0.42)", rsiBand(rsiUnder), {
          ...PANE,
          width: 1,
          dashed: true,
          aux: true,
        }),
      );
    }
  } else if (enabled("showRsi2")) {
    // Con el RSI oculto, el script pinta la divergencia RSI rápida − lenta desplazada.
    const rsi2Fast = Math.round(v("rsi2Fast"));
    const rsi2Slow = Math.round(v("rsi2Slow"));
    const rsi2Width = Math.round(v("rsi2Width"));
    const fast = rsiSeries(CL, rsi2Fast);
    const slow = rsiSeries(CL, rsi2Slow);
    const values = emptySeries(n);
    const colors: Array<string | null> = new Array<string | null>(n).fill(null);
    for (let i = 0; i < n; i += 1) {
      const f = fast[i];
      const s = slow[i];
      const unit = unitAt(i);
      if (!comm(f) || !comm(s) || unit === 0) continue;
      const divergence = f - s;
      values[i] = (divergence + 70) * unit;
      colors[i] = divergence > 0 ? col("rsi2UpC") : col("rsi2DownC");
    }
    lines.push(
      Ls("lpwn-rsi-div", "Diverg. RSI", col("rsi2UpC"), values, {
        ...PANE,
        width: rsi2Width,
        colors,
        digits: 2,
      }),
    );
  }

  /* RSI + MFI (Cipher): sma(((close − open) / (high − low)) × 150, periodo) − línea cero, como área */
  if (enabled("showMfi")) {
    const mfiLen = Math.round(v("mfiLen"));
    const mfiLevel = v("mfiLevel");
    const mfiWidth = Math.round(v("mfiWidth"));
    const raw = emptySeries(n);
    for (let i = 0; i < n; i += 1) {
      const range = HI[i] - LO[i];
      if (!comm(range) || range === 0) continue;
      raw[i] = ((CL[i] - OP[i]) / range) * 150;
    }
    const avg = smaSeries(raw, mfiLen);
    const values = emptySeries(n);
    const colors: Array<string | null> = new Array<string | null>(n).fill(null);
    for (let i = 0; i < n; i += 1) {
      const value = avg[i];
      const unit = unitAt(i);
      if (!comm(value) || unit === 0) continue;
      const osc = value - mfiLevel;
      values[i] = osc * unit;
      colors[i] = osc >= 0 ? col("mfiUpC") : col("mfiDownC");
    }
    lines.push(
      Ls("lpwn-mfi", "RSI+MFI", col("mfiUpC"), values, {
        ...PANE,
        kind: "area",
        colors,
        width: mfiWidth,
        fillTop: 0.26,
        fillBottom: 0.26,
        digits: 2,
      }),
    );
  }

  /* Cipher (WaveTrend): puntos sobre el Squeeze cuando la onda cruza cero */
  if (enabled("showCipher")) {
    const cipherChannel = Math.round(v("cipherChannel"));
    const cipherAverage = Math.round(v("cipherAverage"));
    const cipherSmooth = Math.round(v("cipherSmooth"));
    const esa = emaSeries(HLC3, cipherChannel);
    const dw = emaSeries(zip(HLC3, esa, (a, e) => Math.abs(a - e)), cipherChannel);
    const ci = clean(
      zip(
        zip(HLC3, esa, (a, e) => a - e),
        dw,
        (num, den) => (den !== 0 ? num / (0.015 * den) : NaN),
      ),
    );
    const tci = emaSeries(ci, cipherAverage);
    const wt2 = smaSeries(tci, cipherSmooth);
    const wave = zip(tci, wt2, (a, b) => a - b);
    const values = emptySeries(n);
    const colors: Array<string | null> = new Array<string | null>(n).fill(null);
    for (let i = 1; i < n; i += 1) {
      const current = wave[i];
      const previous = wave[i - 1];
      const base = sz[i];
      if (!comm(current) || !comm(previous) || !comm(base)) continue;
      const crossed = (previous <= 0 && current > 0) || (previous >= 0 && current < 0);
      if (!crossed) continue;
      values[i] = base;
      colors[i] = current >= 0 ? col("cipherUpC") : col("cipherDownC");
    }
    lines.push(
      Ls("lpwn-cipher", "Cipher", col("cipherUpC"), values, {
        ...PANE,
        dots: true,
        dotRadius: v("cipherDot"),
        colors,
        aux: true,
      }),
    );
  }

  /* Divergencias de pivotes (izquierda 1, derecha 1, rango configurable de velas) */
  if (enabled("showDiv")) {
    const divRange = Math.round(v("divRange"));
    const divDot = v("divDot");
    const addDivergences = (key: string, title: string, osc: SeriesValues) => {
      const values = emptySeries(n);
      const colors: Array<string | null> = new Array<string | null>(n).fill(null);
      let prevLowIdx = -1;
      let prevLowOsc = 0;
      let prevHighIdx = -1;
      let prevHighOsc = 0;
      for (let i = 2; i < n; i += 1) {
        const c = i - 1;
        const center = osc[c];
        const left = osc[c - 1];
        const right = osc[i];
        if (!comm(center) || !comm(left) || !comm(right)) continue;
        if (center < left && center < right) {
          if (prevLowIdx >= 0) {
            const gap = c - prevLowIdx - 1;
            if (gap >= 1 && gap <= divRange) {
              const oscHigher = center > prevLowOsc;
              const oscLower = center < prevLowOsc;
              const priceLower = LO[c] < LO[prevLowIdx];
              const priceHigher = LO[c] > LO[prevLowIdx];
              if (priceLower && oscHigher) {
                values[c] = center;
                colors[c] = col("divUpC");
              } else if (priceHigher && oscLower) {
                values[c] = center;
                colors[c] = col("divUpWeakC");
              }
            }
          }
          prevLowIdx = c;
          prevLowOsc = center;
        }
        if (center > left && center > right) {
          if (prevHighIdx >= 0) {
            const gap = c - prevHighIdx - 1;
            if (gap >= 1 && gap <= divRange) {
              const oscLower = center < prevHighOsc;
              const oscHigher = center > prevHighOsc;
              const priceHigher = HI[c] > HI[prevHighIdx];
              const priceLower = HI[c] < HI[prevHighIdx];
              if (priceHigher && oscLower) {
                values[c] = center;
                colors[c] = col("divDownC");
              } else if (priceLower && oscHigher) {
                values[c] = center;
                colors[c] = col("divDownWeakC");
              }
            }
          }
          prevHighIdx = c;
          prevHighOsc = center;
        }
      }
      if (colors.some((color) => color != null)) {
        lines.push(
          Ls(key, title, "#FFFFFF", values, {
            ...PANE,
            dots: true,
            dotRadius: divDot,
            colors,
            aux: true,
          }),
        );
      }
    };
    addDivergences("lpwn-div-sz", "Divergencias Squeeze", sz);
    if (enabled("showRsi")) addDivergences("lpwn-div-rsi", "Divergencias RSI", rsiScaled);
  }

  /* ----- Módulos opcionales (apagados por defecto, como en el script original) ----- */

  if (enabled("showStoch")) {
    const stochK = Math.round(v("stochK"));
    const stochSmooth = Math.round(v("stochSmooth"));
    const stochOver = v("stochOver");
    const stochUnder = v("stochUnder");
    const stochWidth = Math.round(v("stochWidth"));
    const hh = highestSeries(HI, stochK);
    const ll = lowestSeries(LO, stochK);
    const k = emptySeries(n);
    for (let i = 0; i < n; i += 1) {
      const top = hh[i];
      const bot = ll[i];
      if (!comm(top) || !comm(bot) || top === bot) continue;
      k[i] = (100 * (CL[i] - bot)) / (top - bot);
    }
    const d = smaSeries(k, stochSmooth);
    const kScaled = emptySeries(n);
    const dScaled = emptySeries(n);
    const upBand = emptySeries(n);
    const lowBand = emptySeries(n);
    for (let i = 0; i < n; i += 1) {
      const unit = unitAt(i);
      if (unit === 0) continue;
      const kv = k[i];
      if (comm(kv)) kScaled[i] = kv * unit;
      const dv = d[i];
      if (comm(dv)) dScaled[i] = dv * unit;
      upBand[i] = stochOver * unit;
      lowBand[i] = stochUnder * unit;
    }
    lines.push(
      Ls("lpwn-stoch-k", "%K", col("stochKC"), kScaled, {
        ...PANE,
        width: stochWidth,
        digits: 2,
      }),
      Ls("lpwn-stoch-d", "%D", col("stochDC"), dScaled, {
        ...PANE,
        width: stochWidth,
        digits: 2,
        showLast: false,
      }),
      Ls("lpwn-stoch-up", `Banda ${stochOver}`, "rgba(255,255,255,0.28)", upBand, {
        ...PANE,
        width: 1,
        dashed: true,
        aux: true,
      }),
      Ls("lpwn-stoch-low", `Banda ${stochUnder}`, "rgba(255,255,255,0.28)", lowBand, {
        ...PANE,
        width: 1,
        dashed: true,
        aux: true,
      }),
    );
  }

  if (enabled("showAo")) {
    const aoFast = Math.round(v("aoFast"));
    const aoSlow = Math.max(aoFast + 1, Math.round(v("aoSlow")));
    const aoWidth = Math.round(v("aoWidth"));
    const ao = zip(smaSeries(HL2, aoFast), smaSeries(HL2, aoSlow), (a, b) => a - b);
    const farAO = -30;
    const values = emptySeries(n);
    const colors: Array<string | null> = new Array<string | null>(n).fill(null);
    const baseLine = emptySeries(n);
    for (let i = 0; i < n; i += 1) {
      const value = ao[i];
      const unit = unitAt(i);
      if (!comm(value) || unit === 0) continue;
      values[i] = value + farAO * unit;
      baseLine[i] = farAO * unit;
      const previous = ao[i - 1];
      if (value >= 0) {
        colors[i] = comm(previous) && previous < value ? col("aoUpC") : col("aoUpSoftC");
      } else {
        colors[i] = comm(previous) && previous < value ? col("aoDownSoftC") : col("aoDownC");
      }
    }
    lines.push(
      Ls("lpwn-ao-fill", "Relleno AO", "rgba(255,255,255,0.08)", values, {
        ...PANE,
        kind: "band",
        lower: baseLine,
        colors: colors.map((color) => (color ? hexAlpha(color, 0.1) : null)),
        aux: true,
      }),
      Ls("lpwn-ao", "AO", col("aoUpC"), values, {
        ...PANE,
        width: aoWidth,
        colors,
        digits: 2,
      }),
      Ls("lpwn-ao-band", "Nivel AO", "rgba(255,255,255,0.32)", baseLine, {
        ...PANE,
        width: 1,
        dashed: true,
        aux: true,
      }),
    );
  }

  if (enabled("showMacd")) {
    const macdFast = Math.round(v("macdFast"));
    const macdSlow = Math.max(macdFast + 1, Math.round(v("macdSlow")));
    const macdSignalLen = Math.round(v("macdSignal"));
    const macdWidth = Math.round(v("macdWidth"));
    const fast = emaSeries(CL, macdFast);
    const slow = emaSeries(CL, macdSlow);
    const macd1 = zip(fast, slow, (a, b) => a - b);
    const signal = emaSeries(macd1, macdSignalLen);
    const hist = zip(macd1, signal, (a, b) => a - b);
    const macdF = -30;
    const macdScale = v("macdScale");
    const values = emptySeries(n);
    const colors: Array<string | null> = new Array<string | null>(n).fill(null);
    const baseLine = emptySeries(n);
    for (let i = 0; i < n; i += 1) {
      const value = hist[i];
      const unit = unitAt(i);
      if (!comm(value) || unit === 0) continue;
      values[i] = value * macdScale + macdF * unit;
      baseLine[i] = macdF * unit;
      const previous = hist[i - 1];
      if (value >= 0) {
        colors[i] = comm(previous) && previous < value ? col("macdUpC") : col("macdUpSoftC");
      } else {
        colors[i] = comm(previous) && previous < value ? col("macdDownSoftC") : col("macdDownC");
      }
    }
    lines.push(
      Ls("lpwn-macd-fill", "Relleno MACD", "rgba(255,255,255,0.08)", values, {
        ...PANE,
        kind: "band",
        lower: baseLine,
        colors: colors.map((color) => (color ? hexAlpha(color, 0.1) : null)),
        aux: true,
      }),
      Ls("lpwn-macd", "MACD histor.", col("macdUpC"), values, {
        ...PANE,
        width: macdWidth,
        colors,
        digits: 2,
      }),
      Ls("lpwn-macd-band", "Nivel MACD", "rgba(255,255,255,0.32)", baseLine, {
        ...PANE,
        width: 1,
        dashed: true,
        aux: true,
      }),
    );
    if (enabled("showMacdLines")) {
      const macdLineWidth = Math.round(v("macdLineWidth"));
      const macdLine = emptySeries(n);
      const signalLine = emptySeries(n);
      const lineColors: Array<string | null> = new Array<string | null>(n).fill(null);
      for (let i = 0; i < n; i += 1) {
        const unit = unitAt(i);
        if (unit === 0) continue;
        const m = macd1[i];
        const s = signal[i];
        if (comm(m)) macdLine[i] = m * macdScale + macdF * unit;
        if (comm(s)) signalLine[i] = s * macdScale + macdF * unit;
        if (comm(m) && comm(s)) {
          lineColors[i] = m > s ? col("macdLineUpC") : col("macdLineDownC");
        }
      }
      lines.push(
        Ls("lpwn-macd-line", "MACD", col("macdLineUpC"), macdLine, {
          ...PANE,
          width: macdLineWidth,
          colors: lineColors,
          digits: 2,
          showLast: false,
        }),
        Ls("lpwn-macd-signal", "Señal", col("macdSignalC"), signalLine, {
          ...PANE,
          width: macdLineWidth,
          digits: 2,
          showLast: false,
        }),
      );
    }
  }

  if (enabled("showKoncorde")) {
    const expLen = Math.round(v("kSmooth"));
    const kRange = Math.round(v("kRange"));
    const kScale = Math.max(1, v("kScale"));
    const kWidth = Math.round(v("kWidth"));
    const buildPviNvi = (negative: boolean): SeriesValues => {
      const out = emptySeries(n);
      let acc = 1000;
      if (n > 0) out[0] = acc;
      for (let i = 1; i < n; i += 1) {
        const c = CL[i];
        const pc = CL[i - 1];
        const vol = VOL[i];
        const pv = VOL[i - 1];
        if (!comm(c) || !comm(pc) || !comm(vol) || !comm(pv)) {
          out[i] = acc;
          continue;
        }
        const change = negative ? vol < pv : vol > pv;
        if (change && pc !== 0) acc *= 1 + (c - pc) / pc;
        out[i] = acc;
      }
      return out;
    };
    const oscOf = (series: SeriesValues, len: number): SeriesValues => {
      const m = emaSeries(series, expLen);
      const hi = highestSeries(m, len);
      const lo = lowestSeries(m, len);
      const out = emptySeries(n);
      for (let i = 0; i < n; i += 1) {
        const s = series[i];
        const mm = m[i];
        const h = hi[i];
        const l = lo[i];
        if (!comm(s) || !comm(mm) || !comm(h) || !comm(l) || h === l) continue;
        out[i] = ((s - mm) * 100) / (h - l);
      }
      return out;
    };
    const oscp = oscOf(buildPviNvi(false), kRange);
    const azulRaw = oscOf(buildPviNvi(true), kRange);
    const xmf = emptySeries(n);
    for (let i = 14; i < n; i += 1) {
      let positive = 0;
      let negative = 0;
      let ok = true;
      for (let k = i - 13; k <= i; k += 1) {
        const t = HLC3[k];
        const tp = HLC3[k - 1];
        const vol = VOL[k];
        if (!comm(t) || !comm(tp) || !comm(vol)) {
          ok = false;
          break;
        }
        const flow = t * vol;
        if (t > tp) positive += flow;
        else if (t < tp) negative += flow;
      }
      if (!ok) continue;
      xmf[i] = negative === 0 ? (positive === 0 ? 50 : 100) : 100 - 100 / (1 + positive / negative);
    }
    const basisT = smaSeries(OHLC4, 25);
    const devT = mapS(stdevSeries(OHLC4, 25), (d) => 2 * d);
    const bollOsc = clean(
      zip(
        zip(OHLC4, basisT, (p, b) => p - b),
        devT,
        (num, d) => (d !== 0 ? (num / (2 * d)) * 100 : NaN),
      ),
    );
    const xrsi = rsiSeries(OHLC4, 14);
    const ll21 = lowestSeries(LO, 21);
    const hh21 = highestSeries(HI, 21);
    const stocRaw = emptySeries(n);
    for (let i = 0; i < n; i += 1) {
      const tp = OHLC4[i];
      const l = ll21[i];
      const h = hh21[i];
      if (!comm(tp) || !comm(l) || !comm(h) || h === l) continue;
      stocRaw[i] = (100 * (tp - l)) / (h - l);
    }
    const stoc = smaSeries(stocRaw, 3);
    const marron = emptySeries(n);
    for (let i = 0; i < n; i += 1) {
      const a = xrsi[i];
      const b = xmf[i];
      const c = bollOsc[i];
      const d = stoc[i];
      if (!comm(a) || !comm(b) || !comm(c) || !comm(d)) continue;
      marron[i] = (a + b + c + d / 3) / 2;
    }
    const verde = zip(marron, oscp, (a, b) => a + b);
    const media = emaSeries(marron, expLen);
    const scaleK = kScale;
    const fark = -30;
    const scaleKLine = (series: SeriesValues): SeriesValues => {
      const out = emptySeries(n);
      for (let i = 0; i < n; i += 1) {
        const value = series[i];
        const unit = unitAt(i);
        if (!comm(value) || unit === 0) continue;
        out[i] = (value / scaleK + fark) * unit;
      }
      return out;
    };
    const baseLine = emptySeries(n);
    for (let i = 0; i < n; i += 1) {
      const unit = unitAt(i);
      if (unit > 0) baseLine[i] = fark * unit;
    }
    lines.push(
      Ls("lpwn-k-fill-marron", "Relleno Koncorde marrón", "rgba(255,204,153,0.28)", scaleKLine(marron), {
        ...PANE,
        kind: "band",
        lower: baseLine,
        aux: true,
      }),
      Ls("lpwn-k-fill-verde", "Relleno Koncorde verde", "rgba(102,255,102,0.28)", scaleKLine(verde), {
        ...PANE,
        kind: "band",
        lower: baseLine,
        aux: true,
      }),
      Ls("lpwn-k-fill-azul", "Relleno Koncorde azul", "rgba(0,255,255,0.24)", scaleKLine(azulRaw), {
        ...PANE,
        kind: "band",
        lower: baseLine,
        aux: true,
      }),
      Ls("lpwn-k-marron", "Koncorde marrón", col("kMarronC"), scaleKLine(marron), {
        ...PANE,
        width: kWidth,
        digits: 2,
      }),
      Ls("lpwn-k-verde", "Koncorde verde", col("kVerdeC"), scaleKLine(verde), {
        ...PANE,
        width: kWidth,
        digits: 2,
        showLast: false,
      }),
      Ls("lpwn-k-azul", "Koncorde azul", col("kAzulC"), scaleKLine(azulRaw), {
        ...PANE,
        width: Math.max(1, kWidth - 1),
        digits: 2,
        showLast: false,
      }),
      Ls("lpwn-k-media", "Koncorde media", col("kMediaC"), scaleKLine(media), {
        ...PANE,
        width: kWidth,
        digits: 2,
        showLast: false,
      }),
      Ls("lpwn-k-band", "Nivel Koncorde", "rgba(255,255,255,0.32)", baseLine, {
        ...PANE,
        width: 1,
        dashed: true,
        aux: true,
      }),
    );
    const diamonds = emptySeries(n);
    const diamondColors: Array<string | null> = new Array<string | null>(n).fill(null);
    for (let i = 1; i < n; i += 1) {
      const m0 = marron[i - 1];
      const m1 = marron[i];
      const e0 = media[i - 1];
      const e1 = media[i];
      const unit = unitAt(i);
      if (!comm(m0) || !comm(m1) || !comm(e0) || !comm(e1) || unit === 0) continue;
      if (m0 <= e0 && m1 > e1) {
        diamonds[i] = 30 * unit;
        diamondColors[i] = col("kDiamondUpC");
      } else if (m0 >= e0 && m1 < e1) {
        diamonds[i] = -30 * unit;
        diamondColors[i] = col("kDiamondDownC");
      }
    }
    if (diamondColors.some((color) => color != null)) {
      lines.push(
        Ls("lpwn-k-diamonds", "Diamantes Koncorde", col("kDiamondUpC"), diamonds, {
          ...PANE,
          dots: true,
          dotRadius: 3,
          colors: diamondColors,
          aux: true,
        }),
      );
    }
  }

  if (enabled("showCci")) {
    const cciLen = Math.round(v("cciLen"));
    const cciLevel = v("cciLevel");
    const cciWidth = Math.round(v("cciWidth"));
    const mean = smaSeries(CL, cciLen);
    const cci = emptySeries(n);
    for (let i = cciLen - 1; i < n; i += 1) {
      const current = mean[i];
      if (current == null) continue;
      let dev = 0;
      for (let k = i - cciLen + 1; k <= i; k += 1) dev += Math.abs(CL[k] - current);
      if (dev === 0) continue;
      cci[i] = (CL[i] - current) / (0.015 * (dev / cciLen));
    }
    const values = emptySeries(n);
    const upper = emptySeries(n);
    const lower = emptySeries(n);
    for (let i = 0; i < n; i += 1) {
      const value = cci[i];
      const unit = unitAt(i);
      if (unit === 0) continue;
      if (comm(value)) values[i] = value * unit * 0.3;
      upper[i] = cciLevel * unit * 0.3;
      lower[i] = -cciLevel * unit * 0.3;
    }
    lines.push(
      Ls("lpwn-cci", "CCI", col("cciC"), values, {
        ...PANE,
        width: cciWidth,
        digits: 2,
      }),
      Ls("lpwn-cci-up", `Banda CCI +${cciLevel}`, hexAlpha(col("cciC"), 0.5), upper, {
        ...PANE,
        width: 1,
        dashed: true,
        aux: true,
      }),
      Ls("lpwn-cci-low", `Banda CCI −${cciLevel}`, hexAlpha(col("cciC"), 0.5), lower, {
        ...PANE,
        width: 1,
        dashed: true,
        aux: true,
      }),
    );
  }

  if (enabled("showWhale")) {
    // xsa(src, len, wei): suma deslizante de len términos y suavizado (src·wei + out·(len−wei))/len.
    const xsa = (src: SeriesValues, len: number, wei: number): SeriesValues => {
      const out = emptySeries(n);
      let sumf = 0;
      let previous: number | null = null;
      for (let i = 0; i < n; i += 1) {
        const cur = src[i] ?? 0;
        const leaving = i - len >= 0 ? (src[i - len] ?? 0) : 0;
        sumf = sumf - leaving + cur;
        const lag = i - len >= 0 ? src[i - len] : null;
        const ma = lag == null ? null : sumf / len;
        if (previous == null) {
          if (ma != null) {
            previous = ma;
            out[i] = ma;
          }
        } else {
          previous = (cur * wei + previous * (len - wei)) / len;
          out[i] = previous;
        }
      }
      return out;
    };
    const var2 = emptySeries(n);
    for (let i = 0; i < n; i += 1) var2[i] = i > 0 ? LO[i - 1] : LO[i];
    const lowDiff = zip(LO, var2, (l, p) => l - p);
    const var3 = clean(
      zip(xsa(mapS(lowDiff, Math.abs), 3, 1), xsa(mapS(lowDiff, (d) => Math.max(d, 0)), 3, 1), (a, b) =>
        b !== 0 ? (a / b) * 100 : NaN,
      ),
    );
    // iff(close*1.2, var3*10, var3/10): close*1.2 es distinto de cero, así que siempre toma var3*10.
    const var4 = emaSeries(mapS(var3, (x) => x * 10), 3);
    const var5 = lowestSeries(LO, 30);
    const var6 = highestSeries(var4, 30);
    const var58 = lowestSeries(LO, 58);
    const raw = emptySeries(n);
    for (let i = 0; i < n; i += 1) {
      const v4 = var4[i];
      const v6 = var6[i];
      const v5 = var5[i];
      if (!comm(v4) || !comm(v6) || !comm(v5)) continue;
      raw[i] = LO[i] <= v5 ? (v4 + v6 * 2) / 2 : 0;
    }
    const var8 = emaSeries(raw, 3);
    const values = emptySeries(n);
    const colors: Array<string | null> = new Array<string | null>(n).fill(null);
    const whaleC = col("whaleC");
    for (let i = 0; i < n; i += 1) {
      const value = var8[i];
      const unit = unitAt(i);
      const v7 = comm(var58[i]) && var58[i] !== 0 ? 1 : 0;
      if (!comm(value) || unit === 0) continue;
      values[i] = (value / 618) * v7 * unit;
      colors[i] = hexAlpha(whaleC, 0.45);
    }
    lines.push(
      Ls("lpwn-whale", "Ballena", whaleC, values, {
        ...PANE,
        kind: "histogram",
        colors,
        aux: true,
      }),
    );
  }

  // En LPWN los valores son fracciones del máximo del Squeeze: la leyenda elige
  // los decimales según la magnitud en vez de redondear a 0,00.
  return lines.map((line) => ({ ...line, digits: undefined }));
}

/**
 * Etiqueta de estado del monitor de Lupown (la que TradingView pinta a la derecha
 * del panel): pendiente del ADX respecto al nivel clave, direccionalidad del
 * momentum y resumen combinado. Devuelve null si no es LPWN o no hay velas.
 */
function lpwnOverlayLines(config: IndicatorConfig, bars: ChartBar[]): LineSpec[] {
  const n = bars.length;
  if (n < 2) return [];
  const CL: number[] = bars.map((bar) => bar.close);
  const HI: number[] = bars.map((bar) => bar.high);
  const LO: number[] = bars.map((bar) => bar.low);
  const VOL: number[] = bars.map((bar) => bar.volume);
  const HLC3: number[] = bars.map((bar) => (bar.high + bar.low + bar.close) / 3);
  const OHLC4: number[] = bars.map((bar) => (bar.open + bar.high + bar.low + bar.close) / 4);
  const v = (key: string) => paramValue(config, key);
  const sel = (key: string) => selectValue(config, key);
  const col = (key: string) => colorValue(config, key);
  const on = (key: string) => v(key) >= 0.5;
  const comm = (x: number | null | undefined): x is number => x != null && Number.isFinite(x);
  const lines: LineSpec[] = [];
  const markers: OverlayMarker[] = [];
  const empty = () => emptySeries(n);

  /* ----- Tipos de media del Pine (ma(MAType, MASource, MAPeriod)) ----- */
  const shiftSeries = (src: SeriesValues, off: number): SeriesValues => {
    const out = empty();
    for (let i = 0; i < n; i += 1) {
      const j = i + off;
      if (j >= 0 && j < n) out[j] = src[i];
    }
    return out;
  };
  const hmaOf = (src: SeriesValues, period: number): SeriesValues => {
    const half = wmaSeries(src, Math.max(1, Math.floor(period / 2)));
    const full = wmaSeries(src, period);
    const raw = zip(half, full, (a, b) => 2 * a - b);
    return wmaSeries(raw, Math.max(1, Math.round(Math.sqrt(period))));
  };
  const vwmaOf = (src: SeriesValues, period: number): SeriesValues => {
    const pv = zip(src, VOL, (x, vol) => x * vol);
    const num = rollingSumSeries(pv, period);
    const den = rollingSumSeries(VOL, period);
    return zip(num, den, (a, b) => (b !== 0 ? a / b : NaN));
  };
  const kamaOf = (src: SeriesValues, period: number): SeriesValues => {
    const fastK = 0.666;
    const slowK = 0.645;
    const out = empty();
    let prev = 0;
    for (let i = 0; i < n; i += 1) {
      const x = src[i];
      if (!comm(x) || i < period || !comm(src[i - period])) continue;
      const signal = Math.abs(x - (src[i - period] as number));
      let noise = 0;
      let ok = true;
      for (let k = 0; k < period; k += 1) {
        const d = i - k;
        const a = src[d];
        const b = src[d - 1];
        if (!comm(a) || !comm(b)) {
          ok = false;
          break;
        }
        noise += Math.abs(a - b);
      }
      if (!ok) continue;
      const effr = noise !== 0 ? signal / noise : 1;
      const sc = Math.pow(effr * (fastK - slowK) + slowK, 2);
      prev = prev + sc * (x - prev);
      out[i] = prev;
    }
    return out;
  };
  const swmaOf = (src: SeriesValues): SeriesValues => {
    const out = empty();
    for (let i = 3; i < n; i += 1) {
      const a = src[i];
      const b = src[i - 1];
      const c = src[i - 2];
      const d = src[i - 3];
      if (!comm(a) || !comm(b) || !comm(c) || !comm(d)) continue;
      out[i] = (a + 2 * b + 2 * c + d) / 6;
    }
    return out;
  };
  const maOf = (type: string, src: SeriesValues, period: number): SeriesValues => {
    const p = Math.max(1, Math.round(period));
    if (type === "SMA") return smaSeries(src, p);
    if (type === "WMA") return wmaSeries(src, p);
    if (type === "LSMA") return linreg(src, p).line;
    if (type === "ALMA") return almaSeries(src, p, 6, 0.85);
    if (type === "HMA") return hmaOf(src, p);
    if (type === "KAMA") return kamaOf(src, p);
    if (type === "RMA") return rmaSeries(src, p);
    if (type === "DEMA") {
      const e1 = emaSeries(src, p);
      return zip(e1, emaSeries(e1, p), (a, b) => 2 * a - b);
    }
    if (type === "TEMA") {
      const e1 = emaSeries(src, p);
      const e2 = emaSeries(e1, p);
      const e3 = emaSeries(e2, p);
      return zip(zip(e1, e2, (a, b) => 3 * a - 3 * b), e3, (a, b) => a + b);
    }
    if (type === "VWMA") return vwmaOf(src, p);
    if (type === "SWMA") return swmaOf(src);
    if (type === "Wild") {
      const out = empty();
      let prev = 0;
      for (let i = 0; i < n; i += 1) {
        const x = src[i];
        if (!comm(x)) continue;
        prev = prev + (x - prev) / p;
        out[i] = prev;
      }
      return out;
    }
    return emaSeries(src, p);
  };

  /* ----- Medias móviles (show_Emas) ----- */
  const showEmas = on("showEmas");
  const t1 = maOf(sel("t1"), CL, v("ma1"));
  const t2 = maOf(sel("t2"), CL, v("ma2"));
  const t3 = maOf(sel("t3"), CL, v("ma3"));
  const t4 = maOf(sel("t4"), CL, v("ma4"));
  const st = on("st");
  const trendUp = (i: number) => comm(t3[i]) && comm(t4[i]) && (t3[i] as number) >= (t4[i] as number);
  if (showEmas || st) {
    const trendColors = (src: SeriesValues): Array<string | null> => {
      if (!st) return new Array<string | null>(n).fill(null);
      return src.map((x, i) => (!comm(x) ? null : trendUp(i) ? "#00FF00" : "#FF0000"));
    };
    const c1 = col("c1");
    const c2 = col("c2");
    const c3 = col("c3");
    const c4 = col("c4");
    if (showEmas) {
      lines.push(
        Ls("ov-ma1", `MA ${v("ma1")}`, c1, t1, { width: 1 }),
        Ls("ov-ma2", `MA ${v("ma2")}`, c2, t2, { width: 2 }),
        Ls("ov-ma3", `MA ${v("ma3")}`, c3, t3, {
          width: 1,
          ...(st ? { colors: trendColors(t3) } : {}),
        }),
        Ls("ov-ma4", `MA ${v("ma4")}`, c4, t4, {
          width: 3,
          ...(st ? { colors: trendColors(t4) } : {}),
        }),
      );
    }
  }

  /* ----- Cruces EMA (bgcolor) ----- */
  const crossed = (a: SeriesValues, b: SeriesValues, i: number): boolean => {
    if (i < 1) return false;
    const a0 = a[i - 1];
    const b0 = b[i - 1];
    const a1 = a[i];
    const b1 = b[i];
    if (!comm(a0) || !comm(b0) || !comm(a1) || !comm(b1)) return false;
    return (a0 < b0 && a1 > b1) || (a0 > b0 && a1 < b1);
  };
  {
    const tints: Array<{ index: number; color: string }> = [];
    const ec12 = on("ec12");
    const ec13 = on("ec13");
    const ec23 = on("ec23");
    const ec24 = on("ec24");
    if (on("showCross") && (ec12 || ec13 || ec23 || ec24)) {
      for (let i = 1; i < n; i += 1) {
        if (ec12 && crossed(t1, t2, i)) tints.push({ index: i, color: hexAlpha("#FF0000", 0.12) });
        if (ec13 && crossed(t1, t3, i)) tints.push({ index: i, color: hexAlpha("#008000", 0.12) });
        if (ec23 && crossed(t2, t3, i)) tints.push({ index: i, color: hexAlpha("#800080", 0.12) });
        if (ec24 && crossed(t2, t4, i)) tints.push({ index: i, color: hexAlpha("#FFEB3B", 0.12) });
      }
      if (tints.length > 0) {
        lines.push({
          key: "ov-cross",
          title: "Cruces EMA",
          color: "#888888",
          values: empty(),
          kind: "line",
          pane: "main",
          format: "price",
          aux: true,
          tints,
        });
      }
    }
  }

  /* ----- ShowTrend: relleno MA1–MA2 y triángulos de entrada ----- */
  if (st) {
    if (showEmas) lines.push({
      key: "ov-trend-fill",
      title: "Relleno tendencia",
      color: "rgba(128,128,128,0.25)",
      values: t1,
      kind: "band",
      pane: "main",
      format: "price",
      lower: t2,
      aux: true,
    });
    for (let i = 1; i < n; i += 1) {
      if (!comm(t3[i]) || !comm(t4[i])) continue;
      if (trendUp(i)) {
        markers.push({ index: i, text: "", color: "#00FF00", shape: "arrowUp", position: "belowBar" });
      } else {
        markers.push({ index: i, text: "", color: "#FF0000", shape: "arrowDown", position: "aboveBar" });
      }
    }
  }

  /* ----- Squeeze Momentum + ADX (base de señales TL y divergencias) ----- */
  const szLen = 20;
  const midline = zip(highestSeries(HI, szLen), lowestSeries(LO, szLen), (h, l) => (h + l) / 2);
  const avgM = zip(midline, smaSeries(CL, szLen), (a, b) => (a + b) / 2);
  const sz = linreg(zip(CL, avgM, (c, a) => c - a), szLen).line;
  const tr = trSeries(HI, LO, CL);
  const plusDm = empty();
  const minusDm = empty();
  for (let i = 1; i < n; i += 1) {
    const up = HI[i] - HI[i - 1];
    const down = LO[i - 1] - LO[i];
    plusDm[i] = up > down && up > 0 ? up : 0;
    minusDm[i] = down > up && down > 0 ? down : 0;
  }
  const trSmooth = rmaSeries(tr, 14);
  const diPlus = zip(rmaSeries(plusDm, 14), trSmooth, (p, t) => (t > 0 ? (100 * p) / t : 0));
  const diMinus = zip(rmaSeries(minusDm, 14), trSmooth, (m, t) => (t > 0 ? (100 * m) / t : 0));
  const dx = zip(diPlus, diMinus, (p, m) => (p + m > 0 ? (100 * Math.abs(p - m)) / (p + m) : 0));
  const adx = rmaSeries(dx, 14);
  const phFound = (s: SeriesValues, i: number): boolean => {
    if (i < 2 || i >= n) return false;
    const piv = s[i - 1];
    const left = s[i - 2];
    const right = s[i];
    return comm(piv) && comm(left) && comm(right) && piv > left && piv > right;
  };
  const plFound = (s: SeriesValues, i: number): boolean => {
    if (i < 2 || i >= n) return false;
    const piv = s[i - 1];
    const left = s[i - 2];
    const right = s[i];
    return comm(piv) && comm(left) && comm(right) && piv < left && piv < right;
  };

  /* ----- Señales Buy/Sell TL (pivotes de sz y ADX) ----- */
  if (on("showTl")) {
    for (let i = 2; i < n; i += 1) {
      const szNow = sz[i];
      const szPrev = sz[i - 1];
      const adxNow = adx[i];
      const adxPrev = adx[i - 1];
      if (!comm(szNow) || !comm(szPrev) || !comm(adxNow) || !comm(adxPrev)) continue;
      const buy =
        (plFound(sz, i) && adxNow < adxPrev) ||
        (phFound(adx, i) && szNow >= szPrev && szNow < 0);
      const sell =
        (phFound(sz, i) && adxNow < adxPrev) ||
        (phFound(adx, i) && szNow < szPrev && szNow > 0);
      if (buy) {
        markers.push({ index: i, text: "Buy", color: "#00C853", shape: "square", position: "belowBar" });
      }
      if (sell) {
        markers.push({ index: i, text: "Sell", color: "#FF5252", shape: "square", position: "aboveBar" });
      }
    }
  }

  /* ----- Señales Koncorde (cruce de marrón con su media) ----- */
  if (on("showTlK")) {
    const expLen = 15;
    const xmf = empty();
    for (let i = 14; i < n; i += 1) {
      let positive = 0;
      let negative = 0;
      let ok = true;
      for (let k = i - 13; k <= i; k += 1) {
        const t = HLC3[k];
        const tp = HLC3[k - 1];
        const vol = VOL[k];
        if (!comm(t) || !comm(tp) || !comm(vol)) {
          ok = false;
          break;
        }
        const flow = t * vol;
        if (t > tp) positive += flow;
        else if (t < tp) negative += flow;
      }
      if (!ok) continue;
      xmf[i] = negative === 0 ? (positive === 0 ? 50 : 100) : 100 - 100 / (1 + positive / negative);
    }
    const basisT = smaSeries(OHLC4, 25);
    const devT = mapS(stdevSeries(OHLC4, 25), (d) => 2 * d);
    const bollOsc = zip(
      zip(OHLC4, basisT, (p, b) => p - b),
      devT,
      (num, d) => (d !== 0 ? (num / (2 * d)) * 100 : NaN),
    );
    const xrsi = rsiSeries(OHLC4, 14);
    const ll21 = lowestSeries(LO, 21);
    const hh21 = highestSeries(HI, 21);
    const stocRaw = empty();
    for (let i = 0; i < n; i += 1) {
      const tp = OHLC4[i];
      const l = ll21[i];
      const h = hh21[i];
      if (!comm(tp) || !comm(l) || !comm(h) || h === l) continue;
      stocRaw[i] = (100 * (tp - l)) / (h - l);
    }
    const stoc = smaSeries(stocRaw, 3);
    const marron = empty();
    for (let i = 0; i < n; i += 1) {
      const a = xrsi[i];
      const b = xmf[i];
      const c = bollOsc[i];
      const d = stoc[i];
      if (!comm(a) || !comm(b) || !comm(c) || !comm(d)) continue;
      marron[i] = (a + b + c + d / 3) / 2;
    }
    const media = emaSeries(marron, expLen);
    for (let i = 1; i < n; i += 1) {
      const m0 = marron[i - 1];
      const m1 = marron[i];
      const e0 = media[i - 1];
      const e1 = media[i];
      if (!comm(m0) || !comm(m1) || !comm(e0) || !comm(e1)) continue;
      if (m0 <= e0 && m1 > e1) {
        markers.push({ index: i, text: "Buy", color: "#00E676", shape: "arrowUp", position: "belowBar" });
      } else if (m0 >= e0 && m1 < e1) {
        markers.push({ index: i, text: "Sell", color: "#FF5252", shape: "arrowDown", position: "aboveBar" });
      }
    }
  }

  /* ----- Ballena / ballena invertida (blackcat1404) ----- */
  if (on("showWhale") || on("showWhaleInv")) {
    const whaleLen = Math.max(5, Math.round(v("whaleLen")));
    const xsa = (src: SeriesValues, len: number, wei: number): SeriesValues => {
      const out = empty();
      const sumf = empty();
      for (let i = 0; i < n; i += 1) {
        const s = src[i];
        if (!comm(s)) continue;
        const back = i >= len ? src[i - len] : null;
        const prevSum = i > 0 && comm(sumf[i - 1]) ? (sumf[i - 1] as number) : 0;
        sumf[i] = prevSum - (comm(back) ? back : 0) + s;
        const ma = i >= len && comm(back) ? (sumf[i] as number) / len : null;
        const prevOut = i > 0 ? out[i - 1] : null;
        out[i] = comm(prevOut) && comm(ma) ? (s * wei + (prevOut as number) * (len - wei)) / len : ma;
      }
      return out;
    };
    const whaleSeries = (isHigh: boolean): SeriesValues => {
      const src = isHigh ? HI : LO;
      const prev = empty();
      for (let i = 1; i < n; i += 1) prev[i] = src[i - 1];
      const absDiff = empty();
      const upDiff = empty();
      for (let i = 0; i < n; i += 1) {
        const a = src[i];
        const b = prev[i];
        if (!comm(a) || !comm(b)) continue;
        absDiff[i] = Math.abs(a - b);
        upDiff[i] = Math.max(a - b, 0);
      }
      const den = xsa(upDiff, 3, 1);
      const num = xsa(absDiff, 3, 1);
      const var3 = zip(num, den, (a, b) => (b !== 0 ? (a / b) * 100 : NaN));
      const var4 = emaSeries(mapS(var3, (x) => x * 10), 3);
      const var5 = isHigh ? highestSeries(HI, whaleLen) : lowestSeries(LO, whaleLen);
      const var6 = isHigh ? lowestSeries(var4, whaleLen) : highestSeries(var4, whaleLen);
      const pumpRaw = empty();
      for (let i = 0; i < n; i += 1) {
        const cond = isHigh
          ? comm(var5[i]) && comm(HI[i]) && (HI[i] as number) >= (var5[i] as number)
          : comm(var5[i]) && comm(LO[i]) && (LO[i] as number) <= (var5[i] as number);
        const a = var4[i];
        const b = var6[i];
        if (!cond || !comm(a) || !comm(b)) continue;
        pumpRaw[i] = (a + b * 2) / 2;
      }
      return emaSeries(pumpRaw, 3);
    };
    if (on("showWhale")) {
      const w = whaleSeries(false);
      for (let i = 2; i < n; i += 1) {
        if (phFound(w, i)) {
          markers.push({ index: i, text: "Ballena", color: "#2962FF", shape: "arrowUp", position: "belowBar" });
        }
      }
    }
    if (on("showWhaleInv")) {
      const w = whaleSeries(true);
      for (let i = 2; i < n; i += 1) {
        if (phFound(w, i)) {
          markers.push({ index: i, text: "Invert", color: "#EF4444", shape: "arrowDown", position: "aboveBar" });
        }
      }
    }
  }

  /* ----- Heikin Buy/Sell (cruce de TMA sobre OHLC4 y HLC3) ----- */
  if (on("showHbs")) {
    const len = Math.max(1, Math.round(v("hbsLen")));
    const haC = empty();
    let prevOpen = 0;
    for (let i = 0; i < n; i += 1) {
      const s = OHLC4[i];
      const open = (s + prevOpen) / 2;
      haC[i] = (OHLC4[i] + open + Math.max(HI[i], open) + Math.min(LO[i], open)) / 4;
      prevOpen = open;
    }
    const tmaOf = (src: SeriesValues): SeriesValues => {
      const e1 = emaSeries(src, len);
      const e2 = emaSeries(e1, len);
      const e3 = emaSeries(e2, len);
      return zip(zip(e1, e2, (a, b) => 3 * a - 3 * b), e3, (a, b) => a + b);
    };
    const tma1 = tmaOf(haC);
    const yasin = zip(tma1, tmaOf(tma1), (a, b) => a + (a - b));
    const tma3 = tmaOf(HLC3);
    const yasin1 = zip(tma3, tmaOf(tma3), (a, b) => a + (a - b));
    let lastSignal = 0;
    for (let i = 1; i < n; i += 1) {
      const m0 = yasin1[i - 1];
      const m1 = yasin1[i];
      const k0 = yasin[i - 1];
      const k1 = yasin[i];
      if (!comm(m0) || !comm(m1) || !comm(k0) || !comm(k1)) continue;
      const longCond = m1 > k1 && m0 <= k0;
      const shortCond = m1 < k1 && m0 >= k0;
      const prev = lastSignal;
      const longFinal = longCond && (prev === 0 || prev === -1);
      const shortFinal = shortCond && (prev === 0 || prev === 1);
      if (longFinal) {
        markers.push({ index: i, text: "BUY", color: "#2962FF", shape: "arrowUp", position: "belowBar" });
      }
      if (shortFinal) {
        markers.push({ index: i, text: "SELL", color: "#EF4444", shape: "arrowDown", position: "aboveBar" });
      }
      lastSignal = longFinal ? 1 : shortFinal ? -1 : prev;
    }
  }

  /* ----- VWAP de sesión ----- */
  if (on("showVwap")) {
    const values = empty();
    let sumPV = 0;
    let sumV = 0;
    let lastDay: number | null = null;
    for (let i = 0; i < n; i += 1) {
      const day = Math.floor(Number(bars[i].time) / 86400);
      if (day !== lastDay) {
        sumPV = 0;
        sumV = 0;
        lastDay = day;
      }
      const tp = HLC3[i];
      const vol = VOL[i];
      if (comm(tp) && comm(vol)) {
        sumPV += tp * vol;
        sumV += vol;
      }
      values[i] = sumV > 0 ? sumPV / sumV : null;
    }
    lines.push(Ls("ov-vwap", "VWAP", "#FFFF1F", values, { width: 2 }));
  }

  /* ----- Parabolic SAR ----- */
  if (on("showPs")) {
    const start = v("psarStart");
    const inc = v("psarInc");
    const max = v("psarMax");
    const values = empty();
    let up = true;
    let af = start;
    let ep = HI[0];
    let sar = LO[0];
    values[0] = sar;
    for (let i = 1; i < n; i += 1) {
      sar = sar + af * (ep - sar);
      if (up) {
        sar = Math.min(sar, LO[i - 1], i >= 2 ? LO[i - 2] : LO[i - 1]);
        if (LO[i] < sar) {
          up = false;
          sar = ep;
          ep = LO[i];
          af = start;
        } else if (HI[i] > ep) {
          ep = HI[i];
          af = Math.min(max, af + inc);
        }
      } else {
        sar = Math.max(sar, HI[i - 1], i >= 2 ? HI[i - 2] : HI[i - 1]);
        if (HI[i] > sar) {
          up = true;
          sar = ep;
          ep = HI[i];
          af = start;
        } else if (LO[i] < ep) {
          ep = LO[i];
          af = Math.min(max, af + inc);
        }
      }
      values[i] = sar;
    }
    lines.push(Ls("ov-psar", "PSAR", "#2962FF", values, { dots: true, dotRadius: 3, aux: true }));
  }

  /* ----- Bollinger ----- */
  if (on("showBB")) {
    const len = Math.round(v("bbLen"));
    const mult = v("bbMult");
    const offset = Math.round(v("bbOffset"));
    const basis = smaSeries(CL, len);
    const dev = mapS(stdevSeries(CL, len), (d) => mult * d);
    const upper = zip(basis, dev, (b, d) => b + d);
    const lower = zip(basis, dev, (b, d) => b - d);
    const basisS = shiftSeries(basis, offset);
    const upperS = shiftSeries(upper, offset);
    const lowerS = shiftSeries(lower, offset);
    lines.push(
      {
        key: "ov-bb-fill",
        title: "Relleno Bollinger",
        color: "rgba(255,205,222,0.10)",
        values: upperS,
        kind: "band",
        pane: "main",
        format: "price",
        lower: lowerS,
        aux: true,
      },
      Ls("ov-bb-upper", "Bollinger Upper", "#FF0059", upperS, { width: 1, aux: true }),
      Ls("ov-bb-basis", "Bollinger Basis", "#919191", basisS, { width: 1, aux: true }),
      Ls("ov-bb-lower", "Bollinger Lower", "#FF0059", lowerS, { width: 1, aux: true }),
    );
  }

  /* ----- ATR Stops (línea escalón) ----- */
  if (on("showAtr")) {
    const len = Math.round(v("atrLen"));
    const mult = v("atrMult");
    const atr = atrSeries(HI, LO, CL, len);
    const shortStop = zip(CL, atr, (c, a) => c + a * mult);
    const longStop = zip(CL, atr, (c, a) => c - a * mult);
    lines.push(
      Ls("ov-atr-short", "Short Stop Loss", "#808080", shortStop, { width: 1, step: true, aux: true }),
      Ls("ov-atr-long", "Long Stop Loss", "#808080", longStop, { width: 1, step: true, aux: true }),
    );
  }

  /* ----- Ichimoku ----- */
  if (on("showIch")) {
    const tenkanLen = Math.max(1, Math.round(v("ichTenkan")));
    const kijunLen = Math.max(1, Math.round(v("ichKijun")));
    const spanBLen = Math.max(1, Math.round(v("ichSpanB")));
    const chikouLen = Math.max(1, Math.round(v("ichChikou")));
    const donchian = (len: number): SeriesValues =>
      zip(highestSeries(HI, len), lowestSeries(LO, len), (h, l) => (h + l) / 2);
    const tenkan = donchian(tenkanLen);
    const kijun = donchian(kijunLen);
    const spanB = donchian(spanBLen);
    const spanA = zip(tenkan, kijun, (a, b) => (a + b) / 2);
    const forwardOffset = chikouLen - 1;
    const spanAS = shiftSeries(spanA, forwardOffset);
    const spanBS = shiftSeries(spanB, forwardOffset);
    const chikou = shiftSeries(CL, -chikouLen + 1);
    const kumoColors: Array<string | null> = spanAS.map((a, i) => {
      const b = spanBS[i];
      if (!comm(a) || !comm(b)) return null;
      return (a as number) > (b as number) ? hexAlpha("#006400", 0.3) : hexAlpha("#8B0000", 0.3);
    });
    lines.push(
      {
        key: "ov-ich-kumo",
        title: "Kumo",
        color: "rgba(0,100,0,0.3)",
        values: spanAS,
        kind: "band",
        pane: "main",
        format: "price",
        lower: spanBS,
        colors: kumoColors,
        aux: true,
      },
      Ls("ov-ich-tenkan", "Tenkan", "#006400", tenkan, { width: 1, aux: true }),
      Ls("ov-ich-kijun", "Kijun", "#8B0000", kijun, { width: 1, aux: true }),
      Ls("ov-ich-chikou", "Chikou", "#F57F17", chikou, { width: 2, aux: true }),
    );
  }

  /* ----- Divergencias del Squeeze Momentum ----- */
  if (on("showDiv")) {
    const lows = empty();
    const highs = empty();
    const lowColors: Array<string | null> = new Array<string | null>(n).fill(null);
    const highColors: Array<string | null> = new Array<string | null>(n).fill(null);
    const bullC = "#1BFF00";
    const hiddenBullC = "#A4FF99";
    const bearC = "#FF0000";
    const hiddenBearC = "#FF9E9E";
    let lastLowPivot = -1;
    let lastLowValue = 0;
    let lastLowPrice = 0;
    let lastHighPivot = -1;
    let lastHighValue = 0;
    let lastHighPrice = 0;
    for (let i = 2; i < n; i += 1) {
      if (plFound(sz, i)) {
        const pivot = i - 1;
        const value = sz[pivot];
        if (!comm(value)) continue;
        if (lastLowPivot >= 0) {
          const dist = i - lastLowPivot;
          const inRange = dist >= 1 && dist <= 60;
          const priceLL = LO[pivot] < lastLowPrice;
          const priceHL = LO[pivot] > lastLowPrice;
          const oscHL = value > lastLowValue;
          const oscLL = value < lastLowValue;
          if (inRange && priceLL && oscHL) {
            lows[pivot] = LO[pivot];
            lowColors[pivot] = bullC;
          } else if (inRange && priceHL && oscLL) {
            lows[pivot] = LO[pivot];
            lowColors[pivot] = hiddenBullC;
          }
        }
        lastLowPivot = i;
        lastLowValue = value;
        lastLowPrice = LO[pivot];
      }
      if (phFound(sz, i)) {
        const pivot = i - 1;
        const value = sz[pivot];
        if (!comm(value)) continue;
        if (lastHighPivot >= 0) {
          const dist = i - lastHighPivot;
          const inRange = dist >= 1 && dist <= 60;
          const priceHH = HI[pivot] > lastHighPrice;
          const priceLH = HI[pivot] < lastHighPrice;
          const oscLH = value < lastHighValue;
          const oscHH = value > lastHighValue;
          if (inRange && priceHH && oscLH) {
            highs[pivot] = HI[pivot];
            highColors[pivot] = bearC;
          } else if (inRange && priceLH && oscHH) {
            highs[pivot] = HI[pivot];
            highColors[pivot] = hiddenBearC;
          }
        }
        lastHighPivot = i;
        lastHighValue = value;
        lastHighPrice = HI[pivot];
      }
    }
    if (lowColors.some((c) => c != null)) {
      lines.push(
        Ls("ov-div-bull", "Divergencia alcista", bullC, lows, {
          dots: true,
          dotRadius: 3.5,
          colors: lowColors,
          aux: true,
        }),
      );
    }
    if (highColors.some((c) => c != null)) {
      lines.push(
        Ls("ov-div-bear", "Divergencia bajista", bearC, highs, {
          dots: true,
          dotRadius: 3.5,
          colors: highColors,
          aux: true,
        }),
      );
    }
  }

  /* ----- Nadaraya-Watson (bandas + señales en las últimas `ventana` velas) ----- */
  if (on("showNadaraya") || on("showNada")) {
    const win = Math.min(n, Math.max(10, Math.round(v("nadaLen"))));
    const h = v("nadaH");
    const multn = v("nadaMult");
    const src = CL;
    const startIndex = n - win;
    const ys: number[] = [];
    let sumE = 0;
    for (let i = 0; i < win; i += 1) {
      let sum = 0;
      let sumW = 0;
      for (let j = 0; j < win; j += 1) {
        const w = Math.exp(-((i - j) * (i - j)) / (2 * h * h));
        sum += src[startIndex + j] * w;
        sumW += w;
      }
      const y2 = sumW !== 0 ? sum / sumW : src[startIndex + i];
      ys.push(y2);
      sumE += Math.abs(src[startIndex + i] - y2);
    }
    const mae = (sumE / win) * multn;
    if (on("showNadaraya")) {
      const upper = empty();
      const lower = empty();
      for (let i = 0; i < win; i += 1) {
        upper[startIndex + i] = ys[i] + mae;
        lower[startIndex + i] = ys[i] - mae;
      }
      lines.push(
        Ls("ov-nada-up", "Nadaraya alta", "#39FF14", upper, { width: 2, aux: true }),
        Ls("ov-nada-down", "Nadaraya baja", "#FF1100", lower, { width: 2, aux: true }),
      );
    }
    if (on("showNada")) {
      for (let k = 0; k < win - 1; k += 1) {
        const i = startIndex + k;
        if (i < 1) continue;
        const s0 = src[i];
        const s1 = src[i + 1];
        const prevY = ys[k];
        if (s0 > prevY + mae && s1 < prevY + mae) {
          markers.push({ index: i, text: "▼", color: "#FF1100", shape: "arrowDown", position: "aboveBar" });
        }
        if (s0 < prevY - mae && s1 > prevY - mae) {
          markers.push({ index: i, text: "▲", color: "#39FF14", shape: "arrowUp", position: "belowBar" });
        }
      }
    }
  }

  if (markers.length > 0) {
    lines.push({
      key: "ov-markers",
      title: "Señales",
      color: "#FFFFFF",
      values: empty(),
      kind: "line",
      pane: "main",
      format: "price",
      aux: true,
      markers,
    });
  }

  return lines;
}

export function indicatorStatus(
  config: IndicatorConfig,
  bars: ChartBar[],
  precomputedLines?: LineSpec[],
): string[] | null {
  if (config.kind === "pro_divergence") {
    if (bars.length < 25) return null;
    const res =
      precomputedLines?.[0]?.divergences?.result ??
      cachedBuildDivergences(bars, proDivergenceConfig(config));
    const trendTxt = `Régimen: ${res.regime.trend} · RSI ${res.regime.rsiRegime}${res.regime.adx != null ? ` · ADX ${res.regime.adx.toFixed(0)}` : ""}`;
    const counts = `Señales: ${res.formingCount} en formación · ${res.triggeredCount} gatillo · ${res.confirmedCount} conf.`;
    const out = [trendTxt, counts];
    if (res.regime.saturation) {
      out.push(
        res.regime.saturation === "overbought"
          ? "Alerta: RSI en saturación alcista (precaución con cortos)"
          : "Alerta: RSI en saturación bajista (precaución con largos)",
      );
    }
    return out;
  }
  if (config.kind !== "lupown") return null;
  const n = bars.length;
  if (n < 2) return null;
  const CL: number[] = bars.map((bar) => bar.close);
  const HI: number[] = bars.map((bar) => bar.high);
  const LO: number[] = bars.map((bar) => bar.low);
  const v = (key: string) => paramValue(config, key);
  const lengthM = Math.max(1, Math.round(v("lengthM")));
  const keyLevel = v("keyLevel");
  const adxLen = Math.max(1, Math.round(v("adxLen")));

  const midline = zip(highestSeries(HI, lengthM), lowestSeries(LO, lengthM), (h, l) => (h + l) / 2);
  const avgM = zip(midline, smaSeries(CL, lengthM), (a, b) => (a + b) / 2);
  const sz = linreg(zip(CL, avgM, (c, a) => c - a), lengthM).line;

  const tr = trSeries(HI, LO, CL);
  const plusDm = emptySeries(n);
  const minusDm = emptySeries(n);
  for (let i = 1; i < n; i += 1) {
    const up = HI[i] - HI[i - 1];
    const down = LO[i - 1] - LO[i];
    plusDm[i] = up > down && up > 0 ? up : 0;
    minusDm[i] = down > up && down > 0 ? down : 0;
  }
  const trSmooth = rmaSeries(tr, adxLen);
  const diPlus = zip(rmaSeries(plusDm, adxLen), trSmooth, (p, t) => (t > 0 ? (100 * p) / t : 0));
  const diMinus = zip(rmaSeries(minusDm, adxLen), trSmooth, (m, t) => (t > 0 ? (100 * m) / t : 0));
  const dx = zip(diPlus, diMinus, (p, m) => (p + m > 0 ? (100 * Math.abs(p - m)) / (p + m) : 0));
  const adxValue = rmaSeries(dx, adxLen);

  const adxNow = adxValue[n - 1];
  const adxPrev = adxValue[n - 2];
  const szNow = sz[n - 1];
  const szPrev = sz[n - 2];
  if (
    adxNow == null || adxPrev == null || !Number.isFinite(adxNow) || !Number.isFinite(adxPrev) ||
    szNow == null || szPrev == null || !Number.isFinite(szNow) || !Number.isFinite(szPrev)
  ) {
    return null;
  }

  const a1 = adxNow >= keyLevel;
  const a3 = adxNow >= adxPrev;
  const sc1 = szNow >= 0;
  const sc3 = szNow >= szPrev;
  const iAdx = a1
    ? a3
      ? "Pendiente positiva ↑ 23"
      : "Pendiente negativa ↑ 23"
    : a3
      ? "Pendiente positiva ↓ 23"
      : "Pendiente negativa ↓ 23";
  const iMom = sc1
    ? sc3
      ? "Direccionalidad alcista"
      : "Direccionalidad bajista"
    : sc3
      ? "Direccionalidad alcista"
      : "Direccionalidad bajista";
  const fuerteAlcista = a1 && a3 && sc1 && sc3;
  const fuerteBajista = a1 && a3 && !sc1 && !sc3;
  const alcistaQuiere = !a1 && a3 && sc1 && sc3;
  const alcistaSinFuerza = a1 ? !a3 && sc1 : !a3 && sc1;
  const bajistaQuiere = !a1 && a3 && !sc1 && !sc3;
  const igral = fuerteAlcista
    ? "Fuerte movimiento alcista"
    : a1 && a3 && sc1
      ? "Monitor rango-caída con fuerza"
      : fuerteBajista
        ? "Fuerte movimiento bajista"
        : a1 && a3 && !sc1
          ? "Monitor rango-subida con fuerza"
          : alcistaSinFuerza
            ? "Movimiento alcista sin fuerza"
            : a1 && !a3 && !sc1
              ? "Monitor rango-caída, ADX bajando"
              : !a1 && !a3 && !sc1
                ? "Movimiento bajista sin fuerza"
                : !a1 && !a3 && !sc3
                  ? "Monitor rango-subida sin fuerza"
                  : alcistaQuiere
                    ? "Alcista que quiere agarrar fuerza"
                    : bajistaQuiere
                      ? "Bajista que quiere agarrar fuerza"
                      : a1 && !a3 && sc1
                        ? "Movimiento alcista sin fuerza"
                        : "Monitor en rango";
  return [`Info ADX: ${iAdx}`, `Info monitor: ${iMom}`, `Info general: ${igral}`];
}

/** Configuración resuelta del mapa de calor de liquidaciones a partir de los params guardados. */
function liqHeatmapConfig(config: IndicatorConfig): LiquidationHeatmapConfig {
  const d = DEFAULT_LIQ_HEATMAP;
  const num = (key: string, fallback: number): number => {
    const raw = config.params[key];
    return typeof raw === "number" && Number.isFinite(raw) ? raw : fallback;
  };
  const flag = (key: string, fallback: boolean): boolean => num(key, fallback ? 1 : 0) >= 0.5;
  const pick = <T extends string>(key: string, options: readonly T[], fallback: T): T => {
    const raw = config.params[key];
    return typeof raw === "string" && (options as readonly string[]).includes(raw)
      ? (raw as T)
      : fallback;
  };
  return {
    showMap: flag("showMap", d.showMap),
    source: pick<LiqSourceOption>("source", LIQ_SOURCE_OPTIONS, d.source),
    split: pick<LiqSplitOption>("split", LIQ_SPLIT_OPTIONS, d.split),
    mix: pick<LiqMixOption>("mix", LIQ_MIX_OPTIONS, d.mix),
    halfLife: num("halfLife", d.halfLife),
    oiFall: pick<LiqFallOption>("oiFall", LIQ_FALL_OPTIONS, d.oiFall),
    mmPct: num("mmPct", d.mmPct),
    width: num("width", d.width),
    bandPct: num("bandPct", d.bandPct),
    palette: pick<LiqPaletteOption>("palette", LIQ_PALETTE_OPTIONS, d.palette),
    contrast: num("contrast", d.contrast),
    opacity: num("opacity", d.opacity),
    thresholdPct: num("threshold", d.thresholdPct),
    smooth: flag("smooth", d.smooth),
    showProfile: flag("showProfile", d.showProfile),
    profileBars: num("profileBars", d.profileBars),
    showLabels: flag("showLabels", d.showLabels),
    labelsPerSide: num("labelsPerSide", d.labelsPerSide),
    showLegend: flag("showLegend", d.showLegend),
    showSweeps: flag("showSweeps", d.showSweeps),
    sweepFactor: num("sweepFactor", d.sweepFactor),
  };
}

function liqHeatmapLines(config: IndicatorConfig, bars: ChartBar[]): LineSpec[] {
  const cfg = liqHeatmapConfig(config);
  const base: LineSpec = {
    key: "liq-heatmap",
    title: "Liquidation Heatmap",
    color: "#FBBF24",
    values: new Array<number | null>(bars.length).fill(null),
    kind: "line",
    pane: "main",
    format: "price",
    aux: true,
  };
  if (bars.length < 5) return [base];
  const result = buildLiquidationHeatmap(bars, cfg);
  if (!result) return [base];
  const lows: number[] = [];
  const highs: number[] = [];
  for (let col = 0; col < result.cols; col += 1) {
    const bar = bars[result.startBar + col];
    lows.push(bar.low);
    highs.push(bar.high);
  }
  const heatmap: HeatmapLayerData = {
    startBar: result.startBar,
    cols: result.cols,
    rows: result.rows,
    rowLow: result.rowLow,
    rowHeight: result.rowHeight,
    pixels: result.pixels,
    profile: result.profile,
    profileBars: cfg.profileBars,
    labels: result.labels,
    sweeps: result.sweeps,
    legend: cfg.showLegend ? result.legend : null,
    lows,
    highs,
    showMap: cfg.showMap,
    showProfile: cfg.showProfile,
    showLabels: cfg.showLabels,
    showSweeps: cfg.showSweeps,
  };
  return [{ ...base, heatmap }];
}

/** Configuración resuelta del motor de divergencias profesionales. */
export function proDivergenceConfig(config: IndicatorConfig): DivergenceConfig {
  const d = DEFAULT_DIVERGENCE_CONFIG;
  const num = (key: string, fallback: number): number => {
    const raw = config.params[key];
    return typeof raw === "number" && Number.isFinite(raw) ? raw : fallback;
  };
  const flag = (key: string, fallback: boolean): boolean => num(key, fallback ? 1 : 0) >= 0.5;
  const pick = <T extends string>(key: string, options: readonly T[], fallback: T): T => {
    const raw = config.params[key];
    return typeof raw === "string" && (options as readonly string[]).includes(raw)
      ? (raw as T)
      : fallback;
  };
  const col = (key: string, fallback: string): string => {
    const raw = config.params[key];
    return typeof raw === "string" && HEX_COLOR.test(raw) ? raw.toUpperCase() : fallback;
  };
  const minBars = Math.max(2, Math.round(num("minBars", d.minBars)));
  const maxBars = Math.max(minBars + 2, Math.round(num("maxBars", d.maxBars)));
  return {
    leftBars: Math.max(1, Math.round(num("leftBars", d.leftBars))),
    rightBars: Math.max(1, Math.round(num("rightBars", d.rightBars))),
    minBars,
    maxBars,
    source: pick<DivSourceOption>("source", DIV_SOURCE_OPTIONS, d.source),
    strictObstruction: flag("strictObstruction", d.strictObstruction),
    minScore: num("minScore", d.minScore),
    maxSignals: Math.max(1, Math.round(num("maxSignals", d.maxSignals))),
    showRegular: flag("showRegular", d.showRegular),
    showHidden: flag("showHidden", d.showHidden),
    showExaggerated: flag("showExaggerated", d.showExaggerated),
    showForming: flag("showForming", d.showForming),
    showInvalidated: flag("showInvalidated", d.showInvalidated),
    useRsi: flag("useRsi", d.useRsi),
    useMacdHist: flag("useMacdHist", d.useMacdHist),
    useMacdLine: flag("useMacdLine", d.useMacdLine),
    useStoch: flag("useStoch", d.useStoch),
    useObv: flag("useObv", d.useObv),
    useCvd: flag("useCvd", d.useCvd),
    useMfi: flag("useMfi", d.useMfi),
    rsiLen: Math.max(2, Math.round(num("rsiLen", d.rsiLen))),
    rsiExtremeHigh: num("rsiExtremeHigh", d.rsiExtremeHigh),
    rsiExtremeLow: num("rsiExtremeLow", d.rsiExtremeLow),
    minRsiDelta: num("minRsiDelta", d.minRsiDelta),
    requireElderZeroCross: flag("requireElderZeroCross", d.requireElderZeroCross),
    exagAtrTol: num("exagAtrTol", d.exagAtrTol),
    stopAtrMult: num("stopAtrMult", d.stopAtrMult),
    showLabels: flag("showLabels", d.showLabels),
    showLevels: flag("showLevels", d.showLevels),
    showSfp: flag("showSfp", d.showSfp),
    showFormingPill: flag("showFormingPill", d.showFormingPill),
    showOscPane: flag("showOscPane", d.showOscPane),
    oscPaneMode: pick<DivOscPaneOption>("oscPaneMode", DIV_OSC_PANE_OPTIONS, d.oscPaneMode),
    bullColor: col("bullColor", d.bullColor),
    bearColor: col("bearColor", d.bearColor),
    hiddenBullColor: col("hiddenBullColor", d.hiddenBullColor),
    hiddenBearColor: col("hiddenBearColor", d.hiddenBearColor),
  };
}

/** Caché ligera por referencia de `bars` + firma de config para evitar recálculos entre ChartViewer y PriceChart. */
const DIV_RESULT_CACHE = new WeakMap<ChartBar[], Map<string, ReturnType<typeof buildDivergences>>>();

function cachedBuildDivergences(
  bars: ChartBar[],
  cfg: DivergenceConfig,
): ReturnType<typeof buildDivergences> {
  const last = bars[bars.length - 1];
  const key = `${bars.length}|${last?.raw ?? 0}|${last?.close ?? 0}|${JSON.stringify(cfg)}`;
  let byCfg = DIV_RESULT_CACHE.get(bars);
  if (!byCfg) {
    byCfg = new Map();
    DIV_RESULT_CACHE.set(bars, byCfg);
  }
  const hit = byCfg.get(key);
  if (hit) return hit;
  const res = buildDivergences(bars, cfg);
  if (byCfg.size > 12) byCfg.clear();
  byCfg.set(key, res);
  return res;
}

const OSC_PANE_LABEL_TO_ID: Record<Exclude<DivOscPaneOption, "Auto">, DivergenceOscId> = {
  RSI: "rsi",
  "MACD Hist": "macd_hist",
  MACD: "macd",
  Estocástico: "stoch",
  OBV: "obv",
  "CVD aprox.": "cvd",
  MFI: "mfi",
};

const OSC_PANE_META: Record<
  DivergenceOscId,
  { title: string; color: string; kind: "line" | "histogram"; digits: number; levels: PriceLineSpec[] }
> = {
  rsi: {
    title: "RSI (Div.)",
    color: PAL.violet,
    kind: "line",
    digits: 1,
    levels: [
      { price: 70, color: "#94A3B888" },
      { price: 50, color: "#64748B55" },
      { price: 30, color: "#94A3B888" },
    ],
  },
  macd_hist: {
    title: "MACD Hist (Div.)",
    color: PAL.teal,
    kind: "histogram",
    digits: 4,
    levels: [{ price: 0, color: "#64748B77" }],
  },
  macd: {
    title: "MACD (Div.)",
    color: PAL.blue,
    kind: "line",
    digits: 4,
    levels: [{ price: 0, color: "#64748B77" }],
  },
  stoch: {
    title: "Estocástico (Div.)",
    color: PAL.amber,
    kind: "line",
    digits: 1,
    levels: [
      { price: 80, color: "#94A3B888" },
      { price: 50, color: "#64748B55" },
      { price: 20, color: "#94A3B888" },
    ],
  },
  obv: {
    title: "OBV (Div.)",
    color: PAL.cyan,
    kind: "line",
    digits: 0,
    levels: [],
  },
  cvd: {
    title: "CVD aprox. (Div.)",
    color: PAL.green,
    kind: "line",
    digits: 0,
    levels: [{ price: 0, color: "#64748B77" }],
  },
  mfi: {
    title: "MFI (Div.)",
    color: PAL.pink,
    kind: "line",
    digits: 1,
    levels: [
      { price: 80, color: "#94A3B888" },
      { price: 50, color: "#64748B55" },
      { price: 20, color: "#94A3B888" },
    ],
  },
};

function resolveOscPaneId(
  cfg: DivergenceConfig,
  result: DivergenceEngineResult,
): DivergenceOscId | null {
  const available = Object.keys(result.oscSeries) as DivergenceOscId[];
  if (available.length === 0) return null;
  if (cfg.oscPaneMode === "Auto") {
    const featured = result.featuredId
      ? result.signals.find((s) => s.id === result.featuredId)
      : null;
    if (featured && result.oscSeries[featured.primaryOsc]) {
      return featured.primaryOsc;
    }
    return available.includes("rsi") ? "rsi" : available[0];
  }
  const desired = OSC_PANE_LABEL_TO_ID[cfg.oscPaneMode];
  if (desired && result.oscSeries[desired]) return desired;
  return available.includes("rsi") ? "rsi" : available[0];
}

function proDivergenceLines(config: IndicatorConfig, bars: ChartBar[]): LineSpec[] {
  const cfg = proDivergenceConfig(config);
  const result = cachedBuildDivergences(bars, cfg);
  const lines: LineSpec[] = [
    {
      key: "pro-divergence",
      title: "Div. Pro",
      color: cfg.bullColor,
      values: new Array<number | null>(bars.length).fill(null),
      kind: "line",
      pane: "main",
      format: "price",
      aux: true,
      divergences: {
        result,
        config: cfg,
      },
    },
  ];

  if (cfg.showOscPane) {
    const oscId = resolveOscPaneId(cfg, result);
    const values = oscId ? result.oscSeries[oscId] : null;
    if (oscId && values) {
      const meta = OSC_PANE_META[oscId];
      const colors =
        meta.kind === "histogram"
          ? values.map((val, i) => {
              if (val == null) return null;
              const prev = i > 0 ? values[i - 1] : null;
              if (val >= 0) return prev != null && val >= prev ? "#22C55ECC" : "#22C55E66";
              return prev != null && val <= prev ? "#EF4444CC" : "#EF444466";
            })
          : undefined;
      lines.push({
        key: `pro-divergence-osc-${oscId}`,
        title: oscId === "rsi" ? `RSI ${cfg.rsiLen} (Div.)` : meta.title,
        color: meta.color,
        values,
        colors,
        kind: meta.kind,
        pane: "pane",
        format: "plain",
        digits: meta.digits,
        width: meta.kind === "line" ? 2 : undefined,
        priceLines: meta.levels.length > 0 ? meta.levels : undefined,
        oscDivergences: {
          oscId,
          result,
          config: cfg,
        },
      });
    }
  }

  return lines;
}

export function computeIndicator(
  config: IndicatorConfig,
  bars: ChartBar[],
  intraday = true,
): LineSpec[] {
  const n = bars.length;
  const CL: number[] = bars.map((bar) => bar.close);
  const OP: number[] = bars.map((bar) => bar.open);
  const HI: number[] = bars.map((bar) => bar.high);
  const LO: number[] = bars.map((bar) => bar.low);
  const VOL: number[] = bars.map((bar) => bar.volume);
  const HL2: number[] = bars.map((bar) => (bar.high + bar.low) / 2);
  const HLC3: number[] = bars.map((bar) => (bar.high + bar.low + bar.close) / 3);
  const OHLC4: number[] = bars.map((bar) => (bar.open + bar.high + bar.low + bar.close) / 4);
  const v = (key: string) => paramValue(config, key);
  const PANE = { pane: "pane" as const, format: "plain" as const };

  switch (config.kind) {
    /* ---------- Estrategias ---------- */
    case "lupown":
      return lupownLines(config, bars);
    case "lpwn_overlay":
      return lpwnOverlayLines(config, bars);
    case "liq_heatmap":
      return liqHeatmapLines(config, bars);
    case "pro_divergence":
      return proDivergenceLines(config, bars);
    /* ---------- Medias ---------- */
    case "sma": {
      const length = v("length");
      return [Ls("sma", `SMA ${length}`, PAL.blue, smaSeries(CL, length))];
    }
    case "ema": {
      const length = v("length");
      return [Ls("ema", `EMA ${length}`, PAL.amber, emaSeries(CL, length))];
    }
    case "wma": {
      const length = v("length");
      return [Ls("wma", `WMA ${length}`, PAL.blue, wmaSeries(CL, length))];
    }
    case "smma": {
      const length = v("length");
      return [Ls("smma", `SMMA ${length}`, PAL.amber, rmaSeries(CL, length))];
    }
    case "dema": {
      const length = v("length");
      const e1 = emaSeries(CL, length);
      const e2 = emaSeries(e1, length);
      return [Ls("dema", `DEMA ${length}`, PAL.cyan, zip(e1, e2, (a, b) => 2 * a - b))];
    }
    case "tema": {
      const length = v("length");
      const e1 = emaSeries(CL, length);
      const e2 = emaSeries(e1, length);
      const e3 = emaSeries(e2, length);
      return [
        Ls("tema", `TEMA ${length}`, PAL.pink, zip(zip(e1, e2, (a, b) => 3 * a - 3 * b), e3, (a, b) => a + b)),
      ];
    }
    case "hma": {
      const length = v("length");
      const half = Math.max(1, Math.round(length / 2));
      const root = Math.max(1, Math.round(Math.sqrt(length)));
      const raw = zip(wmaSeries(CL, half), wmaSeries(CL, length), (a, b) => 2 * a - b);
      return [Ls("hma", `HMA ${length}`, PAL.violet, wmaSeries(raw, root))];
    }
    case "alma": {
      const length = v("length");
      return [Ls("alma", `ALMA ${length}`, PAL.pink, almaSeries(CL, length, v("offset"), v("sigma")))];
    }
    case "vwma": {
      const length = v("length");
      const pv = zip(CL, VOL, (c, vol) => c * vol);
      const ratio = zip(smaSeries(pv, length), smaSeries(VOL, length), (a, b) => (b > 0 ? a / b : NaN));
      return [Ls("vwma", `VWMA ${length}`, PAL.teal, ratio)];
    }
    case "kama": {
      const length = v("length");
      const fastSc = 2 / (v("fast") + 1);
      const slowSc = 2 / (v("slow") + 1);
      const out = emptySeries(n);
      let previous: number | null = null;
      for (let i = length; i < n; i += 1) {
        const change = Math.abs(CL[i] - CL[i - length]);
        let volatility = 0;
        let ok = true;
        for (let k = i - length + 1; k <= i; k += 1) {
          if (CL[k] == null || CL[k - 1] == null) {
            ok = false;
            break;
          }
          volatility += Math.abs(CL[k] - CL[k - 1]);
        }
        if (!ok || volatility === 0) continue;
        const efficiency = change / volatility;
        const sc = (efficiency * (fastSc - slowSc) + slowSc) ** 2;
        if (previous == null) {
          let seed = 0;
          let good = true;
          for (let k = i - length; k < i; k += 1) {
            if (CL[k] == null) {
              good = false;
              break;
            }
            seed += CL[k];
          }
          if (!good) continue;
          previous = seed / length;
        }
        previous += sc * (CL[i] - previous);
        out[i] = previous;
      }
      return [Ls("kama", `KAMA ${length}`, PAL.cyan, out)];
    }
    case "mcginley": {
      const length = v("length");
      const out = emptySeries(n);
      let previous: number | null = null;
      for (let i = 0; i < n; i += 1) {
        const c = CL[i];
        if (c == null || !Number.isFinite(c) || c <= 0) continue;
        if (previous == null || previous <= 0) {
          previous = c;
          out[i] = c;
          continue;
        }
        previous += (c - previous) / (length * (c / previous) ** 4);
        out[i] = previous;
      }
      return [Ls("mcginley", `McGinley ${length}`, PAL.amber, out)];
    }
    case "lsma": {
      const length = v("length");
      return [Ls("lsma", `LSMA ${length}`, PAL.sky, linreg(CL, length).line)];
    }
    case "linreg_slope": {
      const length = v("length");
      return [
        Ls("linreg-slope", `Pendiente ${length}`, PAL.sky, linreg(CL, length).slope, {
          ...PANE,
          digits: 4,
          priceLines: [LEVEL(0)],
        }),
      ];
    }
    case "ma2": {
      const a = v("first");
      const b = v("second");
      return [
        Ls("ma2-a", `SMA ${a}`, PAL.blue, smaSeries(CL, a)),
        Ls("ma2-b", `SMA ${b}`, PAL.amber, smaSeries(CL, b)),
      ];
    }
    case "ma3": {
      const a = v("first");
      const b = v("second");
      const c = v("third");
      return [
        Ls("ma3-a", `SMA ${a}`, PAL.blue, smaSeries(CL, a)),
        Ls("ma3-b", `SMA ${b}`, PAL.amber, smaSeries(CL, b)),
        Ls("ma3-c", `SMA ${c}`, PAL.violet, smaSeries(CL, c)),
      ];
    }
    case "guppy": {
      const fast = [3, 5, 8, 10, 12, 15];
      const slow = [30, 35, 40, 45, 50, 60];
      return [
        ...fast.map((p, i) => Ls(`guppy-${p}`, `EMA ${p}`, i % 2 === 0 ? PAL.green : PAL.teal, emaSeries(CL, p))),
        ...slow.map((p, i) => Ls(`guppy-${p}`, `EMA ${p}`, i % 2 === 0 ? PAL.blue : PAL.violet, emaSeries(CL, p))),
      ];
    }

    /* ---------- Bandas y volatilidad ---------- */
    case "boll": {
      const length = v("length");
      const mult = v("mult");
      const mid = smaSeries(CL, length);
      const deviation = stdevSeries(CL, length);
      const band = (sign: number) => zip(mid, deviation, (m, d) => m + sign * mult * d);
      return [
        Ls("boll-mid", `Bollinger ${length}`, PAL.violet, mid),
        Ls("boll-upper", "Banda superior", "rgba(167,139,250,0.55)", band(1)),
        Ls("boll-lower", "Banda inferior", "rgba(167,139,250,0.55)", band(-1)),
      ];
    }
    case "envelopes": {
      const length = v("length");
      const pct = v("percent") / 100;
      const mid = smaSeries(CL, length);
      return [
        Ls("env-mid", `Envolvente ${length}`, PAL.violet, mid),
        Ls("env-upper", "Banda superior", "rgba(167,139,250,0.55)", mapS(mid, (m) => m * (1 + pct))),
        Ls("env-lower", "Banda inferior", "rgba(167,139,250,0.55)", mapS(mid, (m) => m * (1 - pct))),
      ];
    }
    case "keltner": {
      const length = v("length");
      const mult = v("mult");
      const atr = atrSeries(HI, LO, CL, v("atrLength"));
      const basis = emaSeries(CL, length);
      return [
        Ls("keltner-basis", `Keltner ${length}`, PAL.violet, basis),
        Ls("keltner-upper", "Banda superior", "rgba(167,139,250,0.55)", zip(basis, atr, (b, a) => b + mult * a)),
        Ls("keltner-lower", "Banda inferior", "rgba(167,139,250,0.55)", zip(basis, atr, (b, a) => b - mult * a)),
      ];
    }
    case "donchian": {
      const length = v("length");
      const upper = highestSeries(HI, length);
      const lower = lowestSeries(LO, length);
      return [
        Ls("donchian-mid", `Donchian ${length}`, PAL.violet, zip(upper, lower, (a, b) => (a + b) / 2)),
        Ls("donchian-upper", "Banda superior", "rgba(167,139,250,0.55)", upper),
        Ls("donchian-lower", "Banda inferior", "rgba(167,139,250,0.55)", lower),
      ];
    }
    case "price_channel": {
      const length = v("length");
      return [
        Ls("pc-upper", "Máximo del canal", "rgba(167,139,250,0.65)", highestSeries(HI, length)),
        Ls("pc-lower", "Mínimo del canal", "rgba(167,139,250,0.65)", lowestSeries(LO, length)),
      ];
    }
    case "ma_channel": {
      const length = v("length");
      return [
        Ls("mac-upper", "SMA de máximos", PAL.blue, smaSeries(HI, length)),
        Ls("mac-lower", "SMA de mínimos", PAL.amber, smaSeries(LO, length)),
      ];
    }
    case "bbw": {
      const length = v("length");
      const mult = v("mult");
      const mid = smaSeries(CL, length);
      const width = zip(mid, stdevSeries(CL, length), (m, s) => (m !== 0 ? (100 * 2 * mult * s) / m : NaN));
      return [Ls("bbw", `BBW ${length}`, PAL.violet, width, { ...PANE, digits: 2 })];
    }
    case "bbp": {
      const length = v("length");
      const mult = v("mult");
      const mid = smaSeries(CL, length);
      const deviation = stdevSeries(CL, length);
      const upper = zip(mid, deviation, (m, d) => m + mult * d);
      const lower = zip(mid, deviation, (m, d) => m - mult * d);
      const pctB = emptySeries(n);
      for (let i = 0; i < n; i += 1) {
        const up = upper[i];
        const low = lower[i];
        if (up == null || low == null) continue;
        const span = up - low;
        if (span !== 0) pctB[i] = (100 * (CL[i] - low)) / span;
      }
      return [Ls("bbp", `%B ${length}`, PAL.violet, pctB, { ...PANE, digits: 1, priceLines: [LEVEL(0), LEVEL(100)] })];
    }
    case "std_err": {
      const reg = linreg(CL, v("length"));
      const mult = v("mult");
      return [
        Ls("stderr-mid", "Regresión", PAL.violet, reg.line),
        Ls("stderr-upper", "Banda superior", "rgba(167,139,250,0.55)", zip(reg.line, reg.se, (c, s) => c + mult * s)),
        Ls("stderr-lower", "Banda inferior", "rgba(167,139,250,0.55)", zip(reg.line, reg.se, (c, s) => c - mult * s)),
      ];
    }
    case "stdev": {
      const length = v("length");
      return [Ls("stdev", `STDEV ${length}`, PAL.slate, stdevSeries(CL, length), { ...PANE, digits: 4 })];
    }
    case "hist_vol": {
      const length = v("length");
      const periods = v("periods");
      const returns = emptySeries(n);
      for (let i = 1; i < n; i += 1) {
        if (CL[i] > 0 && CL[i - 1] > 0) returns[i] = Math.log(CL[i] / CL[i - 1]);
      }
      const vol = mapS(stdevSeries(returns, length), (sd) => sd * Math.sqrt(periods) * 100);
      return [Ls("hist_vol", `Volatilidad ${length}`, PAL.amber, vol, { ...PANE, digits: 2 })];
    }
    case "atr": {
      const length = v("length");
      return [Ls("atr", `ATR ${length}`, PAL.amber, atrSeries(HI, LO, CL, length), { ...PANE, digits: 4 })];
    }
    case "weeks52": {
      // Ventana por tiempo (365 días reales), no 252 velas fijas: en intradía 252 velas no son 52 semanas.
      const year = 365 * 86_400_000;
      const hi = emptySeries(n);
      const lo = emptySeries(n);
      let from = 0;
      for (let i = 0; i < n; i += 1) {
        const limit = bars[i].raw - year;
        while (from < i && bars[from].raw < limit) from += 1;
        const start = Math.max(from, i - 8000);
        let max = -Infinity;
        let min = Infinity;
        for (let k = start; k <= i; k += 1) {
          const h = HI[k];
          const l = LO[k];
          if (h != null && h > max) max = h;
          if (l != null && l < min) min = l;
        }
        if (max > -Infinity) hi[i] = max;
        if (min < Infinity) lo[i] = min;
      }
      return [
        Ls("w52-high", "Máximo 52 sem", PAL.rose, hi),
        Ls("w52-low", "Mínimo 52 sem", PAL.green, lo),
      ];
    }

    /* ---------- Tendencia ---------- */
    case "supertrend": {
      const factor = v("factor");
      const atr = atrSeries(HI, LO, CL, v("length"));
      const out = emptySeries(n);
      let prevUp = NaN;
      let prevDown = NaN;
      let prevTrend = 1;
      let prevClose = NaN;
      for (let i = 0; i < n; i += 1) {
        const atrValue = atr[i];
        if (atrValue == null) continue;
        const mid = (HI[i] + LO[i]) / 2;
        const upRaw = mid + factor * atrValue;
        const downRaw = mid - factor * atrValue;
        const up = Number.isNaN(prevUp) ? upRaw : upRaw < prevUp || prevClose > prevUp ? upRaw : prevUp;
        const down = Number.isNaN(prevDown) ? downRaw : downRaw > prevDown || prevClose < prevDown ? downRaw : prevDown;
        const trend = Number.isNaN(prevClose) ? 1 : prevTrend === 1 ? (CL[i] < prevDown ? -1 : 1) : CL[i] > prevUp ? 1 : -1;
        out[i] = trend === 1 ? down : up;
        prevUp = up;
        prevDown = down;
        prevTrend = trend;
        prevClose = CL[i];
      }
      return [Ls("supertrend", `SuperTrend ${factor}, ${v("length")}`, PAL.green, out)];
    }
    case "psar": {
      const step = v("step");
      const maxStep = v("max");
      const out = emptySeries(n);
      if (n > 0) {
        let bull = true;
        let af = step;
        let ep = HI[0];
        let sar = LO[0];
        for (let i = 1; i < n; i += 1) {
          const h = HI[i];
          const l = LO[i];
          const ph = HI[i - 1];
          const pl = LO[i - 1];
          if (h == null || l == null || ph == null || pl == null) continue;
          sar = sar + af * (ep - sar);
          if (bull) {
            if (l < sar) {
              bull = false;
              sar = ep;
              ep = l;
              af = step;
            } else {
              if (h > ep) {
                ep = h;
                af = Math.min(maxStep, af + step);
              }
              sar = Math.min(sar, pl, l);
            }
          } else {
            if (h > sar) {
              bull = true;
              sar = ep;
              ep = h;
              af = step;
            } else {
              if (l < ep) {
                ep = l;
                af = Math.min(maxStep, af + step);
              }
              sar = Math.max(sar, ph, h);
            }
          }
          out[i] = sar;
        }
      }
      return [Ls("psar", `PSAR ${step}, ${maxStep}`, PAL.amber, out)];
    }
    case "ichimoku": {
      const conversion = v("conversion");
      const base = v("base");
      const spanB = v("spanB");
      const displace = v("displace");
      const midOf = (period: number) =>
        zip(highestSeries(HI, period), lowestSeries(LO, period), (h, l) => (h + l) / 2);
      const tenkan = midOf(conversion);
      const kijun = midOf(base);
      const rawA = zip(tenkan, kijun, (a, b) => (a + b) / 2);
      const rawB = midOf(spanB);
      const forward = (values: SeriesValues) => {
        const out = emptySeries(n);
        for (let i = displace; i < n; i += 1) out[i] = values[i - displace];
        return out;
      };
      const chikou = emptySeries(n);
      for (let i = 0; i + displace < n; i += 1) chikou[i] = CL[i + displace];
      return [
        Ls("ichi-tenkan", `Tenkan ${conversion}`, PAL.blue, tenkan),
        Ls("ichi-kijun", `Kijun ${base}`, PAL.red, kijun),
        Ls("ichi-senkou-a", "Senkou A", "rgba(52,211,153,0.6)", forward(rawA)),
        Ls("ichi-senkou-b", "Senkou B", "rgba(248,113,113,0.6)", forward(rawB)),
        Ls("ichi-chikou", "Chikou", PAL.violet, chikou),
      ];
    }
    case "alligator": {
      const displaced = (values: SeriesValues, period: number, shift: number) => {
        const smooth = rmaSeries(values, period);
        const out = emptySeries(n);
        for (let i = shift; i < n; i += 1) out[i] = smooth[i - shift];
        return out;
      };
      return [
        Ls("alli-jaw", `Mandíbula ${v("jaw")}`, PAL.blue, displaced(HL2, v("jaw"), v("jawShift"))),
        Ls("alli-teeth", `Dientes ${v("teeth")}`, PAL.red, displaced(HL2, v("teeth"), v("teethShift"))),
        Ls("alli-lips", `Labios ${v("lips")}`, PAL.green, displaced(HL2, v("lips"), v("lipsShift"))),
      ];
    }
    case "adx": {
      const length = v("length");
      const tr = trSeries(HI, LO, CL);
      const plusDm = emptySeries(n);
      const minusDm = emptySeries(n);
      for (let i = 1; i < n; i += 1) {
        const up = HI[i] - HI[i - 1];
        const down = LO[i - 1] - LO[i];
        plusDm[i] = up > down && up > 0 ? up : 0;
        minusDm[i] = down > up && down > 0 ? down : 0;
      }
      const trSmooth = rmaSeries(tr, length);
      const plus = zip(rmaSeries(plusDm, length), trSmooth, (p, t) => (t > 0 ? (100 * p) / t : 0));
      const minus = zip(rmaSeries(minusDm, length), trSmooth, (m, t) => (t > 0 ? (100 * m) / t : 0));
      const dx = zip(plus, minus, (p, m) => (p + m > 0 ? (100 * Math.abs(p - m)) / (p + m) : 0));
      const adx = rmaSeries(dx, length);
      return [
        Ls("adx", `ADX ${length}`, PAL.amber, adx, { ...PANE, digits: 1, priceLines: [LEVEL(20)] }),
        Ls("adx-plus", "+DI", PAL.green, plus, { ...PANE, digits: 1 }),
        Ls("adx-minus", "−DI", PAL.red, minus, { ...PANE, digits: 1 }),
      ];
    }
    case "aroon": {
      const length = v("length");
      const up = emptySeries(n);
      const down = emptySeries(n);
      for (let i = length; i < n; i += 1) {
        let hiIdx = i;
        let loIdx = i;
        let ok = true;
        for (let k = i - length; k <= i; k += 1) {
          if (HI[k] == null || LO[k] == null) {
            ok = false;
            break;
          }
          if (HI[k] > HI[hiIdx]) hiIdx = k;
          if (LO[k] < LO[loIdx]) loIdx = k;
        }
        if (!ok) continue;
        up[i] = (100 * (length - (i - hiIdx))) / length;
        down[i] = (100 * (length - (i - loIdx))) / length;
      }
      return [
        Ls("aroon-up", "Aroon arriba", PAL.green, up, { ...PANE, digits: 1, priceLines: [LEVEL(70), LEVEL(30)] }),
        Ls("aroon-down", "Aroon abajo", PAL.red, down, { ...PANE, digits: 1 }),
      ];
    }
    case "vortex": {
      const length = v("length");
      const vmPlus = emptySeries(n);
      const vmMinus = emptySeries(n);
      for (let i = 1; i < n; i += 1) {
        vmPlus[i] = Math.abs(HI[i] - LO[i - 1]);
        vmMinus[i] = Math.abs(LO[i] - HI[i - 1]);
      }
      const trSum = rollingSumSeries(trSeries(HI, LO, CL), length);
      return [
        Ls("vortex-plus", "VI+", PAL.green, zip(rollingSumSeries(vmPlus, length), trSum, (a, b) => (b > 0 ? a / b : NaN)), { ...PANE, digits: 2 }),
        Ls("vortex-minus", "VI−", PAL.red, zip(rollingSumSeries(vmMinus, length), trSum, (a, b) => (b > 0 ? a / b : NaN)), { ...PANE, digits: 2 }),
      ];
    }
    case "choppiness": {
      const length = v("length");
      const trSum = rollingSumSeries(trSeries(HI, LO, CL), length);
      const hh = highestSeries(HI, length);
      const ll = lowestSeries(LO, length);
      const chop = zip(trSum, zip(hh, ll, (a, b) => a - b), (tr, range) =>
        range > 0 ? (100 * Math.log10(tr / range)) / Math.log10(length) : NaN,
      );
      return [Ls("choppiness", `CHOP ${length}`, PAL.cyan, chop, { ...PANE, digits: 1, priceLines: [LEVEL(61.8), LEVEL(38.2)] })];
    }
    case "mass_index": {
      const emaPeriod = v("sum");
      const range = zip(HI, LO, (h, l) => h - l);
      const e1 = emaSeries(range, v("ema"));
      const e2 = emaSeries(e1, v("ema"));
      const ratio = zip(e1, e2, (a, b) => (b > 0 ? a / b : NaN));
      return [Ls("mass_index", `Mass ${v("ema")}, ${emaPeriod}`, PAL.amber, rollingSumSeries(ratio, emaPeriod), { ...PANE, digits: 2, priceLines: [LEVEL(27)] })];
    }
    case "chande_kroll": {
      const p = v("p");
      const x = v("x");
      const q = v("q");
      const atr = atrSeries(HI, LO, CL, p);
      const long1 = highestSeries(zip(HI, atr, (h, a) => h - x * a), p);
      const short1 = lowestSeries(zip(LO, atr, (l, a) => l + x * a), p);
      return [
        Ls("ck-long", `Stop largo ${p}`, PAL.green, highestSeries(long1, q)),
        Ls("ck-short", `Stop corto ${p}`, PAL.red, lowestSeries(short1, q)),
      ];
    }
    case "ulcer": {
      const length = v("length");
      const out = emptySeries(n);
      for (let i = length - 1; i < n; i += 1) {
        let max = -Infinity;
        let sum = 0;
        let ok = true;
        for (let k = i - length + 1; k <= i; k += 1) {
          const c = CL[k];
          if (c == null) {
            ok = false;
            break;
          }
          if (c > max) max = c;
          const dd = max > 0 ? ((c - max) / max) * 100 : 0;
          sum += dd * dd;
        }
        if (ok) out[i] = Math.sqrt(sum / length);
      }
      return [Ls("ulcer", `Ulcer ${length}`, PAL.amber, out, { ...PANE, digits: 2 })];
    }
    case "adr": {
      const length = v("length");
      const ratio = zip(HI, LO, (h, l) => (l > 0 ? (h / l - 1) * 100 : 0));
      return [Ls("adr", `ADR ${length}%`, PAL.amber, smaSeries(ratio, length), { ...PANE, digits: 2 })];
    }
    case "asi": {
      const limitPct = v("limite") / 100;
      const out = emptySeries(n);
      let acc = 0;
      let started = false;
      for (let i = 1; i < n; i += 1) {
        const h = HI[i];
        const l = LO[i];
        const c = CL[i];
        const o = OP[i];
        const pc = CL[i - 1];
        const po = OP[i - 1];
        const pl = LO[i - 1];
        if (h == null || l == null || c == null || o == null || pc == null || po == null || pl == null) continue;
        const a = Math.abs(h - pc);
        const b = Math.abs(l - pc);
        const c2 = Math.abs(h - pl);
        const d = Math.abs(pc - pl);
        let r: number;
        if (a >= b && c2 >= d) r = a + 0.5 * b + 0.25 * d;
        else if (a >= b) r = a + 0.5 * b + 0.25 * c2;
        else if (c2 >= d) r = b + 0.5 * a + 0.25 * d;
        else r = b + 0.5 * a + 0.25 * c2;
        const k = Math.max(a, b);
        const limit = Math.abs(pc) * limitPct;
        if (r === 0 || limit === 0) {
          out[i] = started ? acc : null;
          continue;
        }
        const si = 50 * ((c - pc + 0.5 * (c - o) + 0.25 * (pc - po)) / r) * (k / limit);
        acc += si;
        started = true;
        out[i] = acc;
      }
      return [Ls("asi", "ASI", PAL.orange, out, { ...PANE, digits: 1, priceLines: [LEVEL(0)] })];
    }
    case "chandelier": {
      const length = v("length");
      const mult = v("mult");
      const atr = atrSeries(HI, LO, CL, length);
      const longest = highestSeries(HI, length);
      const shortest = lowestSeries(LO, length);
      return [
        Ls("chand-long", `Largo ${length}`, PAL.green, zip(longest, atr, (h, a) => h - mult * a)),
        Ls("chand-short", `Corto ${length}`, PAL.red, zip(shortest, atr, (l, a) => l + mult * a)),
      ];
    }
    case "vstop": {
      const length = v("length");
      const mult = v("mult");
      const atr = atrSeries(HI, LO, CL, length);
      const long = emptySeries(n);
      const short = emptySeries(n);
      let up = NaN;
      let down = NaN;
      let trend = 1;
      for (let i = 0; i < n; i += 1) {
        const a = atr[i];
        const c = CL[i];
        if (a == null || c == null) continue;
        const srcUp = c - mult * a;
        const srcDown = c + mult * a;
        up = Number.isFinite(up) ? (c > up ? Math.max(up, srcUp) : srcUp) : srcUp;
        down = Number.isFinite(down) ? (c < down ? Math.min(down, srcDown) : srcDown) : srcDown;
        if (trend === 1 && c < up) {
          trend = -1;
          down = srcDown;
        } else if (trend === -1 && c > down) {
          trend = 1;
          up = srcUp;
        }
        if (trend === 1) long[i] = up;
        else short[i] = down;
      }
      return [
        Ls("vstop-long", "Stop alcista", PAL.green, long),
        Ls("vstop-short", "Stop bajista", PAL.red, short),
      ];
    }
    case "pivot":
    case "pivot_fib": {
      const keys = ["P", "R1", "R2", "R3", "S1", "S2", "S3"] as const;
      const series: Record<string, SeriesValues> = {};
      for (const key of keys) series[key] = emptySeries(n);
      const levels = (h: number, l: number, c: number) => {
        const p = (h + l + c) / 3;
        if (config.kind === "pivot_fib") {
          const r = h - l;
          return [p, p + 0.382 * r, p + 0.618 * r, p + r, p - 0.382 * r, p - 0.618 * r, p - r];
        }
        return [p, 2 * p - l, p + (h - l), h + 2 * (p - l), 2 * p - h, p - (h - l), l - 2 * (h - p)];
      };
      const assign = (i: number, values: number[]) => keys.forEach((key, k) => (series[key][i] = values[k]));
      if (intraday) {
        let day = -1;
        let high = -Infinity;
        let low = Infinity;
        let close = 0;
        let current: number[] | null = null;
        for (let i = 0; i < n; i += 1) {
          const d = Math.floor(bars[i].raw / 86_400);
          if (day !== -1 && d !== day) {
            current = levels(high, low, close);
            high = -Infinity;
            low = Infinity;
          }
          day = d;
          high = Math.max(high, bars[i].high);
          low = Math.min(low, bars[i].low);
          close = bars[i].close;
          if (current) assign(i, current);
        }
      } else {
        for (let i = 1; i < n; i += 1) {
          assign(i, levels(bars[i - 1].high, bars[i - 1].low, bars[i - 1].close));
        }
      }
      return [
        Ls("pivot-p", "Pivote", PAL.amber, series.P),
        Ls("pivot-r1", "R1", PAL.rose, series.R1),
        Ls("pivot-r2", "R2", PAL.rose, series.R2),
        Ls("pivot-r3", "R3", PAL.rose, series.R3),
        Ls("pivot-s1", "S1", PAL.green, series.S1),
        Ls("pivot-s2", "S2", PAL.green, series.S2),
        Ls("pivot-s3", "S3", PAL.green, series.S3),
      ];
    }
    case "zigzag": {
      const pct = v("desviacion") / 100;
      const out = emptySeries(n);
      if (n < 2) return [Ls("zigzag", "Zig Zag", PAL.orange, out)];
      const pivots: Array<{ index: number; price: number }> = [];
      let dir = 0;
      let extIndex = 0;
      let extPrice: number = CL[0];
      for (let i = 1; i < n; i += 1) {
        const c = CL[i];
        if (c == null) continue;
        if (dir === 0) {
          if (c > extPrice * (1 + pct)) {
            pivots.push({ index: extIndex, price: extPrice });
            dir = 1;
            extIndex = i;
            extPrice = c;
          } else if (c < extPrice * (1 - pct)) {
            pivots.push({ index: extIndex, price: extPrice });
            dir = -1;
            extIndex = i;
            extPrice = c;
          } else if (c > extPrice) {
            extIndex = i;
            extPrice = c;
          }
          continue;
        }
        if (dir === 1) {
          if (c > extPrice) {
            extPrice = c;
            extIndex = i;
          } else if (c <= extPrice * (1 - pct)) {
            pivots.push({ index: extIndex, price: extPrice });
            dir = -1;
            extPrice = c;
            extIndex = i;
          }
        } else if (c < extPrice) {
          extPrice = c;
          extIndex = i;
        } else if (c >= extPrice * (1 + pct)) {
          pivots.push({ index: extIndex, price: extPrice });
          dir = 1;
          extPrice = c;
          extIndex = i;
        }
      }
      if (pivots.length === 0) pivots.push({ index: 0, price: CL[0] });
      const last = pivots[pivots.length - 1];
      if (extIndex !== last.index) pivots.push({ index: extIndex, price: extPrice });
      for (const point of pivots) out[point.index] = point.price;
      return [Ls("zigzag", `Zig Zag ${v("desviacion")}%`, PAL.orange, out)];
    }

    /* ---------- Osciladores ---------- */
    case "rsi": {
      const length = v("length");
      return [Ls("rsi", `RSI ${length}`, PAL.pink, rsiSeries(CL, length), { ...PANE, digits: 1, priceLines: RSI_LEVELS })];
    }
    case "macd": {
      const fast = v("fast");
      const slow = Math.max(fast, v("slow"));
      const fastLine = emaSeries(CL, fast);
      const slowLine = emaSeries(CL, slow);
      const macd = zip(fastLine, slowLine, (a, b) => a - b);
      const signal = emaSeries(macd, v("signal"));
      const hist = zip(macd, signal, (a, b) => a - b);
      return [
        Ls("macd", "MACD", PAL.blue, macd, PANE),
        Ls("macd-signal", "Señal", PAL.amber, signal, PANE),
        Hs("macd-hist", "Histograma", PAL.slate, hist, { format: "price", priceLines: undefined }),
      ];
    }
    case "stoch": {
      const kPeriod = v("k");
      const hh = highestSeries(HI, kPeriod);
      const ll = lowestSeries(LO, kPeriod);
      const raw = emptySeries(n);
      for (let i = 0; i < n; i += 1) {
        const top = hh[i];
        const bot = ll[i];
        if (top == null || bot == null || top === bot) continue;
        raw[i] = (100 * (CL[i] - bot)) / (top - bot);
      }
      const k = smaSeries(raw, v("smoothK"));
      const d = smaSeries(k, v("d"));
      return [
        Ls("stoch-k", "%K", PAL.cyan, k, { ...PANE, digits: 1, priceLines: [LEVEL(80), LEVEL(20)] }),
        Ls("stoch-d", "%D", PAL.amber, d, { ...PANE, digits: 1 }),
      ];
    }
    case "stoch_rsi": {
      const rsi = rsiSeries(CL, v("rsiLength"));
      const length = v("stochLength");
      const hh = highestSeries(rsi, length);
      const ll = lowestSeries(rsi, length);
      const raw = emptySeries(n);
      for (let i = 0; i < n; i += 1) {
        const value = rsi[i];
        const top = hh[i];
        const bot = ll[i];
        if (value == null || top == null || bot == null || top === bot) continue;
        raw[i] = (100 * (value - bot)) / (top - bot);
      }
      const k = smaSeries(raw, v("k"));
      const d = smaSeries(k, v("d"));
      return [
        Ls("stochrsi-k", "%K", PAL.cyan, k, { ...PANE, digits: 1, priceLines: [LEVEL(80), LEVEL(20)] }),
        Ls("stochrsi-d", "%D", PAL.amber, d, { ...PANE, digits: 1 }),
      ];
    }
    case "cci": {
      const length = v("length");
      const mean = smaSeries(HLC3, length);
      const out = emptySeries(n);
      for (let i = length - 1; i < n; i += 1) {
        const current = mean[i];
        if (current == null) continue;
        let dev = 0;
        let ok = true;
        for (let k = i - length + 1; k <= i; k += 1) {
          dev += Math.abs(HLC3[k] - current);
        }
        if (!ok || dev === 0) continue;
        out[i] = (HLC3[i] - current) / (0.015 * (dev / length));
      }
      return [Ls("cci", `CCI ${length}`, PAL.pink, out, { ...PANE, digits: 1, priceLines: [LEVEL(100), LEVEL(-100), LEVEL(0)] })];
    }
    case "wpr": {
      const length = v("length");
      const hh = highestSeries(HI, length);
      const ll = lowestSeries(LO, length);
      const out = emptySeries(n);
      for (let i = 0; i < n; i += 1) {
        const top = hh[i];
        const bot = ll[i];
        if (top == null || bot == null || top === bot) continue;
        out[i] = (-100 * (top - CL[i])) / (top - bot);
      }
      return [Ls("wpr", `Williams %R ${length}`, PAL.pink, out, { ...PANE, digits: 1, priceLines: [LEVEL(-20), LEVEL(-80)] })];
    }
    case "cmo": {
      const length = v("length");
      const out = emptySeries(n);
      for (let i = length; i < n; i += 1) {
        let up = 0;
        let down = 0;
        let ok = true;
        for (let k = i - length + 1; k <= i; k += 1) {
          if (CL[k] == null || CL[k - 1] == null) {
            ok = false;
            break;
          }
          const delta = CL[k] - CL[k - 1];
          if (delta > 0) up += delta;
          else down -= delta;
        }
        if (ok && up + down > 0) out[i] = (100 * (up - down)) / (up + down);
      }
      return [Ls("cmo", `CMO ${length}`, PAL.cyan, out, { ...PANE, digits: 1, priceLines: [LEVEL(50), LEVEL(-50), LEVEL(0)] })];
    }
    case "mom": {
      const length = v("length");
      const out = emptySeries(n);
      for (let i = length; i < n; i += 1) {
        if (CL[i] != null && CL[i - length] != null) out[i] = CL[i] - CL[i - length];
      }
      return [Ls("mom", `Momentum ${length}`, PAL.blue, out, { ...PANE, digits: 4, priceLines: [LEVEL(0)] })];
    }
    case "roc": {
      const length = v("length");
      return [Ls("roc", `ROC ${length}`, PAL.blue, rocSeries(CL, length), { ...PANE, digits: 2, priceLines: [LEVEL(0)] })];
    }
    case "trix": {
      const length = v("length");
      const e1 = emaSeries(CL, length);
      const e2 = emaSeries(e1, length);
      const e3 = emaSeries(e2, length);
      const trix = emptySeries(n);
      for (let i = 1; i < n; i += 1) {
        const current = e3[i];
        const previous = e3[i - 1];
        if (current != null && previous != null && previous !== 0) trix[i] = (100 * (current - previous)) / previous;
      }
      return [
        Ls("trix", `TRIX ${length}`, PAL.cyan, trix, { ...PANE, digits: 3, priceLines: [LEVEL(0)] }),
        Ls("trix-signal", "Señal", PAL.amber, emaSeries(trix, v("signal")), { ...PANE, digits: 3 }),
      ];
    }
    case "ultimate": {
      const bp = emptySeries(n);
      const tr = emptySeries(n);
      for (let i = 1; i < n; i += 1) {
        if (CL[i] == null || CL[i - 1] == null || LO[i] == null || HI[i] == null) continue;
        bp[i] = CL[i] - Math.min(LO[i], CL[i - 1]);
        tr[i] = Math.max(HI[i], CL[i - 1]) - Math.min(LO[i], CL[i - 1]);
      }
      const avg = (period: number) => zip(rollingSumSeries(bp, period), rollingSumSeries(tr, period), (b, t) => (t > 0 ? b / t : NaN));
      const a1 = avg(v("p1"));
      const a2 = avg(v("p2"));
      const a3 = avg(v("p3"));
      const out = emptySeries(n);
      for (let i = 0; i < n; i += 1) {
        const x1 = a1[i];
        const x2 = a2[i];
        const x3 = a3[i];
        if (x1 != null && x2 != null && x3 != null) out[i] = (100 * (4 * x1 + 2 * x2 + x3)) / 7;
      }
      return [Ls("ultimate", `Ultimate ${v("p1")}, ${v("p2")}, ${v("p3")}`, PAL.cyan, out, { ...PANE, digits: 1, priceLines: [LEVEL(70), LEVEL(30)] })];
    }
    case "awesome": {
      const ao = zip(smaSeries(HL2, v("fast")), smaSeries(HL2, v("slow")), (a, b) => a - b);
      return [Hs("ao", `AO ${v("fast")}, ${v("slow")}`, PAL.green, ao, { priceLines: [LEVEL(0)] })];
    }
    case "accelerator": {
      const ao = zip(smaSeries(HL2, v("fast")), smaSeries(HL2, v("slow")), (a, b) => a - b);
      const ac = zip(ao, smaSeries(ao, v("signal")), (a, b) => a - b);
      return [Hs("ac", `AC ${v("fast")}, ${v("slow")}`, PAL.cyan, ac, { priceLines: [LEVEL(0)] })];
    }
    case "fisher": {
      const length = v("length");
      const fisher = emptySeries(n);
      const hh = highestSeries(HI, length);
      const ll = lowestSeries(LO, length);
      let value = 0;
      let prevFish = 0;
      for (let i = length - 1; i < n; i += 1) {
        const top = hh[i];
        const bot = ll[i];
        if (top == null || bot == null || top === bot) continue;
        const ratio = (HL2[i] - bot) / (top - bot);
        value = 0.66 * (ratio - 0.5) * 2 + 0.67 * value;
        value = Math.max(-0.999, Math.min(0.999, value));
        const fish = 0.5 * Math.log((1 + value) / (1 - value)) + 0.5 * prevFish;
        fisher[i] = fish;
        prevFish = fish;
      }
      return [
        Ls("fisher", `Fisher ${length}`, PAL.cyan, fisher, { ...PANE, digits: 2, priceLines: [LEVEL(1.5), LEVEL(-1.5)] }),
        Ls("fisher-trigger", "Disparo", PAL.amber, fisher.map((_, i) => (i > 0 ? fisher[i - 1] : null)), { ...PANE, digits: 2 }),
      ];
    }
    case "kst": {
      const parts = [
        [v("r1"), v("s1"), 1],
        [v("r2"), v("s2"), 2],
        [v("r3"), v("s3"), 3],
        [v("r4"), v("s4"), 4],
      ];
      let kst: SeriesValues = emptySeries(n);
      for (const [rocLen, smaLen, weight] of parts) {
        const part = smaSeries(rocSeries(CL, rocLen), smaLen);
        kst = mapS(zip(kst, part, (a, b) => (a as number) + 0 + b * weight), (x) => x);
        for (let i = 0; i < n; i += 1) {
          if (kst[i] == null && part[i] != null && weight === 1) kst[i] = part[i];
        }
      }
      return [
        Ls("kst", "KST", PAL.cyan, kst, { ...PANE, digits: 2, priceLines: [LEVEL(0)] }),
        Ls("kst-signal", "Señal", PAL.amber, emaSeries(kst, v("signal")), { ...PANE, digits: 2 }),
      ];
    }
    case "klinger": {
      const fast = v("fast");
      const slow = v("slow");
      const vf = emptySeries(n);
      let cumDm = 0;
      let prevHlc = NaN;
      for (let i = 0; i < n; i += 1) {
        if (HI[i] == null || LO[i] == null || CL[i] == null || VOL[i] == null) continue;
        const hlc = HI[i] + LO[i] + CL[i];
        const dm = HI[i] - LO[i];
        cumDm += dm;
        const trend = Number.isNaN(prevHlc) ? 0 : hlc > prevHlc ? 1 : -1;
        prevHlc = hlc;
        vf[i] = cumDm !== 0 ? VOL[i] * Math.abs(2 * (dm / cumDm - 1)) * trend * 100 : 0;
      }
      const ko = zip(emaSeries(vf, fast), emaSeries(vf, slow), (a, b) => a - b);
      return [
        Ls("klinger", `Klinger ${fast}, ${slow}`, PAL.cyan, ko, { ...PANE, digits: 2, priceLines: [LEVEL(0)] }),
        Ls("klinger-signal", "Señal", PAL.amber, emaSeries(ko, v("signal")), { ...PANE, digits: 2 }),
      ];
    }
    case "rvi": {
      const length = v("length");
      const num = zip(CL, OP, (c, o) => c - o);
      const den = zip(HI, LO, (h, l) => h - l);
      // RVI de TradingView: media simétrica ponderada SWMA (1, 2, 2, 1) / 6.
      const swma = (values: SeriesValues) => {
        const out = emptySeries(values.length);
        for (let i = 3; i < values.length; i += 1) {
          const a = values[i - 3];
          const b = values[i - 2];
          const c = values[i - 1];
          const d = values[i];
          if (a == null || b == null || c == null || d == null) continue;
          out[i] = (a + 2 * b + 2 * c + d) / 6;
        }
        return out;
      };
      const rvi = zip(swma(num), swma(den), (a, b) => (b !== 0 ? a / b : NaN));
      return [
        Ls("rvi", `RVI ${length}`, PAL.cyan, rvi, { ...PANE, digits: 4, priceLines: [LEVEL(0)] }),
        Ls("rvi-signal", "Señal", PAL.amber, swma(rvi), { ...PANE, digits: 4 }),
      ];
    }
    case "tsi": {
      const change = emptySeries(n);
      const absChange = emptySeries(n);
      for (let i = 1; i < n; i += 1) {
        if (CL[i] == null || CL[i - 1] == null) continue;
        change[i] = CL[i] - CL[i - 1];
        absChange[i] = Math.abs(CL[i] - CL[i - 1]);
      }
      const long = v("long");
      const short = v("short");
      const num = emaSeries(emaSeries(change, long), short);
      const den = emaSeries(emaSeries(absChange, long), short);
      const tsi = zip(num, den, (a, b) => (b > 0 ? (100 * a) / b : NaN));
      return [
        Ls("tsi", `TSI ${long}, ${short}`, PAL.cyan, tsi, { ...PANE, digits: 2, priceLines: [LEVEL(0)] }),
        Ls("tsi-signal", "Señal", PAL.amber, emaSeries(tsi, v("signal")), { ...PANE, digits: 2 }),
      ];
    }
    case "connors_rsi": {
      const streak = emptySeries(n);
      // La racha empieza en 0 (no en null): si no, rsiSeries sale vacío y el indicador nunca se dibuja.
      streak[0] = 0;
      let run = 0;
      for (let i = 1; i < n; i += 1) {
        if (CL[i] == null || CL[i - 1] == null) continue;
        if (CL[i] > CL[i - 1]) run = run > 0 ? run + 1 : 1;
        else if (CL[i] < CL[i - 1]) run = run < 0 ? run - 1 : -1;
        else run = 0;
        streak[i] = run;
      }
      const a = rsiSeries(CL, v("rsi"));
      const b = rsiSeries(streak, v("streak"));
      const c = percentRankSeries(rocSeries(CL, 1), v("rank"));
      const out = emptySeries(n);
      for (let i = 0; i < n; i += 1) {
        const x1 = a[i];
        const x2 = b[i];
        const x3 = c[i];
        if (x1 != null && x2 != null && x3 != null) out[i] = (x1 + x2 + x3) / 3;
      }
      return [Ls("connors", `Connors RSI ${v("rsi")}, ${v("streak")}, ${v("rank")}`, PAL.pink, out, { ...PANE, digits: 1, priceLines: [LEVEL(70), LEVEL(30)] })];
    }
    case "coppock": {
      const sum = zip(rocSeries(CL, v("roc1")), rocSeries(CL, v("roc2")), (a, b) => a + b);
      return [Ls("coppock", `Coppock ${v("wma")}`, PAL.cyan, wmaSeries(sum, v("wma")), { ...PANE, digits: 2, priceLines: [LEVEL(0)] })];
    }
    case "dpo": {
      const length = v("length");
      const shift = Math.floor(length / 2) + 1;
      const mean = smaSeries(CL, length);
      const out = emptySeries(n);
      for (let i = 0; i < n; i += 1) {
        const current = i >= shift ? mean[i] : null;
        if (current != null) out[i] = CL[i - shift] - current;
      }
      return [Ls("dpo", `DPO ${length}`, PAL.blue, out, { ...PANE, digits: 4, priceLines: [LEVEL(0)] })];
    }
    case "price_osc": {
      const fast = v("fast");
      const slow = Math.max(fast, v("slow"));
      const out = zip(emaSeries(CL, fast), emaSeries(CL, slow), (a, b) => (b !== 0 ? (100 * (a - b)) / b : NaN));
      return [Ls("price_osc", `PO ${fast}, ${slow}`, PAL.cyan, out, { ...PANE, digits: 2, priceLines: [LEVEL(0)] })];
    }
    case "bop": {
      const raw = emptySeries(n);
      for (let i = 0; i < n; i += 1) {
        if (CL[i] == null || OP[i] == null || HI[i] == null || LO[i] == null) continue;
        const range = HI[i] - LO[i];
        if (range !== 0) raw[i] = (CL[i] - OP[i]) / range;
      }
      return [Ls("bop", `BOP ${v("length")}`, PAL.cyan, smaSeries(raw, v("length")), { ...PANE, digits: 3, priceLines: [LEVEL(0)] })];
    }
    case "smi": {
      const length = v("length");
      const smooth = v("smooth");
      const mid = zip(highestSeries(HI, length), lowestSeries(LO, length), (h, l) => (h + l) / 2);
      const m = zip(CL, mid, (c, md) => c - md);
      const halfRange = mapS(zip(HI, LO, (h, l) => h - l), (x) => x / 2);
      const num = emaSeries(emaSeries(m, smooth), smooth);
      const den = emaSeries(emaSeries(halfRange, smooth), smooth);
      const smi = zip(num, den, (a, b) => (b > 0 ? (100 * a) / b : NaN));
      return [
        Ls("smi", `SMI ${length}`, PAL.cyan, smi, { ...PANE, digits: 2, priceLines: [LEVEL(25), LEVEL(-25), LEVEL(0)] }),
        Ls("smi-signal", "Señal", PAL.amber, emaSeries(smi, v("signal")), { ...PANE, digits: 2 }),
      ];
    }
    case "chaikin_vol": {
      const range = zip(HI, LO, (h, l) => h - l);
      return [
        Ls("chaikin_vol", `CHV ${v("length")}`, PAL.amber, rocSeries(emaSeries(range, v("length")), v("roc")), { ...PANE, digits: 2, priceLines: [LEVEL(0)] }),
      ];
    }

    /* ---------- Volumen ---------- */
    case "vwap": {
      const bands = v("bandas");
      const out = emptySeries(n);
      const upper = emptySeries(n);
      const lower = emptySeries(n);
      let sumPV = 0;
      let sumV = 0;
      let sumPV2 = 0;
      let currentDay: number | null = null;
      for (let i = 0; i < n; i += 1) {
        const bar = bars[i];
        if (!intraday) {
          // En velas diarias o mayores cada vela es su propia sesión: VWAP = precio típico de la vela.
          sumPV = 0;
          sumV = 0;
          sumPV2 = 0;
        } else {
          const day = Math.floor(bar.raw / 86_400);
          if (currentDay != null && day !== currentDay) {
            sumPV = 0;
            sumV = 0;
            sumPV2 = 0;
          }
          currentDay = day;
        }
        const typical = (bar.high + bar.low + bar.close) / 3;
        const weight = bar.volume > 0 ? bar.volume : 1;
        sumPV += typical * weight;
        sumV += weight;
        sumPV2 += typical * typical * weight;
        if (sumV <= 0) continue;
        const vwap = sumPV / sumV;
        out[i] = vwap;
        if (bands > 0) {
          const variance = Math.max(0, sumPV2 / sumV - vwap * vwap);
          const sigma = Math.sqrt(variance);
          upper[i] = vwap + bands * sigma;
          lower[i] = vwap - bands * sigma;
        }
      }
      const result = [Ls("vwap", "VWAP", bands > 0 ? "#34D399" : PAL.cyan, out)];
      if (bands > 0) {
        result.push(
          Ls("vwap-upper", "Banda superior", "rgba(244,114,182,0.8)", upper),
          Ls("vwap-lower", "Banda inferior", "rgba(244,114,182,0.8)", lower),
        );
      }
      return result;
    }
    case "obv": {
      const out = emptySeries(n);
      let acc = 0;
      for (let i = 0; i < n; i += 1) {
        if (i > 0 && CL[i] != null && CL[i - 1] != null) {
          if (CL[i] > CL[i - 1]) acc += VOL[i] ?? 0;
          else if (CL[i] < CL[i - 1]) acc -= VOL[i] ?? 0;
        }
        out[i] = acc;
      }
      return [Ls("obv", `OBV`, PAL.cyan, out, { ...PANE, digits: 0 })];
    }
    case "mfi": {
      const length = v("length");
      const out = emptySeries(n);
      for (let i = length; i < n; i += 1) {
        let positive = 0;
        let negative = 0;
        let ok = true;
        for (let k = i - length + 1; k <= i; k += 1) {
          if (HLC3[k] == null || HLC3[k - 1] == null || VOL[k] == null) {
            ok = false;
            break;
          }
          const flow = HLC3[k] * VOL[k];
          if (HLC3[k] > HLC3[k - 1]) positive += flow;
          else if (HLC3[k] < HLC3[k - 1]) negative += flow;
        }
        if (!ok) continue;
        out[i] = negative === 0 ? (positive === 0 ? 50 : 100) : 100 - 100 / (1 + positive / negative);
      }
      return [Ls("mfi", `MFI ${length}`, PAL.cyan, out, { ...PANE, digits: 1, priceLines: [LEVEL(80), LEVEL(20)] })];
    }
    case "adl": {
      const out = emptySeries(n);
      let acc = 0;
      for (let i = 0; i < n; i += 1) {
        if (HI[i] == null || LO[i] == null || CL[i] == null || VOL[i] == null) continue;
        const range = HI[i] - LO[i];
        const mfv = range !== 0 ? ((CL[i] - LO[i] - (HI[i] - CL[i])) / range) * VOL[i] : 0;
        acc += mfv;
        out[i] = acc;
      }
      return [Ls("adl", "ADL", PAL.cyan, out, { ...PANE, digits: 0 })];
    }
    case "chaikin_osc": {
      const adl = emptySeries(n);
      let acc = 0;
      for (let i = 0; i < n; i += 1) {
        if (HI[i] == null || LO[i] == null || CL[i] == null || VOL[i] == null) continue;
        const range = HI[i] - LO[i];
        acc += range !== 0 ? ((CL[i] - LO[i] - (HI[i] - CL[i])) / range) * VOL[i] : 0;
        adl[i] = acc;
      }
      const osc = zip(emaSeries(adl, v("fast")), emaSeries(adl, v("slow")), (a, b) => a - b);
      return [Ls("chaikin_osc", `Chaikin ${v("fast")}, ${v("slow")}`, PAL.cyan, osc, { ...PANE, digits: 0, priceLines: [LEVEL(0)] })];
    }
    case "cmf": {
      const length = v("length");
      const mfv = emptySeries(n);
      for (let i = 0; i < n; i += 1) {
        if (HI[i] == null || LO[i] == null || CL[i] == null || VOL[i] == null) continue;
        const range = HI[i] - LO[i];
        mfv[i] = range !== 0 ? ((CL[i] - LO[i] - (HI[i] - CL[i])) / range) * VOL[i] : 0;
      }
      const out = zip(rollingSumSeries(mfv, length), rollingSumSeries(VOL, length), (a, b) => (b > 0 ? a / b : NaN));
      return [Ls("cmf", `CMF ${length}`, PAL.cyan, out, { ...PANE, digits: 3, priceLines: [LEVEL(0)] })];
    }
    case "eom": {
      const length = v("length");
      const raw = emptySeries(n);
      for (let i = 1; i < n; i += 1) {
        if (HI[i] == null || LO[i] == null || VOL[i] == null || HL2[i] == null || HL2[i - 1] == null) continue;
        const range = HI[i] - LO[i];
        if (range <= 0 || VOL[i] <= 0) continue;
        raw[i] = ((HL2[i] - HL2[i - 1]) * range) / VOL[i];
      }
      return [Ls("eom", `EOM ${length}`, PAL.cyan, smaSeries(raw, length), { ...PANE, digits: 4, priceLines: [LEVEL(0)] })];
    }
    case "efi": {
      const raw = emptySeries(n);
      for (let i = 1; i < n; i += 1) {
        if (CL[i] == null || CL[i - 1] == null || VOL[i] == null) continue;
        raw[i] = (CL[i] - CL[i - 1]) * VOL[i];
      }
      return [Ls("efi", `EFI ${v("length")}`, PAL.cyan, emaSeries(raw, v("length")), { ...PANE, digits: 0, priceLines: [LEVEL(0)] })];
    }
    case "pvt": {
      const out = emptySeries(n);
      let acc = 0;
      for (let i = 1; i < n; i += 1) {
        if (CL[i] == null || CL[i - 1] == null || CL[i - 1] === 0 || VOL[i] == null) {
          out[i] = acc;
          continue;
        }
        acc += ((CL[i] - CL[i - 1]) / CL[i - 1]) * VOL[i];
        out[i] = acc;
      }
      out[0] = 0;
      return [Ls("pvt", "PVT", PAL.cyan, out, { ...PANE, digits: 0 })];
    }
    case "cvd": {
      const out = emptySeries(n);
      let acc = 0;
      for (let i = 0; i < n; i += 1) {
        const vol = VOL[i];
        const c = CL[i];
        const o = OP[i];
        if (vol == null || c == null || o == null) continue;
        acc += c >= o ? vol : -vol;
        out[i] = acc;
      }
      return [Ls("cvd", "CVD", PAL.cyan, out, { ...PANE, digits: 0 })];
    }
    case "nvi":
    case "pvi": {
      const negative = config.kind === "nvi";
      const out = emptySeries(n);
      let acc = 1000;
      if (n > 0) out[0] = acc;
      for (let i = 1; i < n; i += 1) {
        const c = CL[i];
        const pc = CL[i - 1];
        const vol = VOL[i];
        const pv = VOL[i - 1];
        if (c == null || pc == null || vol == null || pv == null) continue;
        const change = negative ? vol < pv : vol > pv;
        if (change && pc !== 0) acc *= 1 + (c - pc) / pc;
        out[i] = acc;
      }
      return [Ls(config.kind, negative ? "NVI" : "PVI", PAL.cyan, out, { ...PANE, digits: 1 })];
    }
    case "net_volume": {
      const out = emptySeries(n);
      for (let i = 0; i < n; i += 1) {
        if (CL[i] == null || OP[i] == null || VOL[i] == null) continue;
        out[i] = CL[i] >= OP[i] ? VOL[i] : -VOL[i];
      }
      return [Hs("net_volume", "Volumen neto", PAL.cyan, out, { digits: 0 })];
    }
    case "volume": {
      return [Hs("volume", "Volumen", PAL.slate, VOL, { digits: 0, format: "price" })];
    }
    case "volume_osc": {
      const shortS = smaSeries(VOL, v("short"));
      const longS = smaSeries(VOL, v("long"));
      const out = zip(shortS, longS, (a, b) => (b > 0 ? (100 * (a - b)) / b : NaN));
      return [Ls("volume_osc", `Vol Osc ${v("short")}, ${v("long")}`, PAL.cyan, out, { ...PANE, digits: 2, priceLines: [LEVEL(0)] })];
    }

    /* ---------- Otros ---------- */
    case "avg_price": {
      return [Ls("avg_price", "Precio medio", PAL.slate, OHLC4)];
    }
    case "typical_price": {
      return [Ls("typical_price", "Precio típico", PAL.slate, HLC3)];
    }
    case "median_price": {
      return [Ls("median_price", "Precio mediano", PAL.slate, HL2)];
    }
  }
}

export function lastValue(values: SeriesValues): number | null {
  for (let i = values.length - 1; i >= 0; i -= 1) {
    const value = values[i];
    if (value != null && Number.isFinite(value)) return value;
  }
  return null;
}

export function sanitizeIndicators(value: unknown): IndicatorConfig[] {
  if (!Array.isArray(value)) return [];
  const kinds = new Set(INDICATOR_META.map((meta) => meta.kind));
  const out: IndicatorConfig[] = [];
  const seen = new Set<string>();
  value.slice(0, 32).forEach((raw, index) => {
    if (!raw || typeof raw !== "object") return;
    const item = raw as Partial<IndicatorConfig>;
    if (typeof item.kind !== "string" || !kinds.has(item.kind as IndicatorKind)) return;
    const meta = indicatorMeta(item.kind as IndicatorKind);
    let id = typeof item.id === "string" && item.id ? item.id : `ind_${index}`;
    while (seen.has(id)) id = `${id}_${index}`;
    seen.add(id);
    const params: Record<string, number | string> = {};
    for (const param of meta.params) {
      const rawValue =
        item.params && typeof item.params === "object" ? item.params[param.key] : undefined;
      if (param.color) {
        const fallback = typeof param.default === "string" ? param.default.toUpperCase() : "#FFFFFF";
        params[param.key] =
          typeof rawValue === "string" && HEX_COLOR.test(rawValue)
            ? rawValue.toUpperCase()
            : fallback;
        continue;
      }
      if (param.options) {
        params[param.key] =
          typeof rawValue === "string" && param.options.includes(rawValue)
            ? rawValue
            : typeof param.default === "string"
              ? param.default
              : (param.options[0] ?? "");
        continue;
      }
      const fallback = typeof param.default === "number" ? param.default : 0;
      const finite = typeof rawValue === "number" && Number.isFinite(rawValue) ? rawValue : fallback;
      const clamped = Math.min(param.max, Math.max(param.min, finite));
      params[param.key] = param.integer ? Math.round(clamped) : clamped;
    }
    out.push({
      id,
      kind: item.kind as IndicatorKind,
      params,
      enabled: item.enabled !== false,
    });
  });
  return out;
}

export function sanitizeScripts(value: unknown): ScriptConfig[] {
  if (!Array.isArray(value)) return [];
  const out: ScriptConfig[] = [];
  const seen = new Set<string>();
  value.slice(0, 20).forEach((raw, index) => {
    if (!raw || typeof raw !== "object") return;
    const item = raw as Partial<ScriptConfig>;
    if (typeof item.source !== "string") return;
    let id = typeof item.id === "string" && item.id ? item.id : `scr_${index}`;
    while (seen.has(id)) id = `${id}_${index}`;
    seen.add(id);
    const name =
      typeof item.name === "string" && item.name.trim()
        ? item.name.trim().slice(0, 60)
        : `Script ${index + 1}`;
    const origin =
      item.origin === "catalog" || item.origin === "pine" || item.origin === "user"
        ? item.origin
        : undefined;
    const catalogId =
      typeof item.catalogId === "string" && item.catalogId.trim()
        ? item.catalogId.trim().slice(0, 60)
        : undefined;
    const params: Record<string, number | boolean> = {};
    if (item.params && typeof item.params === "object" && !Array.isArray(item.params)) {
      let count = 0;
      for (const [key, rawValue] of Object.entries(item.params)) {
        if (count >= 32) break;
        if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
        if (typeof rawValue === "number" && Number.isFinite(rawValue)) {
          params[key] = rawValue;
          count += 1;
        } else if (typeof rawValue === "boolean") {
          params[key] = rawValue;
          count += 1;
        }
      }
    }
    const plotStyles: Record<string, { color?: string; visible?: boolean }> = {};
    if (
      item.plotStyles &&
      typeof item.plotStyles === "object" &&
      !Array.isArray(item.plotStyles)
    ) {
      let count = 0;
      for (const [key, rawStyle] of Object.entries(item.plotStyles)) {
        if (count >= 16) break;
        if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
        if (!rawStyle || typeof rawStyle !== "object") continue;
        const style = rawStyle as { color?: unknown; visible?: unknown };
        const entry: { color?: string; visible?: boolean } = {};
        if (typeof style.color === "string" && /^#[0-9a-fA-F]{6}$/.test(style.color)) {
          entry.color = style.color.toUpperCase();
        }
        if (typeof style.visible === "boolean") entry.visible = style.visible;
        if (entry.color || entry.visible !== undefined) {
          plotStyles[key] = entry;
          count += 1;
        }
      }
    }
    out.push({
      id,
      name,
      source: item.source.slice(0, 16000),
      enabled: item.enabled !== false,
      ...(catalogId ? { catalogId } : {}),
      ...(origin ? { origin } : {}),
      ...(Object.keys(params).length > 0 ? { params } : {}),
      ...(Object.keys(plotStyles).length > 0 ? { plotStyles } : {}),
    });
  });
  return out;
}

/* ------------------------------------------------------------------ */
/* Métricas del periodo                                                */
/* ------------------------------------------------------------------ */

export interface ChartMetrics {
  bars: number;
  last: number | null;
  change: number | null;
  changePercent: number | null;
  open: number | null;
  high: number | null;
  low: number | null;
  totalVolume: number;
  avgVolume: number | null;
  avgRangePercent: number | null;
  atr: number | null;
  atrPercent: number | null;
  volatility: number | null;
}

function periodsPerYear(interval: IntervalKey): number {
  const seconds = INTERVAL_SECONDS[interval];
  if (seconds >= 86_400 * 28) return 12;
  if (seconds >= 86_400 * 7) return 52;
  if (seconds >= 86_400) return 252;
  return 252 * ((6.5 * 3600) / seconds);
}

export function computeMetrics(bars: ChartBar[], interval: IntervalKey): ChartMetrics {
  if (bars.length === 0) {
    return {
      bars: 0,
      last: null,
      change: null,
      changePercent: null,
      open: null,
      high: null,
      low: null,
      totalVolume: 0,
      avgVolume: null,
      avgRangePercent: null,
      atr: null,
      atrPercent: null,
      volatility: null,
    };
  }

  const first = bars[0];
  const last = bars[bars.length - 1];
  let high = -Infinity;
  let low = Infinity;
  let totalVolume = 0;
  let volumeBars = 0;
  let rangeSum = 0;

  for (const bar of bars) {
    if (bar.high > high) high = bar.high;
    if (bar.low < low) low = bar.low;
    if (bar.volume > 0) {
      totalVolume += bar.volume;
      volumeBars += 1;
    }
    if (bar.close > 0) rangeSum += (bar.high - bar.low) / bar.close;
  }

  const change = last.close - first.open;
  const changePercent = first.open > 0 ? (change / first.open) * 100 : null;
  const avgRangePercent = bars.length > 0 ? (rangeSum / bars.length) * 100 : null;
  const avgVolume = volumeBars > 0 ? totalVolume / volumeBars : null;

  // ATR de Wilder (14 periodos).
  let atr: number | null = null;
  if (bars.length > 14) {
    let sum = 0;
    for (let i = 1; i <= 14; i += 1) {
      const bar = bars[i];
      const prevClose = bars[i - 1].close;
      sum += Math.max(
        bar.high - bar.low,
        Math.abs(bar.high - prevClose),
        Math.abs(bar.low - prevClose),
      );
    }
    let current = sum / 14;
    for (let i = 15; i < bars.length; i += 1) {
      const bar = bars[i];
      const prevClose = bars[i - 1].close;
      const tr = Math.max(
        bar.high - bar.low,
        Math.abs(bar.high - prevClose),
        Math.abs(bar.low - prevClose),
      );
      current = (current * 13 + tr) / 14;
    }
    atr = current;
  }
  const atrPercent = atr != null && last.close > 0 ? (atr / last.close) * 100 : null;

  // Volatilidad anualizada estimada a partir de retornos logarítmicos.
  let volatility: number | null = null;
  if (bars.length >= 3) {
    const returns: number[] = [];
    for (let i = 1; i < bars.length; i += 1) {
      const prev = bars[i - 1].close;
      const current = bars[i].close;
      if (prev > 0 && current > 0) returns.push(Math.log(current / prev));
    }
    if (returns.length >= 2) {
      const mean = returns.reduce((sum, value) => sum + value, 0) / returns.length;
      const variance =
        returns.reduce((sum, value) => sum + (value - mean) ** 2, 0) / returns.length;
      volatility = Math.sqrt(variance) * Math.sqrt(periodsPerYear(interval)) * 100;
    }
  }

  return {
    bars: bars.length,
    last: last.close,
    change,
    changePercent,
    open: first.open,
    high,
    low,
    totalVolume,
    avgVolume,
    avgRangePercent,
    atr,
    atrPercent,
    volatility,
  };
}
