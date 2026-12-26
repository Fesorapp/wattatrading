/**
 * Cliente del Worker del Laboratorio: singleton perezoso, emparejamiento por
 * id, cancelación por `AbortSignal` o id, y caída directa a `runLab` cuando no
 * hay `Worker` (Node/tests).
 *
 * La estrategia se valida y compila en el hilo principal (`compileLabStrategy`)
 * y al worker solo viaja el WASM; así el worker no arrastra AssemblyScript.
 */
import { compileLabStrategy, runLab } from "./run.ts";
import type { LabRun, LabRunInput, LabWorkerMessage, LabWorkerRequest } from "./types.ts";

interface PendingRun {
  resolve: (run: LabRun) => void;
  reject: (error: Error) => void;
  onProgress?: (pct: number) => void;
  cleanup?: () => void;
}

let worker: Worker | null = null;
let nextId = 1;
const pending = new Map<number, PendingRun>();

function createAbortError(reason?: unknown): Error {
  if (reason instanceof Error) return reason;
  const error = new Error(
    typeof reason === "string" && reason.trim() ? reason : "La simulación fue cancelada.",
  );
  error.name = "AbortError";
  return error;
}

function rejectAll(message: string): void {
  const error = new Error(message);
  for (const entry of pending.values()) {
    entry.cleanup?.();
    entry.reject(error);
  }
  pending.clear();
}

function terminateWorker(): void {
  if (worker) {
    worker.terminate();
    worker = null;
  }
}

function getWorker(): Worker {
  if (worker) return worker;
  const created = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  created.addEventListener("message", (event: MessageEvent<LabWorkerMessage>) => {
    const message = event.data;
    if (!message || typeof message !== "object") return;
    const entry = pending.get(message.id);
    if (!entry) return;
    if (message.type === "progress") {
      entry.onProgress?.(message.pct);
      return;
    }
    pending.delete(message.id);
    entry.cleanup?.();
    if (message.type === "done") entry.resolve(message.run);
    else entry.reject(new Error(message.message));
  });
  created.addEventListener("error", (event: ErrorEvent) => {
    rejectAll(event.message || "Error del worker del laboratorio.");
    disposeLabWorker();
  });
  created.addEventListener("messageerror", () => {
    rejectAll("Mensaje inválido del worker del laboratorio.");
    disposeLabWorker();
  });
  worker = created;
  return created;
}

/**
 * Cancela una simulación en curso por su id. Si era la única simulación activa
 * en el worker, termina el worker para detener el cómputo de inmediato.
 */
export function cancelLabRun(id: number, reason?: unknown): boolean {
  const entry = pending.get(id);
  if (!entry) return false;
  pending.delete(id);
  entry.cleanup?.();
  if (pending.size === 0) {
    terminateWorker();
  }
  entry.reject(createAbortError(reason));
  return true;
}

export async function runLabInWorker(
  input: LabRunInput,
  onProgress?: (pct: number) => void,
  signal?: AbortSignal,
): Promise<LabRun> {
  if (signal?.aborted) {
    throw createAbortError(signal.reason);
  }
  if (typeof Worker === "undefined") {
    const run = await runLab(input, onProgress);
    if (signal?.aborted) throw createAbortError(signal.reason);
    return run;
  }
  const wasmBytes = await compileLabStrategy(input);
  if (signal?.aborted) {
    throw createAbortError(signal.reason);
  }
  const instance = getWorker();
  const id = nextId;
  nextId += 1;
  return new Promise<LabRun>((resolve, reject) => {
    const onAbort = (): void => {
      cancelLabRun(id, signal?.reason);
    };
    const cleanup = signal
      ? () => {
          signal.removeEventListener("abort", onAbort);
        }
      : undefined;
    pending.set(id, { resolve, reject, onProgress, cleanup });
    if (signal) {
      signal.addEventListener("abort", onAbort, { once: true });
    }
    const request: LabWorkerRequest = { id, input, wasmBytes };
    try {
      instance.postMessage(request);
    } catch (error) {
      pending.delete(id);
      cleanup?.();
      reject(error instanceof Error ? error : new Error(String(error)));
    }
  });
}

export function disposeLabWorker(): void {
  terminateWorker();
  rejectAll("El worker del laboratorio se cerró antes de terminar.");
}
