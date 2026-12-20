import type { FredPoint } from "@/lib/types";

export const DASH = "—";

export type TenorId = "DGS3MO" | "DGS2" | "DGS10";

export interface TenorDef {
  label: "3M" | "2A" | "10A";
  id: TenorId;
}

export interface CurveRow {
  label: TenorDef["label"];
  hoy: number | null;
  mes: number | null;
  anio: number | null;
}

export interface CpiPoint {
  date: string;
  value: number;
}

export const CURVE_TENORS: readonly TenorDef[] = [
  { label: "3M", id: "DGS3MO" },
  { label: "2A", id: "DGS2" },
  { label: "10A", id: "DGS10" },
];

export function finite(value: number | null | undefined): value is number {
  return value != null && Number.isFinite(value);
}

/** Las fechas de FRED son "YYYY-MM-DD"; se interpretan como UTC. */
export function parseFredDate(date: string): number {
  const time = Date.parse(`${date}T00:00:00Z`);
  return Number.isFinite(time) ? time : Number.NaN;
}

export function sanitizeSeries(points: FredPoint[]): FredPoint[] {
  return points
    .filter((point) => typeof point.date === "string" && Number.isFinite(point.value))
    .sort((a, b) => a.date.localeCompare(b.date));
}

export function lastPoint(points: FredPoint[] | null | undefined): FredPoint | null {
  if (!points || points.length === 0) return null;
  const last = points[points.length - 1];
  return last && Number.isFinite(last.value) ? last : null;
}

export function latestDate(points: FredPoint[] | null | undefined): string | null {
  const last = lastPoint(points);
  return last ? last.date : null;
}

/** Resta meses respetando el fin de mes (31 mar − 1 mes = 28/29 feb). */
export function subtractMonths(utcMs: number, months: number): number {
  const date = new Date(utcMs);
  const first = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() - months, 1));
  const lastDay = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  const day = Math.min(date.getUTCDate(), lastDay);
  return Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), day);
}

export function closestPoint(
  points: FredPoint[] | null | undefined,
  targetMs: number,
): FredPoint | null {
  if (!points || points.length === 0) return null;
  let best: FredPoint | null = null;
  let bestDiff = Number.POSITIVE_INFINITY;
  for (const point of points) {
    const time = parseFredDate(point.date);
    if (Number.isNaN(time)) continue;
    const diff = Math.abs(time - targetMs);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = point;
    }
  }
  return best;
}

/** Valor más reciente (0) o el más cercano a N meses antes de la última observación. */
export function curveValue(points: FredPoint[] | null | undefined, monthsAgo: number): number | null {
  const last = lastPoint(points);
  if (!last) return null;
  if (monthsAgo <= 0) return last.value;
  const lastMs = parseFredDate(last.date);
  if (Number.isNaN(lastMs)) return null;
  const point = closestPoint(points, subtractMonths(lastMs, monthsAgo));
  return point ? point.value : null;
}

export function buildCurveRows(series: Partial<Record<TenorId, FredPoint[] | null>>): CurveRow[] {
  return CURVE_TENORS.map((tenor) => {
    const points = series[tenor.id] ?? null;
    return {
      label: tenor.label,
      hoy: curveValue(points, 0),
      mes: curveValue(points, 1),
      anio: curveValue(points, 12),
    };
  });
}

function monthKey(utcMs: number): string {
  const date = new Date(utcMs);
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** Variación interanual (%) de cada observación frente al mismo mes del año anterior. */
export function cpiYoy(points: FredPoint[] | null | undefined): CpiPoint[] {
  if (!points || points.length === 0) return [];
  const byMonth = new Map<string, number>();
  for (const point of points) {
    const ms = parseFredDate(point.date);
    if (Number.isNaN(ms) || !Number.isFinite(point.value) || point.value <= 0) continue;
    byMonth.set(monthKey(ms), point.value);
  }
  const out: CpiPoint[] = [];
  for (const point of points) {
    const ms = parseFredDate(point.date);
    if (Number.isNaN(ms) || !Number.isFinite(point.value) || point.value <= 0) continue;
    const prior = byMonth.get(monthKey(subtractMonths(ms, 12)));
    if (prior == null || prior <= 0) continue;
    out.push({ date: point.date, value: (point.value / prior - 1) * 100 });
  }
  return out;
}

/** Diferencial 10A–2A en puntos básicos. */
export function computeSpreadBps(tenYear: number | null, twoYear: number | null): number | null {
  if (tenYear == null || twoYear == null) return null;
  if (!Number.isFinite(tenYear) || !Number.isFinite(twoYear)) return null;
  return (tenYear - twoYear) * 100;
}

/** Porcentaje con `digits` decimales (recibe el valor ya en puntos porcentuales). */
export function fmtPercent(value: number | null | undefined, digits = 2): string {
  if (!finite(value)) return DASH;
  return new Intl.NumberFormat("es-ES", {
    style: "percent",
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value / 100);
}

export function fmtDecimal(value: number | null | undefined, digits = 2): string {
  if (!finite(value)) return DASH;
  return new Intl.NumberFormat("es-ES", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value);
}

export function fmtBps(value: number | null | undefined): string {
  if (!finite(value)) return DASH;
  const body = new Intl.NumberFormat("es-ES", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 1,
  }).format(Math.abs(value));
  const sign = value > 0 ? "+" : value < 0 ? "-" : "";
  return `${sign}${body} pb`;
}

export function fmtFredDate(date: string | null | undefined): string {
  if (!date) return DASH;
  const ms = parseFredDate(date);
  if (Number.isNaN(ms)) return DASH;
  return new Intl.DateTimeFormat("es-ES", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(ms);
}

export function fmtMonthLabel(date: string): string {
  const ms = parseFredDate(date);
  if (Number.isNaN(ms)) return date;
  return new Intl.DateTimeFormat("es-ES", {
    month: "short",
    year: "2-digit",
    timeZone: "UTC",
  }).format(ms);
}

export const SERIES_IDS = ["DGS10", "DGS2", "DGS3MO", "DFF", "CPIAUCSL", "UNRATE"] as const;
export type SeriesId = (typeof SERIES_IDS)[number];
export type SeriesMap = Record<SeriesId, FredPoint[] | null>;

export interface MacroDerived {
  dff: number | null;
  unrate: number | null;
  recentCpi: CpiPoint[];
  latestCpi: CpiPoint | null;
  curve: CurveRow[];
  spread: number | null;
  observation: string | null;
}

export function emptySeries(): SeriesMap {
  return { DGS10: null, DGS2: null, DGS3MO: null, DFF: null, CPIAUCSL: null, UNRATE: null };
}

export function deriveMacro(series: SeriesMap): MacroDerived {
  const dff = lastPoint(series.DFF);
  const unrate = lastPoint(series.UNRATE);
  const dgs10 = lastPoint(series.DGS10);
  const dgs2 = lastPoint(series.DGS2);
  const recentCpi = cpiYoy(series.CPIAUCSL).slice(-12);
  const dates = SERIES_IDS.map((id) => latestDate(series[id])).filter(
    (date): date is string => date != null,
  );
  return {
    dff: dff ? dff.value : null,
    unrate: unrate ? unrate.value : null,
    recentCpi,
    latestCpi: recentCpi[recentCpi.length - 1] ?? null,
    curve: buildCurveRows(series),
    spread: computeSpreadBps(dgs10 ? dgs10.value : null, dgs2 ? dgs2.value : null),
    observation: dates.length > 0 ? dates.reduce((a, b) => (a > b ? a : b)) : null,
  };
}
