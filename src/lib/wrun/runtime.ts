/**
 * Ejecutor de un script wrun-ts ya compilado a WebAssembly.
 *
 * Instancia el módulo con un host mínimo (sin red, sin archivos y sin acceso a
 * la app), llama a `onStart()` una vez y a `onBar()` una vez por vela, y
 * devuelve una serie por cada `output(...)` — `null` cuando el script no
 * escribió un valor finito en esa vela (calentamiento / NaN).
 */
import type { ChartBar } from "@/lib/chartTime";
import type { SeriesValues } from "@/lib/indicators";
import type { ScriptPlot } from "@/lib/script";
import type { CompiledWrun } from "./compiler";
import type { WrunParamDef } from "./source";
import { StrategyBroker, type StrategyRunResult } from "./strategy";

export type WrunParamValues = Record<string, number | boolean>;

export interface WrunRunResult {
  plots: ScriptPlot[];
  strategy: StrategyRunResult | null;
}

function defaultParams(defs: WrunParamDef[], overrides?: WrunParamValues): number[] {
  return defs.map((def) => {
    const raw = overrides?.[def.name];
    if (def.kind === "bool") {
      const value = typeof raw === "boolean" ? raw : def.default === true;
      return value ? 1 : 0;
    }
    let value =
      typeof raw === "number" && Number.isFinite(raw)
        ? raw
        : typeof def.default === "number"
          ? def.default
          : 0;
    if (def.min !== undefined) value = Math.max(def.min, value);
    if (def.max !== undefined) value = Math.min(def.max, value);
    return value;
  });
}

function barSeconds(bar: ChartBar): number {
  if (Number.isFinite(bar.raw)) return bar.raw;
  if (typeof bar.time === "number") return bar.time;
  if (typeof bar.time === "string") {
    const [year, month, day] = bar.time.split("-").map(Number);
    return Date.UTC(year, (month ?? 1) - 1, day ?? 1) / 1000;
  }
  const time = bar.time as { year: number; month: number; day: number };
  return Date.UTC(time.year, time.month - 1, time.day) / 1000;
}

function trapMessage(error: unknown): string {
  if (error instanceof Error) {
    if (error.message.includes("unreachable")) return "operación inválida (unreachable)";
    if (error.message.includes("memory access out of bounds")) return "acceso fuera de memoria";
    if (error.message.includes("division by zero")) return "división entre cero";
    return error.message;
  }
  return String(error);
}

export function runWrun(
  compiled: CompiledWrun,
  bars: ChartBar[],
  overrides?: WrunParamValues,
): WrunRunResult {
  const outputs = compiled.meta.outputs;
  const paramValues = defaultParams(compiled.meta.params, overrides);
  const count = bars.length;
  const series: SeriesValues[] = outputs.map(() => new Array<number | null>(count).fill(null));
  const currentValues = new Float64Array(outputs.length);
  const outputCount = outputs.length;
  const broker = compiled.meta.strategy ? new StrategyBroker(compiled.meta.strategy, bars) : null;

  let currentBar: ChartBar | null = null;
  let currentIndex = -1;

  const readBar = (field: number): number => {
    const bar = currentBar;
    if (!bar) return NaN;
    switch (field) {
      case 0:
        return bar.open;
      case 1:
        return bar.high;
      case 2:
        return bar.low;
      case 3:
        return bar.close;
      case 4:
        return bar.volume;
      case 5:
        return barSeconds(bar);
      case 6:
        return currentIndex;
      case 7:
        return currentIndex === count - 1 ? 1 : 0;
      case 8:
        return count;
      case 9:
        return currentIndex < count - 1 ? 1 : 0;
      default:
        return NaN;
    }
  };

  const imports: WebAssembly.Imports = {
    env: {
      abort: () => {
        throw new Error("el script llamó a abort()");
      },
      __wata_param: (index: number): number => paramValues[index] ?? NaN,
      __wata_out: (index: number, value: number): void => {
        if (index >= 0 && index < outputCount) currentValues[index] = value;
      },
      __wata_bar: readBar,
      __wata_cmd: (
        op: number,
        a: number,
        b: number,
        c: number,
        d: number,
        e: number,
        f: number,
        g: number,
        h: number,
      ): void => {
        broker?.command(op, a, b, c, d, e, f, g, h);
      },
      __wata_pos: (field: number): number => (broker ? broker.position(field) : 0),
    },
  };

  let exports: WebAssembly.Exports;
  try {
    exports = new WebAssembly.Instance(compiled.module, imports).exports;
  } catch (error) {
    throw new Error(`No se pudo iniciar el script: ${trapMessage(error)}`);
  }
  const onStart = exports.__wata_onStart as (() => void) | undefined;
  const onBar = exports.__wata_onBar as (() => void) | undefined;
  if (typeof onBar !== "function") {
    throw new Error("El script compilado no exporta onBar().");
  }

  if (count > 0) {
    try {
      onStart?.();
    } catch (error) {
      throw new Error(`Error en onStart(): ${trapMessage(error)}`);
    }
  }

  for (let index = 0; index < count; index += 1) {
    currentIndex = index;
    currentBar = bars[index];
    currentValues.fill(NaN);
    if (broker) {
      broker.setMarket(index, bars[index]);
      broker.beforeBar(index, bars[index]);
    }
    try {
      onBar();
    } catch (error) {
      throw new Error(`Error en onBar() en la vela ${index + 1}: ${trapMessage(error)}`);
    }
    broker?.afterBar(bars[index]);
    for (let outputIndex = 0; outputIndex < outputCount; outputIndex += 1) {
      const value = currentValues[outputIndex];
      series[outputIndex][index] = Number.isFinite(value) ? value : null;
    }
  }

  const plots = outputs.map((output, outputIndex) => ({
    title: output.title,
    values: series[outputIndex],
    color: output.color ?? undefined,
  }));
  return { plots, strategy: broker ? broker.finish() : null };
}

export function runCompiledWrun(
  compiled: CompiledWrun,
  bars: ChartBar[],
  overrides?: WrunParamValues,
): ScriptPlot[] {
  return runWrun(compiled, bars, overrides).plots;
}

export async function runWrunSourceFull(
  source: string,
  bars: ChartBar[],
  overrides?: WrunParamValues,
): Promise<WrunRunResult> {
  const { compileWrun } = await import("./compiler");
  const compiled = await compileWrun(source);
  return runWrun(compiled, bars, overrides);
}

export async function runWrunSource(
  source: string,
  bars: ChartBar[],
  overrides?: WrunParamValues,
): Promise<ScriptPlot[]> {
  return (await runWrunSourceFull(source, bars, overrides)).plots;
}
