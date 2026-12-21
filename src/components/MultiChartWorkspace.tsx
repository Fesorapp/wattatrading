import * as React from "react";
import { Popover as PopoverPrimitive } from "radix-ui";
import {
  ArrowUpRight,
  Check,
  ChevronDown,
  Columns2,
  Grid2X2,
  Layers,
  LayoutGrid,
  Play,
  RefreshCw,
  Rows2,
  Save,
  Search,
  Square,
  Star,
  Trash2,
  X,
} from "lucide-react";
import {
  PriceChart,
  type CrosshairSyncPoint,
  type PriceChartHandle,
} from "@/components/PriceChart";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { exchangeLabelForSymbol, filterPopular, prettySymbol } from "@/lib/catalog";
import {
  formatQuotePrice,
  formatSignedPercent,
  toneClass,
} from "@/lib/format";
import {
  INTERVAL_BAR,
  INTERVAL_SHORT_LABELS,
  RANGES,
  rangeDef,
  rangeForInterval,
} from "@/lib/market";
import type {
  ChartLayout,
  ChartResponse,
  IntervalKey,
  LayoutPaneConfig,
  PaneLayoutId,
  Quote,
  RangeKey,
  SearchResult,
  Settings,
  WatchItem,
} from "@/lib/types";
import { cn } from "@/lib/utils";

/* ------------------------------------------------------------------ */
/* Piezas internas                                                     */
/* ------------------------------------------------------------------ */

const MAX_LAYOUTS = 30;

const LAYOUT_MIN_PANES: Record<PaneLayoutId, number> = {
  single: 1,
  two_cols: 2,
  two_rows: 2,
  one_two: 3,
  grid: 4,
};

const LAYOUT_GRID: Record<PaneLayoutId, string> = {
  single: "grid-cols-1 grid-rows-1",
  two_cols: "grid-cols-2 grid-rows-1",
  two_rows: "grid-cols-1 grid-rows-2",
  one_two: "grid-cols-2 grid-rows-2",
  grid: "grid-cols-2 grid-rows-2",
};

type IconComponent = React.ComponentType<{ className?: string }>;

const LAYOUT_OPTIONS: Array<{
  id: PaneLayoutId;
  label: string;
  icon: IconComponent;
}> = [
  { id: "single", label: "Panel único", icon: Square },
  { id: "two_cols", label: "Dos columnas", icon: Columns2 },
  { id: "two_rows", label: "Dos filas", icon: Rows2 },
  { id: "one_two", label: "Uno arriba, dos abajo", icon: LayoutGrid },
  { id: "grid", label: "Cuadrícula 2×2", icon: Grid2X2 },
];

const MULTI_TIMEFRAME_PRESETS: Array<{
  interval: IntervalKey;
  range: RangeKey;
}> = [
  { interval: "1d", range: "1A" },
  { interval: "1wk", range: "1A" },
  { interval: "60m", range: "5D" },
  { interval: "5m", range: "1D" },
];

let idCounter = 0;

function nextId(prefix: string): string {
  idCounter += 1;
  return `${prefix}_${Date.now().toString(36)}_${idCounter.toString(36)}`;
}

function sanitizePane(pane: LayoutPaneConfig): LayoutPaneConfig {
  const def = rangeDef(pane.range);
  const interval = def.intervals.includes(pane.interval)
    ? pane.interval
    : def.defaultInterval;
  const symbol = pane.symbol.trim().toUpperCase() || "AAPL";
  return { ...pane, symbol, range: def.key, interval };
}

function makePane(
  symbol: string,
  interval: IntervalKey,
  range: RangeKey,
): LayoutPaneConfig {
  return sanitizePane({ id: nextId("pane"), symbol, interval, range });
}

function freshPanes(
  symbol: string,
  interval: IntervalKey,
  range: RangeKey,
  count: number,
): LayoutPaneConfig[] {
  return Array.from({ length: count }, () => makePane(symbol, interval, range));
}

interface SavedState {
  layout: PaneLayoutId;
  panes: LayoutPaneConfig[];
  syncSymbol: boolean;
  syncInterval: boolean;
  syncCrosshair: boolean;
  syncTime: boolean;
  multiTimeframe: boolean;
  activeSavedId: string;
}

function stateFromSaved(
  saved: ChartLayout,
  symbol: string,
  intervalKey: IntervalKey,
  rangeKey: RangeKey,
): SavedState {
  const layout: PaneLayoutId =
    saved.layout in LAYOUT_MIN_PANES ? saved.layout : "two_cols";
  const count = LAYOUT_MIN_PANES[layout];
  const seen = new Set<string>();
  const panes: LayoutPaneConfig[] = [];
  for (const raw of saved.panes.slice(0, count)) {
    let id = typeof raw.id === "string" && raw.id ? raw.id : nextId("pane");
    while (seen.has(id)) id = nextId("pane");
    seen.add(id);
    panes.push(sanitizePane({ ...raw, id }));
  }
  while (panes.length < count) {
    panes.push(makePane(symbol, intervalKey, rangeKey));
  }
  return {
    layout,
    panes,
    syncSymbol: saved.syncSymbol,
    syncInterval: saved.syncInterval,
    // Los diseños anteriores al formato 2 no tenían el interruptor: nace activado.
    syncCrosshair: (saved.version ?? 1) >= 2 ? saved.syncCrosshair !== false : true,
    syncTime: saved.syncTime,
    multiTimeframe: Boolean(saved.multiTimeframe),
    activeSavedId: saved.id,
  };
}

/* ------------------------------------------------------------------ */
/* Panel individual                                                    */
/* ------------------------------------------------------------------ */

interface PaneView {
  data: ChartResponse;
  interval: IntervalKey;
  /** Clave de la vista a la que pertenece esta respuesta (símbolo|rango|intervalo). */
  key: string;
}

interface MultiPaneProps {
  pane: LayoutPaneConfig;
  index: number;
  settings: Settings;
  appearanceKey?: string;
  quote?: Quote;
  quotes: Record<string, Quote>;
  watchlist: WatchItem[];
  paneCount: number;
  syncAll: boolean;
  onToggleSyncAll: () => void;
  onSymbolChange: (id: string, symbol: string) => void;
  onIntervalChange: (id: string, interval: IntervalKey) => void;
  onRangeChange: (id: string, range: RangeKey) => void;
  onOpenSymbol: (symbol: string) => void;
  onCrosshairSync: (id: string, point: CrosshairSyncPoint | null) => void;
  onChartHandle: (id: string, handle: PriceChartHandle | null) => void;
}

