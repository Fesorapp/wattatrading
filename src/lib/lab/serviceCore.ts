/**
 * Núcleo portable del servicio de experimentos del Laboratorio.
 *
 * Sin worker, sin Tauri, sin DOM ni Node: recibe un `LabServiceRuntime` con
 * las cinco operaciones de entorno (ejecutar entrada, leer/guardar/listar
 * registros, listar datasets y leer velas). La app lo conecta al worker y al
 * almacenamiento local; el runner headless (VPS) lo conecta al motor directo
 * y a una carpeta. Así ambos caminos miden exactamente igual y aplican el
 * mismo bloqueo de OOS.
 */
import type { LabExecution, LabRun, LabRunInput } from "./engine/types.ts";
import { DEMO_DATASET_ID } from "./demoBars.ts";
import {
  applyOosReveal,
  createExperimentRecord,
  type LabExperimentOrigin,
  type LabExperimentRecord,
  type LabExperimentSweep,
} from "./experiments.ts";
import {
  buildIsInput,
  buildOosInput,
  normalizarParametrosCustom,
  resolveExecutionOverrides,
  strategyFromCustom,
  strategyFromTemplate,
  strategySpecFromRecord,
  templateDatasetError,
  templateForRecord,
  validateTemplateParams,
  type LabStrategySpec,
} from "./harness.ts";
import type { LabBars, LabDatasetMeta } from "./history.ts";
import { datasetValidationError, labSplit } from "./replay.ts";
import { buildSweepPlan } from "./sweep.ts";
import {
  getLabTemplate,
  validateTemplateParamCoherence,
  type LabTemplate,
} from "./templates.ts";

export class OosAlreadyRevealedError extends Error {
  record: LabExperimentRecord;

  constructor(record: LabExperimentRecord) {
    super(
      `El fuera de muestra ya se reveló el ${record.oos.revealedAt}. No se puede volver a revelar en este experimento.`,
    );
    this.name = "OosAlreadyRevealedError";
    this.record = record;
  }
}

export interface LabServiceRuntime {
  runInput(input: LabRunInput, onProgress?: (pct: number) => void): Promise<LabRun>;
  getRecord(id: string): Promise<LabExperimentRecord | null>;
  saveRecord(record: LabExperimentRecord): Promise<void>;
  listDatasets(): Promise<LabDatasetMeta[]>;
  readBars(meta: LabDatasetMeta): Promise<LabBars>;
}

export interface ExperimentResult {
  record: LabExperimentRecord;
  run: LabRun;
  bars: LabBars;
  meta: LabDatasetMeta;
  split: number;
  strategy: LabStrategySpec;
  template: LabTemplate;
  existed: boolean;
}

export interface ReplayExperimentResult extends ExperimentResult {
  oosRun: LabRun | null;
}

export interface RunExperimentRequest {
  templateId?: string | null;
  source?: string | null;
  name?: string | null;
  strategyId?: string | null;
  strategyVersion?: string | null;
  params?: Record<string, unknown> | null;
  /** Ajustes de ejecución sobre la plantilla o, con `source`, la ejecución completa de la estrategia. */
  execution?: unknown;
  datasetId?: string | null;
  /** Dataset ya elegido en la UI; evita volver a resolverlo por id. */
  meta?: LabDatasetMeta | null;
  origin?: LabExperimentOrigin;
  sweep?: LabExperimentSweep | null;
  onProgress?: (pct: number) => void;
  now?: string;
}

export interface SweepProgress {
  comboIndex: number;
  total: number;
  label: string;
  pct: number;
}

export interface SweepResult {
  groupId: string;
  meta: LabDatasetMeta;
  records: LabExperimentRecord[];
  failures: Array<{ label: string; error: string }>;
}

