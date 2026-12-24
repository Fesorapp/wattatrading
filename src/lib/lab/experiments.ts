/**
 * Modelo del registro de experimentos del Laboratorio.
 *
 * Un experimento queda identificado por el `inputHash` del tramo en muestra
 * (IS): misma estrategia, parámetros, ejecución, dataset y reparto producen
 * siempre el mismo id. El OOS se guarda aparte y solo puede revelarse una vez.
 */
import type { LabDatasetMeta } from "./history.ts";
import type { LabExecution, LabFlag, LabMetrics, LabRun } from "./engine/types.ts";

export type LabExperimentOrigin = "ui" | "sweep" | "mcp";

export interface LabExperimentPart {
  metrics: LabMetrics;
  flags: LabFlag[];
  warnings: string[];
}

export interface LabExperimentOos {
  revealedAt: string | null;
  inputHash: string | null;
  metrics: LabMetrics | null;
  flags: LabFlag[];
  warnings: string[];
}

export interface LabExperimentSweep {
  groupId: string;
  varied: string[];
}

export interface LabExperimentRecord {
  schemaVersion: 1;
  /** `inputHash` del run IS: identifica el experimento de forma determinista. */
  id: string;
  createdAt: string;
  updatedAt: string;
  origin: LabExperimentOrigin;
  templateId: string | null;
  strategy: {
    id: string;
    name: string;
    version: string;
    source: string;
    custom: boolean;
  };
  params: Record<string, number | boolean>;
  dataset: LabDatasetMeta;
  /** Número de velas IS; el OOS empieza en esta vela. */
  split: number;
  execution: LabExecution;
  inputHash: string;
  engineVersion: string;
  is: LabExperimentPart;
  oos: LabExperimentOos;
  sweep: LabExperimentSweep | null;
}

export interface CreateExperimentRecordArgs {
  run: LabRun;
  strategy: {
    id: string;
    name: string;
    version: string;
    source: string;
    custom: boolean;
  };
  templateId: string | null;
  params: Record<string, number | boolean>;
  dataset: LabDatasetMeta;
  split: number;
  execution: LabExecution;
  origin: LabExperimentOrigin;
  sweep: LabExperimentSweep | null;
  previous: LabExperimentRecord | null;
  now?: string;
}

export function createExperimentRecord(args: CreateExperimentRecordArgs): LabExperimentRecord {
  const { run, previous } = args;
  const now = args.now ?? new Date().toISOString();
  const id = run.inputHash;
  const oos: LabExperimentOos = previous?.oos ?? {
    revealedAt: null,
    inputHash: null,
    metrics: null,
    flags: [],
    warnings: [],
  };
  return {
    schemaVersion: 1,
    id,
    createdAt: previous?.createdAt ?? now,
    updatedAt: now,
    origin: args.origin,
    templateId: args.templateId,
    strategy: args.strategy,
    params: { ...args.params },
    dataset: args.dataset,
    split: args.split,
    execution: args.execution,
    inputHash: run.inputHash,
    engineVersion: run.engineVersion,
    is: {
      metrics: run.metrics,
      flags: run.flags,
      warnings: run.warnings,
    },
    oos,
    sweep: args.sweep ?? previous?.sweep ?? null,
  };
}

export function applyOosReveal(
  record: LabExperimentRecord,
  run: LabRun,
  now: string = new Date().toISOString(),
): LabExperimentRecord {
  return {
    ...record,
    updatedAt: now,
    oos: {
      revealedAt: now,
      inputHash: run.inputHash,
      metrics: run.metrics,
      flags: run.flags,
      warnings: run.warnings,
    },
  };
}

export function shortExperimentId(id: string): string {
  return id.slice(0, 12);
}

export function isExperimentOosRevealed(record: LabExperimentRecord): boolean {
  return Boolean(record.oos.revealedAt);
}

