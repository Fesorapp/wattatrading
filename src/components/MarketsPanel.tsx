import * as React from "react";
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Flame,
  Inbox,
  RefreshCw,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import {
  formatCompact,
  formatQuotePrice,
  formatSignedPercent,
  formatTime,
  toneClass,
} from "@/lib/format";
import type { MarketMovers, MoverRow, SectorRow } from "@/lib/types";
import { cn } from "@/lib/utils";

export interface MarketsPanelProps {
  onSelectSymbol?: (symbol: string) => void;
  className?: string;
}

const EMPTY_ROWS: MoverRow[] = [];
const EMPTY_SECTORS: SectorRow[] = [];
const EMPTY_MOVERS: MarketMovers = {
  gainers: EMPTY_ROWS,
  losers: EMPTY_ROWS,
  active: EMPTY_ROWS,
  trending: EMPTY_ROWS,
  sectors: EMPTY_SECTORS,
  fetchedAt: 0,
};

function finite(value: number | null | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function rowList(value: MoverRow[] | undefined): MoverRow[] {
  return Array.isArray(value) ? value : EMPTY_ROWS;
}

function sectorList(value: SectorRow[] | undefined): SectorRow[] {
  return Array.isArray(value) ? value : EMPTY_SECTORS;
}

function normalizeMovers(data: MarketMovers | null | undefined): MarketMovers {
  if (!data) return EMPTY_MOVERS;
  return {
    gainers: rowList(data.gainers),
    losers: rowList(data.losers),
    active: rowList(data.active),
    trending: rowList(data.trending),
    sectors: sectorList(data.sectors),
    fetchedAt: finite(data.fetchedAt) ?? 0,
  };
}

interface SectorStyle {
  text: string;
  background: string;
  border: string;
}

/** Verde/rojo con opacidad creciente según la magnitud del cambio. */
function sectorStyle(changePct: number | null): SectorStyle {
  if (changePct == null || changePct === 0) {
    return {
      text: changePct == null ? "var(--dim)" : "var(--muted)",
      background: "color-mix(in srgb, var(--fg) 4%, transparent)",
      border: "var(--line)",
    };
  }
  const token = changePct > 0 ? "var(--up)" : "var(--down)";
  const strength = Math.min(Math.abs(changePct) / 3, 1);
  const fill = Math.round(14 + strength * 30);
  const edge = Math.round(22 + strength * 45);
  return {
    text: token,
    background: `color-mix(in srgb, ${token} ${fill}%, transparent)`,
    border: `color-mix(in srgb, ${token} ${edge}%, var(--line))`,
  };
}

function SectorCell({ sector }: { sector: SectorRow }): React.ReactElement {
  const pct = finite(sector.changePct);
  const style = sectorStyle(pct);
  return (
    <div
      className="flex min-w-0 flex-col gap-0.5 rounded-[9px] border px-2.5 py-2"
      style={{ backgroundColor: style.background, borderColor: style.border }}
      title={`${sector.name} (${sector.symbol})`}
    >
      <div className="flex items-baseline justify-between gap-2">
        <span className="truncate text-[11.5px] font-medium text-fg">
          {sector.name}
        </span>
        <span
          className="num shrink-0 text-[11.5px] font-semibold"
          style={{ color: style.text }}
        >
          {formatSignedPercent(pct, 2)}
        </span>
      </div>
      <span className="truncate text-[10px] text-dim">{sector.symbol}</span>
    </div>
  );
}

type ListTone = "up" | "down" | "brand" | "neutral";

function MoveList({
  title,
  icon: Icon,
  rows,
  tone,
  onSelectSymbol,
  meta,
}: {
  title: string;
  icon: typeof TrendingUp;
  rows: MoverRow[];
  tone: ListTone;
  onSelectSymbol?: (symbol: string) => void;
  meta?: (row: MoverRow) => string | null;
}): React.ReactElement {
  const iconClass =
    tone === "up"
      ? "text-up"
      : tone === "down"
        ? "text-down"
        : tone === "brand"
          ? "text-brand"
          : "text-muted";
  return (
    <div className="flex min-w-0 flex-col gap-1.5 rounded-[10px] border border-line bg-panel-2 p-2.5">
      <div className="flex items-center gap-1.5">
        <Icon className={cn("h-3.5 w-3.5", iconClass)} aria-hidden="true" />
        <h3 className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-muted">
          {title}
        </h3>
        <span className="num ml-auto text-[10px] text-dim">{rows.length}</span>
      </div>
      {rows.length === 0 ? (
        <p className="px-1 py-2 text-[11px] text-dim">Sin datos.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-line/60">
          {rows.map((row, index) => {
            const extra = meta ? meta(row) : null;
            return (
              <li
                key={`${row.symbol}-${index}`}
                className="flex items-center justify-between gap-2 py-1.5 first:pt-0.5 last:pb-0.5"
              >
                <div className="flex min-w-0 items-center gap-1.5">
                  {onSelectSymbol ? (
                    <button
                      type="button"
                      onClick={() => onSelectSymbol(row.symbol)}
                      title={`Seleccionar ${row.symbol}`}
                      className="focus-ring num shrink-0 rounded-[6px] px-1 py-0.5 text-[11.5px] font-semibold text-fg transition-colors hover:bg-white/[0.06] hover:text-brand"
                    >
                      {row.symbol}
                    </button>
                  ) : (
                    <span className="num shrink-0 px-1 py-0.5 text-[11.5px] font-semibold text-fg">
                      {row.symbol}
                    </span>
                  )}
                  <span
                    className="min-w-0 truncate text-[10.5px] text-muted"
                    title={row.name}
                  >
                    {row.name}
                    {extra ? (
                      <span className="ml-1 text-dim">· {extra}</span>
                    ) : null}
                  </span>
                </div>
                <div className="flex shrink-0 flex-col items-end leading-tight">
                  <span className="num text-[11px] text-fg/90">
                    {formatQuotePrice(row.symbol, row.price)}
                  </span>
                  <span
                    className={cn(
                      "num text-[10.5px] font-medium",
                      toneClass(row.changePct),
                    )}
                  >
                    {formatSignedPercent(row.changePct, 2)}
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export function MarketsPanel({
  onSelectSymbol,
  className,
}: MarketsPanelProps): React.ReactElement {
  const [reloadToken, setReloadToken] = React.useState(0);
  const requestKey = `movers#${reloadToken}`;
  const [result, setResult] = React.useState<{
    key: string;
    data: MarketMovers;
  } | null>(null);
  const [failure, setFailure] = React.useState<{
    key: string;
    message: string;
  } | null>(null);

  // Carga cancelable; el estado mostrado se deriva de la clave de la petición vigente.
  React.useEffect(() => {
    let cancelled = false;
    const key = `movers#${reloadToken}`;
    api
      .fetchMarketMovers()
      .then((data) => {
        if (cancelled) return;
        setResult({ key, data: normalizeMovers(data) });
        setFailure(null);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setFailure({
          key,
          message: err instanceof Error ? err.message : String(err),
        });
      });
    return () => {
      cancelled = true;
    };
  }, [reloadToken]);

  const current = result && result.key === requestKey ? result : null;
  const loading = current === null;
  const error = failure && failure.key === requestKey ? failure.message : null;
  const movers = current ? current.data : EMPTY_MOVERS;
  const isEmpty =
    movers.gainers.length === 0 &&
    movers.losers.length === 0 &&
    movers.active.length === 0 &&
    movers.trending.length === 0 &&
    movers.sectors.length === 0;
  const retry = () => setReloadToken((token) => token + 1);

  return (
    <section
      className={cn("panel flex min-h-0 flex-col gap-3 p-3", className)}
      aria-label="Mercados"
    >
      <header className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <BarChart3 className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
          <h2 className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-muted">
            Mercados
          </h2>
        </div>
        {!loading && !error && movers.fetchedAt > 0 ? (
          <span className="num text-[10.5px] text-dim">
            Actualizado {formatTime(movers.fetchedAt)}
          </span>
        ) : null}
      </header>

      {error ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-[9px] border border-down/25 bg-down/10 px-2.5 py-2 text-[11px]"
        >
          <AlertTriangle
            className="mt-0.5 h-3.5 w-3.5 shrink-0 text-down"
            aria-hidden="true"
          />
          <div className="min-w-0 flex-1">
            <p className="font-medium text-down">No se pudo cargar el mercado</p>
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
        <div
          className="flex flex-col gap-3"
          aria-busy="true"
          aria-label="Cargando datos de mercado"
        >
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 xl:grid-cols-4">
            {Array.from({ length: 11 }).map((_, index) => (
              <Skeleton key={index} className="h-[52px] w-full rounded-[9px]" />
            ))}
          </div>
          <div className="grid gap-2.5 lg:grid-cols-2">
            {Array.from({ length: 4 }).map((_, index) => (
              <div
                key={index}
                className="flex flex-col gap-2 rounded-[10px] border border-line bg-panel-2 p-2.5"
              >
                <Skeleton className="h-3 w-24" />
                {Array.from({ length: 4 }).map((__, row) => (
                  <div
                    key={row}
                    className="flex items-center justify-between gap-2"
                  >
                    <Skeleton className="h-3 w-28" />
                    <Skeleton className="h-3 w-14" />
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
      ) : isEmpty ? (
        <div className="flex flex-col items-center justify-center gap-1.5 rounded-[10px] border border-line bg-white/[0.02] px-4 py-7 text-center">
          <Inbox className="h-5 w-5 text-dim" aria-hidden="true" />
          <p className="text-[12px] text-muted">
            Sin datos de mercado disponibles.
          </p>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pr-0.5">
          <section
            className="flex flex-col gap-1.5"
            aria-label="Mapa de calor por sector"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-muted">
                Sectores
              </h3>
              <span className="text-[10px] text-dim">Variación de la sesión</span>
            </div>
            {movers.sectors.length === 0 ? (
              <p className="rounded-[9px] border border-line bg-panel-2 px-2.5 py-3 text-[11px] text-dim">
                Sin datos sectoriales.
              </p>
            ) : (
              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 xl:grid-cols-4">
                {movers.sectors.map((sector, index) => (
                  <SectorCell
                    key={`${sector.symbol}-${index}`}
                    sector={sector}
                  />
                ))}
              </div>
            )}
          </section>

          <div className="grid gap-2.5 lg:grid-cols-2">
            <MoveList
              title="Ganadores"
              icon={TrendingUp}
              rows={movers.gainers}
              tone="up"
              onSelectSymbol={onSelectSymbol}
            />
            <MoveList
              title="Perdedores"
              icon={TrendingDown}
              rows={movers.losers}
              tone="down"
              onSelectSymbol={onSelectSymbol}
            />
            <MoveList
              title="Más activos"
              icon={Activity}
              rows={movers.active}
              tone="neutral"
              onSelectSymbol={onSelectSymbol}
              meta={(row) =>
                finite(row.volume) != null
                  ? `Vol. ${formatCompact(row.volume)}`
                  : null
              }
            />
            <MoveList
              title="Tendencia"
              icon={Flame}
              rows={movers.trending}
              tone="brand"
              onSelectSymbol={onSelectSymbol}
              meta={(row) =>
                finite(row.marketCap) != null
                  ? `Cap. ${formatCompact(row.marketCap)}`
                  : null
              }
            />
          </div>
        </div>
      )}
    </section>
  );
}
