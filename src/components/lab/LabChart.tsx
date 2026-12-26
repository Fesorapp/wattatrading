/**
 * Gráfico Sandbox del Laboratorio (lightweight-charts directo).
 *
 * Solo recibe las velas del dataset y el número de velas visibles (`cursor`):
 * las velas futuras nunca se envían a la serie. En pasos pequeños hacia
 * delante se usa `series.update()`; al retroceder o saltar más de 60 velas se
 * rehace `setData(prefijo)` para evitar bloqueos del hilo principal.
 */
import * as React from "react";
import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineStyle,
  createChart,
  createSeriesMarkers,
  createTextWatermark,
  type CandlestickData,
  type HistogramData,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  type SeriesMarker,
  type Time,
  type UTCTimestamp,
} from "lightweight-charts";
import { LocateFixed, ShieldAlert } from "lucide-react";
import type { LabAllowedSide, LabEvent, LabTrade } from "@/lib/lab/engine/types";
import type { LabBars } from "@/lib/lab/history";
import { formatLabPrice, formatLabTime, formatSideRule } from "@/lib/lab/replay";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

const MAX_INCREMENTAL_UPDATES = 60;

export interface LabChartProps {
  bars: LabBars;
  /** Número de velas visibles (cursor): solo se dibuja `bars[0..visibleCount)`. */
  visibleCount: number;
  /** Total de velas jugables del tramo en muestra. */
  isBars: number;
  /** Eventos del run (para marcar entradas y salidas ya visibles). */
  events?: LabEvent[];
  /** Lado configurado en la ejecución del experimento. */
  side?: LabAllowedSide;
  /** Operación abierta en la vela actual (para dibujar líneas de entrada y stop). */
  openTrade?: Pick<LabTrade, "entryPrice" | "stopPrice" | "side"> | null;
}

function pricePrecision(bars: LabBars): { precision: number; minMove: number } {
  const first = Math.abs(bars.c[0] ?? 1);
  if (first >= 100) return { precision: 2, minMove: 0.01 };
  if (first >= 1) return { precision: 4, minMove: 0.0001 };
  return { precision: 6, minMove: 0.000001 };
}

function focusCursorRange(chart: IChartApi, count: number, preserveSpan: boolean) {
  try {
    const timeScale = chart.timeScale();
    const current = preserveSpan ? timeScale.getVisibleLogicalRange() : null;
    const to = count + 4;
    if (current && Number.isFinite(current.from) && Number.isFinite(current.to)) {
      const span = Math.max(20, current.to - current.from);
      timeScale.setVisibleLogicalRange({ from: to - span, to });
      return;
    }
    const span = Math.max(94, to - Math.max(-2, count - 90));
    timeScale.setVisibleLogicalRange({ from: to - span, to });
  } catch {
    // rango fuera de límites en datasets muy cortos
  }
}

