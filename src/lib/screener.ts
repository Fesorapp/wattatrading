import { formatCompact, formatSignedPercent } from "@/lib/format";
import type {
  HeatmapPeriod,
  HeatmapWeight,
  ScreenField,
  ScreenFilter,
  ScreenerRow,
  WatchItem,
} from "@/lib/types";

/* ------------------------------------------------------------------ */
/* Utilidades internas                                                 */
/* ------------------------------------------------------------------ */

function finite(value: number | null | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function normalizeText(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

/* ------------------------------------------------------------------ */
/* Presets y campos del screener                                       */
/* ------------------------------------------------------------------ */

export interface ScreenPreset {
  id: string;
  label: string;
  description: string;
  test: (row: ScreenerRow) => boolean;
}

function aboveAverage(
  row: ScreenerRow,
  distance: number | null,
  average: number | null,
): boolean {
  const dist = finite(distance);
  if (dist != null && dist > 0) return true;
  const sma = finite(average);
  const price = finite(row.price);
  return sma != null && price != null && price > sma;
}

export const SCREEN_PRESETS: ScreenPreset[] = [
  {
    id: "all",
    label: "Todas",
    description: "Sin filtro de preset",
    test: () => true,
  },
  {
    id: "gainers",
    label: "Ganadoras",
    description: "Suben en la sesión",
    test: (row) => {
      const value = finite(row.changePct);
      return value != null && value > 0;
    },
  },
  {
    id: "losers",
    label: "Perdedoras",
    description: "Bajan en la sesión",
    test: (row) => {
      const value = finite(row.changePct);
      return value != null && value < 0;
    },
  },
  {
    id: "week_up",
    label: "Semana +",
    description: "Positivas en la última semana",
    test: (row) => {
      const value = finite(row.perf1w);
      return value != null && value > 0;
    },
  },
  {
    id: "month_up",
    label: "Mes +",
    description: "Positivas en el último mes",
    test: (row) => {
      const value = finite(row.perf1m);
      return value != null && value > 0;
    },
  },
  {
    id: "year_up",
    label: "Año +",
    description: "Positivas en lo que va de año (YTD)",
    test: (row) => {
      const value = finite(row.perfYtd);
      return value != null && value > 0;
    },
  },
  {
    id: "above50",
    label: "Sobre SMA50",
    description: "Precio por encima de la media de 50 sesiones",
    test: (row) => aboveAverage(row, row.dist50, row.sma50),
  },
  {
    id: "above200",
    label: "Sobre SMA200",
    description: "Precio por encima de la media de 200 sesiones",
    test: (row) => aboveAverage(row, row.dist200, row.sma200),
  },
  {
    id: "near_high",
    label: "Cerca del máx. 52S",
    description: "A un 5 % o menos del máximo de 52 semanas",
    test: (row) => {
      const value = finite(row.off52High);
      return value != null && value >= -5;
    },
  },
  {
    id: "rsi_low",
    label: "RSI < 30",
    description: "Zona de sobreventa",
    test: (row) => {
      const value = finite(row.rsi14);
      return value != null && value < 30;
    },
  },
  {
    id: "rsi_high",
    label: "RSI > 70",
    description: "Zona de sobrecompra",
    test: (row) => {
      const value = finite(row.rsi14);
      return value != null && value > 70;
    },
  },
  {
    id: "high_volume",
    label: "Volumen alto",
    description: "Volumen relativo igual o mayor que 1,5×",
    test: (row) => {
      const value = finite(row.relVolume);
      return value != null && value >= 1.5;
    },
  },
  {
    id: "no_price",
    label: "Sin precio",
    description: "Sin cotización disponible",
    test: (row) => finite(row.price) == null,
  },
];

export interface ScreenFieldMeta {
  field: ScreenField;
  label: string;
  unit: "%" | "$" | "x" | "n";
}

export const SCREEN_FIELDS: ScreenFieldMeta[] = [
  { field: "price", label: "Último", unit: "$" },
  { field: "changePct", label: "Var. día", unit: "%" },
  { field: "perf1w", label: "1S", unit: "%" },
  { field: "perf1m", label: "1M", unit: "%" },
  { field: "perfYtd", label: "YTD", unit: "%" },
  { field: "perf1y", label: "1A", unit: "%" },
  { field: "rsi14", label: "RSI 14", unit: "n" },
  { field: "dist50", label: "Dist. 50D", unit: "%" },
  { field: "dist200", label: "Dist. 200D", unit: "%" },
  { field: "off52High", label: "Dist. máx. 52S", unit: "%" },
  { field: "pe", label: "P/E", unit: "x" },
  { field: "dividendYield", label: "Rentabilidad", unit: "%" },
  { field: "marketCap", label: "Capitalización", unit: "$" },
  { field: "relVolume", label: "Volumen rel.", unit: "x" },
];

export function screenFieldMeta(field: ScreenField): ScreenFieldMeta {
  return (
    SCREEN_FIELDS.find((item) => item.field === field) ?? {
      field,
      label: field,
      unit: "n",
    }
  );
}

export function screenPresetById(id: string | null | undefined): ScreenPreset | null {
  if (!id) return null;
  return SCREEN_PRESETS.find((preset) => preset.id === id) ?? null;
}

/* ------------------------------------------------------------------ */
/* Filtrado                                                            */
/* ------------------------------------------------------------------ */

export interface FilterScreenerOptions {
  query: string;
  presetId?: string | null;
  filters: ScreenFilter[];
}

interface ActiveFilter {
  field: ScreenField;
  min: number | null;
  max: number | null;
}

/**
 * Filtra las filas del screener por texto (símbolo/nombre, sin mayúsculas ni
 * acentos), preset y filtros numéricos inclusivos. Conserva el orden de entrada.
 */
export function filterScreenerRows(
  rows: ScreenerRow[],
  opts: FilterScreenerOptions,
): ScreenerRow[] {
  const tokens = normalizeText(opts.query ?? "")
    .split(/\s+/)
    .filter((token) => token.length > 0);

  const preset =
    opts.presetId && opts.presetId !== "all"
      ? screenPresetById(opts.presetId)
      : null;

  const activeFilters: ActiveFilter[] = [];
  for (const filter of opts.filters ?? []) {
    const min = finite(filter.min);
    const max = finite(filter.max);
    if (min == null && max == null) continue;
    activeFilters.push({ field: filter.field, min, max });
  }

  return rows.filter((row) => {
    if (preset && !preset.test(row)) return false;

    if (tokens.length > 0) {
      const haystack = normalizeText(`${row.symbol} ${row.name}`);
      for (const token of tokens) {
        if (!haystack.includes(token)) return false;
      }
    }

    for (const filter of activeFilters) {
      const value = finite(row[filter.field]);
      if (value == null) return false;
      if (filter.min != null && value < filter.min) return false;
      if (filter.max != null && value > filter.max) return false;
    }

    return true;
  });
}

/* ------------------------------------------------------------------ */
/* Amplitud del mercado                                                */
/* ------------------------------------------------------------------ */

export interface ScreenerAmplitude {
  up: number;
  flat: number;
  down: number;
  missing: number;
  avgChangePct: number | null;
  total: number;
}

export function screenerAmplitude(rows: ScreenerRow[]): ScreenerAmplitude {
  let up = 0;
  let flat = 0;
  let down = 0;
  let missing = 0;
  let sum = 0;
  let counted = 0;

  for (const row of rows) {
    const value = finite(row.changePct);
    if (value == null) {
      missing += 1;
      continue;
    }
    if (value > 0) up += 1;
    else if (value < 0) down += 1;
    else flat += 1;
    sum += value;
    counted += 1;
  }

  return {
    up,
    flat,
    down,
    missing,
    avgChangePct: counted > 0 ? sum / counted : null,
    total: rows.length,
  };
}

/* ------------------------------------------------------------------ */
/* Exportación CSV                                                     */
/* ------------------------------------------------------------------ */

const CSV_HEADERS = [
  "Símbolo",
  "Nombre",
  "Último",
  "Variación día %",
  "1S %",
  "1M %",
  "YTD %",
  "1A %",
  "RSI 14",
  "Distancia 50D %",
  "Distancia 200D %",
  "Distancia máx. 52S %",
  "P/E",
  "Rentabilidad %",
  "Capitalización $",
  "Próximos resultados",
] as const;

function csvEscape(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

function csvNumber(value: number | null | undefined): string {
  const num = finite(value);
  if (num == null) return "";
  return String(num);
}

function csvDate(timestamp: number | null | undefined): string {
  const ms = finite(timestamp);
  if (ms == null) return "";
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return "";
  return date.toISOString().slice(0, 10);
}

/** CSV estándar (separador coma, comillas dobles escapadas, CRLF) con 16 columnas. */
export function screenerToCsv(rows: ScreenerRow[]): string {
  const lines: string[] = [CSV_HEADERS.map(csvEscape).join(",")];

  for (const row of rows) {
    const cells: string[] = [
      row.symbol,
      row.name,
      csvNumber(row.price),
      csvNumber(row.changePct),
      csvNumber(row.perf1w),
      csvNumber(row.perf1m),
      csvNumber(row.perfYtd),
      csvNumber(row.perf1y),
      csvNumber(row.rsi14),
      csvNumber(row.dist50),
      csvNumber(row.dist200),
      csvNumber(row.off52High),
      csvNumber(row.pe),
      csvNumber(row.dividendYield),
      csvNumber(row.marketCap),
      csvDate(row.nextEarnings),
    ];
    lines.push(cells.map(csvEscape).join(","));
  }

  return `${lines.join("\r\n")}\r\n`;
}

/* ------------------------------------------------------------------ */
/* Importación / exportación de listas TradingView                     */
/* ------------------------------------------------------------------ */

/** Prefijos de exchanges cripto que la app entiende y conserva en el símbolo. */
const CRYPTO_PREFIXES = new Set([
  "BINANCE",
  "BINANCE_FUTURES",
  "COINBASE",
  "BYBIT",
  "BYBIT_FUTURES",
]);

export const MAX_TV_IMPORT = 200;

export interface TvListItem {
  symbol: string;
  name: string;
}

/**
 * Convierte una lista de TradingView en items de watchlist. Acepta líneas
 * `EXCHANGE:TICKER,Nombre`, `TICKER` y comentarios `#`. Quita prefijos
 * bursátiles y conserva los de exchanges cripto soportados por la app.
 */
export function parseTvList(text: string): TvListItem[] {
  const result: TvListItem[] = [];
  if (!text) return result;
  const seen = new Set<string>();

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;

    const comma = line.indexOf(",");
    const symbolPart = (comma >= 0 ? line.slice(0, comma) : line).trim();
    const namePart = comma >= 0 ? line.slice(comma + 1).trim() : "";
    if (!symbolPart) continue;

    let symbol = symbolPart.replace(/\s+/g, "");
    let ticker = symbol;
    const colon = symbolPart.indexOf(":");
    if (colon >= 0) {
      const prefix = symbolPart.slice(0, colon).trim().toUpperCase();
      ticker = symbolPart.slice(colon + 1).replace(/\s+/g, "");
      if (!ticker) continue;
      symbol = CRYPTO_PREFIXES.has(prefix) ? `${prefix}:${ticker}` : ticker;
    }
    if (!symbol) continue;

    const key = symbol.toUpperCase();
    if (seen.has(key)) continue;
    seen.add(key);

    result.push({ symbol, name: namePart || ticker });
    if (result.length >= MAX_TV_IMPORT) break;
  }

  return result;
}

/** Lista de seguimiento en formato TradingView: una línea `SIMBOLO,Nombre`. */
export function watchlistToTvText(items: WatchItem[]): string {
  return items
    .map((item) => {
      const name = (item.name ?? "").replace(/[\r\n]+/g, " ").trim();
      return `${item.symbol},${name}`;
    })
    .join("\n");
}

/* ------------------------------------------------------------------ */
/* Mapa de calor                                                       */
/* ------------------------------------------------------------------ */

export interface HeatmapColor {
  backgroundColor: string;
  borderColor: string;
  textColor: string;
}

interface ParsedColor {
  rgb: [number, number, number];
  alpha: number;
}

function parseColor(color: string): ParsedColor | null {
  const value = color.trim();
  const hex = /^#([0-9a-f]{3,8})$/i.exec(value);
  if (hex) {
    const body = hex[1];
    if (body.length === 3 || body.length === 4) {
      const r = parseInt(`${body[0]}${body[0]}`, 16);
      const g = parseInt(`${body[1]}${body[1]}`, 16);
      const b = parseInt(`${body[2]}${body[2]}`, 16);
      const a = body.length === 4 ? parseInt(`${body[3]}${body[3]}`, 16) / 255 : 1;
      return { rgb: [r, g, b], alpha: a };
    }
    if (body.length === 6 || body.length === 8) {
      const r = parseInt(body.slice(0, 2), 16);
      const g = parseInt(body.slice(2, 4), 16);
      const b = parseInt(body.slice(4, 6), 16);
      const a = body.length === 8 ? parseInt(body.slice(6, 8), 16) / 255 : 1;
      return { rgb: [r, g, b], alpha: a };
    }
    return null;
  }
  const rgb = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+%?))?\s*\)$/i.exec(
    value,
  );
  if (rgb) {
    const r = clamp(Math.round(Number(rgb[1])), 0, 255);
    const g = clamp(Math.round(Number(rgb[2])), 0, 255);
    const b = clamp(Math.round(Number(rgb[3])), 0, 255);
    let a = 1;
    if (rgb[4]) {
      a = rgb[4].endsWith("%")
        ? Number(rgb[4].slice(0, -1)) / 100
        : Number(rgb[4]);
    }
    if (![r, g, b, a].every((n) => Number.isFinite(n))) return null;
    return { rgb: [r, g, b], alpha: clamp(a, 0, 1) };
  }
  return null;
}

