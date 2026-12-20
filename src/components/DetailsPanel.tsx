import * as React from "react";
import { AlertTriangle, Building2, Inbox, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import type { Fundamentals } from "@/lib/types";
import { cn } from "@/lib/utils";

const DASH = "—";

const PCT_FORMATTER = new Intl.NumberFormat("es-ES", {
  style: "percent",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const DATE_FORMATTER = new Intl.DateTimeFormat("es-ES", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

function finite(value: number | null | undefined): value is number {
  return value != null && Number.isFinite(value);
}

function fmtNumber(value: number | null | undefined, digits = 2): string {
  if (!finite(value)) return DASH;
  return new Intl.NumberFormat("es-ES", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value);
}

/** Porcentaje con 2 decimales; `fromRatio` convierte fracciones (0,25 → 25,00 %). */
function fmtPercent(value: number | null | undefined, fromRatio = false): string {
  if (!finite(value)) return DASH;
  return PCT_FORMATTER.format(fromRatio ? value : value / 100);
}

function fmtCompact(value: number | null | undefined): string {
  if (!finite(value)) return DASH;
  const abs = Math.abs(value);
  const units: Array<[number, string]> = [[1e12, "T"], [1e9, "B"], [1e6, "M"], [1e3, "K"]];
  for (const [factor, suffix] of units) {
    if (abs >= factor) {
      const scaled = value / factor;
      const digits = Math.abs(scaled) >= 100 ? 0 : Math.abs(scaled) >= 10 ? 1 : 2;
      return `${fmtNumber(scaled, digits)} ${suffix}`;
    }
  }
  return fmtNumber(value, 2);
}

function fmtDate(timestamp: number | null | undefined): string {
  if (!finite(timestamp)) return DASH;
  const date = new Date(timestamp);
  return Number.isNaN(date.getTime()) ? DASH : DATE_FORMATTER.format(date);
}

function fmtText(value: string | null | undefined): string {
  const trimmed = value?.trim();
  return trimmed ? trimmed : DASH;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isEmptyFundamentals(data: Fundamentals): boolean {
  const values = [
    data.name, data.sector, data.industry, data.summary, data.employees, data.country,
    data.marketCap, data.trailingPE, data.forwardPE, data.priceToBook, data.priceToSales,
    data.revenue, data.grossMargins, data.returnOnEquity, data.totalDebt, data.dividendYield,
    data.beta, data.heldPercentInstitutions, data.shortPercentOfFloat, data.epsTrailing,
  ];
  return values.every((value) => value == null || value === "");
}

interface Metric {
  label: string;
  value: string;
  wide?: boolean;
}

interface MetricGroup {
  title: string;
  metrics: Metric[];
}

function buildGroups(data: Fundamentals): MetricGroup[] {
  const evToEbitda =
    finite(data.enterpriseValue) && finite(data.ebitda) && data.ebitda > 0
      ? data.enterpriseValue / data.ebitda
      : null;
  const evToSales =
    finite(data.enterpriseValue) && finite(data.revenue) && data.revenue > 0
      ? data.enterpriseValue / data.revenue
      : null;
  const netIncome =
    finite(data.revenue) && finite(data.profitMargins)
      ? data.revenue * data.profitMargins
      : null;
  return [
    {
      title: "Valoración",
      metrics: [
        { label: "Capitalización", value: fmtCompact(data.marketCap) },
        { label: "P/E", value: fmtNumber(data.trailingPE) },
        { label: "Forward P/E", value: fmtNumber(data.forwardPE) },
        { label: "PEG", value: fmtNumber(data.pegRatio) },
        { label: "P/B", value: fmtNumber(data.priceToBook) },
        { label: "P/S", value: fmtNumber(data.priceToSales) },
        { label: "EV/EBITDA", value: fmtNumber(evToEbitda) },
        { label: "EV/Ventas", value: fmtNumber(evToSales) },
      ],
    },
    {
      title: "Rentabilidad",
      metrics: [
        { label: "Margen bruto", value: fmtPercent(data.grossMargins, true) },
        { label: "Margen operativo", value: fmtPercent(data.operatingMargins, true) },
        { label: "Margen neto", value: fmtPercent(data.profitMargins, true) },
        { label: "ROE", value: fmtPercent(data.returnOnEquity, true) },
        { label: "ROA", value: fmtPercent(data.returnOnAssets, true) },
      ],
    },
    {
      title: "Crecimiento",
      metrics: [
        { label: "Ingresos", value: fmtCompact(data.revenue) },
        { label: "Crecimiento ingresos", value: fmtPercent(data.revenueGrowth) },
        { label: "Beneficios netos", value: fmtCompact(netIncome) },
        { label: "EPS", value: fmtNumber(data.epsTrailing) },
        { label: "EPS forward", value: fmtNumber(data.epsForward) },
      ],
    },
    {
      title: "Balance",
      metrics: [
        { label: "Deuda total", value: fmtCompact(data.totalDebt) },
        { label: "Caja", value: fmtCompact(data.totalCash) },
        { label: "Deuda/Patrimonio", value: fmtPercent(data.debtToEquity) },
        { label: "Ratio corriente", value: fmtNumber(data.currentRatio) },
        { label: "Valor contable", value: fmtNumber(data.bookValue) },
      ],
    },
    {
      title: "Dividendo",
      metrics: [
        { label: "Rendimiento", value: fmtPercent(data.dividendYield) },
        { label: "Payout", value: fmtPercent(data.payoutRatio, true) },
        { label: "Ex-dividendo", value: fmtDate(data.exDividendDate) },
      ],
    },
    {
      title: "Propiedad y riesgo",
      metrics: [
        { label: "Institucional", value: fmtPercent(data.heldPercentInstitutions) },
        { label: "Insiders", value: fmtPercent(data.heldPercentInsiders) },
        { label: "Short interest", value: fmtPercent(data.shortPercentOfFloat) },
        { label: "Beta", value: fmtNumber(data.beta) },
      ],
    },
    {
      title: "Perfil",
      metrics: [
        { label: "Empleados", value: fmtNumber(data.employees, 0) },
        { label: "País", value: fmtText(data.country) },
        { label: "Descripción", value: fmtText(data.summary), wide: true },
      ],
    },
  ];
}

function MetricCard({ group }: { group: MetricGroup }): React.ReactElement {
  return (
    <div
      className={cn(
        "rounded-[10px] border border-line bg-panel-2 p-2.5",
        group.title === "Perfil" && "sm:col-span-2",
      )}
    >
      <h3 className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
        {group.title}
      </h3>
      <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-2">
        {group.metrics.map((metric) => (
          <div key={metric.label} className={cn("min-w-0", metric.wide && "col-span-full")}>
            <dt className="text-[10px] uppercase tracking-[0.06em] text-dim">{metric.label}</dt>
            <dd
              className={cn(
                "mt-0.5 break-words text-[12px] leading-snug text-fg",
                metric.wide ? "whitespace-pre-line" : "num",
              )}
            >
              {metric.value}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function LoadingState(): React.ReactElement {
  return (
    <div
      className="grid grid-cols-1 gap-2 sm:grid-cols-2"
      aria-busy="true"
      aria-label="Cargando fundamentales"
    >
      {Array.from({ length: 4 }).map((_, index) => (
        <div
          key={index}
          className="flex flex-col gap-2 rounded-[10px] border border-line bg-panel-2 p-2.5"
        >
          <Skeleton className="h-2.5 w-20" />
          <div className="grid grid-cols-2 gap-2">
            <Skeleton className="h-6 w-full" />
            <Skeleton className="h-6 w-full" />
            <Skeleton className="h-6 w-full" />
            <Skeleton className="h-6 w-full" />
          </div>
        </div>
      ))}
    </div>
  );
}

export interface DetailsPanelProps {
  symbol: string;
  name?: string;
  className?: string;
}

export function DetailsPanel({ symbol, name, className }: DetailsPanelProps): React.ReactElement {
  const [reloadToken, setReloadToken] = React.useState(0);
  const requestKey = `${symbol}#${reloadToken}`;
  const [result, setResult] = React.useState<{ key: string; data: Fundamentals | null } | null>(null);
  const [failure, setFailure] = React.useState<{ key: string; message: string } | null>(null);

  // Carga cancelable; el estado mostrado se deriva de la clave de la petición vigente.
  React.useEffect(() => {
    let cancelled = false;
    const key = `${symbol}#${reloadToken}`;
    api
      .fetchFundamentals(symbol)
      .then((response) => {
        if (cancelled) return;
        setResult({ key, data: response ?? null });
        setFailure(null);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setFailure({ key, message: errorMessage(err) });
      });
    return () => {
      cancelled = true;
    };
  }, [symbol, reloadToken]);

  const current = result && result.key === requestKey ? result : null;
  const data = current ? current.data : null;
  const error = failure && failure.key === requestKey ? failure.message : null;
  const loading = current === null && error === null;
  const groups = React.useMemo(() => (data ? buildGroups(data) : []), [data]);
  const empty = !loading && !error && (!data || isEmptyFundamentals(data));
  const displayName = data?.name?.trim() || name?.trim() || symbol;
  const subtitleParts = [data?.sector?.trim(), data?.industry?.trim()].filter(
    (part): part is string => Boolean(part),
  );
  const subtitle = subtitleParts.length > 0 ? subtitleParts.join(" · ") : DASH;
  const retry = () => setReloadToken((token) => token + 1);

  return (
    <section
      className={cn("panel flex min-h-0 flex-col gap-3 overflow-y-auto p-3", className)}
      aria-label={`Fundamentales de ${symbol}`}
    >
      <header className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <Building2 className="h-3.5 w-3.5 shrink-0 text-muted" aria-hidden="true" />
            <h2 className="truncate text-[13px] font-semibold text-fg">{displayName}</h2>
            <span className="num shrink-0 rounded-[6px] border border-brand/30 bg-brand/10 px-1.5 py-px text-[10px] font-medium text-brand">
              {symbol}
            </span>
          </div>
          <p className="mt-0.5 truncate text-[11px] text-muted">{subtitle}</p>
        </div>
        {data ? (
          <span className="num shrink-0 pt-0.5 text-[10px] text-dim" title="Fecha de actualización">
            {fmtDate(data.asOf)}
          </span>
        ) : null}
      </header>

      {error ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-[9px] border border-down/25 bg-down/10 px-2.5 py-2 text-[11px]"
        >
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-down" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <p className="font-medium text-down">No se pudieron cargar los fundamentales</p>
            <p className="mt-0.5 break-words text-[10.5px] text-muted">{error}</p>
          </div>
          <Button type="button" size="sm" variant="outline" onClick={retry} className="h-6 shrink-0 gap-1 px-2 text-[10.5px]">
            <RefreshCw className="h-3 w-3" aria-hidden="true" />
            Reintentar
          </Button>
        </div>
      ) : loading ? (
        <LoadingState />
      ) : empty || !data ? (
        <div className="flex flex-col items-center justify-center gap-1.5 rounded-[10px] border border-line bg-white/[0.02] px-4 py-7 text-center">
          <Inbox className="h-5 w-5 text-dim" aria-hidden="true" />
          <p className="text-[12px] text-muted">
            Datos fundamentales disponibles solo para acciones y ETF.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {groups.map((group) => (
            <MetricCard key={group.title} group={group} />
          ))}
        </div>
      )}
    </section>
  );
}
