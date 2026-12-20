import {
  AreaSeries,
  BarSeries,
  BaselineSeries,
  CandlestickSeries,
  HistogramSeries,
  LineSeries,
  LineStyle,
  LineType,
  PriceScaleMode as LwPriceScaleMode,
  TickMarkType,
  type BarData,
  type CandlestickData,
  type HistogramData,
  type IChartApi,
  type ISeriesApi,
  type LineData,
  type SeriesMarker,
  type SeriesMarkerShape,
  type SeriesPartialOptionsMap,
  type SeriesType,
  type Time,
} from "lightweight-charts";
import { timeLabel, type ChartBar } from "@/lib/chartTime";
import type {
  ChartDisplaySettings,
  ChartEvent,
  ChartEventType,
  ChartResponse,
  ChartTimezoneMode,
  ChartType,
  PriceScaleMode as ChartScaleMode,
} from "@/lib/types";

/* ------------------------------------------------------------------ */
/* Tema: tokens CSS de la aplicación                                    */
/* ------------------------------------------------------------------ */

export interface ChartTheme {
  up: string;
  down: string;
  fg: string;
  muted: string;
  dim: string;
  panel: string;
  panel2: string;
  panel3: string;
  line: string;
  lineStrong: string;
  brand: string;
  warn: string;
}

export const DEFAULT_CHART_THEME: ChartTheme = {
  up: "#22C55E",
  down: "#EF4444",
  fg: "#EDF0F5",
  muted: "#8A93A8",
  dim: "#5B6376",
  panel: "#12141A",
  panel2: "#171A22",
  panel3: "#1D212B",
  line: "rgba(255, 255, 255, 0.07)",
  lineStrong: "rgba(255, 255, 255, 0.13)",
  brand: "#22C55E",
  warn: "#F59E0B",
};

/** Lee los tokens de color del tema activo; si un token falta, usa el valor por defecto. */
export function readChartTheme(): ChartTheme {
  if (typeof document === "undefined") return DEFAULT_CHART_THEME;
  let styles: CSSStyleDeclaration;
  try {
    styles = getComputedStyle(document.documentElement);
  } catch {
    return DEFAULT_CHART_THEME;
  }
  const read = (name: string, fallback: string): string => {
    const value = styles.getPropertyValue(name).trim();
    return value || fallback;
  };
  return {
    up: read("--up", DEFAULT_CHART_THEME.up),
    down: read("--down", DEFAULT_CHART_THEME.down),
    fg: read("--fg", DEFAULT_CHART_THEME.fg),
    muted: read("--muted", DEFAULT_CHART_THEME.muted),
    dim: read("--dim", DEFAULT_CHART_THEME.dim),
    panel: read("--panel", DEFAULT_CHART_THEME.panel),
    panel2: read("--panel-2", DEFAULT_CHART_THEME.panel2),
    panel3: read("--panel-3", DEFAULT_CHART_THEME.panel3),
    line: read("--line", DEFAULT_CHART_THEME.line),
    lineStrong: read("--line-strong", DEFAULT_CHART_THEME.lineStrong),
    brand: read("--brand", DEFAULT_CHART_THEME.brand),
    warn: read("--warn", DEFAULT_CHART_THEME.warn),
  };
}

interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function parseColor(color: string): Rgba | null {
  const value = color.trim();
  const hexMatch = /^#([0-9a-f]{3,8})$/i.exec(value);
  if (hexMatch) {
    const hex = hexMatch[1];
    if (hex.length === 3 || hex.length === 4) {
      const r = Number.parseInt(hex[0] + hex[0], 16);
      const g = Number.parseInt(hex[1] + hex[1], 16);
      const b = Number.parseInt(hex[2] + hex[2], 16);
      const a = hex.length === 4 ? Number.parseInt(hex[3] + hex[3], 16) / 255 : 1;
      return { r, g, b, a };
    }
    if (hex.length === 6 || hex.length === 8) {
      const r = Number.parseInt(hex.slice(0, 2), 16);
      const g = Number.parseInt(hex.slice(2, 4), 16);
      const b = Number.parseInt(hex.slice(4, 6), 16);
      const a = hex.length === 8 ? Number.parseInt(hex.slice(6, 8), 16) / 255 : 1;
      return { r, g, b, a };
    }
    return null;
  }
  const rgbMatch = /^rgba?\(([^)]+)\)$/i.exec(value);
  if (rgbMatch) {
    const parts = rgbMatch[1].split(/[\s,/]+/).filter(Boolean);
    if (parts.length < 3) return null;
    const channel = (part: string): number =>
      part.endsWith("%") ? clamp((Number.parseFloat(part) / 100) * 255, 0, 255) : Number.parseFloat(part);
    const r = channel(parts[0]);
    const g = channel(parts[1]);
    const b = channel(parts[2]);
    if (![r, g, b].every(Number.isFinite)) return null;
    let a = 1;
    if (parts.length >= 4) {
      const rawAlpha = parts[3];
      const parsed = rawAlpha.endsWith("%") ? Number.parseFloat(rawAlpha) / 100 : Number.parseFloat(rawAlpha);
      if (Number.isFinite(parsed)) a = parsed;
    }
    return { r: clamp(r, 0, 255), g: clamp(g, 0, 255), b: clamp(b, 0, 255), a: clamp(a, 0, 1) };
  }
  return null;
}

/** Convierte un color CSS (hex, rgb o rgba) a rgba con el alfa indicado. */
export function withAlpha(color: string, alpha: number): string {
  const parsed = parseColor(color);
  if (!parsed) return color;
  const finalAlpha = clamp(parsed.a * alpha, 0, 1);
  return `rgba(${Math.round(parsed.r)}, ${Math.round(parsed.g)}, ${Math.round(parsed.b)}, ${finalAlpha})`;
}

/* ------------------------------------------------------------------ */
/* Escala de precios                                                    */
/* ------------------------------------------------------------------ */

export function toLwScaleMode(mode: ChartScaleMode): LwPriceScaleMode {
  switch (mode) {
    case "log":
      return LwPriceScaleMode.Logarithmic;
    case "percent":
      return LwPriceScaleMode.Percentage;
    case "indexed":
      return LwPriceScaleMode.IndexedTo100;
    case "auto":
    default:
      return LwPriceScaleMode.Normal;
  }
}

/* ------------------------------------------------------------------ */
/* Series principales y datos derivados                                 */
/* ------------------------------------------------------------------ */

const EARNINGS_COLOR = "#8B5CF6";

