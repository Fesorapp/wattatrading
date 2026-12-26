/**
 * Compilador de scripts wrun-ts: AssemblyScript (sintaxis TypeScript) a
 * WebAssembly, en el navegador, con el compilador oficial `assemblyscript`
 * 0.27.37.
 */
import { WRUN_KIT_PRELUDE } from "./kit";
import { parseWrunSource, type WrunMeta } from "./source";

export interface CompiledWrun {
  meta: WrunMeta;
  module: WebAssembly.Module;
  wasmBytes: Uint8Array;
}

const COMPILED_CACHE_MAX = 64;

const compiledCache = new Map<string, CompiledWrun>();
const inflight = new Map<string, Promise<CompiledWrun>>();

function normalizeSource(source: string): string {
  return source.replace(/\r\n/g, "\n");
}

function getCachedWrun(key: string): CompiledWrun | null {
  const cached = compiledCache.get(key);
  if (!cached) return null;
  compiledCache.delete(key);
  compiledCache.set(key, cached);
  return cached;
}

function setCachedWrun(key: string, compiled: CompiledWrun): void {
  if (compiledCache.has(key)) compiledCache.delete(key);
  compiledCache.set(key, compiled);
  while (compiledCache.size > COMPILED_CACHE_MAX) {
    const oldest = compiledCache.keys().next().value;
    if (oldest === undefined) break;
    compiledCache.delete(oldest);
  }
}

export function getCompiledWrun(source: string): CompiledWrun | null {
  return getCachedWrun(normalizeSource(source));
}

export interface BuiltModuleSource {
  combined: string;
  meta: WrunMeta;
  lineOffset: number;
  userLineCount: number;
}

export function buildWrunModuleSource(source: string): BuiltModuleSource {
  const prepared = parseWrunSource(source);
  if (!prepared.hasOnBar) {
    throw new Error(
      "Falta function onBar(): void { ... }. onBar() es obligatorio y se ejecuta una vez por vela.",
    );
  }

  const lines: string[] = [
    '@external("env", "__wata_param") declare function __wata_param(i: i32): f64;',
    '@external("env", "__wata_out") declare function __wata_out(i: i32, v: f64): void;',
    '@external("env", "__wata_bar") declare function __wata_bar(f: i32): f64;',
    '@external("env", "__wata_cmd") declare function __wata_cmd(op: i32, a: f64, b: f64, c: f64, d: f64, e: f64, f: f64, g: f64, h: f64): void;',
    '@external("env", "__wata_pos") declare function __wata_pos(f: i32): f64;',
  ];
  prepared.meta.params.forEach((param, index) => {
    lines.push(`function p_${param.name}(): f64 { return __wata_param(${index}); }`);
    if (param.kind === "bool") {
      lines.push(
        `function pb_${param.name}(): bool { return __wata_param(${index}) != 0.0; }`,
      );
    }
    if (param.kind === "choice" && param.choices && param.choices.length > 0) {
      let body = `function ps_${param.name}(): string { const v = i32(__wata_param(${index}));`;
      param.choices.forEach((choice, choiceIndex) => {
        body += ` if (v == ${choiceIndex}) return ${JSON.stringify(choice)};`;
      });
      body += ' return ""; }';
      lines.push(body);
    }
  });
  prepared.meta.outputs.forEach((output, index) => {
    lines.push(`function out_${output.name}(v: f64): void { __wata_out(${index}, v); }`);
  });
  lines.push(WRUN_KIT_PRELUDE);

  const prefix = `${lines.join("\n")}\n`;
  const lineOffset = prefix.split("\n").length - 1;
  const wrapper = [
    `export function __wata_onStart(): void { ${prepared.hasOnStart ? "onStart();" : ""} }`,
    "export function __wata_onBar(): void { onBar(); }",
  ].join("\n");
  const combined = `${prefix}${prepared.code}\n${wrapper}\n`;
  return {
    combined,
    meta: prepared.meta,
    lineOffset,
    userLineCount: prepared.code.split("\n").length,
  };
}

