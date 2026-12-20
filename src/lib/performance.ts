import { INTERVAL_SECONDS } from "@/lib/market";
import type { Candle, IntervalKey } from "@/lib/types";

export interface PerformanceMetrics {
  totalReturnPct: number | null;
  cagrPct: number | null;
  volatilityPct: number | null;
  maxDrawdownPct: number | null;
  drawdownPeakTime: number | null;
  drawdownTroughTime: number | null;
  drawdownRecoveryTime: number | null;
  sharpe: number | null;
  sortino: number | null;
  beta: number | null;
  correlation: number | null;
  upCapturePct: number | null;
  downCapturePct: number | null;
  goldenCross: "golden" | "death" | null;
  barsUsed: number;
  fromTime: number | null;
  toTime: number | null;
}

export interface SeriesPoint {
  time: number;
  value: number;
}

export interface PerformanceResult {
  metrics: PerformanceMetrics;
  drawdown: SeriesPoint[];
  normalized: SeriesPoint[];
  benchmarkNormalized: SeriesPoint[];
}

export interface PerformanceOptions {
  interval?: IntervalKey;
  benchmark?: Candle[];
}

const YEAR_SECONDS = 365 * 86400;
const MIN_SECONDS = 60;

function finiteOrNull(value: number): number | null {
  return Number.isFinite(value) ? value : null;
}

/** Copia ordenada por tiempo, sin cierres inválidos y con un único registro por timestamp. */
function cleanCandles(bars: Candle[]): Candle[] {
  const valid = bars.filter(
    (bar) => Number.isFinite(bar.time) && Number.isFinite(bar.close) && bar.close > 0,
  );
  valid.sort((a, b) => a.time - b.time);
  const out: Candle[] = [];
  for (const bar of valid) {
    if (out.length > 0 && out[out.length - 1]?.time === bar.time) {
      out[out.length - 1] = bar;
    } else {
      out.push(bar);
    }
  }
  return out;
}

/** Media móvil simple; null mientras no haya `period` valores finitos. */
export function sma(values: number[], period: number): (number | null)[] {
  const out: (number | null)[] = new Array<number | null>(values.length).fill(null);
  if (!Number.isInteger(period) || period <= 0) return out;
  let sum = 0;
  let count = 0;
  for (let i = 0; i < values.length; i += 1) {
    const current = values[i];
    if (current !== undefined && Number.isFinite(current)) {
      sum += current;
      count += 1;
    }
    if (i >= period) {
      const old = values[i - period];
      if (old !== undefined && Number.isFinite(old)) {
        sum -= old;
        count -= 1;
      }
    }
    if (i >= period - 1 && count === period) out[i] = sum / period;
  }
  return out;
}

function mean(values: number[]): number {
  if (values.length === 0) return 0;
  let sum = 0;
  for (const value of values) sum += value;
  return sum / values.length;
}

function sampleStd(values: number[], avg: number): number {
  if (values.length < 2) return 0;
  let acc = 0;
  for (const value of values) {
    const diff = value - avg;
    acc += diff * diff;
  }
  return Math.sqrt(acc / (values.length - 1));
}

/** Segundos por vela inferidos de la mediana de diferencias temporales. */
function inferredSeconds(clean: Candle[]): number | null {
  const diffs: number[] = [];
  for (let i = 1; i < clean.length; i += 1) {
    const prev = clean[i - 1];
    const cur = clean[i];
    if (!prev || !cur) continue;
    const diff = cur.time - prev.time;
    if (diff > 0 && Number.isFinite(diff)) diffs.push(diff);
  }
  if (diffs.length === 0) return null;
  diffs.sort((a, b) => a - b);
  const mid = Math.floor(diffs.length / 2);
  const lower = diffs[mid - 1];
  const upper = diffs[mid];
  if (upper === undefined) return null;
  if (diffs.length % 2 === 1 || lower === undefined) return upper;
  return (lower + upper) / 2;
}

interface AlignedReturns {
  asset: number[];
  bench: number[];
}

