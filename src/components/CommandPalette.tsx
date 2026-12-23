import * as React from "react";
import {
  ArrowDownRight,
  ArrowUpRight,
  FlaskConical,
  Plus,
  RefreshCw,
  Star,
  StarOff,
  Terminal,
  TrendingUp,
} from "lucide-react";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { api } from "@/lib/api";
import {
  ASSET_CATEGORIES,
  EXCHANGES,
  EXCHANGE_LABELS,
  categoryForResult,
  categoryForSymbol,
  categoryLabel,
  exchangeIdForResult,
  exchangeIdForSymbol,
  exchangeLabelForSymbol,
  filterPopular,
  prettySymbol,
  type AssetCategory,
  type ExchangeId,
} from "@/lib/catalog";
import {
  formatQuotePrice,
  formatSignedPercent,
  toneClass,
} from "@/lib/format";
import { RANGES } from "@/lib/market";
import type {
  OrderSide,
  Quote,
  RangeKey,
  SearchResult,
  WatchItem,
} from "@/lib/types";
import { cn } from "@/lib/utils";

interface PaletteAction {
  id: string;
  label: string;
  hint?: string;
  icon: React.ReactNode;
  keywords: string[];
  run: () => void;
}

type ExchangeOption = (typeof EXCHANGES)[number];

/** Color del punto por categoría (solo estética local del explorador). */
const CATEGORY_TINT: Record<string, string> = {
  acciones: "#38bdf8",
  futuros: "#f59e0b",
  cripto: "#f472b6",
  "materias-primas": "#a3e635",
  indices: "#a78bfa",
  divisas: "#22d3ee",
  todas: "#8a93a8",
};

/** Subtítulo compacto del exchange: spot/perpetuo para cripto o lista de categorías. */
function exchangeSubtitle(exchange: ExchangeOption): string {
  if (exchange.id === "todos") return "Todo el catálogo";
  if (exchange.id === "binance_futures" || exchange.id === "bybit_futures") {
    return "Cripto perpetuo";
  }
  if (
    exchange.id === "binance" ||
    exchange.id === "coinbase" ||
    exchange.id === "bybit"
  ) {
    return "Cripto spot";
  }
  const cats = (exchange.categories ?? []).filter((id) => id !== "todas");
  if (cats.length > 0) return cats.map((id) => categoryLabel(id)).join(" · ");
  return exchange.short;
}

/** Etiqueta visible del exchange de un resultado. */
function exchangeBadgeLabel(result: SearchResult): string {
  if (result.exchange) return result.exchange;
  const source = result.source ?? null;
  const bySource = source ? EXCHANGE_LABELS[source] : undefined;
  if (bySource) return bySource;
  return exchangeLabelForSymbol(result.symbol);
}

/** Peso para deduplicar resultados: gana quien tenga precio/cotización o más metadatos. */
function resultWeight(result: SearchResult, quotes: Record<string, Quote>): number {
  return (
    (quotes[result.symbol] ? 8 : 0) +
    (result.display ? 2 : 0) +
    (result.category ? 2 : 0) +
    (result.source ? 1 : 0) +
    (result.name ? 1 : 0)
  );
}

export interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  watchlist: WatchItem[];
  quotes: Record<string, Quote>;
  selectedSymbol: string;
  selectedName: string;
  tradable: boolean;
  onSelectSymbol: (symbol: string) => void;
  onAddSymbol: (item: { symbol: string; name: string }) => void;
  onRemoveSymbol: (symbol: string) => void;
  onSelectRange: (key: RangeKey) => void;
  onRefresh: () => void;
  onTrade: (side: OrderSide) => void;
  onOpenLab?: () => void;
}

