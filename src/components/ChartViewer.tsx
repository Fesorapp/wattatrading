import * as React from "react";
import {
  Activity,
  AlertTriangle,
  ArrowDownRight,
  ArrowLeft,
  ArrowUpRight,
  BarChart3,
  Bell,
  BellRing,
  Calculator,
  CalendarDays,
  Camera,
  CandlestickChart,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  CodeXml,
  Copy,
  Crosshair,
  Database,
  Eraser,
  Eye,
  EyeOff,
  GitCompareArrows,
  ImageDown,
  Info,
  Layers,
  LayoutTemplate,
  Loader2,
  Lock,
  LockOpen,
  Magnet,
  MessageSquare,
  Minus,
  MoreHorizontal,
  MousePointer2,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PenLine,
  Pencil,
  Pin,
  Plus,
  Redo2,
  RefreshCw,
  RotateCcw,
  Rows3,
  Search,
  SeparatorVertical,
  Share2,
  Settings as SettingsIcon,
  Settings2,
  Shapes,
  SlidersHorizontal,
  Square,
  Star,
  Target,
  Timer,
  Trash2,
  TrendingUp,
  Undo2,
  X,
} from "lucide-react";
import { AlertEditorDialog } from "@/components/AlertEditorDialog";
import { AlertsPanel } from "@/components/AlertsPanel";
import { CalendarPanel } from "@/components/CalendarPanel";
import { WindowControls } from "@/components/TitleBar";
import { ResizeHandle } from "@/components/ResizeHandle";
import { IndicatorParamInput } from "@/components/IndicatorParamInput";
import { IndicatorSettingsWindow } from "@/components/IndicatorSettingsWindow";
import { MAX_ALERTS, createAlertRule } from "@/lib/alerts";
import type { StreamStatus } from "@/lib/binanceStream";
import {
  initialChartReplay,
  reanchorChartReplay,
  seekChartReplay,
  setChartReplaySpeed,
  sliceBarsForReplay,
  startChartReplay,
  stepChartReplay,
  stopChartReplay,
  togglePlayChartReplay,
  type ChartReplayState,
} from "@/lib/chartReplay";
import { ChartReplayBar } from "@/components/ChartReplayBar";
import { OrderBookPanel } from "@/components/OrderBookPanel";
import { DataExplorer } from "@/components/DataExplorer";
import { PositionSizeDialog } from "@/components/PositionSizeDialog";
import {
  PriceChart,
  type ChartHoverInfo,
  type ChartWorkspace,
  type DrawingTool,
  type IndicatorPaneLayout,
  type PriceChartHandle,
  type VisibleBarRange,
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
import type { BridgeDialogRequest } from "@/lib/bridge";
import { prepareBars, timeKey, timeLabel, type ChartBar } from "@/lib/chartTime";
import { drawingPointCount, isAnnotationKind } from "@/lib/drawings";
import {
  formatCompact,
  formatDateTime,
  formatPercent,
  formatQuotePrice,
  formatSignedPercent,
  formatSignedQuoteChange,
  priceDigits,
  toneClass,
} from "@/lib/format";
import {
  INDICATOR_CATEGORIES,
  INDICATOR_META,
  computeIndicator,
  computeMetrics,
  defaultIndicator,
  indicatorMeta,
  indicatorStatus,
  indicatorTitle,
  lastValue,
  type LineSpec,
} from "@/lib/indicators";
import { applyLiveTick, type LiveTick } from "@/lib/live";
import {
  INTERVAL_BAR,
  INTERVAL_LABELS,
  INTERVAL_SECONDS,
  INTERVAL_SHORT_LABELS,
  SECTIONS,
  normalizeWatchSection,
} from "@/lib/market";
import { intervalsForSymbol, prettySymbol } from "@/lib/catalog";
import { isMobilePlatform } from "@/lib/platform";
import { runScript } from "@/lib/script";
import {
  WRUN_CATALOG,
  WRUN_CATALOG_CATEGORIES,
  type WrunCatalogItem,
} from "@/lib/wrun/catalog";
import { compileWrun } from "@/lib/wrun/compiler";
import { convertPineToWrun } from "@/lib/wrun/pine";
import { runWrun } from "@/lib/wrun/runtime";
import { isWrunSource, parseWrunSource, type WrunMeta } from "@/lib/wrun/source";
import {
  WRUN_STRATEGY_TEMPLATE,
  WRUN_TEMPLATE,
  WRUN_TEMPLATE_PINE,
} from "@/lib/wrun/template";
import { useScriptResults, type ScriptView } from "@/lib/wrun/useScriptResults";
import { DEFAULT_ALERT_CHANNELS, uid } from "@/lib/trading";
import type {
  AlertChannelSettings,
  AlertLogEntry,
  AlertRule,
  Candle,
  ChartDisplaySettings,
  ChartResponse,
  ChartTemplate,
  ChartTimezoneMode,
  ChartType,
  Drawing,
  DrawingKind,
  IndicatorConfig,
  IndicatorKind,
  IndicatorTemplate,
  IntervalKey,
  PriceScaleMode,
  Quote,
  RangeKey,
  ScriptConfig,
  ToastTone,
  WatchItem,
  Settings,
} from "@/lib/types";
import { cn } from "@/lib/utils";
import type { Time } from "lightweight-charts";

const NO_DRAWINGS: Drawing[] = [];
const MAX_UNDO = 50;
const MAX_INDICATOR_TEMPLATES = 30;
const MAX_CHART_TEMPLATES = 30;
const CHART_TABS_KEY = "wata:chart-tabs:v1";

type RightDockId = "notifications" | "alerts" | "calendar" | "metrics";

const RIGHT_DOCK_ITEMS: Array<{
  id: RightDockId;
  label: string;
  icon: typeof Bell;
}> = [
  { id: "notifications", label: "Notificaciones", icon: Bell },
  { id: "alerts", label: "Alertas", icon: BellRing },
  { id: "calendar", label: "Calendario", icon: CalendarDays },
  { id: "metrics", label: "Métricas", icon: Activity },
];

function notificationAge(at: number): string {
  if (!Number.isFinite(at)) return "";
  const diff = Math.max(0, Date.now() - at);
  if (diff < 60_000) return "ahora";
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 60) return `hace ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `hace ${hours} h`;
  return formatDateTime(at);
}

interface ChartTab {
  id: string;
  symbol: string;
  interval: IntervalKey;
}

function loadChartTabsState(
  symbol: string,
  interval: IntervalKey,
): { tabs: ChartTab[]; activeId: string } {
  try {
    const raw = window.localStorage.getItem(CHART_TABS_KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      const record = parsed && typeof parsed === "object"
        ? (parsed as { tabs?: unknown; activeId?: unknown })
        : null;
      if (record && Array.isArray(record.tabs)) {
        const tabs = record.tabs
          .filter(
            (item): item is ChartTab =>
              Boolean(item) &&
              typeof item === "object" &&
              typeof (item as { id?: unknown }).id === "string" &&
              typeof (item as { symbol?: unknown }).symbol === "string" &&
              typeof (item as { interval?: unknown }).interval === "string" &&
              INTERVAL_BAR.includes((item as { interval: IntervalKey }).interval),
          )
          .slice(0, 8)
          .map((item) => ({ ...item, symbol: item.symbol.toUpperCase() }));
        if (tabs.length > 0) {
          const existing =
            tabs.find((tab) => tab.symbol === symbol) ??
            tabs.find((tab) => tab.id === record.activeId);
          if (existing) {
            return {
              tabs: tabs.map((tab) =>
                tab.id === existing.id ? { ...tab, interval } : tab,
              ),
              activeId: existing.id,
            };
          }
          const id = uid("tab");
          return {
            tabs: [...tabs, { id, symbol, interval }].slice(-8),
            activeId: id,
          };
        }
      }
    }
  } catch {
    /* Almacenamiento no disponible: se usan pestañas en memoria. */
  }
  const id = uid("tab");
  return { tabs: [{ id, symbol, interval }], activeId: id };
}

function cloneIndicators(list: IndicatorConfig[]): IndicatorConfig[] {
  return list.map((item) => ({ ...item, params: { ...item.params } }));
}

function cloneDrawings(list: Drawing[]): Drawing[] {
  return list.map((item) => ({
    ...item,
    points: item.points.map((point) => ({
      ...point,
      time:
        point.time && typeof point.time === "object"
          ? { ...(point.time as { year: number; month: number; day: number }) }
          : point.time,
    })),
  }));
}

/** Apila una instantánea de dibujos respetando el límite de deshacer. */
function pushSnapshot(stack: Drawing[][], snapshot: Drawing[]): Drawing[][] {
  const next = [...stack, snapshot];
  return next.length > MAX_UNDO ? next.slice(next.length - MAX_UNDO) : next;
}
const CHART_TYPE_OPTIONS: Array<{ id: ChartType; label: string }> = [
  { id: "candles", label: "Velas" },
  { id: "hollow", label: "Velas huecas" },
  { id: "heikin_ashi", label: "Heikin Ashi" },
  { id: "bars", label: "Barras OHLC" },
  { id: "hlc", label: "Barras HLC" },
  { id: "line", label: "Línea" },
  { id: "line_markers", label: "Línea con puntos" },
  { id: "step", label: "Escalera" },
  { id: "area", label: "Área" },
  { id: "baseline", label: "Línea base" },
  { id: "columns", label: "Columnas" },
];
const SCALE_MODE_OPTIONS: Array<{ id: PriceScaleMode; label: string }> = [
  { id: "auto", label: "Auto" },
  { id: "log", label: "Log" },
  { id: "percent", label: "%" },
  { id: "indexed", label: "100" },
];
const TIMEZONE_OPTIONS: Array<{ id: ChartTimezoneMode; label: string }> = [
  { id: "exchange", label: "Bolsa" },
  { id: "local", label: "Local" },
  { id: "utc", label: "UTC" },
];
const DISPLAY_TOGGLES: Array<{ key: keyof ChartDisplaySettings; label: string }> = [
  { key: "showVolume", label: "Volumen" },
  { key: "showGrid", label: "Cuadrícula" },
  { key: "showEvents", label: "Eventos D / S / R / N" },
  { key: "extendedHours", label: "Horario extendido" },
  { key: "totalReturn", label: "Retorno total (TR)" },
  { key: "autoLevels", label: "Niveles automáticos" },
  { key: "invertScale", label: "Invertir escala" },
  { key: "showCountdown", label: "Cuenta atrás" },
];
const ICON_BUTTON =
  "inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] text-muted transition-colors duration-150 hover:bg-white/[0.06] hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 disabled:pointer-events-none disabled:opacity-30 max-lg:h-8 max-lg:w-8";
const MORE_ACTION_ROW =
  "flex w-full items-center gap-3 rounded-[10px] px-2.5 py-2.5 text-left text-[12.5px] font-medium text-fg/90 transition-colors active:bg-white/[0.07] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20";

function toolIcon(Icon: React.ComponentType<{ className?: string }>): React.ReactNode {
  return <Icon className="h-4 w-4" />;
}

interface ToolDef {
  id: DrawingKind;
  label: string;
  icon: React.ReactNode;
}

interface ToolGroup {
  id: string;
  label: string;
  icon: React.ReactNode;
  items: ToolDef[];
}

const CURSOR_TOOL: { id: DrawingTool; label: string; icon: React.ReactNode } = {
  id: "cursor",
  label: "Cursor · arrastrar y hacer zoom",
  icon: toolIcon(MousePointer2),
};

const ERASER_TOOL: { id: DrawingTool; label: string; icon: React.ReactNode } = {
  id: "eraser",
  label: "Borrador · clic sobre un dibujo",
  icon: toolIcon(Eraser),
};

const TOOL_GROUPS: ToolGroup[] = [
  {
    id: "lines",
    label: "Líneas",
    icon: toolIcon(TrendingUp),
    items: [
      { id: "trend", label: "Línea de tendencia", icon: toolIcon(TrendingUp) },
      { id: "linear_pencil", label: "Lápiz lineal", icon: toolIcon(PenLine) },
      { id: "divergence", label: "Línea de divergencia", icon: toolIcon(GitCompareArrows) },
      { id: "ray", label: "Rayo", icon: toolIcon(TrendingUp) },
      { id: "extended", label: "Línea extendida", icon: toolIcon(TrendingUp) },
      { id: "arrow", label: "Flecha", icon: toolIcon(ArrowUpRight) },
      { id: "info_line", label: "Línea de información", icon: toolIcon(Info) },
      { id: "trend_angle", label: "Ángulo de tendencia", icon: toolIcon(Info) },
      { id: "horizontal", label: "Línea horizontal", icon: toolIcon(Minus) },
      { id: "horizontal_ray", label: "Rayo horizontal", icon: toolIcon(Minus) },
      { id: "vertical", label: "Línea vertical", icon: toolIcon(SeparatorVertical) },
      { id: "crossline", label: "Línea cruz", icon: toolIcon(Crosshair) },
    ],
  },
  {
    id: "channels",
    label: "Canales",
    icon: toolIcon(Layers),
    items: [
      { id: "parallel_channel", label: "Canal paralelo", icon: toolIcon(Layers) },
      { id: "regression", label: "Canal de regresión lineal", icon: toolIcon(Layers) },
      { id: "flat_top_bottom", label: "Techos y suelos planos", icon: toolIcon(Layers) },
      { id: "disjoint_channel", label: "Canal disjunto", icon: toolIcon(Layers) },
      { id: "anchored_vwap", label: "VWAP anclado", icon: toolIcon(Activity) },
    ],
  },
  {
    id: "fib",
    label: "Fibonacci y Gann",
    icon: toolIcon(Rows3),
    items: [
      { id: "fib", label: "Retroceso de Fibonacci", icon: toolIcon(Rows3) },
      { id: "fib_extension", label: "Extensión de Fibonacci", icon: toolIcon(Rows3) },
      { id: "fib_channel", label: "Canal de Fibonacci", icon: toolIcon(Rows3) },
      { id: "fib_time_zone", label: "Zona de tiempo de Fibonacci", icon: toolIcon(Rows3) },
      { id: "fib_fan", label: "Abanico de Fibonacci", icon: toolIcon(Rows3) },
      { id: "fib_time", label: "Tiempo de Fibonacci", icon: toolIcon(Rows3) },
      { id: "fib_circles", label: "Círculos de Fibonacci", icon: toolIcon(Rows3) },
      { id: "fib_arcs", label: "Arcos de Fibonacci", icon: toolIcon(Rows3) },
      { id: "fib_wedge", label: "Cuña de Fibonacci", icon: toolIcon(Rows3) },
      { id: "fib_spiral", label: "Espiral de Fibonacci", icon: toolIcon(Rows3) },
      { id: "pitchfan", label: "Abanico de horquilla", icon: toolIcon(Crosshair) },
      { id: "gann_box", label: "Caja de Gann", icon: toolIcon(Square) },
      { id: "gann_square", label: "Cuadrado de Gann", icon: toolIcon(Square) },
      { id: "gann_fan", label: "Abanico de Gann", icon: toolIcon(Square) },
    ],
  },
  {
    id: "pitchfork",
    label: "Horquillas",
    icon: toolIcon(Crosshair),
    items: [
      { id: "pitchfork", label: "Horquilla", icon: toolIcon(Crosshair) },
      { id: "schiff", label: "Horquilla de Schiff", icon: toolIcon(Crosshair) },
      { id: "schiff_mod", label: "Horquilla de Schiff modificada", icon: toolIcon(Crosshair) },
      { id: "pitchfork_inside", label: "Horquilla interior", icon: toolIcon(Crosshair) },
    ],
  },
  {
    id: "shapes",
    label: "Formas",
    icon: toolIcon(Shapes),
    items: [
      { id: "rect", label: "Rectángulo", icon: toolIcon(Square) },
      { id: "circle", label: "Círculo", icon: toolIcon(Shapes) },
      { id: "ellipse", label: "Elipse", icon: toolIcon(Shapes) },
      { id: "triangle", label: "Triángulo", icon: toolIcon(Shapes) },
      { id: "polyline", label: "Polilínea", icon: toolIcon(Shapes) },
      { id: "brush", label: "Pincel", icon: toolIcon(Pencil) },
      { id: "highlighter", label: "Resaltador", icon: toolIcon(Pencil) },
      { id: "curve", label: "Curva", icon: toolIcon(Shapes) },
      { id: "arc", label: "Arco", icon: toolIcon(Shapes) },
      { id: "rotated_rect", label: "Rectángulo girado", icon: toolIcon(Shapes) },
    ],
  },
  {
    id: "annotations",
    label: "Anotaciones",
    icon: toolIcon(MessageSquare),
    items: [
      { id: "text", label: "Texto", icon: toolIcon(Pencil) },
      { id: "note", label: "Nota", icon: toolIcon(Pencil) },
      { id: "callout", label: "Llamada", icon: toolIcon(MessageSquare) },
      { id: "price_label", label: "Etiqueta de precio", icon: toolIcon(Info) },
      { id: "price_note", label: "Nota de precio", icon: toolIcon(Info) },
      { id: "arrow_marker", label: "Marcador de flecha", icon: toolIcon(ArrowUpRight) },
      { id: "flag_mark", label: "Bandera", icon: toolIcon(Info) },
      { id: "signpost", label: "Poste indicador", icon: toolIcon(SeparatorVertical) },
    ],
  },
  {
    id: "patterns",
    label: "Patrones",
    icon: toolIcon(Activity),
    items: [
      { id: "xabcd", label: "Patrón XABCD", icon: toolIcon(Shapes) },
      { id: "cypher", label: "Patrón Cypher", icon: toolIcon(Shapes) },
      { id: "abcd", label: "Patrón ABCD", icon: toolIcon(Shapes) },
      { id: "triangle_pattern", label: "Triángulo delimitado", icon: toolIcon(Shapes) },
      { id: "three_drives", label: "Tres impulsos", icon: toolIcon(Shapes) },
      { id: "head_shoulders", label: "Hombro-cabeza-hombro", icon: toolIcon(Shapes) },
      { id: "elliott_abc", label: "Elliott ABC", icon: toolIcon(Shapes) },
      { id: "elliott_impulse", label: "Elliott impulso", icon: toolIcon(Shapes) },
      { id: "elliott_wxy", label: "Elliott WXY", icon: toolIcon(Shapes) },
      { id: "elliott_wxyxz", label: "Elliott WXYXZ", icon: toolIcon(Shapes) },
      { id: "elliott_triangle", label: "Elliott triángulo", icon: toolIcon(Shapes) },
      { id: "cyclic_lines", label: "Líneas cíclicas", icon: toolIcon(Activity) },
      { id: "time_cycles", label: "Ciclos de tiempo", icon: toolIcon(Activity) },
      { id: "sine_line", label: "Línea seno", icon: toolIcon(Activity) },
    ],
  },
  {
    id: "position",
    label: "Posición y medición",
    icon: toolIcon(Target),
    items: [
      { id: "long_position", label: "Posición larga", icon: toolIcon(Target) },
      { id: "short_position", label: "Posición corta", icon: toolIcon(Target) },
      { id: "forecast", label: "Pronóstico", icon: toolIcon(ArrowUpRight) },
      { id: "price_range", label: "Rango de precio", icon: toolIcon(Minus) },
      { id: "date_range", label: "Rango de fechas", icon: toolIcon(SeparatorVertical) },
      { id: "date_price_range", label: "Rango de fecha y precio", icon: toolIcon(Square) },
      { id: "measure", label: "Medir", icon: toolIcon(Info) },
      { id: "fixed_range_vp", label: "Perfil de volumen fijo", icon: toolIcon(Activity) },
    ],
  },
];

const TOOL_BY_ID = Object.fromEntries(
  TOOL_GROUPS.flatMap((group) => group.items.map((item) => [item.id, item])),
) as Partial<Record<DrawingKind, ToolDef>>;

function describeToolHint(tool: DrawingTool, touch = false): string {
  if (tool === "cursor") return "";
  const back = touch ? "pulsa Cursor para terminar" : "Esc para volver al cursor";
  const cancel = touch ? "pulsa Cursor para cancelar" : "Esc para cancelar";
  const click = touch ? "toca" : "haz clic";
  if (tool === "eraser") {
    return touch
      ? "Toca un dibujo para borrarlo · pulsa Cursor para terminar"
      : "Haz clic sobre un dibujo para borrarlo · Esc para volver al cursor";
  }
  const name = TOOL_BY_ID[tool]?.label ?? tool;
  const count = drawingPointCount(tool);
  if (count === "free") {
    return touch
      ? `${name}: mantén pulsado y arrastra para trazar · ${back}`
      : `${name}: mantén pulsado y arrastra para trazar · Esc para volver al cursor`;
  }
  if (count === "many") {
    return touch
      ? `${name}: toca para añadir puntos y toca dos veces (o Terminar) para cerrar · ${cancel}`
      : `${name}: haz clic para añadir puntos y doble clic para terminar · Esc para cancelar`;
  }
  if (tool === "linear_pencil") {
    return touch
      ? `Lápiz lineal: arrastra o toca dos puntos en el gráfico o en un panel inferior · ${cancel}`
      : `Lápiz lineal: arrastra o haz clic en dos puntos (gráfico o paneles inferiores) · ${cancel}`;
  }
  if (tool === "divergence") {
    return touch
      ? `Línea de divergencia: arrastra o toca dos extremos (se empareja con el panel indicador) · ${cancel}`
      : `Línea de divergencia: arrastra o haz clic en dos extremos (se empareja automáticamente con el indicador) · ${cancel}`;
  }
  if (count === 1) {
    return isAnnotationKind(tool)
      ? `${name}: ${click} en el gráfico para colocarlo y escribe el texto en el campo`
      : `${name}: ${click} en el gráfico o en un panel inferior · ${back}`;
  }
  return `${name}: ${click} en ${count === 2 ? "los dos puntos" : `los ${count} puntos`} en orden · ${cancel}`;
}

function ToolButton({
  active,
  onClick,
  label,
  children,
  disabled,
}: {
  active?: boolean;
  onClick: (event: React.MouseEvent<HTMLButtonElement>) => void;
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
        "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 disabled:pointer-events-none disabled:opacity-30",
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

function formatPlainValue(value: number, valueDigits?: number): string {
  const abs = Math.abs(value);
  return value.toFixed(valueDigits ?? (abs >= 1 ? 2 : 6));
}

interface IndicatorView {
  config: IndicatorConfig;
  title: string;
  lines: LineSpec[];
  status?: string[];
}

interface LegendEntry {
  title: string;
  color: string;
  value: number | null;
  format: "price" | "plain";
  digits?: number;
}

interface LegendGroup {
  id: string;
  kind: "indicator" | "script";
  title: string;
  color: string;
  /** El indicador vive en su propio panel debajo del principal. */
  separatePane: boolean;
  entries: LegendEntry[];
  /** Texto de estado del monitor (LPWN), como la etiqueta del Pine. */
  status?: string[];
}

/** Fila de leyenda de un indicador o script en el gráfico, con ocultar y ajustes. */
function ChartLegendRow({
  color,
  title,
  entries,
  status,
  active,
  hideTitle,
  settingsTitle,
  onHide,
  onSettings,
  formatValue,
}: {
  color: string;
  title: string;
  entries: LegendEntry[];
  status?: string[];
  active?: boolean;
  hideTitle: string;
  settingsTitle: string;
  onHide: () => void;
  onSettings: () => void;
  formatValue: (
    value: number | null | undefined,
    format?: "price" | "plain",
    valueDigits?: number,
  ) => string;
}) {
  return (
    <div className="group/legend pointer-events-none flex w-fit max-w-full flex-wrap items-center gap-x-2 gap-y-0.5 lg:pointer-events-auto max-lg:gap-x-1.5">
      <span className="inline-flex min-w-0 items-center gap-1.5">
        <span
          className="h-1.5 w-1.5 shrink-0 rounded-full"
          style={{ backgroundColor: color }}
        />
        <span
          className="max-w-[280px] truncate text-[11px] font-medium text-fg max-lg:max-w-[150px]"
          title={title}
        >
          {title}
        </span>
      </span>
      <span className="pointer-events-auto inline-flex shrink-0 items-center gap-0.5">
        <button
          type="button"
          onClick={onHide}
          title={hideTitle}
          aria-label={hideTitle}
          className="inline-flex h-7 w-7 items-center justify-center rounded-[6px] text-muted transition-colors hover:bg-white/[0.1] hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 lg:h-5 lg:w-5"
        >
          <Eye className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={onSettings}
          title={settingsTitle}
          aria-label={settingsTitle}
          className={cn(
            "inline-flex h-7 w-7 items-center justify-center rounded-[6px] transition-colors hover:bg-white/[0.1] hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 lg:h-5 lg:w-5",
            active ? "bg-brand/15 text-brand" : "text-muted",
          )}
        >
          <SettingsIcon className="h-3.5 w-3.5" />
        </button>
      </span>
      {entries.length > 0 ? (
        <span className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 max-lg:gap-x-2">
          {entries.map((entry, index) => (
            <span
              key={`${entry.title}-${index}`}
              className="num inline-flex items-baseline gap-1 whitespace-nowrap text-[10.5px]"
            >
              <span style={{ color: entry.color }}>{entry.title}</span>
              <span className="text-fg/85">
                {formatValue(entry.value, entry.format, entry.digits)}
              </span>
            </span>
          ))}
        </span>
      ) : null}
      {status && status.length > 0 ? (
        <span
          className="w-full truncate text-[10px] leading-tight text-muted"
          title={status.join(" · ")}
        >
          {status.join(" · ")}
        </span>
      ) : null}
    </div>
  );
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
  /** Rango vigente; se deriva del intervalo y no tiene selector propio. */
  rangeKey: RangeKey;
  /** Rango con el que se cargaron las velas actuales. */
  dataRange: RangeKey;
  loading: boolean;
  error: string | null;
  live: LiveTick | null;
  /** App de escritorio: la cabecera del visor asume los controles de ventana. */
  desktop: boolean;
  settings: Settings;
  onUpdateSettings: (updater: (settings: Settings) => Partial<Settings>) => void;
  onInterval: (next: IntervalKey) => void;
  onRefresh: () => void;
  onClose: () => void;
  /** Petición del puente MCP para abrir el diálogo de indicadores o scripts. */
  dialogRequest?: BridgeDialogRequest | null;
  /** Abre el centro de análisis lateral de la app. */
  onOpenResearch?: () => void;
  /** Abre la búsqueda de activos (palette) desde la hoja móvil del gráfico. */
  onOpenPalette?: () => void;
  /** Datos del panel izquierdo del visor: lista de seguimiento, cotizaciones y selección. */
  watchlist?: WatchItem[];
  quotes?: Record<string, Quote>;
  onSelectSymbol?: (symbol: string) => void;
  /** Datos para el panel derecho: alertas, notificaciones y calendario. */
  alerts?: AlertRule[];
  alertLog?: AlertLogEntry[];
  alertChannels?: AlertChannelSettings;
  onChangeAlerts?: (next: AlertRule[]) => void;
  onChangeAlertChannels?: (next: AlertChannelSettings) => void;
  onClearAlertLog?: () => void;
  pushToast?: (tone: ToastTone, title: string, description?: string) => void;
  /** Estado del stream WebSocket en vivo (Binance Spot). */
  streamStatus?: StreamStatus;
}

export function ChartViewer({
  symbol,
  name,
  quote,
  data,
  interval,
  selectedInterval,
  rangeKey,
  dataRange,
  loading,
  error,
  live,
  desktop,
  settings,
  onUpdateSettings,
  onInterval,
  onRefresh,
  onClose,
  dialogRequest,
  onOpenResearch,
  onOpenPalette,
  watchlist,
  quotes,
  onSelectSymbol,
  alerts,
  alertLog,
  alertChannels,
  onChangeAlerts,
  onChangeAlertChannels,
  onClearAlertLog,
  pushToast,
  streamStatus = "off",
}: ChartViewerProps) {
  const [tool, setTool] = React.useState<DrawingTool>("cursor");
  const [openGroup, setOpenGroup] = React.useState<{
    id: string;
    top?: number;
    bottom?: number;
  } | null>(null);
  // Hoja inferior del gráfico en móvil: activo/velas/rango o «Más» acciones.
  const [mobileSheet, setMobileSheet] = React.useState<"symbol" | "more" | null>(null);
  const [drawingLabel, setDrawingLabel] = React.useState("");
  const [indicatorQuery, setIndicatorQuery] = React.useState("");
  const [indicatorCategory, setIndicatorCategory] = React.useState("Todos");
  // Panel derecho del visor: empieza plegado a la barra de iconos (notificaciones, alertas,
  // calendario y métricas). Al pulsar un icono se abre su panel; al pulsar otro, cambia.
  const [rightDock, setRightDock] = React.useState<RightDockId | null>(null);
  const metricsOpen = rightDock === "metrics";
  // En escritorio la lista de seguimiento abre a la izquierda; en móvil el visor va limpio.
  const [watchOpen, setWatchOpen] = React.useState(() => {
    if (typeof window === "undefined") return true;
    return !isMobilePlatform() && !window.matchMedia("(max-width: 1023px)").matches;
  });
  const [watchWidth, setWatchWidth] = React.useState(248);
  const watchGroups = React.useMemo(() => {
    const order: string[] = [...SECTIONS];
    const map = new Map<string, WatchItem[]>();
    for (const item of watchlist ?? []) {
      const section = normalizeWatchSection(item.section, item.symbol);
      const list = map.get(section);
      if (list) list.push(item);
      else map.set(section, [item]);
    }
    return Array.from(map.entries()).sort((a, b) => {
      const ai = order.indexOf(a[0]);
      const bi = order.indexOf(b[0]);
      return (ai < 0 ? 99 : ai) - (bi < 0 ? 99 : bi);
    });
  }, [watchlist]);
  // Calendario: solo acciones y ETF (las cripto y materias primas no tienen resultados).
  const calendarSymbols = React.useMemo(() => {
    const out: string[] = [];
    for (const item of watchlist ?? []) {
      const section = normalizeWatchSection(item.section, item.symbol);
      const eligible =
        section === "Acciones" ||
        (section === "Índices y ETF" && !item.symbol.startsWith("^"));
      if (eligible) out.push(item.symbol);
      if (out.length >= 15) break;
    }
    return out;
  }, [watchlist]);
  const [metricsWidth, setMetricsWidth] = React.useState(300);
  const [dialogOpen, setDialogOpen] = React.useState(false);
  const [dialogTab, setDialogTab] = React.useState<"indicators" | "scripts">("indicators");
  const [objectsOpen, setObjectsOpen] = React.useState(false);
  const [objectsPos, setObjectsPos] = React.useState<{ top?: number; bottom?: number }>({
    top: 6,
  });
  const [clearArmed, setClearArmed] = React.useState(false);
  const [domOpen, setDomOpen] = React.useState(false);
  const [replay, setReplay] = React.useState<ChartReplayState>(() => initialChartReplay());

  // Reinicia el replay al cambiar de símbolo o temporalidad.
  React.useEffect(() => {
    setReplay(initialChartReplay());
  }, [symbol, interval]);

  // Re-ancla el replay por timestamp si llegan velas nuevas o se recorta el histórico.
  React.useEffect(() => {
    if (!data?.candles.length) return;
    setReplay((prev) => (prev.status === "off" ? prev : reanchorChartReplay(prev, data.candles)));
  }, [data?.candles]);

  // Avance automático cuando el replay está reproduciendo.
  React.useEffect(() => {
    if (replay.status !== "playing" || !data?.candles.length) return;
    const candles = data.candles;
    const timer = window.setInterval(() => {
      setReplay((prev) => stepChartReplay(prev, candles));
    }, 650);
    return () => window.clearInterval(timer);
  }, [replay.status, data?.candles]);

  // Datos recortados antes de pasar a PriceChart, leyenda, métricas y scripts:
  // evita cualquier fuga de datos futuros (velas, adjClose, eventos y openInterest) en Replay.
  const chartData = React.useMemo(() => {
    if (!data || replay.status === "off") return data;
    const sliced = sliceBarsForReplay(data.candles, replay);
    const cutoff = sliced.length > 0 ? sliced[sliced.length - 1].time : 0;
    return {
      ...data,
      candles: [...sliced],
      ...(data.adjClose ? { adjClose: data.adjClose.slice(0, sliced.length) } : {}),
      ...(data.events ? { events: data.events.filter((ev) => ev.time <= cutoff) } : {}),
      ...(data.openInterest
        ? { openInterest: data.openInterest.filter((pt) => pt.time <= cutoff) }
        : {}),
    };
  }, [data, replay]);
  const effectiveLive = replay.status === "off" ? live : null;

  const replayBarLabel = React.useMemo(() => {
    if (!data || replay.status === "off") return null;
    const bar = data.candles[Math.min(replay.cursor, data.candles.length - 1)];
    if (!bar) return null;
    const d = new Date(bar.time * 1000);
    return Number.isNaN(d.getTime())
      ? null
      : d.toLocaleString("es-ES", {
          day: "2-digit",
          month: "short",
          hour: "2-digit",
          minute: "2-digit",
        });
  }, [data, replay.status, replay.cursor]);

  const toggleReplay = React.useCallback(() => {
    if (!data?.candles.length) return;
    setReplay((prev) =>
      prev.status === "off" ? startChartReplay(data.candles) : stopChartReplay(),
    );
  }, [data?.candles]);
  const [templateName, setTemplateName] = React.useState("");
  const [templateNotice, setTemplateNotice] = React.useState<string | null>(null);
  const [hover, setHover] = React.useState<ChartHoverInfo | null>(null);
  const [indicatorSettingsId, setIndicatorSettingsId] = React.useState<string | null>(null);
  const [paneLayout, setPaneLayout] = React.useState<IndicatorPaneLayout[]>([]);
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
  const [settingsScriptId, setSettingsScriptId] = React.useState<string | null>(null);
  const [catalogQuery, setCatalogQuery] = React.useState("");
  const [catalogCategory, setCatalogCategory] = React.useState("Todas");
  const [copiedScript, setCopiedScript] = React.useState(false);
  const [testerOpen, setTesterOpen] = React.useState(true);
  const [testerScriptId, setTesterScriptId] = React.useState<string | null>(null);
  const [displayMenuOpen, setDisplayMenuOpen] = React.useState(false);
  const [dataOpen, setDataOpen] = React.useState(false);
  const [alertOpen, setAlertOpen] = React.useState(false);
  const [alertNotice, setAlertNotice] = React.useState<string | null>(null);
  const [posSizeOpen, setPosSizeOpen] = React.useState(false);
  // Pestañas de gráfico: cada una recuerda activo y temporalidad como en TradingView.
  const [tabsState, setTabsState] = React.useState<{
    tabs: ChartTab[];
    activeId: string;
  }>(() => loadChartTabsState(symbol, selectedInterval));
  const [chartTemplatesOpen, setChartTemplatesOpen] = React.useState(false);
  const [chartTemplateName, setChartTemplateName] = React.useState("");
  const [chartTemplateMessage, setChartTemplateMessage] = React.useState<{
    tone: "ok" | "error";
    text: string;
  } | null>(null);
  const [captureOpen, setCaptureOpen] = React.useState(false);
  const [captureUrl, setCaptureUrl] = React.useState<string | null>(null);
  const [captureNotice, setCaptureNotice] = React.useState<string | null>(null);
  const [captureBusy, setCaptureBusy] = React.useState(false);
  const [visibleRange, setVisibleRange] = React.useState<VisibleBarRange | null>(null);
  const [, bumpClock] = React.useState(0);
  const chartHandleRef = React.useRef<PriceChartHandle | null>(null);
  const chartAreaRef = React.useRef<HTMLDivElement>(null);

  const chartTabs = tabsState.tabs;
  const activeTabId = tabsState.activeId;

  // El activo y la temporalidad actuales siempre quedan reflejados en la pestaña activa.
  React.useEffect(() => {
    setTabsState((prev) => {
      const index = prev.tabs.findIndex((tab) => tab.id === prev.activeId);
      if (index < 0) return prev;
      const current = prev.tabs[index];
      if (current.symbol === symbol && current.interval === selectedInterval) return prev;
      return {
        ...prev,
        tabs: prev.tabs.map((tab, idx) =>
          idx === index ? { ...tab, symbol, interval: selectedInterval } : tab,
        ),
      };
    });
  }, [symbol, selectedInterval]);

  React.useEffect(() => {
    try {
      window.localStorage.setItem(CHART_TABS_KEY, JSON.stringify(tabsState));
    } catch {
      /* Sin almacenamiento: las pestañas duran lo que la ventana. */
    }
  }, [tabsState]);

  const activateChartTab = (tab: ChartTab) => {
    if (tab.id === activeTabId) return;
    setTabsState((prev) => ({ ...prev, activeId: tab.id }));
    if (tab.symbol !== symbol) onSelectSymbol?.(tab.symbol);
    if (
      tab.interval !== selectedInterval &&
      intervalsForSymbol(tab.symbol).includes(tab.interval)
    ) {
      onInterval(tab.interval);
    }
  };

  const addChartTab = () => {
    if (chartTabs.length >= 8) return;
    const id = uid("tab");
    setTabsState((prev) => ({
      tabs: [...prev.tabs, { id, symbol, interval: selectedInterval }],
      activeId: id,
    }));
    onOpenPalette?.();
  };

  const closeChartTab = (id: string) => {
    if (chartTabs.length <= 1) return;
    const index = chartTabs.findIndex((tab) => tab.id === id);
    if (index < 0) return;
    const remaining = chartTabs.filter((tab) => tab.id !== id);
    const nextActive =
      activeTabId === id ? remaining[Math.min(index, remaining.length - 1)] : null;
    setTabsState({
      tabs: remaining,
      activeId: nextActive ? nextActive.id : activeTabId,
    });
    if (nextActive) activateChartTab(nextActive);
  };

  // Cuenta atrás del cierre de la vela actual (reloj de 1 s solo si está activada).
  React.useEffect(() => {
    if (!settings.chartDisplay.showCountdown) return;
    const timer = window.setInterval(() => bumpClock((value) => value + 1), 1000);
    return () => window.clearInterval(timer);
  }, [settings.chartDisplay.showCountdown]);

  // Atajos Alt+I (indicadores y scripts) y Alt+P (tamaño de posición).
  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!event.altKey || event.ctrlKey || event.metaKey) return;
      const key = event.key.toLowerCase();
      if (key !== "i" && key !== "p") return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)
      ) {
        return;
      }
      if (document.querySelector('[role="dialog"]')) return;
      event.preventDefault();
      if (key === "i") {
        setDialogTab("indicators");
        setDialogOpen(true);
      } else {
        setPosSizeOpen(true);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const drawingsKey = `${symbol}|${interval}`;
  const intraday = INTERVAL_SECONDS[interval] < 86_400;

  const bars = React.useMemo<ChartBar[]>(
    () => (chartData ? prepareBars(chartData.candles, intraday, chartData.openInterest) : []),
    [chartData, intraday],
  );
  const candleBars = React.useMemo<Candle[]>(
    () =>
      bars.map((bar) => ({
        time: bar.time as Candle["time"],
        open: bar.open,
        high: bar.high,
        low: bar.low,
        close: bar.close,
        volume: bar.volume,
      })),
    [bars],
  );
  const metrics = React.useMemo(() => computeMetrics(bars, interval), [bars, interval]);

  // Última vela con el tick en vivo aplicado, para que la leyenda también se mueva en tiempo real.
  const legendLiveBar = React.useMemo<ChartBar | null>(() => {
    const last = bars[bars.length - 1];
    if (!last) return null;
    if (!effectiveLive) return last;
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
      {
        price: effectiveLive.price,
        at: effectiveLive.at,
        volumeDelta: effectiveLive.volumeDelta ?? 0,
      },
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
        .map((config) => {
          const lines = computeIndicator(config, bars, intraday);
          return {
            config,
            title: indicatorTitle(config),
            lines,
            status: indicatorStatus(config, bars, lines) ?? undefined,
          };
        }),
    [settings.indicators, bars, intraday],
  );

  const scriptViews = useScriptResults(settings.scripts, bars);

  const legendGroups = React.useMemo<LegendGroup[]>(() => {
    const groups: LegendGroup[] = [];
    const hoverValues = hover?.values;
    for (const view of activeIndicatorViews) {
      const hovered = (hoverValues ?? []).filter((entry) => entry.owner === view.config.id);
      const entries: LegendEntry[] =
        hovered.length > 0
          ? hovered.map((entry) => ({
              title: entry.title,
              color: entry.color,
              value: entry.value,
              format: entry.format,
              digits: entry.digits,
            }))
          : view.lines
              .filter((line) => !line.aux)
              .map((line) => ({
                title: line.title,
                color: line.color,
                value: lastValue(line.values),
                format: line.format,
                digits: line.digits,
              }));
      const status = view.status;
      groups.push({
        id: view.config.id,
        kind: "indicator",
        title: view.title,
        color: view.lines[0]?.color ?? "#3B82F6",
        separatePane: view.lines[0]?.pane === "pane",
        // LPWN tiene 16 módulos: la leyenda muestra solo lo esencial (el resto está en Métricas).
        entries: status ? entries.slice(0, 4) : entries,
        status,
      });
    }
    for (const view of scriptViews) {
      if (!view.script.enabled) continue;
      const hovered = (hoverValues ?? []).filter((entry) => entry.owner === view.script.id);
      const entries: LegendEntry[] =
        hovered.length > 0
          ? hovered.map((entry) => ({
              title: entry.title,
              color: entry.color,
              value: entry.value,
              format: entry.format,
              digits: entry.digits,
            }))
          : view.plots
              .filter((plot) => plot.visible && !view.error)
              .map((plot) => ({
                title: plot.title,
                color: plot.color,
                value: lastValue(plot.values),
                format: plot.format,
              }));
      groups.push({
        id: view.script.id,
        kind: "script",
        title: view.script.name,
        color: view.plots[0]?.color ?? "#94A3B8",
        separatePane: false,
        entries,
      });
    }
    return groups;
  }, [activeIndicatorViews, scriptViews, hover, bars]);

  // Leyendas del panel principal: indicadores superpuestos y scripts.
  const mainLegendGroups = React.useMemo(
    () => legendGroups.filter((group) => group.kind === "script" || !group.separatePane),
    [legendGroups],
  );
  const hiddenIndicators = React.useMemo(
    () => settings.indicators.filter((config) => !config.enabled),
    [settings.indicators],
  );
  const settingsIndicator = indicatorSettingsId
    ? (settings.indicators.find((config) => config.id === indicatorSettingsId) ?? null)
    : null;
  // Color de acento de la ventana flotante, también cuando el indicador está oculto.
  const settingsAccent = React.useMemo(() => {
    if (!settingsIndicator) return "#3B82F6";
    const active = activeIndicatorViews.find((view) => view.config.id === settingsIndicator.id);
    if (active) return active.lines[0]?.color ?? "#3B82F6";
    return computeIndicator(settingsIndicator, bars, intraday)[0]?.color ?? "#3B82F6";
  }, [settingsIndicator, activeIndicatorViews, bars, intraday]);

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
      if (format === "plain") return formatPlainValue(value, valueDigits);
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

  const commitDrawings = React.useCallback(
    (updater: (current: Drawing[]) => Drawing[]) => {
      const current = drawingsRef.current;
      const next = updater(current);
      setUndoStack((stack) => pushSnapshot(stack, current));
      setRedoStack([]);
      applyDrawings(next);
    },
    [applyDrawings],
  );

  const handleCreateDrawing = React.useCallback(
    (drawing: Drawing) => {
      setUndoStack((stack) => pushSnapshot(stack, drawingsRef.current));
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

  const handleCreateDrawings = React.useCallback(
    (batch: Drawing[]) => {
      if (batch.length === 0) return;
      setUndoStack((stack) => pushSnapshot(stack, drawingsRef.current));
      setRedoStack([]);
      onUpdateSettings((current) => {
        const existing = current.chartDrawings[drawingsKey] ?? [];
        return {
          chartDrawings: {
            ...current.chartDrawings,
            [drawingsKey]: [...existing, ...batch],
          },
        };
      });
    },
    [drawingsKey, onUpdateSettings],
  );

  const unlinkAlerts = React.useCallback(
    (alertIds: string[], drawingIds?: string[]) => {
      if (!onChangeAlerts || !alerts) return;
      const dropIds = new Set(alertIds);
      const dropDrawings = new Set(drawingIds ?? []);
      if (dropIds.size === 0 && dropDrawings.size === 0) return;
      const next = alerts.filter(
        (rule) =>
          !dropIds.has(rule.id) &&
          !(
            rule.condition.type === "drawing_cross" &&
            rule.condition.drawingId != null &&
            dropDrawings.has(rule.condition.drawingId)
          ),
      );
      if (next.length !== alerts.length) onChangeAlerts(next);
    },
    [alerts, onChangeAlerts],
  );

  const handleEraseDrawing = React.useCallback(
    (id: string) => {
      const target = drawingsRef.current.find((drawing) => drawing.id === id);
      const dropPairId = target?.pairId;
      const dropped = drawingsRef.current.filter(
        (drawing) => drawing.id === id || (dropPairId != null && drawing.pairId === dropPairId),
      );
      const droppedIds = dropped.map((drawing) => drawing.id);
      const droppedAlerts = dropped
        .map((drawing) => drawing.alertId)
        .filter((alertId): alertId is string => typeof alertId === "string" && alertId.length > 0);
      const dropSet = new Set(droppedIds);
      setUndoStack((stack) => pushSnapshot(stack, drawingsRef.current));
      setRedoStack([]);
      onUpdateSettings((current) => {
        const existing = current.chartDrawings[drawingsKey] ?? [];
        const next = existing.filter((drawing) => !dropSet.has(drawing.id));
        const chartDrawings = { ...current.chartDrawings };
        if (next.length > 0) chartDrawings[drawingsKey] = next;
        else delete chartDrawings[drawingsKey];
        return { chartDrawings };
      });
      unlinkAlerts(droppedAlerts, droppedIds);
    },
    [drawingsKey, onUpdateSettings, unlinkAlerts],
  );

  const handleUndo = React.useCallback(() => {
    if (undoStack.length === 0) return;
    const previous = undoStack[undoStack.length - 1];
    setUndoStack(undoStack.slice(0, -1));
    setRedoStack((stack) => pushSnapshot(stack, drawingsRef.current));
    applyDrawings(previous);
  }, [undoStack, applyDrawings]);

  const handleRedo = React.useCallback(() => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setRedoStack(redoStack.slice(0, -1));
    setUndoStack((stack) => pushSnapshot(stack, drawingsRef.current));
    applyDrawings(next);
  }, [redoStack, applyDrawings]);

  const handleClearDrawings = React.useCallback(() => {
    if (drawingsRef.current.length === 0) return;
    const linked = drawingsRef.current
      .map((drawing) => drawing.alertId)
      .filter((id): id is string => typeof id === "string" && id.length > 0);
    const ids = drawingsRef.current.map((drawing) => drawing.id);
    setUndoStack((stack) => pushSnapshot(stack, drawingsRef.current));
    setRedoStack([]);
    applyDrawings([]);
    unlinkAlerts(linked, ids);
  }, [applyDrawings, unlinkAlerts]);

  const handleToggleDrawingHidden = React.useCallback(
    (id: string) => {
      commitDrawings((list) => {
        const target = list.find((drawing) => drawing.id === id);
        if (!target) return list;
        const nextHidden = !target.hidden;
        return list.map((drawing) =>
          drawing.id === id || (target.pairId != null && drawing.pairId === target.pairId)
            ? { ...drawing, hidden: nextHidden }
            : drawing,
        );
      });
    },
    [commitDrawings],
  );

  const handleToggleDrawingLocked = React.useCallback(
    (id: string) => {
      commitDrawings((list) => {
        const target = list.find((drawing) => drawing.id === id);
        if (!target) return list;
        const nextLocked = !target.locked;
        return list.map((drawing) =>
          drawing.id === id || (target.pairId != null && drawing.pairId === target.pairId)
            ? { ...drawing, locked: nextLocked }
            : drawing,
        );
      });
    },
    [commitDrawings],
  );

  const handleDuplicateDrawing = React.useCallback(
    (drawing: Drawing) => {
      const { alertId: _discardAlert, pairId: _discardPair, ...rest } = drawing;
      const clone: Drawing = {
        ...rest,
        id: uid("drw"),
        points: drawing.points.map((point) => ({
          time: typeof point.time === "object" ? { ...point.time } : point.time,
          price: point.price,
        })),
        locked: false,
        hidden: false,
      };
      commitDrawings((list) => [...list, clone]);
    },
    [commitDrawings],
  );

  const handleRemoveDrawing = React.useCallback(
    (id: string) => {
      const target = drawingsRef.current.find((drawing) => drawing.id === id);
      const dropPairId = target?.pairId;
      const dropped = drawingsRef.current.filter(
        (drawing) => drawing.id === id || (dropPairId != null && drawing.pairId === dropPairId),
      );
      const droppedIds = dropped.map((drawing) => drawing.id);
      const droppedAlerts = dropped
        .map((drawing) => drawing.alertId)
        .filter((alertId): alertId is string => typeof alertId === "string" && alertId.length > 0);
      const dropSet = new Set(droppedIds);
      commitDrawings((list) => list.filter((drawing) => !dropSet.has(drawing.id)));
      unlinkAlerts(droppedAlerts, droppedIds);
    },
    [commitDrawings, unlinkAlerts],
  );

  const ALERTABLE_DRAWINGS = React.useMemo(
    () =>
      new Set<Drawing["kind"]>([
        "horizontal",
        "horizontal_ray",
        "trend",
        "linear_pencil",
        "ray",
        "extended",
      ]),
    [],
  );

  const linkedAlertFor = React.useCallback(
    (drawing: Drawing): AlertRule | undefined =>
      alerts?.find(
        (rule) =>
          (drawing.alertId != null && rule.id === drawing.alertId) ||
          (rule.condition.type === "drawing_cross" &&
            rule.condition.drawingId === drawing.id),
      ),
    [alerts],
  );

  const handleToggleDrawingAlert = React.useCallback(
    (drawing: Drawing) => {
      if (!onChangeAlerts || !alerts) return;
      const existing = linkedAlertFor(drawing);
      if (existing) {
        unlinkAlerts([existing.id], [drawing.id]);
        commitDrawings((list) =>
          list.map((item) =>
            item.id === drawing.id ? { ...item, alertId: undefined } : item,
          ),
        );
        pushToast?.("info", "Alerta desvinculada");
        return;
      }
      if (alerts.length >= MAX_ALERTS) {
        pushToast?.("warning", "Límite de alertas alcanzado", `Máximo ${MAX_ALERTS} reglas.`);
        return;
      }
      const kind =
        drawing.kind === "horizontal" ||
        drawing.kind === "horizontal_ray" ||
        drawing.kind === "trend" ||
        drawing.kind === "linear_pencil" ||
        drawing.kind === "ray" ||
        drawing.kind === "extended"
          ? drawing.kind
          : null;
      if (!kind || drawing.points.length === 0) return;
      const rule = createAlertRule({
        symbol,
        condition: {
          type: "drawing_cross",
          drawingId: drawing.id,
          direction: "either",
        },
        recurrence: "always",
        cooldownSec: 30,
        channels: ["toast", "sound"],
      });
      onChangeAlerts([rule, ...alerts]);
      commitDrawings((list) =>
        list.map((item) =>
          item.id === drawing.id ? { ...item, alertId: rule.id } : item,
        ),
      );
      pushToast?.("success", "Alerta creada sobre la línea", `${prettySymbol(symbol)} · cooldown 30 s`);
    },
    [alerts, commitDrawings, linkedAlertFor, onChangeAlerts, pushToast, symbol, unlinkAlerts],
  );

  const stayInModeRef = React.useRef(settings.drawingTools.stayInMode);
  React.useEffect(() => {
    stayInModeRef.current = settings.drawingTools.stayInMode;
  }, [settings.drawingTools.stayInMode]);
  const handleDrawingComplete = React.useCallback(() => {
    if (stayInModeRef.current) return;
    setTool("cursor");
  }, []);

  const toggleMagnet = React.useCallback(() => {
    onUpdateSettings((current) => ({
      drawingTools: { ...current.drawingTools, magnet: !current.drawingTools.magnet },
    }));
  }, [onUpdateSettings]);

  const toggleStayInMode = React.useCallback(() => {
    onUpdateSettings((current) => ({
      drawingTools: { ...current.drawingTools, stayInMode: !current.drawingTools.stayInMode },
    }));
  }, [onUpdateSettings]);

  React.useEffect(() => {
    setTool("cursor");
    setUndoStack([]);
    setRedoStack([]);
    setHover(null);
    setObjectsOpen(false);
    setClearArmed(false);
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
        setOpenGroup(null);
        setObjectsOpen(false);
        setClearArmed(false);
        setDomOpen(false);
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

  const saveIndicatorTemplate = React.useCallback(() => {
    if (settings.indicators.length === 0) {
      setTemplateNotice("Añade al menos un indicador activo antes de guardar una plantilla.");
      return;
    }
    if (settings.indicatorTemplates.length >= MAX_INDICATOR_TEMPLATES) {
      setTemplateNotice(
        `Límite de ${MAX_INDICATOR_TEMPLATES} plantillas alcanzado. Elimina alguna antes de guardar otra.`,
      );
      return;
    }
    const trimmed = templateName.trim();
    const template: IndicatorTemplate = {
      id: uid("tpl"),
      name: trimmed || `Plantilla ${settings.indicatorTemplates.length + 1}`,
      indicators: settings.indicators.map((item) => ({
        ...item,
        params: { ...item.params },
      })),
      createdAt: Date.now(),
    };
    onUpdateSettings((current) => {
      if (
        current.indicators.length === 0 ||
        current.indicatorTemplates.length >= MAX_INDICATOR_TEMPLATES
      ) {
        return {};
      }
      return { indicatorTemplates: [...current.indicatorTemplates, template] };
    });
    setTemplateName("");
    setTemplateNotice(null);
  }, [onUpdateSettings, settings.indicatorTemplates.length, settings.indicators, templateName]);

  const applyIndicatorTemplate = React.useCallback(
    (template: IndicatorTemplate) => {
      const next = template.indicators.map((item) => ({
        ...item,
        id: uid("ind"),
        params: { ...item.params },
      }));
      onUpdateSettings(() => ({ indicators: next }));
      setTemplateNotice(null);
    },
    [onUpdateSettings],
  );

  const deleteIndicatorTemplate = React.useCallback(
    (id: string) => {
      onUpdateSettings((current) => ({
        indicatorTemplates: current.indicatorTemplates.filter((item) => item.id !== id),
      }));
    },
    [onUpdateSettings],
  );

  const saveChartTemplate = React.useCallback(() => {
    if (settings.chartTemplates.length >= MAX_CHART_TEMPLATES) {
      setChartTemplateMessage({
        tone: "error",
        text: `Límite de ${MAX_CHART_TEMPLATES} plantillas alcanzado. Elimina alguna antes de guardar otra.`,
      });
      return;
    }
    const trimmed = chartTemplateName.trim();
    const template: ChartTemplate = {
      id: uid("ctpl"),
      name: trimmed || `Plantilla ${settings.chartTemplates.length + 1}`,
      display: { ...settings.chartDisplay },
      indicators: cloneIndicators(settings.indicators),
      drawings: cloneDrawings(drawingsRef.current),
      createdAt: Date.now(),
    };
    onUpdateSettings((current) => {
      if (current.chartTemplates.length >= MAX_CHART_TEMPLATES) return {};
      return { chartTemplates: [...current.chartTemplates, template] };
    });
    setChartTemplateName("");
    setChartTemplateMessage({
      tone: "ok",
      text: `Plantilla «${template.name}» guardada con ${template.indicators.length} indicadores y ${template.drawings.length} dibujos.`,
    });
  }, [
    chartTemplateName,
    onUpdateSettings,
    settings.chartDisplay,
    settings.chartTemplates.length,
    settings.indicators,
  ]);

  const applyChartTemplate = React.useCallback(
    (template: ChartTemplate) => {
      const nextIndicators = cloneIndicators(template.indicators ?? []).map((item) => ({
        ...item,
        id: uid("ind"),
      }));
      const nextDrawings = cloneDrawings(template.drawings ?? []).map((item) => ({
        ...item,
        id: uid("drw"),
      }));
      onUpdateSettings((current) => {
        const chartDrawings = { ...current.chartDrawings };
        if (nextDrawings.length > 0) chartDrawings[drawingsKey] = nextDrawings;
        else delete chartDrawings[drawingsKey];
        return {
          chartDisplay: { ...current.chartDisplay, ...(template.display ?? {}) },
          indicators: nextIndicators,
          chartDrawings,
        };
      });
      setChartTemplateMessage({
        tone: "ok",
        text: `Plantilla «${template.name}» aplicada al gráfico.`,
      });
    },
    [drawingsKey, onUpdateSettings],
  );

  const deleteChartTemplate = React.useCallback(
    (id: string) => {
      onUpdateSettings((current) => ({
        chartTemplates: current.chartTemplates.filter((item) => item.id !== id),
      }));
      setChartTemplateMessage(null);
    },
    [onUpdateSettings],
  );

  const setIndicatorParam = React.useCallback(
    (id: string, key: string, value: number | string) => {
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

  const openIndicatorSettings = React.useCallback((id: string) => {
    setIndicatorSettingsId(id);
  }, []);

  const closeIndicatorSettings = React.useCallback(() => {
    setIndicatorSettingsId(null);
  }, []);

  const resetIndicatorParams = React.useCallback(
    (id: string) => {
      onUpdateSettings((current) => ({
        indicators: current.indicators.map((item) => {
          if (item.id !== id) return item;
          const params: Record<string, number | string> = {};
          for (const param of indicatorMeta(item.kind).params) params[param.key] = param.default;
          return { ...item, params };
        }),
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
        runWrun(compiled, bars);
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
    setSettingsScriptId(null);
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
      setSettingsScriptId(null);
    }
  };

  const editScript = (script: ScriptConfig) => {
    setScriptDraft({ id: script.id, name: script.name, source: script.source });
    setScriptError(null);
    setScriptWarnings([]);
    setPineDraft(null);
    setSettingsScriptId(null);
    setDialogTab("scripts");
    setDialogOpen(true);
  };

  const openScriptSettings = (script: ScriptConfig) => {
    setScriptDraft(null);
    setScriptError(null);
    setScriptWarnings([]);
    setPineDraft(null);
    setPineError(null);
    setSettingsScriptId(script.id);
    setDialogTab("scripts");
    setDialogOpen(true);
  };

  // Órdenes del puente MCP (ui.open_panel): abrir el diálogo en la pestaña pedida.
  React.useEffect(() => {
    if (!dialogRequest) return;
    setDialogTab(dialogRequest.tab);
    setSettingsScriptId(dialogRequest.tab === "scripts" ? dialogRequest.scriptId : null);
    setScriptDraft(null);
    setScriptError(null);
    setScriptWarnings([]);
    setPineDraft(null);
    setPineError(null);
    setDialogOpen(true);
  }, [dialogRequest]);

  const updateScriptParam = (id: string, name: string, value: number | boolean) => {
    onUpdateSettings((current) => ({
      scripts: current.scripts.map((item) =>
        item.id === id
          ? { ...item, params: { ...(item.params ?? {}), [name]: value } }
          : item,
      ),
    }));
  };

  const updateScriptPlotStyle = (
    id: string,
    outputName: string,
    patch: { color?: string; visible?: boolean },
  ) => {
    onUpdateSettings((current) => ({
      scripts: current.scripts.map((item) => {
        if (item.id !== id) return item;
        const next = { ...(item.plotStyles?.[outputName] ?? {}), ...patch };
        return {
          ...item,
          plotStyles: { ...(item.plotStyles ?? {}), [outputName]: next },
        };
      }),
    }));
  };

  const resetScriptSettings = (id: string) => {
    onUpdateSettings((current) => ({
      scripts: current.scripts.map((item) => {
        if (item.id !== id) return item;
        const { params: _params, plotStyles: _plotStyles, ...rest } = item;
        return rest;
      }),
    }));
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
      drawingLabel,
      onCreateDrawing: handleCreateDrawing,
      onCreateDrawings: handleCreateDrawings,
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
    drawingLabel,
    handleCreateDrawing,
    handleCreateDrawings,
    handleEraseDrawing,
  ]);

  const settingsScript = settingsScriptId
    ? (settings.scripts.find((item) => item.id === settingsScriptId) ?? null)
    : null;
  const settingsView = settingsScriptId
    ? scriptViews.find((view) => view.script.id === settingsScriptId)
    : undefined;
  const settingsMeta = React.useMemo<WrunMeta | null>(() => {
    if (!settingsScript) return null;
    if (settingsView?.meta) return settingsView.meta;
    if (!isWrunSource(settingsScript.source)) return null;
    try {
      return parseWrunSource(settingsScript.source).meta;
    } catch {
      return null;
    }
  }, [settingsScript, settingsView]);

  const strategyViews = React.useMemo(
    () => scriptViews.filter((view) => view.script.enabled && view.strategy),
    [scriptViews],
  );
  const activeStrategyView =
    strategyViews.find((view) => view.script.id === testerScriptId) ?? strategyViews[0] ?? null;

  const filteredCatalog = React.useMemo(() => {
    const query = catalogQuery.trim().toLowerCase();
    return WRUN_CATALOG.filter((item) => {
      if (catalogCategory !== "Todas" && item.category !== catalogCategory) return false;
      if (!query) return true;
      return `${item.name} ${item.description} ${item.category}`.toLowerCase().includes(query);
    });
  }, [catalogQuery, catalogCategory]);

  const filteredIndicators = React.useMemo(() => {
    const query = indicatorQuery.trim().toLowerCase();
    return INDICATOR_META.filter((meta) => {
      if (indicatorCategory !== "Todos" && meta.category !== indicatorCategory) return false;
      if (!query) return true;
      return `${meta.name} ${meta.short} ${meta.description} ${meta.category}`
        .toLowerCase()
        .includes(query);
    });
  }, [indicatorQuery, indicatorCategory]);

  const buildLlmPrompt = React.useCallback((): string => {
    if (!scriptDraft) return "";
    const numbered = scriptDraft.source
      .split("\n")
      .map((line, index) => `${String(index + 1).padStart(3, " ")} | ${line}`)
      .join("\n");
    return [
      "# Script wrun-ts para WATATRADING",
      "",
      "Escribe o corrige un script en wrun-ts (dialecto TypeScript de AssemblyScript 0.27, compilado a WebAssembly).",
      "",
      "## Reglas",
      "- Primera línea: `//@lang=wrun-ts`.",
      "- Declaraciones solo al nivel superior (sin llaves):",
      "  - `param(\"x\", 1.0, { min, max, description })`, `param.int(\"n\", 14, {...})`, `param.bool(\"b\", true)`, `param.choice(\"modo\", [\"A\",\"B\"], \"A\")`.",
      "  - `output(\"nombre\", estilo, panel, { color: \"#RRGGBB\", width: 2, description })` con estilo line|histogram|stepline|dots|none y panel overlay|lower. Máximo 8 outputs.",
      "  - `strategy({ initialCapital, qtyType: \"fixed\"|\"percentOfEquity\"|\"cash\", qtyValue, commissionPercent, slippageBps, allowEntryIn: \"both\"|\"long\"|\"short\", maxDrawdownPercent, processOrdersOnClose })` para backtest.",
      "- Accesores generados: `p_x(): f64`, `pb_x(): bool`, `ps_x(): string` (choice), `out_nombre(valor): void`.",
      "- Hooks: estado en variables de módulo, `function onStart(): void` una vez y `function onBar(): void` por vela (obligatorio).",
      "- Datos de la vela: `bar.open() bar.high() bar.low() bar.close() bar.volume() bar.time() bar.index() bar.isLast() bar.count() bar.isClosed()`; helpers `hl2() hlc3() ohlc4() hlcc4()`.",
      "- Números f64 (escribe 1.0), periodos i32 (`i32(p_x())`). `isNaN(x)`, `nz(x, respaldo)`, `Math.*`.",
      "- Kit TA (método `.update(...)` devuelve NaN en calentamiento): Sma Ema Rma Wma Hma Vwma Alma Swma Linreg Median Percentile Variance Stdev Zscore Correlation Sum Change Mom Roc Cum Fixnan Rsi Cmo Tsi Cci Mfi Wpr Stoch Stochastic Macd Obv Tr Atr Bb Keltner Donchian Highest Lowest HighestBars LowestBars Adx Ichimoku Psar Supertrend Vwap Rising Falling PivotHigh PivotLow ValueWhen BarsSince Cross PineCross.",
      "- Estrategias: `strategy.long(\"id\").send()`, `.short(\"id\")`, `.qty(n)`/`.qtyPercent(p)`/`.limit(px)`/`.stop(px)`/`.profit(pts)`/`.loss(pts)`/`.trail(pts, offset)`; `strategy.exit(\"id\").from(\"entrada\")...send()`; `strategy.close(\"id\")`, `strategy.closeAll()`, `strategy.closeQty`, `strategy.closePercent`; lecturas `strategy.positionSize() positionAvgPrice() equity() cash() openProfit() netProfit() closedTrades()`.",
      "- Las declaraciones se borran en tiempo de compilación y se conserva el número de línea; el resto es TypeScript estricto (sin `any`, tipos explícitos en los parámetros).",
      "",
      "## Script actual",
      "```ts",
      numbered,
      "```",
      "",
      scriptError ? `## Error actual\n${scriptError}` : "## Estado\nCompila sin errores.",
      "",
      "Devuelve solo el código completo corregido o mejorado, listo para pegar.",
    ].join("\n");
  }, [scriptDraft, scriptError]);

  const copyScriptForLlm = async () => {
    const text = buildLlmPrompt();
    if (!text) return;
    let ok = false;
    try {
      await navigator.clipboard.writeText(text);
      ok = true;
    } catch {
      try {
        const area = document.createElement("textarea");
        area.value = text;
        area.style.position = "fixed";
        area.style.opacity = "0";
        document.body.appendChild(area);
        area.select();
        ok = document.execCommand("copy");
        document.body.removeChild(area);
      } catch {
        ok = false;
      }
    }
    setCopiedScript(ok);
    if (ok) window.setTimeout(() => setCopiedScript(false), 1800);
  };

  React.useEffect(() => {
    if (!displayMenuOpen) return;
    const onDown = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest("[data-display-menu]")) return;
      setDisplayMenuOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setDisplayMenuOpen(false);
    };
    window.addEventListener("pointerdown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [displayMenuOpen]);

  const display = settings.chartDisplay;
  const lastBarForClock = bars.length > 0 ? bars[bars.length - 1] : undefined;
  const intervalSecs = INTERVAL_SECONDS[interval];
  const secsLeft =
    lastBarForClock &&
    typeof lastBarForClock.time === "number" &&
    Number.isFinite(intervalSecs)
      ? Math.max(0, Math.ceil(lastBarForClock.time + intervalSecs - Date.now() / 1000))
      : null;
  const countdownText =
    secsLeft == null
      ? null
      : `${String(Math.floor(secsLeft / 60)).padStart(2, "0")}:${String(secsLeft % 60).padStart(2, "0")}`;
  const updateDisplay = React.useCallback(
    (patch: Partial<ChartDisplaySettings>) => {
      onUpdateSettings((current) => ({ chartDisplay: { ...current.chartDisplay, ...patch } }));
    },
    [onUpdateSettings],
  );
  const appearanceKey = `${settings.appearance.theme}|${settings.appearance.colorScheme}|${settings.appearance.glow ? "glow" : "flat"}|${settings.appearance.density}|${settings.appearance.radius}`;
  const handleChartHandle = React.useCallback((handle: PriceChartHandle | null) => {
    chartHandleRef.current = handle;
  }, []);
  const handleVisibleRange = React.useCallback((range: VisibleBarRange | null) => {
    setVisibleRange(range);
  }, []);
  const handlePaneLayout = React.useCallback((layout: IndicatorPaneLayout[]) => {
    setPaneLayout(layout);
  }, []);
  const chartImageName = () =>
    `${prettySymbol(symbol).replace(/[^A-Za-z0-9_-]+/g, "_")}_${interval}.png`;

  const downloadImageUrl = (url: string) => {
    const link = document.createElement("a");
    link.href = url;
    link.download = chartImageName();
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const downloadChartImage = () => {
    const url = chartHandleRef.current?.screenshot();
    if (!url) return;
    downloadImageUrl(url);
  };

  const openCapture = () => {
    const url = chartHandleRef.current?.screenshot();
    if (!url) return;
    setCaptureUrl(url);
    setCaptureNotice(null);
    setCaptureOpen(true);
  };

  const captureBlob = async (): Promise<Blob | null> => {
    if (!captureUrl) return null;
    const response = await fetch(captureUrl);
    return response.blob();
  };

  const copyCaptureToClipboard = async () => {
    setCaptureBusy(true);
    try {
      const blob = await captureBlob();
      if (!blob) throw new Error("Sin captura");
      if (!navigator.clipboard?.write || typeof ClipboardItem === "undefined") {
        throw new Error("Portapapeles de imágenes no disponible");
      }
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      setCaptureNotice("Imagen copiada al portapapeles.");
    } catch {
      setCaptureNotice(
        "No se pudo copiar la imagen al portapapeles. Puedes descargarla en PNG.",
      );
    } finally {
      setCaptureBusy(false);
    }
  };

  const shareCapture = async () => {
    setCaptureBusy(true);
    try {
      const blob = await captureBlob();
      if (!blob) throw new Error("Sin captura");
      const file = new File([blob], chartImageName(), { type: "image/png" });
      const canShareFiles =
        typeof navigator.share === "function" &&
        (typeof navigator.canShare !== "function" || navigator.canShare({ files: [file] }));
      if (canShareFiles) {
        await navigator.share({
          files: [file],
          title: `${prettySymbol(symbol)} · ${INTERVAL_LABELS[interval]}`,
          text: `Gráfico de ${prettySymbol(symbol)} en WATATRADING`,
        });
        setCaptureNotice("Captura compartida.");
      } else {
        let copied = false;
        try {
          if (navigator.clipboard?.write && typeof ClipboardItem !== "undefined") {
            await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
            copied = true;
          }
        } catch {
          copied = false;
        }
        if (copied) {
          setCaptureNotice(
            "Compartir no está disponible en este entorno; la imagen se copió al portapapeles.",
          );
        } else if (captureUrl) {
          downloadImageUrl(captureUrl);
          setCaptureNotice(
            "Compartir no está disponible aquí; la captura se descargó en PNG.",
          );
        } else {
          throw new Error("Compartir no disponible");
        }
      }
    } catch (error) {
      if ((error as Error)?.name !== "AbortError") {
        setCaptureNotice("No se pudo compartir la captura. Puedes copiarla o descargarla.");
      }
    } finally {
      setCaptureBusy(false);
    }
  };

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
    setOpenGroup(null);
    setObjectsOpen(false);
    setClearArmed(false);
    setTool((current) => (current === next && next !== "cursor" ? "cursor" : next));
  };

  const allowedIntervals = intervalsForSymbol(symbol);

  const toggleGroup = (group: ToolGroup, event: React.MouseEvent<HTMLButtonElement>) => {
    const button = event.currentTarget.getBoundingClientRect();
    const sectionRect = event.currentTarget.closest("section")?.getBoundingClientRect();
    const railRect = event.currentTarget.closest("[data-drawing-rail]")?.getBoundingClientRect();
    let pos: { top?: number; bottom?: number } = { top: 6 };
    if (sectionRect && railRect) {
      const horizontal = railRect.width > railRect.height;
      if (horizontal && railRect.top > sectionRect.top + sectionRect.height * 0.6) {
        // Barra inferior (móvil): el menú crece hacia arriba desde la barra.
        pos = { bottom: sectionRect.bottom - railRect.top + 6 };
      } else if (horizontal) {
        pos = { top: Math.max(6, railRect.bottom - sectionRect.top + 6) };
      } else {
        pos = {
          top: Math.max(6, Math.min(button.top - sectionRect.top, sectionRect.height - 200)),
        };
      }
    }
    setObjectsOpen(false);
    setClearArmed(false);
    setOpenGroup((current) => (current?.id === group.id ? null : { id: group.id, ...pos }));
  };

  const toggleObjects = (event: React.MouseEvent<HTMLButtonElement>) => {
    if (objectsOpen) {
      setObjectsOpen(false);
      setClearArmed(false);
      return;
    }
    const button = event.currentTarget.getBoundingClientRect();
    const sectionRect = event.currentTarget.closest("section")?.getBoundingClientRect();
    const railRect = event.currentTarget.closest("[data-drawing-rail]")?.getBoundingClientRect();
    let pos: { top?: number; bottom?: number } = { top: 6 };
    if (sectionRect && railRect) {
      const horizontal = railRect.width > railRect.height;
      if (horizontal && railRect.top > sectionRect.top + sectionRect.height * 0.6) {
        pos = { bottom: sectionRect.bottom - railRect.top + 6 };
      } else if (horizontal) {
        pos = { top: Math.max(6, railRect.bottom - sectionRect.top + 6) };
      } else {
        pos = {
          top: Math.max(6, Math.min(button.top - sectionRect.top, sectionRect.height - 320)),
        };
      }
    }
    setObjectsPos(pos);
    setClearArmed(false);
    setOpenGroup(null);
    setObjectsOpen(true);
  };

  const renderDrawTools = () => (
    <>
      <ToolButton
        active={tool === CURSOR_TOOL.id}
        onClick={() => selectTool(CURSOR_TOOL.id)}
        label={CURSOR_TOOL.label}
      >
        {CURSOR_TOOL.icon}
      </ToolButton>
      <div className="my-0.5 h-px w-6 shrink-0 bg-line max-lg:mx-0.5 max-lg:my-0 max-lg:h-5 max-lg:w-px" />
      <ToolButton
        active={tool === "linear_pencil"}
        onClick={() => selectTool("linear_pencil")}
        label="Lápiz lineal · arrastra o haz clic en dos puntos"
      >
        <PenLine className="h-4 w-4" />
      </ToolButton>
      <ToolButton
        active={tool === "divergence"}
        onClick={() => selectTool("divergence")}
        label="Línea de divergencia · empareja precio e indicador"
      >
        <GitCompareArrows className="h-4 w-4" />
      </ToolButton>
      {TOOL_GROUPS.map((group) => {
        const groupActive = group.items.some(
          (item) =>
            item.id === tool &&
            item.id !== "linear_pencil" &&
            item.id !== "divergence",
        );
        return (
          <ToolButton
            key={group.id}
            active={groupActive || openGroup?.id === group.id}
            onClick={(event) => toggleGroup(group, event)}
            label={`${group.label} · ${group.items.length} herramientas`}
          >
            {group.icon}
          </ToolButton>
        );
      })}
      <div className="my-0.5 h-px w-6 shrink-0 bg-line max-lg:mx-0.5 max-lg:my-0 max-lg:h-5 max-lg:w-px" />
      <ToolButton
        active={tool === ERASER_TOOL.id}
        onClick={() => selectTool(ERASER_TOOL.id)}
        label={ERASER_TOOL.label}
      >
        {ERASER_TOOL.icon}
      </ToolButton>
      <div className="my-0.5 h-px w-6 shrink-0 bg-line max-lg:mx-0.5 max-lg:my-0 max-lg:h-5 max-lg:w-px" />
      <ToolButton
        active={settings.drawingTools.magnet}
        onClick={toggleMagnet}
        label="Imán · ajustar los puntos al OHLC de la vela"
      >
        <Magnet className="h-4 w-4" />
      </ToolButton>
      <ToolButton
        active={settings.drawingTools.stayInMode}
        onClick={toggleStayInMode}
        label="Mantener herramienta · no volver al cursor tras dibujar"
      >
        <Pin className="h-4 w-4" />
      </ToolButton>
      <ToolButton active={objectsOpen} onClick={toggleObjects} label="Objetos del gráfico">
        <Layers className="h-4 w-4" />
      </ToolButton>
      <div className="my-0.5 h-px w-6 shrink-0 bg-line max-lg:mx-0.5 max-lg:my-0 max-lg:h-5 max-lg:w-px" />
      <ToolButton onClick={handleUndo} disabled={undoStack.length === 0} label="Deshacer (Ctrl+Z)">
        <Undo2 className="h-4 w-4" />
      </ToolButton>
      <ToolButton onClick={handleRedo} disabled={redoStack.length === 0} label="Rehacer (Ctrl+Y)">
        <Redo2 className="h-4 w-4" />
      </ToolButton>
      <ToolButton
        onClick={handleClearDrawings}
        disabled={drawings.length === 0}
        label="Borrar todos los dibujos"
      >
        <Trash2 className="h-4 w-4" />
      </ToolButton>
    </>
  );

  const renderDisplayMenu = () =>
    displayMenuOpen ? (
      <div
        role="menu"
        aria-label="Opciones del gráfico"
        className="absolute right-0 top-full z-40 mt-1.5 max-h-[70vh] w-[304px] overflow-y-auto rounded-[12px] border border-line bg-panel p-2.5 shadow-[var(--shadow-panel)] max-lg:fixed max-lg:inset-x-2 max-lg:bottom-[92px] max-lg:top-auto max-lg:z-50 max-lg:mt-0 max-lg:max-h-[60vh] max-lg:w-auto max-lg:overscroll-contain max-lg:rounded-[14px] max-lg:p-3 max-lg:shadow-[0_24px_80px_-20px_rgba(0,0,0,0.9)]"
      >
        <p className="px-1 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-dim">
          Tipo de gráfico
        </p>
        <div className="grid grid-cols-2 gap-1">
          {CHART_TYPE_OPTIONS.map((option) => (
            <button
              key={option.id}
              type="button"
              role="menuitemradio"
              aria-checked={display.chartType === option.id}
              onClick={() => updateDisplay({ chartType: option.id })}
              className={cn(
                "rounded-[8px] px-2 py-1.5 text-left text-[11.5px] transition-colors max-lg:py-2.5 max-lg:text-[12.5px]",
                display.chartType === option.id
                  ? "bg-brand/15 text-brand"
                  : "text-fg/85 hover:bg-white/[0.06] hover:text-fg",
              )}
            >
              {option.label}
            </button>
          ))}
        </div>
        <p className="px-1 pb-1.5 pt-3 text-[10px] font-semibold uppercase tracking-[0.12em] text-dim">
          Escala de precios
        </p>
        <div className="flex items-center gap-1 rounded-[10px] border border-line bg-panel-2 p-0.5">
          {SCALE_MODE_OPTIONS.map((option) => (
            <button
              key={option.id}
              type="button"
              role="menuitemradio"
              aria-checked={display.scaleMode === option.id}
              onClick={() => updateDisplay({ scaleMode: option.id })}
              className={cn(
                "num flex-1 rounded-[7px] px-2 py-1 text-[11px] font-medium transition-colors max-lg:py-2 max-lg:text-[12px]",
                display.scaleMode === option.id
                  ? "bg-white/[0.09] text-fg"
                  : "text-muted hover:text-fg",
              )}
            >
              {option.label}
            </button>
          ))}
        </div>
        <p className="px-1 pb-1.5 pt-3 text-[10px] font-semibold uppercase tracking-[0.12em] text-dim">
          Zona horaria
        </p>
        <div className="flex items-center gap-1 rounded-[10px] border border-line bg-panel-2 p-0.5">
          {TIMEZONE_OPTIONS.map((option) => (
            <button
              key={option.id}
              type="button"
              role="menuitemradio"
              aria-checked={display.timezone === option.id}
              onClick={() => updateDisplay({ timezone: option.id })}
              className={cn(
                "flex-1 rounded-[7px] px-2 py-1 text-[11px] font-medium transition-colors max-lg:py-2 max-lg:text-[12px]",
                display.timezone === option.id
                  ? "bg-white/[0.09] text-fg"
                  : "text-muted hover:text-fg",
              )}
            >
              {option.label}
            </button>
          ))}
        </div>
        <div className="mt-2.5 border-t border-line pt-2">
          {DISPLAY_TOGGLES.map((item) => {
            const active = Boolean(display[item.key]);
            return (
              <button
                key={item.key}
                type="button"
                role="menuitemcheckbox"
                aria-checked={active}
                onClick={() =>
                  updateDisplay({ [item.key]: !active } as Partial<ChartDisplaySettings>)
                }
                className="flex w-full items-center justify-between gap-2 rounded-[8px] px-1.5 py-1.5 text-left text-[11.5px] text-fg/85 transition-colors hover:bg-white/[0.06] hover:text-fg max-lg:px-2.5 max-lg:py-2.5 max-lg:text-[12.5px]"
              >
                <span>{item.label}</span>
                <span
                  className={cn(
                    "inline-flex h-4 w-4 items-center justify-center rounded-[5px] border transition-colors max-lg:h-5 max-lg:w-5",
                    active
                      ? "border-brand/60 bg-brand/20 text-brand"
                      : "border-line bg-panel-2 text-transparent",
                  )}
                >
                  <Check className="h-3 w-3" />
                </span>
              </button>
            );
          })}
        </div>
      </div>
    ) : null;

  return (
    <div className="relative flex min-h-0 flex-1 flex-col gap-2.5 px-3 pb-3 pt-2.5 max-lg:gap-0 max-lg:px-0 max-lg:pb-0 max-lg:pt-0">
      <header
        data-tauri-drag-region
        className={cn(
          "panel relative flex select-none flex-wrap items-center gap-x-2 gap-y-2 px-3 py-2 max-lg:hidden",
          desktop && "pr-[118px]",
        )}
      >
        <div className="flex min-w-0 basis-full items-center gap-2 max-lg:gap-1.5 lg:contents">
          <Button
            variant="ghost"
            size="sm"
            onClick={onClose}
            title="Volver al terminal"
            className="max-lg:h-8 max-lg:shrink-0 max-lg:px-2"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span className="max-lg:hidden">Volver</span>
          </Button>
          <span className="hidden h-6 w-px shrink-0 bg-line sm:block" />
          <div className="flex min-w-0 items-baseline gap-2">
            <span className="num text-[15px] font-semibold leading-none text-fg max-lg:text-[14px]">
              {prettySymbol(symbol)}
            </span>
            <span
              className="max-w-[200px] truncate text-[11.5px] text-muted max-lg:hidden"
              title={name}
            >
              {name}
            </span>
          </div>
          <div className="flex shrink-0 items-baseline gap-2 max-lg:gap-1">
            <span className="num text-[13px] font-semibold leading-none text-fg">
              {formatQuotePrice(symbol, price)}
            </span>
            {changePercent != null ? (
              <span
                className={cn(
                  "num inline-flex items-center gap-0.5 text-[11.5px] max-lg:text-[11px]",
                  changeTone,
                )}
              >
                {up ? (
                  <ArrowUpRight className="h-3.5 w-3.5" />
                ) : (
                  <ArrowDownRight className="h-3.5 w-3.5" />
                )}
                <span className="hidden lg:inline">
                  {change != null
                    ? formatSignedQuoteChange(symbol, change, price != null && price < 1 ? 4 : 2)
                    : ""}
                  {` (${formatSignedPercent(changePercent)})`}
                </span>
                <span className="lg:hidden">{`(${formatSignedPercent(changePercent)})`}</span>
              </span>
            ) : null}
          </div>
        </div>

        <div className="ml-auto flex flex-wrap items-center justify-end gap-1.5 max-lg:contents">
          <div className="no-scrollbar flex w-full items-center gap-1.5 overflow-x-auto overscroll-x-contain px-0.5 pb-0.5 lg:contents">
          <div
            className="flex items-center rounded-[10px] border border-line bg-panel-2 p-0.5 max-lg:shrink-0"
            role="group"
            aria-label="Intervalo de las velas"
          >
            <span className="pl-1.5 pr-1 text-[10px] font-semibold uppercase tracking-[0.08em] text-muted">
              Velas
            </span>
            {INTERVAL_BAR.filter((item) => allowedIntervals.includes(item)).map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => onInterval(item)}
                aria-pressed={item === selectedInterval}
                title={INTERVAL_LABELS[item]}
                className={cn(
                  "num h-7 min-w-[26px] rounded-[8px] px-1.5 text-[11px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 max-lg:h-8 max-lg:min-w-[32px] max-lg:px-2 max-lg:text-[12px]",
                  item === selectedInterval
                    ? "bg-brand/15 text-brand shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]"
                    : "text-muted hover:text-fg",
                )}
              >
                {INTERVAL_SHORT_LABELS[item]}
              </button>
            ))}
          </div>
          </div>
          <div className="no-scrollbar flex w-full items-center gap-1.5 overflow-x-auto overscroll-x-contain px-0.5 pb-0.5 lg:contents max-lg:[&>*]:shrink-0">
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
            className="max-lg:h-8 max-lg:px-2.5 max-lg:text-[12px]"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            Indicadores
            {configuredCount > 0 ? (
              <span className="num rounded-full bg-brand/15 px-1.5 text-[10px] leading-4 text-brand">
                {configuredCount}
              </span>
            ) : null}
          </Button>
          <span className="hidden max-lg:contents">
            <Button
              variant={metricsOpen ? "default" : "outline"}
              size="sm"
              onClick={() => setRightDock((current) => (current === "metrics" ? null : "metrics"))}
              aria-pressed={metricsOpen}
              title={metricsOpen ? "Ocultar métricas" : "Mostrar métricas"}
              className="max-lg:h-8 max-lg:px-2.5 max-lg:text-[12px]"
            >
              <Activity className="h-3.5 w-3.5" />
              Métricas
            </Button>
          </span>
          <div className="relative" data-display-menu>
            <Button
              variant={displayMenuOpen ? "default" : "outline"}
              size="sm"
              onClick={() => setDisplayMenuOpen((open) => !open)}
              aria-expanded={displayMenuOpen}
              aria-haspopup="menu"
              title="Tipo de gráfico, escala y opciones"
              className="max-lg:h-8 max-lg:px-2.5 max-lg:text-[12px]"
            >
              <CandlestickChart className="h-3.5 w-3.5" />
              {CHART_TYPE_OPTIONS.find((item) => item.id === display.chartType)?.label ?? "Velas"}
              <ChevronDown className="h-3 w-3 opacity-70" />
            </Button>
            {renderDisplayMenu()}
          </div>
          {display.showCountdown && countdownText ? (
            <span
              className="num inline-flex h-7 items-center gap-1.5 rounded-[8px] border border-line bg-white/[0.03] px-2 text-[10.5px] text-muted"
              title="Tiempo hasta el cierre de la vela actual"
            >
              <Timer className="h-3 w-3" aria-hidden="true" />
              {countdownText}
            </span>
          ) : null}
          <Button
            variant="outline"
            size="sm"
            onClick={() => setDataOpen(true)}
            title="Explorador de datos y exportación"
            className="max-lg:h-8 max-lg:px-2.5 max-lg:text-[12px]"
          >
            <Database className="h-3.5 w-3.5" />
            Datos
          </Button>
          <Button
            variant={replay.status === "off" ? "outline" : "default"}
            size="sm"
            onClick={toggleReplay}
            disabled={!data?.candles.length}
            title="Bar Replay: ocultar velas futuras y avanzar paso a paso (solo gráfico)"
            className="max-lg:h-8 max-lg:px-2.5 max-lg:text-[12px]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Replay
          </Button>
          <Button
            variant={domOpen ? "default" : "outline"}
            size="sm"
            onClick={() => setDomOpen((open) => !open)}
            title="Libro de órdenes L2 (solo lectura para cripto)"
            className="max-lg:h-8 max-lg:px-2.5 max-lg:text-[12px]"
          >
            <Layers className="h-3.5 w-3.5" />
            DOM
          </Button>
          {streamStatus === "live" ||
          streamStatus === "reconnecting" ||
          streamStatus === "connecting" ? (
            <span
              className={cn(
                "inline-flex h-7 items-center gap-1.5 rounded-[8px] border px-2 text-[10px] font-semibold uppercase tracking-[0.06em]",
                streamStatus === "live"
                  ? "border-up/35 bg-up/10 text-up"
                  : streamStatus === "connecting"
                    ? "border-brand/35 bg-brand/10 text-brand"
                    : "border-[#F59E0B]/35 bg-[#F59E0B]/10 text-[#FBBF24]",
              )}
              title={
                streamStatus === "live"
                  ? "WebSocket en tiempo real de Binance activo"
                  : streamStatus === "connecting"
                    ? "Conectando al WebSocket de Binance…"
                    : "Stream en silencio: reconectando y pausando ticks en vivo"
              }
            >
              <span
                className={cn(
                  "h-1.5 w-1.5 rounded-full",
                  streamStatus === "live"
                    ? "bg-up animate-pulse"
                    : streamStatus === "connecting"
                      ? "bg-brand animate-pulse"
                      : "bg-[#FBBF24]",
                )}
              />
              {streamStatus === "live"
                ? "LIVE"
                : streamStatus === "connecting"
                  ? "WS…"
                  : "RECONECTANDO"}
            </span>
          ) : null}
          <span className="hidden max-lg:contents">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setAlertNotice(null);
                setAlertOpen(true);
              }}
              title="Crear alerta sobre este activo"
              className="max-lg:h-8 max-lg:px-2.5 max-lg:text-[12px]"
            >
              <Bell className="h-3.5 w-3.5" />
              Alerta
            </Button>
          </span>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setPosSizeOpen(true)}
            title="Calculadora de tamaño de posición (Alt+P)"
            aria-label="Abrir calculadora de tamaño de posición"
          >
            <Calculator className="h-3.5 w-3.5" />
          </Button>
          {onOpenResearch ? (
            <Button
              variant="outline"
              size="sm"
              onClick={onOpenResearch}
              title="Centro de análisis: detalles, rendimiento, finanzas, noticias, opciones, notas…"
              className="max-lg:h-8 max-lg:px-2.5 max-lg:text-[12px]"
            >
              <BarChart3 className="h-3.5 w-3.5" />
              Análisis
            </Button>
          ) : null}
          <Button
            variant="ghost"
            size="icon"
            onClick={() => {
              setChartTemplateMessage(null);
              setChartTemplatesOpen(true);
            }}
            title="Plantillas de gráfico"
            aria-label="Abrir plantillas de gráfico"
          >
            <LayoutTemplate className="h-3.5 w-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={openCapture}
            title="Capturar y compartir gráfico"
            aria-label="Capturar y compartir gráfico"
          >
            <Camera className="h-3.5 w-3.5" />
          </Button>
          </div>
          <WindowControls
            desktop={desktop}
            variant="inline"
            className="absolute right-2 top-2"
          />
        </div>
      </header>

      <div
        role="tablist"
        aria-label="Gráficos abiertos"
        className="no-scrollbar panel hidden h-9 shrink-0 items-center gap-1 overflow-x-auto overscroll-x-contain px-2 lg:flex"
      >
        {chartTabs.map((tab) => {
          const active = tab.id === activeTabId;
          return (
            <div
              key={tab.id}
              className={cn(
                "flex h-7 shrink-0 items-center gap-0.5 rounded-[8px] border px-1 transition-colors duration-150",
                active
                  ? "border-brand/40 bg-brand/10 text-fg"
                  : "border-transparent text-muted hover:bg-white/[0.04] hover:text-fg",
              )}
            >
              <button
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => activateChartTab(tab)}
                title={`${tab.symbol} · ${INTERVAL_LABELS[tab.interval]}`}
                className="flex h-full items-center gap-1.5 rounded-[6px] px-1.5 text-[11.5px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20"
              >
                <span
                  className={cn(
                    "h-1.5 w-1.5 rounded-full",
                    active ? "bg-brand" : "bg-line",
                  )}
                  aria-hidden="true"
                />
                <span className="num">{prettySymbol(tab.symbol)}</span>
                <span className="num text-[10px] text-dim">{INTERVAL_SHORT_LABELS[tab.interval]}</span>
              </button>
              {chartTabs.length > 1 ? (
                <button
                  type="button"
                  onClick={() => closeChartTab(tab.id)}
                  title={`Cerrar pestaña de ${prettySymbol(tab.symbol)}`}
                  aria-label={`Cerrar pestaña de ${prettySymbol(tab.symbol)}`}
                  className="flex h-5 w-5 items-center justify-center rounded-[5px] text-muted transition-colors hover:bg-white/[0.08] hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20"
                >
                  <X className="h-3 w-3" />
                </button>
              ) : null}
            </div>
          );
        })}
        <button
          type="button"
          onClick={addChartTab}
          disabled={chartTabs.length >= 8}
          title={
            chartTabs.length >= 8
              ? "Máximo de 8 pestañas de gráfico"
              : "Abrir otro gráfico con otro activo"
          }
          aria-label="Abrir otro gráfico"
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] border border-line bg-panel-2 text-muted transition-colors duration-150 hover:border-brand/40 hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="relative flex min-h-0 flex-1 gap-2.5">
        {watchOpen ? (
          <div
            style={{ width: watchWidth }}
            className="relative hidden shrink-0 lg:block"
          >
            <aside className="panel flex h-full w-full flex-col overflow-hidden">
              <div className="flex items-center justify-between gap-2 border-b border-line px-3 py-2.5">
                <div className="flex min-w-0 items-center gap-2">
                  <Star className="h-3.5 w-3.5 shrink-0 text-brand" />
                  <h2 className="truncate text-[12px] font-semibold text-fg">
                    Lista de seguimiento
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setWatchOpen(false)}
                  title="Plegar lista de seguimiento"
                  aria-label="Plegar lista de seguimiento"
                  className={ICON_BUTTON}
                >
                  <PanelLeftClose className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 py-2">
                {watchGroups.length === 0 ? (
                  <p className="px-2 py-4 text-[11.5px] text-muted">
                    Sin activos en la lista.
                  </p>
                ) : (
                  watchGroups.map(([section, items]) => (
                    <section key={section} className="mb-3 last:mb-0">
                      <h3 className="mb-1 px-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-dim">
                        {section}
                      </h3>
                      <div className="space-y-0.5">
                        {items.map((item) => {
                          const quote = quotes?.[item.symbol];
                          const active = item.symbol === symbol;
                          return (
                            <button
                              key={item.symbol}
                              type="button"
                              onClick={() => onSelectSymbol?.(item.symbol)}
                              aria-current={active ? "true" : undefined}
                              title={`${item.symbol} · ${quote?.name ?? item.name}`}
                              className={cn(
                                "flex w-full flex-col gap-0.5 rounded-[8px] px-2 py-1.5 text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20",
                                active
                                  ? "bg-brand/10 ring-1 ring-inset ring-brand/30"
                                  : "hover:bg-white/[0.04]",
                              )}
                            >
                              <span className="flex items-center justify-between gap-2">
                                <span className="truncate text-[11.5px] font-semibold text-fg">
                                  {prettySymbol(item.symbol)}
                                </span>
                                <span className="num shrink-0 text-[11px] font-medium text-fg">
                                  {quote ? formatQuotePrice(item.symbol, quote.price) : "—"}
                                </span>
                              </span>
                              <span className="flex items-center justify-between gap-2">
                                <span className="truncate text-[10px] text-muted">
                                  {quote?.name ?? item.name}
                                </span>
                                <span
                                  className={cn(
                                    "num shrink-0 text-[10px] font-medium",
                                    toneClass(quote?.changePercent ?? null),
                                  )}
                                >
                                  {formatSignedPercent(quote?.changePercent ?? null)}
                                </span>
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </section>
                  ))
                )}
              </div>
            </aside>
            <ResizeHandle
              label="Redimensionar lista de seguimiento"
              className="right-[-6px]"
              onDelta={(dx) =>
                setWatchWidth((width) => Math.max(190, Math.min(380, width + dx)))
              }
            />
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setWatchOpen(true)}
            title="Mostrar lista de seguimiento"
            aria-label="Mostrar lista de seguimiento"
            className="panel hidden w-10 shrink-0 flex-col items-center gap-2 py-3 text-muted transition-colors duration-150 hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 lg:flex"
          >
            <Star className="h-3.5 w-3.5 text-brand" />
            <PanelLeftOpen className="h-3.5 w-3.5" />
            <span className="text-[10px] font-semibold uppercase tracking-[0.12em] [writing-mode:vertical-rl]">
              Lista
            </span>
          </button>
        )}

        <div className="relative flex min-h-0 min-w-0 flex-1 flex-col gap-2.5 max-lg:gap-0">
        <section className="panel relative flex min-h-0 min-w-0 flex-1 overflow-hidden max-lg:flex-col max-lg:rounded-none max-lg:border-0">
          <div
            className="no-scrollbar flex w-11 shrink-0 flex-col items-center gap-1 border-r border-line bg-panel-2/40 py-2 max-lg:hidden"
            data-drawing-rail
          >
            {renderDrawTools()}
          </div>

          {openGroup ? (
            (() => {
              const group = TOOL_GROUPS.find((item) => item.id === openGroup.id);
              if (!group) return null;
              return (
                <>
                  <div
                    className="absolute inset-0 z-20"
                    onClick={() => setOpenGroup(null)}
                    aria-hidden="true"
                  />
                  <div
                    className="absolute left-[46px] z-30 flex w-64 flex-col overflow-hidden rounded-[12px] border border-line bg-panel p-1.5 shadow-[var(--shadow-panel)] max-lg:left-2 max-lg:right-2 max-lg:w-auto"
                    style={
                      openGroup.bottom != null
                        ? {
                            bottom: openGroup.bottom,
                            maxHeight: `calc(100% - ${openGroup.bottom + 6}px)`,
                          }
                        : {
                            top: openGroup.top ?? 6,
                            maxHeight: `calc(100% - ${(openGroup.top ?? 6) + 6}px)`,
                          }
                    }
                  >
                    <p className="shrink-0 px-2 pb-1 pt-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-dim">
                      {group.label}
                    </p>
                    <div className="min-h-0 flex-1 overflow-y-auto">
                      {group.items.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            setOpenGroup(null);
                            setTool(item.id);
                          }}
                          className={cn(
                            "flex w-full items-center gap-2 rounded-[8px] px-2 py-1.5 text-left text-[12px] transition-colors max-lg:py-2.5 max-lg:px-2.5 max-lg:text-[13px]",
                            tool === item.id
                              ? "bg-brand/12 text-brand"
                              : "text-fg/85 hover:bg-white/[0.06] hover:text-fg",
                          )}
                        >
                          <span className="shrink-0">{item.icon}</span>
                          <span className="min-w-0 flex-1 truncate">{item.label}</span>
                          {tool === item.id ? <Check className="h-3.5 w-3.5 shrink-0" /> : null}
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              );
            })()
          ) : null}

          {objectsOpen ? (
            <>
              <div
                className="absolute inset-0 z-20"
                onClick={() => {
                  setObjectsOpen(false);
                  setClearArmed(false);
                }}
                aria-hidden="true"
              />
              <div
                className="absolute left-[46px] z-30 flex w-[320px] flex-col overflow-hidden rounded-[12px] border border-line bg-panel p-1.5 shadow-[var(--shadow-panel)] max-lg:left-2 max-lg:right-2 max-lg:w-auto"
                style={
                  objectsPos.bottom != null
                    ? {
                        bottom: objectsPos.bottom,
                        maxHeight: `calc(100% - ${objectsPos.bottom + 6}px)`,
                      }
                    : {
                        top: objectsPos.top ?? 6,
                        maxHeight: `calc(100% - ${(objectsPos.top ?? 6) + 6}px)`,
                      }
                }
              >
                <div className="flex shrink-0 items-center justify-between gap-2 px-2 pb-1.5 pt-1">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-dim">
                    {drawings.length} {drawings.length === 1 ? "objeto" : "objetos"}
                  </p>
                  {drawings.length > 0 ? (
                    clearArmed ? (
                      <span className="flex items-center gap-1">
                        <span className="text-[10.5px] text-muted">¿Seguro?</span>
                        <button
                          type="button"
                          onClick={() => {
                            handleClearDrawings();
                            setClearArmed(false);
                          }}
                          title="Confirmar y borrar todos los objetos"
                          className="rounded-[6px] px-1.5 py-0.5 text-[10.5px] font-medium text-down transition-colors hover:bg-down/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 max-lg:px-2 max-lg:py-1.5 max-lg:text-[11.5px]"
                        >
                          Sí, borrar
                        </button>
                        <button
                          type="button"
                          onClick={() => setClearArmed(false)}
                          title="Cancelar"
                          className="rounded-[6px] px-1.5 py-0.5 text-[10.5px] font-medium text-muted transition-colors hover:bg-white/[0.06] hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 max-lg:px-2 max-lg:py-1.5 max-lg:text-[11.5px]"
                        >
                          Cancelar
                        </button>
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setClearArmed(true)}
                        title="Borrar todos los objetos del gráfico"
                        className="rounded-[6px] px-1.5 py-0.5 text-[10.5px] font-medium text-muted transition-colors hover:bg-down/10 hover:text-down focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 max-lg:px-2 max-lg:py-1.5 max-lg:text-[11.5px]"
                      >
                        Borrar todos
                      </button>
                    )
                  ) : null}
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto">
                  {drawings.length === 0 ? (
                    <p className="rounded-[10px] border border-dashed border-line px-3 py-4 text-center text-[11px] text-muted">
                      Sin objetos en este gráfico.
                    </p>
                  ) : (
                    drawings.map((drawing) => (
                      <div
                        key={drawing.id}
                        className={cn(
                          "flex items-center gap-1 rounded-[8px] px-1.5 py-1 transition-colors hover:bg-white/[0.04]",
                          drawing.hidden && "opacity-60",
                        )}
                      >
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: drawing.color }}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex min-w-0 items-center gap-1">
                            <p
                              className={cn(
                                "truncate text-[11.5px] font-medium",
                                drawing.hidden ? "text-muted line-through" : "text-fg",
                              )}
                            >
                              {TOOL_BY_ID[drawing.kind]?.label ?? drawing.kind}
                            </p>
                            {drawing.pane ? (() => {
                              const paneLabel = drawing.pane.startsWith("script:")
                                ? (settings.scripts.find((s) => `script:${s.id}` === drawing.pane)?.name ?? "Script")
                                : (() => {
                                    const ind = settings.indicators.find((i) => i.id === drawing.pane);
                                    return ind ? indicatorTitle(ind).split(" ")[0] : "Panel";
                                  })();
                              return (
                                <span
                                  className="shrink-0 rounded bg-white/[0.08] px-1 py-px text-[9px] font-medium uppercase tracking-[0.04em] text-muted"
                                  title={`Panel inferior: ${paneLabel}`}
                                >
                                  {paneLabel}
                                </span>
                              );
                            })() : null}
                          </div>
                          {drawing.text ? (
                            <p className="truncate text-[10.5px] text-dim" title={drawing.text}>
                              {drawing.text}
                            </p>
                          ) : null}
                        </div>
                        <button
                          type="button"
                          onClick={() => handleToggleDrawingHidden(drawing.id)}
                          title={drawing.hidden ? "Mostrar objeto" : "Ocultar objeto"}
                          aria-label={drawing.hidden ? "Mostrar objeto" : "Ocultar objeto"}
                          className={ICON_BUTTON}
                        >
                          {drawing.hidden ? (
                            <EyeOff className="h-3.5 w-3.5" />
                          ) : (
                            <Eye className="h-3.5 w-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleDrawingLocked(drawing.id)}
                          title={drawing.locked ? "Desbloquear objeto" : "Bloquear objeto"}
                          aria-label={drawing.locked ? "Desbloquear objeto" : "Bloquear objeto"}
                          className={ICON_BUTTON}
                        >
                          {drawing.locked ? (
                            <Lock className="h-3.5 w-3.5" />
                          ) : (
                            <LockOpen className="h-3.5 w-3.5" />
                          )}
                        </button>
                        {!drawing.pane && ALERTABLE_DRAWINGS.has(drawing.kind) && onChangeAlerts ? (() => {
                          const hasAlert = Boolean(linkedAlertFor(drawing));
                          return (
                            <button
                              type="button"
                              onClick={() => handleToggleDrawingAlert(drawing)}
                              title={
                                hasAlert
                                  ? "Quitar alerta de cruce"
                                  : "Crear alerta de cruce en 1 clic"
                              }
                              aria-label={
                                hasAlert
                                  ? "Quitar alerta de cruce"
                                  : "Crear alerta de cruce en 1 clic"
                              }
                              className={cn(
                                ICON_BUTTON,
                                hasAlert && "text-brand",
                              )}
                            >
                              {hasAlert ? (
                                <BellRing className="h-3.5 w-3.5" />
                              ) : (
                                <Bell className="h-3.5 w-3.5" />
                              )}
                            </button>
                          );
                        })() : null}
                        <button
                          type="button"
                          onClick={() => handleDuplicateDrawing(drawing)}
                          title="Duplicar objeto"
                          aria-label="Duplicar objeto"
                          className={ICON_BUTTON}
                        >
                          <Copy className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveDrawing(drawing.id)}
                          title="Eliminar objeto"
                          aria-label="Eliminar objeto"
                          className={ICON_BUTTON}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </>
          ) : null}

          <div ref={chartAreaRef} className="relative min-h-0 min-w-0 flex-1">
            {error ? (
              <div className="flex h-full flex-col items-center justify-center gap-2.5 px-6 text-center">
                <span className="flex h-9 w-9 items-center justify-center rounded-full border border-down/25 bg-down/10">
                  <AlertTriangle className="h-4 w-4 text-down" />
                </span>
                <p className="text-[12.5px] font-medium text-fg">
                  No se pudo cargar el gráfico de {prettySymbol(symbol)}
                </p>
                <p className="max-w-[400px] break-words text-[11px] leading-relaxed text-muted">
                  {error}
                </p>
                <Button variant="default" size="sm" onClick={onRefresh} className="mt-1">
                  <RefreshCw className="h-3 w-3" />
                  Reintentar
                </Button>
              </div>
            ) : chartData ? (
              <PriceChart
                data={chartData}
                interval={interval}
                loading={loading}
                live={effectiveLive}
                viewKey={`${symbol}|${dataRange}|${interval}|${replay.status === "off" ? "live" : "replay"}`}
                workspace={workspace}
                display={display}
                appearanceKey={appearanceKey}
                onVisibleRangeChange={handleVisibleRange}
                onChartHandle={handleChartHandle}
                onPaneLayout={handlePaneLayout}
                magnet={settings.drawingTools.magnet}
                onDrawingComplete={handleDrawingComplete}
              />
            ) : (
              <div className="flex h-full items-center justify-center gap-2 text-[12px] text-muted">
                <Loader2 className="h-4 w-4 animate-spin text-brand" />
                Cargando {prettySymbol(symbol)} · {rangeKey}…
              </div>
            )}

            {domOpen ? (
              <div className="absolute right-[76px] top-3 z-30 max-lg:right-2">
                <OrderBookPanel
                  key={symbol}
                  symbol={symbol}
                  onClose={() => setDomOpen(false)}
                />
              </div>
            ) : null}

            {replay.status !== "off" && data ? (
              <div className="pointer-events-auto absolute bottom-9 left-1/2 z-30 -translate-x-1/2">
                <ChartReplayBar
                  state={replay}
                  totalBars={data.candles.length}
                  currentLabel={replayBarLabel}
                  onTogglePlay={() => setReplay((prev) => togglePlayChartReplay(prev))}
                  onStep={(delta) =>
                    setReplay((prev) => stepChartReplay(prev, data.candles, delta))
                  }
                  onSpeed={(speed) =>
                    setReplay((prev) => setChartReplaySpeed(prev, speed))
                  }
                  onSeek={(index) =>
                    setReplay((prev) => seekChartReplay(prev, data.candles, index))
                  }
                  onExit={() => setReplay(stopChartReplay())}
                />
              </div>
            ) : null}

            {data && !error ? (
              <div className="pointer-events-none absolute left-3 top-2.5 z-10 max-w-[calc(100%-150px)] max-lg:left-2 max-lg:top-2 max-lg:max-w-[calc(100%-74px)]">
                <div className="max-lg:hidden">
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-[11px] text-muted">
                    <span className="num text-[11.5px] font-semibold text-fg">{prettySymbol(symbol)}</span>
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
                </div>
                {mainLegendGroups.length > 0 ? (
                  <div className="mt-1.5 flex max-w-[620px] flex-col gap-0.5 max-lg:mt-1 max-lg:max-w-none max-lg:gap-1">
                    {mainLegendGroups.map((group) =>
                      group.kind === "indicator" ? (
                        <ChartLegendRow
                          key={group.id}
                          color={group.color}
                          title={group.title}
                          entries={group.entries}
                          status={group.status}
                          active={indicatorSettingsId === group.id}
                          hideTitle="Ocultar indicador"
                          settingsTitle="Configuración del indicador"
                          onHide={() => toggleIndicator(group.id)}
                          onSettings={() => openIndicatorSettings(group.id)}
                          formatValue={formatValue}
                        />
                      ) : (
                        <ChartLegendRow
                          key={group.id}
                          color={group.color}
                          title={group.title}
                          entries={group.entries}
                          hideTitle="Ocultar script"
                          settingsTitle="Ajustes del script"
                          onHide={() => toggleScript(group.id)}
                          onSettings={() => {
                            const view = scriptViews.find((item) => item.script.id === group.id);
                            if (view) openScriptSettings(view.script);
                          }}
                          formatValue={formatValue}
                        />
                      ),
                    )}
                  </div>
                ) : null}
                {hiddenIndicators.length > 0 ? (
                  <div className="pointer-events-auto mt-1.5 flex max-w-[620px] flex-wrap items-center gap-x-1.5 gap-y-1 text-[10.5px] max-lg:mt-1 max-lg:max-w-none">
                    <span className="inline-flex items-center gap-1 text-dim">
                      <EyeOff className="h-3 w-3" />
                      Ocultos
                    </span>
                    {hiddenIndicators.map((config) => (
                      <button
                        key={config.id}
                        type="button"
                        onClick={() => toggleIndicator(config.id)}
                        title={`Mostrar ${indicatorMeta(config.kind).name}`}
                        className="inline-flex max-w-[220px] items-center gap-1 rounded-full border border-line bg-panel/70 px-2 py-0.5 text-muted transition-colors hover:border-line-strong hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 max-lg:max-w-[180px] max-lg:px-2.5 max-lg:py-1 max-lg:text-[11px]"
                      >
                        <Eye className="h-3 w-3 shrink-0" />
                        <span className="truncate">{indicatorTitle(config)}</span>
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}

            {data && !error
              ? paneLayout.map((pane) => {
                  const group = legendGroups.find(
                    (item) => item.kind === "indicator" && item.id === pane.indicatorId,
                  );
                  if (!group) return null;
                  return (
                    <div
                      key={`pane-legend-${pane.indicatorId}`}
                      className="pointer-events-none absolute left-3 right-[84px] z-10 max-lg:left-2 max-lg:right-[72px]"
                      style={{ top: pane.top + 6 }}
                    >
                      <ChartLegendRow
                        color={group.color}
                        title={group.title}
                        entries={group.entries}
                        status={group.status}
                        active={indicatorSettingsId === group.id}
                        hideTitle="Ocultar indicador"
                        settingsTitle="Configuración del indicador"
                        onHide={() => toggleIndicator(group.id)}
                        onSettings={() => openIndicatorSettings(group.id)}
                        formatValue={formatValue}
                      />
                    </div>
                  );
                })
              : null}

            {settingsIndicator ? (
              <IndicatorSettingsWindow
                config={settingsIndicator}
                meta={indicatorMeta(settingsIndicator.kind)}
                title={indicatorTitle(settingsIndicator)}
                color={settingsAccent}
                boundsRef={chartAreaRef}
                onChange={(key, value) => setIndicatorParam(settingsIndicator.id, key, value)}
                onReset={() => resetIndicatorParams(settingsIndicator.id)}
                onToggle={() => toggleIndicator(settingsIndicator.id)}
                onRemove={() => removeIndicator(settingsIndicator.id)}
                onClose={closeIndicatorSettings}
              />
            ) : null}

            {tool !== "cursor" && data && !error ? (
              <div
                className={cn(
                  "pointer-events-none absolute left-1/2 z-10 flex -translate-x-1/2 items-center gap-2 whitespace-nowrap rounded-full border border-line bg-panel/90 px-3 py-1 text-[10.5px] text-muted shadow-[var(--shadow-panel)] max-lg:left-2 max-lg:right-2 max-lg:translate-x-0 max-lg:flex-wrap max-lg:justify-center max-lg:whitespace-normal max-lg:rounded-[12px] max-lg:px-2.5 max-lg:py-1.5 max-lg:text-center max-lg:text-[11px] max-lg:leading-snug",
                  replay.status !== "off" ? "bottom-20 max-lg:bottom-24" : "bottom-9 max-lg:bottom-8",
                )}
              >
                <span>
                  {describeToolHint(
                    tool,
                    typeof window !== "undefined" &&
                      window.matchMedia("(max-width: 1023px)").matches,
                  )}
                </span>
                {isAnnotationKind(tool as DrawingKind) ? (
                  <input
                    value={drawingLabel}
                    maxLength={120}
                    placeholder="Texto…"
                    aria-label="Texto de la anotación"
                    onChange={(event) => setDrawingLabel(event.target.value)}
                    className="pointer-events-auto h-6 w-36 rounded-full border border-line bg-panel-2 px-2 text-[10.5px] text-fg outline-none placeholder:text-dim focus:border-brand/50 max-lg:h-8 max-lg:min-w-0 max-lg:flex-1 max-lg:text-[12px]"
                  />
                ) : null}
                {tool !== "eraser" && drawingPointCount(tool as DrawingKind) === "many" ? (
                  <button
                    type="button"
                    onClick={() => chartHandleRef.current?.finishDraft()}
                    title="Terminar el dibujo con los puntos actuales"
                    className="pointer-events-auto inline-flex h-8 shrink-0 items-center rounded-full border border-line bg-panel-2 px-3 text-[11.5px] font-medium text-fg transition-colors hover:border-line-strong lg:hidden"
                  >
                    Terminar
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>

          <div
            className="hidden h-10 shrink-0 items-center gap-1 border-t border-line bg-panel/95 px-1 max-lg:flex"
            data-drawing-rail
          >
            <button
              type="button"
              onClick={() =>
                setMobileSheet((current) => (current === "symbol" ? null : "symbol"))
              }
              aria-label={`Activo y velas: ${prettySymbol(symbol)} ${INTERVAL_SHORT_LABELS[selectedInterval]}`}
              aria-expanded={mobileSheet === "symbol"}
              className="flex h-8 shrink-0 items-center gap-1 rounded-[8px] border border-line bg-panel-2 px-2 text-left transition-colors duration-150 active:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20"
            >
              <span className="num max-w-[84px] truncate text-[11.5px] font-semibold text-fg">
                {prettySymbol(symbol)}
              </span>
              <span className="text-[10.5px] text-muted">
                · {INTERVAL_SHORT_LABELS[selectedInterval]}
              </span>
              <ChevronUp
                className={cn(
                  "h-3 w-3 shrink-0 text-dim transition-transform duration-150",
                  mobileSheet === "symbol" && "rotate-180",
                )}
              />
            </button>
            <span aria-hidden="true" className="h-5 w-px shrink-0 bg-line" />
            <div className="no-scrollbar flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto overscroll-x-contain">
              <ToolButton
                active={dialogOpen && dialogTab === "indicators"}
                onClick={() => openIndicators("indicators")}
                label="Indicadores y scripts"
              >
                <span className="relative">
                  <SlidersHorizontal className="h-[15px] w-[15px]" />
                  {configuredCount > 0 ? (
                    <span className="num absolute -right-2.5 -top-1.5 rounded-full bg-brand/20 px-1 text-[8.5px] font-semibold leading-[12px] text-brand">
                      {configuredCount}
                    </span>
                  ) : null}
                </span>
              </ToolButton>
              <span aria-hidden="true" className="mx-0.5 h-5 w-px shrink-0 bg-line" />
              <div className="relative shrink-0" data-display-menu>
                <ToolButton
                  active={displayMenuOpen}
                  onClick={() => {
                    setMobileSheet(null);
                    setDisplayMenuOpen((open) => !open);
                  }}
                  label="Tipo de gráfico, escala y opciones"
                >
                  <CandlestickChart className="h-[15px] w-[15px]" />
                </ToolButton>
                {renderDisplayMenu()}
              </div>
              <span aria-hidden="true" className="mx-0.5 h-5 w-px shrink-0 bg-line" />
              {renderDrawTools()}
            </div>
            <span aria-hidden="true" className="h-5 w-px shrink-0 bg-line" />
            <button
              type="button"
              onClick={() =>
                setMobileSheet((current) => (current === "more" ? null : "more"))
              }
              aria-label="Más acciones del gráfico"
              aria-expanded={mobileSheet === "more"}
              title="Más acciones del gráfico"
              className={cn(
                "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20",
                mobileSheet === "more"
                  ? "bg-brand/15 text-brand shadow-[inset_0_0_0_1px_rgba(34,197,94,0.35)]"
                  : "text-muted active:bg-white/[0.06] active:text-fg",
              )}
            >
              <MoreHorizontal className="h-[15px] w-[15px]" />
            </button>
          </div>

          {mobileSheet ? (
            <>
              <div
                className="absolute inset-0 z-40 bg-black/55 backdrop-blur-[1px]"
                onClick={() => setMobileSheet(null)}
                aria-hidden="true"
              />
              <div
                role="dialog"
                aria-label={
                  mobileSheet === "symbol" ? "Activo y velas" : "Más acciones del gráfico"
                }
                className="absolute inset-x-0 bottom-0 z-50 flex max-h-[78%] flex-col overflow-hidden rounded-t-[18px] border-t border-line bg-panel shadow-[0_-24px_80px_-20px_rgba(0,0,0,0.9)]"
              >
                <div className="flex shrink-0 items-center justify-between gap-2 border-b border-line px-4 py-3">
                  <div className="min-w-0">
                    <p className="truncate text-[13px] font-semibold text-fg">
                      {mobileSheet === "symbol" ? "Activo y velas" : "Más acciones"}
                    </p>
                    {mobileSheet === "symbol" ? (
                      <p className="truncate text-[11px] text-muted">
                        {prettySymbol(symbol)} · {name}
                      </p>
                    ) : null}
                  </div>
                  <button
                    type="button"
                    onClick={() => setMobileSheet(null)}
                    aria-label="Cerrar"
                    className={ICON_BUTTON}
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                {mobileSheet === "symbol" ? (
                  <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-3.5">
                    {onOpenPalette ? (
                      <button
                        type="button"
                        onClick={() => {
                          setMobileSheet(null);
                          onOpenPalette();
                        }}
                        className="flex h-10 w-full items-center gap-2 rounded-[11px] border border-line bg-panel-2 px-3 text-left text-[12.5px] text-muted transition-colors active:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20"
                      >
                        <Search className="h-4 w-4 shrink-0 text-dim" />
                        <span className="flex-1">Cambiar activo…</span>
                        <span className="num text-[11px] text-fg">{prettySymbol(symbol)}</span>
                      </button>
                    ) : null}
                    <div>
                      <p className="pb-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-dim">
                        Velas
                      </p>
                      <div
                        className="grid grid-cols-4 gap-1.5"
                        role="group"
                        aria-label="Intervalo de las velas"
                      >
                        {INTERVAL_BAR.filter((item) => allowedIntervals.includes(item)).map(
                          (item) => (
                            <button
                              key={item}
                              type="button"
                              onClick={() => {
                                onInterval(item);
                                setMobileSheet(null);
                              }}
                              aria-pressed={item === selectedInterval}
                              className={cn(
                                "num flex h-10 items-center justify-center rounded-[10px] border text-[12.5px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20",
                                item === selectedInterval
                                  ? "border-brand/50 bg-brand/15 text-brand"
                                  : "border-line bg-panel-2 text-muted active:bg-white/[0.06]",
                              )}
                            >
                              {INTERVAL_SHORT_LABELS[item]}
                            </button>
                          ),
                        )}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 py-2">
                    <button
                      type="button"
                      onClick={() => {
                        setMobileSheet(null);
                        setRightDock((current) => (current === "metrics" ? null : "metrics"));
                      }}
                      className={MORE_ACTION_ROW}
                    >
                      <Activity className="h-4 w-4 shrink-0 text-muted" />
                      <span className="flex-1">
                        {metricsOpen ? "Ocultar métricas" : "Mostrar métricas"}
                      </span>
                      {metricsOpen ? <Check className="h-4 w-4 text-brand" /> : null}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMobileSheet(null);
                        setDataOpen(true);
                      }}
                      className={MORE_ACTION_ROW}
                    >
                      <Database className="h-4 w-4 shrink-0 text-muted" />
                      <span className="flex-1">Datos y exportación</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMobileSheet(null);
                        setAlertNotice(null);
                        setAlertOpen(true);
                      }}
                      className={MORE_ACTION_ROW}
                    >
                      <Bell className="h-4 w-4 shrink-0 text-muted" />
                      <span className="flex-1">Crear alerta</span>
                    </button>
                    {onOpenResearch ? (
                      <button
                        type="button"
                        onClick={() => {
                          setMobileSheet(null);
                          onOpenResearch();
                        }}
                        className={MORE_ACTION_ROW}
                      >
                        <BarChart3 className="h-4 w-4 shrink-0 text-muted" />
                        <span className="flex-1">Centro de análisis</span>
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => {
                        setMobileSheet(null);
                        setPosSizeOpen(true);
                      }}
                      className={MORE_ACTION_ROW}
                    >
                      <Calculator className="h-4 w-4 shrink-0 text-muted" />
                      <span className="flex-1">Tamaño de posición</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMobileSheet(null);
                        downloadChartImage();
                      }}
                      className={MORE_ACTION_ROW}
                    >
                      <ImageDown className="h-4 w-4 shrink-0 text-muted" />
                      <span className="flex-1">Guardar imagen (PNG)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMobileSheet(null);
                        onRefresh();
                      }}
                      className={MORE_ACTION_ROW}
                    >
                      <RefreshCw className="h-4 w-4 shrink-0 text-muted" />
                      <span className="flex-1">Actualizar gráfico</span>
                    </button>
                  </div>
                )}
              </div>
            </>
          ) : null}
        </section>

        {activeStrategyView?.strategy ? (
          <StrategyTesterPanel
            views={strategyViews}
            view={activeStrategyView}
            open={testerOpen}
            onToggle={() => setTesterOpen((value) => !value)}
            onSelect={(id) => setTesterScriptId(id)}
            formatPrice={priceText}
          />
        ) : null}
        {rightDock !== null ? (
          <ResizeHandle
            label="Redimensionar panel derecho"
            className="right-[-6px]"
            onDelta={(dx) =>
              setMetricsWidth((width) => Math.max(240, Math.min(520, width - dx)))
            }
          />
        ) : null}
        </div>

        {rightDock !== null ? (
          <>
            <div
              className="absolute inset-0 z-20 bg-black/50 backdrop-blur-[1px] lg:hidden"
              onClick={() => setRightDock(null)}
              aria-hidden="true"
            />
          <aside
            style={{ "--metrics-w": `${metricsWidth}px` } as React.CSSProperties}
            className={cn(
              "flex shrink-0 flex-col overflow-hidden max-lg:absolute max-lg:inset-2 max-lg:z-30 max-lg:w-auto max-lg:shadow-[0_24px_80px_-20px_rgba(0,0,0,0.9)] lg:w-[var(--metrics-w)]",
              rightDock !== "alerts" && rightDock !== "calendar" && "panel",
            )}
            aria-label={
              RIGHT_DOCK_ITEMS.find((item) => item.id === rightDock)?.label ?? "Panel"
            }
          >
            {rightDock === "alerts" ? (
              <AlertsPanel
                symbol={symbol}
                name={name}
                price={live?.price ?? metrics.last ?? quote?.price ?? null}
                alerts={alerts ?? []}
                log={alertLog ?? []}
                channels={alertChannels ?? DEFAULT_ALERT_CHANNELS}
                drawings={drawings}
                onChangeAlerts={onChangeAlerts ?? (() => {})}
                onChangeChannels={onChangeAlertChannels ?? (() => {})}
                onClearLog={onClearAlertLog ?? (() => {})}
                onSelectSymbol={(next) => onSelectSymbol?.(next)}
                onOpenInChart={(alert) => onSelectSymbol?.(alert.symbol)}
                pushToast={pushToast}
              />
            ) : rightDock === "calendar" ? (
              <CalendarPanel
                symbols={calendarSymbols}
                onSelectSymbol={onSelectSymbol}
                className="h-full"
              />
            ) : (
              <>
                <div className="flex items-center justify-between border-b border-line px-3.5 py-2.5">
                  <div className="flex items-center gap-2">
                    {rightDock === "metrics" ? (
                      <Activity className="h-3.5 w-3.5 text-brand" />
                    ) : (
                      <Bell className="h-3.5 w-3.5 text-brand" />
                    )}
                    <h2 className="text-[12px] font-semibold text-fg">
                      {rightDock === "metrics" ? "Métricas" : "Notificaciones"}
                    </h2>
                    {rightDock === "notifications" && (alertLog?.length ?? 0) > 0 ? (
                      <span className="num rounded-full border border-line bg-white/[0.03] px-1.5 py-px text-[9.5px] text-dim">
                        {alertLog?.length}
                      </span>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-1">
                    {rightDock === "notifications" && (alertLog?.length ?? 0) > 0 ? (
                      <button
                        type="button"
                        onClick={() => onClearAlertLog?.()}
                        title="Vaciar notificaciones"
                        className="rounded-[7px] px-1.5 py-1 text-[10.5px] font-medium text-muted transition-colors hover:bg-white/[0.06] hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20"
                      >
                        Limpiar
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => setRightDock(null)}
                      title={`Plegar ${rightDock === "metrics" ? "métricas" : "notificaciones"}`}
                      aria-label={`Plegar ${rightDock === "metrics" ? "métricas" : "notificaciones"}`}
                      className={ICON_BUTTON}
                    >
                      <PanelRightClose className="hidden h-3.5 w-3.5 lg:block" />
                      <X className="h-3.5 w-3.5 lg:hidden" />
                    </button>
                  </div>
                </div>

                {rightDock === "notifications" ? (
                  <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3.5 py-3">
                    {(alertLog?.length ?? 0) === 0 ? (
                      <div className="flex flex-col items-center justify-center gap-1.5 rounded-[10px] border border-dashed border-line px-4 py-8 text-center">
                        <Bell className="h-5 w-5 text-dim" />
                        <p className="text-[12px] text-muted">Sin notificaciones</p>
                        <p className="text-[10.5px] leading-relaxed text-dim">
                          Cuando se dispare una alerta, su aviso aparecerá aquí.
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {[...(alertLog ?? [])]
                          .sort((a, b) => b.at - a.at)
                          .map((entry) => (
                            <div
                              key={entry.id}
                              className="rounded-[10px] border border-line bg-panel-2/70 p-2.5"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <p className="text-[11.5px] font-medium leading-snug text-fg [overflow-wrap:anywhere]">
                                  {entry.title}
                                </p>
                                <span
                                  className="num shrink-0 text-[10px] text-dim"
                                  title={formatDateTime(entry.at)}
                                >
                                  {notificationAge(entry.at)}
                                </span>
                              </div>
                              {entry.detail ? (
                                <p className="mt-1 text-[10.5px] leading-snug text-muted [overflow-wrap:anywhere]">
                                  {entry.detail}
                                </p>
                              ) : null}
                            </div>
                          ))}
                      </div>
                    )}
                  </div>
                ) : (
                <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-3.5 py-3 max-lg:space-y-4 max-lg:px-3 max-lg:py-2.5">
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
                        ? formatSignedQuoteChange(symbol, metrics.change, digits)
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
                    className="inline-flex items-center gap-1 rounded-[7px] px-1.5 py-0.5 text-[10.5px] font-medium text-brand transition-colors hover:bg-brand/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 max-lg:px-2.5 max-lg:py-1.5 max-lg:text-[11.5px]"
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
                        role="group"
                        aria-label={`${view.title}: abre la configuración`}
                        onClick={() => openIndicatorSettings(view.config.id)}
                        className={cn(
                          "cursor-pointer rounded-[10px] border bg-panel-2/60 px-2.5 py-2 transition-colors hover:border-line-strong hover:bg-panel-2",
                          indicatorSettingsId === view.config.id
                            ? "border-brand/50"
                            : "border-line",
                        )}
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
                            onClick={(event) => {
                              event.stopPropagation();
                              toggleIndicator(view.config.id);
                            }}
                            title="Ocultar todo el indicador"
                            aria-label="Ocultar todo el indicador"
                            className={ICON_BUTTON}
                          >
                            <Eye className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation();
                              openIndicatorSettings(view.config.id);
                            }}
                            title="Configuración del indicador"
                            aria-label="Configuración del indicador"
                            className={cn(
                              ICON_BUTTON,
                              indicatorSettingsId === view.config.id && "bg-brand/15 text-brand",
                            )}
                          >
                            <SettingsIcon className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation();
                              removeIndicator(view.config.id);
                            }}
                            title="Quitar indicador"
                            aria-label="Quitar indicador"
                            className={ICON_BUTTON}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        {view.lines.filter((line) => !line.aux).length > 1 ? (
                          <div className="mt-1.5 space-y-1 pl-3.5">
                            {view.lines.filter((line) => !line.aux).map((line) => (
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
                    className="inline-flex items-center gap-1 rounded-[7px] px-1.5 py-0.5 text-[10.5px] font-medium text-brand transition-colors hover:bg-brand/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 max-lg:px-2.5 max-lg:py-1.5 max-lg:text-[11.5px]"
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
                          {view.script.enabled && view.plots.length === 1 && view.plots[0].visible && !view.error ? (
                            <span className="num text-[11px] text-fg/90">
                              {formatValue(lastValue(view.plots[0].values), view.plots[0].format)}
                            </span>
                          ) : view.script.enabled && view.strategy && !view.error ? (
                            <span
                              className={cn(
                                "num text-[11px]",
                                view.strategy.stats.netProfit >= 0 ? "text-up" : "text-down",
                              )}
                            >
                              {view.strategy.stats.netPercent >= 0 ? "+" : ""}
                              {view.strategy.stats.netPercent.toFixed(1)}%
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
                            onClick={() => openScriptSettings(view.script)}
                            title="Ajustes del script"
                            aria-label="Ajustes del script"
                            className={ICON_BUTTON}
                          >
                            <Settings2 className="h-3.5 w-3.5" />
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
                        ) : view.plots.some((plot) => plot.visible) ? (
                          <div className="mt-1.5 space-y-1 pl-3.5">
                            {view.plots
                              .filter((plot) => plot.visible)
                              .map((plot, index) => (
                                <div
                                  key={`${plot.title}-${index}`}
                                  className="flex items-baseline justify-between gap-2 text-[10.5px]"
                                >
                                  <span className="truncate" style={{ color: plot.color }}>
                                    {plot.title}
                                  </span>
                                  <span className="num shrink-0 text-fg/85">
                                    {formatValue(lastValue(plot.values), plot.format)}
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
                )}
              </>
            )}
          </aside>
          </>
        ) : null}

        <div
          className="panel flex w-11 shrink-0 flex-col items-center gap-1 py-2 max-lg:hidden"
          role="toolbar"
          aria-label="Paneles del gráfico"
          aria-orientation="vertical"
        >
          {RIGHT_DOCK_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = rightDock === item.id;
            const badge =
              item.id === "alerts"
                ? (alerts ?? []).filter((rule) => rule.enabled).length
                : item.id === "notifications"
                  ? (alertLog ?? []).length
                  : 0;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() =>
                  setRightDock((current) => (current === item.id ? null : item.id))
                }
                title={item.label}
                aria-label={`${active ? "Plegar" : "Abrir"} ${item.label.toLocaleLowerCase("es-ES")}`}
                aria-pressed={active}
                className={cn(
                  "relative inline-flex h-8 w-8 items-center justify-center rounded-[8px] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20",
                  active
                    ? "bg-brand/12 text-brand"
                    : "text-muted hover:bg-white/[0.06] hover:text-fg",
                )}
              >
                <Icon className="h-4 w-4" />
                {badge > 0 ? (
                  <span className="num absolute -right-0.5 -top-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full border border-panel bg-brand px-1 text-[8.5px] font-semibold leading-none text-black">
                    {badge > 99 ? "99+" : badge}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      </div>

      <Dialog open={dialogOpen} onOpenChange={handleDialogOpenChange}>
        <DialogContent className="max-w-[680px] p-0 max-lg:w-[calc(100%-16px)]" showClose>
          <DialogHeader className="pb-2 pr-10 max-lg:px-4 max-lg:pb-2 max-lg:pt-3.5">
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
            <div className="px-5 pb-3 max-lg:px-4 max-lg:pb-2">
              <TabsList>
                <TabsTrigger
                  value="indicators"
                  className="max-lg:h-8 max-lg:px-3.5 max-lg:text-[12.5px]"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  Indicadores
                </TabsTrigger>
                <TabsTrigger
                  value="scripts"
                  className="max-lg:h-8 max-lg:px-3.5 max-lg:text-[12.5px]"
                >
                  <CodeXml className="h-3.5 w-3.5" />
                  Scripts
                </TabsTrigger>
              </TabsList>
            </div>

            <div className="max-h-[min(62vh,540px)] min-h-0 overflow-y-auto overscroll-contain border-t border-line max-lg:max-h-[min(56vh,540px)]">
              <TabsContent value="indicators">
                <div className="space-y-4 px-5 py-3.5 max-lg:space-y-3.5 max-lg:px-4 max-lg:py-3">
                  {settings.indicators.length > 0 ? (
                    <section>
                      <h4 className="mb-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-dim">
                        Activos
                      </h4>
                      <div className="space-y-1.5">
                        {settings.indicators.map((config) => {
                          const meta = indicatorMeta(config.kind);
                          const hasModules = Boolean(meta.modules?.length);
                          const hasToggles = !hasModules && meta.params.some((param) => param.boolean);
                          const controls = meta.params.filter((param) => !param.color).map((param) => {
                            const rawValue = config.params[param.key] ?? param.default;
                            if (param.boolean) {
                              const active = typeof rawValue === "number" ? rawValue >= 0.5 : false;
                              return (
                                <button
                                  key={param.key}
                                  type="button"
                                  role="switch"
                                  aria-checked={active}
                                  title={`${param.label}: ${active ? "activado" : "desactivado"}`}
                                  onClick={() =>
                                    setIndicatorParam(config.id, param.key, active ? 0 : 1)
                                  }
                                  className={cn(
                                    "rounded-full border px-2 py-0.5 text-[10.5px] transition-colors max-lg:px-2.5 max-lg:py-1 max-lg:text-[11px]",
                                    active
                                      ? "border-brand/40 bg-brand/10 text-brand"
                                      : "border-line text-muted hover:text-fg",
                                  )}
                                >
                                  {param.label}
                                </button>
                              );
                            }
                            return (
                              <label
                                key={param.key}
                                className="flex items-center gap-1.5 text-[10.5px] text-muted"
                              >
                                {param.label}
                                <IndicatorParamInput
                                  value={typeof rawValue === "number" ? rawValue : 0}
                                  param={param}
                                  onChange={(value) =>
                                    setIndicatorParam(config.id, param.key, value)
                                  }
                                />
                              </label>
                            );
                          });
                          return (
                            <div
                              key={config.id}
                              className="rounded-[10px] border border-line bg-panel-2/60 px-3 py-2 max-lg:px-2.5"
                            >
                              <div className="flex items-center gap-2 max-lg:flex-wrap">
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
                                {hasModules ? (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setDialogOpen(false);
                                      openIndicatorSettings(config.id);
                                    }}
                                    title="Elegir un módulo y editar sus parámetros y colores"
                                    className="inline-flex items-center gap-1 rounded-[7px] border border-brand/40 bg-brand/10 px-2 py-1 text-[10.5px] font-medium text-brand transition-colors hover:bg-brand/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 max-lg:min-h-8 max-lg:px-2.5"
                                  >
                                    <SettingsIcon className="h-3 w-3" />
                                    Configurar
                                  </button>
                                ) : hasToggles ? null : (
                                  <span className="order-last flex basis-full flex-wrap items-center gap-x-2.5 gap-y-1.5 pl-7 lg:contents">
                                    {controls}
                                  </span>
                                )}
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
                              {hasToggles && controls.length > 0 ? (
                                <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 pl-7 max-lg:pl-0">
                                  {controls}
                                </div>
                              ) : null}
                            </div>
                          );
                        })}
                      </div>
                    </section>
                  ) : null}

                  <section>
                    <h4 className="mb-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-dim">
                      Plantillas
                    </h4>
                    <div className="mb-2 flex flex-wrap items-center gap-1.5">
                      <Input
                        value={templateName}
                        maxLength={60}
                        placeholder="Nombre de la plantilla"
                        aria-label="Nombre de la plantilla"
                        onChange={(event) => {
                          setTemplateName(event.target.value);
                          setTemplateNotice(null);
                        }}
                        className="h-8 min-w-0 flex-1 text-[12px] max-lg:h-9 max-lg:text-[13px]"
                      />
                      <Button
                        variant="default"
                        size="sm"
                        onClick={saveIndicatorTemplate}
                        disabled={settings.indicators.length === 0}
                        className="max-lg:h-8"
                        title={
                          settings.indicators.length === 0
                            ? "Añade al menos un indicador activo para guardar una plantilla"
                            : "Guardar los indicadores activos como plantilla"
                        }
                      >
                        <Check className="h-3.5 w-3.5" />
                        Guardar plantilla
                      </Button>
                    </div>
                    {templateNotice ? (
                      <p className="mb-2 rounded-[10px] border border-down/25 bg-down/10 px-3 py-2 text-[11px] leading-relaxed text-down">
                        {templateNotice}
                      </p>
                    ) : null}
                    {settings.indicatorTemplates.length === 0 ? (
                      <p className="rounded-[10px] border border-dashed border-line px-3 py-3 text-[11px] leading-relaxed text-muted">
                        Guarda tus indicadores activos como plantilla para reutilizarlos en otros
                        gráficos.
                      </p>
                    ) : (
                      <div className="space-y-1.5">
                        {settings.indicatorTemplates.map((template) => (
                          <div
                            key={template.id}
                            className="flex items-center gap-2 rounded-[10px] border border-line bg-panel-2/60 px-3 py-2"
                          >
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-[12px] font-medium text-fg">
                                {template.name}
                              </p>
                              <p className="text-[10.5px] text-dim">
                                {template.indicators.length}{" "}
                                {template.indicators.length === 1 ? "indicador" : "indicadores"}
                              </p>
                            </div>
                            <Button
                              variant="default"
                              size="sm"
                              onClick={() => applyIndicatorTemplate(template)}
                              title="Reemplazar los indicadores activos por esta plantilla"
                              className="max-lg:h-8 max-lg:shrink-0"
                            >
                              Aplicar
                            </Button>
                            <button
                              type="button"
                              onClick={() => deleteIndicatorTemplate(template.id)}
                              title="Eliminar plantilla"
                              aria-label="Eliminar plantilla"
                              className={ICON_BUTTON}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                    <p className="mt-1.5 text-[10.5px] text-dim">
                      {settings.indicatorTemplates.length} de {MAX_INDICATOR_TEMPLATES} plantillas
                    </p>
                  </section>

                  <section>
                    <h4 className="mb-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-dim">
                      Catálogo · {filteredIndicators.length} de {INDICATOR_META.length}
                    </h4>
                    <div className="relative mb-2">
                      <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-dim" />
                      <Input
                        value={indicatorQuery}
                        onChange={(event) => setIndicatorQuery(event.target.value)}
                        placeholder="Buscar indicador (nombre o concepto)…"
                        aria-label="Buscar indicador"
                        className="h-8 pl-8 text-[12px] max-lg:h-9 max-lg:text-[13px]"
                      />
                    </div>
                    <div className="no-scrollbar mb-2 flex flex-wrap gap-1 max-lg:flex-nowrap max-lg:overflow-x-auto max-lg:overscroll-x-contain max-lg:pb-0.5">
                      {["Todos", ...INDICATOR_CATEGORIES].map((category) => (
                        <button
                          key={category}
                          type="button"
                          onClick={() => setIndicatorCategory(category)}
                          className={cn(
                            "rounded-full border px-2.5 py-0.5 text-[10.5px] transition-colors max-lg:shrink-0 max-lg:px-3 max-lg:py-1.5 max-lg:text-[11.5px]",
                            indicatorCategory === category
                              ? "border-brand/40 bg-brand/10 text-brand"
                              : "border-line text-muted hover:text-fg",
                          )}
                        >
                          {category}
                        </button>
                      ))}
                    </div>
                    {filteredIndicators.length === 0 ? (
                      <p className="rounded-[10px] border border-dashed border-line px-3 py-6 text-center text-[11.5px] text-muted">
                        Ningún indicador coincide con la búsqueda.
                      </p>
                    ) : null}
                    <div className="space-y-1.5">
                      {filteredIndicators.map((meta, index) => {
                        const previous = filteredIndicators[index - 1];
                        const showHeader = !previous || previous.category !== meta.category;
                        return (
                          <React.Fragment key={meta.kind}>
                            {showHeader ? (
                              <h5 className="pb-0.5 pt-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-dim">
                                {meta.category}
                              </h5>
                            ) : null}
                            <div className="flex items-start gap-3 rounded-[10px] border border-line bg-panel-2/40 px-3 py-2.5 max-lg:gap-2 max-lg:px-2.5">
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
                                className="max-lg:h-8 max-lg:shrink-0"
                              >
                                <Plus className="h-3 w-3" />
                                Añadir
                              </Button>
                            </div>
                          </React.Fragment>
                        );
                      })}
                    </div>
                  </section>
                </div>
              </TabsContent>

              <TabsContent value="scripts">
                {scriptDraft ? (
                  <div className="space-y-3 px-5 py-3.5 max-lg:px-4 max-lg:py-3">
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
                        className="h-8 text-[12px] max-lg:h-9 max-lg:text-[13px]"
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
                        className="num w-full resize-y rounded-[10px] border border-line bg-panel-2 px-3 py-2.5 text-[11.5px] leading-relaxed text-fg outline-none transition-colors placeholder:text-dim focus-visible:border-white/20 focus-visible:ring-2 focus-visible:ring-white/10 max-lg:px-2.5 max-lg:py-2 max-lg:text-[12px]"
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
                        ejecutada vela a vela en tu navegador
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
                        <span className="text-fg/80">Kit TA (clases con .update()):</span> Sma, Ema,
                        Rma, Wma, Hma, Vwma, Alma, Swma, Linreg, Median, Percentile, Variance,
                        Stdev, Zscore, Correlation, Sum, Change, Mom, Roc, Cum, Fixnan, Rsi, Cmo,
                        Tsi, Cci, Mfi, Wpr, Stoch, Stochastic, Macd, Obv, Tr, Atr, Bb, Keltner,
                        Donchian, Highest, Lowest, HighestBars, LowestBars, Adx, Ichimoku, Psar,
                        Supertrend, Vwap, Rising, Falling, PivotHigh, PivotLow, ValueWhen,
                        BarsSince, Cross, PineCross; además{" "}
                        <span className="num text-fg/80">hl2()</span>,{" "}
                        <span className="num text-fg/80">hlc3()</span>,{" "}
                        <span className="num text-fg/80">ohlc4()</span>,{" "}
                        <span className="num text-fg/80">hlcc4()</span>,{" "}
                        <span className="num text-fg/80">Math.*</span>,{" "}
                        <span className="num text-fg/80">isNaN(x)</span> y{" "}
                        <span className="num text-fg/80">nz(x, respaldo)</span>. Devuelven NaN
                        durante el calentamiento. Además{" "}
                        <span className="num text-fg/80">param.choice("modo", ["A", "B"], "A")</span>{" "}
                        genera <span className="num text-fg/80">ps_modo()</span>;{" "}
                        <span className="num text-fg/80">output(..., lower)</span> abre un panel
                        inferior propio y <span className="num text-fg/80">output(..., none)</span>{" "}
                        calcula sin dibujar.
                      </p>
                      <p>
                        <span className="text-fg/80">Estrategias:</span> añade{" "}
                        <span className="num text-fg/80">
                          strategy({"{"} initialCapital, qtyType, qtyValue, commissionPercent,
                          slippageBps {"}"})
                        </span>{" "}
                        y opera con <span className="num text-fg/80">strategy.long("id").send()</span>,{" "}
                        <span className="num text-fg/80">strategy.short("id")</span>,{" "}
                        <span className="num text-fg/80">
                          strategy.exit("salida").from("id").stop(px).profit(pts).trail(pts,
                          0.0).send()
                        </span>{" "}
                        y <span className="num text-fg/80">strategy.closeAll()</span>. Consulta{" "}
                        <span className="num text-fg/80">strategy.positionSize()</span>,{" "}
                        <span className="num text-fg/80">strategy.equity()</span> o{" "}
                        <span className="num text-fg/80">strategy.openProfit()</span>. El testador
                        aparece bajo el gráfico con operaciones, curva de capital y métricas.
                      </p>
                      <p>
                        <span className="text-fg/80">Dibujar:</span> escribe{" "}
                        <span className="num text-fg/80">out_nombre(valor)</span> en{" "}
                        <span className="num text-fg/80">onBar()</span>; si no lo escribes en una
                        vela, esa vela queda vacía. Los scripts antiguos del mini-lenguaje siguen
                        funcionando.
                      </p>
                    </div>
                    <div className="flex flex-wrap justify-end gap-2">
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
                      <Button variant="ghost" size="sm" onClick={copyScriptForLlm}>
                        {copiedScript ? (
                          <Check className="h-3.5 w-3.5" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        {copiedScript ? "Copiado" : "Copiar para IA"}
                      </Button>
                      <Button variant="primary" size="sm" onClick={saveScript}>
                        <Check className="h-3.5 w-3.5" />
                        Guardar y activar
                      </Button>
                    </div>
                  </div>
                ) : pineDraft !== null ? (
                  <div className="space-y-3 px-5 py-3.5 max-lg:px-4 max-lg:py-3">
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
                      className="num w-full resize-y rounded-[10px] border border-line bg-panel-2 px-3 py-2.5 text-[11.5px] leading-relaxed text-fg outline-none transition-colors placeholder:text-dim focus-visible:border-white/20 focus-visible:ring-2 focus-visible:ring-white/10 max-lg:px-2.5 max-lg:py-2 max-lg:text-[12px]"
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
                ) : settingsScript ? (
                  <ScriptSettingsPanel
                    key={settingsScript.id}
                    script={settingsScript}
                    meta={settingsMeta}
                    view={settingsView}
                    onBack={() => setSettingsScriptId(null)}
                    onParam={(name, value) => updateScriptParam(settingsScript.id, name, value)}
                    onPlotStyle={(outputName, patch) =>
                      updateScriptPlotStyle(settingsScript.id, outputName, patch)
                    }
                    onReset={() => resetScriptSettings(settingsScript.id)}
                    onEdit={() => editScript(settingsScript)}
                  />
                ) : (
                  <div className="space-y-3 px-5 py-3.5 max-lg:px-4 max-lg:py-3">
                    <div className="flex items-center justify-between gap-3 max-lg:flex-col max-lg:items-stretch max-lg:gap-2">
                      <p className="text-[11px] leading-relaxed text-muted">
                        Escribe indicadores o estrategias en wrun-ts (TypeScript compilado a
                        WebAssembly). Se guardan con tus
                        preferencias y se dibujan sobre el gráfico.
                      </p>
                      <div className="flex shrink-0 items-center gap-1.5 max-lg:flex-wrap max-lg:shrink">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            setPineDraft(WRUN_TEMPLATE_PINE);
                            setPineError(null);
                            setScriptDraft(null);
                          }}
                          className="max-lg:h-8"
                        >
                          Desde Pine
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            setScriptDraft({
                              id: null,
                              name: "Cruce de EMAs",
                              source: WRUN_STRATEGY_TEMPLATE,
                            });
                            setScriptError(null);
                            setScriptWarnings([]);
                          }}
                          className="max-lg:h-8"
                        >
                          <TrendingUp className="h-3 w-3" />
                          Estrategia
                        </Button>
                        <Button
                          variant="default"
                          size="sm"
                          onClick={() => {
                            setScriptDraft({ id: null, name: "", source: WRUN_TEMPLATE });
                            setScriptError(null);
                            setScriptWarnings([]);
                          }}
                          className="max-lg:h-8"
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
                                        : view.strategy
                                          ? `Estrategia · ${view.strategy.stats.trades} ops · ${
                                              view.strategy.stats.netPercent >= 0 ? "+" : ""
                                            }${view.strategy.stats.netPercent.toFixed(2)}% neto · ${
                                              view.strategy.stats.winRate != null
                                                ? `${view.strategy.stats.winRate.toFixed(0)}% acierto`
                                                : "sin cierres"
                                            }`
                                          : `${view.plots.length} ${
                                              view.plots.length === 1 ? "serie" : "series"
                                            } · ${view.plots.map((plot) => plot.title).join(", ")}`
                                      : "—"}
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={() => openScriptSettings(script)}
                                title="Ajustes del script"
                                aria-label="Ajustes del script"
                                className={ICON_BUTTON}
                              >
                                <Settings2 className="h-3.5 w-3.5" />
                              </button>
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
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-muted">
                          Biblioteca
                        </p>
                        <div className="relative w-48 max-lg:w-full">
                          <Search className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-dim" />
                          <Input
                            value={catalogQuery}
                            onChange={(event) => setCatalogQuery(event.target.value)}
                            placeholder="Buscar indicador…"
                            aria-label="Buscar en la biblioteca"
                            className="h-7 pl-7 text-[11px] max-lg:h-9 max-lg:text-[13px]"
                          />
                        </div>
                      </div>
                      <p className="mt-1 text-[10.5px] leading-relaxed text-muted">
                        Indicadores y estrategias propios en wrun-ts listos para usar. Instálalos o
                        quítalos cuando quieras; quedan guardados en tus scripts.
                      </p>
                      <div className="no-scrollbar mt-2 flex flex-wrap gap-1 max-lg:flex-nowrap max-lg:overflow-x-auto max-lg:overscroll-x-contain max-lg:pb-0.5">
                        {WRUN_CATALOG_CATEGORIES.map((category) => (
                          <button
                            key={category}
                            type="button"
                            onClick={() => setCatalogCategory(category)}
                            className={cn(
                              "rounded-full border px-2 py-0.5 text-[10px] transition-colors max-lg:shrink-0 max-lg:px-3 max-lg:py-1.5 max-lg:text-[11.5px]",
                              catalogCategory === category
                                ? "border-brand/50 bg-brand/10 text-fg"
                                : "border-line text-muted hover:text-fg",
                            )}
                          >
                            {category}
                          </button>
                        ))}
                      </div>
                      <div className="mt-2 space-y-1.5">
                        {filteredCatalog.length === 0 ? (
                          <p className="rounded-[10px] border border-dashed border-line px-3 py-4 text-center text-[11px] text-muted">
                            No hay indicadores con ese filtro.
                          </p>
                        ) : null}
                        {filteredCatalog.map((item) => {
                          const installed = settings.scripts.some(
                            (script) => script.catalogId === item.id,
                          );
                          return (
                            <div
                              key={item.id}
                              className="flex items-center gap-2 rounded-[10px] border border-line bg-panel-2/40 px-3 py-2"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5">
                                  <p className="truncate text-[12px] font-medium text-fg">
                                    {item.name}
                                  </p>
                                  <Badge variant="neutral">{item.category}</Badge>
                                </div>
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
                                className="max-lg:h-8 max-lg:shrink-0"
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
      <Dialog
        open={chartTemplatesOpen}
        onOpenChange={(open) => {
          setChartTemplatesOpen(open);
          if (!open) {
            setChartTemplateMessage(null);
            setChartTemplateName("");
          }
        }}
      >
        <DialogContent className="max-w-[560px] p-0 max-lg:w-[calc(100%-16px)]" showClose>
          <DialogHeader className="pb-2 pr-10 max-lg:px-4 max-lg:pb-2 max-lg:pt-3.5">
            <DialogTitle>Plantillas de gráfico</DialogTitle>
            <DialogDescription>
              Guarda el tipo de gráfico, los indicadores y los dibujos para aplicarlos a cualquier
              activo.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 px-5 pb-5 max-lg:px-4 max-lg:pb-4">
            <div className="flex flex-wrap items-center gap-1.5">
              <Input
                value={chartTemplateName}
                maxLength={60}
                placeholder="Nombre de la plantilla"
                aria-label="Nombre de la plantilla de gráfico"
                onChange={(event) => {
                  setChartTemplateName(event.target.value);
                  setChartTemplateMessage(null);
                }}
                className="h-8 min-w-0 flex-1 text-[12px] max-lg:h-9 max-lg:text-[13px]"
              />
              <Button
                variant="default"
                size="sm"
                onClick={saveChartTemplate}
                title="Guardar la configuración actual como plantilla de gráfico"
                className="max-lg:h-8"
              >
                <Check className="h-3.5 w-3.5" />
                Guardar plantilla
              </Button>
            </div>
            {chartTemplateMessage ? (
              <p
                role="status"
                className={cn(
                  "rounded-[10px] border px-3 py-2 text-[11px] leading-relaxed",
                  chartTemplateMessage.tone === "error"
                    ? "border-down/25 bg-down/10 text-down"
                    : "border-up/25 bg-up/10 text-up",
                )}
              >
                {chartTemplateMessage.text}
              </p>
            ) : null}
            {settings.chartTemplates.length === 0 ? (
              <p className="rounded-[10px] border border-dashed border-line px-3 py-3 text-[11px] leading-relaxed text-muted">
                Aún no hay plantillas. Guarda la vista actual para recuperar su tipo de gráfico,
                indicadores y dibujos en cualquier activo.
              </p>
            ) : (
              <div className="max-h-[300px] space-y-1.5 overflow-y-auto overscroll-contain pr-0.5">
                {settings.chartTemplates.map((template) => (
                  <div
                    key={template.id}
                    className="flex items-center gap-2 rounded-[10px] border border-line bg-panel-2/60 px-3 py-2"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[12px] font-medium text-fg">
                        {template.name}
                      </p>
                      <p className="truncate text-[10.5px] text-dim">
                        {CHART_TYPE_OPTIONS.find((item) => item.id === template.display?.chartType)
                          ?.label ?? "Velas"}{" "}
                        · {(template.indicators ?? []).length} indicadores ·{" "}
                        {(template.drawings ?? []).length} dibujos
                      </p>
                    </div>
                    <Button
                      variant="default"
                      size="sm"
                      onClick={() => applyChartTemplate(template)}
                      title="Aplicar esta plantilla al gráfico actual"
                      className="max-lg:h-8 max-lg:shrink-0"
                    >
                      Aplicar
                    </Button>
                    <button
                      type="button"
                      onClick={() => deleteChartTemplate(template.id)}
                      title="Eliminar plantilla"
                      aria-label="Eliminar plantilla de gráfico"
                      className={ICON_BUTTON}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
            <p className="text-[10.5px] text-dim">
              {settings.chartTemplates.length} de {MAX_CHART_TEMPLATES} plantillas
            </p>
          </div>
        </DialogContent>
      </Dialog>
      <Dialog
        open={captureOpen}
        onOpenChange={(open) => {
          setCaptureOpen(open);
          if (!open) setCaptureNotice(null);
        }}
      >
        <DialogContent className="max-w-[820px] p-0 max-lg:w-[calc(100%-16px)]" showClose>
          <DialogHeader className="pb-2 pr-10 max-lg:px-4 max-lg:pb-2 max-lg:pt-3.5">
            <DialogTitle>Captura del gráfico</DialogTitle>
            <DialogDescription>
              {prettySymbol(symbol)} · {INTERVAL_LABELS[interval]} · cópiala, compártela o
              descárgala en PNG.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 px-5 pb-5 max-lg:px-4 max-lg:pb-4">
            {captureUrl ? (
              <div className="overflow-hidden rounded-[10px] border border-line bg-black/40">
                <img
                  src={captureUrl}
                  alt={`Captura del gráfico de ${prettySymbol(symbol)}`}
                  className="block max-h-[52vh] w-full object-contain"
                />
              </div>
            ) : null}
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="default"
                size="sm"
                onClick={() => void copyCaptureToClipboard()}
                disabled={captureBusy || !captureUrl}
                className="max-lg:h-8"
              >
                <Copy className="h-3.5 w-3.5" />
                Copiar imagen
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => void shareCapture()}
                disabled={captureBusy || !captureUrl}
                className="max-lg:h-8"
              >
                <Share2 className="h-3.5 w-3.5" />
                Compartir
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  if (captureUrl) downloadImageUrl(captureUrl);
                }}
                disabled={!captureUrl}
                className="max-lg:h-8"
              >
                <ImageDown className="h-3.5 w-3.5" />
                Descargar PNG
              </Button>
              {captureBusy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-muted" aria-hidden="true" />
              ) : null}
            </div>
            {captureNotice ? (
              <p
                role="status"
                className="rounded-[10px] border border-line bg-panel-2/60 px-3 py-2 text-[11.5px] leading-relaxed text-fg"
              >
                {captureNotice}
              </p>
            ) : null}
          </div>
        </DialogContent>
      </Dialog>
      <AlertEditorDialog
        open={alertOpen}
        onOpenChange={setAlertOpen}
        symbol={symbol}
        name={name}
        price={price}
        drawings={drawings.filter((drawing) => !drawing.pane)}
        channels={settings.alertChannels}
        initialLevel={price}
        onSave={(rule) => {
          if (settings.alerts.length >= MAX_ALERTS) {
            setAlertNotice(
              `Has alcanzado el límite de ${MAX_ALERTS} alertas. Elimina alguna en el panel «Alertas».`,
            );
            setAlertOpen(false);
            return;
          }
          onUpdateSettings((current) => ({ alerts: [...current.alerts, rule] }));
          setAlertOpen(false);
        }}
      />
      <PositionSizeDialog
        open={posSizeOpen}
        onOpenChange={setPosSizeOpen}
        symbol={symbol}
        price={price}
        bars={candleBars}
        formatPrice={(value) => formatQuotePrice(symbol, value)}
      />
      {alertNotice ? (
        <div
          role="status"
          className="fixed bottom-4 left-1/2 z-[60] flex -translate-x-1/2 items-center gap-2.5 rounded-[10px] border border-line bg-panel px-3.5 py-2 text-[11.5px] text-fg shadow-xl"
        >
          <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-down" aria-hidden="true" />
          <span>{alertNotice}</span>
          <button
            type="button"
            onClick={() => setAlertNotice(null)}
            aria-label="Cerrar aviso"
            className="text-muted transition-colors hover:text-fg"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : null}
      <DataExplorer
        open={dataOpen}
        onOpenChange={setDataOpen}
        symbol={symbol}
        name={name}
        interval={interval}
        rangeKey={rangeKey}
        bars={
          intraday && legendLiveBar && bars.length > 0
            ? [...bars.slice(0, -1), legendLiveBar]
            : bars
        }
        formatPrice={(value) => formatQuotePrice(symbol, value)}
        visibleRange={visibleRange}
      />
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

interface StrategyTesterPanelProps {
  views: ScriptView[];
  view: ScriptView;
  open: boolean;
  onToggle: () => void;
  onSelect: (id: string) => void;
  formatPrice: (value: number) => string;
}

function StrategyTesterPanel({
  views,
  view,
  open,
  onToggle,
  onSelect,
  formatPrice,
}: StrategyTesterPanelProps) {
  const result = view.strategy;
  if (!result) return null;
  const { stats, trades, equity, config, openPosition, halted } = result;
  const currency = config.currency;
  const money = (value: number): string => {
    const body = Math.abs(value).toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
    const sign = value < 0 ? "-" : "";
    return currency === "USD" ? `${sign}$${body}` : `${sign}${body} ${currency}`;
  };
  const pct = (value: number): string => `${value >= 0 ? "+" : ""}${value.toFixed(2)}%`;
  const tone = stats.netProfit >= 0 ? "text-up" : "text-down";
  const tradeCount = trades.length;
  const recentTrades = trades.slice(-40).reverse();
  const equityPoints = equity
    .map((value, index) => ({ value, index }))
    .filter((point): point is { value: number; index: number } => point.value != null);
  let curve: string | null = null;
  let baselineY: number | null = null;
  if (equityPoints.length >= 2) {
    let min = Infinity;
    let max = -Infinity;
    for (const point of equityPoints) {
      if (point.value < min) min = point.value;
      if (point.value > max) max = point.value;
    }
    if (config.initialCapital < min) min = config.initialCapital;
    if (config.initialCapital > max) max = config.initialCapital;
    const span = max - min || 1;
    const width = 260;
    const height = 52;
    const lastIndex = equityPoints[equityPoints.length - 1].index || 1;
    curve = equityPoints
      .map((point) => {
        const x = (point.index / lastIndex) * width;
        const y = height - ((point.value - min) / span) * (height - 6) - 3;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(" ");
    baselineY = height - ((config.initialCapital - min) / span) * (height - 6) - 3;
  }

  return (
    <section className="panel shrink-0 overflow-hidden max-lg:no-scrollbar max-lg:max-h-[42vh] max-lg:overflow-y-auto max-lg:overscroll-contain">
      <header className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-1.5 max-lg:gap-x-2 max-lg:gap-y-1 max-lg:px-2.5 max-lg:py-2">
        <button
          type="button"
          onClick={onToggle}
          className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-brand transition-colors hover:text-fg max-lg:py-1"
          title={open ? "Ocultar testador" : "Mostrar testador"}
        >
          <TrendingUp className="h-3.5 w-3.5" />
          {open ? <ChevronDown className="h-3 w-3" /> : <ChevronUp className="h-3 w-3" />}
          Testador
        </button>
        {views.length > 1 ? (
          <div className="no-scrollbar flex min-w-0 flex-wrap items-center gap-1 max-lg:flex-nowrap max-lg:overflow-x-auto max-lg:overscroll-x-contain max-lg:pb-0.5">
            {views.map((item) => (
              <button
                key={item.script.id}
                type="button"
                onClick={() => onSelect(item.script.id)}
                className={cn(
                  "truncate rounded-full border px-2 py-0.5 text-[10px] transition-colors max-lg:shrink-0 max-lg:px-2.5 max-lg:py-1 max-lg:text-[10.5px]",
                  item.script.id === view.script.id
                    ? "border-brand/50 bg-brand/10 text-fg"
                    : "border-line text-muted hover:text-fg",
                )}
              >
                {item.script.name}
              </button>
            ))}
          </div>
        ) : (
          <span className="min-w-0 truncate text-[11px] font-medium text-fg">
            {view.script.name}
          </span>
        )}
        <span className="ml-auto flex flex-wrap items-center gap-2.5 text-[10.5px] max-lg:ml-0 max-lg:w-full max-lg:justify-between max-lg:gap-x-2 max-lg:gap-y-0.5">
          <span className={cn("num font-semibold", tone)}>
            {pct(stats.netPercent)} · {money(stats.netProfit)}
          </span>
          <span className="num text-muted">
            Acierto {stats.winRate != null ? `${stats.winRate.toFixed(0)}%` : "—"}
          </span>
          <span className="num text-muted">Caída {stats.maxDrawdownPercent.toFixed(1)}%</span>
          <span className="num text-muted">Ops {stats.trades}</span>
          {halted ? <Badge variant="down">Stop por caída</Badge> : null}
        </span>
      </header>
      {open ? (
        <div className="grid gap-3 px-3 py-2.5 max-lg:gap-2.5 max-lg:px-2.5 max-lg:py-2 lg:grid-cols-[minmax(0,260px)_minmax(0,1fr)]">
          <div className="space-y-2.5">
            <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-[10.5px]">
              <TesterStat label="Neto" value={`${money(stats.netProfit)} (${pct(stats.netPercent)})`} tone={tone} />
              <TesterStat
                label="Acierto"
                value={
                  stats.winRate != null
                    ? `${stats.winRate.toFixed(1)}% · ${stats.wins}G/${stats.losses}P`
                    : "Sin operaciones"
                }
              />
              <TesterStat
                label="Factor beneficio"
                value={
                  stats.profitFactor == null
                    ? "—"
                    : Number.isFinite(stats.profitFactor)
                      ? stats.profitFactor.toFixed(2)
                      : "∞"
                }
              />
              <TesterStat
                label="Máx. caída"
                value={`${stats.maxDrawdownPercent.toFixed(2)}% (${money(stats.maxDrawdown)})`}
              />
              <TesterStat
                label="Sharpe"
                value={stats.sharpe != null ? stats.sharpe.toFixed(2) : "—"}
              />
              <TesterStat label="Exposición" value={`${stats.exposure.toFixed(0)}%`} />
              <TesterStat label="Comisiones" value={money(stats.fees)} />
              <TesterStat label="Buy & hold" value={pct(stats.buyHoldPercent)} />
              <TesterStat
                label="Largos / cortos"
                value={`${money(stats.longNet)} (${stats.longTrades}) / ${money(stats.shortNet)} (${stats.shortTrades})`}
              />
              <TesterStat
                label="Capital final"
                value={money(stats.finalEquity)}
              />
            </dl>
            {curve ? (
              <div>
                <p className="mb-1 text-[9.5px] font-semibold uppercase tracking-[0.12em] text-dim">
                  Curva de capital
                </p>
                <svg viewBox="0 0 260 52" className="h-[52px] w-full" preserveAspectRatio="none">
                  {baselineY != null ? (
                    <line
                      x1="0"
                      x2="260"
                      y1={baselineY}
                      y2={baselineY}
                      stroke="rgba(148,163,184,0.35)"
                      strokeDasharray="3 3"
                      strokeWidth="1"
                    />
                  ) : null}
                  <polyline
                    points={curve}
                    fill="none"
                    stroke={stats.netProfit >= 0 ? "#22C55E" : "#EF4444"}
                    strokeWidth="1.6"
                    vectorEffect="non-scaling-stroke"
                  />
                </svg>
              </div>
            ) : null}
          </div>
          <div className="min-w-0">
            <p className="mb-1 text-[9.5px] font-semibold uppercase tracking-[0.12em] text-dim">
              Operaciones
            </p>
            <div className="max-h-[150px] overflow-y-auto overscroll-contain rounded-[8px] border border-line bg-panel-2/40 max-lg:no-scrollbar max-lg:overflow-x-auto">
              {tradeCount === 0 && !openPosition ? (
                <p className="px-3 py-3 text-[10.5px] text-muted">
                  La estrategia no ha cerrado operaciones en estas velas.
                </p>
              ) : (
                <table className="w-full border-collapse text-left text-[10px] max-lg:min-w-[560px]">
                  <thead className="sticky top-0 bg-panel text-[9px] uppercase tracking-[0.08em] text-dim">
                    <tr>
                      <th className="px-2 py-1 font-medium">#</th>
                      <th className="px-2 py-1 font-medium">Lado</th>
                      <th className="px-2 py-1 font-medium">Entrada</th>
                      <th className="px-2 py-1 font-medium">Salida</th>
                      <th className="px-2 py-1 text-right font-medium">P&amp;L</th>
                      <th className="px-2 py-1 text-right font-medium">%</th>
                      <th className="px-2 py-1 font-medium">Motivo</th>
                    </tr>
                  </thead>
                  <tbody>
                    {openPosition ? (
                      <tr className="border-t border-line/70 text-muted">
                        <td className="px-2 py-1">…</td>
                        <td className="px-2 py-1">{openPosition.qty > 0 ? "Largo" : "Corto"}</td>
                        <td className="num px-2 py-1">
                          {formatPrice(openPosition.avgPrice)} · {Math.abs(openPosition.qty).toFixed(4)} u.
                        </td>
                        <td className="px-2 py-1">abierta</td>
                        <td
                          className={cn(
                            "num px-2 py-1 text-right",
                            openPosition.unrealized >= 0 ? "text-up" : "text-down",
                          )}
                        >
                          {money(openPosition.unrealized)}
                        </td>
                        <td className="px-2 py-1" />
                        <td className="px-2 py-1">en curso</td>
                      </tr>
                    ) : null}
                    {recentTrades.map((trade, index) => (
                      <tr key={`${trade.index}-${trade.exitIndex}-${index}`} className="border-t border-line/70">
                        <td className="num px-2 py-1 text-dim">{tradeCount - index}</td>
                        <td className="px-2 py-1">{trade.side === "long" ? "Largo" : "Corto"}</td>
                        <td className="num px-2 py-1">{formatPrice(trade.entryPrice)}</td>
                        <td className="num px-2 py-1">{formatPrice(trade.exitPrice)}</td>
                        <td
                          className={cn(
                            "num px-2 py-1 text-right",
                            trade.pnl >= 0 ? "text-up" : "text-down",
                          )}
                        >
                          {money(trade.pnl)}
                        </td>
                        <td className="num px-2 py-1 text-right">
                          {trade.pnlPercent >= 0 ? "+" : ""}
                          {trade.pnlPercent.toFixed(2)}%
                        </td>
                        <td className="px-2 py-1 text-muted">{trade.exitReason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
            <p className="mt-1 text-[9.5px] leading-relaxed text-dim">
              Capital inicial {money(config.initialCapital)} · comisión {config.commissionPercent}% ·
              deslizamiento {config.slippageBps} pb · llenado en la apertura siguiente a la señal
              {config.processOrdersOnClose ? " (o al cierre con processOrdersOnClose)" : ""}.
            </p>
          </div>
        </div>
      ) : null}
    </section>
  );
}

function TesterStat({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-[9.5px] uppercase tracking-[0.08em] text-dim">{label}</dt>
      <dd className={cn("num truncate text-[11px] text-fg/90", tone)}>{value}</dd>
    </div>
  );
}

interface ScriptSettingsPanelProps {
  script: ScriptConfig;
  meta: WrunMeta | null;
  view?: ScriptView;
  onBack: () => void;
  onParam: (name: string, value: number | boolean) => void;
  onPlotStyle: (outputName: string, patch: { color?: string; visible?: boolean }) => void;
  onReset: () => void;
  onEdit: () => void;
}

function lastPlotValue(values: Array<number | null>): number | null {
  for (let index = values.length - 1; index >= 0; index -= 1) {
    const value = values[index];
    if (value != null) return value;
  }
  return null;
}

function ScriptSettingsPanel({
  script,
  meta,
  view,
  onBack,
  onParam,
  onPlotStyle,
  onReset,
  onEdit,
}: ScriptSettingsPanelProps) {
  if (!meta) {
    return (
      <div className="space-y-3 px-5 py-4 max-lg:px-4 max-lg:py-3">
        <div className="flex items-center gap-2 max-lg:flex-wrap">
          <Button variant="ghost" size="sm" onClick={onBack} className="max-lg:h-8">
            <ChevronLeft className="h-3.5 w-3.5" />
            Volver
          </Button>
          <p className="truncate text-[12.5px] font-medium text-fg">{script.name}</p>
        </div>
        <p className="text-[11px] leading-relaxed text-muted">
          Este script no declara ajustes con <span className="num text-fg/80">param(...)</span> ni
          salidas con <span className="num text-fg/80">output(...)</span> (puede ser un script del
          mini-lenguaje anterior). Edítalo para añadirlos.
        </p>
        <Button variant="default" size="sm" onClick={onEdit} className="max-lg:h-8">
          <Pencil className="h-3.5 w-3.5" />
          Editar código
        </Button>
      </div>
    );
  }
  const hasOverrides =
    Boolean(script.params && Object.keys(script.params).length > 0) ||
    Boolean(script.plotStyles && Object.keys(script.plotStyles).length > 0);
  const formatNumber = (value: number): string =>
    value.toLocaleString("en-US", { maximumFractionDigits: 4 });

  return (
    <div className="space-y-4 px-5 py-3.5 max-lg:space-y-3.5 max-lg:px-4 max-lg:py-3">
      <div className="flex items-center gap-2 max-lg:flex-wrap">
        <Button variant="ghost" size="sm" onClick={onBack} className="max-lg:h-8">
          <ChevronLeft className="h-3.5 w-3.5" />
          Volver
        </Button>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[12.5px] font-medium text-fg">{script.name}</p>
          <p className="truncate text-[10px] text-muted">
            {meta.strategy
              ? `Estrategia · capital ${meta.strategy.initialCapital} ${meta.strategy.currency} · comisión ${meta.strategy.commissionPercent}%`
              : `${meta.outputs.length} ${meta.outputs.length === 1 ? "salida" : "salidas"} · ${meta.params.length} ${meta.params.length === 1 ? "parámetro" : "parámetros"}`}
          </p>
        </div>
        <Button variant="ghost" size="sm" onClick={onEdit} className="max-lg:h-8">
          <Pencil className="h-3.5 w-3.5" />
          Editar código
        </Button>
      </div>

      {view?.error ? (
        <p className="rounded-[9px] border border-down/35 bg-down/10 px-3 py-2 text-[10.5px] text-down">
          {view.error}
        </p>
      ) : null}

      {meta.strategy ? (
        <section>
          <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
            Estrategia
          </p>
          <div className="flex flex-wrap gap-1.5 text-[10px]">
            <Badge variant="neutral">
              Tamaño:{" "}
              {meta.strategy.qtyType === "fixed"
                ? `${meta.strategy.qtyValue} unidades`
                : meta.strategy.qtyType === "cash"
                  ? `${meta.strategy.qtyValue} ${meta.strategy.currency}`
                  : `${meta.strategy.qtyValue}% del capital`}
            </Badge>
            <Badge variant="neutral">Deslizamiento: {meta.strategy.slippageBps} pb</Badge>
            <Badge variant="neutral">
              Entradas:{" "}
              {meta.strategy.allowEntryIn === "both"
                ? "largos y cortos"
                : meta.strategy.allowEntryIn === "long"
                  ? "solo largos"
                  : "solo cortos"}
            </Badge>
            {meta.strategy.maxDrawdownPercent > 0 ? (
              <Badge variant="neutral">Stop por caída: {meta.strategy.maxDrawdownPercent}%</Badge>
            ) : null}
            {meta.strategy.processOrdersOnClose ? (
              <Badge variant="neutral">Órdenes al cierre</Badge>
            ) : null}
          </div>
        </section>
      ) : null}

      <section>
        <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
          Parámetros
        </p>
        {meta.params.length === 0 ? (
          <p className="text-[10.5px] text-muted">Este script no tiene parámetros editables.</p>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2">
            {meta.params.map((param) => {
              const label = param.label ?? param.name;
              const raw = script.params?.[param.name];
              if (param.kind === "bool") {
                const checked =
                  typeof raw === "boolean" ? raw : param.default === true || param.default === 1;
                return (
                  <label
                    key={param.name}
                    className="flex items-center justify-between gap-2 rounded-[9px] border border-line bg-panel-2/40 px-2.5 py-1.5 max-lg:py-2"
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-[11px] text-fg/90">{label}</span>
                      {param.description ? (
                        <span className="block truncate text-[9.5px] text-muted">
                          {param.description}
                        </span>
                      ) : null}
                    </span>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(event) => onParam(param.name, event.target.checked)}
                      className="h-3.5 w-3.5 shrink-0 accent-[#22d3ee] max-lg:h-5 max-lg:w-5"
                    />
                  </label>
                );
              }
              if (param.kind === "choice") {
                const choices = param.choices ?? [];
                const fallback =
                  typeof param.default === "number" ? Math.round(param.default) : 0;
                const selected =
                  typeof raw === "number" ? Math.round(raw) : fallback;
                return (
                  <label
                    key={param.name}
                    className="flex items-center justify-between gap-2 rounded-[9px] border border-line bg-panel-2/40 px-2.5 py-1.5 max-lg:py-2"
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-[11px] text-fg/90">{label}</span>
                      {param.description ? (
                        <span className="block truncate text-[9.5px] text-muted">
                          {param.description}
                        </span>
                      ) : null}
                    </span>
                    <select
                      value={String(Math.min(Math.max(selected, 0), Math.max(choices.length - 1, 0)))}
                      onChange={(event) => onParam(param.name, Number(event.target.value))}
                      className="h-7 shrink-0 rounded-[7px] border border-line bg-panel px-1.5 text-[11px] text-fg outline-none focus:border-brand/50 max-lg:h-9 max-lg:px-2 max-lg:text-[12px]"
                    >
                      {choices.map((choice, choiceIndex) => (
                        <option key={`${choice}-${choiceIndex}`} value={choiceIndex}>
                          {choice}
                        </option>
                      ))}
                    </select>
                  </label>
                );
              }
              const fallback =
                typeof param.default === "number" ? param.default : 0;
              const numeric = typeof raw === "number" ? raw : fallback;
              const step = param.kind === "int" ? 1 : "any";
              return (
                <label
                  key={param.name}
                  className="flex items-center justify-between gap-2 rounded-[9px] border border-line bg-panel-2/40 px-2.5 py-1.5"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-[11px] text-fg/90">{label}</span>
                    {param.description ? (
                      <span className="block truncate text-[9.5px] text-muted">
                        {param.description}
                      </span>
                    ) : null}
                  </span>
                  <Input
                    type="number"
                    value={Number.isFinite(numeric) ? numeric : 0}
                    step={step}
                    min={param.min}
                    max={param.max}
                    onChange={(event) => {
                      const parsed = Number(event.target.value);
                      if (!Number.isFinite(parsed)) return;
                      let next = param.kind === "int" ? Math.round(parsed) : parsed;
                      if (param.min != null && next < param.min) next = param.min;
                      if (param.max != null && next > param.max) next = param.max;
                      onParam(param.name, next);
                    }}
                    className="h-7 w-24 shrink-0 text-right text-[11px] max-lg:h-9 max-lg:w-28 max-lg:text-[12px]"
                  />
                </label>
              );
            })}
          </div>
        )}
      </section>

      <section>
        <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
          Salidas
        </p>
        {meta.outputs.length === 0 ? (
          <p className="text-[10.5px] text-muted">
            Esta estrategia no dibuja salidas; sus operaciones aparecen en el gráfico y en el
            testador.
          </p>
        ) : (
          <div className="overflow-hidden rounded-[9px] border border-line">
            {meta.outputs.map((output, outputIndex) => {
              const style = script.plotStyles?.[output.name];
              const plot = view?.plots.find((item) => item.name === output.name);
              const declaredColor = output.color ?? "#22D3EE";
              const color = (style?.color ?? declaredColor).toUpperCase();
              const dataOnly = output.plotStyle === "none";
              const visible = !dataOnly && style?.visible !== false;
              const last = plot ? lastPlotValue(plot.values) : null;
              return (
                <div
                  key={output.name}
                  className={cn(
                    "flex items-center gap-2 px-2.5 py-1.5",
                    outputIndex > 0 && "border-t border-line/70",
                  )}
                >
                  <label
                    className="relative h-5 w-5 shrink-0 cursor-pointer overflow-hidden rounded-[5px] border border-line max-lg:h-8 max-lg:w-8 max-lg:rounded-[7px]"
                    style={{ backgroundColor: color }}
                    title="Color de la línea"
                  >
                    <input
                      type="color"
                      value={color}
                      disabled={dataOnly}
                      onChange={(event) =>
                        onPlotStyle(output.name, { color: event.target.value.toUpperCase() })
                      }
                      className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
                      aria-label={`Color de ${output.title}`}
                    />
                  </label>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[11px] text-fg/90">{output.title}</p>
                    <p className="truncate text-[9.5px] text-muted">
                      {output.overlay ? "Sobre el precio" : "Panel inferior"} ·{" "}
                      {output.plotStyle === "histogram"
                        ? "histograma"
                        : output.plotStyle === "line"
                          ? "línea"
                          : output.plotStyle}
                      {output.width ? ` · grosor ${output.width}` : ""} ·{" "}
                      <span className="num">
                        {last != null ? formatNumber(last) : "sin dato"}
                      </span>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onPlotStyle(output.name, { visible: !visible })}
                    disabled={dataOnly}
                    title={
                      dataOnly
                        ? "Salida solo de datos (output(..., none))"
                        : visible
                          ? "Ocultar del gráfico"
                          : "Mostrar en el gráfico"
                    }
                    aria-label={visible ? "Ocultar del gráfico" : "Mostrar en el gráfico"}
                    className={cn(ICON_BUTTON, "disabled:cursor-not-allowed disabled:opacity-40")}
                  >
                    {visible ? (
                      <Eye className="h-3.5 w-3.5" />
                    ) : (
                      <EyeOff className="h-3.5 w-3.5" />
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <div className="flex justify-end gap-2 max-lg:flex-wrap">
        {hasOverrides ? (
          <Button variant="ghost" size="sm" onClick={onReset} className="max-lg:h-8">
            <RefreshCw className="h-3.5 w-3.5" />
            Restablecer ajustes
          </Button>
        ) : null}
        <Button variant="default" size="sm" onClick={onBack} className="max-lg:h-8">
          Listo
        </Button>
      </div>
    </div>
  );
}
