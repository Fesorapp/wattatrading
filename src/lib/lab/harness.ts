/**
 * Piezas compartidas del harness del Laboratorio (UI, barrido y MCP):
 * ejecución por defecto o con ajustes validados, prefijo IS, construcción de
 * `LabRunInput` y plantilla reconstruida para reproducir experimentos guardados.
 */
import { LAB_COSTS, LAB_LIMITS, validateExecution } from "./engine/core.ts";
import type {
  LabAllowedSide,
  LabBars as EngineLabBars,
  LabExecution,
  LabRunInput,
  LabSafetyStopMode,
} from "./engine/types.ts";
import type { LabBars, LabDatasetMeta } from "./history.ts";
import type { LabExperimentRecord } from "./experiments.ts";
import { getLabTemplate, type LabTemplate, type LabTemplateExecution } from "./templates.ts";

export const LAB_CUSTOM_SAFETY_STOP = { mode: "pct" as const, value: 4.0 };
export const LAB_CUSTOM_MAX_DRAWDOWN_PERCENT = 20;

/** Campos de ejecución que la UI y el MCP pueden ajustar sobre la plantilla. */
export interface LabExecutionOverrides {
  initialCapital?: number;
  riskPct?: number;
  leverage?: number;
  safetyStop?: { mode: LabSafetyStopMode; value: number };
  allowedSide?: LabAllowedSide;
  commissionBps?: number;
  halfSpreadBps?: number;
  slippageBps?: number;
  halfSpreadPips?: number;
  slippagePips?: number;
}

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

function finiteNumber(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error(`${label} debe ser un número finito.`);
  }
  return value;
}

export function makeExecution(
  template: Pick<LabTemplate, "execution">,
  overrides?: LabExecutionOverrides,
): LabExecution {
  const base = template.execution;
  const usesPips = base.pipSize !== undefined;
  const merged: LabExecution = {
    initialCapital: LAB_LIMITS.defaultCapital,
    commissionBps: base.commissionBps,
    halfSpreadBps: base.halfSpreadBps,
    slippageBps: base.slippageBps,
    sizing: base.marginSizing
      ? { type: "margin", capitalPct: base.marginSizing.capitalPct, leverage: base.marginSizing.leverage }
      : { type: "risk", riskPct: base.riskPct },
    safetyStop: { ...base.safetyStop },
    maxDrawdownPercent: base.maxDrawdownPercent,
    fillTiming: "next_open",
    allowedSide: base.allowedSide,
    ...(usesPips
      ? {
          pipSize: base.pipSize,
          halfSpreadPips: base.halfSpreadPips ?? 0,
          slippagePips: base.slippagePips ?? 0,
        }
      : {}),
    ...(base.forex !== undefined
      ? {
          leverage: base.leverage ?? LAB_LIMITS.defaultLeverage,
          forex: { ...base.forex },
        }
      : {}),
  };
  if (!overrides) return merged;
  if (overrides.initialCapital !== undefined) merged.initialCapital = overrides.initialCapital;
  if (overrides.riskPct !== undefined && !base.marginSizing) {
    merged.sizing = { type: "risk", riskPct: overrides.riskPct };
  }
  if (overrides.leverage !== undefined && merged.forex !== undefined) {
    merged.leverage = overrides.leverage;
  }
  if (overrides.safetyStop !== undefined) {
    merged.safetyStop = { ...overrides.safetyStop };
  }
  if (overrides.allowedSide !== undefined) {
    merged.allowedSide = overrides.allowedSide;
  }
  if (overrides.commissionBps !== undefined) merged.commissionBps = overrides.commissionBps;
  if (overrides.halfSpreadBps !== undefined) merged.halfSpreadBps = overrides.halfSpreadBps;
  if (overrides.slippageBps !== undefined) merged.slippageBps = overrides.slippageBps;
  if (usesPips) {
    if (overrides.halfSpreadPips !== undefined) merged.halfSpreadPips = overrides.halfSpreadPips;
    if (overrides.slippagePips !== undefined) merged.slippagePips = overrides.slippagePips;
  }
  return merged;
}

