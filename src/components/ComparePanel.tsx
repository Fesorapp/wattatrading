import * as React from "react";
import {
  AlertTriangle,
  ChartLine,
  Loader2,
  Plus,
  RefreshCw,
  Scale,
  X,
} from "lucide-react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { api } from "@/lib/api";
import { formatQuotePrice, toneClass } from "@/lib/format";
import { INTERVAL_LABELS, INTERVAL_SECONDS, rangeDef } from "@/lib/market";
import type { Candle, ChartResponse, IntervalKey, RangeKey } from "@/lib/types";
import { cn } from "@/lib/utils";

/** Comparables máximos: el símbolo actual + 3 comparables = 4 series. */
const MAX_COMPARABLES = 3;

/** Paleta de series: el símbolo actual usa la marca; el resto, hex válidos en SVG. */
const SERIES_COLORS = ["var(--brand)", "#f59e0b", "#a855f7", "#22c55e"];

const PRESETS: Array<{ symbol: string; label: string }> = [
  { symbol: "SPY", label: "vs SPY" },
  { symbol: "QQQ", label: "vs QQQ" },
  { symbol: "BTC-USD", label: "vs BTC-USD" },
];

const SECTOR_ETFS: Array<{ symbol: string; name: string }> = [
  { symbol: "XLK", name: "Tecnología" },
  { symbol: "XLF", name: "Financiero" },
  { symbol: "XLE", name: "Energía" },
  { symbol: "XLV", name: "Salud" },
  { symbol: "XLY", name: "Consumo discrecional" },
  { symbol: "XLP", name: "Consumo básico" },
  { symbol: "XLI", name: "Industrial" },
  { symbol: "XLU", name: "Servicios públicos" },
  { symbol: "XLB", name: "Materiales" },
  { symbol: "XLRE", name: "Inmobiliario" },
  { symbol: "XLC", name: "Comunicaciones" },
];

