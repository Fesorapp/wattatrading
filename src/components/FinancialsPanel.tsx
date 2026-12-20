import * as React from "react";
import {
  AlertTriangle,
  BarChart3,
  Inbox,
  RefreshCw,
} from "lucide-react";
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import type {
  EarningsSurprise,
  FinancialPeriod,
  Financials,
  RecommendationTrend,
} from "@/lib/types";
import { cn } from "@/lib/utils";

export interface FinancialsPanelProps {
  symbol: string;
  name?: string;
  className?: string;
}

type Mode = "quarterly" | "annual";
type MetricKey = "revenue" | "netIncome" | "eps" | "freeCashFlow";
type RecommendationKey = "strongBuy" | "buy" | "hold" | "sell" | "strongSell";

const DASH = "—";
const METRIC_KEYS: MetricKey[] = ["revenue", "netIncome", "eps", "freeCashFlow"];

const FMT_0 = new Intl.NumberFormat("es-ES", { maximumFractionDigits: 0 });
const FMT_1 = new Intl.NumberFormat("es-ES", { maximumFractionDigits: 1 });
const FMT_2 = new Intl.NumberFormat("es-ES", { maximumFractionDigits: 2 });
const DATE_FORMAT = new Intl.DateTimeFormat("es-ES", {
  day: "2-digit",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

function numOrNull(value: number | null | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** Número compacto en es-ES con sufijos K/M/B/T (mismo criterio que DataPlot). */
function fmtCompact(value: number | null | undefined): string {
  const n = numOrNull(value);
  if (n == null) return DASH;
  const abs = Math.abs(n);
  const units: Array<[number, string]> = [
    [1e12, "T"],
    [1e9, "B"],
    [1e6, "M"],
    [1e3, "K"],
  ];
  for (const [factor, suffix] of units) {
    if (abs >= factor) {
      const scaled = n / factor;
      const digits = Math.abs(scaled) >= 100 ? 0 : Math.abs(scaled) >= 10 ? 1 : 2;
      const formatter = digits === 0 ? FMT_0 : digits === 1 ? FMT_1 : FMT_2;
      return `${formatter.format(scaled)} ${suffix}`;
    }
  }
  return FMT_2.format(n);
}

function fmtFixed(value: number | null | undefined, digits: number, signed = false): string {
  const n = numOrNull(value);
  if (n == null) return DASH;
  const abs = new Intl.NumberFormat("es-ES", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(Math.abs(n));
  if (!signed) return n < 0 ? `-${abs}` : abs;
  const sign = n > 0 ? "+" : n < 0 ? "-" : "";
  return `${sign}${abs}`;
}

function fmtSignedPct(value: number | null | undefined, digits = 1): string {
  const text = fmtFixed(value, digits, true);
  return text === DASH ? DASH : `${text}%`;
}

function fmtEps(value: number | null | undefined): string {
  return fmtFixed(value, 2);
}

function fmtPrice(value: number | null | undefined): string {
  const n = numOrNull(value);
  if (n == null) return DASH;
  return fmtFixed(n, Math.abs(n) >= 1 ? 2 : 4);
}

function fmtFull(value: number | null | undefined): string | undefined {
  const n = numOrNull(value);
  if (n == null) return undefined;
  return fmtFixed(n, Math.abs(n) >= 1 ? 2 : 4);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

interface DateParts {
  year: number;
  month: number;
  day: number;
  time: number;
}

function parseDateParts(date: string): DateParts | null {
  const raw = typeof date === "string" ? date.trim() : "";
  if (!raw) return null;
  const match = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(raw);
  if (match) {
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      const time = Date.UTC(year, month - 1, day);
      if (Number.isFinite(time)) return { year, month, day, time };
    }
  }
  const time = Date.parse(raw);
  if (!Number.isFinite(time)) return null;
  const parsed = new Date(time);
  return {
    year: parsed.getUTCFullYear(),
    month: parsed.getUTCMonth() + 1,
    day: parsed.getUTCDate(),
    time,
  };
}

function fmtDate(date: string): string {
  const parts = parseDateParts(date);
  if (!parts) return date || DASH;
  return DATE_FORMAT.format(new Date(parts.time));
}

function periodLabel(date: string, mode: Mode): string {
  const parts = parseDateParts(date);
  if (!parts) return date || DASH;
  if (mode === "annual") return String(parts.year);
  const quarter = Math.min(4, Math.max(1, Math.ceil(parts.month / 3)));
  return `T${quarter} ${parts.year}`;
}

interface DatedPeriod {
  period: FinancialPeriod;
  date: string;
  label: string;
  year: number | null;
  month: number | null;
  time: number;
}

function buildPeriods(list: FinancialPeriod[], mode: Mode): DatedPeriod[] {
  const out: DatedPeriod[] = [];
  for (const period of Array.isArray(list) ? list : []) {
    if (!period || typeof period.date !== "string") continue;
    const parts = parseDateParts(period.date);
    out.push({
      period,
      date: period.date,
      label: periodLabel(period.date, mode),
      year: parts?.year ?? null,
      month: parts?.month ?? null,
      time: parts?.time ?? Number.NEGATIVE_INFINITY,
    });
  }
  out.sort((a, b) => (a.time === b.time ? 0 : a.time < b.time ? 1 : -1));
  return out;
}

function findHomolog(entry: DatedPeriod, all: DatedPeriod[], mode: Mode): DatedPeriod | null {
  const year = entry.year;
  if (year == null) return null;
  const candidates = all.filter((item) => item !== entry && item.year === year - 1);
  if (candidates.length === 0) return null;
  if (mode === "quarterly") {
    if (entry.month == null) return null;
    return candidates.find((item) => item.month === entry.month) ?? null;
  }
  let best: DatedPeriod | null = null;
  for (const candidate of candidates) {
    if (!best) {
      best = candidate;
      continue;
    }
    if (entry.month != null && candidate.month != null && best.month != null) {
      if (Math.abs(candidate.month - entry.month) < Math.abs(best.month - entry.month)) {
        best = candidate;
      }
    }
  }
  return best;
}

function yoyPct(current: number | null, prior: number | null): number | null {
  if (current == null || prior == null || prior === 0) return null;
  const change = ((current - prior) / Math.abs(prior)) * 100;
  return Number.isFinite(change) ? change : null;
}

function yoyTone(value: number | null): string {
  if (value == null || value === 0) return "text-muted";
  return value > 0 ? "text-up" : "text-down";
}

interface PeriodRow {
  key: string;
  label: string;
  date: string;
  values: Record<MetricKey, number | null>;
  yoy: Record<MetricKey, number | null>;
}

function buildRows(entries: DatedPeriod[], mode: Mode): PeriodRow[] {
  return entries.map((entry, index) => {
    const homolog = findHomolog(entry, entries, mode);
    const values: Record<MetricKey, number | null> = {
      revenue: null,
      netIncome: null,
      eps: null,
      freeCashFlow: null,
    };
    const yoy: Record<MetricKey, number | null> = {
      revenue: null,
      netIncome: null,
      eps: null,
      freeCashFlow: null,
    };
    for (const metric of METRIC_KEYS) {
      const current = numOrNull(entry.period[metric]);
      const prior = homolog ? numOrNull(homolog.period[metric]) : null;
      values[metric] = current;
      yoy[metric] = yoyPct(current, prior);
    }
    return {
      key: `${entry.date}#${index}`,
      label: entry.label,
      date: entry.date,
      values,
      yoy,
    };
  });
}

const METRIC_COLUMNS: Array<{ key: MetricKey; label: string; compact: boolean }> = [
  { key: "revenue", label: "Ingresos", compact: true },
  { key: "netIncome", label: "Beneficio neto", compact: true },
  { key: "eps", label: "EPS diluido", compact: false },
  { key: "freeCashFlow", label: "Flujo de caja libre", compact: true },
];

function MetricCell({
  value,
  yoy,
  compact,
}: {
  value: number | null;
  yoy: number | null;
  compact: boolean;
}): React.ReactElement {
  return (
    <td className="px-2 py-2 text-right align-top">
      <div
        className="num text-[11.5px] font-medium text-fg"
        title={compact ? fmtFull(value) : undefined}
      >
        {compact ? fmtCompact(value) : fmtEps(value)}
      </div>
      <div className="mt-0.5 text-[10px]">
        {yoy == null ? (
          <span className="num text-dim">{DASH}</span>
        ) : (
          <span className="inline-flex items-center justify-end gap-1">
            <span className="text-dim">a/a</span>
            <span className={cn("num font-medium", yoyTone(yoy))}>
              {fmtSignedPct(yoy, 1)}
            </span>
          </span>
        )}
      </div>
    </td>
  );
}

function PeriodsTable({ rows }: { rows: PeriodRow[] }): React.ReactElement {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[560px] border-collapse text-[11.5px]">
        <caption className="sr-only">
          Resumen financiero por periodo con variación interanual
        </caption>
        <thead>
          <tr className="border-b border-line text-[10px] uppercase tracking-[0.08em] text-dim">
            <th scope="col" className="px-2 pb-1.5 text-left font-medium">
              Periodo
            </th>
            {METRIC_COLUMNS.map((column) => (
              <th key={column.key} scope="col" className="px-2 pb-1.5 text-right font-medium">
                {column.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key} className="border-b border-line/60 last:border-b-0">
              <th scope="row" className="whitespace-nowrap px-2 py-2 text-left align-top">
                <span className="num text-[11.5px] font-medium text-fg">{row.label}</span>
                <span className="mt-0.5 block text-[10px] text-dim">{fmtDate(row.date)}</span>
              </th>
              {METRIC_COLUMNS.map((column) => (
                <MetricCell
                  key={column.key}
                  value={row.values[column.key]}
                  yoy={row.yoy[column.key]}
                  compact={column.compact}
                />
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

interface ChartPoint {
  label: string;
  revenue: number | null;
  netIncome: number | null;
}

function FinancialsChart({ rows }: { rows: PeriodRow[] }): React.ReactElement {
  const data = React.useMemo<ChartPoint[]>(
    () =>
      [...rows].reverse().map((row) => ({
        label: row.label,
        revenue: row.values.revenue,
        netIncome: row.values.netIncome,
      })),
    [rows],
  );
  const hasRevenue = data.some((point) => point.revenue != null);
  const hasNetIncome = data.some((point) => point.netIncome != null);

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10.5px] text-muted">
        <span className="inline-flex items-center gap-1.5">
          <span
            className="h-2 w-2 rounded-[2px]"
            style={{ backgroundColor: "var(--brand)" }}
            aria-hidden="true"
          />
          Ingresos
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span
            className="h-0.5 w-3 rounded-full"
            style={{ backgroundColor: "var(--up)" }}
            aria-hidden="true"
          />
          Beneficio neto
        </span>
      </div>
      {hasRevenue || hasNetIncome ? (
        <div className="w-full" style={{ height: 220 }}>
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={data} margin={{ top: 6, right: 0, bottom: 0, left: 0 }}>
              <CartesianGrid stroke="var(--line)" strokeOpacity={0.75} vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fill: "var(--muted)", fontSize: 10 }}
                tickLine={false}
                axisLine={{ stroke: "var(--line)" }}
                minTickGap={18}
                interval="preserveStartEnd"
                tickMargin={6}
              />
              <YAxis
                yAxisId="revenue"
                tickFormatter={(value) => fmtCompact(Number(value))}
                tick={{ fill: "var(--muted)", fontSize: 10 }}
                tickLine={false}
                axisLine={false}
                width={54}
              />
              <YAxis
                yAxisId="netIncome"
                orientation="right"
                tickFormatter={(value) => fmtCompact(Number(value))}
                tick={{ fill: "var(--muted)", fontSize: 10 }}
                tickLine={false}
                axisLine={false}
                width={50}
              />
              <Tooltip
                isAnimationActive={false}
                cursor={{ fill: "var(--line)", fillOpacity: 0.35 }}
                content={({ active, payload }) => {
                  if (!active || !payload || payload.length === 0) return null;
                  const point = payload[0]?.payload as ChartPoint | undefined;
                  if (!point) return null;
                  return (
                    <div className="rounded-[8px] border border-line-strong bg-panel-3 px-2.5 py-1.5 text-[11.5px] shadow-[0_12px_32px_-12px_rgba(0,0,0,0.85)]">
                      <div className="text-[10.5px] text-muted">{point.label}</div>
                      <div className="mt-0.5 flex items-center gap-1.5">
                        <span
                          className="h-2 w-2 rounded-[2px]"
                          style={{ backgroundColor: "var(--brand)" }}
                          aria-hidden="true"
                        />
                        <span className="text-muted">Ingresos</span>
                        <span className="num ml-auto pl-3 font-medium text-fg">
                          {fmtCompact(point.revenue)}
                        </span>
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5">
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: "var(--up)" }}
                          aria-hidden="true"
                        />
                        <span className="text-muted">Beneficio neto</span>
                        <span className="num ml-auto pl-3 font-medium text-fg">
                          {fmtCompact(point.netIncome)}
                        </span>
                      </div>
                    </div>
                  );
                }}
              />
              {hasRevenue ? (
                <Bar
                  yAxisId="revenue"
                  dataKey="revenue"
                  name="Ingresos"
                  fill="var(--brand)"
                  fillOpacity={0.55}
                  radius={[3, 3, 0, 0]}
                  maxBarSize={34}
                  isAnimationActive={false}
                />
              ) : null}
              {hasNetIncome ? (
                <Line
                  yAxisId="netIncome"
                  type="monotone"
                  dataKey="netIncome"
                  name="Beneficio neto"
                  stroke="var(--up)"
                  strokeWidth={1.75}
                  dot={{ r: 2.5, fill: "var(--up)", stroke: "var(--panel)", strokeWidth: 1 }}
                  activeDot={{ r: 3.5, fill: "var(--up)", stroke: "var(--panel)", strokeWidth: 1 }}
                  connectNulls={false}
                  isAnimationActive={false}
                />
              ) : null}
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <div className="flex h-[120px] w-full items-center justify-center rounded-[10px] border border-line bg-panel px-4 text-center text-[12px] text-dim">
          Sin datos de ingresos ni beneficio neto para graficar.
        </div>
      )}
    </div>
  );
}

interface SurpriseRow {
  key: string;
  date: string;
  actual: number | null;
  estimate: number | null;
  pct: number | null;
  time: number;
}

function buildSurpriseRows(items: EarningsSurprise[]): SurpriseRow[] {
  const rows: SurpriseRow[] = [];
  items.forEach((item, index) => {
    if (!item || typeof item.date !== "string") return;
    const actual = numOrNull(item.actual);
    const estimate = numOrNull(item.estimate);
    let pct = numOrNull(item.surprisePct);
    if (pct == null && actual != null && estimate != null && estimate !== 0) {
      const computed = ((actual - estimate) / Math.abs(estimate)) * 100;
      pct = Number.isFinite(computed) ? computed : null;
    }
    const parts = parseDateParts(item.date);
    rows.push({
      key: `${item.date}#${index}`,
      date: item.date,
      actual,
      estimate,
      pct,
      time: parts?.time ?? Number.NEGATIVE_INFINITY,
    });
  });
  rows.sort((a, b) => (a.time === b.time ? 0 : a.time < b.time ? 1 : -1));
  return rows;
}

function surpriseTone(pct: number | null): string {
  if (pct == null || pct === 0) return "border-line bg-white/[0.04] text-muted";
  return pct > 0 ? "border-up/25 bg-up/10 text-up" : "border-down/25 bg-down/10 text-down";
}

function SurprisesTable({ items }: { items: EarningsSurprise[] }): React.ReactElement {
  const rows = React.useMemo(() => buildSurpriseRows(items), [items]);
  if (rows.length === 0) {
    return <p className="text-[11.5px] text-dim">Sin sorpresas de resultados registradas.</p>;
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[380px] border-collapse text-[11.5px]">
        <caption className="sr-only">EPS estimado frente a EPS real por fecha</caption>
        <thead>
          <tr className="border-b border-line text-[10px] uppercase tracking-[0.08em] text-dim">
            <th scope="col" className="px-2 pb-1.5 text-left font-medium">
              Fecha
            </th>
            <th scope="col" className="px-2 pb-1.5 text-right font-medium">
              EPS estimado
            </th>
            <th scope="col" className="px-2 pb-1.5 text-right font-medium">
              EPS real
            </th>
            <th scope="col" className="px-2 pb-1.5 text-right font-medium">
              Sorpresa
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key} className="border-b border-line/60 last:border-b-0">
              <th
                scope="row"
                className="num whitespace-nowrap px-2 py-1.5 text-left font-medium text-fg"
              >
                {fmtDate(row.date)}
              </th>
              <td className="num px-2 py-1.5 text-right text-muted">{fmtEps(row.estimate)}</td>
              <td className="num px-2 py-1.5 text-right text-fg">{fmtEps(row.actual)}</td>
              <td className="px-2 py-1.5 text-right">
                <span
                  className={cn(
                    "num inline-flex min-w-[64px] justify-center rounded-[6px] border px-1.5 py-0.5 text-[10.5px] font-medium",
                    surpriseTone(row.pct),
                  )}
                >
                  {row.pct == null ? DASH : fmtSignedPct(row.pct, 1)}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

interface RecommendationRow {
  key: string;
  period: string;
  strongBuy: number;
  buy: number;
  hold: number;
  sell: number;
  strongSell: number;
  total: number;
}

function safeCount(value: number | null | undefined): number {
  const n = numOrNull(value);
  return n == null ? 0 : Math.max(0, Math.round(n));
}

function buildRecommendationRows(items: RecommendationTrend[]): RecommendationRow[] {
  const rows: RecommendationRow[] = [];
  items.forEach((item, index) => {
    if (!item) return;
    const strongBuy = safeCount(item.strongBuy);
    const buy = safeCount(item.buy);
    const hold = safeCount(item.hold);
    const sell = safeCount(item.sell);
    const strongSell = safeCount(item.strongSell);
    const rawPeriod = typeof item.period === "string" ? item.period.trim() : "";
    const period = rawPeriod || DASH;
    rows.push({
      key: `${period}#${index}`,
      period,
      strongBuy,
      buy,
      hold,
      sell,
      strongSell,
      total: strongBuy + buy + hold + sell + strongSell,
    });
  });
  return rows;
}

const RECOMMENDATION_SEGMENTS: Array<{
  key: RecommendationKey;
  label: string;
  short: string;
  color: string;
  opacity: number;
}> = [
  { key: "strongBuy", label: "Compra fuerte", short: "F. compra", color: "var(--up)", opacity: 1 },
  { key: "buy", label: "Compra", short: "Compra", color: "var(--up)", opacity: 0.55 },
  { key: "hold", label: "Mantener", short: "Mantener", color: "var(--muted)", opacity: 0.6 },
  { key: "sell", label: "Venta", short: "Venta", color: "var(--down)", opacity: 0.55 },
  {
    key: "strongSell",
    label: "Venta fuerte",
    short: "V. fuerte",
    color: "var(--down)",
    opacity: 1,
  },
];

function countTone(key: RecommendationKey, count: number): string {
  if (count === 0) return "text-dim";
  if (key === "strongBuy" || key === "buy") return "text-up";
  if (key === "sell" || key === "strongSell") return "text-down";
  return "text-muted";
}

function RecommendationsTable({ items }: { items: RecommendationTrend[] }): React.ReactElement {
  const rows = React.useMemo(() => buildRecommendationRows(items), [items]);
  if (rows.length === 0) {
    return <p className="text-[11.5px] text-dim">Sin recomendaciones de analistas disponibles.</p>;
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[600px] border-collapse text-[11px]">
        <caption className="sr-only">Recomendaciones de analistas por periodo</caption>
        <thead>
          <tr className="border-b border-line text-[10px] uppercase tracking-[0.08em] text-dim">
            <th scope="col" className="px-2 pb-1.5 text-left font-medium">
              Periodo
            </th>
            <th scope="col" className="px-2 pb-1.5 text-left font-medium">
              Distribución
            </th>
            {RECOMMENDATION_SEGMENTS.map((segment) => (
              <th
                key={segment.key}
                scope="col"
                title={segment.label}
                className="px-2 pb-1.5 text-right font-medium"
              >
                {segment.short}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key} className="border-b border-line/60 last:border-b-0">
              <th
                scope="row"
                className="whitespace-nowrap px-2 py-1.5 text-left font-medium text-fg"
              >
                {row.period}
              </th>
              <td className="px-2 py-1.5">
                {row.total > 0 ? (
                  <div className="flex h-2 min-w-[120px] overflow-hidden rounded-full border border-line bg-panel">
                    {RECOMMENDATION_SEGMENTS.map((segment) => {
                      const count = row[segment.key];
                      if (count <= 0) return null;
                      return (
                        <span
                          key={segment.key}
                          title={`${segment.label}: ${count}`}
                          style={{
                            width: `${(count / row.total) * 100}%`,
                            backgroundColor: segment.color,
                            opacity: segment.opacity,
                          }}
                        />
                      );
                    })}
                  </div>
                ) : (
                  <span className="text-[10.5px] text-dim">Sin analistas</span>
                )}
              </td>
              {RECOMMENDATION_SEGMENTS.map((segment) => {
                const count = row[segment.key];
                return (
                  <td
                    key={segment.key}
                    className={cn("num px-2 py-1.5 text-right", countTone(segment.key, count))}
                  >
                    {count}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

type Targets = NonNullable<Financials["targets"]>;

function clampPct(value: number): number {
  return Math.min(100, Math.max(0, value));
}

function TargetsView({ targets }: { targets: Targets }): React.ReactElement | null {
  const lowRaw = numOrNull(targets.low);
  const highRaw = numOrNull(targets.high);
  if (lowRaw == null && highRaw == null) return null;
  const lo = lowRaw != null && highRaw != null ? Math.min(lowRaw, highRaw) : (lowRaw ?? highRaw ?? 0);
  const hi = lowRaw != null && highRaw != null ? Math.max(lowRaw, highRaw) : (lowRaw ?? highRaw ?? 0);
  const midRaw = numOrNull(targets.median);
  const mid = midRaw != null ? Math.min(hi, Math.max(lo, midRaw)) : (lo + hi) / 2;
  const current = numOrNull(targets.current);
  const rawMin = Math.min(lo, mid, current ?? lo);
  const rawMax = Math.max(hi, mid, current ?? hi);
  const pad = rawMax > rawMin ? 0 : Math.max(Math.abs(rawMin) * 0.05, 1);
  const domainMin = rawMin - pad;
  const domainMax = rawMax + pad;
  const span = domainMax - domainMin;
  const pos = (value: number): number => clampPct(((value - domainMin) / span) * 100);
  const loPos = pos(lo);
  const hiPos = pos(hi);
  const midPos = pos(mid);
  const currentPos = current != null ? pos(current) : null;

  return (
    <div className="flex flex-col gap-3">
      <div
        role="img"
        aria-label={`Rango de objetivos: mínimo ${fmtPrice(lo)}, medio ${fmtPrice(mid)}, máximo ${fmtPrice(hi)}${
          current != null ? `, precio actual ${fmtPrice(current)}` : ""
        }`}
        className="relative mx-1.5 h-2 rounded-full border border-line bg-panel"
      >
        <div
          className="absolute top-0 h-full rounded-full"
          style={{
            left: `${loPos}%`,
            width: `${Math.max(0, hiPos - loPos)}%`,
            backgroundColor: "var(--brand)",
            opacity: 0.35,
          }}
          aria-hidden="true"
        />
        <span
          className="absolute top-1/2 h-3.5 w-0.5 -translate-x-1/2 -translate-y-1/2 rounded-full"
          style={{ left: `${midPos}%`, backgroundColor: "var(--fg)" }}
          aria-hidden="true"
        />
        {current != null && currentPos != null ? (
          <span
            className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-panel"
            style={{ left: `${currentPos}%`, backgroundColor: "var(--brand)" }}
            aria-hidden="true"
          />
        ) : null}
      </div>
      <div className="grid grid-cols-3 gap-2 text-[10.5px]">
        <div>
          <div className="text-dim">Mínimo</div>
          <div className="num text-[12px] font-medium text-fg">{fmtPrice(lo)}</div>
        </div>
        <div className="text-center">
          <div className="text-dim">Medio</div>
          <div className="num text-[12px] font-medium text-fg">{fmtPrice(mid)}</div>
        </div>
        <div className="text-right">
          <div className="text-dim">Máximo</div>
          <div className="num text-[12px] font-medium text-fg">{fmtPrice(hi)}</div>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10.5px] text-muted">
        <span className="inline-flex items-center gap-1.5">
          <span
            className="h-1 w-3 rounded-full"
            style={{ backgroundColor: "var(--brand)", opacity: 0.45 }}
            aria-hidden="true"
          />
          Rango objetivo
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span
            className="h-2.5 w-0.5 rounded-full"
            style={{ backgroundColor: "var(--fg)" }}
            aria-hidden="true"
          />
          Mediana
        </span>
        {current != null ? (
          <span className="inline-flex items-center gap-1.5">
            <span
              className="h-2.5 w-2.5 rounded-full border border-panel"
              style={{ backgroundColor: "var(--brand)" }}
              aria-hidden="true"
            />
            Precio actual:
            <span className="num font-medium text-fg">{fmtPrice(current)}</span>
          </span>
        ) : null}
      </div>
    </div>
  );
}

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <section className="rounded-[10px] border border-line bg-panel-2 p-3" aria-label={title}>
      <h3 className="mb-2 text-[10.5px] font-semibold uppercase tracking-[0.1em] text-muted">
        {title}
      </h3>
      {children}
    </section>
  );
}

function LoadingView(): React.ReactElement {
  return (
    <div
      className="flex flex-col gap-3"
      aria-busy="true"
      aria-label="Cargando datos financieros"
    >
      <div className="flex gap-2">
        <Skeleton className="h-6 w-28 rounded-[8px]" />
        <Skeleton className="h-6 w-20 rounded-[8px]" />
      </div>
      <div className="rounded-[10px] border border-line bg-panel-2 p-3">
        <Skeleton className="h-3 w-36" />
        {Array.from({ length: 5 }).map((_, index) => (
          <div key={index} className="mt-2.5 flex gap-3">
            <Skeleton className="h-3 w-16 shrink-0" />
            <Skeleton className="h-3 flex-1" />
            <Skeleton className="h-3 flex-1" />
            <Skeleton className="h-3 flex-1" />
            <Skeleton className="h-3 flex-1" />
          </div>
        ))}
      </div>
      <Skeleton className="h-[220px] w-full rounded-[10px]" />
      <div className="grid gap-3 sm:grid-cols-2">
        <Skeleton className="h-28 w-full rounded-[10px]" />
        <Skeleton className="h-28 w-full rounded-[10px]" />
      </div>
    </div>
  );
}

function isEmptyFinancials(data: Financials): boolean {
  const annual = Array.isArray(data.annual) ? data.annual : [];
  const quarterly = Array.isArray(data.quarterly) ? data.quarterly : [];
  const surprises = Array.isArray(data.earningsSurprises) ? data.earningsSurprises : [];
  const recommendations = Array.isArray(data.recommendations) ? data.recommendations : [];
  const targets = data.targets ?? null;
  const hasTargets =
    targets != null && (numOrNull(targets.low) != null || numOrNull(targets.high) != null);
  return (
    annual.length === 0 &&
    quarterly.length === 0 &&
    surprises.length === 0 &&
    recommendations.length === 0 &&
    !hasTargets
  );
}

function FinancialsContent({ data }: { data: Financials }): React.ReactElement {
  const surprises = Array.isArray(data.earningsSurprises) ? data.earningsSurprises : [];
  const recommendations = Array.isArray(data.recommendations) ? data.recommendations : [];
  const targets = data.targets ?? null;

  const [pick, setPick] = React.useState<Mode>("quarterly");
  const hasQuarterly = Array.isArray(data.quarterly) && data.quarterly.length > 0;
  const hasAnnual = Array.isArray(data.annual) && data.annual.length > 0;
  const both = hasQuarterly && hasAnnual;
  const mode: Mode = both ? pick : hasQuarterly ? "quarterly" : "annual";

  const entries = React.useMemo(() => {
    const source = mode === "quarterly" ? data.quarterly : data.annual;
    return buildPeriods(Array.isArray(source) ? source : [], mode);
  }, [mode, data.annual, data.quarterly]);
  const rows = React.useMemo(() => buildRows(entries, mode), [entries, mode]);

  const hasTargets =
    targets != null && (numOrNull(targets.low) != null || numOrNull(targets.high) != null);

  // `Financials` no expone historial de P/E; al no haber datos de P/E, esa sección se omite.
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pr-0.5">
      {both ? (
        <div
          className="flex items-center gap-0.5 self-start rounded-[9px] border border-line bg-panel-2 p-0.5"
          role="group"
          aria-label="Periodicidad de los datos"
        >
          {(["quarterly", "annual"] as const).map((option) => {
            const active = mode === option;
            return (
              <button
                key={option}
                type="button"
                onClick={() => setPick(option)}
                aria-pressed={active}
                className={cn(
                  "focus-ring rounded-[7px] px-2.5 py-1 text-[11px] font-medium transition-colors",
                  active
                    ? "bg-brand/15 text-fg ring-1 ring-brand/40"
                    : "text-muted hover:text-fg",
                )}
              >
                {option === "quarterly" ? "Trimestral" : "Anual"}
              </button>
            );
          })}
        </div>
      ) : null}

      {rows.length > 0 ? (
        <>
          <Section title={`Resumen ${mode === "quarterly" ? "trimestral" : "anual"}`}>
            <PeriodsTable rows={rows} />
          </Section>
          <Section title="Ingresos y beneficio neto">
            <FinancialsChart rows={rows} />
          </Section>
        </>
      ) : null}

      {surprises.length > 0 ? (
        <Section title="Sorpresas de resultados">
          <SurprisesTable items={surprises} />
        </Section>
      ) : null}

      {recommendations.length > 0 ? (
        <Section title="Recomendaciones de analistas">
          <RecommendationsTable items={recommendations} />
        </Section>
      ) : null}

      {hasTargets && targets != null ? (
        <Section title="Rango de objetivos de precio">
          <TargetsView targets={targets} />
        </Section>
      ) : null}
    </div>
  );
}

export function FinancialsPanel({
  symbol,
  name,
  className,
}: FinancialsPanelProps): React.ReactElement {
  const ticker = symbol.trim();
  const [reloadToken, setReloadToken] = React.useState(0);
  const requestKey = `${ticker}#${reloadToken}`;
  const [result, setResult] = React.useState<{ key: string; data: Financials } | null>(null);
  const [failure, setFailure] = React.useState<{ key: string; message: string } | null>(null);

  // Carga cancelable; el estado mostrado se deriva de la clave de la petición vigente.
  React.useEffect(() => {
    if (!ticker) return;
    let cancelled = false;
    const key = `${ticker}#${reloadToken}`;
    api
      .fetchFinancials(ticker)
      .then((data) => {
        if (cancelled) return;
        setResult({ key, data });
        setFailure(null);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setFailure({ key, message: errorMessage(error) });
      });
    return () => {
      cancelled = true;
    };
  }, [ticker, reloadToken]);

  const current = result && result.key === requestKey ? result.data : null;
  const error = failure && failure.key === requestKey ? failure.message : null;
  const loading = ticker !== "" && current === null && error === null;
  const empty =
    !loading && error === null && (ticker === "" || current === null || isEmptyFinancials(current));
  const displayName = name?.trim() ?? "";
  const retry = () => setReloadToken((token) => token + 1);

  return (
    <section
      className={cn("panel flex min-h-0 flex-col gap-3 p-3", className)}
      aria-label="Datos financieros"
    >
      <header className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <BarChart3 className="h-3.5 w-3.5 shrink-0 text-muted" aria-hidden="true" />
          <h2 className="shrink-0 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-muted">
            Financieros
          </h2>
          {ticker ? (
            <span className="num truncate text-[10.5px] text-dim" title={displayName || ticker}>
              · {ticker}
              {displayName ? ` — ${displayName}` : ""}
            </span>
          ) : null}
        </div>
      </header>

      {error ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-[9px] border border-down/25 bg-down/10 px-2.5 py-2 text-[11px]"
        >
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-down" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <p className="font-medium text-down">No se pudieron cargar los datos financieros</p>
            <p className="mt-0.5 break-words text-[10.5px] text-muted">{error}</p>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={retry}
            className="h-6 shrink-0 gap-1 px-2 text-[10.5px]"
          >
            <RefreshCw className="h-3 w-3" aria-hidden="true" />
            Reintentar
          </Button>
        </div>
      ) : loading ? (
        <LoadingView />
      ) : empty ? (
        <div className="flex flex-col items-center justify-center gap-1.5 rounded-[10px] border border-line bg-white/[0.02] px-4 py-7 text-center">
          <Inbox className="h-5 w-5 text-dim" aria-hidden="true" />
          <p className="text-[12px] text-muted">
            Datos financieros disponibles solo para acciones y ETF.
          </p>
        </div>
      ) : current ? (
        <FinancialsContent key={requestKey} data={current} />
      ) : null}
    </section>
  );
}
