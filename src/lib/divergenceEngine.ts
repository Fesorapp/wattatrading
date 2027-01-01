import type { ChartBar } from "@/lib/chartTime";

/* ------------------------------------------------------------------ */
/* Tipos y configuración pública                                      */
/* ------------------------------------------------------------------ */

export type DivergenceOscId =
  | "rsi"
  | "macd_hist"
  | "macd"
  | "stoch"
  | "obv"
  | "cvd"
  | "mfi";

export type DivergenceType = "regular" | "hidden" | "exaggerated";
export type DivergenceDirection = "bullish" | "bearish";
export type DivergenceState = "forming" | "confirmed" | "triggered" | "invalidated";
export type DivergenceGrade = "A+" | "A" | "B" | "C";

export const DIV_SOURCE_OPTIONS = ["Coherente", "Cierres", "Mechas"] as const;
export type DivSourceOption = (typeof DIV_SOURCE_OPTIONS)[number];

export const DIV_OSC_PANE_OPTIONS = [
  "RSI",
  "Auto",
  "MACD Hist",
  "MACD",
  "Estocástico",
  "OBV",
  "CVD aprox.",
  "MFI",
] as const;
export type DivOscPaneOption = (typeof DIV_OSC_PANE_OPTIONS)[number];

export interface DivergenceConfig {
  // Detección
  leftBars: number;
  rightBars: number;
  minBars: number;
  maxBars: number;
  source: DivSourceOption;
  strictObstruction: boolean;
  minScore: number;
  maxSignals: number;
  // Tipos de señal
  showRegular: boolean;
  showHidden: boolean;
  showExaggerated: boolean;
  showForming: boolean;
  showInvalidated: boolean;
  // Osciladores
  useRsi: boolean;
  useMacdHist: boolean;
  useMacdLine: boolean;
  useStoch: boolean;
  useObv: boolean;
  useCvd: boolean;
  useMfi: boolean;
  // Filtros y umbrales
  rsiLen: number;
  rsiExtremeHigh: number;
  rsiExtremeLow: number;
  minRsiDelta: number;
  requireElderZeroCross: boolean;
  exagAtrTol: number;
  stopAtrMult: number;
  // Visualización
  showLabels: boolean;
  showLevels: boolean;
  showSfp: boolean;
  showFormingPill: boolean;
  showOscPane: boolean;
  oscPaneMode: DivOscPaneOption;
  bullColor: string;
  bearColor: string;
  hiddenBullColor: string;
  hiddenBearColor: string;
}

export const DEFAULT_DIVERGENCE_CONFIG: DivergenceConfig = {
  leftBars: 3,
  rightBars: 3,
  minBars: 5,
  maxBars: 65,
  source: "Coherente",
  strictObstruction: true,
  minScore: 45,
  maxSignals: 12,
  showRegular: true,
  showHidden: true,
  showExaggerated: true,
  showForming: true,
  showInvalidated: false,
  useRsi: true,
  useMacdHist: true,
  useMacdLine: false,
  useStoch: false,
  useObv: true,
  useCvd: false,
  useMfi: false,
  rsiLen: 14,
  rsiExtremeHigh: 65,
  rsiExtremeLow: 35,
  minRsiDelta: 2,
  requireElderZeroCross: false,
  exagAtrTol: 0.18,
  stopAtrMult: 0.35,
  showLabels: true,
  showLevels: true,
  showSfp: true,
  showFormingPill: true,
  showOscPane: true,
  oscPaneMode: "RSI",
  bullColor: "#22C55E",
  bearColor: "#EF4444",
  hiddenBullColor: "#06B6D4",
  hiddenBearColor: "#F59E0B",
};

export interface DivergenceOscEvidence {
  id: DivergenceOscId;
  label: string;
  p1OscIndex: number;
  p2OscIndex: number;
  p1Value: number;
  p2Value: number;
  delta: number;
  normalizedDelta: number;
  extremeZone: boolean;
  elderZeroCross: boolean;
  failureSwing: boolean;
  /** Barra exacta donde ocurrió el Wilder Failure Swing (null si no ocurrió). */
  failureSwingBar: number | null;
  midlineRespected: boolean;
  priceMode: "close" | "wick";
}

export interface DivergenceChecklistItem {
  id: string;
  label: string;
  status: "pass" | "warn" | "fail" | "pending";
  detail: string;
}

export interface DivergenceLevels {
  /** Nivel de ruptura estructural (CHoCH / MSS) o cierre de rechazo. */
  triggerPrice: number;
  triggerLabel: string;
  triggerBar: number;
  /** Stop Loss estructural detrás del extremo + margen ATR. */
  stopPrice: number;
  /** TP1 conservador (liquidez interna o 1:2 R:R). */
  tp1Price: number;
  /** TP2 proyectado (Cardwell para ocultas o 1:3 / estructura). */
  tp2Price: number;
  rr1: number;
  rr2: number;
  atr: number;
}

export interface DivergenceSignal {
  id: string;
  type: DivergenceType;
  direction: DivergenceDirection;
  state: DivergenceState;
  p1Index: number;
  p2Index: number;
  p1Price: number;
  p2Price: number;
  /** Barra a partir de la cual la señal es causalmente observable. */
  confirmedAt: number;
  /** Barra en que se activó el gatillo (si state === "triggered"). */
  triggeredAt: number | null;
  triggerKind: "CHoCH" | "Failure Swing" | "Rechazo" | null;
  invalidatedAt: number | null;
  barSpan: number;
  /** Velas transcurridas desde p2 hasta la última vela actual (0 = vela viva). */
  ageBars: number;
  priceDeltaPct: number;
  /** Evidencia del oscilador principal (el de mayor peso/puntuación). */
  primaryOsc: DivergenceOscId;
  oscillators: DivergenceOscEvidence[];
  /** Número de divergencias consecutivas en la misma dirección (1, 2, 3+). */
  chainCount: number;
  sfpSweep: boolean;
  rejectionCandle: boolean;
  structureZone: "extremo" | "media" | "contra";
  regime: "alcista" | "bajista" | "rango";
  rsiRegime: "alcista" | "bajista" | "neutro";
  adx: number | null;
  score: number;
  grade: DivergenceGrade;
  /** Etiqueta compacta para el gráfico (ej. "REG↓ 82", "…OCU↑ 68"). */
  badge: string;
  /** Título completo para el popup. */
  title: string;
  /** Explicación precisa de POR QUÉ se detecta esta señal. */
  why: string;
  /** Explicación táctica de CÓMO validarla y gestionarla. */
  how: string;
  /** Advertencias críticas de régimen, saturación o cascada. */
  warnings: string[];
  checklist: DivergenceChecklistItem[];
  levels: DivergenceLevels;
  priceMode: "close" | "wick";
}

export interface DivergenceMarketRegime {
  trend: "alcista" | "bajista" | "rango";
  rsiRegime: "alcista" | "bajista" | "neutro";
  adx: number | null;
  rsi: number | null;
  emaSlow: number | null;
  emaSlope: number | null;
  atr: number | null;
  saturation: "overbought" | "oversold" | null;
}

export interface DivergenceEngineResult {
  signals: DivergenceSignal[];
  formingCount: number;
  triggeredCount: number;
  confirmedCount: number;
  regime: DivergenceMarketRegime;
  /** Índice de la señal más relevante activa o recién formada. */
  featuredId: string | null;
  /** Series calculadas de los osciladores activos (para el sub-panel de momentum). */
  oscSeries: Partial<Record<DivergenceOscId, Array<number | null>>>;
}

/* ------------------------------------------------------------------ */
/* Helpers matemáticos puros (sin dependencias de DOM ni React)       */
/* ------------------------------------------------------------------ */

type NullableSeries = Array<number | null>;

const OSC_META: Record<
  DivergenceOscId,
  { label: string; weight: number; closeBased: boolean; bounded: boolean }
> = {
  rsi: { label: "RSI", weight: 1.0, closeBased: true, bounded: true },
  macd_hist: { label: "MACD Hist", weight: 0.9, closeBased: true, bounded: false },
  macd: { label: "MACD", weight: 0.85, closeBased: true, bounded: false },
  stoch: { label: "Estocástico", weight: 0.65, closeBased: false, bounded: true },
  obv: { label: "OBV", weight: 0.9, closeBased: true, bounded: false },
  cvd: { label: "CVD aprox.", weight: 0.95, closeBased: false, bounded: false },
  mfi: { label: "MFI", weight: 0.8, closeBased: true, bounded: true },
};

function ema(values: number[], period: number): NullableSeries {
  const n = Math.max(1, Math.floor(period));
  const out: NullableSeries = new Array(values.length).fill(null);
  if (values.length < n) return out;
  let sum = 0;
  for (let i = 0; i < n; i += 1) sum += values[i];
  let prev = sum / n;
  out[n - 1] = prev;
  const k = 2 / (n + 1);
  for (let i = n; i < values.length; i += 1) {
    prev = (values[i] - prev) * k + prev;
    out[i] = prev;
  }
  return out;
}

