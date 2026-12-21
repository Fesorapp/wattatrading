import * as React from "react";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Copy,
  Download,
  FileText,
  History,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { api } from "@/lib/api";
import type { ChartBar } from "@/lib/chartTime";
import type { IntervalKey, RangeKey } from "@/lib/types";
import {
  barDateLabel,
  barTimeMs,
  clearExportHistory,
  computeDataStats,
  isIntradayBar,
  localBarsToCsv,
  parseLocalBars,
  pushExportHistory,
  readExportHistory,
  rowChangePct,
  sliceBarsForScope,
  suggestExportName,
  toCsv,
  toJson,
  toTsv,
  type DataScope,
  type ExportHistoryEntry,
  type LocalParseResult,
} from "@/lib/dataExplorer";
import { formatSignedPercent, toneClass } from "@/lib/format";
import { cn } from "@/lib/utils";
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
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { DataPlot, type DataPlotPoint } from "@/components/DataPlot";

export interface DataExplorerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  symbol: string;
  name?: string;
  interval: IntervalKey;
  rangeKey?: RangeKey;
  bars: ChartBar[];
  formatPrice?: (price: number) => string;
  visibleRange?: { from: number; to: number } | null;
}

type PlotColumn = "close" | "open" | "high" | "low" | "volume" | "change";
type ExportFormat = "csv" | "tsv" | "json";
type NoticeKind = "ok" | "error" | "warn";

interface Notice {
  kind: NoticeKind;
  text: string;
}

interface ExplorerBodyProps {
  symbol: string;
  name?: string;
  interval: IntervalKey;
  rangeKey?: RangeKey;
  bars: ChartBar[];
  formatPrice?: (price: number) => string;
  visibleRange?: { from: number; to: number } | null;
}

const PAGE_SIZE = 50;
const LOCAL_TABLE_LIMIT = 100;
const LOCAL_PLOT_LIMIT = 500;
const DASH = "—";

const PRICE_FMT_2 = new Intl.NumberFormat("es-ES", { maximumFractionDigits: 2 });
const PRICE_FMT_4 = new Intl.NumberFormat("es-ES", { maximumFractionDigits: 4 });
const PRICE_FMT_6 = new Intl.NumberFormat("es-ES", { maximumFractionDigits: 6 });
const COMPACT_FORMATTERS: Intl.NumberFormat[] = [
  new Intl.NumberFormat("es-ES", { maximumFractionDigits: 0 }),
  new Intl.NumberFormat("es-ES", { maximumFractionDigits: 1 }),
  new Intl.NumberFormat("es-ES", { maximumFractionDigits: 2 }),
];

/** Número compacto en es-ES con sufijos K/M/B/T. */
function compactEs(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return DASH;
  const abs = Math.abs(value);
  const units: Array<[number, string]> = [
    [1e12, "T"],
    [1e9, "B"],
    [1e6, "M"],
    [1e3, "K"],
  ];
  for (const [factor, suffix] of units) {
    if (abs >= factor) {
      const scaled = value / factor;
      const digits = Math.abs(scaled) >= 100 ? 0 : Math.abs(scaled) >= 10 ? 1 : 2;
      return `${COMPACT_FORMATTERS[digits].format(scaled)} ${suffix}`;
    }
  }
  return COMPACT_FORMATTERS[2].format(value);
}

function defaultPriceFormat(value: number): string {
  if (!Number.isFinite(value)) return DASH;
  const abs = Math.abs(value);
  if (abs >= 1) return PRICE_FMT_2.format(value);
  if (abs >= 0.01) return PRICE_FMT_4.format(value);
  return PRICE_FMT_6.format(value);
}

const PLOT_COLUMNS: Array<{ key: PlotColumn; label: string }> = [
  { key: "close", label: "Cierre" },
  { key: "open", label: "Apertura" },
  { key: "high", label: "Máximo" },
  { key: "low", label: "Mínimo" },
  { key: "volume", label: "Volumen" },
  { key: "change", label: "Variación %" },
];

const COLUMN_LABEL: Record<PlotColumn, string> = {
  close: "Cierre",
  open: "Apertura",
  high: "Máximo",
  low: "Mínimo",
  volume: "Volumen",
  change: "Variación %",
};

const SCOPE_FILE_PART: Record<DataScope, string> = {
  last: "ultima",
  visible: "vista",
  all: "todo",
  range: "rango",
};

const SCOPE_DESCRIPTION: Record<DataScope, string> = {
  last: "Última vela",
  visible: "En vista",
  all: "Todo",
  range: "Rango de fechas",
};