const ANSI_PATTERN = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, "g");

function stripAnsi(text: string): string {
  return text.replace(ANSI_PATTERN, "");
}

interface ParsedDiagnostic {
  code: string;
  message: string;
  line: number | null;
  column: number | null;
}

function parseDiagnostics(stderr: string): ParsedDiagnostic[] {
  const clean = stripAnsi(stderr);
  const rows = clean.split(/\r?\n/);
  const diagnostics: ParsedDiagnostic[] = [];
  for (let i = 0; i < rows.length; i += 1) {
    const match = /^(?:ERROR|WARNING)?\s*(TS\d+):\s*(.+)$/.exec(rows[i].trim());
    if (!match) continue;
    const code = match[1];
    const message = match[2].trim();
    let line: number | null = null;
    let column: number | null = null;
    for (let j = i + 1; j < Math.min(rows.length, i + 8); j += 1) {
      const loc = /in input\.ts\((\d+),(\d+)\)/.exec(rows[j]);
      if (loc) {
        line = Number(loc[1]);
        column = Number(loc[2]);
        break;
      }
      if (/^(?:ERROR|WARNING)?\s*TS\d+:/.test(rows[j].trim())) break;
    }
    diagnostics.push({ code, message, line, column });
  }
  return diagnostics;
}

function formatCompileError(
  stderr: string,
  fallback: string | null,
  built: Pick<BuiltModuleSource, "lineOffset" | "userLineCount">,
): string {
  const diagnostics = parseDiagnostics(stderr);
  const messages: string[] = [];
  for (const diag of diagnostics) {
    if (messages.length >= 4) break;
    if (diag.line !== null) {
      const userLine = diag.line - built.lineOffset;
      if (userLine >= 1 && userLine <= built.userLineCount + 2) {
        const column = diag.column !== null ? `, columna ${diag.column}` : "";
        messages.push(`Línea ${userLine}${column}: ${diag.message} (${diag.code})`);
        continue;
      }
    }
    messages.push(`Error de compilación: ${diag.message} (${diag.code})`);
  }
  if (messages.length > 0) return messages.join("\n");
  if (fallback) return `No se pudo compilar el script: ${fallback}`;
  const plain = stripAnsi(stderr).trim();
  return plain ? `No se pudo compilar el script:\n${plain.slice(0, 600)}` : "No se pudo compilar el script.";
}

export async function compileWrun(source: string): Promise<CompiledWrun> {
  const normalized = normalizeSource(source);
  const cached = getCachedWrun(normalized);
  if (cached) return cached;
  const pending = inflight.get(normalized);
  if (pending) return pending;

  const promise = (async (): Promise<CompiledWrun> => {
    const built = buildWrunModuleSource(normalized);
    const asc = await import("assemblyscript/asc");
    let result: Awaited<ReturnType<typeof asc.compileString>>;
    try {
      result = await asc.compileString(built.combined, {
        optimizeLevel: 0,
        shrinkLevel: 0,
      });
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new Error(`No se pudo cargar el compilador AssemblyScript: ${detail}`);
    }
    const stderr = result.stderr ? result.stderr.toString() : "";
    if (!result.binary || result.binary.length === 0) {
      const fallback = result.error ? result.error.message : null;
      throw new Error(formatCompileError(stderr, fallback, built));
    }
    if (result.error) {
      throw new Error(formatCompileError(stderr, result.error.message, built));
    }
    const wasmBytes = new Uint8Array(result.binary);
    let module: WebAssembly.Module;
    try {
      module = await WebAssembly.compile(wasmBytes);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new Error(`El WebAssembly generado no es válido: ${detail}`);
    }
    const compiled: CompiledWrun = {
      meta: built.meta,
      module,
      wasmBytes,
    };
    setCachedWrun(normalized, compiled);
    return compiled;
  })();

  inflight.set(normalized, promise);
  try {
    return await promise;
  } finally {
    inflight.delete(normalized);
  }
}