function emaNullable(values: NullableSeries, period: number): NullableSeries {
  const n = Math.max(1, Math.floor(period));
  const out: NullableSeries = new Array(values.length).fill(null);
  let count = 0;
  let sum = 0;
  let prev: number | null = null;
  const k = 2 / (n + 1);
  for (let i = 0; i < values.length; i += 1) {
    const val = values[i];
    if (val == null || !Number.isFinite(val)) continue;
    if (prev == null) {
      sum += val;
      count += 1;
      if (count === n) {
        prev = sum / n;
        out[i] = prev;
      }
    } else {
      prev = (val - prev) * k + prev;
      out[i] = prev;
    }
  }
  return out;
}

function smaNullable(values: NullableSeries, period: number): NullableSeries {
  const n = Math.max(1, Math.floor(period));
  const out: NullableSeries = new Array(values.length).fill(null);
  let sum = 0;
  let valid = 0;
  for (let i = 0; i < values.length; i += 1) {
    const leaving = i >= n ? values[i - n] : null;
    if (leaving != null) {
      sum -= leaving;
      valid -= 1;
    }
    const val = values[i];
    if (val != null && Number.isFinite(val)) {
      sum += val;
      valid += 1;
    }
    if (i >= n - 1 && valid === n) out[i] = sum / n;
  }
  return out;
}

function rmaNullable(values: NullableSeries, period: number): NullableSeries {
  const n = Math.max(1, Math.floor(period));
  const out: NullableSeries = new Array(values.length).fill(null);
  let sum = 0;
  let count = 0;
  let prev: number | null = null;
  for (let i = 0; i < values.length; i += 1) {
    const val = values[i];
    if (val == null || !Number.isFinite(val)) continue;
    if (prev == null) {
      sum += val;
      count += 1;
      if (count === n) {
        prev = sum / n;
        out[i] = prev;
      }
    } else {
      prev = (prev * (n - 1) + val) / n;
      out[i] = prev;
    }
  }
  return out;
}

function calcRsi(closes: number[], period: number): NullableSeries {
  const n = Math.max(2, Math.floor(period));
  const out: NullableSeries = new Array(closes.length).fill(null);
  if (closes.length <= n) return out;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= n; i += 1) {
    const delta = closes[i] - closes[i - 1];
    if (delta > 0) gain += delta;
    else loss -= delta;
  }
  let avgGain = gain / n;
  let avgLoss = loss / n;
  out[n] = avgLoss === 0 ? (avgGain === 0 ? 50 : 100) : 100 - 100 / (1 + avgGain / avgLoss);
  for (let i = n + 1; i < closes.length; i += 1) {
    const delta = closes[i] - closes[i - 1];
    avgGain = (avgGain * (n - 1) + (delta > 0 ? delta : 0)) / n;
    avgLoss = (avgLoss * (n - 1) + (delta < 0 ? -delta : 0)) / n;
    out[i] = avgLoss === 0 ? (avgGain === 0 ? 50 : 100) : 100 - 100 / (1 + avgGain / avgLoss);
  }
  return out;
}

function calcMacd(closes: number[], fast = 12, slow = 26, signalLen = 9): {
  line: NullableSeries;
  hist: NullableSeries;
} {
  const f = ema(closes, fast);
  const s = ema(closes, slow);
  const line: NullableSeries = new Array(closes.length).fill(null);
  for (let i = 0; i < closes.length; i += 1) {
    if (f[i] != null && s[i] != null) line[i] = f[i]! - s[i]!;
  }
  const sig = emaNullable(line, signalLen);
  const hist: NullableSeries = new Array(closes.length).fill(null);
  for (let i = 0; i < closes.length; i += 1) {
    if (line[i] != null && sig[i] != null) hist[i] = line[i]! - sig[i]!;
  }
  return { line, hist };
}

function calcStoch(bars: ChartBar[], kLen = 14, smoothK = 3): NullableSeries {
  const raw: NullableSeries = new Array(bars.length).fill(null);
  for (let i = kLen - 1; i < bars.length; i += 1) {
    let hi = -Infinity;
    let lo = Infinity;
    for (let j = i - kLen + 1; j <= i; j += 1) {
      if (bars[j].high > hi) hi = bars[j].high;
      if (bars[j].low < lo) lo = bars[j].low;
    }
    raw[i] = hi > lo ? ((bars[i].close - lo) / (hi - lo)) * 100 : 50;
  }
  return smaNullable(raw, smoothK);
}

function calcObv(bars: ChartBar[]): NullableSeries {
  const out: NullableSeries = new Array(bars.length).fill(null);
  if (bars.length === 0) return out;
  let acc = 0;
  out[0] = 0;
  for (let i = 1; i < bars.length; i += 1) {
    const vol = Number.isFinite(bars[i].volume) && bars[i].volume > 0 ? bars[i].volume : 0;
    if (bars[i].close > bars[i - 1].close) acc += vol;
    else if (bars[i].close < bars[i - 1].close) acc -= vol;
    out[i] = acc;
  }
  return out;
}

/** Aproximación de CVD basada en la presión direccional dentro del rango de la vela. */
function calcCvdProxy(bars: ChartBar[]): NullableSeries {
  const out: NullableSeries = new Array(bars.length).fill(null);
  if (bars.length === 0) return out;
  let acc = 0;
  for (let i = 0; i < bars.length; i += 1) {
    const b = bars[i];
    const vol = Number.isFinite(b.volume) && b.volume > 0 ? b.volume : 0;
    const range = b.high - b.low;
    // Vela plana (doji de 4 precios) => delta neutro (0) sin sesgo artificial.
    const deltaRatio =
      range > 0 ? ((b.close - b.low) - (b.high - b.close)) / range : 0;
    acc += vol * deltaRatio;
    out[i] = acc;
  }
  return out;
}

function calcMfi(bars: ChartBar[], period = 14): NullableSeries {
  const n = Math.max(2, Math.floor(period));
  const out: NullableSeries = new Array(bars.length).fill(null);
  if (bars.length <= n) return out;
  const tp = bars.map((b) => (b.high + b.low + b.close) / 3);
  const pos: number[] = new Array(bars.length).fill(0);
  const neg: number[] = new Array(bars.length).fill(0);
  for (let i = 1; i < bars.length; i += 1) {
    const vol = Number.isFinite(bars[i].volume) && bars[i].volume > 0 ? bars[i].volume : 0;
    const mf = Math.abs(tp[i]) * vol;
    if (tp[i] > tp[i - 1]) pos[i] = mf;
    else if (tp[i] < tp[i - 1]) neg[i] = mf;
  }
  for (let i = n; i < bars.length; i += 1) {
    let sp = 0;
    let sn = 0;
    for (let j = i - n + 1; j <= i; j += 1) {
      sp += pos[j];
      sn += neg[j];
    }
    if (sp === 0 && sn === 0) out[i] = 50;
    else if (sn === 0) out[i] = 100;
    else out[i] = 100 - 100 / (1 + sp / sn);
  }
  return out;
}

function calcAtr(bars: ChartBar[], period = 14): NullableSeries {
  const tr: NullableSeries = new Array(bars.length).fill(null);
  for (let i = 0; i < bars.length; i += 1) {
    const b = bars[i];
    const prevClose = i > 0 ? bars[i - 1].close : null;
    tr[i] =
      prevClose == null
        ? b.high - b.low
        : Math.max(b.high - b.low, Math.abs(b.high - prevClose), Math.abs(b.low - prevClose));
  }
  return rmaNullable(tr, period);
}

function calcAdx(bars: ChartBar[], period = 14): NullableSeries {
  const len = bars.length;
  const tr: NullableSeries = new Array(len).fill(null);
  const plusDm: NullableSeries = new Array(len).fill(null);
  const minusDm: NullableSeries = new Array(len).fill(null);
  for (let i = 1; i < len; i += 1) {
    const up = bars[i].high - bars[i - 1].high;
    const down = bars[i - 1].low - bars[i].low;
    plusDm[i] = up > down && up > 0 ? up : 0;
    minusDm[i] = down > up && down > 0 ? down : 0;
    tr[i] = Math.max(
      bars[i].high - bars[i].low,
      Math.abs(bars[i].high - bars[i - 1].close),
      Math.abs(bars[i].low - bars[i - 1].close),
    );
  }
  const atr = rmaNullable(tr, period);
  const pSmooth = rmaNullable(plusDm, period);
  const mSmooth = rmaNullable(minusDm, period);
  const dx: NullableSeries = new Array(len).fill(null);
  for (let i = 0; i < len; i += 1) {
    const a = atr[i];
    const p = pSmooth[i];
    const m = mSmooth[i];
    if (a == null || p == null || m == null || a === 0) continue;
    const pdi = (p / a) * 100;
    const mdi = (m / a) * 100;
    const sum = pdi + mdi;
    dx[i] = sum === 0 ? 0 : (Math.abs(pdi - mdi) / sum) * 100;
  }
  return rmaNullable(dx, period);
}

