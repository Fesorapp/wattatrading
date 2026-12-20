import * as React from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { cn } from "@/lib/utils";

export interface DataPlotPoint {
  label: string;
  value: number | null;
}

export interface DataPlotProps {
  data: DataPlotPoint[];
  color?: string;
  height?: number;
  ariaLabel?: string;
  emptyMessage?: string;
  formatValue?: (value: number) => string;
  formatTick?: (value: number) => string;
  className?: string;
}

const COMPACT_FORMATTERS: Intl.NumberFormat[] = [
  new Intl.NumberFormat("es-ES", { maximumFractionDigits: 0 }),
  new Intl.NumberFormat("es-ES", { maximumFractionDigits: 1 }),
  new Intl.NumberFormat("es-ES", { maximumFractionDigits: 2 }),
];

/** Número compacto en es-ES con sufijos K/M/B/T. */
function compactEs(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "—";
  const abs = Math.abs(value);
  const units: Array<[number, string]> = [
    [1e12, "T"],
    [1e9, "B"],
    [1e6, "M"],
    [1e3, "K"],
  ];
  for (const [factor, suffix] of units) {
    if (abs >= factor) {
      const scaled = value / factor;
      const digits = Math.abs(scaled) >= 100 ? 0 : Math.abs(scaled) >= 10 ? 1 : 2;
      return `${COMPACT_FORMATTERS[digits].format(scaled)} ${suffix}`;
    }
  }
  return COMPACT_FORMATTERS[2].format(value);
}

function defaultFormatTick(value: number): string {
  if (!Number.isFinite(value)) return "";
  const abs = Math.abs(value);
  if (abs >= 1_000_000) return compactEs(value);
  const digits = abs >= 100 ? 0 : abs >= 1 ? 2 : abs >= 0.01 ? 4 : 6;
  return new Intl.NumberFormat("es-ES", { maximumFractionDigits: digits }).format(value);
}

function shortDateLabel(label: string): string {
  const [datePartRaw, timePart] = label.split(",");
  const tokens = (datePartRaw ?? label)
    .trim()
    .split(/\s+/)
    .filter((token) => token.toLowerCase() !== "de");
  if (tokens.length > 2 && /^\d{4}$/.test(tokens[tokens.length - 1])) tokens.pop();
  const datePart = tokens.join(" ");
  const time = timePart?.trim();
  return time ? `${datePart} ${time}` : datePart;
}

function defaultFormatValue(value: number): string {
  if (!Number.isFinite(value)) return "—";
  return new Intl.NumberFormat("es-ES", { maximumFractionDigits: 6 }).format(value);
}

export function DataPlot({
  data,
  color = "var(--brand)",
  height = 180,
  ariaLabel,
  emptyMessage = "Sin datos para graficar.",
  formatValue = defaultFormatValue,
  formatTick = defaultFormatTick,
  className,
}: DataPlotProps): React.ReactElement {
  const rawId = React.useId();
  const gradientId = `data-plot-${rawId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const hasPoints = data.some((point) => point.value != null && Number.isFinite(point.value));

  if (data.length === 0 || !hasPoints) {
    return (
      <div
        role="img"
        aria-label={ariaLabel ?? emptyMessage}
        style={{ height }}
        className={cn(
          "flex w-full items-center justify-center rounded-[10px] border border-line bg-panel-2 px-4 text-center text-[12px] text-dim",
          className,
        )}
      >
        {emptyMessage}
      </div>
    );
  }

  return (
    <div
      role="img"
      aria-label={ariaLabel ?? "Gráfica de la serie seleccionada"}
      style={{ height }}
      className={cn("w-full", className)}
    >
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 6, right: 8, bottom: 0, left: 0 }}>
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor={color} stopOpacity={0.32} />
              <stop offset="95%" stopColor={color} stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke="var(--line)" strokeOpacity={0.75} vertical={false} />
          <XAxis
            dataKey="label"
            tickFormatter={(value) => shortDateLabel(String(value))}
            tick={{ fill: "var(--muted)", fontSize: 10 }}
            tickLine={false}
            axisLine={{ stroke: "var(--line)" }}
            minTickGap={28}
            interval="preserveStartEnd"
            tickMargin={6}
          />
          <YAxis
            domain={["auto", "auto"]}
            tickFormatter={(value) => formatTick(Number(value))}
            tick={{ fill: "var(--muted)", fontSize: 10 }}
            tickLine={false}
            axisLine={false}
            width={56}
          />
          <Tooltip
            isAnimationActive={false}
            cursor={{ stroke: "var(--line-strong)", strokeWidth: 1 }}
            content={({ active, label, payload }) => {
              if (!active || !payload || payload.length === 0) return null;
              const entry = payload[0];
              const point = entry.payload as DataPlotPoint | undefined;
              const numeric =
                typeof entry.value === "number"
                  ? entry.value
                  : point?.value != null && Number.isFinite(point.value)
                    ? point.value
                    : null;
              const title = point?.label ?? String(label ?? "");
              return (
                <div className="rounded-[8px] border border-line-strong bg-panel-3 px-2.5 py-1.5 text-[11.5px] shadow-[0_12px_32px_-12px_rgba(0,0,0,0.85)]">
                  <div className="whitespace-nowrap text-[10.5px] text-muted">{title}</div>
                  <div className="num mt-0.5 whitespace-nowrap font-medium text-fg">
                    {numeric == null ? "—" : formatValue(numeric)}
                  </div>
                </div>
              );
            }}
          />
          <Area
            type="monotone"
            dataKey="value"
            name="value"
            stroke={color}
            strokeWidth={1.75}
            strokeLinejoin="round"
            strokeLinecap="round"
            fill={`url(#${gradientId})`}
            isAnimationActive={false}
            dot={false}
            activeDot={{ r: 3, fill: color, stroke: "var(--panel)", strokeWidth: 1 }}
            connectNulls={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