function MultiPane({
  pane,
  index,
  settings,
  appearanceKey,
  quote,
  quotes,
  watchlist,
  paneCount,
  syncAll,
  onToggleSyncAll,
  onSymbolChange,
  onIntervalChange,
  onRangeChange,
  onOpenSymbol,
  onCrosshairSync,
  onChartHandle,
}: MultiPaneProps) {
  const [view, setView] = React.useState<PaneView | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [nonce, setNonce] = React.useState(0);
  const previousSymbolRef = React.useRef(pane.symbol);

  const extendedHours = settings.chartDisplay.extendedHours;
  const fetchKey = `${pane.symbol}|${pane.range}|${pane.interval}|${extendedHours}|${nonce}`;

  React.useEffect(() => {
    let cancelled = false;
    if (previousSymbolRef.current !== pane.symbol) {
      previousSymbolRef.current = pane.symbol;
      setView(null);
    }
    setLoading(true);
    setError(null);
    const requestInterval = pane.interval;
    const requestKey = `${pane.symbol}|${pane.range}|${pane.interval}`;
    api
      .fetchChart(
        pane.symbol,
        rangeDef(pane.range).range,
        requestInterval,
        extendedHours,
      )
      .then((response) => {
        if (cancelled) return;
        setView({ data: response, interval: requestInterval, key: requestKey });
        setLoading(false);
      })
      .catch((cause: unknown) => {
        if (cancelled) return;
        setView(null);
        setError(cause instanceof Error ? cause.message : String(cause));
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fetchKey reúne todas las dependencias
  }, [fetchKey]);

  const reload = React.useCallback(() => {
    setNonce((value) => value + 1);
  }, []);

  const registerChart = React.useCallback(
    (handle: PriceChartHandle | null) => {
      onChartHandle(pane.id, handle);
    },
    [onChartHandle, pane.id],
  );

  const syncPaneCrosshair = React.useCallback(
    (point: CrosshairSyncPoint | null) => {
      onCrosshairSync(pane.id, point);
    },
    [onCrosshairSync, pane.id],
  );

  const change = quote?.changePercent ?? null;

  let body: React.ReactNode;
  if (error) {
    body = (
      <div className="flex h-full flex-col items-center justify-center gap-2 px-4 text-center">
        <p className="text-[12px] font-medium text-[var(--down)]">
          No se pudo cargar el gráfico
        </p>
        <p className="max-w-[280px] break-words text-[10.5px] leading-relaxed text-muted">
          {error}
        </p>
        <Button variant="default" size="sm" onClick={reload}>
          <RefreshCw className="h-3 w-3" />
          Reintentar
        </Button>
      </div>
    );
  } else if (!view) {
    body = (
      <div className="flex h-full flex-col items-center justify-center gap-2 text-[11px] text-muted">
        <span
          className="h-4 w-4 animate-spin rounded-full border-2 border-line border-t-brand"
          aria-hidden="true"
        />
        <span className="font-mono text-[10.5px] uppercase tracking-[0.14em]">
          Cargando {pane.symbol} · {INTERVAL_SHORT_LABELS[pane.interval]} ·{" "}
          {pane.range}
        </span>
      </div>
    );
  } else if (view.data.candles.length === 0) {
    body = (
      <div className="flex h-full flex-col items-center justify-center gap-1 px-4 text-center">
        <p className="text-[12px] font-medium text-fg">Sin velas disponibles</p>
        <p className="max-w-[280px] text-[10.5px] leading-relaxed text-muted">
          El proveedor no devolvió datos para {pane.symbol} en {pane.range} con
          intervalo {INTERVAL_SHORT_LABELS[pane.interval]}. Prueba con otro rango
          o intervalo.
        </p>
      </div>
    );
  } else {
    body = (
      <PriceChart
        data={view.data}
        interval={view.interval}
        loading={loading}
        live={null}
        viewKey={view.key}
        display={settings.chartDisplay}
        appearanceKey={appearanceKey}
        onChartHandle={registerChart}
        onCrosshairSync={syncPaneCrosshair}
      />
    );
  }

  return (
    <section
      aria-label={`Panel ${index + 1}: ${pane.symbol}`}
      className="flex h-full min-h-0 min-w-0 flex-col overflow-hidden rounded-[10px] border border-line bg-panel shadow-[var(--shadow-panel)]"
    >
      <div className="flex flex-none flex-wrap items-center gap-1.5 border-b border-line bg-panel-2/70 px-2 py-1.5">
        <span className="flex h-5 min-w-5 items-center justify-center rounded-[6px] border border-line bg-panel px-1 font-mono text-[10px] font-semibold tabular-nums text-muted">
          {String(index + 1).padStart(2, "0")}
        </span>
        <PaneSymbolPicker
          symbol={pane.symbol}
          index={index}
          watchlist={watchlist}
          quotes={quotes}
          paneCount={paneCount}
          syncAll={syncAll}
          onToggleSyncAll={onToggleSyncAll}
          onSelect={(nextSymbol) => onSymbolChange(pane.id, nextSymbol)}
        />
        <select
          value={pane.interval}
          aria-label={`Intervalo del panel ${index + 1}`}
          title="Intervalo"
          onChange={(event) =>
            onIntervalChange(pane.id, event.target.value as IntervalKey)
          }
          className="h-6 rounded-[7px] border border-line bg-panel px-1.5 font-mono text-[10.5px] text-fg outline-none transition-colors [color-scheme:dark] focus:border-brand/60 max-lg:h-8 max-lg:px-2"
        >
          {INTERVAL_BAR.map((item) => (
            <option key={item} value={item}>
              {INTERVAL_SHORT_LABELS[item]}
            </option>
          ))}
        </select>
        <select
          value={pane.range}
          aria-label={`Rango del panel ${index + 1}`}
          title="Rango"
          onChange={(event) =>
            onRangeChange(pane.id, event.target.value as RangeKey)
          }
          className="h-6 rounded-[7px] border border-line bg-panel px-1.5 font-mono text-[10.5px] text-fg outline-none transition-colors [color-scheme:dark] focus:border-brand/60 max-lg:h-8 max-lg:px-2"
        >
          {RANGES.map((item) => (
            <option key={item.key} value={item.key}>
              {item.key}
            </option>
          ))}
        </select>
        <div className="ml-auto flex min-w-0 items-center gap-1.5">
          {quote ? (
            <span className="flex items-baseline gap-1 font-mono text-[11px] tabular-nums">
              <span className="font-semibold text-fg">
                {formatQuotePrice(pane.symbol, quote.price)}
              </span>
              {change != null ? (
                <span
                  className={cn(
                    "text-[10px]",
                    change >= 0 ? "text-[var(--up)]" : "text-[var(--down)]",
                  )}
                >
                  {change >= 0 ? "+" : ""}
                  {change.toFixed(2)}%
                </span>
              ) : null}
            </span>
          ) : (
            <span className="font-mono text-[11px] text-muted">—</span>
          )}
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={reload}
            aria-label={`Recargar panel ${index + 1}`}
            title="Recargar"
            className="max-lg:h-8 max-lg:w-8"
          >
            <RefreshCw className={cn("h-3 w-3", loading && "animate-spin")} />
          </Button>
          <Button
            variant="default"
            size="sm"
            className="h-6 gap-1 px-2 text-[10.5px] max-lg:h-8"
            onClick={() => onOpenSymbol(pane.symbol)}
            title={`Abrir ${pane.symbol} en el gráfico principal`}
          >
            Abrir
            <ArrowUpRight className="h-3 w-3" />
          </Button>
        </div>
      </div>
      <div className="relative min-h-0 flex-1 overflow-hidden">{body}</div>
    </section>
  );
}

function ToggleChip({
  label,
  active,
  onClick,
  title,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
  title?: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      title={title}
      className={cn(
        "inline-flex h-7 items-center gap-1.5 rounded-[8px] border px-2.5 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 max-lg:h-8",
        active
          ? "border-brand/60 bg-brand/10 text-brand"
          : "border-line bg-panel-2 text-muted hover:border-line-strong hover:text-fg",
      )}
    >
      <span
        className={cn(
          "h-1.5 w-1.5 rounded-full",
          active ? "bg-brand" : "bg-muted/40",
        )}
        aria-hidden="true"
      />
      {label}
    </button>
  );
}

/* ------------------------------------------------------------------ */
/* Selector de activo por panel                                        */
/* ------------------------------------------------------------------ */

type PickerTab = "favorites" | "all";

const HIDDEN_EXCHANGE_TAGS = new Set(["Yahoo Finance", "CCC", "CCY"]);

/** Etiqueta del exchange para distinguir variantes del mismo activo. */
function exchangeTag(result: {
  symbol: string;
  exchange?: string | null;
}): string | null {
  const raw = result.exchange?.trim();
  if (raw && !HIDDEN_EXCHANGE_TAGS.has(raw)) return raw;
  return result.symbol.includes(":") ? exchangeLabelForSymbol(result.symbol) : null;
}

function PaneSymbolPicker({
  symbol,
  index,
  watchlist,
  quotes,
  paneCount,
  syncAll,
  onToggleSyncAll,
  onSelect,
}: {
  symbol: string;
  index: number;
  watchlist: WatchItem[];
  quotes: Record<string, Quote>;
  paneCount: number;
  syncAll: boolean;
  onToggleSyncAll: () => void;
  onSelect: (symbol: string) => void;
}) {
  const [open, setOpen] = React.useState(false);
  const [tab, setTab] = React.useState<PickerTab>("favorites");
  const [query, setQuery] = React.useState("");
  const [remote, setRemote] = React.useState<SearchResult[]>([]);
  const [searching, setSearching] = React.useState(false);
  const inputRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    if (!open) {
      setQuery("");
      setRemote([]);
      setSearching(false);
      return;
    }
    setTab(watchlist.length > 0 ? "favorites" : "all");
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo al abrir el desplegable
  }, [open]);

  const trimmed = query.trim();
  const q = trimmed.toLowerCase();

  // Búsqueda en el mercado: popular al instante sin texto, con debounce si se escribe.
  React.useEffect(() => {
    if (!open || tab !== "all") return;
    let cancelled = false;
    setRemote([]);
    setSearching(true);

    const load = async () => {
      try {
        const results = await api.searchSymbols(trimmed, "todas", "todos");
        if (!cancelled) setRemote(Array.isArray(results) ? results : []);
      } catch {
        if (!cancelled) setRemote([]);
      } finally {
        if (!cancelled) setSearching(false);
      }
    };

    if (!trimmed) {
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
  }, [open, tab, trimmed]);

  const favorites = React.useMemo(() => {
    if (!q) return watchlist;
    return watchlist.filter((item) => {
      const display = prettySymbol(item.symbol).toLowerCase();
      return (
        item.symbol.toLowerCase().includes(q) ||
        item.name.toLowerCase().includes(q) ||
        display.includes(q)
      );
    });
  }, [watchlist, q]);

  const favoritesSet = React.useMemo(
    () => new Set(watchlist.map((item) => item.symbol.toUpperCase())),
    [watchlist],
  );

  const allResults = React.useMemo<SearchResult[]>(() => {
    const local = filterPopular(trimmed, "todas", "todos") ?? [];
    const merged: SearchResult[] = [];
    const seen = new Set<string>();
    for (const item of [...local, ...remote]) {
      if (!item || !item.symbol) continue;
      const key = item.symbol.toUpperCase();
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(item);
    }
    return merged;
  }, [trimmed, remote]);

  const choose = (next: string) => {
    const clean = next.trim().toUpperCase();
    if (!clean) return;
    setOpen(false);
    onSelect(clean);
  };

  const handleEnter = () => {
    if (tab === "favorites") {
      const first = favorites[0];
      if (first) choose(first.symbol);
      return;
    }
    const first = allResults[0];
    if (first) choose(first.symbol);
    else if (trimmed) choose(trimmed);
  };

  return (
    <PopoverPrimitive.Root open={open} onOpenChange={setOpen}>
      <PopoverPrimitive.Trigger asChild>
        <button
          type="button"
          title={`Cambiar activo del panel ${index + 1} (ahora ${symbol})`}
          aria-label={`Elegir activo del panel ${index + 1} (ahora ${prettySymbol(symbol)})`}
          className={cn(
            "inline-flex h-6 min-w-[94px] max-w-[136px] items-center justify-between gap-1 rounded-[7px] border border-line bg-panel px-1.5 font-mono text-[11px] font-semibold uppercase tracking-wide text-fg outline-none transition-colors hover:border-line-strong focus-visible:border-brand/60 max-lg:h-8 max-lg:min-w-[96px]",
            open && "border-brand/60",
          )}
        >
          <span className="truncate">{prettySymbol(symbol)}</span>
          <ChevronDown
            className={cn(
              "h-3 w-3 shrink-0 text-muted transition-transform duration-150",
              open && "rotate-180",
            )}
          />
        </button>
      </PopoverPrimitive.Trigger>
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          side="bottom"
          align="start"
          sideOffset={6}
          collisionPadding={12}
          aria-label={`Elegir activo del panel ${index + 1}`}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            inputRef.current?.focus();
          }}
          className="panel z-[90] flex w-[320px] max-w-[calc(100vw-1.5rem)] origin-[var(--radix-popover-content-transform-origin)] flex-col overflow-hidden p-0 outline-none data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 data-[state=closed]:duration-100 data-[state=open]:duration-150"
        >
          <div className="flex items-center gap-2 border-b border-line px-2.5 py-2">
            <Search className="h-3.5 w-3.5 shrink-0 text-dim" />
            <input
              ref={inputRef}
              value={query}
              spellCheck={false}
              autoComplete="off"
              aria-label={`Buscar activo para el panel ${index + 1}`}
              placeholder="Buscar activo o símbolo…"
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  handleEnter();
                }
              }}
              className="min-w-0 flex-1 bg-transparent text-[12px] text-fg outline-none placeholder:text-muted"
            />
            {query ? (
              <button
                type="button"
                aria-label="Limpiar búsqueda"
                onClick={() => {
                  setQuery("");
                  inputRef.current?.focus();
                }}
                className="rounded-[6px] p-0.5 text-muted transition-colors hover:bg-white/[0.06] hover:text-fg"
              >
                <X className="h-3 w-3" />
              </button>
            ) : null}
          </div>

          <div
            role="tablist"
            aria-label="Origen de los activos"
            className="flex items-center gap-1 border-b border-line px-2 py-1.5"
          >
            <button
              type="button"
              role="tab"
              aria-selected={tab === "favorites"}
              onClick={() => setTab("favorites")}
              className={cn(
                "inline-flex flex-1 items-center justify-center gap-1.5 rounded-[8px] border px-2 py-1 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20",
                tab === "favorites"
                  ? "border-brand/60 bg-brand/10 text-brand"
                  : "border-transparent text-muted hover:bg-white/[0.05] hover:text-fg",
              )}
            >
              <Star
                className={cn(
                  "h-3 w-3 shrink-0",
                  tab === "favorites" && "fill-current",
                )}
              />
              Favoritos
              <span className="num text-[10px] opacity-70">{watchlist.length}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "all"}
              onClick={() => setTab("all")}
              className={cn(
                "inline-flex flex-1 items-center justify-center gap-1.5 rounded-[8px] border px-2 py-1 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20",
                tab === "all"
                  ? "border-brand/60 bg-brand/10 text-brand"
                  : "border-transparent text-muted hover:bg-white/[0.05] hover:text-fg",
              )}
            >
              Todos los activos
            </button>
          </div>

          <div
            className="max-h-[min(56vh,340px)] overflow-y-auto p-1.5"
            role="listbox"
            aria-label={
              tab === "favorites"
                ? "Activos favoritos"
                : "Todos los activos"
            }
          >
            {tab === "favorites" ? (
              favorites.length > 0 ? (
                favorites.map((item) => {
                  const quote = quotes[item.symbol];
                  const active = item.symbol === symbol;
                  return (
                    <button
                      key={item.symbol}
                      type="button"
                      role="option"
                      aria-selected={active}
                      onClick={() => choose(item.symbol)}
                      className={cn(
                        "flex w-full items-center gap-2 rounded-[9px] px-2 py-1.5 text-left transition-colors duration-150 hover:bg-white/[0.06] active:bg-white/[0.09] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20",
                        active && "bg-white/[0.07]",
                      )}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5">
                          <span className="num text-[12px] font-semibold leading-tight text-fg">
                            {prettySymbol(item.symbol)}
                          </span>
                          {active ? (
                            <Check className="h-3 w-3 shrink-0 text-brand" />
                          ) : null}
                        </span>
                        <span className="block truncate text-[10px] leading-tight text-muted">
                          {quote?.name ?? item.name}
                          {(() => {
                            const tag = exchangeTag({ symbol: item.symbol });
                            return tag ? (
                              <span className="text-dim">{" · "}{tag}</span>
                            ) : null;
                          })()}
                        </span>
                      </span>
                      <span className="flex shrink-0 flex-col items-end gap-px">
                        <span className="num text-[11px] leading-tight text-fg/90">
                          {quote
                            ? formatQuotePrice(item.symbol, quote.price)
                            : "—"}
                        </span>
                        <span
                          className={cn(
                            "num text-[10px] leading-tight",
                            quote ? toneClass(quote.changePercent) : "text-dim",
                          )}
                        >
                          {quote ? formatSignedPercent(quote.changePercent) : ""}
                        </span>
                      </span>
                    </button>
                  );
                })
              ) : watchlist.length === 0 ? (
                <p className="px-2 py-3 text-[11px] leading-relaxed text-muted">
                  No tienes favoritos. Añade activos con la estrella de la
                  cabecera o elige en «Todos los activos».
                </p>
              ) : (
                <p className="px-2 py-3 text-[11px] text-muted">
                  Ningún favorito coincide con «{trimmed}».
                </p>
              )
            ) : allResults.length > 0 ? (
              allResults.map((result) => {
                const quote = quotes[result.symbol];
                const display = result.display ?? prettySymbol(result.symbol);
                const active = result.symbol === symbol;
                const inFavorites = favoritesSet.has(
                  result.symbol.toUpperCase(),
                );
                return (
                  <button
                    key={result.symbol}
                    type="button"
                    role="option"
                    aria-selected={active}
                    onClick={() => choose(result.symbol)}
                    title={result.symbol}
                    className={cn(
                      "flex w-full items-center gap-2 rounded-[9px] px-2 py-1.5 text-left transition-colors duration-150 hover:bg-white/[0.06] active:bg-white/[0.09] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20",
                      active && "bg-white/[0.07]",
                    )}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5">
                        <span className="num text-[12px] font-semibold leading-tight text-fg">
                          {display}
                        </span>
                        {inFavorites ? (
                          <Star
                            className="h-2.5 w-2.5 shrink-0 fill-current text-warn"
                            aria-label="En favoritos"
                          />
                        ) : null}
                        {active ? (
                          <Check className="h-3 w-3 shrink-0 text-brand" />
                        ) : null}
                      </span>
                      <span className="block truncate text-[10px] leading-tight text-muted">
                        {result.name}
                        {(() => {
                          const tag = exchangeTag(result);
                          return tag ? (
                            <span className="text-dim">{" · "}{tag}</span>
                          ) : null;
                        })()}
                      </span>
                    </span>
                    <span className="flex shrink-0 flex-col items-end gap-px">
                      <span className="num text-[11px] leading-tight text-fg/90">
                        {quote
                          ? formatQuotePrice(result.symbol, quote.price)
                          : "—"}
                      </span>
                      <span
                        className={cn(
                          "num text-[10px] leading-tight",
                          quote ? toneClass(quote.changePercent) : "text-dim",
                        )}
                      >
                        {quote ? formatSignedPercent(quote.changePercent) : ""}
                      </span>
                    </span>
                  </button>
                );
              })
            ) : searching ? (
              <p className="px-2 py-3 text-[11px] text-muted">
                Buscando en el mercado…
              </p>
            ) : trimmed ? (
              <div className="flex flex-col gap-1.5 p-1">
                <p className="px-1 text-[11px] text-muted">
                  Sin resultados para «{trimmed}».
                </p>
                <button
                  type="button"
                  onClick={() => choose(trimmed)}
                  className="flex w-full items-center gap-2 rounded-[9px] border border-line bg-panel-2 px-2 py-1.5 text-left text-[11px] text-fg transition-colors hover:border-line-strong hover:bg-white/[0.06]"
                >
                  <span className="min-w-0 flex-1 truncate">
                    Usar «{trimmed.toUpperCase()}» como símbolo
                  </span>
                  <ArrowUpRight className="h-3 w-3 shrink-0 text-muted" />
                </button>
              </div>
            ) : (
              <p className="px-2 py-3 text-[11px] text-muted">
                No hay activos que mostrar.
              </p>
            )}
          </div>

          {paneCount > 1 ? (
            <div className="border-t border-line p-1.5">
              <button
                type="button"
                role="switch"
                aria-checked={syncAll}
                onClick={onToggleSyncAll}
                className="flex w-full items-center gap-2 rounded-[9px] px-2 py-1.5 text-left text-[11px] text-muted transition-colors duration-150 hover:bg-white/[0.06] hover:text-fg active:bg-white/[0.09] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20"
              >
                <span
                  className={cn(
                    "flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-[4px] border",
                    syncAll
                      ? "border-brand bg-brand/20 text-brand"
                      : "border-line bg-panel",
                  )}
                  aria-hidden="true"
                >
                  {syncAll ? <Check className="h-2.5 w-2.5" /> : null}
                </span>
                <span className="min-w-0 flex-1">
                  Aplicar a todos los paneles
                  <span className="block text-[10px] text-dim">
                    Si lo desactivas, cada panel muestra su propio activo.
                  </span>
                </span>
              </button>
            </div>
          ) : null}
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}

