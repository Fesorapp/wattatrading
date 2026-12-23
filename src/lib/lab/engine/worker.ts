/**
 * Worker del Laboratorio: recibe `{ id, input, wasmBytes }` (la estrategia ya
 * compilada en el hilo principal), ejecuta la simulación y responde con
 * progreso, resultado o error. Sin acceso a la UI ni a la red.
 */
import { runLabFromWasm } from "./core.ts";
import type { LabWorkerMessage, LabWorkerRequest } from "./types.ts";

interface WorkerScope {
  postMessage: (message: LabWorkerMessage) => void;
  addEventListener: (type: "message", listener: (event: { data: LabWorkerRequest }) => void) => void;
}

const scope = globalThis as unknown as WorkerScope;

async function handleRequest(request: LabWorkerRequest): Promise<void> {
  const { id, input, wasmBytes } = request;
  try {
    const run = await runLabFromWasm(input, wasmBytes, (pct) => {
      scope.postMessage({ id, type: "progress", pct });
    });
    scope.postMessage({ id, type: "done", run });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    scope.postMessage({ id, type: "error", message });
  }
}

scope.addEventListener("message", (event) => {
  void handleRequest(event.data);
});
