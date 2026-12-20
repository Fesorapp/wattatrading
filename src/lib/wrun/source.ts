/**
 * Lectura de declaraciones de un script wrun-ts.
 *
 * El script se escribe como un único archivo AssemblyScript (sintaxis
 * TypeScript) con declaraciones `param(...)` y `output(...)` arriba. Aquí se
 * extraen esas declaraciones para generar los accesores `p_*`, `out_*` y la
 * información de dibujo, y se dejan en blanco en el código (conservando las
 * líneas) antes de compilarlo junto al kit.
 */

export type WrunParamKind = "number" | "int" | "bool" | "choice";

export interface WrunParamDef {
  name: string;
  kind: WrunParamKind;
  default: number | boolean;
  min?: number;
  max?: number;
  description?: string;
  label?: string;
  /** Opciones de un param.choice; el default es el índice de la opción elegida. */
  choices?: string[];
}

export interface WrunOutputDef {
  name: string;
  title: string;
  color: string | null;
  width: number | null;
  /** Estilo declarado: line, histogram, stepline, dots, none… (none = solo datos). */
  plotStyle: string;
  /** Panel declarado: "overlay" sobre el precio o el identificador de un panel inferior. */
  panel: string;
  overlay: boolean;
}

export interface WrunStrategyDef {
  initialCapital: number;
  currency: string;
  commissionPercent: number;
  slippageBps: number;
  qtyType: "fixed" | "percentOfEquity" | "cash";
  qtyValue: number;
  pyramiding: number;
  allowEntryIn: "both" | "long" | "short";
  maxDrawdownPercent: number;
  processOrdersOnClose: boolean;
}

export interface WrunMeta {
  params: WrunParamDef[];
  outputs: WrunOutputDef[];
  strategy?: WrunStrategyDef;
}

export interface PreparedWrunSource {
  meta: WrunMeta;
  /** Código sin las declaraciones param/output/strategy (mismas líneas que el original). */
  code: string;
  hasOnStart: boolean;
  hasOnBar: boolean;
  hasStrategy: boolean;
  outputCount: number;
}

const IDENT_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
const MARKER_RE = /(^|\n)\s*\/\/\s*@lang=(wrun|wata)-ts\b/i;
const PLOT_STYLES = new Set([
  "line",
  "lines",
  "stepline",
  "histogram",
  "histogram_column",
  "columns",
  "area",
  "dots",
  "circles",
  "cross",
  "none",
]);

export const WRUN_LANG_MARKER = "//@lang=wrun-ts";

