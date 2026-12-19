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
rapida = ta.ema(close, 9)
lenta = ta.ema(close, 21)
plot(rapida, title="EMA rápida", color="#3B82F6")
plot(lenta, title="EMA lenta", color="#F59E0B")`;

export interface ScriptPlot {
  title: string;
  values: SeriesValues;
  /** Color hexadecimal opcional indicado en plot(..., color="#RRGGBB"). */
  color?: string;
}

export interface ScriptResult {
  plots: ScriptPlot[];
}

type Value = number | SeriesValues;

type UnaryOp = "-" | "+" | "not";
type BinaryOp =
  | "+"
  | "-"
  | "*"
  | "/"
  | ">"
  | "<"
  | ">="
  | "<="
  | "=="
  | "!="
  | "and"
  | "or";
const COMPARISON_OPS = new Set([">", "<", ">=", "<=", "==", "!="]);

type Expr =
  | { type: "num"; value: number; line: number }
  | { type: "str"; value: string; line: number }
  | { type: "var"; name: string; line: number }
  | { type: "unary"; op: UnaryOp; arg: Expr; line: number }
  | { type: "binary"; op: BinaryOp; left: Expr; right: Expr; line: number }
  | { type: "ternary"; cond: Expr; whenTrue: Expr; whenFalse: Expr; line: number }
  | { type: "call"; name: string; args: Expr[]; line: number };

type Statement =
  | { type: "assign"; name: string; expr: Expr; line: number }
  | { type: "plot"; title: string | null; color: string | null; expr: Expr; line: number };

interface Token {
  type: "num" | "ident" | "str" | "op" | "punct" | "sep" | "eof";
  value: string;
  num?: number;
  line: number;
}

const BASE_SERIES = ["open", "high", "low", "close", "volume", "hl2", "hlc3", "ohlc4"];
const RESERVED = new Set([...BASE_SERIES, "plot", "true", "false", "and", "or", "not"]);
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
  "round",
  "floor",
  "ceil",
  "log",
  "nz",
  "crossover",
  "crossunder",
]);

/** Alias con espacio de nombres al estilo Pine (ta.*, math.*). */
const FUNCTION_ALIASES: Record<string, string> = {
  "ta.sma": "sma",
  "ta.ema": "ema",
  "ta.rsi": "rsi",
  "ta.stdev": "stdev",
  "ta.highest": "highest",
  "ta.lowest": "lowest",
  "ta.change": "change",
  "ta.shift": "shift",
  "ta.crossover": "crossover",
  "ta.crossunder": "crossunder",
  "math.abs": "abs",
  "math.sqrt": "sqrt",
  "math.max": "max",
  "math.min": "min",
  "math.round": "round",
  "math.floor": "floor",
  "math.ceil": "ceil",
  "math.log": "log",
};

function isFunctionName(name: string): boolean {
  return FUNCTIONS.has(name) || Object.prototype.hasOwnProperty.call(FUNCTION_ALIASES, name);
}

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
      while (i < source.length) {
        const current = source[i];
        if (/[A-Za-z0-9_]/.test(current)) {
          name += current;
          i += 1;
          continue;
        }
        if (current === "." && /[A-Za-z_]/.test(source[i + 1] ?? "")) {
          name += ".";
          i += 1;
          continue;
        }
        break;
      }
      tokens.push({ type: "ident", value: name, line });
      continue;
    }
    const pair = source.slice(i, i + 2);
    if (pair === ">=" || pair === "<=" || pair === "==" || pair === "!=") {
      tokens.push({ type: "op", value: pair, line });
      i += 2;
      continue;
    }
    if ("+-*/<>".includes(ch)) {
      tokens.push({ type: "op", value: ch, line });
      i += 1;
      continue;
    }
    if ("(),=?:".includes(ch)) {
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
      if (name.includes(".")) {
        throw new Error(
          `Línea ${token.line}: el nombre de variable «${name}» no puede llevar puntos (prefijos como ta. o math. son solo para funciones).`,
        );
      }
      if (RESERVED.has(name)) {
        throw new Error(`Línea ${token.line}: «${name}» es un nombre reservado.`);
      }
      if (isFunctionName(name)) {
        throw new Error(`Línea ${token.line}: «${name}» es una función y no se puede usar como variable.`);
      }
      const expr = this.parseExpr();
      return { type: "assign", name, expr, line: token.line };
    }
    if (token.value === "plot" && after && after.type === "punct" && after.value === "(") {
      this.next();
      this.expectPunct("(");
      const positional: Expr[] = [];
      let namedTitle: string | null = null;
      let color: string | null = null;
      const seen = new Set<string>();
      if (!this.isPunct(")")) {
        for (;;) {
          const current = this.peek();
          const next = this.tokens[this.index + 1];
          const isNamed =
            current.type === "ident" &&
            (current.value === "title" || current.value === "color") &&
            next !== undefined &&
            next.type === "punct" &&
            next.value === "=";
          if (isNamed) {
            const key = this.next().value;
            this.next();
            if (seen.has(key)) {
              throw new Error(`Línea ${current.line}: el argumento «${key}» está repetido en plot(...).`);
            }
            seen.add(key);
            const raw = this.peek();
            if (raw.type !== "str") {
              throw new Error(`Línea ${raw.line}: «${key}» debe ser un texto entre comillas.`);
            }
            this.next();
            const text = raw.value.trim();
            if (key === "title") {
              namedTitle = text || null;
            } else {
              if (!/^#[0-9a-fA-F]{6}$/.test(text)) {
                throw new Error(
                  `Línea ${raw.line}: color no válido «${text}»; usa un hexadecimal como "#3B82F6".`,
                );
              }
              color = text;
            }
          } else {
            positional.push(this.parseExpr());
          }
          if (!this.isPunct(",")) break;
          this.next();
          if (this.isPunct(")")) {
            throw new Error(`Línea ${token.line}: sobra una coma al final de plot(...).`);
          }
        }
      }
      this.expectPunct(")");
      if (positional.length === 0) {
        throw new Error(`Línea ${token.line}: plot necesita una expresión que dibujar.`);
      }
      if (positional.length > 2) {
        throw new Error(
          `Línea ${token.line}: plot admite plot(expresión, title="Título", color="#3B82F6") o plot("Título", expresión).`,
        );
      }
      let expr: Expr = positional[0];
      let positionalTitle: string | null = null;
      if (positional.length === 2) {
        const [first, second] = positional;
        if (first.type === "str" && second.type === "str") {
          throw new Error(`Línea ${token.line}: falta la expresión que dibujar en plot(...).`);
        }
        if (first.type === "str") {
          positionalTitle = first.value.trim() || null;
          expr = second;
        } else if (second.type === "str") {
          positionalTitle = second.value.trim() || null;
          expr = first;
        } else {
          throw new Error(`Línea ${token.line}: el título de plot debe ir entre comillas.`);
        }
      } else if (positional[0].type === "str") {
        throw new Error(`Línea ${token.line}: falta la expresión que dibujar en plot("título", expresión).`);
      }
      if (positionalTitle !== null && namedTitle !== null) {
        throw new Error(`Línea ${token.line}: el título de plot está indicado dos veces.`);
      }
      return {
        type: "plot",
        title: namedTitle ?? positionalTitle,
        color,
        expr,
        line: token.line,
      };
    }
    throw new Error(
      `Línea ${token.line}: cada línea debe ser «nombre = expresión» o «plot(...)».`,
    );
  }

  private isKeyword(word: string): boolean {
    const token = this.peek();
    return token.type === "ident" && token.value === word;
  }

  private parseExpr(): Expr {
    return this.parseTernary();
  }

  private parseTernary(): Expr {
    const cond = this.parseOr();
    if (this.isPunct("?")) {
      const question = this.next();
      const whenTrue = this.parseTernary();
      const colon = this.peek();
      if (colon.type !== "punct" || colon.value !== ":") {
        throw new Error(`Línea ${colon.line}: falta «:» en la expresión condicional.`);
      }
      this.next();
      const whenFalse = this.parseTernary();
      return { type: "ternary", cond, whenTrue, whenFalse, line: question.line };
    }
    return cond;
  }

  private parseOr(): Expr {
    let left = this.parseAnd();
    while (this.isKeyword("or")) {
      const op = this.next();
      const right = this.parseAnd();
      left = { type: "binary", op: "or", left, right, line: op.line };
    }
    return left;
  }

  private parseAnd(): Expr {
    let left = this.parseNot();
    while (this.isKeyword("and")) {
      const op = this.next();
      const right = this.parseNot();
      left = { type: "binary", op: "and", left, right, line: op.line };
    }
    return left;
  }

  private parseNot(): Expr {
    const token = this.peek();
    if (token.type === "ident" && token.value === "not") {
      this.next();
      return { type: "unary", op: "not", arg: this.parseNot(), line: token.line };
    }
    return this.parseComparison();
  }

  private parseComparison(): Expr {
    let left = this.parseAdditive();
    while (this.peek().type === "op" && COMPARISON_OPS.has(this.peek().value)) {
      const op = this.next();
      const right = this.parseAdditive();
      left = { type: "binary", op: op.value as BinaryOp, left, right, line: op.line };
    }
    return left;
  }

  private parseAdditive(): Expr {
    let left = this.parseMultiplicative();
    while (this.peek().type === "op" && (this.peek().value === "+" || this.peek().value === "-")) {
      const op = this.next();
      const right = this.parseMultiplicative();
      left = { type: "binary", op: op.value as "+" | "-", left, right, line: op.line };
    }
    return left;
  }

  private parseMultiplicative(): Expr {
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
      if (token.value === "true" || token.value === "false") {
        return { type: "num", value: token.value === "true" ? 1 : 0, line: token.line };
      }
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

function canonicalFunction(name: string): string {
  return FUNCTION_ALIASES[name] ?? name;
}

function logicalValue(a: number | null, b: number | null, op: "and" | "or"): number | null {
  const aOk = a != null;
  const bOk = b != null;
  const aTrue = aOk && a !== 0;
  const bTrue = bOk && b !== 0;
  if (op === "or") {
    if (aTrue || bTrue) return 1;
    if (!aOk || !bOk) return null;
    return 0;
  }
  if ((aOk && !aTrue) || (bOk && !bTrue)) return 0;
  if (!aOk || !bOk) return null;
  return 1;
}

function evaluateLogical(left: Value, right: Value, length: number, op: "and" | "or"): Value {
  if (typeof left === "number" && typeof right === "number") {
    return logicalValue(left, right, op) ?? 0;
  }
  const out = new Array<number | null>(length).fill(null);
  for (let i = 0; i < length; i += 1) {
    const a = typeof left === "number" ? left : left[i];
    const b = typeof right === "number" ? right : right[i];
    out[i] = logicalValue(a, b, op);
  }
  return out;
}

function evaluateComparison(left: Value, right: Value, length: number, op: BinaryOp): Value {
  return mapBinary(left, right, length, (a, b) => {
    switch (op) {
      case ">":
        return a > b ? 1 : 0;
      case "<":
        return a < b ? 1 : 0;
      case ">=":
        return a >= b ? 1 : 0;
      case "<=":
        return a <= b ? 1 : 0;
      case "==":
        return a === b ? 1 : 0;
      default:
        return a !== b ? 1 : 0;
    }
  });
}

function evaluateTernary(cond: Value, whenTrue: Value, whenFalse: Value, length: number): Value {
  if (typeof cond === "number") return cond !== 0 ? whenTrue : whenFalse;
  const out = new Array<number | null>(length).fill(null);
  for (let i = 0; i < length; i += 1) {
    const c = cond[i];
    if (c == null) continue;
    const chosen = c !== 0 ? whenTrue : whenFalse;
    out[i] = typeof chosen === "number" ? chosen : (chosen[i] ?? null);
  }
  return out;
}

function evaluateFunction(name: string, rawArgs: Value[], length: number, line: number): Value {
  if (!isFunctionName(name)) {
    throw new Error(`Línea ${line}: función desconocida «${name}».`);
  }
  const fn = canonicalFunction(name);
  const expectArgs = (min: number, max: number) => {
    if (rawArgs.length < min || rawArgs.length > max) {
      throw new Error(
        `Línea ${line}: ${name}() espera ${min === max ? min : `${min}–${max}`} argumento(s).`,
      );
    }
  };
  switch (fn) {
    case "sma":
    case "ema":
    case "rsi":
    case "stdev":
    case "highest":
    case "lowest": {
      expectArgs(2, 2);
      const series = asSeries(rawArgs[0], length);
      const period = asPeriod(rawArgs[1], name);
      if (fn === "sma") return smaSeries(series, period);
      if (fn === "ema") return emaSeries(series, period);
      if (fn === "rsi") return rsiSeries(series, period);
      if (fn === "stdev") return stdevSeries(series, period);
      if (fn === "highest") return highestSeries(series, period);
      return lowestSeries(series, period);
    }
    case "change":
    case "shift": {
      expectArgs(1, 2);
      const series = asSeries(rawArgs[0], length);
      const offset = rawArgs.length === 2 ? asPeriod(rawArgs[1], name) : 1;
      const out = new Array<number | null>(length).fill(null);
      for (let i = offset; i < length; i += 1) {
        const current = series[i];
        const previous = series[i - offset];
        if (current == null || previous == null) continue;
        out[i] = fn === "change" ? current - previous : previous;
      }
      return out;
    }
    case "crossover":
    case "crossunder": {
      expectArgs(2, 2);
      const left = asSeries(rawArgs[0], length);
      const right = asSeries(rawArgs[1], length);
      const out = new Array<number | null>(length).fill(null);
      for (let i = 0; i < length; i += 1) {
        const a = left[i];
        const b = right[i];
        if (a == null || b == null) continue;
        if (i === 0) {
          out[i] = 0;
          continue;
        }
        const prevA = left[i - 1];
        const prevB = right[i - 1];
        if (prevA == null || prevB == null) {
          out[i] = 0;
          continue;
        }
        out[i] = fn === "crossover"
          ? (a > b && prevA <= prevB ? 1 : 0)
          : (a < b && prevA >= prevB ? 1 : 0);
      }
      return out;
    }
    case "nz": {
      expectArgs(1, 2);
      const input = rawArgs[0];
      if (typeof input === "number") return input;
      const fallback = rawArgs[1] ?? 0;
      const out = new Array<number | null>(length).fill(null);
      for (let i = 0; i < length; i += 1) {
        const value = input[i];
        if (value != null) {
          out[i] = value;
        } else if (typeof fallback === "number") {
          out[i] = fallback;
        } else {
          out[i] = fallback[i] ?? null;
        }
      }
      return out;
    }
    case "abs":
    case "sqrt":
    case "round":
    case "floor":
    case "ceil":
    case "log": {
      expectArgs(1, 1);
      if (fn === "sqrt") {
        const value = rawArgs[0];
        if (typeof value === "number" && value < 0) {
          throw new Error(`Línea ${line}: sqrt() de un número negativo.`);
        }
        return mapUnary(value, (input) => (input >= 0 ? Math.sqrt(input) : Number.NaN));
      }
      if (fn === "log") {
        const value = rawArgs[0];
        if (typeof value === "number" && value <= 0) {
          throw new Error(`Línea ${line}: log() necesita un número mayor que cero.`);
        }
        return mapUnary(value, (input) => (input > 0 ? Math.log(input) : Number.NaN));
      }
      if (fn === "round") return mapUnary(rawArgs[0], Math.round);
      if (fn === "floor") return mapUnary(rawArgs[0], Math.floor);
      if (fn === "ceil") return mapUnary(rawArgs[0], Math.ceil);
      return mapUnary(rawArgs[0], Math.abs);
    }
    case "max":
    case "min": {
      expectArgs(2, 2);
      return mapBinary(rawArgs[0], rawArgs[1], length, (a, b) =>
        fn === "max" ? Math.max(a, b) : Math.min(a, b),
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
      if (expr.op === "not") return mapUnary(value, (input) => (input === 0 ? 1 : 0));
      return mapUnary(value, (input) => -input);
    }
    case "binary": {
      const left = evaluate(expr.left, env, length);
      const right = evaluate(expr.right, env, length);
      if (expr.op === "+") return mapBinary(left, right, length, (a, b) => a + b);
      if (expr.op === "-") return mapBinary(left, right, length, (a, b) => a - b);
      if (expr.op === "*") return mapBinary(left, right, length, (a, b) => a * b);
      if (expr.op === "/") return mapBinary(left, right, length, (a, b) => (b === 0 ? null : a / b));
      if (expr.op === "and" || expr.op === "or") {
        return evaluateLogical(left, right, length, expr.op);
      }
      return evaluateComparison(left, right, length, expr.op);
    }
    case "ternary": {
      const cond = evaluate(expr.cond, env, length);
      const whenTrue = evaluate(expr.whenTrue, env, length);
      const whenFalse = evaluate(expr.whenFalse, env, length);
      return evaluateTernary(cond, whenTrue, whenFalse, length);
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
      color: statement.color ?? undefined,
    });
  }

  if (plots.length === 0) {
    throw new Error("Añade al menos un plot(...) para dibujar una línea.");
  }
  return { plots };
}
