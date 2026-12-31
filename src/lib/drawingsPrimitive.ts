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
import type { ChartBar } from "@/lib/chartTime";
import {
  FIB_EXTENSION_LEVELS,
  FIB_LEVELS,
  drawingPointCount,
  fibLevelPrice,
} from "@/lib/drawings";
import type { Drawing, DrawingKind, DrawingPoint } from "@/lib/types";

export interface DraftState {
  kind: Drawing["kind"];
  color: string;
  points: DrawingPoint[];
  cursor: DrawingPoint | null;
  text?: string;
  /** Panel donde se está dibujando (undefined = panel principal). */
  pane?: string;
}

export interface DrawingPrimitiveState {
  drawings: () => Drawing[];
  draft: () => DraftState | null;
  formatPrice: (price: number) => string;
  /** Velas visibles: las usan regresión, VWAP anclado y perfil de volumen. */
  bars?: () => ChartBar[];
  /** Identificador del panel (undefined = gráfico principal). */
  paneOwner?: string;
  /** Índice del panel en lightweight-charts (0 = principal). */
  paneIndex?: number;
  /** true cuando el primitive vive en un panel de indicador/script inferior. */
  isSubPane?: boolean;
}

export function draftDrawing(draft: DraftState | null): Drawing | null {
  if (!draft) return null;
  const points = [...draft.points];
  const count = drawingPointCount(draft.kind);
  const pane = draft.pane ? { pane: draft.pane } : {};
  if (count === "free" || count === "many") {
    if (points.length === 0) return null;
    if (draft.cursor) points.push(draft.cursor);
    return { id: "draft", kind: draft.kind, points, color: draft.color, text: draft.text, ...pane };
  }
  if (points.length === 0) return null;
  if (points.length < count && draft.cursor) points.push(draft.cursor);
  return { id: "draft", kind: draft.kind, points, color: draft.color, text: draft.text, ...pane };
}

interface XY {
  x: number;
  y: number;
}

const TAU = Math.PI * 2;
const GANN_RATIOS = [0, 1 / 8, 1 / 4, 1 / 3, 1 / 2, 2 / 3, 3 / 4, 1, 1.5, 2, 3, 4];
const FIB_TIME_MULT = [0, 0.382, 0.5, 0.618, 1, 1.618, 2.618, 4.236];
const FIB_CIRCLE_RADII = [0.236, 0.382, 0.5, 0.618, 1, 1.618];

const PATTERN_LABELS: Partial<Record<DrawingKind, string[]>> = {
  xabcd: ["X", "A", "B", "C", "D"],
  cypher: ["X", "A", "B", "C", "D"],
  abcd: ["A", "B", "C", "D"],
  triangle_pattern: ["A", "B", "C", "D", "E"],
  three_drives: ["1", "2", "3", "4"],
  head_shoulders: ["H.I.", "", "Cabeza", "", "H.D."],
  elliott_abc: ["0", "A", "B", "C"],
  elliott_impulse: ["0", "1", "2", "3", "4", "5"],
  elliott_wxy: ["0", "W", "X", "Y", "Z"],
  elliott_wxyxz: ["0", "W", "X", "Y", "X'", "Y'", "Z"],
  elliott_triangle: ["0", "A", "B", "C", "D", "E"],
};

