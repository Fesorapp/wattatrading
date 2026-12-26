/**
 * Broker y testador de estrategias wrun-ts.
 *
 * Ejecuta las órdenes que el script envía con `strategy.*` sobre las velas
 * cargadas: las órdenes a mercado se llenan en la apertura siguiente (o en el
 * cierre si `processOrdersOnClose`), las limitadas/stop cuando el precio toca
 * su nivel, y las salidas (stop, objetivo, trailing) vela a vela con la
 * hipótesis pesimista cuando una misma vela toca ambos niveles. Lleva la caja,
 * las comisiones, el deslizamiento, las operaciones cerradas y la curva de
 * capital.
 */
import type { ChartBar } from "@/lib/chartTime";
import type { SeriesValues } from "@/lib/indicators";
import { FixedCashLedger } from "../lab/engine/fixed";
import type { WrunStrategyDef } from "./source";

export type StrategyExitReason =
  | "señal"
  | "stop"
  | "objetivo"
  | "trail"
  | "safety_stop"
  | "liquidación"
  | "inversión"
  | "cierre"
  | "fin";

export interface WrunTrade {
  index: number;
  exitIndex: number;
  side: "long" | "short";
  qty: number;
  entryPrice: number;
  exitPrice: number;
  entryTime: number;
  exitTime: number;
  pnl: number;
  pnlPercent: number;
  fees: number;
  exitReason: StrategyExitReason;
  /** Stop de seguridad anclado a la entrada (solo con protección del Laboratorio). */
  stopPrice?: number;
  /** Unidades × |entrada − stop de seguridad|. */
  riskAmount?: number;
  /** pnl / riskAmount. */
  pnlR?: number;
  /** El tope de capital impidió alcanzar al menos el 80 % del riesgo objetivo. */
  sizedDown?: boolean;
}

/** Contrato forex con margen (solo USDJPY por ahora). */
export interface BrokerForexSpec {
  quoteCurrency: "JPY";
  contractSize: number;
  minLot: number;
  lotStep: number;
  maxLot: number;
  maxMarginPercent: number;
}

/** Margen cripto: el margen es `capitalPct` % del capital y la posición `margen × leverage`. */
export interface BrokerMarginSpec {
  capitalPct: number;
  leverage: number;
}

/** Protección opcional del Laboratorio (retrocompatible: sin ella todo sigue igual). */
export interface BrokerProtection {
  riskPct?: number;
  safetyStop?: { mode: "pct" | "atr" | "price"; value: number };
  atr?: number[];
  halfSpreadBps?: number;
  allowedSide?: "long" | "short" | "both";
  /** Costes forex en pips: distancia en precio = pips × pipSize. */
  pipSize?: number;
  halfSpreadPips?: number;
  slippagePips?: number;
  /** Apalancamiento de la cuenta forex (100 = 1:100). */
  leverage?: number;
  /** Si existe, el broker opera con margen y P&L convertido a la moneda de la cuenta. */
  forex?: BrokerForexSpec;
  /** Tamaño por margen en cripto (sin conversión de moneda): margen % × apalancamiento. */
  margin?: BrokerMarginSpec;
}

export interface WrunFill {
  index: number;
  time: number;
  price: number;
  side: "buy" | "sell";
  kind: "entry" | "exit";
  reason: string;
  /** Unidades llenadas (opcional; lo rellena el broker). */
  qty?: number;
  /** Comisión de este llenado (opcional; lo rellena el broker). */
  fee?: number;
}

export interface StrategyStats {
  initialCapital: number;
  finalEquity: number;
  netProfit: number;
  netPercent: number;
  grossProfit: number;
  grossLoss: number;
  wins: number;
  losses: number;
  winRate: number | null;
  profitFactor: number | null;
  avgTrade: number | null;
  avgWin: number | null;
  avgLoss: number | null;
  maxDrawdown: number;
  maxDrawdownPercent: number;
  trades: number;
  fees: number;
  exposure: number;
  buyHoldPercent: number;
  sharpe: number | null;
  longNet: number;
  shortNet: number;
  longTrades: number;
  shortTrades: number;
}

export interface WrunOpenPosition {
  qty: number;
  avgPrice: number;
  entryIndex: number;
  unrealized: number;
}

/** Datos de la posición abierta que necesita el motor del Laboratorio. */
export interface WrunOpenPositionInfo {
  qty: number;
  avgPrice: number;
  entryIndex: number;
  entryTime: number;
  entryOrderId: number;
  /** Stop de seguridad anclado a la entrada; NaN si no hay protección. */
  safetyStop: number;
  /** |qty| × |entrada − stop de seguridad|; NaN si no hay stop. */
  riskAmount: number;
  /** Comisión pagada al abrir. */
  entryFee: number;
  sizedDown: boolean;
}

export interface StrategyRunResult {
  config: WrunStrategyDef;
  equity: SeriesValues;
  trades: WrunTrade[];
  fills: WrunFill[];
  openPosition: WrunOpenPosition | null;
  stats: StrategyStats;
  halted: boolean;
}

interface OpenPos {
  qty: number;
  avgPrice: number;
  entryIndex: number;
  entryTime: number;
  entryFee: number;
  entryOrderId: number;
  /** Stop de seguridad anclado a la entrada; NaN si no hay protección. */
  safetyStop: number;
  sizedDown: boolean;
}

interface PendingEntry {
  id: number;
  side: 1 | -1;
  qtyMode: number;
  limit: number;
  stop: number;
  stopTriggered: boolean;
}

interface PendingExit {
  id: number;
  from: number;
  qty: number;
  limit: number;
  stop: number;
  profit: number;
  loss: number;
  trail: number;
  trailExtreme: number;
}

interface CloseRequest {
  qty: number | null;
  percent: number | null;
  entryOrderId: number;
}

function finiteOrNaN(value: number | undefined): number {
  return typeof value === "number" && Number.isFinite(value) ? value : NaN;
}

function barSeconds(bar: ChartBar): number {
  if (Number.isFinite(bar.raw)) return bar.raw;
  if (typeof bar.time === "number") return bar.time;
  if (typeof bar.time === "string") {
    const [year, month, day] = bar.time.split("-").map(Number);
    return Date.UTC(year, (month ?? 1) - 1, day ?? 1) / 1000;
  }
  const time = bar.time as { year?: number; month?: number; day?: number };
  return Date.UTC(time.year ?? 1970, (time.month ?? 1) - 1, time.day ?? 1) / 1000;
}

