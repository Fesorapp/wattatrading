import * as React from "react";
import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  createChart,
  createSeriesMarkers,
  type CandlestickData,
  type HistogramData,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  type SeriesMarker,
  type Time,
} from "lightweight-charts";
import { CandlestickChart, Loader2 } from "lucide-react";
import { prepareBars, timeKey, timeLabel, type ChartBar } from "@/lib/chartTime";
import {
  drawingPointCount,
  isAnnotationKind,
  isFreehandKind,
  nextDrawingColor,
} from "@/lib/drawings";
import { DrawingsPrimitive, type DraftState } from "@/lib/drawingsPrimitive";
import { priceDigits } from "@/lib/format";
import { computeIndicator, type LineSpec, type SeriesValues } from "@/lib/indicators";
import type { ScriptView } from "@/lib/wrun/useScriptResults";
import { applyLiveTick, type LiveBar, type LiveTick } from "@/lib/live";
import { INTERVAL_SECONDS } from "@/lib/market";
import { uid } from "@/lib/trading";
import type {
  ChartResponse,
  Drawing,
  DrawingKind,
  DrawingPoint,
  IndicatorConfig,
  IntervalKey,
  ScriptConfig,
} from "@/lib/types";
import { cn } from "@/lib/utils";

const UP = "#22C55E";
const DOWN = "#EF4444";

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
  }>;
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
  onExpandRequest?: () => void;
}

type IndicatorSeries = ISeriesApi<"Line"> | ISeriesApi<"Histogram">;

