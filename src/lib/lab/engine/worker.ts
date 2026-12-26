/**
 * Worker del Laboratorio: recibe `{ id, input, wasmBytes }` (la estrategia ya
 * compilada en el hilo principal), cachea el módulo WASM y los parámetros por
 * hash de la fuente para acelerar barridos, ejecuta la simulación y responde
 * con progreso, resultado o error. Sin acceso a la UI ni a la red.
 */
import { parseWrunSource, type WrunParamDef } from "../../wrun/source.ts";
import { executeLab, validateLabInput } from "./core.ts";
import type { LabWorkerMessage, LabWorkerRequest } from "./types.ts";

interface WorkerScope {
  postMessage: (message: LabWorkerMessage) => void;
  addEventListener: (type: "message", listener: (event: { data: LabWorkerRequest }) => void) => void;
}

interface CachedModule {
  source: string;
  module: WebAssembly.Module;
  params: WrunParamDef[];
}

const CACHE_MAX = 32;
const moduleCache = new Map<string, CachedModule>();
const inflightCompile = new Map<string, Promise<CachedModule>>();

function normalizeSource(source: string): string {
  return source.replace(/\r\n/g, "\n");
}

/** Hash rápido no criptográfico (FNV-1a doble de 32 bits + longitud). */
function fastSourceHash(text: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b1;
  for (let i = 0; i < text.length; i += 1) {
    const c = text.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c + ((i & 0xff) << 8);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16)}:${(h2 >>> 0).toString(16)}:${text.length}`;
}

function getCachedModule(key: string, normalized: string): CachedModule | null {
  const entry = moduleCache.get(key);
  if (!entry || entry.source !== normalized) return null;
  moduleCache.delete(key);
  moduleCache.set(key, entry);
  return entry;
}

function setCachedModule(key: string, entry: CachedModule): void {
  if (moduleCache.has(key)) moduleCache.delete(key);
  moduleCache.set(key, entry);
  while (moduleCache.size > CACHE_MAX) {
    const oldest = moduleCache.keys().next().value;
    if (oldest === undefined) break;
    moduleCache.delete(oldest);
  }
}

async function getOrCompileModule(
  source: string,
  wasmBytes: Uint8Array<ArrayBuffer>,
): Promise<CachedModule> {
  const normalized = normalizeSource(source);
  const key = `${fastSourceHash(normalized)}:${wasmBytes.byteLength}`;
  const cached = getCachedModule(key, normalized);
  if (cached) return cached;

  const pending = inflightCompile.get(key);
  if (pending) {
    const resolved = await pending;
    if (resolved.source === normalized) return resolved;
  }

  const compilePromise = (async (): Promise<CachedModule> => {
    const prepared = parseWrunSource(normalized);
    let module: WebAssembly.Module;
    try {
      module = await WebAssembly.compile(wasmBytes);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new Error(`El WebAssembly generado no es válido: ${detail}`);
    }
    const entry: CachedModule = {
      source: normalized,
      module,
      params: prepared.meta.params,
    };
    setCachedModule(key, entry);
    return entry;
  })();

  inflightCompile.set(key, compilePromise);
  try {
    return await compilePromise;
  } finally {
    inflightCompile.delete(key);
  }
}

const scope = globalThis as unknown as WorkerScope;

async function handleRequest(request: LabWorkerRequest): Promise<void> {
  const { id, input, wasmBytes } = request;
  try {
    const tradeFromBar = validateLabInput(input);
    const compiled = await getOrCompileModule(input.strategy.source, wasmBytes);
    const run = await executeLab(input, tradeFromBar, compiled.module, compiled.params, (pct) => {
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
