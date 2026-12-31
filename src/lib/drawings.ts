import type { Drawing, DrawingKind, DrawingPoint } from "@/lib/types";

export const DRAWING_COLORS = [
  "#3B82F6",
  "#F59E0B",
  "#A78BFA",
  "#22D3EE",
  "#F472B6",
  "#22C55E",
];

export const FIB_LEVELS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1] as const;
export const FIB_EXTENSION_LEVELS = [0, 0.618, 1, 1.272, 1.618, 2.618, 3.618, 4.236] as const;

const ONE_POINT: DrawingKind[] = [
  "horizontal",
  "vertical",
  "horizontal_ray",
  "crossline",
  "text",
  "note",
  "callout",
  "price_label",
  "price_note",
  "arrow_marker",
  "flag_mark",
  "signpost",
];

const TWO_POINT: DrawingKind[] = [
  "trend",
  "linear_pencil",
  "divergence",
  "ray",
  "extended",
  "arrow",
  "info_line",
  "trend_angle",
  "rect",
  "circle",
  "ellipse",
  "fib",
  "regression",
  "anchored_vwap",
  "fib_time_zone",
  "gann_box",
  "gann_square",
  "gann_fan",
  "fib_fan",
  "fib_time",
  "fib_circles",
  "fib_arcs",
  "fib_wedge",
  "fib_spiral",
  "pitchfan",
  "cyclic_lines",
  "time_cycles",
  "sine_line",
  "price_range",
  "date_range",
  "date_price_range",
  "measure",
  "fixed_range_vp",
];

const THREE_POINT: DrawingKind[] = [
  "parallel_channel",
  "flat_top_bottom",
  "fib_extension",
  "fib_channel",
  "pitchfork",
  "schiff",
  "schiff_mod",
  "pitchfork_inside",
  "triangle",
  "curve",
  "arc",
  "long_position",
  "short_position",
  "rotated_rect",
];

const FOUR_POINT: DrawingKind[] = ["disjoint_channel", "abcd", "three_drives", "forecast", "elliott_abc"];
const FIVE_POINT: DrawingKind[] = ["xabcd", "cypher", "triangle_pattern", "head_shoulders", "elliott_wxy"];
const SIX_POINT: DrawingKind[] = ["elliott_impulse", "elliott_triangle"];
const SEVEN_POINT: DrawingKind[] = ["elliott_wxyxz"];
const MANY_POINT: DrawingKind[] = ["polyline"];
const FREEHAND: DrawingKind[] = ["brush", "highlighter"];

export const ONE_POINT_KINDS: ReadonlySet<DrawingKind> = new Set(ONE_POINT);
export const TWO_POINT_KINDS: ReadonlySet<DrawingKind> = new Set(TWO_POINT);
const DRAG_OR_CLICK_LINE_KINDS: ReadonlySet<DrawingKind> = new Set<DrawingKind>([
  "linear_pencil",
  "divergence",
]);
export const ANNOTATION_KINDS: ReadonlySet<DrawingKind> = new Set<DrawingKind>([
  "text",
  "note",
  "callout",
  "price_note",
  "flag_mark",
  "arrow_marker",
  "signpost",
]);

const ALL_KINDS: ReadonlySet<DrawingKind> = new Set<DrawingKind>([
  ...ONE_POINT,
  ...TWO_POINT,
  ...THREE_POINT,
  ...FOUR_POINT,
  ...FIVE_POINT,
  ...SIX_POINT,
  ...SEVEN_POINT,
  ...MANY_POINT,
  ...FREEHAND,
]);

/** Número de clics necesarios, "many" (polilínea, termina con doble clic) o "free" (trazo libre). */
export function drawingPointCount(kind: DrawingKind): number | "many" | "free" {
  if (MANY_POINT.includes(kind)) return "many";
  if (FREEHAND.includes(kind)) return "free";
  if (ONE_POINT.includes(kind)) return 1;
  if (TWO_POINT.includes(kind)) return 2;
  if (THREE_POINT.includes(kind)) return 3;
  if (FOUR_POINT.includes(kind)) return 4;
  if (FIVE_POINT.includes(kind)) return 5;
  if (SIX_POINT.includes(kind)) return 6;
  if (SEVEN_POINT.includes(kind)) return 7;
  return 2;
}

export function isFreehandKind(kind: DrawingKind): boolean {
  return FREEHAND.includes(kind);
}

export function isManyPointKind(kind: DrawingKind): boolean {
  return MANY_POINT.includes(kind);
}

export function isAnnotationKind(kind: DrawingKind): boolean {
  return ANNOTATION_KINDS.has(kind);
}

/** Herramientas de 2 puntos que aceptan tanto arrastre continuo como dos clics. */
export function isDragOrClickLineKind(kind: DrawingKind): boolean {
  return DRAG_OR_CLICK_LINE_KINDS.has(kind);
}

export type DivergenceKind =
  | "bullish"
  | "bearish"
  | "hidden_bullish"
  | "hidden_bearish"
  | "convergence";