export class StrategyBroker {
  readonly config: WrunStrategyDef;
  private readonly bars: ChartBar[];
  private cash: number;
  private readonly cashLedger: FixedCashLedger;
  private pos: OpenPos | null = null;
  private pendingEntries: PendingEntry[] = [];
  private pendingExits: PendingExit[] = [];
  private closeRequests: CloseRequest[] = [];
  private trades: WrunTrade[] = [];
  private fills: WrunFill[] = [];
  private equity: SeriesValues = [];
  private feesPaid = 0;
  private spreadCost = 0;
  private slippageCost = 0;
  private barsInMarket = 0;
  private halted = false;
  private currentIndex = -1;
  private currentBar: ChartBar | null = null;
  private currentTime = 0;
  private lastValidPrice = NaN;
  private winningTradesCount = 0;
  private lastEquity: number;
  private peakEquity: number;
  private peakEquityBeforeLast: number;
  private maxDrawdown = 0;
  private maxDrawdownBeforeLast = 0;
  private maxDrawdownPercent = 0;
  private maxDrawdownPercentBeforeLast = 0;
  private pendingHaltClose = false;
  private readonly protection: BrokerProtection | null;
  private readonly forex: BrokerForexSpec | null;
  private readonly margin: BrokerMarginSpec | null;

  constructor(config: WrunStrategyDef, bars: ChartBar[], protection?: BrokerProtection) {
    this.config = config;
    this.bars = bars;
    this.protection = protection ?? null;
    this.forex = protection?.forex ?? null;
    this.margin = protection?.margin ?? null;
    this.cashLedger = new FixedCashLedger(config.initialCapital);
    this.cash = this.cashLedger.getBalance();
    this.lastEquity = config.initialCapital;
    this.peakEquity = config.initialCapital;
    this.peakEquityBeforeLast = config.initialCapital;
  }

  setMarket(index: number, bar: ChartBar): void {
    this.currentIndex = index;
    this.currentBar = bar;
    this.currentTime = barSeconds(bar);
    if (Number.isFinite(bar.close) && bar.close > 0) {
      this.lastValidPrice = bar.close;
    } else if (Number.isFinite(bar.open) && bar.open > 0) {
      this.lastValidPrice = bar.open;
    }
  }

  /* ---------------------- Accesores de solo lectura ---------------------- */

  feesPaidTotal(): number {
    return this.feesPaid;
  }

  spreadCostTotal(): number {
    return this.spreadCost;
  }

  slippageCostTotal(): number {
    return this.slippageCost;
  }

  currentTrades(): number {
    return this.trades.length;
  }

  currentFills(): number {
    return this.fills.length;
  }

  currentEquity(): number {
    const equity = this.equityNow();
    return Number.isFinite(equity) ? equity : this.lastEquity;
  }

  hasPosition(): boolean {
    return this.pos !== null;
  }

  isHalted(): boolean {
    return this.halted;
  }

  /** Stop de seguridad de la posición abierta; NaN si no hay posición o no hay protección. */
  positionStop(): number {
    return this.pos && Number.isFinite(this.pos.safetyStop) ? this.pos.safetyStop : NaN;
  }

  /** Operaciones cerradas hasta ahora (referencia interna de solo lectura). */
  tradesList(): readonly WrunTrade[] {
    return this.trades;
  }

  /** Llenados hasta ahora (referencia interna de solo lectura). */
  fillsList(): readonly WrunFill[] {
    return this.fills;
  }

  /** Datos de la posición abierta; null si no hay posición. */
  openPositionInfo(): WrunOpenPositionInfo | null {
    const pos = this.pos;
    if (!pos) return null;
    return {
      qty: pos.qty,
      avgPrice: pos.avgPrice,
      entryIndex: pos.entryIndex,
      entryTime: pos.entryTime,
      entryOrderId: pos.entryOrderId,
      safetyStop: pos.safetyStop,
      riskAmount: Number.isFinite(pos.safetyStop)
        ? this.toAccount(
            Math.abs(pos.qty) * Math.abs(pos.avgPrice - pos.safetyStop),
            pos.avgPrice,
          )
        : NaN,
      entryFee: pos.entryFee,
      sizedDown: pos.sizedDown,
    };
  }

  /** Cierra toda la posición abierta al cierre (a mercado) de la vela actual. */
  closePositionAtMarket(reason: StrategyExitReason): void {
    if (!this.pos) return;
    const price =
      this.currentBar && Number.isFinite(this.currentBar.close)
        ? this.currentBar.close
        : Number.isFinite(this.lastValidPrice)
          ? this.lastValidPrice
          : this.pos.avgPrice;
    this.closeUnits(Math.abs(this.pos.qty), price, reason, true);
    const eq = this.currentEquity();
    if (Number.isFinite(eq)) {
      this.lastEquity = eq;
      if (this.currentIndex >= 0 && this.equity.length > this.currentIndex) {
        this.equity[this.equity.length - 1] = eq;
        this.peakEquity = Math.max(this.peakEquityBeforeLast, eq);
        const dd = this.peakEquity - eq;
        this.maxDrawdown = Math.max(this.maxDrawdownBeforeLast, dd);
        const ddPercent = this.peakEquity > 0 ? (dd / this.peakEquity) * 100 : 0;
        this.maxDrawdownPercent = Math.max(this.maxDrawdownPercentBeforeLast, ddPercent);
      }
    }
  }

  /* ---------------------- Órdenes recibidas del script ---------------------- */

  command(op: number, a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number): void {
    if (op === 1) {
      this.queueEntry(a >= 0 ? 1 : -1, b, c, d, e);
      return;
    }
    if (op === 2) {
      this.queueExit(a, b, c, d, e, f, g, h);
      return;
    }
    if (op === 3) {
      const targetId = Number.isFinite(a) ? a : 0;
      this.queueClose(Number.isFinite(b) && b > 0 ? b : null, null, targetId);
      return;
    }
    if (op === 4) {
      const targetId = Number.isFinite(a) ? a : 0;
      if (Number.isFinite(b) && b > 0) this.queueClose(null, Math.min(100, b), targetId);
      return;
    }
    if (op === 5) {
      this.queueClose(null, 100, 0);
      return;
    }
    if (op === 6) {
      this.pendingEntries = this.pendingEntries.filter((entry) => entry.id !== a);
      return;
    }
    if (op === 7) {
      this.pendingEntries = [];
    }
  }