/** Valida y normaliza ajustes de ejecución recibidos por IPC o MCP. */
export function resolveExecutionOverrides(
  template: LabTemplate,
  raw: unknown,
): LabExecutionOverrides | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("La ejecución debe ser un objeto con los campos editables.");
  }
  const input = raw as Record<string, unknown>;
  const allowedKeys = new Set([
    "initialCapital",
    "riskPct",
    "leverage",
    "safetyStop",
    "allowedSide",
    "commissionBps",
    "halfSpreadBps",
    "slippageBps",
    "halfSpreadPips",
    "slippagePips",
  ]);
  for (const key of Object.keys(input)) {
    if (!allowedKeys.has(key)) {
      throw new Error(`La ejecución no permite editar el campo '${key}'.`);
    }
  }
  const usesPips = template.execution.pipSize !== undefined;
  const out: LabExecutionOverrides = {};
  if (input.initialCapital !== undefined) {
    const capital = finiteNumber(input.initialCapital, "El capital inicial");
    if (capital < LAB_LIMITS.minCapital || capital > LAB_LIMITS.maxCapital) {
      throw new Error(
        `El capital inicial debe estar entre ${LAB_LIMITS.minCapital} y ${LAB_LIMITS.maxCapital} $.`,
      );
    }
    out.initialCapital = capital;
  }
  if (input.leverage !== undefined) {
    if (template.execution.forex === undefined) {
      throw new Error("El apalancamiento solo se puede editar en plantillas forex.");
    }
    const leverage = finiteNumber(input.leverage, "El apalancamiento");
    if (!Number.isInteger(leverage) || leverage < 1 || leverage > LAB_LIMITS.maxLeverage) {
      throw new Error(
        `El apalancamiento debe ser un entero entre 1 y ${LAB_LIMITS.maxLeverage} (p. ej. 100 = 1:100).`,
      );
    }
    out.leverage = leverage;
  }
  if (input.riskPct !== undefined) {
    if (template.execution.marginSizing) {
      throw new Error("Esta estrategia usa tamaño por margen; el riesgo por operación no se edita aquí.");
    }
    const risk = finiteNumber(input.riskPct, "El riesgo por operación");
    if (!(risk > 0) || risk > LAB_LIMITS.maxRiskPct) {
      throw new Error(
        `El riesgo por operación debe estar entre 0 y ${LAB_LIMITS.maxRiskPct} % (sin incluir 0).`,
      );
    }
    out.riskPct = risk;
  }
  if (input.allowedSide !== undefined) {
    if (
      input.allowedSide !== "long" &&
      input.allowedSide !== "short" &&
      input.allowedSide !== "both"
    ) {
      throw new Error('El lado permitido debe ser "long", "short" o "both".');
    }
    out.allowedSide = input.allowedSide;
  }
  if (input.safetyStop !== undefined) {
    if (typeof input.safetyStop !== "object" || input.safetyStop === null) {
      throw new Error("El stop de seguridad debe incluir modo y valor.");
    }
    const rawStop = input.safetyStop as Record<string, unknown>;
    const expectedMode = template.execution.safetyStop.mode;
    if (rawStop.mode !== expectedMode) {
      throw new Error("El modo del stop de seguridad lo fija la plantilla.");
    }
    const value = finiteNumber(rawStop.value, "El stop de seguridad");
    if (!(value > 0) || (expectedMode === "pct" && value >= 100)) {
      throw new Error("El stop de seguridad está fuera de rango.");
    }
    out.safetyStop = { mode: expectedMode, value };
  }
  for (const key of ["commissionBps", "halfSpreadBps", "slippageBps"] as const) {
    if (input[key] === undefined) continue;
    const value = finiteNumber(input[key], `El coste '${key}'`);
    if (value < 0) throw new Error(`El coste '${key}' no puede ser negativo.`);
    if (usesPips && key !== "commissionBps" && value !== 0) {
      throw new Error("Esta plantilla usa costes en pips para spread y deslizamiento.");
    }
    out[key] = value;
  }
  for (const key of ["halfSpreadPips", "slippagePips"] as const) {
    if (input[key] === undefined) continue;
    if (!usesPips) {
      throw new Error("Esta plantilla no usa costes en pips.");
    }
    const value = finiteNumber(input[key], `El coste '${key}'`);
    if (value < 0) throw new Error(`El coste '${key}' no puede ser negativo.`);
    out[key] = value;
  }
  const resolved = makeExecution(template, out);
  const pipCost =
    resolved.pipSize !== undefined
      ? (resolved.halfSpreadPips ?? 0) + (resolved.slippagePips ?? 0)
      : 0;
  if (!(resolved.commissionBps + resolved.halfSpreadBps + resolved.slippageBps + pipCost > 0)) {
    throw new Error("Los costes deben ser mayores que cero: el Laboratorio no simula ejecución sin fricción.");
  }
  return out;
}

