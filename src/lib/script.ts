import type { ChartBar } from "@/lib/chartTime";
import {
  emaSeries,
  highestSeries,
  lowestSeries,
  rsiSeries,
  smaSeries,
  stdevSeries,
  type SeriesValues,
} from "@/lib/indicators";

/**
 * Mini-lenguaje de scripts de Wattatrading (no es Pine Script): asignaciones,
 * plot(...) y funciones sobre series. Se interpreta de forma segura, sin eval.
 */

export const SCRIPT_COLORS = [
  "#3B82F6",
  "#F59E0B",
  "#A78BFA",
  "#22D3EE",
  "#F472B6",
  "#22C55E",
  "#FB923C",
  "#E879F9",
];

export const SCRIPT_TEMPLATE = `// Ejemplo: cruce de medias
rapida = ema(close, 9)
lenta = ema(close, 21)
plot("EMA rápida", rapida)
plot("EMA lenta", lenta)`;

export interface ScriptPlot {
  title: string;
  values: SeriesValues;
}

export interface ScriptResult {
  plots: ScriptPlot[];
}

type Value = number | SeriesValues;

type Expr =
  | { type: "num"; value: number; line: number }
  | { type: "str"; value: string; line: number }
  | { type: "var"; name: string; line: number }
  | { type: "unary"; op: "-" | "+"; arg: Expr; line: number }
  | { type: "binary"; op: "+" | "-" | "*" | "/"; left: Expr; right: Expr; line: number }
  | { type: "call"; name: string; args: Expr[]; line: number };

type Statement =
  | { type: "assign"; name: string; expr: Expr; line: number }
  | { type: "plot"; title: string | null; expr: Expr; line: number };

interface Token {
  type: "num" | "ident" | "str" | "op" | "punct" | "sep" | "eof";
  value: string;
  num?: number;
  line: number;
}

const BASE_SERIES = ["open", "high", "low", "close", "volume", "hl2", "hlc3", "ohlc4"];
const RESERVED = new Set([...BASE_SERIES, "plot"]);
const FUNCTIONS = new Set([
  "sma",
  "ema",
  "rsi",
  "stdev",
  "highest",
  "lowest",
  "change",
  "shift",
  "abs",
  "sqrt",
  "max",
  "min",
]);

function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  let line = 1;
  let i = 0;
  while (i < source.length) {
    const ch = source[i];
    if (ch === " " || ch === "\t" || ch === "\r") {
      i += 1;
      continue;
    }
    if (ch === "\n") {
      tokens.push({ type: "sep", value: "\n", line });
      line += 1;
      i += 1;
      continue;
    }
    if (ch === "/" && source[i + 1] === "/") {
      while (i < source.length && source[i] !== "\n") i += 1;
      continue;
    }
    if (ch === ";") {
      tokens.push({ type: "sep", value: ";", line });
      i += 1;
      continue;
    }
    if (ch === '"' || ch === "'") {
      const quote = ch;
      let value = "";
      let closed = false;
      i += 1;
      while (i < source.length) {
        const current = source[i];
        if (current === "\\" && i + 1 < source.length) {
          value += source[i + 1];
          i += 2;
          continue;
        }
        if (current === quote) {
          closed = true;
          i += 1;
          break;
        }
        if (current === "\n") break;
        value += current;
        i += 1;
      }
      if (!closed) throw new Error(`Línea ${line}: texto entre comillas sin cerrar.`);
      tokens.push({ type: "str", value, line });
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let raw = "";
      let dots = 0;
      while (i < source.length && /[0-9.]/.test(source[i])) {
        if (source[i] === ".") dots += 1;
        raw += source[i];
        i += 1;
      }
      const num = Number(raw);
      if (dots > 1 || !Number.isFinite(num)) {
        throw new Error(`Línea ${line}: número no válido «${raw}».`);
      }
      tokens.push({ type: "num", value: raw, num, line });
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      let name = "";
      while (i < source.length && /[A-Za-z0-9_]/.test(source[i])) {
        name += source[i];
        i += 1;
      }
      tokens.push({ type: "ident", value: name, line });
      continue;
    }
    if ("+-*/".includes(ch)) {
      tokens.push({ type: "op", value: ch, line });
      i += 1;
      continue;
    }
    if ("(),=".includes(ch)) {
      tokens.push({ type: "punct", value: ch, line });
      i += 1;
      continue;
    }
    throw new Error(`Línea ${line}: carácter no reconocido «${ch}».`);
  }
  tokens.push({ type: "eof", value: "", line });
  return tokens;
}

