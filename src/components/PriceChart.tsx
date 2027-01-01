import * as React from "react";
import {
  AreaSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  LineType,
  createChart,
  createSeriesMarkers,
  type AreaData,
  type HistogramData,
  type IChartApi,
  type LineData,
  type IPriceLine,
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  type SeriesMarker,
  type SeriesType,
  type TickMarkType,
  type Time,
} from "lightweight-charts";
import { CandlestickChart, Loader2 } from "lucide-react";
import { prepareBars, timeKey, type ChartBar } from "@/lib/chartTime";
import {
  addMainSeries,
  applyMainSeriesTheme,
  buildDisplayBars,
  buildEventMarkers,
  buildVolumeData,
  computeAutoLevels,
  computeHeikinAshi,
  DEFAULT_CHART_THEME,
  formatChartTime,
  formatTickMark,
  readChartTheme,
  resolveTimeFormatConfig,
  setMainSeriesData,
  toLwScaleMode,
  withAlpha,
  type ChartTheme,
  type TimeFormatConfig,
} from "@/lib/chartView";
import {
  classifyDivergence,
  drawingPointCount,
  isAnnotationKind,
  isDragOrClickLineKind,
  isFreehandKind,
  nextDrawingColor,
} from "@/lib/drawings";
import { BandFillPrimitive, BarTintPrimitive } from "@/lib/bandFillPrimitive";
import { DivergencePopup } from "@/components/DivergencePopup";
import {
  buildDivergences,
  type DivergenceConfig,
  type DivergenceEngineResult,
  type DivergenceSignal,
} from "@/lib/divergenceEngine";
import { DivergenceOscPrimitive, DivergencePrimitive } from "@/lib/divergencePrimitive";
import { HeatmapPrimitive } from "@/lib/heatmapPrimitive";
import { DrawingsPrimitive, type DraftState } from "@/lib/drawingsPrimitive";
import { priceDigits } from "@/lib/format";
import { computeIndicator, type LineSpec, type SeriesValues } from "@/lib/indicators";
import type { ScriptView } from "@/lib/wrun/useScriptResults";
import { applyLiveTick, type LiveBar, type LiveTick } from "@/lib/live";
import { INTERVAL_SECONDS } from "@/lib/market";
import { DEFAULT_CHART_DISPLAY, uid } from "@/lib/trading";
import type {
  ChartDisplaySettings,
  ChartResponse,
  ChartType,
  Drawing,
  DrawingKind,
  DrawingPoint,
  IndicatorConfig,
  IntervalKey,
  ScriptConfig,
} from "@/lib/types";
import { cn } from "@/lib/utils";

export type DrawingTool = "cursor" | DrawingKind | "eraser";

export interface ChartHoverBar {
  time: Time;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface ChartHoverInfo {
  bar: ChartHoverBar;
  prevClose: number | null;
  values: Array<{
    title: string;
    color: string;
    value: number | null;
    format: "price" | "plain";
    digits?: number;
    /** Id del indicador o script al que pertenece el valor. */
    owner: string;
    /** Clave de la línea dentro de su indicador. */
    key: string;
  }>;
}

export interface VisibleBarRange {
  /** Índice de la primera vela visible (inclusivo). */
  from: number;
  /** Índice de la última vela visible (inclusivo). */
  to: number;
}

/** Punto de crosshair compartido entre paneles del multi-gráfico. */
export interface CrosshairSyncPoint {
  /** Instante de la vela en segundos epoch (comparable entre intervalos). */
  time: number;
  /** Precio de referencia de la vela (su cierre). */
  price: number;
}

export interface PriceChartHandle {
  /** Captura el gráfico como dataURL PNG; null si no se pudo. */
  screenshot(): string | null;
  /** Rango de índices de velas visibles, acotado a las velas cargadas. */
  getVisibleBarRange(): VisibleBarRange | null;
  /**
   * Coloca el crosshair sobre la vela más cercana al instante dado (segundos
   * epoch). Si `price` es visible en este gráfico se usa tal cual; si no, se
   * usa el cierre de la vela.
   */
  setExternalCrosshair(time: number, price?: number | null): void;
  /** Oculta el crosshair colocado desde fuera sin reenviar el evento. */
  clearExternalCrosshair(): void;
  /** Termina el borrador actual (p. ej. una polilínea) con los puntos ya colocados. */
  finishDraft(): void;
}

/** Posición de un panel de indicador dentro del gráfico, para superponer su leyenda. */
export interface IndicatorPaneLayout {
  /** Índice del panel en lightweight-charts (0 es el principal). */
  paneIndex: number;
  /** Id del indicador que se dibuja en el panel. */
  indicatorId: string;
  /** Distancia en píxeles desde el borde superior del gráfico. */
  top: number;
  /** Altura del panel en píxeles. */
  height: number;
}

/**
 * Índice de la vela más cercana a un instante, prefiriendo el mismo día UTC
 * para que diario y intradía se alineen aunque sus horas de origen difieran.
 */
function findSyncBarIndex(bars: ChartBar[], targetSeconds: number): number | null {
  if (bars.length === 0) return null;
  let lo = 0;
  let hi = bars.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (bars[mid].raw < targetSeconds) lo = mid + 1;
    else hi = mid;
  }
  const candidates: number[] = [];
  if (lo >= 0 && lo < bars.length) candidates.push(lo);
  if (lo > 0) candidates.push(lo - 1);
  const targetDay = Math.floor(targetSeconds / 86_400);
  const sameDay = candidates.filter(
    (index) => Math.floor(bars[index].raw / 86_400) === targetDay,
  );
  const pool = sameDay.length > 0 ? sameDay : candidates;
  let best = pool[0];
  let bestDistance = Math.abs(bars[best].raw - targetSeconds);
  for (let i = 1; i < pool.length; i += 1) {
    const distance = Math.abs(bars[pool[i]].raw - targetSeconds);
    if (distance < bestDistance) {
      best = pool[i];
      bestDistance = distance;
    }
  }
  return best;
}

export type ScriptResultView = ScriptView;

export interface ChartWorkspace {
  tool: DrawingTool;
  drawings: Drawing[];
  indicators: IndicatorConfig[];
  scripts: ScriptConfig[];
  /** Resultados ya compilados/ejecutados de los scripts (wrun-ts o mini-lenguaje). */
  scriptResults?: ScriptResultView[];
  formatPrice: (price: number) => string;
  /** Texto que se asigna a las anotaciones nuevas (texto, nota, llamada…). */
  drawingLabel?: string;
  onCreateDrawing: (drawing: Drawing) => void;
  /** Inserta varios dibujos en un solo paso de historial (p. ej. divergencia emparejada). */
  onCreateDrawings?: (drawings: Drawing[]) => void;
  onEraseDrawing: (id: string) => void;
  onHover?: (info: ChartHoverInfo | null) => void;
}

export interface PriceChartProps {
  data: ChartResponse;
  interval: IntervalKey;
  loading: boolean;
  /** Cotización en vivo del activo; null si el mercado está cerrado o el intervalo no admite ticks. */
  live?: LiveTick | null;
  /** Clave de vista (activo|rango|intervalo): si no cambia, se conserva zoom y desplazamiento. */
  viewKey?: string;
  /** Capa opcional del visor: herramientas de dibujo, indicadores, scripts y leyenda al pasar el cursor. */
  workspace?: ChartWorkspace | null;
  /** Ajustes de visualización del gráfico (tipo, escala, visibilidad, eventos…). */
  display?: ChartDisplaySettings;
  /** Clave que cambia cuando cambian tema/esquema/brillo para recalcular los colores. */
  appearanceKey?: string;
  onVisibleRangeChange?: (range: VisibleBarRange | null) => void;
  onChartHandle?: (handle: PriceChartHandle | null) => void;
  onExpandRequest?: () => void;
  /** Imán: ajusta los puntos nuevos al OHLC de la vela más cercana. */
  magnet?: boolean;
  /** Se invoca cuando un dibujo termina de crearse (útil para «mantener herramienta»). */
  onDrawingComplete?: () => void;
  /** Avisa del crosshair movido por el usuario para sincronizarlo con otros paneles. */
  onCrosshairSync?: (point: CrosshairSyncPoint | null) => void;
  /** Avisa de la posición de los paneles de indicadores para colocar sus leyendas encima. */
  onPaneLayout?: (layout: IndicatorPaneLayout[]) => void;
};

type IndicatorSeries = ISeriesApi<"Line"> | ISeriesApi<"Histogram"> | ISeriesApi<"Area">;

type PaneDrawingTarget = {
  paneIndex: number;
  ownerId: string | undefined;
  series: ISeriesApi<SeriesType>;
  primitive: DrawingsPrimitive;
  values: SeriesValues | null;
  isSubPane: boolean;
};

type MarkerSlot = {
  series: ISeriesApi<SeriesType>;
  plugin: ISeriesMarkersPluginApi<Time>;
};

function syncMarkerSlot(
  slotRef: { current: MarkerSlot | null },
  series: ISeriesApi<SeriesType>,
  markers: SeriesMarker<Time>[],
): void {
  const slot = slotRef.current;
  if (slot && slot.series === series) {
    slot.plugin.setMarkers(markers);
    return;
  }
  if (markers.length === 0) {
    slotRef.current = null;
    return;
  }
  try {
    slotRef.current = { series, plugin: createSeriesMarkers(series, markers) };
  } catch {
    slotRef.current = null;
  }
}

function precisionFor(data: ChartResponse): number {
  const lastClose =
    data.candles[data.candles.length - 1]?.close ??
    data.regularMarketPrice ??
    100;
  return Math.min(
    6,
    Math.max(2, priceDigits(data.symbol, data.regularMarketPrice ?? lastClose)),
  );
}

function scaleBar(bar: ChartBar, factor: number): ChartBar {
  if (!Number.isFinite(factor) || factor <= 0 || factor === 1) return bar;
  return {
    ...bar,
    open: bar.open * factor,
    high: bar.high * factor,
    low: bar.low * factor,
    close: bar.close * factor,
  };
}

/** Ajusta un precio al valor OHLC más cercano de la vela; conserva el original si no hay barra válida. */
function snapPriceToBar(price: number, bar: ChartBar | undefined): number {
  if (!bar) return price;
  const candidates = [bar.open, bar.high, bar.low, bar.close].filter((value) =>
    Number.isFinite(value),
  );
  if (candidates.length === 0) return price;
  let best = price;
  let bestDistance = Infinity;
  for (const candidate of candidates) {
    const distance = Math.abs(candidate - price);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = candidate;
    }
  }
  return Number.isFinite(best) ? best : price;
}

