import * as React from "react";
import {
  AlertTriangle,
  Clock,
  ExternalLink,
  Inbox,
  Newspaper,
  RefreshCw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import type { NewsItem } from "@/lib/types";
import { cn } from "@/lib/utils";

const MAX_SYMBOLS = 15;
const MAX_NEWS = 150;
const EMPTY_NEWS: NewsItem[] = [];

export interface NewsPanelProps {
  symbols: string[];
  focusSymbol?: string;
  onSelectSymbol?: (symbol: string) => void;
  className?: string;
}

/** Antigüedad relativa compacta en español ("hace 5 min", "hace 2 h", "hace 3 días"). */
function relativeAge(at: number, now: number): string {
  if (!Number.isFinite(at)) return "";
  const diff = Math.max(0, now - at);
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 1) return "ahora mismo";
  if (minutes < 60) return `hace ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `hace ${hours} h`;
  const days = Math.floor(hours / 24);
  if (days <= 30) return days === 1 ? "hace 1 día" : `hace ${days} días`;
  return new Date(at).toLocaleDateString("es-ES", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

/** Solo permite enlaces externos http(s); cualquier otro se muestra como texto. */
function safeExternalUrl(value: string): string | null {
  const raw = typeof value === "string" ? value.trim() : "";
  return /^https?:\/\//i.test(raw) ? raw : null;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function symbolsOf(item: NewsItem): string[] {
  return Array.isArray(item.symbols) ? item.symbols.filter(Boolean) : [];
}

function NewsRow({
  item,
  now,
  onSelectSymbol,
}: {
  item: NewsItem;
  now: number;
  onSelectSymbol?: (symbol: string) => void;
}): React.ReactElement {
  const href = safeExternalUrl(item.link);
  const publisher = item.publisher?.trim();
  const age = relativeAge(item.publishedAt, now);
  const itemSymbols = symbolsOf(item);
  return (
    <li className="rounded-[9px] border border-line bg-panel-2 px-2.5 py-2 transition-colors hover:border-line-strong">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[10.5px] text-muted">
        {age ? (
          <span className="inline-flex items-center gap-1">
            <Clock className="h-3 w-3 text-dim" aria-hidden="true" />
            {age}
          </span>
        ) : null}
        {publisher ? <span className="truncate">{publisher}</span> : null}
        {itemSymbols.length > 0 ? (
          <span className="ml-auto flex flex-wrap items-center gap-1">
            {itemSymbols.map((symbol) =>
              onSelectSymbol ? (
                <button
                  key={symbol}
                  type="button"
                  onClick={() => onSelectSymbol(symbol)}
                  title={`Seleccionar ${symbol}`}
                  className="focus-ring num rounded-[6px] border border-brand/30 bg-brand/10 px-1.5 py-px text-[10px] font-medium text-brand transition-colors hover:bg-brand/20"
                >
                  {symbol}
                </button>
              ) : (
                <span
                  key={symbol}
                  className="num rounded-[6px] border border-line bg-white/[0.04] px-1.5 py-px text-[10px] font-medium text-muted"
                >
                  {symbol}
                </span>
              ),
            )}
          </span>
        ) : null}
      </div>
      {href ? (
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="group mt-1 inline-flex items-start gap-1 text-[12.5px] font-medium leading-snug text-fg transition-colors hover:text-brand"
        >
          <span className="min-w-0">{item.title}</span>
          <ExternalLink
            className="mt-0.5 h-3 w-3 shrink-0 text-dim transition-colors group-hover:text-brand"
            aria-hidden="true"
          />
        </a>
      ) : (
        <p className="mt-1 text-[12.5px] font-medium leading-snug text-fg">
          {item.title}
        </p>
      )}
    </li>
  );
}

export function NewsPanel({
  symbols,
  focusSymbol,
  onSelectSymbol,
  className,
}: NewsPanelProps): React.ReactElement {
  const symbolsKey = symbols.join(",");
  const focusKey = focusSymbol?.trim() ?? "";
  const [reloadToken, setReloadToken] = React.useState(0);
  const requestKey = `${symbolsKey}#${reloadToken}`;
  const [result, setResult] = React.useState<{
    key: string;
    items: NewsItem[];
    now: number;
  } | null>(null);
  const [failure, setFailure] = React.useState<{
    key: string;
    message: string;
  } | null>(null);
  const [pick, setPick] = React.useState<{
    focus: string;
    scope: string;
    value: string | null;
  } | null>(null);

  // Carga cancelable; el estado mostrado se deriva de la clave de la petición vigente.
  React.useEffect(() => {
    let cancelled = false;
    const limited = symbolsKey ? symbolsKey.split(",").slice(0, MAX_SYMBOLS) : [];
    const key = `${symbolsKey}#${reloadToken}`;
    api
      .fetchNews(limited)
      .then((data) => {
        if (cancelled) return;
        setResult({
          key,
          items: Array.isArray(data) ? data : [],
          now: Date.now(),
        });
        setFailure(null);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setFailure({ key, message: errorMessage(err) });
      });
    return () => {
      cancelled = true;
    };
  }, [symbolsKey, reloadToken]);

  const current = result && result.key === requestKey ? result : null;
  const loading = current === null;
  const error = failure && failure.key === requestKey ? failure.message : null;
  const items = current ? current.items : EMPTY_NEWS;
  const now = current ? current.now : 0;
  // Filtro por ticker: si cambian focusSymbol o los símbolos, se reinicia sin efectos.
  const picked =
    pick !== null && pick.focus === focusKey && pick.scope === symbolsKey
      ? pick.value
      : focusKey || null;
  const choose = (value: string | null) =>
    setPick({ focus: focusKey, scope: symbolsKey, value });

  const sorted = React.useMemo(() => {
    const list = [...items];
    list.sort((a, b) => {
      const at = Number.isFinite(b.publishedAt) ? b.publishedAt : 0;
      const bt = Number.isFinite(a.publishedAt) ? a.publishedAt : 0;
      return at - bt;
    });
    return list.slice(0, MAX_NEWS);
  }, [items]);

  const tickers = React.useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const item of sorted) {
      for (const symbol of symbolsOf(item)) {
        if (!seen.has(symbol)) {
          seen.add(symbol);
          out.push(symbol);
        }
      }
    }
    return out;
  }, [sorted]);

  const shown = React.useMemo(() => {
    if (!picked) return sorted;
    return sorted.filter((item) => symbolsOf(item).includes(picked));
  }, [sorted, picked]);

  const retry = () => setReloadToken((token) => token + 1);

  return (
    <section
      className={cn("panel flex min-h-0 flex-col gap-3 p-3", className)}
      aria-label="Noticias"
    >
      <header className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Newspaper className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
          <h2 className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-muted">
            Noticias
          </h2>
        </div>
        {!loading && !error ? (
          <span className="num text-[10.5px] text-dim">
            {shown.length} {shown.length === 1 ? "noticia" : "noticias"}
          </span>
        ) : null}
      </header>

      {tickers.length > 0 && !error ? (
        <div
          className="flex flex-wrap items-center gap-1.5"
          role="group"
          aria-label="Filtrar por símbolo"
        >
          <button
            type="button"
            onClick={() => choose(null)}
            aria-pressed={picked == null}
            className={cn(
              "focus-ring rounded-full border px-2 py-0.5 text-[10.5px] font-medium transition-colors",
              picked == null
                ? "border-brand/45 bg-brand/15 text-fg"
                : "border-line bg-white/[0.03] text-muted hover:border-line-strong hover:text-fg",
            )}
          >
            Todos
          </button>
          {tickers.map((ticker) => {
            const active = picked === ticker;
            return (
              <button
                key={ticker}
                type="button"
                onClick={() => choose(active ? null : ticker)}
                aria-pressed={active}
                className={cn(
                  "focus-ring num rounded-full border px-2 py-0.5 text-[10.5px] font-medium transition-colors",
                  active
                    ? "border-brand/45 bg-brand/15 text-fg"
                    : "border-line bg-white/[0.03] text-muted hover:border-line-strong hover:text-fg",
                )}
              >
                {ticker}
              </button>
            );
          })}
        </div>
      ) : null}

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
            <p className="font-medium text-down">No se pudieron cargar las noticias</p>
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
          className="flex flex-col gap-2.5"
          aria-busy="true"
          aria-label="Cargando noticias"
        >
          <div className="flex gap-1.5 overflow-hidden">
            {Array.from({ length: 5 }).map((_, index) => (
              <Skeleton key={index} className="h-5 w-14 shrink-0 rounded-full" />
            ))}
          </div>
          {Array.from({ length: 6 }).map((_, index) => (
            <div
              key={index}
              className="flex flex-col gap-1.5 rounded-[9px] border border-line bg-panel-2 p-2.5"
            >
              <div className="flex items-center gap-2">
                <Skeleton className="h-2.5 w-16" />
                <Skeleton className="h-2.5 w-20" />
              </div>
              <Skeleton className="h-3 w-full" />
              <Skeleton className="h-3 w-2/3" />
            </div>
          ))}
        </div>
      ) : shown.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-1.5 rounded-[10px] border border-line bg-white/[0.02] px-4 py-7 text-center">
          <Inbox className="h-5 w-5 text-dim" aria-hidden="true" />
          <p className="text-[12px] text-muted">
            Sin noticias recientes para estos símbolos.
          </p>
          {picked ? (
            <button
              type="button"
              onClick={() => choose(null)}
              className="focus-ring rounded-[8px] px-2 py-0.5 text-[10.5px] text-brand hover:underline"
            >
              Ver todas
            </button>
          ) : null}
        </div>
      ) : (
        <ul className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto pr-0.5">
          {shown.map((item) => (
            <NewsRow
              key={item.id}
              item={item}
              now={now}
              onSelectSymbol={onSelectSymbol}
            />
          ))}
        </ul>
      )}
    </section>
  );
}
