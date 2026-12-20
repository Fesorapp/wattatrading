import type { Candle } from "@/lib/types";

export type PositionSide = "long" | "short";
export type RiskMode = "pct" | "usd";

export interface PositionSizeInput {
  accountSize: number;
  riskMode: RiskMode;
  riskValue: number;
  entry: number;
  stop: number;
  target?: number | null;
  side: PositionSide;
}

export interface PositionSizeResult {
  valid: boolean;
  errors: string[];
  riskAmount: number;
  perShareRisk: number;
  shares: number;
  positionValue: number;
  riskPctOfAccount: number;
  rr: number | null;
  breakEvenWinRatePct: number | null;
  leveragePct: number;
  targetProfit: number | null;
}

export interface FuturesContract {
  symbol: string;
  name: string;
  multiplier: number;
}

function safe(value: number): number {
  return Number.isFinite(value) ? value : 0;
}

/**
 * Calculadora de tamaño de posición por riesgo fijo.
 * - `errors` incluye errores bloqueantes (valid = false) y avisos (valid = true).
 * - `rr` es (objetivo - entrada) / (entrada - stop) en magnitud según el lado.
 * - `breakEvenWinRatePct` = 1 / (1 + R:R) * 100.
 * - `leveragePct` = valor de la posición / tamaño de la cuenta * 100.
 */
export function computePositionSize(input: PositionSizeInput): PositionSizeResult {
  const { accountSize, riskMode, riskValue, entry, stop, side } = input;
  const target =
    input.target != null && Number.isFinite(input.target) ? input.target : null;
  const errors: string[] = [];

  const accountOk = Number.isFinite(accountSize) && accountSize > 0;
  const riskOk = Number.isFinite(riskValue) && riskValue > 0;
  const entryOk = Number.isFinite(entry) && entry > 0;
  const stopOk = Number.isFinite(stop) && stop > 0;

  if (!accountOk) errors.push("El tamaño de la cuenta debe ser mayor que cero.");
  if (!riskOk) {
    errors.push(
      riskMode === "pct"
        ? "El riesgo en % debe ser mayor que cero."
        : "El riesgo en $ debe ser mayor que cero.",
    );
  } else if (riskMode === "pct" && riskValue > 100) {
    errors.push("El riesgo no puede superar el 100 % de la cuenta.");
  }
  if (!entryOk) errors.push("El precio de entrada debe ser mayor que cero.");
  if (!stopOk) {
    errors.push("El precio de stop debe ser mayor que cero.");
  } else if (entryOk) {
    if (side === "long" && stop >= entry) {
      errors.push("En largo, el stop debe estar por debajo de la entrada.");
    }
    if (side === "short" && stop <= entry) {
      errors.push("En corto, el stop debe estar por encima de la entrada.");
    }
  }

  const riskAmount =
    accountOk && riskOk
      ? riskMode === "pct"
        ? (accountSize * riskValue) / 100
        : riskValue
      : 0;
  const perShareRisk = entryOk && stopOk ? Math.abs(entry - stop) : 0;

  if (errors.length > 0 || perShareRisk <= 0) {
    return {
      valid: false,
      errors,
      riskAmount: safe(riskAmount),
      perShareRisk: safe(perShareRisk),
      shares: 0,
      positionValue: 0,
      riskPctOfAccount: 0,
      rr: null,
      breakEvenWinRatePct: null,
      leveragePct: 0,
      targetProfit: null,
    };
  }

  const rawShares = riskAmount / perShareRisk;
  const shares = Number.isFinite(rawShares) && rawShares >= 1 ? Math.floor(rawShares + 1e-9) : 0;
  if (shares < 1) {
    errors.push("El riesgo indicado no alcanza para una acción con esta distancia de stop.");
  }

  const positionValue = safe(shares * entry);
  const riskPctOfAccount = accountOk ? safe((riskAmount / accountSize) * 100) : 0;
  const leveragePct = accountOk ? safe((positionValue / accountSize) * 100) : 0;

  let rr: number | null = null;
  let breakEvenWinRatePct: number | null = null;
  let targetProfit: number | null = null;
  if (target != null) {
    const reward = side === "long" ? target - entry : entry - target;
    if (reward > 0) {
      const rawRr = reward / perShareRisk;
      if (Number.isFinite(rawRr) && rawRr > 0) {
        rr = rawRr;
        breakEvenWinRatePct = safe((1 / (1 + rawRr)) * 100);
        if (shares > 0) targetProfit = safe(reward * shares);
      }
    } else {
      errors.push("El objetivo está en el lado contrario a la operación; no se calcula el R:R.");
    }
  }

  if (shares > 0 && positionValue > accountSize) {
    errors.push("El valor de la posición supera el tamaño de la cuenta: revisa el apalancamiento.");
  }

  return {
    valid: shares > 0,
    errors,
    riskAmount: safe(riskAmount),
    perShareRisk: safe(perShareRisk),
    shares,
    positionValue,
    riskPctOfAccount,
    rr,
    breakEvenWinRatePct,
    leveragePct,
    targetProfit,
  };
}

