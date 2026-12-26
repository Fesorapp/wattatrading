/**
 * Historial y ranking de experimentos del Laboratorio.
 *
 * Muestra los experimentos guardados ordenados por métrica IS, con filtros por
 * dataset/plantilla, estado del OOS y una ficha comparativa IS vs OOS.
 */
import * as React from "react";
import {
  ArrowLeft,
  ArrowUpRight,
  BarChart3,
  Check,
  Clock3,
  Columns3,
  Download,
  Flame,
  Lock,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Trophy,
  Unlock,
  X,
} from "lucide-react";
import { LAB_ENGINE_VERSION } from "@/lib/lab/engine/core";
import type { LabFlag } from "@/lib/lab/engine/types";
import {
  formatExperimentParams,
  isExperimentOosRevealed,
  LAB_RANK_METRICS,
  rankLabExperiments,
  shortExperimentId,
  type LabExperimentRecord,
  type LabRankMetric,
} from "@/lib/lab/experiments";
import { LAB_TEMPLATES } from "@/lib/lab/templates";
import { DEMO_DATASET_ID } from "@/lib/lab/demoBars";
import {
  formatLabInteger,
  formatLabNumber,
  formatLabPercent,
  formatLabR,
  formatLabSignedPercent,
  formatLabTime,
} from "@/lib/lab/replay";
import type { LabImportSummary } from "@/lib/lab/history";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";

export interface LabHistoryProps {
  records: LabExperimentRecord[];
  loading: boolean;
  error: string | null;
  /** Si viene, limita la vista a los experimentos de ese barrido. */
  sweepGroupId?: string | null;
  busyId?: string | null;
  failureNote?: string | null;
  onOpen: (record: LabExperimentRecord) => void;
  onDelete: (record: LabExperimentRecord) => Promise<boolean> | Promise<void> | void;
  onRefresh: () => void;
  onImport?: (dir: string) => Promise<LabImportSummary>;
  onBackToSetup?: () => void;
}

const FLAG_LABEL: Record<LabFlag, string> = {
  sizedDown: "Tamaño reducido",
  pf_infinite: "PF infinito",
  insufficient_sample: "Pocas operaciones",
  short_sample: "Muestra corta",
  position_open_at_end: "Posición abierta",
  halted: "Detenido por caída",
};

const WARNING_FLAGS: LabFlag[] = [
  "sizedDown",
  "insufficient_sample",
  "short_sample",
  "halted",
  "pf_infinite",
  "position_open_at_end",
];

function isEngineVersionBefore(
  version: string,
  targetMajor: number,
  targetMinor: number,
  targetPatch: number,
): boolean {
  const parts = version.split(".").map((segment) => {
    const parsed = Number.parseInt(segment, 10);
    return Number.isFinite(parsed) ? parsed : 0;
  });
  const [major = 0, minor = 0, patch = 0] = parts;
  if (major !== targetMajor) return major < targetMajor;
  if (minor !== targetMinor) return minor < targetMinor;
  return patch < targetPatch;
}

function isLegacyForexRecord(record: LabExperimentRecord): boolean {
  return record.dataset.kind === "forex" && isEngineVersionBefore(record.engineVersion, 0, 3, 0);
}

function formatProfitFactor(pf: number | null | undefined, flags: ReadonlyArray<LabFlag>): string {
  if (pf == null) return flags.includes("pf_infinite") ? "∞" : "—";
  return formatLabNumber(pf);
}

function formatLeaderSortValue(record: LabExperimentRecord, metric: LabRankMetric): string | null {
  switch (metric) {
    case "sharpe":
      return `Sharpe ${formatLabNumber(record.is.metrics.sharpe, 2)}`;
    case "expectancyR":
      return `Esp. ${formatLabR(record.is.metrics.expectancyR)}`;
    case "profitFactor":
      return `PF ${formatProfitFactor(record.is.metrics.profitFactor, record.is.flags)}`;
    case "winRatePct":
      return `Acierto ${formatLabPercent(record.is.metrics.winRatePct, 1)}`;
    default:
      return null;
  }
}

const MAX_COMPARE = 3;

function FlagBadges({ flags }: { flags: LabFlag[] }) {
  const visible = WARNING_FLAGS.filter((flag) => flags.includes(flag));
  if (visible.length === 0) {
    return <span className="text-[10.5px] text-dim">Sin avisos</span>;
  }
  return (
    <span className="flex flex-wrap gap-1">
      {visible.map((flag) => (
        <Badge
          key={flag}
          variant={flag === "halted" ? "down" : "warn"}
          className={cn(
            "text-[9.5px]",
            flag === "halted"
              ? "border-down/30 bg-down/10 text-down"
              : "border-[#F59E0B]/30 bg-[#F59E0B]/10 text-[#FBBF24]",
          )}
        >
          {FLAG_LABEL[flag]}
        </Badge>
      ))}
    </span>
  );
}

function ReturnText({
  value,
  small = false,
}: {
  value: number | null | undefined;
  small?: boolean;
}) {
  const tone =
    value == null || !Number.isFinite(value) || value === 0
      ? "text-fg/85"
      : value > 0
        ? "text-up"
        : "text-down";
  return (
    <span className={cn("num tabular-nums", small ? "text-[11px]" : "text-[12px] font-semibold", tone)}>
      {formatLabSignedPercent(value)}
    </span>
  );
}