class Parser {
  private index = 0;
  private readonly tokens: Token[];

  constructor(tokens: Token[]) {
    this.tokens = tokens;
  }

  private peek(): Token {
    return this.tokens[this.index];
  }

  private next(): Token {
    return this.tokens[this.index++];
  }

  private isPunct(value: string): boolean {
    const token = this.peek();
    return token.type === "punct" && token.value === value;
  }

  private expectPunct(value: string): void {
    const token = this.peek();
    if (token.type !== "punct" || token.value !== value) {
      throw new Error(`Línea ${token.line}: se esperaba «${value}».`);
    }
    this.next();
  }

  parseProgram(): Statement[] {
    const statements: Statement[] = [];
    this.skipSeparators();
    while (this.peek().type !== "eof") {
      statements.push(this.parseStatement());
      const token = this.peek();
      if (token.type !== "sep" && token.type !== "eof") {
        throw new Error(
          `Línea ${token.line}: falta un salto de línea antes de «${token.value}».`,
        );
      }
      this.skipSeparators();
    }
    return statements;
  }

  private skipSeparators(): void {
    while (this.peek().type === "sep") this.next();
  }

  private parseStatement(): Statement {
    const token = this.peek();
    if (token.type !== "ident") {
      throw new Error(
        `Línea ${token.line}: cada línea debe ser «nombre = expresión» o «plot(...)».`,
      );
    }
    const after = this.tokens[this.index + 1];
    if (after && after.type === "punct" && after.value === "=") {
      const name = this.next().value;
      this.next();
      if (RESERVED.has(name)) {
        throw new Error(`Línea ${token.line}: «${name}» es un nombre reservado.`);
      }
      if (FUNCTIONS.has(name)) {
        throw new Error(`Línea ${token.line}: «${name}» es una función y no se puede usar como variable.`);
      }
      const expr = this.parseExpr();
      return { type: "assign", name, expr, line: token.line };
    }
    if (token.value === "plot" && after && after.type === "punct" && after.value === "(") {
      this.next();
      this.expectPunct("(");
      const args: Expr[] = [];
      if (!this.isPunct(")")) {
        args.push(this.parseExpr());
        while (this.isPunct(",")) {
          this.next();
          args.push(this.parseExpr());
        }
      }
      this.expectPunct(")");
      if (args.length === 0 || args.length > 2) {
        throw new Error(`Línea ${token.line}: plot admite plot(expresión) o plot("título", expresión).`);
      }
      if (args[0].type === "str") {
        if (args.length !== 2) {
          throw new Error(`Línea ${token.line}: falta la expresión que dibujar en plot("título", expresión).`);
        }
        const title = (args[0] as { value: string }).value.trim() || null;
        return { type: "plot", title, expr: args[1], line: token.line };
      }
      if (args.length === 2 && args[1].type === "str") {
        return {
          type: "plot",
          title: (args[1] as { value: string }).value.trim() || null,
          expr: args[0],
          line: token.line,
        };
      }
      if (args.length !== 1) {
        throw new Error(`Línea ${token.line}: el título de plot debe ir entre comillas.`);
      }
      return { type: "plot", title: null, expr: args[0], line: token.line };
    }
    throw new Error(
      `Línea ${token.line}: cada línea debe ser «nombre = expresión» o «plot(...)».`,
    );
  }

  private parseExpr(): Expr {
    let left = this.parseTerm();
    while (this.peek().type === "op" && (this.peek().value === "+" || this.peek().value === "-")) {
      const op = this.next();
      const right = this.parseTerm();
      left = { type: "binary", op: op.value as "+" | "-", left, right, line: op.line };
    }
    return left;
  }

  private parseTerm(): Expr {
    let left = this.parseUnary();
    while (this.peek().type === "op" && (this.peek().value === "*" || this.peek().value === "/")) {
      const op = this.next();
      const right = this.parseUnary();
      left = { type: "binary", op: op.value as "*" | "/", left, right, line: op.line };
    }
    return left;
  }

