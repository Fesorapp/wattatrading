import type { CanvasRenderingTarget2D } from "fancy-canvas";
import type {
  IChartApi,
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesApi,
  ISeriesPrimitive,
  PrimitivePaneViewZOrder,
  SeriesAttachedParameter,
  Time,
} from "lightweight-charts";
import { FIB_LEVELS, TWO_POINT_KINDS, fibLevelPrice } from "@/lib/drawings";
import type { Drawing, DrawingPoint } from "@/lib/types";

export interface DraftState {
  kind: Drawing["kind"];
  color: string;
  points: DrawingPoint[];
  cursor: DrawingPoint | null;
}

export interface DrawingPrimitiveState {
  drawings: () => Drawing[];
  draft: () => DraftState | null;
  formatPrice: (price: number) => string;
}

export function draftDrawing(draft: DraftState | null): Drawing | null {
  if (!draft) return null;
  const points = [...draft.points];
  if (TWO_POINT_KINDS.has(draft.kind)) {
    if (points.length === 1 && draft.cursor) points.push(draft.cursor);
    if (points.length < 2) return null;
  } else if (points.length < 1) {
    return null;
  }
  return { id: "draft", kind: draft.kind, points, color: draft.color };
}

interface XY {
  x: number;
  y: number;
}

function hexToRgba(color: string, alpha: number): string {
  const match = /^#([0-9a-f]{6})$/i.exec(color);
  if (!match) return color;
  const value = Number.parseInt(match[1], 16);
  return `rgba(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255}, ${alpha})`;
}

function segmentDistance(px: number, py: number, a: XY, b: XY): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSq = dx * dx + dy * dy;
  if (lengthSq === 0) return Math.hypot(px - a.x, py - a.y);
  const t = Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / lengthSq));
  return Math.hypot(px - (a.x + t * dx), py - (a.y + t * dy));
}

function fibLevelLabel(level: number): string {
  return String(level);
}

export class DrawingsPrimitive implements ISeriesPrimitive<Time> {
  private chart: IChartApi | null = null;
  private series: ISeriesApi<"Candlestick"> | null = null;
  private requestUpdateFn: (() => void) | null = null;
  private readonly state: DrawingPrimitiveState;
  private readonly renderer: IPrimitivePaneRenderer;
  private readonly views: readonly IPrimitivePaneView[];

  constructor(state: DrawingPrimitiveState) {
    this.state = state;
    this.renderer = {
      draw: (target: CanvasRenderingTarget2D) => this.draw(target),
    };
    const view: IPrimitivePaneView = {
      zOrder: (): PrimitivePaneViewZOrder => "top",
      renderer: () => this.renderer,
    };
    this.views = [view];
  }

  attached(param: SeriesAttachedParameter<Time>): void {
    this.chart = param.chart as IChartApi;
    this.series = param.series as unknown as ISeriesApi<"Candlestick">;
    this.requestUpdateFn = param.requestUpdate;
  }

  detached(): void {
    this.chart = null;
    this.series = null;
    this.requestUpdateFn = null;
  }

  updateAllViews(): void {
    // El renderer lee las conversiones en cada dibujado, así que no hay caché que invalidar.
  }

  paneViews(): readonly IPrimitivePaneView[] {
    return this.views;
  }

  requestUpdate(): void {
    this.requestUpdateFn?.();
  }

  /** Devuelve el id del dibujo más cercano al punto (en píxeles del panel) o null. */
  hitTestDrawing(x: number, y: number, tolerance = 10): string | null {
    const chart = this.chart;
    const series = this.series;
    if (!chart || !series) return null;
    let bestId: string | null = null;
    let bestDistance = tolerance;
    for (const drawing of this.state.drawings()) {
      const distance = this.distanceToDrawing(chart, series, drawing, x, y);
      if (distance != null && distance <= bestDistance) {
        bestDistance = distance;
        bestId = drawing.id;
      }
    }
    return bestId;
  }