  position(field: number): number {
    const price = this.currentBar ? this.currentBar.close : NaN;
    const qty = this.pos ? this.pos.qty : 0;
    const equity = this.markEquity(price);
    switch (field) {
      case 0:
        return qty;
      case 1:
        return this.pos ? this.pos.avgPrice : 0;
      case 2:
        return Number.isFinite(equity) ? equity : this.lastEquity;
      case 3:
        return this.cash;
      case 4:
        return this.pos ? this.unrealized(price) : 0;
      case 5:
        return (Number.isFinite(equity) ? equity : this.lastEquity) - this.config.initialCapital;
      case 6:
        return this.trades.length;
      case 7:
        return this.winningTradesCount;
      case 8:
        return 0.01;
      default:
        return 0;
    }
  }

  private queueEntry(side: 1 | -1, id: number, qtyModeRaw: number, limitRaw: number, stopRaw: number): void {
    if (this.halted) return;
    if (!this.sideAllowed(side)) return;
    if (this.config.allowEntryIn === "long" && side === -1) return;
    if (this.config.allowEntryIn === "short" && side === 1) return;
    const limit = finiteOrNaN(limitRaw);
    const stop = finiteOrNaN(stopRaw);
    const qtyMode = Number.isFinite(qtyModeRaw) ? qtyModeRaw : NaN;
    this.pendingEntries = this.pendingEntries.filter((entry) => entry.id !== id);
    if (!Number.isFinite(limit) && !Number.isFinite(stop) && this.config.processOrdersOnClose && this.currentBar) {
      this.openPosition(side, qtyMode, this.currentBar.close, "señal", id, true);
      return;
    }
    this.pendingEntries.push({ id, side, qtyMode, limit, stop, stopTriggered: false });
  }

  private queueExit(
    id: number,
    from: number,
    qtyRaw: number,
    limitRaw: number,
    stopRaw: number,
    profitRaw: number,
    lossRaw: number,
    trailRaw: number,
  ): void {
    const existing = this.pendingExits.find((exit) => exit.id === id);
    const trail = finiteOrNaN(trailRaw);
    const exit: PendingExit = {
      id,
      from: Number.isFinite(from) ? from : 0,
      qty: Number.isFinite(qtyRaw) ? qtyRaw : NaN,
      limit: finiteOrNaN(limitRaw),
      stop: finiteOrNaN(stopRaw),
      profit: finiteOrNaN(profitRaw),
      loss: finiteOrNaN(lossRaw),
      trail,
      trailExtreme: existing && Number.isFinite(existing.trailExtreme) ? existing.trailExtreme : NaN,
    };
    this.pendingExits = this.pendingExits.filter((item) => item.id !== id);
    this.pendingExits.push(exit);
  }

  private queueClose(qty: number | null, percent: number | null, entryOrderId = 0): void {
    if (!this.pos) return;
    if (entryOrderId !== 0 && this.pos.entryOrderId !== entryOrderId) return;
    if (this.config.processOrdersOnClose && this.currentBar) {
      this.executeClose(qty, percent, this.currentBar.close, "cierre", true, entryOrderId);
      return;
    }
    this.closeRequests.push({ qty, percent, entryOrderId });
  }

  /* ---------------------- Ciclo de cada vela ---------------------- */

  beforeBar(index: number, bar: ChartBar): void {
    this.setMarket(index, bar);
    if (this.pendingHaltClose) {
      this.pendingHaltClose = false;
      if (this.pos) this.closeUnits(Math.abs(this.pos.qty), bar.open, "cierre", true);
      return;
    }
    const open = Number.isFinite(bar.open) ? bar.open : bar.close;

    // 1. Cierres a mercado pedidos en la vela anterior: se llenan en la apertura
    //    antes que nuevas entradas para que `closeAll() + entry` pueda reabrir.
    if (this.closeRequests.length > 0) {
      const requests = this.closeRequests;
      this.closeRequests = [];
      const closedPosOrderId = this.pos?.entryOrderId ?? 0;
      const queuedEntryIds = new Set(this.pendingEntries.map((entry) => entry.id));
      const preservedExits = this.pendingExits
        .filter((exit) => exit.from !== 0 && queuedEntryIds.has(exit.from) && exit.from !== closedPosOrderId)
        .map((exit) => ({ ...exit, trailExtreme: NaN }));
      for (const request of requests) {
        if (!this.pos) break;
        this.executeClose(request.qty, request.percent, open, "cierre", true, request.entryOrderId);
      }
      if (!this.pos && preservedExits.length > 0) {
        this.pendingExits = preservedExits;
      }
    }

    // 2. Órdenes a mercado pendientes de la vela anterior: se llenan en la apertura.
    const resting: PendingEntry[] = [];
    for (const entry of this.pendingEntries) {
      if (!Number.isFinite(entry.limit) && !Number.isFinite(entry.stop)) {
        if (this.halted) continue;
        this.openPosition(entry.side, entry.qtyMode, open, "señal", entry.id, false);
      } else {
        resting.push(entry);
      }
    }
    this.pendingEntries = resting;
    if (!this.pos && this.pendingEntries.length === 0 && this.pendingExits.length > 0) {
      this.pendingExits = [];
    }

    // 3. Órdenes limitadas / stop en reposo dentro del rango de la vela.
    if (!this.halted) this.fillRestingEntries(bar);

    // 4. Salidas (stop, objetivo, trailing y stop de seguridad) de la posición,
    //    también en la vela en que se abrió (una entrada a mercado puede tocar
    //    el stop o el objetivo esa misma vela).
    if (this.pos) this.checkExits(bar);
  }

  afterBar(bar: ChartBar): void {
    const price = Number.isFinite(bar.close) ? bar.close : NaN;
    if (Number.isFinite(price) && price > 0) this.lastValidPrice = price;
    if (this.pos) this.barsInMarket += 1;
    const equity = this.markEquity(price);
    const safeEquity = Number.isFinite(equity) ? equity : this.lastEquity;
    this.lastEquity = safeEquity;
    this.equity.push(safeEquity);
    this.peakEquityBeforeLast = this.peakEquity;
    this.maxDrawdownBeforeLast = this.maxDrawdown;
    this.maxDrawdownPercentBeforeLast = this.maxDrawdownPercent;
    if (safeEquity > this.peakEquity) this.peakEquity = safeEquity;
    const dd = this.peakEquity - safeEquity;
    if (dd > this.maxDrawdown) this.maxDrawdown = dd;
    const ddPercent = this.peakEquity > 0 ? (dd / this.peakEquity) * 100 : 0;
    if (ddPercent > this.maxDrawdownPercent) this.maxDrawdownPercent = ddPercent;
    if (
      !this.halted &&
      this.config.maxDrawdownPercent > 0 &&
      this.maxDrawdownPercent >= this.config.maxDrawdownPercent
    ) {
      this.halted = true;
      this.pendingEntries = [];
      this.closeRequests = [];
      if (this.pos) this.pendingHaltClose = true;
    }
    this.currentBar = bar;
  }