/** ATR de Wilder sobre velas OHLC; null si no hay velas suficientes o el periodo es inválido. */
export function atrFromBars(bars: Candle[], period = 14): number | null {
  if (!Number.isInteger(period) || period < 1) return null;
  const clean = bars
    .filter(
      (bar) =>
        Number.isFinite(bar.time) &&
        Number.isFinite(bar.high) &&
        Number.isFinite(bar.low) &&
        Number.isFinite(bar.close),
    )
    .sort((a, b) => a.time - b.time);
  if (clean.length < period + 1) return null;

  const trueRanges: number[] = [];
  for (let i = 1; i < clean.length; i += 1) {
    const cur = clean[i];
    const prev = clean[i - 1];
    if (!cur || !prev) continue;
    const tr = Math.max(
      cur.high - cur.low,
      Math.abs(cur.high - prev.close),
      Math.abs(cur.low - prev.close),
    );
    if (Number.isFinite(tr)) trueRanges.push(tr);
  }
  if (trueRanges.length < period) return null;

  let sum = 0;
  for (let i = 0; i < period; i += 1) {
    const tr = trueRanges[i];
    if (tr === undefined) return null;
    sum += tr;
  }
  let atr = sum / period;
  for (let i = period; i < trueRanges.length; i += 1) {
    const tr = trueRanges[i];
    if (tr === undefined) continue;
    atr = (atr * (period - 1) + tr) / period;
  }
  return Number.isFinite(atr) && atr > 0 ? atr : null;
}

export const FUTURES_CONTRACTS: FuturesContract[] = [
  { symbol: "ES", name: "E-mini S&P 500", multiplier: 50 },
  { symbol: "MES", name: "Micro E-mini S&P 500", multiplier: 5 },
  { symbol: "NQ", name: "E-mini Nasdaq 100", multiplier: 20 },
  { symbol: "MNQ", name: "Micro E-mini Nasdaq 100", multiplier: 2 },
  { symbol: "GC", name: "Oro (100 onzas)", multiplier: 100 },
  { symbol: "MGC", name: "Micro Oro (10 onzas)", multiplier: 10 },
  { symbol: "CL", name: "Crudo WTI (1.000 barriles)", multiplier: 1000 },
  { symbol: "MCL", name: "Micro Crudo WTI (100 barriles)", multiplier: 100 },
];

/** Contratos enteros que caben en `riskAmount` con `stopDistance` puntos y el multiplicador dado. */
export function futuresContracts(
  riskAmount: number,
  stopDistance: number,
  multiplier: number,
): number {
  if (!Number.isFinite(riskAmount) || !Number.isFinite(stopDistance) || !Number.isFinite(multiplier)) {
    return 0;
  }
  if (riskAmount <= 0 || stopDistance <= 0 || multiplier <= 0) return 0;
  const raw = riskAmount / (stopDistance * multiplier);
  if (!Number.isFinite(raw) || raw < 1) return 0;
  return Math.floor(raw + 1e-9);
}