function mainThemeOptions(chartType: ChartType, theme: ChartTheme): SeriesPartialOptionsMap[SeriesType] {
  const common = {
    priceLineVisible: true,
    priceLineColor: withAlpha(theme.fg, 0.35),
    priceLineWidth: 1 as const,
    priceLineStyle: LineStyle.Dotted,
    lastValueVisible: true,
    baseLineVisible: true,
    baseLineColor: theme.muted,
    baseLineWidth: 1 as const,
    baseLineStyle: LineStyle.Dashed,
  };
  switch (chartType) {
    case "candles":
    case "heikin_ashi":
      return {
        ...common,
        upColor: theme.up,
        downColor: theme.down,
        borderVisible: false,
        wickVisible: true,
        wickUpColor: theme.up,
        wickDownColor: theme.down,
      };
    case "hollow":
      return {
        ...common,
        upColor: "rgba(0,0,0,0)",
        downColor: theme.down,
        borderVisible: true,
        borderUpColor: theme.up,
        borderDownColor: theme.down,
        wickVisible: true,
        wickUpColor: theme.up,
        wickDownColor: theme.down,
      };
    case "bars":
      return { ...common, upColor: theme.up, downColor: theme.down, openVisible: true, thinBars: true };
    case "hlc":
      // Lightweight Charts 5.4 no incluye serie HLC: barra OHLC con la apertura oculta.
      return { ...common, upColor: theme.up, downColor: theme.down, openVisible: false, thinBars: true };
    case "line":
      return {
        ...common,
        color: theme.brand,
        lineWidth: 2,
        lineStyle: LineStyle.Solid,
        lineType: LineType.Simple,
        lineVisible: true,
        pointMarkersVisible: false,
        crosshairMarkerVisible: true,
      };
    case "line_markers":
      return {
        ...common,
        color: theme.brand,
        lineWidth: 2,
        lineStyle: LineStyle.Solid,
        lineType: LineType.Simple,
        lineVisible: true,
        pointMarkersVisible: true,
        pointMarkersRadius: 2,
        crosshairMarkerVisible: true,
      };
    case "step":
      return {
        ...common,
        color: theme.brand,
        lineWidth: 2,
        lineStyle: LineStyle.Solid,
        lineType: LineType.WithSteps,
        lineVisible: true,
        pointMarkersVisible: false,
        crosshairMarkerVisible: true,
      };
    case "area":
      return {
        ...common,
        lineColor: theme.brand,
        lineWidth: 2,
        lineStyle: LineStyle.Solid,
        topColor: withAlpha(theme.brand, 0.26),
        bottomColor: withAlpha(theme.brand, 0.02),
        relativeGradient: true,
        crosshairMarkerVisible: true,
      };
    case "baseline":
      return {
        ...common,
        topLineColor: theme.up,
        topFillColor1: withAlpha(theme.up, 0.26),
        topFillColor2: withAlpha(theme.up, 0.03),
        bottomLineColor: theme.down,
        bottomFillColor1: withAlpha(theme.down, 0.03),
        bottomFillColor2: withAlpha(theme.down, 0.26),
        lineWidth: 2,
        lineStyle: LineStyle.Solid,
        lineType: LineType.Simple,
        crosshairMarkerVisible: true,
      };
    case "columns":
      return { ...common, color: theme.up };
  }
}

export function applyMainSeriesTheme(
  series: ISeriesApi<SeriesType>,
  chartType: ChartType,
  theme: ChartTheme,
): void {
  series.applyOptions(mainThemeOptions(chartType, theme));
}

/** Crea la serie principal del tipo pedido en el panel 0, con el estilo del tema. */
export function addMainSeries(
  chart: IChartApi,
  chartType: ChartType,
  theme: ChartTheme,
  precision: number,
): ISeriesApi<SeriesType> {
  const priceFormat = {
    type: "price" as const,
    precision,
    minMove: Math.pow(10, -precision),
  };
  const style = mainThemeOptions(chartType, theme);
  switch (chartType) {
    case "candles":
    case "hollow":
    case "heikin_ashi":
      return chart.addSeries(
        CandlestickSeries,
        { ...(style as SeriesPartialOptionsMap["Candlestick"]), priceFormat },
        0,
      );
    case "bars":
    case "hlc":
      return chart.addSeries(
        BarSeries,
        { ...(style as SeriesPartialOptionsMap["Bar"]), priceFormat },
        0,
      );
    case "line":
    case "line_markers":
    case "step":
      return chart.addSeries(
        LineSeries,
        { ...(style as SeriesPartialOptionsMap["Line"]), priceFormat },
        0,
      );
    case "area":
      return chart.addSeries(
        AreaSeries,
        { ...(style as SeriesPartialOptionsMap["Area"]), priceFormat },
        0,
      );
    case "baseline":
      return chart.addSeries(
        BaselineSeries,
        {
          ...(style as SeriesPartialOptionsMap["Baseline"]),
          priceFormat,
          baseValue: { type: "price", price: 0 },
        },
        0,
      );
    case "columns":
      return chart.addSeries(
        HistogramSeries,
        { ...(style as SeriesPartialOptionsMap["Histogram"]), priceFormat, base: 0 },
        0,
      );
  }
}

/** Factores de ajuste (adjClose / close) por marca temporal original de la vela. */
export function buildTotalReturnFactors(data: ChartResponse): Map<number, number> {
  const factors = new Map<number, number>();
  const adjusted = data.adjClose;
  if (!adjusted || adjusted.length !== data.candles.length) return factors;
  data.candles.forEach((candle, index) => {
    const adj = adjusted[index];
    if (
      typeof adj === "number" &&
      Number.isFinite(adj) &&
      adj > 0 &&
      Number.isFinite(candle.close) &&
      candle.close > 0 &&
      !factors.has(candle.time)
    ) {
      factors.set(candle.time, adj / candle.close);
    }
  });
  return factors;
}

