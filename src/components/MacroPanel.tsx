import * as React from "react";
import { AlertTriangle, Landmark, RefreshCw } from "lucide-react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { DataPlot } from "@/components/DataPlot";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import {
  DASH,
  SERIES_IDS,
  deriveMacro,
  emptySeries,
  fmtBps,
  fmtDecimal,
  fmtFredDate,
  fmtMonthLabel,
  fmtPercent,
  sanitizeSeries,
} from "@/lib/macroCalc";
import type { CpiPoint, CurveRow, SeriesMap } from "@/lib/macroCalc";
import { cn } from "@/lib/utils";

interface CurveLineDef {
  key: "hoy" | "mes" | "anio";
  name: string;
  color: string;
  width: number;
  dash?: string;
}

const CURVE_LINES: readonly CurveLineDef[] = [
  { key: "hoy", name: "Hoy", color: "var(--brand)", width: 2.4 },
  { key: "mes", name: "Hace 1 mes", color: "var(--up)", width: 1.6, dash: "6 3" },
  { key: "anio", name: "Hace 1 año", color: "var(--muted)", width: 1.6, dash: "2 3" },
];

function StatCard({ title, value, hint }: { title: string; value: string; hint: string }): React.ReactElement {
  return (
    <div className="rounded-[10px] border border-line bg-panel-2 p-2.5">
      <h3 className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">{title}</h3>
      <p className="num mt-1.5 text-[18px] font-semibold leading-none text-fg">{value}</p>
      <p className="mt-1.5 text-[10.5px] text-dim">{hint}</p>
    </div>
  );
}

function MacroSkeleton(): React.ReactElement {
  return (
    <div className="flex flex-col gap-2" aria-busy="true" aria-label="Cargando indicadores macro">
      <div className="flex flex-col gap-2 rounded-[10px] border border-line bg-panel-2 p-2.5">
        <Skeleton className="h-2.5 w-36" />
        <Skeleton className="h-[170px] w-full" />
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {Array.from({ length: 2 }).map((_, index) => (
          <div key={index} className="flex flex-col gap-2 rounded-[10px] border border-line bg-panel-2 p-2.5">
            <Skeleton className="h-2.5 w-24" />
            <Skeleton className="h-6 w-20" />
            <Skeleton className="h-2.5 w-32" />
          </div>
        ))}
      </div>
    </div>
  );
}

