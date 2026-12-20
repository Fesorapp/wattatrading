import type * as React from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { LedgerPoint, LedgerSummary } from "@/lib/ledger";
import { cn } from "@/lib/utils";

export interface LedgerChartsProps {
  series: LedgerPoint[];
  allocation: LedgerSummary["allocation"];
  className?: string;
}

const ALLOCATION_COLORS = [
  "#22d3ee",
  "#a3e635",
  "#f59e0b",
  "#f472b6",
  "#818cf8",
  "#34d399",
  "#fb7185",
  "#facc15",
  "#38bdf8",
  "#c084fc",
];

const shortDateFmt = new Intl.DateTimeFormat("es-ES", {
  day: "2-digit",
  month: "2-digit",
  timeZone: "UTC",
});

const fullDateFmt = new Intl.DateTimeFormat("es-ES", {
  day: "2-digit",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

const compactFmt = new Intl.NumberFormat("es-ES", { maximumFractionDigits: 1 });
const integerFmt = new Intl.NumberFormat("es-ES", { maximumFractionDigits: 0 });
const amountFmt = new Intl.NumberFormat("es-ES", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const percentFmt = new Intl.NumberFormat("es-ES", { maximumFractionDigits: 1 });

function formatShortDate(ms: number): string {
  if (!Number.isFinite(ms)) return "";
  return shortDateFmt.format(new Date(ms));
}

function formatFullDate(ms: number): string {
  if (!Number.isFinite(ms)) return "";
  return fullDateFmt.format(new Date(ms));
}

function formatCompact(value: number): string {
  if (!Number.isFinite(value)) return "";
  const abs = Math.abs(value);
  if (abs >= 1_000_000) return `${compactFmt.format(value / 1_000_000)} M`;
  if (abs >= 1_000) return `${compactFmt.format(value / 1_000)} k`;
  return integerFmt.format(value);
}

function formatAmount(value: number): string {
  if (!Number.isFinite(value)) return "—";
  return amountFmt.format(value);
}

function formatPercent(value: number): string {
  return `${percentFmt.format(value)} %`;
}

function seriesLabel(name: unknown): string {
  if (name === "value") return "Valor";
  if (name === "invested") return "Invertido";
  return String(name ?? "");
}

const tooltipLabelFormatter = (label: unknown): string => formatFullDate(Number(label));

const tooltipValueFormatter = (value: unknown, name: unknown): [string, string] => [
  formatAmount(Number(value)),
  seriesLabel(name),
];

export function LedgerCharts({
  series,
  allocation,
  className,
}: LedgerChartsProps): React.ReactElement {
  const hasSeries = series.length > 0;
  const hasAllocation = allocation.length > 0;

  if (!hasSeries && !hasAllocation) {
    return (
      <div className={cn("flex flex-col gap-3", className)}>
        <p className="py-6 text-center text-[11px] text-muted">
          Aún no hay datos suficientes para graficar la cartera.
        </p>
      </div>
    );
  }

  return (
    <div className={cn("flex flex-col gap-3", className)}>
      {hasSeries && (
        <section className="flex min-w-0 flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-[11px] font-medium tracking-wide text-muted">
              Evolución de la cartera
            </h3>
            <div className="flex items-center gap-3">
              <span className="inline-flex items-center gap-1.5 text-[10px] text-dim">
                <span
                  className="inline-block h-[2px] w-3 rounded-full"
                  style={{ backgroundColor: "#22d3ee" }}
                />
                Valor
              </span>
              <span className="inline-flex items-center gap-1.5 text-[10px] text-dim">
                <span
                  className="inline-block w-3 border-t border-dashed"
                  style={{ borderColor: "#94a3b8" }}
                />
                Invertido
              </span>
            </div>
          </div>
          <div className="min-w-0">
            <ResponsiveContainer width="100%" height={190}>
              <AreaChart data={series} margin={{ top: 6, right: 6, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="ledger-value-gradient" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#22d3ee" stopOpacity={0.25} />
                    <stop offset="100%" stopColor="#22d3ee" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
                <XAxis
                  dataKey="date"
                  tickFormatter={(value) => formatShortDate(Number(value))}
                  tick={{ fill: "rgba(255,255,255,0.45)", fontSize: 10 }}
                  tickMargin={6}
                  tickLine={false}
                  axisLine={false}
                  minTickGap={24}
                  interval="preserveStartEnd"
                />
                <YAxis
                  tickFormatter={(value) => formatCompact(Number(value))}
                  tick={{ fill: "rgba(255,255,255,0.45)", fontSize: 10 }}
                  tickLine={false}
                  axisLine={false}
                  width={48}
                  domain={["auto", "auto"]}
                />
                <Tooltip
                  cursor={{ fill: "rgba(255,255,255,0.04)", stroke: "rgba(255,255,255,0.12)" }}
                  contentStyle={{
                    backgroundColor: "#0f131b",
                    border: "1px solid rgba(255,255,255,0.1)",
                    borderRadius: 10,
                    padding: "8px 10px",
                    fontSize: 11,
                    color: "#e2e8f0",
                    boxShadow: "0 8px 24px rgba(0,0,0,0.4)",
                  }}
                  itemStyle={{ fontSize: 11, padding: "1px 0" }}
                  labelStyle={{ fontSize: 10, color: "rgba(255,255,255,0.6)", marginBottom: 4 }}
                  labelFormatter={tooltipLabelFormatter}
                  formatter={tooltipValueFormatter}
                />
                <Area
                  type="monotone"
                  dataKey="invested"
                  name="Invertido"
                  stroke="#94a3b8"
                  strokeWidth={1.5}
                  strokeDasharray="4 4"
                  fill="transparent"
                  dot={false}
                  activeDot={{ r: 3, strokeWidth: 0, fill: "#94a3b8" }}
                  isAnimationActive={false}
                />
                <Area
                  type="monotone"
                  dataKey="value"
                  name="Valor"
                  stroke="#22d3ee"
                  strokeWidth={2}
                  fill="url(#ledger-value-gradient)"
                  dot={false}
                  activeDot={{ r: 3, strokeWidth: 0, fill: "#22d3ee" }}
                  isAnimationActive={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </section>
      )}

      {hasAllocation && (
        <section className="flex min-w-0 flex-col gap-2">
          <h3 className="text-[11px] font-medium tracking-wide text-muted">Asignación</h3>
          <ul className="flex flex-col gap-1.5">
            {allocation.map((row, index) => {
              const label = row.label || row.symbol;
              const weight =
                typeof row.weightPct === "number" && Number.isFinite(row.weightPct)
                  ? row.weightPct
                  : 0;
              const hasWeight = weight > 0;
              const widthPct = hasWeight ? Math.min(weight, 100) : 0;
              const color = ALLOCATION_COLORS[index % ALLOCATION_COLORS.length];
              return (
                <li key={`${row.symbol}-${index}`} className="flex items-center gap-2">
                  <span className="w-20 shrink-0 truncate text-[11px] text-fg sm:w-24" title={label}>
                    {label}
                  </span>
                  <div className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-white/[0.05]">
                    <div
                      className="h-full rounded-full"
                      style={{ width: `${widthPct}%`, backgroundColor: color }}
                    />
                  </div>
                  <span className="num w-20 shrink-0 text-right text-[10px] tabular-nums text-fg">
                    {formatAmount(row.value)}
                  </span>
                  <span className="num w-12 shrink-0 text-right text-[10px] tabular-nums text-dim">
                    {hasWeight ? formatPercent(weight) : "—"}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