export function applyTotalReturnFactors(
  bars: ChartBar[],
  factors: Map<number, number>,
): ChartBar[] {
  if (factors.size === 0) return bars;
  return bars.map((bar) => {
    const factor = factors.get(bar.raw);
    if (factor == null || !Number.isFinite(factor) || factor <= 0 || factor === 1) return bar;
    return {
      ...bar,
      open: bar.open * factor,
      high: bar.high * factor,
      low: bar.low * factor,
      close: bar.close * factor,
    };
  });
}

/** Transforma OHLC en Heikin Ashi (misma marca temporal y volumen). */
export function computeHeikinAshi(bars: ChartBar[]): ChartBar[] {
  const out: ChartBar[] = [];
  let prevOpen = 0;
  let prevClose = 0;
  bars.forEach((bar, index) => {
    const close = (bar.open + bar.high + bar.low + bar.close) / 4;
    const open = index === 0 ? (bar.open + bar.close) / 2 : (prevOpen + prevClose) / 2;
    const high = Math.max(bar.high, open, close);
    const low = Math.min(bar.low, open, close);
    out.push({ ...bar, open, high, low, close });
    prevOpen = open;
    prevClose = close;
  });
  return out;
}

/** Velas que se pintan en la serie principal: retorno total (si aplica) + Heikin Ashi. */
export function buildDisplayBars(
  rawBars: ChartBar[],
  data: ChartResponse,
  display: ChartDisplaySettings,
): { bars: ChartBar[]; factors: Map<number, number> } {
  const factors = display.totalReturn ? buildTotalReturnFactors(data) : new Map<number, number>();
  let bars = factors.size > 0 ? applyTotalReturnFactors(rawBars, factors) : rawBars;
  if (display.chartType === "heikin_ashi") bars = computeHeikinAshi(bars);
  return { bars, factors };
}

export function setMainSeriesData(
  series: ISeriesApi<SeriesType>,
  chartType: ChartType,
  bars: ChartBar[],
  data: ChartResponse,
  theme: ChartTheme,
): void {
  switch (chartType) {
    case "candles":
    case "hollow":
    case "heikin_ashi": {
      const points: CandlestickData[] = bars.map((bar) => ({
        time: bar.time,
        open: bar.open,
        high: bar.high,
        low: bar.low,
        close: bar.close,
      }));
      series.setData(points);
      break;
    }
    case "bars":
    case "hlc": {
      const points: BarData[] = bars.map((bar) => ({
        time: bar.time,
        open: bar.open,
        high: bar.high,
        low: bar.low,
        close: bar.close,
      }));
      series.setData(points);
      break;
    }
    case "columns": {
      const upColor = withAlpha(theme.up, 0.72);
      const downColor = withAlpha(theme.down, 0.72);
      const points: HistogramData[] = bars.map((bar) => ({
        time: bar.time,
        value: bar.close,
        color: bar.close >= bar.open ? upColor : downColor,
      }));
      series.setData(points);
      let minClose = Infinity;
      for (const bar of bars) {
        if (bar.close < minClose) minClose = bar.close;
      }
      series.applyOptions({ base: Number.isFinite(minClose) ? minClose : 0 });
      break;
    }
    default: {
      const points: LineData[] = bars.map((bar) => ({ time: bar.time, value: bar.close }));
      series.setData(points);
      break;
    }
  }
  if (chartType === "baseline") {
    const firstClose = bars.length > 0 ? bars[0].close : null;
    const candidate = data.previousClose ?? firstClose ?? 0;
    const basePrice = Number.isFinite(candidate) && candidate > 0 ? candidate : (firstClose ?? 0);
    series.applyOptions({ baseValue: { type: "price", price: basePrice } });
  }
}

