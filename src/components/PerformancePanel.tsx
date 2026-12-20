import * as React from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { api } from "@/lib/api";
import { INTERVAL_LABELS, INTERVAL_SECONDS, rangeDef } from "@/lib/market";
import { computePerformance, type SeriesPoint } from "@/lib/performance";
import type { Candle, IntervalKey, RangeKey } from "@/lib/types";
import { cn } from "@/lib/utils";

export interface PerformancePanelProps {
  symbol: string;
  bars: Candle[];
  interval: IntervalKey;
  rangeKey: RangeKey;
  className?: string;
}

interface NormalizedPoint {
  time: number;
  asset: number | null;
  bench: number | null;
}

type Tone = "up" | "down" | null;

const DASH = "—";

function fmtNum(value: number | null | undefined, digits: number, signed = false): string {
  if (value == null || !Number.isFinite(value)) return DASH;
  const abs = new Intl.NumberFormat("es-ES", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(Math.abs(value));
  if (!signed) return value < 0 ? `-${abs}` : abs;
  const sign = value > 0 ? "+" : value < 0 ? "-" : "";
  return `${sign}${abs}`;
}

function fmtSignedPct(value: number | null | undefined, digits = 2): string {
  const text = fmtNum(value, digits, true);
  return text === DASH ? DASH : `${text}%`;
}

function fmtPct(value: number | null | undefined, digits = 2): string {
  const text = fmtNum(value, digits, false);
  return text === DASH ? DASH : `${text}%`;
}

function fmtSignedPp(value: number | null | undefined, digits = 2): string {
  const text = fmtNum(value, digits, true);
  return text === DASH ? DASH : `${text} pp`;
}

function fmtRatio(value: number | null | undefined, digits = 2): string {
  return fmtNum(value, digits, false);
}

/** Los tiempos de vela llegan en segundos (intradía) o como fecha; normaliza a ms. */
function timeToMs(time: number): number {
  return Math.abs(time) < 1e12 ? time * 1000 : time;
}

function formatDateEs(time: number | null | undefined, intraday: boolean): string {
  if (time == null || !Number.isFinite(time)) return DASH;
  const date = new Date(timeToMs(time));
  if (Number.isNaN(date.getTime())) return DASH;
  const day = date.toLocaleDateString("es-ES", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    ...(intraday ? {} : { timeZone: "UTC" }),
  });
  if (!intraday) return day;
  const clock = date.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
  return `${day} ${clock}`;
}

function formatAxisTime(time: number, intraday: boolean): string {
  const date = new Date(timeToMs(time));
  if (Number.isNaN(date.getTime())) return "";
  if (intraday) return date.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
  // Las velas diarias se sellan a medianoche UTC; formatear en UTC evita desplazar el día.
  return date.toLocaleDateString("es-ES", { day: "2-digit", month: "short", timeZone: "UTC" });
}

function toneOf(value: number | null | undefined): Tone {
  if (value == null || value === 0) return null;
  return value > 0 ? "up" : "down";
}

function toneTextClass(tone: Tone): string {
  if (tone === "up") return "text-up";
  if (tone === "down") return "text-down";
  return "text-fg";
}

function Kpi({
  label,
  value,
  sub,
  tone = null,
  className,
}: {
  label: string;
  value: string;
  sub?: React.ReactNode;
  tone?: Tone;
  className?: string;
}) {
  return (
    <div className={cn("rounded-[10px] border border-line bg-panel-2 px-3 py-2.5", className)}>
      <div className="text-[10px] font-medium uppercase tracking-[0.09em] text-dim">
        {label}
      </div>
      <div
        className={cn(
          "num mt-1 text-[15px] font-semibold leading-tight",
          toneTextClass(tone),
        )}
      >
        {value}
      </div>
      {sub ? <div className="mt-1 text-[10.5px] leading-snug text-muted">{sub}</div> : null}
    </div>
  );
}

