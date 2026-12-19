/**
 * Kit de indicadores para los scripts wrun-ts de WATATRADING.
 *
 * Se inyecta antes del código del usuario y se compila junto a él con
 * AssemblyScript a WebAssembly. replica la API y la semántica del kit de
 * openmarket.xyz para el subconjunto que usamos: `bar.*`, `nz`, y las clases
 * TA con `update()` por vela (NaN durante el calentamiento).
 */
export const WRUN_KIT_PRELUDE = `
namespace bar {
  export function open(): f64 { return __wata_bar(0); }
  export function high(): f64 { return __wata_bar(1); }
  export function low(): f64 { return __wata_bar(2); }
  export function close(): f64 { return __wata_bar(3); }
  export function volume(): f64 { return __wata_bar(4); }
  export function time(): f64 { return __wata_bar(5); }
  export function index(): i32 { return i32(__wata_bar(6)); }
  export function isLast(): bool { return __wata_bar(7) != 0.0; }
  export function count(): i32 { return i32(__wata_bar(8)); }
  export function isClosed(): bool { return __wata_bar(9) != 0.0; }
}

function nz(x: f64, fallback: f64 = 0.0): f64 { return isNaN(x) ? fallback : x; }
function na(x: f64): bool { return isNaN(x); }

class Sma {
  private period: i32;
  private buf: Float64Array = new Float64Array(1);
  private idx: i32 = 0;
  private count: i32 = 0;
  private sum: f64 = 0.0;
  private bad: i32 = 0;
  constructor(period: i32) {
    this.period = period < 1 ? 1 : period;
    this.buf = new Float64Array(this.period);
  }
  update(x: f64): f64 {
    if (this.count < this.period) {
      this.count += 1;
    } else {
      const old = this.buf[this.idx];
      if (isNaN(old)) { this.bad -= 1; } else { this.sum -= old; }
    }
    this.buf[this.idx] = x;
    if (isNaN(x)) { this.bad += 1; } else { this.sum += x; }
    this.idx += 1;
    if (this.idx >= this.period) this.idx = 0;
    if (this.count < this.period || this.bad > 0) return NaN;
    return this.sum / f64(this.period);
  }
}

class Ema {
  private period: i32;
  private alpha: f64;
  private seedSum: f64 = 0.0;
  private count: i32 = 0;
  private value: f64 = NaN;
  constructor(period: i32) {
    this.period = period < 1 ? 1 : period;
    this.alpha = 2.0 / (f64(this.period) + 1.0);
  }
  update(x: f64): f64 {
    if (isNaN(x)) return NaN;
    if (this.count < this.period) {
      this.seedSum += x;
      this.count += 1;
      if (this.count < this.period) return NaN;
      this.value = this.seedSum / f64(this.period);
      return this.value;
    }
    this.value = x * this.alpha + this.value * (1.0 - this.alpha);
    return this.value;
  }
}

class Rma {
  private period: i32;
  private seedSum: f64 = 0.0;
  private count: i32 = 0;
  private value: f64 = NaN;
  constructor(period: i32) {
    this.period = period < 1 ? 1 : period;
  }
  update(x: f64): f64 {
    if (isNaN(x)) return NaN;
    if (this.count < this.period) {
      this.seedSum += x;
      this.count += 1;
      if (this.count < this.period) return NaN;
      this.value = this.seedSum / f64(this.period);
      return this.value;
    }
    this.value = (this.value * f64(this.period - 1) + x) / f64(this.period);
    return this.value;
  }
}

class Wma {
  private period: i32;
  private buf: Float64Array = new Float64Array(1);
  private idx: i32 = 0;
  private count: i32 = 0;
  private bad: i32 = 0;
  constructor(period: i32) {
    this.period = period < 1 ? 1 : period;
    this.buf = new Float64Array(this.period);
  }
  update(x: f64): f64 {
    if (this.count >= this.period) {
      const old = this.buf[this.idx];
      if (isNaN(old)) { this.bad -= 1; }
    } else {
      this.count += 1;
    }
    this.buf[this.idx] = x;
    if (isNaN(x)) { this.bad += 1; }
    this.idx += 1;
    if (this.idx >= this.period) this.idx = 0;
    if (this.count < this.period || this.bad > 0) return NaN;
    let total: f64 = 0.0;
    let weight: f64 = 1.0;
    for (let k: i32 = 0; k < this.period; k += 1) {
      const pos = (this.idx + k) % this.period;
      total += this.buf[pos] * weight;
      weight += 1.0;
    }
    const norm = f64(this.period) * f64(this.period + 1) / 2.0;
    return total / norm;
  }
}

class Hma {
  private half: Wma = new Wma(1);
  private whole: Wma = new Wma(1);
  private smooth: Wma = new Wma(1);
  constructor(period: i32) {
    const p = period < 1 ? 1 : period;
    this.half = new Wma(i32(Math.round(f64(p) / 2.0)));
    this.whole = new Wma(p);
    this.smooth = new Wma(i32(Math.round(Math.sqrt(f64(p)))));
  }
  update(x: f64): f64 {
    const a = this.half.update(x);
    const b = this.whole.update(x);
    return this.smooth.update(2.0 * a - b);
  }
}

class Vwma {
  private period: i32;
  private prices: Float64Array = new Float64Array(1);
  private volumes: Float64Array = new Float64Array(1);
  private idx: i32 = 0;
  private count: i32 = 0;
  private sumPV: f64 = 0.0;
  private sumV: f64 = 0.0;
  private bad: i32 = 0;
  constructor(period: i32) {
    this.period = period < 1 ? 1 : period;
    this.prices = new Float64Array(this.period);
    this.volumes = new Float64Array(this.period);
  }
  update(price: f64, volume: f64): f64 {
    if (this.count >= this.period) {
      const oldP = this.prices[this.idx];
      const oldV = this.volumes[this.idx];
      if (isNaN(oldP) || isNaN(oldV)) { this.bad -= 1; } else {
        this.sumPV -= oldP * oldV;
        this.sumV -= oldV;
      }
    } else {
      this.count += 1;
    }
    this.prices[this.idx] = price;
    this.volumes[this.idx] = volume;
    if (isNaN(price) || isNaN(volume)) { this.bad += 1; } else {
      this.sumPV += price * volume;
      this.sumV += volume;
    }
    this.idx += 1;
    if (this.idx >= this.period) this.idx = 0;
    if (this.count < this.period || this.bad > 0) return NaN;
    if (this.sumV == 0.0) return NaN;
    return this.sumPV / this.sumV;
  }
}

class Sum {
  private period: i32;
  private buf: Float64Array = new Float64Array(1);
  private idx: i32 = 0;
  private count: i32 = 0;
  private sum: f64 = 0.0;
  constructor(period: i32) {
    this.period = period < 1 ? 1 : period;
    this.buf = new Float64Array(this.period);
  }
  update(x: f64): f64 {
    if (this.count >= this.period) {
      const old = this.buf[this.idx];
      if (!isNaN(old)) this.sum -= old;
    } else {
      this.count += 1;
    }
    this.buf[this.idx] = x;
    if (!isNaN(x)) this.sum += x;
    this.idx += 1;
    if (this.idx >= this.period) this.idx = 0;
    if (this.count < this.period) return NaN;
    return this.sum;
  }
}

class Variance {
  private period: i32;
  private buf: Float64Array = new Float64Array(1);
  private idx: i32 = 0;
  private count: i32 = 0;
  private bad: i32 = 0;
  constructor(period: i32) {
    this.period = period < 1 ? 1 : period;
    this.buf = new Float64Array(this.period);
  }
  update(x: f64): f64 {
    if (this.count >= this.period) {
      const old = this.buf[this.idx];
      if (isNaN(old)) { this.bad -= 1; }
    } else {
      this.count += 1;
    }
    this.buf[this.idx] = x;
    if (isNaN(x)) { this.bad += 1; }
    this.idx += 1;
    if (this.idx >= this.period) this.idx = 0;
    if (this.count < this.period || this.bad > 0) return NaN;
    let total: f64 = 0.0;
    for (let k: i32 = 0; k < this.period; k += 1) total += this.buf[k];
    const mean = total / f64(this.period);
    let variance: f64 = 0.0;
    for (let k: i32 = 0; k < this.period; k += 1) {
      const diff = this.buf[k] - mean;
      variance += diff * diff;
    }
    return variance / f64(this.period);
  }
}

class Stdev {
  private variance: Variance = new Variance(1);
  constructor(period: i32) {
    this.variance = new Variance(period);
  }
  update(x: f64): f64 {
    const value = this.variance.update(x);
    return isNaN(value) ? NaN : Math.sqrt(value);
  }
}

class Zscore {
  private period: i32;
  private buf: Float64Array = new Float64Array(1);
  private idx: i32 = 0;
  private count: i32 = 0;
  private sum: f64 = 0.0;
  private sumSq: f64 = 0.0;
  constructor(period: i32) {
    this.period = period < 1 ? 1 : period;
    this.buf = new Float64Array(this.period);
  }
  update(x: f64): f64 {
    if (this.count >= this.period) {
      const old = this.buf[this.idx];
      if (!isNaN(old)) { this.sum -= old; this.sumSq -= old * old; }
    } else {
      this.count += 1;
    }
    this.buf[this.idx] = x;
    if (!isNaN(x)) { this.sum += x; this.sumSq += x * x; }
    this.idx += 1;
    if (this.idx >= this.period) this.idx = 0;
    if (this.count < this.period || isNaN(x)) return NaN;
    const mean = this.sum / f64(this.period);
    let variance = this.sumSq / f64(this.period) - mean * mean;
    if (variance < 0.0) variance = 0.0;
    const sd = Math.sqrt(variance);
    if (sd == 0.0) return 0.0;
    return (x - mean) / sd;
  }
}

class _PrevN {
  private size: i32;
  private buf: Float64Array = new Float64Array(1);
  private count: i32 = 0;
  private idx: i32 = 0;
  constructor(n: i32) {
    const steps = n < 1 ? 1 : n;
    this.size = steps + 1;
    this.buf = new Float64Array(this.size);
  }
  update(x: f64): f64 {
    if (this.count < this.size) {
      this.buf[this.count] = x;
      this.count += 1;
      if (this.count < this.size) return NaN;
      this.idx = 0;
      return this.buf[0];
    }
    const target = (this.idx + 1) % this.size;
    const old = this.buf[target];
    this.buf[this.idx] = x;
    this.idx = target;
    return old;
  }
}

class Change {
  private history: _PrevN = new _PrevN(1);
  constructor(n: i32 = 1) {
    this.history = new _PrevN(n);
  }
  update(x: f64): f64 {
    const old = this.history.update(x);
    if (isNaN(old) || isNaN(x)) return NaN;
    return x - old;
  }
}

class Mom {
  private change: Change = new Change(1);
  constructor(n: i32 = 1) {
    this.change = new Change(n);
  }
  update(x: f64): f64 {
    return this.change.update(x);
  }
}

class Roc {
  private history: _PrevN = new _PrevN(1);
  constructor(period: i32 = 1) {
    this.history = new _PrevN(period);
  }
  update(x: f64): f64 {
    const old = this.history.update(x);
    if (isNaN(old) || isNaN(x) || old == 0.0) return NaN;
    return (x - old) / old * 100.0;
  }
}

class Cum {
  private total: f64 = 0.0;
  private poisoned: bool = false;
  update(x: f64): f64 {
    if (this.poisoned || isNaN(x)) {
      this.poisoned = true;
      return NaN;
    }
    this.total += x;
    return this.total;
  }
}

class Fixnan {
  private last: f64 = NaN;
  update(x: f64): f64 {
    if (!isNaN(x)) this.last = x;
    return this.last;
  }
}

class Rsi {
  private period: i32;
  private prev: f64 = NaN;
  private started: bool = false;
  private samples: i32 = 0;
  private seedGain: f64 = 0.0;
  private seedLoss: f64 = 0.0;
  private avgGain: f64 = 0.0;
  private avgLoss: f64 = 0.0;
  private ready: bool = false;
  constructor(period: i32) {
    this.period = period < 1 ? 1 : period;
  }
  update(x: f64): f64 {
    if (isNaN(x)) return NaN;
    if (!this.started) {
      this.started = true;
      this.prev = x;
      return NaN;
    }
    let gain = x - this.prev;
    let loss = 0.0;
    if (gain < 0.0) { loss = -gain; gain = 0.0; }
    this.prev = x;
    if (!this.ready) {
      this.seedGain += gain;
      this.seedLoss += loss;
      this.samples += 1;
      if (this.samples < this.period) return NaN;
      this.avgGain = this.seedGain / f64(this.period);
      this.avgLoss = this.seedLoss / f64(this.period);
      this.ready = true;
    } else {
      const p = f64(this.period);
      this.avgGain = (this.avgGain * (p - 1.0) + gain) / p;
      this.avgLoss = (this.avgLoss * (p - 1.0) + loss) / p;
    }
    if (this.avgLoss == 0.0) return 100.0;
    const rs = this.avgGain / this.avgLoss;
    return 100.0 - 100.0 / (1.0 + rs);
  }
}

class Highest {
  private period: i32;
  private buf: Float64Array = new Float64Array(1);
  private idx: i32 = 0;
  private count: i32 = 0;
  private bad: i32 = 0;
  bars: i32 = 0;
  constructor(period: i32 = 12) {
    this.period = period < 1 ? 1 : period;
    this.buf = new Float64Array(this.period);
  }
  update(x: f64): f64 {
    if (this.count >= this.period) {
      const old = this.buf[this.idx];
      if (isNaN(old)) { this.bad -= 1; }
    } else {
      this.count += 1;
    }
    this.buf[this.idx] = x;
    if (isNaN(x)) { this.bad += 1; }
    const newest = this.idx;
    this.idx += 1;
    if (this.idx >= this.period) this.idx = 0;
    if (this.count < this.period || this.bad > 0) { this.bars = 0; return NaN; }
    let best: f64 = -Infinity;
    let offset: i32 = 0;
    for (let k: i32 = 0; k < this.period; k += 1) {
      const pos = (newest - k + this.period) % this.period;
      const value = this.buf[pos];
      if (value > best) { best = value; offset = -k; }
    }
    this.bars = offset;
    return best;
  }
}

class Lowest {
  private period: i32;
  private buf: Float64Array = new Float64Array(1);
  private idx: i32 = 0;
  private count: i32 = 0;
  private bad: i32 = 0;
  bars: i32 = 0;
  constructor(period: i32 = 12) {
    this.period = period < 1 ? 1 : period;
    this.buf = new Float64Array(this.period);
  }
  update(x: f64): f64 {
    if (this.count >= this.period) {
      const old = this.buf[this.idx];
      if (isNaN(old)) { this.bad -= 1; }
    } else {
      this.count += 1;
    }
    this.buf[this.idx] = x;
    if (isNaN(x)) { this.bad += 1; }
    const newest = this.idx;
    this.idx += 1;
    if (this.idx >= this.period) this.idx = 0;
    if (this.count < this.period || this.bad > 0) { this.bars = 0; return NaN; }
    let best: f64 = Infinity;
    let offset: i32 = 0;
    for (let k: i32 = 0; k < this.period; k += 1) {
      const pos = (newest - k + this.period) % this.period;
      const value = this.buf[pos];
      if (value < best) { best = value; offset = -k; }
    }
    this.bars = offset;
    return best;
  }
}

class Tr {
  private prevClose: f64 = NaN;
  update(high: f64, low: f64, close: f64): f64 {
    if (isNaN(high) || isNaN(low) || isNaN(close)) return NaN;
    if (isNaN(this.prevClose)) {
      this.prevClose = close;
      return high - low;
    }
    const hl = high - low;
    const hc = Math.abs(high - this.prevClose);
    const lc = Math.abs(low - this.prevClose);
    this.prevClose = close;
    let out = hl;
    if (hc > out) out = hc;
    if (lc > out) out = lc;
    return out;
  }
}

class Atr {
  private tr: Tr = new Tr();
  private rma: Rma = new Rma(14);
  constructor(period: i32 = 14) {
    this.rma = new Rma(period);
  }
  update(high: f64, low: f64, close: f64): f64 {
    const range = this.tr.update(high, low, close);
    if (isNaN(range)) return NaN;
    return this.rma.update(range);
  }
}

class Cross {
  private prevA: f64 = NaN;
  private prevB: f64 = NaN;
  private hasPrev: bool = false;
  update(a: f64, b: f64): i32 {
    if (isNaN(a) || isNaN(b)) {
      this.hasPrev = true;
      this.prevA = a;
      this.prevB = b;
      return 0;
    }
    if (!this.hasPrev) {
      this.hasPrev = true;
      this.prevA = a;
      this.prevB = b;
      return 0;
    }
    let out: i32 = 0;
    if (this.prevA < this.prevB && a >= b) out = 1;
    else if (this.prevA > this.prevB && a <= b) out = -1;
    this.prevA = a;
    this.prevB = b;
    return out;
  }
}

class Bb {
  private sma: Sma = new Sma(20);
  private stdev: Stdev = new Stdev(20);
  private mult: f64 = 2.0;
  basis: f64 = NaN;
  upper: f64 = NaN;
  lower: f64 = NaN;
  constructor(period: i32, mult: f64) {
    this.sma = new Sma(period);
    this.stdev = new Stdev(period);
    this.mult = mult;
  }
  update(x: f64): f64 {
    const basis = this.sma.update(x);
    const sd = this.stdev.update(x);
    this.basis = basis;
    if (isNaN(basis) || isNaN(sd)) {
      this.upper = NaN;
      this.lower = NaN;
      return basis;
    }
    this.upper = basis + this.mult * sd;
    this.lower = basis - this.mult * sd;
    return basis;
  }
}

class Donchian {
  private period: i32;
  private highs: Float64Array = new Float64Array(1);
  private lows: Float64Array = new Float64Array(1);
  private idx: i32 = 0;
  private count: i32 = 0;
  basis: f64 = NaN;
  upper: f64 = NaN;
  lower: f64 = NaN;
  constructor(period: i32 = 12) {
    this.period = period < 1 ? 1 : period;
    this.highs = new Float64Array(this.period);
    this.lows = new Float64Array(this.period);
  }
  update(high: f64, low: f64): f64 {
    this.highs[this.idx] = high;
    this.lows[this.idx] = low;
    this.idx += 1;
    if (this.idx >= this.period) this.idx = 0;
    if (this.count < this.period) this.count += 1;
    if (isNaN(high) || isNaN(low)) {
      this.basis = NaN;
      this.upper = NaN;
      this.lower = NaN;
      return NaN;
    }
    let hiMax: f64 = -Infinity;
    let loMin: f64 = Infinity;
    for (let k: i32 = 0; k < this.count; k += 1) {
      const pos = (this.idx - 1 - k + this.period * 2) % this.period;
      const h = this.highs[pos];
      const l = this.lows[pos];
      if (!isNaN(h) && h > hiMax) hiMax = h;
      if (!isNaN(l) && l < loMin) loMin = l;
    }
    if (hiMax == -Infinity || loMin == Infinity) {
      this.basis = NaN;
      this.upper = NaN;
      this.lower = NaN;
      return NaN;
    }
    this.upper = hiMax;
    this.lower = loMin;
    this.basis = (hiMax + loMin) / 2.0;
    return this.basis;
  }
}

class Keltner {
  private ema: Ema = new Ema(20);
  private atr: Atr = new Atr(10);
  private mult: f64 = 1.5;
  basis: f64 = NaN;
  upper: f64 = NaN;
  lower: f64 = NaN;
  constructor(period: i32, mult: f64, atrPeriod: i32) {
    this.ema = new Ema(period);
    this.atr = new Atr(atrPeriod);
    this.mult = mult;
  }
  update(x: f64, high: f64, low: f64, close: f64): f64 {
    const basis = this.ema.update(x);
    const atrValue = this.atr.update(high, low, close);
    this.basis = basis;
    if (isNaN(basis) || isNaN(atrValue)) {
      this.upper = NaN;
      this.lower = NaN;
      return basis;
    }
    this.upper = basis + this.mult * atrValue;
    this.lower = basis - this.mult * atrValue;
    return basis;
  }
}

class Macd {
  private fastEma: Ema = new Ema(12);
  private slowEma: Ema = new Ema(26);
  private signalEma: Ema = new Ema(9);
  macd: f64 = NaN;
  signal: f64 = NaN;
  hist: f64 = NaN;
  constructor(fast: i32 = 12, slow: i32 = 26, signalPeriod: i32 = 9) {
    this.fastEma = new Ema(fast);
    this.slowEma = new Ema(slow);
    this.signalEma = new Ema(signalPeriod);
  }
  update(x: f64): f64 {
    const fast = this.fastEma.update(x);
    const slow = this.slowEma.update(x);
    if (isNaN(fast) || isNaN(slow)) {
      this.macd = NaN;
      this.signal = NaN;
      this.hist = NaN;
      return NaN;
    }
    this.macd = fast - slow;
    this.signal = this.signalEma.update(this.macd);
    this.hist = isNaN(this.signal) ? NaN : this.macd - this.signal;
    return this.macd;
  }
}
`;