/** Retornos simples emparejados por timestamp; si no coinciden, alinea por índice. */
function alignBenchmark(
  clean: Candle[],
  closes: number[],
  benchmark: Candle[],
): AlignedReturns {
  const benchClean = cleanCandles(benchmark);
  const asset: number[] = [];
  const bench: number[] = [];
  if (clean.length < 2 || benchClean.length < 2) return { asset, bench };

  const byTime = new Map<number, number>();
  for (const bar of benchClean) byTime.set(bar.time, bar.close);

  for (let i = 1; i < clean.length; i += 1) {
    const prevBar = clean[i - 1];
    const curBar = clean[i];
    const prevClose = closes[i - 1];
    const curClose = closes[i];
    if (
      !prevBar ||
      !curBar ||
      prevClose === undefined ||
      curClose === undefined ||
      prevClose <= 0
    ) {
      continue;
    }
    const prevBench = byTime.get(prevBar.time);
    const curBench = byTime.get(curBar.time);
    if (prevBench === undefined || curBench === undefined || prevBench <= 0) continue;
    const assetReturn = curClose / prevClose - 1;
    const benchReturn = curBench / prevBench - 1;
    if (Number.isFinite(assetReturn) && Number.isFinite(benchReturn)) {
      asset.push(assetReturn);
      bench.push(benchReturn);
    }
  }

  if (asset.length < 3 && benchClean.length === clean.length) {
    asset.length = 0;
    bench.length = 0;
    for (let i = 1; i < clean.length; i += 1) {
      const prevClose = closes[i - 1];
      const curClose = closes[i];
      const prevBench = benchClean[i - 1];
      const curBench = benchClean[i];
      if (
        prevClose === undefined ||
        curClose === undefined ||
        !prevBench ||
        !curBench ||
        prevClose <= 0
      ) {
        continue;
      }
      const assetReturn = curClose / prevClose - 1;
      const benchReturn = curBench.close / prevBench.close - 1;
      if (Number.isFinite(assetReturn) && Number.isFinite(benchReturn)) {
        asset.push(assetReturn);
        bench.push(benchReturn);
      }
    }
  }

  return { asset, bench };
}

/**
 * Métricas de rendimiento y riesgo sobre velas OHLC.
 * `maxDrawdownPct` y la serie `drawdown` se expresan en % negativo (0 en máximos).
 * Cualquier métrica no calculable vale null; nunca devuelve NaN ni Infinity.
 */