export function CommandPalette({
  open,
  onOpenChange,
  watchlist,
  quotes,
  selectedSymbol,
  selectedName,
  tradable,
  onSelectSymbol,
  onAddSymbol,
  onRemoveSymbol,
  onSelectRange,
  onRefresh,
  onTrade,
  onOpenLab,
}: CommandPaletteProps) {
  const [query, setQuery] = React.useState("");
  const [category, setCategory] = React.useState<AssetCategory>("todas");
  const [exchange, setExchange] = React.useState<ExchangeId>("todos");
  const [onlyWatchlist, setOnlyWatchlist] = React.useState(false);
  const [showCommands, setShowCommands] = React.useState(false);
  const [remote, setRemote] = React.useState<SearchResult[]>([]);
  const [searching, setSearching] = React.useState(false);
  const inputRef = React.useRef<HTMLInputElement>(null);

  const focusInput = React.useCallback(() => {
    window.requestAnimationFrame(() => inputRef.current?.focus());
  }, []);

  // Al abrir (y al cerrar, para que la próxima apertura arranque limpia) se resetea todo.
  React.useEffect(() => {
    setQuery("");
    setCategory("todas");
    setExchange("todos");
    setOnlyWatchlist(false);
    setShowCommands(false);
    setRemote([]);
    setSearching(false);
  }, [open]);

  // Búsqueda remota: con query vacía se lanza al instante (catálogo popular);
  // con texto se aplica debounce de 220 ms. Se cancela si cambian los filtros o se cierra.
  React.useEffect(() => {
    if (!open) return;
    const q = query.trim();
    let cancelled = false;
    setRemote([]);
    setSearching(true);

    const load = async () => {
      try {
        const results = await api.searchSymbols(q, category, exchange);
        if (!cancelled) setRemote(Array.isArray(results) ? results : []);
      } catch {
        if (!cancelled) setRemote([]);
      } finally {
        if (!cancelled) setSearching(false);
      }
    };

    if (!q) {
      void load();
      return () => {
        cancelled = true;
      };
    }

    const timer = window.setTimeout(() => {
      void load();
    }, 220);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query, category, exchange, open]);

  const run = React.useCallback(
    (fn: () => void) => {
      onOpenChange(false);
      fn();
    },
    [onOpenChange],
  );

  const displaySelected = prettySymbol(selectedSymbol);

  const actions = React.useMemo<PaletteAction[]>(() => {
    const list: PaletteAction[] = [];
    if (tradable) {
      list.push({
        id: "buy",
        label: `Comprar ${displaySelected}`,
        hint: selectedName,
        icon: <ArrowUpRight className="text-up" />,
        keywords: [
          "comprar",
          "compra",
          "orden",
          "buy",
          selectedSymbol,
          displaySelected,
        ],
        run: () => onTrade("buy"),
      });
      list.push({
        id: "sell",
        label: `Vender ${displaySelected}`,
        hint: selectedName,
        icon: <ArrowDownRight className="text-down" />,
        keywords: [
          "vender",
          "venta",
          "orden",
          "sell",
          selectedSymbol,
          displaySelected,
        ],
        run: () => onTrade("sell"),
      });
    }
    const inList = watchlist.some((item) => item.symbol === selectedSymbol);
    list.push({
      id: "watchlist",
      label: inList
        ? `Quitar ${displaySelected} de la lista`
        : `Añadir ${displaySelected} a la lista`,
      icon: inList ? <StarOff /> : <Star />,
      keywords: [
        "lista",
        "seguimiento",
        "favorito",
        "watchlist",
        inList ? "quitar" : "añadir",
        selectedSymbol,
        displaySelected,
      ],
      run: () =>
        inList
          ? onRemoveSymbol(selectedSymbol)
          : onAddSymbol({ symbol: selectedSymbol, name: selectedName }),
    });
    list.push({
      id: "refresh",
      label: "Actualizar gráfico",
      hint: "Vuelve a pedir las velas",
      icon: <RefreshCw />,
      keywords: ["actualizar", "refrescar", "recargar", "refresh"],
      run: onRefresh,
    });
    for (const range of RANGES) {
      list.push({
        id: `range-${range.key}`,
        label: `Rango temporal: ${range.key}`,
        hint: range.range,
        icon: <TrendingUp />,
        keywords: ["rango", "periodo", "tiempo", "range", range.key.toLowerCase()],
        run: () => onSelectRange(range.key),
      });
    }
    if (onOpenLab) {
      list.push({
        id: "lab",
        label: "Abrir Laboratorio",
        hint: "Simulación educativa sin dinero real",
        icon: <FlaskConical />,
        keywords: [
          "laboratorio",
          "lab",
          "simulación",
          "simulacion",
          "experimento",
          "backtest",
        ],
        run: onOpenLab,
      });
    }
    return list;
  }, [
    tradable,
    displaySelected,
    selectedSymbol,
    selectedName,
    watchlist,
    onTrade,
    onAddSymbol,
    onRemoveSymbol,
    onSelectRange,
    onRefresh,
    onOpenLab,
  ]);

  const trimmed = query.trim();
  const q = trimmed.toLowerCase();
  const filtersActive = category !== "todas" || exchange !== "todos";
  const hasActiveFilters = filtersActive || onlyWatchlist || trimmed.length > 0;

  const watchedSymbols = React.useMemo(
    () => new Set(watchlist.map((item) => item.symbol.toUpperCase())),
    [watchlist],
  );

  // "En tu lista": activos locales filtrados por texto, categoría y exchange.
  const watchlistMatches = React.useMemo(
    () =>
      watchlist.filter((item) => {
        if (q) {
          const display = prettySymbol(item.symbol).toLowerCase();
          const matchesText =
            item.symbol.toLowerCase().includes(q) ||
            item.name.toLowerCase().includes(q) ||
            display.includes(q);
          if (!matchesText) return false;
        }
        if (category !== "todas") {
          const itemCategory = categoryForSymbol(
            item.symbol,
            quotes[item.symbol]?.quoteType ?? undefined,
          );
          if (itemCategory !== category) return false;
        }
        if (exchange !== "todos" && exchangeIdForSymbol(item.symbol) !== exchange) {
          return false;
        }
        return true;
      }),
    [watchlist, q, category, exchange, quotes],
  );

  // Catálogo local filtrado (instantáneo, no depende del backend).
  const popularResults = React.useMemo<SearchResult[]>(() => {
    try {
      return filterPopular(trimmed, category, exchange) ?? [];
    } catch {
      return [];
    }
  }, [trimmed, category, exchange]);

  // Combinación deduplicada de catálogo local + resultados remotos.
  const marketResults = React.useMemo<SearchResult[]>(() => {
    const merged: SearchResult[] = [];
    const positions = new Map<string, number>();
    const push = (result: SearchResult) => {
      if (!result || !result.symbol) return;
      const key = result.symbol.toUpperCase();
      const at = positions.get(key);
      if (at === undefined) {
        positions.set(key, merged.length);
        merged.push(result);
        return;
      }
      const previous = merged[at];
      if (resultWeight(result, quotes) > resultWeight(previous, quotes)) {
        merged[at] = result;
      }
    };
    for (const result of popularResults) push(result);
    for (const result of remote) push(result);
    return merged.filter(
      (result) => !watchedSymbols.has(result.symbol.toUpperCase()),
    );
  }, [popularResults, remote, quotes, watchedSymbols]);

  // Agrupación por exchange en el orden de EXCHANGES (sin grupos vacíos).
  const marketGroups = React.useMemo(() => {
    const byExchange = new Map<string, SearchResult[]>();
    for (const result of marketResults) {
      const id = exchangeIdForResult(result);
      const list = byExchange.get(id);
      if (list) list.push(result);
      else byExchange.set(id, [result]);
    }
    const groups: Array<{
      id: string;
      heading: string;
      items: SearchResult[];
    }> = [];
    for (const ex of EXCHANGES) {
      const items = byExchange.get(ex.id);
      if (items && items.length > 0) {
        groups.push({ id: ex.id, heading: ex.label, items });
        byExchange.delete(ex.id);
      }
    }
    // Por si el backend devolviera un exchange fuera del catálogo conocido.
    for (const [id, items] of byExchange) {
      groups.push({
        id,
        heading: EXCHANGE_LABELS[id] ?? id,
        items,
      });
    }
    return groups;
  }, [marketResults]);

  const actionMatches = React.useMemo(() => {
    if (!showCommands && !q) return [];
    if (!q) return actions;
    return actions.filter(
      (action) =>
        action.label.toLowerCase().includes(q) ||
        action.keywords.some((keyword) => keyword.toLowerCase().includes(q)),
    );
  }, [actions, q, showCommands]);

  const showWatchlistGroup =
    watchlistMatches.length > 0 &&
    (onlyWatchlist || trimmed.length > 0 || filtersActive);
  const hideMarket = onlyWatchlist;
  const showMarketGroups = !hideMarket && marketGroups.length > 0;
  const showSkeleton =
    !hideMarket && searching && marketResults.length === 0;
  const hasAnyResult =
    showWatchlistGroup || showMarketGroups || actionMatches.length > 0;
  const showEmpty = !hasAnyResult && (!searching || hideMarket);

  const handleQueryChange = (value: string) => {
    setQuery(value);
    if (value.trim().length > 0 && onlyWatchlist) setOnlyWatchlist(false);
  };

  const handleCategory = (next: AssetCategory) => {
    setCategory(next);
    focusInput();
  };

  const handleExchange = (next: ExchangeId) => {
    setExchange(next);
    focusInput();
  };

  const clearFilters = () => {
    setQuery("");
    setCategory("todas");
    setExchange("todos");
    setOnlyWatchlist(false);
    focusInput();
  };

  const allExchanges = EXCHANGES.find((ex) => ex.id === "todos");

  const renderExchangeButton = (option: {
    id: ExchangeId;
    label: string;
    subtitle: string;
    tint: string;
  }) => {
    const active = exchange === option.id;
    return (
      <button
        key={`exchange-${option.id}`}
        type="button"
        aria-pressed={active}
        aria-label={`Filtrar por ${option.label}`}
        onClick={() => handleExchange(option.id)}
        className={cn(
          "flex w-full items-start gap-2 rounded-[8px] border px-2 py-1.5 text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 max-md:w-auto max-md:shrink-0 max-md:whitespace-nowrap max-md:px-2.5 max-md:py-2",
          active
            ? "border-brand/40 bg-white/[0.06] text-fg"
            : "border-transparent text-muted hover:bg-white/[0.04] hover:text-fg",
        )}
      >
        <span
          className={cn(
            "mt-[5px] h-1.5 w-1.5 shrink-0 rounded-full bg-current",
            option.tint,
          )}
          aria-hidden="true"
        />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[11.5px] font-medium leading-tight">
            {option.label}
          </span>
          <span className="mt-0.5 block text-[9.5px] leading-[1.4] text-dim max-md:hidden">
            {option.subtitle}
          </span>
        </span>
      </button>
    );
  };

  /** Evita que cmdk capture Enter/Espacio en los botones de filtros (fuera de la lista). */
  const stopCommandKeys = (event: React.KeyboardEvent) => {
    if (event.key === "Enter" || event.key === " ") event.stopPropagation();
  };

  const emptyText = hideMarket
    ? "No hay activos en tu lista con estos filtros. Prueba otra categoría o exchange."
    : trimmed
      ? `Sin resultados para «${trimmed}». Prueba otra categoría o exchange.`
      : "Sin resultados. Prueba otra categoría o exchange.";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showClose={false}
        className="max-w-[960px] overflow-hidden p-0"
      >
        <DialogTitle className="sr-only">Explorador de mercados</DialogTitle>
        <DialogDescription className="sr-only">
          Busca activos por ticker o nombre, filtra por categoría y exchange y
          añade el resultado al gráfico. También puedes ejecutar comandos de la
          terminal.
        </DialogDescription>
        <Command
          shouldFilter={false}
          loop
          className="h-[560px] max-h-[calc(100vh-2rem)] rounded-[14px] max-md:h-[min(560px,calc(100dvh-3rem))]"
        >
          <CommandInput
            ref={inputRef}
            value={query}
            onValueChange={handleQueryChange}
            placeholder="Busca mercados. Prueba “bitcoin”, “ES=F” o “oro”…"
            aria-label="Buscar mercados"
            className="h-[52px] text-[14px]"
            spellCheck={false}
            autoComplete="off"
          />

          {/* Pestañas de categoría */}
          <div
            onKeyDown={stopCommandKeys}
            className="flex shrink-0 items-center gap-1.5 overflow-x-auto border-b border-line px-3 py-2 max-md:[scrollbar-width:none] max-md:[&::-webkit-scrollbar]:hidden"
          >
            {ASSET_CATEGORIES.map((cat) => {
              const active = category === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  aria-pressed={active}
                  aria-label={`Categoría: ${cat.label}`}
                  onClick={() => handleCategory(cat.id)}
                  className={cn(
                    "shrink-0 rounded-full border px-2.5 py-1 text-[11px] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 max-md:py-1.5",
                    active
                      ? "border-brand/50 bg-brand/10 text-fg"
                      : "border-line text-muted hover:text-fg",
                  )}
                >
                  {cat.label}
                </button>
              );
            })}
            {hasActiveFilters ? (
              <button
                type="button"
                onClick={clearFilters}
                aria-label="Limpiar filtros del explorador"
                className="ml-auto shrink-0 rounded-full border border-line px-2.5 py-1 text-[11px] text-muted transition-colors duration-150 hover:border-line-strong hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20"
              >
                Limpiar
              </button>
            ) : null}
          </div>

          <div className="grid min-h-0 flex-1 grid-cols-[190px_minmax(0,1fr)] max-md:grid-cols-1 max-md:grid-rows-[auto_minmax(0,1fr)]">
            {/* Columna de exchanges y exploración */}
            <aside
              onKeyDown={stopCommandKeys}
              className="flex min-h-0 flex-col overflow-y-auto border-r border-line p-2 max-md:flex-row max-md:items-center max-md:gap-1 max-md:overflow-x-auto max-md:overflow-y-hidden max-md:border-b max-md:border-r-0 max-md:p-1.5 max-md:[scrollbar-width:none] max-md:[&::-webkit-scrollbar]:hidden"
            >
              <div className="px-2 pb-1 pt-1 text-[10px] font-medium uppercase tracking-[0.1em] text-dim max-md:hidden">
                Exchanges
              </div>
              <div className="flex flex-col gap-0.5 max-md:flex-row max-md:gap-1">
                {renderExchangeButton({
                  id: "todos",
                  label: "Todos los exchanges",
                  subtitle: "Todo el catálogo",
                  tint: allExchanges?.tint ?? "text-muted",
                })}
                {EXCHANGES.filter((ex) => ex.id !== "todos").map((ex) =>
                  renderExchangeButton({
                    id: ex.id,
                    label: ex.label,
                    subtitle: exchangeSubtitle(ex),
                    tint: ex.tint,
                  }),
                )}
              </div>

              <div className="mt-3 px-2 pb-1 text-[10px] font-medium uppercase tracking-[0.1em] text-dim max-md:hidden">
                Explorar
              </div>
              <div className="flex flex-col gap-0.5 max-md:flex-row max-md:gap-1">
                <button
                  type="button"
                  aria-pressed={onlyWatchlist}
                  aria-label="Mostrar solo los activos de tu lista"
                  onClick={() => {
                    setQuery("");
                    setOnlyWatchlist((prev) => !prev);
                    focusInput();
                  }}
                  className={cn(
                    "flex w-full items-center gap-2 rounded-[8px] border px-2 py-1.5 text-left text-[11.5px] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 max-md:w-auto max-md:shrink-0 max-md:whitespace-nowrap max-md:px-2.5 max-md:py-2",
                    onlyWatchlist
                      ? "border-brand/40 bg-white/[0.06] text-fg"
                      : "border-transparent text-muted hover:bg-white/[0.04] hover:text-fg",
                  )}
                >
                  <Star className="h-3.5 w-3.5 shrink-0" />
                  <span className="min-w-0 flex-1 truncate">En tu lista</span>
                  <span className="num shrink-0 text-[9.5px] text-dim">
                    {watchlist.length}
                  </span>
                </button>
                <button
                  type="button"
                  aria-pressed={showCommands}
                  aria-label="Mostrar comandos de la terminal"
                  onClick={() => {
                    setShowCommands((prev) => !prev);
                    focusInput();
                  }}
                  className={cn(
                    "flex w-full items-center gap-2 rounded-[8px] border px-2 py-1.5 text-left text-[11.5px] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 max-md:w-auto max-md:shrink-0 max-md:whitespace-nowrap max-md:px-2.5 max-md:py-2",
                    showCommands
                      ? "border-brand/40 bg-white/[0.06] text-fg"
                      : "border-transparent text-muted hover:bg-white/[0.04] hover:text-fg",
                  )}
                >
                  <Terminal className="h-3.5 w-3.5 shrink-0" />
                  <span className="min-w-0 flex-1 truncate">Comandos</span>
                </button>
              </div>

              <div className="mt-auto px-2 pt-3 text-[9.5px] leading-relaxed text-dim max-md:hidden">
                Datos públicos: Yahoo, Binance, Coinbase, Bybit
              </div>
            </aside>

            {/* Resultados */}
            <CommandList className="max-h-none min-h-0 overflow-y-auto overflow-x-hidden p-1.5">
              {showEmpty ? <CommandEmpty>{emptyText}</CommandEmpty> : null}

              {showWatchlistGroup ? (
                <CommandGroup heading="En tu lista">
                  {watchlistMatches.map((item) => {
                    const quote = quotes[item.symbol];
                    return (
                      <CommandItem
                        key={`asset-${item.symbol}`}
                        value={`asset-${item.symbol}`}
                        onSelect={() => run(() => onSelectSymbol(item.symbol))}
                      >
                        <span className="num w-[96px] shrink-0 truncate text-[12px] font-semibold text-fg max-md:w-[72px]">
                          {prettySymbol(item.symbol)}
                        </span>
                        <span className="min-w-0 flex-1 truncate text-[11.5px] text-muted">
                          {quote?.name ?? item.name}
                        </span>
                        {quote ? (
                          <>
                            <span className="num shrink-0 text-[11.5px] text-fg/85">
                              {formatQuotePrice(item.symbol, quote.price)}
                            </span>
                            <span
                              className={cn(
                                "num w-[58px] shrink-0 text-right text-[11px] max-md:w-[50px]",
                                toneClass(quote.changePercent),
                              )}
                            >
                              {formatSignedPercent(quote.changePercent)}
                            </span>
                          </>
                        ) : null}
                      </CommandItem>
                    );
                  })}
                </CommandGroup>
              ) : null}

              {showMarketGroups ? (
                <>
                  {showWatchlistGroup ? <CommandSeparator /> : null}
                  {marketGroups.map((group) => (
                    <CommandGroup
                      key={`market-group-${group.id}`}
                      value={`market-group-${group.id}`}
                      heading={group.heading}
                    >
                      {group.items.map((result) => {
                        const cat = categoryForResult(result);
                        const quote = quotes[result.symbol];
                        const display = result.display ?? prettySymbol(result.symbol);
                        const badge = exchangeBadgeLabel(result);
                        return (
                          <CommandItem
                            key={`market-${result.symbol}`}
                            value={`market-${result.symbol}`}
                            onSelect={() =>
                              run(() =>
                                onAddSymbol({
                                  symbol: result.symbol,
                                  name: result.name,
                                }),
                              )
                            }
                          >
                            <span
                              className="h-1.5 w-1.5 shrink-0 rounded-full"
                              style={{
                                backgroundColor:
                                  CATEGORY_TINT[cat] ?? "#8a93a8",
                              }}
                              aria-hidden="true"
                            />
                            <span
                              className="num w-[92px] shrink-0 truncate text-[12px] font-semibold text-fg max-md:w-[68px]"
                              title={result.symbol}
                            >
                              {display}
                            </span>
                            <span className="min-w-0 flex-1 truncate text-[11.5px] text-muted">
                              {result.name}
                            </span>
                            <span className="shrink-0 rounded-full border border-line px-1.5 py-px text-[9.5px] text-muted max-md:hidden">
                              {categoryLabel(cat)}
                            </span>
                            <span className="max-w-[110px] shrink-0 truncate rounded-full border border-line px-1.5 py-px text-[9.5px] text-dim max-md:hidden">
                              {badge}
                            </span>
                            {quote ? (
                              <>
                                <span className="num shrink-0 text-[11.5px] text-fg/85">
                                  {formatQuotePrice(result.symbol, quote.price)}
                                </span>
                                <span
                                  className={cn(
                                    "num w-[54px] shrink-0 text-right text-[11px] max-md:w-[46px]",
                                    toneClass(quote.changePercent),
                                  )}
                                >
                                  {formatSignedPercent(quote.changePercent)}
                                </span>
                              </>
                            ) : (
                              <Plus className="text-dim" />
                            )}
                          </CommandItem>
                        );
                      })}
                    </CommandGroup>
                  ))}
                </>
              ) : null}

              {showSkeleton ? (
                <div className="flex flex-col gap-0.5 px-1 pt-1.5">
                  <div className="flex items-center gap-2 px-2 py-1 text-[11px] text-dim">
                    <span className="skeleton h-3 w-3 rounded-full" />
                    Buscando en el mercado…
                  </div>
                  {Array.from({ length: 3 }).map((_, index) => (
                    <div
                      key={index}
                      className="flex items-center gap-2.5 px-2 py-2"
                    >
                      <span className="skeleton h-2 w-2 rounded-full" />
                      <span className="skeleton h-3 w-[92px]" />
                      <span className="skeleton h-2.5 max-w-[220px] flex-1" />
                      <span className="skeleton h-4 w-16 rounded-full" />
                    </div>
                  ))}
                </div>
              ) : null}

              {actionMatches.length > 0 ? (
                <>
                  {showWatchlistGroup || showMarketGroups || showSkeleton ? (
                    <CommandSeparator />
                  ) : null}
                  <CommandGroup heading="Comandos">
                    {actionMatches.map((action) => (
                      <CommandItem
                        key={action.id}
                        value={`action-${action.id}`}
                        onSelect={() => run(action.run)}
                      >
                        {action.icon}
                        <span className="min-w-0 flex-1 truncate">
                          {action.label}
                        </span>
                        {action.hint ? (
                          <span className="max-w-[180px] shrink-0 truncate text-[10.5px] text-dim max-md:hidden">
                            {action.hint}
                          </span>
                        ) : null}
                      </CommandItem>
                    ))}
                  </CommandGroup>
                </>
              ) : null}
            </CommandList>
          </div>

          <div className="flex shrink-0 items-center justify-between border-t border-line px-4 py-2 text-[10px] text-dim max-md:hidden">
            <div className="flex items-center gap-3">
              <span className="flex items-center gap-1">
                <span className="kbd">↑</span>
                <span className="kbd">↓</span> navegar
              </span>
              <span className="flex items-center gap-1">
                <span className="kbd">↵</span> abrir
              </span>
              <span className="flex items-center gap-1">
                <span className="kbd">Esc</span> cerrar
              </span>
            </div>
            <span className="hidden sm:inline">
              WATATRADING · explorador de mercados
            </span>
          </div>
        </Command>
      </DialogContent>
    </Dialog>
  );
}