function seriesStd(values: NullableSeries, upTo: number, lookback = 60): number {
  const start = Math.max(0, upTo - lookback + 1);
  let sum = 0;
  let sumSq = 0;
  let count = 0;
  for (let i = start; i <= upTo; i += 1) {
    const v = values[i];
    if (v == null || !Number.isFinite(v)) continue;
    sum += v;
    sumSq += v * v;
    count += 1;
  }
  if (count < 5) return 0;
  const mean = sum / count;
  return Math.sqrt(Math.max(0, sumSq / count - mean * mean));
}

function hasVolumeData(bars: ChartBar[]): boolean {
  let nonZero = 0;
  for (let i = 0; i < bars.length; i += 1) {
    if (Number.isFinite(bars[i].volume) && bars[i].volume > 0) nonZero += 1;
  }
  return nonZero >= Math.min(10, Math.floor(bars.length * 0.4));
}

function findLastValid(series: NullableSeries, before: number): number | null {
  for (let i = Math.min(before, series.length - 1); i >= 0; i -= 1) {
    const v = series[i];
    if (v != null && Number.isFinite(v)) return v;
  }
  return null;
}

function priceAtMode(bar: ChartBar, dir: DivergenceDirection, mode: "close" | "wick"): number {
  if (mode === "close") return bar.close;
  return dir === "bullish" ? bar.low : bar.high;
}

function resolvePriceMode(oscId: DivergenceOscId, source: DivSourceOption): "close" | "wick" {
  if (source === "Cierres") return "close";
  if (source === "Mechas") return "wick";
  return OSC_META[oscId].closeBased ? "close" : "wick";
}

function fmtPrice(value: number): string {
  if (!Number.isFinite(value)) return "—";
  const abs = Math.abs(value);
  if (abs === 0) return "0.00";
  if (abs >= 1000) return value.toFixed(2);
  if (abs >= 1) return value.toFixed(abs >= 100 ? 2 : 3);
  if (abs >= 0.01) return value.toFixed(4);
  const digits = Math.min(8, Math.max(5, Math.ceil(-Math.log10(abs)) + 3));
  return value.toFixed(digits);
}

/* ------------------------------------------------------------------ */
/* Detección de pivotes estrictamente causales                        */
/* ------------------------------------------------------------------ */

function findConfirmedPivots(
  bars: ChartBar[],
  dir: DivergenceDirection,
  mode: "close" | "wick",
  leftBars: number,
  rightBars: number,
): number[] {
  const out: number[] = [];
  const L = Math.max(1, Math.floor(leftBars));
  const R = Math.max(1, Math.floor(rightBars));
  const lastAllowed = bars.length - 1 - R;
  for (let i = L; i <= lastAllowed; i += 1) {
    const val = priceAtMode(bars[i], dir, mode);
    let ok = true;
    for (let j = i - L; j < i; j += 1) {
      const other = priceAtMode(bars[j], dir, mode);
      if (dir === "bullish" ? other < val : other > val) {
        ok = false;
        break;
      }
    }
    if (!ok) continue;
    for (let j = i + 1; j <= i + R; j += 1) {
      const other = priceAtMode(bars[j], dir, mode);
      if (dir === "bullish" ? other <= val : other >= val) {
        ok = false;
        break;
      }
    }
    if (ok) out.push(i);
  }
  return out;
}

/**
 * Busca el candidato más reciente en formación dentro de las últimas `rightBars` velas
 * (o la última vela misma), sin usar datos futuros.
 */
function findFormingCandidate(
  bars: ChartBar[],
  dir: DivergenceDirection,
  mode: "close" | "wick",
  leftBars: number,
  rightBars: number,
): number | null {
  const len = bars.length;
  if (len < leftBars + 2) return null;
  const start = Math.max(leftBars, len - Math.max(1, rightBars));
  let bestIdx: number | null = null;
  let bestPrice = dir === "bullish" ? Infinity : -Infinity;
  for (let i = start; i < len; i += 1) {
    const val = priceAtMode(bars[i], dir, mode);
    // Comprobación contra las velas a la izquierda (sin mirar más allá de `len - 1`).
    let isLeftExtreme = true;
    for (let j = Math.max(0, i - leftBars); j < i; j += 1) {
      const other = priceAtMode(bars[j], dir, mode);
      if (dir === "bullish" ? other < val : other > val) {
        isLeftExtreme = false;
        break;
      }
    }
    if (!isLeftExtreme) continue;
    // También comprobar si sigue siendo extremo relativo respecto a las velas ya cerradas a su derecha.
    let broken = false;
    for (let j = i + 1; j < len; j += 1) {
      const other = priceAtMode(bars[j], dir, mode);
      if (dir === "bullish" ? other < val : other > val) {
        broken = true;
        break;
      }
    }
    if (broken) continue;
    if (dir === "bullish" ? val <= bestPrice : val >= bestPrice) {
      bestPrice = val;
      bestIdx = i;
    }
  }
  return bestIdx;
}

/** Verifica la regla de no obstrucción sobre la línea del oscilador entre o1 y o2. */
function isOscObstructed(
  osc: NullableSeries,
  p1: number,
  p2: number,
  dir: DivergenceDirection,
): boolean {
  const v1 = osc[p1];
  const v2 = osc[p2];
  if (v1 == null || v2 == null || p2 - p1 <= 1) return false;
  const span = p2 - p1;
  // Tolerancia proporcional solo al tramo |v2 - v1| (evita invalidar OBV/CVD por offset absoluto).
  const tol = Math.max(Math.abs(v2 - v1) * 0.05, 1e-9);
  for (let i = p1 + 1; i < p2; i += 1) {
    const val = osc[i];
    if (val == null) continue;
    const lineVal = v1 + ((v2 - v1) * (i - p1)) / span;
    if (dir === "bullish" ? val < lineVal - tol : val > lineVal + tol) {
      return true;
    }
  }
  return false;
}

/** Comprueba que no haya un extremo de precio más fuerte en medio rompiendo la pendiente. */
function isPriceObstructed(
  bars: ChartBar[],
  p1: number,
  p2: number,
  dir: DivergenceDirection,
  mode: "close" | "wick",
  atr: number,
): boolean {
  const pr1 = priceAtMode(bars[p1], dir, mode);
  const pr2 = priceAtMode(bars[p2], dir, mode);
  if (p2 - p1 <= 1) return false;
  const tol = Math.max(atr * 0.25, Math.abs(pr1) * 0.0005);
  const minBound = Math.min(pr1, pr2) - tol;
  const maxBound = Math.max(pr1, pr2) + tol;
  for (let i = p1 + 1; i < p2; i += 1) {
    const val = priceAtMode(bars[i], dir, mode);
    if (dir === "bullish" ? val < minBound : val > maxBound) return true;
  }
  return false;
}

/** Comprueba cruce de línea cero (regla de Alexander Elder para Histograma MACD). */
function hasZeroCross(osc: NullableSeries, p1: number, p2: number, dir: DivergenceDirection): boolean {
  const v1 = osc[p1];
  const v2 = osc[p2];
  if (v1 == null || v2 == null) return false;
  // Ambos extremos deben estar en el lado coherente del cero antes/después del cruce.
  if (dir === "bullish" ? !(v1 < 0 && v2 < 0) : !(v1 > 0 && v2 > 0)) return false;
  for (let i = p1 + 1; i < p2; i += 1) {
    const v = osc[i];
    if (v == null) continue;
    if (dir === "bullish" ? v > 0 : v < 0) return true;
  }
  return false;
}

/** Comprueba si el RSI no cruzó violentamente el nivel 50 entre ambos pivotes. */
function rsiMidlineRespected(
  osc: NullableSeries,
  p1: number,
  p2: number,
  dir: DivergenceDirection,
): boolean {
  for (let i = p1 + 1; i < p2; i += 1) {
    const v = osc[i];
    if (v == null) continue;
    if (dir === "bullish" ? v > 55 : v < 45) return false;
  }
  return true;
}

/** Busca el oscilador más extremo en una ventana mínima alrededor de un pivote (±1 vela). */
function oscExtremeNear(
  osc: NullableSeries,
  index: number,
  dir: DivergenceDirection,
  radius = 1,
): { index: number; value: number } | null {
  let best: { index: number; value: number } | null = null;
  for (let i = Math.max(0, index - radius); i <= Math.min(osc.length - 1, index + radius); i += 1) {
    const v = osc[i];
    if (v == null || !Number.isFinite(v)) continue;
    if (best == null || (dir === "bullish" ? v < best.value : v > best.value)) {
      best = { index: i, value: v };
    }
  }
  return best;
}

