/**
 * Cliente del Worker del Laboratorio: singleton perezoso, emparejamiento por
 * id y caída directa a `runLab` cuando no hay `Worker` (Node/tests).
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
}

let worker: Worker | null = null;
let nextId = 1;
const pending = new Map<number, PendingRun>();

function rejectAll(message: string): void {
  const error = new Error(message);
  for (const entry of pending.values()) entry.reject(error);
  pending.clear();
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

export async function runLabInWorker(
  input: LabRunInput,
  onProgress?: (pct: number) => void,
): Promise<LabRun> {
  if (typeof Worker === "undefined") return runLab(input, onProgress);
  const wasmBytes = await compileLabStrategy(input);
  const instance = getWorker();
  const id = nextId;
  nextId += 1;
  return new Promise<LabRun>((resolve, reject) => {
    pending.set(id, { resolve, reject, onProgress });
    const request: LabWorkerRequest = { id, input, wasmBytes };
    try {
      instance.postMessage(request);
    } catch (error) {
      pending.delete(id);
      reject(error instanceof Error ? error : new Error(String(error)));
    }
  });
}

export function disposeLabWorker(): void {
  if (worker) {
    worker.terminate();
    worker = null;
  }
  rejectAll("El worker del laboratorio se cerró antes de terminar.");
}
