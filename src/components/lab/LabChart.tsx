/**
 * Gráfico Sandbox del Laboratorio (lightweight-charts directo).
 *
 * Solo recibe las velas del dataset y el número de velas visibles (`cursor`):
 * las velas futuras nunca se envían a la serie. Al avanzar el cursor se usa
 * `series.update()`; al retroceder o saltar atrás se rehace `setData(prefijo)`.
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
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  type SeriesMarker,
  type Time,
  type UTCTimestamp,
} from "lightweight-charts";
import { ShieldAlert } from "lucide-react";
import type { LabAllowedSide, LabEvent } from "@/lib/lab/engine/types";
import type { LabBars } from "@/lib/lab/history";
import { formatLabPrice, formatLabTime, formatSideRule } from "@/lib/lab/replay";
import { Badge } from "@/components/ui/badge";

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
}

function pricePrecision(bars: LabBars): { precision: number; minMove: number } {
  const first = bars.c[0] ?? 1;
  if (first >= 1) return { precision: 2, minMove: 0.01 };
  if (first >= 0.01) return { precision: 4, minMove: 0.0001 };
  return { precision: 6, minMove: 0.000001 };
}

export function LabChart({ bars, visibleCount, isBars, events = [], side = "both" }: LabChartProps) {
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const chartRef = React.useRef<IChartApi | null>(null);
  const candleRef = React.useRef<ISeriesApi<"Candlestick"> | null>(null);
  const volumeRef = React.useRef<ISeriesApi<"Histogram"> | null>(null);
  const markersRef = React.useRef<ISeriesMarkersPluginApi<Time> | null>(null);
  const prevCountRef = React.useRef(0);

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
    if (prev === 0 || count < prev) {
      const candles: CandlestickData<UTCTimestamp>[] = [];
      const volumes: HistogramData<UTCTimestamp>[] = [];
      for (let i = 0; i < count; i += 1) {
        candles.push(candleAt(i));
        volumes.push(volumeAt(i));
      }
      series.setData(candles);
      volumeRef.current?.setData(volumes);
      try {
        // Ancho mínimo de ~94 velas: si el prefijo aún es corto (replay desde la vela 1),
        // el zoom no se cierra sobre las primeras velas y la ventana crece hasta 90 velas.
        const to = count + 4;
        const span = Math.max(94, to - Math.max(-2, count - 90));
        chart.timeScale().setVisibleLogicalRange({ from: to - span, to });
      } catch {
        // rango fuera de límites en datasets muy cortos
      }
    } else if (count > prev) {
      for (let i = prev; i < count; i += 1) {
        series.update(candleAt(i));
        volumeRef.current?.update(volumeAt(i));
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
          list.push({
            time: event.time as UTCTimestamp,
            position: "aboveBar",
            color: event.pnl >= 0 ? "#22C55E" : "#EF4444",
            shape: "arrowDown",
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
      <div className="pointer-events-none absolute right-3 top-3 z-10 rounded-full border border-line bg-black/35 px-2.5 py-0.5 text-[10.5px] text-muted backdrop-blur-sm">
        Datos hasta <span className="num text-fg/80">{formatLabTime(lastTime)}</span>
      </div>
      <div ref={containerRef} className="absolute inset-0" />
    </div>
  );
}
