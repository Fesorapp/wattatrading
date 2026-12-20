import * as React from "react";
import { AlertTriangle, Loader2, RefreshCw } from "lucide-react";
import { AlertsPanel } from "@/components/AlertsPanel";
import { ChartViewer } from "@/components/ChartViewer";
import { CommandPalette } from "@/components/CommandPalette";
import { InstrumentHeader } from "@/components/InstrumentHeader";
import { KpiCards } from "@/components/KpiCards";
import { OrderPanel } from "@/components/OrderPanel";
import { OrdersList } from "@/components/OrdersList";
import { PositionsTable } from "@/components/PositionsTable";
import { PriceChart } from "@/components/PriceChart";
import { ShortcutsDialog } from "@/components/ShortcutsDialog";
import { SummaryCard } from "@/components/SummaryCard";
import { TickerMarquee } from "@/components/TickerMarquee";
import { TitleBar, type FeedStatus } from "@/components/TitleBar";
import { Toasts } from "@/components/Toasts";
import { WatchSidebar } from "@/components/WatchSidebar";
import { WattMark } from "@/components/WattMark";
import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";
import { api } from "@/lib/api";
import { MAX_ALERT_LOG, useAlerts } from "@/lib/alerts";
import { ResearchDock } from "@/components/ResearchDock";
import { LedgerPanel } from "@/components/LedgerPanel";
import { MultiChartWorkspace } from "@/components/MultiChartWorkspace";
import { BackupDialog } from "@/components/BackupDialog";
import { applyAppearanceToDocument } from "@/lib/appearance";
import { prepareBars } from "@/lib/chartTime";
import { intervalsForSymbol, prettySymbol } from "@/lib/catalog";
import {
  createBridgeHandler,
  useMcpBridge,
  type BridgeDialogRequest,
  type BridgeView,
} from "@/lib/bridge";
import {
  formatMoney,
  formatQuantity,
  formatQuotePrice,
  formatTime,
} from "@/lib/format";
import { type LiveTick } from "@/lib/live";
import {
  RANGES,
  TICKER_SYMBOLS,
  isTradable,
  rangeDef,
  rangeForInterval,
  sectionForSymbol,
} from "@/lib/market";
import {
  DEFAULT_ALERT_CHANNELS,
  appendHistory,
  cancelOrder,
  defaultState,
  normalizeState,
  placeOrder,
  portfolioMetrics,
  processLimitOrders,
  uid,
  type OrderInput,
} from "@/lib/trading";
import type {
  AlertLogEntry,
  AlertRule,
  AppInfo,
  AppStateData,
  ChartResponse,
  Drawing,
  IntervalKey,
  OrderSide,
  Quote,
  RangeKey,
  Settings,
  SparkSeries,
  ToastItem,
  ToastTone,
  WatchItem,
} from "@/lib/types";
import { cn } from "@/lib/utils";

const NO_ALERT_RULES: AlertRule[] = [];
const NO_DRAWINGS_BY_CHART: Record<string, Drawing[]> = {};
const NO_DRAWINGS: Drawing[] = [];

function ChartSkeleton({ label }: { label: string }) {
  return (
    <div className="relative flex h-full min-h-[280px] flex-col justify-between p-4">
      <div className="flex items-center gap-2 text-[11.5px] text-muted">
        <Loader2 className="h-3.5 w-3.5 animate-spin text-brand" />
        {label}
      </div>
      <div className="flex flex-1 items-end gap-1.5 px-1 pb-8 pt-6 opacity-70">
        {Array.from({ length: 28 }).map((_, index) => {
          const height = 22 + ((Math.sin(index * 1.7) + 1) / 2) * 52;
          return (
            <div
              key={index}
              className="skeleton flex-1 rounded-[3px]"
              style={{ height: `${height}%` }}
            />
          );
        })}
      </div>
      <div className="absolute bottom-4 left-4 right-4 flex justify-between">
        {Array.from({ length: 6 }).map((_, index) => (
          <div key={index} className="skeleton h-2.5 w-12" />
        ))}
      </div>
    </div>
  );
}

