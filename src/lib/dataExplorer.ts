import type { ChartBar } from "@/lib/chartTime";

export type DataScope = "last" | "visible" | "all" | "range";

export interface BarRange {
  from: number;
  to: number;
}

export interface DataStats {
  count: number;
  firstClose: number | null;
  lastClose: number | null;
  changePct: number | null;
  high: number | null;
  highIndex: number | null;
  low: number | null;
  lowIndex: number | null;
  avgClose: number | null;
  totalVolume: number;
  avgVolume: number | null;
  missingVolume: number;
}

export interface LocalBarRow {
  line: number;
  date: number;
  dateLabel: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface LocalParseError {
  line: number;
  message: string;
}

export interface LocalParseResult {
  rows: LocalBarRow[];
  totalRows: number;
  invalidCount: number;
  errors: LocalParseError[];
  columns: Record<string, string>;
  dateColumn: string | null;
  delimiter: "," | "\t" | ";" | null;
  hasHeader: boolean;
}

export interface ExportHistoryEntry {
  id: string;
  symbol: string;
  interval: string;
  scope: string;
  rows: number;
  format: "csv" | "tsv" | "json";
  fileName: string;
  path: string | null;
  at: number;
}

export interface ScopeOptions {
  visibleRange?: BarRange | null;
  rangeFromMs?: number | null;
  rangeToMs?: number | null;
}

export const EXPLORER_HISTORY_KEY = "wattatrading:data-explorer-history";
export const MAX_EXPLORER_HISTORY = 30;
export const MAX_LOCAL_BYTES = 5 * 1024 * 1024;
export const MAX_LOCAL_ROWS = 50_000;
const MAX_STORED_ERRORS = 200;

// ---- fechas y formato --------------------------------------------------------------------

export function barTimeMs(bar: ChartBar): number {
  const time = bar.time as unknown;
  if (typeof time === "number") return time * 1000;
  if (typeof time === "string") {
    const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(time);
    if (dateOnly) {
      return Date.UTC(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]));
    }
    const parsed = Date.parse(time);
    if (Number.isFinite(parsed)) return parsed;
  }
  if (time && typeof time === "object") {
    const record = time as { year?: number; month?: number; day?: number };
    if (record.year && record.month && record.day) {
      return Date.UTC(record.year, record.month - 1, record.day);
    }
  }
  return Number.isFinite(bar.raw) ? bar.raw * 1000 : 0;
}

export function isIntradayBar(bar: ChartBar): boolean {
  return typeof (bar.time as unknown) === "number";
}

