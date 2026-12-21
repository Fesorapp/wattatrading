import type { CanvasRenderingTarget2D } from "fancy-canvas";
import type {
  IChartApi,
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesApi,
  ISeriesPrimitive,
  PrimitivePaneViewZOrder,
  SeriesAttachedParameter,
  SeriesType,
  Time,
} from "lightweight-charts";
import type { SeriesValues } from "@/lib/indicators";

export interface BandFillState {
  times: Time[];
  upper: SeriesValues;
  lower: SeriesValues;
  color: string;
  /** Colores por vela opcionales; si faltan se usa `color`. */
  colors?: Array<string | null>;
}

interface BandPoint {
  index: number;
  x: number;
  up: number;
  low: number;
}

/**
 * Relleno entre dos series del mismo panel (`fill()` del Pine): pinta el área
 * entre `upper` y `lower` en el lienzo del panel, por detrás de las líneas.
 */
export interface BarTintState {
  times: Time[];
  /** Color de fondo por vela (rgba ya con transparencia): emula `bgcolor()` del Pine. */
  tints: Array<{ index: number; color: string }>;
}

/** `bgcolor()` del Pine: pinte de color la columna completa de una vela, por detrás de todo. */
export class BarTintPrimitive implements ISeriesPrimitive<Time> {
  private chart: IChartApi | null = null;
  private readonly state: BarTintState;
  private readonly renderer: IPrimitivePaneRenderer;
  private readonly views: readonly IPrimitivePaneView[];

  constructor(state: BarTintState) {
    this.state = state;
    this.renderer = {
      draw: (target: CanvasRenderingTarget2D) => this.draw(target),
    };
    const view: IPrimitivePaneView = {
      zOrder: (): PrimitivePaneViewZOrder => "bottom",
      renderer: () => this.renderer,
    };
    this.views = [view];
  }

  attached(param: SeriesAttachedParameter<Time>): void {
    this.chart = param.chart as IChartApi;
  }

  detached(): void {
    this.chart = null;
  }

  updateAllViews(): void {
    // Las coordenadas se leen en cada dibujado.
  }

  paneViews(): readonly IPrimitivePaneView[] {
    return this.views;
  }

  private draw(target: CanvasRenderingTarget2D): void {
    const chart = this.chart;
    if (!chart) return;
    const timeScale = chart.timeScale();
    const { times, tints } = this.state;
    target.useMediaCoordinateSpace(({ context, mediaSize }) => {
      for (const tint of tints) {
        const time = times[tint.index];
        if (time == null) continue;
        const x = timeScale.timeToCoordinate(time);
        if (x == null) continue;
        const prev = tint.index > 0 ? timeScale.timeToCoordinate(times[tint.index - 1]) : null;
        const next =
          tint.index + 1 < times.length ? timeScale.timeToCoordinate(times[tint.index + 1]) : null;
        let width = 8;
        if (prev != null && next != null) width = (next - prev) / 2;
        else if (next != null) width = next - x;
        else if (prev != null) width = x - prev;
        context.fillStyle = tint.color;
        context.fillRect(x - width / 2, 0, Math.max(1, width), mediaSize.height);
      }
    });
  }
}

export class BandFillPrimitive implements ISeriesPrimitive<Time> {
  private chart: IChartApi | null = null;
  private series: ISeriesApi<SeriesType> | null = null;
  private readonly state: BandFillState;
  private readonly renderer: IPrimitivePaneRenderer;
  private readonly views: readonly IPrimitivePaneView[];

  constructor(state: BandFillState) {
    this.state = state;
    this.renderer = {
      draw: (target: CanvasRenderingTarget2D) => this.draw(target),
    };
    const view: IPrimitivePaneView = {
      zOrder: (): PrimitivePaneViewZOrder => "bottom",
      renderer: () => this.renderer,
    };
    this.views = [view];
  }

  attached(param: SeriesAttachedParameter<Time>): void {
    this.chart = param.chart as IChartApi;
    this.series = param.series;
  }

  detached(): void {
    this.chart = null;
    this.series = null;
  }

  updateAllViews(): void {
    // El renderer lee las coordenadas en cada dibujado.
  }

  paneViews(): readonly IPrimitivePaneView[] {
    return this.views;
  }

  private draw(target: CanvasRenderingTarget2D): void {
    const chart = this.chart;
    const series = this.series;
    if (!chart || !series) return;
    const timeScale = chart.timeScale();
    const { times, upper, lower, colors } = this.state;
    const count = Math.min(times.length, upper.length, lower.length);

    const runs: BandPoint[][] = [];
    let current: BandPoint[] = [];
    for (let i = 0; i < count; i += 1) {
      const u = upper[i];
      const l = lower[i];
      if (u == null || l == null || !Number.isFinite(u) || !Number.isFinite(l)) {
        if (current.length > 0) {
          runs.push(current);
          current = [];
        }
        continue;
      }
      const x = timeScale.timeToCoordinate(times[i]);
      const up = series.priceToCoordinate(u);
      const low = series.priceToCoordinate(l);
      if (x == null || up == null || low == null) {
        if (current.length > 0) {
          runs.push(current);
          current = [];
        }
        continue;
      }
      current.push({ index: i, x, up, low });
    }
    if (current.length > 0) runs.push(current);

    target.useMediaCoordinateSpace(({ context }) => {
      const fillPolygon = (points: BandPoint[], color: string) => {
        context.beginPath();
        context.moveTo(points[0].x - 0.5, points[0].up);
        for (let k = 1; k < points.length; k += 1) context.lineTo(points[k].x, points[k].up);
        context.lineTo(points[points.length - 1].x + 0.5, points[points.length - 1].up);
        context.lineTo(points[points.length - 1].x + 0.5, points[points.length - 1].low);
        for (let k = points.length - 2; k >= 0; k -= 1) context.lineTo(points[k].x, points[k].low);
        context.lineTo(points[0].x - 0.5, points[0].low);
        context.closePath();
        context.fillStyle = color;
        context.fill();
      };

      for (const run of runs) {
        if (run.length === 0) continue;
        if (!colors) {
          fillPolygon(run, this.state.color);
          continue;
        }
        // Color por vela: un polígono por tramo de color contiguo.
        let start = 0;
        while (start < run.length) {
          const color = colors[run[start].index] ?? null;
          let end = start;
          while (end + 1 < run.length && (colors[run[end + 1].index] ?? null) === color) end += 1;
          if (color != null) fillPolygon(run.slice(start, end + 1), color);
          start = end + 1;
        }
      }
    });
  }
}
