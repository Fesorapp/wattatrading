/**
 * Piezas compartidas del harness del Laboratorio (UI, barrido y MCP):
 * ejecución fija, prefijo IS, construcción de `LabRunInput` y plantilla
 * reconstruida para reproducir experimentos guardados.
 */
import { LAB_COSTS, LAB_LIMITS } from "./engine/core.ts";
import type {
  LabBars as EngineLabBars,
  LabExecution,
  LabRunInput,
} from "./engine/types.ts";
import type { LabBars, LabDatasetMeta } from "./history.ts";
import type { LabExperimentRecord } from "./experiments.ts";
import { getLabTemplate, type LabTemplate } from "./templates.ts";

export const LAB_CUSTOM_SAFETY_STOP = { mode: "pct" as const, value: 4.0 };
export const LAB_CUSTOM_MAX_DRAWDOWN_PERCENT = 20;

export interface LabStrategySpec {
  id: string;
  name: string;
  version: string;
  source: string;
  params: Record<string, number | boolean>;
  templateId: string | null;
  custom: boolean;
  execution: LabExecution;
}

export function makeExecution(template: Pick<LabTemplate, "safetyStop" | "maxDrawdownPercent">): LabExecution {
  return {
    initialCapital: LAB_LIMITS.defaultCapital,
    commissionBps: LAB_COSTS.commissionBps,
    halfSpreadBps: LAB_COSTS.halfSpreadBps,
    slippageBps: LAB_COSTS.slippageBps,
    sizing: { type: "risk", riskPct: LAB_LIMITS.defaultRiskPct },
    safetyStop: template.safetyStop,
    maxDrawdownPercent: template.maxDrawdownPercent,
    fillTiming: "next_open",
    allowedSide: "long",
  };
}

export function makeCustomExecution(): LabExecution {
  return makeExecution({
    safetyStop: LAB_CUSTOM_SAFETY_STOP,
    maxDrawdownPercent: LAB_CUSTOM_MAX_DRAWDOWN_PERCENT,
  });
}

export function strategyFromTemplate(
  template: LabTemplate,
  params: Record<string, number>,
): LabStrategySpec {
  return {
    id: template.id,
    name: template.name,
    version: template.version,
    source: template.source,
    params: { ...params },
    templateId: template.id,
    custom: false,
    execution: makeExecution(template),
  };
}

export function strategyFromCustom(args: {
  source: string;
  name?: string | null;
  id?: string | null;
  version?: string | null;
  params?: Record<string, number | boolean> | null;
}): LabStrategySpec {
  const rawName = args.name?.trim() || "Estrategia personalizada";
  const rawId = args.id?.trim() || "estrategia-personalizada";
  return {
    id: rawId,
    name: rawName,
    version: args.version?.trim() || "0.1.0",
    source: args.source,
    params: { ...(args.params ?? {}) },
    templateId: null,
    custom: true,
    execution: makeCustomExecution(),
  };
}

export function validateTemplateParams(
  template: LabTemplate,
  supplied: Record<string, unknown> | null | undefined,
): Record<string, number> {
  const source = supplied ?? {};
  for (const key of Object.keys(source)) {
    if (!template.params.some((param) => param.name === key)) {
      throw new Error(`La plantilla «${template.name}» no tiene el parámetro '${key}'.`);
    }
  }
  const out: Record<string, number> = {};
  for (const param of template.params) {
    const raw = source[param.name];
    if (raw === undefined || raw === null) {
      out[param.name] = param.value;
      continue;
    }
    if (typeof raw !== "number" || !Number.isFinite(raw)) {
      throw new Error(`El parámetro '${param.name}' debe ser un número.`);
    }
    if (raw < param.min || raw > param.max) {
      throw new Error(
        `El parámetro '${param.name}' debe estar entre ${param.min} y ${param.max}.`,
      );
    }
    if (param.step === 1 && !Number.isInteger(raw)) {
      throw new Error(`El parámetro '${param.name}' debe ser entero.`);
    }
    if (param.step !== undefined && param.step !== 1) {
      const ratio = raw / param.step;
      if (Math.abs(ratio - Math.round(ratio)) > 1e-6) {
        throw new Error(`El parámetro '${param.name}' debe ir en pasos de ${param.step}.`);
      }
    }
    out[param.name] = raw;
  }
  return out;
}

