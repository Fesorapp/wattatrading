import * as React from "react";
import { AlertTriangle, Clock, ExternalLink, Inbox, Newspaper, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { relativeAge, safeExternalUrl } from "@/components/NewsPanel";
import { api } from "@/lib/api";
import type { MarketNewsItem } from "@/lib/types";
import { cn } from "@/lib/utils";

const SOURCES: Array<{ id: string; label: string; dot: string }> = [
  { id: "coindesk", label: "CoinDesk", dot: "bg-warn" },
  { id: "investing", label: "Investing.com", dot: "bg-brand" },
  { id: "fxstreet", label: "FXStreet", dot: "bg-up" },
];

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function FilterChip({
  active,
  label,
  count,
  dot,
  onClick,
}: {
  active: boolean;
  label: string;
  count: number;
  dot?: string;
  onClick: () => void;
}): React.ReactElement {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10.5px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20",
        active
          ? "border-brand/50 bg-brand/10 text-fg"
          : "border-line bg-white/[0.02] text-muted hover:border-line-strong hover:text-fg",
      )}
    >
      {dot ? (
        <span className={cn("h-1.5 w-1.5 rounded-full", dot)} aria-hidden="true" />
      ) : null}
      {label}
      <span className="num text-[9.5px] text-dim">{count}</span>
    </button>
  );
}

function NewsCard({
  item,
  now,
}: {
  item: MarketNewsItem;
  now: number;
}): React.ReactElement {
  const [imageFailed, setImageFailed] = React.useState(false);
  const sourceKey = String(item.source);
  const meta = SOURCES.find((entry) => entry.id === sourceKey);
  const href = safeExternalUrl(item.link);
  const age = item.publishedAt > 0 ? relativeAge(item.publishedAt, now) : "";
  const summary = item.summary?.trim();
  const image = imageFailed ? null : safeExternalUrl(item.image ?? "");

  const content = (
    <>
      {image ? (
        <img
          src={image}
          alt=""
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setImageFailed(true)}
          className="h-[58px] w-[84px] shrink-0 rounded-[7px] border border-line object-cover max-sm:h-[52px] max-sm:w-[70px]"
        />
      ) : null}
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="flex items-center gap-1.5 text-[10px] text-muted">
          <span className="inline-flex shrink-0 items-center gap-1 font-medium">
            <span
              className={cn("h-1.5 w-1.5 rounded-full", meta?.dot ?? "bg-dim")}
              aria-hidden="true"
            />
            {meta?.label ?? sourceKey}
          </span>
          {age ? (
            <span className="inline-flex items-center gap-1 whitespace-nowrap text-dim">
              <Clock className="h-2.5 w-2.5" aria-hidden="true" />
              {age}
            </span>
          ) : null}
          <ExternalLink
            className="ml-auto h-3 w-3 shrink-0 text-dim"
            aria-hidden="true"
          />
        </span>
        <span className="line-clamp-2 text-[12.5px] font-medium leading-snug text-fg transition-colors duration-150 group-hover:text-brand">
          {item.title}
        </span>
        {summary ? (
          <span className="line-clamp-2 text-[11px] leading-snug text-muted">
            {summary}
          </span>
        ) : null}
      </span>
    </>
  );

  return (
    <li className="h-full">
      {href ? (
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          title="Abrir noticia en el navegador"
          className="group flex h-full items-start gap-2.5 rounded-[10px] border border-line bg-panel-2 p-2.5 transition-colors duration-150 hover:border-line-strong hover:bg-white/[0.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20"
        >
          {content}
        </a>
      ) : (
        <div className="flex h-full items-start gap-2.5 rounded-[10px] border border-line bg-panel-2 p-2.5">
          {content}
        </div>
      )}
    </li>
  );
}

function NewsSkeleton(): React.ReactElement {
  return (
    <ul className="grid grid-cols-1 gap-2 lg:grid-cols-2" aria-hidden="true">
      {Array.from({ length: 6 }).map((_, index) => (
        <li
          key={index}
          className="flex items-start gap-2.5 rounded-[10px] border border-line bg-panel-2 p-2.5"
        >
          <Skeleton className="h-[58px] w-[84px] shrink-0 rounded-[7px] max-sm:h-[52px] max-sm:w-[70px]" />
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <Skeleton className="h-2.5 w-28 rounded" />
            <Skeleton className="h-3 w-full rounded" />
            <Skeleton className="h-2.5 w-4/5 rounded" />
          </div>
        </li>
      ))}
    </ul>
  );
}

export interface MarketNewsPanelProps {
  className?: string;
}