  /* ---------------------- Llenado de órdenes ---------------------- */

  private fillRestingEntries(bar: BarRange): void {
    const open = Number.isFinite(bar.open) ? bar.open : bar.close;
    const high = Number.isFinite(bar.high) ? bar.high : bar.close;
    const low = Number.isFinite(bar.low) ? bar.low : bar.close;
    const remaining: PendingEntry[] = [];
    for (const entry of this.pendingEntries) {
      const hasLimit = Number.isFinite(entry.limit);
      const hasStop = Number.isFinite(entry.stop);
      if (hasLimit && hasStop) {
        const wasTriggered = entry.stopTriggered;
        if (!entry.stopTriggered) {
          const hitStop = entry.side === 1 ? high >= entry.stop : low <= entry.stop;
          if (hitStop) entry.stopTriggered = true;
        }
        if (entry.stopTriggered) {
          const hitLimit = entry.side === 1 ? low <= entry.limit : high >= entry.limit;
          if (hitLimit) {
            const refPrice = wasTriggered
              ? open
              : entry.side === 1
                ? Math.max(open, entry.stop)
                : Math.min(open, entry.stop);
            const price =
              entry.side === 1 ? Math.min(refPrice, entry.limit) : Math.max(refPrice, entry.limit);
            this.openPosition(entry.side, entry.qtyMode, price, "señal", entry.id, true);
            continue;
          }
        }
        remaining.push(entry);
        continue;
      }
      if (hasLimit) {
        const hit = entry.side === 1 ? low <= entry.limit : high >= entry.limit;
        if (hit) {
          const price = entry.side === 1 ? Math.min(open, entry.limit) : Math.max(open, entry.limit);
          this.openPosition(entry.side, entry.qtyMode, price, "señal", entry.id, true);
          continue;
        }
        remaining.push(entry);
        continue;
      }
      if (hasStop) {
        const hit = entry.side === 1 ? high >= entry.stop : low <= entry.stop;
        if (hit) {
          const price = entry.side === 1 ? Math.max(open, entry.stop) : Math.min(open, entry.stop);
          this.openPosition(entry.side, entry.qtyMode, price, "señal", entry.id, false);
          continue;
        }
        remaining.push(entry);
      }
    }
    this.pendingEntries = remaining;
  }

  private openPosition(
    side: 1 | -1,
    qtyMode: number,
    rawPrice: number,
    reason: string,
    orderId: number,
    limitBound: boolean,
  ): void {
    if (this.halted || !Number.isFinite(rawPrice) || rawPrice <= 0) return;
    if (!this.sideAllowed(side)) return;
    if (this.pos) {
      const sameDirection = (this.pos.qty > 0 && side === 1) || (this.pos.qty < 0 && side === -1);
      if (sameDirection) return;
    }
    const costs = this.applyMarketCosts(rawPrice, side === 1, limitBound);
    const price = costs.price;
    if (!Number.isFinite(price) || price <= 0) return;
    const safety = this.safetyStopFor(price, side);
    if (safety.blocked) return;

    // Cambio de dirección: verificar el tamaño antes de destruir la posición
    // existente, cerrar con `limitBound` coherente y no arrastrar precios fijos
    // ni extremos de trailing de la dirección anterior.
    let carried: PendingExit[] = [];
    if (this.pos) {
      const projectedEquity = this.markEquity(rawPrice);
      const preview = this.sizeQty(qtyMode, price, safety.stop, projectedEquity);
      if (!Number.isFinite(preview.units) || preview.units <= 0) return;
      const sameOrderId = this.pos.entryOrderId === orderId;
      carried = this.pendingExits
        .filter((exit) => exit.from === orderId)
        .map((exit) => ({
          ...exit,
          limit: sameOrderId ? NaN : exit.limit,
          stop: sameOrderId ? NaN : exit.stop,
          trailExtreme: NaN,
        }))
        .filter(
          (exit) =>
            Number.isFinite(exit.limit) ||
            Number.isFinite(exit.stop) ||
            Number.isFinite(exit.profit) ||
            Number.isFinite(exit.loss) ||
            (Number.isFinite(exit.trail) && exit.trail > 0),
        );
      this.closeUnits(Math.abs(this.pos.qty), rawPrice, "inversión", !limitBound);
    }

    const sized = this.sizeQty(qtyMode, price, safety.stop);
    const units = sized.units;
    if (!Number.isFinite(units) || units <= 0) {
      this.pendingExits = [];
      return;
    }
    if (carried.length > 0) {
      this.pendingExits = carried;
    }
    const notional = this.forex ? this.toAccount(units * price, price) : units * price;
    const fee = (notional * this.config.commissionPercent) / 100;
    if (this.forex || this.margin) {
      // Margen: el nocional no sale de la caja; solo se paga la comisión.
      this.cashLedger.chargeFee(fee);
    } else if (side === 1) {
      this.cashLedger.debit(notional);
      this.cashLedger.chargeFee(fee);
    } else {
      this.cashLedger.credit(notional);
      this.cashLedger.chargeFee(fee);
    }
    this.cash = this.cashLedger.getBalance();
    this.feesPaid = this.cashLedger.getFees();
    this.slippageCost += this.toAccount(units * costs.slippagePerUnit, price);
    this.spreadCost += this.toAccount(units * costs.spreadPerUnit, price);
    this.pos = {
      qty: side === 1 ? units : -units,
      avgPrice: price,
      entryIndex: this.currentIndex,
      entryTime: this.currentTime,
      entryFee: fee,
      entryOrderId: orderId,
      safetyStop: safety.stop,
      sizedDown: sized.sizedDown,
    };
    this.fills.push({
      index: this.currentIndex,
      time: this.currentTime,
      price,
      side: side === 1 ? "buy" : "sell",
      kind: "entry",
      reason,
      qty: units,
      fee,
    });
  }

  private sideAllowed(side: 1 | -1): boolean {
    const allowed = this.protection?.allowedSide;
    if (allowed === "long") return side === 1;
    if (allowed === "short") return side === -1;
    return true;
  }

