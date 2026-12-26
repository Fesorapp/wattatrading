import * as React from "react";
import {
  ArrowLeft,
  CandlestickChart,
  Loader2,
  Menu as MenuIcon,
  Newspaper,
  PanelRightOpen,
  Star,
} from "lucide-react";
import { AccountDialog } from "@/components/AccountDialog";
import { ChartViewer } from "@/components/ChartViewer";
import { CommandPalette } from "@/components/CommandPalette";
import { CryptoBubblesView } from "@/components/crypto/CryptoBubblesView";
import { InstrumentHeader } from "@/components/InstrumentHeader";
import { ResizeHandle } from "@/components/ResizeHandle";
import { MarketNewsPanel } from "@/components/MarketNewsPanel";
import { MobileMenu } from "@/components/MobileMenu";
import { RightPanel, type RightPanelTab } from "@/components/RightPanel";
import { ShortcutsDialog } from "@/components/ShortcutsDialog";
import { TickerMarquee } from "@/components/TickerMarquee";
import { TitleBar, type FeedStatus } from "@/components/TitleBar";
import { Toasts } from "@/components/Toasts";
import { UpdateDialog } from "@/components/UpdateDialog";
import { UpdateNotice } from "@/components/UpdateNotice";
import { WatchSidebar } from "@/components/WatchSidebar";
import { WattMark } from "@/components/WattMark";
import { TooltipProvider } from "@/components/ui/tooltip";
import { api } from "@/lib/api";
import {
  ERR_SESSION_EXPIRED,
  errorMessage,
  type AccountStatus,
  type AccountUser,
} from "@/lib/accounts";
import {
  applyCloudUnits,
  diffLocalChanges,
  extractUnits,
  indexUnits,
  loadStamps,
  mergeWithCloud,
  saveStamps,
  type LocalUnit,
  type SyncStampMap,
  type SyncStatus,
} from "@/lib/sync";
import { isMobilePlatform } from "@/lib/platform";
import { useIsNarrow } from "@/lib/useIsNarrow";
import { useAppUpdate } from "@/lib/useAppUpdate";
import { summarizeHighlights } from "@/lib/update";
import { MAX_ALERT_LOG, useAlerts } from "@/lib/alerts";
import {
  connectBinanceStream,
  type StreamStatus,
  type StreamTick,
} from "@/lib/binanceStream";
import { ResearchDock } from "@/components/ResearchDock";
import { MultiChartWorkspace } from "@/components/MultiChartWorkspace";
import { BackupDialog } from "@/components/BackupDialog";
import { LabView } from "@/components/lab/LabView";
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

type MobileTab = "market" | "chart" | "news" | "menu";

function clampWidth(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

const MOBILE_TABS: Array<{
  id: MobileTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: "market", label: "Mercado", icon: Star },
  { id: "chart", label: "Gráfico", icon: CandlestickChart },
  { id: "news", label: "Noticias", icon: Newspaper },
  { id: "menu", label: "Menú", icon: MenuIcon },
];