export function normalizarParametrosCustom(
  supplied: Record<string, unknown> | null | undefined,
): Record<string, number | boolean> {
  const out: Record<string, number | boolean> = {};
  for (const [key, value] of Object.entries(supplied ?? {})) {
    if (typeof value === "boolean") {
      out[key] = value;
      continue;
    }
    if (typeof value === "number" && Number.isFinite(value)) {
      out[key] = value;
      continue;
    }
    throw new Error(`El parámetro '${key}' debe ser un número o un booleano.`);
  }
  return out;
}

export function prefixBars(bars: LabBars, count: number): LabBars {
  return {
    meta: bars.meta,
    t: bars.t.slice(0, count),
    o: bars.o.slice(0, count),
    h: bars.h.slice(0, count),
    l: bars.l.slice(0, count),
    c: bars.c.slice(0, count),
    v: bars.v.slice(0, count),
  };
}

export function toEngineBars(bars: LabBars): EngineLabBars {
  return {
    t: bars.t,
    o: bars.o,
    h: bars.h,
    l: bars.l,
    c: bars.c,
    v: bars.v,
  };
}

export function buildIsInput(
  strategy: LabStrategySpec,
  bars: LabBars,
  split: number,
): LabRunInput {
  return {
    schemaVersion: 1,
    strategy: {
      id: strategy.id,
      version: strategy.version,
      source: strategy.source,
      params: strategy.params,
    },
    bars: toEngineBars(prefixBars(bars, split)),
    execution: strategy.execution,
    tradeFromBar: 0,
  };
}

export function buildOosInput(
  strategy: LabStrategySpec,
  bars: LabBars,
  split: number,
): LabRunInput {
  return {
    schemaVersion: 1,
    strategy: {
      id: strategy.id,
      version: strategy.version,
      source: strategy.source,
      params: strategy.params,
    },
    bars: toEngineBars(bars),
    execution: strategy.execution,
    tradeFromBar: split,
  };
}

export function strategySpecFromRecord(record: LabExperimentRecord): LabStrategySpec {
  return {
    id: record.strategy.id,
    name: record.strategy.name,
    version: record.strategy.version,
    source: record.strategy.source,
    params: record.params,
    templateId: record.templateId,
    custom: record.strategy.custom,
    execution: record.execution,
  };
}

/** Plantilla reconstruida para la telemetría y la consola al abrir un guardado. */
export function templateForRecord(record: LabExperimentRecord): LabTemplate {
  if (record.templateId) {
    const existing = getLabTemplate(record.templateId);
    if (existing) return existing;
  }
  return {
    id: record.strategy.id,
    name: record.strategy.name,
    version: record.strategy.version,
    description: record.strategy.custom
      ? "Estrategia personalizada ejecutada con el harness del Laboratorio."
      : "Plantilla guardada en el registro de experimentos.",
    family: "cruce-emas",
    hypothesisId: record.templateId ? "PLANTILLA" : "CUSTOM",
    source: record.strategy.source,
    safetyStop: record.execution.safetyStop,
    maxDrawdownPercent: record.execution.maxDrawdownPercent,
    params: Object.entries(record.params).map(([name, value]) => ({
      name,
      label: name,
      value: typeof value === "number" ? value : value ? 1 : 0,
      min: typeof value === "number" ? value : 0,
      max: typeof value === "number" ? value : 1,
    })),
    rules: {
      entry: record.strategy.custom
        ? "Definida en el código wrun-ts de la estrategia."
        : "Definida por la plantilla seleccionada.",
      exit: "Definida en el código de la estrategia y el stop de seguridad.",
      stop: `Stop de seguridad (${record.execution.safetyStop.mode === "atr" ? "ATR" : "porcentaje"}) y caída máxima ${record.execution.maxDrawdownPercent} %.`,
    },
  };
}

export function datasetLabel(meta: LabDatasetMeta): string {
  return `${meta.exchange} · ${meta.symbol} · ${meta.interval}`;
}