  private parseUnary(): Expr {
    const token = this.peek();
    if (token.type === "op" && (token.value === "-" || token.value === "+")) {
      this.next();
      return {
        type: "unary",
        op: token.value as "-" | "+",
        arg: this.parseUnary(),
        line: token.line,
      };
    }
    return this.parsePrimary();
  }

  private parsePrimary(): Expr {
    const token = this.next();
    if (token.type === "num") {
      return { type: "num", value: token.num as number, line: token.line };
    }
    if (token.type === "str") {
      return { type: "str", value: token.value, line: token.line };
    }
    if (token.type === "ident") {
      if (this.isPunct("(")) {
        this.next();
        const args: Expr[] = [];
        if (!this.isPunct(")")) {
          args.push(this.parseExpr());
          while (this.isPunct(",")) {
            this.next();
            args.push(this.parseExpr());
          }
        }
        this.expectPunct(")");
        return { type: "call", name: token.value, args, line: token.line };
      }
      return { type: "var", name: token.value, line: token.line };
    }
    if (token.type === "punct" && token.value === "(") {
      const expr = this.parseExpr();
      this.expectPunct(")");
      return expr;
    }
    throw new Error(`Línea ${token.line}: expresión incompleta.`);
  }
}

function asSeries(value: Value, length: number): SeriesValues {
  if (typeof value === "number") {
    return new Array<number | null>(length).fill(value);
  }
  return value.length === length ? value : [...value, ...new Array<number | null>(length - value.length).fill(null)].slice(0, length);
}

function asPeriod(value: Value, fn: string): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 1) {
    throw new Error(`La función ${fn} necesita un periodo numérico mayor o igual que 1.`);
  }
  return Math.floor(value);
}

function mapUnary(value: Value, fn: (input: number) => number): Value {
  if (typeof value === "number") {
    const result = fn(value);
    return Number.isFinite(result) ? result : 0;
  }
  return value.map((input) => {
    if (input == null) return null;
    const result = fn(input);
    return Number.isFinite(result) ? result : null;
  });
}

function mapBinary(
  left: Value,
  right: Value,
  length: number,
  fn: (a: number, b: number) => number | null,
): Value {
  if (typeof left === "number" && typeof right === "number") {
    const result = fn(left, right);
    if (result == null || !Number.isFinite(result)) {
      throw new Error("Operación no válida (división entre cero o raíz negativa).");
    }
    return result;
  }
  const out = new Array<number | null>(length).fill(null);
  for (let i = 0; i < length; i += 1) {
    const a = typeof left === "number" ? left : left[i];
    const b = typeof right === "number" ? right : right[i];
    if (a == null || b == null) continue;
    const result = fn(a, b);
    out[i] = result != null && Number.isFinite(result) ? result : null;
  }
  return out;
}

function evaluateFunction(name: string, rawArgs: Value[], length: number, line: number): Value {
  if (!FUNCTIONS.has(name)) {
    throw new Error(`Línea ${line}: función desconocida «${name}».`);
  }
  const expectArgs = (min: number, max: number) => {
    if (rawArgs.length < min || rawArgs.length > max) {
      throw new Error(
        `Línea ${line}: ${name}() espera ${min === max ? min : `${min}–${max}`} argumento(s).`,
      );
    }
  };
  switch (name) {
    case "sma":
    case "ema":
    case "rsi":
    case "stdev":
    case "highest":
    case "lowest": {
      expectArgs(2, 2);
      const series = asSeries(rawArgs[0], length);
      const period = asPeriod(rawArgs[1], name);
      if (name === "sma") return smaSeries(series, period);
      if (name === "ema") return emaSeries(series, period);
      if (name === "rsi") return rsiSeries(series, period);
      if (name === "stdev") return stdevSeries(series, period);
      if (name === "highest") return highestSeries(series, period);
      return lowestSeries(series, period);
    }
    case "change":
    case "shift": {
      expectArgs(1, 2);
      const series = asSeries(rawArgs[0], length);
      const offset = rawArgs.length === 2 ? asPeriod(rawArgs[1], name) : 1;
      if (name === "shift" && rawArgs.length === 2 && offset < 0) {
        throw new Error(`Línea ${line}: el desplazamiento no puede ser negativo.`);
      }
      const out = new Array<number | null>(length).fill(null);
      for (let i = offset; i < length; i += 1) {
        const current = series[i];
        const previous = series[i - offset];
        if (current == null || previous == null) continue;
        out[i] = name === "change" ? current - previous : previous;
      }
      return out;
    }
    case "abs":
    case "sqrt": {
      expectArgs(1, 1);
      if (name === "sqrt") {
        const value = rawArgs[0];
        if (typeof value === "number" && value < 0) {
          throw new Error(`Línea ${line}: sqrt() de un número negativo.`);
        }
        return mapUnary(value, (input) => (input >= 0 ? Math.sqrt(input) : Number.NaN));
      }
      return mapUnary(rawArgs[0], Math.abs);
    }
    case "max":
    case "min": {
      expectArgs(2, 2);
      return mapBinary(rawArgs[0], rawArgs[1], length, (a, b) =>
        name === "max" ? Math.max(a, b) : Math.min(a, b),
      );
    }
  }
  throw new Error(`Línea ${line}: función desconocida «${name}».`);
}