export interface LabService {
  runExperiment(request: RunExperimentRequest): Promise<ExperimentResult>;
  revealExperimentOos(
    record: LabExperimentRecord,
    onProgress?: (pct: number) => void,
  ): Promise<{ run: LabRun; record: LabExperimentRecord }>;
  loadExperimentForReplay(
    record: LabExperimentRecord,
    onProgress?: (pct: number) => void,
  ): Promise<ReplayExperimentResult>;
  runExperimentSweep(args: {
    templateId: string;
    baseParams: Record<string, unknown>;
    axesText: Record<string, string>;
    /** Mismos ajustes de ejecución para todos los combos del barrido. */
    execution?: unknown;
    meta?: LabDatasetMeta | null;
    datasetId?: string | null;
    onProgress?: (info: SweepProgress) => void;
    now?: string;
  }): Promise<SweepResult>;
}

const MAX_CUSTOM_SOURCE_CHARS = 16_000;

interface ResolvedStrategy {
  strategy: LabStrategySpec;
  templateId: string | null;
  template: LabTemplate | null;
}

function resolveStrategy(request: RunExperimentRequest): ResolvedStrategy {
  const templateId = request.templateId?.trim();
  const source = request.source?.trim();
  if (templateId && source) {
    throw new Error("Indica una plantilla (templateId) o código wrun-ts (source), no ambos.");
  }
  if (templateId) {
    const template = getLabTemplate(templateId);
    if (!template) {
      throw new Error(
        `No existe la plantilla «${templateId}». Usa wata_lab_templates para ver las disponibles.`,
      );
    }
    const params = validateTemplateParams(template, request.params);
    const coherenceError = validateTemplateParamCoherence(template, params);
    if (coherenceError) throw new Error(coherenceError);
    const overrides = resolveExecutionOverrides(template, request.execution);
    return {
      strategy: strategyFromTemplate(template, params, overrides),
      templateId: template.id,
      template,
    };
  }
  if (!source) {
    throw new Error("Indica una plantilla con 'templateId' o el código wrun-ts en 'source'.");
  }
  if (
    request.execution !== undefined &&
    request.execution !== null &&
    (typeof request.execution !== "object" || Array.isArray(request.execution))
  ) {
    throw new Error("La ejecución debe ser un objeto completo con el tamaño, el stop y los costes.");
  }
  if (source.length > MAX_CUSTOM_SOURCE_CHARS) {
    throw new Error(
      `El código wrun-ts supera el máximo de ${MAX_CUSTOM_SOURCE_CHARS} caracteres.`,
    );
  }
  if (!source.includes("onBar")) {
    throw new Error("El código wrun-ts debe declarar function onBar(): void.");
  }
  const params = normalizarParametrosCustom(request.params);
  const strategy = strategyFromCustom({
    source,
    name: request.name,
    id: request.strategyId,
    version: request.strategyVersion,
    params,
    execution: (request.execution as LabExecution | null | undefined) ?? null,
  });
  return { strategy, templateId: null, template: null };
}

function assertDatasetKindCompatible(execution: LabExecution, meta: LabDatasetMeta): void {
  const executionIsForex = execution.forex !== undefined;
  const datasetIsForex = meta.kind === "forex";
  if (executionIsForex && !datasetIsForex) {
    throw new Error(
      `La ejecución es de tipo forex y necesita un dataset forex; «${meta.id}» es ${meta.kind}.`,
    );
  }
  if (!executionIsForex && datasetIsForex) {
    throw new Error(
      `La ejecución es spot y no es compatible con el dataset forex «${meta.id}»; elige un dataset spot.`,
    );
  }
}

function assertDatasetUnchanged(
  bars: LabBars,
  expected: LabDatasetMeta,
  expectedSplit: number,
): number {
  const validation = datasetValidationError(bars.t.length);
  if (validation) throw new Error(validation);
  if (bars.meta.sha256 !== expected.sha256 || bars.t.length !== expected.bars) {
    throw new Error(
      "El dataset cambió desde que se guardó el experimento (hash o número de velas distinto); vuelve a ejecutarlo.",
    );
  }
  const split = labSplit(bars.t.length).split;
  if (split !== expectedSplit) {
    throw new Error("El dataset cambió desde que se guardó el experimento; vuelve a ejecutarlo.");
  }
  return split;
}

let sweepGroupSequence = 0;