function supportsColorMix(): boolean {
  if (typeof CSS === "undefined" || typeof CSS.supports !== "function") {
    return true;
  }
  try {
    return CSS.supports("color", "color-mix(in srgb, #22c55e 50%, transparent)");
  } catch {
    return false;
  }
}

/** Color con alfa usando `color-mix` y con reserva `rgba()` si no hay soporte. */
function colorWithAlpha(color: string, alpha: number): string {
  const a = clamp(alpha, 0, 1);
  const percent = Math.round(a * 100);
  if (supportsColorMix()) {
    return `color-mix(in srgb, ${color} ${percent}%, transparent)`;
  }
  const parsed = parseColor(color);
  if (parsed) {
    const [r, g, b] = parsed.rgb;
    return `rgba(${r}, ${g}, ${b}, ${Number((parsed.alpha * a).toFixed(3))})`;
  }
  return `rgba(138, 147, 168, ${Number(a.toFixed(3))})`;
}

/**
 * Colores de un tile del mapa de calor según el rendimiento del periodo.
 * Neutro para 0 o sin dato; intensidad creciente hasta ~0.55 de alfa a ±5 %.
 */
export function heatmapColor(
  perfPct: number | null,
  upColor: string,
  downColor: string,
): HeatmapColor {
  const value = finite(perfPct);
  if (value == null || value === 0) {
    return {
      backgroundColor: colorWithAlpha("var(--fg)", 0.05),
      borderColor: "var(--line)",
      textColor: "var(--fg)",
    };
  }

  const abs = Math.abs(value);
  let alpha: number;
  if (abs <= 1) {
    alpha = 0.04 + abs * 0.12;
  } else if (abs < 5) {
    alpha = 0.16 + ((abs - 1) / 4) * 0.39;
  } else {
    alpha = 0.55;
  }
  alpha = clamp(alpha, 0.04, 0.55);

  const color = value > 0 ? upColor : downColor;
  const borderAlpha = clamp(alpha + 0.18, 0.2, 0.7);

  return {
    backgroundColor: colorWithAlpha(color, alpha),
    borderColor: colorWithAlpha(color, borderAlpha),
    textColor: "var(--fg)",
  };
}

