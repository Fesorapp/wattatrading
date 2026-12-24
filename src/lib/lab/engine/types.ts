/**
 * Tipos del núcleo del motor del Laboratorio.
 *
 * Contrato público entre el motor (Worker o directo), el runner headless y la
 * UI. Todo es serializable por `postMessage` (sin clases ni funciones).
 */
export type { WrunParamDef } from "../../wrun/source.ts";

/** Velas columnares en segundos UTC (velas cerradas). */
export interface LabBars {
  t: number[];
  o: number[];
  h: number[];
  l: number[];
  c: number[];
  v: number[];
}

export type LabAllowedSide = "long" | "short" | "both";
export type LabSafetyStopMode = "pct" | "atr" | "price";

export interface LabForexSpec {
  /** Moneda cotizada del par; define la conversión del P&L a la moneda de la cuenta (USD). */
  quoteCurrency: "JPY";
  /** Unidades de moneda base por lote (USDJPY: 100 000 USD). */
  contractSize: number;
  minLot: number;
  lotStep: number;
  maxLot: number;
  /** Tope de margen por operación como % del margen libre (0 = sin tope). */
  maxMarginPercent: number;
}

/** Margen cripto: el margen es `capitalPct` % del capital actual y la posición `margen × leverage`. */
export interface LabMarginSizing {
  type: "margin";
  /** Margen comprometido como porcentaje del capital actual (1–100). */
  capitalPct: number;
  /** Apalancamiento entero (10 = 10x). */
  leverage: number;
}

export type LabSizing = { type: "risk"; riskPct: number } | LabMarginSizing;

export interface LabExecution {
  initialCapital: number;
  commissionBps: number;
  halfSpreadBps: number;
  slippageBps: number;
  sizing: LabSizing;
  /** `price` es distancia absoluta en moneda cotizada (p. ej. 0,15 JPY = 15 pips). */
  safetyStop: { mode: LabSafetyStopMode; value: number };
  maxDrawdownPercent: number;
  fillTiming: "next_open";
  allowedSide: LabAllowedSide;
  /** Costes forex: si existe `pipSize`, los pips se suman a los costes en bps. */
  pipSize?: number;
  halfSpreadPips?: number;
  slippagePips?: number;
  /** Forex con margen: apalancamiento de la cuenta (100 = 1:100). */
  leverage?: number;
  /** Contrato forex; sin él, el instrumento se simula al contado sin margen. */
  forex?: LabForexSpec;
}

export interface LabRunInput {
  schemaVersion: 1;
  strategy: { id: string; version: string; source: string; params: Record<string, number | boolean> };
  bars: LabBars;
  execution: LabExecution;
  tradeFromBar?: number;
}

export type LabExitReason =
  | "stop"
  | "safety_stop"
  | "target"
  | "trail"
  | "signal"
  | "liquidation"
  | "end";

export type LabFlag =
  | "sizedDown"
  | "pf_infinite"
  | "insufficient_sample"
  | "short_sample"
  | "position_open_at_end"
  | "halted";

export interface LabFill {
  bar: number;
  time: number;
  price: number;
  side: "buy" | "sell";
  kind: "entry" | "exit";
  reason: string;
}

export interface LabTrade {
  entryBar: number;
  exitBar: number;
  entryTime: number;
  exitTime: number;
  side: "long" | "short";
  qty: number;
  entryPrice: number;
  exitPrice: number;
  stopPrice: number;
  riskAmount: number;
  pnl: number;
  pnlR: number;
  fees: number;
  exitReason: LabExitReason;
  sizedDown: boolean;
}

export type LabEvent =
  | { kind: "signal"; bar: number; time: number; side: "long" | "short"; price: number }
  | {
      kind: "blocked";
      bar: number;
      time: number;
      reason: "long" | "short" | "cooldown" | "warmup" | "atr_warmup";
    }
  | {
      kind: "entry";
      bar: number;
      time: number;
      side: "long" | "short";
      qty: number;
      price: number;
      stop: number;
      riskAmount: number;
      /** En tamaño por riesgo es el objetivo; en margen, el riesgo real al stop (% del capital). */
      riskPct: number;
      /** Presente cuando la entrada se abre con tamaño por margen × apalancamiento. */
      margin?: { capitalPct: number; leverage: number };
      fee: number;
      sizedDown: boolean;
    }
  | {
      kind: "exit";
      bar: number;
      time: number;
      side: "long" | "short";
      qty: number;
      price: number;
      reason: LabExitReason;
      fee: number;
      pnl: number;
      pnlR: number;
      durationBars: number;
    }
  | { kind: "cooldown"; bar: number; time: number; bars: number }
  | { kind: "halt"; bar: number; time: number; reason: "ruina"; drawdownPct: number }
  | { kind: "end"; bar: number; time: number; openPosition: boolean };

export interface LabMetrics {
  status: "ok" | "insufficient_sample" | "halted";
  bars: number;
  initialCapital: number;
  finalEquity: number;
  netPnl: number;
  returnPct: number;
  grossProfit: number;
  grossLoss: number;
  profitFactor: number | null;
  trades: number;
  wins: number;
  losses: number;
  breakeven: number;
  winRatePct: number | null;
  avgWin: number | null;
  avgLoss: number | null;
  expectancy: number | null;
  expectancyR: number | null;
  maxDrawdownPct: number;
  maxDrawdownAbs: number;
  maxDrawdownStartBar: number | null;
  maxDrawdownEndBar: number | null;
  maxDrawdownStartTime: number | null;
  maxDrawdownEndTime: number | null;
  avgDurationBars: number | null;
  avgDurationHours: number | null;
  exposurePct: number;
  feesPaid: number;
  spreadCost: number;
  slippageCost: number;
  buyHoldGrossPct: number;
  buyHoldNetPct: number;
  sharpe: number | null;
  tradesSizedDown: number;
}

export interface LabRun {
  schemaVersion: 1;
  engineVersion: string;
  inputHash: string;
  flags: LabFlag[];
  warnings: string[];
  events: LabEvent[];
  fills: LabFill[];
  trades: LabTrade[];
  equity: number[];
  drawdownPct: number[];
  metrics: LabMetrics;
}

/* ---------------------- Protocolo Worker ↔ cliente ---------------------- */

export interface LabWorkerRequest {
  id: number;
  input: LabRunInput;
  /** WASM compilado en el hilo principal (el worker no arrastra AssemblyScript). */
  wasmBytes: Uint8Array<ArrayBuffer>;
}

export type LabWorkerMessage =
  | { id: number; type: "progress"; pct: number }
  | { id: number; type: "done"; run: LabRun }
  | { id: number; type: "error"; message: string };
