import * as React from "react";
import {
  Activity,
  AlertTriangle,
  ArrowDownRight,
  ArrowLeft,
  ArrowUpRight,
  Check,
  CodeXml,
  Eraser,
  Eye,
  EyeOff,
  Info,
  Loader2,
  Minus,
  MousePointer2,
  Pencil,
  Plus,
  Redo2,
  RefreshCw,
  Rows3,
  SeparatorVertical,
  SlidersHorizontal,
  Square,
  Trash2,
  TrendingUp,
  Undo2,
  X,
} from "lucide-react";
import {
  PriceChart,
  type ChartHoverInfo,
  type ChartWorkspace,
  type DrawingTool,
} from "@/components/PriceChart";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { prepareBars, timeKey, timeLabel, type ChartBar } from "@/lib/chartTime";
import {
  formatCompact,
  formatPercent,
  formatQuotePrice,
  formatSignedMoney,
  formatSignedPercent,
  priceDigits,
  toneClass,
} from "@/lib/format";
import {
  INDICATOR_META,
  computeIndicator,
  computeMetrics,
  defaultIndicator,
  indicatorMeta,
  indicatorTitle,
  lastValue,
  type IndicatorParamMeta,
  type LineSpec,
} from "@/lib/indicators";
import { applyLiveTick, type LiveTick } from "@/lib/live";
import {
  INTERVAL_BAR,
  INTERVAL_LABELS,
  INTERVAL_SECONDS,
  INTERVAL_SHORT_LABELS,
  RANGES,
} from "@/lib/market";
import { runScript } from "@/lib/script";
import { WRUN_CATALOG, type WrunCatalogItem } from "@/lib/wrun/catalog";
import { compileWrun } from "@/lib/wrun/compiler";
import { convertPineToWrun } from "@/lib/wrun/pine";
import { runCompiledWrun } from "@/lib/wrun/runtime";
import { isWrunSource } from "@/lib/wrun/source";
import { WRUN_TEMPLATE, WRUN_TEMPLATE_PINE } from "@/lib/wrun/template";
import { useScriptResults } from "@/lib/wrun/useScriptResults";
import { uid } from "@/lib/trading";
import type {
  ChartResponse,
  Drawing,
  IndicatorConfig,
  IndicatorKind,
  IntervalKey,
  Quote,
  RangeKey,
  ScriptConfig,
  Settings,
} from "@/lib/types";
import { cn } from "@/lib/utils";
import type { Time } from "lightweight-charts";

const NO_DRAWINGS: Drawing[] = [];
const MAX_UNDO = 24;
const ICON_BUTTON =
  "inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] text-muted transition-colors duration-150 hover:bg-white/[0.06] hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 disabled:pointer-events-none disabled:opacity-30";

const TOOL_ITEMS: Array<{ id: DrawingTool; label: string; icon: React.ReactNode }> = [
  { id: "cursor", label: "Cursor · arrastrar y hacer zoom", icon: <MousePointer2 className="h-4 w-4" /> },
  { id: "trend", label: "Línea de tendencia (dos clics)", icon: <TrendingUp className="h-4 w-4" /> },
  { id: "horizontal", label: "Línea horizontal · nivel de precio", icon: <Minus className="h-4 w-4" /> },
  { id: "vertical", label: "Línea vertical", icon: <SeparatorVertical className="h-4 w-4" /> },
  { id: "rect", label: "Rectángulo · zona de precio (dos clics)", icon: <Square className="h-4 w-4" /> },
  { id: "fib", label: "Retroceso de Fibonacci (dos clics)", icon: <Rows3 className="h-4 w-4" /> },
  { id: "eraser", label: "Borrador · clic sobre un dibujo", icon: <Eraser className="h-4 w-4" /> },
];

const TOOL_HINTS: Partial<Record<DrawingTool, string>> = {
  trend: "Haz clic en el primer punto y luego en el segundo · Esc para cancelar",
  rect: "Haz clic en una esquina y luego en la opuesta · Esc para cancelar",
  fib: "Haz clic en el inicio y el fin del impulso · Esc para cancelar",
  horizontal: "Haz clic en el gráfico para colocar el nivel · Esc para volver al cursor",
  vertical: "Haz clic en el gráfico para colocar la línea · Esc para volver al cursor",
  eraser: "Haz clic sobre un dibujo para borrarlo · Esc para volver al cursor",
};

function ToolButton({
  active,
  onClick,
  label,
  children,
  disabled,
}: {
  active?: boolean;
  onClick: () => void;
  label: string;
  children: React.ReactNode;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={label}
      aria-label={label}
      aria-pressed={active}
      className={cn(
        "inline-flex h-8 w-8 items-center justify-center rounded-[9px] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 disabled:pointer-events-none disabled:opacity-30",
        active
          ? "bg-brand/15 text-brand shadow-[inset_0_0_0_1px_rgba(34,197,94,0.35)]"
          : "text-muted hover:bg-white/[0.06] hover:text-fg",
      )}
    >
      {children}
    </button>
  );
}

function MetricRow({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: string;
}) {
  return (
    <div className="flex items-baseline justify-between gap-3 text-[11.5px]">
      <dt className="shrink-0 text-muted">{label}</dt>
      <dd className={cn("num text-right text-fg/90", tone)}>{value}</dd>
    </div>
  );
}

function ParamInput({
  value,
  param,
  onChange,
}: {
  value: number;
  param: IndicatorParamMeta;
  onChange: (value: number) => void;
}) {
  return (
    <input
      type="number"
      value={value}
      min={param.min}
      max={param.max}
      step={param.step}
      onChange={(event) => {
        const raw = event.target.valueAsNumber;
        if (!Number.isFinite(raw)) return;
        const clamped = Math.min(param.max, Math.max(param.min, raw));
        onChange(param.integer ? Math.round(clamped) : clamped);
      }}
      aria-label={param.label}
      className="num h-7 w-[66px] rounded-[7px] border border-line bg-panel-2 px-2 text-[11px] text-fg outline-none transition-colors focus-visible:border-white/20 focus-visible:ring-2 focus-visible:ring-white/10"
    />
  );
}

interface IndicatorView {
  config: IndicatorConfig;
  title: string;
  lines: LineSpec[];
}

export interface ChartViewerProps {
  symbol: string;
  name: string;
  quote?: Quote;
  data: ChartResponse | null;
  /** Intervalo con el que se cargaron las velas actuales. */
  interval: IntervalKey;
  /** Intervalo seleccionado en la barra (puede ir un paso por delante mientras carga). */
  selectedInterval: IntervalKey;
  rangeKey: RangeKey;
  loading: boolean;
  error: string | null;
  live: LiveTick | null;
  settings: Settings;
  onUpdateSettings: (updater: (settings: Settings) => Partial<Settings>) => void;
  onRange: (key: RangeKey) => void;
  onInterval: (next: IntervalKey) => void;
  onRefresh: () => void;
  onClose: () => void;
}