function isDarkBackground(color: string): boolean {
  const m = color.match(/^#([0-9a-f]{6})$/i);
  if (!m) return !color.toLowerCase().includes("fff");
  const r = parseInt(m[1].slice(0, 2), 16);
  const g = parseInt(m[1].slice(2, 4), 16);
  const b = parseInt(m[1].slice(4, 6), 16);
  return 0.299 * r + 0.587 * g + 0.114 * b < 140;
}

export function PriceChart({
  data,
  interval,
  loading,
  live = null,
  viewKey = "",
  workspace = null,
  display = DEFAULT_CHART_DISPLAY,
  appearanceKey = "",
  onVisibleRangeChange,
  onChartHandle,
  onExpandRequest,
  magnet = false,
  onDrawingComplete,
  onCrosshairSync,
  onPaneLayout,
}: PriceChartProps) {
  const containerRef = React.useRef<HTMLDivElement>(null);
  const chartRef = React.useRef<IChartApi | null>(null);
  const mainSeriesRef = React.useRef<ISeriesApi<SeriesType> | null>(null);
  const mainTypeRef = React.useRef<ChartType>("candles");
  const volumeRef = React.useRef<ISeriesApi<"Histogram"> | null>(null);
  const linesRef = React.useRef<IPriceLine[]>([]);
  const lastBarRef = React.useRef<LiveBar | null>(null);
  const previousVolumeRef = React.useRef<number | null>(null);
  const viewKeyRef = React.useRef<string | null>(null);
  const barsRef = React.useRef<ChartBar[]>([]);
  const displayBarsRef = React.useRef<ChartBar[]>([]);
  const factorsRef = React.useRef<Map<number, number>>(new Map());
  const lastFactorRef = React.useRef(1);
  const barIndexRef = React.useRef<Map<string, number>>(new Map());
  const hoverValuesRef = React.useRef<
    Array<{
      title: string;
      color: string;
      values: SeriesValues;
      format: "price" | "plain";
      digits?: number;
      owner: string;
      key: string;
    }>
  >([]);
  const indicatorSeriesRef = React.useRef<IndicatorSeries[]>([]);
  const strategyMarkersRef = React.useRef<SeriesMarker<Time>[]>([]);
  const eventMarkersRef = React.useRef<SeriesMarker<Time>[]>([]);
  const markersRef = React.useRef<MarkerSlot | null>(null);
  const eventsPluginRef = React.useRef<MarkerSlot | null>(null);
  const primitiveRef = React.useRef<DrawingsPrimitive | null>(null);
  const subPrimitivesRef = React.useRef<Array<{ series: ISeriesApi<SeriesType>; primitive: DrawingsPrimitive }>>([]);
  const divPrimitivesRef = React.useRef<
    Array<{
      series: ISeriesApi<SeriesType>;
      primitive: DivergencePrimitive;
      config: DivergenceConfig;
      indicatorId: string;
    }>
  >([]);
  const divOscPrimitivesRef = React.useRef<
    Array<{
      series: ISeriesApi<SeriesType>;
      primitive: DivergenceOscPrimitive;
      indicatorId: string;
    }>
  >([]);
  const divHoverRef = React.useRef<{ id: string; indicatorId: string } | null>(null);
  const divSelectedRef = React.useRef<{ id: string; indicatorId: string } | null>(null);
  const divLastLiveRef = React.useRef<number>(0);
  const divLiveSigRef = React.useRef<string>("");
  const divSeriesBufRef = React.useRef<{
    times: Time[];
    highs: number[];
    lows: number[];
  }>({ times: [], highs: [], lows: [] });
  const [divLayers, setDivLayers] = React.useState<
    Array<{
      result: DivergenceEngineResult;
      config: DivergenceConfig;
      indicatorId: string;
    }>
  >([]);
  const [divSelected, setDivSelected] = React.useState<{
    id: string;
    indicatorId: string;
    anchor: { x: number; y: number } | null;
  } | null>(null);
  const [chartSize, setChartSize] = React.useState<{ width: number; height: number }>({
    width: 0,
    height: 0,
  });
  const paneTargetsRef = React.useRef<PaneDrawingTarget[]>([]);
  const draftRef = React.useRef<DraftState | null>(null);
  const finishDraftRef = React.useRef<(() => void) | null>(null);
  const themeRef = React.useRef<ChartTheme>(DEFAULT_CHART_THEME);
  const dataRef = React.useRef<ChartResponse>(data);
  dataRef.current = data;
  const displayRef = React.useRef<ChartDisplaySettings>(display);
  displayRef.current = display;
  const formatConfigRef = React.useRef<TimeFormatConfig>({
    timeZone: undefined,
    intraday: false,
  });
  const lastRangeKeyRef = React.useRef("");
  const visibleRangeRafRef = React.useRef(0);
  const onVisibleRangeChangeRef = React.useRef(onVisibleRangeChange);
  onVisibleRangeChangeRef.current = onVisibleRangeChange;
  const onChartHandleRef = React.useRef(onChartHandle);
  onChartHandleRef.current = onChartHandle;
  const onPaneLayoutRef = React.useRef(onPaneLayout);
  onPaneLayoutRef.current = onPaneLayout;
  const paneOwnersRef = React.useRef<Record<number, string>>({});
  const paneResizeObserverRef = React.useRef<ResizeObserver | null>(null);
  const paneLayoutRafRef = React.useRef(0);
  const onCrosshairSyncRef = React.useRef(onCrosshairSync);
  React.useEffect(() => {
    onCrosshairSyncRef.current = onCrosshairSync;
  });
  const applyingExternalRef = React.useRef(false);
  const lastExternalKeyRef = React.useRef<string | null>(null);
  const suppressNextClearRef = React.useRef(false);
  const clearSuppressRafRef = React.useRef(0);

  const drawingsRef = React.useRef<Drawing[]>([]);
  drawingsRef.current = workspace?.drawings ?? [];
  const onCreateRef = React.useRef<(drawing: Drawing) => void>(() => {});
  onCreateRef.current = workspace?.onCreateDrawing ?? (() => {});
  const onCreateBatchRef = React.useRef<((drawings: Drawing[]) => void) | undefined>(undefined);
  onCreateBatchRef.current = workspace?.onCreateDrawings;
  const onEraseRef = React.useRef<(id: string) => void>(() => {});
  onEraseRef.current = workspace?.onEraseDrawing ?? (() => {});
  const onHoverRef = React.useRef<ChartWorkspace["onHover"]>(undefined);
  onHoverRef.current = workspace?.onHover;
  const formatPriceRef = React.useRef<(price: number) => string>((price) =>
    price.toFixed(2),
  );
  formatPriceRef.current = workspace?.formatPrice ?? formatPriceRef.current;
  const drawingLabelRef = React.useRef("");
  drawingLabelRef.current = workspace?.drawingLabel ?? "";
  const magnetRef = React.useRef(magnet);
  const onDrawingCompleteRef = React.useRef<(() => void) | undefined>(undefined);
  React.useEffect(() => {
    magnetRef.current = magnet;
  }, [magnet]);
  React.useEffect(() => {
    onDrawingCompleteRef.current = onDrawingComplete;
  }, [onDrawingComplete]);

  const intraday = INTERVAL_SECONDS[interval] < 86_400;
  const intradayRef = React.useRef(intraday);
  intradayRef.current = intraday;
  const activeTool = workspace?.tool ?? "cursor";
  const activeIndicators = workspace?.indicators;
  const activeScripts = workspace?.scripts;
  const activeScriptResults = workspace?.scriptResults;

  const priceFormatterRef = React.useRef<(price: number) => string>(
    (price) => price.toFixed(2),
  );
  priceFormatterRef.current = (price) => {
    const digits =
      data.candles.length > 0
        ? priceDigits(data.symbol, data.regularMarketPrice ?? price)
        : priceDigits(data.symbol, price);
    return price.toLocaleString("en-US", {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    });
  };

  const computeVisibleBarRange = (): VisibleBarRange | null => {
    const chart = chartRef.current;
    const length = barsRef.current.length;
    if (!chart || length === 0) return null;
    const range = chart.timeScale().getVisibleLogicalRange();
    if (!range) return null;
    if (range.to < 0 || range.from > length - 1) return null;
    const from = Math.max(0, Math.min(length - 1, Math.ceil(range.from)));
    const to = Math.max(0, Math.min(length - 1, Math.floor(range.to)));
    if (to < from) return null;
    return { from, to };
  };

  const emitVisibleRange = (force = false): void => {
    const range = computeVisibleBarRange();
    const key = range ? `${range.from}:${range.to}` : "null";
    if (!force && key === lastRangeKeyRef.current) return;
    lastRangeKeyRef.current = key;
    onVisibleRangeChangeRef.current?.(range);
  };

  /** Mide los paneles de indicadores y avisa al visor para colocar sus leyendas encima. */
  const emitPaneLayout = (): void => {
    const callback = onPaneLayoutRef.current;
    if (!callback) return;
    const chart = chartRef.current;
    const container = containerRef.current;
    if (!chart || !container) {
      callback([]);
      return;
    }
    const containerRect = container.getBoundingClientRect();
    const owners = paneOwnersRef.current;
    const observer = paneResizeObserverRef.current;
    const layout: IndicatorPaneLayout[] = [];
    chart.panes().forEach((pane, index) => {
      if (index === 0) return;
      const indicatorId = owners[index];
      if (!indicatorId) return;
      const element = pane.getHTMLElement();
      if (!element) return;
      observer?.observe(element);
      const rect = element.getBoundingClientRect();
      layout.push({
        paneIndex: index,
        indicatorId,
        top: Math.round(rect.top - containerRect.top),
        height: Math.round(rect.height),
      });
    });
    callback(layout);
  };

  const schedulePaneLayout = (): void => {
    if (paneLayoutRafRef.current) return;
    paneLayoutRafRef.current = requestAnimationFrame(() => {
      paneLayoutRafRef.current = 0;
      emitPaneLayout();
    });
  };

  const clearExternalCrosshair = (): void => {
    const chart = chartRef.current;
    if (!chart) return;
    lastExternalKeyRef.current = null;
    applyingExternalRef.current = true;
    suppressNextClearRef.current = true;
    try {
      chart.clearCrosshairPosition();
    } catch {
      // el gráfico pudo reiniciarse
    } finally {
      applyingExternalRef.current = false;
    }
    if (clearSuppressRafRef.current) cancelAnimationFrame(clearSuppressRafRef.current);
    clearSuppressRafRef.current = requestAnimationFrame(() => {
      clearSuppressRafRef.current = 0;
      suppressNextClearRef.current = false;
    });
  };

  const applyExternalCrosshair = (time: number, price?: number | null): void => {
    const chart = chartRef.current;
    const series = mainSeriesRef.current;
    if (!chart || !series || !Number.isFinite(time)) return;
    const bars = barsRef.current;
    // Un panel con menos histórico (p. ej. 5D frente a 1A) no debe saltar a su
    // primera vela cuando la fecha sincronizada es anterior a sus datos.
    if (bars.length === 0 || time < bars[0].raw) {
      clearExternalCrosshair();
      return;
    }
    const index = findSyncBarIndex(bars, time);
    if (index == null) {
      clearExternalCrosshair();
      return;
    }
    const visible = chart.timeScale().getVisibleLogicalRange();
    if (visible && (index < visible.from - 0.5 || index > visible.to + 0.5)) {
      clearExternalCrosshair();
      return;
    }
    const bar = barsRef.current[index];
    let crosshairPrice = bar.close;
    if (price != null && Number.isFinite(price)) {
      const y = series.priceToCoordinate(price);
      const height = containerRef.current?.clientHeight ?? 0;
      if (y != null && y >= 0 && y <= height) crosshairPrice = price;
    }
    lastExternalKeyRef.current = timeKey(bar.time);
    suppressNextClearRef.current = false;
    applyingExternalRef.current = true;
    try {
      chart.setCrosshairPosition(crosshairPrice, bar.time, series);
    } catch {
      lastExternalKeyRef.current = null;
    } finally {
      applyingExternalRef.current = false;
    }
  };

  const requestAllDrawingsUpdate = (): void => {
    primitiveRef.current?.requestUpdate();
    for (const item of subPrimitivesRef.current) {
      item.primitive.requestUpdate();
    }
  };

  const createDrawingsPrimitive = (
    opts?: { paneOwner?: string; paneIndex?: number; isSubPane?: boolean; formatPrice?: (price: number) => string },
  ): DrawingsPrimitive =>
    new DrawingsPrimitive({
      drawings: () => drawingsRef.current,
      draft: () => draftRef.current,
      formatPrice: opts?.formatPrice ?? ((price) => formatPriceRef.current(price)),
      bars: () => barsRef.current,
      paneOwner: opts?.paneOwner,
      paneIndex: opts?.paneIndex ?? 0,
      isSubPane: opts?.isSubPane ?? false,
    });

  const syncMainPaneTarget = (
    series: ISeriesApi<SeriesType>,
    primitive: DrawingsPrimitive,
  ): void => {
    const others = paneTargetsRef.current.filter((target) => target.isSubPane);
    paneTargetsRef.current = [
      {
        paneIndex: 0,
        ownerId: undefined,
        series,
        primitive,
        values: null,
        isSubPane: false,
      },
      ...others,
    ];
  };

  const syncMarkers = (): void => {
    const series = mainSeriesRef.current;
    if (!series) return;
    syncMarkerSlot(markersRef, series, strategyMarkersRef.current);
    syncMarkerSlot(eventsPluginRef, series, eventMarkersRef.current);
  };

  const refreshEventMarkers = (): void => {
    const dataNow = dataRef.current;
    const shown = displayRef.current.showEvents;
    eventMarkersRef.current = shown
      ? buildEventMarkers(
          dataNow.events,
          barsRef.current,
          intradayRef.current,
          themeRef.current,
        )
      : [];
    syncMarkers();
  };

  const rebuildPriceLines = (): void => {
    const series = mainSeriesRef.current;
    if (!series) return;
    for (const line of linesRef.current) {
      try {
        series.removePriceLine(line);
      } catch {
        // la serie pudo reiniciarse
      }
    }
    linesRef.current = [];
    const bars = barsRef.current;
    if (bars.length === 0) return;
    const dataNow = dataRef.current;
    const displayNow = displayRef.current;
    const theme = themeRef.current;
    const addLine = (
      price: number | null | undefined,
      color: string,
      style: LineStyle,
      title = "",
    ): void => {
      if (price == null || !Number.isFinite(price) || price <= 0) return;
      try {
        linesRef.current.push(
          series.createPriceLine({
            price,
            color,
            lineWidth: 1,
            lineStyle: style,
            axisLabelVisible: false,
            title,
          }),
        );
      } catch {
        // la serie pudo reiniciarse
      }
    };
    addLine(dataNow.previousClose, withAlpha(theme.muted, 0.58), LineStyle.Dashed);
    addLine(dataNow.dayHigh, withAlpha(theme.muted, 0.34), LineStyle.Dotted);
    addLine(dataNow.dayLow, withAlpha(theme.muted, 0.34), LineStyle.Dotted);
    addLine(dataNow.fiftyTwoWeekHigh, withAlpha(theme.dim, 0.7), LineStyle.Dashed);
    addLine(dataNow.fiftyTwoWeekLow, withAlpha(theme.dim, 0.7), LineStyle.Dashed);
    addLine(dataNow.fiftyDayAverage, withAlpha(theme.brand, 0.4), LineStyle.Dotted, "MA50");
    addLine(dataNow.twoHundredDayAverage, withAlpha(theme.brand, 0.32), LineStyle.Dotted, "MA200");
    addLine(dataNow.preMarketHigh, withAlpha(theme.warn, 0.45), LineStyle.Dotted);
    addLine(dataNow.preMarketLow, withAlpha(theme.warn, 0.45), LineStyle.Dotted);
    addLine(dataNow.postMarketHigh, withAlpha(theme.warn, 0.4), LineStyle.Dotted);
    addLine(dataNow.postMarketLow, withAlpha(theme.warn, 0.4), LineStyle.Dotted);
    if (displayNow.autoLevels) {
      for (const level of computeAutoLevels(bars)) {
        addLine(
          level.price,
          withAlpha(level.side === "support" ? theme.up : theme.down, 0.42),
          LineStyle.Dotted,
          level.label,
        );
      }
    }
  };

  const installMainSeries = (
    chart: IChartApi,
    chartType: ChartType,
    theme: ChartTheme,
    precision: number,
  ): ISeriesApi<SeriesType> => {
    const previous = mainSeriesRef.current;
    const previousPrimitive = primitiveRef.current;
    const next = addMainSeries(chart, chartType, theme, precision);
    if (previousPrimitive) {
      try {
        previous?.detachPrimitive(previousPrimitive);
      } catch {
        // la serie anterior pudo eliminarse
      }
    }
    mainSeriesRef.current = next;
    mainTypeRef.current = chartType;
    linesRef.current = [];
    // Los plugins de marcadores pertenecían a la serie anterior: se recrean al sincronizar.
    markersRef.current = null;
    eventsPluginRef.current = null;
    const primitive = createDrawingsPrimitive();
    next.attachPrimitive(primitive);
    primitiveRef.current = primitive;
    syncMainPaneTarget(next, primitive);
    if (previous && previous !== next) {
      try {
        chart.removeSeries(previous);
      } catch {
        // ya no existe
      }
    }
    return next;
  };

  const applyTheme = (): void => {
    const chart = chartRef.current;
    if (!chart) return;
    const theme = themeRef.current;
    const displayNow = displayRef.current;
    chart.applyOptions({
      layout: {
        textColor: theme.dim,
        panes: {
          separatorColor: theme.line,
          separatorHoverColor: theme.lineStrong,
        },
      },
      grid: {
        vertLines: {
          visible: displayNow.showGrid,
          color: withAlpha(theme.fg, 0.035),
        },
        horzLines: {
          visible: displayNow.showGrid,
          color: withAlpha(theme.fg, 0.045),
        },
      },
      rightPriceScale: { borderColor: theme.line },
      timeScale: { borderColor: theme.line },
      crosshair: {
        vertLine: {
          color: withAlpha(theme.fg, 0.18),
          labelBackgroundColor: theme.panel3,
        },
        horzLine: {
          color: withAlpha(theme.fg, 0.18),
          labelBackgroundColor: theme.panel3,
        },
      },
    });
    for (const pane of chart.panes()) {
      try {
        pane.priceScale("right").applyOptions({ borderColor: theme.line });
      } catch {
        // el panel pudo eliminarse
      }
    }
    const series = mainSeriesRef.current;
    if (series) {
      applyMainSeriesTheme(series, mainTypeRef.current, theme);
      if (mainTypeRef.current === "columns") {
        const logicalRange = chart.timeScale().getVisibleLogicalRange();
        setMainSeriesData(series, "columns", displayBarsRef.current, dataRef.current, theme);
        if (logicalRange) chart.timeScale().setVisibleLogicalRange(logicalRange);
      }
    }
    const volumeSeries = volumeRef.current;
    if (volumeSeries) {
      volumeSeries.setData(buildVolumeData(barsRef.current, theme));
    }
    rebuildPriceLines();
    refreshEventMarkers();
    primitiveRef.current?.requestUpdate();
  };

  React.useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const theme = readChartTheme();
    themeRef.current = theme;
    const initialDisplay = displayRef.current;
    formatConfigRef.current = resolveTimeFormatConfig(
      initialDisplay.timezone,
      dataRef.current.timezone ?? null,
      intradayRef.current,
    );
    const initialPrecision = precisionFor(dataRef.current);

    const chart = createChart(container, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: "transparent" },
        textColor: theme.dim,
        fontSize: 10,
        fontFamily:
          "'Inter Variable', Inter, system-ui, -apple-system, sans-serif",
        attributionLogo: false,
        panes: {
          separatorColor: theme.line,
          separatorHoverColor: theme.lineStrong,
          enableResize: true,
        },
      },
      grid: {
        vertLines: {
          visible: initialDisplay.showGrid,
          color: withAlpha(theme.fg, 0.035),
        },
        horzLines: {
          visible: initialDisplay.showGrid,
          color: withAlpha(theme.fg, 0.045),
        },
      },
      rightPriceScale: {
        borderColor: theme.line,
        entireTextOnly: true,
        minimumWidth: 70,
        mode: toLwScaleMode(initialDisplay.scaleMode),
        invertScale: initialDisplay.invertScale,
      },
      timeScale: {
        borderColor: theme.line,
        timeVisible: false,
        secondsVisible: false,
        rightOffset: 6,
        barSpacing: 6,
        minBarSpacing: 0.8,
        lockVisibleTimeRangeOnResize: true,
        tickMarkFormatter: (time: Time, tickMarkType: TickMarkType) =>
          formatTickMark(time, tickMarkType, formatConfigRef.current),
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: {
          color: withAlpha(theme.fg, 0.18),
          width: 1,
          style: LineStyle.Dashed,
          labelBackgroundColor: theme.panel3,
          labelVisible: true,
        },
        horzLine: {
          color: withAlpha(theme.fg, 0.18),
          width: 1,
          style: LineStyle.Dashed,
          labelBackgroundColor: theme.panel3,
          labelVisible: true,
        },
      },
      handleScroll: {
        mouseWheel: true,
        pressedMouseMove: true,
        horzTouchDrag: true,
        vertTouchDrag: false,
      },
      localization: {
        locale: "es-ES",
        priceFormatter: (price: number) => priceFormatterRef.current(price),
        timeFormatter: (time: Time) =>
          formatChartTime(time, formatConfigRef.current),
      },
    });

    const mainSeries = addMainSeries(
      chart,
      initialDisplay.chartType,
      theme,
      initialPrecision,
    );
    mainSeriesRef.current = mainSeries;
    mainTypeRef.current = initialDisplay.chartType;

    const volumeSeries = chart.addSeries(HistogramSeries, {
      priceFormat: { type: "volume" },
      priceScaleId: "volume",
      lastValueVisible: false,
      priceLineVisible: false,
      visible: initialDisplay.showVolume,
    });
    chart.priceScale("volume").applyOptions({
      scaleMargins: { top: 0.82, bottom: 0 },
      visible: false,
    });

    const primitive = createDrawingsPrimitive();
    mainSeries.attachPrimitive(primitive);
    primitiveRef.current = primitive;
    syncMainPaneTarget(mainSeries, primitive);

    const onUserPointer = (): void => {
      lastExternalKeyRef.current = null;
      suppressNextClearRef.current = false;
    };
    container.addEventListener("pointermove", onUserPointer, { passive: true });

    chart.subscribeCrosshairMove((param) => {
      const hasBar = Boolean(param.time && param.point);
      const key = hasBar && param.time ? timeKey(param.time) : null;
      const isExternalEcho =
        applyingExternalRef.current ||
        (key != null && key === lastExternalKeyRef.current) ||
        (key == null && suppressNextClearRef.current);
      if (key == null && suppressNextClearRef.current) {
        suppressNextClearRef.current = false;
      }
      if (key != null && !applyingExternalRef.current) {
        if (lastExternalKeyRef.current != null && key !== lastExternalKeyRef.current) {
          lastExternalKeyRef.current = null;
        }
      }
      if (!isExternalEcho) {
        const sync = onCrosshairSyncRef.current;
        if (sync) {
          if (key == null) {
            sync(null);
          } else {
            const syncIndex = barIndexRef.current.get(key);
            const syncBar = syncIndex != null ? barsRef.current[syncIndex] : undefined;
            if (syncBar) {
              const seriesNow = mainSeriesRef.current;
              const pointerPrice = seriesNow
                ? seriesNow.coordinateToPrice(param.point?.y ?? 0)
                : null;
              sync({
                time: syncBar.raw,
                price:
                  pointerPrice != null && Number.isFinite(pointerPrice)
                    ? pointerPrice
                    : syncBar.close,
              });
            } else {
              sync(null);
            }
          }
        }
      }
      const callback = onHoverRef.current;
      if (!callback) return;
      if (!param.time || !param.point) {
        callback(null);
        return;
      }
      const index = barIndexRef.current.get(timeKey(param.time));
      const bar = index != null ? barsRef.current[index] : undefined;
      if (!bar || index == null) {
        callback(null);
        return;
      }
      callback({
        bar: {
          time: bar.time,
          open: bar.open,
          high: bar.high,
          low: bar.low,
          close: bar.close,
          volume: bar.volume,
        },
        prevClose: index > 0 ? barsRef.current[index - 1].close : null,
        values: hoverValuesRef.current.map((entry) => ({
          title: entry.title,
          color: entry.color,
          value: entry.values[index] ?? null,
          format: entry.format,
          digits: entry.digits,
          owner: entry.owner,
          key: entry.key,
        })),
      });
    });

    chartRef.current = chart;
    volumeRef.current = volumeSeries;
    const paneObserver =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(() => {
            schedulePaneLayout();
            setChartSize((prev) =>
              prev.width === container.clientWidth && prev.height === container.clientHeight
                ? prev
                : { width: container.clientWidth, height: container.clientHeight },
            );
          });
    paneResizeObserverRef.current = paneObserver;
    paneObserver?.observe(container);

    const onLogicalRangeChange = (): void => {
      if (visibleRangeRafRef.current) return;
      visibleRangeRafRef.current = requestAnimationFrame(() => {
        visibleRangeRafRef.current = 0;
        emitVisibleRange();
      });
    };
    chart.timeScale().subscribeVisibleLogicalRangeChange(onLogicalRangeChange);

    const handle: PriceChartHandle = {
      screenshot: () => {
        const chartNow = chartRef.current;
        if (!chartNow) return null;
        try {
          return chartNow.takeScreenshot(false, false).toDataURL("image/png");
        } catch {
          return null;
        }
      },
      getVisibleBarRange: () => computeVisibleBarRange(),
      setExternalCrosshair: (time: number, price?: number | null) =>
        applyExternalCrosshair(time, price),
      clearExternalCrosshair: () => clearExternalCrosshair(),
      finishDraft: () => finishDraftRef.current?.(),
    };
    onChartHandleRef.current?.(handle);

    return () => {
      chart.timeScale().unsubscribeVisibleLogicalRangeChange(onLogicalRangeChange);
      container.removeEventListener("pointermove", onUserPointer);
      if (visibleRangeRafRef.current) {
        cancelAnimationFrame(visibleRangeRafRef.current);
        visibleRangeRafRef.current = 0;
      }
      if (clearSuppressRafRef.current) {
        cancelAnimationFrame(clearSuppressRafRef.current);
        clearSuppressRafRef.current = 0;
      }
      applyingExternalRef.current = false;
      lastExternalKeyRef.current = null;
      suppressNextClearRef.current = false;
      onChartHandleRef.current?.(null);
      chartRef.current = null;
      mainSeriesRef.current = null;
      mainTypeRef.current = "candles";
      volumeRef.current = null;
      linesRef.current = [];
      lastBarRef.current = null;
      previousVolumeRef.current = null;
      viewKeyRef.current = null;
      barsRef.current = [];
      displayBarsRef.current = [];
      factorsRef.current = new Map();
      lastFactorRef.current = 1;
      barIndexRef.current.clear();
      hoverValuesRef.current = [];
      indicatorSeriesRef.current = [];
      strategyMarkersRef.current = [];
      eventMarkersRef.current = [];
      markersRef.current = null;
      eventsPluginRef.current = null;
      primitiveRef.current = null;
      subPrimitivesRef.current = [];
      for (const item of divPrimitivesRef.current) {
        try {
          item.series.detachPrimitive(item.primitive);
        } catch {
          // la serie pudo eliminarse
        }
      }
      divPrimitivesRef.current = [];
      for (const item of divOscPrimitivesRef.current) {
        try {
          item.series.detachPrimitive(item.primitive);
        } catch {
          // la serie pudo eliminarse
        }
      }
      divOscPrimitivesRef.current = [];
      divHoverRef.current = null;
      paneTargetsRef.current = [];
      draftRef.current = null;
      lastRangeKeyRef.current = "";
      paneObserver?.disconnect();
      paneResizeObserverRef.current = null;
      if (paneLayoutRafRef.current) {
        cancelAnimationFrame(paneLayoutRafRef.current);
        paneLayoutRafRef.current = 0;
      }
      paneOwnersRef.current = {};
      onPaneLayoutRef.current?.([]);
      chart.remove();
    };
    // El tipo de serie y el tipo de tiempo se fijan al crear el gráfico:
    // cambiarlos (p. ej. 1m → 1d) lo reconstruye limpio y evita mezclar
    // timestamps numéricos con fechas de texto en la misma serie.
  }, [display.chartType, intraday]);

  // Tema: vuelve a leer los tokens CSS y re-aplica los colores sin recrear el gráfico.
  React.useEffect(() => {
    themeRef.current = readChartTheme();
    applyTheme();
  }, [appearanceKey]);

  // Datos + tipo de serie principal. Cambiar de tipo sustituye solo la serie principal.
  React.useEffect(() => {
    const chart = chartRef.current;
    const volumeSeries = volumeRef.current;
    if (!chart || !volumeSeries) return;
    const theme = themeRef.current;

    // Un refresco silencioso conserva el zoom y el desplazamiento; un cambio de vista vuelve a encajar.
    const sameView = viewKeyRef.current === viewKey;
    const previousRange = sameView ? chart.timeScale().getVisibleLogicalRange() : null;
    const previousScroll = sameView ? chart.timeScale().scrollPosition() : null;

    const precision = precisionFor(data);
    const bars = prepareBars(data.candles, intraday, data.openInterest);
    barsRef.current = bars;
    const barIndex = new Map<string, number>();
    bars.forEach((bar, index) => barIndex.set(timeKey(bar.time), index));
    barIndexRef.current = barIndex;

    const { bars: displayBars, factors } = buildDisplayBars(bars, data, display);
    displayBarsRef.current = displayBars;
    factorsRef.current = factors;
    let fallbackFactor = 1;
    for (const bar of bars) {
      const factor = factors.get(bar.raw);
      if (factor != null && Number.isFinite(factor) && factor > 0) fallbackFactor = factor;
    }
    lastFactorRef.current = fallbackFactor;

    let series = mainSeriesRef.current;
    if (!series || mainTypeRef.current !== display.chartType) {
      series = installMainSeries(chart, display.chartType, theme, precision);
    }
    series.applyOptions({
      priceFormat: {
        type: "price",
        precision,
        minMove: Math.pow(10, -precision),
      },
    });

    setMainSeriesData(series, display.chartType, displayBars, data, theme);
    volumeSeries.applyOptions({ visible: display.showVolume });
    volumeSeries.setData(buildVolumeData(bars, theme));

    if (bars.length > 0) {
      const last = bars[bars.length - 1];
      lastBarRef.current = {
        time: last.time as number | string,
        raw: last.raw,
        open: last.open,
        high: last.high,
        low: last.low,
        close: last.close,
        volume: last.volume,
      };
    } else {
      lastBarRef.current = null;
    }
    previousVolumeRef.current = null;

    rebuildPriceLines();
    refreshEventMarkers();

    chart.applyOptions({
      timeScale: {
        timeVisible: intraday,
        secondsVisible: false,
      },
    });

    if (displayBars.length > 0) {
      if (sameView && previousRange) {
        chart.timeScale().setVisibleLogicalRange(previousRange);
      } else if (sameView && previousScroll != null) {
        chart.timeScale().scrollToPosition(previousScroll, false);
      } else {
        chart.timeScale().fitContent();
      }
    }
    primitiveRef.current?.requestUpdate();
    viewKeyRef.current = viewKey;

    lastRangeKeyRef.current = "";
    emitVisibleRange();
    const raf = requestAnimationFrame(() => emitVisibleRange());
    return () => cancelAnimationFrame(raf);
  }, [data, intraday, interval, viewKey, display.chartType, display.totalReturn]);

  // Escala de precio: modo (normal/log/porcentaje/indexado) e invertida, sin recrear el gráfico.
  React.useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    chart.priceScale("right").applyOptions({
      mode: toLwScaleMode(display.scaleMode),
      invertScale: display.invertScale,
    });
  }, [display.scaleMode, display.invertScale, display.chartType]);

  // Visibilidad de volumen y rejilla.
  React.useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const theme = themeRef.current;
    chart.applyOptions({
      grid: {
        vertLines: {
          visible: display.showGrid,
          color: withAlpha(theme.fg, 0.035),
        },
        horzLines: {
          visible: display.showGrid,
          color: withAlpha(theme.fg, 0.045),
        },
      },
    });
    volumeRef.current?.applyOptions({ visible: display.showVolume });
  }, [display.showGrid, display.showVolume, display.chartType]);

  // Marcadores de eventos (dividendos, splits, resultados, noticias).
  React.useEffect(() => {
    refreshEventMarkers();
  }, [display.showEvents]);

  // Niveles automáticos de soporte/resistencia.
  React.useEffect(() => {
    rebuildPriceLines();
  }, [display.autoLevels]);

  // Zona horaria del eje y del crosshair.
  React.useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const config = resolveTimeFormatConfig(
      display.timezone,
      data.timezone ?? null,
      intraday,
    );
    formatConfigRef.current = config;
    chart.applyOptions({
      localization: {
        timeFormatter: (time: Time) =>
          formatChartTime(time, formatConfigRef.current),
      },
      timeScale: {
        timeVisible: intraday,
        secondsVisible: false,
        tickMarkFormatter: (time: Time, tickMarkType: TickMarkType) =>
          formatTickMark(time, tickMarkType, formatConfigRef.current),
      },
    });
  }, [display.timezone, data.timezone, intraday, display.chartType]);

  // Indicadores y scripts del visor: series superpuestas y paneles separados (RSI, MACD).
  React.useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    for (const item of subPrimitivesRef.current) {
      try {
        item.series.detachPrimitive(item.primitive);
      } catch {
        // la serie pudo eliminarse
      }
    }
    subPrimitivesRef.current = [];
    for (const item of divPrimitivesRef.current) {
      try {
        item.series.detachPrimitive(item.primitive);
      } catch {
        // la serie pudo eliminarse
      }
    }
    divPrimitivesRef.current = [];
    for (const item of divOscPrimitivesRef.current) {
      try {
        item.series.detachPrimitive(item.primitive);
      } catch {
        // la serie pudo eliminarse
      }
    }
    divOscPrimitivesRef.current = [];
    divHoverRef.current = null;
    paneTargetsRef.current = paneTargetsRef.current.filter((target) => !target.isSubPane);
    for (const series of indicatorSeriesRef.current) {
      try {
        chart.removeSeries(series);
      } catch {
        // la serie ya no existe (por ejemplo, al quitar el panel que la contenía)
      }
    }
    indicatorSeriesRef.current = [];
    paneOwnersRef.current = {};
    while (chart.panes().length > 1) {
      chart.removePane(chart.panes().length - 1);
    }
    hoverValuesRef.current = [];
    const theme = themeRef.current;
    strategyMarkersRef.current = [];
    syncMarkers();
    if (!activeIndicators && !activeScripts) {
      setDivLayers([]);
      setDivSelected(null);
      schedulePaneLayout();
      return;
    }

    const bars = barsRef.current;
    if (bars.length === 0) {
      setDivLayers([]);
      setDivSelected(null);
      schedulePaneLayout();
      return;
    }
    const lastClose = bars[bars.length - 1].close;
    const precision = Math.min(6, Math.max(2, priceDigits(data.symbol, lastClose)));
    const priceFormat = {
      type: "price" as const,
      precision,
      minMove: Math.pow(10, -precision),
    };
    const plainFormat = {
      type: "price" as const,
      precision: 2,
      minMove: 0.01,
    };
    const hoverEntries: Array<{
      title: string;
      color: string;
      values: SeriesValues;
      format: "price" | "plain";
      digits?: number;
      owner: string;
      key: string;
    }> = [];

    const nextDivLayers: Array<{
      result: DivergenceEngineResult;
      config: DivergenceConfig;
      indicatorId: string;
    }> = [];
    const indicatorMarkers: SeriesMarker<Time>[] = [];

    const addSeriesSpec = (spec: LineSpec, paneIndex: number, owner: string): IndicatorSeries | null => {
      // Marcas sobre las velas y fondo por vela que pide el propio spec (overlay LPWN).
      if (spec.markers) {
        for (const marker of spec.markers) {
          const bar = bars[marker.index];
          if (!bar) continue;
          indicatorMarkers.push({
            time: bar.time,
            position: marker.position,
            color: marker.color,
            shape: marker.shape,
            text: marker.text,
          });
        }
      }
      if (spec.divergences && bars[0] && mainSeriesRef.current) {
        // Adjuntar directamente a mainSeries para heredar la escala exacta (Log, %, Indexado 100, Invertida).
        const hostSeries = mainSeriesRef.current;
        const times = bars.map((bar) => bar.time);
        const highs = bars.map((bar) => bar.high);
        const lows = bars.map((bar) => bar.low);
        divSeriesBufRef.current = { times, highs, lows };
        const sel = divSelectedRef.current;
        const hov = divHoverRef.current;
        const primitive = new DivergencePrimitive({
          times,
          highs,
          lows,
          result: spec.divergences.result,
          config: spec.divergences.config,
          selectedId: sel && sel.indicatorId === owner ? sel.id : null,
          hoveredId: hov && hov.indicatorId === owner ? hov.id : null,
          isDark: isDarkBackground(theme.panel),
        });
        hostSeries.attachPrimitive(primitive);
        divPrimitivesRef.current.push({
          series: hostSeries,
          primitive,
          config: spec.divergences.config,
          indicatorId: owner,
        });
        nextDivLayers.push({
          result: spec.divergences.result,
          config: spec.divergences.config,
          indicatorId: owner,
        });
        return null;
      }
      if (spec.heatmap && bars[0]) {
        // Serie invisible en el panel que sostiene la primitiva del mapa de calor.
        const heatSeries = chart.addSeries(
          LineSeries,
          {
            lineVisible: false,
            priceLineVisible: false,
            lastValueVisible: false,
            crosshairMarkerVisible: false,
          },
          paneIndex,
        );
        // El eje de precio incluye la ventana del mapa (series constantes en sus bordes)
        // para que los niveles se vean siempre por encima y por debajo de las velas.
        const layer = spec.heatmap;
        const lowPrice = layer.rowLow;
        const highPrice = layer.rowLow + layer.rows * layer.rowHeight;
        heatSeries.setData(bars.map((bar) => ({ time: bar.time, value: lowPrice })));
        heatSeries.attachPrimitive(
          new HeatmapPrimitive({
            times: bars.map((bar) => bar.time),
            upColor: theme.up,
            downColor: theme.down,
            ...layer,
          }),
        );
        indicatorSeriesRef.current.push(heatSeries);
        const topSeries = chart.addSeries(
          LineSeries,
          {
            lineVisible: false,
            priceLineVisible: false,
            lastValueVisible: false,
            crosshairMarkerVisible: false,
          },
          paneIndex,
        );
        topSeries.setData(bars.map((bar) => ({ time: bar.time, value: highPrice })));
        indicatorSeriesRef.current.push(topSeries);
        return null;
      }
      if (spec.tints && spec.tints.length > 0 && bars[0]) {
        // Serie invisible en el panel: solo sostiene el primitive del fondo de color.
        const tintSeries = chart.addSeries(
          LineSeries,
          {
            lineVisible: false,
            priceLineVisible: false,
            lastValueVisible: false,
            crosshairMarkerVisible: false,
          },
          paneIndex,
        );
        tintSeries.setData([{ time: bars[0].time, value: bars[0].close }]);
        tintSeries.attachPrimitive(
          new BarTintPrimitive({ times: bars.map((bar) => bar.time), tints: spec.tints }),
        );
        indicatorSeriesRef.current.push(tintSeries);
      }
      // En paneles con valores menores que 1 (LPWN en décimas de precio) el eje
      // necesita más decimales; los osciladores clásicos siguen con 2.
      let maxAbs = 0;
      for (const value of spec.values) {
        if (value != null && Number.isFinite(value)) maxAbs = Math.max(maxAbs, Math.abs(value));
      }
      const plainSpec = maxAbs > 0 && maxAbs < 1
        ? { type: "price" as const, precision: 6, minMove: 0.000001 }
        : plainFormat;
      const format = paneIndex === 0 && spec.format === "price" ? priceFormat : plainSpec;
      if (spec.kind === "band" && spec.lower) {
        // Relleno entre dos series (fill() del Pine): serie invisible con primitive
        // que pinta el área entre `lower` y `values` por detrás de las líneas.
        const lowerValues = spec.lower;
        const bandSeries = chart.addSeries(
          LineSeries,
          {
            lineVisible: false,
            priceFormat: format,
            priceLineVisible: false,
            lastValueVisible: false,
            crosshairMarkerVisible: false,
          },
          paneIndex,
        );
        const points: LineData<Time>[] = [];
        spec.values.forEach((upper, index) => {
          const lower = lowerValues[index];
          if (
            upper == null || lower == null || !Number.isFinite(upper) || !Number.isFinite(lower) ||
            !bars[index]
          ) {
            return;
          }
          points.push({ time: bars[index].time, value: upper });
        });
        bandSeries.setData(points);
        bandSeries.attachPrimitive(
          new BandFillPrimitive({
            times: bars.map((bar) => bar.time),
            upper: spec.values,
            lower: lowerValues,
            color: spec.color,
            colors: spec.colors,
          }),
        );
        indicatorSeriesRef.current.push(bandSeries);
        return null;
      }
      let createdSeries: IndicatorSeries;
      if (spec.kind === "histogram") {
        const series = chart.addSeries(
          HistogramSeries,
          {
            priceFormat: format,
            priceLineVisible: false,
            lastValueVisible: false,
          },
          paneIndex,
        );
        const points: HistogramData[] = [];
        spec.values.forEach((value, index) => {
          if (value == null || !Number.isFinite(value) || !bars[index]) return;
          const volumeColor = withAlpha(
            bars[index].close >= bars[index].open ? theme.up : theme.down,
            0.38,
          );
          points.push({
            time: bars[index].time,
            value,
            color:
              spec.colors?.[index] ??
              (spec.key === "volume"
                ? volumeColor
                : value >= 0
                  ? withAlpha(theme.up, 0.55)
                  : withAlpha(theme.down, 0.55)),
          });
        });
        series.setData(points);
        const zeroLines =
          spec.priceLines ??
          (spec.title === "Histograma"
            ? [{ price: 0, color: withAlpha(theme.fg, 0.14) }]
            : []);
        for (const line of zeroLines) {
          series.createPriceLine({
            price: line.price,
            color: line.color,
            lineWidth: 1,
            lineStyle: LineStyle.Dashed,
            axisLabelVisible: false,
            title: "",
          });
        }
        indicatorSeriesRef.current.push(series);
        createdSeries = series;
      } else if (spec.kind === "area") {
        const lineWidth = Math.min(4, Math.max(1, spec.width ?? 1)) as 1 | 2 | 3 | 4;
        const fillTop = spec.fillTop ?? 0.22;
        const fillBottom = spec.fillBottom ?? 0.02;
        const series = chart.addSeries(
          AreaSeries,
          {
            lineColor: spec.color,
            topColor: withAlpha(spec.color, fillTop),
            bottomColor: withAlpha(spec.color, fillBottom),
            lineWidth,
            priceFormat: format,
            priceLineVisible: false,
            lastValueVisible: spec.showLast ?? false,
            crosshairMarkerVisible: false,
          },
          paneIndex,
        );
        const points: AreaData<Time>[] = [];
        spec.values.forEach((value, index) => {
          if (value == null || !Number.isFinite(value) || !bars[index]) return;
          const color = spec.colors?.[index] ?? spec.color;
          points.push({
            time: bars[index].time,
            value,
            lineColor: color,
            topColor: withAlpha(color, fillTop),
            bottomColor: withAlpha(color, fillBottom),
          });
        });
        series.setData(points);
        for (const line of spec.priceLines ?? []) {
          series.createPriceLine({
            price: line.price,
            color: line.color,
            lineWidth: 1,
            lineStyle: LineStyle.Dashed,
            axisLabelVisible: false,
            title: "",
          });
        }
        indicatorSeriesRef.current.push(series);
        createdSeries = series;
      } else {
        const dots = Boolean(spec.dots);
        const series = chart.addSeries(
          LineSeries,
          {
            color: spec.color,
            lineWidth: Math.min(4, Math.max(1, spec.width ?? 2)) as 1 | 2 | 3 | 4,
            lineVisible: !dots,
            pointMarkersVisible: dots,
            ...(dots ? { pointMarkersRadius: spec.dotRadius ?? 2.5 } : {}),
            lineStyle: spec.dashed ? LineStyle.Dashed : LineStyle.Solid,
            lineType: spec.step ? LineType.WithSteps : LineType.Simple,
            priceFormat: format,
            priceLineVisible: false,
            lastValueVisible: dots ? false : (spec.showLast ?? !spec.aux),
            crosshairMarkerVisible: false,
          },
          paneIndex,
        );
        const points: LineData<Time>[] = [];
        spec.values.forEach((value, index) => {
          if (value == null || !Number.isFinite(value) || !bars[index]) return;
          const pointColor = spec.colors?.[index];
          points.push(
            pointColor
              ? { time: bars[index].time, value, color: pointColor }
              : { time: bars[index].time, value },
          );
        });
        series.setData(points);
        for (const line of spec.priceLines ?? []) {
          series.createPriceLine({
            price: line.price,
            color: line.color,
            lineWidth: 1,
            lineStyle: LineStyle.Dashed,
            axisLabelVisible: false,
            title: "",
          });
        }
        indicatorSeriesRef.current.push(series);
        createdSeries = series;
      }
      if (spec.oscDivergences && createdSeries && bars[0]) {
        const oscTimes = bars.map((bar) => bar.time);
        const sel = divSelectedRef.current;
        const hov = divHoverRef.current;
        const oscPrimitive = new DivergenceOscPrimitive({
          times: oscTimes,
          oscId: spec.oscDivergences.oscId,
          result: spec.oscDivergences.result,
          config: spec.oscDivergences.config,
          selectedId: sel && sel.indicatorId === owner ? sel.id : null,
          hoveredId: hov && hov.indicatorId === owner ? hov.id : null,
          isDark: isDarkBackground(theme.panel),
        });
        createdSeries.attachPrimitive(oscPrimitive);
        divOscPrimitivesRef.current.push({
          series: createdSeries,
          primitive: oscPrimitive,
          indicatorId: owner,
        });
      }
      if (!spec.aux) {
        hoverEntries.push({
          title: spec.title,
          color: spec.color,
          values: spec.values,
          format: spec.format,
          digits: spec.digits,
          owner,
          key: spec.key,
        });
      }
      return createdSeries;
    };

    const registerSubPanePrimitive = (
      ownerId: string,
      paneIndex: number,
      series: ISeriesApi<SeriesType>,
      values: SeriesValues | null,
    ): void => {
      let maxAbs = 0;
      if (values) {
        for (const value of values) {
          if (value != null && Number.isFinite(value)) maxAbs = Math.max(maxAbs, Math.abs(value));
        }
      }
      const digits = maxAbs > 0 && maxAbs < 1 ? 6 : 2;
      const subPrimitive = createDrawingsPrimitive({
        paneOwner: ownerId,
        paneIndex,
        isSubPane: true,
        formatPrice: (price) => {
          if (!Number.isFinite(price)) return "—";
          return price.toFixed(Math.abs(price) >= 1 ? 2 : digits);
        },
      });
      series.attachPrimitive(subPrimitive);
      subPrimitivesRef.current.push({ series, primitive: subPrimitive });
      paneTargetsRef.current.push({
        paneIndex,
        ownerId,
        series,
        primitive: subPrimitive,
        values,
        isSubPane: true,
      });
    };

    let nextPane = 1;
    for (const config of activeIndicators ?? []) {
      if (!config.enabled) continue;
      const lines = computeIndicator(config, bars, intraday);
      const hasSubPane = lines.some((spec) => spec.pane === "pane");
      let paneIndex = 0;
      if (hasSubPane) {
        while (chart.panes().length <= nextPane) chart.addPane();
        paneIndex = nextPane;
        paneOwnersRef.current[paneIndex] = config.id;
        nextPane += 1;
      }
      let anchorSeries: IndicatorSeries | null = null;
      let anchorValues: SeriesValues | null = null;
      let fallbackSeries: IndicatorSeries | null = null;
      let fallbackValues: SeriesValues | null = null;
      for (const line of lines) {
        const created = addSeriesSpec(line, paneIndex, config.id);
        if (paneIndex > 0 && created) {
          const hasFinite = line.values.some((v) => v != null && Number.isFinite(v));
          if (!fallbackSeries) {
            fallbackSeries = created;
            fallbackValues = line.values;
          }
          if (!anchorSeries && !line.aux && hasFinite) {
            anchorSeries = created;
            anchorValues = line.values;
          }
        }
      }
      if (paneIndex > 0) {
        chart.panes()[paneIndex]?.setHeight(118);
        const chosenSeries = anchorSeries ?? fallbackSeries;
        if (chosenSeries) {
          registerSubPanePrimitive(
            config.id,
            paneIndex,
            chosenSeries,
            anchorValues ?? fallbackValues,
          );
        }
      }
    }

    for (const view of activeScriptResults ?? []) {
      const script = view.script;
      if (!script.enabled) continue;
      let scriptPane = -1;
      const scriptOwnerId = `script:${script.id}`;
      let anchorSeries: IndicatorSeries | null = null;
      let anchorValues: SeriesValues | null = null;
      view.plots.forEach((plot, plotIndex) => {
        if (!plot.visible) return;
        let paneIndex = 0;
        if (!plot.overlay) {
          if (scriptPane < 0) {
            while (chart.panes().length <= nextPane) chart.addPane();
            scriptPane = nextPane;
            paneOwnersRef.current[scriptPane] = scriptOwnerId;
            nextPane += 1;
          }
          paneIndex = scriptPane;
        }
        const created = addSeriesSpec(
          {
            key: `${script.id}-${plotIndex}`,
            title: plot.title,
            color: plot.color,
            values: plot.values,
            kind: plot.plotStyle === "histogram" ? "histogram" : "line",
            pane: paneIndex === 0 ? "main" : "pane",
            format: paneIndex === 0 ? "price" : "plain",
            width: plot.width,
          },
          paneIndex,
          script.id,
        );
        if (paneIndex > 0 && created && !anchorSeries) {
          anchorSeries = created;
          anchorValues = plot.values;
        }
      });
      if (scriptPane > 0 && anchorSeries) {
        registerSubPanePrimitive(scriptOwnerId, scriptPane, anchorSeries, anchorValues);
      }
    }

    // Marcadores de compra/venta de las estrategias sobre las velas. Los
    // llenados de una misma vela se agrupan en un único marcador porque el
    // plugin exige horas estrictamente crecientes.
    const perBar = new Map<number, { buy: boolean; text: string[] }>();
    for (const view of activeScriptResults ?? []) {
      if (!view.script.enabled || !view.strategy) continue;
      for (const fill of view.strategy.fills) {
        if (!bars[fill.index]) continue;
        const buy = fill.side === "buy";
        const current = perBar.get(fill.index);
        if (current) {
          current.text.push(buy ? "C" : "V");
          if (buy) current.buy = true;
        } else {
          perBar.set(fill.index, { buy, text: [buy ? "C" : "V"] });
        }
      }
    }
    // Un marcador por vela: la estrategia y el overlay LPWN se combinan si coinciden.
    const markersByTime = new Map<number, SeriesMarker<Time>>();
    const addMarker = (marker: SeriesMarker<Time>): void => {
      const key = Number(marker.time);
      const existing = markersByTime.get(key);
      if (!existing) {
        markersByTime.set(key, marker);
        return;
      }
      const primary =
        existing.position === "aboveBar" && marker.position === "belowBar" ? marker : existing;
      const secondary = primary === existing ? marker : existing;
      const text = [primary.text, secondary.text].filter(Boolean).join(" ");
      markersByTime.set(key, { ...primary, text });
    };
    for (const [index, entry] of perBar.entries()) {
      addMarker({
        time: bars[index].time,
        position: entry.buy ? "belowBar" : "aboveBar",
        color: entry.buy ? theme.up : theme.down,
        shape: entry.buy ? "arrowUp" : "arrowDown",
        text: entry.text.join("/"),
      });
    }
    for (const marker of indicatorMarkers) addMarker(marker);
    const markers: SeriesMarker<Time>[] = Array.from(markersByTime.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([, marker]) => marker);
    strategyMarkersRef.current = markers;
    syncMarkers();

    for (let index = 1; index < chart.panes().length; index += 1) {
      chart.panes()[index].setHeight(118);
      chart.panes()[index].priceScale("right").applyOptions({ borderColor: theme.line });
    }
    hoverValuesRef.current = hoverEntries;
    setDivLayers(nextDivLayers);
    const curSel = divSelectedRef.current;
    if (
      nextDivLayers.length === 0 ||
      (curSel &&
        !nextDivLayers.some(
          (l) =>
            l.indicatorId === curSel.indicatorId &&
            l.result.signals.some((s) => s.id === curSel.id),
        ))
    ) {
      setDivSelected(null);
    }
    schedulePaneLayout();
  }, [
    activeIndicators,
    activeScripts,
    activeScriptResults,
    data,
    interval,
    intraday,
    appearanceKey,
    display.chartType,
    display.totalReturn,
  ]);

  React.useEffect(() => {
    requestAllDrawingsUpdate();
  }, [workspace?.drawings]);

  // Herramientas de dibujo: convierten clics (o arrastres) en puntos anclados en el panel principal o inferior.
  React.useEffect(() => {
    const container = containerRef.current;
    const chart = chartRef.current;
    if (!container || !chart || !mainSeriesRef.current) return;
    chart.applyOptions({
      handleScroll: activeTool === "cursor",
      handleScale: activeTool === "cursor",
    });
    container.classList.toggle(
      "chart-tool-draw",
      activeTool !== "cursor" && activeTool !== "eraser",
    );
    container.classList.toggle("chart-tool-erase", activeTool === "eraser");
    draftRef.current = null;
    finishDraftRef.current = null;
    requestAllDrawingsUpdate();
    if (activeTool === "cursor") {
      let downPos: { x: number; y: number } | null = null;
      const getMainPaneHit = (clientX: number, clientY: number) => {
        const currentChart = chartRef.current;
        if (!currentChart || divPrimitivesRef.current.length === 0) return null;
        const paneEl = currentChart.panes()[0]?.getHTMLElement();
        const rect = (paneEl ?? container).getBoundingClientRect();
        const x = clientX - rect.left;
        const y = clientY - rect.top;
        // Restringir estrictamente al área del panel principal (ignorar subpaneles y eje derecho).
        if (x < 0 || x > rect.width || y < 0 || y > rect.height) {
          return { insidePane: false as const, hit: null };
        }
        for (let i = divPrimitivesRef.current.length - 1; i >= 0; i -= 1) {
          const entry = divPrimitivesRef.current[i];
          const hit = entry.primitive.hitTestDivergence(x, y);
          if (hit) {
            return {
              insidePane: true as const,
              hit: { ...hit, indicatorId: entry.indicatorId },
            };
          }
        }
        return { insidePane: true as const, hit: null };
      };
      const applyHover = (next: { id: string; indicatorId: string } | null) => {
        const prev = divHoverRef.current;
        if (prev?.id === next?.id && prev?.indicatorId === next?.indicatorId) return;
        divHoverRef.current = next;
        for (const entry of divPrimitivesRef.current) {
          entry.primitive.updateState({
            hoveredId: next && next.indicatorId === entry.indicatorId ? next.id : null,
          });
        }
        for (const entry of divOscPrimitivesRef.current) {
          entry.primitive.setState({
            hoveredId: next && next.indicatorId === entry.indicatorId ? next.id : null,
          });
        }
        container.style.cursor = next ? "pointer" : "";
      };
      const onDivMove = (event: PointerEvent) => {
        if (event.pointerType !== "mouse") return;
        const res = getMainPaneHit(event.clientX, event.clientY);
        applyHover(
          res?.hit ? { id: res.hit.signal.id, indicatorId: res.hit.indicatorId } : null,
        );
      };
      const onDivDown = (event: PointerEvent) => {
        if (event.button !== 0) return;
        downPos = { x: event.clientX, y: event.clientY };
      };
      const onDivUp = (event: PointerEvent) => {
        if (!downPos) return;
        const moved = Math.hypot(event.clientX - downPos.x, event.clientY - downPos.y);
        downPos = null;
        if (moved > 6) return;
        const res = getMainPaneHit(event.clientX, event.clientY);
        if (!res) return;
        if (res.hit) {
          const cRect = container.getBoundingClientRect();
          setDivSelected({
            id: res.hit.signal.id,
            indicatorId: res.hit.indicatorId,
            anchor: {
              x: event.clientX - cRect.left,
              y: event.clientY - cRect.top,
            },
          });
        } else if (res.insidePane && divSelectedRef.current) {
          setDivSelected(null);
        }
      };
      const onDivLeave = () => applyHover(null);
      container.addEventListener("pointermove", onDivMove);
      container.addEventListener("pointerdown", onDivDown);
      container.addEventListener("pointerup", onDivUp);
      container.addEventListener("pointerleave", onDivLeave);
      return () => {
        container.removeEventListener("pointermove", onDivMove);
        container.removeEventListener("pointerdown", onDivDown);
        container.removeEventListener("pointerup", onDivUp);
        container.removeEventListener("pointerleave", onDivLeave);
        applyHover(null);
        container.classList.remove("chart-tool-draw", "chart-tool-erase");
      };
    }

    type ResolvedHit = {
      point: DrawingPoint;
      index: number;
      x: number;
      y: number;
      localY: number;
      target: PaneDrawingTarget;
    };

    const targetForPaneOwner = (paneOwner: string | undefined): PaneDrawingTarget | null => {
      const targets = paneTargetsRef.current;
      return (
        targets.find((item) =>
          paneOwner ? item.ownerId === paneOwner : !item.isSubPane,
        ) ?? null
      );
    };

    const buildPointFromTarget = (
      target: PaneDrawingTarget,
      clientX: number,
      clientY: number,
      snap: boolean,
      clamp: boolean,
    ): ResolvedHit | null => {
      const panes = chart.panes();
      const paneEl = panes[target.paneIndex]?.getHTMLElement();
      const containerRect = container.getBoundingClientRect();
      if (!paneEl) return null;
      const paneRect = paneEl.getBoundingClientRect();
      const paneWidth = chart.timeScale().width();
      const paneHeight = paneRect.height;
      if (paneWidth <= 0 || paneHeight <= 0) return null;
      let x = clientX - containerRect.left;
      let localY = clientY - paneRect.top;
      if (clamp) {
        x = Math.max(0, Math.min(paneWidth, x));
        localY = Math.max(0, Math.min(paneHeight, localY));
      } else if (x < 0 || x > paneWidth || localY < 0 || localY > paneHeight) {
        return null;
      }
      const bars = barsRef.current;
      if (bars.length === 0) return null;
      const logical = chart.timeScale().coordinateToLogical(x);
      const price = target.series.coordinateToPrice(localY);
      if (logical == null || price == null || !Number.isFinite(price)) return null;
      const index = Math.max(0, Math.min(bars.length - 1, Math.round(logical)));
      const snapTarget =
        snap && !target.isSubPane && magnetRef.current
          ? snapPriceToBar(price, bars[index])
          : price;
      return {
        point: { time: bars[index].time, price: snapTarget },
        index,
        x,
        y: clientY - containerRect.top,
        localY,
        target,
      };
    };

    const toPanePoint = (
      clientX: number,
      clientY: number,
      snap = false,
      forcedPaneOwner?: string | null,
      clamp = false,
    ): ResolvedHit | null => {
      if (forcedPaneOwner !== undefined) {
        const target = targetForPaneOwner(forcedPaneOwner ?? undefined);
        return target ? buildPointFromTarget(target, clientX, clientY, snap, clamp) : null;
      }
      const containerRect = container.getBoundingClientRect();
      const x = clientX - containerRect.left;
      const paneWidth = chart.timeScale().width();
      if (x < 0 || x > paneWidth) return null;
      const panes = chart.panes();
      for (const target of paneTargetsRef.current) {
        const paneEl = panes[target.paneIndex]?.getHTMLElement();
        if (!paneEl) continue;
        const paneRect = paneEl.getBoundingClientRect();
        if (clientY >= paneRect.top && clientY <= paneRect.bottom) {
          return buildPointFromTarget(target, clientX, clientY, snap, false);
        }
      }
      return null;
    };

    const commitBatch = (list: Drawing[]) => {
      if (list.length === 0) return;
      if (list.length === 1) {
        onCreateRef.current(list[0]);
      } else if (onCreateBatchRef.current) {
        onCreateBatchRef.current(list);
      } else {
        for (const item of list) onCreateRef.current(item);
      }
      onDrawingCompleteRef.current?.();
    };

    const buildDivergenceDrawings = (
      target: PaneDrawingTarget,
      points: DrawingPoint[],
      color: string,
    ): Drawing[] => {
      const bars = barsRef.current;
      const idx1 = barIndexRef.current.get(timeKey(points[0].time as Time));
      const idx2 = barIndexRef.current.get(timeKey(points[1].time as Time));
      if (idx1 == null || idx2 == null || !bars[idx1] || !bars[idx2]) {
        return [
          {
            id: uid("drw"),
            kind: "divergence",
            points,
            color,
            text: "Divergencia",
            ...(target.ownerId ? { pane: target.ownerId } : {}),
          },
        ];
      }
      // Ordenar cronológicamente para clasificar igual aunque se trace de derecha a izquierda.
      const swap = idx1 > idx2;
      const iA = swap ? idx2 : idx1;
      const iB = swap ? idx1 : idx2;
      const pA = swap ? points[1] : points[0];
      const pB = swap ? points[0] : points[1];
      const orderedPoints: DrawingPoint[] = [pA, pB];
      const barA = bars[iA];
      const barB = bars[iB];

      if (target.isSubPane && target.ownerId) {
        // Usuario trazó en el panel indicador: emparejar automáticamente en el gráfico principal.
        let minOsc = Infinity;
        let maxOsc = -Infinity;
        if (target.values) {
          for (const val of target.values) {
            if (val != null && Number.isFinite(val)) {
              if (val < minOsc) minOsc = val;
              if (val > maxOsc) maxOsc = val;
            }
          }
        }
        const midOsc =
          Number.isFinite(minOsc) && Number.isFinite(maxOsc)
            ? (minOsc + maxOsc) / 2
            : (pA.price + pB.price) / 2;
        const lowSide = (pA.price + pB.price) / 2 <= midOsc;
        const priceA = lowSide ? barA.low : barA.high;
        const priceB = lowSide ? barB.low : barB.high;
        const cls = classifyDivergence({
          price1: priceA,
          price2: priceB,
          osc1: pA.price,
          osc2: pB.price,
          lowSide,
        });
        const pairId = uid("div");
        return [
          {
            id: uid("drw"),
            kind: "divergence",
            points: [
              { time: barA.time, price: priceA },
              { time: barB.time, price: priceB },
            ],
            color: cls.color,
            text: cls.label,
            pairId,
          },
          {
            id: uid("drw"),
            kind: "divergence",
            points: orderedPoints,
            color: cls.color,
            text: cls.label,
            pane: target.ownerId,
            pairId,
          },
        ];
      }

      // Usuario trazó en el gráfico principal: buscar primer panel indicador con datos en ambas velas.
      const subTarget = [...paneTargetsRef.current]
        .filter((item) => item.isSubPane && item.ownerId && item.values)
        .sort((a, b) => a.paneIndex - b.paneIndex)
        .find((item) => {
          const vA = item.values?.[iA];
          const vB = item.values?.[iB];
          return vA != null && Number.isFinite(vA) && vB != null && Number.isFinite(vB);
        });
      if (!subTarget || !subTarget.ownerId || !subTarget.values) {
        return [
          {
            id: uid("drw"),
            kind: "divergence",
            points: orderedPoints,
            color,
            text: "Divergencia",
          },
        ];
      }
      const oscA = subTarget.values[iA]!;
      const oscB = subTarget.values[iB]!;
      const distLow = Math.abs(pA.price - barA.low) + Math.abs(pB.price - barB.low);
      const distHigh = Math.abs(pA.price - barA.high) + Math.abs(pB.price - barB.high);
      const lowSide = distLow <= distHigh;
      const cls = classifyDivergence({
        price1: pA.price,
        price2: pB.price,
        osc1: oscA,
        osc2: oscB,
        lowSide,
      });
      const pairId = uid("div");
      return [
        {
          id: uid("drw"),
          kind: "divergence",
          points: orderedPoints,
          color: cls.color,
          text: cls.label,
          pairId,
        },
        {
          id: uid("drw"),
          kind: "divergence",
          points: [
            { time: barA.time, price: oscA },
            { time: barB.time, price: oscB },
          ],
          color: cls.color,
          text: cls.label,
          pane: subTarget.ownerId,
          pairId,
        },
      ];
    };

    const finishDraft = (
      kind: DrawingKind,
      points: DrawingPoint[],
      color: string,
      paneOwner?: string,
    ) => {
      if (kind === "divergence" && points.length >= 2) {
        const target = targetForPaneOwner(paneOwner);
        if (target) {
          commitBatch(buildDivergenceDrawings(target, points.slice(0, 2), color));
          return;
        }
      }
      const label = drawingLabelRef.current.trim();
      commitBatch([
        {
          id: uid("drw"),
          kind,
          points,
          color,
          ...(label && isAnnotationKind(kind) ? { text: label.slice(0, 120) } : {}),
          ...(paneOwner ? { pane: paneOwner } : {}),
        },
      ]);
    };

    const samePoint = (x: DrawingPoint, y: DrawingPoint) =>
      x.price === y.price &&
      (typeof x.time === "object" || typeof y.time === "object"
        ? JSON.stringify(x.time) === JSON.stringify(y.time)
        : x.time === y.time);

    const finishActiveDraft = () => {
      const draft = draftRef.current;
      if (!draft) return;
      // El doble toque/clic añade puntos repetidos: se descartan los duplicados del final.
      const points = [...draft.points];
      while (points.length > 1 && samePoint(points[points.length - 1], points[points.length - 2])) {
        points.pop();
      }
      if (points.length >= 2) finishDraft(draft.kind, points, draft.color, draft.pane);
      draftRef.current = null;
      requestAllDrawingsUpdate();
    };
    finishDraftRef.current = finishActiveDraft;

    let lastFree: { x: number; y: number } | null = null;
    let lastTap: { at: number; x: number; y: number } | null = null;
    let dragStart: { x: number; y: number; paneOwner: string | undefined } | null = null;

    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== 0) return;
      const hit = toPanePoint(event.clientX, event.clientY, activeTool !== "eraser");
      if (!hit) return;
      event.preventDefault();
      event.stopPropagation();
      if (activeTool === "eraser") {
        const id = hit.target.primitive.hitTestDrawing(hit.x, hit.localY);
        if (id) onEraseRef.current(id);
        return;
      }
      const hitPaneOwner = hit.target.ownerId;
      const count = drawingPointCount(activeTool);
      if (count === "free") {
        lastFree = { x: hit.x, y: hit.localY };
        draftRef.current = {
          kind: activeTool,
          color: nextDrawingColor(drawingsRef.current.length),
          points: [hit.point],
          cursor: hit.point,
          pane: hitPaneOwner,
        };
        requestAllDrawingsUpdate();
        return;
      }
      if (count === 1) {
        finishDraft(
          activeTool,
          [hit.point],
          nextDrawingColor(drawingsRef.current.length),
          hitPaneOwner,
        );
        return;
      }
      const existing = draftRef.current;
      // En táctil no hay dblclick fiable: un segundo toque rápido termina la polilínea.
      if (event.pointerType !== "mouse") {
        const now = performance.now();
        const isDoubleTap =
          lastTap != null &&
          now - lastTap.at < 350 &&
          Math.hypot(hit.x - lastTap.x, hit.localY - lastTap.y) < 24;
        lastTap = { at: now, x: hit.x, y: hit.localY };
        if (
          isDoubleTap &&
          count === "many" &&
          existing &&
          existing.kind === activeTool &&
          existing.pane === hitPaneOwner &&
          existing.points.length >= 2
        ) {
          finishActiveDraft();
          return;
        }
      }
      if (existing && existing.kind === activeTool) {
        // Ignorar clics en otro panel mientras un dibujo multipunto está en curso.
        if (existing.pane !== hitPaneOwner) return;
        existing.points.push(hit.point);
        existing.cursor = null;
        const limit = typeof count === "number" ? count : Infinity;
        if (existing.points.length >= limit) {
          finishDraft(activeTool, existing.points, existing.color, existing.pane);
          draftRef.current = null;
          dragStart = null;
        }
      } else {
        draftRef.current = {
          kind: activeTool,
          color: nextDrawingColor(drawingsRef.current.length),
          points: [hit.point],
          cursor: hit.point,
          pane: hitPaneOwner,
        };
        if (isDragOrClickLineKind(activeTool)) {
          dragStart = { x: hit.x, y: hit.localY, paneOwner: hitPaneOwner };
        }
      }
      requestAllDrawingsUpdate();
    };

    const onPointerMove = (event: PointerEvent) => {
      const draft = draftRef.current;
      if (!draft || draft.kind !== activeTool) return;
      const freehand = isFreehandKind(activeTool);
      const dragLine = isDragOrClickLineKind(activeTool);
      // Mantener las coordenadas dentro del panel donde comenzó el trazo.
      const hit = toPanePoint(
        event.clientX,
        event.clientY,
        freehand,
        draft.pane ?? null,
        freehand || (dragLine && dragStart != null),
      );
      if (!hit) return;
      if (freehand) {
        if (event.pointerType === "mouse" && event.buttons !== 1) return;
        if (lastFree && Math.hypot(hit.x - lastFree.x, hit.localY - lastFree.y) < 3) return;
        lastFree = { x: hit.x, y: hit.localY };
        if (draft.points.length < 400) draft.points.push(hit.point);
        requestAllDrawingsUpdate();
        return;
      }
      draft.cursor = hit.point;
      requestAllDrawingsUpdate();
    };

    const onPointerUp = (event: PointerEvent) => {
      const draft = draftRef.current;
      if (!draft || draft.kind !== activeTool) {
        dragStart = null;
        return;
      }
      if (isFreehandKind(activeTool)) {
        lastFree = null;
        if (draft.points.length >= 2) {
          finishDraft(activeTool, draft.points, draft.color, draft.pane);
        }
        draftRef.current = null;
        requestAllDrawingsUpdate();
        return;
      }
      if (isDragOrClickLineKind(activeTool) && dragStart) {
        const start = dragStart;
        dragStart = null;
        const hit = toPanePoint(
          event.clientX,
          event.clientY,
          true,
          start.paneOwner ?? null,
          true,
        );
        if (hit && Math.hypot(hit.x - start.x, hit.localY - start.y) >= 6) {
          finishDraft(activeTool, [draft.points[0], hit.point], draft.color, draft.pane);
          draftRef.current = null;
          requestAllDrawingsUpdate();
        }
      }
    };

    const onDoubleClick = (event: MouseEvent) => {
      const draft = draftRef.current;
      if (!draft || draft.kind !== activeTool) return;
      if (activeTool === "polyline") {
        event.preventDefault();
        event.stopPropagation();
        finishActiveDraft();
      }
    };

    container.addEventListener("pointerdown", onPointerDown, true);
    container.addEventListener("dblclick", onDoubleClick, true);
    window.addEventListener("pointermove", onPointerMove, true);
    window.addEventListener("pointerup", onPointerUp, true);
    return () => {
      container.removeEventListener("pointerdown", onPointerDown, true);
      container.removeEventListener("dblclick", onDoubleClick, true);
      window.removeEventListener("pointermove", onPointerMove, true);
      window.removeEventListener("pointerup", onPointerUp, true);
      container.classList.remove("chart-tool-draw", "chart-tool-erase");
      draftRef.current = null;
      finishDraftRef.current = null;
      requestAllDrawingsUpdate();
    };
  }, [activeTool, display.chartType, intraday]);

  // Cotización en vivo: mueve la última vela y abre una nueva al cambiar de periodo.
  React.useEffect(() => {
    const series = mainSeriesRef.current;
    const volumeSeries = volumeRef.current;
    if (!series || !volumeSeries || !live) return;

    let volumeDelta = 0;
    if (typeof live.volumeDelta === "number" && Number.isFinite(live.volumeDelta)) {
      volumeDelta = Math.max(0, live.volumeDelta);
    } else if (typeof live.volume === "number" && Number.isFinite(live.volume)) {
      const previous = previousVolumeRef.current;
      if (previous != null && live.volume > previous) {
        volumeDelta = live.volume - previous;
      }
      previousVolumeRef.current = live.volume;
    }

    const update = applyLiveTick(
      lastBarRef.current,
      { price: live.price, at: live.at, volumeDelta },
      interval,
    );
    if (!update || !update.changed) return;

    const bar = update.bar;
    const time = bar.time as Time;
    const bars = barsRef.current;
    const key = timeKey(time);
    const existingIndex = barIndexRef.current.get(key);
    const displayNow = displayRef.current;
    const chartType = mainTypeRef.current;
    const theme = themeRef.current;

    const previousBar = existingIndex != null ? bars[existingIndex] : null;
    const rawLive: ChartBar = {
      time,
      raw: bar.raw,
      open: bar.open,
      high: bar.high,
      low: bar.low,
      close: bar.close,
      volume: bar.volume,
      // Mantiene el open interest de la vela para que el heatmap no pierda su último punto.
      ...(previousBar?.openInterest != null ? { openInterest: previousBar.openInterest } : {}),
    };
    const factor = displayNow.totalReturn
      ? (factorsRef.current.get(bar.raw) ?? lastFactorRef.current)
      : 1;
    const scaled = scaleBar(rawLive, factor);
    let displayBar = scaled;
    const displayBars = displayBarsRef.current;
    if (chartType === "heikin_ashi") {
      const prev =
        existingIndex != null
          ? displayBars[existingIndex - 1]
          : displayBars[displayBars.length - 1];
      const haBars = prev
        ? computeHeikinAshi([prev, scaled])
        : computeHeikinAshi([scaled]);
      displayBar = haBars[haBars.length - 1];
    }

    try {
      switch (chartType) {
        case "candles":
        case "hollow":
        case "heikin_ashi":
        case "bars":
        case "hlc":
          series.update({
            time,
            open: displayBar.open,
            high: displayBar.high,
            low: displayBar.low,
            close: displayBar.close,
          });
          break;
        case "columns":
          series.update({
            time,
            value: displayBar.close,
            color:
              displayBar.close >= displayBar.open
                ? withAlpha(theme.up, 0.72)
                : withAlpha(theme.down, 0.72),
          });
          break;
        default:
          series.update({ time, value: displayBar.close });
          break;
      }
      volumeSeries.update({
        time,
        value: bar.volume,
        color: withAlpha(bar.close >= bar.open ? theme.up : theme.down, 0.3),
      });
    } catch {
      // Si la serie aún no admite este tiempo (p. ej. cambio de intervalo en curso), se reintenta al siguiente tick.
      return;
    }
    lastBarRef.current = bar;
    // Sin retorno total ni Heikin Ashi, displayBars comparte referencia con bars:
    // en ese caso displayBar ya es rawLive y no hay que escribir dos veces.
    const sharedBars = displayBars === bars;
    if (existingIndex != null) {
      bars[existingIndex] = rawLive;
      if (!sharedBars) displayBars[existingIndex] = displayBar;
    } else {
      bars.push(rawLive);
      barIndexRef.current.set(key, bars.length - 1);
      if (!sharedBars) displayBars.push(displayBar);
    }
    // Recalcular divergencias EN FORMACIÓN en tiempo real (limitado a ~3 Hz, sin realocar 3 arrays completos).
    if (divPrimitivesRef.current.length > 0 && bars.length >= 25) {
      const buf = divSeriesBufRef.current;
      if (existingIndex != null && existingIndex < buf.times.length) {
        buf.times[existingIndex] = rawLive.time;
        buf.highs[existingIndex] = rawLive.high;
        buf.lows[existingIndex] = rawLive.low;
      } else if (buf.times.length === bars.length - 1) {
        buf.times.push(rawLive.time);
        buf.highs.push(rawLive.high);
        buf.lows.push(rawLive.low);
      } else {
        buf.times = bars.map((b) => b.time);
        buf.highs = bars.map((b) => b.high);
        buf.lows = bars.map((b) => b.low);
      }
      const now = performance.now();
      if (now - divLastLiveRef.current >= 320) {
        divLastLiveRef.current = now;
        const nextLayers: Array<{
          result: DivergenceEngineResult;
          config: DivergenceConfig;
          indicatorId: string;
        }> = [];
        const sigParts: string[] = [];
        const freshByOwner = new Map<string, DivergenceEngineResult>();
        for (const entry of divPrimitivesRef.current) {
          const freshResult = buildDivergences(bars, entry.config);
          freshByOwner.set(entry.indicatorId, freshResult);
          entry.primitive.updateState({
            times: buf.times,
            highs: buf.highs,
            lows: buf.lows,
            result: freshResult,
          });
          nextLayers.push({
            result: freshResult,
            config: entry.config,
            indicatorId: entry.indicatorId,
          });
          sigParts.push(
            `${entry.indicatorId}:${freshResult.formingCount}:${freshResult.triggeredCount}:${freshResult.signals.map((s) => `${s.id}/${s.state}/${s.score}/${s.p2Index}`).join(",")}`,
          );
        }
        for (const entry of divOscPrimitivesRef.current) {
          const freshResult = freshByOwner.get(entry.indicatorId);
          if (freshResult) {
            entry.primitive.setState({
              times: buf.times,
              result: freshResult,
            });
          }
        }
        const sigKey = sigParts.join("|");
        if (sigKey !== divLiveSigRef.current) {
          divLiveSigRef.current = sigKey;
          setDivLayers(nextLayers);
        }
      }
    }
  }, [live, interval]);

  // Cerrar popup si cambia de activo / vista.
  React.useEffect(() => {
    setDivSelected(null);
  }, [viewKey]);

  // Sincronizar selección del popup con el resaltado y niveles de la primitiva propietaria.
  React.useEffect(() => {
    divSelectedRef.current = divSelected
      ? { id: divSelected.id, indicatorId: divSelected.indicatorId }
      : null;
    for (const entry of divPrimitivesRef.current) {
      entry.primitive.updateState({
        selectedId:
          divSelected && divSelected.indicatorId === entry.indicatorId ? divSelected.id : null,
      });
    }
    for (const entry of divOscPrimitivesRef.current) {
      entry.primitive.setState({
        selectedId:
          divSelected && divSelected.indicatorId === entry.indicatorId ? divSelected.id : null,
      });
    }
  }, [divSelected]);

  const divItems = React.useMemo(
    () =>
      divLayers.flatMap((layer) =>
        layer.result.signals.map((signal) => ({
          signal,
          config: layer.config,
          indicatorId: layer.indicatorId,
        })),
      ),
    [divLayers],
  );
  const divSelectedIndex = divSelected
    ? divItems.findIndex(
        (item) =>
          item.signal.id === divSelected.id && item.indicatorId === divSelected.indicatorId,
      )
    : -1;
  const divSelectedItem = divSelectedIndex >= 0 ? divItems[divSelectedIndex] : null;

  const divFormingCount = divLayers.reduce((acc, l) => acc + l.result.formingCount, 0);
  const divTriggeredCount = divLayers.reduce((acc, l) => acc + l.result.triggeredCount, 0);
  const divShowPill = divLayers.some((l) => l.config.showFormingPill);
  const divFeaturedItem = React.useMemo(() => {
    const forming = divItems
      .filter((it) => it.signal.state === "forming")
      .sort((a, b) => b.signal.score - a.signal.score)[0];
    if (forming) return forming;
    const triggered = divItems
      .filter((it) => it.signal.state === "triggered")
      .sort((a, b) => b.signal.p2Index - a.signal.p2Index)[0];
    if (triggered) return triggered;
    return divItems[divItems.length - 1] ?? null;
  }, [divItems]);

  // Centra suavemente el gráfico en una divergencia si está fuera del rango visible actual.
  const focusDivergenceSignal = React.useCallback((sig: DivergenceSignal) => {
    const chart = chartRef.current;
    if (!chart) return;
    const ts = chart.timeScale();
    const range = ts.getVisibleLogicalRange();
    if (!range) return;
    const pad = Math.max(4, Math.round((range.to - range.from) * 0.1));
    if (sig.p2Index >= range.from + pad && sig.p2Index <= range.to - pad) return;
    const span = Math.max(20, range.to - range.from);
    const center = (sig.p1Index + sig.p2Index) / 2;
    ts.setVisibleLogicalRange({
      from: center - span * 0.55,
      to: center + span * 0.45,
    });
  }, []);

  const divFormatPrice = (price: number): string => {
    if (workspace?.formatPrice) return workspace.formatPrice(price);
    const digits = priceDigits(data.symbol, price);
    return Number.isFinite(price) ? price.toFixed(Math.min(6, Math.max(2, digits))) : "—";
  };

  const empty = data.candles.length === 0;

  return (
    <div
      className="absolute inset-0"
      onDoubleClick={() => {
        if (activeTool === "cursor") onExpandRequest?.();
      }}
    >
      <div
        className={cn(
          "absolute inset-0 transition-opacity duration-200",
          loading ? "opacity-40" : "opacity-100",
        )}
      >
        <div ref={containerRef} className="absolute inset-0 touch-none select-none" />
      </div>

      {divShowPill && divItems.length > 0 && !loading ? (
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          onClick={() => {
            const target = divFeaturedItem ?? divItems[divItems.length - 1];
            if (!target) return;
            setDivSelected((prev) => {
              if (
                prev &&
                prev.id === target.signal.id &&
                prev.indicatorId === target.indicatorId
              ) {
                return null;
              }
              focusDivergenceSignal(target.signal);
              return { id: target.signal.id, indicatorId: target.indicatorId, anchor: null };
            });
          }}
          title="Abrir explicación detallada de divergencias (¿Por qué? / ¿Cómo?)"
          className={cn(
            "pointer-events-auto absolute bottom-9 right-[78px] z-20 inline-flex max-w-[235px] items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10.5px] font-medium shadow-[var(--shadow-panel)] backdrop-blur-md transition-colors max-lg:bottom-9 max-lg:right-2",
            divFormingCount > 0
              ? "border-warn/50 bg-panel/92 text-warn hover:border-warn"
              : divTriggeredCount > 0
                ? "border-up/45 bg-panel/92 text-up hover:border-up"
                : "border-line-strong bg-panel/88 text-fg hover:border-brand/60",
            divSelectedItem ? "ring-1 ring-brand/60" : "",
          )}
        >
          <span
            className={cn(
              "h-1.5 w-1.5 shrink-0 rounded-full",
              divFormingCount > 0
                ? "animate-pulse bg-warn"
                : divTriggeredCount > 0
                  ? "bg-up"
                  : "bg-brand",
            )}
          />
          <span className="truncate">
            {divFormingCount > 0 && divFeaturedItem
              ? `Formando: ${divFeaturedItem.signal.badge}`
              : divTriggeredCount > 0 && divFeaturedItem?.signal.state === "triggered"
                ? `Gatillo: ${divFeaturedItem.signal.badge}`
                : `Div. Pro · ${divItems.length}`}
          </span>
        </button>
      ) : null}

      {divSelectedItem ? (
        <DivergencePopup
          signal={divSelectedItem.signal}
          config={divSelectedItem.config}
          index={divSelectedIndex}
          total={divItems.length}
          anchor={divSelected?.anchor ?? null}
          containerSize={chartSize}
          formatPrice={divFormatPrice}
          onPrev={() => {
            const nextIdx = (divSelectedIndex - 1 + divItems.length) % divItems.length;
            const next = divItems[nextIdx];
            focusDivergenceSignal(next.signal);
            setDivSelected({
              id: next.signal.id,
              indicatorId: next.indicatorId,
              anchor: null,
            });
          }}
          onNext={() => {
            const nextIdx = (divSelectedIndex + 1) % divItems.length;
            const next = divItems[nextIdx];
            focusDivergenceSignal(next.signal);
            setDivSelected({
              id: next.signal.id,
              indicatorId: next.indicatorId,
              anchor: null,
            });
          }}
          onClose={() => setDivSelected(null)}
        />
      ) : null}

      {loading ? (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
          <div className="flex items-center gap-2 rounded-full border border-line bg-panel/90 px-3 py-1.5 text-[11px] text-muted shadow-[var(--shadow-panel)]">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-brand" />
            Cargando velas…
          </div>
        </div>
      ) : null}

      {empty && !loading ? (
        <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-panel/85 px-6 text-center">
          <CandlestickChart className="h-6 w-6 text-dim" />
          <p className="text-[12.5px] font-medium text-fg">
            Sin velas para este rango
          </p>
          <p className="max-w-[280px] text-[11px] leading-relaxed text-muted">
            El proveedor no devolvió datos para {data.symbol} en este periodo.
            Prueba con otro rango o intervalo.
          </p>
        </div>
      ) : null}
    </div>
  );
}
