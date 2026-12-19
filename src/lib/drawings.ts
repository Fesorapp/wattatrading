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

export const TWO_POINT_KINDS: ReadonlySet<DrawingKind> = new Set<DrawingKind>([
  "trend",
  "rect",
  "fib",
]);

export function isDrawingKind(value: unknown): value is DrawingKind {
  return (
    value === "trend" ||
    value === "horizontal" ||
    value === "vertical" ||
    value === "rect" ||
    value === "fib"
  );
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
  value.slice(0, 200).forEach((raw, index) => {
    if (!raw || typeof raw !== "object") return;
    const item = raw as Partial<Drawing>;
    if (!isDrawingKind(item.kind)) return;
    if (!Array.isArray(item.points)) return;
    const points = item.points
      .map(sanitizePoint)
      .filter((point): point is DrawingPoint => point != null);
    const needed = TWO_POINT_KINDS.has(item.kind) ? 2 : 1;
    if (points.length < needed) return;
    const color =
      typeof item.color === "string" && item.color
        ? item.color
        : nextDrawingColor(index);
    out.push({
      id: typeof item.id === "string" && item.id ? item.id : `drw_${index}`,
      kind: item.kind,
      points: points.slice(0, 2),
      color,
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