export function buildVolumeData(bars: ChartBar[], theme: ChartTheme): HistogramData[] {
  const upColor = withAlpha(theme.up, 0.3);
  const downColor = withAlpha(theme.down, 0.3);
  const points: HistogramData[] = [];
  for (const bar of bars) {
    if (bar.volume > 0) {
      points.push({
        time: bar.time,
        value: bar.volume,
        color: bar.close >= bar.open ? upColor : downColor,
      });
    }
  }
  return points;
}

/* ------------------------------------------------------------------ */
/* Niveles automáticos de soporte / resistencia                        */
/* ------------------------------------------------------------------ */

export interface AutoLevel {
  price: number;
  label: string;
  side: "support" | "resistance";
}

interface Pivot {
  price: number;
  index: number;
  kind: "high" | "low";
}

/**
 * Fractales de 2 velas a cada lado en las últimas ~120 velas. Los clústeres
 * cercanos se unen y se etiquetan S1… / R1… desde el precio más cercano.
 */
export function computeAutoLevels(bars: ChartBar[], maxLevels = 8): AutoLevel[] {
  const limit = clamp(Math.round(maxLevels), 4, 8);
  if (bars.length < 7) return [];
  const windowBars = bars.slice(-120);
  const count = windowBars.length;
  const lastClose = bars[bars.length - 1].close;
  if (!Number.isFinite(lastClose) || lastClose <= 0) return [];

  let minLow = Infinity;
  let maxHigh = -Infinity;
  for (const bar of windowBars) {
    if (bar.high > maxHigh) maxHigh = bar.high;
    if (bar.low < minLow) minLow = bar.low;
  }
  const range = Math.max(maxHigh - minLow, lastClose * 1e-6);
  const tolerance = Math.max(range * 0.03, lastClose * 0.0025);
  const k = 2;

  const pivots: Pivot[] = [];
  for (let i = k; i < count - k; i += 1) {
    const bar = windowBars[i];
    let isHigh = true;
    let isLow = true;
    for (let j = i - k; j <= i + k; j += 1) {
      if (j === i) continue;
      const other = windowBars[j];
      if (other.high > bar.high || (j > i && other.high >= bar.high)) isHigh = false;
      if (other.low < bar.low || (j > i && other.low <= bar.low)) isLow = false;
    }
    if (isHigh) pivots.push({ price: bar.high, index: i, kind: "high" });
    if (isLow) pivots.push({ price: bar.low, index: i, kind: "low" });
  }

  // Conserva el pivote más reciente de cada zona de precio.
  pivots.sort((a, b) => b.index - a.index);
  const clusters: Pivot[] = [];
  for (const pivot of pivots) {
    if (!clusters.some((cluster) => Math.abs(cluster.price - pivot.price) <= tolerance)) {
      clusters.push(pivot);
    }
  }

  const supports: Pivot[] = [];
  const resistances: Pivot[] = [];
  for (const pivot of clusters) {
    if (pivot.price < lastClose) supports.push(pivot);
    else resistances.push(pivot);
  }

  if (supports.length + resistances.length < 4) {
    const recent20 = windowBars.slice(-20);
    const recent60 = windowBars.slice(-60);
    const fallbacks = [
      Math.min(...recent20.map((bar) => bar.low)),
      Math.max(...recent20.map((bar) => bar.high)),
      Math.min(...recent60.map((bar) => bar.low)),
      Math.max(...recent60.map((bar) => bar.high)),
      minLow,
      maxHigh,
    ];
    for (const price of fallbacks) {
      if (!Number.isFinite(price) || Math.abs(price - lastClose) < tolerance * 0.25) continue;
      if (clusters.some((cluster) => Math.abs(cluster.price - price) <= tolerance)) continue;
      const pivot: Pivot = { price, index: count, kind: price < lastClose ? "low" : "high" };
      clusters.push(pivot);
      if (price < lastClose) supports.push(pivot);
      else resistances.push(pivot);
      if (supports.length + resistances.length >= limit) break;
    }
  }

  supports.sort((a, b) => b.price - a.price);
  resistances.sort((a, b) => a.price - b.price);
  const perSide = Math.ceil(limit / 2);
  const levels: AutoLevel[] = [];
  supports.slice(0, perSide).forEach((pivot, index) => {
    levels.push({ price: pivot.price, label: `S${index + 1}`, side: "support" });
  });
  resistances.slice(0, perSide).forEach((pivot, index) => {
    levels.push({ price: pivot.price, label: `R${index + 1}`, side: "resistance" });
  });
  return levels.slice(0, limit);
}