  private pointXY(
    chart: IChartApi,
    series: ISeriesApi<"Candlestick">,
    point: DrawingPoint,
  ): XY | null {
    const x = chart.timeScale().timeToCoordinate(point.time as Time);
    const y = series.priceToCoordinate(point.price);
    if (x == null || y == null || !Number.isFinite(x) || !Number.isFinite(y)) return null;
    return { x, y };
  }

  private distanceToDrawing(
    chart: IChartApi,
    series: ISeriesApi<"Candlestick">,
    drawing: Drawing,
    px: number,
    py: number,
  ): number | null {
    const [first, second] = drawing.points;
    if (!first) return null;
    switch (drawing.kind) {
      case "horizontal": {
        const y = series.priceToCoordinate(first.price);
        return y == null ? null : Math.abs(py - y);
      }
      case "vertical": {
        const x = chart.timeScale().timeToCoordinate(first.time as Time);
        return x == null ? null : Math.abs(px - x);
      }
      case "trend": {
        if (!second) return null;
        const a = this.pointXY(chart, series, first);
        const b = this.pointXY(chart, series, second);
        if (!a || !b) return null;
        return segmentDistance(px, py, a, b);
      }
      case "rect": {
        if (!second) return null;
        const a = this.pointXY(chart, series, first);
        const b = this.pointXY(chart, series, second);
        if (!a || !b) return null;
        const left = Math.min(a.x, b.x);
        const right = Math.max(a.x, b.x);
        const top = Math.min(a.y, b.y);
        const bottom = Math.max(a.y, b.y);
        if (px >= left && px <= right && py >= top && py <= bottom) return 0;
        const edges: Array<[XY, XY]> = [
          [{ x: left, y: top }, { x: right, y: top }],
          [{ x: right, y: top }, { x: right, y: bottom }],
          [{ x: right, y: bottom }, { x: left, y: bottom }],
          [{ x: left, y: bottom }, { x: left, y: top }],
        ];
        return Math.min(...edges.map(([a2, b2]) => segmentDistance(px, py, a2, b2)));
      }
      case "fib": {
        if (!second) return null;
        let best = Infinity;
        for (const level of FIB_LEVELS) {
          const price = fibLevelPrice(first.price, second.price, level);
          const y = series.priceToCoordinate(price);
          if (y == null) continue;
          best = Math.min(best, Math.abs(py - y));
        }
        return Number.isFinite(best) ? best : null;
      }
    }
  }

  private draw(target: CanvasRenderingTarget2D): void {
    const chart = this.chart;
    const series = this.series;
    if (!chart || !series) return;
    const draft = draftDrawing(this.state.draft());
    const stored = this.state.drawings();
    if (stored.length === 0 && !draft) return;
    target.useMediaCoordinateSpace(({ context, mediaSize }) => {
      context.save();
      context.lineJoin = "round";
      context.lineCap = "round";
      context.textBaseline = "alphabetic";
      context.textAlign = "left";
      const timeWidth = chart.timeScale().width();
      const width = timeWidth > 0 ? Math.min(mediaSize.width, timeWidth) : mediaSize.width;
      const height = mediaSize.height;
      for (const drawing of stored) {
        this.drawOne(context, chart, series, drawing, width, height, false);
      }
      if (draft) {
        this.drawOne(context, chart, series, draft, width, height, true);
      }
      context.restore();
    });
  }

  private drawLabel(
    context: CanvasRenderingContext2D,
    text: string,
    anchorX: number,
    baselineY: number,
    color: string,
    align: "left" | "right",
    maxWidth: number,
  ): void {
    context.font =
      "500 10px 'Geist Mono Variable', ui-monospace, SFMono-Regular, Menlo, monospace";
    const textWidth = context.measureText(text).width;
    const padding = 4;
    let left = align === "right" ? anchorX - textWidth - padding : anchorX;
    if (left + textWidth + padding * 2 > maxWidth) {
      left = Math.max(2, maxWidth - textWidth - padding * 2 - 2);
    }
    context.fillStyle = "rgba(10,11,15,0.82)";
    context.fillRect(left, baselineY - 10, textWidth + padding * 2, 14);
    context.fillStyle = color;
    context.fillText(text, left + padding, baselineY);
  }

