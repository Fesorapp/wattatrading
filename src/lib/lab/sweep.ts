/**
 * Barrido determinista de parámetros: cada parámetro habilitado aporta una
 * lista explícita de valores; el resultado es el producto cartesiano en orden
 * estable. Los valores se validan con los mismos límites que la UI.
 */
import {
  validateTemplateParamCoherence,
  type LabTemplate,
  type LabTemplateParam,
} from "./templates.ts";

export const LAB_SWEEP_MAX_COMBINATIONS = 25;
export const LAB_SWEEP_MAX_VALUES_PER_PARAM = 8;

export interface LabSweepCombination {
  params: Record<string, number>;
  varied: Record<string, number>;
  label: string;
}

export interface LabSweepPlan {
  combinations: LabSweepCombination[];
  errors: Record<string, string>;
}

function snapToParam(param: LabTemplateParam, value: number): number {
  const step = param.step ?? 1;
  const snapped = Math.round(value / step) * step;
  const clamped = Math.min(param.max, Math.max(param.min, snapped));
  const decimals = (String(step).split(".")[1] ?? "").length;
  return Number(clamped.toFixed(decimals));
}

/** Valores iniciales sugeridos al activar un parámetro en el barrido. */
export function defaultSweepValuesText(param: LabTemplateParam): string {
  const values = [
    snapToParam(param, param.value),
    snapToParam(param, param.value * 1.5),
    snapToParam(param, param.value * 2),
  ];
  const unique = [...new Set(values)].sort((a, b) => a - b);
  return unique.join(", ");
}

export function parseSweepValues(
  param: LabTemplateParam,
  text: string,
): { values: number[]; error: string | null } {
  const step = param.step ?? 1;
  const isFractional = !Number.isInteger(step);
  const chunks = text
    .trim()
    .replace(/;/g, " ")
    .replace(/,(?=\s|$)/g, " ")
    .split(/\s+/)
    .map((chunk) => chunk.trim())
    .filter(Boolean);
  const tokens: string[] = [];
  for (const chunk of chunks) {
    if (isFractional && /^-?\d+,\d+$/.test(chunk)) {
      tokens.push(chunk.replace(",", "."));
    } else {
      for (const part of chunk.split(",")) {
        const trimmed = part.trim();
        if (trimmed) tokens.push(trimmed);
      }
    }
  }
  if (tokens.length === 0) {
    return { values: [], error: "Escribe al menos un valor." };
  }
  const values: number[] = [];
  for (const token of tokens) {
    const normalized = token.replace(",", ".");
    const numeric = Number(normalized);
    if (!Number.isFinite(numeric)) {
      return { values: [], error: `«${token}» no es un número válido.` };
    }
    if (numeric < param.min || numeric > param.max) {
      return {
        values: [],
        error: `Cada valor debe estar entre ${param.min} y ${param.max}.`,
      };
    }
    if (param.step === 1 && !Number.isInteger(numeric)) {
      return { values: [], error: "Los valores deben ser enteros." };
    }
    if (param.step !== undefined && param.step !== 1) {
      const ratio = numeric / param.step;
      if (Math.abs(ratio - Math.round(ratio)) > 1e-6) {
        return { values: [], error: `Los valores deben ir en pasos de ${param.step}.` };
      }
    }
    if (!values.includes(numeric)) values.push(numeric);
  }
  values.sort((a, b) => a - b);
  if (values.length > LAB_SWEEP_MAX_VALUES_PER_PARAM) {
    return {
      values: [],
      error: `Máximo ${LAB_SWEEP_MAX_VALUES_PER_PARAM} valores por parámetro.`,
    };
  }
  return { values, error: null };
}

export function buildSweepPlan(
  template: LabTemplate,
  baseParams: Record<string, number>,
  axesText: Record<string, string>,
): LabSweepPlan {
  const errors: Record<string, string> = {};
  const variedParams: Array<{ param: LabTemplateParam; values: number[] }> = [];
  for (const [name, text] of Object.entries(axesText)) {
    const param = template.params.find((item) => item.name === name);
    if (!param) {
      errors[name] = "Parámetro desconocido.";
      continue;
    }
    const parsed = parseSweepValues(param, text);
    if (parsed.error) {
      errors[name] = parsed.error;
      continue;
    }
    variedParams.push({ param, values: parsed.values });
  }
  if (Object.keys(errors).length > 0) return { combinations: [], errors };
  if (variedParams.length === 0) {
    return { combinations: [], errors };
  }
  let total = 1;
  for (const item of variedParams) total *= item.values.length;
  if (total > LAB_SWEEP_MAX_COMBINATIONS) {
    return {
      combinations: [],
      errors: {
        _general: `El barrido genera ${total} combinaciones; el máximo es ${LAB_SWEEP_MAX_COMBINATIONS}. Reduce los valores.`,
      },
    };
  }
  let combinations: LabSweepCombination[] = [
    { params: { ...baseParams }, varied: {}, label: "" },
  ];
  for (const item of variedParams) {
    const next: LabSweepCombination[] = [];
    for (const combo of combinations) {
      for (const value of item.values) {
        next.push({
          params: { ...combo.params, [item.param.name]: value },
          varied: { ...combo.varied, [item.param.name]: value },
          label: "",
        });
      }
    }
    combinations = next;
  }
  for (const combo of combinations) {
    const coherenceError = validateTemplateParamCoherence(template, combo.params);
    if (coherenceError) {
      return {
        combinations: [],
        errors: { _general: coherenceError },
      };
    }
    combo.label = variedParams
      .map((item) => `${item.param.label} ${combo.varied[item.param.name]}`)
      .join(" · ");
  }
  return { combinations, errors: {} };
}