/* ------------------------------------------------------------------ */
/* Eventos (dividendos, splits, resultados, noticias)                   */
/* ------------------------------------------------------------------ */

function chartBarTimeMs(bar: ChartBar): number {
  if (typeof bar.time === "number") return bar.time * 1000;
  if (typeof bar.time === "string") return Date.parse(`${bar.time}T00:00:00Z`);
  const businessDay = bar.time as { year: number; month: number; day: number };
  return Date.UTC(businessDay.year, businessDay.month - 1, businessDay.day);
}

function findBarIndexForTimeMs(bars: ChartBar[], targetMs: number): number {
  let lo = 0;
  let hi = bars.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const ms = chartBarTimeMs(bars[mid]);
    if (ms <= targetMs) {
      found = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return found;
}

function eventMarkerStyle(
  type: ChartEventType,
  theme: ChartTheme,
): { position: "aboveBar" | "belowBar"; shape: SeriesMarkerShape; color: string; text: string } {
  switch (type) {
    case "dividend":
      return { position: "belowBar", shape: "circle", color: theme.warn, text: "D" };
    case "split":
      return { position: "belowBar", shape: "square", color: theme.fg, text: "S" };
    case "earnings":
      return { position: "aboveBar", shape: "circle", color: EARNINGS_COLOR, text: "R" };
    case "news":
    default:
      return { position: "belowBar", shape: "circle", color: theme.brand, text: "N" };
  }
}

/**
 * Convierte los eventos del backend en marcadores de la serie. Cada evento se
 * ancla a su vela (misma fecha en diario, mismo instante en intradía) o a la
 * vela anterior más cercana; si cae fuera del rango con datos, se descarta.
 */
export function buildEventMarkers(
  events: ChartEvent[] | undefined,
  bars: ChartBar[],
  intraday: boolean,
  theme: ChartTheme,
): SeriesMarker<Time>[] {
  if (!events || events.length === 0 || bars.length === 0) return [];
  const lastMs = chartBarTimeMs(bars[bars.length - 1]);
  const previousMs = bars.length > 1 ? chartBarTimeMs(bars[bars.length - 2]) : NaN;
  const step =
    Number.isFinite(previousMs) && lastMs > previousMs
      ? lastMs - previousMs
      : intraday
        ? 60_000
        : 86_400_000;
  const tolerance = Math.max(step * 2, intraday ? 86_400_000 : 3 * 86_400_000);
  const entries: Array<{ index: number; marker: SeriesMarker<Time> }> = [];
  const seen = new Set<string>();
  for (const event of events) {
    if (!Number.isFinite(event.time)) continue;
    const eventMs = event.time * 1000;
    if (!Number.isFinite(eventMs) || eventMs > lastMs + tolerance) continue;
    const index = findBarIndexForTimeMs(bars, eventMs);
    if (index < 0) continue;
    const barMs = chartBarTimeMs(bars[index]);
    if (eventMs - barMs > tolerance) continue;
    const dedupeKey = `${index}|${event.type}|${event.label}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    const style = eventMarkerStyle(event.type, theme);
    entries.push({
      index,
      marker: {
        time: bars[index].time,
        position: style.position,
        shape: style.shape,
        color: style.color,
        text: style.text,
        size: 1,
      },
    });
  }
  entries.sort((a, b) => a.index - b.index);
  return entries.map((entry) => entry.marker);
}

/* ------------------------------------------------------------------ */
/* Zona horaria (eje de tiempo y etiqueta del crosshair)                */
/* ------------------------------------------------------------------ */

export interface TimeFormatConfig {
  /** Zona IANA resuelta; undefined = hora local del sistema. */
  timeZone: string | undefined;
  intraday: boolean;
}

function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("es-ES", { timeZone });
    return true;
  } catch {
    return false;
  }
}

export function resolveTimeFormatConfig(
  mode: ChartTimezoneMode,
  exchangeTimezone: string | null,
  intraday: boolean,
): TimeFormatConfig {
  let timeZone: string | undefined;
  if (mode === "utc") {
    timeZone = "UTC";
  } else if (mode === "exchange" && exchangeTimezone && isValidTimeZone(exchangeTimezone)) {
    timeZone = exchangeTimezone;
  }
  // "local" (o exchange sin zona válida) usa la hora local del sistema.
  return { timeZone, intraday };
}

interface DateParts {
  year: number;
  month: number;
  day: number;
}

function dailyParts(time: Time): DateParts | null {
  if (typeof time === "string") {
    const [year, month, day] = time.split("-").map(Number);
    if ([year, month, day].every(Number.isFinite)) return { year, month, day };
    return null;
  }
  if (typeof time === "object" && time !== null) {
    const { year, month, day } = time as DateParts;
    if ([year, month, day].every(Number.isFinite)) return { year, month, day };
  }
  return null;
}

/** Texto de la etiqueta del crosshair / eje de tiempo. Las fechas diarias no se desplazan. */
export function formatChartTime(time: Time, config: TimeFormatConfig): string {
  if (typeof time !== "number") return timeLabel(time);
  const date = new Date(time * 1000);
  if (!Number.isFinite(date.getTime())) return "";
  try {
    return new Intl.DateTimeFormat("es-ES", {
      timeZone: config.timeZone,
      day: "numeric",
      month: "short",
      ...(config.intraday
        ? { hour: "2-digit", minute: "2-digit", hour12: false }
        : { year: "numeric" }),
    }).format(date);
  } catch {
    return timeLabel(time);
  }
}

/** Etiquetas compactas del eje de tiempo, respetando la zona horaria elegida. */
export function formatTickMark(
  time: Time,
  tickMarkType: TickMarkType,
  config: TimeFormatConfig,
): string | null {
  if (typeof time !== "number") {
    const parts = dailyParts(time);
    if (!parts) return null;
    const date = new Date(Date.UTC(parts.year, parts.month - 1, parts.day, 12));
    try {
      switch (tickMarkType) {
        case TickMarkType.Year:
          return new Intl.DateTimeFormat("es-ES", { timeZone: "UTC", year: "numeric" }).format(date);
        case TickMarkType.Month:
          return new Intl.DateTimeFormat("es-ES", { timeZone: "UTC", month: "short" }).format(date);
        case TickMarkType.DayOfMonth:
          return new Intl.DateTimeFormat("es-ES", { timeZone: "UTC", day: "numeric", month: "short" }).format(date);
        default:
          return null;
      }
    } catch {
      return null;
    }
  }
  const date = new Date(time * 1000);
  if (!Number.isFinite(date.getTime())) return null;
  try {
    const options: Intl.DateTimeFormatOptions = { timeZone: config.timeZone };
    switch (tickMarkType) {
      case TickMarkType.Year:
        return new Intl.DateTimeFormat("es-ES", { ...options, year: "numeric" }).format(date);
      case TickMarkType.Month:
        return new Intl.DateTimeFormat("es-ES", { ...options, month: "short" }).format(date);
      case TickMarkType.DayOfMonth:
        return new Intl.DateTimeFormat("es-ES", { ...options, day: "numeric", month: "short" }).format(date);
      case TickMarkType.Time:
        return new Intl.DateTimeFormat("es-ES", {
          ...options,
          hour: "2-digit",
          minute: "2-digit",
          hour12: false,
        }).format(date);
      case TickMarkType.TimeWithSeconds:
        return new Intl.DateTimeFormat("es-ES", {
          ...options,
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
          hour12: false,
        }).format(date);
      default:
        return null;
    }
  } catch {
    return null;
  }
}