const HEATMAP_MIN_WEIGHT = 0.35;
const HEATMAP_MAX_WEIGHT = 4;
const HEATMAP_DEFAULT_WEIGHT = 0.6;
const HEATMAP_CAP_REFERENCE = 1e11;

/**
 * Peso relativo (raíz cuadrada de la capitalización, acotada) para el mosaico.
 * Sin capitalización devuelve un peso intermedio para que el tile no desaparezca.
 */
export function heatmapWeight(row: ScreenerRow): number {
  const cap = finite(row.marketCap);
  if (cap == null || cap <= 0) return HEATMAP_DEFAULT_WEIGHT;
  const weight = Math.sqrt(cap / HEATMAP_CAP_REFERENCE);
  return clamp(weight, HEATMAP_MIN_WEIGHT, HEATMAP_MAX_WEIGHT);
}

export function heatmapFlexGrow(
  row: ScreenerRow,
  weightMode: HeatmapWeight,
): number {
  if (weightMode === "equal") return 1;
  return heatmapWeight(row);
}

/** Rendimiento (%) que representa cada fila según el periodo del mapa de calor. */
export function heatmapPeriodValue(
  row: ScreenerRow,
  period: HeatmapPeriod,
): number | null {
  switch (period) {
    case "1D":
      return finite(row.changePct);
    case "1W":
      return finite(row.perf1w);
    case "1M":
      return finite(row.perf1m);
    case "YTD":
      return finite(row.perfYtd);
    case "1Y":
      return finite(row.perf1y);
    default:
      return null;
  }
}

/* ------------------------------------------------------------------ */
/* Formateo de celdas                                                  */
/* ------------------------------------------------------------------ */

function formatPlainValue(field: ScreenField, value: number): string {
  switch (field) {
    case "price":
      return `$${value.toFixed(Math.abs(value) >= 1 ? 2 : 4)}`;
    case "pe":
      return value.toFixed(1);
    case "relVolume":
      return `${value.toFixed(2)}×`;
    case "dividendYield":
      return `${value.toFixed(2)}%`;
    case "marketCap":
      return `$${formatCompact(value)}`;
    case "rsi14":
      return value.toFixed(1);
    default:
      return formatSignedPercent(value);
  }
}

/** Valor de un filtro formateado con su unidad (p. ej. `+5.00%`, `$1.50T`). */
export function formatScreenValue(
  field: ScreenField,
  value: number | null | undefined,
): string {
  const num = finite(value);
  if (num == null) return "—";
  return formatPlainValue(field, num);
}

/** Celda ya formateada de una fila del screener para un campo concreto. */
export function formatScreenerCell(
  field: ScreenField,
  row: ScreenerRow,
): string {
  const num = finite(row[field]);
  if (num == null) return "—";
  return formatPlainValue(field, num);
}