  /**
   * Stop de seguridad anclado a la entrada. `blocked` indica que la entrada no
   * debe abrirse (modo ATR sin ATR positivo finito o stop inválido <= 0).
   */
  private safetyStopFor(price: number, side: 1 | -1): { stop: number; blocked: boolean } {
    const cfg = this.protection?.safetyStop;
    if (!cfg) return { stop: NaN, blocked: false };
    if (cfg.mode === "pct") {
      if (!Number.isFinite(cfg.value) || cfg.value <= 0) return { stop: NaN, blocked: false };
      const stop = side === 1 ? price * (1 - cfg.value / 100) : price * (1 + cfg.value / 100);
      return { stop, blocked: !(Number.isFinite(stop) && stop > 0) };
    }
    if (cfg.mode === "price") {
      if (!Number.isFinite(cfg.value) || cfg.value <= 0) return { stop: NaN, blocked: false };
      const stop = side === 1 ? price - cfg.value : price + cfg.value;
      return { stop, blocked: !(Number.isFinite(stop) && stop > 0) };
    }
    if (!Number.isFinite(cfg.value) || cfg.value <= 0) return { stop: NaN, blocked: true };
    const atrIndex = this.currentIndex > 0 ? this.currentIndex - 1 : this.currentIndex;
    const atr = atrIndex >= 0 ? this.protection?.atr?.[atrIndex] : undefined;
    if (typeof atr !== "number" || !Number.isFinite(atr) || !(atr > 0)) {
      return { stop: NaN, blocked: true };
    }
    const stop = side === 1 ? price - cfg.value * atr : price + cfg.value * atr;
    return { stop, blocked: !(Number.isFinite(stop) && stop > 0) };
  }

  private sizeQty(
    qtyMode: number,
    price: number,
    safetyStop: number,
    equityOverride?: number,
  ): { units: number; sizedDown: boolean } {
    if (this.forex) return this.sizeForexQty(price, safetyStop, equityOverride);
    if (this.margin) return this.sizeMarginQty(price, equityOverride);
    const equity = equityOverride ?? this.equityNow();
    let requested: number;
    if (Number.isFinite(qtyMode)) {
      if (qtyMode > 0) {
        requested = qtyMode;
      } else {
        const percent = -qtyMode;
        requested = ((percent / 100) * equity) / price;
      }
    } else {
      const cfg = this.config;
      if (cfg.qtyType === "fixed") requested = cfg.qtyValue;
      else if (cfg.qtyType === "cash") requested = cfg.qtyValue / price;
      else requested = ((cfg.qtyValue / 100) * equity) / price;
    }
    const riskPct = this.protection?.riskPct;
    if (
      this.protection === null ||
      typeof riskPct !== "number" ||
      !Number.isFinite(riskPct) ||
      riskPct <= 0 ||
      !Number.isFinite(safetyStop) ||
      !(Math.abs(price - safetyStop) > 0) ||
      !(equity > 0)
    ) {
      return { units: requested, sizedDown: false };
    }
    const riskObjective = (equity * riskPct) / 100;
    const riskUnits = riskObjective / Math.abs(price - safetyStop);
    const capitalUnits = equity / price;
    const units = Number.isFinite(qtyMode)
      ? Math.min(requested, riskUnits, capitalUnits)
      : Math.min(riskUnits, capitalUnits);
    return { units, sizedDown: capitalUnits < 0.8 * riskUnits };
  }

  /**
   * Tamaño forex por riesgo como el EA: lote = riesgo / pérdida por lote al
   * stop, redondeado hacia abajo al paso de lote. Si queda por debajo del lote
   * mínimo o el margen necesario supera el tope, la entrada se salta.
   */
  private sizeForexQty(
    price: number,
    safetyStop: number,
    equityOverride?: number,
  ): { units: number; sizedDown: boolean } {
    const spec = this.forex;
    const riskPct = this.protection?.riskPct;
    const leverage = this.protection?.leverage;
    if (
      !spec ||
      typeof riskPct !== "number" ||
      !Number.isFinite(riskPct) ||
      riskPct <= 0 ||
      typeof leverage !== "number" ||
      !Number.isFinite(leverage) ||
      leverage < 1 ||
      !Number.isFinite(safetyStop) ||
      !(Math.abs(price - safetyStop) > 0)
    ) {
      return { units: 0, sizedDown: false };
    }
    const equity = equityOverride ?? this.equityNow();
    if (!(equity > 0)) return { units: 0, sizedDown: false };
    const riskObjective = (equity * riskPct) / 100;
    const lossPerLot = this.toAccount(
      spec.contractSize * Math.abs(price - safetyStop),
      price,
    );
    if (!(lossPerLot > 0)) return { units: 0, sizedDown: false };
    const rawLots = riskObjective / lossPerLot;
    const cappedLots = Math.min(rawLots, spec.maxLot);
    const step = spec.lotStep;
    const lots =
      Math.round(Math.floor(cappedLots / step + 1e-7) * step * 1e8) / 1e8;
    if (lots < spec.minLot - 1e-9) return { units: 0, sizedDown: false };
    const units = lots * spec.contractSize;
    // El nocional en USD de un par con base USD (USDJPY) es `units`.
    const marginNeeded = units / leverage;
    if (
      spec.maxMarginPercent > 0 &&
      marginNeeded > equity * (spec.maxMarginPercent / 100) + 1e-9
    ) {
      return { units: 0, sizedDown: false };
    }
    return {
      units,
      sizedDown: rawLots > spec.maxLot + 1e-9 && lots < 0.8 * rawLots,
    };
  }

  /**
   * Tamaño por margen: el margen comprometido es `capitalPct` % del capital
   * actual y la posición nocional es `margen × leverage`. El stop de seguridad
   * obligatorio acota la pérdida; si la vela agota la garantía, liquida.
   */
  private sizeMarginQty(
    price: number,
    equityOverride?: number,
  ): { units: number; sizedDown: boolean } {
    const spec = this.margin;
    if (!spec || !Number.isFinite(price) || !(price > 0)) return { units: 0, sizedDown: false };
    const equity = equityOverride ?? this.equityNow();
    if (!(equity > 0)) return { units: 0, sizedDown: false };
    const marginUsed = (equity * spec.capitalPct) / 100;
    if (!(marginUsed > 0)) return { units: 0, sizedDown: false };
    const notional = marginUsed * spec.leverage;
    const units = notional / price;
    return { units: Number.isFinite(units) ? units : 0, sizedDown: false };
  }

  private equityNow(): number {
    if (!this.pos) return this.cash;
    const price =
      this.currentBar && Number.isFinite(this.currentBar.close)
        ? this.currentBar.close
        : Number.isFinite(this.lastValidPrice)
          ? this.lastValidPrice
          : this.pos.avgPrice;
    return this.markEquity(price);
  }

