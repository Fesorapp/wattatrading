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

export interface LabExecution {
  initialCapital: number;
  commissionBps: number;
  halfSpreadBps: number;
  slippageBps: number;
  sizing: { type: "risk"; riskPct: number };
  safetyStop: { mode: "pct" | "atr"; value: number };
  maxDrawdownPercent: number;
  fillTiming: "next_open";
  allowedSide: "long";
}

export interface LabRunInput {
  schemaVersion: 1;
  strategy: { id: string; version: string; source: string; params: Record<string, number | boolean> };
  bars: LabBars;
  execution: LabExecution;
  tradeFromBar?: number;
}

export type LabExitReason = "stop" | "safety_stop" | "target" | "trail" | "signal" | "end";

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
  side: "long";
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
  | { kind: "signal"; bar: number; time: number; side: "long"; price: number }
  | { kind: "blocked"; bar: number; time: number; reason: "short" | "cooldown" | "warmup" | "atr_warmup" }
  | {
      kind: "entry";
      bar: number;
      time: number;
      side: "long";
      qty: number;
      price: number;
      stop: number;
      riskAmount: number;
      riskPct: number;
      fee: number;
      sizedDown: boolean;
    }
  | {
      kind: "exit";
      bar: number;
      time: number;
      side: "long";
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
  engineVersion: "0.1.0";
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