export function LabChart({
  bars,
  visibleCount,
  isBars,
  events = [],
  side = "both",
  openTrade = null,
}: LabChartProps) {
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const chartRef = React.useRef<IChartApi | null>(null);
  const candleRef = React.useRef<ISeriesApi<"Candlestick"> | null>(null);
  const volumeRef = React.useRef<ISeriesApi<"Histogram"> | null>(null);
  const markersRef = React.useRef<ISeriesMarkersPluginApi<Time> | null>(null);
  const entryLineRef = React.useRef<IPriceLine | null>(null);
  const stopLineRef = React.useRef<IPriceLine | null>(null);
  const prevCountRef = React.useRef(0);

  const [followCursor, setFollowCursor] = React.useState(true);
  const followRef = React.useRef(true);
  React.useEffect(() => {
    followRef.current = followCursor;
  }, [followCursor]);

  const visible = Math.min(
    Math.max(1, bars.t.length),
    Math.max(1, Math.min(isBars, Math.round(visibleCount))),
  );
  const lastTime = bars.t[visible - 1];

  // Crear el gráfico una sola vez por dataset; se destruye al desmontar.
  React.useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const format = pricePrecision(bars);
    const chart = createChart(container, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: "transparent" },
        textColor: "#8a93a8",
        fontSize: 10,
        fontFamily: "'Inter Variable', Inter, system-ui, -apple-system, sans-serif",
        attributionLogo: false,
      },
      grid: {
        vertLines: { color: "rgba(237, 240, 245, 0.035)" },
        horzLines: { color: "rgba(237, 240, 245, 0.045)" },
      },
      rightPriceScale: {
        borderColor: "rgba(255, 255, 255, 0.07)",
        entireTextOnly: true,
        minimumWidth: 76,
      },
      timeScale: {
        borderColor: "rgba(255, 255, 255, 0.07)",
        timeVisible: true,
        secondsVisible: false,
        rightOffset: 6,
        barSpacing: 6,
        minBarSpacing: 0.5,
        lockVisibleTimeRangeOnResize: true,
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: {
          color: "rgba(237, 240, 245, 0.2)",
          width: 1,
          style: LineStyle.Dashed,
          labelBackgroundColor: "#1d212b",
        },
        horzLine: {
          color: "rgba(237, 240, 245, 0.2)",
          width: 1,
          style: LineStyle.Dashed,
          labelBackgroundColor: "#1d212b",
        },
      },
      localization: {
        locale: "es-ES",
        priceFormatter: (price: number) => formatLabPrice(price),
      },
    });

    // Marca de agua nativa de v5 (si la API de paneles no está disponible, se ignora).
    let watermark: { detach: () => void } | null = null;
    try {
      const pane = chart.panes()[0];
      if (pane) {
        watermark = createTextWatermark(pane, {
          horzAlign: "center",
          vertAlign: "center",
          lines: [
            {
              text: "LABORATORIO · DEMO",
              color: "rgba(237, 240, 245, 0.07)",
              fontSize: 40,
              fontFamily: "'Inter Variable', Inter, system-ui, sans-serif",
              fontStyle: "normal",
            },
          ],
        });
      }
    } catch {
      watermark = null;
    }

    const candleSeries = chart.addSeries(CandlestickSeries, {
      upColor: "#22C55E",
      downColor: "#EF4444",
      borderVisible: false,
      wickUpColor: "#22C55E",
      wickDownColor: "#EF4444",
      priceLineVisible: false,
      lastValueVisible: true,
      priceFormat: {
        type: "price",
        precision: format.precision,
        minMove: format.minMove,
      },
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

    let markers: ISeriesMarkersPluginApi<Time> | null = null;
    try {
      markers = createSeriesMarkers(candleSeries, []);
    } catch {
      markers = null;
    }

    chartRef.current = chart;
    candleRef.current = candleSeries;
    volumeRef.current = volumeSeries;
    markersRef.current = markers;
    prevCountRef.current = 0;

    return () => {
      try {
        watermark?.detach();
      } catch {
        // la marca de agua pudo quedar adjunta al panel eliminado
      }
      try {
        chart.remove();
      } catch {
        // el contenedor pudo desmontarse antes
      }
      markersRef.current = null;
      entryLineRef.current = null;
      stopLineRef.current = null;
      candleRef.current = null;
      volumeRef.current = null;
      chartRef.current = null;
      prevCountRef.current = 0;
    };
  }, [bars]);

  // Datos visibles: prefijo [0..visible). Nunca se envían velas futuras.
  React.useEffect(() => {
    const series = candleRef.current;
    const chart = chartRef.current;
    if (!series || !chart) return;

    const candleAt = (index: number): CandlestickData<UTCTimestamp> => ({
      time: bars.t[index] as UTCTimestamp,
      open: bars.o[index],
      high: bars.h[index],
      low: bars.l[index],
      close: bars.c[index],
    });
    const volumeAt = (index: number): HistogramData<UTCTimestamp> => ({
      time: bars.t[index] as UTCTimestamp,
      value: bars.v[index],
      color: bars.c[index] >= bars.o[index] ? "rgba(34, 197, 94, 0.26)" : "rgba(239, 68, 68, 0.26)",
    });

    const prev = prevCountRef.current;
    const count = Math.min(visible, bars.t.length);
    if (prev === 0 || count < prev || count - prev > MAX_INCREMENTAL_UPDATES) {
      const candles: CandlestickData<UTCTimestamp>[] = new Array(count);
      const volumes: HistogramData<UTCTimestamp>[] = new Array(count);
      for (let i = 0; i < count; i += 1) {
        candles[i] = candleAt(i);
        volumes[i] = volumeAt(i);
      }
      series.setData(candles);
      volumeRef.current?.setData(volumes);
      if (prev === 0 || followRef.current) {
        focusCursorRange(chart, count, prev > 0);
      }
    } else if (count > prev) {
      for (let i = prev; i < count; i += 1) {
        series.update(candleAt(i));
        volumeRef.current?.update(volumeAt(i));
      }
      if (followRef.current) {
        try {
          const range = chart.timeScale().getVisibleLogicalRange();
          const lastIdx = count - 1;
          if (!range || lastIdx > range.to - 2 || lastIdx < range.from) {
            focusCursorRange(chart, count, true);
          }
        } catch {
          // rango fuera de límites
        }
      }
    }
    prevCountRef.current = count;

    const markers = markersRef.current;
    if (markers) {
      const list: SeriesMarker<Time>[] = [];
      for (const event of events) {
        if (event.bar >= count) continue;
        if (event.kind === "entry") {
          const short = event.side === "short";
          list.push({
            time: event.time as UTCTimestamp,
            position: short ? "aboveBar" : "belowBar",
            color: short ? "#EF4444" : "#22C55E",
            shape: short ? "arrowDown" : "arrowUp",
            text: short ? "Venta" : "Compra",
          });
        } else if (event.kind === "exit") {
          const short = event.side === "short";
          list.push({
            time: event.time as UTCTimestamp,
            position: short ? "belowBar" : "aboveBar",
            color: event.pnl >= 0 ? "#22C55E" : "#EF4444",
            shape: short ? "arrowUp" : "arrowDown",
            text: event.reason === "end" ? "Fin" : "Salida",
          });
        }
      }
      list.sort((a, b) => Number(a.time) - Number(b.time));
      try {
        markers.setMarkers(list);
      } catch {
        // marcadores con tiempos fuera de la serie visible
      }
    }
  }, [bars, visible, events]);

  // Líneas de precio horizontales para la posición abierta (Entrada y Stop).
  const openEntry = openTrade?.entryPrice ?? null;
  const openStop = openTrade?.stopPrice ?? null;
  const openSide = openTrade?.side ?? null;

  React.useEffect(() => {
    const series = candleRef.current;
    if (!series) return;

    const clearLines = () => {
      if (entryLineRef.current) {
        try {
          series.removePriceLine(entryLineRef.current);
        } catch {
          // la serie pudo haberse desmontado
        }
        entryLineRef.current = null;
      }
      if (stopLineRef.current) {
        try {
          series.removePriceLine(stopLineRef.current);
        } catch {
          // la serie pudo haberse desmontado
        }
        stopLineRef.current = null;
      }
    };

    clearLines();

    if (openEntry !== null && Number.isFinite(openEntry)) {
      try {
        entryLineRef.current = series.createPriceLine({
          price: openEntry,
          color: "#22D3EE",
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: true,
          title: openSide === "short" ? "Entrada (corto)" : "Entrada (largo)",
        });
      } catch {
        entryLineRef.current = null;
      }
    }
    if (openStop !== null && Number.isFinite(openStop)) {
      try {
        stopLineRef.current = series.createPriceLine({
          price: openStop,
          color: "#F59E0B",
          lineWidth: 1,
          lineStyle: LineStyle.Dotted,
          axisLabelVisible: true,
          title: "Stop",
        });
      } catch {
        stopLineRef.current = null;
      }
    }

    return clearLines;
  }, [bars, openEntry, openStop, openSide]);

  const handleToggleFollow = React.useCallback(() => {
    setFollowCursor((prev) => {
      const next = !prev;
      followRef.current = next;
      if (next && chartRef.current) {
        focusCursorRange(chartRef.current, Math.min(visible, bars.t.length), true);
      }
      return next;
    });
  }, [visible, bars.t.length]);

  return (
    <div className="relative min-h-[260px] w-full flex-1 overflow-hidden rounded-[12px] border border-line bg-[#0E1016]">
      <div className="pointer-events-none absolute left-3 top-3 z-10 flex flex-wrap items-center gap-2">
        <Badge
          variant="warn"
          className="border-[#F59E0B]/35 bg-[#F59E0B]/10 text-[10px] uppercase tracking-[0.12em] text-[#FBBF24]"
        >
          <ShieldAlert className="h-3 w-3" />
          DEMO · SIMULACIÓN
        </Badge>
        <span className="rounded-full border border-line bg-black/35 px-2 py-0.5 text-[10px] text-muted backdrop-blur-sm">
          Sin dinero real · {formatSideRule(side).toLowerCase()}
        </span>
      </div>
      <div className="pointer-events-none absolute right-3 top-3 z-10 flex flex-wrap items-center justify-end gap-1.5">
        <button
          type="button"
          aria-pressed={followCursor}
          onClick={handleToggleFollow}
          title={
            followCursor
              ? "Siguiendo la vela actual automáticamente (pulsa para navegar libremente)"
              : "Centrar y seguir la vela actual"
          }
          className={cn(
            "pointer-events-auto inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium backdrop-blur-sm transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/25",
            followCursor
              ? "border-[#22D3EE]/40 bg-[#22D3EE]/15 text-[#8BE9FD]"
              : "border-line bg-black/45 text-muted hover:border-line-strong hover:text-fg",
          )}
        >
          <LocateFixed className="h-3 w-3" />
          Seguir vela
        </button>
        <div className="rounded-full border border-line bg-black/35 px-2.5 py-0.5 text-[10.5px] text-muted backdrop-blur-sm">
          Datos hasta <span className="num text-fg/80">{formatLabTime(lastTime)}</span>
        </div>
      </div>
      <div ref={containerRef} className="absolute inset-0" />
    </div>
  );
}