const FIELD_LABELS: Record<string, string> = {
  date: "Fecha",
  open: "Apertura",
  high: "Máximo",
  low: "Mínimo",
  close: "Cierre",
  volume: "Volumen",
};

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function msToLocalInput(ms: number): string {
  const date = new Date(ms);
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}T${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

const EXPORT_TIME_FMT = new Intl.DateTimeFormat("es-ES", {
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

function formatExportTime(ms: number): string {
  return EXPORT_TIME_FMT.format(new Date(ms));
}

function isPlotColumn(value: string): value is PlotColumn {
  return PLOT_COLUMNS.some((item) => item.key === value);
}

function delimiterLabel(delimiter: LocalParseResult["delimiter"]): string {
  if (delimiter === ",") return "coma (,)";
  if (delimiter === "\t") return "tabulador";
  if (delimiter === ";") return "punto y coma";
  return "no detectado";
}

function ScopeChip({
  active,
  className,
  ...props
}: { active: boolean } & React.ComponentProps<"button">): React.ReactElement {
  return (
    <button
      type="button"
      aria-pressed={active}
      className={cn(
        "inline-flex h-7 items-center rounded-[8px] px-2.5 text-[11.5px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 disabled:pointer-events-none disabled:opacity-45 max-lg:h-8",
        active ? "bg-white/[0.08] text-fg" : "text-muted hover:text-fg",
        className,
      )}
      {...props}
    />
  );
}

function StatCard({
  label,
  value,
  hint,
  valueClassName,
}: {
  label: string;
  value: string;
  hint?: string;
  valueClassName?: string;
}): React.ReactElement {
  return (
    <div className="rounded-[10px] border border-line bg-panel-2 px-3 py-2">
      <div className="text-[10.5px] text-muted">{label}</div>
      <div
        className={cn("num mt-1 truncate text-[13px] font-semibold text-fg", valueClassName)}
        title={value}
      >
        {value}
      </div>
      {hint ? (
        <div className="mt-0.5 truncate text-[10.5px] text-dim" title={hint}>
          {hint}
        </div>
      ) : null}
    </div>
  );
}

function NoticeBanner({ kind, text }: Notice): React.ReactElement {
  return (
    <div
      role={kind === "error" ? "alert" : "status"}
      aria-live="polite"
      className={cn(
        "mt-2 break-words rounded-[10px] border px-3 py-2 text-[11.5px] text-fg",
        kind === "ok" && "border-up/25 bg-up/10",
        kind === "error" && "border-down/25 bg-down/10",
        kind === "warn" && "border-warn/25 bg-warn/10",
      )}
    >
      {text}
    </div>
  );
}

export function DataExplorer(props: DataExplorerProps): React.ReactElement {
  const { open, onOpenChange, symbol, name, interval, rangeKey, bars, formatPrice, visibleRange } =
    props;
  const bodyKey = `${symbol}|${interval}`;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open ? (
        <DialogContent className="flex max-h-[88vh] w-[min(1060px,95vw)] max-w-5xl flex-col overflow-hidden p-0">
          <ExplorerBody
            key={bodyKey}
            symbol={symbol}
            name={name}
            interval={interval}
            rangeKey={rangeKey}
            bars={bars}
            formatPrice={formatPrice}
            visibleRange={visibleRange}
          />
        </DialogContent>
      ) : null}
    </Dialog>
  );
}

function ExplorerBody({
  symbol,
  name,
  interval,
  rangeKey,
  bars,
  formatPrice,
  visibleRange,
}: ExplorerBodyProps): React.ReactElement {
  const fmtPrice = formatPrice ?? defaultPriceFormat;

  const [tab, setTab] = React.useState<"chart" | "local">("chart");
  const [scope, setScope] = React.useState<DataScope>("all");
  const [rangeFrom, setRangeFrom] = React.useState("");
  const [rangeTo, setRangeTo] = React.useState("");
  const [column, setColumn] = React.useState<PlotColumn>("close");
  const [page, setPage] = React.useState(0);
  const [exportNotice, setExportNotice] = React.useState<Notice | null>(null);
  const [copied, setCopied] = React.useState(false);
  const copyTimer = React.useRef<number | null>(null);
  const [history, setHistory] = React.useState<ExportHistoryEntry[]>(() => readExportHistory());

  const [localFileName, setLocalFileName] = React.useState<string | null>(null);
  const [localText, setLocalText] = React.useState("");
  const [localResult, setLocalResult] = React.useState<LocalParseResult | null>(null);
  const [localNotice, setLocalNotice] = React.useState<Notice | null>(null);
  const [localFileError, setLocalFileError] = React.useState<string | null>(null);
  const fileInputRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(
    () => () => {
      if (copyTimer.current != null) window.clearTimeout(copyTimer.current);
    },
    [],
  );

  const visibleFrom = visibleRange?.from ?? null;
  const visibleTo = visibleRange?.to ?? null;
  // Las velas diarias/semanales se sellan a medianoche UTC: el rango se interpreta en UTC.
  const barsAreDaily = bars.length > 0 ? !isIntradayBar(bars[0]) : false;
  const rangeFromMs = rangeFrom
    ? barsAreDaily
      ? Date.parse(`${rangeFrom.slice(0, 10)}T00:00:00.000Z`)
      : new Date(rangeFrom).getTime()
    : null;
  const rangeToMs = rangeTo
    ? barsAreDaily
      ? Date.parse(`${rangeTo.slice(0, 10)}T23:59:59.999Z`)
      : new Date(rangeTo).getTime()
    : null;
  const hasRangeBounds =
    scope === "range" &&
    rangeFrom !== "" &&
    rangeTo !== "" &&
    rangeFromMs != null &&
    rangeToMs != null &&
    Number.isFinite(rangeFromMs) &&
    Number.isFinite(rangeToMs);

  const sliced = React.useMemo(() => {
    if (scope === "range" && !hasRangeBounds) {
      return { bars: [] as ChartBar[], fromIndex: -1, toIndex: -1 };
    }
    return sliceBarsForScope(bars, scope, {
      visibleRange:
        visibleFrom != null && visibleTo != null ? { from: visibleFrom, to: visibleTo } : null,
      rangeFromMs,
      rangeToMs,
    });
  }, [bars, scope, hasRangeBounds, visibleFrom, visibleTo, rangeFromMs, rangeToMs]);

  const intraday =
    sliced.bars.length > 0
      ? isIntradayBar(sliced.bars[0])
      : bars.length > 0
        ? isIntradayBar(bars[0])
        : false;

  const stats = React.useMemo(() => computeDataStats(sliced.bars), [sliced]);

  const plotPoints = React.useMemo<DataPlotPoint[]>(() => {
    return sliced.bars.map((bar, index) => {
      let value: number | null = null;
      switch (column) {
        case "open":
          value = bar.open;
          break;
        case "high":
          value = bar.high;
          break;
        case "low":
          value = bar.low;
          break;
        case "volume":
          value = bar.volume;
          break;
        case "change":
          value = rowChangePct(bars, sliced.fromIndex + index);
          break;
        case "close":
        default:
          value = bar.close;
          break;
      }
      return {
        label: barDateLabel(bar, intraday),
        value: value != null && Number.isFinite(value) ? value : null,
      };
    });
  }, [sliced, bars, column, intraday]);

  const localPlotPoints = React.useMemo<DataPlotPoint[]>(() => {
    if (!localResult || localResult.rows.length === 0) return [];
    const rows = localResult.rows;
    const step = Math.max(1, Math.ceil(rows.length / LOCAL_PLOT_LIMIT));
    const picked =
      step === 1
        ? rows
        : rows.filter((_row, index) => index % step === 0 || index === rows.length - 1);
    return picked.map((row) => ({ label: row.dateLabel, value: row.close }));
  }, [localResult]);

  const highLabel =
    stats.highIndex != null && sliced.bars[stats.highIndex]
      ? barDateLabel(sliced.bars[stats.highIndex], intraday)
      : undefined;
  const lowLabel =
    stats.lowIndex != null && sliced.bars[stats.lowIndex]
      ? barDateLabel(sliced.bars[stats.lowIndex], intraday)
      : undefined;

  const pageCount = Math.max(1, Math.ceil(sliced.bars.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount - 1);
  const pageStart = currentPage * PAGE_SIZE;
  const pageBars = sliced.bars.slice(pageStart, pageStart + PAGE_SIZE);

  const fmtPlotValue = (value: number): string => {
    if (column === "volume") return compactEs(value);
    if (column === "change") return formatSignedPercent(value);
    return fmtPrice(value);
  };
  const plotTick =
    column === "volume"
      ? compactEs
      : column === "change"
        ? (value: number) => formatSignedPercent(value, 1)
        : undefined;
  const plotColor =
    column === "change"
      ? stats.changePct != null && stats.changePct < 0
        ? "var(--down)"
        : stats.changePct != null && stats.changePct > 0
          ? "var(--up)"
          : "var(--brand)"
      : "var(--brand)";

  const localColumnEntries = localResult ? Object.entries(localResult.columns) : [];
  const localLimitErrors = localResult
    ? localResult.errors.filter((error) => error.line === 0)
    : [];
  const localRowErrors = localResult
    ? localResult.errors.filter((error) => error.line !== 0)
    : [];
  const localShownErrors = localRowErrors.slice(0, 5);
  const localMoreErrors = localResult
    ? Math.max(0, localResult.invalidCount - localShownErrors.length)
    : 0;

  function resetPage(): void {
    setPage(0);
  }

  function selectScope(next: DataScope): void {
    if (next === "visible" && !visibleRange) return;
    if (next === "range" && bars.length > 0 && (!rangeFrom || !rangeTo)) {
      const toInput = (ms: number): string =>
        barsAreDaily
          ? `${new Date(ms).toISOString().slice(0, 10)}T00:00`
          : msToLocalInput(ms);
      setRangeFrom(toInput(barTimeMs(bars[0])));
      setRangeTo(toInput(barTimeMs(bars[bars.length - 1])));
    }
    setScope(next);
    resetPage();
    setExportNotice(null);
  }

  async function saveWithHistory(input: {
    fileName: string;
    content: string;
    format: ExportFormat;
    scopeName: string;
    rows: number;
    setNotice: (notice: Notice | null) => void;
  }): Promise<void> {
    try {
      const result = await api.saveExport(input.fileName, input.content);
      input.setNotice({ kind: "ok", text: `Archivo guardado en ${result.path}` });
      setHistory(
        pushExportHistory({
          symbol,
          interval,
          scope: input.scopeName,
          rows: input.rows,
          format: input.format,
          fileName: input.fileName,
          path: result.path,
          at: Date.now(),
        }),
      );
    } catch (error) {
      const message =
        error instanceof Error && error.message
          ? error.message
          : "No se pudo guardar la exportación.";
      input.setNotice({ kind: "error", text: message });
    }
  }

  async function handleExport(format: ExportFormat): Promise<void> {
    const exportBars = sliced.bars;
    if (exportBars.length === 0) return;
    const content =
      format === "csv" ? toCsv(exportBars) : format === "tsv" ? toTsv(exportBars) : toJson(exportBars);
    const scopeName = SCOPE_FILE_PART[scope];
    const fileName = suggestExportName({ symbol, interval, scope: scopeName, ext: format });
    await saveWithHistory({
      fileName,
      content,
      format,
      scopeName,
      rows: exportBars.length,
      setNotice: setExportNotice,
    });
  }

  async function handleCopyCsv(): Promise<void> {
    if (sliced.bars.length === 0) return;
    try {
      await navigator.clipboard.writeText(toCsv(sliced.bars));
      setCopied(true);
      setExportNotice(null);
      if (copyTimer.current != null) window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => {
        setCopied(false);
        copyTimer.current = null;
      }, 1500);
    } catch {
      setExportNotice({
        kind: "error",
        text: "No se pudo copiar al portapapeles. Usa la exportación CSV.",
      });
    }
  }

  function handleClearHistory(): void {
    clearExportHistory();
    setHistory([]);
  }

  async function handleFileChange(event: React.ChangeEvent<HTMLInputElement>): Promise<void> {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    setLocalFileError(null);
    setLocalNotice(null);
    try {
      const text = await file.text();
      setLocalFileName(file.name);
      setLocalText(text);
      setLocalResult(parseLocalBars(text));
    } catch {
      setLocalFileError(`No se pudo leer el archivo «${file.name}».`);
    }
  }

  function handleAnalyzeText(): void {
    setLocalFileError(null);
    setLocalNotice(null);
    setLocalFileName(null);
    setLocalResult(parseLocalBars(localText));
  }

  function handleClearLocal(): void {
    setLocalFileName(null);
    setLocalText("");
    setLocalResult(null);
    setLocalNotice(null);
    setLocalFileError(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  async function handleExportLocal(): Promise<void> {
    if (!localResult || localResult.rows.length === 0) return;
    const content = localBarsToCsv(localResult.rows);
    const fileName = suggestExportName({ symbol, interval, scope: "local", ext: "csv" });
    await saveWithHistory({
      fileName,
      content,
      format: "csv",
      scopeName: "local",
      rows: localResult.rows.length,
      setNotice: setLocalNotice,
    });
  }

  const subtitleParts = [
    name?.trim(),
    interval,
    rangeKey,
    `${bars.length} velas`,
  ].filter((part): part is string => Boolean(part));

  return (
    <TooltipProvider delayDuration={200}>
      <DialogHeader className="shrink-0 border-b border-line px-5 pb-3 pt-4 pr-12 max-sm:pl-4">
        <DialogTitle>Explorador de datos · {symbol}</DialogTitle>
        <DialogDescription>{subtitleParts.join(" · ")}</DialogDescription>
      </DialogHeader>
      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 max-sm:px-4">
        <Tabs
          value={tab}
          onValueChange={(value) => setTab(value === "local" ? "local" : "chart")}
        >
          <TabsList aria-label="Secciones del explorador de datos">
            <TabsTrigger value="chart" className="max-lg:h-9">Del gráfico</TabsTrigger>
            <TabsTrigger value="local" className="max-lg:h-9">CSV local</TabsTrigger>
          </TabsList>

          <TabsContent value="chart" className="mt-4 space-y-3">
            {bars.length === 0 ? (
              <div className="rounded-[10px] border border-line bg-panel-2 px-4 py-6 text-center text-[12.5px] text-muted">
                No hay velas disponibles para {symbol} en el intervalo {interval}. Prueba con otro
                intervalo o carga un CSV local.
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <div
                    role="group"
                    aria-label="Ámbito de datos"
                    className="inline-flex flex-wrap items-center gap-1 rounded-[10px] border border-line bg-panel-2 p-0.5"
                  >
                    <ScopeChip active={scope === "last"} onClick={() => selectScope("last")}>
                      Última vela
                    </ScopeChip>
                    {visibleRange ? (
                      <ScopeChip
                        active={scope === "visible"}
                        onClick={() => selectScope("visible")}
                      >
                        En vista
                      </ScopeChip>
                    ) : (
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <span className="inline-flex rounded-[8px]" tabIndex={0}>
                            <ScopeChip active={false} disabled>
                              En vista
                            </ScopeChip>
                          </span>
                        </TooltipTrigger>
                        <TooltipContent>No hay un rango visible en el gráfico.</TooltipContent>
                      </Tooltip>
                    )}
                    <ScopeChip active={scope === "all"} onClick={() => selectScope("all")}>
                      Todo
                    </ScopeChip>
                    <ScopeChip active={scope === "range"} onClick={() => selectScope("range")}>
                      Rango de fechas
                    </ScopeChip>
                  </div>
                  <span className="text-[12px] text-muted">
                    <span className="num text-fg">{sliced.bars.length}</span> velas
                  </span>
                </div>

                {scope === "range" ? (
                  <div className="grid gap-2 rounded-[10px] border border-line bg-panel-2 p-3 sm:grid-cols-[1fr_1fr]">
                    <label
                      htmlFor="explorer-range-from"
                      className="flex flex-col gap-1 text-[11px] text-muted"
                    >
                      Desde
                      <Input
                        id="explorer-range-from"
                        type="datetime-local"
                        step={60}
                        value={rangeFrom}
                        onChange={(event) => {
                          setRangeFrom(event.target.value);
                          resetPage();
                          setExportNotice(null);
                        }}
                        className="num"
                      />
                    </label>
                    <label
                      htmlFor="explorer-range-to"
                      className="flex flex-col gap-1 text-[11px] text-muted"
                    >
                      Hasta
                      <Input
                        id="explorer-range-to"
                        type="datetime-local"
                        step={60}
                        value={rangeTo}
                        onChange={(event) => {
                          setRangeTo(event.target.value);
                          resetPage();
                          setExportNotice(null);
                        }}
                        className="num"
                      />
                    </label>
                    <p className="text-[11px] text-dim sm:col-span-2">
                      Se interpreta en hora local; si las fechas están invertidas se intercambian
                      automáticamente.
                    </p>
                  </div>
                ) : null}

                {sliced.bars.length === 0 ? (
                  <NoticeBanner
                    kind="warn"
                    text={
                      scope === "range" && !hasRangeBounds
                        ? "Indica fecha inicial y final para consultar el rango."
                        : "El ámbito seleccionado no contiene velas. Ajusta las fechas o elige otro ámbito."
                    }
                  />
                ) : (
                  <>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
                      <StatCard label="Velas" value={String(stats.count)} />
                      <StatCard
                        label="Máximo"
                        value={stats.high == null ? DASH : fmtPrice(stats.high)}
                        hint={highLabel}
                      />
                      <StatCard
                        label="Mínimo"
                        value={stats.low == null ? DASH : fmtPrice(stats.low)}
                        hint={lowLabel}
                      />
                      <StatCard
                        label="Variación del periodo"
                        value={
                          stats.changePct == null ? DASH : formatSignedPercent(stats.changePct)
                        }
                        valueClassName={toneClass(stats.changePct)}
                      />
                      <StatCard
                        label="Cierre medio"
                        value={stats.avgClose == null ? DASH : fmtPrice(stats.avgClose)}
                      />
                      <StatCard label="Volumen total" value={compactEs(stats.totalVolume)} />
                      <StatCard label="Volumen medio" value={compactEs(stats.avgVolume)} />
                      {stats.missingVolume > 0 ? (
                        <StatCard
                          label="Velas sin volumen"
                          value={String(stats.missingVolume)}
                        />
                      ) : null}
                    </div>

                    <div className="rounded-[12px] border border-line bg-panel-2 p-3">
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[12px] font-medium text-fg">
                          Gráfica · {COLUMN_LABEL[column]}
                        </span>
                        <div className="flex items-center gap-2">
                          <label
                            htmlFor="explorer-column"
                            className="text-[11.5px] text-muted"
                          >
                            Graficar columna
                          </label>
                          <select
                            id="explorer-column"
                            value={column}
                            onChange={(event) => {
                              const next = event.target.value;
                              if (isPlotColumn(next)) setColumn(next);
                            }}
                            className="h-8 rounded-[8px] border border-line bg-panel px-2 text-[12px] text-fg outline-none focus-visible:border-white/20 focus-visible:ring-2 focus-visible:ring-white/10"
                          >
                            {PLOT_COLUMNS.map((item) => (
                              <option key={item.key} value={item.key}>
                                {item.label}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                      <DataPlot
                        data={plotPoints}
                        color={plotColor}
                        height={190}
                        formatValue={fmtPlotValue}
                        formatTick={plotTick}
                        ariaLabel={`Gráfica de ${COLUMN_LABEL[column].toLowerCase()} de ${symbol}`}
                        emptyMessage="Sin velas en el ámbito seleccionado."
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => {
                          void handleExport("csv");
                        }}
                      >
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                        Exportar CSV
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => {
                          void handleExport("tsv");
                        }}
                      >
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                        Exportar TSV
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => {
                          void handleExport("json");
                        }}
                      >
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                        Exportar JSON
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          void handleCopyCsv();
                        }}
                      >
                        {copied ? (
                          <Check className="h-3.5 w-3.5 text-up" aria-hidden="true" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        <span aria-live="polite">{copied ? "Copiado" : "Copiar CSV"}</span>
                      </Button>
                      <span className="text-[11px] text-dim">
                        Ámbito: {SCOPE_DESCRIPTION[scope]} · {sliced.bars.length} velas
                      </span>
                    </div>
                    {exportNotice ? (
                      <NoticeBanner kind={exportNotice.kind} text={exportNotice.text} />
                    ) : null}

                    <div className="rounded-[12px] border border-line bg-panel-2">
                      <div className="overflow-x-auto">
                        <table className="w-full border-collapse text-[11.5px]">
                          <caption className="sr-only">
                            Velas del ámbito seleccionado ({SCOPE_DESCRIPTION[scope]})
                          </caption>
                          <thead>
                            <tr className="border-b border-line text-left text-[10.5px] uppercase tracking-wide text-muted">
                              <th scope="col" className="whitespace-nowrap px-3 py-2 font-medium">
                                Fecha/hora
                              </th>
                              <th scope="col" className="px-3 py-2 text-right font-medium">
                                Apertura
                              </th>
                              <th scope="col" className="px-3 py-2 text-right font-medium">
                                Máximo
                              </th>
                              <th scope="col" className="px-3 py-2 text-right font-medium">
                                Mínimo
                              </th>
                              <th scope="col" className="px-3 py-2 text-right font-medium">
                                Cierre
                              </th>
                              <th scope="col" className="px-3 py-2 text-right font-medium">
                                Volumen
                              </th>
                              <th scope="col" className="px-3 py-2 text-right font-medium">
                                Variación %
                              </th>
                              <th scope="col" className="px-3 py-2 text-right font-medium">
                                Rango
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {pageBars.map((bar, offset) => {
                              const originalIndex = sliced.fromIndex + pageStart + offset;
                              const change = rowChangePct(bars, originalIndex);
                              return (
                                <tr
                                  key={`${barTimeMs(bar)}-${originalIndex}`}
                                  className="border-b border-line last:border-b-0 hover:bg-white/[0.03]"
                                >
                                  <td className="whitespace-nowrap px-3 py-1.5 text-fg">
                                    {barDateLabel(bar, intraday)}
                                  </td>
                                  <td className="num px-3 py-1.5 text-right text-fg">
                                    {fmtPrice(bar.open)}
                                  </td>
                                  <td className="num px-3 py-1.5 text-right text-fg">
                                    {fmtPrice(bar.high)}
                                  </td>
                                  <td className="num px-3 py-1.5 text-right text-fg">
                                    {fmtPrice(bar.low)}
                                  </td>
                                  <td className="num px-3 py-1.5 text-right text-fg">
                                    {fmtPrice(bar.close)}
                                  </td>
                                  <td className="num px-3 py-1.5 text-right text-fg">
                                    {compactEs(bar.volume)}
                                  </td>
                                  <td
                                    className={cn(
                                      "num px-3 py-1.5 text-right",
                                      toneClass(change),
                                    )}
                                  >
                                    {change == null ? DASH : formatSignedPercent(change)}
                                  </td>
                                  <td className="num px-3 py-1.5 text-right text-fg">
                                    {fmtPrice(bar.high - bar.low)}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-3 py-2">
                        <span className="num text-[11.5px] text-muted">
                          {sliced.bars.length === 0
                            ? "0 velas"
                            : `${pageStart + 1}–${Math.min(pageStart + PAGE_SIZE, sliced.bars.length)} de ${sliced.bars.length}`}
                        </span>
                        <div className="flex items-center gap-1">
                          <Button
                            type="button"
                            size="icon-sm"
                            variant="ghost"
                            aria-label="Primera página"
                            onClick={() => setPage(0)}
                            disabled={currentPage === 0}
                          >
                            <ChevronsLeft className="h-3.5 w-3.5" aria-hidden="true" />
                          </Button>
                          <Button
                            type="button"
                            size="icon-sm"
                            variant="ghost"
                            aria-label="Página anterior"
                            onClick={() => setPage(Math.max(0, currentPage - 1))}
                            disabled={currentPage === 0}
                          >
                            <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                          </Button>
                          <span className="num px-1.5 text-[11.5px] text-muted">
                            {currentPage + 1} / {pageCount}
                          </span>
                          <Button
                            type="button"
                            size="icon-sm"
                            variant="ghost"
                            aria-label="Página siguiente"
                            onClick={() => setPage(Math.min(pageCount - 1, currentPage + 1))}
                            disabled={currentPage >= pageCount - 1}
                          >
                            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                          </Button>
                          <Button
                            type="button"
                            size="icon-sm"
                            variant="ghost"
                            aria-label="Última página"
                            onClick={() => setPage(pageCount - 1)}
                            disabled={currentPage >= pageCount - 1}
                          >
                            <ChevronsRight className="h-3.5 w-3.5" aria-hidden="true" />
                          </Button>
                        </div>
                      </div>
                    </div>
                  </>
                )}
              </>
            )}
          </TabsContent>

          <TabsContent value="local" className="mt-4 space-y-3">
            <div className="rounded-[12px] border border-line bg-panel-2 p-3">
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  Cargar archivo
                </Button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv,.tsv,.txt"
                  className="hidden"
                  aria-label="Cargar archivo CSV, TSV o TXT"
                  onChange={(event) => {
                    void handleFileChange(event);
                  }}
                />
                {localFileName ? (
                  <span className="text-[11.5px] text-muted">
                    Archivo: <span className="text-fg">{localFileName}</span>
                  </span>
                ) : null}
                {localFileName || localResult || localText ? (
                  <Button type="button" size="sm" variant="ghost" onClick={handleClearLocal}>
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                    Quitar archivo
                  </Button>
                ) : null}
              </div>
              <label
                htmlFor="explorer-local-text"
                className="mt-3 block text-[11.5px] text-muted"
              >
                O pega el contenido CSV/TSV
              </label>
              <textarea
                id="explorer-local-text"
                value={localText}
                onChange={(event) => setLocalText(event.target.value)}
                placeholder="Pegar CSV/TSV…"
                rows={5}
                spellCheck={false}
                className="num mt-1 w-full resize-y rounded-[10px] border border-line bg-panel px-3 py-2 text-[12px] text-fg placeholder:text-dim focus-visible:border-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/10"
              />
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="primary"
                  onClick={handleAnalyzeText}
                  disabled={localText.trim().length === 0}
                >
                  <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                  Analizar texto pegado
                </Button>
                <span className="text-[11px] text-dim">
                  Hasta 5 MB y 50 000 filas. Se reconocen Fecha, Apertura, Máximo, Mínimo, Cierre y
                  Volumen.
                </span>
              </div>
              {localFileError ? <NoticeBanner kind="error" text={localFileError} /> : null}
            </div>

            {!localResult ? (
              <p className="rounded-[10px] border border-line bg-panel-2 px-4 py-5 text-center text-[12px] text-muted">
                Carga un archivo o pega texto CSV/TSV para analizarlo.
              </p>
            ) : (
              <>
                <div className="space-y-2 rounded-[12px] border border-line bg-panel-2 p-3">
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    <StatCard label="Filas válidas" value={String(localResult.rows.length)} />
                    <StatCard
                      label="Filas inválidas"
                      value={String(localResult.invalidCount)}
                      valueClassName={localResult.invalidCount > 0 ? "text-down" : undefined}
                    />
                    <StatCard label="Filas totales" value={String(localResult.totalRows)} />
                    <StatCard
                      label="Cabecera"
                      value={localResult.hasHeader ? "Con cabecera" : "Sin cabecera"}
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-[11.5px] text-muted">
                    <span>
                      Delimitador:{" "}
                      <span className="text-fg">{delimiterLabel(localResult.delimiter)}</span>
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>Columnas reconocidas:</span>
                    {localColumnEntries.length === 0 ? (
                      <span className="text-dim">ninguna</span>
                    ) : (
                      localColumnEntries.map(([field, columnName]) => (
                        <Badge key={field} variant="outline">
                          {FIELD_LABELS[field] ?? field}: {columnName}
                        </Badge>
                      ))
                    )}
                  </div>
                </div>

                {localLimitErrors.length > 0 || localRowErrors.length > 0 ? (
                  <div
                    role="status"
                    className="rounded-[10px] border border-warn/25 bg-warn/10 px-3 py-2 text-[11.5px] text-fg"
                  >
                    {localLimitErrors.length > 0 ? (
                      <p className="font-medium text-warn">
                        {localLimitErrors.map((error) => error.message).join(" ")}
                      </p>
                    ) : null}
                    {localShownErrors.length > 0 ? (
                      <>
                        <p className="font-medium text-warn">
                          Errores detectados ({localResult.invalidCount}):
                        </p>
                        <ul className="mt-1 space-y-0.5">
                          {localShownErrors.map((error, index) => (
                            <li key={`${error.line}-${index}`}>
                              Línea {error.line}: {error.message}
                            </li>
                          ))}
                        </ul>
                        {localMoreErrors > 0 ? (
                          <p className="mt-1 text-muted">
                            … y {localMoreErrors}{" "}
                            {localMoreErrors === 1 ? "fila más con error" : "filas más con error"}.
                          </p>
                        ) : null}
                      </>
                    ) : null}
                  </div>
                ) : null}

                {localResult.rows.length > 0 ? (
                  <>
                    <div className="rounded-[12px] border border-line bg-panel-2">
                      <div className="overflow-x-auto">
                        <table className="w-full border-collapse text-[11.5px]">
                          <caption className="sr-only">
                            Primeras filas válidas del CSV local
                          </caption>
                          <thead>
                            <tr className="border-b border-line text-left text-[10.5px] uppercase tracking-wide text-muted">
                              <th scope="col" className="whitespace-nowrap px-3 py-2 font-medium">
                                Fecha
                              </th>
                              <th scope="col" className="px-3 py-2 text-right font-medium">
                                Apertura
                              </th>
                              <th scope="col" className="px-3 py-2 text-right font-medium">
                                Máximo
                              </th>
                              <th scope="col" className="px-3 py-2 text-right font-medium">
                                Mínimo
                              </th>
                              <th scope="col" className="px-3 py-2 text-right font-medium">
                                Cierre
                              </th>
                              <th scope="col" className="px-3 py-2 text-right font-medium">
                                Volumen
                              </th>
                              <th scope="col" className="px-3 py-2 text-right font-medium">
                                Rango
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {localResult.rows.slice(0, LOCAL_TABLE_LIMIT).map((row) => (
                              <tr
                                key={`${row.line}-${row.date}`}
                                className="border-b border-line last:border-b-0 hover:bg-white/[0.03]"
                              >
                                <td className="whitespace-nowrap px-3 py-1.5 text-fg">
                                  {row.dateLabel}
                                </td>
                                <td className="num px-3 py-1.5 text-right text-fg">
                                  {fmtPrice(row.open)}
                                </td>
                                <td className="num px-3 py-1.5 text-right text-fg">
                                  {fmtPrice(row.high)}
                                </td>
                                <td className="num px-3 py-1.5 text-right text-fg">
                                  {fmtPrice(row.low)}
                                </td>
                                <td className="num px-3 py-1.5 text-right text-fg">
                                  {fmtPrice(row.close)}
                                </td>
                                <td className="num px-3 py-1.5 text-right text-fg">
                                  {compactEs(row.volume)}
                                </td>
                                <td className="num px-3 py-1.5 text-right text-fg">
                                  {fmtPrice(row.high - row.low)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      {localResult.rows.length > LOCAL_TABLE_LIMIT ? (
                        <div className="border-t border-line px-3 py-2 text-[11px] text-muted">
                          Mostrando las primeras {LOCAL_TABLE_LIMIT} de {localResult.rows.length}{" "}
                          filas válidas.
                        </div>
                      ) : null}
                    </div>

                    <div className="rounded-[12px] border border-line bg-panel-2 p-3">
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[12px] font-medium text-fg">
                          Cierre · CSV local
                        </span>
                        <span className="text-[11px] text-dim">
                          {localPlotPoints.length < localResult.rows.length
                            ? `Muestreado: ${localPlotPoints.length} de ${localResult.rows.length} filas`
                            : `${localResult.rows.length} filas`}
                        </span>
                      </div>
                      <DataPlot
                        data={localPlotPoints}
                        color="var(--brand)"
                        height={180}
                        formatValue={fmtPrice}
                        ariaLabel="Gráfica del cierre del CSV local"
                        emptyMessage="Sin filas válidas para graficar."
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="primary"
                        onClick={() => {
                          void handleExportLocal();
                        }}
                      >
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                        Exportar limpio (CSV)
                      </Button>
                      <span className="text-[11px] text-dim">
                        {localResult.rows.length} filas válidas
                      </span>
                    </div>
                    {localNotice ? (
                      <NoticeBanner kind={localNotice.kind} text={localNotice.text} />
                    ) : null}
                  </>
                ) : null}
              </>
            )}
          </TabsContent>
        </Tabs>

        <section className="mt-5 rounded-[12px] border border-line bg-panel-2">
          <details className="group">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 rounded-[12px] px-3 py-2 text-[12px] font-medium text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 [&::-webkit-details-marker]:hidden">
              <span className="inline-flex items-center gap-1.5">
                <History className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
                Exportaciones guardadas
                <Badge variant="neutral">{history.length}</Badge>
              </span>
              <ChevronRight
                className="h-3.5 w-3.5 text-muted transition-transform group-open:rotate-90"
                aria-hidden="true"
              />
            </summary>
            <div className="border-t border-line px-3 py-2">
              {history.length === 0 ? (
                <p className="py-2 text-[11.5px] text-muted">
                  Todavía no has guardado exportaciones.
                </p>
              ) : (
                <>
                  <div className="max-h-80 space-y-1 overflow-y-auto pr-1">
                    {history.map((entry) => (
                      <div
                        key={entry.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-line bg-panel px-2.5 py-1.5 text-[11px]"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="num text-fg">{entry.symbol}</span>
                            <Badge variant="neutral">{entry.interval}</Badge>
                            <Badge variant="neutral">{entry.scope}</Badge>
                            <Badge variant="outline">{entry.format.toUpperCase()}</Badge>
                            <span className="num text-muted">{entry.rows} filas</span>
                          </div>
                          <div
                            className="mt-0.5 truncate text-dim"
                            title={entry.path ?? entry.fileName}
                          >
                            {entry.fileName}
                            {entry.path ? ` · ${entry.path}` : ""}
                          </div>
                        </div>
                        <span className="num shrink-0 text-muted">
                          {formatExportTime(entry.at)}
                        </span>
                      </div>
                    ))}
                  </div>
                  <div className="mt-2 flex justify-end">
                    <Button type="button" size="sm" variant="ghost" onClick={handleClearHistory}>
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Limpiar historial
                    </Button>
                  </div>
                </>
              )}
            </div>
          </details>
        </section>
      </div>
    </TooltipProvider>
  );
}