  /** Capital en la moneda de la cuenta: caja + valor de mercado (spot) o P&L abierto (forex y margen). */
  private markEquity(price: number): number {
    if (!this.pos) return this.cash;
    if (!Number.isFinite(price)) return NaN;
    return this.cash + (this.forex || this.margin ? this.unrealized(price) : this.pos.qty * price);
  }

  /** Convierte un importe en moneda cotizada a la moneda de la cuenta (USD). */
  private toAccount(amountQuote: number, price: number): number {
    if (!this.forex) return amountQuote;
    if (!Number.isFinite(price) || !(price > 0)) return NaN;
    // JPY por USD: 1 JPY = 1 / price USD.
    return amountQuote / price;
  }

  /**
   * Aplica deslizamiento y medio spread como movimiento adverso de precio en
   * cada llenado a mercado y devuelve su coste por unidad por separado.
   */
  private applyMarketCosts(
    rawPrice: number,
    buying: boolean,
    limitBound: boolean,
  ): { price: number; slippagePerUnit: number; spreadPerUnit: number } {
    if (limitBound || !Number.isFinite(rawPrice)) {
      return { price: rawPrice, slippagePerUnit: 0, spreadPerUnit: 0 };
    }
    let price = rawPrice;
    let slippagePerUnit = 0;
    let spreadPerUnit = 0;
    const slip = this.config.slippageBps;
    if (Number.isFinite(slip) && slip > 0) {
      const factor = slip / 10_000;
      const next = buying ? price * (1 + factor) : price * (1 - factor);
      slippagePerUnit = Math.abs(next - price);
      price = next;
    }
    const halfSpread = this.protection?.halfSpreadBps;
    if (typeof halfSpread === "number" && Number.isFinite(halfSpread) && halfSpread > 0) {
      const factor = halfSpread / 10_000;
      const next = buying ? price * (1 + factor) : price * (1 - factor);
      spreadPerUnit = Math.abs(next - price);
      price = next;
    }
    const pipSize = this.protection?.pipSize;
    if (typeof pipSize === "number" && Number.isFinite(pipSize) && pipSize > 0) {
      const pipSlip = this.protection?.slippagePips;
      if (typeof pipSlip === "number" && Number.isFinite(pipSlip) && pipSlip > 0) {
        const next = buying ? price + pipSlip * pipSize : price - pipSlip * pipSize;
        slippagePerUnit += Math.abs(next - price);
        price = next;
      }
      const pipSpread = this.protection?.halfSpreadPips;
      if (typeof pipSpread === "number" && Number.isFinite(pipSpread) && pipSpread > 0) {
        const next = buying ? price + pipSpread * pipSize : price - pipSpread * pipSize;
        spreadPerUnit += Math.abs(next - price);
        price = next;
      }
    }
    return { price, slippagePerUnit, spreadPerUnit };
  }

  private unrealized(price: number): number {
    if (!this.pos || !Number.isFinite(price)) return 0;
    const grossQuote = (price - this.pos.avgPrice) * this.pos.qty;
    return this.forex ? this.toAccount(grossQuote, price) : grossQuote;
  }

  private executeClose(
    qty: number | null,
    percent: number | null,
    rawPrice: number,
    reason: StrategyExitReason,
    slippage: boolean,
    entryOrderId = 0,
  ): void {
    if (!this.pos || !Number.isFinite(rawPrice)) return;
    if (entryOrderId !== 0 && this.pos.entryOrderId !== entryOrderId) return;
    let units = Math.abs(this.pos.qty);
    if (qty !== null && Number.isFinite(qty) && qty > 0) units = Math.min(units, qty);
    if (percent !== null && Number.isFinite(percent)) {
      units = Math.min(units, (Math.abs(this.pos.qty) * Math.min(100, percent)) / 100);
    }
    if (units <= 0) return;
    this.closeUnits(units, rawPrice, reason, slippage);
  }

  private closeUnits(unitsRaw: number, rawPrice: number, reason: StrategyExitReason, slippage: boolean): void {
    if (!this.pos) return;
    const pos = this.pos;
    const units = Math.min(Math.abs(pos.qty), unitsRaw);
    if (!(units > 0) || !Number.isFinite(rawPrice)) return;
    const long = pos.qty > 0;
    const costs = this.applyMarketCosts(rawPrice, !long, !slippage);
    const price = costs.price;
    const notional = this.forex ? this.toAccount(units * price, price) : units * price;
    let fee = (notional * this.config.commissionPercent) / 100;
    const share = units / Math.abs(pos.qty);
    const entryFeePart = pos.entryFee * share;
    const grossQuote = (price - pos.avgPrice) * (long ? units : -units);
    let gross = this.forex ? this.toAccount(grossQuote, price) : grossQuote;
    if (this.margin && reason === "liquidación") {
      // Margen aislado: la pérdida máxima al liquidar se acota a la garantía
      // comprometida (nocional de entrada / apalancamiento) y al efectivo
      // disponible, evitando saldos salvajemente negativos con huecos o 100 %.
      const isolatedMargin = (units * pos.avgPrice) / this.margin.leverage;
      const availableCash = Math.max(0, this.cash);
      fee = Math.min(fee, availableCash);
      const maxGrossLoss = Math.min(isolatedMargin, Math.max(0, availableCash - fee));
      if (gross < -maxGrossLoss) {
        gross = -maxGrossLoss;
      }
    }
    if (this.forex || this.margin) {
      // Se libera el margen y se liquida el P&L (convertido a USD en forex).
      if (gross >= 0) this.cashLedger.credit(gross);
      else this.cashLedger.debit(-gross);
      this.cashLedger.chargeFee(fee);
    } else if (long) {
      this.cashLedger.credit(notional);
      this.cashLedger.chargeFee(fee);
    } else {
      this.cashLedger.debit(notional);
      this.cashLedger.chargeFee(fee);
    }
    this.cash = this.cashLedger.getBalance();
    this.feesPaid = this.cashLedger.getFees();
    this.slippageCost += this.toAccount(units * costs.slippagePerUnit, price);
    this.spreadCost += this.toAccount(units * costs.spreadPerUnit, price);
    const pnl = gross - entryFeePart - fee;
    if (pnl > 0) this.winningTradesCount += 1;
    const basis = this.forex ? this.toAccount(units * pos.avgPrice, pos.avgPrice) : pos.avgPrice * units;
    const trade: WrunTrade = {
      index: pos.entryIndex,
      exitIndex: this.currentIndex,
      side: long ? "long" : "short",
      qty: units,
      entryPrice: pos.avgPrice,
      exitPrice: price,
      entryTime: pos.entryTime,
      exitTime: this.currentTime,
      pnl,
      pnlPercent: basis > 0 ? (pnl / basis) * 100 : 0,
      fees: entryFeePart + fee,
      exitReason: reason,
    };
    if (this.protection) {
      if (Number.isFinite(pos.safetyStop)) {
        trade.stopPrice = pos.safetyStop;
        const riskQuote = units * Math.abs(pos.avgPrice - pos.safetyStop);
        trade.riskAmount = this.forex ? this.toAccount(riskQuote, pos.avgPrice) : riskQuote;
        trade.pnlR = trade.riskAmount > 0 ? pnl / trade.riskAmount : 0;
      }
      trade.sizedDown = pos.sizedDown;
    }
    this.trades.push(trade);
    this.fills.push({
      index: this.currentIndex,
      time: this.currentTime,
      price,
      side: long ? "sell" : "buy",
      kind: "exit",
      reason,
      qty: units,
      fee,
    });
    if (units >= Math.abs(pos.qty) - 1e-9) {
      this.pos = null;
      this.pendingExits = [];
      this.closeRequests = [];
    } else {
      pos.qty -= long ? units : -units;
      pos.entryFee -= entryFeePart;
    }
  }