/* ------------------------------------------------------------------ */
/* Espacio multi-gráfico                                               */
/* ------------------------------------------------------------------ */

export interface MultiChartWorkspaceProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  symbol: string;
  name: string;
  intervalKey: IntervalKey;
  rangeKey: RangeKey;
  settings: Settings;
  onUpdateSettings: (updater: (current: Settings) => Partial<Settings>) => void;
  watchlist: WatchItem[];
  quotes: Record<string, Quote>;
  onOpenSymbol: (symbol: string) => void;
}

interface Notice {
  text: string;
  warn: boolean;
}

export function MultiChartWorkspace({
  open,
  onOpenChange,
  symbol,
  name,
  intervalKey,
  rangeKey,
  settings,
  onUpdateSettings,
  watchlist,
  quotes,
  onOpenSymbol,
}: MultiChartWorkspaceProps): React.ReactElement | null {
  const [layout, setLayout] = React.useState<PaneLayoutId>("two_cols");
  const [panes, setPanes] = React.useState<LayoutPaneConfig[]>(() =>
    freshPanes(symbol, intervalKey, rangeKey, LAYOUT_MIN_PANES.two_cols),
  );
  const [syncSymbol, setSyncSymbol] = React.useState(false);
  const [syncInterval, setSyncInterval] = React.useState(false);
  const [syncCrosshair, setSyncCrosshair] = React.useState(true);
  const [syncTime, setSyncTime] = React.useState(false);
  const [multiTimeframe, setMultiTimeframe] = React.useState(false);
  const [activeSavedId, setActiveSavedId] = React.useState<string | null>(null);
  const [selectedSavedId, setSelectedSavedId] = React.useState("");
  const [draftName, setDraftName] = React.useState("");
  const [notice, setNotice] = React.useState<Notice | null>(null);
  const hydratedRef = React.useRef(false);
  const paneHandlesRef = React.useRef(new Map<string, PriceChartHandle>());
  const panesRef = React.useRef(panes);
  React.useEffect(() => {
    panesRef.current = panes;
  }, [panes]);
  const syncCrosshairRef = React.useRef(syncCrosshair);
  React.useEffect(() => {
    syncCrosshairRef.current = syncCrosshair;
  }, [syncCrosshair]);
  const pendingCrosshairRef = React.useRef<{
    sourceId: string;
    point: CrosshairSyncPoint | null;
  } | null>(null);
  const crosshairRafRef = React.useRef(0);

  const appearance = settings.appearance;
  const appearanceKey = appearance
    ? `${appearance.theme}|${appearance.colorScheme}|${appearance.glow}|${appearance.density}|${appearance.radius}`
    : undefined;

  // Cierre con Escape.
  React.useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) onOpenChange(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onOpenChange]);

  // Primera apertura: recupera el diseño activo de los ajustes o parte de cero.
  React.useEffect(() => {
    if (!open || hydratedRef.current) return;
    hydratedRef.current = true;
    const saved = settings.activeLayoutId
      ? settings.layouts.find((item) => item.id === settings.activeLayoutId)
      : undefined;
    if (saved) {
      const next = stateFromSaved(saved, symbol, intervalKey, rangeKey);
      setLayout(next.layout);
      setPanes(next.panes);
      setSyncSymbol(next.syncSymbol);
      setSyncInterval(next.syncInterval);
      setSyncCrosshair(next.syncCrosshair);
      setSyncTime(next.syncTime);
      setMultiTimeframe(next.multiTimeframe);
      setActiveSavedId(next.activeSavedId);
      setSelectedSavedId(saved.id);
      return;
    }
    setLayout("two_cols");
    setPanes(freshPanes(symbol, intervalKey, rangeKey, LAYOUT_MIN_PANES.two_cols));
    setSyncSymbol(false);
    setSyncInterval(false);
    setSyncCrosshair(true);
    setSyncTime(false);
    setMultiTimeframe(false);
    setActiveSavedId(null);
  }, [open, settings.activeLayoutId, settings.layouts, symbol, intervalKey, rangeKey]);

  const persist = React.useCallback(
    (nextLayouts: ChartLayout[], nextActiveId: string | null) => {
      onUpdateSettings(() => ({
        layouts: nextLayouts,
        activeLayoutId: nextActiveId,
      }));
    },
    [onUpdateSettings],
  );

  const markDirty = React.useCallback(() => {
    setActiveSavedId(null);
    persist(settings.layouts, null);
  }, [persist, settings.layouts]);

  const chooseLayout = React.useCallback(
    (nextLayout: PaneLayoutId) => {
      setNotice(null);
      setLayout(nextLayout);
      setPanes((prev) => {
        const count = LAYOUT_MIN_PANES[nextLayout];
        const next = prev.slice(0, count).map((pane) => ({ ...pane }));
        while (next.length < count) {
          const preset = multiTimeframe
            ? MULTI_TIMEFRAME_PRESETS[next.length]
            : undefined;
          next.push(
            makePane(
              symbol,
              preset?.interval ?? intervalKey,
              preset?.range ?? rangeKey,
            ),
          );
        }
        if (multiTimeframe) {
          return next.map((pane, index) => {
            const preset = MULTI_TIMEFRAME_PRESETS[index];
            return preset
              ? {
                  ...pane,
                  symbol,
                  interval: preset.interval,
                  range: preset.range,
                }
              : { ...pane, symbol };
          });
        }
        return next;
      });
      markDirty();
    },
    [multiTimeframe, symbol, intervalKey, rangeKey, markDirty],
  );

  const setPaneSymbol = React.useCallback(
    (id: string, nextSymbol: string) => {
      const clean = nextSymbol.trim().toUpperCase();
      if (!clean) return;
      setNotice(null);
      setPanes((prev) =>
        prev.map((pane) =>
          pane.id === id || syncSymbol ? { ...pane, symbol: clean } : pane,
        ),
      );
      markDirty();
    },
    [syncSymbol, markDirty],
  );

  const setPaneInterval = React.useCallback(
    (id: string, nextInterval: IntervalKey) => {
      setNotice(null);
      setPanes((prev) =>
        prev.map((pane) =>
          pane.id === id || syncInterval
            ? {
                ...pane,
                interval: nextInterval,
                range: rangeForInterval(nextInterval, pane.range),
              }
            : pane,
        ),
      );
      markDirty();
    },
    [syncInterval, markDirty],
  );

  const setPaneRange = React.useCallback(
    (id: string, nextRange: RangeKey) => {
      setNotice(null);
      const def = rangeDef(nextRange);
      setPanes((prev) =>
        prev.map((pane) => {
          if (pane.id !== id && !syncTime) return pane;
          const interval = def.intervals.includes(pane.interval)
            ? pane.interval
            : def.defaultInterval;
          return { ...pane, range: nextRange, interval };
        }),
      );
      markDirty();
    },
    [syncTime, markDirty],
  );

  const toggleSyncSymbol = React.useCallback(() => {
    setNotice(null);
    setSyncSymbol((value) => !value);
    markDirty();
  }, [markDirty]);

  const toggleSyncInterval = React.useCallback(() => {
    setNotice(null);
    setSyncInterval((value) => !value);
    markDirty();
  }, [markDirty]);

  const registerPaneHandle = React.useCallback(
    (id: string, handle: PriceChartHandle | null) => {
      if (handle) paneHandlesRef.current.set(id, handle);
      else paneHandlesRef.current.delete(id);
    },
    [],
  );

  const flushCrosshair = React.useCallback(() => {
    crosshairRafRef.current = 0;
    const pending = pendingCrosshairRef.current;
    pendingCrosshairRef.current = null;
    if (!pending || !syncCrosshairRef.current) return;
    const paneList = panesRef.current;
    const symbolOf = (id: string) => paneList.find((pane) => pane.id === id)?.symbol;
    const sourceSymbol = symbolOf(pending.sourceId);
    for (const [id, handle] of paneHandlesRef.current) {
      if (id === pending.sourceId) continue;
      if (pending.point) {
        // Mismo símbolo: comparte también el precio horizontal. Si difiere,
        // cada panel coloca su línea sobre el cierre de su propia vela.
        const sameSymbol = sourceSymbol != null && symbolOf(id) === sourceSymbol;
        handle.setExternalCrosshair(
          pending.point.time,
          sameSymbol ? pending.point.price : null,
        );
      } else {
        handle.clearExternalCrosshair();
      }
    }
  }, []);

  const handlePaneCrosshair = React.useCallback(
    (sourceId: string, point: CrosshairSyncPoint | null) => {
      if (!syncCrosshairRef.current || paneHandlesRef.current.size <= 1) return;
      pendingCrosshairRef.current = { sourceId, point };
      if (!crosshairRafRef.current) {
        crosshairRafRef.current = requestAnimationFrame(flushCrosshair);
      }
    },
    [flushCrosshair],
  );

  const clearAllCrosshairs = React.useCallback(() => {
    pendingCrosshairRef.current = null;
    if (crosshairRafRef.current) {
      cancelAnimationFrame(crosshairRafRef.current);
      crosshairRafRef.current = 0;
    }
    for (const handle of paneHandlesRef.current.values()) {
      handle.clearExternalCrosshair();
    }
  }, []);

  const toggleSyncCrosshair = React.useCallback(() => {
    setNotice(null);
    const next = !syncCrosshair;
    setSyncCrosshair(next);
    if (!next) clearAllCrosshairs();
    markDirty();
  }, [syncCrosshair, clearAllCrosshairs, markDirty]);

  const toggleSyncTime = React.useCallback(() => {
    setNotice(null);
    setSyncTime((value) => !value);
    markDirty();
  }, [markDirty]);

  const toggleMultiTimeframe = React.useCallback(() => {
    setNotice(null);
    if (multiTimeframe) {
      setMultiTimeframe(false);
      markDirty();
      return;
    }
    setMultiTimeframe(true);
    setPanes((prev) =>
      prev.map((pane, index) => {
        const preset = MULTI_TIMEFRAME_PRESETS[index];
        return preset
          ? { ...pane, symbol, interval: preset.interval, range: preset.range }
          : { ...pane, symbol };
      }),
    );
    markDirty();
  }, [multiTimeframe, symbol, markDirty]);

  const handleSave = React.useCallback(() => {
    const baseName = draftName.trim() || `Diseño ${settings.layouts.length + 1}`;
    const cleanName = baseName.slice(0, 48);
    const existing = settings.layouts.find(
      (item) => item.name.trim().toLowerCase() === cleanName.toLowerCase(),
    );
    if (!existing && settings.layouts.length >= MAX_LAYOUTS) {
      setNotice({
        text: `Límite alcanzado: máximo ${MAX_LAYOUTS} diseños guardados. Elimina uno para guardar otro.`,
        warn: true,
      });
      return;
    }
    const id = existing?.id ?? nextId("layout");
    const entry: ChartLayout = {
      id,
      name: cleanName,
      layout,
      panes: panes.map((pane) => ({ ...pane })),
      syncSymbol,
      syncInterval,
      syncCrosshair,
      syncTime,
      multiTimeframe,
      version: 2,
      updatedAt: Date.now(),
    };
    const nextLayouts = existing
      ? settings.layouts.map((item) => (item.id === id ? entry : item))
      : [...settings.layouts, entry];
    setActiveSavedId(id);
    setSelectedSavedId(id);
    setDraftName("");
    setNotice({ text: `Diseño «${cleanName}» guardado.`, warn: false });
    persist(nextLayouts, id);
  }, [
    draftName,
    settings.layouts,
    layout,
    panes,
    syncSymbol,
    syncInterval,
    syncCrosshair,
    syncTime,
    multiTimeframe,
    persist,
  ]);

  const handleApply = React.useCallback(
    (entry: ChartLayout) => {
      const next = stateFromSaved(entry, symbol, intervalKey, rangeKey);
      pendingCrosshairRef.current = null;
      setLayout(next.layout);
      setPanes(next.panes);
      setSyncSymbol(next.syncSymbol);
      setSyncInterval(next.syncInterval);
      setSyncCrosshair(next.syncCrosshair);
      setSyncTime(next.syncTime);
      setMultiTimeframe(next.multiTimeframe);
      setActiveSavedId(next.activeSavedId);
      setSelectedSavedId(entry.id);
      setNotice({ text: `Diseño «${entry.name}» aplicado.`, warn: false });
      persist(settings.layouts, entry.id);
    },
    [symbol, intervalKey, rangeKey, persist, settings.layouts],
  );

  const handleDelete = React.useCallback(
    (entry: ChartLayout) => {
      const nextLayouts = settings.layouts.filter(
        (item) => item.id !== entry.id,
      );
      const nextActive = activeSavedId === entry.id ? null : activeSavedId;
      setActiveSavedId(nextActive);
      if (selectedSavedId === entry.id) setSelectedSavedId("");
      setNotice({ text: `Diseño «${entry.name}» eliminado.`, warn: false });
      persist(nextLayouts, nextActive);
    },
    [settings.layouts, activeSavedId, selectedSavedId, persist],
  );

  React.useEffect(() => {
    if (open) return;
    pendingCrosshairRef.current = null;
    if (crosshairRafRef.current) {
      cancelAnimationFrame(crosshairRafRef.current);
      crosshairRafRef.current = 0;
    }
    paneHandlesRef.current.clear();
  }, [open]);

  React.useEffect(
    () => () => {
      if (crosshairRafRef.current) cancelAnimationFrame(crosshairRafRef.current);
    },
    [],
  );

  if (!open) return null;

  const savedLayouts = settings.layouts;
  const selectedSaved =
    savedLayouts.find((item) => item.id === selectedSavedId) ??
    savedLayouts[0] ??
    null;
  const visiblePanes = panes.slice(0, LAYOUT_MIN_PANES[layout]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Multi-gráfico"
      className="fixed inset-0 z-[80] flex h-full flex-col overflow-hidden bg-bg text-fg"
    >
      <header className="flex flex-none flex-col gap-1.5 border-b border-line bg-panel px-3 py-2 shadow-[var(--shadow-panel)]">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-[8px] border border-brand/40 bg-brand/10 text-brand">
              <Layers className="h-3.5 w-3.5" />
            </span>
            <div className="leading-tight">
              <h2 className="text-[12.5px] font-semibold tracking-wide text-fg">
                Multi-gráfico
              </h2>
              <p className="text-[10px] uppercase tracking-[0.14em] text-muted">
                {name ? `${name} · ` : ""}
                {symbol} · {visiblePanes.length}{" "}
                {visiblePanes.length === 1 ? "panel" : "paneles"}
              </p>
            </div>
          </div>

          <div className="mx-0.5 h-5 w-px bg-line max-sm:hidden" aria-hidden="true" />

          <div
            className="flex items-center gap-1"
            role="group"
            aria-label="Distribución de paneles"
          >
            {LAYOUT_OPTIONS.map((option) => {
              const Icon = option.icon;
              const active = option.id === layout;
              return (
                <button
                  key={option.id}
                  type="button"
                  title={option.label}
                  aria-label={option.label}
                  aria-pressed={active}
                  onClick={() => chooseLayout(option.id)}
                  className={cn(
                    "inline-flex h-7 w-7 items-center justify-center rounded-[8px] border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 max-lg:h-8 max-lg:w-8",
                    active
                      ? "border-brand/60 bg-brand/10 text-brand"
                      : "border-line bg-panel-2 text-muted hover:border-line-strong hover:text-fg",
                  )}
                >
                  <Icon className="h-3.5 w-3.5" />
                </button>
              );
            })}
          </div>

          <div className="mx-0.5 h-5 w-px bg-line max-sm:hidden" aria-hidden="true" />

          <div
            className="flex items-center gap-1"
            role="group"
            aria-label="Sincronización entre paneles"
          >
            <ToggleChip
              label="Símbolo"
              active={syncSymbol}
              onClick={toggleSyncSymbol}
            />
            <ToggleChip
              label="Intervalo"
              active={syncInterval}
              onClick={toggleSyncInterval}
            />
            <ToggleChip
              label="Crosshair"
              title="Sincroniza el cursor entre todos los paneles"
              active={syncCrosshair}
              onClick={toggleSyncCrosshair}
            />
            <ToggleChip label="Rango" active={syncTime} onClick={toggleSyncTime} />
            <button
              type="button"
              aria-pressed={multiTimeframe}
              onClick={toggleMultiTimeframe}
              title="Aplica 1d/1A, 1wk/1A, 60m/5D y 5m/1D a los paneles disponibles con el mismo símbolo"
              className={cn(
                "inline-flex h-7 items-center gap-1.5 rounded-[8px] border px-2.5 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 max-lg:h-8",
                multiTimeframe
                  ? "border-brand/60 bg-brand/10 text-brand"
                  : "border-line bg-panel-2 text-muted hover:border-line-strong hover:text-fg",
              )}
            >
              Multi-temporalidad
            </button>
          </div>

          <Button
            variant="ghost"
            size="sm"
            className="ml-auto h-7 max-lg:h-8"
            onClick={() => onOpenChange(false)}
          >
            <X className="h-3.5 w-3.5" />
            Cerrar
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted">
            Diseños
          </span>
          <select
            value={selectedSaved?.id ?? ""}
            aria-label="Diseños guardados"
            disabled={savedLayouts.length === 0}
            onChange={(event) => setSelectedSavedId(event.target.value)}
            className="h-7 w-[180px] rounded-[8px] border border-line bg-panel-2 px-2 font-mono text-[11px] text-fg outline-none transition-colors [color-scheme:dark] focus:border-brand/60 disabled:opacity-50 max-lg:h-8 max-lg:w-[150px]"
          >
            {savedLayouts.length === 0 ? (
              <option value="">Sin diseños guardados</option>
            ) : (
              savedLayouts.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                  {item.id === activeSavedId ? " (activo)" : ""}
                </option>
              ))
            )}
          </select>
          <Button
            variant="secondary"
            size="sm"
            className="h-7 gap-1 px-2.5 text-[11px] max-lg:h-8"
            disabled={!selectedSaved}
            onClick={() => {
              if (selectedSaved) handleApply(selectedSaved);
            }}
          >
            <Play className="h-3 w-3" />
            Aplicar
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="h-7 gap-1 px-2.5 text-[11px] text-muted hover:text-[var(--down)] max-lg:h-8"
            disabled={!selectedSaved}
            onClick={() => {
              if (selectedSaved) handleDelete(selectedSaved);
            }}
          >
            <Trash2 className="h-3 w-3" />
            Eliminar
          </Button>

          <span className="mx-0.5 h-4 w-px bg-line max-sm:hidden" aria-hidden="true" />

          <input
            value={draftName}
            maxLength={48}
            spellCheck={false}
            aria-label="Nombre del diseño"
            placeholder={`Nombre del diseño (${savedLayouts.length}/${MAX_LAYOUTS})`}
            onChange={(event) => setDraftName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                handleSave();
              } else if (event.key === "Escape") {
                event.stopPropagation();
                setDraftName("");
                event.currentTarget.blur();
              }
            }}
            className="h-7 w-[200px] rounded-[8px] border border-line bg-panel-2 px-2 text-[11px] text-fg outline-none transition-colors placeholder:text-muted focus:border-brand/60 max-lg:h-8 max-lg:w-[170px]"
          />
          <Button
            variant="primary"
            size="sm"
            className="h-7 gap-1 px-2.5 text-[11px] max-lg:h-8"
            onClick={handleSave}
          >
            <Save className="h-3 w-3" />
            Guardar diseño
          </Button>
          <span className="font-mono text-[10px] tabular-nums text-muted">
            {savedLayouts.length}/{MAX_LAYOUTS}
          </span>
          {notice ? (
            <span
              role="status"
              className={cn(
                "inline-flex min-w-0 items-center gap-1 truncate rounded-[7px] border px-2 py-1 text-[10.5px]",
                notice.warn
                  ? "border-line-strong bg-panel-2 text-[var(--down)]"
                  : "border-brand/40 bg-brand/10 text-brand",
              )}
            >
              {notice.warn ? null : <Check className="h-3 w-3 shrink-0" />}
              <span className="truncate">{notice.text}</span>
            </span>
          ) : null}
        </div>
      </header>

      <div
        className={cn(
          "grid min-h-0 flex-1 gap-1.5 overflow-hidden p-1.5 max-lg:flex max-lg:flex-col max-lg:gap-2 max-lg:overflow-y-auto",
          LAYOUT_GRID[layout],
        )}
      >
        {visiblePanes.map((pane, index) => (
          <div
            key={pane.id}
            className={cn(
              "h-full min-h-0 min-w-0",
              layout === "one_two" && index === 0 && "col-span-2",
              layout !== "single" &&
                "max-lg:h-[52vh] max-lg:min-h-[300px] max-lg:shrink-0",
            )}
          >
            <MultiPane
              pane={pane}
              index={index}
              settings={settings}
              appearanceKey={appearanceKey}
              quote={quotes[pane.symbol]}
              quotes={quotes}
              watchlist={watchlist}
              paneCount={visiblePanes.length}
              syncAll={syncSymbol}
              onToggleSyncAll={toggleSyncSymbol}
              onSymbolChange={setPaneSymbol}
              onIntervalChange={setPaneInterval}
              onRangeChange={setPaneRange}
              onOpenSymbol={onOpenSymbol}
              onCrosshairSync={handlePaneCrosshair}
              onChartHandle={registerPaneHandle}
            />
          </div>
        ))}
      </div>
    </div>
  );
}
