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
import type { WrunStrategyDef } from "./source";

export type StrategyExitReason =
  | "señal"
  | "stop"
  | "objetivo"
  | "trail"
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
}

export interface WrunFill {
  index: number;
  time: number;
  price: number;
  side: "buy" | "sell";
  kind: "entry" | "exit";
  reason: string;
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
  private pos: OpenPos | null = null;
  private pendingEntries: PendingEntry[] = [];
  private pendingExits: PendingExit[] = [];
  private closeRequests: CloseRequest[] = [];
  private trades: WrunTrade[] = [];
  private fills: WrunFill[] = [];
  private equity: SeriesValues = [];
  private feesPaid = 0;
  private barsInMarket = 0;
  private halted = false;
  private openedThisBar = false;
  private currentIndex = -1;
  private currentBar: ChartBar | null = null;
  private currentTime = 0;
  private lastEquity: number;
  private peakEquity: number;
  private maxDrawdown = 0;
  private maxDrawdownPercent = 0;
  private pendingHaltClose = false;

  constructor(config: WrunStrategyDef, bars: ChartBar[]) {
    this.config = config;
    this.bars = bars;
    this.cash = config.initialCapital;
    this.lastEquity = config.initialCapital;
    this.peakEquity = config.initialCapital;
  }

  setMarket(index: number, bar: ChartBar): void {
    this.currentIndex = index;
    this.currentBar = bar;
    this.currentTime = barSeconds(bar);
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
      this.queueClose(Number.isFinite(b) && b > 0 ? b : null, null);
      return;
    }
    if (op === 4) {
      if (Number.isFinite(b) && b > 0) this.queueClose(null, Math.min(100, b));
      return;
    }
    if (op === 5) {
      this.queueClose(null, 100);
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
    const equity = this.cash + (this.pos ? qty * price : 0);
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
        return this.trades.filter((trade) => trade.pnl > 0).length;
      case 8:
        return 0.01;
      default:
        return 0;
    }
  }

  private queueEntry(side: 1 | -1, id: number, qtyModeRaw: number, limitRaw: number, stopRaw: number): void {
    if (this.halted) return;
    if (this.config.allowEntryIn === "long" && side === -1) return;
    if (this.config.allowEntryIn === "short" && side === 1) return;
    const limit = finiteOrNaN(limitRaw);
    const stop = finiteOrNaN(stopRaw);
    if (Number.isFinite(limit) && Number.isFinite(stop)) return;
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

  private queueClose(qty: number | null, percent: number | null): void {
    if (!this.pos) return;
    if (this.config.processOrdersOnClose && this.currentBar) {
      this.executeClose(qty, percent, this.currentBar.close, "cierre", true);
      return;
    }
    this.closeRequests.push({ qty, percent });
  }

  /* ---------------------- Ciclo de cada vela ---------------------- */

  beforeBar(index: number, bar: ChartBar): void {
    this.setMarket(index, bar);
    this.openedThisBar = false;
    if (this.pendingHaltClose) {
      this.pendingHaltClose = false;
      if (this.pos) this.closeUnits(Math.abs(this.pos.qty), bar.open, "cierre", true);
      return;
    }
    const open = Number.isFinite(bar.open) ? bar.open : bar.close;

    // 1. Órdenes a mercado pendientes de la vela anterior: se llenan en la apertura.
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

    // 2. Cierres a mercado pedidos en la vela anterior: se llenan en la apertura.
    if (this.closeRequests.length > 0) {
      const requests = this.closeRequests;
      this.closeRequests = [];
      for (const request of requests) {
        if (!this.pos) break;
        this.executeClose(request.qty, request.percent, open, "cierre", true);
      }
    }

    // 3. Órdenes limitadas / stop en reposo dentro del rango de la vela.
    if (!this.halted) this.fillRestingEntries(bar);

    // 4. Salidas (stop, objetivo, trailing) de una posición que ya venía abierta.
    if (this.pos && !this.openedThisBar) this.checkExits(bar);
  }

  afterBar(bar: ChartBar): void {
    const price = Number.isFinite(bar.close) ? bar.close : this.lastEquity;
    if (this.pos) this.barsInMarket += 1;
    const equity = this.cash + (this.pos ? this.pos.qty * price : 0);
    const safeEquity = Number.isFinite(equity) ? equity : this.lastEquity;
    this.lastEquity = safeEquity;
    this.equity.push(safeEquity);
    if (safeEquity > this.peakEquity) this.peakEquity = safeEquity;
    const dd = this.peakEquity - safeEquity;
    if (dd > this.maxDrawdown) {
      this.maxDrawdown = dd;
      this.maxDrawdownPercent = this.peakEquity > 0 ? (dd / this.peakEquity) * 100 : 0;
    }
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
        if (!entry.stopTriggered) {
          const hitStop = entry.side === 1 ? high >= entry.stop : low <= entry.stop;
          if (hitStop) entry.stopTriggered = true;
        }
        if (entry.stopTriggered) {
          const hitLimit = entry.side === 1 ? low <= entry.limit : high >= entry.limit;
          if (hitLimit) {
            const price = entry.side === 1 ? Math.min(open, entry.limit) : Math.max(open, entry.limit);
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
    if (this.pos) {
      const sameDirection = (this.pos.qty > 0 && side === 1) || (this.pos.qty < 0 && side === -1);
      if (sameDirection) return;
    }
    const price = this.applySlippage(rawPrice, side === 1, limitBound);
    if (!Number.isFinite(price) || price <= 0) return;

    // Cambio de dirección: se cierra la posición contraria al mismo precio.
    if (this.pos) {
      this.closeUnits(Math.abs(this.pos.qty), rawPrice, "inversión", true);
    }

    const units = this.sizeQty(qtyMode, price);
    if (!Number.isFinite(units) || units <= 0) return;
    const notional = units * price;
    const fee = (notional * this.config.commissionPercent) / 100;
    if (side === 1) {
      this.cash -= notional + fee;
    } else {
      this.cash += notional - fee;
    }
    this.feesPaid += fee;
    this.pos = {
      qty: side === 1 ? units : -units,
      avgPrice: price,
      entryIndex: this.currentIndex,
      entryTime: this.currentTime,
      entryFee: fee,
      entryOrderId: orderId,
    };
    this.fills.push({
      index: this.currentIndex,
      time: this.currentTime,
      price,
      side: side === 1 ? "buy" : "sell",
      kind: "entry",
      reason,
    });
    this.openedThisBar = true;
  }

  private sizeQty(qtyMode: number, price: number): number {
    if (Number.isFinite(qtyMode)) {
      if (qtyMode > 0) return qtyMode;
      const percent = -qtyMode;
      return ((percent / 100) * this.equityNow()) / price;
    }
    const cfg = this.config;
    if (cfg.qtyType === "fixed") return cfg.qtyValue;
    if (cfg.qtyType === "cash") return cfg.qtyValue / price;
    return ((cfg.qtyValue / 100) * this.equityNow()) / price;
  }

  private equityNow(): number {
    const price = this.currentBar ? this.currentBar.close : this.lastEquity;
    return this.cash + (this.pos ? this.pos.qty * price : 0);
  }

  private applySlippage(price: number, buying: boolean, limitBound: boolean): number {
    if (limitBound || this.config.slippageBps <= 0) return price;
    const factor = this.config.slippageBps / 10_000;
    return buying ? price * (1 + factor) : price * (1 - factor);
  }

  private unrealized(price: number): number {
    if (!this.pos || !Number.isFinite(price)) return 0;
    return (price - this.pos.avgPrice) * this.pos.qty;
  }

  private executeClose(
    qty: number | null,
    percent: number | null,
    rawPrice: number,
    reason: StrategyExitReason,
    slippage: boolean,
  ): void {
    if (!this.pos || !Number.isFinite(rawPrice)) return;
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
    const units = Math.min(Math.abs(this.pos.qty), unitsRaw);
    if (!(units > 0) || !Number.isFinite(rawPrice)) return;
    const long = this.pos.qty > 0;
    const price = this.applySlippage(rawPrice, !long, !slippage);
    const notional = units * price;
    const fee = (notional * this.config.commissionPercent) / 100;
    if (long) {
      this.cash += notional - fee;
    } else {
      this.cash -= notional + fee;
    }
    this.feesPaid += fee;
    const share = units / Math.abs(this.pos.qty);
    const entryFeePart = this.pos.entryFee * share;
    const gross = (price - this.pos.avgPrice) * (long ? units : -units);
    const pnl = gross - entryFeePart - fee;
    const basis = this.pos.avgPrice * units;
    this.trades.push({
      index: this.pos.entryIndex,
      exitIndex: this.currentIndex,
      side: long ? "long" : "short",
      qty: units,
      entryPrice: this.pos.avgPrice,
      exitPrice: price,
      entryTime: this.pos.entryTime,
      exitTime: this.currentTime,
      pnl,
      pnlPercent: basis > 0 ? (pnl / basis) * 100 : 0,
      fees: entryFeePart + fee,
      exitReason: reason,
    });
    this.fills.push({
      index: this.currentIndex,
      time: this.currentTime,
      price,
      side: long ? "sell" : "buy",
      kind: "exit",
      reason,
    });
    if (units >= Math.abs(this.pos.qty) - 1e-9) {
      this.pos = null;
      this.pendingExits = [];
      this.closeRequests = [];
    } else {
      this.pos.qty -= long ? units : -units;
      this.pos.entryFee -= entryFeePart;
    }
  }

  private checkExits(bar: BarRange): void {
    if (!this.pos) return;
    const open = Number.isFinite(bar.open) ? bar.open : bar.close;
    const high = Number.isFinite(bar.high) ? bar.high : bar.close;
    const low = Number.isFinite(bar.low) ? bar.low : bar.close;
    const long = this.pos.qty > 0;
    for (const exit of this.pendingExits) {
      if (exit.from !== 0 && exit.from !== this.pos.entryOrderId) continue;
      let target = exit.limit;
      if (!Number.isFinite(target) && Number.isFinite(exit.profit)) {
        target = long ? this.pos.avgPrice + exit.profit : this.pos.avgPrice - exit.profit;
      }
      let stop = exit.stop;
      if (!Number.isFinite(stop) && Number.isFinite(exit.loss)) {
        stop = long ? this.pos.avgPrice - exit.loss : this.pos.avgPrice + exit.loss;
      }
      const trailing = Number.isFinite(exit.trail) && exit.trail > 0;
      if (trailing && Number.isFinite(exit.trailExtreme)) {
        // El extremo del trailing sale de velas anteriores; el de esta vela se
        // guarda al final para no usar el futuro dentro de la misma vela.
        const trailStop = long ? exit.trailExtreme - exit.trail : exit.trailExtreme + exit.trail;
        stop = Number.isFinite(stop)
          ? long
            ? Math.max(stop, trailStop)
            : Math.min(stop, trailStop)
          : trailStop;
      }
      const stopHit = Number.isFinite(stop) && (long ? low <= stop : high >= stop);
      const targetHit = Number.isFinite(target) && (long ? high >= target : low <= target);
      if (stopHit) {
        // Pesimista: si la misma vela toca stop y objetivo, manda el stop.
        const price = long ? Math.min(open, stop) : Math.max(open, stop);
        this.closeUnits(Math.abs(this.pos.qty), price, trailing ? "trail" : "stop", true);
        return;
      }
      if (targetHit) {
        const price = long ? Math.max(open, target) : Math.min(open, target);
        this.closeUnits(Math.abs(this.pos.qty), price, "objetivo", true);
        return;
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
    const price = Number.isFinite(lastClose) ? lastClose : this.lastEquity;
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