function CurveChart({ rows }: { rows: CurveRow[] }): React.ReactElement {
  return (
    <div
      role="img"
      aria-label="Curva de rendimientos del Tesoro de EE. UU. a 3 meses, 2 años y 10 años"
      className="mt-1 h-[180px] w-full"
    >
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={rows} margin={{ top: 8, right: 10, bottom: 0, left: 0 }}>
          <CartesianGrid stroke="var(--line)" strokeOpacity={0.75} vertical={false} />
          <XAxis
            dataKey="label"
            tick={{ fill: "var(--muted)", fontSize: 10 }}
            tickLine={false}
            axisLine={{ stroke: "var(--line)" }}
            tickMargin={6}
            padding={{ left: 18, right: 18 }}
          />
          <YAxis
            domain={["auto", "auto"]}
            tickFormatter={(value) => `${fmtDecimal(Number(value), 1)}%`}
            tick={{ fill: "var(--muted)", fontSize: 10 }}
            tickLine={false}
            axisLine={false}
            width={44}
          />
          <Tooltip
            isAnimationActive={false}
            cursor={{ stroke: "var(--line-strong)", strokeWidth: 1 }}
            content={({ active, label, payload }) => {
              if (!active || !payload || payload.length === 0) return null;
              const row = payload[0]?.payload as CurveRow | undefined;
              if (!row) return null;
              return (
                <div className="rounded-[8px] border border-line-strong bg-panel-3 px-2.5 py-1.5 text-[11.5px] shadow-[0_12px_32px_-12px_rgba(0,0,0,0.85)]">
                  <div className="whitespace-nowrap text-[10.5px] text-muted">
                    Vencimiento {row.label || String(label ?? "")}
                  </div>
                  {CURVE_LINES.map((line) => (
                    <div key={line.key} className="mt-0.5 flex items-center justify-between gap-3">
                      <span className="inline-flex items-center gap-1.5 text-muted">
                        <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: line.color }} />
                        {line.name}
                      </span>
                      <span className="num whitespace-nowrap font-medium text-fg">
                        {fmtPercent(row[line.key], 2)}
                      </span>
                    </div>
                  ))}
                </div>
              );
            }}
          />
          {CURVE_LINES.map((line) => (
            <Line
              key={line.key}
              type="monotone"
              dataKey={line.key}
              name={line.name}
              stroke={line.color}
              strokeWidth={line.width}
              strokeDasharray={line.dash}
              strokeLinecap="round"
              dot={{ r: line.key === "hoy" ? 3 : 2, fill: line.color, stroke: "var(--panel)", strokeWidth: 1 }}
              activeDot={{ r: 4, fill: line.color, stroke: "var(--panel)", strokeWidth: 1 }}
              connectNulls={false}
              isAnimationActive={false}
            />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

function InflationCard({ latest, history }: { latest: CpiPoint | null; history: CpiPoint[] }): React.ReactElement {
  const data = history.map((point) => ({ label: fmtMonthLabel(point.date), value: point.value }));
  return (
    <div className="rounded-[10px] border border-line bg-panel-2 p-2.5 sm:col-span-2">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
            Inflación CPI (interanual)
          </h3>
          <p className="num mt-1.5 text-[18px] font-semibold leading-none text-fg">
            {fmtPercent(latest ? latest.value : null, 2)}
          </p>
          <p className="mt-1.5 text-[10.5px] text-dim">
            Variación interanual del índice CPIAUCSL · últimos 12 meses
          </p>
        </div>
        {latest ? (
          <span className="num shrink-0 text-[10px] text-dim">{fmtFredDate(latest.date)}</span>
        ) : null}
      </div>
      {data.length > 0 ? (
        <DataPlot
          data={data}
          height={120}
          color="var(--brand)"
          ariaLabel="Inflación interanual de los últimos 12 meses"
          formatValue={(value) => fmtPercent(value, 2)}
          formatTick={(value) => fmtDecimal(value, 1)}
          className="mt-2"
        />
      ) : (
        <div className="mt-2 flex h-[120px] items-center justify-center rounded-[10px] border border-line bg-panel-2 text-[12px] text-dim">
          {DASH}
        </div>
      )}
    </div>
  );
}

export interface MacroPanelProps {
  className?: string;
}

const EMPTY_SERIES: SeriesMap = emptySeries();

export function MacroPanel({ className }: MacroPanelProps): React.ReactElement {
  const [reloadToken, setReloadToken] = React.useState(0);
  const requestKey = `macro#${reloadToken}`;
  const [result, setResult] = React.useState<{ key: string; series: SeriesMap } | null>(null);
  const [failedKey, setFailedKey] = React.useState<string | null>(null);

  // Carga cancelable con allSettled: un fallo parcial no invalida las demás series.
  React.useEffect(() => {
    let cancelled = false;
    const key = `macro#${reloadToken}`;
    Promise.allSettled(SERIES_IDS.map((id) => api.fetchFred(id)))
      .then((results) => {
        if (cancelled) return;
        const next = emptySeries();
        let anyFulfilled = false;
        SERIES_IDS.forEach((id, index) => {
          const entry = results[index];
          if (!entry || entry.status !== "fulfilled") return;
          anyFulfilled = true;
          next[id] = Array.isArray(entry.value) ? sanitizeSeries(entry.value) : [];
        });
        if (anyFulfilled) {
          setResult({ key, series: next });
          setFailedKey(null);
        } else {
          setFailedKey(key);
        }
      })
      .catch(() => {
        if (cancelled) return;
        setFailedKey(key);
      });
    return () => {
      cancelled = true;
    };
  }, [reloadToken]);

  const current = result && result.key === requestKey ? result : null;
  const series = current ? current.series : EMPTY_SERIES;
  const error = failedKey === requestKey;
  const loading = current === null && !error;
  const derived = React.useMemo(() => deriveMacro(series), [series]);
  const hasCurve = derived.curve.some((row) => row.hoy != null || row.mes != null || row.anio != null);
  const inverted = derived.spread != null && derived.spread < 0;
  const retry = () => setReloadToken((token) => token + 1);

  return (
    <section
      className={cn("panel flex min-h-0 flex-col gap-3 overflow-y-auto p-3", className)}
      aria-label="Panel macroeconómico"
    >
      <header className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Landmark className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
          <h2 className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-muted">Macro</h2>
        </div>
        {current ? (
          <span className="num whitespace-nowrap text-[10.5px] text-dim">Última observación: {fmtFredDate(derived.observation)}</span>
        ) : null}
      </header>

      {error ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-[9px] border border-down/25 bg-down/10 px-2.5 py-2 text-[11px]"
        >
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-down" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <p className="font-medium text-down">No se pudieron cargar los datos macro</p>
            <p className="mt-0.5 break-words text-[10.5px] text-muted">
              Ninguna serie de FRED respondió. Comprueba la conexión e inténtalo de nuevo.
            </p>
          </div>
          <Button type="button" size="sm" variant="outline" onClick={retry} className="h-6 shrink-0 gap-1 px-2 text-[10.5px]">
            <RefreshCw className="h-3 w-3" aria-hidden="true" />
            Reintentar
          </Button>
        </div>
      ) : loading ? (
        <MacroSkeleton />
      ) : (
        <>
          <div className="rounded-[10px] border border-line bg-panel-2 p-2.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">Curva de rendimientos</h3>
              <span className="text-[10px] text-dim">Tesoro EE. UU. (%)</span>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10.5px] text-muted">
              {CURVE_LINES.map((line) => (
                <span key={line.key} className="inline-flex items-center gap-1.5">
                  <span className="h-[3px] w-4 rounded-full" style={{ backgroundColor: line.color }} />
                  {line.name}
                </span>
              ))}
            </div>
            {hasCurve ? (
              <CurveChart rows={derived.curve} />
            ) : (
              <div className="mt-2 flex h-[180px] items-center justify-center rounded-[10px] border border-line bg-panel-2 text-[12px] text-dim">
                {DASH}
              </div>
            )}
            <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-line pt-2 text-[11px]">
              <span className="text-muted">Diferencial 10A–2A</span>
              <span
                className={cn(
                  "num font-semibold",
                  inverted ? "text-down" : derived.spread != null && derived.spread > 0 ? "text-up" : "text-fg",
                )}
              >
                {fmtBps(derived.spread)}
              </span>
              {inverted ? (
                <span className="rounded-[6px] border border-down/30 bg-down/10 px-1.5 py-px text-[10px] font-medium text-down">
                  Invertida
                </span>
              ) : null}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <StatCard title="Fed Funds" value={fmtPercent(derived.dff, 2)} hint="Tasa efectiva de los fondos federales (DFF)" />
            <StatCard title="Desempleo" value={fmtPercent(derived.unrate, 2)} hint="Tasa de desempleo de EE. UU. (UNRATE)" />
            <InflationCard latest={derived.latestCpi} history={derived.recentCpi} />
          </div>
        </>
      )}
    </section>
  );
}