/** Detecta Wilder Failure Swing a partir de `confirmedAt` y devuelve la barra exacta en que rompe el pivote intermedio. */
function findFailureSwingBar(
  osc: NullableSeries,
  o1Idx: number,
  o2Idx: number,
  confirmedAt: number,
  p2: number,
  dir: DivergenceDirection,
  maxLookahead: number,
): number | null {
  let mid: number | null = null;
  for (let i = o1Idx + 1; i < o2Idx; i += 1) {
    const v = osc[i];
    if (v == null) continue;
    if (mid == null || (dir === "bullish" ? v > mid : v < mid)) mid = v;
  }
  if (mid == null) return null;
  // Causalidad estricta: solo puede observarse a partir de confirmedAt (o después de o2Idx).
  const start = Math.max(confirmedAt, o2Idx + 1);
  const end = Math.min(osc.length - 1, p2 + maxLookahead);
  for (let i = start; i <= end; i += 1) {
    const v = osc[i];
    if (v == null) continue;
    if (dir === "bullish" ? v > mid : v < mid) return i;
  }
  return null;
}

/** Detecta vela de rechazo (pin bar o envolvente) en p2 o la vela inmediata posterior. */
function detectRejectionCandle(
  bars: ChartBar[],
  idx: number,
  dir: DivergenceDirection,
): boolean {
  const candidates = [idx, idx + 1].filter((i) => i > 0 && i < bars.length);
  for (const i of candidates) {
    const b = bars[i];
    const prev = bars[i - 1];
    const range = b.high - b.low;
    if (range <= 0) continue;
    const body = Math.abs(b.close - b.open);
    if (dir === "bullish") {
      const lowerWick = Math.min(b.open, b.close) - b.low;
      const closePos = (b.close - b.low) / range;
      const pinBar = lowerWick >= range * 0.5 && closePos >= 0.6;
      const engulf =
        prev.close < prev.open &&
        b.close > b.open &&
        b.close >= prev.open &&
        body >= Math.abs(prev.close - prev.open) * 0.9;
      if (pinBar || engulf) return true;
    } else {
      const upperWick = b.high - Math.max(b.open, b.close);
      const closePos = (b.high - b.close) / range;
      const pinBar = upperWick >= range * 0.5 && closePos >= 0.6;
      const engulf =
        prev.close > prev.open &&
        b.close < b.open &&
        b.close <= prev.open &&
        body >= Math.abs(prev.close - prev.open) * 0.9;
      if (pinBar || engulf) return true;
    }
  }
  return false;
}

/** Detecta barrido de liquidez (SFP): la mecha rompe el extremo de p1 y cierra de vuelta dentro. */
function detectSfpSweep(
  bars: ChartBar[],
  p1: number,
  p2: number,
  dir: DivergenceDirection,
): boolean {
  const a = bars[p1];
  const b = bars[p2];
  if (dir === "bullish") {
    return b.low < a.low && b.close > a.low;
  }
  return b.high > a.high && b.close < a.high;
}

/**
 * Encuentra el último swing interno (CHoCH / MSS real) que originó p2.
 * Prioriza el pivote interno más reciente dentro del tramo [p1, p2] en lugar de un
 * extremo lejano de hace 30 velas, logrando niveles CHoCH y ratios R:R realistas.
 */
function findInternalSwing(
  bars: ChartBar[],
  p1: number,
  p2: number,
  dir: DivergenceDirection,
): { price: number; bar: number } {
  const span = p2 - p1;
  // 1. Buscar el pivote interno más cercano a p2 (estructura local que originó el barrido).
  if (span >= 4) {
    const minSearch = Math.max(p1 + 2, p2 - Math.max(4, Math.floor(span * 0.65)));
    for (let i = p2 - 2; i >= minSearch; i -= 1) {
      if (dir === "bullish") {
        if (bars[i].high >= bars[i - 1].high && bars[i].high >= bars[i + 1].high) {
          return { price: bars[i].high, bar: i };
        }
      } else {
        if (bars[i].low <= bars[i - 1].low && bars[i].low <= bars[i + 1].low) {
          return { price: bars[i].low, bar: i };
        }
      }
    }
  }
  // 2. Respaldo: extremo de la segunda mitad del tramo (o del tramo completo si es corto).
  const start = span >= 10 ? Math.max(p1 + 1, Math.floor((p1 + p2) / 2)) : p1 + 1;
  let bar = start;
  let price = dir === "bullish" ? -Infinity : Infinity;
  for (let i = start; i < p2; i += 1) {
    if (dir === "bullish") {
      if (bars[i].high > price) {
        price = bars[i].high;
        bar = i;
      }
    } else {
      if (bars[i].low < price) {
        price = bars[i].low;
        bar = i;
      }
    }
  }
  if (!Number.isFinite(price)) {
    price = dir === "bullish" ? bars[p2].high : bars[p2].low;
    bar = p2;
  }
  return { price, bar };
}

/** Determina el régimen del RSI según Constance Brown (40–80 alcista, 20–60 bajista). */
function classifyRsiRegime(rsi: NullableSeries, upTo: number): "alcista" | "bajista" | "neutro" {
  const start = Math.max(0, upTo - 59);
  let hi = -Infinity;
  let lo = Infinity;
  let count = 0;
  for (let i = start; i <= upTo; i += 1) {
    const v = rsi[i];
    if (v == null) continue;
    if (v > hi) hi = v;
    if (v < lo) lo = v;
    count += 1;
  }
  if (count < 15) return "neutro";
  if (hi >= 65 && lo >= 36) return "alcista";
  if (hi <= 64 && lo <= 35) return "bajista";
  return "neutro";
}

function classifyTrendRegime(
  closes: number[],
  emaSlow: NullableSeries,
  adx: NullableSeries,
  idx: number,
): { trend: "alcista" | "bajista" | "rango"; slope: number | null } {
  const e = emaSlow[idx];
  const prev = idx >= 10 ? emaSlow[idx - 10] : null;
  const adxVal = adx[idx];
  if (e == null || prev == null) {
    return { trend: "rango", slope: null };
  }
  const slope = ((e - prev) / Math.max(Math.abs(prev), 1e-9)) * 100;
  if (adxVal != null && adxVal < 20 && Math.abs(slope) < 0.35) {
    return { trend: "rango", slope };
  }
  if (closes[idx] > e && slope >= -0.05) return { trend: "alcista", slope };
  if (closes[idx] < e && slope <= 0.05) return { trend: "bajista", slope };
  return { trend: "rango", slope };
}

function structurePosition(
  bars: ChartBar[],
  idx: number,
  dir: DivergenceDirection,
  type: DivergenceType,
): "extremo" | "media" | "contra" {
  const start = Math.max(0, idx - 119);
  let hi = -Infinity;
  let lo = Infinity;
  for (let i = start; i <= idx; i += 1) {
    if (bars[i].high > hi) hi = bars[i].high;
    if (bars[i].low < lo) lo = bars[i].low;
  }
  const range = hi - lo;
  if (range <= 0) return "media";
  const pos = (bars[idx].close - lo) / range; // 0 = fondo, 1 = techo
  if (type === "hidden") {
    // Para ocultas, buscamos retrocesos sanos hacia zona media/valor.
    return pos >= 0.25 && pos <= 0.78 ? "extremo" : "contra";
  }
  if (dir === "bullish") return pos <= 0.32 ? "extremo" : pos <= 0.62 ? "media" : "contra";
  return pos >= 0.68 ? "extremo" : pos >= 0.38 ? "media" : "contra";
}

/* ------------------------------------------------------------------ */
/* Candidato crudo antes de agrupar multi-oscilador                   */
/* ------------------------------------------------------------------ */

interface RawCandidate {
  type: DivergenceType;
  direction: DivergenceDirection;
  isForming: boolean;
  p1Index: number;
  p2Index: number;
  p1Price: number;
  p2Price: number;
  priceMode: "close" | "wick";
  evidence: DivergenceOscEvidence;
}

