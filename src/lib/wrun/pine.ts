/**
 * Conversor de un subconjunto de Pine Script (open source) a wrun-ts.
 *
 * No ejecuta Pine ni pretende cubrir todo el lenguaje: traduce los patrones
 * habituales de indicadores comunitarios (input.*, asignaciones con ta.*,
 * plot/hline y color.*) a un script wrun-ts compilable, y devuelve avisos por
 * cada construcción que se queda fuera.
 */
import { splitTopLevel, WRUN_LANG_MARKER } from "./source";

export interface PineConversion {
  source: string;
  title: string;
  overlay: boolean;
  warnings: string[];
}

const SERIES_MAP: Record<string, string> = {
  open: "bar.open()",
  high: "bar.high()",
  low: "bar.low()",
  close: "bar.close()",
  volume: "bar.volume()",
  time: "bar.time()",
  hl2: "(bar.high() + bar.low()) / 2.0",
  hlc3: "(bar.high() + bar.low() + bar.close()) / 3.0",
  ohlc4: "(bar.open() + bar.high() + bar.low() + bar.close()) / 4.0",
};

const COLOR_MAP: Record<string, string> = {
  blue: "#3B82F6",
  red: "#EF4444",
  green: "#22C55E",
  orange: "#F59E0B",
  yellow: "#EAB308",
  purple: "#A855F7",
  lime: "#A3E635",
  teal: "#14B8A6",
  aqua: "#22D3EE",
  fuchsia: "#F472B6",
  white: "#FFFFFF",
  gray: "#94A3B8",
  silver: "#CBD5E1",
  black: "#0B0F1A",
  navy: "#1D4ED8",
  maroon: "#B91C1C",
  olive: "#84CC16",
};

