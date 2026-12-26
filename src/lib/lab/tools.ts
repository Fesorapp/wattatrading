/**
 * Herramientas MCP del Laboratorio como funciones puras.
 *
 * Las comparten el manejador del puente de la app (`bridge.ts`) y el runner
 * headless (`scripts/lab-mcp.mjs`): mismos nombres, mismos esquemas, mismas
 * validaciones y mismos textos de error en orden local y en VPS.
 */
import { LAB_ENGINE_VERSION, LAB_LIMITS } from "./engine/core.ts";
import { LAB_TEMPLATES, getLabTemplate } from "./templates.ts";
import {
  LAB_RANK_METRICS,
  rankLabExperiments,
  summarizeExperiment,
  type LabExperimentRecord,
  type LabRankMetric,
} from "./experiments.ts";
import type { LabDatasetMeta } from "./history.ts";
import { OosAlreadyRevealedError, type LabService } from "./serviceCore.ts";

export interface LabToolContext {
  service: Pick<LabService, "runExperiment" | "revealExperimentOos">;
  listDatasets: () => Promise<LabDatasetMeta[]>;
  listExperiments: () => Promise<LabExperimentRecord[]>;
  getExperiment: (id: string) => Promise<LabExperimentRecord | null>;
}

export interface LabToolHandlers {
  templates(params?: Record<string, unknown>): Promise<unknown>;
  run(params: Record<string, unknown>): Promise<unknown>;
  results(params: Record<string, unknown>): Promise<unknown>;
  revealOos(params: Record<string, unknown>): Promise<unknown>;
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function asNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function asBoolean(value: unknown): boolean | null {
  return typeof value === "boolean" ? value : null;
}

function summarizeDataset(meta: LabDatasetMeta) {
  return {
    id: meta.id,
    exchange: meta.exchange,
    symbol: meta.symbol,
    interval: meta.interval,
    kind: meta.kind,
    bars: meta.bars,
    first: meta.first,
    last: meta.last,
    sha256: meta.sha256,
    demo: meta.exchange === "demo",
  };
}

function parseLabParams(value: unknown): Record<string, number | boolean> | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "object" || Array.isArray(value)) {
    throw new Error("'params' debe ser un objeto { nombre: valor }.");
  }
  const out: Record<string, number | boolean> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (typeof item === "number" && Number.isFinite(item)) {
      out[key] = item;
      continue;
    }
    if (typeof item === "boolean") {
      out[key] = item;
      continue;
    }
    throw new Error(`El parámetro '${key}' debe ser un número o un booleano.`);
  }
  return out;
}