export function makeCustomExecution(): LabExecution {
  return makeExecution({
    execution: {
      riskPct: LAB_LIMITS.defaultRiskPct,
      safetyStop: LAB_CUSTOM_SAFETY_STOP,
      maxDrawdownPercent: LAB_CUSTOM_MAX_DRAWDOWN_PERCENT,
      allowedSide: "long",
      ...LAB_COSTS,
    },
  });
}

export function strategyFromTemplate(
  template: LabTemplate,
  params: Record<string, number>,
  overrides?: LabExecutionOverrides,
): LabStrategySpec {
  return {
    id: template.id,
    name: template.name,
    version: template.version,
    source: template.source,
    params: { ...params },
    templateId: template.id,
    custom: false,
    execution: makeExecution(template, overrides),
  };
}

export function templateDatasetError(
  template: LabTemplate,
  meta: LabDatasetMeta,
): string | null {
  const rule = template.requiresDataset;
  if (!rule) {
    if (meta.kind !== "spot") {
      return `«${template.name}» está pensada para cripto spot; elige un dataset spot (Binance/Bybit).`;
    }
    return null;
  }
  if (meta.kind !== rule.kind) {
    return `«${template.name}» necesita un dataset forex de ${rule.symbol} ${rule.interval} (Candl Replay).`;
  }
  if (meta.symbol.toUpperCase() !== rule.symbol || meta.interval !== rule.interval) {
    return `«${template.name}» está pensada para ${rule.symbol} en velas de ${rule.interval}.`;
  }
  return null;
}

export function strategyFromCustom(args: {
  source: string;
  name?: string | null;
  id?: string | null;
  version?: string | null;
  params?: Record<string, number | boolean> | null;
  /** Ejecución completa validada (estrategias locales del creador); sin ella se usa la fija. */
  execution?: LabExecution | null;
}): LabStrategySpec {
  const rawName = args.name?.trim() || "Estrategia personalizada";
  const rawId = args.id?.trim() || "estrategia-personalizada";
  let execution: LabExecution;
  if (args.execution) {
    validateExecution(args.execution);
    execution = args.execution;
  } else {
    execution = makeCustomExecution();
  }
  return {
    id: rawId,
    name: rawName,
    version: args.version?.trim() || "0.1.0",
    source: args.source,
    params: { ...(args.params ?? {}) },
    templateId: null,
    custom: true,
    execution,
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
  const execution: LabTemplateExecution = {
    riskPct: record.execution.sizing.type === "risk" ? record.execution.sizing.riskPct : 0,
    ...(record.execution.sizing.type === "margin"
      ? {
          marginSizing: {
            capitalPct: record.execution.sizing.capitalPct,
            leverage: record.execution.sizing.leverage,
          },
        }
      : {}),
    safetyStop: { ...record.execution.safetyStop },
    maxDrawdownPercent: record.execution.maxDrawdownPercent,
    allowedSide: record.execution.allowedSide,
    commissionBps: record.execution.commissionBps,
    halfSpreadBps: record.execution.halfSpreadBps,
    slippageBps: record.execution.slippageBps,
    ...(record.execution.pipSize !== undefined
      ? {
          pipSize: record.execution.pipSize,
          halfSpreadPips: record.execution.halfSpreadPips ?? 0,
          slippagePips: record.execution.slippagePips ?? 0,
        }
      : {}),
    ...(record.execution.forex !== undefined
      ? {
          leverage: record.execution.leverage ?? LAB_LIMITS.defaultLeverage,
          forex: { ...record.execution.forex },
        }
      : {}),
  };
  if (record.templateId) {
    const existing = getLabTemplate(record.templateId);
    if (existing) return { ...existing, execution };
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
    execution,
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
      stop: `Stop de seguridad ${
        record.execution.safetyStop.mode === "atr"
          ? `de ${record.execution.safetyStop.value} × ATR(14)`
          : record.execution.safetyStop.mode === "price"
            ? `en precio (${record.execution.safetyStop.value})`
            : `del ${record.execution.safetyStop.value} % desde la entrada`
      } y caída máxima ${record.execution.maxDrawdownPercent} %`,
    },
  };
}

export function datasetLabel(meta: LabDatasetMeta): string {
  return `${meta.exchange} · ${meta.symbol} · ${meta.interval}`;
}