export function computePerformance(
  bars: Candle[],
  opts?: PerformanceOptions,
): PerformanceResult {
  const clean = cleanCandles(bars);
  const n = clean.length;
  const first = clean[0];
  const last = clean[n - 1];
  const closes = clean.map((bar) => bar.close);

  const metrics: PerformanceMetrics = {
    totalReturnPct: null,
    cagrPct: null,
    volatilityPct: null,
    maxDrawdownPct: null,
    drawdownPeakTime: null,
    drawdownTroughTime: null,
    drawdownRecoveryTime: null,
    sharpe: null,
    sortino: null,
    beta: null,
    correlation: null,
    upCapturePct: null,
    downCapturePct: null,
    goldenCross: null,
    barsUsed: n,
    fromTime: first ? first.time : null,
    toTime: last ? last.time : null,
  };

  const drawdown: SeriesPoint[] = [];
  const normalized: SeriesPoint[] = [];
  const benchmarkNormalized: SeriesPoint[] = [];

  const benchClean = opts?.benchmark ? cleanCandles(opts.benchmark) : [];
  const benchFirst = benchClean[0];
  if (benchFirst) {
    for (const bar of benchClean) {
      const value = (bar.close / benchFirst.close) * 100;
      if (Number.isFinite(value)) benchmarkNormalized.push({ time: bar.time, value });
    }
  }

  if (!first || !last) return { metrics, drawdown, normalized, benchmarkNormalized };

  for (const bar of clean) {
    const value = (bar.close / first.close) * 100;
    if (Number.isFinite(value)) normalized.push({ time: bar.time, value });
  }
  if (n < 2) return { metrics, drawdown, normalized, benchmarkNormalized };

  const firstClose = first.close;
  const lastClose = last.close;

  // Retorno total del periodo.
  metrics.totalReturnPct = finiteOrNull((lastClose / firstClose - 1) * 100);

  // Periodos por año a partir del intervalo (o inferido de la mediana de diferencias).
  const declaredSeconds = opts?.interval ? INTERVAL_SECONDS[opts.interval] : undefined;
  const intervalSeconds =
    declaredSeconds !== undefined && Number.isFinite(declaredSeconds)
      ? declaredSeconds
      : inferredSeconds(clean);
  const periodsPerYear =
    intervalSeconds != null && intervalSeconds > 0
      ? YEAR_SECONDS / Math.max(MIN_SECONDS, intervalSeconds)
      : null;

  // CAGR solo si el rango cubre al menos un año (holgura mínima por festivos).
  const spanSeconds = last.time - first.time;
  if (spanSeconds >= YEAR_SECONDS * 0.98 && firstClose > 0 && lastClose > 0) {
    const years = spanSeconds / YEAR_SECONDS;
    metrics.cagrPct = finiteOrNull((Math.pow(lastClose / firstClose, 1 / years) - 1) * 100);
  }

  // Retornos simples vela a vela.
  const returns: number[] = [];
  for (let i = 1; i < n; i += 1) {
    const prevClose = closes[i - 1];
    const curClose = closes[i];
    if (prevClose === undefined || curClose === undefined || prevClose <= 0) continue;
    const r = curClose / prevClose - 1;
    if (Number.isFinite(r)) returns.push(r);
  }

  const avgReturn = mean(returns);
  const stdReturn = sampleStd(returns, avgReturn);
  if (returns.length >= 2 && periodsPerYear != null) {
    metrics.volatilityPct = finiteOrNull(stdReturn * Math.sqrt(periodsPerYear) * 100);
    // Sharpe con tasa libre de riesgo 0.
    if (stdReturn > 0) {
      metrics.sharpe = finiteOrNull((avgReturn / stdReturn) * Math.sqrt(periodsPerYear));
    }
  }

  // Sortino: solo retornos negativos en el denominador (desviación a la baja).
  let negSquares = 0;
  let negCount = 0;
  for (const r of returns) {
    if (r < 0) {
      negSquares += r * r;
      negCount += 1;
    }
  }
  if (returns.length >= 2 && periodsPerYear != null && negCount > 0) {
    const downside = Math.sqrt(negSquares / returns.length);
    if (downside > 0) {
      metrics.sortino = finiteOrNull((avgReturn / downside) * Math.sqrt(periodsPerYear));
    }
  }

  // Serie de drawdown desde máximos y máxima caída con pico, valle y recuperación.
  let peakValue = firstClose;
  let peakTime = first.time;
  let maxDd = 0;
  let ddPeakTime: number | null = null;
  let ddPeakValue = firstClose;
  let ddTroughTime: number | null = null;
  for (const bar of clean) {
    if (bar.close > peakValue) {
      peakValue = bar.close;
      peakTime = bar.time;
    }
    const dd = (bar.close / peakValue - 1) * 100;
    if (!Number.isFinite(dd)) continue;
    drawdown.push({ time: bar.time, value: dd });
    if (dd < maxDd) {
      maxDd = dd;
      ddPeakTime = peakTime;
      ddPeakValue = peakValue;
      ddTroughTime = bar.time;
    }
  }
  metrics.maxDrawdownPct = finiteOrNull(maxDd);
  if (maxDd < 0 && ddTroughTime != null && ddPeakTime != null) {
    metrics.drawdownPeakTime = ddPeakTime;
    metrics.drawdownTroughTime = ddTroughTime;
    let recovery: number | null = null;
    for (const bar of clean) {
      if (bar.time > ddTroughTime && bar.close >= ddPeakValue) {
        recovery = bar.time;
        break;
      }
    }
    metrics.drawdownRecoveryTime = recovery;
  }

  // Beta, correlación y capturas frente al benchmark alineado.
  const aligned = alignBenchmark(clean, closes, opts?.benchmark ?? []);
  const ra = aligned.asset;
  const rb = aligned.bench;
  if (ra.length >= 2 && rb.length === ra.length) {
    const meanA = mean(ra);
    const meanB = mean(rb);
    let covariance = 0;
    let varianceA = 0;
    let varianceB = 0;
    for (let i = 0; i < ra.length; i += 1) {
      const a = ra[i];
      const b = rb[i];
      if (a === undefined || b === undefined) continue;
      const da = a - meanA;
      const db = b - meanB;
      covariance += da * db;
      varianceA += da * da;
      varianceB += db * db;
    }
    const denom = ra.length - 1;
    covariance /= denom;
    varianceA /= denom;
    varianceB /= denom;
    if (varianceB > 0) metrics.beta = finiteOrNull(covariance / varianceB);
    if (varianceA > 0 && varianceB > 0) {
      const corr = covariance / Math.sqrt(varianceA * varianceB);
      metrics.correlation = finiteOrNull(Math.max(-1, Math.min(1, corr)));
    }
  }
  if (ra.length >= 1 && rb.length === ra.length) {
    let upAsset = 0;
    let upBench = 0;
    let upCount = 0;
    let downAsset = 0;
    let downBench = 0;
    let downCount = 0;
    for (let i = 0; i < ra.length; i += 1) {
      const a = ra[i];
      const b = rb[i];
      if (a === undefined || b === undefined) continue;
      if (b > 0) {
        upAsset += a;
        upBench += b;
        upCount += 1;
      } else if (b < 0) {
        downAsset += a;
        downBench += b;
        downCount += 1;
      }
    }
    if (upCount > 0 && upBench > 0) {
      metrics.upCapturePct = finiteOrNull((upAsset / upBench) * 100);
    }
    if (downCount > 0 && downBench < 0) {
      metrics.downCapturePct = finiteOrNull((downAsset / downBench) * 100);
    }
  }

  // Cruce dorado / muerte: SMA50 frente a SMA200 al cierre de la última vela.
  if (n >= 200) {
    const fast = sma(closes, 50)[n - 1];
    const slow = sma(closes, 200)[n - 1];
    if (fast != null && slow != null) {
      metrics.goldenCross = fast > slow ? "golden" : "death";
    }
  }

  return { metrics, drawdown, normalized, benchmarkNormalized };
}
