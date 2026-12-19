import * as React from "react";
import { ListPlus, Plus, Search, X } from "lucide-react";
import { SparkAreaChart } from "@/components/tremor/SparkChart";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { api } from "@/lib/api";
import { formatQuotePrice, formatSignedPercent, toneClass } from "@/lib/format";
import { SECTIONS } from "@/lib/market";
import type { Quote, SearchResult, WatchItem } from "@/lib/types";
import { cn } from "@/lib/utils";

export interface WatchSidebarProps {
  watchlist: WatchItem[];
  quotes: Record<string, Quote>;
  sparks: Record<string, number[]>;
  selectedSymbol: string;
  ready: boolean;
  onSelect: (symbol: string) => void;
  onRemove: (symbol: string) => void;
  onAdd: (item: { symbol: string; name: string }) => void;
  onOpenPalette: () => void;
}

const SECTION_ORDER: string[] = [...SECTIONS];

export function WatchSidebar({
  watchlist,
  quotes,
  sparks,
  selectedSymbol,
  ready,
  onSelect,
  onRemove,
  onAdd,
  onOpenPalette,
}: WatchSidebarProps) {
  const [query, setQuery] = React.useState("");
  const [remote, setRemote] = React.useState<SearchResult[]>([]);
  const [searching, setSearching] = React.useState(false);
  const inputRef = React.useRef<HTMLInputElement>(null);

  const trimmed = query.trim();
  const searchActive = trimmed.length > 0;

  React.useEffect(() => {
    if (!searchActive) {
      setRemote([]);
      setSearching(false);
      return;
    }
    let cancelled = false;
    setSearching(true);
    const timer = window.setTimeout(async () => {
      try {
        const results = await api.searchSymbols(trimmed);
        if (!cancelled) setRemote(results);
      } catch {
        if (!cancelled) setRemote([]);
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 260);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [trimmed, searchActive]);

  const localMatches = React.useMemo(() => {
    if (!searchActive) return watchlist;
    const q = trimmed.toLowerCase();
    return watchlist.filter(
      (item) =>
        item.symbol.toLowerCase().includes(q) ||
        item.name.toLowerCase().includes(q),
    );
  }, [watchlist, trimmed, searchActive]);

  const remoteMatches = React.useMemo(() => {
    if (!searchActive) return [];
    const watched = new Set(watchlist.map((item) => item.symbol));
    return remote.filter((item) => !watched.has(item.symbol));
  }, [remote, watchlist, searchActive]);

  const grouped = React.useMemo(() => {
    const map = new Map<string, WatchItem[]>();
    for (const section of SECTION_ORDER) map.set(section, []);
    for (const item of watchlist) {
      const key = SECTION_ORDER.includes(item.section)
        ? item.section
        : "Favoritos";
      map.get(key)?.push(item);
    }
    return SECTION_ORDER.map((section) => ({
      section,
      items: map.get(section) ?? [],
    })).filter((group) => group.items.length > 0);
  }, [watchlist]);

  const renderRow = (item: WatchItem) => {
    const quote = quotes[item.symbol];
    const closeSeries = sparks[item.symbol];
    const selected = item.symbol === selectedSymbol;
    const pct = quote?.changePercent ?? null;
    const up = (pct ?? 0) >= 0;

    const sparkData =
      closeSeries && closeSeries.length > 1
        ? closeSeries.map((value, index) => ({ i: index, v: value }))
        : null;

    return (
      <div
        key={item.symbol}
        className={cn(
          "group relative flex items-center rounded-[10px] transition-colors duration-150",
          selected ? "asset-glow" : "hover:bg-white/[0.035]",
        )}
      >
        <button
          type="button"
          onClick={() => onSelect(item.symbol)}
          aria-current={selected ? "true" : undefined}
          className="flex min-w-0 flex-1 items-center gap-2 rounded-[10px] px-2 py-[7px] text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white/20"
        >
          <span className="min-w-0 flex-1">
            <span
              className={cn(
                "num block truncate text-[12px] font-medium leading-tight",
                selected ? "text-fg" : "text-fg/90",
              )}
            >
              {item.symbol}
            </span>
            <span className="mt-0.5 block truncate text-[10px] leading-tight text-dim">
              {quote?.name ?? item.name}
            </span>
          </span>
          <span className="h-8 w-[48px] shrink-0">
            {sparkData ? (
              <SparkAreaChart
                data={sparkData}
                index="i"
                categories={["v"]}
                colors={[up ? "up" : "down"]}
                className="pointer-events-none h-8 w-[48px]"
                autoMinValue
              />
            ) : (
              <span
                className={cn(
                  "block h-8 w-full rounded-[6px]",
                  ready ? "bg-white/[0.025]" : "skeleton",
                )}
              />
            )}
          </span>
          <span className="w-[66px] shrink-0 text-right">
            <span className="num block text-[12px] leading-tight text-fg">
              {quote ? (
                formatQuotePrice(item.symbol, quote.price)
              ) : (
                <span className="skeleton ml-auto inline-block h-3 w-14 align-middle" />
              )}
            </span>
            <span
              className={cn(
                "num mt-0.5 block text-[10px] leading-tight",
                toneClass(pct),
              )}
            >
              {quote ? (
                formatSignedPercent(pct)
              ) : (
                <span className="skeleton ml-auto mt-1 inline-block h-2.5 w-9 align-middle" />
              )}
            </span>
          </span>
        </button>
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              onClick={() => onRemove(item.symbol)}
              aria-label={`Quitar ${item.symbol} de la lista`}
              className="absolute right-0.5 top-0.5 inline-flex h-5 w-5 items-center justify-center rounded-[6px] border border-line bg-panel-3 text-muted opacity-0 transition-[opacity,color] duration-150 hover:text-fg focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 group-hover:opacity-100"
            >
              <X className="h-3 w-3" />
            </button>
          </TooltipTrigger>
          <TooltipContent>Quitar de la lista</TooltipContent>
        </Tooltip>
      </div>
    );
  };

  const showAddSection = searching || remoteMatches.length > 0;

  return (
    <aside className="panel flex w-[268px] shrink-0 flex-col overflow-hidden">
      <div className="flex items-center justify-between px-3 pb-2 pt-3">
        <div className="flex items-center gap-2">
          <h2 className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-muted">
            Lista de seguimiento
          </h2>
          <span className="num rounded-full border border-line bg-white/[0.03] px-1.5 py-px text-[9.5px] text-dim">
            {watchlist.length}
          </span>
        </div>
        <button
          type="button"
          onClick={onOpenPalette}
          aria-label="Buscar y añadir activos"
          title="Buscar activos (Ctrl K)"
          className="inline-flex h-6 w-6 items-center justify-center rounded-[7px] border border-line bg-white/[0.03] text-muted transition-colors duration-150 hover:border-line-strong hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="px-3 pb-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-dim" />
          <Input
            ref={inputRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                setQuery("");
                inputRef.current?.blur();
              }
            }}
            placeholder="Filtrar o añadir activo…"
            aria-label="Filtrar o buscar activos"
            className="h-8 rounded-[9px] pl-8 pr-7 text-[12px]"
            spellCheck={false}
            autoComplete="off"
          />
          {query ? (
            <button
              type="button"
              onClick={() => {
                setQuery("");
                inputRef.current?.focus();
              }}
              aria-label="Limpiar búsqueda"
              className="absolute right-1.5 top-1/2 inline-flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-[6px] text-muted transition-colors hover:bg-white/[0.06] hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20"
            >
              <X className="h-3 w-3" />
            </button>
          ) : null}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        {!searchActive ? (
          grouped.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-1.5 px-4 py-12 text-center">
              <ListPlus className="h-5 w-5 text-dim" />
              <p className="text-[12px] text-muted">Tu lista está vacía</p>
              <p className="text-[10.5px] leading-relaxed text-dim">
                Busca un activo arriba o pulsa{" "}
                <span className="kbd">Ctrl K</span> para añadirlo.
              </p>
            </div>
          ) : (
            grouped.map((group) => (
              <div key={group.section} className="mb-1">
                <div className="px-2 pb-1 pt-2 text-[10px] font-medium uppercase tracking-[0.1em] text-dim">
                  {group.section}
                </div>
                <div className="flex flex-col gap-0.5">
                  {group.items.map(renderRow)}
                </div>
              </div>
            ))
          )
        ) : (
          <>
            {localMatches.length > 0 ? (
              <div className="mb-1">
                <div className="px-2 pb-1 pt-2 text-[10px] font-medium uppercase tracking-[0.1em] text-dim">
                  En tu lista
                </div>
                <div className="flex flex-col gap-0.5">
                  {localMatches.map(renderRow)}
                </div>
              </div>
            ) : null}

            {showAddSection ? (
              <div>
                <div className="px-2 pb-1 pt-2 text-[10px] font-medium uppercase tracking-[0.1em] text-dim">
                  {searching ? "Buscando en el mercado…" : "Añadir a la lista"}
                </div>
                {remoteMatches.length > 0 ? (
                  <div className="flex flex-col gap-0.5">
                    {remoteMatches.map((result) => (
                      <button
                        key={result.symbol}
                        type="button"
                        onClick={() => {
                          onAdd({ symbol: result.symbol, name: result.name });
                          setQuery("");
                        }}
                        className="flex w-full items-center gap-2 rounded-[9px] px-2 py-1.5 text-left transition-colors duration-150 hover:bg-white/[0.05] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white/20"
                      >
                        <span className="min-w-0 flex-1">
                          <span className="num block truncate text-[12px] font-medium text-fg">
                            {result.symbol}
                          </span>
                          <span className="block truncate text-[10px] text-dim">
                            {result.name}
                          </span>
                        </span>
                        {result.typeDisp ? (
                          <span className="shrink-0 rounded-full border border-line px-1.5 py-px text-[9.5px] text-muted">
                            {result.typeDisp}
                          </span>
                        ) : null}
                        <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[7px] border border-line bg-white/[0.04] text-muted">
                          <Plus className="h-3 w-3" />
                        </span>
                      </button>
                    ))}
                  </div>
                ) : searching ? (
                  <div className="flex flex-col gap-1 px-1 pt-1">
                    {Array.from({ length: 3 }).map((_, index) => (
                      <div
                        key={index}
                        className="flex items-center gap-2 px-1 py-1.5"
                      >
                        <div className="flex-1 space-y-1.5">
                          <Skeleton className="h-3 w-20" />
                          <Skeleton className="h-2.5 w-32" />
                        </div>
                        <Skeleton className="h-6 w-6 rounded-[7px]" />
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}

            {!searching && localMatches.length === 0 && remoteMatches.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-1.5 px-4 py-10 text-center">
                <Search className="h-5 w-5 text-dim" />
                <p className="text-[12px] text-muted">
                  Sin resultados para <span className="text-fg">«{trimmed}»</span>
                </p>
                <p className="text-[10.5px] leading-relaxed text-dim">
                  Prueba con el ticker (p. ej. «NVDA») o el nombre de la
                  empresa.
                </p>
              </div>
            ) : null}
          </>
        )}
      </div>
    </aside>
  );
}