const UNSUPPORTED_PATTERNS: Array<{ re: RegExp; note: string }> = [
  { re: /\brequest\.security\b|\brequest\.security_lower_tf\b/, note: "request.security() (datos de otro activo/intervalo)" },
  { re: /\bstrategy\./, note: "órdenes y backtest de strategy.*" },
  { re: /\b(plotshape|plotchar|plotarrow|plotcandle|plotbar)\s*\(/, note: "plotshape/plotchar y dibujos especiales" },
  { re: /\b(label|box|table|line|polyline)\./, note: "objetos gráficos (label/box/table/line)" },
  { re: /\balert(condition)?\s*\(/, note: "alertas (alert/alertcondition)" },
  { re: /\bbgcolor\s*\(|\bbarcolor\s*\(|\bfill\s*\(/, note: "colores de fondo/vela y fill()" },
  { re: /\bfor\s+|\bwhile\s+|\bswitch\s+|\bif\s+.*\n\s+/, note: "bucles y estructuras de control complejas" },
];

interface Instance {
  varName: string;
  className: string;
  moduleInit: string;
  startInit: string;
}

interface ConvertContext {
  warnings: string[];
  instances: Instance[];
  inputs: Map<string, string>;
  constants: Map<string, string>;
  outputs: string[];
  bars: string[];
}

function newInstance(
  ctx: ConvertContext,
  className: string,
  moduleInit: string,
  startInit: string,
): string {
  const varName = `_t${ctx.instances.length + 1}`;
  ctx.instances.push({ varName, className, moduleInit, startInit });
  return varName;
}

function skipStringText(text: string, start: number): number {
  const quote = text[start];
  let i = start + 1;
  while (i < text.length) {
    if (text[i] === "\\") {
      i += 2;
      continue;
    }
    if (text[i] === quote) return i + 1;
    i += 1;
  }
  return text.length;
}

/** Reemplaza `ta.*(...)` de dentro a fuera, respetando cadenas y paréntesis. */
function replaceTaCalls(
  text: string,
  ctx: ConvertContext,
  depth = 0,
): string {
  if (depth > 12) return text;
  let out = "";
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '"' || ch === "'") {
      const end = skipStringText(text, i);
      out += text.slice(i, end);
      i = end;
      continue;
    }
    if (text.startsWith("ta.", i) && (i === 0 || !/[A-Za-z0-9_]/.test(text[i - 1]))) {
      let j = i + 3;
      while (j < text.length && /[A-Za-z0-9_]/.test(text[j])) j += 1;
      const fn = text.slice(i, j);
      let k = j;
      while (k < text.length && /\s/.test(text[k])) k += 1;
      if (text[k] === "(") {
        let level = 0;
        let end = k;
        while (end < text.length) {
          const c = text[end];
          if (c === '"' || c === "'") {
            end = skipStringText(text, end);
            continue;
          }
          if (c === "(") level += 1;
          if (c === ")") {
            level -= 1;
            if (level === 0) break;
          }
          end += 1;
        }
        const argsRaw = text.slice(k + 1, end);
        const converted = convertTaCall(fn, argsRaw, ctx, depth + 1);
        out += converted;
        i = end + 1;
        continue;
      }
    }
    out += ch;
    i += 1;
  }
  return out;
}

function convertTaCall(
  fn: string,
  argsRaw: string,
  ctx: ConvertContext,
  depth: number,
): string {
  const args = splitTopLevel(argsRaw).map((arg) => arg.trim());
  const convert = (value: string | undefined) =>
    convertPineExpr(value ?? "close", ctx, depth + 1);
  const lengthRaw = args[1] ?? "1";
  const lengthExpr = convert(lengthRaw);
  const lengthCtor = /^\d+$/.test(lengthRaw.trim())
    ? lengthRaw.trim()
    : `i32(${lengthExpr})`;

  const simple = (className: string, updateArgs: string, moduleInit: string): string => {
    const varName = newInstance(
      ctx,
      className,
      moduleInit,
      `new ${className}(${lengthCtor})`,
    );
    return `${varName}.update(${updateArgs})`;
  };

  switch (fn) {
    case "ta.sma":
      return simple("Sma", convert(args[0]), "new Sma(2)");
    case "ta.ema":
      return simple("Ema", convert(args[0]), "new Ema(2)");
    case "ta.rma":
      return simple("Rma", convert(args[0]), "new Rma(2)");
    case "ta.wma":
      return simple("Wma", convert(args[0]), "new Wma(2)");
    case "ta.hma":
      return simple("Hma", convert(args[0]), "new Hma(2)");
    case "ta.vwma":
      return simple("Vwma", `${convert(args[0])}, bar.volume()`, "new Vwma(2)");
    case "ta.rsi":
      return simple("Rsi", convert(args[0]), "new Rsi(2)");
    case "ta.stdev":
      return simple("Stdev", convert(args[0]), "new Stdev(2)");
    case "ta.highest":
      return simple("Highest", convert(args[0]), "new Highest(2)");
    case "ta.lowest":
      return simple("Lowest", convert(args[0]), "new Lowest(2)");
    case "ta.change":
      return simple("Change", convert(args[0]), "new Change(1)");
    case "ta.mom":
      return simple("Mom", convert(args[0]), "new Mom(1)");
    case "ta.roc":
      return simple("Roc", convert(args[0]), "new Roc(1)");
    case "ta.atr": {
      const varName = newInstance(
        ctx,
        "Atr",
        "new Atr(2)",
        `new Atr(${lengthCtor})`,
      );
      return `${varName}.update(bar.high(), bar.low(), bar.close())`;
    }
    case "ta.tr": {
      const varName = newInstance(ctx, "Tr", "new Tr()", "new Tr()");
      return `${varName}.update(bar.high(), bar.low(), bar.close())`;
    }
    case "ta.cum": {
      const varName = newInstance(ctx, "Cum", "new Cum()", "new Cum()");
      return `${varName}.update(${convert(args[0])})`;
    }
    case "ta.fixnan": {
      const varName = newInstance(ctx, "Fixnan", "new Fixnan()", "new Fixnan()");
      return `${varName}.update(${convert(args[0])})`;
    }
    case "ta.crossover":
    case "ta.crossunder": {
      const varName = newInstance(ctx, "Cross", "new Cross()", "new Cross()");
      const a = convert(args[0]);
      const b = convert(args[1] ?? "close");
      const op = fn === "ta.crossover" ? ">" : "<";
      return `(${varName}.update(${a}, ${b}) ${op} 0 ? 1.0 : 0.0)`;
    }
    default:
      ctx.warnings.push(`${fn}(...) no está soportado por el conversor; se dejó tal cual.`);
      return `${fn}(${argsRaw})`;
  }
}

function replaceWords(
  text: string,
  ctx: ConvertContext,
): string {
  let out = "";
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '"' || ch === "'") {
      const end = skipStringText(text, i);
      out += text.slice(i, end);
      i = end;
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      let j = i;
      while (j < text.length && /[A-Za-z0-9_]/.test(text[j])) j += 1;
      const word = text.slice(i, j);
      const prev = i > 0 ? text[i - 1] : "";
      const next = text[j] ?? "";
      if (prev === "." || next === ".") {
        out += word;
      } else if (word === "and") {
        out += "&&";
      } else if (word === "or") {
        out += "||";
      } else if (word === "not") {
        out += "!";
      } else if (ctx.inputs.has(word)) {
        out += ctx.inputs.get(word);
      } else if (SERIES_MAP[word]) {
        out += SERIES_MAP[word];
      } else {
        out += word;
      }
      i = j;
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

function convertPineExpr(raw: string, ctx: ConvertContext, depth = 0): string {
  let text = raw.trim();
  if (!text) return "NaN";
  text = replaceTaCalls(text, ctx, depth);
  text = text.replace(/\bmath\.([A-Za-z_][A-Za-z0-9_]*)/g, "Math.$1");
  text = replaceWords(text, ctx);
  return text;
}

function namedArg(args: string[], key: string): string | null {
  for (const arg of args) {
    const match = new RegExp(`^${key}\\s*=\\s*(.+)$`, "s").exec(arg.trim());
    if (match) return match[1].trim();
  }
  return null;
}

function pineColor(raw: string | null, warnings: string[]): string | null {
  if (!raw) return null;
  const text = raw.trim();
  const hex = /^#([0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.exec(text);
  if (hex) return `#${hex[1].slice(0, 6).toUpperCase()}`;
  const named = /^color\.([A-Za-z_]+)$/.exec(text);
  if (named) {
    const mapped = COLOR_MAP[named[1].toLowerCase()];
    if (mapped) return mapped;
  }
  if (/^color\.new\s*\(/.test(text)) {
    warnings.push(`color.new(...) se aproximó con el color base (${text}).`);
    const inner = /^color\.new\s*\(\s*color\.([A-Za-z_]+)/.exec(text);
    if (inner) return COLOR_MAP[inner[1].toLowerCase()] ?? null;
  }
  return null;
}

function splitStatements(text: string): string[] {
  const statements: string[] = [];
  let current = "";
  let paren = 0;
  let bracket = 0;
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    const next = text[i + 1];
    if (ch === "\n") {
      if (paren === 0 && bracket === 0) {
        if (current.trim()) statements.push(current);
        current = "";
      } else {
        current += " ";
      }
      i += 1;
      continue;
    }
    if (ch === "/" && next === "/") {
      while (i < text.length && text[i] !== "\n") i += 1;
      continue;
    }
    if (ch === '"' || ch === "'") {
      const end = skipStringText(text, i);
      current += text.slice(i, end);
      i = end;
      continue;
    }
    if (ch === "(") paren += 1;
    if (ch === ")") paren -= 1;
    if (ch === "[") bracket += 1;
    if (ch === "]") bracket -= 1;
    current += ch;
    i += 1;
  }
  if (current.trim()) statements.push(current);
  return statements;
}

function sourceDefault(raw: string | null, warnings: string[]): string | null {
  if (!raw) return null;
  const text = raw.trim();
  if (SERIES_MAP[text]) return SERIES_MAP[text];
  warnings.push(`input.source(${text}) se fijó a close; los demás orígenes no son editables todavía.`);
  return "bar.close()";
}

export function convertPineToWrun(pine: string): PineConversion {
  const warnings: string[] = [];
  const clean = pine.replace(/\r\n?/g, "\n");
  const lines = clean.split("\n");
  const titleMatch = /\b(?:indicator|strategy)\s*\(\s*(?:"([^"]*)"|'([^']*)')/.exec(clean);
  let title = (titleMatch?.[1] ?? titleMatch?.[2] ?? "").trim() || "Indicador Pine";
  let overlay = true;
  const overlayMatch = /\b(?:indicator|strategy)\s*\([^)]*\boverlay\s*=\s*(true|false)/.exec(clean);
  if (overlayMatch) overlay = overlayMatch[1] === "true";
  if (/\bstrategy\s*\(/.test(clean)) {
    warnings.push("strategy(...) se convierte como indicador; las órdenes y el backtest no están soportados.");
  }
  if (/\boverlay\s*=\s*false\b/.test(clean)) {
    warnings.push("El indicador original iba en panel inferior; en WATATRADING las series se dibujan sobre el precio.");
  }

  const ctx: ConvertContext = {
    warnings,
    instances: [],
    inputs: new Map<string, string>(),
    constants: new Map<string, string>(),
    outputs: [],
    bars: [],
  };

  const bodyLines: string[] = [];
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    if (/^\/\/\s*@version\b/.test(line)) continue;
    if (/^(indicator|strategy)\s*\(/.test(line)) continue;

    const inputMatch =
      /^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*input(\.int|\.float|\.bool|\.source)?\s*\((.+)\)\s*$/.exec(
        line,
      );
    if (inputMatch) {
      const [, name, suffix, argsRaw] = inputMatch;
      const args = splitTopLevel(argsRaw);
      const defaultRaw = (args[0] ?? "").trim();
      const titleRaw = (args[1] ?? "").trim();
      const description = /^["']/.test(titleRaw) ? titleRaw.slice(1, -1) : undefined;
      if (suffix === ".source") {
        const src = sourceDefault(defaultRaw, warnings);
        if (src) ctx.inputs.set(name, src);
        continue;
      }
      const boolKind = suffix === ".bool" || /^(true|false)$/.test(defaultRaw);
      if (boolKind) {
        const defaultBool = defaultRaw === "true";
        ctx.inputs.set(name, `pb_${name}()`);
        ctx.outputs.unshift(
          `param.bool(${JSON.stringify(name)}, ${defaultBool}${description ? `, { description: ${JSON.stringify(description)} }` : ""});`,
        );
        continue;
      }
      if (!/^-?\d+(\.\d+)?$/.test(defaultRaw)) {
        warnings.push(`input de "${name}" tiene un valor por defecto no numérico; se usó 0.`);
      }
      const defaultNum = /^-?\d+(\.\d+)?$/.test(defaultRaw) ? defaultRaw : "0";
      const minRaw = namedArg(args, "minval");
      const maxRaw = namedArg(args, "maxval");
      const opts: string[] = [];
      if (minRaw && /^-?\d+(\.\d+)?$/.test(minRaw)) opts.push(`min: ${minRaw}`);
      if (maxRaw && /^-?\d+(\.\d+)?$/.test(maxRaw)) opts.push(`max: ${maxRaw}`);
      if (description) opts.push(`description: ${JSON.stringify(description)}`);
      const kindPrefix = suffix === ".int" ? ".int" : "";
      ctx.inputs.set(name, `p_${name}()`);
      ctx.outputs.unshift(
        `param${kindPrefix}(${JSON.stringify(name)}, ${defaultNum}${opts.length ? `, { ${opts.join(", ")} }` : ""});`,
      );
      continue;
    }

    const constMatch = /^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(-?\d+(?:\.\d+)?)\s*$/.exec(line);
    if (constMatch) {
      if (!ctx.inputs.has(constMatch[1])) {
        ctx.constants.set(constMatch[1], `const ${constMatch[1]} = ${constMatch[2]};`);
      }
      continue;
    }

    bodyLines.push(rawLine);
  }

  for (const unsupported of UNSUPPORTED_PATTERNS) {
    if (unsupported.re.test(clean)) {
      warnings.push(`Se ignora ${unsupported.note}: no está soportado por el conversor.`);
    }
  }

  const statements = splitStatements(bodyLines.join("\n"));
  let outputIndex = 0;
  const maxOutputs = 8;
  const declaredVars = new Set<string>();

  const addOutput = (
    titleText: string,
    colorRaw: string | null,
    widthRaw: string | null,
    expr: string | null,
  ): void => {
    if (outputIndex >= maxOutputs) {
      warnings.push(`Se omitió "${titleText}": el máximo de series por script es 8.`);
      return;
    }
    outputIndex += 1;
    const name = `linea${outputIndex}`;
    const color = pineColor(colorRaw, warnings);
    const width =
      widthRaw && /^\d+$/.test(widthRaw) ? Number(widthRaw) : null;
    const opts: string[] = [];
    if (color) opts.push(`color: ${JSON.stringify(color)}`);
    if (width) opts.push(`width: ${width}`);
    opts.push(`description: ${JSON.stringify(titleText || `Serie ${outputIndex}`)}`);
    ctx.outputs.push(
      `output(${JSON.stringify(name)}, line, ${overlay ? "overlay" : "lower"}, { ${opts.join(", ")} });`,
    );
    if (expr !== null) ctx.bars.push(`  out_${name}(${expr});`);
  };

  for (const statement of statements) {
    const text = statement.trim();
    if (!text) continue;
    if (/^(indicator|strategy|input|hline)\b/.test(text)) {
      if (/^hline\s*\(/.test(text)) {
        // se procesa abajo
      } else {
        continue;
      }
    }
    if (/^(bgcolor|barcolor|fill|plotshape|plotchar|plotarrow|alert|alertcondition)\s*\(/.test(text)) {
      continue;
    }
    if (/\bif\s*\(|\bif\s+[A-Za-z_]|\bfor\s+|\bwhile\s+|\bswitch\b|=>/.test(text)) {
      warnings.push(`Se omitió una estructura no soportada: ${text.slice(0, 70)}`);
      continue;
    }
    if (/^plot\s*\(/.test(text)) {
      const open = text.indexOf("(");
      const close = text.lastIndexOf(")");
      if (open < 0 || close <= open) continue;
      const args = splitTopLevel(text.slice(open + 1, close));
      const exprRaw = args[0] ?? "";
      const explicitTitle = namedArg(args, "title");
      let titleText = explicitTitle
        ? (explicitTitle.match(/^["'](.*)["']$/)?.[1] ?? explicitTitle)
        : "";
      if (!titleText && args[1] && /^["']/.test(args[1].trim())) {
        titleText = args[1].trim().replace(/^["']|["']$/g, "");
      }
      const colorRaw = namedArg(args, "color");
      const widthRaw = namedArg(args, "linewidth");
      const expr = convertPineExpr(exprRaw, ctx);
      addOutput(titleText || exprRaw.trim().slice(0, 40), colorRaw, widthRaw, expr);
      continue;
    }
    if (/^hline\s*\(/.test(text)) {
      const open = text.indexOf("(");
      const close = text.lastIndexOf(")");
      if (open < 0 || close <= open) continue;
      const args = splitTopLevel(text.slice(open + 1, close));
      const valueRaw = (args[0] ?? "0").trim();
      const titleRaw = namedArg(args, "title");
      const titleText = titleRaw
        ? titleRaw.replace(/^["']|["']$/g, "")
        : valueRaw;
      const expr = /^-?\d+(\.\d+)?$/.test(valueRaw)
        ? `${valueRaw.includes(".") ? valueRaw : `${valueRaw}.0`}`
        : convertPineExpr(valueRaw, ctx);
      addOutput(titleText, namedArg(args, "color"), null, expr);
      continue;
    }
    const assignMatch = /^([A-Za-z_][A-Za-z0-9_]*)\s*(=|:=)\s*(.+)$/.exec(text);
    if (assignMatch) {
      const [, name, op, rhs] = assignMatch;
      if (op === ":=") {
        warnings.push(`La reasignación "${name} := ..." no está soportada; se omitió.`);
        continue;
      }
      if (ctx.inputs.has(name) || ctx.constants.has(name)) continue;
      if (declaredVars.has(name)) {
        warnings.push(`"${name}" se asignó varias veces; se omitieron las reasignaciones.`);
        continue;
      }
      declaredVars.add(name);
      const expr = convertPineExpr(rhs, ctx);
      ctx.bars.push(`  let ${name} = ${expr};`);
      continue;
    }
    if (/^(plot|hline|indicator|strategy)\b/.test(text)) continue;
    // Expresión suelta (por ejemplo una llamada a función): se omite con aviso.
    if (!/^[)\]}]+$/.test(text)) {
      warnings.push(`Línea no convertida: ${text.slice(0, 70)}`);
    }
  }

  if (outputIndex === 0) {
    throw new Error(
      "No se encontró ningún plot(...) o hline(...) que se pueda convertir. Prueba con un indicador sencillo de medias, RSI o bandas.",
    );
  }

  const paramDecls = ctx.outputs.filter((line) => line.startsWith("param"));
  const outputDecls = ctx.outputs.filter((line) => line.startsWith("output"));
  const moduleLines: string[] = [
    WRUN_LANG_MARKER,
    "// Convertido desde Pine Script (subconjunto) por WATATRADING.",
    "",
    ...paramDecls,
    ...outputDecls,
    "",
    ...ctx.constants.values(),
    ...ctx.instances.map((inst) => `let ${inst.varName} = ${inst.moduleInit};`),
    "",
    "function onStart(): void {",
    ...ctx.instances.map((inst) => `  ${inst.varName} = ${inst.startInit};`),
    "}",
    "",
    "function onBar(): void {",
    ...ctx.bars,
    "}",
    "",
  ];

  return {
    source: moduleLines.join("\n"),
    title,
    overlay,
    warnings: [...new Set(warnings)],
  };
}