export function PriceChart({
  data,
  interval,
  loading,
  live = null,
  viewKey = "",
  workspace = null,
  onExpandRequest,
}: PriceChartProps) {
  const containerRef = React.useRef<HTMLDivElement>(null);
  const chartRef = React.useRef<IChartApi | null>(null);
  const candleRef = React.useRef<ISeriesApi<"Candlestick"> | null>(null);
  const volumeRef = React.useRef<ISeriesApi<"Histogram"> | null>(null);
  const linesRef = React.useRef<IPriceLine[]>([]);
  const lastBarRef = React.useRef<LiveBar | null>(null);
  const previousVolumeRef = React.useRef<number | null>(null);
  const viewKeyRef = React.useRef<string | null>(null);
  const barsRef = React.useRef<ChartBar[]>([]);
  const barIndexRef = React.useRef<Map<string, number>>(new Map());
  const hoverValuesRef = React.useRef<
    Array<{
      title: string;
      color: string;
      values: SeriesValues;
      format: "price" | "plain";
      digits?: number;
    }>
  >([]);
  const indicatorSeriesRef = React.useRef<IndicatorSeries[]>([]);
  const markersRef = React.useRef<{
    chart: IChartApi;
    series: ISeriesApi<"Candlestick">;
    plugin: ISeriesMarkersPluginApi<Time>;
  } | null>(null);
  const primitiveRef = React.useRef<DrawingsPrimitive | null>(null);
  const draftRef = React.useRef<DraftState | null>(null);

  const drawingsRef = React.useRef<Drawing[]>([]);
  drawingsRef.current = workspace?.drawings ?? [];
  const onCreateRef = React.useRef<(drawing: Drawing) => void>(() => {});
  onCreateRef.current = workspace?.onCreateDrawing ?? (() => {});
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

  const intraday = INTERVAL_SECONDS[interval] < 86_400;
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

  const timeFormatterRef = React.useRef<(time: Time) => string>((time) =>
    timeLabel(time),
  );
  timeFormatterRef.current = (time) => timeLabel(time);

  React.useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const chart = createChart(container, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: "transparent" },
        textColor: "#5B6376",
        fontSize: 10,
        fontFamily:
          "'Inter Variable', Inter, system-ui, -apple-system, sans-serif",
        attributionLogo: false,
        panes: {
          separatorColor: "rgba(255,255,255,0.07)",
          separatorHoverColor: "rgba(255,255,255,0.12)",
          enableResize: true,
        },
      },
      grid: {
        vertLines: { color: "rgba(255,255,255,0.035)" },
        horzLines: { color: "rgba(255,255,255,0.045)" },
      },
      rightPriceScale: {
        borderColor: "rgba(255,255,255,0.07)",
        entireTextOnly: true,
        minimumWidth: 70,
      },
      timeScale: {
        borderColor: "rgba(255,255,255,0.07)",
        timeVisible: false,
        secondsVisible: false,
        rightOffset: 6,
        barSpacing: 6,
        minBarSpacing: 0.8,
        lockVisibleTimeRangeOnResize: true,
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: {
          color: "rgba(255,255,255,0.18)",
          width: 1,
          style: LineStyle.Dashed,
          labelBackgroundColor: "#1D212B",
          labelVisible: true,
        },
        horzLine: {
          color: "rgba(255,255,255,0.18)",
          width: 1,
          style: LineStyle.Dashed,
          labelBackgroundColor: "#1D212B",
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
        timeFormatter: (time: Time) => timeFormatterRef.current(time),
      },
    });

    const candleSeries = chart.addSeries(CandlestickSeries, {
      upColor: UP,
      downColor: DOWN,
      borderVisible: false,
      wickVisible: true,
      wickUpColor: UP,
      wickDownColor: DOWN,
      priceFormat: { type: "price", precision: 2, minMove: 0.01 },
      priceLineVisible: true,
      priceLineColor: "rgba(237,240,245,0.35)",
      priceLineWidth: 1,
      priceLineStyle: LineStyle.Dotted,
      lastValueVisible: true,
    });

    const volumeSeries = chart.addSeries(HistogramSeries, {
      priceFormat: { type: "volume" },
      priceScaleId: "volume",
      lastValueVisible: false,
      priceLineVisible: false,
    });
    chart.priceScale("volume").applyOptions({
      scaleMargins: { top: 0.82, bottom: 0 },
      visible: false,
    });

    const primitive = new DrawingsPrimitive({
      drawings: () => drawingsRef.current,
      draft: () => draftRef.current,
      formatPrice: (price) => formatPriceRef.current(price),
      bars: () => barsRef.current,
    });
    candleSeries.attachPrimitive(primitive);
    primitiveRef.current = primitive;

    chart.subscribeCrosshairMove((param) => {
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
        })),
      });
    });

    chartRef.current = chart;
    candleRef.current = candleSeries;
    volumeRef.current = volumeSeries;

    return () => {
      chartRef.current = null;
      candleRef.current = null;
      volumeRef.current = null;
      linesRef.current = [];
      lastBarRef.current = null;
      previousVolumeRef.current = null;
      viewKeyRef.current = null;
      barsRef.current = [];
      barIndexRef.current.clear();
      hoverValuesRef.current = [];
      indicatorSeriesRef.current = [];
      primitiveRef.current = null;
      draftRef.current = null;
      chart.remove();
    };
  }, []);

  React.useEffect(() => {
    const chart = chartRef.current;
    const candleSeries = candleRef.current;
    const volumeSeries = volumeRef.current;
    if (!chart || !candleSeries || !volumeSeries) return;

    // Un refresco silencioso conserva el zoom y el desplazamiento; un cambio de vista vuelve a encajar.
    const sameView = viewKeyRef.current === viewKey;
    const scrollPosition = sameView ? chart.timeScale().scrollPosition() : null;

    const lastClose =
      data.candles[data.candles.length - 1]?.close ??
      data.regularMarketPrice ??
      100;
    const precision = Math.min(
      6,
      Math.max(2, priceDigits(data.symbol, data.regularMarketPrice ?? lastClose)),
    );
    candleSeries.applyOptions({
      priceFormat: {
        type: "price",
        precision,
        minMove: Math.pow(10, -precision),
      },
    });

    const bars = prepareBars(data.candles, intraday);
    barsRef.current = bars;
    const barIndex = new Map<string, number>();
    bars.forEach((bar, index) => barIndex.set(timeKey(bar.time), index));
    barIndexRef.current = barIndex;

    const candleData: CandlestickData[] = bars.map((bar) => ({
      time: bar.time,
      open: bar.open,
      high: bar.high,
      low: bar.low,
      close: bar.close,
    }));
    const volumeData: HistogramData[] = [];
    for (const bar of bars) {
      if (bar.volume > 0) {
        volumeData.push({
          time: bar.time,
          value: bar.volume,
          color:
            bar.close >= bar.open
              ? "rgba(34,197,94,0.30)"
              : "rgba(239,68,68,0.30)",
        });
      }
    }

    for (const line of linesRef.current) {
      try {
        candleSeries.removePriceLine(line);
      } catch {
        // la serie pudo reiniciarse
      }
    }
    linesRef.current = [];

    candleSeries.setData(candleData);
    volumeSeries.setData(volumeData);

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

    if (
      data.previousClose != null &&
      Number.isFinite(data.previousClose) &&
      candleData.length > 0
    ) {
      linesRef.current.push(
        candleSeries.createPriceLine({
          price: data.previousClose,
          color: "rgba(138,147,168,0.5)",
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: false,
          title: "",
        }),
      );
    }

    chart.applyOptions({
      timeScale: {
        timeVisible: intraday,
        secondsVisible: false,
      },
    });

    if (candleData.length > 0) {
      if (sameView && scrollPosition != null) {
        chart.timeScale().scrollToPosition(scrollPosition, false);
      } else {
        chart.timeScale().fitContent();
      }
    }
    primitiveRef.current?.requestUpdate();
    viewKeyRef.current = viewKey;
  }, [data, intraday, interval, viewKey]);

  // Indicadores y scripts del visor: series superpuestas y paneles separados (RSI, MACD).
  React.useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    for (const series of indicatorSeriesRef.current) {
      try {
        chart.removeSeries(series);
      } catch {
        // la serie ya no existe (por ejemplo, al quitar el panel que la contenía)
      }
    }
    indicatorSeriesRef.current = [];
    while (chart.panes().length > 1) {
      chart.removePane(chart.panes().length - 1);
    }
    hoverValuesRef.current = [];
    if (!activeIndicators && !activeScripts) return;

    const bars = barsRef.current;
    if (bars.length === 0) return;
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
    }> = [];

    const addSeriesSpec = (spec: LineSpec, paneIndex: number): void => {
      const format = paneIndex === 0 && spec.format === "price" ? priceFormat : plainFormat;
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
          const volumeColor =
            bars[index].close >= bars[index].open
              ? "rgba(34,197,94,0.38)"
              : "rgba(239,68,68,0.38)";
          points.push({
            time: bars[index].time,
            value,
            color:
              spec.key === "volume"
                ? volumeColor
                : value >= 0
                  ? "rgba(34,197,94,0.55)"
                  : "rgba(239,68,68,0.55)",
          });
        });
        series.setData(points);
        const zeroLines = spec.priceLines ?? (spec.title === "Histograma" ? [{ price: 0, color: "rgba(255,255,255,0.14)" }] : []);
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
      } else {
        const series = chart.addSeries(
          LineSeries,
          {
            color: spec.color,
            lineWidth: Math.min(4, Math.max(1, spec.width ?? 2)) as 1 | 2 | 3 | 4,
            priceFormat: format,
            priceLineVisible: false,
            lastValueVisible: true,
            crosshairMarkerVisible: false,
          },
          paneIndex,
        );
        const points: Array<{ time: Time; value: number }> = [];
        spec.values.forEach((value, index) => {
          if (value == null || !Number.isFinite(value) || !bars[index]) return;
          points.push({ time: bars[index].time, value });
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
      }
      hoverEntries.push({
        title: spec.title,
        color: spec.color,
        values: spec.values,
        format: spec.format,
        digits: spec.digits,
      });
    };

    let nextPane = 1;
    for (const config of activeIndicators ?? []) {
      if (!config.enabled) continue;
      const lines = computeIndicator(config, bars, intraday);
      let paneIndex = 0;
      if (lines[0]?.pane === "pane") {
        while (chart.panes().length <= nextPane) chart.addPane();
        paneIndex = nextPane;
        nextPane += 1;
      }
      for (const line of lines) addSeriesSpec(line, paneIndex);
      if (paneIndex > 0) chart.panes()[paneIndex]?.setHeight(118);
    }

    for (const view of activeScriptResults ?? []) {
      const script = view.script;
      if (!script.enabled) continue;
      let scriptPane = -1;
      view.plots.forEach((plot, plotIndex) => {
        if (!plot.visible) return;
        let paneIndex = 0;
        if (!plot.overlay) {
          if (scriptPane < 0) {
            while (chart.panes().length <= nextPane) chart.addPane();
            scriptPane = nextPane;
            nextPane += 1;
          }
          paneIndex = scriptPane;
        }
        addSeriesSpec(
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
        );
      });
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
    const markers: SeriesMarker<Time>[] = Array.from(perBar.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([index, entry]) => ({
        time: bars[index].time,
        position: entry.buy ? "belowBar" : "aboveBar",
        color: entry.buy ? UP : DOWN,
        shape: entry.buy ? "arrowUp" : "arrowDown",
        text: entry.text.join("/"),
      }));
    const candle = candleRef.current;
    if (candle) {
      if (markers.length === 0) {
        if (markersRef.current) markersRef.current.plugin.setMarkers([]);
      } else {
        const existing = markersRef.current;
        if (existing && existing.chart === chart && existing.series === candle) {
          existing.plugin.setMarkers(markers);
        } else {
          markersRef.current = {
            chart,
            series: candle,
            plugin: createSeriesMarkers(candle, markers),
          };
        }
      }
    }

    for (let index = 1; index < chart.panes().length; index += 1) {
      chart.panes()[index].setHeight(118);
    }
    hoverValuesRef.current = hoverEntries;
  }, [activeIndicators, activeScripts, activeScriptResults, data, interval, intraday]);

  React.useEffect(() => {
    primitiveRef.current?.requestUpdate();
  }, [workspace?.drawings]);

  // Herramientas de dibujo: convierten clics en puntos anclados a tiempo y precio.
  React.useEffect(() => {
    const container = containerRef.current;
    const chart = chartRef.current;
    const series = candleRef.current;
    if (!container || !chart || !series) return;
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
    primitiveRef.current?.requestUpdate();
    if (activeTool === "cursor") {
      return () => {
        container.classList.remove("chart-tool-draw", "chart-tool-erase");
      };
    }

    const toPanePoint = (
      clientX: number,
      clientY: number,
    ): { point: DrawingPoint; x: number; y: number } | null => {
      const rect = container.getBoundingClientRect();
      const x = clientX - rect.left;
      const y = clientY - rect.top;
      const paneWidth = chart.timeScale().width();
      const paneHeight = chart.paneSize(0).height;
      if (x < 0 || y < 0 || x > paneWidth || y > paneHeight) return null;
      const bars = barsRef.current;
      if (bars.length === 0) return null;
      const logical = chart.timeScale().coordinateToLogical(x);
      const price = series.coordinateToPrice(y);
      if (logical == null || price == null || !Number.isFinite(price)) return null;
      const index = Math.max(0, Math.min(bars.length - 1, Math.round(logical)));
      return { point: { time: bars[index].time, price }, x, y };
    };

    const finishDraft = (
      kind: DrawingKind,
      points: DrawingPoint[],
      color: string,
    ) => {
      const label = drawingLabelRef.current.trim();
      onCreateRef.current({
        id: uid("drw"),
        kind,
        points,
        color,
        ...(label && isAnnotationKind(kind) ? { text: label.slice(0, 120) } : {}),
      });
    };

    const samePoint = (x: DrawingPoint, y: DrawingPoint) =>
      x.price === y.price &&
      (typeof x.time === "object" || typeof y.time === "object"
        ? JSON.stringify(x.time) === JSON.stringify(y.time)
        : x.time === y.time);

    let lastFree: { x: number; y: number } | null = null;

    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== 0) return;
      const hit = toPanePoint(event.clientX, event.clientY);
      if (!hit) return;
      event.preventDefault();
      event.stopPropagation();
      if (activeTool === "eraser") {
        const id = primitiveRef.current?.hitTestDrawing(hit.x, hit.y);
        if (id) onEraseRef.current(id);
        return;
      }
      const count = drawingPointCount(activeTool);
      if (count === "free") {
        lastFree = { x: hit.x, y: hit.y };
        draftRef.current = {
          kind: activeTool,
          color: nextDrawingColor(drawingsRef.current.length),
          points: [hit.point],
          cursor: hit.point,
        };
        primitiveRef.current?.requestUpdate();
        return;
      }
      if (count === 1) {
        finishDraft(activeTool, [hit.point], nextDrawingColor(drawingsRef.current.length));
        return;
      }
      const existing = draftRef.current;
      if (existing && existing.kind === activeTool) {
        existing.points.push(hit.point);
        existing.cursor = null;
        const limit = typeof count === "number" ? count : Infinity;
        if (existing.points.length >= limit) {
          finishDraft(activeTool, existing.points, existing.color);
          draftRef.current = null;
        }
      } else {
        draftRef.current = {
          kind: activeTool,
          color: nextDrawingColor(drawingsRef.current.length),
          points: [hit.point],
          cursor: hit.point,
        };
      }
      primitiveRef.current?.requestUpdate();
    };

    const onPointerMove = (event: PointerEvent) => {
      const draft = draftRef.current;
      if (!draft || draft.kind !== activeTool) return;
      const hit = toPanePoint(event.clientX, event.clientY);
      if (!hit) return;
      if (isFreehandKind(activeTool)) {
        if (event.buttons !== 1) return;
        if (lastFree && Math.hypot(hit.x - lastFree.x, hit.y - lastFree.y) < 3) return;
        lastFree = { x: hit.x, y: hit.y };
        if (draft.points.length < 400) draft.points.push(hit.point);
        primitiveRef.current?.requestUpdate();
        return;
      }
      draft.cursor = hit.point;
      primitiveRef.current?.requestUpdate();
    };

    const onPointerUp = () => {
      const draft = draftRef.current;
      if (!draft || draft.kind !== activeTool || !isFreehandKind(activeTool)) return;
      lastFree = null;
      if (draft.points.length >= 2) finishDraft(activeTool, draft.points, draft.color);
      draftRef.current = null;
      primitiveRef.current?.requestUpdate();
    };

    const onDoubleClick = (event: MouseEvent) => {
      const draft = draftRef.current;
      if (!draft || draft.kind !== activeTool) return;
      if (activeTool === "polyline") {
        event.preventDefault();
        event.stopPropagation();
        // El doble clic añade puntos repetidos: se descartan los duplicados del final.
        const points = [...draft.points];
        while (points.length > 1 && samePoint(points[points.length - 1], points[points.length - 2])) {
          points.pop();
        }
        if (points.length >= 2) finishDraft(activeTool, points, draft.color);
        draftRef.current = null;
        primitiveRef.current?.requestUpdate();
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
      primitiveRef.current?.requestUpdate();
    };
  }, [activeTool]);

  // Cotización en vivo: mueve la última vela y abre una nueva al cambiar de periodo.
  React.useEffect(() => {
    const candleSeries = candleRef.current;
    const volumeSeries = volumeRef.current;
    if (!candleSeries || !volumeSeries || !live) return;

    let volumeDelta = 0;
    if (typeof live.volume === "number" && Number.isFinite(live.volume)) {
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
    try {
      candleSeries.update({
        time,
        open: bar.open,
        high: bar.high,
        low: bar.low,
        close: bar.close,
      });
      volumeSeries.update({
        time,
        value: bar.volume,
        color:
          bar.close >= bar.open
            ? "rgba(34,197,94,0.30)"
            : "rgba(239,68,68,0.30)",
      });
    } catch {
      // Si la serie aún no admite este tiempo (p. ej. cambio de intervalo en curso), se reintenta al siguiente tick.
      return;
    }
    lastBarRef.current = bar;
    const bars = barsRef.current;
    const key = timeKey(time);
    const existingIndex = barIndexRef.current.get(key);
    const liveBar: ChartBar = {
      time,
      raw: bar.raw,
      open: bar.open,
      high: bar.high,
      low: bar.low,
      close: bar.close,
      volume: bar.volume,
    };
    if (existingIndex != null) {
      bars[existingIndex] = liveBar;
    } else {
      bars.push(liveBar);
      barIndexRef.current.set(key, bars.length - 1);
    }
  }, [live, interval]);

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
        <div ref={containerRef} className="absolute inset-0" />
      </div>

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