function evalPairForOsc(
  oscId: DivergenceOscId,
  osc: NullableSeries,
  bars: ChartBar[],
  p1: number,
  p2: number,
  dir: DivergenceDirection,
  isForming: boolean,
  cfg: DivergenceConfig,
  atrVal: number,
): RawCandidate | null {
  const span = p2 - p1;
  if (span < cfg.minBars || span > cfg.maxBars) return null;
  const mode = resolvePriceMode(oscId, cfg.source);
  const pr1 = priceAtMode(bars[p1], dir, mode);
  const pr2 = priceAtMode(bars[p2], dir, mode);
  const o1Pick = oscExtremeNear(osc, p1, dir, isForming ? 0 : 1);
  const o2Pick = oscExtremeNear(osc, p2, dir, isForming ? 0 : 1);
  if (o1Pick == null || o2Pick == null || o2Pick.index <= o1Pick.index) return null;
  const o1 = o1Pick.value;
  const o2 = o2Pick.value;

  const meta = OSC_META[oscId];
  const priceDiff = pr2 - pr1;
  const exagTol = Math.max(atrVal * cfg.exagAtrTol, Math.abs(pr1) * 0.0008);
  const isFlatPrice = Math.abs(priceDiff) <= exagTol;

  // Clasificar relación de precio vs oscilador (no descartar regulares si exageradas está apagado).
  let type: DivergenceType | null = null;
  if (dir === "bullish") {
    if (cfg.showExaggerated && isFlatPrice && o2 > o1) type = "exaggerated";
    else if (pr2 < pr1 && o2 > o1) type = "regular";
    else if (pr2 > pr1 && o2 < o1) type = "hidden";
  } else {
    if (cfg.showExaggerated && isFlatPrice && o2 < o1) type = "exaggerated";
    else if (pr2 > pr1 && o2 < o1) type = "regular";
    else if (pr2 < pr1 && o2 > o1) type = "hidden";
  }
  if (!type) return null;
  if (type === "regular" && !cfg.showRegular) return null;
  if (type === "hidden" && !cfg.showHidden) return null;
  if (type === "exaggerated" && !cfg.showExaggerated) return null;

  // Umbral mínimo normalizado en el oscilador (evita ruido de 0.1 pts en RSI).
  const oscDelta = Math.abs(o2 - o1);
  let normalizedDelta = 0;
  if (oscId === "rsi" || oscId === "mfi" || oscId === "stoch") {
    const minPts = oscId === "stoch" ? Math.max(3, cfg.minRsiDelta * 1.5) : cfg.minRsiDelta;
    if (oscDelta < minPts) return null;
    normalizedDelta = oscDelta / 10;
  } else {
    const std = seriesStd(osc, p2, 60);
    if (std <= 0) return null;
    normalizedDelta = oscDelta / std;
    if (normalizedDelta < 0.22) return null;
  }

  // Regla de no obstrucción en oscilador (anclada en los extremos reales del oscilador) y en precio.
  const oscObstructed = isOscObstructed(osc, o1Pick.index, o2Pick.index, dir);
  if (cfg.strictObstruction && oscObstructed) return null;
  if (isPriceObstructed(bars, p1, p2, dir, mode, atrVal)) return null;

  // Propiedades específicas del oscilador.
  const zeroCross = oscId === "macd_hist" ? hasZeroCross(osc, o1Pick.index, o2Pick.index, dir) : false;
  if (oscId === "macd_hist" && cfg.requireElderZeroCross && !zeroCross) return null;

  let extremeZone = false;
  if (oscId === "rsi") {
    extremeZone =
      type === "hidden"
        ? dir === "bullish"
          ? o2 >= 35 && o2 <= 54
          : o2 <= 65 && o2 >= 46
        : dir === "bullish"
          ? o1 <= cfg.rsiExtremeLow
          : o1 >= cfg.rsiExtremeHigh;
  } else if (oscId === "mfi" || oscId === "stoch") {
    extremeZone =
      type === "hidden"
        ? dir === "bullish"
          ? o2 >= 30 && o2 <= 55
          : o2 <= 70 && o2 >= 45
        : dir === "bullish"
          ? o1 <= (oscId === "stoch" ? 25 : 30)
          : o1 >= (oscId === "stoch" ? 75 : 70);
  } else if (oscId === "macd_hist") {
    // Evitar doble conteo con el bono dedicado de Elder (anyZeroCross): premiar magnitud significativa.
    extremeZone = normalizedDelta >= 0.6;
  } else {
    // OBV, CVD, MACD Line: sin cota 0-100, se premia magnitud significativa.
    extremeZone = normalizedDelta >= 0.55;
  }

  const midlineRespected = oscId === "rsi" ? rsiMidlineRespected(osc, o1Pick.index, o2Pick.index, dir) : true;
  const rightR = Math.max(1, Math.floor(cfg.rightBars));
  const confAt = Math.min(bars.length - 1, p2 + rightR);
  const failureSwingBar =
    !isForming && (oscId === "rsi" || oscId === "mfi")
      ? findFailureSwingBar(osc, o1Pick.index, o2Pick.index, confAt, p2, dir, Math.max(12, rightR + 10))
      : null;

  if (!meta.bounded && type === "regular" && Math.abs(priceDiff) < atrVal * 0.1) {
    // Para divergencia regular en oscilador no acotado, exige algo de desplazamiento real.
    return null;
  }

  return {
    type,
    direction: dir,
    isForming,
    p1Index: p1,
    p2Index: p2,
    p1Price: pr1,
    p2Price: pr2,
    priceMode: mode,
    evidence: {
      id: oscId,
      label: meta.label,
      p1OscIndex: o1Pick.index,
      p2OscIndex: o2Pick.index,
      p1Value: o1,
      p2Value: o2,
      delta: o2 - o1,
      normalizedDelta,
      extremeZone,
      elderZeroCross: zeroCross,
      failureSwing: failureSwingBar != null,
      failureSwingBar,
      midlineRespected,
      priceMode: mode,
    },
  };
}

/* ------------------------------------------------------------------ */
/* Motor principal                                                    */
/* ------------------------------------------------------------------ */

