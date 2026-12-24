/**
 * Entrada de `runLab`: valida, compila la estrategia wrun-ts y delega en el
 * núcleo (`core.ts`).
 *
 * El compilador de AssemblyScript no se importa desde el worker: el cliente
 * compila en el hilo principal y le pasa el WASM (`runLabInWorker`), porque el
 * worker de Vite se empaqueta como iife y `assemblyscript/asc` usa top-level
 * await.
 */
import { compileWrun } from "../../wrun/compiler.ts";
import { executeLab, validateLabInput } from "./core.ts";
import type { LabRun, LabRunInput } from "./types.ts";

export {
  LAB_COSTS,
  LAB_ENGINE_VERSION,
  LAB_LIMITS,
  describeStrategy,
  executeLab,
  hashLabInput,
  mapExitReason,
  runLabFromWasm,
  validateExecution,
  validateLabInput,
  wilderAtr,
} from "./core.ts";

export async function runLab(
  input: LabRunInput,
  onProgress?: (pct: number) => void,
): Promise<LabRun> {
  const tradeFromBar = validateLabInput(input);
  const compiled = await compileWrun(input.strategy.source);
  return executeLab(input, tradeFromBar, compiled.module, compiled.meta.params, onProgress);
}

/**
 * Valida la entrada y compila la estrategia en el hilo actual.
 * Devuelve el WASM para enviarlo al worker (sin el compilador).
 */
export async function compileLabStrategy(input: LabRunInput): Promise<Uint8Array<ArrayBuffer>> {
  validateLabInput(input);
  const compiled = await compileWrun(input.strategy.source);
  return new Uint8Array(compiled.wasmBytes);
}