  /** Unidades que cierra una salida con su `qty` (positiva = unidades, negativa = % de la posición). */
  private exitUnits(exit: PendingExit, positionUnits: number): number {
    const qty = exit.qty;
    if (!Number.isFinite(qty) || qty === 0) return positionUnits;
    if (qty > 0) return Math.min(positionUnits, qty);
    const percent = Math.min(100, -qty);
    if (!(percent > 0)) return 0;
    return Math.min(positionUnits, (positionUnits * percent) / 100);
  }

  private consumeExit(id: number): void {
    this.pendingExits = this.pendingExits.filter((exit) => exit.id !== id);
  }

  private effectiveStrategyStop(exit: PendingExit, long: boolean, avgPrice: number): { stop: number; isTrail: boolean } {
    let stop = exit.stop;
    if (!Number.isFinite(stop) && Number.isFinite(exit.loss)) {
      stop = long ? avgPrice - exit.loss : avgPrice + exit.loss;
    }
    const trailing = Number.isFinite(exit.trail) && exit.trail > 0;
    let isTrail = false;
    if (trailing && Number.isFinite(exit.trailExtreme)) {
      // El extremo del trailing sale de velas anteriores; el de esta vela se
      // guarda al final para no usar el futuro dentro de la misma vela.
      const trailStop = long ? exit.trailExtreme - exit.trail : exit.trailExtreme + exit.trail;
      if (!Number.isFinite(stop) || (long ? trailStop > stop : trailStop < stop)) {
        stop = trailStop;
        isTrail = true;
      }
    }
    return { stop, isTrail };
  }

  private checkExits(bar: BarRange): void {
    if (!this.pos) return;
    const open = Number.isFinite(bar.open) ? bar.open : bar.close;
    const high = Number.isFinite(bar.high) ? bar.high : bar.close;
    const low = Number.isFinite(bar.low) ? bar.low : bar.close;
    const long = this.pos.qty > 0;
    const safety = this.pos.safetyStop;

    let liqPrice = NaN;
    let liqHit = false;
    let stopCloserThanLiq = false;
    let orderedExits = [...this.pendingExits];

    if (this.margin) {
      // Liquidación: la pérdida flotante agota la garantía (1 / apalancamiento
      // del precio de entrada). Liquida de inmediato si la vela abre ya más allá
      // del precio de liquidación (gap); sin gap, prioriza stops más cercanos
      // (de estrategia o de seguridad) antes de forzar la liquidación.
      const leverage = this.margin.leverage;
      liqPrice = long
        ? this.pos.avgPrice * (1 - 1 / leverage)
        : this.pos.avgPrice * (1 + 1 / leverage);
      const beyondLiq = long ? open <= liqPrice : open >= liqPrice;
      if (beyondLiq) {
        this.closeUnits(Math.abs(this.pos.qty), open, "liquidación", true);
        return;
      }
      stopCloserThanLiq =
        Number.isFinite(safety) && (long ? safety > liqPrice : safety < liqPrice);
      liqHit = long ? low <= liqPrice : high >= liqPrice;
      if (liqHit && !stopCloserThanLiq) {
        const tighter: PendingExit[] = [];
        const others: PendingExit[] = [];
        for (const exit of orderedExits) {
          if (exit.from !== 0 && exit.from !== this.pos.entryOrderId) {
            others.push(exit);
            continue;
          }
          const eff = this.effectiveStrategyStop(exit, long, this.pos.avgPrice).stop;
          if (Number.isFinite(eff) && (long ? eff > liqPrice : eff < liqPrice)) {
            tighter.push(exit);
          } else {
            others.push(exit);
          }
        }
        if (tighter.length === 0) {
          const price = long ? Math.min(open, liqPrice) : Math.max(open, liqPrice);
          this.closeUnits(Math.abs(this.pos.qty), price, "liquidación", true);
          return;
        }
        orderedExits = [...tighter, ...others];
      }
    }

    for (const exit of orderedExits) {
      if (!this.pos) return;
      if (exit.from !== 0 && exit.from !== this.pos.entryOrderId) continue;
      let target = exit.limit;
      if (!Number.isFinite(target) && Number.isFinite(exit.profit)) {
        target = long ? this.pos.avgPrice + exit.profit : this.pos.avgPrice - exit.profit;
      }
      const trailing = Number.isFinite(exit.trail) && exit.trail > 0;
      const eff = this.effectiveStrategyStop(exit, long, this.pos.avgPrice);
      let stop = eff.stop;
      let stopIsTrail = eff.isTrail;
      // Stop efectivo: el más cercano entre el de la estrategia y el de seguridad.
      let stopIsSafety = false;
      if (Number.isFinite(safety)) {
        if (!Number.isFinite(stop) || (long ? safety >= stop : safety <= stop)) {
          stop = safety;
          stopIsSafety = true;
          stopIsTrail = false;
        }
      }
      const stopHit = Number.isFinite(stop) && (long ? low <= stop : high >= stop);
      const targetHit = Number.isFinite(target) && (long ? high >= target : low <= target);
      if (stopHit) {
        if (
          this.margin &&
          liqHit &&
          Number.isFinite(liqPrice) &&
          (long ? liqPrice >= stop : liqPrice <= stop)
        ) {
          const price = long ? Math.min(open, liqPrice) : Math.max(open, liqPrice);
          this.closeUnits(Math.abs(this.pos.qty), price, "liquidación", true);
          return;
        }
        // Pesimista: si la misma vela toca stop y objetivo, manda el stop.
        const price = long ? Math.min(open, stop) : Math.max(open, stop);
        if (stopIsSafety) {
          this.closeUnits(Math.abs(this.pos.qty), price, "safety_stop", true);
          return;
        }
        const units = this.exitUnits(exit, Math.abs(this.pos.qty));
        this.consumeExit(exit.id);
        this.closeUnits(units, price, stopIsTrail ? "trail" : "stop", true);
        continue;
      }
      if (targetHit) {
        if (this.margin && liqHit && !stopCloserThanLiq && Number.isFinite(liqPrice)) {
          const price = long ? Math.min(open, liqPrice) : Math.max(open, liqPrice);
          this.closeUnits(Math.abs(this.pos.qty), price, "liquidación", true);
          return;
        }
        const price = long ? Math.max(open, target) : Math.min(open, target);
        const units = this.exitUnits(exit, Math.abs(this.pos.qty));
        this.consumeExit(exit.id);
        this.closeUnits(units, price, "objetivo", false);
        continue;
      }
      if (trailing) {
        exit.trailExtreme = Number.isFinite(exit.trailExtreme)
          ? long
            ? Math.max(exit.trailExtreme, high)
            : Math.min(exit.trailExtreme, low)
          : long
            ? high
            : low;
      }
    }
    if (!this.pos) return;
    if (this.margin && liqHit && !stopCloserThanLiq && Number.isFinite(liqPrice)) {
      const price = long ? Math.min(open, liqPrice) : Math.max(open, liqPrice);
      this.closeUnits(Math.abs(this.pos.qty), price, "liquidación", true);
      return;
    }
    // El stop de seguridad protege también sin salidas de estrategia pendientes
    // y al remanente que deje un cierre parcial.
    if (Number.isFinite(safety)) {
      const safetyHit = long ? low <= safety : high >= safety;
      if (safetyHit) {
        const price = long ? Math.min(open, safety) : Math.max(open, safety);
        this.closeUnits(Math.abs(this.pos.qty), price, "safety_stop", true);
      }
    }
  }

