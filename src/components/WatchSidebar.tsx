import * as React from "react";
import {
  LayoutGrid,
  List as ListIcon,
  ListPlus,
  Plus,
  Save,
  Search,
  SlidersHorizontal,
  Table2,
  Trash2,
  X,
} from "lucide-react";
import { ScreenerPanel } from "@/components/ScreenerPanel";
import { SparkAreaChart } from "@/components/tremor/SparkChart";
import { WatchHeatmapView } from "@/components/WatchHeatmapView";
import { WatchTableView } from "@/components/WatchTableView";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { api } from "@/lib/api";
import {
  ASSET_CATEGORIES,
  EXCHANGES,
  EXCHANGE_LABELS,
  categoryForResult,
  categoryForSymbol,
  categoryLabel,
  exchangeIdForSymbol,
  prettySymbol,
  type AssetCategory,
  type ExchangeId,
} from "@/lib/catalog";
import { formatQuotePrice, formatSignedPercent, toneClass } from "@/lib/format";
// Categorías actuales de la lista y migración de las secciones antiguas.
import { SECTIONS, normalizeWatchSection, sectionForSymbol } from "@/lib/market";
import {
  filterScreenerRows,
  parseTvList,
  screenerToCsv,
  watchlistToTvText,
} from "@/lib/screener";
import type {
  HeatmapPeriod,
  HeatmapWeight,
  Quote,
  SavedScreen,
  ScreenFilter,
  ScreenerRow,
  SearchResult,
  ToastTone,
  WatchFlag,
  WatchItem,
  WatchList,
  WatchlistView,
} from "@/lib/types";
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
  view?: WatchlistView;
  onViewChange?: (view: WatchlistView) => void;
  heatmapPeriod?: HeatmapPeriod;
  onHeatmapPeriodChange?: (period: HeatmapPeriod) => void;
  heatmapWeight?: HeatmapWeight;
  onHeatmapWeightChange?: (weight: HeatmapWeight) => void;
  flags?: Record<string, WatchFlag | undefined>;
  onToggleFlag?: (symbol: string) => void;
  onUpdateItem?: (symbol: string, patch: Partial<WatchItem>) => void;
  onReplaceWatchlist?: (items: WatchItem[]) => void;
  savedScreens?: SavedScreen[];
  onSavedScreensChange?: (screens: SavedScreen[]) => void;
  lists?: WatchList[];
  activeListId?: string | null;
  onSaveList?: (name: string) => void;
  onSwitchList?: (id: string | null) => void;
  onDeleteList?: (id: string) => void;
  pushToast?: (tone: ToastTone, title: string, description?: string) => void;
  /** Ancho fijado por el usuario en escritorio; sin valor usa el ancho por vista. */
  width?: number;
}

const VIEW_OPTIONS: Array<{
  id: WatchlistView;
  label: string;
  title: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: "list", label: "Lista", title: "Lista con minigráficas", icon: ListIcon },
  { id: "table", label: "Tabla", title: "Tabla con rendimiento, RSI y fundamentales", icon: Table2 },
  { id: "heatmap", label: "Mapa", title: "Mapa de calor por rendimiento", icon: LayoutGrid },
];
const SECTION_ORDER: string[] = [...SECTIONS];