const PANEL_TITLES: Record<RightPanelTab, string> = {
  orders: "Órdenes",
  alerts: "Alertas",
  ledger: "Cartera contable",
};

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
  // Rango con el que se cargó `chart` (mismo motivo que `chartInterval`).
  const [chartRange, setChartRange] = React.useState<RangeKey>("6M");
  const [chartLoading, setChartLoading] = React.useState(true);
  const [chartError, setChartError] = React.useState<string | null>(null);
  const [chartNonce, setChartNonce] = React.useState(0);

  const [paletteOpen, setPaletteOpen] = React.useState(false);
  const [viewerOpen, setViewerOpen] = React.useState(false);
  const [cryptoOpen, setCryptoOpen] = React.useState(false);
  const [shortcutsOpen, setShortcutsOpen] = React.useState(false);
  const [researchOpen, setResearchOpen] = React.useState(false);
  const [multiOpen, setMultiOpen] = React.useState(false);
  const [labOpen, setLabOpen] = React.useState(false);
  const [backupOpen, setBackupOpen] = React.useState(false);
  const [account, setAccount] = React.useState<AccountStatus | null>(null);
  const [accountOpen, setAccountOpen] = React.useState(false);
  const [updateOpen, setUpdateOpen] = React.useState(false);
  const [syncStatus, setSyncStatus] = React.useState<SyncStatus>("idle");
  const [lastSyncedAt, setLastSyncedAt] = React.useState<number | null>(null);
  const [syncError, setSyncError] = React.useState<string | null>(null);
  const narrow = useIsNarrow();
  const desktop =
    appInfo != null &&
    appInfo.backend !== "demo" &&
    !isMobilePlatform() &&
    appInfo.platform !== "android";
  const [rightTab, setRightTab] = React.useState<RightPanelTab>("orders");
  const [rightCollapsed, setRightCollapsed] = React.useState(false);
  const [leftWidth, setLeftWidth] = React.useState<number | null>(null);
  const [rightWidth, setRightWidth] = React.useState<number | null>(null);
  const leftPanelRef = React.useRef<HTMLDivElement>(null);
  const rightPanelRef = React.useRef<HTMLDivElement>(null);
  const defaultRightWidth =
    rightTab === "ledger" ? 410 : rightTab === "alerts" ? 372 : 318;
  const effectiveRightWidth = Math.max(
    rightWidth ?? defaultRightWidth,
    rightTab === "ledger" ? 360 : 280,
  );
  const [mobileTab, setMobileTab] = React.useState<MobileTab>("news");
  const [menuPanel, setMenuPanel] = React.useState<RightPanelTab | null>(null);
  const [toasts, setToasts] = React.useState<ToastItem[]>([]);
  const [savedAt, setSavedAt] = React.useState<number | null>(null);
  const [sideRequest, setSideRequest] = React.useState<{
    side: OrderSide;
    tick: number;
  } | null>(null);
  const [dialogRequest, setDialogRequest] =
    React.useState<BridgeDialogRequest | null>(null);
  const update = useAppUpdate();
  const updateBannerVersion =
    update.latestVersion && !update.isDismissed ? update.latestVersion : null;
  // El aviso flotante se oculta mientras el diálogo de actualización está abierto.
  const updateNoticeVersion = updateBannerVersion && !updateOpen ? updateBannerVersion : null;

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
  const accountRef = React.useRef<AccountStatus | null>(null);
  const lastUnitsRef = React.useRef<Map<string, LocalUnit> | null>(null);
  const stampsRef = React.useRef<SyncStampMap>({});
  const syncBusyRef = React.useRef(false);
  const syncPendingRef = React.useRef(false);
  const syncTimerRef = React.useRef<number | null>(null);
  const runSyncRef = React.useRef<() => Promise<void>>(async () => {});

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
    stampsRef.current = loadStamps();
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
      let accountStatus: AccountStatus | null = null;
      try {
        accountStatus = await api.accountStatus();
      } catch {
        // Sin estado de cuenta: la app sigue funcionando en local.
      }
      if (cancelled) return;
      if (isMobilePlatform()) {
        document.documentElement.classList.add("mobile");
      }
      if (info) {
        setAppInfo(info);
        if (info.backend !== "demo") {
          document.documentElement.classList.add("tauri");
        }
      }
      const next = loaded ? normalizeState(loaded) : defaultState();
      stateRef.current = next;
      lastUnitsRef.current = indexUnits(extractUnits(next));
      if (accountStatus) {
        accountRef.current = accountStatus;
        setAccount(accountStatus);
      }
      setState(next);

      const settings = next.settings;
      const startSymbol = settings.lastSymbol || "AAPL";
      const savedPref = settings.chartPrefs[startSymbol];
      const allowedStart = intervalsForSymbol(startSymbol);
      const fallbackInterval: IntervalKey = allowedStart.includes("1d")
        ? "1d"
        : allowedStart.includes("15m")
          ? "15m"
          : allowedStart[0];
      const wantedInterval =
        savedPref?.interval ?? settings.lastInterval;
      const startInterval: IntervalKey = allowedStart.includes(wantedInterval)
        ? wantedInterval
        : fallbackInterval;
      setSymbol(startSymbol);
      setIntervalKey(startInterval);
      setRangeKey(rangeForInterval(startInterval));
      setBooted(true);
      if (accountStatus?.signedIn) {
        window.setTimeout(() => {
          if (accountRef.current?.signedIn) void runSyncRef.current();
        }, 900);
      }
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

  // --- Cuenta y sincronización en la nube (last-write-wins por unidad) -----

  const runSync = React.useCallback(async () => {
    const status = accountRef.current;
    if (!status?.configured || !status.signedIn) return;
    if (syncBusyRef.current) {
      syncPendingRef.current = true;
      return;
    }
    if (syncTimerRef.current != null) {
      window.clearTimeout(syncTimerRef.current);
      syncTimerRef.current = null;
    }
    syncBusyRef.current = true;
    syncPendingRef.current = false;
    setSyncStatus("syncing");
    setSyncError(null);
    try {
      const cloud = await api.syncPull();
      const current = stateRef.current;
      if (!current) throw new Error("El estado local aún no está cargado.");
      const merged = mergeWithCloud(
        extractUnits(current),
        stampsRef.current,
        cloud,
        new Date().toISOString(),
      );
      stampsRef.current = merged.stamps;
      saveStamps(merged.stamps);
      let nextState = current;
      if (merged.apply.length > 0) {
        nextState = normalizeState(applyCloudUnits(current, merged.apply));
      }
      if (merged.push.length > 0) {
        await api.syncPush(merged.push);
      }
      if (merged.apply.length > 0) {
        // Refrescar la instantánea antes de aplicar para no marcar estas unidades como sucias.
        lastUnitsRef.current = indexUnits(extractUnits(nextState));
        stateRef.current = nextState;
        setState(nextState);
      }
      setSyncStatus("synced");
      setLastSyncedAt(Date.now());
    } catch (error) {
      const message = errorMessage(error);
      if (message === ERR_SESSION_EXPIRED && accountRef.current) {
        const nextStatus: AccountStatus = {
          configured: accountRef.current.configured,
          signedIn: false,
          user: null,
        };
        accountRef.current = nextStatus;
        setAccount(nextStatus);
      }
      setSyncStatus("error");
      setSyncError(message);
    } finally {
      syncBusyRef.current = false;
      if (syncPendingRef.current) {
        syncPendingRef.current = false;
        window.setTimeout(() => {
          void runSyncRef.current();
        }, 350);
      }
    }
  }, []);

  React.useEffect(() => {
    runSyncRef.current = runSync;
  }, [runSync]);

  const scheduleSync = React.useCallback((delay: number) => {
    if (!accountRef.current?.signedIn) return;
    if (syncTimerRef.current != null) window.clearTimeout(syncTimerRef.current);
    syncTimerRef.current = window.setTimeout(() => {
      syncTimerRef.current = null;
      void runSyncRef.current();
    }, delay);
  }, []);

  // Detecta qué unidades cambiaron en local, les pone la hora actual y programa la subida.
  React.useEffect(() => {
    if (!state) return;
    const units = extractUnits(state);
    const previous = lastUnitsRef.current;
    lastUnitsRef.current = indexUnits(units);
    if (!previous) return;
    const changed = diffLocalChanges(previous, units);
    if (changed.length === 0) return;
    const nowIso = new Date().toISOString();
    const stamps: SyncStampMap = { ...stampsRef.current };
    for (const key of changed) stamps[key] = nowIso;
    stampsRef.current = stamps;
    saveStamps(stamps);
    if (accountRef.current?.signedIn) scheduleSync(2500);
  }, [state, scheduleSync]);

  // Con sesión iniciada: sincroniza periódicamente, al recuperar red o foco.
  React.useEffect(() => {
    if (!account?.signedIn) return;
    const interval = window.setInterval(() => {
      void runSyncRef.current();
    }, 60000);
    const trigger = () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      void runSyncRef.current();
    };
    window.addEventListener("online", trigger);
    window.addEventListener("focus", trigger);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("online", trigger);
      window.removeEventListener("focus", trigger);
    };
  }, [account?.signedIn]);

  const handleSignedIn = React.useCallback((user: AccountUser) => {
    const next: AccountStatus = { configured: true, signedIn: true, user };
    accountRef.current = next;
    setAccount(next);
    setSyncError(null);
    window.setTimeout(() => {
      void runSyncRef.current();
    }, 250);
  }, []);

  const handleSignedOut = React.useCallback(async () => {
    try {
      await api.accountSignOut();
    } finally {
      if (syncTimerRef.current != null) {
        window.clearTimeout(syncTimerRef.current);
        syncTimerRef.current = null;
      }
      const next: AccountStatus = {
        configured: accountRef.current?.configured ?? true,
        signedIn: false,
        user: null,
      };
      accountRef.current = next;
      setAccount(next);
      setSyncStatus("idle");
      setSyncError(null);
      setLastSyncedAt(null);
    }
  }, []);

  const handleSyncNow = React.useCallback(async () => {
    await runSyncRef.current();
  }, []);

  const handleDeleteCloudData = React.useCallback(async () => {
    await api.accountDeleteCloudData();
    setLastSyncedAt(null);
    setSyncStatus("idle");
    setSyncError(null);
  }, []);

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
    setRangeKey(rangeForInterval(fallback));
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
    const requestRange = rangeKey;
    setChartLoading(true);
    setChartError(null);
    api
      .fetchChart(symbol, rangeDef(rangeKey).range, intervalKey, extendedHours)
      .then((response) => {
        if (cancelled) return;
        setChart(response);
        setChartInterval(requestInterval);
        setChartRange(requestRange);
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

  // Streaming WebSocket en vivo para Binance Spot (un solo socket para el activo visible).
  const [streamStatus, setStreamStatus] = React.useState<StreamStatus>("off");
  const [streamTick, setStreamTick] = React.useState<StreamTick | null>(null);
  const streamGapTickRef = React.useRef(0);
  const [streamGapTick, setStreamGapTick] = React.useState(0);
  React.useEffect(() => {
    setStreamTick(null);
    if (!booted) {
      setStreamStatus("off");
      return;
    }
    const handle = connectBinanceStream({
      symbol,
      onStatus: setStreamStatus,
      onTick: (tick) => {
        setStreamTick(tick);
      },
      onGapRecovered: () => {
        streamGapTickRef.current += 1;
        setStreamGapTick(streamGapTickRef.current);
      },
    });
    if (!handle) {
      setStreamStatus("off");
      return;
    }
    return () => {
      handle.close();
    };
  }, [booted, symbol]);

  // Sesión en vivo: mercado regular o cripto (24 h); con el mercado cerrado el gráfico no se mueve.
  const liveSession = React.useMemo(() => {
    const quote = quotes[symbol];
    if (!quote || quotesUpdatedAt == null) return false;
    const crypto =
      quote.quoteType === "CRYPTOCURRENCY" ||
      symbol.endsWith("-USD") ||
      symbol.startsWith("BINANCE:") ||
      symbol.startsWith("BINANCE_FUTURES:") ||
      symbol.startsWith("COINBASE:") ||
      symbol.startsWith("BYBIT:") ||
      symbol.startsWith("BYBIT_FUTURES:");
    if (!crypto && quote.marketState !== "REGULAR") return false;
    return Number.isFinite(quote.price) && quote.price > 0;
  }, [quotes, quotesUpdatedAt, symbol]);

  // Cotizaciones enriquecidas con el tick WebSocket en tiempo real (cabecera, lista y alertas).
  const liveQuotes = React.useMemo(() => {
    if (streamStatus !== "live" || !streamTick || streamTick.symbol !== symbol) {
      return quotes;
    }
    const existing = quotes[symbol];
    if (!existing) return quotes;
    const prevClose = existing.previousClose;
    const nextChange =
      prevClose != null && Number.isFinite(prevClose) && prevClose > 0
        ? streamTick.price - prevClose
        : existing.change;
    const nextChangePct =
      streamTick.changePercent != null && Number.isFinite(streamTick.changePercent)
        ? streamTick.changePercent
        : prevClose != null && Number.isFinite(prevClose) && prevClose > 0
          ? ((streamTick.price - prevClose) / prevClose) * 100
          : existing.changePercent;
    return {
      ...quotes,
      [symbol]: {
        ...existing,
        price: streamTick.price,
        change: nextChange,
        changePercent: nextChangePct,
        ...(streamTick.bid != null ? { bid: streamTick.bid } : {}),
        ...(streamTick.ask != null ? { ask: streamTick.ask } : {}),
      },
    };
  }, [quotes, streamStatus, streamTick, symbol]);

  // Tick en vivo para el gráfico: prioriza WebSocket (Binance Spot/Futuros) y pausa mientras reconecta.
  // Las velas semanales ya se actualizan en vivo ancladas a la vela actual; las mensuales se resincronizan.
  const chartLive = React.useMemo<LiveTick | null>(() => {
    if (chartInterval === "1mo") return null;
    if (streamStatus === "reconnecting") return null;
    if (streamStatus === "live" && streamTick && streamTick.symbol === symbol) {
      return {
        price: streamTick.price,
        at: streamTick.at,
        volumeDelta: streamTick.volumeDelta,
      };
    }
    const quote = quotes[symbol];
    if (!liveSession || !quote || quotesUpdatedAt == null) return null;
    return {
      price: quote.price,
      at: Math.floor(quotesUpdatedAt / 1000),
      volume: quote.volume,
    };
  }, [
    liveSession,
    quotes,
    quotesUpdatedAt,
    symbol,
    chartInterval,
    streamStatus,
    streamTick,
  ]);
  const silentChartRefresh = React.useCallback(async () => {
    try {
      const response = await api.fetchChart(
        symbol,
        rangeDef(rangeKey).range,
        chartInterval,
        stateRef.current?.settings.chartDisplay.extendedHours ?? false,
      );
      setChart((prev) =>
        prev && prev.symbol.toUpperCase() !== symbol.toUpperCase() ? prev : response,
      );
      setChartInterval(chartInterval);
      setChartRange(rangeKey);
      setChartError(null);
    } catch {
      // Refresco silencioso: si falla, el siguiente tick o intento lo corrige.
    }
  }, [symbol, rangeKey, chartInterval]);

  // Resincroniza el gráfico con el backend cada 20 s mientras hay mercado en vivo.
  React.useEffect(() => {
    if (!booted || !liveSession) return;
    const timer = window.setInterval(() => {
      void silentChartRefresh();
    }, 20_000);
    return () => {
      window.clearInterval(timer);
    };
  }, [booted, liveSession, silentChartRefresh]);

  // Al reconectar tras un corte del WebSocket (> 15 s), rellena las velas perdidas una sola vez.
  const handledGapRef = React.useRef(0);
  React.useEffect(() => {
    if (!booted || streamGapTick === 0 || streamGapTick === handledGapRef.current) return;
    handledGapRef.current = streamGapTick;
    void silentChartRefresh();
  }, [booted, streamGapTick, silentChartRefresh]);

  const selectSymbol = React.useCallback((next: string) => {
    const sym = next.toUpperCase();
    const pref = stateRef.current?.settings.chartPrefs[sym];
    if (pref && intervalsForSymbol(sym).includes(pref.interval)) {
      setIntervalKey(pref.interval);
      setRangeKey(rangeForInterval(pref.interval));
    }
    setSymbol(sym);
    // En móvil, elegir un activo lleva a la pestaña Gráfico; en escritorio es inofensivo.
    if (typeof window !== "undefined" && window.matchMedia("(max-width: 1023px)").matches) {
      setMenuPanel(null);
      setMobileTab("chart");
    }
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

  const changeInterval = React.useCallback((next: IntervalKey) => {
    setIntervalKey(next);
    setRangeKey(rangeForInterval(next));
  }, []);

  const refreshChart = React.useCallback(() => {
    setChartNonce((nonce) => nonce + 1);
  }, []);

  // Apariencia: tema, esquema de colores, densidad, radio y brillo se aplican al documento.
  const appearance = state?.settings.appearance;
  React.useEffect(() => {
    if (appearance) applyAppearanceToDocument(appearance);
  }, [appearance]);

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
  // Si el stream WebSocket está reconectando, pausa las alertas del símbolo activo para no evaluar datos viejos.
  const alertQuotes = React.useMemo(() => {
    if (streamStatus !== "reconnecting") return liveQuotes;
    const next = { ...liveQuotes };
    delete next[symbol];
    return next;
  }, [liveQuotes, streamStatus, symbol]);
  useAlerts({
    rules: alertRules,
    channels: alertChannels,
    quotes: alertQuotes,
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

  const handleSetViewerOpen = React.useCallback(
    (open: boolean) => {
      setViewerOpen(open);
      if (!narrow) return;
      if (open) {
        setMenuPanel(null);
        setMobileTab("chart");
      } else {
        setMobileTab((current) => (current === "chart" ? "news" : current));
      }
    },
    [narrow],
  );

  const openBridgeLab = React.useCallback(() => {
    setLabOpen(true);
  }, []);

  const bridgeHandler = React.useMemo(
    () =>
      createBridgeHandler({
        getState: () => stateRef.current,
        applyState: applyBridgeState,
        getQuotes: () => quotesRef.current,
        getView: () => viewRef.current,
        applyView: applyBridgeView,
        setViewerOpen: handleSetViewerOpen,
        openDialog: openBridgeDialog,
        pushToast,
        getAppInfo: () => appInfoRef.current,
        isLive: () => liveRef.current,
        openLab: openBridgeLab,
      }),
    [
      applyBridgeState,
      applyBridgeView,
      handleSetViewerOpen,
      openBridgeDialog,
      pushToast,
      openBridgeLab,
    ],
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
  const selectedQuote = liveQuotes[symbol];
  const selectedName =
    selectedQuote?.name ?? meta?.name ?? watchItem?.name ?? symbol;
  const tradable = isTradable(symbol, selectedQuote ?? meta);
  const inWatchlist = watchItem != null;
  const ready = quotesUpdatedAt != null;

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

  const rightPanelProps: React.ComponentProps<typeof RightPanel> = {
    tab: rightTab,
    onTabChange: setRightTab,
    orderPanel: {
      symbol,
      name: selectedName,
      quote: selectedQuote,
      tradable,
      cash: state.cash,
      held:
        state.positions.find((position) => position.symbol === symbol)?.quantity ?? 0,
      ready,
      sideRequest,
      onSubmit: handlePlaceOrder,
    },
    summary: {
      equityHistory: state.equityHistory,
      equity: metrics.equity,
      startingCash: state.startingCash,
      totalPnl: metrics.totalPnl,
      totalPnlPercent: metrics.totalPnlPercent,
      ready,
    },
    orders: state.orders,
    onCancelOrder: handleCancelOrder,
    alerts: {
      symbol,
      name: selectedName,
      price: selectedQuote?.price ?? meta?.regularMarketPrice ?? null,
      alerts: state.settings.alerts,
      log: state.settings.alertLog,
      channels: state.settings.alertChannels,
      drawings: state.settings.chartDrawings[`${symbol}|${chartInterval}`] ?? NO_DRAWINGS,
      onChangeAlerts: (alerts) => updateSettings(() => ({ alerts })),
      onChangeChannels: (alertChannels) => updateSettings(() => ({ alertChannels })),
      onClearLog: () => updateSettings(() => ({ alertLog: [] })),
      onSelectSymbol: selectSymbol,
      onOpenInChart: (alert) => {
        selectSymbol(alert.symbol);
        if (narrow) {
          setMenuPanel(null);
          setMobileTab("chart");
        } else {
          setViewerOpen(true);
        }
      },
      pushToast,
    },
    ledger: {
      className: "min-h-0 flex-1",
      accounts: state.settings.ledgerAccounts,
      entries: state.settings.ledgerEntries,
      ledgerSettings: state.settings.ledgerSettings,
      quotes,
      onChangeAccounts: (ledgerAccounts) => updateSettings(() => ({ ledgerAccounts })),
      onChangeEntries: (ledgerEntries) => updateSettings(() => ({ ledgerEntries })),
      onChangeSettings: (ledgerSettings) => updateSettings(() => ({ ledgerSettings })),
      onSelectSymbol: selectSymbol,
      pushToast,
    },
  };

  return (
    <TooltipProvider delayDuration={180}>
      <div className="relative h-full w-full overflow-hidden">
        <div className="app-backdrop absolute inset-0" aria-hidden="true" />
        <div className="relative flex h-full flex-col">
          {(narrow && mobileTab === "chart") || viewerOpen ? (
            <ChartViewer
              symbol={symbol}
              name={selectedName}
              quote={selectedQuote}
              data={meta}
              interval={chartInterval}
              selectedInterval={intervalKey}
              rangeKey={rangeKey}
              dataRange={chartRange}
              loading={chartLoading}
              error={chartError}
              live={chartLive}
              streamStatus={streamStatus}
              desktop={desktop}
              settings={state.settings}
              onUpdateSettings={updateSettings}
              onInterval={changeInterval}
              onRefresh={refreshChart}
              onClose={() => {
                setViewerOpen(false);
                if (narrow) {
                  setMobileTab((current) => (current === "chart" ? "news" : current));
                }
              }}
              dialogRequest={dialogRequest}
              onOpenResearch={() => setResearchOpen(true)}
              onOpenPalette={() => setPaletteOpen(true)}
              // Panel izquierdo del visor: lista de seguimiento y cotizaciones.
              watchlist={state?.watchlist ?? []}
              quotes={liveQuotes}
              onSelectSymbol={selectSymbol}
              alerts={state.settings.alerts}
              alertLog={state.settings.alertLog}
              alertChannels={state.settings.alertChannels}
              onChangeAlerts={(alerts) => updateSettings(() => ({ alerts }))}
              onChangeAlertChannels={(alertChannels) =>
                updateSettings(() => ({ alertChannels }))
              }
              onClearAlertLog={() => updateSettings(() => ({ alertLog: [] }))}
              pushToast={pushToast}
            />
          ) : (
            <>
              <div className="max-lg:hidden">
                <TitleBar
                  feed={feed}
                  savedAt={savedAt}
                  onOpenPalette={() => setPaletteOpen(true)}
                  desktop={desktop}
                  appearance={state.settings.appearance}
                  onAppearanceChange={(next) =>
                    updateSettings(() => ({ appearance: next }))
                  }
                  onOpenShortcuts={() => setShortcutsOpen(true)}
                  onOpenResearch={() => setResearchOpen(true)}
                  onOpenCharts={() => setViewerOpen(true)}
                  onOpenCrypto={() => setCryptoOpen(true)}
                  onOpenMultiChart={() => setMultiOpen(true)}
                  onOpenLab={() => setLabOpen(true)}
                  onOpenBackup={() => setBackupOpen(true)}
                  alertCount={state.settings.alerts.filter((rule) => rule.enabled).length}
                  onOpenAlerts={() => {
                    setViewerOpen(false);
                    setRightTab("alerts");
                    setMenuPanel("alerts");
                    setMobileTab("menu");
                  }}
                  account={account}
                  onOpenAccount={() => setAccountOpen(true)}
                  updateVersion={updateBannerVersion}
                  onOpenUpdate={() => setUpdateOpen(true)}
                />
              </div>
          <div className="shrink-0 max-lg:hidden">
            <TickerMarquee
              quotes={quotes}
              ready={ready}
              onSelect={selectSymbol}
              symbols={state.settings.stripSymbols}
            />
          </div>

          <main className="flex min-h-0 flex-1 gap-3 px-3 pb-3 pt-2.5 max-lg:flex-col max-lg:gap-0 max-lg:px-0 max-lg:pb-0 max-lg:pt-0">
            <div
              ref={leftPanelRef}
              className={cn(
                "relative min-h-0 min-w-0 max-lg:px-3 max-lg:pb-3 max-lg:pt-3 lg:flex lg:shrink-0",
                mobileTab === "market"
                  ? "max-lg:flex max-lg:flex-1"
                  : "max-lg:hidden",
              )}
            >
            <WatchSidebar
              width={narrow ? undefined : (leftWidth ?? undefined)}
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
            <ResizeHandle
              label="Redimensionar lista de seguimiento"
              className="right-[-6px]"
              onDelta={(dx) => {
                const current =
                  leftPanelRef.current?.getBoundingClientRect().width ?? 268;
                const rightCurrent = rightCollapsed ? 52 : effectiveRightWidth;
                const max = Math.max(
                  240,
                  Math.min(640, window.innerWidth - rightCurrent - 400),
                );
                setLeftWidth(clampWidth(current + dx, 220, max));
              }}
            />
            </div>

            <section
              className={cn(
                "flex min-w-0 flex-1 flex-col gap-3 overflow-y-auto pr-0.5",
                "max-lg:min-h-0 max-lg:px-3 max-lg:pb-4 max-lg:pt-3",
                mobileTab === "news" ? "max-lg:flex" : "max-lg:hidden",
              )}
            >
              {narrow ? (
              <InstrumentHeader
                symbol={symbol}
                fallbackName={selectedName}
                quote={selectedQuote}
                meta={meta}
                intervalKey={intervalKey}
                onInterval={changeInterval}
                onRefresh={refreshChart}
                onExpand={() => {
                  if (narrow) {
                    setMenuPanel(null);
                    setMobileTab("chart");
                  } else {
                    setViewerOpen(true);
                  }
                }}
                refreshing={chartLoading}
                inWatchlist={inWatchlist}
                onToggleWatchlist={() => {
                  if (inWatchlist) removeFromWatchlist(symbol);
                  else addToWatchlist({ symbol, name: selectedName });
                }}
                tradable={tradable}
                onTrade={(side) => requestTrade(symbol, side)}
                assets={state.watchlist}
                quotes={quotes}
                onOpenPalette={() => setPaletteOpen(true)}
                onSelectSymbol={selectSymbol}
                timeframes={state.settings.timeframes}
                onTimeframesChange={(timeframes) =>
                  updateSettings(() => ({ timeframes }))
                }
              />
              ) : null}

              <MarketNewsPanel
                className={narrow ? "max-lg:min-h-[420px]" : "min-h-0 flex-1"}
              />
            </section>

            {mobileTab === "menu" ? (
              <div className="flex min-h-0 min-w-0 flex-1 flex-col lg:hidden">
                {menuPanel ? (
                  <>
                    <header className="flex shrink-0 items-center gap-2 border-b border-line bg-panel/85 px-2 py-2">
                      <button
                        type="button"
                        onClick={() => setMenuPanel(null)}
                        className="inline-flex h-9 items-center gap-1.5 rounded-[9px] px-2 text-[12.5px] font-medium text-muted transition-colors duration-150 active:bg-white/[0.06] active:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20"
                      >
                        <ArrowLeft className="h-4 w-4" />
                        Menú
                      </button>
                      <span className="truncate text-[13px] font-semibold text-fg">
                        {PANEL_TITLES[menuPanel]}
                      </span>
                    </header>
                    <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-4 pt-3">
                      <div className="flex min-h-0 flex-col gap-3">
                        <RightPanel {...rightPanelProps} tab={menuPanel} onTabChange={setMenuPanel} />
                      </div>
                    </div>
                  </>
                ) : (
                  <MobileMenu
                    account={account}
                    onOpenAccount={() => setAccountOpen(true)}
                    appVersion={appInfo?.version ?? null}
                    updateVersion={updateBannerVersion}
                    onOpenUpdate={() => setUpdateOpen(true)}
                    onOpenPalette={() => setPaletteOpen(true)}
                    alertCount={state.settings.alerts.filter((rule) => rule.enabled).length}
                    onOpenPanel={(tab) => {
                      setRightTab(tab);
                      setMenuPanel(tab);
                    }}
                    onOpenCrypto={() => setCryptoOpen(true)}
                    onOpenLab={() => setLabOpen(true)}
                    onOpenResearch={() => setResearchOpen(true)}
                    onOpenMultiChart={() => setMultiOpen(true)}
                    onOpenBackup={() => setBackupOpen(true)}
                    onOpenShortcuts={() => setShortcutsOpen(true)}
                    appearance={state.settings.appearance}
                    onAppearanceChange={(next) =>
                      updateSettings(() => ({ appearance: next }))
                    }
                  />
                )}
              </div>
            ) : null}

            {rightCollapsed ? (
              <aside className="flex shrink-0 flex-col pb-0.5 pr-0.5 max-lg:hidden">
                <button
                  type="button"
                  onClick={() => setRightCollapsed(false)}
                  title="Mostrar panel derecho"
                  aria-label="Mostrar panel derecho"
                  className="panel flex min-h-0 w-10 flex-1 flex-col items-center gap-2 py-3 text-muted transition-colors duration-150 hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20"
                >
                  <PanelRightOpen className="h-4 w-4" />
                  <span className="text-[10px] font-semibold uppercase tracking-[0.12em] [writing-mode:vertical-rl]">
                    Panel
                  </span>
                </button>
              </aside>
            ) : (
              <div
                ref={rightPanelRef}
                style={{ width: effectiveRightWidth }}
                className="relative flex min-w-0 shrink-0 max-lg:hidden"
              >
                <aside
                  className={cn(
                    "flex min-h-0 w-full flex-col gap-3 pb-0.5 pr-0.5",
                    rightTab === "ledger" ? "overflow-hidden" : "overflow-y-auto",
                  )}
                >
                  <RightPanel
                    {...rightPanelProps}
                    onCollapse={() => setRightCollapsed(true)}
                  />
                </aside>
                <ResizeHandle
                  label="Redimensionar panel derecho"
                  className="left-[-6px]"
                  onDelta={(dx) => {
                    const current =
                      rightPanelRef.current?.getBoundingClientRect().width ??
                      effectiveRightWidth;
                    const leftCurrent =
                      leftPanelRef.current?.getBoundingClientRect().width ?? 268;
                    const min = rightTab === "ledger" ? 360 : 280;
                    const max = Math.max(
                      min,
                      Math.min(640, window.innerWidth - leftCurrent - 400),
                    );
                    setRightWidth(clampWidth(current - dx, min, max));
                  }}
                />
              </div>
            )}
          </main>
            </>
          )}
          {narrow ? (
            <nav
              aria-label="Secciones principales"
              className="relative z-20 flex shrink-0 items-stretch border-t border-line bg-panel/95 backdrop-blur-md"
            >
              {MOBILE_TABS.map((tab) => {
                const Icon = tab.icon;
                const active = mobileTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    aria-current={active ? "page" : undefined}
                    onClick={() => {
                      setViewerOpen(false);
                      setMobileTab(tab.id);
                      if (tab.id === "menu") {
                        if (mobileTab === "menu") setMenuPanel(null);
                      } else {
                        setMenuPanel(null);
                      }
                    }}
                    className={cn(
                      "relative flex h-11 min-h-[44px] flex-1 flex-col items-center justify-center gap-0.5 text-[10px] font-medium leading-none tracking-[0.02em] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white/20",
                      active ? "text-brand" : "text-muted active:text-fg",
                    )}
                  >
                    {active ? (
                      <span
                        aria-hidden="true"
                        className="absolute inset-x-6 top-0 h-[2px] rounded-b-full bg-brand shadow-[0_0_14px_rgba(34,197,94,0.85)]"
                      />
                    ) : null}
                    <Icon
                      className={cn(
                        "h-[17px] w-[17px]",
                        active && "drop-shadow-[0_0_8px_rgba(34,197,94,0.55)]",
                      )}
                    />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </nav>
          ) : null}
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
          onRefresh={refreshChart}
          onTrade={(side) => requestTrade(symbol, side)}
          onOpenLab={() => setLabOpen(true)}
        />

        <Toasts items={toasts} onDismiss={dismissToast} />
        <UpdateNotice
          version={updateNoticeVersion}
          highlights={summarizeHighlights(update.status?.highlights, update.status?.notes)}
          onUpdate={() => setUpdateOpen(true)}
          onDismiss={update.dismiss}
        />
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
          watchlist={state.watchlist}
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
        <AccountDialog
          open={accountOpen}
          onOpenChange={setAccountOpen}
          status={account}
          syncStatus={syncStatus}
          lastSyncedAt={lastSyncedAt}
          syncError={syncError}
          onSignedIn={handleSignedIn}
          onSignedOut={handleSignedOut}
          onSyncNow={handleSyncNow}
          onDeleteCloudData={handleDeleteCloudData}
          appVersion={appInfo?.version ?? null}
          updateVersion={update.latestVersion}
          onCheckUpdate={update.checkNow}
          onOpenUpdate={() => {
            setAccountOpen(false);
            setUpdateOpen(true);
          }}
        />
        <UpdateDialog
          open={updateOpen}
          onOpenChange={setUpdateOpen}
          status={update.status}
          phase={update.phase}
          progress={update.progress}
          error={update.error}
          platform={appInfo?.platform ?? null}
          onInstall={() => void update.install()}
          onDismiss={update.dismiss}
        />
        {cryptoOpen ? (
          <CryptoBubblesView
            desktop={desktop}
            onClose={() => setCryptoOpen(false)}
            onOpenChart={(nextSymbol) => {
              selectSymbol(nextSymbol);
              setCryptoOpen(false);
              setViewerOpen(true);
            }}
          />
        ) : null}
        {labOpen ? (
          <LabView desktop={desktop} onClose={() => setLabOpen(false)} />
        ) : null}
      </div>
    </TooltipProvider>
  );
}
