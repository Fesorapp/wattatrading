/**
 * Hook que compila y ejecuta los scripts del visor (wrun-ts y los antiguos).
 * La compilación WebAssembly es asíncrona y se cachea por código fuente; la
 * ejecución por vela es síncrona y se recalcula cuando cambian las velas.
 */
import * as React from "react";
import type { ChartBar } from "@/lib/chartTime";
import type { SeriesValues } from "@/lib/indicators";
import { SCRIPT_COLORS, runScript } from "@/lib/script";
import type { ScriptConfig } from "@/lib/types";
import { compileWrun, getCompiledWrun, type CompiledWrun } from "./compiler";
import { runWrun } from "./runtime";
import { isWrunSource, type WrunMeta } from "./source";
import type { StrategyRunResult } from "./strategy";

export interface ScriptViewPlot {
  /** Nombre del output(...) en el código; vacío en los scripts antiguos. */
  name: string;
  title: string;
  values: SeriesValues;
  color: string;
  width: number;
  overlay: boolean;
  panel: string;
  plotStyle: string;
  visible: boolean;
  format: "price" | "plain";
}

export interface ScriptView {
  script: ScriptConfig;
  plots: ScriptViewPlot[];
  error: string | null;
  pending?: boolean;
  meta: WrunMeta | null;
  strategy: StrategyRunResult | null;
}

const compiledCache = new Map<string, CompiledWrun>();
const errorCache = new Map<string, string>();

function colorFor(index: number, plotIndex: number): string {
  return SCRIPT_COLORS[(plotIndex + index) % SCRIPT_COLORS.length];
}

export function isScriptPending(source: string): boolean {
  return isWrunSource(source) && !compiledCache.has(source) && !errorCache.has(source);
}

interface CompiledSnapshot {
  compiled: ReadonlyMap<string, CompiledWrun>;
  errors: ReadonlyMap<string, string>;
}

function snapshotCaches(): CompiledSnapshot {
  return { compiled: new Map(compiledCache), errors: new Map(errorCache) };
}

export function useScriptResults(scripts: ScriptConfig[], bars: ChartBar[]): ScriptView[] {
  const [snapshot, setSnapshot] = React.useState<CompiledSnapshot>(snapshotCaches);

  React.useEffect(() => {
    let alive = true;
    for (const script of scripts) {
      const source = script.source;
      if (!isWrunSource(source)) continue;
      if (snapshot.compiled.has(source) || snapshot.errors.has(source)) continue;
      if (compiledCache.has(source) || errorCache.has(source)) continue;
      // compileWrun deduplica compilaciones en curso: aunque el efecto se haya
      // limpiado y vuelto a montar, este suscriptor avisará al terminar.
      compileWrun(source)
        .then((compiled) => {
          compiledCache.set(source, compiled);
        })
        .catch((error: unknown) => {
          errorCache.set(source, error instanceof Error ? error.message : String(error));
        })
        .finally(() => {
          if (alive) setSnapshot(snapshotCaches());
        });
    }
    return () => {
      alive = false;
    };
  }, [scripts, snapshot]);

  return React.useMemo<ScriptView[]>(() => {
    return scripts.map((script, index) => {
      const source = script.source;
      if (!isWrunSource(source)) {
        try {
          const result = runScript(source, bars);
          return {
            script,
            plots: result.plots.map((plot, plotIndex) => ({
              name: "",
              title: plot.title,
              values: plot.values,
              color: plot.color ?? colorFor(index, plotIndex),
              width: 2,
              overlay: true,
              panel: "overlay",
              plotStyle: "line",
              visible: true,
              format: "price" as const,
            })),
            error: null,
            meta: null,
            strategy: null,
          };
        } catch (error) {
          return {
            script,
            plots: [],
            error: error instanceof Error ? error.message : String(error),
            meta: null,
            strategy: null,
          };
        }
      }
      const compiled =
        snapshot.compiled.get(source) ?? compiledCache.get(source) ?? getCompiledWrun(source);
      if (!compiled) {
        const error = snapshot.errors.get(source) ?? errorCache.get(source) ?? null;
        return { script, plots: [], error, pending: !error, meta: null, strategy: null };
      }
      try {
        const result = runWrun(compiled, bars, script.params);
        const styles = script.plotStyles ?? {};
        return {
          script,
          plots: result.plots.map((plot, plotIndex) => {
            const def = compiled.meta.outputs[plotIndex];
            const style = def ? styles[def.name] : undefined;
            const plotStyle = def?.plotStyle ?? "line";
            return {
              name: def?.name ?? "",
              title: plot.title,
              values: plot.values,
              color: style?.color ?? plot.color ?? colorFor(index, plotIndex),
              width: def?.width ?? 2,
              overlay: def?.overlay ?? true,
              panel: def?.panel ?? "overlay",
              plotStyle,
              visible: plotStyle !== "none" && style?.visible !== false,
              format: (def?.overlay ?? true) ? ("price" as const) : ("plain" as const),
            };
          }),
          error: null,
          meta: compiled.meta,
          strategy: result.strategy,
        };
      } catch (error) {
        return {
          script,
          plots: [],
          error: error instanceof Error ? error.message : String(error),
          meta: compiled.meta,
          strategy: null,
        };
      }
    });
  }, [scripts, bars, snapshot]);
}

export function clearScriptCaches(): void {
  compiledCache.clear();
  errorCache.clear();
}