/** Color del punto por categoría (solo estética local de la lista). */
const CATEGORY_TINT: Record<string, string> = {
  acciones: "#38bdf8",
  futuros: "#f59e0b",
  cripto: "#f472b6",
  "materias-primas": "#a3e635",
  indices: "#a78bfa",
  divisas: "#22d3ee",
  todas: "#8a93a8",
};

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
  view: viewProp,
  onViewChange,
  heatmapPeriod: heatmapPeriodProp,
  onHeatmapPeriodChange,
  heatmapWeight: heatmapWeightProp,
  onHeatmapWeightChange,
  flags,
  onToggleFlag,
  onUpdateItem,
  onReplaceWatchlist,
  savedScreens: savedScreensProp,
  onSavedScreensChange,
  lists: listsProp,
  activeListId = null,
  onSaveList,
  onSwitchList,
  onDeleteList,
  pushToast,
  width,
}: WatchSidebarProps) {
  const [localView, setLocalView] = React.useState<WatchlistView>("list");
  const view = viewProp ?? localView;
  const setView = onViewChange ?? setLocalView;
  const [localPeriod, setLocalPeriod] = React.useState<HeatmapPeriod>("1D");
  const period = heatmapPeriodProp ?? localPeriod;
  const setPeriod = onHeatmapPeriodChange ?? setLocalPeriod;
  const [localWeight, setLocalWeight] = React.useState<HeatmapWeight>("cap");
  const weight = heatmapWeightProp ?? localWeight;
  const setWeight = onHeatmapWeightChange ?? setLocalWeight;
  const [localScreens, setLocalScreens] = React.useState<SavedScreen[]>([]);
  const screens = savedScreensProp ?? localScreens;
  const setScreens = onSavedScreensChange ?? setLocalScreens;
  const [screenerOpen, setScreenerOpen] = React.useState(false);
  const [presetId, setPresetId] = React.useState<string>("all");
  const [screenQuery, setScreenQuery] = React.useState("");
  const [screenFilters, setScreenFilters] = React.useState<ScreenFilter[]>([]);
  const [rows, setRows] = React.useState<ScreenerRow[]>([]);
  const [rowsLoading, setRowsLoading] = React.useState(false);
  const [rowsError, setRowsError] = React.useState<string | null>(null);
  const [rowsNonce, setRowsNonce] = React.useState(0);
  const [listDialogOpen, setListDialogOpen] = React.useState(false);
  const [listName, setListName] = React.useState("");
  const [query, setQuery] = React.useState("");
  const [category, setCategory] = React.useState<AssetCategory>("todas");
  const [exchange, setExchange] = React.useState<ExchangeId>("todos");
  const [remote, setRemote] = React.useState<SearchResult[]>([]);
  const [searching, setSearching] = React.useState(false);
  const inputRef = React.useRef<HTMLInputElement>(null);

  const trimmed = query.trim();
  const filtersActive = category !== "todas" || exchange !== "todos";
  const searchActive = trimmed.length > 0 || filtersActive;

  React.useEffect(() => {
    if (!searchActive) {
      setRemote([]);
      setSearching(false);
      return;
    }
    let cancelled = false;
    setRemote([]);
    setSearching(true);
    const timer = window.setTimeout(async () => {
      try {
        const results = await api.searchSymbols(trimmed, category, exchange);
        if (!cancelled) setRemote(Array.isArray(results) ? results : []);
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
  }, [trimmed, category, exchange, searchActive]);

  // Filtro local de la watchlist por texto y por categoría/exchange.
  const localMatches = React.useMemo(() => {
    const q = trimmed.toLowerCase();
    return watchlist.filter((item) => {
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
    });
  }, [watchlist, trimmed, category, exchange, quotes]);

  const remoteMatches = React.useMemo(() => {
    if (!searchActive) return [];
    const watched = new Set(
      watchlist.map((item) => item.symbol.toUpperCase()),
    );
    const seen = new Set<string>();
    return remote.filter((item) => {
      const key = item.symbol.toUpperCase();
      if (watched.has(key) || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [remote, watchlist, searchActive]);

  const grouped = React.useMemo(() => {
    const map = new Map<string, WatchItem[]>();
    for (const section of SECTION_ORDER) map.set(section, []);
    for (const item of watchlist) {
      const key = normalizeWatchSection(item.section, item.symbol);
      if (map.has(key)) map.get(key)?.push(item);
      else map.get(sectionForSymbol(item.symbol))?.push(item);
    }
    return SECTION_ORDER.map((section) => ({
      section,
      items: map.get(section) ?? [],
    })).filter((group) => group.items.length > 0);
  }, [watchlist]);

  // Datos del cribador: se piden al backend cuando hacen falta (tabla, mapa o panel de filtros abierto).
  const needsScreener = view !== "list" || screenerOpen;
  const watchSymbolsKey = watchlist.map((item) => item.symbol).join(",");
  React.useEffect(() => {
    if (!needsScreener) return;
    const symbols = watchSymbolsKey.split(",").filter(Boolean);
    if (symbols.length === 0) {
      setRows([]);
      setRowsLoading(false);
      setRowsError(null);
      return;
    }
    let cancelled = false;
    setRowsLoading(true);
    setRowsError(null);
    const chunks: string[][] = [];
    for (let index = 0; index < symbols.length; index += 50) {
      chunks.push(symbols.slice(index, index + 50));
    }
    Promise.all(chunks.map((chunk) => api.fetchScreener(chunk)))
      .then((lists) => {
        if (cancelled) return;
        setRows(lists.flat().filter(Boolean));
        setRowsLoading(false);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setRowsError(error instanceof Error ? error.message : String(error));
        setRowsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [needsScreener, watchSymbolsKey, rowsNonce]);

  // Si el backend no responde, la tabla y el mapa siguen funcionando con las cotizaciones disponibles.
  const effectiveRows = React.useMemo<ScreenerRow[]>(() => {
    const base: ScreenerRow[] =
      rows.length > 0
        ? rows
        : watchlist.map((item) => {
            const quote = quotes[item.symbol];
            return {
              symbol: item.symbol,
              name: quote?.name ?? item.name,
              price: quote?.price ?? null,
              changePct: quote?.changePercent ?? null,
              perf1w: null,
              perf1m: null,
              perfYtd: null,
              perf1y: null,
              rsi14: null,
              sma50: null,
              sma200: null,
              dist50: null,
              dist200: null,
              off52High: null,
              pe: quote?.trailingPE ?? null,
              dividendYield: quote?.dividendYield ?? null,
              marketCap: null,
              avgVolume: quote?.averageDailyVolume ?? null,
              relVolume: null,
              nextEarnings: quote?.earningsTimestamp ?? null,
            };
          });
    return base.map((row) => {
      const quote = quotes[row.symbol];
      if (!quote) return row;
      const price =
        typeof quote.price === "number" && Number.isFinite(quote.price)
          ? quote.price
          : row.price;
      const changePct =
        typeof quote.changePercent === "number" && Number.isFinite(quote.changePercent)
          ? quote.changePercent
          : row.changePct;
      return price === row.price && changePct === row.changePct
        ? row
        : { ...row, price, changePct };
    });
  }, [rows, watchlist, quotes]);

  const filteredRows = React.useMemo(
    () =>
      filterScreenerRows(effectiveRows, {
        query: screenQuery,
        presetId,
        filters: screenFilters,
      }),
    [effectiveRows, screenQuery, presetId, screenFilters],
  );

  const handleExportCsv = async () => {
    try {
      const result = await api.saveExport(
        "lista_seguimiento.csv",
        screenerToCsv(filteredRows),
      );
      pushToast?.("success", "Tabla exportada", result.path);
    } catch (error) {
      pushToast?.(
        "error",
        "No se pudo exportar la tabla",
        error instanceof Error ? error.message : String(error),
      );
    }
  };

  const handleExportList = async () => {
    try {
      const result = await api.saveExport("lista_seguimiento.txt", watchlistToTvText(watchlist));
      pushToast?.("success", "Lista exportada", result.path);
    } catch (error) {
      pushToast?.(
        "error",
        "No se pudo exportar la lista",
        error instanceof Error ? error.message : String(error),
      );
    }
  };

  const handleImportList = (text: string, mode: "replace" | "add") => {
    const parsed = parseTvList(text);
    if (parsed.length === 0) {
      pushToast?.("error", "No se encontraron símbolos", "Revisa el texto pegado.");
      return;
    }
    const base = mode === "replace" && onReplaceWatchlist ? [] : watchlist.map((item) => ({ ...item }));
    const seen = new Set(base.map((item) => item.symbol.toUpperCase()));
    let added = 0;
    for (const entry of parsed) {
      const sym = entry.symbol.toUpperCase();
      if (seen.has(sym)) continue;
      seen.add(sym);
      base.push({
        symbol: sym,
        name: entry.name || prettySymbol(sym),
        section: sectionForSymbol(sym),
      });
      added += 1;
    }
    if (onReplaceWatchlist) {
      onReplaceWatchlist(base);
    } else if (mode === "replace") {
      for (const item of watchlist) onRemove(item.symbol);
      for (const entry of parsed) onAdd({ symbol: entry.symbol, name: entry.name });
    } else {
      for (const entry of parsed) onAdd({ symbol: entry.symbol, name: entry.name });
    }
    pushToast?.(
      "success",
      mode === "replace" && onReplaceWatchlist ? "Lista reemplazada" : "Símbolos añadidos",
      `${added} nuevos · ${base.length} en total`,
    );
  };

  const handleSaveScreen = (name: string) => {
    const clean = name.trim() || `Pantalla ${screens.length + 1}`;
    const screen: SavedScreen = {
      id: `scr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      name: clean,
      query: screenQuery,
      preset: presetId,
      filters: screenFilters.map((filter) => ({ ...filter })),
      createdAt: Date.now(),
    };
    setScreens([...screens, screen]);
    pushToast?.("success", `Pantalla «${clean}» guardada`);
  };

  const renderRow = (item: WatchItem) => {
    const quote = quotes[item.symbol];
    const closeSeries = sparks[item.symbol];
    const selected = item.symbol === selectedSymbol;
    const pct = quote?.changePercent ?? null;
    const up = (pct ?? 0) >= 0;
    const display = prettySymbol(item.symbol);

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
          className="flex min-w-0 flex-1 items-center gap-2 rounded-[10px] px-2 py-[7px] text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white/20 max-lg:pr-9"
        >
          <span className="min-w-0 flex-1">
            <span
              className={cn(
                "num block truncate text-[12px] font-medium leading-tight",
                selected ? "text-fg" : "text-fg/90",
              )}
            >
              {display}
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
                <span className="skeleton ml-auto mt-1 inline-block h-3 w-9 align-middle" />
              )}
            </span>
          </span>
        </button>
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              onClick={() => onRemove(item.symbol)}
              aria-label={`Quitar ${display} de la lista`}
              className="absolute right-0.5 top-0.5 inline-flex h-5 w-5 items-center justify-center rounded-[6px] border border-line bg-panel-3 text-muted opacity-0 transition-[opacity,color] duration-150 hover:text-fg focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 group-hover:opacity-100 max-lg:right-1 max-lg:top-1/2 max-lg:h-7 max-lg:w-7 max-lg:-translate-y-1/2 max-lg:opacity-100"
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
  const activeFilters = filtersActive || trimmed.length > 0;

  const handleToggleFlag = (target: string) => {
    if (onToggleFlag) {
      onToggleFlag(target);
      return;
    }
    if (!onUpdateItem) return;
    const item = watchlist.find((entry) => entry.symbol === target);
    if (!item) return;
    const order = [undefined, "red", "amber", "green", "blue"] as const;
    const index = order.indexOf(item.flag as (typeof order)[number]);
    onUpdateItem(target, { flag: order[(index + 1) % order.length] });
  };

  const wide = view !== "list" || screenerOpen;
  return (
    <aside
      style={width != null ? { width } : undefined}
      className={cn(
        "panel flex shrink-0 flex-col overflow-hidden",
        width == null && (wide ? "w-[468px]" : "w-[268px]"),
        "max-lg:w-full",
      )}
    >
      <div className="flex items-center justify-between gap-2 px-3 pb-1.5 pt-3">
        <div className="flex min-w-0 items-center gap-2">
          <h2 className="truncate text-[10.5px] font-semibold uppercase tracking-[0.12em] text-muted">
            {view === "table"
              ? "Tabla de seguimiento"
              : view === "heatmap"
                ? "Mapa de calor"
                : "Lista de seguimiento"}
          </h2>
          <span className="num rounded-full border border-line bg-white/[0.03] px-1.5 py-px text-[9.5px] text-dim">
            {watchlist.length}
          </span>
        </div>
        <div className="flex items-center gap-1">
          {onSaveList ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  onClick={() => {
                    setListName("");
                    setListDialogOpen(true);
                  }}
                  aria-label="Guardar lista actual con nombre"
                  className="inline-flex h-6 w-6 items-center justify-center rounded-[7px] border border-line bg-white/[0.03] text-muted transition-colors duration-150 hover:border-line-strong hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 max-lg:h-8 max-lg:w-8"
                >
                  <Save className="h-3.5 w-3.5" />
                </button>
              </TooltipTrigger>
              <TooltipContent>Guardar lista con nombre</TooltipContent>
            </Tooltip>
          ) : null}
          <button
            type="button"
            onClick={onOpenPalette}
            aria-label="Buscar y añadir activos"
            title="Buscar activos (Ctrl K)"
            className="inline-flex h-6 w-6 items-center justify-center rounded-[7px] border border-line bg-white/[0.03] text-muted transition-colors duration-150 hover:border-line-strong hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 max-lg:h-8 max-lg:w-8"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="flex items-center gap-1.5 px-3 pb-1.5">
        <div
          className="flex items-center rounded-[10px] border border-line bg-panel-2 p-0.5"
          role="group"
          aria-label="Vista de la lista"
        >
          {VIEW_OPTIONS.map((option) => {
            const Icon = option.icon;
            return (
              <button
                key={option.id}
                type="button"
                onClick={() => setView(option.id)}
                aria-pressed={view === option.id}
                title={option.title}
                className={cn(
                  "inline-flex h-7 items-center gap-1 rounded-[8px] px-1.5 text-[10.5px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 max-lg:h-8",
                  view === option.id
                    ? "bg-white/[0.09] text-fg shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]"
                    : "text-muted hover:text-fg",
                )}
              >
                <Icon className="h-3.5 w-3.5" />
                {option.label}
              </button>
            );
          })}
        </div>
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              onClick={() => setScreenerOpen((open) => !open)}
              aria-pressed={screenerOpen}
              aria-label="Mostrar u ocultar el cribador"
              className={cn(
                "ml-auto inline-flex h-7 items-center gap-1.5 rounded-[9px] border px-2 text-[11px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 max-lg:h-8",
                screenerOpen
                  ? "border-brand/40 bg-brand/12 text-brand"
                  : "border-line bg-panel-2 text-muted hover:text-fg",
              )}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              {wide ? (view === "list" ? "Cribar" : "Filtros") : null}
            </button>
          </TooltipTrigger>
          <TooltipContent>Presets, filtros numéricos y pantallas guardadas</TooltipContent>
        </Tooltip>
      </div>

      {(listsProp?.length ?? 0) > 0 || activeListId ? (
        <div className="flex items-center gap-1.5 px-3 pb-1.5">
          <Select
            value={activeListId ?? "__main__"}
            onValueChange={(value) => onSwitchList?.(value === "__main__" ? null : value)}
          >
            <SelectTrigger
              aria-label="Lista de seguimiento activa"
              className="h-7 min-w-0 flex-1 rounded-[8px] bg-panel-2 px-2 text-[11px] [&>span]:min-w-0 [&>svg]:h-3 [&>svg]:w-3 [&>svg]:shrink-0 max-lg:h-8"
            >
              <SelectValue placeholder="Lista" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__main__">Lista principal</SelectItem>
              {(listsProp ?? []).map((list) => (
                <SelectItem key={list.id} value={list.id}>
                  {list.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {activeListId && onDeleteList ? (
            <button
              type="button"
              onClick={() => onDeleteList(activeListId)}
              aria-label="Eliminar lista guardada"
              title="Eliminar lista guardada"
              className="inline-flex h-7 w-7 items-center justify-center rounded-[8px] border border-line bg-white/[0.03] text-muted transition-colors duration-150 hover:border-line-strong hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 max-lg:h-8 max-lg:w-8"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </div>
      ) : null}

      {view === "list" ? (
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
            className="h-8 rounded-[9px] pl-8 pr-7 text-[12px] max-lg:pr-9"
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
              className="absolute right-1.5 top-1/2 inline-flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-[6px] text-muted transition-colors hover:bg-white/[0.06] hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 max-lg:right-1 max-lg:h-7 max-lg:w-7"
            >
              <X className="h-3 w-3" />
            </button>
          ) : null}
        </div>

        <div className="mt-1.5 grid grid-cols-2 gap-1.5">
          <Select
            value={category}
            onValueChange={(value) => setCategory(value as AssetCategory)}
          >
            <SelectTrigger
              aria-label="Filtrar por categoría"
              className="h-7 w-full min-w-0 rounded-[8px] bg-panel-2 px-2 text-[10.5px] [&>span]:min-w-0 [&>svg]:h-3 [&>svg]:w-3 [&>svg]:shrink-0 max-lg:h-8"
            >
              <SelectValue placeholder="Categoría" />
            </SelectTrigger>
            <SelectContent>
              {ASSET_CATEGORIES.map((cat) => (
                <SelectItem key={cat.id} value={cat.id}>
                  {cat.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select
            value={exchange}
            onValueChange={(value) => setExchange(value as ExchangeId)}
          >
            <SelectTrigger
              aria-label="Filtrar por exchange"
              className="h-7 w-full min-w-0 rounded-[8px] bg-panel-2 px-2 text-[10.5px] [&>span]:min-w-0 [&>svg]:h-3 [&>svg]:w-3 [&>svg]:shrink-0 max-lg:h-8"
            >
              <SelectValue placeholder="Exchange" />
            </SelectTrigger>
            <SelectContent>
              {EXCHANGES.map((ex) => (
                <SelectItem key={ex.id} value={ex.id}>
                  {ex.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      ) : null}

      <div
        className={cn(
          "min-h-0 flex-1 overflow-y-auto pb-3",
          view === "list" ? "px-2" : "px-3",
        )}
      >
        {screenerOpen ? (
          <div className="pb-1">
            <ScreenerPanel
              rows={effectiveRows}
              shownCount={filteredRows.length}
              presetId={presetId}
              onPresetChange={setPresetId}
              query={screenQuery}
              onQueryChange={setScreenQuery}
              filters={screenFilters}
              onFiltersChange={setScreenFilters}
              savedScreens={screens}
              onSaveScreen={handleSaveScreen}
              onApplyScreen={(screen) => {
                setPresetId(screen.preset ?? "all");
                setScreenQuery(screen.query ?? "");
                setScreenFilters(Array.isArray(screen.filters) ? screen.filters : []);
                pushToast?.("info", `Pantalla «${screen.name}» aplicada`);
              }}
              onDeleteScreen={(id) => setScreens(screens.filter((screen) => screen.id !== id))}
              onExportCsv={() => {
                void handleExportCsv();
              }}
              onImportList={handleImportList}
              onExportList={() => {
                void handleExportList();
              }}
              watchlistCount={watchlist.length}
              loading={rowsLoading}
              error={rowsError}
              onRetry={() => setRowsNonce((nonce) => nonce + 1)}
              pushToast={pushToast}
            />
            <div className="my-2 border-b border-line" />
          </div>
        ) : null}

        {view === "table" ? (
          <WatchTableView
            rows={filteredRows}
            quotes={quotes}
            selectedSymbol={selectedSymbol}
            onSelect={onSelect}
            onRemove={onRemove}
            onToggleFlag={handleToggleFlag}
            flags={flags}
            onExportCsv={() => {
              void handleExportCsv();
            }}
            loading={rowsLoading}
            emptyHint={
              filteredRows.length === 0 && watchlist.length > 0
                ? "Ningún activo cumple los filtros actuales."
                : "Añade activos a tu lista para ver la tabla."
            }
          />
        ) : view === "heatmap" ? (
          <WatchHeatmapView
            rows={filteredRows}
            quotes={quotes}
            selectedSymbol={selectedSymbol}
            onSelect={onSelect}
            period={period}
            weight={weight}
            onPeriodChange={setPeriod}
            onWeightChange={setWeight}
            flags={flags}
            loading={rowsLoading}
            emptyHint={
              filteredRows.length === 0 && watchlist.length > 0
                ? "Ningún activo cumple los filtros actuales."
                : "Añade activos a tu lista para ver el mapa de calor."
            }
          />
        ) : !searchActive ? (
          grouped.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-1.5 px-4 py-12 text-center">
              <ListPlus className="h-5 w-5 text-dim" />
              <p className="text-[12px] text-muted">Tu lista está vacía</p>
              <p className="text-[10.5px] leading-relaxed text-dim">
                Busca por ticker o nombre, o filtra por categoría y exchange.
              </p>
              <p className="text-[10.5px] leading-relaxed text-dim">
                También puedes pulsar <span className="kbd">Ctrl K</span> para
                abrir el explorador.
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
                    {remoteMatches.map((result) => {
                      const cat = categoryForResult(result);
                      const catTint = CATEGORY_TINT[cat] ?? "#8a93a8";
                      const catText = categoryLabel(cat);
                      const source = result.source ?? null;
                      const exchangeText =
                        result.exchange ?? (source ? EXCHANGE_LABELS[source] : null);
                      const display = result.display ?? prettySymbol(result.symbol);
                      return (
                        <button
                          key={result.symbol}
                          type="button"
                          onClick={() => {
                            onAdd({ symbol: result.symbol, name: result.name });
                            setQuery("");
                          }}
                          className="flex w-full items-center gap-2 rounded-[9px] px-2 py-1.5 text-left transition-colors duration-150 hover:bg-white/[0.05] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white/20 max-lg:py-2.5"
                        >
                          <span
                            className="h-1.5 w-1.5 shrink-0 rounded-full"
                            style={{ backgroundColor: catTint }}
                            aria-hidden="true"
                          />
                          <span className="min-w-0 flex-1">
                            <span
                              className="num block truncate text-[12px] font-medium text-fg"
                              title={result.symbol}
                            >
                              {display}
                            </span>
                            <span className="block truncate text-[10px] text-dim">
                              {result.name}
                            </span>
                            <span className="mt-1 flex flex-wrap items-center gap-1">
                              {exchangeText ? (
                                <>
                                  <span className="rounded-full border border-line px-1.5 py-px text-[9px] text-muted">
                                    {catText}
                                  </span>
                                  <span className="max-w-[104px] truncate rounded-full border border-line px-1.5 py-px text-[9px] text-dim">
                                    {exchangeText}
                                  </span>
                                </>
                              ) : result.typeDisp ? (
                                <span className="rounded-full border border-line px-1.5 py-px text-[9px] text-muted">
                                  {result.typeDisp}
                                </span>
                              ) : (
                                <span className="rounded-full border border-line px-1.5 py-px text-[9px] text-muted">
                                  {catText}
                                </span>
                              )}
                            </span>
                          </span>
                          <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[7px] border border-line bg-white/[0.04] text-muted max-lg:h-7 max-lg:w-7">
                            <Plus className="h-3 w-3" />
                          </span>
                        </button>
                      );
                    })}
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
                  {trimmed ? (
                    <>
                      Sin resultados para{" "}
                      <span className="text-fg">«{trimmed}»</span>
                    </>
                  ) : (
                    "Sin resultados con estos filtros"
                  )}
                </p>
                <p className="text-[10.5px] leading-relaxed text-dim">
                  {activeFilters
                    ? "Prueba con el ticker (p. ej. «NVDA»), otra categoría o exchange."
                    : "Prueba con el ticker (p. ej. «NVDA») o el nombre de la empresa."}
                </p>
              </div>
            ) : null}
          </>
        )}
      </div>
      {onSaveList ? (
        <Dialog open={listDialogOpen} onOpenChange={setListDialogOpen}>
          <DialogContent className="max-w-sm">
            <DialogHeader>
              <DialogTitle>Guardar lista con nombre</DialogTitle>
              <DialogDescription>
                Se guarda una copia de tus {watchlist.length} activos. Podrás volver a cargarla
                desde el selector de listas.
              </DialogDescription>
            </DialogHeader>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                onSaveList(listName);
                setListDialogOpen(false);
              }}
              className="mt-2 flex flex-col gap-3"
            >
              <Input
                value={listName}
                onChange={(event) => setListName(event.target.value)}
                placeholder={`Lista ${(listsProp?.length ?? 0) + 1}`}
                aria-label="Nombre de la lista"
                maxLength={60}
                autoFocus
              />
              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="max-lg:h-9"
                  onClick={() => setListDialogOpen(false)}
                >
                  Cancelar
                </Button>
                <Button type="submit" variant="default" size="sm" className="max-lg:h-9">
                  <Save className="h-3.5 w-3.5" />
                  Guardar lista
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      ) : null}
    </aside>
  );
}