export interface DivergenceClassification {
  kind: DivergenceKind;
  label: string;
  color: string;
  dashed: boolean;
}

/**
 * Clasifica la relación entre un segmento de precio y uno del oscilador entre dos velas
 * (ya ordenadas cronológicamente: 1 = anterior, 2 = posterior).
 */
export function classifyDivergence(args: {
  price1: number;
  price2: number;
  osc1: number;
  osc2: number;
  /** true cuando los anclas del precio se apoyan en mínimos; false en máximos. */
  lowSide: boolean;
}): DivergenceClassification {
  const dp = args.price2 - args.price1;
  const doVal = args.osc2 - args.osc1;
  if (dp < 0 && doVal > 0) {
    if (args.lowSide) {
      return { kind: "bullish", label: "Div. Alcista", color: "#22C55E", dashed: false };
    }
    return { kind: "hidden_bearish", label: "Div. Oculta ↓", color: "#F97316", dashed: true };
  }
  if (dp > 0 && doVal < 0) {
    if (!args.lowSide) {
      return { kind: "bearish", label: "Div. Bajista", color: "#EF4444", dashed: false };
    }
    return { kind: "hidden_bullish", label: "Div. Oculta ↑", color: "#10B981", dashed: true };
  }
  return { kind: "convergence", label: "Confirmación", color: "#A78BFA", dashed: true };
}

export function isDrawingKind(value: unknown): value is DrawingKind {
  return typeof value === "string" && ALL_KINDS.has(value as DrawingKind);
}

export function nextDrawingColor(index: number): string {
  return DRAWING_COLORS[index % DRAWING_COLORS.length];
}

/** Nivel de Fibonacci: 0 en el segundo punto (fin del impulso) y 1 en el primero. */
export function fibLevelPrice(first: number, second: number, level: number): number {
  return second + (first - second) * level;
}

function sanitizeTime(value: unknown): DrawingPoint["time"] | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  if (value && typeof value === "object") {
    const obj = value as { year?: unknown; month?: unknown; day?: unknown };
    if (
      typeof obj.year === "number" &&
      typeof obj.month === "number" &&
      typeof obj.day === "number"
    ) {
      return { year: obj.year, month: obj.month, day: obj.day };
    }
  }
  return null;
}

function sanitizePoint(value: unknown): DrawingPoint | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as { time?: unknown; price?: unknown };
  const time = sanitizeTime(raw.time);
  if (time == null) return null;
  if (typeof raw.price !== "number" || !Number.isFinite(raw.price)) return null;
  return { time, price: raw.price };
}

export function sanitizeDrawings(value: unknown): Drawing[] {
  if (!Array.isArray(value)) return [];
  const out: Drawing[] = [];
  value.slice(0, 300).forEach((raw, index) => {
    if (!raw || typeof raw !== "object") return;
    const item = raw as Partial<Drawing>;
    if (!isDrawingKind(item.kind)) return;
    if (!Array.isArray(item.points)) return;
    const points = item.points
      .map(sanitizePoint)
      .filter((point): point is DrawingPoint => point != null);
    const count = drawingPointCount(item.kind);
    const needed = typeof count === "number" ? count : 2;
    if (points.length < needed) return;
    const limit = typeof count === "number" ? count : 400;
    const color =
      typeof item.color === "string" && item.color
        ? item.color
        : nextDrawingColor(index);
    const text =
      typeof item.text === "string" && item.text.trim()
        ? item.text.trim().slice(0, 120)
        : undefined;
    const width =
      typeof item.width === "number" && Number.isFinite(item.width)
        ? Math.min(4, Math.max(1, item.width))
        : undefined;
    const pane =
      typeof item.pane === "string" && item.pane.trim() && item.pane.trim() !== "main"
        ? item.pane.trim().slice(0, 80)
        : undefined;
    const pairId =
      typeof item.pairId === "string" && item.pairId.trim()
        ? item.pairId.trim().slice(0, 80)
        : undefined;
    out.push({
      id: typeof item.id === "string" && item.id ? item.id : `drw_${index}`,
      kind: item.kind,
      points: points.slice(0, limit),
      color,
      ...(text ? { text } : {}),
      ...(width != null ? { width } : {}),
      ...(item.locked === true ? { locked: true } : {}),
      ...(item.hidden === true ? { hidden: true } : {}),
      ...(typeof item.alertId === "string" && item.alertId ? { alertId: item.alertId } : {}),
      ...(pane ? { pane } : {}),
      ...(pairId ? { pairId } : {}),
    });
  });
  return out;
}

export function sanitizeChartDrawings(value: unknown): Record<string, Drawing[]> {
  if (!value || typeof value !== "object") return {};
  const out: Record<string, Drawing[]> = {};
  for (const [key, list] of Object.entries(value as Record<string, unknown>)) {
    const drawings = sanitizeDrawings(list);
    if (drawings.length > 0) out[key] = drawings;
  }
  return out;
}