const FMT_1 = new Intl.NumberFormat("es-ES", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});
const FMT_2 = new Intl.NumberFormat("es-ES", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const FMT_RATIO = new Intl.NumberFormat("es-ES", {
  maximumSignificantDigits: 4,
});

interface CompareRow {
  t: number;
  [key: string]: number;
}

interface CleanSeries {
  symbol: string;
  name: string;
  candles: Candle[];
}

interface AlignedSeries {
  symbol: string;
  name: string;
  color: string;
  key: string;
  closes: number[];
  pct: number[];
  lastPrice: number;
  changePct: number;
}

interface CompareData {
  times: number[];
  series: AlignedSeries[];
}

interface RatioInfo {
  points: Array<{ t: number; v: number }>;
  changePct: number;
  last: number;
}

function normalizeKey(symbol: string): string {
  return symbol.trim().toUpperCase();
}

function chipClass(active: boolean): string {
  return cn(
    "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-medium leading-none transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20",
    active
      ? "border-brand/40 bg-brand/10 text-brand hover:border-brand/60"
      : "border-line bg-white/[0.03] text-muted hover:border-line-strong hover:text-fg",
  );
}

/** Separa por comas, punto y coma, espacios o puntos; mayúsculas y sin duplicados. */
function parseSymbolInput(raw: string): string[] {
  const out: string[] = [];
  for (const part of raw.toUpperCase().split(/[\s,;.]+/)) {
    const symbol = part.replace(/[^A-Z0-9^=:-]/g, "");
    if (!symbol || out.includes(symbol)) continue;
    out.push(symbol);
  }
  return out;
}

/** Velas con cierre finito y positivo, tiempo creciente y sin marcas duplicadas. */
function cleanCandles(candles: Candle[]): Candle[] {
  const sorted = candles
    .filter(
      (candle) =>
        Number.isFinite(candle.time) &&
        Number.isFinite(candle.close) &&
        candle.close > 0,
    )
    .sort((a, b) => a.time - b.time);
  const out: Candle[] = [];
  for (const candle of sorted) {
    const last = out[out.length - 1];
    if (last && last.time === candle.time) {
      out[out.length - 1] = candle;
      continue;
    }
    out.push(candle);
  }
  return out;
}

/**
 * Alinea todas las series por marca temporal común (intersección con la serie
 * de referencia). Si no hay marcas comunes suficientes (p. ej. cripto 24/7
 * frente a bolsa), alinea por índice anclando por el final.
 */
function alignSeries(input: CleanSeries[], reference: string): CompareData | null {
  const ref = input.find((series) => series.symbol === reference) ?? input[0];
  if (!ref) return null;

  const maps = input.map(
    (series) =>
      new Map<number, number>(series.candles.map((c) => [c.time, c.close])),
  );

  let times: number[] = [];
  for (const candle of ref.candles) {
    if (maps.every((map) => map.has(candle.time))) times.push(candle.time);
  }

  let closesBySeries: number[][] = [];
  if (times.length >= 2) {
    closesBySeries = maps.map((map) =>
      times.map((time) => map.get(time) ?? Number.NaN),
    );
  } else {
    let count = Number.POSITIVE_INFINITY;
    for (const series of input) count = Math.min(count, series.candles.length);
    if (!Number.isFinite(count) || count < 2) return null;
    times = [];
    for (let index = 0; index < count; index += 1) {
      const candle = ref.candles[ref.candles.length - count + index];
      if (!candle) return null;
      times.push(candle.time);
    }
    closesBySeries = input.map((series) =>
      series.candles
        .slice(series.candles.length - count)
        .map((candle) => candle.close),
    );
  }

  const series: AlignedSeries[] = [];
  for (let index = 0; index < input.length; index += 1) {
    const meta = input[index];
    const closes = closesBySeries[index];
    if (!meta || !closes || closes.length !== times.length) continue;
    if (!closes.every((value) => Number.isFinite(value) && value > 0)) continue;
    const base = closes.at(0);
    const last = closes.at(-1);
    if (base == null || last == null || base <= 0) continue;
    const colorIndex = series.length % SERIES_COLORS.length;
    series.push({
      symbol: meta.symbol,
      name: meta.name,
      color: SERIES_COLORS[colorIndex] ?? "#22c55e",
      key: `v${series.length}`,
      closes,
      pct: closes.map((value) => (value / base - 1) * 100),
      lastPrice: meta.candles.at(-1)?.close ?? last,
      changePct: (last / base - 1) * 100,
    });
  }

  if (series.length === 0) return null;
  return { times, series };
}

function formatPct(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "—";
  const sign = value > 0 ? "+" : value < 0 ? "-" : "";
  return `${sign}${FMT_2.format(Math.abs(value))}%`;
}

function formatPctTick(value: number): string {
  if (!Number.isFinite(value)) return "";
  const sign = value > 0 ? "+" : value < 0 ? "-" : "";
  return `${sign}${FMT_1.format(Math.abs(value))}%`;
}

/** Diferencial en puntos porcentuales. */
function formatPp(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "—";
  const sign = value > 0 ? "+" : value < 0 ? "-" : "";
  return `${sign}${FMT_2.format(Math.abs(value))} pp`;
}

function formatRatioValue(value: number): string {
  if (!Number.isFinite(value)) return "—";
  return FMT_RATIO.format(value);
}

function isIntraday(interval: IntervalKey): boolean {
  return INTERVAL_SECONDS[interval] < 86_400;
}

function formatAxisTick(
  seconds: number,
  interval: IntervalKey,
  rangeKey: RangeKey,
): string {
  if (!Number.isFinite(seconds)) return "";
  const date = new Date(seconds * 1000);
  if (isIntraday(interval)) {
    return date.toLocaleString("es-ES", {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  }
  const withYear = rangeKey === "5A" || rangeKey === "MAX";
  return date.toLocaleDateString(
    "es-ES",
    withYear
      ? { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }
      : { day: "numeric", month: "short", timeZone: "UTC" },
  );
}

function formatTooltipTime(seconds: number, interval: IntervalKey): string {
  if (!Number.isFinite(seconds)) return "—";
  const date = new Date(seconds * 1000);
  if (isIntraday(interval)) {
    return date.toLocaleString("es-ES", {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  }
  return date.toLocaleDateString("es-ES", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function ComparePanel({
  symbol,
  rangeKey,
  interval,
  onSelectSymbol,
  className,
}: {
  symbol: string;
  rangeKey: RangeKey;
  interval: IntervalKey;
  onSelectSymbol?: (symbol: string) => void;
  className?: string;
}) {
  const symbolKey = normalizeKey(symbol);
  const [comps, setComps] = React.useState<string[]>(() =>
    symbolKey === "SPY" ? [] : ["SPY"],
  );
  const [input, setInput] = React.useState("");
  const [hint, setHint] = React.useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = React.useState(0);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [failed, setFailed] = React.useState<string[]>([]);
  const [data, setData] = React.useState<CompareData | null>(null);
  const [ratioA, setRatioA] = React.useState("");
  const [ratioB, setRatioB] = React.useState("");

  const activeComps = React.useMemo(
    () => comps.filter((item) => item !== symbolKey),
    [comps, symbolKey],
  );
  const fetchSymbols = React.useMemo(
    () => [symbolKey, ...activeComps],
    [symbolKey, activeComps],
  );

  React.useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setFailed([]);
    setData(null);

    const range = rangeDef(rangeKey).range;

    Promise.allSettled(
      fetchSymbols.map((item) => api.fetchChart(item, range, interval)),
    )
      .then((results) => {
        if (cancelled) return;
        const charts = new Map<string, ChartResponse>();
        const skipped: string[] = [];
        results.forEach((result, index) => {
          const sym = fetchSymbols[index];
          if (!sym) return;
          if (result.status === "fulfilled") charts.set(sym, result.value);
          else skipped.push(sym);
        });

        const mainChart = charts.get(symbolKey);
        if (!mainChart) {
          setFailed(Array.from(new Set(skipped)));
          setError(
            `No se pudo cargar ${symbolKey}. Comprueba el símbolo o vuelve a intentarlo.`,
          );
          setLoading(false);
          return;
        }

        const clean: CleanSeries[] = [];
        for (const sym of fetchSymbols) {
          const chart = charts.get(sym);
          if (!chart) continue;
          const candles = cleanCandles(chart.candles);
          if (candles.length < 2) {
            skipped.push(sym);
            continue;
          }
          clean.push({ symbol: sym, name: chart.name ?? sym, candles });
        }

        setFailed(Array.from(new Set(skipped)));
        setData(alignSeries(clean, symbolKey));
        setLoading(false);
      })
      .catch((reason: unknown) => {
        if (cancelled) return;
        setData(null);
        setError(
          reason instanceof Error
            ? reason.message
            : "No se pudo cargar la comparación.",
        );
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [fetchSymbols, rangeKey, interval, symbolKey, reloadNonce]);

  const seriesList = data?.series ?? [];
  const mainSeries =
    seriesList.find((series) => series.symbol === symbolKey) ?? null;
  const seriesByKey = React.useMemo(
    () => new Map((data?.series ?? []).map((series) => [series.key, series])),
    [data],
  );

  const chartRows = React.useMemo<CompareRow[]>(() => {
    if (!data) return [];
    return data.times.map((t, index) => {
      const row: CompareRow = { t };
      for (const series of data.series) {
        const value = series.pct[index];
        if (value != null && Number.isFinite(value)) row[series.key] = value;
      }
      return row;
    });
  }, [data]);

  const effectiveA = seriesList.some((series) => series.symbol === ratioA)
    ? ratioA
    : (seriesList[0]?.symbol ?? "");
  const effectiveB = seriesList.some((series) => series.symbol === ratioB)
    ? ratioB
    : (seriesList.find((series) => series.symbol !== effectiveA)?.symbol ??
      seriesList[0]?.symbol ??
      "");

  const ratioInfo = React.useMemo<RatioInfo | null>(() => {
    if (!data || !effectiveA || !effectiveB || effectiveA === effectiveB) {
      return null;
    }
    const seriesA = data.series.find((s) => s.symbol === effectiveA);
    const seriesB = data.series.find((s) => s.symbol === effectiveB);
    if (!seriesA || !seriesB) return null;
    const raw: number[] = [];
    for (let index = 0; index < data.times.length; index += 1) {
      const closeA = seriesA.closes[index];
      const closeB = seriesB.closes[index];
      if (closeA == null || closeB == null || closeB <= 0) return null;
      const value = closeA / closeB;
      if (!Number.isFinite(value)) return null;
      raw.push(value);
    }
    const base = raw.at(0);
    const last = raw.at(-1);
    if (base == null || last == null || base <= 0) return null;
    const points: Array<{ t: number; v: number }> = [];
    for (let index = 0; index < raw.length; index += 1) {
      const value = raw[index];
      const t = data.times[index];
      if (value == null || t == null) continue;
      points.push({ t, v: (value / base) * 100 });
    }
    if (points.length < 2) return null;
    return { points, changePct: (last / base - 1) * 100, last };
  }, [data, effectiveA, effectiveB]);

  function toggleComparable(target: string) {
    const sym = normalizeKey(target);
    if (!sym) return;
    setHint(null);
    if (sym === symbolKey) {
      setHint(`${sym} es el símbolo actual.`);
      return;
    }
    if (activeComps.includes(sym)) {
      setComps(comps.filter((item) => item !== sym));
      return;
    }
    if (activeComps.length >= MAX_COMPARABLES) {
      setHint("Máximo 3 comparables (4 series en total).");
      return;
    }
    setComps([...comps, sym]);
  }

  function removeComparable(target: string) {
    setHint(null);
    setComps(comps.filter((item) => item !== target));
  }

  function addFromInput(event: React.SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = parseSymbolInput(input);
    if (parsed.length === 0) {
      setHint("Escribe un símbolo válido (p. ej. MSFT).");
      return;
    }
    const next = [...comps];
    const ignored: string[] = [];
    let full = false;
    for (const sym of parsed) {
      if (sym === symbolKey || next.includes(sym)) {
        ignored.push(sym);
        continue;
      }
      const activeCount = next.filter((item) => item !== symbolKey).length;
      if (activeCount >= MAX_COMPARABLES) {
        full = true;
        continue;
      }
      next.push(sym);
    }
    if (next.length === comps.length) {
      setHint(
        full
          ? "Máximo 3 comparables (4 series en total)."
          : `${ignored.join(", ")} ya está en la comparación o es el símbolo actual.`,
      );
      return;
    }
    setComps(next);
    setInput("");
    if (full) {
      setHint("Máximo 3 comparables (4 series en total).");
    } else if (ignored.length > 0) {
      setHint(
        `Ignorado${ignored.length === 1 ? "" : "s"}: ${ignored.join(", ")}.`,
      );
    } else {
      setHint(null);
    }
  }

  const ratioLabel =
    effectiveA && effectiveB ? `${effectiveA} / ${effectiveB}` : "";

  return (
    <section className={cn("panel flex min-h-0 flex-col p-4", className)}>
      <header className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-[10.5px] font-semibold uppercase tracking-[0.11em] text-muted">
            Comparar rendimiento
          </h2>
          <div className="mt-0.5 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span className="num text-[12.5px] font-medium text-fg">
              {symbolKey}
            </span>
            <span className="text-[10.5px] text-dim">
              {rangeKey} · {INTERVAL_LABELS[interval]}
            </span>
          </div>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          onClick={() => setReloadNonce((value) => value + 1)}
          disabled={loading}
          title="Recargar comparación"
          aria-label="Recargar comparación"
        >
          <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} />
        </Button>
      </header>

      <div className="mt-3 space-y-1.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {PRESETS.map((preset) => {
            const active = activeComps.includes(preset.symbol);
            return (
              <button
                key={preset.symbol}
                type="button"
                onClick={() => toggleComparable(preset.symbol)}
                aria-pressed={active}
                className={chipClass(active)}
              >
                {preset.label}
              </button>
            );
          })}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[10px] uppercase tracking-[0.08em] text-dim">
            vs sector
          </span>
          {SECTOR_ETFS.map((sector) => {
            const active = activeComps.includes(sector.symbol);
            return (
              <button
                key={sector.symbol}
                type="button"
                onClick={() => toggleComparable(sector.symbol)}
                aria-pressed={active}
                title={`vs ${sector.symbol}: ${sector.name}`}
                className={chipClass(active)}
              >
                {sector.symbol}
              </button>
            );
          })}
        </div>
      </div>

      <form className="mt-2 flex items-center gap-1.5" onSubmit={addFromInput}>
        <Input
          value={input}
          onChange={(event) => {
            setInput(event.target.value);
            if (hint) setHint(null);
          }}
          placeholder="Añadir símbolo: MSFT, GOOGL…"
          aria-label="Añadir símbolo para comparar"
          autoComplete="off"
          spellCheck={false}
          className="h-8 text-[12px]"
        />
        <Button
          type="submit"
          size="sm"
          variant="default"
          disabled={input.trim().length === 0}
        >
          <Plus className="h-3.5 w-3.5" />
          Añadir
        </Button>
      </form>
      {hint ? <p className="mt-1.5 text-[10.5px] text-warn">{hint}</p> : null}

      {activeComps.length > 0 ? (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {activeComps.map((item) => (
            <span
              key={item}
              className="inline-flex items-center gap-1 rounded-full border border-line-strong bg-white/[0.05] py-0.5 pl-2 pr-1 text-[10.5px] font-medium leading-none text-fg"
            >
              <span className="num">{item}</span>
              <button
                type="button"
                onClick={() => removeComparable(item)}
                title={`Quitar ${item}`}
                aria-label={`Quitar ${item} de la comparación`}
                className="inline-flex h-4 w-4 items-center justify-center rounded-full text-muted transition-colors hover:bg-down/15 hover:text-down focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      ) : (
        <p className="mt-2 text-[10.5px] text-dim">
          Sin comparables. Elige un preset o escribe un símbolo para añadirlo.
        </p>
      )}

      {!loading && !error && failed.length > 0 ? (
        <p className="mt-2 rounded-[8px] border border-warn/25 bg-warn/10 px-2.5 py-1.5 text-[10.5px] text-warn">
          No se pudo cargar: {failed.join(", ")}. Se omite
          {failed.length === 1 ? "" : "n"} en la comparación.
        </p>
      ) : null}

      {loading ? (
        <div className="mt-3 flex h-[260px] flex-col items-center justify-center gap-2 rounded-[10px] border border-line bg-panel-2 text-[11.5px] text-muted">
          <Loader2 className="h-4 w-4 animate-spin text-dim" />
          Cargando comparación…
        </div>
      ) : error ? (
        <div className="mt-3 flex flex-col items-center justify-center gap-2 rounded-[10px] border border-line bg-panel-2 px-4 py-6 text-center">
          <AlertTriangle className="h-4 w-4 text-down" />
          <p className="text-[12px] text-fg">{error}</p>
          <Button
            type="button"
            variant="default"
            size="sm"
            onClick={() => setReloadNonce((value) => value + 1)}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Reintentar
          </Button>
        </div>
      ) : data === null || data.series.length === 0 ? (
        <div className="mt-3 flex h-[260px] flex-col items-center justify-center gap-2 rounded-[10px] border border-line bg-panel-2 px-4 text-center">
          <ChartLine className="h-4 w-4 text-dim" />
          <p className="text-[11.5px] text-muted">
            Sin datos suficientes para comparar.
          </p>
          <p className="max-w-[280px] text-[10.5px] leading-relaxed text-dim">
            Prueba con otro rango o intervalo, o elige comparables con histórico
            en este periodo.
          </p>
        </div>
      ) : (
        <>
          <div className="mt-3">
            <div
              className="h-[240px] w-full"
              role="img"
              aria-label={`Rendimiento porcentual comparado de ${data.series.map((series) => series.symbol).join(", ")}`}
            >
              <ResponsiveContainer width="100%" height="100%">
                <LineChart
                  data={chartRows}
                  margin={{ top: 6, right: 8, bottom: 0, left: 0 }}
                >
                  <CartesianGrid
                    stroke="var(--line)"
                    strokeOpacity={0.75}
                    vertical={false}
                  />
                  <ReferenceLine
                    y={0}
                    stroke="var(--line-strong)"
                    strokeDasharray="3 3"
                  />
                  <XAxis
                    dataKey="t"
                    tickFormatter={(value) =>
                      formatAxisTick(Number(value), interval, rangeKey)
                    }
                    tick={{ fill: "var(--muted)", fontSize: 10 }}
                    tickLine={false}
                    axisLine={{ stroke: "var(--line)" }}
                    minTickGap={36}
                    interval="preserveStartEnd"
                    tickMargin={6}
                  />
                  <YAxis
                    domain={["auto", "auto"]}
                    tickFormatter={(value) => formatPctTick(Number(value))}
                    tick={{ fill: "var(--muted)", fontSize: 10 }}
                    tickLine={false}
                    axisLine={false}
                    width={56}
                  />
                  <Tooltip
                    isAnimationActive={false}
                    cursor={{ stroke: "var(--line-strong)", strokeWidth: 1 }}
                    content={({ active, payload, label }) => {
                      if (!active || !payload || payload.length === 0) {
                        return null;
                      }
                      const seconds =
                        typeof label === "number" ? label : Number(label ?? NaN);
                      return (
                        <div className="rounded-[8px] border border-line-strong bg-panel-3 px-2.5 py-1.5 text-[11.5px] shadow-[0_12px_32px_-12px_rgba(0,0,0,0.85)]">
                          <div className="whitespace-nowrap text-[10.5px] text-muted">
                            {Number.isFinite(seconds)
                              ? formatTooltipTime(seconds, interval)
                              : "—"}
                          </div>
                          <div className="mt-1 flex flex-col gap-0.5">
                            {payload.map((entry) => {
                              const key = String(entry.dataKey ?? "");
                              const item = seriesByKey.get(key);
                              if (!item) return null;
                              const value =
                                typeof entry.value === "number" &&
                                Number.isFinite(entry.value)
                                  ? entry.value
                                  : null;
                              return (
                                <div
                                  key={key}
                                  className="flex items-center justify-between gap-4 whitespace-nowrap"
                                >
                                  <span className="flex items-center gap-1.5 text-fg">
                                    <span
                                      className="inline-block h-1.5 w-1.5 rounded-full"
                                      style={{ backgroundColor: item.color }}
                                    />
                                    {item.symbol}
                                  </span>
                                  <span
                                    className={cn(
                                      "num font-medium",
                                      toneClass(value),
                                    )}
                                  >
                                    {formatPct(value)}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    }}
                  />
                  {data.series.map((series) => (
                    <Line
                      key={series.symbol}
                      type="monotone"
                      dataKey={series.key}
                      name={series.symbol}
                      stroke={series.color}
                      strokeWidth={1.75}
                      strokeLinejoin="round"
                      strokeLinecap="round"
                      dot={false}
                      activeDot={{
                        r: 3,
                        fill: series.color,
                        stroke: "var(--panel)",
                        strokeWidth: 1,
                      }}
                      isAnimationActive={false}
                      connectNulls
                    />
                  ))}
                </LineChart>
              </ResponsiveContainer>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
              {data.series.map((series) => (
                <span
                  key={series.symbol}
                  className="inline-flex items-center gap-1.5 text-[11px]"
                  title={series.name}
                >
                  <span
                    className="inline-block h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: series.color }}
                  />
                  <span className="num font-medium text-fg">
                    {series.symbol}
                  </span>
                  <span className={cn("num", toneClass(series.changePct))}>
                    {formatPct(series.changePct)}
                  </span>
                </span>
              ))}
            </div>
          </div>

          <div className="mt-3 overflow-x-auto rounded-[10px] border border-line">
            <table className="w-full border-collapse text-left text-[11.5px]">
              <thead>
                <tr className="border-b border-line text-[10px] uppercase tracking-[0.08em] text-dim">
                  <th className="px-2.5 py-1.5 font-medium">Símbolo</th>
                  <th className="px-2.5 py-1.5 text-right font-medium">Último</th>
                  <th className="px-2.5 py-1.5 text-right font-medium">Periodo</th>
                  <th className="px-2.5 py-1.5 text-right font-medium">
                    Dif. vs {symbolKey}
                  </th>
                  {onSelectSymbol ? (
                    <th className="px-2.5 py-1.5 text-right font-medium">
                      <span className="sr-only">Acciones</span>
                    </th>
                  ) : null}
                </tr>
              </thead>
              <tbody>
                {data.series.map((series) => {
                  const isMain = series.symbol === symbolKey;
                  const diff =
                    mainSeries && !isMain
                      ? series.changePct - mainSeries.changePct
                      : null;
                  return (
                    <tr
                      key={series.symbol}
                      className="border-b border-line/60 last:border-0"
                    >
                      <td className="px-2.5 py-1.5">
                        <span className="inline-flex items-center gap-1.5">
                          <span
                            className="inline-block h-2 w-2 shrink-0 rounded-full"
                            style={{ backgroundColor: series.color }}
                          />
                          <span
                            className="num font-medium text-fg"
                            title={series.name}
                          >
                            {series.symbol}
                          </span>
                        </span>
                      </td>
                      <td className="num px-2.5 py-1.5 text-right text-fg">
                        {formatQuotePrice(series.symbol, series.lastPrice)}
                      </td>
                      <td
                        className={cn(
                          "num px-2.5 py-1.5 text-right font-medium",
                          toneClass(series.changePct),
                        )}
                      >
                        {formatPct(series.changePct)}
                      </td>
                      <td
                        className={cn(
                          "num px-2.5 py-1.5 text-right",
                          isMain || diff == null ? "text-dim" : toneClass(diff),
                        )}
                      >
                        {isMain || diff == null ? "—" : formatPp(diff)}
                      </td>
                      {onSelectSymbol ? (
                        <td className="px-2.5 py-1.5 text-right">
                          {!isMain ? (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="h-6 px-2 text-[10.5px]"
                              onClick={() => onSelectSymbol(series.symbol)}
                              title={`Ver ${series.symbol}`}
                            >
                              Ver
                            </Button>
                          ) : null}
                        </td>
                      ) : null}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="mt-3 rounded-[10px] border border-line bg-panel-2/60 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.11em] text-muted">
                <Scale className="h-3.5 w-3.5 text-dim" />
                Ratio
              </h3>
              {ratioInfo ? (
                <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10.5px] text-dim">
                  <span>
                    {ratioLabel}:{" "}
                    <span className="num text-muted">
                      {formatRatioValue(ratioInfo.last)}
                    </span>
                  </span>
                  <span>
                    Variación:{" "}
                    <span
                      className={cn(
                        "num font-medium",
                        toneClass(ratioInfo.changePct),
                      )}
                    >
                      {formatPct(ratioInfo.changePct)}
                    </span>
                  </span>
                </span>
              ) : null}
            </div>

            {seriesList.length < 2 ? (
              <p className="mt-2 text-[11px] text-dim">
                Añade al menos un comparable para calcular el ratio entre dos
                series.
              </p>
            ) : (
              <>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  <div className="min-w-0">
                    <span className="mb-1 block text-[10px] text-dim">
                      Serie A (numerador)
                    </span>
                    <Select value={effectiveA} onValueChange={setRatioA}>
                      <SelectTrigger
                        aria-label="Serie A del ratio"
                        className="h-8 w-full text-[11.5px]"
                      >
                        <SelectValue placeholder="Serie A" />
                      </SelectTrigger>
                      <SelectContent>
                        {seriesList.map((series) => (
                          <SelectItem key={series.symbol} value={series.symbol}>
                            {series.symbol}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="min-w-0">
                    <span className="mb-1 block text-[10px] text-dim">
                      Serie B (denominador)
                    </span>
                    <Select value={effectiveB} onValueChange={setRatioB}>
                      <SelectTrigger
                        aria-label="Serie B del ratio"
                        className="h-8 w-full text-[11.5px]"
                      >
                        <SelectValue placeholder="Serie B" />
                      </SelectTrigger>
                      <SelectContent>
                        {seriesList.map((series) => (
                          <SelectItem key={series.symbol} value={series.symbol}>
                            {series.symbol}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                {ratioInfo ? (
                  <div className="mt-2">
                    <div
                      className="h-[150px] w-full"
                      role="img"
                      aria-label={`Ratio ${ratioLabel} normalizado a 100`}
                    >
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart
                          data={ratioInfo.points}
                          margin={{ top: 6, right: 8, bottom: 0, left: 0 }}
                        >
                          <CartesianGrid
                            stroke="var(--line)"
                            strokeOpacity={0.75}
                            vertical={false}
                          />
                          <ReferenceLine
                            y={100}
                            stroke="var(--line-strong)"
                            strokeDasharray="3 3"
                          />
                          <XAxis
                            dataKey="t"
                            tickFormatter={(value) =>
                              formatAxisTick(Number(value), interval, rangeKey)
                            }
                            tick={{ fill: "var(--muted)", fontSize: 10 }}
                            tickLine={false}
                            axisLine={{ stroke: "var(--line)" }}
                            minTickGap={36}
                            interval="preserveStartEnd"
                            tickMargin={6}
                          />
                          <YAxis
                            domain={["auto", "auto"]}
                            tickFormatter={(value) => FMT_1.format(Number(value))}
                            tick={{ fill: "var(--muted)", fontSize: 10 }}
                            tickLine={false}
                            axisLine={false}
                            width={52}
                          />
                          <Tooltip
                            isAnimationActive={false}
                            cursor={{
                              stroke: "var(--line-strong)",
                              strokeWidth: 1,
                            }}
                            content={({ active, payload, label }) => {
                              if (!active || !payload || payload.length === 0) {
                                return null;
                              }
                              const seconds =
                                typeof label === "number"
                                  ? label
                                  : Number(label ?? NaN);
                              const first = payload[0];
                              const value =
                                typeof first?.value === "number" &&
                                Number.isFinite(first.value)
                                  ? first.value
                                  : null;
                              return (
                                <div className="rounded-[8px] border border-line-strong bg-panel-3 px-2.5 py-1.5 text-[11.5px] shadow-[0_12px_32px_-12px_rgba(0,0,0,0.85)]">
                                  <div className="whitespace-nowrap text-[10.5px] text-muted">
                                    {Number.isFinite(seconds)
                                      ? formatTooltipTime(seconds, interval)
                                      : "—"}
                                  </div>
                                  <div className="num mt-0.5 whitespace-nowrap font-medium text-fg">
                                    {ratioLabel} ·{" "}
                                    {value == null ? "—" : FMT_2.format(value)}
                                  </div>
                                </div>
                              );
                            }}
                          />
                          <Line
                            type="monotone"
                            dataKey="v"
                            name={ratioLabel}
                            stroke="var(--brand)"
                            strokeWidth={1.75}
                            strokeLinejoin="round"
                            strokeLinecap="round"
                            dot={false}
                            activeDot={{
                              r: 3,
                              fill: "var(--brand)",
                              stroke: "var(--panel)",
                              strokeWidth: 1,
                            }}
                            isAnimationActive={false}
                          />
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                    <p className="mt-1 text-[10px] text-dim">
                      Base 100 en el primer cierre común; la línea muestra
                      closeA / closeB.
                    </p>
                  </div>
                ) : (
                  <p className="mt-2 text-[11px] text-dim">
                    {effectiveA === effectiveB
                      ? "Elige dos series distintas para calcular el ratio."
                      : "Sin datos suficientes para calcular el ratio en este periodo."}
                  </p>
                )}
              </>
            )}
          </div>
        </>
      )}
    </section>
  );
}