export function createLabToolHandlers(ctx: LabToolContext): LabToolHandlers {
  async function templates(): Promise<unknown> {
    let datasets: LabDatasetMeta[] = [];
    let datasetsError: string | null = null;
    try {
      datasets = await ctx.listDatasets();
    } catch (error) {
      datasetsError = error instanceof Error ? error.message : String(error);
    }
    return {
      engineVersion: LAB_ENGINE_VERSION,
      templates: LAB_TEMPLATES.map((template) => ({
        id: template.id,
        name: template.name,
        version: template.version,
        family: template.family,
        hypothesisId: template.hypothesisId,
        description: template.description,
        safetyStop: template.execution.safetyStop,
        maxDrawdownPercent: template.execution.maxDrawdownPercent,
        allowedSide: template.execution.allowedSide,
        riskPct: template.execution.riskPct,
        ...(template.execution.marginSizing ? { marginSizing: template.execution.marginSizing } : {}),
        initialCapitalDefault: LAB_LIMITS.defaultCapital,
        ...(template.execution.forex !== undefined
          ? {
              leverage: template.execution.leverage ?? LAB_LIMITS.defaultLeverage,
              forex: template.execution.forex,
            }
          : {}),
        costs: {
          commissionBps: template.execution.commissionBps,
          halfSpreadBps: template.execution.halfSpreadBps,
          slippageBps: template.execution.slippageBps,
          ...(template.execution.pipSize !== undefined
            ? {
                pipSize: template.execution.pipSize,
                halfSpreadPips: template.execution.halfSpreadPips ?? 0,
                slippagePips: template.execution.slippagePips ?? 0,
              }
            : {}),
        },
        ...(template.requiresDataset ? { requiresDataset: template.requiresDataset } : {}),
        params: template.params,
        rules: template.rules,
      })),
      datasets: datasets.map(summarizeDataset),
      datasetsError,
      customStrategy: {
        supported: true,
        execution: {
          initialCapital: LAB_LIMITS.defaultCapital,
          safetyStop: { mode: "pct", value: 4 },
          maxDrawdownPercent: 20,
        },
        note: "Si usas 'source', el código wrun-ts debe declarar onBar(); puedes pasar 'execution' completa (tamaño por riesgo o por margen × apalancamiento) o dejar la ejecución fija por defecto (capital 100 $, riesgo 1 %, stop 4 %, caída máxima 20 %).",
      },
      harness: {
        split: "70/30 cronológico",
        fills: "next_open",
        executionEditable: [
          "initialCapital",
          "leverage",
          "riskPct",
          "safetyStop",
          "allowedSide",
          "commissionBps",
          "halfSpreadBps",
          "slippageBps",
          "halfSpreadPips",
          "slippagePips",
        ],
        initialCapital: { default: LAB_LIMITS.defaultCapital, min: LAB_LIMITS.minCapital, max: LAB_LIMITS.maxCapital },
        leverage: { forexOnly: true, default: LAB_LIMITS.defaultLeverage, max: LAB_LIMITS.maxLeverage },
        costsNonZero: true,
        oos: "Congelado hasta wata_lab_reveal_oos; un único revelado por experimento.",
      },
    };
  }

  async function run(params: Record<string, unknown>): Promise<unknown> {
    const templateId = asString(params.templateId);
    const source =
      typeof params.source === "string" && params.source.trim() ? params.source : null;
    if (!templateId && !source) {
      throw new Error("Indica una plantilla con 'templateId' o el código wrun-ts en 'source'.");
    }
    if (templateId && source) {
      throw new Error("Indica 'templateId' o 'source', no ambos.");
    }
    if (templateId && !getLabTemplate(templateId)) {
      throw new Error(
        `No existe la plantilla "${templateId}". Consulta las disponibles con wata_lab_templates.`,
      );
    }
    const result = await ctx.service.runExperiment({
      templateId,
      source,
      name: asString(params.name),
      strategyId: asString(params.strategyId),
      strategyVersion: asString(params.strategyVersion),
      params: parseLabParams(params.params),
      execution: params.execution,
      datasetId: asString(params.datasetId),
      origin: "mcp",
    });
    const rawTradeLimit = asNumber(params.tradeLimit);
    const tradeLimit =
      rawTradeLimit === null ? 10 : Math.max(1, Math.min(50, Math.floor(rawTradeLimit)));
    const next = result.record.oos.revealedAt
      ? `El OOS de este experimento ya se reveló el ${result.record.oos.revealedAt}; consulta su resultado en experiment.oos o con wata_lab_results.`
      : "El OOS sigue congelado. Cuando termines de estudiar IS, llama a wata_lab_reveal_oos con experimentId; solo se puede revelar una vez.";
    return {
      experiment: summarizeExperiment(result.record, false),
      existed: result.existed,
      split: result.split,
      trades: result.run.trades.slice(-tradeLimit),
      tradesTotal: result.run.trades.length,
      next,
    };
  }

  async function results(params: Record<string, unknown>): Promise<unknown> {
    const datasetId = asString(params.datasetId);
    const templateId = asString(params.templateId);
    const metricRaw = asString(params.metric);
    let metric: LabRankMetric = "returnPct";
    if (metricRaw) {
      if (!LAB_RANK_METRICS.some((item) => item.value === metricRaw)) {
        throw new Error(
          `Métrica no válida: "${metricRaw}". Usa ${LAB_RANK_METRICS.map((item) => item.value).join(", ")}.`,
        );
      }
      metric = metricRaw as LabRankMetric;
    }
    const rawLimit = asNumber(params.limit);
    const limit = rawLimit === null ? 20 : Math.max(1, Math.min(100, Math.floor(rawLimit)));
    const includeSource = asBoolean(params.includeSource) ?? false;
    const records = await ctx.listExperiments();
    const ranked = rankLabExperiments(records, { datasetId, templateId, metric });
    const listed = ranked.slice(0, limit);
    const rankOption = LAB_RANK_METRICS.find((item) => item.value === metric);
    return {
      metric,
      metricLabel: rankOption?.label ?? metric,
      higherIsBetter: rankOption?.higherIsBetter ?? true,
      total: records.length,
      filtered: ranked.length,
      experiments: listed.map((record) => summarizeExperiment(record, includeSource)),
      note: "El ranking usa métricas IS. Las métricas OOS solo aparecen en experimentos con oos.revealed=true.",
    };
  }

  const MIN_EXPERIMENT_PREFIX_LENGTH = 8;

  async function findExperimentById(idOrPrefix: string): Promise<LabExperimentRecord> {
    const direct = await ctx.getExperiment(idOrPrefix);
    if (direct) return direct;
    if (idOrPrefix.length < MIN_EXPERIMENT_PREFIX_LENGTH) {
      throw new Error(
        `El prefijo "${idOrPrefix}" es demasiado corto; usa el id completo o al menos ${MIN_EXPERIMENT_PREFIX_LENGTH} caracteres antes de revelar el OOS.`,
      );
    }
    const records = await ctx.listExperiments();
    const matches = records.filter((record) => record.id.startsWith(idOrPrefix));
    if (matches.length === 1) return matches[0];
    if (matches.length > 1) {
      throw new Error(`El id "${idOrPrefix}" coincide con varios experimentos; usa el id completo.`);
    }
    throw new Error(
      `No existe ningún experimento con id "${idOrPrefix}". Consúltalos con wata_lab_results.`,
    );
  }

  async function revealOos(params: Record<string, unknown>): Promise<unknown> {
    const experimentId = asString(params.experimentId);
    if (!experimentId) {
      throw new Error("Falta el argumento obligatorio 'experimentId'.");
    }
    const record = await findExperimentById(experimentId);
    try {
      const { record: updated } = await ctx.service.revealExperimentOos(record);
      return {
        revealed: true,
        revealedAt: updated.oos.revealedAt,
        experiment: summarizeExperiment(updated, false),
      };
    } catch (error) {
      if (error instanceof OosAlreadyRevealedError) {
        throw new Error(
          `El fuera de muestra ya se reveló el ${error.record.oos.revealedAt}. No se puede volver a revelar; consulta su resultado con wata_lab_results.`,
        );
      }
      throw error;
    }
  }

  return { templates, run, results, revealOos };
}