function MetricCell({
  label,
  isValue,
  oosValue,
  revealed,
}: {
  label: string;
  isValue: string;
  oosValue: string;
  revealed: boolean;
}) {
  return (
    <div className="rounded-[9px] border border-line bg-white/[0.02] px-2.5 py-2">
      <div className="text-[10px] uppercase tracking-[0.08em] text-dim">{label}</div>
      <div className="mt-1 flex items-baseline justify-between gap-2">
        <span className="num text-[12px] font-semibold text-fg/90">{isValue}</span>
        <span
          className={cn(
            "num text-[11px]",
            revealed ? "text-[#FBBF24]" : "text-dim",
          )}
          title="Fuera de muestra (OOS)"
        >
          {revealed ? oosValue : "—"}
        </span>
      </div>
      <div className="mt-0.5 flex justify-between text-[9px] uppercase tracking-[0.08em] text-dim">
        <span>IS</span>
        <span>OOS</span>
      </div>
    </div>
  );
}

export function LabHistory({
  records,
  loading,
  error,
  sweepGroupId = null,
  busyId = null,
  failureNote = null,
  onOpen,
  onDelete,
  onRefresh,
  onImport,
  onBackToSetup,
}: LabHistoryProps) {
  const [datasetFilter, setDatasetFilter] = React.useState<string>("all");
  const [templateFilter, setTemplateFilter] = React.useState<string>("all");
  const [metric, setMetric] = React.useState<LabRankMetric>("returnPct");
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [compareIds, setCompareIds] = React.useState<string[]>([]);
  const [confirmDeleteId, setConfirmDeleteId] = React.useState<string | null>(null);
  const [importOpen, setImportOpen] = React.useState(false);
  const [importDir, setImportDir] = React.useState("");
  const [importBusy, setImportBusy] = React.useState(false);
  const [importError, setImportError] = React.useState<string | null>(null);
  const [importResult, setImportResult] = React.useState<LabImportSummary | null>(null);

  const detailRef = React.useRef<HTMLDivElement | null>(null);
  const compareRef = React.useRef<HTMLDivElement | null>(null);

  const anyBusy = busyId !== null;

  const scoped = React.useMemo(
    () => (sweepGroupId ? records.filter((record) => record.sweep?.groupId === sweepGroupId) : records),
    [records, sweepGroupId],
  );

  const datasetOptions = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const record of scoped) {
      const label = `${record.dataset.symbol} · ${record.dataset.interval} · ${record.dataset.exchange}`;
      map.set(record.dataset.id, label);
    }
    return [...map.entries()];
  }, [scoped]);

  const templateOptions = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const record of scoped) {
      const key = record.templateId ?? "__custom__";
      if (!map.has(key)) {
        if (record.templateId) {
          const template = LAB_TEMPLATES.find((item) => item.id === record.templateId)?.name;
          map.set(key, template ?? `${record.strategy.name} (${record.templateId})`);
        } else {
          map.set(key, "Personalizada (wrun-ts)");
        }
      }
    }
    return [...map.entries()];
  }, [scoped]);

  const activeDatasetFilter =
    datasetFilter !== "all" && datasetOptions.some(([id]) => id === datasetFilter)
      ? datasetFilter
      : "all";
  const activeTemplateFilter =
    templateFilter !== "all" && templateOptions.some(([id]) => id === templateFilter)
      ? templateFilter
      : "all";

  const ranked = React.useMemo(() => {
    return rankLabExperiments(scoped, {
      datasetId: activeDatasetFilter === "all" ? null : activeDatasetFilter,
      templateId:
        activeTemplateFilter === "all"
          ? null
          : activeTemplateFilter === "__custom__"
            ? null
            : activeTemplateFilter,
      metric,
    }).filter((record) => {
      if (activeTemplateFilter === "__custom__") return record.templateId === null;
      return true;
    });
  }, [scoped, activeDatasetFilter, activeTemplateFilter, metric]);

  const rankIndex = React.useMemo(() => {
    const map = new Map<string, number>();
    ranked.forEach((record, index) => map.set(record.id, index + 1));
    return map;
  }, [ranked]);

  const selected = React.useMemo(
    () => ranked.find((record) => record.id === selectedId) ?? null,
    [ranked, selectedId],
  );

  const compareRecords = React.useMemo(
    () =>
      compareIds
        .map((id) => scoped.find((record) => record.id === id))
        .filter((record): record is LabExperimentRecord => Boolean(record)),
    [compareIds, scoped],
  );

  React.useEffect(() => {
    if (!selectedId) return;
    detailRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [selectedId]);

  function toggleCompare(id: string) {
    setCompareIds((prev) => {
      if (prev.includes(id)) return prev.filter((item) => item !== id);
      if (prev.length >= MAX_COMPARE) return prev;
      return [...prev, id];
    });
  }

  const showExtraSortCol = metric === "sharpe" || metric === "expectancyR";

  const summary = React.useMemo(() => {
    const revealed = scoped.filter(isExperimentOosRevealed).length;
    const best = ranked[0] ?? null;
    return {
      total: scoped.length,
      revealed,
      best,
    };
  }, [scoped, ranked]);

  const filtersActive = activeDatasetFilter !== "all" || activeTemplateFilter !== "all";
  const rankLabel = LAB_RANK_METRICS.find((item) => item.value === metric)?.label ?? "Retorno neto";
  const leaderMetricExtra = summary.best ? formatLeaderSortValue(summary.best, metric) : null;

  function clearFilters() {
    setDatasetFilter("all");
    setTemplateFilter("all");
  }

  async function runImport() {
    if (!onImport || importBusy) return;
    const dir = importDir.trim();
    if (!dir) {
      setImportError("Indica la carpeta que contiene los experimentos del VPS.");
      return;
    }
    setImportBusy(true);
    setImportError(null);
    setImportResult(null);
    try {
      const summary = await onImport(dir);
      setImportResult(summary);
    } catch (error) {
      setImportError(error instanceof Error ? error.message : String(error));
    } finally {
      setImportBusy(false);
    }
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-3 px-4 py-4">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h1 className="flex items-center gap-2 text-[15px] font-semibold tracking-tight text-fg">
              <BarChart3 className="h-4 w-4 text-[#8BE9FD]" />
              {sweepGroupId ? "Resultados del barrido" : "Historial y ranking"}
            </h1>
            <p className="mt-0.5 max-w-[70ch] text-[11px] leading-snug text-muted">
              {sweepGroupId
                ? "Cada variante quedó guardada como experimento independiente. Ábrela para reproducirla o revelar su OOS."
                : "Cada experimento queda registrado con su hash de entrada. El OOS se revela una sola vez por experimento y el ranking se calcula sobre el tramo en muestra (IS)."}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onBackToSetup ? (
              <Button type="button" variant="ghost" size="sm" onClick={onBackToSetup}>
                <ArrowLeft className="h-3.5 w-3.5" />
                Configurar
              </Button>
            ) : null}
            {onImport ? (
              <Button
                type="button"
                variant="default"
                size="sm"
                aria-expanded={importOpen}
                onClick={() => {
                  setConfirmDeleteId(null);
                  setImportOpen((open) => !open);
                  setImportError(null);
                  setImportResult(null);
                }}
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                Importar
              </Button>
            ) : null}
            <Button
              type="button"
              variant="default"
              size="sm"
              onClick={() => {
                setConfirmDeleteId(null);
                onRefresh();
              }}
              disabled={loading}
            >
              <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} />
              Actualizar
            </Button>
          </div>
        </div>

        {importOpen && onImport ? (
          <form
            className="flex flex-col gap-2 rounded-[10px] border border-line bg-panel px-3 py-2.5"
            onSubmit={(event) => {
              event.preventDefault();
              void runImport();
            }}
          >
            <p className="max-w-[90ch] text-[11.5px] leading-snug text-muted">
              Trae los experimentos que el agente ejecutó en el VPS: copia allí su carpeta de
              experimentos (o usa una carpeta sincronizada) y pega la ruta local. Se añaden los
              nuevos y se actualizan los que traigan un OOS recién revelado; un OOS ya revelado en
              este equipo nunca se pisa.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <Input
                type="text"
                value={importDir}
                onChange={(event) => setImportDir(event.target.value)}
                placeholder="C:\ruta\a\experiments"
                aria-label="Carpeta de experimentos del VPS"
                className="h-8 min-w-[260px] flex-1 font-mono text-[12px]"
                disabled={importBusy}
              />
              <Button
                type="submit"
                variant="default"
                size="sm"
                disabled={importBusy || !importDir.trim()}
              >
                {importBusy ? "Importando…" : "Importar carpeta"}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setImportOpen(false)}
                disabled={importBusy}
              >
                Cerrar
              </Button>
            </div>
            {importError ? (
              <div role="alert" className="text-[11.5px] leading-snug text-down">
                No se pudo importar: {importError}
              </div>
            ) : null}
            {importResult ? (
              <div className="text-[11.5px] leading-snug text-up">
                Importación completada: {formatLabInteger(importResult.added)} nuevos,{" "}
                {formatLabInteger(importResult.updated)} actualizados,{" "}
                {formatLabInteger(importResult.skipped)} sin cambios
                {importResult.invalid > 0
                  ? `, ${formatLabInteger(importResult.invalid)} archivos no válidos`
                  : ""}
                .
              </div>
            ) : null}
          </form>
        ) : null}

        {failureNote ? (
          <div className="flex items-start gap-2 rounded-[10px] border border-down/30 bg-down/10 px-3 py-2 text-[11.5px] leading-snug text-down">
            <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{failureNote}</span>
          </div>
        ) : null}

        {error ? (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-down/30 bg-down/10 px-3 py-2 text-[11.5px] leading-snug text-down"
          >
            <span className="flex items-start gap-2">
              <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              No se pudo leer el historial: {error}
            </span>
            <Button type="button" variant="default" size="sm" onClick={onRefresh}>
              Reintentar
            </Button>
          </div>
        ) : null}

        <section className="grid gap-2 sm:grid-cols-3">
          <div className="rounded-[11px] border border-line bg-panel px-3 py-2.5">
            <div className="text-[10px] uppercase tracking-[0.1em] text-dim">
              Experimentos{sweepGroupId ? " del barrido" : " guardados"}
            </div>
            <div className="num mt-1 text-[20px] font-semibold leading-none text-fg">
              {formatLabInteger(summary.total)}
            </div>
            <div className="mt-1 text-[10.5px] text-muted">
              {formatLabInteger(summary.revealed)} con OOS revelado
            </div>
          </div>
          <div className="rounded-[11px] border border-line bg-panel px-3 py-2.5">
            <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-[0.1em] text-dim">
              <Trophy className="h-3 w-3 text-[#FBBF24]" />
              Líder por {rankLabel.toLowerCase()}
            </div>
            {summary.best ? (
              <>
                <div className="mt-1 truncate text-[13px] font-semibold text-fg">
                  {summary.best.strategy.name}
                </div>
                <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10.5px] text-muted">
                  <ReturnText value={summary.best.is.metrics.returnPct} small />
                  {leaderMetricExtra ? (
                    <span className="num font-medium text-[#8BE9FD]">{leaderMetricExtra}</span>
                  ) : null}
                  <span className="num">
                    DD {formatLabPercent(summary.best.is.metrics.maxDrawdownPct)}
                  </span>
                  <span className="num">
                    {formatLabInteger(summary.best.is.metrics.trades)} ops
                  </span>
                </div>
              </>
            ) : (
              <div className="num mt-1 text-[20px] font-semibold leading-none text-dim">—</div>
            )}
          </div>
          <div className="rounded-[11px] border border-line bg-panel px-3 py-2.5">
            <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-[0.1em] text-dim">
              <Flame className="h-3 w-3 text-[#8BE9FD]" />
              Cómo se compara
            </div>
            <p className="mt-1 text-[11px] leading-snug text-muted">
              Mismo dataset, ejecución y costes. Orden por métrica IS; la columna OOS solo
              aparece cuando se reveló.
            </p>
          </div>
        </section>

        <section className="rounded-[12px] border border-line bg-panel p-3">
          <div className="mb-2.5 flex flex-wrap items-end gap-2">
            <div className="flex min-w-[190px] flex-1 flex-col gap-1">
              <label
                htmlFor="lab-history-filter-dataset"
                className="text-[10px] uppercase tracking-[0.1em] text-dim"
              >
                Dataset
              </label>
              <Select value={activeDatasetFilter} onValueChange={setDatasetFilter}>
                <SelectTrigger
                  id="lab-history-filter-dataset"
                  className="h-8 w-full"
                  aria-label="Filtrar por dataset"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Todos los datasets</SelectItem>
                  {datasetOptions.map(([id, label]) => (
                    <SelectItem key={id} value={id}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex min-w-[170px] flex-1 flex-col gap-1">
              <label
                htmlFor="lab-history-filter-template"
                className="text-[10px] uppercase tracking-[0.1em] text-dim"
              >
                Estrategia
              </label>
              <Select value={activeTemplateFilter} onValueChange={setTemplateFilter}>
                <SelectTrigger
                  id="lab-history-filter-template"
                  className="h-8 w-full"
                  aria-label="Filtrar por estrategia"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Todas las estrategias</SelectItem>
                  {templateOptions.map(([id, label]) => (
                    <SelectItem key={id} value={id}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex min-w-[170px] flex-1 flex-col gap-1">
              <label
                htmlFor="lab-history-sort-metric"
                className="text-[10px] uppercase tracking-[0.1em] text-dim"
              >
                Ordenar por (IS)
              </label>
              <Select value={metric} onValueChange={(value) => setMetric(value as LabRankMetric)}>
                <SelectTrigger
                  id="lab-history-sort-metric"
                  className="h-8 w-full"
                  aria-label="Métrica de ranking"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {LAB_RANK_METRICS.map((item) => (
                    <SelectItem key={item.value} value={item.value}>
                      {item.label} {item.higherIsBetter ? "(mayor mejor)" : "(menor mejor)"}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {filtersActive ? (
              <div className="flex items-center gap-2">
                <span className="num text-[11px] text-muted">
                  Mostrando {formatLabInteger(ranked.length)} de {formatLabInteger(scoped.length)}
                </span>
                <Button type="button" variant="ghost" size="sm" onClick={clearFilters}>
                  <X className="h-3.5 w-3.5" />
                  Limpiar filtros
                </Button>
              </div>
            ) : null}
          </div>

          {compareRecords.length > 0 ? (
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 rounded-[9px] border border-[#22D3EE]/30 bg-[#22D3EE]/[0.06] px-2.5 py-1.5 text-[11px]">
              <span className="flex items-center gap-1.5 text-fg/90">
                <Columns3 className="h-3.5 w-3.5 text-[#8BE9FD]" />
                {compareRecords.length < 2
                  ? `1 experimento seleccionado · elige ${2 - compareRecords.length} más (hasta ${MAX_COMPARE}) para comparar lado a lado`
                  : `Comparando ${compareRecords.length} de ${MAX_COMPARE} experimentos`}
              </span>
              <div className="flex items-center gap-1.5">
                {compareRecords.length >= 2 ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 px-2 text-[11px]"
                    onClick={() =>
                      compareRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" })
                    }
                  >
                    Ver comparativa
                  </Button>
                ) : null}
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 px-2 text-[11px]"
                  onClick={() => setCompareIds([])}
                >
                  <X className="h-3 w-3" />
                  Limpiar selección
                </Button>
              </div>
            </div>
          ) : null}

          {loading && records.length === 0 ? (
            <div className="flex items-center gap-2 rounded-[9px] border border-line bg-white/[0.02] px-3 py-4 text-[11.5px] text-muted">
              <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              Leyendo experimentos guardados…
            </div>
          ) : scoped.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 rounded-[10px] border border-dashed border-line px-4 py-10 text-center">
              <BarChart3 className="h-6 w-6 text-dim" />
              <p className="text-[12.5px] font-medium text-fg/90">
                Todavía no hay experimentos guardados.
              </p>
              <p className="max-w-[52ch] text-[11px] leading-snug text-muted">
                Inicia una simulación o un barrido desde Configurar: cada ejecución quedará
                registrada aquí con sus métricas IS y su OOS congelado.
              </p>
              {onBackToSetup ? (
                <Button type="button" variant="primary" size="sm" onClick={onBackToSetup}>
                  Ir a configurar
                </Button>
              ) : null}
            </div>
          ) : ranked.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 rounded-[10px] border border-dashed border-line px-4 py-8 text-center">
              <p className="text-[12px] text-muted">
                Ningún experimento coincide con los filtros seleccionados.
              </p>
              <Button type="button" variant="default" size="sm" onClick={clearFilters}>
                Limpiar filtros
              </Button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1040px] border-separate border-spacing-0 text-left">
                <thead>
                  <tr className="text-[10px] uppercase tracking-[0.09em] text-dim">
                    <th className="sticky left-0 z-[1] bg-panel px-2 py-2 font-medium">#</th>
                    <th className="w-8 px-1.5 py-2 text-center font-medium" title="Seleccionar hasta 3 para comparar">
                      <Columns3 className="mx-auto h-3 w-3" aria-label="Comparar" />
                    </th>
                    <th className="px-2 py-2 font-medium">Estrategia</th>
                    <th className="px-2 py-2 font-medium">Dataset</th>
                    <th
                      className={cn(
                        "px-2 py-2 text-right font-medium",
                        metric === "returnPct" && "text-[#8BE9FD]",
                      )}
                    >
                      Retorno IS
                    </th>
                    {showExtraSortCol ? (
                      <th className="px-2 py-2 text-right font-medium text-[#8BE9FD]">
                        {metric === "sharpe" ? "Sharpe" : "Esperanza R"}
                      </th>
                    ) : null}
                    <th
                      className={cn(
                        "px-2 py-2 text-right font-medium",
                        metric === "maxDrawdownPct" && "text-[#8BE9FD]",
                      )}
                    >
                      DD máx.
                    </th>
                    <th
                      className={cn(
                        "px-2 py-2 text-right font-medium",
                        metric === "profitFactor" && "text-[#8BE9FD]",
                      )}
                    >
                      PF
                    </th>
                    <th
                      className={cn(
                        "px-2 py-2 text-right font-medium",
                        metric === "winRatePct" && "text-[#8BE9FD]",
                      )}
                    >
                      Acierto
                    </th>
                    <th
                      className={cn(
                        "px-2 py-2 text-right font-medium",
                        metric === "trades" && "text-[#8BE9FD]",
                      )}
                    >
                      Ops
                    </th>
                    <th className="px-2 py-2 font-medium">OOS</th>
                    <th className="px-2 py-2 text-right font-medium">Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {ranked.map((record) => {
                    const rank = rankIndex.get(record.id) ?? 0;
                    const revealed = isExperimentOosRevealed(record);
                    const isSelected = selectedId === record.id;
                    const isBusy = busyId === record.id;
                    const isCompared = compareIds.includes(record.id);
                    const compareFull = !isCompared && compareIds.length >= MAX_COMPARE;
                    return (
                      <tr
                        key={record.id}
                        className={cn(
                          "group border-t border-line/60 align-middle transition-colors duration-150",
                          isSelected ? "bg-[#22D3EE]/[0.06]" : "hover:bg-white/[0.025]",
                        )}
                      >
                        <td
                          className={cn(
                            "sticky left-0 z-[1] border-t border-line/60 bg-panel px-2 py-2 transition-colors duration-150",
                            isSelected
                              ? "bg-[linear-gradient(rgba(34,211,238,0.06),rgba(34,211,238,0.06))]"
                              : "group-hover:bg-[linear-gradient(rgba(255,255,255,0.025),rgba(255,255,255,0.025))]",
                          )}
                        >
                          <span
                            className={cn(
                              "num inline-flex h-6 min-w-6 items-center justify-center rounded-full border px-1 text-[10.5px] font-semibold",
                              rank === 1
                                ? "border-[#F59E0B]/45 bg-[#F59E0B]/10 text-[#FBBF24]"
                                : "border-line bg-white/[0.03] text-muted",
                            )}
                          >
                            {rank}
                          </span>
                        </td>
                        <td className="border-t border-line/60 px-1.5 py-2 text-center">
                          <button
                            type="button"
                            role="checkbox"
                            aria-checked={isCompared}
                            aria-label={`Comparar ${record.strategy.name}`}
                            disabled={anyBusy || compareFull}
                            onClick={() => toggleCompare(record.id)}
                            title={
                              compareFull
                                ? `Máximo ${MAX_COMPARE} experimentos para comparar`
                                : isCompared
                                  ? "Quitar de la comparativa"
                                  : "Añadir a la comparativa"
                            }
                            className={cn(
                              "mx-auto inline-flex h-4 w-4 items-center justify-center rounded-[4px] border transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/25 disabled:cursor-not-allowed disabled:opacity-35",
                              isCompared
                                ? "border-[#22D3EE]/60 bg-[#22D3EE]/20 text-[#8BE9FD]"
                                : "border-line-strong bg-white/[0.03] text-transparent hover:border-white/30",
                            )}
                          >
                            <Check className="h-3 w-3" />
                          </button>
                        </td>
                        <td className="max-w-[250px] border-t border-line/60 px-2 py-2">
                          <button
                            type="button"
                            disabled={anyBusy}
                            onClick={() => {
                              setSelectedId(isSelected ? null : record.id);
                              setConfirmDeleteId(null);
                            }}
                            className="flex max-w-full flex-col items-start gap-0.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 disabled:opacity-60"
                            title="Ver ficha y comparativa IS/OOS"
                          >
                            <span className="flex max-w-full flex-wrap items-center gap-1.5">
                              <span className="truncate text-[12px] font-semibold text-fg/95 hover:text-[#8BE9FD]">
                                {record.strategy.name}
                              </span>
                              {record.strategy.custom ? (
                                <Badge variant="neutral" className="text-[9.5px]">
                                  wrun-ts
                                </Badge>
                              ) : null}
                              {record.origin === "mcp" ? (
                                <Badge
                                  variant="neutral"
                                  className="border-[#22D3EE]/30 bg-[#22D3EE]/10 text-[9.5px] text-[#8BE9FD]"
                                >
                                  MCP
                                </Badge>
                              ) : null}
                            </span>
                            <span className="max-w-full truncate text-[10px] text-muted">
                              {formatExperimentParams(record)}
                            </span>
                            <span className="flex max-w-full flex-wrap items-center gap-1.5">
                              <FlagBadges flags={record.is.flags} />
                              {isLegacyForexRecord(record) ? (
                                <Badge
                                  variant="warn"
                                  className="border-[#F59E0B]/25 text-[9px] text-[#FBBF24]"
                                  title="El motor anterior a 0.3.0 contaba el P&L de USDJPY en yenes como dólares; el neto % y los importes USD no son válidos. Repite el experimento con el motor actual."
                                >
                                  Motor {record.engineVersion} · USD no válido
                                </Badge>
                              ) : null}
                            </span>
                          </button>
                        </td>
                        <td className="border-t border-line/60 px-2 py-2">
                          <div className="flex flex-col gap-0.5">
                            <span className="num text-[11.5px] text-fg/90">
                              {record.dataset.symbol} · {record.dataset.interval}
                            </span>
                            <span className="flex items-center gap-1 text-[10px] text-dim">
                              {record.dataset.id === DEMO_DATASET_ID ||
                              record.dataset.exchange === "demo" ? (
                                <Badge variant="warn" className="border-[#F59E0B]/25 text-[9px] text-[#FBBF24]">
                                  demo
                                </Badge>
                              ) : (
                                record.dataset.exchange
                              )}
                            </span>
                          </div>
                        </td>
                        <td className="border-t border-line/60 px-2 py-2 text-right">
                          <ReturnText value={record.is.metrics.returnPct} />
                        </td>
                        {showExtraSortCol ? (
                          <td className="num border-t border-line/60 px-2 py-2 text-right text-[11.5px] font-medium text-[#8BE9FD]">
                            {metric === "sharpe"
                              ? formatLabNumber(record.is.metrics.sharpe, 2)
                              : formatLabR(record.is.metrics.expectancyR)}
                          </td>
                        ) : null}
                        <td className="num border-t border-line/60 px-2 py-2 text-right text-[11.5px] text-fg/85">
                          {formatLabPercent(record.is.metrics.maxDrawdownPct)}
                        </td>
                        <td className="num border-t border-line/60 px-2 py-2 text-right text-[11.5px] text-fg/85">
                          {formatProfitFactor(record.is.metrics.profitFactor, record.is.flags)}
                        </td>
                        <td className="num border-t border-line/60 px-2 py-2 text-right text-[11.5px] text-fg/85">
                          {formatLabPercent(record.is.metrics.winRatePct, 1)}
                        </td>
                        <td className="num border-t border-line/60 px-2 py-2 text-right text-[11.5px] text-fg/85">
                          {formatLabInteger(record.is.metrics.trades)}
                        </td>
                        <td className="border-t border-line/60 px-2 py-2">
                          {revealed ? (
                            <span className="flex flex-col gap-0.5">
                              <span className="inline-flex items-center gap-1 text-[10px] text-[#FBBF24]">
                                <Unlock className="h-3 w-3" />
                                Revelado
                              </span>
                              <ReturnText value={record.oos.metrics?.returnPct} small />
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[10px] text-dim">
                              <Lock className="h-3 w-3" />
                              Sin revelar
                            </span>
                          )}
                        </td>
                        <td className="border-t border-line/60 px-2 py-2">
                          <div className="flex items-center justify-end gap-1">
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              disabled={anyBusy}
                              onClick={() => {
                                setSelectedId(isSelected ? null : record.id);
                                setConfirmDeleteId(null);
                              }}
                            >
                              Ficha
                            </Button>
                            <Button
                              type="button"
                              variant="default"
                              size="sm"
                              disabled={anyBusy}
                              onClick={() => onOpen(record)}
                              title="Abrir el reproductor de este experimento"
                            >
                              {isBusy ? (
                                <RefreshCw className="h-3 w-3 animate-spin" />
                              ) : (
                                <ArrowUpRight className="h-3 w-3" />
                              )}
                              {isBusy ? "Abriendo…" : "Abrir"}
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {compareRecords.length >= 2 ? (
            <div
              ref={compareRef}
              className="mt-3 rounded-[11px] border border-[#22D3EE]/35 bg-white/[0.025] p-3"
            >
              <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <Columns3 className="h-4 w-4 text-[#8BE9FD]" />
                  <h3 className="text-[13px] font-semibold text-fg">
                    Comparativa lado a lado ({compareRecords.length})
                  </h3>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setCompareIds([])}
                >
                  <X className="h-3.5 w-3.5" />
                  Cerrar comparativa
                </Button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] border-collapse text-left text-[11.5px]">
                  <thead>
                    <tr className="border-b border-line">
                      <th className="w-[160px] py-2 pr-3 text-[10px] uppercase tracking-[0.08em] text-dim">
                        Métrica
                      </th>
                      {compareRecords.map((record) => (
                        <th key={record.id} className="px-2.5 py-2 align-top">
                          <div className="flex items-start justify-between gap-1.5">
                            <div className="min-w-0">
                              <div className="truncate text-[12px] font-semibold text-fg">
                                {record.strategy.name}
                              </div>
                              <div className="truncate text-[10px] font-normal text-muted">
                                {formatExperimentParams(record)}
                              </div>
                              <div className="num text-[10px] font-normal text-dim">
                                {record.dataset.symbol} · {record.dataset.interval} ·{" "}
                                {shortExperimentId(record.id)}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => toggleCompare(record.id)}
                              title="Quitar de la comparativa"
                              aria-label={`Quitar ${record.strategy.name}`}
                              className="rounded p-0.5 text-dim hover:bg-white/[0.06] hover:text-fg"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line/60">
                    <tr>
                      <td className="py-1.5 pr-3 text-muted">Retorno neto (IS)</td>
                      {compareRecords.map((record) => (
                        <td key={record.id} className="px-2.5 py-1.5">
                          <ReturnText value={record.is.metrics.returnPct} />
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td className="py-1.5 pr-3 text-muted">Caída máxima (IS)</td>
                      {compareRecords.map((record) => (
                        <td key={record.id} className="num px-2.5 py-1.5 text-fg/85">
                          {formatLabPercent(record.is.metrics.maxDrawdownPct)}
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td className="py-1.5 pr-3 text-muted">Profit factor (IS)</td>
                      {compareRecords.map((record) => (
                        <td key={record.id} className="num px-2.5 py-1.5 text-fg/85">
                          {formatProfitFactor(record.is.metrics.profitFactor, record.is.flags)}
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td className="py-1.5 pr-3 text-muted">Sharpe (IS)</td>
                      {compareRecords.map((record) => (
                        <td key={record.id} className="num px-2.5 py-1.5 text-fg/85">
                          {formatLabNumber(record.is.metrics.sharpe, 2)}
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td className="py-1.5 pr-3 text-muted">Esperanza en R (IS)</td>
                      {compareRecords.map((record) => (
                        <td key={record.id} className="num px-2.5 py-1.5 text-fg/85">
                          {formatLabR(record.is.metrics.expectancyR)}
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td className="py-1.5 pr-3 text-muted">Acierto · Ops (IS)</td>
                      {compareRecords.map((record) => (
                        <td key={record.id} className="num px-2.5 py-1.5 text-fg/85">
                          {formatLabPercent(record.is.metrics.winRatePct, 1)} ·{" "}
                          {formatLabInteger(record.is.metrics.trades)}
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td className="py-1.5 pr-3 text-muted">Avisos (IS)</td>
                      {compareRecords.map((record) => (
                        <td key={record.id} className="px-2.5 py-1.5">
                          <FlagBadges flags={record.is.flags} />
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td className="py-1.5 pr-3 text-muted">Retorno neto (OOS)</td>
                      {compareRecords.map((record) => (
                        <td key={record.id} className="px-2.5 py-1.5">
                          {isExperimentOosRevealed(record) ? (
                            <ReturnText value={record.oos.metrics?.returnPct} small />
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[10.5px] text-dim">
                              <Lock className="h-3 w-3" />
                              Sin revelar
                            </span>
                          )}
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td className="py-1.5 pr-3 text-muted">DD · PF · Ops (OOS)</td>
                      {compareRecords.map((record) => (
                        <td key={record.id} className="num px-2.5 py-1.5 text-fg/85">
                          {isExperimentOosRevealed(record) ? (
                            <>
                              {formatLabPercent(record.oos.metrics?.maxDrawdownPct)} ·{" "}
                              {formatProfitFactor(record.oos.metrics?.profitFactor, record.oos.flags)} ·{" "}
                              {formatLabInteger(record.oos.metrics?.trades)}
                            </>
                          ) : (
                            <span className="text-dim">—</span>
                          )}
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td className="py-1.5 pr-3 text-muted">Avisos (OOS)</td>
                      {compareRecords.map((record) => (
                        <td key={record.id} className="px-2.5 py-1.5">
                          {isExperimentOosRevealed(record) ? (
                            <FlagBadges flags={record.oos.flags} />
                          ) : (
                            <span className="text-dim">—</span>
                          )}
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td className="py-2 pr-3 text-muted">Reproductor</td>
                      {compareRecords.map((record) => (
                        <td key={record.id} className="px-2.5 py-2">
                          <Button
                            type="button"
                            variant="default"
                            size="sm"
                            disabled={anyBusy}
                            onClick={() => onOpen(record)}
                          >
                            <ArrowUpRight className="h-3 w-3" />
                            Abrir
                          </Button>
                        </td>
                      ))}
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}

          {selected ? (
            <div
              ref={detailRef}
              className="mt-3 rounded-[11px] border border-line-strong/70 bg-white/[0.025] p-3"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <h3 className="text-[13px] font-semibold text-fg">{selected.strategy.name}</h3>
                    <Badge variant="neutral">{selected.templateId ? "Plantilla" : "wrun-ts"}</Badge>
                    {selected.sweep ? (
                      <Badge variant="neutral">Barrido · {selected.sweep.varied.join(", ")}</Badge>
                    ) : null}
                    {selected.origin === "mcp" ? (
                      <Badge
                        variant="neutral"
                        className="border-[#22D3EE]/30 bg-[#22D3EE]/10 text-[#8BE9FD]"
                      >
                        Ejecutado por MCP
                      </Badge>
                    ) : null}
                  </div>
                  <p className="num mt-1 text-[10.5px] text-dim">
                    {shortExperimentId(selected.id)} · {formatLabTime(selected.dataset.first)} →{" "}
                    {formatLabTime(selected.dataset.last)} · {formatLabInteger(selected.split)} velas IS /{" "}
                    {formatLabInteger(selected.dataset.bars - selected.split)} velas OOS
                  </p>
                  <p className="mt-1 text-[11px] text-muted">{formatExperimentParams(selected)}</p>
                  {isLegacyForexRecord(selected) ? (
                    <p
                      role="alert"
                      className="mt-2 flex items-start gap-1.5 rounded-[8px] border border-[#F59E0B]/25 bg-[#F59E0B]/10 px-2.5 py-2 text-[11px] leading-snug text-[#FBBF24]"
                    >
                      <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span>
                        Motor {selected.engineVersion}: el P&L de USDJPY se contaba en yenes como
                        dólares. PF y R son válidos, pero el retorno neto y los importes en USD no.
                        Repite el experimento con el motor {LAB_ENGINE_VERSION} para ver cifras
                        realistas.
                      </span>
                    </p>
                  ) : null}
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    disabled={anyBusy}
                    onClick={() => onOpen(selected)}
                  >
                    <ArrowUpRight className="h-3.5 w-3.5" />
                    {selected.oos.revealedAt ? "Abrir reproductor" : "Abrir y estudiar IS"}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 text-muted hover:text-fg"
                    title="Cerrar ficha"
                    aria-label="Cerrar ficha"
                    onClick={() => setSelectedId(null)}
                  >
                    <X className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-[10.5px] font-medium uppercase tracking-[0.08em] text-muted">
                  {selected.oos.revealedAt ? (
                    <Unlock className="h-3.5 w-3.5 text-[#FBBF24]" />
                  ) : (
                    <Lock className="h-3.5 w-3.5 text-muted" />
                  )}
                  Comparativa IS vs OOS
                </span>
                {selected.oos.revealedAt ? (
                  <span className="inline-flex items-center gap-1 text-[10.5px] text-[#FBBF24]">
                    <Clock3 className="h-3 w-3" />
                    OOS revelado · {new Date(selected.oos.revealedAt).toLocaleString("es-ES")}
                  </span>
                ) : (
                  <span className="text-[10.5px] text-muted">
                    OOS congelado: se revela una sola vez desde el reproductor.
                  </span>
                )}
              </div>

              <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                <MetricCell
                  label="Retorno neto"
                  isValue={formatLabSignedPercent(selected.is.metrics.returnPct)}
                  oosValue={formatLabSignedPercent(selected.oos.metrics?.returnPct)}
                  revealed={Boolean(selected.oos.revealedAt)}
                />
                <MetricCell
                  label="Caída máxima"
                  isValue={formatLabPercent(selected.is.metrics.maxDrawdownPct)}
                  oosValue={formatLabPercent(selected.oos.metrics?.maxDrawdownPct)}
                  revealed={Boolean(selected.oos.revealedAt)}
                />
                <MetricCell
                  label="Profit factor"
                  isValue={formatProfitFactor(selected.is.metrics.profitFactor, selected.is.flags)}
                  oosValue={formatProfitFactor(
                    selected.oos.metrics?.profitFactor,
                    selected.oos.flags,
                  )}
                  revealed={Boolean(selected.oos.revealedAt)}
                />
                <MetricCell
                  label="Operaciones"
                  isValue={formatLabInteger(selected.is.metrics.trades)}
                  oosValue={formatLabInteger(selected.oos.metrics?.trades)}
                  revealed={Boolean(selected.oos.revealedAt)}
                />
              </div>

              <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
                <div className="flex flex-wrap items-center gap-1.5 rounded-[8px] border border-line/70 bg-white/[0.015] px-2.5 py-1.5">
                  <span className="text-[10px] uppercase tracking-[0.08em] text-dim">
                    Avisos IS:
                  </span>
                  <FlagBadges flags={selected.is.flags} />
                </div>
                {selected.oos.revealedAt ? (
                  <div className="flex flex-wrap items-center gap-1.5 rounded-[8px] border border-line/70 bg-white/[0.015] px-2.5 py-1.5">
                    <span className="text-[10px] uppercase tracking-[0.08em] text-[#FBBF24]">
                      Avisos OOS:
                    </span>
                    <FlagBadges flags={selected.oos.flags} />
                  </div>
                ) : null}
              </div>

              {selected.oos.warnings.length > 0 && selected.oos.revealedAt ? (
                <p className="mt-2 text-[10.5px] leading-snug text-[#FBBF24]">
                  Notas OOS: {selected.oos.warnings.join(" · ")}
                </p>
              ) : null}

              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line/70 pt-2">
                <span className="num max-w-full truncate text-[10px] text-dim">
                  inputHash {selected.inputHash}
                </span>
                {confirmDeleteId === selected.id ? (
                  <span className="flex items-center gap-1.5">
                    <span className="text-[11px] text-muted">¿Borrar este experimento del historial?</span>
                    <Button
                      type="button"
                      variant="primary"
                      size="sm"
                      className="border-down/40 bg-down/15 text-down hover:bg-down/20"
                      disabled={anyBusy}
                      onClick={async () => {
                        const result = await onDelete(selected);
                        if (result !== false) {
                          setConfirmDeleteId(null);
                          setSelectedId(null);
                          setCompareIds((prev) => prev.filter((id) => id !== selected.id));
                        }
                      }}
                    >
                      Sí, borrar
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={anyBusy}
                      onClick={() => setConfirmDeleteId(null)}
                    >
                      Cancelar
                    </Button>
                  </span>
                ) : (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={anyBusy}
                    className="text-muted hover:text-down"
                    onClick={() => setConfirmDeleteId(selected.id)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Borrar
                  </Button>
                )}
              </div>
            </div>
          ) : null}
        </section>
      </div>
    </div>
  );
}