export function PerformancePanel({
  symbol,
  bars,
  interval,
  rangeKey,
  className,
}: PerformancePanelProps) {
  const [benchmarkState, setBenchmarkState] = React.useState<{
    key: string;
    candles: Candle[] | null;
  } | null>(null);
  const hasBars = bars.length > 0;
  const intraday = INTERVAL_SECONDS[interval] < 86400;
  const rawId = React.useId();
  const gradientId = `perf-dd-${rawId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const benchmarkKey =
    !hasBars || symbol === "SPY" ? null : `${symbol}|${rangeKey}|${interval}`;

  React.useEffect(() => {
    if (benchmarkKey == null) return;
    let cancelled = false;
    api
      .fetchChart("SPY", rangeDef(rangeKey).range, interval)
      .then((response) => {
        if (cancelled) return;
        const candles = response.candles ?? [];
        setBenchmarkState({
          key: benchmarkKey,
          candles: candles.length > 0 ? candles : null,
        });
      })
      .catch(() => {
        // Benchmark opcional: si falla, se muestran las métricas sin comparativa.
        if (!cancelled) setBenchmarkState({ key: benchmarkKey, candles: null });
      });
    return () => {
      cancelled = true;
    };
  }, [benchmarkKey, rangeKey, interval]);

  // Solo se usa el benchmark si corresponde a la petición vigente (evita datos obsoletos).
  const benchmark =
    benchmarkKey != null && benchmarkState?.key === benchmarkKey
      ? benchmarkState.candles
      : null;

  const performance = React.useMemo(
    () => computePerformance(bars, { interval, benchmark: benchmark ?? undefined }),
    [bars, interval, benchmark],
  );

  const normalizedData = React.useMemo<NormalizedPoint[]>(() => {
    const map = new Map<number, NormalizedPoint>();
    for (const point of performance.normalized) {
      map.set(point.time, { time: point.time, asset: point.value, bench: null });
    }
    for (const point of performance.benchmarkNormalized) {
      const existing = map.get(point.time);
      if (existing) existing.bench = point.value;
      else map.set(point.time, { time: point.time, asset: null, bench: point.value });
    }
    return [...map.values()].sort((a, b) => a.time - b.time);
  }, [performance.normalized, performance.benchmarkNormalized]);

  if (!hasBars) {
    return (
      <section className={cn("panel p-4", className)}>
        <h2 className="text-[10.5px] font-semibold uppercase tracking-[0.11em] text-muted">
          Rendimiento y riesgo
        </h2>
        <div className="mt-3 flex h-[110px] items-center justify-center rounded-[10px] border border-line bg-panel-2 px-4 text-center text-[12px] text-dim">
          Sin velas disponibles para calcular el rendimiento de {symbol}.
        </div>
      </section>
    );
  }

  const { metrics } = performance;
  const benchmarkLastPoint =
    performance.benchmarkNormalized.length > 0
      ? performance.benchmarkNormalized[performance.benchmarkNormalized.length - 1]
      : undefined;
  const benchmarkReturnPct = benchmarkLastPoint ? benchmarkLastPoint.value - 100 : null;
  const hasBenchmarkLine = performance.benchmarkNormalized.length > 0;
  const returnDiffPp =
    benchmarkReturnPct != null && metrics.totalReturnPct != null
      ? metrics.totalReturnPct - benchmarkReturnPct
      : null;

  let drawdownSub: string | undefined;
  if (metrics.drawdownPeakTime != null && metrics.drawdownTroughTime != null) {
    const recoveryText =
      metrics.drawdownRecoveryTime != null
        ? `Recuperación: ${formatDateEs(metrics.drawdownRecoveryTime, intraday)}`
        : "Sin recuperar";
    drawdownSub = `Pico: ${formatDateEs(metrics.drawdownPeakTime, intraday)} · Valle: ${formatDateEs(metrics.drawdownTroughTime, intraday)} · ${recoveryText}`;
  }

  const crossLabel =
    metrics.goldenCross === "golden"
      ? "Cruce dorado"
      : metrics.goldenCross === "death"
        ? "Cruce de muerte"
        : DASH;
  const crossTone: Tone =
    metrics.goldenCross === "golden" ? "up" : metrics.goldenCross === "death" ? "down" : null;
  const crossSub =
    metrics.goldenCross === "golden"
      ? "SMA50 > SMA200"
      : metrics.goldenCross === "death"
        ? "SMA50 < SMA200"
        : "Requiere al menos 200 velas";

  return (
    <section className={cn("panel flex flex-col gap-3 p-4", className)}>
      <header className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 className="text-[10.5px] font-semibold uppercase tracking-[0.11em] text-muted">
          Rendimiento y riesgo
        </h2>
        <span className="num truncate text-[10.5px] text-dim">
          {symbol} · {INTERVAL_LABELS[interval]} · {rangeKey} · {metrics.barsUsed} velas
        </span>
      </header>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <Kpi
          label="Retorno total"
          value={fmtSignedPct(metrics.totalReturnPct)}
          tone={toneOf(metrics.totalReturnPct)}
          sub={`${formatDateEs(metrics.fromTime, intraday)} → ${formatDateEs(metrics.toTime, intraday)}`}
        />
        <Kpi
          label="CAGR anualizado"
          value={fmtSignedPct(metrics.cagrPct)}
          tone={toneOf(metrics.cagrPct)}
          sub={metrics.cagrPct == null ? "Requiere al menos 1 año" : "Tasa compuesta anual"}
        />
        <Kpi
          label="Volatilidad anualizada"
          value={fmtPct(metrics.volatilityPct)}
          sub="Desviación estándar anualizada"
        />
        <Kpi
          label="Máx. caída"
          value={fmtSignedPct(metrics.maxDrawdownPct)}
          tone={toneOf(metrics.maxDrawdownPct)}
          sub={drawdownSub ?? "Sin caídas en el periodo"}
          className="col-span-2 sm:col-span-1"
        />
        <Kpi
          label="Sharpe"
          value={fmtRatio(metrics.sharpe)}
          tone={toneOf(metrics.sharpe)}
          sub="Tasa libre de riesgo 0"
        />
        <Kpi
          label="Sortino"
          value={fmtRatio(metrics.sortino)}
          tone={toneOf(metrics.sortino)}
          sub="Solo retornos negativos"
        />
        <Kpi
          label="Beta"
          value={fmtRatio(metrics.beta)}
          sub={hasBenchmarkLine ? "Frente a SPY" : "Sin datos de SPY"}
        />
        <Kpi
          label="Correlación"
          value={fmtRatio(metrics.correlation)}
          sub={hasBenchmarkLine ? "Frente a SPY" : "Sin datos de SPY"}
        />
        <Kpi
          label="Captura alcista"
          value={fmtPct(metrics.upCapturePct, 1)}
          sub="Retornos positivos vs SPY"
        />
        <Kpi
          label="Captura bajista"
          value={fmtPct(metrics.downCapturePct, 1)}
          sub="Retornos negativos vs SPY"
        />
        <Kpi
          label="Cruce SMA50 / 200"
          value={crossLabel}
          tone={crossTone}
          sub={crossSub}
        />
      </div>

      {benchmarkReturnPct != null ? (
        <div className="rounded-[10px] border border-line bg-panel-2 px-3 py-2.5">
          <div className="text-[10px] font-medium uppercase tracking-[0.09em] text-dim">
            Comparativa frente a SPY
          </div>
          <div className="mt-1.5 flex flex-wrap items-baseline gap-x-5 gap-y-1 text-[12px]">
            <span className="inline-flex items-baseline gap-1.5 text-muted">
              <span>Activo</span>
              <span
                className={cn(
                  "num font-semibold",
                  toneTextClass(toneOf(metrics.totalReturnPct)),
                )}
              >
                {fmtSignedPct(metrics.totalReturnPct)}
              </span>
            </span>
            <span className="inline-flex items-baseline gap-1.5 text-muted">
              <span>SPY</span>
              <span
                className={cn(
                  "num font-semibold",
                  toneTextClass(toneOf(benchmarkReturnPct)),
                )}
              >
                {fmtSignedPct(benchmarkReturnPct)}
              </span>
            </span>
            <span className="inline-flex items-baseline gap-1.5 text-muted">
              <span>Diferencia</span>
              <span
                className={cn(
                  "num font-semibold",
                  toneTextClass(toneOf(returnDiffPp)),
                )}
              >
                {fmtSignedPp(returnDiffPp)}
              </span>
            </span>
          </div>
        </div>
      ) : null}

      <div className="grid gap-3 lg:grid-cols-2">
        <div className="min-w-0">
          <div className="mb-1.5 flex items-baseline justify-between gap-2">
            <h3 className="text-[10.5px] font-semibold uppercase tracking-[0.11em] text-muted">
              Caída desde máximos
            </h3>
            <span className="num text-[10.5px] text-dim">
              {fmtSignedPct(metrics.maxDrawdownPct)}
            </span>
          </div>
          <div className="h-[170px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={performance.drawdown}
                margin={{ top: 6, right: 8, bottom: 0, left: 0 }}
              >
                <defs>
                  <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="var(--down)" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="var(--down)" stopOpacity={0.03} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="var(--line)" strokeOpacity={0.75} vertical={false} />
                <XAxis
                  dataKey="time"
                  tickFormatter={(value: unknown) => formatAxisTime(Number(value), intraday)}
                  tick={{ fill: "var(--muted)", fontSize: 10 }}
                  tickLine={false}
                  axisLine={{ stroke: "var(--line)" }}
                  minTickGap={32}
                  interval="preserveStartEnd"
                  tickMargin={6}
                />
                <YAxis
                  domain={["auto", 0]}
                  tickFormatter={(value: unknown) => fmtPct(Number(value), 1)}
                  tick={{ fill: "var(--muted)", fontSize: 10 }}
                  tickLine={false}
                  axisLine={false}
                  width={54}
                />
                <Tooltip
                  isAnimationActive={false}
                  cursor={{ stroke: "var(--line-strong)", strokeWidth: 1 }}
                  content={({ active, payload }) => {
                    if (!active || !payload || payload.length === 0) return null;
                    const point = payload[0]?.payload as SeriesPoint | undefined;
                    if (!point) return null;
                    return (
                      <div className="rounded-[8px] border border-line-strong bg-panel-3 px-2.5 py-1.5 text-[11.5px] shadow-[0_12px_32px_-12px_rgba(0,0,0,0.85)]">
                        <div className="whitespace-nowrap text-[10.5px] text-muted">
                          {formatDateEs(point.time, intraday)}
                        </div>
                        <div className="num mt-0.5 whitespace-nowrap font-medium text-down">
                          {fmtSignedPct(point.value)}
                        </div>
                      </div>
                    );
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="value"
                  stroke="var(--down)"
                  strokeWidth={1.75}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  fill={`url(#${gradientId})`}
                  isAnimationActive={false}
                  dot={false}
                  activeDot={{ r: 3, fill: "var(--down)", stroke: "var(--panel)", strokeWidth: 1 }}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="min-w-0">
          <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <h3 className="text-[10.5px] font-semibold uppercase tracking-[0.11em] text-muted">
              Evolución normalizada (base 100)
            </h3>
            <span className="inline-flex items-center gap-3 text-[10.5px] text-muted">
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{ background: "var(--brand)" }}
                />
                {symbol}
              </span>
              {hasBenchmarkLine ? (
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{ background: "var(--muted)" }}
                  />
                  SPY
                </span>
              ) : null}
            </span>
          </div>
          <div className="h-[170px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart
                data={normalizedData}
                margin={{ top: 6, right: 8, bottom: 0, left: 0 }}
              >
                <CartesianGrid stroke="var(--line)" strokeOpacity={0.75} vertical={false} />
                <XAxis
                  dataKey="time"
                  tickFormatter={(value: unknown) => formatAxisTime(Number(value), intraday)}
                  tick={{ fill: "var(--muted)", fontSize: 10 }}
                  tickLine={false}
                  axisLine={{ stroke: "var(--line)" }}
                  minTickGap={32}
                  interval="preserveStartEnd"
                  tickMargin={6}
                />
                <YAxis
                  domain={["auto", "auto"]}
                  tickFormatter={(value: unknown) => fmtNum(Number(value), 0)}
                  tick={{ fill: "var(--muted)", fontSize: 10 }}
                  tickLine={false}
                  axisLine={false}
                  width={44}
                />
                <Tooltip
                  isAnimationActive={false}
                  cursor={{ stroke: "var(--line-strong)", strokeWidth: 1 }}
                  content={({ active, payload }) => {
                    if (!active || !payload || payload.length === 0) return null;
                    const point = payload[0]?.payload as NormalizedPoint | undefined;
                    if (!point) return null;
                    return (
                      <div className="rounded-[8px] border border-line-strong bg-panel-3 px-2.5 py-1.5 text-[11.5px] shadow-[0_12px_32px_-12px_rgba(0,0,0,0.85)]">
                        <div className="whitespace-nowrap text-[10.5px] text-muted">
                          {formatDateEs(point.time, intraday)}
                        </div>
                        <div className="num mt-0.5 flex items-baseline justify-between gap-3 whitespace-nowrap font-medium text-fg">
                          <span>{symbol}</span>
                          <span>{fmtRatio(point.asset)}</span>
                        </div>
                        {point.bench != null ? (
                          <div className="num flex items-baseline justify-between gap-3 whitespace-nowrap text-[11px] text-muted">
                            <span>SPY</span>
                            <span>{fmtRatio(point.bench)}</span>
                          </div>
                        ) : null}
                      </div>
                    );
                  }}
                />
                <Line
                  type="monotone"
                  dataKey="asset"
                  stroke="var(--brand)"
                  strokeWidth={1.75}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  dot={false}
                  isAnimationActive={false}
                  connectNulls
                  activeDot={{ r: 3, fill: "var(--brand)", stroke: "var(--panel)", strokeWidth: 1 }}
                />
                {hasBenchmarkLine ? (
                  <Line
                    type="monotone"
                    dataKey="bench"
                    stroke="var(--muted)"
                    strokeWidth={1.5}
                    strokeDasharray="4 3"
                    dot={false}
                    isAnimationActive={false}
                    connectNulls
                    activeDot={{ r: 3, fill: "var(--muted)", stroke: "var(--panel)", strokeWidth: 1 }}
                  />
                ) : null}
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    </section>
  );
}