export function isWrunSource(source: string): boolean {
  return MARKER_RE.test(source) || /\bfunction\s+onBar\s*\(/.test(source);
}

interface RawDecl {
  kind: "param" | "output" | "input" | "strategy";
  fullName: string;
  start: number;
  end: number;
  line: number;
  argsText: string;
}

function countNewlines(text: string): number {
  let count = 0;
  for (let i = 0; i < text.length; i += 1) if (text[i] === "\n") count += 1;
  return count;
}

function skipString(source: string, start: number): number {
  const quote = source[start];
  let i = start + 1;
  while (i < source.length) {
    const ch = source[i];
    if (ch === "\\") {
      i += 2;
      continue;
    }
    if (ch === quote) return i + 1;
    i += 1;
  }
  return source.length;
}

function findMatchingParen(source: string, open: number): number {
  let depth = 0;
  let i = open;
  while (i < source.length) {
    const ch = source[i];
    const next = source[i + 1];
    if (ch === "/" && next === "/") {
      while (i < source.length && source[i] !== "\n") i += 1;
      continue;
    }
    if (ch === "/" && next === "*") {
      i += 2;
      while (i < source.length && !(source[i] === "*" && source[i + 1] === "/")) i += 1;
      i += 2;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      i = skipString(source, i);
      continue;
    }
    if (ch === "(") depth += 1;
    if (ch === ")") {
      depth -= 1;
      if (depth === 0) return i;
    }
    i += 1;
  }
  return -1;
}

function scanTopLevelDeclarations(source: string): RawDecl[] {
  const decls: RawDecl[] = [];
  const n = source.length;
  let i = 0;
  let line = 1;
  let braceDepth = 0;
  while (i < n) {
    const ch = source[i];
    const next = source[i + 1];
    if (ch === "\n") {
      line += 1;
      i += 1;
      continue;
    }
    if (ch === "/" && next === "/") {
      while (i < n && source[i] !== "\n") i += 1;
      continue;
    }
    if (ch === "/" && next === "*") {
      i += 2;
      while (i < n && !(source[i] === "*" && source[i + 1] === "/")) {
        if (source[i] === "\n") line += 1;
        i += 1;
      }
      i += 2;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      const end = skipString(source, i);
      line += countNewlines(source.slice(i, end));
      i = end;
      continue;
    }
    if (ch === "{") {
      braceDepth += 1;
      i += 1;
      continue;
    }
    if (ch === "}") {
      braceDepth = Math.max(0, braceDepth - 1);
      i += 1;
      continue;
    }
    if (braceDepth === 0 && /[A-Za-z_]/.test(ch)) {
      let j = i;
      while (j < n && /[A-Za-z0-9_.$]/.test(source[j])) j += 1;
      const word = source.slice(i, j);
      let k = j;
      while (k < n && (source[k] === " " || source[k] === "\t")) k += 1;
      const isDecl =
        (word === "param" ||
          word.startsWith("param.") ||
          word === "output" ||
          word === "input" ||
          word === "strategy") &&
        source[k] === "(";
      if (isDecl) {
        const close = findMatchingParen(source, k);
        if (close < 0) {
          throw new Error(`Línea ${line}: falta cerrar el paréntesis de ${word}(...).`);
        }
        decls.push({
          kind:
            word === "output"
              ? "output"
              : word === "input"
                ? "input"
                : word === "strategy"
                  ? "strategy"
                  : "param",
          fullName: word,
          start: i,
          end: close + 1,
          line,
          argsText: source.slice(k + 1, close),
        });
        line += countNewlines(source.slice(i, close + 1));
        i = close + 1;
        continue;
      }
      i = j;
      continue;
    }
    i += 1;
  }
  return decls;
}

function stripComments(text: string): string {
  let out = "";
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    const next = text[i + 1];
    if (ch === '"' || ch === "'" || ch === "`") {
      const end = skipString(text, i);
      out += text.slice(i, end);
      i = end;
      continue;
    }
    if (ch === "/" && next === "/") {
      while (i < text.length && text[i] !== "\n") i += 1;
      continue;
    }
    if (ch === "/" && next === "*") {
      i += 2;
      while (i < text.length && !(text[i] === "*" && text[i + 1] === "/")) i += 1;
      i += 2;
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

function splitTopLevel(text: string, separator = ","): string[] {
  const parts: string[] = [];
  let current = "";
  let paren = 0;
  let brace = 0;
  let bracket = 0;
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    const next = text[i + 1];
    if (ch === '"' || ch === "'" || ch === "`") {
      const end = skipString(text, i);
      current += text.slice(i, end);
      i = end;
      continue;
    }
    if (ch === "/" && next === "/") {
      while (i < text.length && text[i] !== "\n") i += 1;
      continue;
    }
    if (ch === "/" && next === "*") {
      i += 2;
      while (i < text.length && !(text[i] === "*" && text[i + 1] === "/")) i += 1;
      i += 2;
      continue;
    }
    if (ch === "(") paren += 1;
    if (ch === ")") paren -= 1;
    if (ch === "{") brace += 1;
    if (ch === "}") brace -= 1;
    if (ch === "[") bracket += 1;
    if (ch === "]") bracket -= 1;
    if (ch === separator && paren === 0 && brace === 0 && bracket === 0) {
      parts.push(current.trim());
      current = "";
      i += 1;
      continue;
    }
    current += ch;
    i += 1;
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

function parseStringLiteral(text: string): string | null {
  const trimmed = text.trim();
  if (trimmed.length < 2) return null;
  const quote = trimmed[0];
  if (quote !== '"' && quote !== "'" && quote !== "`") return null;
  if (trimmed[trimmed.length - 1] !== quote) return null;
  const inner = trimmed.slice(1, -1);
  let out = "";
  for (let i = 0; i < inner.length; i += 1) {
    const ch = inner[i];
    if (ch === "\\" && i + 1 < inner.length) {
      const esc = inner[i + 1];
      if (esc === "n") out += "\n";
      else if (esc === "t") out += "\t";
      else out += esc;
      i += 1;
    } else {
      out += ch;
    }
  }
  return out;
}

function parseAtom(raw: string): unknown {
  const text = stripComments(raw).trim();
  if (!text) return undefined;
  const str = parseStringLiteral(text);
  if (str !== null) return str;
  if (text === "true") return true;
  if (text === "false") return false;
  if (/^-?\d+(\.\d+)?$/.test(text)) return Number(text);
  if (text.startsWith("[") && text.endsWith("]")) {
    const body = text.slice(1, -1);
    return splitTopLevel(body).map((part) => parseAtom(part));
  }
  if (text.startsWith("{") && text.endsWith("}")) {
    const body = text.slice(1, -1);
    const object: Record<string, unknown> = {};
    for (const part of splitTopLevel(body)) {
      let colon = -1;
      let quote: string | null = null;
      let i = 0;
      while (i < part.length) {
        const ch = part[i];
        if (quote) {
          if (ch === "\\") i += 2;
          else if (ch === quote) quote = null;
          else i += 1;
          continue;
        }
        if (ch === '"' || ch === "'" || ch === "`") {
          quote = ch;
          i += 1;
          continue;
        }
        if (ch === ":") {
          colon = i;
          break;
        }
        i += 1;
      }
      if (colon < 0) {
        const key = textKey(part);
        if (key) object[key] = true;
        continue;
      }
      const key = textKey(part.slice(0, colon));
      if (!key) continue;
      object[key] = parseAtom(part.slice(colon + 1));
    }
    return object;
  }
  return text;
}

function textKey(raw: string): string | null {
  const text = raw.trim();
  if (!text) return null;
  const str = parseStringLiteral(text);
  return str ?? (/^[A-Za-z_][A-Za-z0-9_]*$/.test(text) ? text : null);
}

function normalizeColor(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed.toUpperCase();
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    const [, r, g, b] = trimmed;
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  return null;
}

function asNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function parseParamDecl(decl: RawDecl): WrunParamDef {
  const args = splitTopLevel(decl.argsText);
  const name = parseStringLiteral(args[0] ?? "");
  if (!name || !IDENT_RE.test(name)) {
    throw new Error(
      `Línea ${decl.line}: param("nombre", valor) necesita un nombre válido (letras, números y _).`,
    );
  }
  if (decl.fullName === "param.choice") {
    const rawChoices = args[1] ? parseAtom(args[1]) : null;
    if (!Array.isArray(rawChoices) || rawChoices.length === 0) {
      throw new Error(
        `Línea ${decl.line}: param.choice("${name}", ["A", "B"], "A") necesita una lista de opciones.`,
      );
    }
    const choices: string[] = [];
    for (const choice of rawChoices) {
      if (typeof choice !== "string" || !choice.trim()) {
        throw new Error(
          `Línea ${decl.line}: las opciones de param.choice("${name}", ...) deben ser textos.`,
        );
      }
      if (choices.length >= 16) break;
      choices.push(choice.trim().slice(0, 40));
    }
    const fallbackText = parseStringLiteral(args[2] ?? "");
    const defaultIndex = fallbackText !== null ? Math.max(0, choices.indexOf(fallbackText)) : 0;
    return { name, kind: "choice", default: defaultIndex, choices };
  }
  if (args.length < 2) {
    throw new Error(`Línea ${decl.line}: a ${decl.fullName}("${name}", valor) le falta el valor por defecto.`);
  }
  const fallback = parseAtom(args[1]);
  const kind: WrunParamKind =
    decl.fullName === "param.bool" ? "bool" : decl.fullName === "param.int" ? "int" : "number";
  if (typeof fallback !== "number" && typeof fallback !== "boolean") {
    throw new Error(
      `Línea ${decl.line}: el parámetro "${name}" debe tener un número o true/false por defecto.`,
    );
  }
  if (kind === "bool" && typeof fallback !== "boolean") {
    throw new Error(`Línea ${decl.line}: ${decl.fullName}("${name}", ...) espera true o false.`);
  }
  if (kind !== "bool" && typeof fallback !== "number") {
    throw new Error(`Línea ${decl.line}: ${decl.fullName}("${name}", ...) espera un número.`);
  }
  const options = (args[2] ? parseAtom(args[2]) : {}) as Record<string, unknown>;
  const def: WrunParamDef = { name, kind, default: fallback };
  if (options && typeof options === "object") {
    const min = asNumber(options.min);
    const max = asNumber(options.max);
    if (min !== undefined) def.min = min;
    if (max !== undefined) def.max = max;
    if (typeof options.description === "string") def.description = options.description;
    if (typeof options.label === "string") def.label = options.label;
  }
  return def;
}

function parseOutputDecl(decl: RawDecl): WrunOutputDef {
  const args = splitTopLevel(decl.argsText);
  const name = parseStringLiteral(args[0] ?? "");
  if (!name || !IDENT_RE.test(name)) {
    throw new Error(
      `Línea ${decl.line}: output("nombre", line, overlay, { ... }) necesita un nombre válido.`,
    );
  }
  let options: Record<string, unknown> = {};
  const positional: string[] = [];
  for (const arg of args.slice(1)) {
    const trimmed = arg.trim();
    if (!trimmed) continue;
    if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
      const parsed = parseAtom(trimmed);
      if (parsed && typeof parsed === "object") options = parsed as Record<string, unknown>;
    } else {
      positional.push(stripComments(trimmed).trim());
    }
  }
  const plotStyle = positional.length >= 1 && positional[0] ? positional[0].toLowerCase() : "line";
  const panelToken = positional.length >= 2 ? positional[1] : "";
  const overlay = !panelToken || panelToken === "overlay" || panelToken === "main";
  const panel = overlay ? "overlay" : panelToken;
  const title =
    typeof options.description === "string" && options.description.trim()
      ? options.description.trim()
      : typeof options.label === "string" && options.label.trim()
        ? options.label.trim()
        : name;
  return {
    name,
    title,
    color: normalizeColor(options.color),
    width: asNumber(options.width) ?? null,
    plotStyle,
    panel,
    overlay,
  };
}

function parseStrategyDecl(decl: RawDecl): WrunStrategyDef {
  const args = splitTopLevel(decl.argsText);
  let options: Record<string, unknown> = {};
  if (args.length > 0 && args[0]) {
    const parsed = parseAtom(args[0]);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      options = parsed as Record<string, unknown>;
    }
  }
  const bounded = (key: string, fallback: number, min: number, max: number): number => {
    const value = asNumber(options[key]);
    if (value === undefined) return fallback;
    return Math.min(max, Math.max(min, value));
  };
  const qtyRaw = typeof options.qtyType === "string" ? options.qtyType : "percentOfEquity";
  const qtyType: WrunStrategyDef["qtyType"] =
    qtyRaw === "fixed" || qtyRaw === "cash" ? qtyRaw : "percentOfEquity";
  const allowRaw = typeof options.allowEntryIn === "string" ? options.allowEntryIn : "both";
  const allowEntryIn: WrunStrategyDef["allowEntryIn"] =
    allowRaw === "long" || allowRaw === "short" ? allowRaw : "both";
  return {
    initialCapital: bounded("initialCapital", 10000, 1, 1e12),
    currency:
      typeof options.currency === "string" && options.currency.trim()
        ? options.currency.trim().slice(0, 8)
        : "USD",
    commissionPercent: bounded("commissionPercent", 0, 0, 10),
    slippageBps: bounded("slippageBps", 0, 0, 1000),
    qtyType,
    qtyValue: bounded("qtyValue", 100, 0.000001, 1e12),
    pyramiding: Math.round(bounded("pyramiding", 1, 1, 20)),
    allowEntryIn,
    maxDrawdownPercent: bounded("maxDrawdownPercent", 0, 0, 100),
    processOrdersOnClose: options.processOrdersOnClose === true,
  };
}

export function parseWrunSource(source: string): PreparedWrunSource {
  const normalized = source.replace(/\r\n?/g, "\n");
  const trimmed = normalized.trim();
  if (!trimmed) throw new Error("El script está vacío.");
  const decls = scanTopLevelDeclarations(normalized);
  const params: WrunParamDef[] = [];
  const outputs: WrunOutputDef[] = [];
  const paramNames = new Set<string>();
  const outputNames = new Set<string>();
  let strategy: WrunStrategyDef | undefined;
  for (const decl of decls) {
    if (decl.kind === "input") {
      throw new Error(
        `Línea ${decl.line}: input(...) (datos externos) todavía no está soportado; usa bar.open(), bar.high(), bar.low(), bar.close() y bar.volume().`,
      );
    }
    if (decl.kind === "strategy") {
      if (strategy) {
        throw new Error(`Línea ${decl.line}: la declaración strategy(...) está repetida.`);
      }
      strategy = parseStrategyDecl(decl);
      continue;
    }
    if (decl.kind === "param") {
      if (!decl.fullName.startsWith("param")) continue;
      if (
        !["param", "param.int", "param.number", "param.float", "param.bool", "param.choice"].includes(
          decl.fullName,
        )
      ) {
        throw new Error(
          `Línea ${decl.line}: ${decl.fullName}(...) no está soportado todavía; usa param, param.int, param.number, param.bool o param.choice.`,
        );
      }
      const def = parseParamDecl(decl);
      if (paramNames.has(def.name)) {
        throw new Error(`Línea ${decl.line}: el parámetro "${def.name}" está repetido.`);
      }
      paramNames.add(def.name);
      params.push(def);
      continue;
    }
    const out = parseOutputDecl(decl);
    if (outputNames.has(out.name)) {
      throw new Error(`Línea ${decl.line}: el output "${out.name}" está repetido.`);
    }
    outputNames.add(out.name);
    outputs.push(out);
  }
  if (outputs.length === 0 && !strategy) {
    throw new Error("Declara al menos un output(...) para dibujar una serie.");
  }
  if (outputs.length > 8) {
    throw new Error("Un script puede declarar como máximo 8 output(...).");
  }
  if (params.length > 16) {
    throw new Error("Un script puede declarar como máximo 16 param(...).");
  }

  let code = normalized;
  for (const decl of [...decls].sort((a, b) => b.start - a.start)) {
    const blank = normalized.slice(decl.start, decl.end).replace(/[^\n]/g, " ");
    code = code.slice(0, decl.start) + blank + code.slice(decl.end);
  }
  const hasOnStart = /\bfunction\s+onStart\s*\(/.test(code);
  const hasOnBar = /\bfunction\s+onBar\s*\(/.test(code);
  const usesInput = /(^|\n)\s*in_[A-Za-z0-9_]+\s*\(/.test(stripComments(code));
  if (usesInput) {
    throw new Error("Los accesores in_*() de datos externos todavía no están soportados en WATATRADING.");
  }
  return {
    meta: { params, outputs, ...(strategy ? { strategy } : {}) },
    code,
    hasOnStart,
    hasOnBar,
    hasStrategy: Boolean(strategy),
    outputCount: outputs.length,
  };
}

export { PLOT_STYLES, splitTopLevel, stripComments };