function evaluate(expr: Expr, env: Map<string, Value>, length: number): Value {
  switch (expr.type) {
    case "num":
      return expr.value;
    case "str":
      throw new Error(`Línea ${expr.line}: texto inesperado en una expresión.`);
    case "var": {
      const value = env.get(expr.name);
      if (value === undefined) {
        throw new Error(`Línea ${expr.line}: variable desconocida «${expr.name}».`);
      }
      return value;
    }
    case "unary": {
      const value = evaluate(expr.arg, env, length);
      if (expr.op === "+") return value;
      return mapUnary(value, (input) => -input);
    }
    case "binary": {
      const left = evaluate(expr.left, env, length);
      const right = evaluate(expr.right, env, length);
      if (expr.op === "+") return mapBinary(left, right, length, (a, b) => a + b);
      if (expr.op === "-") return mapBinary(left, right, length, (a, b) => a - b);
      if (expr.op === "*") return mapBinary(left, right, length, (a, b) => a * b);
      return mapBinary(left, right, length, (a, b) => (b === 0 ? null : a / b));
    }
    case "call": {
      const args = expr.args.map((arg) => evaluate(arg, env, length));
      try {
        return evaluateFunction(expr.name, args, length, expr.line);
      } catch (error) {
        if (error instanceof Error && !error.message.startsWith("Línea ")) {
          throw new Error(`Línea ${expr.line}: ${error.message}`);
        }
        throw error;
      }
    }
  }
}

export function runScript(source: string, bars: ChartBar[]): ScriptResult {
  const trimmed = source.trim();
  if (!trimmed) throw new Error("El script está vacío.");
  const statements = new Parser(tokenize(source)).parseProgram();
  const length = bars.length;

  const open: SeriesValues = bars.map((bar) => bar.open);
  const high: SeriesValues = bars.map((bar) => bar.high);
  const low: SeriesValues = bars.map((bar) => bar.low);
  const close: SeriesValues = bars.map((bar) => bar.close);
  const volume: SeriesValues = bars.map((bar) => bar.volume);
  const hl2: SeriesValues = bars.map((bar) => (bar.high + bar.low) / 2);
  const hlc3: SeriesValues = bars.map((bar) => (bar.high + bar.low + bar.close) / 3);
  const ohlc4: SeriesValues = bars.map(
    (bar) => (bar.open + bar.high + bar.low + bar.close) / 4,
  );

  const env = new Map<string, Value>([
    ["open", open],
    ["high", high],
    ["low", low],
    ["close", close],
    ["volume", volume],
    ["hl2", hl2],
    ["hlc3", hlc3],
    ["ohlc4", ohlc4],
  ]);

  const plots: ScriptPlot[] = [];
  for (const statement of statements) {
    if (statement.type === "assign") {
      env.set(statement.name, evaluate(statement.expr, env, length));
      continue;
    }
    if (plots.length >= 8) {
      throw new Error("Un script puede dibujar como máximo 8 plot(...).");
    }
    const value = evaluate(statement.expr, env, length);
    const values = typeof value === "number"
      ? new Array<number | null>(length).fill(value)
      : value;
    plots.push({
      title: statement.title ?? `Serie ${plots.length + 1}`,
      values,
    });
  }

  if (plots.length === 0) {
    throw new Error("Añade al menos un plot(...) para dibujar una línea.");
  }
  return { plots };
}