/** Visor de noticias de mercado: CoinDesk, Investing.com y FXStreet con actualización manual. */
export function MarketNewsPanel({
  className,
}: MarketNewsPanelProps): React.ReactElement {
  const [items, setItems] = React.useState<MarketNewsItem[] | null>(null);
  const [updatedAt, setUpdatedAt] = React.useState(0);
  const [failure, setFailure] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(true);
  const [reloadToken, setReloadToken] = React.useState(0);
  const [source, setSource] = React.useState<string>("all");
  const [now, setNow] = React.useState(() => Date.now());

  React.useEffect(() => {
    let cancelled = false;
    setBusy(true);
    api
      .fetchMarketNews(reloadToken > 0)
      .then((data) => {
        if (cancelled) return;
        setItems(Array.isArray(data) ? data : []);
        setUpdatedAt(Date.now());
        setFailure(null);
        setBusy(false);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setFailure(errorMessage(error));
        setBusy(false);
      });
    return () => {
      cancelled = true;
    };
  }, [reloadToken]);

  React.useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  const list = React.useMemo(() => items ?? [], [items]);
  const counts = React.useMemo(() => {
    const map: Record<string, number> = {};
    for (const item of list) {
      const key = String(item.source);
      map[key] = (map[key] ?? 0) + 1;
    }
    return map;
  }, [list]);
  const shown =
    source === "all"
      ? list
      : list.filter((item) => String(item.source) === source);
  const refresh = () => setReloadToken((token) => token + 1);

  return (
    <section
      className={cn(
        "panel flex min-h-0 flex-1 flex-col overflow-hidden",
        className,
      )}
      aria-label="Visor de noticias de mercado"
    >
      <header className="flex shrink-0 items-center gap-2 border-b border-line px-3.5 py-2.5">
        <Newspaper className="h-3.5 w-3.5 shrink-0 text-brand" aria-hidden="true" />
        <h2 className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-muted">
          Noticias de mercado
        </h2>
        <span className="num hidden whitespace-nowrap text-[10px] text-dim sm:inline">
          {updatedAt > 0
            ? `Actualizado ${relativeAge(updatedAt, now)}`
            : "Cargando…"}
        </span>
        <button
          type="button"
          onClick={refresh}
          disabled={busy}
          aria-label="Actualizar noticias"
          title="Actualizar noticias"
          className="ml-auto inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] text-muted transition-colors duration-150 hover:bg-white/[0.06] hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 disabled:opacity-60"
        >
          <RefreshCw
            className={cn("h-3.5 w-3.5", busy ? "animate-spin" : undefined)}
          />
        </button>
      </header>

      <div
        className="flex shrink-0 flex-wrap items-center gap-1.5 px-3.5 pb-1 pt-2.5"
        role="group"
        aria-label="Filtrar noticias por fuente"
      >
        <FilterChip
          active={source === "all"}
          onClick={() => setSource("all")}
          label="Todas"
          count={list.length}
        />
        {SOURCES.map((entry) => (
          <FilterChip
            key={entry.id}
            active={source === entry.id}
            onClick={() => setSource(entry.id)}
            label={entry.label}
            count={counts[entry.id] ?? 0}
            dot={entry.dot}
          />
        ))}
      </div>

      {failure && list.length > 0 ? (
        <div
          className="mx-3.5 mt-2 flex shrink-0 items-center gap-2 rounded-[9px] border border-down/25 bg-down/10 px-2.5 py-1.5 text-[10.5px] text-fg"
          role="status"
        >
          <AlertTriangle className="h-3 w-3 shrink-0 text-down" aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate" title={failure}>
            No se pudieron actualizar: {failure}
          </span>
          <button
            type="button"
            onClick={refresh}
            className="shrink-0 rounded-[6px] px-1.5 py-0.5 text-[10.5px] font-medium text-brand transition-colors duration-150 hover:bg-brand/10"
          >
            Reintentar
          </button>
        </div>
      ) : null}

      <div className="min-h-0 flex-1 overflow-y-auto px-3.5 pb-3.5 pt-2.5">
        {items === null && busy ? <NewsSkeleton /> : null}

        {items === null && !busy && failure ? (
          <div className="flex h-full min-h-[260px] flex-col items-center justify-center gap-2.5 px-6 text-center">
            <span className="flex h-9 w-9 items-center justify-center rounded-full border border-down/25 bg-down/10">
              <AlertTriangle className="h-4 w-4 text-down" aria-hidden="true" />
            </span>
            <p className="text-[12.5px] font-medium text-fg">
              No se pudieron cargar las noticias
            </p>
            <p className="max-w-[420px] break-words text-[11px] leading-relaxed text-muted">
              {failure}
            </p>
            <Button
              variant="default"
              size="sm"
              onClick={refresh}
              className="mt-1"
            >
              <RefreshCw className="h-3 w-3" />
              Reintentar
            </Button>
          </div>
        ) : null}

        {items !== null && shown.length === 0 ? (
          <div className="flex h-full min-h-[260px] flex-col items-center justify-center gap-2 px-6 text-center text-muted">
            <Inbox className="h-5 w-5 text-dim" aria-hidden="true" />
            <p className="text-[12px]">
              No hay noticias{" "}
              {source === "all" ? "disponibles" : "de esta fuente"} ahora mismo.
            </p>
          </div>
        ) : null}

        {shown.length > 0 ? (
          <ul className="grid grid-cols-1 gap-2 lg:grid-cols-2">
            {shown.map((item) => (
              <NewsCard key={item.id} item={item} now={now} />
            ))}
          </ul>
        ) : null}
      </div>
    </section>
  );
}