function pointInPolygon(px: number, py: number, poly: XY[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i, i += 1) {
    const a = poly[i];
    const b = poly[j];
    if (a.y > py !== b.y > py && px < ((b.x - a.x) * (py - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

function polygonDistance(px: number, py: number, poly: XY[]): number {
  if (poly.length === 0) return Infinity;
  if (pointInPolygon(px, py, poly)) return 0;
  let best = Infinity;
  for (let i = 0; i < poly.length; i += 1) {
    best = Math.min(best, segmentDistance(px, py, poly[i], poly[(i + 1) % poly.length]));
  }
  return best;
}

/** Rectángulo alineado a los ejes definido por dos esquinas opuestas. */
function boxDistance(px: number, py: number, a: XY, b: XY): number {
  const left = Math.min(a.x, b.x);
  const right = Math.max(a.x, b.x);
  const top = Math.min(a.y, b.y);
  const bottom = Math.max(a.y, b.y);
  if (px >= left && px <= right && py >= top && py <= bottom) return 0;
  const dx = Math.max(left - px, 0, px - right);
  const dy = Math.max(top - py, 0, py - bottom);
  return Math.hypot(dx, dy);
}

/** Esquinas del rectángulo girado: a→b es un lado y c marca el desplazamiento del lado opuesto. */
function rotatedRectCorners(a: XY, b: XY, c: XY): XY[] {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy || 1;
  const t = ((c.x - a.x) * dx + (c.y - a.y) * dy) / lenSq;
  const ox = c.x - (a.x + t * dx);
  const oy = c.y - (a.y + t * dy);
  return [a, b, { x: b.x + ox, y: b.y + oy }, { x: a.x + ox, y: a.y + oy }];
}

interface ForkLine {
  from: XY;
  to: XY;
  extendA: boolean;
  extendB: boolean;
  strength: number;
  dashed?: boolean;
}

/** Geometría de las horquillas: se usa en el dibujo y en la detección de clic. */
function pitchforkGeometry(kind: DrawingKind, a: XY, b: XY, c: XY): { lines: ForkLine[]; fillBetween?: [number, number] } {
  const mid = { x: (b.x + c.x) / 2, y: (b.y + c.y) / 2 };
  if (kind === "pitchfork_inside") {
    const midAB = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const midAC = { x: (a.x + c.x) / 2, y: (a.y + c.y) / 2 };
    const dir = { x: mid.x - a.x, y: mid.y - a.y };
    const add = (p: XY): XY => ({ x: p.x + dir.x, y: p.y + dir.y });
    return {
      lines: [
        { from: a, to: add(a), extendA: true, extendB: true, strength: 1 },
        { from: midAB, to: add(midAB), extendA: true, extendB: true, strength: 0.75 },
        { from: midAC, to: add(midAC), extendA: true, extendB: true, strength: 0.75 },
        { from: a, to: b, extendA: false, extendB: false, strength: 0.8, dashed: true },
        { from: a, to: c, extendA: false, extendB: false, strength: 0.8, dashed: true },
      ],
      fillBetween: [1, 2],
    };
  }
  let origin = a;
  const p2 = b;
  const p3 = c;
  if (kind === "schiff") origin = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  else if (kind === "schiff_mod") origin = { x: (a.x + mid.x) / 2, y: (a.y + mid.y) / 2 };
  const dir = { x: mid.x - origin.x, y: mid.y - origin.y };
  return {
    lines: [
      { from: origin, to: mid, extendA: true, extendB: true, strength: 1 },
      { from: p2, to: { x: p2.x + dir.x, y: p2.y + dir.y }, extendA: true, extendB: true, strength: 0.75 },
      { from: p3, to: { x: p3.x + dir.x, y: p3.y + dir.y }, extendA: true, extendB: true, strength: 0.75 },
    ],
    fillBetween: [1, 2],
  };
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

function polylineDistance(px: number, py: number, points: XY[]): number {
  if (points.length === 0) return Infinity;
  if (points.length === 1) return Math.hypot(px - points[0].x, py - points[0].y);
  let best = Infinity;
  for (let i = 0; i < points.length - 1; i += 1) {
    best = Math.min(best, segmentDistance(px, py, points[i], points[i + 1]));
  }
  return best;
}

/** Recorta la recta que pasa por a y b al panel visible. */
function lineBounds(
  a: XY,
  b: XY,
  extendA: boolean,
  extendB: boolean,
  width: number,
  height: number,
): [XY, XY] {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (Math.abs(dx) < 1e-6 && Math.abs(dy) < 1e-6) return [a, b];
  let tMin = -Infinity;
  let tMax = Infinity;
  const pad = 6;
  const clip = (p: number, q: number): boolean => {
    if (Math.abs(p) < 1e-9) return q >= 0;
    const r = q / p;
    if (p < 0) {
      if (r > tMax) return false;
      if (r > tMin) tMin = r;
    } else {
      if (r < tMin) return false;
      if (r < tMax) tMax = r;
    }
    return true;
  };
  const ok =
    clip(-dx, a.x + pad) &&
    clip(dx, width + pad - a.x) &&
    clip(-dy, a.y + pad) &&
    clip(dy, height + pad - a.y);
  if (!ok) return [a, b];
  if (!extendA) tMin = Math.max(tMin, 0);
  if (!extendB) tMax = Math.min(tMax, 1);
  if (tMax < tMin) return [a, b];
  return [
    { x: a.x + dx * tMin, y: a.y + dy * tMin },
    { x: a.x + dx * tMax, y: a.y + dy * tMax },
  ];
}

function circumcircle(a: XY, b: XY, c: XY): { cx: number; cy: number; r: number } | null {
  const d = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y));
  if (Math.abs(d) < 1e-6) return null;
  const a2 = a.x * a.x + a.y * a.y;
  const b2 = b.x * b.x + b.y * b.y;
  const c2 = c.x * c.x + c.y * c.y;
  const cx = (a2 * (b.y - c.y) + b2 * (c.y - a.y) + c2 * (a.y - b.y)) / d;
  const cy = (a2 * (c.x - b.x) + b2 * (a.x - c.x) + c2 * (b.x - a.x)) / d;
  return { cx, cy, r: Math.hypot(a.x - cx, a.y - cy) };
}

function timeMs(time: DrawingPoint["time"]): number {
  if (typeof time === "number") return time * 1000;
  if (typeof time === "string") return Date.parse(time);
  return Date.UTC(time.year, time.month - 1, time.day);
}

function barTimeMs(bar: ChartBar): number {
  if (typeof bar.time === "number") return bar.time * 1000;
  if (typeof bar.time === "string") return Date.parse(bar.time);
  const b = bar.time as { year: number; month: number; day: number };
  return Date.UTC(b.year, b.month - 1, b.day);
}

function fmtDate(time: DrawingPoint["time"]): string {
  const ms = timeMs(time);
  if (!Number.isFinite(ms)) return "";
  const date = new Date(ms);
  if (typeof time === "number") {
    return date.toLocaleString("es-ES", {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  }
  return date.toLocaleDateString("es-ES", { day: "numeric", month: "short", year: "numeric" });
}

function barsInRange(bars: ChartBar[], from: DrawingPoint["time"], to: DrawingPoint["time"]): ChartBar[] {
  let a = timeMs(from);
  let b = timeMs(to);
  if (a > b) [a, b] = [b, a];
  return bars.filter((bar) => {
    const ms = barTimeMs(bar);
    return ms >= a && ms <= b;
  });
}

function ratioLabel(value: number): string {
  if (value === 0) return "0";
  const fractions: Array<[number, string]> = [
    [1 / 8, "1/8"],
    [1 / 4, "1/4"],
    [1 / 3, "1/3"],
    [1 / 2, "1/2"],
    [2 / 3, "2/3"],
    [3 / 4, "3/4"],
    [1, "1"],
    [1.5, "1/0.5"],
    [2, "2"],
    [3, "3"],
    [4, "4"],
  ];
  const found = fractions.find(([v]) => Math.abs(v - value) < 1e-6);
  return found ? found[1] : String(value);
}

export class DrawingsPrimitive implements ISeriesPrimitive<Time> {
  private chart: IChartApi | null = null;
  private series: ISeriesApi<SeriesType> | null = null;
  private requestUpdateFn: (() => void) | null = null;
  private lastAnchoredVwap = 0;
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
    this.series = param.series;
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

  private matchesPane(pane: string | undefined): boolean {
    const owner = this.state.paneOwner;
    return owner ? pane === owner : !pane;
  }

  /** Devuelve el id del dibujo más cercano al punto (en píxeles del panel) o null. */
  hitTestDrawing(x: number, y: number, tolerance = 10): string | null {
    const chart = this.chart;
    const series = this.series;
    if (!chart || !series) return null;
    let bestId: string | null = null;
    let bestDistance = tolerance;
    for (const drawing of this.state.drawings()) {
      if (drawing.hidden || drawing.locked) continue;
      if (!this.matchesPane(drawing.pane)) continue;
      const distance = this.distanceToDrawing(chart, series, drawing, x, y);
      if (distance != null && distance <= bestDistance) {
        bestDistance = distance;
        bestId = drawing.id;
      }
    }
    return bestId;
  }

  /**
   * Coordenada X de un tiempo. Si la vela ancla no está en los datos cargados (rango más corto
   * o hueco del feed), se extrapola con las velas vecinas para que el dibujo no desaparezca.
   */
  private timeX(chart: IChartApi, time: DrawingPoint["time"]): number | null {
    const ts = chart.timeScale();
    const direct = ts.timeToCoordinate(time as Time);
    if (direct != null && Number.isFinite(direct)) return direct;
    const bars = this.state.bars?.() ?? [];
    const count = bars.length;
    if (count < 2) return null;
    const target = timeMs(time);
    if (!Number.isFinite(target)) return null;
    let lo = 0;
    let hi = count - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (barTimeMs(bars[mid]) < target) lo = mid + 1;
      else hi = mid;
    }
    const refs: Array<{ ms: number; x: number; i: number }> = [];
    for (const i of [lo - 1, lo]) {
      if (i < 0 || i >= count) continue;
      const x = ts.timeToCoordinate(bars[i].time as Time);
      const ms = barTimeMs(bars[i]);
      if (x != null && Number.isFinite(x) && Number.isFinite(ms)) refs.push({ ms, x, i });
    }
    if (refs.length === 0) return null;
    if (refs.length === 1) {
      const ref = refs[0];
      const neighbor = ref.i === 0 ? 1 : ref.i - 1;
      const x2 = ts.timeToCoordinate(bars[neighbor].time as Time);
      const m2 = barTimeMs(bars[neighbor]);
      if (x2 == null || !Number.isFinite(x2) || m2 === ref.ms) return null;
      return ref.x + ((target - ref.ms) * (x2 - ref.x)) / (m2 - ref.ms);
    }
    const [r0, r1] = refs;
    if (r1.ms === r0.ms) return r0.x;
    return r0.x + ((target - r0.ms) * (r1.x - r0.x)) / (r1.ms - r0.ms);
  }

  private pointXY(
    chart: IChartApi,
    series: ISeriesApi<SeriesType>,
    point: DrawingPoint,
  ): XY | null {
    const x = this.timeX(chart, point.time);
    const y = series.priceToCoordinate(point.price);
    if (x == null || !Number.isFinite(x) || y == null || !Number.isFinite(y)) return null;
    return { x, y };
  }

  private distanceToDrawing(
    chart: IChartApi,
    series: ISeriesApi<SeriesType>,
    drawing: Drawing,
    px: number,
    py: number,
  ): number | null {
    const mapped = drawing.points.map((point) => this.pointXY(chart, series, point));
    const P = mapped.filter((point): point is XY => point != null);
    if (P.length === 0) return null;
    const a = P[0];
    const b = P[1];
    const c = P[2];
    const d = P[3];
    const width = chart.timeScale().width();
    const rawPaneHeight = chart.paneSize(this.state.paneIndex ?? 0).height;
    const height = rawPaneHeight > 0 ? rawPaneHeight : chart.paneSize(0).height;
    const line = (from: XY, to: XY, extendA = false, extendB = false) =>
      segmentDistance(px, py, ...lineBounds(from, to, extendA, extendB, width, height));
    const circleDistance = (center: XY, radius: number) => Math.abs(Math.hypot(px - center.x, py - center.y) - radius);
    switch (drawing.kind) {
      case "horizontal":
        return Math.abs(py - a.y);
      case "horizontal_ray":
        return px < a.x ? Math.hypot(px - a.x, py - a.y) : Math.abs(py - a.y);
      case "vertical":
        return Math.abs(px - a.x);
      case "crossline":
        return Math.min(Math.abs(py - a.y), Math.abs(px - a.x));
      case "ray":
      case "extended": {
        if (!b) return Math.hypot(px - a.x, py - a.y);
        return line(a, b, drawing.kind === "extended", true);
      }
      case "rect":
      case "price_range":
      case "date_price_range":
      case "measure":
      case "fixed_range_vp":
      case "gann_box": {
        if (!b) return null;
        return boxDistance(px, py, a, b);
      }
      case "gann_square": {
        if (!b) return null;
        const side = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y));
        const corner = { x: a.x + (b.x >= a.x ? side : -side), y: a.y + (b.y >= a.y ? side : -side) };
        return boxDistance(px, py, a, corner);
      }
      case "flat_top_bottom": {
        if (!b || !c) return null;
        return boxDistance(px, py, a, { x: b.x, y: c.y });
      }
      case "parallel_channel": {
        if (!b || !c) return null;
        const dir = { x: b.x - a.x, y: b.y - a.y };
        const mid1 = { x: (a.x + c.x) / 2, y: (a.y + c.y) / 2 };
        return Math.min(
          line(a, b, true, true),
          line(c, { x: c.x + dir.x, y: c.y + dir.y }, true, true),
          line(mid1, { x: mid1.x + dir.x, y: mid1.y + dir.y }, true, true),
        );
      }
      case "fib_channel": {
        if (!b || !c) return null;
        const dir = { x: b.x - a.x, y: b.y - a.y };
        const shift = { x: c.x - a.x, y: c.y - a.y };
        let best = Infinity;
        for (const level of FIB_LEVELS) {
          const origin = { x: a.x + shift.x * level, y: a.y + shift.y * level };
          best = Math.min(best, line(origin, { x: origin.x + dir.x, y: origin.y + dir.y }, true, true));
        }
        return best;
      }
      case "disjoint_channel": {
        if (!b || !c || !d) return null;
        if (pointInPolygon(px, py, [a, b, d, c])) return 0;
        return Math.min(
          segmentDistance(px, py, a, b),
          segmentDistance(px, py, c, d),
          segmentDistance(px, py, a, c),
          segmentDistance(px, py, b, d),
        );
      }
      case "triangle": {
        if (!b || !c) return null;
        return polygonDistance(px, py, [a, b, c]);
      }
      case "rotated_rect": {
        if (!b || !c) return null;
        return polygonDistance(px, py, rotatedRectCorners(a, b, c));
      }
      case "date_range": {
        if (!b) return null;
        const left = Math.min(a.x, b.x);
        const right = Math.max(a.x, b.x);
        if (px >= left && px <= right) return 0;
        return Math.min(Math.abs(px - left), Math.abs(px - right));
      }
      case "circle": {
        if (!b) return null;
        const center = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        const radius = Math.max(1, Math.min(Math.abs(b.x - a.x), Math.abs(b.y - a.y)) / 2);
        return circleDistance(center, radius);
      }
      case "ellipse": {
        if (!b) return null;
        const cx = (a.x + b.x) / 2;
        const cy = (a.y + b.y) / 2;
        const rx = Math.max(1, Math.abs(b.x - a.x) / 2);
        const ry = Math.max(1, Math.abs(b.y - a.y) / 2);
        const norm = Math.hypot((px - cx) / rx, (py - cy) / ry);
        return Math.abs(norm - 1) * Math.min(rx, ry);
      }
      case "fib": {
        if (!b) return null;
        const left = Math.min(a.x, b.x);
        if (px < left - 8) return Math.min(Math.hypot(px - a.x, py - a.y), Math.hypot(px - b.x, py - b.y));
        let best = Infinity;
        for (const level of FIB_LEVELS) {
          const price = fibLevelPrice(drawing.points[0].price, drawing.points[1].price, level);
          const y = series.priceToCoordinate(price);
          if (y == null) continue;
          best = Math.min(best, Math.abs(py - y));
        }
        return Number.isFinite(best) ? best : null;
      }
      case "fib_extension": {
        if (!b || !c) return null;
        if (px < c.x - 8) return Math.min(Math.hypot(px - c.x, py - c.y), Math.hypot(px - b.x, py - b.y));
        let best = Infinity;
        const swing = drawing.points[1].price - drawing.points[0].price;
        for (const level of FIB_EXTENSION_LEVELS) {
          const y = series.priceToCoordinate(drawing.points[2].price + swing * level);
          if (y != null) best = Math.min(best, Math.abs(py - y));
        }
        return Number.isFinite(best) ? best : null;
      }
      case "fib_time_zone":
      case "fib_time": {
        if (!b) return null;
        let best = Infinity;
        for (const mult of FIB_TIME_MULT) {
          best = Math.min(best, Math.abs(px - (a.x + (b.x - a.x) * mult)));
        }
        if (drawing.kind === "fib_time") {
          for (const mult of FIB_TIME_MULT) best = Math.min(best, Math.abs(py - (a.y + (b.y - a.y) * mult)));
        }
        return best;
      }
      case "fib_fan":
      case "fib_wedge": {
        if (!b) return null;
        const dy = b.y - a.y;
        let best = Infinity;
        for (const level of FIB_LEVELS) {
          best = Math.min(best, line(a, { x: b.x, y: a.y + dy * level }, false, true));
        }
        return best;
      }
      case "fib_circles": {
        if (!b) return null;
        const base = Math.hypot(b.x - a.x, b.y - a.y);
        return Math.min(...FIB_CIRCLE_RADII.map((f) => circleDistance(b, base * f)));
      }
      case "fib_arcs": {
        if (!b) return null;
        const base = Math.hypot(b.x - a.x, b.y - a.y);
        return Math.min(...FIB_CIRCLE_RADII.map((f) => circleDistance(a, base * f)));
      }
      case "fib_spiral": {
        if (!b) return null;
        const span = Math.hypot(b.x - a.x, b.y - a.y);
        if (span < 1) return Math.hypot(px - a.x, py - a.y);
        const growth = Math.exp(Math.log(1.618) / (Math.PI / 2));
        const turns = 5 * Math.PI;
        const r0 = span / Math.pow(growth, turns);
        const phase = Math.atan2(b.y - a.y, b.x - a.x);
        const path: XY[] = [];
        for (let i = 0; i <= 120; i += 1) {
          const theta = (i / 120) * turns;
          const r = r0 * Math.pow(growth, theta);
          path.push({ x: a.x + r * Math.cos(theta + phase), y: a.y + r * Math.sin(theta + phase) });
        }
        return Math.min(polylineDistance(px, py, path), circleDistance(a, span));
      }
      case "pitchfan": {
        if (!b || !c) return null;
        const ang1 = Math.atan2(b.y - a.y, b.x - a.x);
        const ang2 = Math.atan2(c.y - a.y, c.x - a.x);
        const reach = Math.max(width, height) * 2;
        let best = Infinity;
        for (const f of FIB_LEVELS) {
          const angle = ang1 + (ang2 - ang1) * f;
          best = Math.min(best, line(a, { x: a.x + Math.cos(angle) * reach, y: a.y + Math.sin(angle) * reach }, false, true));
        }
        return best;
      }
      case "gann_fan": {
        if (!b) return null;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        let best = Infinity;
        for (const ratio of GANN_RATIOS) {
          best = Math.min(best, line(a, { x: a.x + dx, y: a.y + dy * ratio }, false, true));
        }
        return best;
      }
      case "pitchfork":
      case "schiff":
      case "schiff_mod":
      case "pitchfork_inside": {
        if (!b || !c) return null;
        const geo = pitchforkGeometry(drawing.kind, a, b, c);
        return Math.min(...geo.lines.map((item) => line(item.from, item.to, item.extendA, item.extendB)));
      }
      case "cyclic_lines":
      case "time_cycles": {
        if (!b) return null;
        const dx = b.x - a.x;
        if (Math.abs(dx) < 2) return polylineDistance(px, py, P);
        const step = drawing.kind === "time_cycles" ? Math.abs(dx) * (dx >= 0 ? 1 : -1) : dx;
        let best = Infinity;
        for (let k = 0; k < 40; k += 1) {
          const x = a.x + step * k;
          if (x < -4 || x > width + 4) {
            if (k > 0) break;
            continue;
          }
          best = Math.min(best, Math.abs(px - x));
        }
        return Number.isFinite(best) ? best : polylineDistance(px, py, P);
      }
      case "sine_line": {
        if (!b) return null;
        const span = b.x - a.x;
        if (Math.abs(span) < 2) return Math.hypot(px - a.x, py - a.y);
        const amp = b.y - a.y;
        const path: XY[] = [];
        for (let i = 0; i <= 60; i += 1) {
          const t = i / 60;
          path.push({ x: a.x + span * t, y: a.y + amp * Math.sin(t * TAU) });
        }
        return Math.min(polylineDistance(px, py, path), line(a, b));
      }
      case "curve": {
        if (!b || !c) return polylineDistance(px, py, P);
        const path: XY[] = [];
        for (let i = 0; i <= 24; i += 1) {
          const t = i / 24;
          const mt = 1 - t;
          path.push({
            x: mt * mt * a.x + 2 * mt * t * b.x + t * t * c.x,
            y: mt * mt * a.y + 2 * mt * t * b.y + t * t * c.y,
          });
        }
        return polylineDistance(px, py, path);
      }
      case "arc": {
        if (!b || !c) return polylineDistance(px, py, P);
        const circle = circumcircle(a, b, c);
        if (!circle) return segmentDistance(px, py, a, c);
        return Math.abs(Math.hypot(px - circle.cx, py - circle.cy) - circle.r);
      }
      case "anchored_vwap": {
        if (!b) return null;
        if (this.state.isSubPane) return segmentDistance(px, py, a, b);
        const path = this.anchoredVwapPath(chart, series, drawing);
        return path.length >= 2 ? polylineDistance(px, py, path) : segmentDistance(px, py, a, b);
      }
      case "long_position":
      case "short_position":
      case "forecast": {
        if (!c) return polylineDistance(px, py, P);
        const entry = drawing.kind === "forecast" ? b : a;
        const target = drawing.kind === "forecast" ? c : b;
        const stop = drawing.kind === "forecast" ? d : c;
        if (!entry || !target || !stop) return polylineDistance(px, py, P);
        return Math.min(boxDistance(px, py, entry, target), boxDistance(px, py, entry, stop));
      }
      case "text":
      case "note":
      case "callout":
      case "price_label":
      case "price_note":
      case "arrow_marker":
      case "flag_mark":
      case "signpost":
        return Math.hypot(px - a.x, py - a.y);
      default:
        return polylineDistance(px, py, P);
    }
  }

  /** Ruta del VWAP anclado entre los dos puntos (en píxeles), usada para dibujar y para el borrador. */
  private anchoredVwapPath(
    chart: IChartApi,
    series: ISeriesApi<SeriesType>,
    drawing: Drawing,
  ): XY[] {
    const bars = this.state.bars?.() ?? [];
    const startMs = Math.min(timeMs(drawing.points[0].time), timeMs(drawing.points[1].time));
    const endMs = Math.max(timeMs(drawing.points[0].time), timeMs(drawing.points[1].time));
    let sumPV = 0;
    let sumV = 0;
    const path: XY[] = [];
    let lastVwap = 0;
    for (const bar of bars) {
      const ms = barTimeMs(bar);
      if (ms < startMs || ms > endMs) continue;
      const typical = (bar.high + bar.low + bar.close) / 3;
      const weight = bar.volume > 0 ? bar.volume : 1;
      sumPV += typical * weight;
      sumV += weight;
      const vwap = sumPV / sumV;
      lastVwap = vwap;
      const x = chart.timeScale().timeToCoordinate(bar.time);
      const y = series.priceToCoordinate(vwap);
      if (x != null && y != null) path.push({ x, y });
    }
    this.lastAnchoredVwap = lastVwap;
    return path;
  }

  private draw(target: CanvasRenderingTarget2D): void {
    const chart = this.chart;
    const series = this.series;
    if (!chart || !series) return;
    const rawDraft = this.state.draft();
    const draft = rawDraft && this.matchesPane(rawDraft.pane) ? draftDrawing(rawDraft) : null;
    const stored = this.state.drawings().filter((drawing) => !drawing.hidden && this.matchesPane(drawing.pane));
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
    left = Math.max(2, left);
    context.setLineDash([]);
    context.fillStyle = "rgba(10,11,15,0.82)";
    context.fillRect(left, baselineY - 10, textWidth + padding * 2, 14);
    context.fillStyle = color;
    context.fillText(text, left + padding, baselineY);
  }

  private line(context: CanvasRenderingContext2D, a: XY, b: XY): void {
    context.beginPath();
    context.moveTo(a.x, a.y);
    context.lineTo(b.x, b.y);
    context.stroke();
  }

  private dots(context: CanvasRenderingContext2D, points: XY[], radius = 2.5): void {
    context.setLineDash([]);
    for (const point of points) {
      context.beginPath();
      context.arc(point.x, point.y, radius, 0, TAU);
      context.fill();
    }
  }

  private labelAt(
    context: CanvasRenderingContext2D,
    text: string,
    x: number,
    y: number,
    color: string,
    width: number,
    align: "left" | "right" = "left",
  ): void {
    this.drawLabel(context, text, x, Math.max(11, Math.min(y, 99999)), color, align, width);
  }

  private drawOne(
    context: CanvasRenderingContext2D,
    chart: IChartApi,
    series: ISeriesApi<SeriesType>,
    drawing: Drawing,
    width: number,
    height: number,
    isDraft: boolean,
  ): void {
    if (drawing.points.length === 0) return;
    context.save();
    const baseAlpha = isDraft ? 0.85 : 1;
    context.globalAlpha = baseAlpha;
    context.strokeStyle = drawing.color;
    context.fillStyle = drawing.color;
    context.lineWidth = drawing.width ?? 1.4;
    if (isDraft) context.setLineDash([5, 4]);

    const P: XY[] = [];
    for (const point of drawing.points) {
      const xy = this.pointXY(chart, series, point);
      if (!xy) {
        this.dots(context, P, 3);
        context.restore();
        return;
      }
      P.push(xy);
    }
    const a = P[0];
    const b = P[1];
    const c = P[2];
    const bars = this.state.bars?.() ?? [];
    const fmt = (price: number) => this.state.formatPrice(price);
    const alpha = (value: number) => baseAlpha * value;

    switch (drawing.kind) {
      case "horizontal": {
        this.line(context, { x: 0, y: a.y }, { x: width, y: a.y });
        this.labelAt(context, fmt(drawing.points[0].price), width - 4, a.y < 22 ? a.y + 16 : a.y - 5, drawing.color, width, "right");
        break;
      }
      case "horizontal_ray": {
        this.line(context, a, { x: width, y: a.y });
        this.dots(context, [a]);
        this.labelAt(context, fmt(drawing.points[0].price), width - 4, a.y < 22 ? a.y + 16 : a.y - 5, drawing.color, width, "right");
        break;
      }
      case "vertical": {
        this.line(context, { x: a.x, y: 0 }, { x: a.x, y: height });
        this.labelAt(context, fmtDate(drawing.points[0].time), a.x + 4, height - 6, drawing.color, width);
        break;
      }
      case "crossline": {
        context.globalAlpha = alpha(0.7);
        this.line(context, { x: 0, y: a.y }, { x: width, y: a.y });
        this.line(context, { x: a.x, y: 0 }, { x: a.x, y: height });
        context.setLineDash([]);
        context.globalAlpha = baseAlpha;
        this.dots(context, [a]);
        this.labelAt(context, fmt(drawing.points[0].price), width - 4, a.y < 22 ? a.y + 16 : a.y - 5, drawing.color, width, "right");
        this.labelAt(context, fmtDate(drawing.points[0].time), a.x + 4, height - 6, drawing.color, width);
        break;
      }
      case "trend": {
        if (!b) break;
        this.line(context, a, b);
        this.dots(context, [a, b]);
        break;
      }
      case "linear_pencil": {
        if (!b) break;
        context.lineWidth = drawing.width ?? 1.8;
        this.line(context, a, b);
        this.dots(context, [a, b], 2.2);
        break;
      }
      case "divergence": {
        if (!b) break;
        const label = drawing.text?.trim() || "Divergencia";
        const isDashed =
          isDraft ||
          label.includes("Oculta") ||
          label.includes("Confirmación");
        context.lineWidth = drawing.width ?? (isDashed ? 1.8 : 2.1);
        context.setLineDash(isDraft ? [5, 4] : isDashed ? [6, 3] : []);
        this.line(context, a, b);
        context.setLineDash([]);
        // Puntos de ancla con halo sutil para distinguirlas de una línea de tendencia.
        for (const pt of [a, b]) {
          context.beginPath();
          context.arc(pt.x, pt.y, 4.2, 0, TAU);
          context.fillStyle = "rgba(10,11,15,0.88)";
          context.fill();
          context.beginPath();
          context.arc(pt.x, pt.y, 2.8, 0, TAU);
          context.fillStyle = drawing.color;
          context.fill();
        }
        const midX = (a.x + b.x) / 2;
        const midY = (a.y + b.y) / 2;
        const below = label.includes("Alcista") || label.includes("Oculta ↑");
        const rawY = below ? midY + 15 : midY - 8;
        const clampedY = Math.max(13, Math.min(height - 6, rawY));
        this.labelAt(context, label, midX, clampedY, drawing.color, width, "left");
        break;
      }
      case "ray":
      case "extended": {
        if (!b) break;
        const [start, end] = lineBounds(a, b, drawing.kind === "extended", true, width, height);
        this.line(context, start, end);
        this.dots(context, [a, b]);
        break;
      }
      case "arrow": {
        if (!b) break;
        this.line(context, a, b);
        const angle = Math.atan2(b.y - a.y, b.x - a.x);
        const size = 11;
        context.beginPath();
        context.moveTo(b.x, b.y);
        context.lineTo(b.x - size * Math.cos(angle - 0.45), b.y - size * Math.sin(angle - 0.45));
        context.moveTo(b.x, b.y);
        context.lineTo(b.x - size * Math.cos(angle + 0.45), b.y - size * Math.sin(angle + 0.45));
        context.stroke();
        this.dots(context, [a]);
        break;
      }
      case "info_line":
      case "trend_angle": {
        if (!b) break;
        this.line(context, a, b);
        this.dots(context, [a, b]);
        const change = drawing.points[1].price - drawing.points[0].price;
        const pct = drawing.points[0].price !== 0 ? (change / drawing.points[0].price) * 100 : 0;
        const sign = change >= 0 ? "+" : "";
        let text: string;
        if (drawing.kind === "info_line") {
          const count = barsInRange(bars, drawing.points[0].time, drawing.points[1].time).length;
          text = `${sign}${fmt(change)} (${sign}${pct.toFixed(2)}%) · ${count} velas`;
        } else {
          const deg = (-Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
          text = `∠ ${deg.toFixed(1)}° · ${sign}${pct.toFixed(2)}%`;
        }
        this.labelAt(context, text, (a.x + b.x) / 2, Math.min(a.y, b.y) - 8, drawing.color, width, "right");
        break;
      }
      case "rect": {
        if (!b) break;
        const left = Math.min(a.x, b.x);
        const top = Math.min(a.y, b.y);
        const rectWidth = Math.abs(a.x - b.x);
        const rectHeight = Math.abs(a.y - b.y);
        context.fillStyle = hexToRgba(drawing.color, 0.11);
        context.fillRect(left, top, rectWidth, rectHeight);
        context.strokeRect(left, top, rectWidth, rectHeight);
        break;
      }
      case "price_range":
      case "date_price_range":
      case "measure": {
        if (!b) break;
        const left = Math.min(a.x, b.x);
        const top = Math.min(a.y, b.y);
        const rectWidth = Math.abs(a.x - b.x);
        const rectHeight = Math.abs(a.y - b.y);
        context.fillStyle = hexToRgba(drawing.color, 0.09);
        context.fillRect(left, top, rectWidth, rectHeight);
        context.strokeRect(left, top, rectWidth, rectHeight);
        const change = drawing.points[1].price - drawing.points[0].price;
        const pct = drawing.points[0].price !== 0 ? (change / drawing.points[0].price) * 100 : 0;
        const sign = change >= 0 ? "+" : "";
        let text = `${sign}${fmt(change)} (${sign}${pct.toFixed(2)}%)`;
        if (drawing.kind === "date_price_range") {
          text = `${fmtDate(drawing.points[0].time)} → ${fmtDate(drawing.points[1].time)} · ${text}`;
        } else if (drawing.kind === "measure") {
          const count = barsInRange(bars, drawing.points[0].time, drawing.points[1].time).length;
          const minutes = Math.round(Math.abs(timeMs(drawing.points[1].time) - timeMs(drawing.points[0].time)) / 60_000);
          const span = minutes >= 1440 ? `${(minutes / 1440).toFixed(1)} d` : minutes >= 60 ? `${(minutes / 60).toFixed(1)} h` : `${minutes} min`;
          text = `${text} · ${count} velas · ${span}`;
        }
        this.labelAt(context, text, left + 6, Math.min(height - 4, top + rectHeight + 14), drawing.color, width);
        break;
      }
      case "date_range": {
        if (!b) break;
        const left = Math.min(a.x, b.x);
        const right = Math.max(a.x, b.x);
        context.fillStyle = hexToRgba(drawing.color, 0.08);
        context.fillRect(left, 0, right - left, height);
        context.globalAlpha = alpha(0.6);
        this.line(context, { x: left, y: 0 }, { x: left, y: height });
        this.line(context, { x: right, y: 0 }, { x: right, y: height });
        context.globalAlpha = baseAlpha;
        const midY = Math.min(height - 10, Math.max(18, Math.min(a.y, b.y) - 10));
        this.line(context, { x: left, y: midY }, { x: right, y: midY });
        for (const [tip, dir] of [[left, 1], [right, -1]] as Array<[number, number]>) {
          context.beginPath();
          context.moveTo(tip, midY);
          context.lineTo(tip + dir * 7, midY - 4);
          context.moveTo(tip, midY);
          context.lineTo(tip + dir * 7, midY + 4);
          context.stroke();
        }
        const count = barsInRange(bars, drawing.points[0].time, drawing.points[1].time).length;
        this.labelAt(
          context,
          `${fmtDate(drawing.points[0].time)} → ${fmtDate(drawing.points[1].time)} · ${count} velas`,
          (left + right) / 2,
          midY - 8,
          drawing.color,
          width,
          "right",
        );
        break;
      }
      case "circle":
      case "ellipse": {
        if (!b) break;
        const cx = (a.x + b.x) / 2;
        const cy = (a.y + b.y) / 2;
        const rx = Math.max(1, Math.abs(b.x - a.x) / 2);
        const ry = Math.max(1, Math.abs(b.y - a.y) / 2);
        const radiusY = drawing.kind === "circle" ? Math.min(rx, ry) : ry;
        const radiusX = drawing.kind === "circle" ? Math.min(rx, ry) : rx;
        context.beginPath();
        context.ellipse(cx, cy, radiusX, radiusY, 0, 0, TAU);
        context.fillStyle = hexToRgba(drawing.color, 0.09);
        context.fill();
        context.stroke();
        break;
      }
      case "triangle": {
        if (!b || !c) break;
        context.beginPath();
        context.moveTo(a.x, a.y);
        context.lineTo(b.x, b.y);
        context.lineTo(c.x, c.y);
        context.closePath();
        context.fillStyle = hexToRgba(drawing.color, 0.10);
        context.fill();
        context.stroke();
        this.dots(context, [a, b, c]);
        break;
      }
      case "rotated_rect": {
        if (!b || !c) break;
        const corners = rotatedRectCorners(a, b, c);
        context.beginPath();
        context.moveTo(corners[0].x, corners[0].y);
        for (let i = 1; i < corners.length; i += 1) context.lineTo(corners[i].x, corners[i].y);
        context.closePath();
        context.fillStyle = hexToRgba(drawing.color, 0.10);
        context.fill();
        context.stroke();
        this.dots(context, [a, b, c]);
        break;
      }
      case "curve": {
        if (!b || !c) break;
        context.beginPath();
        context.moveTo(a.x, a.y);
        context.quadraticCurveTo(b.x, b.y, c.x, c.y);
        context.stroke();
        context.globalAlpha = alpha(0.5);
        context.setLineDash([4, 4]);
        this.line(context, a, b);
        this.line(context, b, c);
        context.setLineDash([]);
        context.globalAlpha = baseAlpha;
        this.dots(context, [a, b, c]);
        break;
      }
      case "arc": {
        if (!b || !c) break;
        const circle = circumcircle(a, b, c);
        if (!circle) {
          this.line(context, a, c);
          break;
        }
        const norm = (t: number) => ((t % TAU) + TAU) % TAU;
        const start = Math.atan2(a.y - circle.cy, a.x - circle.cx);
        const mid = Math.atan2(b.y - circle.cy, b.x - circle.cx);
        const end = Math.atan2(c.y - circle.cy, c.x - circle.cx);
        const clockwise = norm(mid - start) + norm(end - mid) < TAU;
        context.beginPath();
        context.arc(circle.cx, circle.cy, circle.r, start, end, !clockwise);
        context.stroke();
        this.dots(context, [a, b, c]);
        break;
      }
      case "polyline": {
        if (P.length < 2) {
          this.dots(context, P);
          break;
        }
        context.beginPath();
        context.moveTo(a.x, a.y);
        for (let i = 1; i < P.length; i += 1) context.lineTo(P[i].x, P[i].y);
        context.stroke();
        break;
      }
      case "brush":
      case "highlighter": {
        if (P.length < 2) break;
        context.lineWidth = drawing.kind === "highlighter" ? 10 : 2;
        context.lineCap = "round";
        context.lineJoin = "round";
        context.globalAlpha = drawing.kind === "highlighter" ? alpha(0.3) : baseAlpha;
        context.beginPath();
        context.moveTo(a.x, a.y);
        for (let i = 1; i < P.length - 1; i += 1) {
          const mx = (P[i].x + P[i + 1].x) / 2;
          const my = (P[i].y + P[i + 1].y) / 2;
          context.quadraticCurveTo(P[i].x, P[i].y, mx, my);
        }
        context.lineTo(P[P.length - 1].x, P[P.length - 1].y);
        context.stroke();
        break;
      }
      case "fib": {
        if (!b) break;
        const left = Math.min(a.x, b.x);
        context.fillStyle = hexToRgba(drawing.color, 0.06);
        context.fillRect(left, Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
        for (const level of FIB_LEVELS) {
          const price = fibLevelPrice(drawing.points[0].price, drawing.points[1].price, level);
          const y = series.priceToCoordinate(price);
          if (y == null) continue;
          const emphasis = level === 0 || level === 0.5 || level === 1;
          context.globalAlpha = alpha(emphasis ? 0.95 : 0.6);
          context.lineWidth = emphasis ? 1.4 : 1;
          this.line(context, { x: left, y }, { x: width, y });
          context.globalAlpha = baseAlpha;
          this.labelAt(context, `${level} (${fmt(price)})`, left + 4, y - 4, hexToRgba(drawing.color, 0.95), width);
        }
        context.setLineDash([]);
        this.dots(context, [a, b]);
        break;
      }
      case "fib_extension": {
        if (!b || !c) break;
        const swing = drawing.points[1].price - drawing.points[0].price;
        for (const level of FIB_EXTENSION_LEVELS) {
          const price = drawing.points[2].price + swing * level;
          const y = series.priceToCoordinate(price);
          if (y == null) continue;
          const emphasis = level === 0 || level === 1;
          context.globalAlpha = alpha(emphasis ? 0.95 : 0.6);
          context.lineWidth = emphasis ? 1.4 : 1;
          this.line(context, { x: c.x, y }, { x: width, y });
          context.globalAlpha = baseAlpha;
          this.labelAt(context, `${level} (${fmt(price)})`, c.x + 4, y - 4, hexToRgba(drawing.color, 0.95), width);
        }
        context.setLineDash([]);
        this.dots(context, [a, b, c]);
        break;
      }
      case "fib_channel": {
        if (!b || !c) break;
        const dir = { x: b.x - a.x, y: b.y - a.y };
        const shift = { x: c.x - a.x, y: c.y - a.y };
        let prevSeg: [XY, XY] | null = null;
        for (const level of FIB_LEVELS) {
          const origin = { x: a.x + shift.x * level, y: a.y + shift.y * level };
          const seg = lineBounds(origin, { x: origin.x + dir.x, y: origin.y + dir.y }, true, true, width, height);
          if (prevSeg) {
            context.fillStyle = hexToRgba(drawing.color, 0.035);
            context.beginPath();
            context.moveTo(prevSeg[0].x, prevSeg[0].y);
            context.lineTo(prevSeg[1].x, prevSeg[1].y);
            context.lineTo(seg[1].x, seg[1].y);
            context.lineTo(seg[0].x, seg[0].y);
            context.closePath();
            context.fill();
          }
          context.globalAlpha = alpha(level === 0 || level === 0.5 || level === 1 ? 0.95 : 0.55);
          this.line(context, seg[0], seg[1]);
          context.globalAlpha = baseAlpha;
          if (level === 0.5 || level === 0.618 || level === 1) {
            this.labelAt(context, `${level}`, origin.x + 4, origin.y - 4, drawing.color, width);
          }
          prevSeg = seg;
        }
        context.setLineDash([]);
        this.dots(context, [a, b, c]);
        break;
      }
      case "fib_time_zone":
      case "fib_time": {
        if (!b) break;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        for (const f of FIB_TIME_MULT) {
          const x = a.x + dx * f;
          if (x < -4 || x > width + 4) continue;
          context.globalAlpha = alpha(f === 0 || f === 1 ? 0.9 : 0.5);
          this.line(context, { x, y: 0 }, { x, y: height });
          if (drawing.kind === "fib_time") {
            const y = a.y + dy * f;
            if (y >= 0 && y <= height) this.line(context, { x: 0, y }, { x: width, y });
          }
          context.globalAlpha = baseAlpha;
          this.labelAt(context, `${f}`, x + 3, 14, drawing.color, width);
        }
        context.setLineDash([]);
        this.dots(context, [a, b]);
        break;
      }
      case "fib_fan": {
        if (!b) break;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        for (const level of FIB_LEVELS) {
          const end = { x: a.x + dx, y: a.y + dy * level };
          const [s, e] = lineBounds(a, end, false, true, width, height);
          context.globalAlpha = alpha(level === 0 || level === 0.5 || level === 1 ? 0.9 : 0.5);
          this.line(context, s, e);
          context.globalAlpha = baseAlpha;
          this.labelAt(context, `${level}`, end.x + 4, end.y - 4, drawing.color, width);
        }
        context.setLineDash([]);
        this.dots(context, [a, b]);
        break;
      }
      case "fib_circles": {
        if (!b) break;
        const base = Math.hypot(b.x - a.x, b.y - a.y);
        for (const f of FIB_CIRCLE_RADII) {
          const r = base * f;
          context.globalAlpha = alpha(f === 1 ? 0.9 : 0.5);
          context.beginPath();
          context.arc(b.x, b.y, r, 0, TAU);
          context.stroke();
          context.globalAlpha = baseAlpha;
          this.labelAt(context, `${f}`, b.x + r + 3, b.y - 3, drawing.color, width);
        }
        context.setLineDash([]);
        this.dots(context, [a, b]);
        break;
      }
      case "fib_arcs": {
        if (!b) break;
        const base = Math.hypot(b.x - a.x, b.y - a.y);
        const angle = Math.atan2(b.y - a.y, b.x - a.x);
        for (const f of FIB_CIRCLE_RADII) {
          const r = base * f;
          context.globalAlpha = alpha(f === 1 ? 0.9 : 0.5);
          context.beginPath();
          context.arc(a.x, a.y, r, angle - Math.PI / 2, angle + Math.PI / 2);
          context.stroke();
          context.globalAlpha = baseAlpha;
        }
        context.setLineDash([]);
        this.dots(context, [a, b]);
        break;
      }
      case "fib_wedge": {
        if (!b) break;
        const dy = b.y - a.y;
        for (const level of FIB_LEVELS) {
          const end = { x: b.x, y: a.y + dy * level };
          context.globalAlpha = alpha(level === 0 || level === 0.5 || level === 1 ? 0.9 : 0.5);
          this.line(context, a, end);
          context.globalAlpha = baseAlpha;
          this.labelAt(context, `${level}`, end.x + 4, end.y - 4, drawing.color, width);
        }
        context.setLineDash([]);
        this.dots(context, [a, b]);
        break;
      }
      case "fib_spiral": {
        if (!b) break;
        const span = Math.hypot(b.x - a.x, b.y - a.y);
        if (span < 1) break;
        const growth = Math.exp((Math.log(1.618) / (Math.PI / 2)));
        const turns = 5 * Math.PI;
        const r0 = span / Math.pow(growth, turns);
        const phase = Math.atan2(b.y - a.y, b.x - a.x);
        context.beginPath();
        for (let i = 0; i <= 260; i += 1) {
          const theta = (i / 260) * turns;
          const r = r0 * Math.pow(growth, theta);
          const x = a.x + r * Math.cos(theta + phase);
          const y = a.y + r * Math.sin(theta + phase);
          if (i === 0) context.moveTo(x, y);
          else context.lineTo(x, y);
        }
        context.stroke();
        context.beginPath();
        context.arc(a.x, a.y, span, 0, TAU);
        context.globalAlpha = alpha(0.25);
        context.stroke();
        context.globalAlpha = baseAlpha;
        this.dots(context, [a, b]);
        break;
      }
      case "pitchfan": {
        if (!b || !c) break;
        const ang1 = Math.atan2(b.y - a.y, b.x - a.x);
        const ang2 = Math.atan2(c.y - a.y, c.x - a.x);
        const reach = Math.max(width, height, Math.hypot(b.x - a.x, b.y - a.y), Math.hypot(c.x - a.x, c.y - a.y)) * 1.5;
        for (const f of FIB_LEVELS) {
          const angle = ang1 + (ang2 - ang1) * f;
          const end = { x: a.x + Math.cos(angle) * reach, y: a.y + Math.sin(angle) * reach };
          const [s, e] = lineBounds(a, end, false, true, width, height);
          context.globalAlpha = alpha(f === 0 || f === 0.5 || f === 1 ? 0.9 : 0.5);
          this.line(context, s, e);
          context.globalAlpha = baseAlpha;
          this.labelAt(context, `${f}`, a.x + Math.cos(angle) * 90, a.y + Math.sin(angle) * 90 - 4, drawing.color, width);
        }
        context.setLineDash([]);
        this.dots(context, [a, b, c]);
        break;
      }
      case "gann_box": {
        if (!b) break;
        const left = Math.min(a.x, b.x);
        const right = Math.max(a.x, b.x);
        const top = Math.min(a.y, b.y);
        const bottom = Math.max(a.y, b.y);
        context.fillStyle = hexToRgba(drawing.color, 0.05);
        context.fillRect(left, top, right - left, bottom - top);
        context.strokeRect(left, top, right - left, bottom - top);
        context.globalAlpha = alpha(0.4);
        context.lineWidth = 1;
        for (let i = 1; i < 8; i += 1) {
          const x = left + ((right - left) * i) / 8;
          const y = top + ((bottom - top) * i) / 8;
          this.line(context, { x, y: top }, { x, y: bottom });
          this.line(context, { x: left, y }, { x: right, y });
        }
        context.globalAlpha = alpha(0.8);
        this.line(context, { x: left, y: top }, { x: right, y: bottom });
        this.line(context, { x: left, y: bottom }, { x: right, y: top });
        context.setLineDash([]);
        context.globalAlpha = baseAlpha;
        this.dots(context, [a, b]);
        break;
      }
      case "gann_square": {
        if (!b) break;
        const side = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y));
        const sx = b.x >= a.x ? 1 : -1;
        const sy = b.y >= a.y ? 1 : -1;
        const corner = { x: a.x + sx * side, y: a.y + sy * side };
        context.fillStyle = hexToRgba(drawing.color, 0.05);
        context.fillRect(Math.min(a.x, corner.x), Math.min(a.y, corner.y), side, side);
        context.strokeRect(Math.min(a.x, corner.x), Math.min(a.y, corner.y), side, side);
        context.globalAlpha = alpha(0.7);
        this.line(context, a, corner);
        this.line(context, { x: a.x + sx * side, y: a.y }, { x: a.x, y: a.y + sy * side });
        context.globalAlpha = alpha(0.4);
        for (const f of [0.25, 0.5, 0.75]) {
          const ox = a.x + sx * side * f;
          const oy = a.y + sy * side * f;
          this.line(context, { x: ox, y: a.y }, { x: ox, y: corner.y });
          this.line(context, { x: a.x, y: oy }, { x: corner.x, y: oy });
        }
        context.setLineDash([]);
        context.globalAlpha = baseAlpha;
        this.dots(context, [a, b]);
        break;
      }
      case "gann_fan": {
        if (!b) break;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        for (const ratio of GANN_RATIOS) {
          const end = { x: a.x + dx, y: a.y + dy * ratio };
          const [s, e] = lineBounds(a, end, false, true, width, height);
          context.globalAlpha = alpha(ratio === 1 ? 0.95 : 0.5);
          this.line(context, s, e);
          context.globalAlpha = baseAlpha;
          this.labelAt(context, ratioLabel(ratio), end.x + 4, end.y - 4, drawing.color, width);
        }
        context.setLineDash([]);
        this.dots(context, [a, b]);
        break;
      }
      case "parallel_channel": {
        if (!b || !c) break;
        const dir = { x: b.x - a.x, y: b.y - a.y };
        const segA = lineBounds(a, b, true, true, width, height);
        const segB = lineBounds(c, { x: c.x + dir.x, y: c.y + dir.y }, true, true, width, height);
        context.fillStyle = hexToRgba(drawing.color, 0.07);
        context.beginPath();
        context.moveTo(segA[0].x, segA[0].y);
        context.lineTo(segA[1].x, segA[1].y);
        context.lineTo(segB[1].x, segB[1].y);
        context.lineTo(segB[0].x, segB[0].y);
        context.closePath();
        context.fill();
        this.line(context, segA[0], segA[1]);
        this.line(context, segB[0], segB[1]);
        context.globalAlpha = alpha(0.6);
        this.line(context, { x: (a.x + c.x) / 2, y: (a.y + c.y) / 2 }, { x: (a.x + c.x) / 2 + dir.x, y: (a.y + c.y) / 2 + dir.y });
        context.globalAlpha = baseAlpha;
        context.setLineDash([]);
        this.dots(context, [a, b, c]);
        break;
      }
      case "flat_top_bottom": {
        if (!b || !c) break;
        const left = Math.min(a.x, b.x);
        const right = Math.max(a.x, b.x);
        const top = Math.min(a.y, c.y);
        const bottom = Math.max(a.y, c.y);
        context.fillStyle = hexToRgba(drawing.color, 0.08);
        context.fillRect(left, top, right - left, bottom - top);
        context.strokeRect(left, top, right - left, bottom - top);
        context.globalAlpha = alpha(0.9);
        context.lineWidth = 1.8;
        this.line(context, { x: left, y: a.y }, { x: right, y: a.y });
        context.lineWidth = 1.4;
        this.line(context, { x: left, y: c.y }, { x: right, y: c.y });
        context.globalAlpha = baseAlpha;
        context.setLineDash([]);
        this.dots(context, [a, b, c]);
        break;
      }
      case "disjoint_channel": {
        const d = P[3];
        if (!b || !c || !d) break;
        context.fillStyle = hexToRgba(drawing.color, 0.07);
        context.beginPath();
        context.moveTo(a.x, a.y);
        context.lineTo(b.x, b.y);
        context.lineTo(d.x, d.y);
        context.lineTo(c.x, c.y);
        context.closePath();
        context.fill();
        this.line(context, a, b);
        this.line(context, c, d);
        context.setLineDash([]);
        this.dots(context, [a, b, c, d]);
        break;
      }
      case "regression": {
        if (!b) break;
        if (this.state.isSubPane) {
          this.line(context, a, b);
          this.dots(context, [a, b]);
          break;
        }
        const subset = barsInRange(bars, drawing.points[0].time, drawing.points[1].time);
        if (subset.length < 3) {
          this.line(context, a, b);
          break;
        }
        const n = subset.length;
        const xs = subset.map((_, i) => i);
        const ys = subset.map((bar) => bar.close);
        const meanX = xs.reduce((s, x) => s + x, 0) / n;
        const meanY = ys.reduce((s, y) => s + y, 0) / n;
        let sxx = 0;
        let sxy = 0;
        for (let i = 0; i < n; i += 1) {
          sxx += (xs[i] - meanX) ** 2;
          sxy += (xs[i] - meanX) * (ys[i] - meanY);
        }
        const slope = sxx !== 0 ? sxy / sxx : 0;
        const intercept = meanY - slope * meanX;
        let sse = 0;
        for (let i = 0; i < n; i += 1) {
          const e = ys[i] - (intercept + slope * xs[i]);
          sse += e * e;
        }
        const se = n > 2 ? Math.sqrt(sse / (n - 2)) : 0;
        const left = Math.min(a.x, b.x);
        const right = Math.max(a.x, b.x);
        const priceStart = intercept;
        const priceEnd = intercept + slope * (n - 1);
        const yStart = series.priceToCoordinate(priceStart);
        const yEnd = series.priceToCoordinate(priceEnd);
        const yUpStart = series.priceToCoordinate(priceStart + 2 * se);
        const yUpEnd = series.priceToCoordinate(priceEnd + 2 * se);
        const yDownStart = series.priceToCoordinate(priceStart - 2 * se);
        const yDownEnd = series.priceToCoordinate(priceEnd - 2 * se);
        if (yStart == null || yEnd == null || yUpStart == null || yUpEnd == null || yDownStart == null || yDownEnd == null) {
          this.line(context, a, b);
          break;
        }
        context.fillStyle = hexToRgba(drawing.color, 0.07);
        context.beginPath();
        context.moveTo(left, yUpStart);
        context.lineTo(right, yUpEnd);
        context.lineTo(right, yDownEnd);
        context.lineTo(left, yDownStart);
        context.closePath();
        context.fill();
        context.globalAlpha = alpha(0.6);
        this.line(context, { x: left, y: yUpStart }, { x: right, y: yUpEnd });
        this.line(context, { x: left, y: yDownStart }, { x: right, y: yDownEnd });
        context.globalAlpha = baseAlpha;
        context.setLineDash([5, 4]);
        this.line(context, { x: left, y: yStart }, { x: right, y: yEnd });
        context.setLineDash([]);
        this.labelAt(context, `Regresión · R² ${(1 - sse / Math.max(1e-9, ys.reduce((s, y) => s + (y - meanY) ** 2, 0))).toFixed(2)}`, left + 4, Math.min(yStart, yEnd) - 6, drawing.color, width);
        break;
      }
      case "anchored_vwap": {
        if (!b) break;
        if (this.state.isSubPane) {
          this.line(context, a, b);
          this.dots(context, [a, b]);
          break;
        }
        const path = this.anchoredVwapPath(chart, series, drawing);
        if (path.length >= 2) {
          context.beginPath();
          context.moveTo(path[0].x, path[0].y);
          for (let i = 1; i < path.length; i += 1) context.lineTo(path[i].x, path[i].y);
          context.stroke();
          const last = path[path.length - 1];
          this.labelAt(context, `VWAP anclado ${fmt(this.lastAnchoredVwap)}`, last.x + 4, last.y - 6, drawing.color, width);
        }
        context.setLineDash([]);
        this.dots(context, [a, b]);
        break;
      }
      case "fixed_range_vp": {
        if (!b) break;
        if (this.state.isSubPane) {
          const left = Math.min(a.x, b.x);
          const top = Math.min(a.y, b.y);
          context.fillStyle = hexToRgba(drawing.color, 0.08);
          context.fillRect(left, top, Math.abs(b.x - a.x), Math.abs(b.y - a.y));
          context.strokeRect(left, top, Math.abs(b.x - a.x), Math.abs(b.y - a.y));
          break;
        }
        const left = Math.min(a.x, b.x);
        const right = Math.max(a.x, b.x);
        const high = Math.max(drawing.points[0].price, drawing.points[1].price);
        const low = Math.min(drawing.points[0].price, drawing.points[1].price);
        const yTop = series.priceToCoordinate(high);
        const yBottom = series.priceToCoordinate(low);
        if (yTop == null || yBottom == null || high <= low) break;
        const boxHeight = yBottom - yTop;
        const bins = 24;
        const volume = new Array<number>(bins).fill(0);
        const subset = barsInRange(bars, drawing.points[0].time, drawing.points[1].time);
        for (const bar of subset) {
          const typical = (bar.high + bar.low + bar.close) / 3;
          if (typical < low || typical > high) continue;
          const bin = Math.max(0, Math.min(bins - 1, Math.floor(((typical - low) / (high - low)) * bins)));
          volume[bin] += bar.volume > 0 ? bar.volume : 1;
        }
        const maxVolume = Math.max(...volume, 0);
        const boxWidth = right - left;
        const binHeight = boxHeight / bins;
        let pocBin = -1;
        for (let i = 0; i < bins; i += 1) {
          if (volume[i] > 0 && (pocBin < 0 || volume[i] > volume[pocBin])) pocBin = i;
        }
        if (maxVolume > 0) {
          for (let i = 0; i < bins; i += 1) {
            if (volume[i] <= 0) continue;
            const y = yBottom - (i + 1) * binHeight;
            const barWidth = (volume[i] / maxVolume) * boxWidth * 0.9;
            context.fillStyle = hexToRgba(drawing.color, i === pocBin ? 0.45 : 0.2);
            context.fillRect(left, y, barWidth, Math.max(1, binHeight - 1));
          }
          const pocPrice = low + ((pocBin + 0.5) / bins) * (high - low);
          const pocY = yBottom - (pocBin + 0.5) * binHeight;
          context.globalAlpha = alpha(0.9);
          this.line(context, { x: left, y: pocY }, { x: right, y: pocY });
          // Área de valor: 70 % del volumen repartido alrededor del POC.
          const total = volume.reduce((s, v) => s + v, 0);
          let lo = pocBin;
          let hi = pocBin;
          let acc = volume[pocBin];
          while (acc < total * 0.7 && (lo > 0 || hi < bins - 1)) {
            const up = hi < bins - 1 ? volume[hi + 1] : -1;
            const down = lo > 0 ? volume[lo - 1] : -1;
            if (up >= down) {
              hi += 1;
              acc += up;
            } else {
              lo -= 1;
              acc += down;
            }
          }
          const vahPrice = low + ((hi + 1) / bins) * (high - low);
          const valPrice = low + (lo / bins) * (high - low);
          const vahY = yBottom - (hi + 1) * binHeight;
          const valY = yBottom - lo * binHeight;
          context.globalAlpha = alpha(0.6);
          context.setLineDash([4, 4]);
          this.line(context, { x: left, y: vahY }, { x: right, y: vahY });
          this.line(context, { x: left, y: valY }, { x: right, y: valY });
          context.setLineDash([]);
          context.globalAlpha = baseAlpha;
          this.labelAt(context, `VAH ${fmt(vahPrice)}`, right - 4, vahY - 4, drawing.color, width, "right");
          this.labelAt(context, `VAL ${fmt(valPrice)}`, right - 4, valY + 12, drawing.color, width, "right");
          this.labelAt(context, `POC ${fmt(pocPrice)}`, left + 4, pocY - 4, drawing.color, width);
        }
        context.strokeRect(left, yTop, boxWidth, boxHeight);
        this.labelAt(
          context,
          `Volumen · ${fmt(high)} — ${fmt(low)}`,
          left + 4,
          yTop - 6,
          drawing.color,
          width,
        );
        context.setLineDash([]);
        break;
      }
      case "pitchfork":
      case "schiff":
      case "schiff_mod":
      case "pitchfork_inside": {
        if (!b || !c) break;
        const geo = pitchforkGeometry(drawing.kind, a, b, c);
        const segments = geo.lines.map((item) => ({
          item,
          seg: lineBounds(item.from, item.to, item.extendA, item.extendB, width, height),
        }));
        if (geo.fillBetween) {
          const [i0, i1] = geo.fillBetween;
          const s0 = segments[i0]?.seg;
          const s1 = segments[i1]?.seg;
          if (s0 && s1) {
            context.fillStyle = hexToRgba(drawing.color, 0.06);
            context.beginPath();
            context.moveTo(s0[0].x, s0[0].y);
            context.lineTo(s0[1].x, s0[1].y);
            context.lineTo(s1[1].x, s1[1].y);
            context.lineTo(s1[0].x, s1[0].y);
            context.closePath();
            context.fill();
          }
        }
        for (const { item, seg } of segments) {
          context.globalAlpha = alpha(item.strength);
          context.setLineDash(item.dashed ? [4, 4] : []);
          this.line(context, seg[0], seg[1]);
        }
        context.globalAlpha = baseAlpha;
        context.setLineDash([]);
        this.dots(context, [a, b, c]);
        break;
      }
      case "cyclic_lines":
      case "time_cycles": {
        if (!b) break;
        const dx = b.x - a.x;
        if (Math.abs(dx) < 2) break;
        const step = drawing.kind === "time_cycles" ? Math.abs(dx) : dx;
        for (let k = 0; k < 40; k += 1) {
          const x = drawing.kind === "time_cycles" ? a.x + step * k * (dx >= 0 ? 1 : -1) : a.x + step * k;
          if (x < -4 || x > width + 4) {
            if (k > 0) break;
            continue;
          }
          context.globalAlpha = alpha(drawing.kind === "time_cycles" ? Math.max(0.15, 0.95 - k * 0.08) : 0.6);
          this.line(context, { x, y: 0 }, { x, y: height });
          if (drawing.kind === "cyclic_lines") {
            this.labelAt(context, `${k + 1}`, x + 3, 14, drawing.color, width);
          }
        }
        context.setLineDash([]);
        context.globalAlpha = baseAlpha;
        this.dots(context, [a, b]);
        break;
      }
      case "sine_line": {
        if (!b) break;
        const span = b.x - a.x;
        if (Math.abs(span) < 2) break;
        const amp = b.y - a.y;
        context.beginPath();
        for (let i = 0; i <= 120; i += 1) {
          const t = i / 120;
          const x = a.x + span * t;
          const y = a.y + amp * Math.sin(t * TAU);
          if (i === 0) context.moveTo(x, y);
          else context.lineTo(x, y);
        }
        context.stroke();
        context.globalAlpha = alpha(0.45);
        this.line(context, a, b);
        context.globalAlpha = baseAlpha;
        context.setLineDash([]);
        this.dots(context, [a, b]);
        break;
      }
      case "long_position":
      case "short_position":
      case "forecast": {
        const entry = drawing.kind === "forecast" ? b : a;
        const target = drawing.kind === "forecast" ? c : b;
        const stop = drawing.kind === "forecast" ? P[3] : c;
        const entryPoint = drawing.kind === "forecast" ? drawing.points[1] : drawing.points[0];
        const targetPoint = drawing.kind === "forecast" ? drawing.points[2] : drawing.points[1];
        const stopPoint = drawing.kind === "forecast" ? drawing.points[3] : drawing.points[2];
        if (!target || !stop || !entry || !targetPoint || !stopPoint || !entryPoint) break;
        if (drawing.kind === "forecast") {
          context.setLineDash([5, 4]);
          context.globalAlpha = alpha(0.7);
          this.line(context, a, b);
          context.setLineDash([]);
          context.globalAlpha = baseAlpha;
        }
        const box = (level: XY, color: string, label: string) => {
          const left = Math.min(entry.x, level.x);
          const right = Math.max(entry.x, level.x);
          const top = Math.min(entry.y, level.y);
          const bottom = Math.max(entry.y, level.y);
          context.fillStyle = hexToRgba(color, 0.16);
          context.fillRect(left, top, right - left, bottom - top);
          context.strokeStyle = color;
          context.strokeRect(left, top, right - left, bottom - top);
          this.labelAt(context, label, right + 4, (top + bottom) / 2, color, width);
          context.strokeStyle = drawing.color;
        };
        const pctTarget = entryPoint.price !== 0 ? ((targetPoint.price - entryPoint.price) / entryPoint.price) * 100 : 0;
        const pctStop = entryPoint.price !== 0 ? ((stopPoint.price - entryPoint.price) / entryPoint.price) * 100 : 0;
        const signT = pctTarget >= 0 ? "+" : "";
        box(target, "#22C55E", `Objetivo ${fmt(targetPoint.price)} (${signT}${pctTarget.toFixed(2)}%)`);
        box(stop, "#EF4444", `Stop ${fmt(stopPoint.price)} (${pctStop.toFixed(2)}%)`);
        const risk = Math.abs(pctStop);
        const reward = Math.abs(pctTarget);
        const rr = risk > 0 ? reward / risk : 0;
        this.labelAt(context, `Entrada ${fmt(entryPoint.price)} · R:B 1:${rr.toFixed(2)}`, entry.x + 4, entry.y - 6, drawing.color, width);
        context.setLineDash([]);
        this.dots(context, [a, ...(drawing.kind === "forecast" ? P.slice(1) : [])].filter(Boolean) as XY[]);
        break;
      }
      case "head_shoulders":
      case "xabcd":
      case "cypher":
      case "abcd":
      case "triangle_pattern":
      case "three_drives":
      case "elliott_abc":
      case "elliott_impulse":
      case "elliott_wxy":
      case "elliott_wxyxz":
      case "elliott_triangle": {
        if (P.length < 2) break;
        const labels = PATTERN_LABELS[drawing.kind] ?? [];
        if (drawing.kind === "head_shoulders" && P.length >= 5) {
          const [s, e] = lineBounds(P[1], P[3], true, true, width, height);
          context.setLineDash([6, 4]);
          context.globalAlpha = alpha(0.6);
          this.line(context, s, e);
          context.setLineDash([]);
          context.globalAlpha = baseAlpha;
        } else if ((drawing.kind === "xabcd" || drawing.kind === "cypher") && P.length >= 5) {
          context.setLineDash([4, 4]);
          context.globalAlpha = alpha(0.45);
          this.line(context, P[0], P[2]);
          this.line(context, P[1], P[3]);
          context.setLineDash([]);
          context.globalAlpha = baseAlpha;
        } else if (drawing.kind === "triangle_pattern" && P.length >= 4) {
          context.setLineDash([4, 4]);
          context.globalAlpha = alpha(0.45);
          this.line(context, P[0], P[2]);
          this.line(context, P[1], P[3]);
          context.setLineDash([]);
          context.globalAlpha = baseAlpha;
        }
        context.beginPath();
        context.moveTo(P[0].x, P[0].y);
        for (let i = 1; i < P.length; i += 1) context.lineTo(P[i].x, P[i].y);
        context.stroke();
        this.dots(context, P);
        for (let i = 0; i < P.length && i < labels.length; i += 1) {
          if (!labels[i]) continue;
          const above = i % 2 === 0;
          this.labelAt(context, labels[i], P[i].x + 4, above ? P[i].y - 8 : P[i].y + 15, drawing.color, width);
        }
        break;
      }
      case "text":
      case "note":
      case "callout":
      case "price_label":
      case "price_note":
      case "arrow_marker":
      case "flag_mark":
      case "signpost": {
        const label = drawing.text?.trim() ?? "";
        if (drawing.kind === "price_label") {
          this.dots(context, [a]);
          const text = fmt(drawing.points[0].price);
          this.labelAt(context, text, width - 4, a.y < 22 ? a.y + 16 : a.y - 5, drawing.color, width, "right");
          break;
        }
        if (drawing.kind === "price_note") {
          this.dots(context, [a]);
          const text = label ? `${fmt(drawing.points[0].price)} · ${label}` : fmt(drawing.points[0].price);
          const rightSide = a.x < width - 160;
          this.labelAt(context, text, rightSide ? a.x + 8 : a.x - 8, a.y - 6, drawing.color, width, rightSide ? "left" : "right");
          break;
        }
        if (drawing.kind === "signpost") {
          this.line(context, { x: a.x, y: 0 }, { x: a.x, y: height });
          this.dots(context, [a]);
          this.labelAt(context, label || fmt(drawing.points[0].price), a.x + 4, Math.max(14, a.y - 6), drawing.color, width);
          this.labelAt(context, fmtDate(drawing.points[0].time), a.x + 4, height - 6, drawing.color, width);
          break;
        }
        if (drawing.kind === "arrow_marker") {
          context.beginPath();
          context.moveTo(a.x, a.y - 12);
          context.lineTo(a.x - 6, a.y);
          context.lineTo(a.x, a.y);
          context.lineTo(a.x + 6, a.y);
          context.closePath();
          context.fill();
          if (label) this.labelAt(context, label, a.x + 10, a.y - 6, drawing.color, width);
          break;
        }
        if (drawing.kind === "flag_mark") {
          this.line(context, { x: a.x, y: a.y }, { x: a.x, y: a.y + 18 });
          context.beginPath();
          context.moveTo(a.x, a.y);
          context.lineTo(a.x + 14, a.y + 5);
          context.lineTo(a.x, a.y + 10);
          context.closePath();
          context.fill();
          if (label) this.labelAt(context, label, a.x + 18, a.y + 4, drawing.color, width);
          break;
        }
        if (drawing.kind === "callout") {
          this.dots(context, [a]);
          context.beginPath();
          context.moveTo(a.x, a.y);
          context.lineTo(a.x + 14, a.y - 14);
          context.stroke();
          this.labelAt(context, label || "Nota", a.x + 16, a.y - 16, drawing.color, width);
          break;
        }
        if (drawing.kind === "note") {
          const text = label || "Nota";
          context.font = "500 10px 'Geist Mono Variable', ui-monospace, monospace";
          const textWidth = context.measureText(text).width;
          const boxW = textWidth + 12;
          const boxH = 22;
          context.fillStyle = hexToRgba(drawing.color, 0.22);
          context.fillRect(a.x, a.y - boxH, boxW + 8, boxH);
          context.strokeRect(a.x, a.y - boxH, boxW + 8, boxH);
          context.fillStyle = drawing.color;
          context.fillText(text, a.x + 6, a.y - 7);
          break;
        }
        // text
        this.labelAt(context, label || "Texto", a.x, a.y, drawing.color, width);
        break;
      }
    }

    context.setLineDash([]);
    context.restore();
  }
}