export function ChartViewer({
  symbol,
  name,
  quote,
  data,
  interval,
  selectedInterval,
  rangeKey,
  loading,
  error,
  live,
  settings,
  onUpdateSettings,
  onRange,
  onInterval,
  onRefresh,
  onClose,
}: ChartViewerProps) {
  const [tool, setTool] = React.useState<DrawingTool>("cursor");
  const [metricsOpen, setMetricsOpen] = React.useState(true);
  const [dialogOpen, setDialogOpen] = React.useState(false);
  const [dialogTab, setDialogTab] = React.useState<"indicators" | "scripts">("indicators");
  const [hover, setHover] = React.useState<ChartHoverInfo | null>(null);
  const [undoStack, setUndoStack] = React.useState<Drawing[][]>([]);
  const [redoStack, setRedoStack] = React.useState<Drawing[][]>([]);
  const [scriptDraft, setScriptDraft] = React.useState<{
    id: string | null;
    name: string;
    source: string;
  } | null>(null);
  const [scriptError, setScriptError] = React.useState<string | null>(null);
  const [scriptWarnings, setScriptWarnings] = React.useState<string[]>([]);
  const [pineDraft, setPineDraft] = React.useState<string | null>(null);
  const [pineError, setPineError] = React.useState<string | null>(null);

  const drawingsKey = `${symbol}|${interval}`;
  const intraday = INTERVAL_SECONDS[interval] < 86_400;

  const bars = React.useMemo<ChartBar[]>(
    () => (data ? prepareBars(data.candles, intraday) : []),
    [data, intraday],
  );
  const metrics = React.useMemo(() => computeMetrics(bars, interval), [bars, interval]);

  // Última vela con el tick en vivo aplicado, para que la leyenda también se mueva en tiempo real.
  const legendLiveBar = React.useMemo<ChartBar | null>(() => {
    const last = bars[bars.length - 1];
    if (!last) return null;
    if (!live) return last;
    const update = applyLiveTick(
      {
        time: last.time as number | string,
        raw: last.raw,
        open: last.open,
        high: last.high,
        low: last.low,
        close: last.close,
        volume: last.volume,
      },
      { price: live.price, at: live.at, volumeDelta: 0 },
      interval,
    );
    if (!update) return last;
    const bar = update.bar;
    return {
      time: bar.time as Time,
      raw: bar.raw,
      open: bar.open,
      high: bar.high,
      low: bar.low,
      close: bar.close,
      volume: bar.volume,
    };
  }, [bars, live, interval]);

  const activeIndicatorViews = React.useMemo<IndicatorView[]>(
    () =>
      settings.indicators
        .filter((config) => config.enabled)
        .map((config) => ({
          config,
          title: indicatorTitle(config),
          lines: computeIndicator(config, bars, intraday),
        })),
    [settings.indicators, bars, intraday],
  );

  const scriptViews = useScriptResults(settings.scripts, bars);

  const fallbackLegendValues = React.useMemo(
    () => {
      const values: Array<{
        title: string;
        color: string;
        value: number | null;
        format: "price" | "plain";
        digits?: number;
      }> = [];
      for (const view of activeIndicatorViews) {
        for (const line of view.lines) {
          values.push({
            title: line.title,
            color: line.color,
            value: lastValue(line.values),
            format: line.format,
            digits: line.digits,
          });
        }
      }
      for (const view of scriptViews) {
        if (!view.script.enabled) continue;
        for (const plot of view.plots) {
          values.push({
            title: plot.title,
            color: plot.color,
            value: lastValue(plot.values),
            format: "price",
          });
        }
      }
      return values;
    },
    [activeIndicatorViews, scriptViews],
  );

  const referencePrice =
    quote?.price ?? data?.regularMarketPrice ?? metrics.last ?? 100;
  const digits = priceDigits(symbol, referencePrice);
  const priceText = React.useCallback(
    (value: number) =>
      new Intl.NumberFormat("en-US", {
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
      }).format(value),
    [digits],
  );
  const formatValue = React.useCallback(
    (
      value: number | null | undefined,
      format: "price" | "plain" = "price",
      valueDigits?: number,
    ) => {
      if (value == null || !Number.isFinite(value)) return "—";
      if (format === "plain") return value.toFixed(valueDigits ?? 2);
      return priceText(value);
    },
    [priceText],
  );

  /* ------------------------- Dibujos del visor ------------------------- */

  const drawings = settings.chartDrawings[drawingsKey] ?? NO_DRAWINGS;
  const drawingsRef = React.useRef<Drawing[]>(drawings);
  React.useEffect(() => {
    drawingsRef.current = drawings;
  }, [drawings]);

  const applyDrawings = React.useCallback(
    (next: Drawing[]) => {
      onUpdateSettings((current) => {
        const chartDrawings = { ...current.chartDrawings };
        if (next.length > 0) chartDrawings[drawingsKey] = next;
        else delete chartDrawings[drawingsKey];
        return { chartDrawings };
      });
    },
    [drawingsKey, onUpdateSettings],
  );

  const handleCreateDrawing = React.useCallback(
    (drawing: Drawing) => {
      setUndoStack((stack) => [...stack.slice(-MAX_UNDO), drawingsRef.current]);
      setRedoStack([]);
      onUpdateSettings((current) => {
        const existing = current.chartDrawings[drawingsKey] ?? [];
        return {
          chartDrawings: {
            ...current.chartDrawings,
            [drawingsKey]: [...existing, drawing],
          },
        };
      });
    },
    [drawingsKey, onUpdateSettings],
  );

  const handleEraseDrawing = React.useCallback(
    (id: string) => {
      setUndoStack((stack) => [...stack.slice(-MAX_UNDO), drawingsRef.current]);
      setRedoStack([]);
      onUpdateSettings((current) => {
        const existing = current.chartDrawings[drawingsKey] ?? [];
        const next = existing.filter((drawing) => drawing.id !== id);
        const chartDrawings = { ...current.chartDrawings };
        if (next.length > 0) chartDrawings[drawingsKey] = next;
        else delete chartDrawings[drawingsKey];
        return { chartDrawings };
      });
    },
    [drawingsKey, onUpdateSettings],
  );

  const handleUndo = React.useCallback(() => {
    if (undoStack.length === 0) return;
    const previous = undoStack[undoStack.length - 1];
    setUndoStack(undoStack.slice(0, -1));
    setRedoStack((stack) => [...stack.slice(-MAX_UNDO), drawingsRef.current]);
    applyDrawings(previous);
  }, [undoStack, applyDrawings]);

  const handleRedo = React.useCallback(() => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setRedoStack(redoStack.slice(0, -1));
    setUndoStack((stack) => [...stack.slice(-MAX_UNDO), drawingsRef.current]);
    applyDrawings(next);
  }, [redoStack, applyDrawings]);

  const handleClearDrawings = React.useCallback(() => {
    if (drawingsRef.current.length === 0) return;
    setUndoStack((stack) => [...stack.slice(-MAX_UNDO), drawingsRef.current]);
    setRedoStack([]);
    applyDrawings([]);
  }, [applyDrawings]);

  React.useEffect(() => {
    setTool("cursor");
    setUndoStack([]);
    setRedoStack([]);
    setHover(null);
  }, [drawingsKey]);

  React.useEffect(() => {
    setHover(null);
  }, [symbol, interval, rangeKey]);

  // Atajos: Esc vuelve al cursor; Ctrl+Z / Ctrl+Y deshacen y rehacen dibujos.
  React.useEffect(() => {
    if (dialogOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (event.key === "Escape") {
        setTool("cursor");
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") {
        event.preventDefault();
        if (event.shiftKey) handleRedo();
        else handleUndo();
      } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "y") {
        event.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleUndo, handleRedo, dialogOpen]);

  /* ---------------------- Indicadores y scripts ---------------------- */

  const addIndicator = React.useCallback(
    (kind: IndicatorKind) => {
      onUpdateSettings((current) => ({
        indicators: [...current.indicators, defaultIndicator(kind, uid("ind"))],
      }));
    },
    [onUpdateSettings],
  );

  const removeIndicator = React.useCallback(
    (id: string) => {
      onUpdateSettings((current) => ({
        indicators: current.indicators.filter((item) => item.id !== id),
      }));
    },
    [onUpdateSettings],
  );

  const toggleIndicator = React.useCallback(
    (id: string) => {
      onUpdateSettings((current) => ({
        indicators: current.indicators.map((item) =>
          item.id === id ? { ...item, enabled: !item.enabled } : item,
        ),
      }));
    },
    [onUpdateSettings],
  );

  const setIndicatorParam = React.useCallback(
    (id: string, key: string, value: number) => {
      onUpdateSettings((current) => ({
        indicators: current.indicators.map((item) =>
          item.id === id
            ? { ...item, params: { ...item.params, [key]: value } }
            : item,
        ),
      }));
    },
    [onUpdateSettings],
  );

  const toggleScript = React.useCallback(
    (id: string) => {
      onUpdateSettings((current) => ({
        scripts: current.scripts.map((item) =>
          item.id === id ? { ...item, enabled: !item.enabled } : item,
        ),
      }));
    },
    [onUpdateSettings],
  );

  const deleteScript = React.useCallback(
    (id: string) => {
      onUpdateSettings((current) => ({
        scripts: current.scripts.filter((item) => item.id !== id),
      }));
    },
    [onUpdateSettings],
  );

  const saveScript = async () => {
    if (!scriptDraft) return;
    const scriptName = scriptDraft.name.trim();
    if (!scriptName) {
      setScriptError("Ponle un nombre al script.");
      return;
    }
    const source = scriptDraft.source;
    try {
      if (isWrunSource(source)) {
        const compiled = await compileWrun(source);
        runCompiledWrun(compiled, bars);
      } else {
        runScript(source, bars);
      }
    } catch (error) {
      setScriptError(error instanceof Error ? error.message : String(error));
      return;
    }
    const id = scriptDraft.id ?? uid("scr");
    onUpdateSettings((current) => {
      const exists = current.scripts.some((item) => item.id === id);
      const scripts = exists
        ? current.scripts.map((item) =>
            item.id === id ? { ...item, name: scriptName, source, enabled: true } : item,
          )
        : [...current.scripts, { id, name: scriptName, source, enabled: true }];
      return { scripts };
    });
    setScriptDraft(null);
    setScriptError(null);
  };

  const openIndicators = (tab: "indicators" | "scripts" = "indicators") => {
    setDialogTab(tab);
    setScriptDraft(null);
    setScriptError(null);
    setScriptWarnings([]);
    setPineDraft(null);
    setPineError(null);
    setDialogOpen(true);
  };

  const handleDialogOpenChange = (open: boolean) => {
    setDialogOpen(open);
    if (!open) {
      setScriptDraft(null);
      setScriptError(null);
      setScriptWarnings([]);
      setPineDraft(null);
      setPineError(null);
    }
  };

  const editScript = (script: ScriptConfig) => {
    setScriptDraft({ id: script.id, name: script.name, source: script.source });
    setScriptError(null);
    setScriptWarnings([]);
    setPineDraft(null);
    setDialogTab("scripts");
    setDialogOpen(true);
  };

  const installCatalogIndicator = (item: WrunCatalogItem) => {
    onUpdateSettings((current) => {
      if (current.scripts.some((script) => script.catalogId === item.id)) return {};
      return {
        scripts: [
          ...current.scripts,
          {
            id: uid("scr"),
            name: item.name,
            source: item.source,
            enabled: true,
            catalogId: item.id,
            origin: "catalog" as const,
          },
        ],
      };
    });
  };

  const uninstallCatalogIndicator = (catalogId: string) => {
    onUpdateSettings((current) => ({
      scripts: current.scripts.filter((script) => script.catalogId !== catalogId),
    }));
  };

  const convertPineDraft = () => {
    if (!pineDraft || !pineDraft.trim()) {
      setPineError("Pega el código Pine (open source) primero.");
      return;
    }
    try {
      const conversion = convertPineToWrun(pineDraft);
      setScriptDraft({
        id: null,
        name: conversion.title.slice(0, 60),
        source: conversion.source,
      });
      setScriptWarnings(conversion.warnings);
      setScriptError(null);
      setPineError(null);
      setPineDraft(null);
    } catch (error) {
      setPineError(error instanceof Error ? error.message : String(error));
    }
  };

  /* -------------------------- Datos derivados -------------------------- */

  const workspace = React.useMemo<ChartWorkspace | null>(() => {
    if (!data) return null;
    return {
      tool,
      drawings,
      indicators: settings.indicators,
      scripts: settings.scripts,
      scriptResults: scriptViews,
      formatPrice: priceText,
      onCreateDrawing: handleCreateDrawing,
      onEraseDrawing: handleEraseDrawing,
      onHover: setHover,
    };
  }, [
    data,
    tool,
    drawings,
    settings.indicators,
    settings.scripts,
    scriptViews,
    priceText,
    handleCreateDrawing,
    handleEraseDrawing,
  ]);

  const price = quote?.price ?? data?.regularMarketPrice ?? null;
  const previousClose = quote?.previousClose ?? data?.previousClose ?? null;
  const change =
    quote?.change ??
    (price != null && previousClose != null ? price - previousClose : null);
  const changePercent =
    quote?.changePercent ??
    (change != null && previousClose ? (change / previousClose) * 100 : null);
  const up = changePercent != null ? changePercent > 0 : null;
  const changeTone =
    changePercent == null || changePercent === 0
      ? "text-muted"
      : up
        ? "text-up"
        : "text-down";

  const legendBar: ChartHoverBarLike | null = hover?.bar ?? legendLiveBar;
  const lastStatic = bars[bars.length - 1];
  const legendPrev = hover
    ? hover.prevClose
    : lastStatic &&
        legendLiveBar &&
        timeKey(legendLiveBar.time) !== timeKey(lastStatic.time)
      ? lastStatic.close
      : bars.length > 1
        ? bars[bars.length - 2].close
        : null;
  const legendChangePercent =
    legendBar && legendPrev != null && legendPrev > 0
      ? ((legendBar.close - legendPrev) / legendPrev) * 100
      : null;
  const legendValues = hover?.values ?? fallbackLegendValues;
  const legendTone =
    legendBar == null
      ? "text-muted"
      : legendBar.close >= legendBar.open
        ? "text-up"
        : "text-down";

  const configuredCount =
    settings.indicators.filter((item) => item.enabled).length +
    settings.scripts.filter((item) => item.enabled).length;

  const selectTool = (next: DrawingTool) => {
    setTool((current) => (current === next && next !== "cursor" ? "cursor" : next));
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2.5 px-3 pb-3 pt-2.5">
      <header className="panel flex flex-wrap items-center gap-x-2 gap-y-2 px-3 py-2">
        <Button variant="ghost" size="sm" onClick={onClose} title="Volver al terminal">
          <ArrowLeft className="h-3.5 w-3.5" />
          Volver
        </Button>
        <span className="hidden h-6 w-px bg-line sm:block" />
        <div className="flex min-w-0 items-baseline gap-2">
          <span className="num text-[15px] font-semibold leading-none text-fg">
            {symbol}
          </span>
          <span className="max-w-[200px] truncate text-[11.5px] text-muted" title={name}>
            {name}
          </span>
        </div>
        <div className="flex items-baseline gap-2">
          <span className="num text-[13px] font-semibold leading-none text-fg">
            {formatQuotePrice(symbol, price)}
          </span>
          {changePercent != null ? (
            <span className={cn("num inline-flex items-center gap-0.5 text-[11.5px]", changeTone)}>
              {up ? (
                <ArrowUpRight className="h-3.5 w-3.5" />
              ) : (
                <ArrowDownRight className="h-3.5 w-3.5" />
              )}
              {change != null
                ? formatSignedMoney(change, price != null && price < 1 ? 4 : 2)
                : ""}
              {` (${formatSignedPercent(changePercent)})`}
            </span>
          ) : null}
        </div>

        <div className="ml-auto flex flex-wrap items-center justify-end gap-1.5">
          <div
            className="flex items-center rounded-[10px] border border-line bg-panel-2 p-0.5"
            role="group"
            aria-label="Intervalo de las velas"
          >
            {INTERVAL_BAR.map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => onInterval(item)}
                aria-pressed={item === selectedInterval}
                title={INTERVAL_LABELS[item]}
                className={cn(
                  "num h-7 min-w-[26px] rounded-[8px] px-1.5 text-[11px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20",
                  item === selectedInterval
                    ? "bg-brand/15 text-brand shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]"
                    : "text-muted hover:text-fg",
                )}
              >
                {INTERVAL_SHORT_LABELS[item]}
              </button>
            ))}
          </div>
          <div
            className="flex items-center rounded-[10px] border border-line bg-panel-2 p-0.5"
            role="group"
            aria-label="Rango temporal"
          >
            {RANGES.map((range) => (
              <button
                key={range.key}
                type="button"
                onClick={() => onRange(range.key)}
                aria-pressed={range.key === rangeKey}
                className={cn(
                  "h-7 rounded-[8px] px-2 text-[11.5px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20",
                  range.key === rangeKey
                    ? "bg-white/[0.09] text-fg shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]"
                    : "text-muted hover:text-fg",
                )}
              >
                {range.key}
              </button>
            ))}
          </div>
          <Button
            variant="ghost"
            size="icon"
            onClick={onRefresh}
            aria-label="Actualizar gráfico"
            title="Actualizar gráfico"
          >
            <RefreshCw className={cn("h-3.5 w-3.5", loading ? "animate-spin" : undefined)} />
          </Button>
          <Button
            variant="default"
            size="sm"
            onClick={() => openIndicators("indicators")}
            title="Indicadores y scripts"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            Indicadores
            {configuredCount > 0 ? (
              <span className="num rounded-full bg-brand/15 px-1.5 text-[10px] leading-4 text-brand">
                {configuredCount}
              </span>
            ) : null}
          </Button>
          <Button
            variant={metricsOpen ? "default" : "outline"}
            size="sm"
            onClick={() => setMetricsOpen((open) => !open)}
            aria-pressed={metricsOpen}
            title={metricsOpen ? "Ocultar métricas" : "Mostrar métricas"}
          >
            <Activity className="h-3.5 w-3.5" />
            Métricas
          </Button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 gap-2.5">
        <section className="panel relative flex min-h-0 min-w-0 flex-1 overflow-hidden">
          <div className="flex w-11 shrink-0 flex-col items-center gap-1 border-r border-line bg-panel-2/40 py-2">
            {TOOL_ITEMS.slice(0, 1).map((item) => (
              <ToolButton
                key={item.id}
                active={tool === item.id}
                onClick={() => selectTool(item.id)}
                label={item.label}
              >
                {item.icon}
              </ToolButton>
            ))}
            <div className="my-0.5 h-px w-6 bg-line" />
            {TOOL_ITEMS.slice(1).map((item) => (
              <ToolButton
                key={item.id}
                active={tool === item.id}
                onClick={() => selectTool(item.id)}
                label={item.label}
              >
                {item.icon}
              </ToolButton>
            ))}
            <div className="my-0.5 h-px w-6 bg-line" />
            <ToolButton
              onClick={handleUndo}
              disabled={undoStack.length === 0}
              label="Deshacer (Ctrl+Z)"
            >
              <Undo2 className="h-4 w-4" />
            </ToolButton>
            <ToolButton
              onClick={handleRedo}
              disabled={redoStack.length === 0}
              label="Rehacer (Ctrl+Y)"
            >
              <Redo2 className="h-4 w-4" />
            </ToolButton>
            <ToolButton
              onClick={handleClearDrawings}
              disabled={drawings.length === 0}
              label="Borrar todos los dibujos"
            >
              <Trash2 className="h-4 w-4" />
            </ToolButton>
          </div>

          <div className="relative min-h-0 min-w-0 flex-1">
            {error ? (
              <div className="flex h-full flex-col items-center justify-center gap-2.5 px-6 text-center">
                <span className="flex h-9 w-9 items-center justify-center rounded-full border border-down/25 bg-down/10">
                  <AlertTriangle className="h-4 w-4 text-down" />
                </span>
                <p className="text-[12.5px] font-medium text-fg">
                  No se pudo cargar el gráfico de {symbol}
                </p>
                <p className="max-w-[400px] break-words text-[11px] leading-relaxed text-muted">
                  {error}
                </p>
                <Button variant="default" size="sm" onClick={onRefresh} className="mt-1">
                  <RefreshCw className="h-3 w-3" />
                  Reintentar
                </Button>
              </div>
            ) : data ? (
              <PriceChart
                data={data}
                interval={interval}
                loading={loading}
                live={live}
                viewKey={`${symbol}|${rangeKey}|${interval}`}
                workspace={workspace}
              />
            ) : (
              <div className="flex h-full items-center justify-center gap-2 text-[12px] text-muted">
                <Loader2 className="h-4 w-4 animate-spin text-brand" />
                Cargando {symbol} · {rangeKey}…
              </div>
            )}

            {data && !error ? (
              <div className="pointer-events-none absolute left-3 top-2.5 z-10 max-w-[calc(100%-150px)]">
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-[11px] text-muted">
                  <span className="num text-[11.5px] font-semibold text-fg">{symbol}</span>
                  <span className="text-dim">·</span>
                  <span>{INTERVAL_LABELS[interval]}</span>
                  {legendBar ? (
                    <>
                      <span className="text-dim">·</span>
                      <span className="num text-[10.5px] text-muted">
                        {timeLabel(legendBar.time)}
                      </span>
                    </>
                  ) : null}
                </div>
                {legendBar ? (
                  <div className="mt-1 flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 text-[11px]">
                    {(
                      [
                        ["O", legendBar.open],
                        ["H", legendBar.high],
                        ["L", legendBar.low],
                        ["C", legendBar.close],
                      ] as const
                    ).map(([letter, value]) => (
                      <span key={letter} className="num whitespace-nowrap">
                        <span className="mr-1 text-[10px] uppercase tracking-[0.06em] text-dim">
                          {letter}
                        </span>
                        <span className={cn("font-medium", legendTone)}>
                          {priceText(value)}
                        </span>
                      </span>
                    ))}
                    {legendChangePercent != null ? (
                      <span
                        className={cn(
                          "num text-[11px] font-medium",
                          toneClass(legendChangePercent),
                        )}
                      >
                        {formatSignedPercent(legendChangePercent)}
                      </span>
                    ) : null}
                    <span className="num whitespace-nowrap">
                      <span className="mr-1 text-[10px] uppercase tracking-[0.06em] text-dim">
                        Vol
                      </span>
                      <span className="text-fg/80">{formatCompact(legendBar.volume)}</span>
                    </span>
                  </div>
                ) : null}
                {legendValues.length > 0 ? (
                  <div className="mt-1.5 flex max-w-[620px] flex-wrap gap-x-3 gap-y-0.5 text-[10.5px]">
                    {legendValues.map((entry, index) => (
                      <span
                        key={`${entry.title}-${index}`}
                        className="num inline-flex items-baseline gap-1 whitespace-nowrap"
                      >
                        <span style={{ color: entry.color }}>{entry.title}</span>
                        <span className="text-fg/85">
                          {formatValue(entry.value, entry.format, entry.digits)}
                        </span>
                      </span>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}

            {tool !== "cursor" && data && !error ? (
              <div className="pointer-events-none absolute bottom-9 left-1/2 z-10 -translate-x-1/2 whitespace-nowrap rounded-full border border-line bg-panel/90 px-3 py-1 text-[10.5px] text-muted shadow-[var(--shadow-panel)]">
                {TOOL_HINTS[tool]}
              </div>
            ) : null}
          </div>
        </section>

        {metricsOpen ? (
          <aside className="panel flex w-[300px] shrink-0 flex-col overflow-hidden">
            <div className="flex items-center justify-between border-b border-line px-3.5 py-2.5">
              <div className="flex items-center gap-2">
                <Activity className="h-3.5 w-3.5 text-brand" />
                <h2 className="text-[12px] font-semibold text-fg">Métricas</h2>
              </div>
              <button
                type="button"
                onClick={() => setMetricsOpen(false)}
                title="Ocultar métricas"
                aria-label="Ocultar métricas"
                className={ICON_BUTTON}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-3.5 py-3">
              <section>
                <h3 className="mb-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-dim">
                  Resumen del periodo · {rangeKey}
                </h3>
                <dl className="space-y-1.5">
                  <MetricRow
                    label="Último"
                    value={formatQuotePrice(symbol, live?.price ?? metrics.last)}
                  />
                  <MetricRow
                    label="Variación"
                    value={formatSignedPercent(metrics.changePercent)}
                    tone={toneClass(metrics.changePercent)}
                  />
                  <MetricRow
                    label="Cambio"
                    value={
                      metrics.change != null
                        ? formatSignedMoney(metrics.change, digits)
                        : "—"
                    }
                    tone={toneClass(metrics.change)}
                  />
                  <MetricRow
                    label="Apertura"
                    value={formatQuotePrice(symbol, metrics.open)}
                  />
                  <MetricRow
                    label="Máximo"
                    value={formatQuotePrice(symbol, metrics.high)}
                  />
                  <MetricRow
                    label="Mínimo"
                    value={formatQuotePrice(symbol, metrics.low)}
                  />
                  <MetricRow
                    label="Rango medio"
                    value={formatPercent(metrics.avgRangePercent, 2)}
                  />
                  <MetricRow
                    label="ATR (14)"
                    value={
                      metrics.atr != null
                        ? `${priceText(metrics.atr)} (${formatPercent(metrics.atrPercent, 1)})`
                        : "—"
                    }
                  />
                  <MetricRow
                    label="Volatilidad anual est."
                    value={formatPercent(metrics.volatility, 1)}
                  />
                  <MetricRow
                    label="Volumen total"
                    value={formatCompact(metrics.totalVolume)}
                  />
                  <MetricRow
                    label="Volumen medio"
                    value={formatCompact(metrics.avgVolume)}
                  />
                  <MetricRow label="Velas" value={String(metrics.bars)} />
                </dl>
              </section>

              <section>
                <div className="mb-2 flex items-center justify-between">
                  <h3 className="text-[10px] font-semibold uppercase tracking-[0.12em] text-dim">
                    Indicadores
                  </h3>
                  <button
                    type="button"
                    onClick={() => openIndicators("indicators")}
                    className="inline-flex items-center gap-1 rounded-[7px] px-1.5 py-0.5 text-[10.5px] font-medium text-brand transition-colors hover:bg-brand/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20"
                  >
                    <Plus className="h-3 w-3" />
                    Añadir
                  </button>
                </div>
                {activeIndicatorViews.length === 0 ? (
                  <p className="rounded-[10px] border border-dashed border-line px-3 py-3 text-[11px] leading-relaxed text-muted">
                    Sin indicadores activos. Añade EMA, Bollinger, RSI, MACD o VWAP desde el botón
                    Indicadores.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {activeIndicatorViews.map((view) => (
                      <div
                        key={view.config.id}
                        className="rounded-[10px] border border-line bg-panel-2/60 px-2.5 py-2"
                      >
                        <div className="flex items-center gap-1.5">
                          <span
                            className="h-2 w-2 shrink-0 rounded-full"
                            style={{ backgroundColor: view.lines[0]?.color ?? "#3B82F6" }}
                          />
                          <span className="min-w-0 flex-1 truncate text-[11.5px] font-medium text-fg">
                            {view.title}
                          </span>
                          {view.lines.length === 1 ? (
                            <span className="num text-[11px] text-fg/90">
                              {formatValue(
                                lastValue(view.lines[0].values),
                                view.lines[0].format,
                                view.lines[0].digits,
                              )}
                            </span>
                          ) : null}
                          <button
                            type="button"
                            onClick={() => toggleIndicator(view.config.id)}
                            title="Ocultar indicador"
                            aria-label="Ocultar indicador"
                            className={ICON_BUTTON}
                          >
                            <Eye className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => removeIndicator(view.config.id)}
                            title="Quitar indicador"
                            aria-label="Quitar indicador"
                            className={ICON_BUTTON}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        {view.lines.length > 1 ? (
                          <div className="mt-1.5 space-y-1 pl-3.5">
                            {view.lines.map((line) => (
                              <div
                                key={line.key}
                                className="flex items-baseline justify-between gap-2 text-[10.5px]"
                              >
                                <span className="truncate text-muted">{line.title}</span>
                                <span className="num shrink-0 text-fg/85">
                                  {formatValue(
                                    lastValue(line.values),
                                    line.format,
                                    line.digits,
                                  )}
                                </span>
                              </div>
                            ))}
                          </div>
                        ) : null}
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <section>
                <div className="mb-2 flex items-center justify-between">
                  <h3 className="text-[10px] font-semibold uppercase tracking-[0.12em] text-dim">
                    Scripts
                  </h3>
                  <button
                    type="button"
                    onClick={() => openIndicators("scripts")}
                    className="inline-flex items-center gap-1 rounded-[7px] px-1.5 py-0.5 text-[10.5px] font-medium text-brand transition-colors hover:bg-brand/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20"
                  >
                    <CodeXml className="h-3 w-3" />
                    Gestionar
                  </button>
                </div>
                {settings.scripts.length === 0 ? (
                  <p className="flex items-start gap-2 rounded-[10px] border border-dashed border-line px-3 py-3 text-[11px] leading-relaxed text-muted">
                    <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-dim" />
                    Escribe tus propios indicadores con el mini-lenguaje de scripts y se dibujarán
                    sobre el gráfico.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {scriptViews.map((view) => (
                      <div
                        key={view.script.id}
                        className="rounded-[10px] border border-line bg-panel-2/60 px-2.5 py-2"
                      >
                        <div className="flex items-center gap-1.5">
                          <span
                            className="h-2 w-2 shrink-0 rounded-full"
                            style={{
                              backgroundColor: view.plots[0]?.color ?? "#94A3B8",
                            }}
                          />
                          <span
                            className={cn(
                              "min-w-0 flex-1 truncate text-[11.5px] font-medium",
                              view.script.enabled ? "text-fg" : "text-muted",
                            )}
                          >
                            {view.script.name}
                          </span>
                          {view.script.enabled && view.plots.length === 1 && !view.error ? (
                            <span className="num text-[11px] text-fg/90">
                              {formatValue(lastValue(view.plots[0].values), "price")}
                            </span>
                          ) : null}
                          <button
                            type="button"
                            onClick={() => toggleScript(view.script.id)}
                            title={view.script.enabled ? "Ocultar script" : "Mostrar script"}
                            aria-label={view.script.enabled ? "Ocultar script" : "Mostrar script"}
                            className={ICON_BUTTON}
                          >
                            {view.script.enabled ? (
                              <Eye className="h-3.5 w-3.5" />
                            ) : (
                              <EyeOff className="h-3.5 w-3.5" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => editScript(view.script)}
                            title="Editar script"
                            aria-label="Editar script"
                            className={ICON_BUTTON}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        {!view.script.enabled ? (
                          <p className="mt-1 pl-3.5 text-[10.5px] text-dim">Oculto</p>
                        ) : view.error ? (
                          <p className="mt-1 break-words pl-3.5 text-[10.5px] leading-relaxed text-down">
                            {view.error}
                          </p>
                        ) : view.plots.length > 1 ? (
                          <div className="mt-1.5 space-y-1 pl-3.5">
                            {view.plots.map((plot, index) => (
                              <div
                                key={`${plot.title}-${index}`}
                                className="flex items-baseline justify-between gap-2 text-[10.5px]"
                              >
                                <span className="truncate" style={{ color: plot.color }}>
                                  {plot.title}
                                </span>
                                <span className="num shrink-0 text-fg/85">
                                  {formatValue(lastValue(plot.values), "price")}
                                </span>
                              </div>
                            ))}
                          </div>
                        ) : null}
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          </aside>
        ) : null}
      </div>

      <Dialog open={dialogOpen} onOpenChange={handleDialogOpenChange}>
        <DialogContent className="max-w-[680px] p-0" showClose>
          <DialogHeader className="pb-2 pr-10">
            <DialogTitle>Indicadores y scripts</DialogTitle>
            <DialogDescription>
              Añade indicadores técnicos, ajusta sus parámetros o escribe tus propias fórmulas.
            </DialogDescription>
          </DialogHeader>
          <Tabs
            value={dialogTab}
            onValueChange={(value) => setDialogTab(value as "indicators" | "scripts")}
            className="flex min-h-0 flex-col"
          >
            <div className="px-5 pb-3">
              <TabsList>
                <TabsTrigger value="indicators">
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  Indicadores
                </TabsTrigger>
                <TabsTrigger value="scripts">
                  <CodeXml className="h-3.5 w-3.5" />
                  Scripts
                </TabsTrigger>
              </TabsList>
            </div>

            <div className="max-h-[min(62vh,540px)] min-h-0 overflow-y-auto border-t border-line">
              <TabsContent value="indicators">
                <div className="space-y-4 px-5 py-3.5">
                  {settings.indicators.length > 0 ? (
                    <section>
                      <h4 className="mb-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-dim">
                        Activos
                      </h4>
                      <div className="space-y-1.5">
                        {settings.indicators.map((config) => {
                          const meta = indicatorMeta(config.kind);
                          return (
                            <div
                              key={config.id}
                              className="flex flex-wrap items-center gap-2 rounded-[10px] border border-line bg-panel-2/60 px-3 py-2"
                            >
                              <button
                                type="button"
                                onClick={() => toggleIndicator(config.id)}
                                title={config.enabled ? "Ocultar indicador" : "Mostrar indicador"}
                                aria-label={
                                  config.enabled ? "Ocultar indicador" : "Mostrar indicador"
                                }
                                className={ICON_BUTTON}
                              >
                                {config.enabled ? (
                                  <Eye className="h-3.5 w-3.5" />
                                ) : (
                                  <EyeOff className="h-3.5 w-3.5" />
                                )}
                              </button>
                              <span
                                className={cn(
                                  "min-w-0 flex-1 truncate text-[12px] font-medium",
                                  config.enabled ? "text-fg" : "text-muted",
                                )}
                              >
                                {indicatorTitle(config)}
                              </span>
                              <span className="hidden text-[10px] text-dim sm:inline">
                                {meta.name}
                              </span>
                              {meta.params.map((param) => (
                                <label
                                  key={param.key}
                                  className="flex items-center gap-1.5 text-[10.5px] text-muted"
                                >
                                  {param.label}
                                  <ParamInput
                                    value={config.params[param.key] ?? param.default}
                                    param={param}
                                    onChange={(value) =>
                                      setIndicatorParam(config.id, param.key, value)
                                    }
                                  />
                                </label>
                              ))}
                              <button
                                type="button"
                                onClick={() => removeIndicator(config.id)}
                                title="Quitar indicador"
                                aria-label="Quitar indicador"
                                className={ICON_BUTTON}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </section>
                  ) : null}

                  <section>
                    <h4 className="mb-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-dim">
                      Catálogo
                    </h4>
                    <div className="space-y-1.5">
                      {INDICATOR_META.map((meta) => (
                        <div
                          key={meta.kind}
                          className="flex items-start gap-3 rounded-[10px] border border-line bg-panel-2/40 px-3 py-2.5"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-[12px] font-medium text-fg">{meta.name}</span>
                              <Badge variant="neutral">{meta.short}</Badge>
                              {meta.pane ? <Badge variant="neutral">Panel aparte</Badge> : null}
                            </div>
                            <p className="mt-0.5 text-[11px] leading-relaxed text-muted">
                              {meta.description}
                            </p>
                          </div>
                          <Button
                            variant="default"
                            size="sm"
                            onClick={() => addIndicator(meta.kind)}
                          >
                            <Plus className="h-3 w-3" />
                            Añadir
                          </Button>
                        </div>
                      ))}
                    </div>
                  </section>
                </div>
              </TabsContent>

              <TabsContent value="scripts">
                {scriptDraft ? (
                  <div className="space-y-3 px-5 py-3.5">
                    <div className="flex items-center gap-2">
                      <label htmlFor="script-name" className="w-16 shrink-0 text-[11px] text-muted">
                        Nombre
                      </label>
                      <Input
                        id="script-name"
                        value={scriptDraft.name}
                        maxLength={60}
                        placeholder="Mi indicador"
                        onChange={(event) =>
                          setScriptDraft({ ...scriptDraft, name: event.target.value })
                        }
                        className="h-8 text-[12px]"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="script-source"
                        className="mb-1.5 block text-[11px] text-muted"
                      >
                        Código del script
                      </label>
                      <textarea
                        id="script-source"
                        value={scriptDraft.source}
                        rows={11}
                        spellCheck={false}
                        onChange={(event) => {
                          setScriptDraft({ ...scriptDraft, source: event.target.value });
                          setScriptError(null);
                        }}
                        className="num w-full resize-y rounded-[10px] border border-line bg-panel-2 px-3 py-2.5 text-[11.5px] leading-relaxed text-fg outline-none transition-colors placeholder:text-dim focus-visible:border-white/20 focus-visible:ring-2 focus-visible:ring-white/10"
                      />
                    </div>
                    {scriptWarnings.length > 0 ? (
                      <div className="rounded-[10px] border border-[#F59E0B]/25 bg-[#F59E0B]/[0.08] px-3 py-2 text-[10.5px] leading-relaxed text-[#FCD34D]">
                        <p className="mb-1 font-medium text-[#FDE68A]">
                          Conversión desde Pine con avisos
                        </p>
                        <ul className="list-inside list-disc space-y-0.5">
                          {scriptWarnings.map((warning, index) => (
                            <li key={index}>{warning}</li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                    {scriptError ? (
                      <div className="rounded-[10px] border border-down/25 bg-down/10 px-3 py-2 text-[11px] leading-relaxed text-down">
                        {scriptError}
                      </div>
                    ) : null}
                    <div className="rounded-[10px] border border-line bg-panel-2/40 px-3 py-2.5 text-[10.5px] leading-relaxed text-muted">
                      <p className="font-medium text-fg/85">
                        wrun-ts: sintaxis TypeScript (AssemblyScript) compilada a WebAssembly y
                        ejecutada vela a vela en tu navegador, el mismo esquema que openmarket.xyz
                      </p>
                      <p className="mt-1">
                        <span className="text-fg/80">Declaraciones:</span>{" "}
                        <span className="num text-fg/80">//@lang=wrun-ts</span> arriba,{" "}
                        <span className="num text-fg/80">param("periodo", 20)</span> y{" "}
                        <span className="num text-fg/80">
                          output("sma", line, overlay, {"{"} color: "#2563eb", description: "SMA"{" "}
                          {"}"})
                        </span>{" "}
                        (máx. 8 outputs). Generan <span className="num text-fg/80">p_periodo()</span>{" "}
                        y <span className="num text-fg/80">out_sma(valor)</span>.
                      </p>
                      <p>
                        <span className="text-fg/80">Hooks:</span> variables de módulo (estado
                        entre velas), <span className="num text-fg/80">onStart()</span> una vez y{" "}
                        <span className="num text-fg/80">onBar()</span> por vela. Lee{" "}
                        <span className="num text-fg/80">bar.open()</span>,{" "}
                        <span className="num text-fg/80">bar.high()</span>,{" "}
                        <span className="num text-fg/80">bar.low()</span>,{" "}
                        <span className="num text-fg/80">bar.close()</span>,{" "}
                        <span className="num text-fg/80">bar.volume()</span>,{" "}
                        <span className="num text-fg/80">bar.time()</span>,{" "}
                        <span className="num text-fg/80">bar.index()</span>,{" "}
                        <span className="num text-fg/80">bar.isLast()</span>,{" "}
                        <span className="num text-fg/80">bar.count()</span> y{" "}
                        <span className="num text-fg/80">bar.isClosed()</span>. Los números son{" "}
                        <span className="num text-fg/80">f64</span> (escribe 1.0) y los periodos{" "}
                        <span className="num text-fg/80">i32</span> (usa{" "}
                        <span className="num text-fg/80">i32(p_periodo())</span>).
                      </p>
                      <p>
                        <span className="text-fg/80">Kit TA:</span> Sma, Ema, Rma, Wma, Hma, Vwma,
                        Rsi, Stdev, Variance, Zscore, Bb, Keltner, Donchian, Macd, Atr, Tr, Highest,
                        Lowest, Cross, Change, Mom, Roc, Sum, Cum, Fixnan, más{" "}
                        <span className="num text-fg/80">Math.*</span>,{" "}
                        <span className="num text-fg/80">isNaN(x)</span> y{" "}
                        <span className="num text-fg/80">nz(x, respaldo)</span>. Cada clase se crea{" "}
                        en <span className="num text-fg/80">onStart()</span> y se actualiza con{" "}
                        <span className="num text-fg/80">.update(...)</span> una vez por vela;
                        devuelve NaN durante el calentamiento.
                      </p>
                      <p>
                        <span className="text-fg/80">Dibujar:</span> escribe{" "}
                        <span className="num text-fg/80">out_nombre(valor)</span> en{" "}
                        <span className="num text-fg/80">onBar()</span>; si no lo escribes en una
                        vela, esa vela queda vacía. Los scripts antiguos del mini-lenguaje siguen
                        funcionando.
                      </p>
                    </div>
                    <div className="flex justify-end gap-2">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setScriptDraft(null);
                          setScriptError(null);
                          setScriptWarnings([]);
                        }}
                      >
                        Cancelar
                      </Button>
                      <Button variant="primary" size="sm" onClick={saveScript}>
                        <Check className="h-3.5 w-3.5" />
                        Guardar y activar
                      </Button>
                    </div>
                  </div>
                ) : pineDraft !== null ? (
                  <div className="space-y-3 px-5 py-3.5">
                    <div>
                      <p className="text-[12px] font-medium text-fg">Convertir desde Pine Script</p>
                      <p className="mt-1 text-[11px] leading-relaxed text-muted">
                        Pega un indicador open source de TradingView (con su código visible) y lo
                        traducimos a wrun-ts. Se convierten <span className="num text-fg/80">input.*</span>,{" "}
                        <span className="num text-fg/80">ta.sma/ema/rsi/atr/crossover…</span>,{" "}
                        <span className="num text-fg/80">plot()</span>,{" "}
                        <span className="num text-fg/80">hline()</span> y colores; lo demás se avisa
                        y se omite. No se descargan scripts de TradingView.
                      </p>
                    </div>
                    <textarea
                      id="pine-source"
                      value={pineDraft}
                      rows={11}
                      spellCheck={false}
                      onChange={(event) => {
                        setPineDraft(event.target.value);
                        setPineError(null);
                      }}
                      placeholder={WRUN_TEMPLATE_PINE}
                      className="num w-full resize-y rounded-[10px] border border-line bg-panel-2 px-3 py-2.5 text-[11.5px] leading-relaxed text-fg outline-none transition-colors placeholder:text-dim focus-visible:border-white/20 focus-visible:ring-2 focus-visible:ring-white/10"
                    />
                    {pineError ? (
                      <div className="rounded-[10px] border border-down/25 bg-down/10 px-3 py-2 text-[11px] leading-relaxed text-down">
                        {pineError}
                      </div>
                    ) : null}
                    <div className="flex justify-end gap-2">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setPineDraft(null);
                          setPineError(null);
                        }}
                      >
                        Cancelar
                      </Button>
                      <Button variant="primary" size="sm" onClick={convertPineDraft}>
                        <Check className="h-3.5 w-3.5" />
                        Convertir a wrun-ts
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3 px-5 py-3.5">
                    <div className="flex items-center justify-between gap-3">
                      <p className="text-[11px] leading-relaxed text-muted">
                        Escribe indicadores en wrun-ts (TypeScript compilado a WebAssembly, el
                        mismo esquema que openmarket.xyz). Se guardan con tus preferencias y se
                        dibujan sobre el precio.
                      </p>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            setPineDraft(WRUN_TEMPLATE_PINE);
                            setPineError(null);
                            setScriptDraft(null);
                          }}
                        >
                          Desde Pine
                        </Button>
                        <Button
                          variant="default"
                          size="sm"
                          onClick={() => {
                            setScriptDraft({ id: null, name: "", source: WRUN_TEMPLATE });
                            setScriptError(null);
                            setScriptWarnings([]);
                          }}
                        >
                          <Plus className="h-3 w-3" />
                          Nuevo script
                        </Button>
                      </div>
                    </div>
                    {settings.scripts.length === 0 ? (
                      <div className="rounded-[10px] border border-dashed border-line px-4 py-6 text-center text-[11.5px] text-muted">
                        Aún no tienes scripts. Crea uno y aparecerá en el gráfico y en el panel de
                        métricas.
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        {settings.scripts.map((script) => {
                          const view = scriptViews.find(
                            (item) => item.script.id === script.id,
                          );
                          return (
                            <div
                              key={script.id}
                              className="flex items-center gap-2 rounded-[10px] border border-line bg-panel-2/60 px-3 py-2"
                            >
                              <button
                                type="button"
                                onClick={() => toggleScript(script.id)}
                                title={script.enabled ? "Ocultar script" : "Mostrar script"}
                                aria-label={
                                  script.enabled ? "Ocultar script" : "Mostrar script"
                                }
                                className={ICON_BUTTON}
                              >
                                {script.enabled ? (
                                  <Eye className="h-3.5 w-3.5" />
                                ) : (
                                  <EyeOff className="h-3.5 w-3.5" />
                                )}
                              </button>
                              <div className="min-w-0 flex-1">
                                <p
                                  className={cn(
                                    "truncate text-[12px] font-medium",
                                    script.enabled ? "text-fg" : "text-muted",
                                  )}
                                >
                                  {script.name}
                                </p>
                                <p
                                  className={cn(
                                    "truncate text-[10.5px]",
                                    view?.error ? "text-down" : "text-muted",
                                  )}
                                >
                                  {view?.error
                                    ? view.error
                                    : view
                                      ? view.pending
                                        ? "Compilando a WebAssembly…"
                                        : `${view.plots.length} ${
                                            view.plots.length === 1 ? "serie" : "series"
                                          } · ${view.plots.map((plot) => plot.title).join(", ")}`
                                      : "—"}
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={() => editScript(script)}
                                title="Editar script"
                                aria-label="Editar script"
                                className={ICON_BUTTON}
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => deleteScript(script.id)}
                                title="Eliminar script"
                                aria-label="Eliminar script"
                                className={ICON_BUTTON}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                    <div className="border-t border-line pt-3">
                      <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-muted">
                        Biblioteca
                      </p>
                      <p className="mt-1 text-[10.5px] leading-relaxed text-muted">
                        Indicadores propios en wrun-ts listos para usar. Instálalos o quítalos
                        cuando quieras; quedan guardados en tus scripts.
                      </p>
                      <div className="mt-2 space-y-1.5">
                        {WRUN_CATALOG.map((item) => {
                          const installed = settings.scripts.some(
                            (script) => script.catalogId === item.id,
                          );
                          return (
                            <div
                              key={item.id}
                              className="flex items-center gap-2 rounded-[10px] border border-line bg-panel-2/40 px-3 py-2"
                            >
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-[12px] font-medium text-fg">
                                  {item.name}
                                </p>
                                <p className="truncate text-[10.5px] text-muted">
                                  {item.description}
                                </p>
                              </div>
                              <Button
                                variant={installed ? "ghost" : "default"}
                                size="sm"
                                onClick={() =>
                                  installed
                                    ? uninstallCatalogIndicator(item.id)
                                    : installCatalogIndicator(item)
                                }
                              >
                                {installed ? (
                                  <>
                                    <Trash2 className="h-3 w-3" />
                                    Quitar
                                  </>
                                ) : (
                                  <>
                                    <Plus className="h-3 w-3" />
                                    Instalar
                                  </>
                                )}
                              </Button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}
              </TabsContent>
            </div>
          </Tabs>
        </DialogContent>
      </Dialog>
    </div>
  );
}

interface ChartHoverBarLike {
  time: Time;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}
