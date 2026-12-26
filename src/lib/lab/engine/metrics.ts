/**
 * Métricas del Laboratorio: función pura que deriva el resumen de un run a
 * partir de la curva de capital, el drawdown y las operaciones cerradas.
 *
 * No muta las entradas y no usa el reloj ni aleatoriedad: los mismos datos
 * producen siempre las mismas cifras.
 */
import type { LabBars, LabFlag, LabMetrics, LabTrade } from "./types.ts";

const EPS = 1e-9;

export interface LabMetricsInput {
  /** Columnas de velas del run completo (los índices son absolutos). */
  bars: Pick<LabBars, "t" | "o" | "c">;
  tradeFromBar: number;
  initialCapital: number;
  commissionBps: number;
  halfSpreadBps: number;
  slippageBps: number;
  pipSize?: number;
  halfSpreadPips?: number;
  slippagePips?: number;
  /** Curva de capital del tramo evaluado (desde tradeFromBar). */
  equity: number[];
  /** Caída porcentual respecto al pico, del tramo evaluado. */
  drawdownPct: number[];
  trades: LabTrade[];
  /** Velas evaluadas en las que hubo posición abierta. */
  exposureBars: number;
  /** Velas evaluadas (n − tradeFromBar). */
  evaluatedBars: number;
  feesPaid: number;
  spreadCost: number;
  slippageCost: number;
  halted: boolean;
  positionOpenAtEnd: boolean;
}

export interface LabMetricsResult {
  metrics: LabMetrics;
  flags: LabFlag[];
  warnings: string[];
}

/** Paso medio (en segundos) entre las velas evaluadas; 0 si no se puede calcular. */
export function meanStepSeconds(t: number[], tradeFromBar: number): number {
  const n = t.length;
  if (n < 2) return 0;
  const start = Math.max(0, Math.min(tradeFromBar, n - 1));
  const span = t[n - 1] - t[start];
  const count = n - 1 - start;
  if (count >= 1 && Number.isFinite(span) && span > 0) return span / count;
  const fullSpan = t[n - 1] - t[0];
  if (Number.isFinite(fullSpan) && fullSpan > 0) return fullSpan / (n - 1);
  return 0;
}

function medianPositiveDeltas(t: number[], start: number, end: number): number {
  const count = end - start;
  if (count < 1) return 0;
  const buf = new Float64Array(count);
  let valid = 0;
  for (let i = start + 1; i <= end; i += 1) {
    const dt = t[i] - t[i - 1];
    if (Number.isFinite(dt) && dt > 0) {
      buf[valid] = dt;
      valid += 1;
    }
  }
  if (valid === 0) return 0;
  const slice = valid === count ? buf : buf.subarray(0, valid);
  slice.sort();
  const mid = valid >> 1;
  return valid % 2 === 1 ? slice[mid] : (slice[mid - 1] + slice[mid]) / 2;
}

/**
 * Paso mediano (en segundos) entre velas consecutivas del tramo evaluado.
 * A diferencia de la media, los huecos de fin de semana (p. ej. forex 5m) no
 * distorsionan la anualización del Sharpe ni la clasificación intradía/diario.
 */
export function medianStepSeconds(t: number[], tradeFromBar: number): number {
  const n = t.length;
  if (n < 2) return 0;
  const start = Math.max(0, Math.min(tradeFromBar, n - 1));
  const evaluated = medianPositiveDeltas(t, start, n - 1);
  if (evaluated > 0) return evaluated;
  return medianPositiveDeltas(t, 0, n - 1);
}