const DATE_FMT = new Intl.DateTimeFormat("es-ES", {
  day: "2-digit",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
const TIME_FMT = new Intl.DateTimeFormat("es-ES", {
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
  timeZone: "UTC",
});

export function formatMsLabel(ms: number, withTime: boolean): string {
  const date = new Date(ms);
  const base = DATE_FMT.format(date);
  return withTime ? `${base}, ${TIME_FMT.format(date)}` : base;
}

export function barDateLabel(bar: ChartBar, intraday: boolean): string {
  return formatMsLabel(barTimeMs(bar), intraday);
}

export function barDateIso(bar: ChartBar, intraday: boolean): string {
  const ms = barTimeMs(bar);
  const date = new Date(ms);
  if (!intraday) {
    return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`;
  }
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}T${pad2(date.getUTCHours())}:${pad2(date.getUTCMinutes())}:${pad2(date.getUTCSeconds())}Z`;
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

// ---- ámbitos y estadísticas ----------------------------------------------------------------

export function sliceBarsForScope(
  bars: ChartBar[],
  scope: DataScope,
  opts?: ScopeOptions,
): { bars: ChartBar[]; fromIndex: number; toIndex: number } {
  const total = bars.length;
  if (total === 0) return { bars: [], fromIndex: -1, toIndex: -1 };
  if (scope === "last") {
    return { bars: bars.slice(total - 1), fromIndex: total - 1, toIndex: total - 1 };
  }
  if (scope === "visible") {
    const range = opts?.visibleRange;
    if (!range) return { bars: [], fromIndex: -1, toIndex: -1 };
    const from = clamp(Math.min(range.from, range.to), 0, total - 1);
    const to = clamp(Math.max(range.from, range.to), 0, total - 1);
    return { bars: bars.slice(from, to + 1), fromIndex: from, toIndex: to };
  }
  if (scope === "range") {
    let fromMs = opts?.rangeFromMs;
    let toMs = opts?.rangeToMs;
    if (fromMs == null || toMs == null || !Number.isFinite(fromMs) || !Number.isFinite(toMs)) {
      return { bars: bars.slice(), fromIndex: 0, toIndex: total - 1 };
    }
    if (fromMs > toMs) [fromMs, toMs] = [toMs, fromMs];
    const picked: ChartBar[] = [];
    let fromIndex = -1;
    let toIndex = -1;
    for (let i = 0; i < total; i++) {
      const ms = barTimeMs(bars[i]);
      if (ms >= fromMs && ms <= toMs) {
        if (fromIndex < 0) fromIndex = i;
        toIndex = i;
        picked.push(bars[i]);
      }
    }
    return { bars: picked, fromIndex, toIndex };
  }
  return { bars: bars.slice(), fromIndex: 0, toIndex: total - 1 };
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function computeDataStats(bars: ChartBar[]): DataStats {
  if (bars.length === 0) {
    return {
      count: 0,
      firstClose: null,
      lastClose: null,
      changePct: null,
      high: null,
      highIndex: null,
      low: null,
      lowIndex: null,
      avgClose: null,
      totalVolume: 0,
      avgVolume: null,
      missingVolume: 0,
    };
  }
  let high = -Infinity;
  let low = Infinity;
  let highIndex: number | null = null;
  let lowIndex: number | null = null;
  let closeSum = 0;
  let totalVolume = 0;
  let missingVolume = 0;
  for (let i = 0; i < bars.length; i++) {
    const bar = bars[i];
    if (bar.high > high) {
      high = bar.high;
      highIndex = i;
    }
    if (bar.low < low) {
      low = bar.low;
      lowIndex = i;
    }
    closeSum += bar.close;
    if (Number.isFinite(bar.volume) && bar.volume > 0) totalVolume += bar.volume;
    else missingVolume += 1;
  }
  const firstClose = bars[0].close;
  const lastClose = bars[bars.length - 1].close;
  const changePct =
    firstClose !== 0 && Number.isFinite(firstClose) && Number.isFinite(lastClose)
      ? ((lastClose - firstClose) / Math.abs(firstClose)) * 100
      : null;
  return {
    count: bars.length,
    firstClose,
    lastClose,
    changePct,
    high: Number.isFinite(high) ? high : null,
    highIndex,
    low: Number.isFinite(low) ? low : null,
    lowIndex,
    avgClose: closeSum / bars.length,
    totalVolume,
    avgVolume: totalVolume > 0 ? totalVolume / bars.length : null,
    missingVolume,
  };
}

export function rowChangePct(bars: ChartBar[], index: number): number | null {
  if (index <= 0 || index >= bars.length) return null;
  const prev = bars[index - 1].close;
  const current = bars[index].close;
  if (!Number.isFinite(prev) || !Number.isFinite(current) || prev === 0) return null;
  return ((current - prev) / Math.abs(prev)) * 100;
}

// ---- exportadores --------------------------------------------------------------------------

function round6(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

function numCell(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "";
  return String(round6(value));
}

function csvEscape(value: string, delimiter: string): string {
  if (value.includes('"') || value.includes(delimiter) || value.includes("\n") || value.includes("\r")) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

const EXPORT_HEADERS = ["Fecha", "Apertura", "Máximo", "Mínimo", "Cierre", "Volumen", "Variación %"];

export function toCsv(
  bars: ChartBar[],
  opts?: { symbol?: string; includeHeader?: boolean },
): string {
  return buildDelimited(bars, ",", opts?.includeHeader !== false);
}

export function toTsv(
  bars: ChartBar[],
  opts?: { symbol?: string; includeHeader?: boolean },
): string {
  return buildDelimited(bars, "\t", opts?.includeHeader !== false);
}

function buildDelimited(bars: ChartBar[], delimiter: string, includeHeader: boolean): string {
  const lines: string[] = [];
  if (includeHeader) {
    lines.push(EXPORT_HEADERS.map((cell) => csvEscape(cell, delimiter)).join(delimiter));
  }
  const intraday = bars.length > 0 && isIntradayBar(bars[0]);
  for (let i = 0; i < bars.length; i++) {
    const bar = bars[i];
    const cells = [
      barDateIso(bar, intraday),
      numCell(bar.open),
      numCell(bar.high),
      numCell(bar.low),
      numCell(bar.close),
      numCell(bar.volume),
      numCell(rowChangePct(bars, i)),
    ];
    lines.push(cells.map((cell) => csvEscape(cell, delimiter)).join(delimiter));
  }
  return lines.join("\r\n") + (lines.length > 0 ? "\r\n" : "");
}

export function toJson(bars: ChartBar[]): string {
  const intraday = bars.length > 0 && isIntradayBar(bars[0]);
  const rows = bars.map((bar, index) => ({
    date: barDateIso(bar, intraday),
    open: round6(bar.open),
    high: round6(bar.high),
    low: round6(bar.low),
    close: round6(bar.close),
    volume: round6(bar.volume),
    changePct: rowChangePct(bars, index) == null ? null : round6(rowChangePct(bars, index) as number),
  }));
  return JSON.stringify(rows, null, 2);
}

export function localBarsToCsv(rows: LocalBarRow[]): string {
  const lines = ["Fecha", "Apertura", "Máximo", "Mínimo", "Cierre", "Volumen"];
  for (const row of rows) {
    lines.push(
      [
        new Date(row.date).toISOString().replace(".000Z", "Z"),
        numCell(row.open),
        numCell(row.high),
        numCell(row.low),
        numCell(row.close),
        numCell(row.volume),
      ]
        .map((cell) => csvEscape(cell, ","))
        .join(","),
    );
  }
  return lines.join("\r\n") + "\r\n";
}

export function suggestExportName(parts: {
  symbol: string;
  interval?: string;
  scope?: string;
  ext: string;
}): string {
  const clean = (text: string) =>
    text
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^A-Za-z0-9_-]+/g, "_")
      .replace(/^_+|_+$/g, "");
  const symbol = clean(parts.symbol).toUpperCase() || "DATO";
  const interval = clean(parts.interval ?? "datos").toLowerCase() || "datos";
  const scope = clean(parts.scope ?? "todo").toLowerCase() || "todo";
  const ext = clean(parts.ext).toLowerCase() || "txt";
  return `${symbol}_${interval}_${scope}.${ext}`;
}

// ---- CSV / TSV ------------------------------------------------------------------------------

export function detectDelimiter(text: string): "," | "\t" | ";" {
  let line = "";
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') {
      if (inQuotes && text[i + 1] === '"') i++;
      else inQuotes = !inQuotes;
    } else if (!inQuotes && (ch === "\n" || ch === "\r")) {
      if (line.trim().length > 0) break;
    } else if (!inQuotes) {
      line += ch;
    } else {
      line += ch;
    }
  }
  const counts: Record<string, number> = { "\t": 0, ",": 0, ";": 0 };
  inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') inQuotes = !inQuotes;
    else if (!inQuotes && (ch === "\t" || ch === "," || ch === ";")) counts[ch] += 1;
  }
  if (counts["\t"] > 0 && counts["\t"] >= counts[","] && counts["\t"] >= counts[";"]) return "\t";
  if (counts[","] >= counts[";"] && counts[","] > 0) return ",";
  if (counts[";"] > 0) return ";";
  return ",";
}

export function parseDelimited(
  text: string,
  delimiter?: "," | "\t" | ";",
): { rows: string[][]; delimiter: "," | "\t" | ";" } {
  const source = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const sep = delimiter ?? detectDelimiter(source);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (inQuotes) {
      if (ch === '"') {
        if (source[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === sep) {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && source[i + 1] === "\n") i++;
      row.push(field);
      field = "";
      rows.push(row);
      row = [];
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  while (rows.length > 0 && rows[rows.length - 1].every((cell) => cell.trim() === "")) {
    rows.pop();
  }
  return { rows, delimiter: sep };
}

// ---- detección de columnas y CSV local -------------------------------------------------------

function normalizeHeader(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[()]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const COLUMN_ALIASES: Record<string, string[]> = {
  date: ["date", "datetime", "date time", "time", "timestamp", "fecha", "fecha hora", "hora", "dia"],
  open: ["open", "o", "apertura", "open price"],
  high: ["high", "h", "max", "maximo", "high price"],
  low: ["low", "l", "min", "minimo", "low price"],
  close: ["close", "c", "cierre", "last", "ultimo", "precio", "price", "close price"],
  volume: ["volume", "vol", "v", "volumen"],
};

const POSITIONAL_NAMES: Record<string, string> = {
  date: "Fecha",
  open: "Apertura",
  high: "Máximo",
  low: "Mínimo",
  close: "Cierre",
  volume: "Volumen",
};

export function detectColumns(header: string[]): {
  map: Record<string, number>;
  dateIndex: number | null;
} {
  const map: Record<string, number> = {};
  header.forEach((cell, index) => {
    const key = normalizeHeader(cell);
    if (!key) return;
    for (const [field, aliases] of Object.entries(COLUMN_ALIASES)) {
      if (map[field] != null) continue;
      if (aliases.includes(key)) {
        map[field] = index;
        break;
      }
    }
  });
  return { map, dateIndex: map.date ?? null };
}

function parseFlexibleNumber(raw: string): number {
  let text = raw.trim();
  if (!text) return NaN;
  text = text.replace(/\s/g, "").replace(/[$€£%]/g, "");
  const hasComma = text.includes(",");
  const hasDot = text.includes(".");
  if (hasComma && hasDot) {
    if (text.lastIndexOf(",") > text.lastIndexOf(".")) {
      text = text.replace(/\./g, "").replace(",", ".");
    } else {
      text = text.replace(/,/g, "");
    }
  } else if (hasComma) {
    const parts = text.split(",");
    if (parts.length === 2) text = parts[0] + "." + parts[1];
    else text = parts.join("");
  } else if (hasDot) {
    const parts = text.split(".");
    if (parts.length > 2) text = parts.join("");
  }
  const value = Number(text);
  return Number.isFinite(value) ? value : NaN;
}

function parseLocalDate(raw: string): { ms: number; withTime: boolean } | null {
  const text = raw.trim().replace(/^"|"$/g, "");
  if (!text) return null;
  const iso = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(text);
  if (iso) {
    const year = Number(iso[1]);
    const month = Number(iso[2]);
    const day = Number(iso[3]);
    const hour = iso[4] ? Number(iso[4]) : 0;
    const minute = iso[5] ? Number(iso[5]) : 0;
    const second = iso[6] ? Number(iso[6]) : 0;
    if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59) return null;
    const ms = Date.UTC(year, month - 1, day, hour, minute, second);
    const check = new Date(ms);
    if (check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null;
    return { ms, withTime: Boolean(iso[4]) };
  }
  const dmy = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(text);
  if (dmy) {
    const first = Number(dmy[1]);
    const second = Number(dmy[2]);
    const year = Number(dmy[3]);
    let day = first;
    let month = second;
    if (first <= 12 && second > 12) {
      month = first;
      day = second;
    }
    const hour = dmy[4] ? Number(dmy[4]) : 0;
    const minute = dmy[5] ? Number(dmy[5]) : 0;
    const sec = dmy[6] ? Number(dmy[6]) : 0;
    if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59) return null;
    const ms = Date.UTC(year, month - 1, day, hour, minute, sec);
    const check = new Date(ms);
    if (check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null;
    return { ms, withTime: Boolean(dmy[4]) };
  }
  const parsed = Date.parse(text);
  if (Number.isFinite(parsed)) {
    return { ms: parsed, withTime: /\d{1,2}:\d{2}/.test(text) };
  }
  return null;
}

export function parseLocalBars(text: string): LocalParseResult {
  const empty: LocalParseResult = {
    rows: [],
    totalRows: 0,
    invalidCount: 0,
    errors: [],
    columns: {},
    dateColumn: null,
    delimiter: null,
    hasHeader: false,
  };
  if (text.length > MAX_LOCAL_BYTES) {
    return {
      ...empty,
      errors: [{ line: 0, message: "El archivo supera el límite de 5 MB." }],
    };
  }
  if (!text.trim()) {
    return { ...empty, errors: [{ line: 0, message: "El archivo está vacío." }] };
  }
  const parsed = parseDelimited(text);
  if (parsed.rows.length === 0) {
    return { ...empty, delimiter: parsed.delimiter, errors: [{ line: 0, message: "No se encontraron filas." }] };
  }
  const firstRow = parsed.rows[0];
  const firstHasDate = firstRow.some((cell) => parseLocalDate(cell) !== null);
  let map: Record<string, number>;
  let hasHeader = false;
  let columns: Record<string, string> = {};
  if (firstHasDate) {
    map = { date: 0, open: 1, high: 2, low: 3, close: 4, volume: 5 };
    for (const field of Object.keys(map)) columns[field] = POSITIONAL_NAMES[field] ?? field;
  } else {
    hasHeader = true;
    const detected = detectColumns(firstRow);
    map = detected.map;
    if (detected.dateIndex == null || map.close == null) {
      return {
        ...empty,
        delimiter: parsed.delimiter,
        hasHeader: true,
        errors: [
          {
            line: 1,
            message:
              "No se reconoce la cabecera. Se esperaban columnas como Fecha, Apertura, Máximo, Mínimo, Cierre y Volumen.",
          },
        ],
      };
    }
    for (const [field, index] of Object.entries(map)) {
      columns[field] = (firstRow[index] ?? POSITIONAL_NAMES[field] ?? field).trim();
    }
  }
  const dataRows = hasHeader ? parsed.rows.slice(1) : parsed.rows;
  if (dataRows.length > MAX_LOCAL_ROWS) {
    return {
      ...empty,
      totalRows: dataRows.length,
      delimiter: parsed.delimiter,
      hasHeader,
      columns,
      errors: [{ line: 0, message: "El archivo supera el límite de 50 000 filas." }],
    };
  }
  const rows: LocalBarRow[] = [];
  const errors: LocalParseError[] = [];
  let invalidCount = 0;
  const pushError = (line: number, message: string) => {
    invalidCount += 1;
    if (errors.length < MAX_STORED_ERRORS) errors.push({ line, message });
  };
  for (let i = 0; i < dataRows.length; i++) {
    const cells = dataRows[i];
    const line = i + (hasHeader ? 2 : 1);
    if (cells.every((cell) => cell.trim() === "")) continue;
    const dateCell = cells[map.date ?? 0] ?? "";
    const date = parseLocalDate(dateCell);
    if (!date) {
      pushError(line, `Fecha no válida: «${dateCell.trim() || "(vacío)"}».`);
      continue;
    }
    const read = (field: string): number => {
      const index = map[field];
      if (index == null) return NaN;
      return parseFlexibleNumber(cells[index] ?? "");
    };
    const open = read("open");
    const high = read("high");
    const low = read("low");
    const close = read("close");
    const volumeRaw = read("volume");
    const volume = Number.isFinite(volumeRaw) ? volumeRaw : map.volume == null ? 0 : NaN;
    const missing: string[] = [];
    if (!Number.isFinite(open)) missing.push("apertura");
    if (!Number.isFinite(high)) missing.push("máximo");
    if (!Number.isFinite(low)) missing.push("mínimo");
    if (!Number.isFinite(close)) missing.push("cierre");
    if (missing.length > 0) {
      pushError(line, `Valores numéricos no válidos (${missing.join(", ")}).`);
      continue;
    }
    if (open <= 0 || high <= 0 || low <= 0 || close <= 0) {
      pushError(line, "Los precios deben ser mayores que cero.");
      continue;
    }
    if (high < low) {
      pushError(line, "El máximo es menor que el mínimo.");
      continue;
    }
    if (!Number.isFinite(volume) || volume < 0) {
      pushError(line, "Volumen no válido.");
      continue;
    }
    rows.push({
      line,
      date: date.ms,
      dateLabel: formatMsLabel(date.ms, date.withTime),
      open,
      high,
      low,
      close,
      volume,
    });
  }
  return {
    rows,
    totalRows: dataRows.length,
    invalidCount,
    errors,
    columns,
    dateColumn: columns.date ?? null,
    delimiter: parsed.delimiter,
    hasHeader,
  };
}

// ---- historial de exportaciones --------------------------------------------------------------

function storageAvailable(): boolean {
  try {
    return typeof localStorage !== "undefined" && localStorage != null;
  } catch {
    return false;
  }
}

function makeId(): string {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return crypto.randomUUID();
    }
  } catch {
    // sin crypto.randomUUID
  }
  return `exp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function readExportHistory(): ExportHistoryEntry[] {
  if (!storageAvailable()) return [];
  try {
    const raw = localStorage.getItem(EXPLORER_HISTORY_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is ExportHistoryEntry =>
        item != null &&
        typeof item === "object" &&
        typeof (item as ExportHistoryEntry).symbol === "string" &&
        typeof (item as ExportHistoryEntry).fileName === "string" &&
        typeof (item as ExportHistoryEntry).at === "number",
    );
  } catch {
    return [];
  }
}

export function pushExportHistory(
  entry: Omit<ExportHistoryEntry, "id" | "at"> & { id?: string; at?: number },
): ExportHistoryEntry[] {
  const full: ExportHistoryEntry = {
    ...entry,
    id: entry.id ?? makeId(),
    at: entry.at ?? Date.now(),
  };
  const next = [full, ...readExportHistory().filter((item) => item.id !== full.id)].slice(
    0,
    MAX_EXPLORER_HISTORY,
  );
  if (storageAvailable()) {
    try {
      localStorage.setItem(EXPLORER_HISTORY_KEY, JSON.stringify(next));
    } catch {
      // almacenamiento lleno o bloqueado: el historial es solo informativo
    }
  }
  return next;
}

export function clearExportHistory(): void {
  if (!storageAvailable()) return;
  try {
    localStorage.removeItem(EXPLORER_HISTORY_KEY);
  } catch {
    // ignorar
  }
}