export function createLabService(runtime: LabServiceRuntime): LabService {
  const { runInput, getRecord, saveRecord, listDatasets, readBars } = runtime;
  const revealingIds = new Set<string>();

  async function resolveDataset(
    meta: LabDatasetMeta | null | undefined,
    datasetId: string | null | undefined,
  ): Promise<LabDatasetMeta> {
    if (meta) return meta;
    const id = datasetId?.trim() || DEMO_DATASET_ID;
    const datasets = await listDatasets();
    const found = datasets.find((item) => item.id === id);
    if (!found) {
      throw new Error(
        `No existe el dataset «${id}». Consulta los disponibles con wata_lab_templates.`,
      );
    }
    return found;
  }

  async function executeIs(args: {
    strategy: LabStrategySpec;
    templateId: string | null;
    template: LabTemplate | null;
    meta: LabDatasetMeta;
    bars: LabBars;
    split: number;
    origin: LabExperimentOrigin;
    sweep: LabExperimentSweep | null;
    onProgress?: (pct: number) => void;
    now?: string;
  }): Promise<ExperimentResult> {
    const input = buildIsInput(args.strategy, args.bars, args.split);
    const run = await runInput(input, args.onProgress);
    const previous = await getRecord(run.inputHash);
    const record = createExperimentRecord({
      run,
      strategy: {
        id: args.strategy.id,
        name: args.strategy.name,
        version: args.strategy.version,
        source: args.strategy.source,
        custom: args.strategy.custom,
      },
      templateId: args.templateId,
      params: args.strategy.params,
      dataset: args.meta,
      split: args.split,
      execution: args.strategy.execution,
      origin: args.origin,
      sweep: args.sweep,
      previous,
      now: args.now,
    });
    await saveRecord(record);
    return {
      record,
      run,
      bars: args.bars,
      meta: args.meta,
      split: args.split,
      strategy: args.strategy,
      template: templateForRecord(record),
      existed: previous !== null,
    };
  }

  const runExperiment: LabService["runExperiment"] = async (request) => {
    const { strategy, templateId, template } = resolveStrategy(request);
    const meta = await resolveDataset(request.meta, request.datasetId);
    if (template) {
      const datasetError = templateDatasetError(template, meta);
      if (datasetError) throw new Error(datasetError);
    }
    assertDatasetKindCompatible(strategy.execution, meta);
    const bars = await readBars(meta);
    const validation = datasetValidationError(bars.t.length);
    if (validation) throw new Error(validation);
    const { split } = labSplit(bars.t.length);
    return executeIs({
      strategy,
      templateId,
      template,
      meta,
      bars,
      split,
      origin: request.origin ?? "ui",
      sweep: request.sweep ?? null,
      onProgress: request.onProgress,
      now: request.now,
    });
  };

  const revealExperimentOos: LabService["revealExperimentOos"] = async (
    record,
    onProgress,
  ) => {
    if (revealingIds.has(record.id)) {
      throw new Error("El fuera de muestra de este experimento ya se está revelando.");
    }
    revealingIds.add(record.id);
    try {
      const latest = await getRecord(record.id);
      if (!latest) {
        throw new Error(
          `El experimento «${record.id}» ya no existe en el registro; no se puede revelar su fuera de muestra.`,
        );
      }
      if (latest.oos.revealedAt) throw new OosAlreadyRevealedError(latest);
      const bars = await readBars(latest.dataset);
      const split = assertDatasetUnchanged(bars, latest.dataset, latest.split);
      const strategy = strategySpecFromRecord(latest);
      const input = buildOosInput(strategy, bars, split);
      const run = await runInput(input, onProgress);
      const updated = applyOosReveal(latest, run);
      await saveRecord(updated);
      return { run, record: updated };
    } finally {
      revealingIds.delete(record.id);
    }
  };

  const loadExperimentForReplay: LabService["loadExperimentForReplay"] = async (
    record,
    onProgress,
  ) => {
    const meta = record.dataset;
    const bars = await readBars(meta);
    const split = assertDatasetUnchanged(bars, meta, record.split);
    const strategy = strategySpecFromRecord(record);
    const hasOos = Boolean(record.oos.revealedAt);
    const isProgress = onProgress
      ? (pct: number) => {
          const clean = Math.max(0, Math.min(100, pct));
          onProgress(hasOos ? Math.round(clean * 0.5) : clean);
        }
      : undefined;
    const input = buildIsInput(strategy, bars, split);
    const run = await runInput(input, isProgress);
    if (run.inputHash !== record.inputHash) {
      throw new Error(
        "El dataset o el motor cambiaron desde que se guardó este experimento. Vuelve a ejecutarlo para actualizar el registro.",
      );
    }
    let oosRun: LabRun | null = null;
    if (hasOos) {
      const oosProgress = onProgress
        ? (pct: number) => {
            const clean = Math.max(0, Math.min(100, pct));
            onProgress(50 + Math.round(clean * 0.5));
          }
        : undefined;
      const oosInput = buildOosInput(strategy, bars, split);
      const recomputed = await runInput(oosInput, oosProgress);
      if (!record.oos.inputHash || recomputed.inputHash !== record.oos.inputHash) {
        throw new Error(
          "El fuera de muestra guardado no coincide con el dataset o el motor actuales; el registro no es reproducible.",
        );
      }
      oosRun = recomputed;
    }
    return {
      record,
      run,
      bars,
      meta,
      split,
      strategy,
      template: templateForRecord(record),
      oosRun,
      existed: true,
    };
  };

  const runExperimentSweep: LabService["runExperimentSweep"] = async (args) => {
    const template = getLabTemplate(args.templateId);
    if (!template) {
      throw new Error(`No existe la plantilla «${args.templateId}».`);
    }
    const baseParams = validateTemplateParams(template, args.baseParams);
    const overrides = resolveExecutionOverrides(template, args.execution);
    const plan = buildSweepPlan(template, baseParams, args.axesText);
    if (Object.keys(plan.errors).length > 0) {
      throw new Error(
        plan.errors._general ?? Object.values(plan.errors)[0] ?? "Barrido no válido.",
      );
    }
    if (plan.combinations.length === 0) {
      throw new Error("Activa al menos un parámetro para ejecutar el barrido.");
    }
    const meta = await resolveDataset(args.meta, args.datasetId);
    const datasetError = templateDatasetError(template, meta);
    if (datasetError) throw new Error(datasetError);
    assertDatasetKindCompatible(
      strategyFromTemplate(template, plan.combinations[0].params, overrides).execution,
      meta,
    );
    const bars = await readBars(meta);
    const validation = datasetValidationError(bars.t.length);
    if (validation) throw new Error(validation);
    const { split } = labSplit(bars.t.length);
    sweepGroupSequence += 1;
    const groupId = `sweep-${template.id}-${Date.now().toString(36)}-${sweepGroupSequence.toString(36)}`;
    const records: LabExperimentRecord[] = [];
    const failures: Array<{ label: string; error: string }> = [];
    const total = plan.combinations.length;
    for (let index = 0; index < total; index += 1) {
      const combo = plan.combinations[index];
      args.onProgress?.({
        comboIndex: index,
        total,
        label: combo.label,
        pct: Math.round((index / total) * 100),
      });
      try {
        const strategy = strategyFromTemplate(template, combo.params, overrides);
        const result = await executeIs({
          strategy,
          templateId: template.id,
          template,
          meta,
          bars,
          split,
          origin: "sweep",
          sweep: { groupId, varied: Object.keys(combo.varied) },
          onProgress: (pct) => {
            const clean = Math.max(0, Math.min(100, pct));
            args.onProgress?.({
              comboIndex: index,
              total,
              label: combo.label,
              pct: Math.round(((index + clean / 100) / total) * 100),
            });
          },
          now: args.now,
        });
        records.push(result.record);
      } catch (error) {
        failures.push({
          label: combo.label,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
    args.onProgress?.({ comboIndex: total, total, label: "Completado", pct: 100 });
    return { groupId, meta, records, failures };
  };

  return {
    runExperiment,
    revealExperimentOos,
    loadExperimentForReplay,
    runExperimentSweep,
  };
}