function computeSharpe(equity: number[], stepSeconds: number): number | null {
  if (equity.length < 3) return null;
  const returns: number[] = [];
  for (let i = 1; i < equity.length; i += 1) {
    const prev = equity[i - 1];
    const curr = equity[i];
    if (!Number.isFinite(prev) || prev <= 0 || !Number.isFinite(curr)) continue;
    returns.push((curr - prev) / prev);
  }
  if (returns.length < 2) return null;
  const mean = returns.reduce((sum, value) => sum + value, 0) / returns.length;
  const variance =
    returns.reduce((sum, value) => sum + (value - mean) * (value - mean), 0) / (returns.length - 1);
  const std = Math.sqrt(variance);
  if (!(std > 0)) return null;
  if (!(stepSeconds > 0)) return null;
  const periodsPerYear = (365.25 * 24 * 3600) / stepSeconds;
  const clamped = Math.min(1_000_000, Math.max(1, periodsPerYear));
  return (mean / std) * Math.sqrt(clamped);
}

export function computeMetrics(input: LabMetricsInput): LabMetricsResult {
  const trades = input.trades;
  const tradeCount = trades.length;

  let grossProfit = 0;
  let grossLoss = 0;
  let wins = 0;
  let losses = 0;
  let breakeven = 0;
  let tradesSizedDown = 0;
  let pnlRSum = 0;
  let durationBarsSum = 0;
  let durationHoursSum = 0;

  for (const trade of trades) {
    const pnl = trade.pnl;
    if (pnl > EPS) {
      wins += 1;
      grossProfit += pnl;
    } else if (pnl < -EPS) {
      losses += 1;
      grossLoss += pnl;
    } else {
      breakeven += 1;
    }
    if (trade.sizedDown === true) tradesSizedDown += 1;
    pnlRSum += trade.pnlR;
    durationBarsSum += trade.exitBar - trade.entryBar;
    durationHoursSum += (trade.exitTime - trade.entryTime) / 3600;
  }

  let profitFactor: number | null;
  let pfInfinite = false;
  if (tradeCount === 0) {
    profitFactor = null;
  } else if (grossLoss === 0 && grossProfit > 0) {
    profitFactor = null;
    pfInfinite = true;
  } else {
    profitFactor = grossLoss < 0 ? grossProfit / Math.abs(grossLoss) : 0;
  }

  const equity = input.equity;
  const drawdown = input.drawdownPct;
  const finalEquity = equity.length > 0 ? equity[equity.length - 1] : input.initialCapital;
  const netPnl = finalEquity - input.initialCapital;
  const returnPct = input.initialCapital > 0 ? (netPnl / input.initialCapital) * 100 : 0;
  const expectancy = tradeCount > 0 ? netPnl / tradeCount : null;
  const expectancyR = tradeCount > 0 ? pnlRSum / tradeCount : null;

  let maxDrawdownPct = 0;
  for (const dd of drawdown) {
    if (Number.isFinite(dd) && dd > maxDrawdownPct) maxDrawdownPct = dd;
  }

  // Pico a valle sobre la equity del tramo; la serie drawdownPct[] manda para
  // localizar el máximo porcentual y sus barras.
  let peak = input.initialCapital;
  let peakIdx = 0;
  let maxDrawdownAbs = 0;
  let maxDdValley = -1;
  let maxDdPeak = 0;
  let maxDdPctSeen = 0;
  for (let j = 0; j < equity.length; j += 1) {
    const eq = equity[j];
    if (!Number.isFinite(eq)) continue;
    if (eq > peak) {
      peak = eq;
      peakIdx = j;
    }
    const abs = peak - eq;
    if (abs > maxDrawdownAbs) maxDrawdownAbs = abs;
    const dd = drawdown[j] ?? 0;
    if (Number.isFinite(dd) && dd > maxDdPctSeen) {
      maxDdPctSeen = dd;
      maxDdValley = j;
      maxDdPeak = peakIdx;
    }
  }

  const times = input.bars.t;
  const startBar = maxDdValley >= 0 ? input.tradeFromBar + maxDdPeak : null;
  const endBar = maxDdValley >= 0 ? input.tradeFromBar + maxDdValley : null;
  const startTime = startBar !== null && startBar >= 0 && startBar < times.length ? times[startBar] : null;
  const endTime = endBar !== null && endBar >= 0 && endBar < times.length ? times[endBar] : null;

  const avgDurationBars = tradeCount > 0 ? durationBarsSum / tradeCount : null;
  const avgDurationHours = tradeCount > 0 ? durationHoursSum / tradeCount : null;
  const exposurePct = input.evaluatedBars > 0 ? (input.exposureBars / input.evaluatedBars) * 100 : 0;

  const n = times.length;
  const tf = input.tradeFromBar;
  const firstOpen = tf >= 0 && tf < n ? input.bars.o[tf] : NaN;
  const lastClose = n > 0 ? input.bars.c[n - 1] : NaN;
  let buyHoldGrossPct = 0;
  let buyHoldNetPct = 0;
  if (Number.isFinite(firstOpen) && firstOpen > 0 && Number.isFinite(lastClose)) {
    buyHoldGrossPct = (lastClose / firstOpen - 1) * 100;
    const pipCostBps =
      input.pipSize !== undefined && input.pipSize > 0
        ? (((input.halfSpreadPips ?? 0) + (input.slippagePips ?? 0)) * input.pipSize * 10_000) /
          firstOpen
        : 0;
    const costBps = input.halfSpreadBps + input.slippageBps + pipCostBps;
    const commBps = input.commissionBps;
    const entryPrice = firstOpen * (1 + costBps / 10_000) * (1 + commBps / 10_000);
    const exitPrice = lastClose * (1 - costBps / 10_000) * (1 - commBps / 10_000);
    if (entryPrice > 0) buyHoldNetPct = (exitPrice / entryPrice - 1) * 100;
  }

  const stepSeconds = medianStepSeconds(times, tf);
  const sharpe = computeSharpe(equity, stepSeconds);
  const daily = stepSeconds >= 86400;

  const flags: LabFlag[] = [];
  const warnings: string[] = [];
  if (tradeCount < 10) {
    flags.push("insufficient_sample");
    warnings.push("Muestra insuficiente: menos de 10 operaciones cerradas.");
  } else if (tradeCount < (daily ? 30 : 100)) {
    flags.push("short_sample");
    warnings.push("Muestra corta para el nivel 2: se piden al menos 30 operaciones en diario o 100 en intradía.");
  }
  if (tradeCount > 0 && tradesSizedDown / tradeCount > 0.2) {
    flags.push("sizedDown");
    warnings.push("Más del 20 % de las operaciones se redujeron por capital: resultado no evaluable a tamaño real.");
  }
  if (pfInfinite) {
    flags.push("pf_infinite");
    warnings.push("El factor de beneficio es infinito porque no hubo pérdidas.");
  }
  if (input.positionOpenAtEnd) {
    flags.push("position_open_at_end");
    warnings.push("La posición seguía abierta al final y se cerró en el último cierre.");
  }
  if (input.halted) {
    flags.push("halted");
    warnings.push("La simulación se detuvo al alcanzar el límite de caída máxima.");
  }

  const status: LabMetrics["status"] = input.halted
    ? "halted"
    : tradeCount < 10
      ? "insufficient_sample"
      : "ok";

  const metrics: LabMetrics = {
    status,
    bars: input.evaluatedBars,
    initialCapital: input.initialCapital,
    finalEquity,
    netPnl,
    returnPct,
    grossProfit,
    grossLoss,
    profitFactor,
    trades: tradeCount,
    wins,
    losses,
    breakeven,
    winRatePct: tradeCount > 0 ? (wins / tradeCount) * 100 : null,
    avgWin: wins > 0 ? grossProfit / wins : null,
    avgLoss: losses > 0 ? grossLoss / losses : null,
    expectancy,
    expectancyR,
    maxDrawdownPct,
    maxDrawdownAbs,
    maxDrawdownStartBar: startBar,
    maxDrawdownEndBar: endBar,
    maxDrawdownStartTime: startTime,
    maxDrawdownEndTime: endTime,
    avgDurationBars,
    avgDurationHours,
    exposurePct,
    feesPaid: input.feesPaid,
    spreadCost: input.spreadCost,
    slippageCost: input.slippageCost,
    buyHoldGrossPct,
    buyHoldNetPct,
    sharpe,
    tradesSizedDown,
  };

  return { metrics, flags, warnings };
}