export default function App() {
  const [state, setState] = React.useState<AppStateData | null>(null);
  const [appInfo, setAppInfo] = React.useState<AppInfo | null>(null);
  const [booted, setBooted] = React.useState(false);

  const [quotes, setQuotes] = React.useState<Record<string, Quote>>({});
  const [quotesUpdatedAt, setQuotesUpdatedAt] = React.useState<number | null>(
    null,
  );
  const [quotesError, setQuotesError] = React.useState<string | null>(null);
  const [sparks, setSparks] = React.useState<Record<string, number[]>>({});

  const [symbol, setSymbol] = React.useState("AAPL");
  const [rangeKey, setRangeKey] = React.useState<RangeKey>("6M");
  const [intervalKey, setIntervalKey] = React.useState<IntervalKey>("1d");
  const [chart, setChart] = React.useState<ChartResponse | null>(null);
  // Intervalo con el que se cargó `chart`, para no redibujarlo con otro distinto mientras llega el nuevo.
  const [chartInterval, setChartInterval] = React.useState<IntervalKey>("1d");
  const [chartLoading, setChartLoading] = React.useState(true);
  const [chartError, setChartError] = React.useState<string | null>(null);
  const [chartNonce, setChartNonce] = React.useState(0);

  const [paletteOpen, setPaletteOpen] = React.useState(false);
  const [viewerOpen, setViewerOpen] = React.useState(false);
  const [shortcutsOpen, setShortcutsOpen] = React.useState(false);
  const [researchOpen, setResearchOpen] = React.useState(false);
  const [multiOpen, setMultiOpen] = React.useState(false);
  const [backupOpen, setBackupOpen] = React.useState(false);
  const [rightTab, setRightTab] = React.useState<"orders" | "alerts" | "ledger">("orders");
  const [toasts, setToasts] = React.useState<ToastItem[]>([]);
  const [savedAt, setSavedAt] = React.useState<number | null>(null);
  const [sideRequest, setSideRequest] = React.useState<{
    side: OrderSide;
    tick: number;
  } | null>(null);
  const [dialogRequest, setDialogRequest] =
    React.useState<BridgeDialogRequest | null>(null);

  const stateRef = React.useRef<AppStateData | null>(null);
  const quotesRef = React.useRef<Record<string, Quote>>({});
  const appInfoRef = React.useRef<AppInfo | null>(null);
  const liveRef = React.useRef(false);
  const viewRef = React.useRef<BridgeView>({
    symbol: "AAPL",
    range: "6M",
    interval: "1d",
    viewerOpen: false,
  });
  const dialogTickRef = React.useRef(0);

  React.useEffect(() => {
    stateRef.current = state;
  }, [state]);

  React.useEffect(() => {
    quotesRef.current = quotes;
  }, [quotes]);

  const pushToast = React.useCallback(
    (tone: ToastTone, title: string, description?: string) => {
      const id = uid("toast");
      setToasts((prev) => [...prev.slice(-3), { id, tone, title, description }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((toast) => toast.id !== id));
      }, 4600);
    },
    [],
  );

  const dismissToast = React.useCallback((id: string) => {
    setToasts((prev) => prev.filter((toast) => toast.id !== id));
  }, []);

  // Arranque: carga la cartera guardada (Rust en escritorio, localStorage en navegador).
  React.useEffect(() => {
    let cancelled = false;
    (async () => {
      let loaded: AppStateData | null = null;
      let loadProblem: string | null = null;
      try {
        loaded = await api.loadState();
      } catch (error) {
        loadProblem = error instanceof Error ? error.message : String(error);
      }
      let info: AppInfo | null = null;
      try {
        info = await api.appInfo();
      } catch {
        // La información de la app es opcional.
      }
      if (cancelled) return;
      if (info) {
        setAppInfo(info);
        if (info.backend !== "demo") {
          document.documentElement.classList.add("tauri");
        }
      }
      const next = loaded ? normalizeState(loaded) : defaultState();
      stateRef.current = next;
      setState(next);

      const settings = next.settings;
      const validRanges = RANGES.map((r) => r.key as string);
      const restoredRange: RangeKey = validRanges.includes(settings.lastRange)
        ? settings.lastRange
        : "6M";
      const def = rangeDef(restoredRange);
      const restoredInterval: IntervalKey = def.intervals.includes(
        settings.lastInterval,
      )
        ? settings.lastInterval
        : def.defaultInterval;
      const startSymbol = settings.lastSymbol || "AAPL";
      const savedPref = settings.chartPrefs[startSymbol];
      setSymbol(startSymbol);
      setRangeKey(savedPref?.range ?? restoredRange);
      setIntervalKey(savedPref?.interval ?? restoredInterval);
      setBooted(true);
      if (loadProblem) {
        pushToast(
          "warning",
          "No se pudo leer la cartera guardada",
          "Se ha abierto una cartera nueva. Detalle: " + loadProblem,
        );
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [pushToast]);

  // Guardado con retardo (650 ms) tras cada cambio de la cartera.
  React.useEffect(() => {
    if (!state) return;
    const timer = window.setTimeout(async () => {
      try {
        const info = await api.saveState(state);
        setSavedAt(info.savedAt);
      } catch (error) {
        console.warn("No se pudo guardar el estado:", error);
      }
    }, 650);
    return () => window.clearTimeout(timer);
  }, [state]);

  // Recuerda el último activo, rango e intervalo usados y la preferencia de cada activo.
  React.useEffect(() => {
    if (!booted) return;
    setState((prev) => {
      if (!prev) return prev;
      const current = prev.settings;
      const existing = current.chartPrefs[symbol];
      if (
        current.lastSymbol === symbol &&
        current.lastRange === rangeKey &&
        current.lastInterval === intervalKey &&
        existing?.range === rangeKey &&
        existing?.interval === intervalKey
      ) {
        return prev;
      }
      return {
        ...prev,
        settings: {
          ...current,
          lastSymbol: symbol,
          lastRange: rangeKey,
          lastInterval: intervalKey,
          chartPrefs: {
            ...current.chartPrefs,
            [symbol]: { range: rangeKey, interval: intervalKey },
          },
        },
      };
    });
  }, [booted, symbol, rangeKey, intervalKey]);

  // Si el activo no soporta el intervalo actual (p. ej. 2m en cripto), pasa al más cercano válido.
  React.useEffect(() => {
    if (!booted) return;
    const allowed = intervalsForSymbol(symbol);
    if (allowed.includes(intervalKey)) return;
    const fallback = allowed.includes("15m") ? "15m" : allowed[0];
    setIntervalKey(fallback);
    setRangeKey((prev) => rangeForInterval(fallback, prev));
  }, [booted, symbol, intervalKey]);

  // Velas del activo seleccionado.
  const previousSymbolRef = React.useRef<string | null>(null);
  const extendedHours = state?.settings.chartDisplay.extendedHours ?? false;
  React.useEffect(() => {
    if (!booted) return;
    if (!intervalsForSymbol(symbol).includes(intervalKey)) return;
    const changed =
      previousSymbolRef.current !== null && previousSymbolRef.current !== symbol;
    previousSymbolRef.current = symbol;
    if (changed) {
      setChart(null);
    }
    let cancelled = false;
    const requestInterval = intervalKey;
    setChartLoading(true);
    setChartError(null);
    api
      .fetchChart(symbol, rangeDef(rangeKey).range, intervalKey, extendedHours)
      .then((response) => {
        if (cancelled) return;
        setChart(response);
        setChartInterval(requestInterval);
        setChartLoading(false);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setChartError(error instanceof Error ? error.message : String(error));
        setChartLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [booted, symbol, rangeKey, intervalKey, chartNonce, extendedHours]);

  // Símbolos que necesitan cotización: cinta, lista, posiciones, órdenes abiertas y el activo en pantalla.
  const symbolsKey = React.useMemo(() => {
    const set = new Set<string>([...TICKER_SYMBOLS, symbol]);
    if (state) {
      for (const item of state.watchlist) set.add(item.symbol);
      for (const position of state.positions) set.add(position.symbol);
      for (const order of state.orders) {
        if (order.status === "open") set.add(order.symbol);
      }
    }
    return Array.from(set).sort().join(",");
  }, [state, symbol]);

  // Cotizaciones: cada 5 s con mercado activo y cada 12 s en calma + órdenes límite + historial.
  React.useEffect(() => {
    if (!booted) return;
    const symbols = symbolsKey.split(",").filter(Boolean);
    if (symbols.length === 0) return;
    let cancelled = false;
    let timer: number | undefined;

    function schedule(active: boolean) {
      if (cancelled) return;
      timer = window.setTimeout(() => {
        void load();
      }, active ? 5_000 : 12_000);
    }

    async function load() {
      try {
        // La API admite hasta 50 símbolos por consulta: se pide por lotes si la lista crece.
        const list: Quote[] = [];
        for (let i = 0; i < symbols.length; i += 50) {
          list.push(...(await api.fetchQuotes(symbols.slice(i, i + 50))));
        }
        if (cancelled) return;
        const nextQuotes: Record<string, Quote> = { ...quotesRef.current };
        for (const quote of list) nextQuotes[quote.symbol] = quote;
        quotesRef.current = nextQuotes;
        setQuotes(nextQuotes);
        setQuotesUpdatedAt(Date.now());
        setQuotesError(null);

        const currentState = stateRef.current;
        if (currentState) {
          const executed = processLimitOrders(currentState, nextQuotes);
          let nextState = executed.state;
          const metrics = portfolioMetrics(nextState, nextQuotes);
          nextState = appendHistory(nextState, metrics.equity, metrics.dayPnl);
          if (nextState !== currentState) {
            stateRef.current = nextState;
            setState(nextState);
          }
          for (const fill of executed.fills) {
            pushToast(
              "success",
              `Orden límite ejecutada · ${fill.side === "buy" ? "Compra" : "Venta"} ${formatQuantity(fill.quantity)} ${fill.symbol}`,
              `Ejecutada a ${formatQuotePrice(fill.symbol, fill.price)} · Importe ${formatMoney(fill.total)}`,
            );
          }
        }
        const active =
          list.some(
            (quote) =>
              quote.quoteType !== "CRYPTOCURRENCY" &&
              (quote.marketState === "REGULAR" ||
                quote.marketState === "PRE" ||
                quote.marketState === "PREPRE" ||
                quote.marketState === "POST" ||
                quote.marketState === "POSTPOST"),
          ) ||
          list.some(
            (quote) =>
              quote.symbol === symbol &&
              quote.quoteType === "CRYPTOCURRENCY",
          );
        schedule(active);
      } catch (error) {
        if (!cancelled) {
          setQuotesError(error instanceof Error ? error.message : String(error));
          schedule(false);
        }
      }
    }

    void load();
    return () => {
      cancelled = true;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [booted, symbolsKey, pushToast, symbol]);

  // Sparklines de la lista de seguimiento (cada 2 minutos).
  const watchlistKey = (state?.watchlist ?? [])
    .map((item) => item.symbol)
    .join(",");
  React.useEffect(() => {
    if (!booted) return;
    const symbols = watchlistKey.split(",").filter(Boolean);
    if (symbols.length === 0) return;
    let cancelled = false;
    const load = async () => {
      try {
        const list: SparkSeries[] = [];
        for (let i = 0; i < symbols.length; i += 100) {
          list.push(...(await api.fetchSparks(symbols.slice(i, i + 100), "1d", "15m")));
        }
        if (cancelled) return;
        setSparks((prev) => {
          // Conserva solo los símbolos que siguen en la lista para no retener
          // sparklines de activos ya eliminados.
          const next: Record<string, number[]> = {};
          for (const sym of symbols) {
            const series = list.find((item) => item.symbol === sym);
            if (series && series.closes.length > 1) next[sym] = series.closes;
            else if (prev[sym]) next[sym] = prev[sym];
          }
          return next;
        });
      } catch {
        // Los sparklines son un extra: si fallan, la lista sigue funcionando.
      }
    };
    void load();
    const timer = window.setInterval(() => {
      void load();
    }, 120_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [booted, watchlistKey]);

  // Atajo de teclado: Ctrl/Cmd + K abre la paleta de comandos.
  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        (event.metaKey || event.ctrlKey) &&
        event.key.toLowerCase() === "k"
      ) {
        event.preventDefault();
        setPaletteOpen((open) => !open);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const metrics = React.useMemo(
    () => (state ? portfolioMetrics(state, quotes) : null),
    [state, quotes],
  );

  // Sesión en vivo: mercado regular o cripto (24 h); con el mercado cerrado el gráfico no se mueve.
  const liveSession = React.useMemo(() => {
    const quote = quotes[symbol];
    if (!quote || quotesUpdatedAt == null) return false;
    const crypto =
      quote.quoteType === "CRYPTOCURRENCY" || symbol.endsWith("-USD");
    if (!crypto && quote.marketState !== "REGULAR") return false;
    return Number.isFinite(quote.price) && quote.price > 0;
  }, [quotes, quotesUpdatedAt, symbol]);

  // Tick en vivo para el gráfico (las velas semanales/mensuales solo se resincronizan con el backend).
  const chartLive = React.useMemo<LiveTick | null>(() => {
    const quote = quotes[symbol];
    if (!liveSession || !quote || quotesUpdatedAt == null) return null;
    if (chartInterval === "1wk" || chartInterval === "1mo") return null;
    return {
      price: quote.price,
      at: Math.floor(quotesUpdatedAt / 1000),
      volume: quote.volume,
    };
  }, [liveSession, quotes, quotesUpdatedAt, symbol, chartInterval]);
  const chartViewKey = `${symbol}|${rangeKey}|${chartInterval}`;

  // Resincroniza el gráfico con el backend cada 20 s mientras hay mercado en vivo.
  React.useEffect(() => {
    if (!booted || !liveSession) return;
    let cancelled = false;
    const refresh = async () => {
      try {
        const response = await api.fetchChart(
          symbol,
          rangeDef(rangeKey).range,
          chartInterval,
          stateRef.current?.settings.chartDisplay.extendedHours ?? false,
        );
        if (cancelled) return;
        setChart(response);
        setChartInterval(chartInterval);
        setChartError(null);
      } catch {
        // Refresco silencioso: si falla, el siguiente tick o intento lo corrige.
      }
    };
    const timer = window.setInterval(() => {
      void refresh();
    }, 20_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [booted, liveSession, symbol, rangeKey, chartInterval]);

  const selectSymbol = React.useCallback((next: string) => {
    const sym = next.toUpperCase();
    const pref = stateRef.current?.settings.chartPrefs[sym];
    if (pref && intervalsForSymbol(sym).includes(pref.interval)) {
      setRangeKey(pref.range);
      setIntervalKey(pref.interval);
    }
    setSymbol(sym);
  }, []);

  const updateSettings = React.useCallback(
    (updater: (settings: Settings) => Partial<Settings>) => {
      setState((prev) => {
        if (!prev) return prev;
        const patch = updater(prev.settings);
        if (Object.keys(patch).length === 0) return prev;
        const next = { ...prev, settings: { ...prev.settings, ...patch } };
        stateRef.current = next;
        return next;
      });
    },
    [],
  );

  const changeRange = React.useCallback((key: RangeKey) => {
    setRangeKey(key);
    const def = rangeDef(key);
    setIntervalKey((prev) =>
      def.intervals.includes(prev) ? prev : def.defaultInterval,
    );
  }, []);

  const changeInterval = React.useCallback((next: IntervalKey) => {
    setIntervalKey(next);
    setRangeKey((prev) => rangeForInterval(next, prev));
  }, []);

  const refreshChart = React.useCallback(() => {
    setChartNonce((nonce) => nonce + 1);
  }, []);

  // Apariencia: tema, esquema de colores, densidad, radio y brillo se aplican al documento.
  const appearance = state?.settings.appearance;
  React.useEffect(() => {
    if (appearance) applyAppearanceToDocument(appearance);
  }, [appearance]);
  const appearanceKey = appearance
    ? `${appearance.theme}|${appearance.colorScheme}|${appearance.glow}|${appearance.density}|${appearance.radius}`
    : undefined;

  // Alertas: motor compartido con el visor; los avisos externos salen por el backend.
  const alertRules = state?.settings.alerts ?? NO_ALERT_RULES;
  const alertChannels = state?.settings.alertChannels ?? DEFAULT_ALERT_CHANNELS;
  const drawingsByChart = state?.settings.chartDrawings ?? NO_DRAWINGS_BY_CHART;
  const alertDailyBars = React.useMemo(
    () => (chart && chartInterval === "1d" ? prepareBars(chart.candles, false) : undefined),
    [chart, chartInterval],
  );
  const handleAlertRulesChange = React.useCallback(
    (rules: AlertRule[]) => {
      updateSettings(() => ({ alerts: rules }));
    },
    [updateSettings],
  );
  const handleAlertLogAppend = React.useCallback(
    (entry: AlertLogEntry) => {
      updateSettings((current) => ({
        alertLog: [entry, ...current.alertLog].slice(0, MAX_ALERT_LOG),
      }));
    },
    [updateSettings],
  );
  useAlerts({
    rules: alertRules,
    channels: alertChannels,
    quotes,
    currentSymbol: symbol,
    currentInterval: chartInterval,
    currentBars: alertDailyBars,
    drawingsByChart,
    pushToast,
    onRulesChange: handleAlertRulesChange,
    onLogAppend: handleAlertLogAppend,
  });

  // Atajos: ? abre la ayuda de atajos; , y . recorren la lista de seguimiento.
  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (event.key === "?") {
        event.preventDefault();
        setShortcutsOpen((open) => !open);
        return;
      }
      if (event.key === "," || event.key === ".") {
        const list = stateRef.current?.watchlist ?? [];
        if (list.length < 2) return;
        const index = list.findIndex((item) => item.symbol === symbol);
        const step = event.key === "." ? 1 : -1;
        const baseIndex = index < 0 ? (step > 0 ? -1 : 0) : index;
        const nextIndex = ((baseIndex + step) % list.length + list.length) % list.length;
        const next = list[nextIndex];
        if (next) {
          event.preventDefault();
          selectSymbol(next.symbol);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectSymbol, symbol]);

  const updateWatchItem = React.useCallback(
    (target: string, patch: Partial<WatchItem>) => {
      setState((prev) => {
        if (!prev) return prev;
        let changed = false;
        const watchlist = prev.watchlist.map((item) => {
          if (item.symbol !== target) return item;
          changed = true;
          return { ...item, ...patch };
        });
        if (!changed) return prev;
        const next = { ...prev, watchlist };
        stateRef.current = next;
        return next;
      });
    },
    [],
  );

  const replaceWatchlist = React.useCallback((items: WatchItem[]) => {
    setState((prev) => {
      if (!prev) return prev;
      const next = { ...prev, watchlist: items };
      stateRef.current = next;
      return next;
    });
  }, []);

  const saveCurrentWatchList = React.useCallback(
    (name: string) => {
      const current = stateRef.current;
      if (!current) return;
      const clean = name.trim() || `Lista ${current.settings.watchLists.length + 1}`;
      const id = uid("list");
      const count = current.watchlist.length;
      const items = current.watchlist.map((item) => ({ ...item }));
      updateSettings((settings) => ({
        watchLists: [...settings.watchLists, { id, name: clean, items }],
        activeWatchListId: id,
      }));
      pushToast("success", `Lista «${clean}» guardada`, `${count} activos`);
    },
    [pushToast, updateSettings],
  );

  const switchWatchList = React.useCallback(
    (id: string | null) => {
      const current = stateRef.current;
      if (!current) return;
      if (id === current.settings.activeWatchListId) return;
      const backupId = "__main__";
      const previousId = current.settings.activeWatchListId;
      const target =
        id == null
          ? current.settings.watchLists.find((list) => list.id === backupId)
          : current.settings.watchLists.find((list) => list.id === id);
      if (id != null && !target) return;
      const currentItems = current.watchlist.map((item) => ({ ...item }));
      const nextItems =
        id == null
          ? (target?.items ?? current.watchlist).map((item) => ({ ...item }))
          : (target?.items ?? []).map((item) => ({ ...item }));
      updateSettings((settings) => {
        let lists = settings.watchLists.map((list) =>
          previousId != null && list.id === previousId ? { ...list, items: currentItems } : list,
        );
        if (previousId == null) {
          lists = lists.some((list) => list.id === backupId)
            ? lists.map((list) =>
                list.id === backupId ? { ...list, items: currentItems } : list,
              )
            : [...lists, { id: backupId, name: "Lista principal", items: currentItems }];
        }
        return { watchLists: lists, activeWatchListId: id, watchlist: nextItems };
      });
      if (id != null && target) {
        pushToast("info", `Lista «${target.name}» cargada`, `${target.items.length} activos`);
      } else {
        pushToast("info", "Lista principal cargada", `${nextItems.length} activos`);
      }
    },
    [pushToast, updateSettings],
  );

  const deleteWatchList = React.useCallback(
    (id: string) => {
      const current = stateRef.current;
      if (!current) return;
      const target = current.settings.watchLists.find((list) => list.id === id);
      if (!target) return;
      const backup = current.settings.watchLists.find((list) => list.id === "__main__");
      const backupItems = (backup?.items ?? current.watchlist).map((item) => ({ ...item }));
      updateSettings((settings) => {
        const removingActive = settings.activeWatchListId === id;
        return {
          watchLists: settings.watchLists.filter((list) => list.id !== id),
          activeWatchListId: removingActive ? null : settings.activeWatchListId,
          ...(removingActive ? { watchlist: backupItems } : {}),
        };
      });
      pushToast("info", `Lista «${target.name}» eliminada`);
    },
    [pushToast, updateSettings],
  );

  const addToWatchlist = React.useCallback(
    (item: { symbol: string; name: string }) => {
      const current = stateRef.current;
      if (!current) return;
      const sym = item.symbol.toUpperCase();
      const display = prettySymbol(sym);
      if (current.watchlist.some((entry) => entry.symbol === sym)) {
        pushToast("info", `${display} ya está en tu lista`);
        selectSymbol(sym);
        return;
      }
      const entry = {
        symbol: sym,
        name: item.name || sym,
        section: sectionForSymbol(sym),
      };
      const next = { ...current, watchlist: [...current.watchlist, entry] };
      stateRef.current = next;
      setState(next);
      selectSymbol(sym);
      pushToast(
        "success",
        `${display} añadido a ${entry.section}`,
        item.name || undefined,
      );
    },
    [pushToast, selectSymbol],
  );

  const removeFromWatchlist = React.useCallback(
    (target: string) => {
      const current = stateRef.current;
      if (!current) return;
      if (!current.watchlist.some((entry) => entry.symbol === target)) return;
      const next = {
        ...current,
        watchlist: current.watchlist.filter((entry) => entry.symbol !== target),
      };
      stateRef.current = next;
      setState(next);
      pushToast(
        "info",
        `${prettySymbol(target)} quitado de la lista`,
        "Puedes volver a añadirlo desde el buscador o con Ctrl K.",
      );
    },
    [pushToast],
  );

  const handlePlaceOrder = React.useCallback(
    (input: OrderInput): { ok: true } | { ok: false; error: string } => {
      const current = stateRef.current;
      if (!current) {
        return { ok: false, error: "La cartera aún se está cargando." };
      }
      try {
        const quote = quotesRef.current[input.symbol];
        const result = placeOrder(current, input, quote);
        stateRef.current = result.state;
        setState(result.state);
        if (result.fill) {
          const fill = result.fill;
          pushToast(
            "success",
            `${input.side === "buy" ? "Compra" : "Venta"} ejecutada · ${formatQuantity(fill.quantity)} ${prettySymbol(fill.symbol)}`,
            `A ${formatQuotePrice(fill.symbol, fill.price)} · Importe ${formatMoney(fill.total)}`,
          );
        } else {
          pushToast(
            "info",
            "Orden límite colocada",
            `${input.side === "buy" ? "Compra" : "Venta"} de ${formatQuantity(result.order.quantity)} ${prettySymbol(result.order.symbol)} a ${formatQuotePrice(result.order.symbol, result.order.limitPrice)} o mejor precio.`,
          );
        }
        return { ok: true };
      } catch (error) {
        return {
          ok: false,
          error:
            error instanceof Error
              ? error.message
              : "No se pudo enviar la orden.",
        };
      }
    },
    [pushToast],
  );

  const handleCancelOrder = React.useCallback(
    (orderId: string) => {
      const current = stateRef.current;
      if (!current) return;
      const next = cancelOrder(current, orderId);
      stateRef.current = next;
      setState(next);
      pushToast("info", "Orden cancelada");
    },
    [pushToast],
  );

  // Puente MCP: los agentes de IA leen y manejan la app a través de estos refs,
  // siempre con los mismos setters y el mismo estado que usa la interfaz.
  React.useEffect(() => {
    viewRef.current = {
      symbol,
      range: rangeKey,
      interval: intervalKey,
      viewerOpen,
    };
  }, [symbol, rangeKey, intervalKey, viewerOpen]);

  React.useEffect(() => {
    appInfoRef.current = appInfo;
  }, [appInfo]);

  React.useEffect(() => {
    liveRef.current = liveSession;
  }, [liveSession]);

  const applyBridgeState = React.useCallback((next: AppStateData) => {
    stateRef.current = next;
    setState(next);
  }, []);

  const applyBridgeView = React.useCallback(
    (next: { symbol: string; range: RangeKey; interval: IntervalKey }) => {
      viewRef.current = { ...viewRef.current, ...next };
      setSymbol(next.symbol);
      setRangeKey(next.range);
      setIntervalKey(next.interval);
    },
    [],
  );

  const openBridgeDialog = React.useCallback(
    (tab: "indicators" | "scripts", scriptId?: string | null) => {
      dialogTickRef.current += 1;
      setDialogRequest({
        id: dialogTickRef.current,
        tab,
        scriptId: scriptId ?? null,
      });
    },
    [],
  );

  const bridgeHandler = React.useMemo(
    () =>
      createBridgeHandler({
        getState: () => stateRef.current,
        applyState: applyBridgeState,
        getQuotes: () => quotesRef.current,
        getView: () => viewRef.current,
        applyView: applyBridgeView,
        setViewerOpen,
        openDialog: openBridgeDialog,
        pushToast,
        getAppInfo: () => appInfoRef.current,
        isLive: () => liveRef.current,
      }),
    [applyBridgeState, applyBridgeView, openBridgeDialog, pushToast],
  );
  useMcpBridge(bridgeHandler);

  const requestTrade = React.useCallback(
    (target: string, side: OrderSide) => {
      const targetQuote = quotesRef.current[target];
      if (!isTradable(target, targetQuote)) {
        pushToast(
          "warning",
          "Solo seguimiento",
          `${target} es un índice y no se puede comprar ni vender.`,
        );
        return;
      }
      selectSymbol(target);
      setSideRequest({ side, tick: Date.now() });
    },
    [pushToast, selectSymbol],
  );

  if (!state || !metrics || !booted) {
    return (
      <TooltipProvider delayDuration={200}>
        <div className="relative h-full w-full overflow-hidden">
          <div className="app-backdrop absolute inset-0" />
          <div className="relative flex h-full w-full flex-col items-center justify-center gap-4">
            <WattMark className="h-14 w-14 rounded-[16px] shadow-[0_0_60px_-8px_rgba(34,211,238,0.7)]" />
            <span className="brand-wordmark text-[21px] leading-none">WATATRADING</span>
            <div className="flex items-center gap-2 text-[12px] text-muted">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-brand" />
              Preparando tu terminal…
            </div>
          </div>
        </div>
      </TooltipProvider>
    );
  }

  const meta =
    chart && chart.symbol.toUpperCase() === symbol.toUpperCase() ? chart : null;
  const watchItem = state.watchlist.find((item) => item.symbol === symbol);
  const selectedQuote = quotes[symbol];
  const selectedName =
    selectedQuote?.name ?? meta?.name ?? watchItem?.name ?? symbol;
  const tradable = isTradable(symbol, selectedQuote ?? meta);
  const inWatchlist = watchItem != null;
  const ready = quotesUpdatedAt != null;
  const unrealizedPnl = metrics.positions.reduce(
    (sum, position) => sum + (position.pnl ?? 0),
    0,
  );

  let feed: FeedStatus;
  if (appInfo?.backend === "demo") {
    feed = {
      label: "Demo",
      tone: "warn",
      detail:
        "Datos simulados: la interfaz corre en el navegador, sin el backend de escritorio.",
    };
  } else if (quotesError && !ready) {
    feed = { label: "Sin conexión", tone: "down", detail: quotesError };
  } else if (quotesError) {
    feed = { label: "Reconectando", tone: "warn", detail: quotesError };
  } else if (!ready) {
    feed = {
      label: "Conectando",
      tone: "muted",
      detail: "Solicitando cotizaciones…",
    };
  } else {
    const detail = `Cotizaciones actualizadas a las ${formatTime(quotesUpdatedAt)}${
      selectedQuote?.fallback
        ? " · Yahoo Finance no respondió; datos aproximados"
        : ""
    }`;
    const marketState = selectedQuote?.marketState;
    if (selectedQuote?.fallback) {
      feed = { label: "Demorado", tone: "warn", detail };
    } else if (marketState === "PRE" || marketState === "PREPRE") {
      feed = { label: "Preapertura", tone: "warn", detail };
    } else if (marketState === "POST" || marketState === "POSTPOST") {
      feed = { label: "Postcierre", tone: "warn", detail };
    } else if (marketState === "CLOSED" || marketState === "CLOSE") {
      feed = { label: "Cerrado", tone: "muted", detail };
    } else {
      feed = { label: "En vivo", tone: "up", detail };
    }
  }

  return (
    <TooltipProvider delayDuration={180}>
      <div className="relative h-full w-full overflow-hidden">
        <div className="app-backdrop absolute inset-0" aria-hidden="true" />
        <div className="relative flex h-full flex-col">
          <TitleBar
            feed={feed}
            savedAt={savedAt}
            onOpenPalette={() => setPaletteOpen(true)}
            desktop={appInfo != null && appInfo.backend !== "demo"}
            appearance={state.settings.appearance}
            onAppearanceChange={(next) =>
              updateSettings(() => ({ appearance: next }))
            }
            onOpenShortcuts={() => setShortcutsOpen(true)}
            onOpenResearch={() => setResearchOpen(true)}
            onOpenMultiChart={() => setMultiOpen(true)}
            onOpenBackup={() => setBackupOpen(true)}
            alertCount={state.settings.alerts.filter((rule) => rule.enabled).length}
            onOpenAlerts={() => {
              setViewerOpen(false);
              setRightTab("alerts");
            }}
          />
          {viewerOpen ? (
            <ChartViewer
              symbol={symbol}
              name={selectedName}
              quote={selectedQuote}
              data={meta}
              interval={chartInterval}
              selectedInterval={intervalKey}
              rangeKey={rangeKey}
              loading={chartLoading}
              error={chartError}
              live={chartLive}
              settings={state.settings}
              onUpdateSettings={updateSettings}
              onRange={changeRange}
              onInterval={changeInterval}
              onRefresh={refreshChart}
              onClose={() => setViewerOpen(false)}
              dialogRequest={dialogRequest}
              onOpenResearch={() => setResearchOpen(true)}
            />
          ) : (
            <>
          <TickerMarquee
            quotes={quotes}
            ready={ready}
            onSelect={selectSymbol}
            symbols={state.settings.stripSymbols}
          />

          <main className="flex min-h-0 flex-1 gap-3 px-3 pb-3 pt-2.5">
            <WatchSidebar
              watchlist={state.watchlist}
              quotes={quotes}
              sparks={sparks}
              selectedSymbol={symbol}
              ready={ready}
              onSelect={selectSymbol}
              onRemove={removeFromWatchlist}
              onAdd={addToWatchlist}
              onOpenPalette={() => setPaletteOpen(true)}
              view={state.settings.watchlistView}
              onViewChange={(watchlistView) =>
                updateSettings(() => ({ watchlistView }))
              }
              heatmapPeriod={state.settings.heatmapPeriod}
              onHeatmapPeriodChange={(heatmapPeriod) =>
                updateSettings(() => ({ heatmapPeriod }))
              }
              heatmapWeight={state.settings.heatmapWeight}
              onHeatmapWeightChange={(heatmapWeight) =>
                updateSettings(() => ({ heatmapWeight }))
              }
              flags={Object.fromEntries(
                state.watchlist
                  .filter((item) => item.flag != null)
                  .map((item) => [item.symbol, item.flag]),
              )}
              onToggleFlag={(target) => {
                const item = state.watchlist.find((entry) => entry.symbol === target);
                if (!item) return;
                const order = [undefined, "red", "amber", "green", "blue"] as const;
                const currentIndex = order.indexOf(item.flag as (typeof order)[number]);
                const nextFlag = order[(currentIndex + 1) % order.length];
                updateWatchItem(target, { flag: nextFlag });
              }}
              onUpdateItem={updateWatchItem}
              onReplaceWatchlist={replaceWatchlist}
              savedScreens={state.settings.savedScreens}
              onSavedScreensChange={(savedScreens) =>
                updateSettings(() => ({ savedScreens }))
              }
              lists={state.settings.watchLists.filter((list) => list.id !== "__main__")}
              activeListId={state.settings.activeWatchListId}
              onSaveList={saveCurrentWatchList}
              onSwitchList={switchWatchList}
              onDeleteList={deleteWatchList}
              pushToast={pushToast}
            />

            <section className="flex min-w-0 flex-1 flex-col gap-3 overflow-y-auto pr-0.5">
              <InstrumentHeader
                symbol={symbol}
                fallbackName={selectedName}
                quote={selectedQuote}
                meta={meta}
                rangeKey={rangeKey}
                intervalKey={intervalKey}
                onRange={changeRange}
                onInterval={changeInterval}
                onRefresh={refreshChart}
                onExpand={() => setViewerOpen(true)}
                refreshing={chartLoading}
                inWatchlist={inWatchlist}
                onToggleWatchlist={() => {
                  if (inWatchlist) removeFromWatchlist(symbol);
                  else addToWatchlist({ symbol, name: selectedName });
                }}
                tradable={tradable}
                onTrade={(side) => requestTrade(symbol, side)}
              />

              <div className="panel relative min-h-[280px] flex-1 overflow-hidden">
                {chartError ? (
                  <div className="flex h-full min-h-[280px] flex-col items-center justify-center gap-2.5 px-6 text-center">
                    <span className="flex h-9 w-9 items-center justify-center rounded-full border border-down/25 bg-down/10">
                      <AlertTriangle className="h-4 w-4 text-down" />
                    </span>
                    <p className="text-[12.5px] font-medium text-fg">
                      No se pudo cargar el gráfico de {symbol}
                    </p>
                    <p className="max-w-[400px] break-words text-[11px] leading-relaxed text-muted">
                      {chartError}
                    </p>
                    <Button
                      variant="default"
                      size="sm"
                      onClick={refreshChart}
                      className="mt-1"
                    >
                      <RefreshCw className="h-3 w-3" />
                      Reintentar
                    </Button>
                  </div>
                ) : chart ? (
                  <PriceChart
                    data={chart}
                    interval={chartInterval}
                    loading={chartLoading}
                    live={chartLive}
                    viewKey={chartViewKey}
                    display={state.settings.chartDisplay}
                    appearanceKey={appearanceKey}
                    onExpandRequest={() => setViewerOpen(true)}
                  />
                ) : (
                  <ChartSkeleton
                    label={`Cargando ${symbol} · ${rangeKey}…`}
                  />
                )}
              </div>

              <KpiCards
                metrics={metrics}
                ready={ready}
                startingCash={state.startingCash}
                equityHistory={state.equityHistory}
                dayHistory={state.dayHistory}
                selectedSymbol={symbol}
                selectedQuote={selectedQuote}
                selectedSpark={sparks[symbol]}
              />

              <PositionsTable
                positions={metrics.positions}
                totalValue={metrics.positionsValue}
                totalPnl={unrealizedPnl}
                selectedSymbol={symbol}
                ready={ready}
                onSelect={selectSymbol}
                onTrade={requestTrade}
              />
            </section>

            <aside
              className={cn(
                "flex shrink-0 flex-col gap-3 pb-0.5 pr-0.5",
                rightTab === "ledger" ? "overflow-hidden" : "overflow-y-auto",
                rightTab === "ledger"
                  ? "w-[410px]"
                  : rightTab === "alerts"
                    ? "w-[372px]"
                    : "w-[318px]",
              )}
            >
              <div
                className="flex items-center gap-1 rounded-[10px] border border-line bg-panel-2 p-0.5"
                role="tablist"
                aria-label="Panel derecho"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={rightTab === "orders"}
                  onClick={() => setRightTab("orders")}
                  className={cn(
                    "flex-1 rounded-[8px] px-2 py-1.5 text-[11.5px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20",
                    rightTab === "orders"
                      ? "bg-white/[0.09] text-fg shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]"
                      : "text-muted hover:text-fg",
                  )}
                >
                  Órdenes
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={rightTab === "alerts"}
                  onClick={() => setRightTab("alerts")}
                  className={cn(
                    "flex-1 rounded-[8px] px-2 py-1.5 text-[11.5px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20",
                    rightTab === "alerts"
                      ? "bg-white/[0.09] text-fg shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]"
                      : "text-muted hover:text-fg",
                  )}
                >
                  Alertas
                  {state.settings.alerts.length > 0 ? (
                    <span className="num ml-1.5 rounded-full bg-brand/15 px-1.5 text-[10px] leading-4 text-brand">
                      {state.settings.alerts.filter((rule) => rule.enabled).length}
                    </span>
                  ) : null}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={rightTab === "ledger"}
                  onClick={() => setRightTab("ledger")}
                  title="Cartera contable (separada de las órdenes de práctica)"
                  className={cn(
                    "flex-1 rounded-[8px] px-2 py-1.5 text-[11.5px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20",
                    rightTab === "ledger"
                      ? "bg-white/[0.09] text-fg shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]"
                      : "text-muted hover:text-fg",
                  )}
                >
                  Contable
                </button>
              </div>
              {rightTab === "orders" ? (
                <>
                  <OrderPanel
                    symbol={symbol}
                    name={selectedName}
                    quote={selectedQuote}
                    tradable={tradable}
                    cash={state.cash}
                    held={
                      state.positions.find((position) => position.symbol === symbol)
                        ?.quantity ?? 0
                    }
                    ready={ready}
                    sideRequest={sideRequest}
                    onSubmit={handlePlaceOrder}
                  />
                  <SummaryCard
                    equityHistory={state.equityHistory}
                    equity={metrics.equity}
                    startingCash={state.startingCash}
                    totalPnl={metrics.totalPnl}
                    totalPnlPercent={metrics.totalPnlPercent}
                    ready={ready}
                  />
                  <OrdersList
                    orders={state.orders}
                    onCancel={handleCancelOrder}
                  />
                </>
              ) : rightTab === "alerts" ? (
                <AlertsPanel
                  symbol={symbol}
                  name={selectedName}
                  price={selectedQuote?.price ?? meta?.regularMarketPrice ?? null}
                  alerts={state.settings.alerts}
                  log={state.settings.alertLog}
                  channels={state.settings.alertChannels}
                  drawings={
                    state.settings.chartDrawings[`${symbol}|${chartInterval}`] ?? NO_DRAWINGS
                  }
                  onChangeAlerts={(alerts) => updateSettings(() => ({ alerts }))}
                  onChangeChannels={(alertChannels) =>
                    updateSettings(() => ({ alertChannels }))
                  }
                  onClearLog={() => updateSettings(() => ({ alertLog: [] }))}
                  onSelectSymbol={selectSymbol}
                  onOpenInChart={(alert) => {
                    selectSymbol(alert.symbol);
                    setViewerOpen(true);
                  }}
                  pushToast={pushToast}
                />
              ) : (
                <LedgerPanel
                  className="min-h-0 flex-1"
                  accounts={state.settings.ledgerAccounts}
                  entries={state.settings.ledgerEntries}
                  ledgerSettings={state.settings.ledgerSettings}
                  quotes={quotes}
                  onChangeAccounts={(ledgerAccounts) =>
                    updateSettings(() => ({ ledgerAccounts }))
                  }
                  onChangeEntries={(ledgerEntries) =>
                    updateSettings(() => ({ ledgerEntries }))
                  }
                  onChangeSettings={(ledgerSettings) =>
                    updateSettings(() => ({ ledgerSettings }))
                  }
                  onSelectSymbol={selectSymbol}
                  pushToast={pushToast}
                />
              )}
            </aside>
          </main>
            </>
          )}
        </div>

        <CommandPalette
          open={paletteOpen}
          onOpenChange={setPaletteOpen}
          watchlist={state.watchlist}
          quotes={quotes}
          selectedSymbol={symbol}
          selectedName={selectedName}
          tradable={tradable}
          onSelectSymbol={selectSymbol}
          onAddSymbol={addToWatchlist}
          onRemoveSymbol={removeFromWatchlist}
          onSelectRange={changeRange}
          onRefresh={refreshChart}
          onTrade={(side) => requestTrade(symbol, side)}
        />

        <Toasts items={toasts} onDismiss={dismissToast} />
        <ShortcutsDialog open={shortcutsOpen} onOpenChange={setShortcutsOpen} />
        <MultiChartWorkspace
          open={multiOpen}
          onOpenChange={setMultiOpen}
          symbol={symbol}
          name={selectedName}
          intervalKey={chartInterval}
          rangeKey={rangeKey}
          settings={state.settings}
          onUpdateSettings={updateSettings}
          watchSymbols={state.watchlist.map((item) => item.symbol)}
          quotes={quotes}
          onOpenSymbol={(nextSymbol) => {
            selectSymbol(nextSymbol);
            setMultiOpen(false);
          }}
        />
        <BackupDialog
          open={backupOpen}
          onOpenChange={setBackupOpen}
          state={state}
          onImportState={(next) => {
            const safe = normalizeState(next);
            setState(safe);
            stateRef.current = safe;
          }}
          pushToast={pushToast}
        />
        <ResearchDock
          open={researchOpen}
          onOpenChange={setResearchOpen}
          symbol={symbol}
          name={selectedName}
          price={selectedQuote?.price ?? meta?.regularMarketPrice ?? null}
          formatPrice={(value) => formatQuotePrice(symbol, value)}
          candles={meta?.candles ?? []}
          interval={chartInterval}
          rangeKey={rangeKey}
          watchSymbols={state.watchlist.map((item) => item.symbol)}
          notes={state.settings.notes}
          theses={state.settings.theses}
          onChangeNotes={(notes) => updateSettings(() => ({ notes }))}
          onChangeTheses={(theses) => updateSettings(() => ({ theses }))}
          onSelectSymbol={selectSymbol}
        />
      </div>
    </TooltipProvider>
  );
}