  /* ---------------------- Resultado final ---------------------- */

  finish(): StrategyRunResult {
    const lastBar = this.bars[this.bars.length - 1];
    const lastClose = lastBar ? lastBar.close : NaN;
    const finalEquity = Number.isFinite(this.lastEquity) ? this.lastEquity : this.config.initialCapital;
    const netProfit = finalEquity - this.config.initialCapital;
    const netPercent = this.config.initialCapital > 0 ? (netProfit / this.config.initialCapital) * 100 : 0;
    let grossProfit = 0;
    let grossLoss = 0;
    let wins = 0;
    let losses = 0;
    let longNet = 0;
    let shortNet = 0;
    let longTrades = 0;
    let shortTrades = 0;
    for (const trade of this.trades) {
      if (trade.pnl > 0) {
        grossProfit += trade.pnl;
        wins += 1;
      } else if (trade.pnl < 0) {
        grossLoss += trade.pnl;
        losses += 1;
      }
      if (trade.side === "long") {
        longNet += trade.pnl;
        longTrades += 1;
      } else {
        shortNet += trade.pnl;
        shortTrades += 1;
      }
    }
    const tradeCount = this.trades.length;
    const avgTrade = tradeCount > 0 ? this.trades.reduce((sum, trade) => sum + trade.pnl, 0) / tradeCount : null;
    const avgWin = wins > 0 ? grossProfit / wins : null;
    const avgLoss = losses > 0 ? grossLoss / losses : null;
    const profitFactor =
      tradeCount === 0 ? null : grossLoss < 0 ? grossProfit / Math.abs(grossLoss) : grossProfit > 0 ? Infinity : 0;
    const firstClose = this.bars.length > 0 ? this.bars[0].close : NaN;
    const buyHoldPercent =
      Number.isFinite(firstClose) && firstClose !== 0 && Number.isFinite(lastClose)
        ? ((lastClose - firstClose) / firstClose) * 100
        : 0;
    const sharpe = this.computeSharpe();
    const stats: StrategyStats = {
      initialCapital: this.config.initialCapital,
      finalEquity,
      netProfit,
      netPercent,
      grossProfit,
      grossLoss,
      wins,
      losses,
      winRate: tradeCount > 0 ? (wins / tradeCount) * 100 : null,
      profitFactor,
      avgTrade,
      avgWin,
      avgLoss,
      maxDrawdown: this.maxDrawdown,
      maxDrawdownPercent: this.maxDrawdownPercent,
      trades: tradeCount,
      fees: this.feesPaid,
      exposure: this.bars.length > 0 ? (this.barsInMarket / this.bars.length) * 100 : 0,
      buyHoldPercent,
      sharpe,
      longNet,
      shortNet,
      longTrades,
      shortTrades,
    };
    const price = Number.isFinite(lastClose)
      ? lastClose
      : Number.isFinite(this.lastValidPrice)
        ? this.lastValidPrice
        : this.pos
          ? this.pos.avgPrice
          : NaN;
    return {
      config: this.config,
      equity: this.equity,
      trades: this.trades,
      fills: this.fills,
      openPosition: this.pos
        ? {
            qty: this.pos.qty,
            avgPrice: this.pos.avgPrice,
            entryIndex: this.pos.entryIndex,
            unrealized: this.unrealized(price),
          }
        : null,
      stats,
      halted: this.halted,
    };
  }

  private computeSharpe(): number | null {
    if (this.equity.length < 3) return null;
    const returns: number[] = [];
    for (let i = 1; i < this.equity.length; i += 1) {
      const prev = this.equity[i - 1];
      const curr = this.equity[i];
      if (prev == null || curr == null || prev <= 0) continue;
      returns.push((curr - prev) / prev);
    }
    if (returns.length < 2) return null;
    const mean = returns.reduce((sum, value) => sum + value, 0) / returns.length;
    const variance =
      returns.reduce((sum, value) => sum + (value - mean) * (value - mean), 0) / (returns.length - 1);
    const std = Math.sqrt(variance);
    if (!(std > 0)) return null;
    let periodsPerYear = 252;
    if (this.bars.length >= 2) {
      const first = barSeconds(this.bars[0]);
      const second = barSeconds(this.bars[1]);
      const delta = Math.abs(second - first);
      if (delta > 0) periodsPerYear = (365.25 * 24 * 3600) / delta;
    }
    return (mean / std) * Math.sqrt(Math.min(1_000_000, Math.max(1, periodsPerYear)));
  }
}

type BarRange = Pick<ChartBar, "open" | "high" | "low" | "close">;