  private drawOne(
    context: CanvasRenderingContext2D,
    chart: IChartApi,
    series: ISeriesApi<"Candlestick">,
    drawing: Drawing,
    width: number,
    height: number,
    isDraft: boolean,
  ): void {
    const [first, second] = drawing.points;
    if (!first) return;
    context.save();
    context.globalAlpha = isDraft ? 0.85 : 1;
    context.strokeStyle = drawing.color;
    context.fillStyle = drawing.color;
    context.lineWidth = 1.4;
    if (isDraft) context.setLineDash([5, 4]);

    switch (drawing.kind) {
      case "horizontal": {
        const y = series.priceToCoordinate(first.price);
        if (y == null) break;
        context.beginPath();
        context.moveTo(0, y);
        context.lineTo(width, y);
        context.stroke();
        this.drawLabel(
          context,
          this.state.formatPrice(first.price),
          width - 4,
          y < 24 ? y + 16 : y - 5,
          drawing.color,
          "right",
          width,
        );
        break;
      }
      case "vertical": {
        const x = chart.timeScale().timeToCoordinate(first.time as Time);
        if (x == null) break;
        context.beginPath();
        context.moveTo(x, 0);
        context.lineTo(x, height);
        context.stroke();
        break;
      }
      case "trend": {
        if (!second) break;
        const a = this.pointXY(chart, series, first);
        const b = this.pointXY(chart, series, second);
        if (!a || !b) break;
        context.beginPath();
        context.moveTo(a.x, a.y);
        context.lineTo(b.x, b.y);
        context.stroke();
        context.setLineDash([]);
        for (const point of [a, b]) {
          context.beginPath();
          context.arc(point.x, point.y, 3, 0, Math.PI * 2);
          context.fill();
        }
        break;
      }
      case "rect": {
        if (!second) break;
        const a = this.pointXY(chart, series, first);
        const b = this.pointXY(chart, series, second);
        if (!a || !b) break;
        const left = Math.min(a.x, b.x);
        const top = Math.min(a.y, b.y);
        const rectWidth = Math.abs(a.x - b.x);
        const rectHeight = Math.abs(a.y - b.y);
        context.fillStyle = hexToRgba(drawing.color, 0.11);
        context.fillRect(left, top, rectWidth, rectHeight);
        context.strokeRect(left, top, rectWidth, rectHeight);
        break;
      }
      case "fib": {
        if (!second) break;
        const a = this.pointXY(chart, series, first);
        const b = this.pointXY(chart, series, second);
        if (!a || !b) break;
        const left = Math.min(a.x, b.x);
        const startX = left;
        context.fillStyle = hexToRgba(drawing.color, 0.06);
        context.fillRect(a.x, Math.min(a.y, b.y), b.x - a.x, Math.abs(b.y - a.y));
        for (const level of FIB_LEVELS) {
          const price = fibLevelPrice(first.price, second.price, level);
          const y = series.priceToCoordinate(price);
          if (y == null) continue;
          const emphasis = level === 0 || level === 0.5 || level === 1;
          context.globalAlpha = (isDraft ? 0.85 : 1) * (emphasis ? 0.95 : 0.6);
          context.lineWidth = emphasis ? 1.4 : 1;
          context.beginPath();
          context.moveTo(startX, y);
          context.lineTo(width, y);
          context.stroke();
          context.globalAlpha = isDraft ? 0.85 : 1;
          this.drawLabel(
            context,
            `${fibLevelLabel(level)} (${this.state.formatPrice(price)})`,
            startX + 4,
            y - 4,
            hexToRgba(drawing.color, 0.95),
            "left",
            width,
          );
        }
        context.setLineDash([]);
        for (const point of [a, b]) {
          context.beginPath();
          context.arc(point.x, point.y, 2.5, 0, Math.PI * 2);
          context.fill();
        }
        break;
      }
    }

    context.setLineDash([]);
    context.restore();
  }
}
