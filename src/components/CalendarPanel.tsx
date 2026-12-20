import * as React from "react";
import {
  AlertTriangle,
  BarChart3,
  CalendarClock,
  CalendarDays,
  CircleDollarSign,
  Clock,
  Inbox,
  Landmark,
  RefreshCw,
  Split,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import { formatMoney } from "@/lib/format";
import type { CalendarEvent } from "@/lib/types";
import { cn } from "@/lib/utils";

const MAX_SYMBOLS = 15;
const HORIZON_DAYS = 45;
const DAY_MS = 86_400_000;

export interface CalendarPanelProps {
  symbols: string[];
  onSelectSymbol?: (symbol: string) => void;
  className?: string;
}

interface EventTypeMeta {
  label: string;
  color: string;
  icon: typeof BarChart3;
}

const EVENT_TYPES: Record<string, EventTypeMeta> = {
  earnings: { label: "Resultados", color: "var(--brand)", icon: BarChart3 },
  ex_dividend: { label: "Ex-dividendo", color: "var(--warn)", icon: CalendarClock },
  dividend: { label: "Pago de dividendo", color: "var(--up)", icon: CircleDollarSign },
  split: { label: "Split", color: "#a78bfa", icon: Split },
  macro: { label: "Macro", color: "#38bdf8", icon: Landmark },
};

const FALLBACK_TYPE: EventTypeMeta = {
  label: "Evento",
  color: "var(--muted)",
  icon: CalendarDays,
};

const TIME_LABELS: Record<string, string> = {
  pre: "Premercado",
  post: "Tras cierre",
  during: "En sesión",
};

interface DayGroup {
  key: string;
  dayDiff: number;
  title: string;
  meta: string;
  events: CalendarEvent[];
}

const EMPTY_GROUPS: DayGroup[] = [];

function finite(value: number | null | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function startOfLocalDay(ts: number): number {
  const date = new Date(ts);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

function capitalize(text: string): string {
  return text.charAt(0).toLocaleUpperCase("es-ES") + text.slice(1);
}

function fullDayLabel(dayStart: number): string {
  return capitalize(
    new Date(dayStart).toLocaleDateString("es-ES", {
      weekday: "long",
      day: "numeric",
      month: "long",
    }),
  );
}

function shortDayLabel(dayStart: number): string {
  return new Date(dayStart).toLocaleDateString("es-ES", {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
}

/** Agrupa por día los eventos entre hoy y los próximos 45 días (descarta pasados). */
function buildGroups(events: CalendarEvent[], now: number): DayGroup[] {
  const today = startOfLocalDay(now);
  const buckets = new Map<number, CalendarEvent[]>();
  for (const event of events) {
    if (!Number.isFinite(event.date)) continue;
    const day = startOfLocalDay(event.date);
    const diff = Math.round((day - today) / DAY_MS);
    if (diff < 0 || diff > HORIZON_DAYS) continue;
    const bucket = buckets.get(day);
    if (bucket) bucket.push(event);
    else buckets.set(day, [event]);
  }
  return [...buckets.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([day, list]) => {
      const dayDiff = Math.round((day - today) / DAY_MS);
      const sorted = [...list].sort((a, b) => a.date - b.date);
      const count = sorted.length;
      return {
        key: String(day),
        dayDiff,
        title:
          dayDiff === 0 ? "Hoy" : dayDiff === 1 ? "Mañana" : fullDayLabel(day),
        meta:
          dayDiff <= 1
            ? shortDayLabel(day)
            : `${count} ${count === 1 ? "evento" : "eventos"}`,
        events: sorted,
      };
    });
}

function EventRow({
  event,
  onSelectSymbol,
}: {
  event: CalendarEvent;
  onSelectSymbol?: (symbol: string) => void;
}): React.ReactElement {
  const meta = EVENT_TYPES[event.type] ?? FALLBACK_TYPE;
  const Icon = meta.icon;
  const slot = event.time ? (TIME_LABELS[event.time] ?? null) : null;
  const amount = finite(event.amount);
  const estimate = finite(event.estimate);
  const detail = event.detail?.trim() || null;
  const name = event.name?.trim();
  return (
    <li className="rounded-[9px] border border-line bg-panel-2 px-2.5 py-2 transition-colors hover:border-line-strong">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        {onSelectSymbol ? (
          <button
            type="button"
            onClick={() => onSelectSymbol(event.symbol)}
            title={`Seleccionar ${event.symbol}`}
            className="focus-ring num rounded-[6px] px-1 py-px text-[11.5px] font-semibold text-fg transition-colors hover:bg-white/[0.06] hover:text-brand"
          >
            {event.symbol}
          </button>
        ) : (
          <span className="num px-1 py-px text-[11.5px] font-semibold text-fg">
            {event.symbol}
          </span>
        )}
        {name ? (
          <span className="min-w-0 truncate text-[11px] text-muted">{name}</span>
        ) : null}
        <span
          className="ml-auto inline-flex shrink-0 items-center gap-1 rounded-full border px-1.5 py-px text-[10px] font-medium"
          style={{
            color: meta.color,
            borderColor: `color-mix(in srgb, ${meta.color} 35%, transparent)`,
            backgroundColor: `color-mix(in srgb, ${meta.color} 12%, transparent)`,
          }}
        >
          <Icon className="h-3 w-3" aria-hidden="true" />
          {meta.label}
        </span>
      </div>
      {slot || amount != null || estimate != null || detail ? (
        <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[10.5px] text-muted">
          {slot ? (
            <span className="inline-flex items-center gap-1 text-fg/80">
              <Clock className="h-3 w-3 text-dim" aria-hidden="true" />
              {slot}
            </span>
          ) : null}
          {amount != null ? (
            <span>
              <span className="text-dim">Importe </span>
              <span className="num text-fg/85">{formatMoney(amount, 2)}</span>
            </span>
          ) : null}
          {estimate != null ? (
            <span>
              <span className="text-dim">BPA est. </span>
              <span className="num text-fg/85">{formatMoney(estimate, 2)}</span>
            </span>
          ) : null}
          {detail ? <span className="min-w-0 break-words">{detail}</span> : null}
        </div>
      ) : null}
    </li>
  );
}

export function CalendarPanel({
  symbols,
  onSelectSymbol,
  className,
}: CalendarPanelProps): React.ReactElement {
  const symbolsKey = symbols.join(",");
  const [reloadToken, setReloadToken] = React.useState(0);
  const requestKey = `${symbolsKey}#${reloadToken}`;
  const [result, setResult] = React.useState<{
    key: string;
    groups: DayGroup[];
  } | null>(null);
  const [failure, setFailure] = React.useState<{
    key: string;
    message: string;
  } | null>(null);

  // Carga cancelable; los grupos se calculan al recibir los datos (hoy + 45 días).
  React.useEffect(() => {
    let cancelled = false;
    const limited = symbolsKey ? symbolsKey.split(",").slice(0, MAX_SYMBOLS) : [];
    const key = `${symbolsKey}#${reloadToken}`;
    api
      .fetchCalendar(limited)
      .then((data) => {
        if (cancelled) return;
        const list = Array.isArray(data) ? data : [];
        setResult({ key, groups: buildGroups(list, Date.now()) });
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
  }, [symbolsKey, reloadToken]);

  const current = result && result.key === requestKey ? result : null;
  const loading = current === null;
  const error = failure && failure.key === requestKey ? failure.message : null;
  const groups = current ? current.groups : EMPTY_GROUPS;
  const total = groups.reduce((sum, group) => sum + group.events.length, 0);
  const retry = () => setReloadToken((token) => token + 1);

  return (
    <section
      className={cn("panel flex min-h-0 flex-col gap-3 p-3", className)}
      aria-label="Calendario"
    >
      <header className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <CalendarDays className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
          <h2 className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-muted">
            Calendario
          </h2>
        </div>
        {!loading && !error ? (
          <span className="num text-[10.5px] text-dim">
            {total} {total === 1 ? "evento" : "eventos"}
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
            <p className="font-medium text-down">No se pudo cargar el calendario</p>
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
          aria-label="Cargando calendario"
        >
          {Array.from({ length: 3 }).map((_, group) => (
            <div key={group} className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <Skeleton className="h-3 w-24" />
                <Skeleton className="h-2.5 w-16" />
              </div>
              {Array.from({ length: 2 }).map((__, row) => (
                <div
                  key={row}
                  className="flex flex-col gap-1.5 rounded-[9px] border border-line bg-panel-2 p-2.5"
                >
                  <div className="flex items-center gap-2">
                    <Skeleton className="h-3 w-14" />
                    <Skeleton className="h-2.5 w-28" />
                  </div>
                  <Skeleton className="h-2.5 w-40" />
                </div>
              ))}
            </div>
          ))}
        </div>
      ) : groups.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-1.5 rounded-[10px] border border-line bg-white/[0.02] px-4 py-7 text-center">
          <Inbox className="h-5 w-5 text-dim" aria-hidden="true" />
          <p className="text-[12px] text-muted">
            Sin eventos próximos para estos activos.
          </p>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pr-0.5">
          {groups.map((group) => (
            <section
              key={group.key}
              className="flex flex-col gap-1.5"
              aria-label={`Eventos de ${group.title}`}
            >
              <div className="flex items-baseline justify-between gap-2">
                <h3
                  className={cn(
                    "text-[11px] font-semibold",
                    group.dayDiff <= 1 ? "text-brand" : "text-fg",
                  )}
                >
                  {group.title}
                </h3>
                <span
                  className={cn(
                    "num text-[10px]",
                    group.dayDiff <= 1 ? "text-muted" : "text-dim",
                  )}
                >
                  {group.meta}
                </span>
              </div>
              <ul className="flex flex-col gap-1.5">
                {group.events.map((event) => (
                  <EventRow
                    key={event.id}
                    event={event}
                    onSelectSymbol={onSelectSymbol}
                  />
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </section>
  );
}