export function buildDivergences(
  bars: ChartBar[],
  config: DivergenceConfig,
): DivergenceEngineResult {
  const emptyRegime: DivergenceMarketRegime = {
    trend: "rango",
    rsiRegime: "neutro",
    adx: null,
    rsi: null,
    emaSlow: null,
    emaSlope: null,
    atr: null,
    saturation: null,
  };
  if (bars.length < 25) {
    return {
      signals: [],
      formingCount: 0,
      triggeredCount: 0,
      confirmedCount: 0,
      regime: emptyRegime,
      featuredId: null,
      oscSeries: {},
    };
  }

  const len = bars.length;
  const lastIdx = len - 1;
  const leftR = Math.max(1, Math.floor(config.leftBars));
  const rightR = Math.max(1, Math.floor(config.rightBars));
  const maxBars = Math.max(config.minBars + 2, config.maxBars);
  const effectiveCfg: DivergenceConfig = {
    ...config,
    leftBars: leftR,
    rightBars: rightR,
    maxBars,
  };
  const closes = bars.map((b) => b.close);
  const volOk = hasVolumeData(bars);

  // Series base de contexto y régimen.
  const rsi = calcRsi(closes, effectiveCfg.rsiLen);
  const atr = calcAtr(bars, 14);
  const adx = calcAdx(bars, 14);
  // Periodo estacionario por escalones para evitar saltos barra a barra.
  const emaPeriod = len >= 210 ? 200 : len >= 60 ? 50 : 20;
  const emaSlow = ema(closes, emaPeriod);
  const rsiRegimeNow = classifyRsiRegime(rsi, lastIdx);
  const trendNow = classifyTrendRegime(closes, emaSlow, adx, lastIdx);
  const lastRsi = findLastValid(rsi, lastIdx);
  const lastAdx = findLastValid(adx, lastIdx);
  const lastAtr = findLastValid(atr, lastIdx);
  const saturation: DivergenceMarketRegime["saturation"] =
    lastRsi != null && lastAdx != null && lastAdx >= 30
      ? lastRsi >= 72
        ? "overbought"
        : lastRsi <= 28
          ? "oversold"
          : null
      : null;

  const regime: DivergenceMarketRegime = {
    trend: trendNow.trend,
    rsiRegime: rsiRegimeNow,
    adx: lastAdx,
    rsi: lastRsi,
    emaSlow: findLastValid(emaSlow, lastIdx),
    emaSlope: trendNow.slope,
    atr: lastAtr,
    saturation,
  };

  // Construir únicamente los osciladores activados.
  const activeOsc = new Map<DivergenceOscId, NullableSeries>();
  if (config.useRsi) activeOsc.set("rsi", rsi);
  if (config.useMacdHist || config.useMacdLine) {
    const macd = calcMacd(closes, 12, 26, 9);
    if (config.useMacdHist) activeOsc.set("macd_hist", macd.hist);
    if (config.useMacdLine) activeOsc.set("macd", macd.line);
  }
  if (config.useStoch) activeOsc.set("stoch", calcStoch(bars, 14, 3));
  if (config.useObv && volOk) activeOsc.set("obv", calcObv(bars));
  if (config.useCvd && volOk) activeOsc.set("cvd", calcCvdProxy(bars));
  if (config.useMfi && volOk) activeOsc.set("mfi", calcMfi(bars, 14));

  // Fallback si el activo no tiene volumen y el usuario solo activó osciladores de volumen.
  if (activeOsc.size === 0) activeOsc.set("rsi", rsi);

  const pivotsCache = new Map<string, number[]>();
  const getPivots = (dir: DivergenceDirection, mode: "close" | "wick") => {
    const key = `${dir}:${mode}`;
    let found = pivotsCache.get(key);
    if (!found) {
      found = findConfirmedPivots(bars, dir, mode, leftR, rightR);
      pivotsCache.set(key, found);
    }
    return found;
  };

  const candidates: RawCandidate[] = [];
  const directions: DivergenceDirection[] = ["bullish", "bearish"];

  for (const [oscId, osc] of activeOsc.entries()) {
    const mode = resolvePriceMode(oscId, effectiveCfg.source);
    for (const dir of directions) {
      const pivots = getPivots(dir, mode);
      // 1. Pares confirmados (estrictamente causales).
      for (let i = 1; i < pivots.length; i += 1) {
        const p2 = pivots[i];
        const atrVal =
          findLastValid(atr, p2) ??
          Math.max(bars[p2].high - bars[p2].low, Math.abs(bars[p2].close) * 0.005, 1e-6);
        // Evalúa hasta los 3 pivotes previos dentro del rango [minBars, maxBars].
        const minPrev = Math.max(0, i - 3);
        for (let j = i - 1; j >= minPrev; j -= 1) {
          const p1 = pivots[j];
          if (p2 - p1 > maxBars) break;
          const cand = evalPairForOsc(oscId, osc, bars, p1, p2, dir, false, effectiveCfg, atrVal);
          if (cand) {
            candidates.push(cand);
            break; // Preferir el pivote válido más cercano para evitar cruces redundantes.
          }
        }
      }

      // 2. Divergencias EN FORMACIÓN (sin look-ahead: usan la vela viva actual o extremo no confirmado).
      if (effectiveCfg.showForming && pivots.length > 0) {
        const formIdx = findFormingCandidate(bars, dir, mode, leftR, rightR);
        if (formIdx != null) {
          const atrVal =
            findLastValid(atr, formIdx) ??
            Math.max(bars[formIdx].high - bars[formIdx].low, Math.abs(bars[formIdx].close) * 0.005, 1e-6);
          const minPrev = Math.max(0, pivots.length - 3);
          for (let j = pivots.length - 1; j >= minPrev; j -= 1) {
            const p1 = pivots[j];
            if (formIdx <= p1) continue;
            if (formIdx - p1 > maxBars) break;
            const cand = evalPairForOsc(oscId, osc, bars, p1, formIdx, dir, true, effectiveCfg, atrVal);
            if (cand) {
              candidates.push(cand);
              break;
            }
          }
        }
      }
    }
  }

  // Agrupar candidatos que representen la misma estructura (mismo dir, tipo, p1±3 y p2±3).
  interface Cluster {
    direction: DivergenceDirection;
    type: DivergenceType;
    isForming: boolean;
    p1Index: number;
    p2Index: number;
    p1Price: number;
    p2Price: number;
    priceMode: "close" | "wick";
    primaryWeight: number;
    evidences: Map<DivergenceOscId, DivergenceOscEvidence>;
  }

  const clusters: Cluster[] = [];
  for (const cand of candidates) {
    const existing = clusters.find((c) => {
      if (
        c.direction !== cand.direction ||
        c.type !== cand.type ||
        c.isForming !== cand.isForming
      ) {
        return false;
      }
      const dp2 = Math.abs(c.p2Index - cand.p2Index);
      const dp1 = Math.abs(c.p1Index - cand.p1Index);
      // Agrupar si ambos terminan en la misma vela (±2) y comparten zona de origen (±8),
      // evitando señales duplicadas en el mismo pivote p2 con distintos osciladores.
      return (dp2 <= 2 && dp1 <= 8) || (dp2 <= 3 && dp1 <= 3);
    });
    const weight = OSC_META[cand.evidence.id].weight;
    if (existing) {
      const prev = existing.evidences.get(cand.evidence.id);
      if (!prev || cand.evidence.normalizedDelta > prev.normalizedDelta) {
        existing.evidences.set(cand.evidence.id, cand.evidence);
      }
      if (weight > existing.primaryWeight) {
        existing.primaryWeight = weight;
        existing.p1Index = cand.p1Index;
        existing.p2Index = cand.p2Index;
        existing.p1Price = cand.p1Price;
        existing.p2Price = cand.p2Price;
        existing.priceMode = cand.priceMode;
      }
    } else {
      const evidences = new Map<DivergenceOscId, DivergenceOscEvidence>();
      evidences.set(cand.evidence.id, cand.evidence);
      clusters.push({
        direction: cand.direction,
        type: cand.type,
        isForming: cand.isForming,
        p1Index: cand.p1Index,
        p2Index: cand.p2Index,
        p1Price: cand.p1Price,
        p2Price: cand.p2Price,
        priceMode: cand.priceMode,
        primaryWeight: weight,
        evidences,
      });
    }
  }

  // Ordenar cronológicamente por p2Index para detectar cadenas (doble/triple/cascada).
  clusters.sort((a, b) => a.p2Index - b.p2Index || a.p1Index - b.p1Index);

  const chainByCluster: number[] = new Array(clusters.length).fill(1);
  for (let i = 0; i < clusters.length; i += 1) {
    const cur = clusters[i];
    const curIsHidden = cur.type === "hidden";
    for (let j = i - 1; j >= 0; j -= 1) {
      const prev = clusters[j];
      if (prev.p2Index >= cur.p2Index) continue;
      if (prev.direction !== cur.direction) continue;
      // Solo encadenar la misma familia (regulares/exageradas entre sí; ocultas entre sí).
      if ((prev.type === "hidden") !== curIsHidden) continue;
      if (cur.p2Index - prev.p2Index > maxBars * 1.25) break;
      if (Math.abs(cur.p1Index - prev.p2Index) <= 6) {
        chainByCluster[i] = Math.min(5, chainByCluster[j] + 1);
        break;
      }
    }
  }

  const signals: DivergenceSignal[] = [];

  for (let i = 0; i < clusters.length; i += 1) {
    const cluster = clusters[i];
    const evidences = Array.from(cluster.evidences.values()).sort(
      (a, b) => OSC_META[b.id].weight - OSC_META[a.id].weight,
    );
    const primary = evidences[0];
    const p1 = cluster.p1Index;
    const p2 = cluster.p2Index;
    const barSpan = p2 - p1;
    const dir = cluster.direction;
    const type = cluster.type;
    const chainCount = chainByCluster[i];
    const atrVal =
      findLastValid(atr, p2) ??
      Math.max(bars[p2].high - bars[p2].low, Math.abs(bars[p2].close) * 0.005, 1e-6);

    const priceDeltaPct =
      cluster.p1Price !== 0 ? ((cluster.p2Price - cluster.p1Price) / Math.abs(cluster.p1Price)) * 100 : 0;
    const confirmedAt = cluster.isForming ? p2 : Math.min(lastIdx, p2 + rightR);
    const sfpSweep = detectSfpSweep(bars, p1, p2, dir);
    const rejectionCandle = detectRejectionCandle(bars, p2, dir);
    const swing = findInternalSwing(bars, p1, p2, dir);
    const adxVal = findLastValid(adx, p2);
    const trendAtP2 = classifyTrendRegime(closes, emaSlow, adx, p2);
    const rsiRegAtP2 = classifyRsiRegime(rsi, p2);
    const structZone = structurePosition(bars, p2, dir, type);

    // Calcular niveles tácticos (Gatillo CHoCH, Stop Loss + colchón ATR, TP1/TP2).
    const extremeLow = Math.min(bars[p2].low, cluster.p2Price);
    const extremeHigh = Math.max(bars[p2].high, cluster.p2Price);
    const stopBuffer = Math.max(atrVal * effectiveCfg.stopAtrMult, Math.abs(cluster.p2Price) * 0.0005);
    const stopPrice = dir === "bullish" ? extremeLow - stopBuffer : extremeHigh + stopBuffer;

    // Para ocultas, el gatillo suele ser la vela de rechazo; para regulares, el CHoCH interno.
    let triggerPrice =
      type === "hidden"
        ? dir === "bullish"
          ? Math.max(bars[p2].high, bars[p2].close)
          : Math.min(bars[p2].low, bars[p2].close)
        : swing.price;
    let triggerLabel = type === "hidden" ? "Continuación" : "CHoCH / MSS";
    let triggerBar = swing.bar;

    const computeTargets = (entryPrice: number) => {
      const r = Math.max(
        Math.abs(entryPrice - stopPrice),
        atrVal * 0.5,
        Math.abs(cluster.p2Price) * 0.001,
        1e-6,
      );
      const t1 = dir === "bullish" ? entryPrice + r * 2 : entryPrice - r * 2;
      let t2: number;
      if (type === "hidden") {
        // Proyección de Cardwell monotónica: siempre más ambiciosa que TP1.
        const impulseAmp = Math.max(Math.abs(swing.price - cluster.p1Price), r * 2.5);
        t2 =
          dir === "bullish"
            ? Math.max(t1 + r * 0.5, cluster.p2Price + impulseAmp)
            : Math.min(t1 - r * 0.5, cluster.p2Price - impulseAmp);
      } else {
        t2 = dir === "bullish" ? entryPrice + r * 3 : entryPrice - r * 3;
      }
      return {
        tp1Price: t1,
        tp2Price: t2,
        rr1: Number((Math.abs(t1 - entryPrice) / r).toFixed(1)),
        rr2: Number((Math.abs(t2 - entryPrice) / r).toFixed(1)),
      };
    };

    // Evaluar estado causal posterior a p2 (¿gatillada? ¿invalidada?) en orden cronológico estricto.
    let state: DivergenceState = cluster.isForming ? "forming" : "confirmed";
    let triggeredAt: number | null = null;
    let triggerKind: DivergenceSignal["triggerKind"] = null;
    let invalidatedAt: number | null = null;

    if (!cluster.isForming) {
      const scanEnd = Math.min(lastIdx, p2 + Math.max(12, rightR + 10));
      const earliestFs =
        evidences
          .map((e) => e.failureSwingBar)
          .filter((bar): bar is number => bar != null && bar >= confirmedAt && bar <= scanEnd)
          .sort((a, b) => a - b)[0] ?? null;

      for (let k = p2 + 1; k <= scanEnd; k += 1) {
        const b = bars[k];
        // Invalidación estricta: cierre sólido más allá del stop sin haber gatillado antes.
        const brokeStop = dir === "bullish" ? b.close < stopPrice : b.close > stopPrice;
        if (brokeStop && triggeredAt == null) {
          invalidatedAt = k;
          state = "invalidated";
          break;
        }
        // Gatillo de rechazo inmediato en divergencias ocultas evaluado en su barra causal exacta.
        if (type === "hidden" && rejectionCandle && k === confirmedAt) {
          triggeredAt = k;
          triggerKind = "Rechazo";
          state = "triggered";
          break;
        }
        // Gatillo objetivo CHoCH / MSS (cierre con cuerpo).
        const brokeChoch =
          type !== "hidden" &&
          (dir === "bullish" ? b.close > swing.price : b.close < swing.price);
        if (brokeChoch && k >= confirmedAt) {
          triggeredAt = k;
          triggerKind = "CHoCH";
          state = "triggered";
          break;
        }
        // Gatillo Wilder Failure Swing estrictamente antes de cualquier invalidación.
        if (earliestFs != null && k === earliestFs) {
          triggeredAt = k;
          triggerKind = "Failure Swing";
          state = "triggered";
          break;
        }
        if (
          type === "hidden" &&
          k >= confirmedAt &&
          (dir === "bullish" ? b.close > bars[p2].high : b.close < bars[p2].low)
        ) {
          triggeredAt = k;
          triggerKind = "Rechazo";
          state = "triggered";
          break;
        }
      }
      if (state === "invalidated") {
        // Si se invalidó antes de confirmar Failure Swing, limpiar el badge FS para no confundir.
        for (const ev of evidences) {
          if (ev.failureSwingBar != null && invalidatedAt != null && ev.failureSwingBar >= invalidatedAt) {
            ev.failureSwing = false;
            ev.failureSwingBar = null;
          }
        }
      }
    }

    // Si gatilló por Failure Swing antes de romper el CHoCH, anclar la entrada real en el cierre de esa vela.
    if (state === "triggered" && triggerKind === "Failure Swing" && triggeredAt != null) {
      const fsClose = bars[triggeredAt].close;
      if (dir === "bullish" ? fsClose > stopPrice : fsClose < stopPrice) {
        triggerPrice = fsClose;
        triggerLabel = "Failure Swing";
        triggerBar = triggeredAt;
      }
    }

    const { tp1Price, tp2Price, rr1, rr2 } = computeTargets(triggerPrice);

    if (state === "invalidated" && !effectiveCfg.showInvalidated) continue;

    // Puntuación institucional causal observable en confirmedAt (evita look-ahead al filtrar por minScore).
    let baseScore = 20;
    // 1. Confluencia multi-oscilador
    baseScore += Math.min(22, (evidences.length - 1) * 11 + (evidences.some((e) => e.id === "rsi") ? 5 : 0));
    // 2. Fuerza normalizada del oscilador principal
    baseScore += Math.min(12, Math.round(primary.normalizedDelta * 10));
    // 3. Zona extrema o cruce por cero Elder
    const anyExtreme = evidences.some((e) => e.extremeZone);
    const anyZeroCross = evidences.some((e) => e.elderZeroCross);
    if (anyExtreme) baseScore += 10;
    if (anyZeroCross) baseScore += 6;
    // 4. Distancia óptima (10–40 velas)
    const idealSpan = barSpan >= 10 && barSpan <= 40;
    if (idealSpan) baseScore += 8;
    else if (barSpan >= 7 && barSpan <= 55) baseScore += 4;
    // 5. Barrido de liquidez (SFP) + vela de rechazo
    if (sfpSweep) baseScore += 10;
    if (rejectionCandle) baseScore += 6;
    // 6. Alineación de régimen (independiente de structZone para no anular la penalización contra-tendencia)
    const regimeAligned =
      type === "hidden"
        ? (dir === "bullish" && trendAtP2.trend === "alcista") ||
          (dir === "bearish" && trendAtP2.trend === "bajista")
        : trendAtP2.trend === "rango" ||
          (dir === "bullish" && trendAtP2.trend === "alcista") ||
          (dir === "bearish" && trendAtP2.trend === "bajista");
    if (regimeAligned) baseScore += 9;
    if (structZone === "extremo") baseScore += 6;
    // 7. Penalizaciones de riesgo empírico (causales en p2/confirmedAt)
    const warnings: string[] = [];
    if (cluster.isForming) {
      baseScore -= 8;
      warnings.push("Señal en formación: aún no cierra la confirmación de pivote y podría deshacerse.");
    }
    if (
      type !== "hidden" &&
      adxVal != null &&
      adxVal >= 32 &&
      ((dir === "bearish" && trendAtP2.trend === "alcista") ||
        (dir === "bullish" && trendAtP2.trend === "bajista"))
    ) {
      baseScore -= 14;
      warnings.push(
        `Tendencia fuerte (ADX ${adxVal.toFixed(0)}): riesgo de saturación matemática del oscilador en contra de tendencia.`,
      );
    }
    if (type === "regular" && dir === "bearish" && rsiRegAtP2 === "alcista") {
      baseScore -= 6;
      warnings.push(
        "Régimen RSI de Constance Brown alcista (40–80): no asumas techo hasta perder el soporte 40.",
      );
    }
    if (type === "regular" && dir === "bullish" && rsiRegAtP2 === "bajista") {
      baseScore -= 6;
      warnings.push(
        "Régimen RSI de Constance Brown bajista (20–60): el rebote puede frenar en 55–65.",
      );
    }
    if (chainCount >= 3 && type !== "hidden") {
      baseScore -= 10;
      warnings.push(
        `Divergencia en cascada (${chainCount}×): en tendencias fuertes pueden encadenarse varias antes del giro real.`,
      );
    }
    if (evidences.every((e) => e.id === "stoch") && adxVal != null && adxVal >= 25) {
      baseScore -= 12;
      warnings.push("Estocástico aislado en tendencia activa: fiable solo en mercados en rango.");
    }
    if (barSpan < 8) {
      warnings.push(`Separación corta (${barSpan} velas): posible ruido de microestructura.`);
    }

    const causalScore = Math.max(5, Math.min(100, Math.round(baseScore)));
    // Filtrado por minScore estrictamente causal (sin usar el bono de gatillo futuro).
    if (!cluster.isForming && causalScore < effectiveCfg.minScore) continue;

    let score = causalScore;
    if (state === "triggered") score = Math.min(100, score + 8);
    if (state === "invalidated") {
      score = Math.min(score, 30);
      warnings.push("Setup invalidado: el precio rompió el extremo estructural antes del gatillo.");
    }

    const grade: DivergenceGrade =
      score >= 82 ? "A+" : score >= 70 ? "A" : score >= 55 ? "B" : "C";

    // Construir checklist de 8 puntos de la investigación.
    const checklist: DivergenceChecklistItem[] = [
      {
        id: "regime",
        label: "Régimen y tendencia",
        status: regimeAligned ? "pass" : adxVal != null && adxVal >= 32 ? "fail" : "warn",
        detail:
          type === "hidden"
            ? trendAtP2.trend === (dir === "bullish" ? "alcista" : "bajista")
              ? `A favor de EMA${emaPeriod} (${trendAtP2.trend})`
              : `No alineada con EMA${emaPeriod} (${trendAtP2.trend})`
            : trendAtP2.trend === "rango"
              ? `Rango (ADX ${adxVal?.toFixed(0) ?? "—"})`
              : `Contra tendencia ${trendAtP2.trend} (ADX ${adxVal?.toFixed(0) ?? "—"})`,
      },
      {
        id: "zone",
        label: "Zona estructural",
        status: structZone === "extremo" ? "pass" : structZone === "media" ? "warn" : "fail",
        detail:
          structZone === "extremo"
            ? type === "hidden"
              ? "Retroceso saludable en zona de valor"
              : "Extremo del rango estructural (120 velas)"
            : structZone === "media"
              ? "Zona intermedia sin extremo claro"
              : "Ubicación desfavorable dentro del rango",
      },
      {
        id: "consistency",
        label: "Trazado consistente",
        status: "pass",
        detail:
          cluster.priceMode === "close"
            ? "Cierres vs cierres (sin sesgo de mecha)"
            : "Mechas vs mechas (extremos intravela)",
      },
      {
        id: "span",
        label: "Separación 10–40 velas",
        status: idealSpan ? "pass" : barSpan >= 7 && barSpan <= 55 ? "warn" : "fail",
        detail: `${barSpan} velas entre pivotes`,
      },
      {
        id: "extreme",
        label: "Zona extrema / cruce 0",
        status: anyExtreme || anyZeroCross ? "pass" : "warn",
        detail: anyZeroCross
          ? "MACD Hist cruzó línea 0 (Elder)"
          : primary.id === "rsi"
            ? `P1: ${primary.p1Value.toFixed(1)} → P2: ${primary.p2Value.toFixed(1)}`
            : `Δ norm: ${primary.normalizedDelta.toFixed(2)}σ`,
      },
      {
        id: "sfp",
        label: "Barrido SFP / rechazo",
        status: sfpSweep || rejectionCandle ? "pass" : "pending",
        detail: sfpSweep
          ? "Barrido de liquidez (SFP) detectado"
          : rejectionCandle
            ? "Vela de rechazo confirmada"
            : "Sin barrido ni rechazo claro aún",
      },
      {
        id: "confluence",
        label: "Confluencia osciladores",
        status: evidences.length >= 2 ? "pass" : "warn",
        detail: evidences.map((e) => e.label).join(" + "),
      },
      {
        id: "trigger",
        label: "Gatillo objetivo",
        status:
          state === "triggered"
            ? "pass"
            : state === "invalidated"
              ? "fail"
              : "pending",
        detail:
          state === "triggered"
            ? `${triggerKind} confirmado`
            : state === "invalidated"
              ? "Invalidada antes del gatillo"
              : `Esperar cierre ${dir === "bullish" ? ">" : "<"} ${fmtPrice(triggerPrice)}`,
      },
    ];

    // Narrativa precisa: POR QUÉ y CÓMO.
    const priceVerb =
      type === "exaggerated"
        ? dir === "bullish"
          ? "marcó doble suelo plano"
          : "marcó doble techo plano"
        : dir === "bullish"
          ? type === "regular"
            ? `hizo un mínimo más bajo (${priceDeltaPct.toFixed(2)}%)`
            : `sostuvo un mínimo más alto (+${Math.abs(priceDeltaPct).toFixed(2)}%)`
          : type === "regular"
            ? `hizo un máximo más alto (+${priceDeltaPct.toFixed(2)}%)`
            : `dejó un máximo más bajo (${priceDeltaPct.toFixed(2)}%)`;

    const microReason =
      type === "regular"
        ? dir === "bullish"
          ? "Agotamiento vendedor: la presión bajista ya no acelera y hay absorción pasiva en la demanda."
          : "Agotamiento comprador: los nuevos máximos consumen menos impulso (posible absorción de oferta)."
        : type === "hidden"
          ? dir === "bullish"
            ? "Limpieza de posiciones débiles (shakeout): el oscilador purga momentum sin ceder estructura alcista."
            : "Rebote débil: el oscilador agota su impulso comprador sin lograr recuperar máximos estructurales."
          : dir === "bullish"
            ? "Defensa exacta de un soporte: fallo de ruptura bajista con momentum ascendente."
            : "Defensa exacta de una resistencia: fallo de ruptura alcista con momentum decreciente.";

    const extras: string[] = [];
    if (sfpSweep) extras.push("barrido SFP de stops");
    if (anyZeroCross) extras.push("cruce por cero de Elder en MACD Hist");
    if (chainCount >= 2) extras.push(`cadena ${chainCount}× consecutiva`);

    // Prosa concisa (sin duplicar la tabla de osciladores ni los 4 precios ya visibles abajo).
    const why = `El precio ${priceVerb} en ${barSpan} velas contradiciendo ${
      evidences.length >= 2 ? `${evidences.length} osciladores (${evidences.map((e) => e.label).join(" + ")})` : primary.label
    }. ${microReason}${extras.length > 0 ? ` Confluencias: ${extras.join(", ")}.` : ""}`;

    const barsRemaining = Math.max(1, p2 + rightR - lastIdx);
    const how =
      state === "invalidated"
        ? `Descartar: el precio cerró más allá de ${fmtPrice(stopPrice)} y anuló la estructura antes de confirmar.`
        : cluster.isForming
          ? `Observación temprana (no anticipar): faltan ${barsRemaining} ${barsRemaining === 1 ? "vela" : "velas"} para confirmar el pivote y luego ruptura de ${triggerLabel} (${dir === "bullish" ? ">" : "<"} ${fmtPrice(triggerPrice)}).`
          : state === "triggered"
            ? `Gatillo activo (${triggerKind}). Gestionar con stop estructural (${effectiveCfg.stopAtrMult}×ATR), parciales en TP1 y trailing hacia TP2${type === "hidden" ? " (proyección Cardwell)" : ""}.`
            : `No operar aislada: espera cierre ${dir === "bullish" ? "por encima" : "por debajo"} del nivel ${triggerLabel}${primary.id === "rsi" ? " o Failure Swing del RSI" : ""} antes de ejecutar con stop estructural.`;

    const typeShort =
      type === "regular" ? "REG" : type === "hidden" ? "OCU" : "EXA";
    const arrow = dir === "bullish" ? "↑" : "↓";
    const prefix = cluster.isForming ? "…" : chainCount >= 2 ? `${chainCount}×` : "";
    const badge = `${prefix}${typeShort}${arrow} ${score}`;

    const typeTitle =
      type === "regular"
        ? "Regular"
        : type === "hidden"
          ? "Oculta"
          : "Exagerada";
    const dirTitle = dir === "bullish" ? "Alcista" : "Bajista";
    const title = `${typeTitle} ${dirTitle}${chainCount >= 2 ? ` (${chainCount}×)` : ""}`;

    // ID estable para señales en formación: evita que el popup se cierre cuando p2 avanza en tiempo real.
    const stableId = cluster.isForming
      ? `div_${p1}_forming_${type}_${dir}`
      : `div_${p1}_${p2}_${type}_${dir}_c`;

    signals.push({
      id: stableId,
      type,
      direction: dir,
      state,
      p1Index: p1,
      p2Index: p2,
      p1Price: cluster.p1Price,
      p2Price: cluster.p2Price,
      confirmedAt,
      triggeredAt,
      triggerKind,
      invalidatedAt,
      barSpan,
      ageBars: Math.max(0, lastIdx - p2),
      priceDeltaPct,
      primaryOsc: primary.id,
      oscillators: evidences,
      chainCount,
      sfpSweep,
      rejectionCandle,
      structureZone: structZone,
      regime: trendAtP2.trend,
      rsiRegime: rsiRegAtP2,
      adx: adxVal,
      score,
      grade,
      badge,
      title,
      why,
      how,
      warnings,
      checklist,
      levels: {
        triggerPrice,
        triggerLabel,
        triggerBar,
        stopPrice,
        tp1Price,
        tp2Price,
        rr1,
        rr2,
        atr: atrVal,
      },
      priceMode: cluster.priceMode,
    });
  }

  // Conservar las señales más recientes (priorizando siempre las en formación).
  const forming = signals.filter((s) => s.state === "forming");
  const historical = signals
    .filter((s) => s.state !== "forming")
    .sort((a, b) => b.p2Index - a.p2Index);
  const kept = [...historical.slice(0, Math.max(1, config.maxSignals)), ...forming].sort(
    (a, b) => a.p2Index - b.p2Index,
  );

  // Señal destacada: primero una en formación de mayor score; si no, la más reciente activa/confirmada.
  const bestForming = [...forming].sort((a, b) => b.score - a.score)[0];
  const latestActive = [...kept]
    .filter((s) => s.state === "triggered" || s.state === "confirmed")
    .sort((a, b) => b.p2Index - a.p2Index)[0];
  const featured = bestForming ?? latestActive ?? null;

  const oscSeries: Partial<Record<DivergenceOscId, Array<number | null>>> = {};
  for (const [oscId, series] of activeOsc.entries()) {
    oscSeries[oscId] = series;
  }

  return {
    signals: kept,
    formingCount: forming.length,
    triggeredCount: kept.filter((s) => s.state === "triggered").length,
    confirmedCount: kept.filter((s) => s.state === "confirmed").length,
    regime,
    featuredId: featured?.id ?? null,
    oscSeries,
  };
}