/** Descripción legible de los parámetros para tablas y consolas. */
export function formatExperimentParams(record: LabExperimentRecord): string {
  const entries = Object.entries(record.params);
  if (entries.length === 0) return "Sin parámetros";
  return entries.map(([name, value]) => `${name} ${value}`).join(" · ");
}

export type LabRankMetric =
  | "returnPct"
  | "maxDrawdownPct"
  | "profitFactor"
  | "sharpe"
  | "winRatePct"
  | "expectancyR"
  | "trades";

export interface LabRankMetricOption {
  value: LabRankMetric;
  label: string;
  higherIsBetter: boolean;
}

export const LAB_RANK_METRICS: LabRankMetricOption[] = [
  { value: "returnPct", label: "Retorno neto", higherIsBetter: true },
  { value: "maxDrawdownPct", label: "Caída máxima", higherIsBetter: false },
  { value: "profitFactor", label: "Profit factor", higherIsBetter: true },
  { value: "sharpe", label: "Sharpe", higherIsBetter: true },
  { value: "winRatePct", label: "Aciertos", higherIsBetter: true },
  { value: "expectancyR", label: "Esperanza en R", higherIsBetter: true },
  { value: "trades", label: "Operaciones", higherIsBetter: true },
];

export function rankMetricOption(metric: LabRankMetric): LabRankMetricOption {
  return LAB_RANK_METRICS.find((item) => item.value === metric) ?? LAB_RANK_METRICS[0];
}

function metricValue(record: LabExperimentRecord, metric: LabRankMetric): number | null {
  const value = record.is.metrics[metric];
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return value;
}

export function compareLabExperiments(
  a: LabExperimentRecord,
  b: LabExperimentRecord,
  metric: LabRankMetric,
): number {
  const option = rankMetricOption(metric);
  const av = metricValue(a, metric);
  const bv = metricValue(b, metric);
  if (av === null && bv === null) return 0;
  if (av === null) return 1;
  if (bv === null) return -1;
  if (av !== bv) {
    const diff = option.higherIsBetter ? bv - av : av - bv;
    return diff < 0 ? -1 : 1;
  }
  const byDate = b.createdAt.localeCompare(a.createdAt);
  if (byDate !== 0) return byDate;
  return a.id.localeCompare(b.id);
}

export function rankLabExperiments(
  records: LabExperimentRecord[],
  options: {
    datasetId?: string | null;
    templateId?: string | null;
    metric?: LabRankMetric;
  } = {},
): LabExperimentRecord[] {
  const { datasetId, templateId, metric = "returnPct" } = options;
  return records
    .filter((record) => {
      if (datasetId && record.dataset.id !== datasetId) return false;
      if (templateId && record.templateId !== templateId) return false;
      return true;
    })
    .slice()
    .sort((a, b) => compareLabExperiments(a, b, metric));
}

/** Resumen compacto para tools MCP y listados. */
export function summarizeExperiment(record: LabExperimentRecord, includeSource = false) {
  return {
    id: record.id,
    shortId: shortExperimentId(record.id),
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    origin: record.origin,
    templateId: record.templateId,
    strategy: {
      id: record.strategy.id,
      name: record.strategy.name,
      version: record.strategy.version,
      custom: record.strategy.custom,
      ...(includeSource ? { source: record.strategy.source } : {}),
    },
    params: record.params,
    dataset: {
      id: record.dataset.id,
      exchange: record.dataset.exchange,
      symbol: record.dataset.symbol,
      interval: record.dataset.interval,
      bars: record.dataset.bars,
      sha256: record.dataset.sha256,
    },
    split: record.split,
    engineVersion: record.engineVersion,
    inputHash: record.inputHash,
    is: record.is,
    oos: record.oos.revealedAt
      ? {
          revealed: true,
          revealedAt: record.oos.revealedAt,
          inputHash: record.oos.inputHash,
          metrics: record.oos.metrics,
          flags: record.oos.flags,
          warnings: record.oos.warnings,
        }
      : { revealed: false },
    sweep: record.sweep,
  };
}
