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

/* ---------- Precio ---------- */

function hl2(): f64 { const h = bar.high(); const l = bar.low(); return (h + l) / 2.0; }
function hlc3(): f64 { const h = bar.high(); const l = bar.low(); return (h + l + bar.close()) / 3.0; }
function ohlc4(): f64 {
  return (bar.open() + bar.high() + bar.low() + bar.close()) / 4.0;
}
function hlcc4(): f64 {
  const c = bar.close();
  return (bar.high() + bar.low() + c + c) / 4.0;
}

/* ---------- Medias ---------- */

class Alma {
  private period: i32;
  private buf: Float64Array = new Float64Array(1);
  private weights: Float64Array = new Float64Array(1);
  private weightSum: f64 = 0.0;
  private idx: i32 = 0;
  private count: i32 = 0;
  private bad: i32 = 0;
  constructor(length: i32, offset: f64 = 0.85, sigma: f64 = 6.0) {
    const p = length < 1 ? 1 : length;
    this.period = p;
    this.buf = new Float64Array(p);
    this.weights = new Float64Array(p);
    const half = offset * f64(p - 1);
    const width = f64(p) / sigma;
    let total: f64 = 0.0;
    for (let i: i32 = 0; i < p; i += 1) {
      const d = f64(i) - half;
      const w = Math.exp(-(d * d) / (2.0 * width * width));
      this.weights[i] = w;
      total += w;
    }
    this.weightSum = total;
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
    if (this.count < this.period || this.bad > 0) {
      this.idx += 1;
      if (this.idx >= this.period) this.idx = 0;
      return NaN;
    }
    let total: f64 = 0.0;
    for (let k: i32 = 0; k < this.period; k += 1) {
      total += this.buf[(this.idx + k) % this.period] * this.weights[k];
    }
    this.idx += 1;
    if (this.idx >= this.period) this.idx = 0;
    if (this.weightSum == 0.0) return NaN;
    return total / this.weightSum;
  }
}

class Swma {
  private a: f64 = NaN;
  private b: f64 = NaN;
  private c: f64 = NaN;
  private bars: i32 = 0;
  update(x: f64): f64 {
    const out =
      isNaN(x) || isNaN(this.a) || isNaN(this.b) || isNaN(this.c)
        ? NaN
        : (this.a + 2.0 * this.b + 2.0 * this.c + x) / 6.0;
    this.a = this.b;
    this.b = this.c;
    this.c = x;
    this.bars += 1;
    if (this.bars < 4) return NaN;
    return out;
  }
}

class Linreg {
  private period: i32;
  private offset: i32;
  private buf: Float64Array = new Float64Array(1);
  private idx: i32 = 0;
  private count: i32 = 0;
  private bad: i32 = 0;
  constructor(period: i32, offset: i32 = 0) {
    this.period = period < 1 ? 1 : period;
    this.offset = offset < 0 ? 0 : offset;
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
    if (this.count < this.period || this.bad > 0) {
      this.idx += 1;
      if (this.idx >= this.period) this.idx = 0;
      return NaN;
    }
    const p = f64(this.period);
    let sx: f64 = 0.0;
    let sy: f64 = 0.0;
    let sxy: f64 = 0.0;
    let sxx: f64 = 0.0;
    for (let k: i32 = 0; k < this.period; k += 1) {
      const y = this.buf[(this.idx + k) % this.period];
      const xk = f64(k);
      sx += xk;
      sy += y;
      sxy += xk * y;
      sxx += xk * xk;
    }
    const denom = p * sxx - sx * sx;
    const pos = f64(this.period - 1 - this.offset);
    this.idx += 1;
    if (this.idx >= this.period) this.idx = 0;
    if (denom == 0.0) return sy / p;
    const slope = (p * sxy - sx * sy) / denom;
    const intercept = (sy - slope * sx) / p;
    return intercept + slope * pos;
  }
}

/* ---------- Estadística ---------- */

class Median {
  private period: i32;
  private buf: Float64Array = new Float64Array(1);
  private scratch: Float64Array = new Float64Array(1);
  private idx: i32 = 0;
  private count: i32 = 0;
  private bad: i32 = 0;
  constructor(period: i32) {
    this.period = period < 1 ? 1 : period;
    this.buf = new Float64Array(this.period);
    this.scratch = new Float64Array(this.period);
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
    if (this.count < this.period || this.bad > 0) {
      this.idx += 1;
      if (this.idx >= this.period) this.idx = 0;
      return NaN;
    }
    for (let k: i32 = 0; k < this.period; k += 1) {
      const value = this.buf[(this.idx + k) % this.period];
      let j = k;
      while (j > 0 && this.scratch[j - 1] > value) {
        this.scratch[j] = this.scratch[j - 1];
        j -= 1;
      }
      this.scratch[j] = value;
    }
    const mid = this.period / 2;
    const even = this.period % 2 == 0;
    this.idx += 1;
    if (this.idx >= this.period) this.idx = 0;
    if (even) return (this.scratch[mid - 1] + this.scratch[mid]) / 2.0;
    return this.scratch[mid];
  }
}

class Percentile {
  private period: i32;
  private pct: f64;
  private buf: Float64Array = new Float64Array(1);
  private scratch: Float64Array = new Float64Array(1);
  private idx: i32 = 0;
  private count: i32 = 0;
  private bad: i32 = 0;
  constructor(period: i32, pct: f64 = 50.0) {
    this.period = period < 1 ? 1 : period;
    this.pct = pct < 0.0 ? 0.0 : pct > 100.0 ? 100.0 : pct;
    this.buf = new Float64Array(this.period);
    this.scratch = new Float64Array(this.period);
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
    if (this.count < this.period || this.bad > 0) {
      this.idx += 1;
      if (this.idx >= this.period) this.idx = 0;
      return NaN;
    }
    for (let k: i32 = 0; k < this.period; k += 1) {
      const value = this.buf[(this.idx + k) % this.period];
      let j = k;
      while (j > 0 && this.scratch[j - 1] > value) {
        this.scratch[j] = this.scratch[j - 1];
        j -= 1;
      }
      this.scratch[j] = value;
    }
    const rank = i32(Math.ceil(this.pct * f64(this.period) / 100.0));
    let pick = rank - 1;
    if (pick < 0) pick = 0;
    if (pick >= this.period) pick = this.period - 1;
    const out = this.scratch[pick];
    this.idx += 1;
    if (this.idx >= this.period) this.idx = 0;
    return out;
  }
}

class Correlation {
  private period: i32;
  private bufA: Float64Array = new Float64Array(1);
  private bufB: Float64Array = new Float64Array(1);
  private idx: i32 = 0;
  private count: i32 = 0;
  private bad: i32 = 0;
  constructor(period: i32) {
    this.period = period < 1 ? 1 : period;
    this.bufA = new Float64Array(this.period);
    this.bufB = new Float64Array(this.period);
  }
  update(a: f64, b: f64): f64 {
    if (this.count >= this.period) {
      if (isNaN(this.bufA[this.idx]) || isNaN(this.bufB[this.idx])) { this.bad -= 1; }
    } else {
      this.count += 1;
    }
    this.bufA[this.idx] = a;
    this.bufB[this.idx] = b;
    if (isNaN(a) || isNaN(b)) { this.bad += 1; }
    if (this.count < this.period || this.bad > 0) {
      this.idx += 1;
      if (this.idx >= this.period) this.idx = 0;
      return NaN;
    }
    const p = f64(this.period);
    let sx: f64 = 0.0;
    let sy: f64 = 0.0;
    let sxy: f64 = 0.0;
    let sxx: f64 = 0.0;
    let syy: f64 = 0.0;
    for (let k: i32 = 0; k < this.period; k += 1) {
      const pos = (this.idx + k) % this.period;
      const x = this.bufA[pos];
      const y = this.bufB[pos];
      sx += x;
      sy += y;
      sxy += x * y;
      sxx += x * x;
      syy += y * y;
    }
    this.idx += 1;
    if (this.idx >= this.period) this.idx = 0;
    const num = p * sxy - sx * sy;
    const vx = p * sxx - sx * sx;
    const vy = p * syy - sy * sy;
    if (vx <= 0.0 || vy <= 0.0) return NaN;
    return num / Math.sqrt(vx * vy);
  }
}

/* ---------- Osciladores ---------- */

class Cmo {
  private period: i32;
  private ups: Float64Array = new Float64Array(1);
  private downs: Float64Array = new Float64Array(1);
  private idx: i32 = 0;
  private count: i32 = 0;
  private upSum: f64 = 0.0;
  private downSum: f64 = 0.0;
  private prev: f64 = NaN;
  constructor(length: i32) {
    this.period = length < 1 ? 1 : length;
    this.ups = new Float64Array(this.period);
    this.downs = new Float64Array(this.period);
  }
  update(x: f64): f64 {
    if (isNaN(x)) return NaN;
    if (isNaN(this.prev)) { this.prev = x; return NaN; }
    const diff = x - this.prev;
    this.prev = x;
    const up = diff > 0.0 ? diff : 0.0;
    const down = diff < 0.0 ? -diff : 0.0;
    if (this.count >= this.period) {
      this.upSum -= this.ups[this.idx];
      this.downSum -= this.downs[this.idx];
    } else {
      this.count += 1;
    }
    this.ups[this.idx] = up;
    this.downs[this.idx] = down;
    this.upSum += up;
    this.downSum += down;
    this.idx += 1;
    if (this.idx >= this.period) this.idx = 0;
    if (this.count < this.period) return NaN;
    const total = this.upSum + this.downSum;
    if (total == 0.0) return 0.0;
    return 100.0 * (this.upSum - this.downSum) / total;
  }
}

class Tsi {
  private change: Change = new Change(1);
  private long1: Ema = new Ema(25);
  private short1: Ema = new Ema(13);
  private long2: Ema = new Ema(25);
  private short2: Ema = new Ema(13);
  constructor(short: i32 = 13, long: i32 = 25) {
    this.change = new Change(1);
    this.long1 = new Ema(long);
    this.short1 = new Ema(short);
    this.long2 = new Ema(long);
    this.short2 = new Ema(short);
  }
  update(x: f64): f64 {
    const mom = this.change.update(x);
    if (isNaN(mom)) return NaN;
    const l1 = this.long1.update(mom);
    const s1 = this.short1.update(l1);
    const l2 = this.long2.update(Math.abs(mom));
    const s2 = this.short2.update(l2);
    if (isNaN(s1) || isNaN(s2) || s2 == 0.0) return NaN;
    return 100.0 * s1 / s2;
  }
}

class Cci {
  private period: i32;
  private constant: f64;
  private buf: Float64Array = new Float64Array(1);
  private idx: i32 = 0;
  private count: i32 = 0;
  private bad: i32 = 0;
  constructor(period: i32 = 20, constant: f64 = 0.015) {
    this.period = period < 1 ? 1 : period;
    this.constant = constant <= 0.0 ? 0.015 : constant;
    this.buf = new Float64Array(this.period);
  }
  update(high: f64, low: f64, close: f64): f64 {
    const tp = isNaN(high) || isNaN(low) || isNaN(close) ? NaN : (high + low + close) / 3.0;
    if (this.count >= this.period) {
      if (isNaN(this.buf[this.idx])) { this.bad -= 1; }
    } else {
      this.count += 1;
    }
    this.buf[this.idx] = tp;
    if (isNaN(tp)) { this.bad += 1; }
    if (this.count < this.period || this.bad > 0) {
      this.idx += 1;
      if (this.idx >= this.period) this.idx = 0;
      return NaN;
    }
    const p = f64(this.period);
    let sum = 0.0;
    for (let k: i32 = 0; k < this.period; k += 1) {
      sum += this.buf[(this.idx + k) % this.period];
    }
    const sma = sum / p;
    let dev = 0.0;
    for (let k: i32 = 0; k < this.period; k += 1) {
      dev += Math.abs(this.buf[(this.idx + k) % this.period] - sma);
    }
    dev /= p;
    this.idx += 1;
    if (this.idx >= this.period) this.idx = 0;
    if (dev == 0.0) return 0.0;
    return (tp - sma) / (this.constant * dev);
  }
}

class Mfi {
  private period: i32;
  private pos: Float64Array = new Float64Array(1);
  private neg: Float64Array = new Float64Array(1);
  private idx: i32 = 0;
  private count: i32 = 0;
  private posSum: f64 = 0.0;
  private negSum: f64 = 0.0;
  private prevTp: f64 = NaN;
  constructor(period: i32 = 14) {
    this.period = period < 1 ? 1 : period;
    this.pos = new Float64Array(this.period);
    this.neg = new Float64Array(this.period);
  }
  update(high: f64, low: f64, close: f64, volume: f64): f64 {
    if (isNaN(high) || isNaN(low) || isNaN(close) || isNaN(volume)) return NaN;
    const tp = (high + low + close) / 3.0;
    if (isNaN(this.prevTp)) { this.prevTp = tp; return NaN; }
    const flow = tp * volume;
    let posFlow = 0.0;
    let negFlow = 0.0;
    const diff = tp - this.prevTp;
    if (diff > 0.0000000001) posFlow = flow;
    else if (diff < -0.0000000001) negFlow = flow;
    this.prevTp = tp;
    if (this.count >= this.period) {
      this.posSum -= this.pos[this.idx];
      this.negSum -= this.neg[this.idx];
    } else {
      this.count += 1;
    }
    this.pos[this.idx] = posFlow;
    this.neg[this.idx] = negFlow;
    this.posSum += posFlow;
    this.negSum += negFlow;
    this.idx += 1;
    if (this.idx >= this.period) this.idx = 0;
    if (this.count < this.period) return NaN;
    if (this.negSum == 0.0) return 100.0;
    const ratio = this.posSum / this.negSum;
    return 100.0 - 100.0 / (1.0 + ratio);
  }
}

class Wpr {
  private period: i32;
  private highs: Float64Array = new Float64Array(1);
  private lows: Float64Array = new Float64Array(1);
  private idx: i32 = 0;
  private count: i32 = 0;
  private bad: i32 = 0;
  constructor(length: i32 = 14) {
    this.period = length < 1 ? 1 : length;
    this.highs = new Float64Array(this.period);
    this.lows = new Float64Array(this.period);
  }
  update(high: f64, low: f64, close: f64): f64 {
    if (this.count >= this.period) {
      if (isNaN(this.highs[this.idx]) || isNaN(this.lows[this.idx])) { this.bad -= 1; }
    } else {
      this.count += 1;
    }
    this.highs[this.idx] = high;
    this.lows[this.idx] = low;
    if (isNaN(high) || isNaN(low)) { this.bad += 1; }
    if (this.count < this.period || this.bad > 0 || isNaN(close)) {
      this.idx += 1;
      if (this.idx >= this.period) this.idx = 0;
      return NaN;
    }
    let hh: f64 = -Infinity;
    let ll: f64 = Infinity;
    for (let k: i32 = 0; k < this.period; k += 1) {
      const pos = (this.idx + k) % this.period;
      const h = this.highs[pos];
      const l = this.lows[pos];
      if (h > hh) hh = h;
      if (l < ll) ll = l;
    }
    this.idx += 1;
    if (this.idx >= this.period) this.idx = 0;
    if (hh == ll) return 0.0;
    return -100.0 * (hh - close) / (hh - ll);
  }
}

class Stoch {
  k: f64 = NaN;
  d: f64 = NaN;
  private periodK: i32;
  private highs: Float64Array = new Float64Array(1);
  private lows: Float64Array = new Float64Array(1);
  private idx: i32 = 0;
  private count: i32 = 0;
  private bad: i32 = 0;
  private kSmooth: Sma = new Sma(1);
  private dSmooth: Sma = new Sma(1);
  constructor(periodK: i32 = 14, smoothK: i32 = 3, periodD: i32 = 3) {
    this.periodK = periodK < 1 ? 1 : periodK;
    this.highs = new Float64Array(this.periodK);
    this.lows = new Float64Array(this.periodK);
    this.kSmooth = new Sma(smoothK < 1 ? 1 : smoothK);
    this.dSmooth = new Sma(periodD < 1 ? 1 : periodD);
  }
  update(high: f64, low: f64, close: f64): f64 {
    if (this.count >= this.periodK) {
      if (isNaN(this.highs[this.idx]) || isNaN(this.lows[this.idx])) { this.bad -= 1; }
    } else {
      this.count += 1;
    }
    this.highs[this.idx] = high;
    this.lows[this.idx] = low;
    if (isNaN(high) || isNaN(low)) { this.bad += 1; }
    let raw = NaN;
    if (this.count >= this.periodK && this.bad == 0 && !isNaN(close)) {
      let hh: f64 = -Infinity;
      let ll: f64 = Infinity;
      for (let k: i32 = 0; k < this.periodK; k += 1) {
        const pos = (this.idx + k) % this.periodK;
        const h = this.highs[pos];
        const l = this.lows[pos];
        if (h > hh) hh = h;
        if (l < ll) ll = l;
      }
      raw = hh == ll ? 0.0 : 100.0 * (close - ll) / (hh - ll);
    }
    this.idx += 1;
    if (this.idx >= this.periodK) this.idx = 0;
    const k = this.kSmooth.update(raw);
    this.k = k;
    const d = this.dSmooth.update(k);
    this.d = d;
    return k;
  }
}

class Stochastic {
  k: f64 = 0.0;
  d: f64 = 0.0;
  private periodK: i32;
  private highs: Float64Array = new Float64Array(1);
  private lows: Float64Array = new Float64Array(1);
  private idx: i32 = 0;
  private count: i32 = 0;
  private bad: i32 = 0;
  private kSmooth: Sma = new Sma(1);
  private dSmooth: Sma = new Sma(1);
  constructor(kPeriod: i32 = 14, kSmoothing: i32 = 3, dPeriod: i32 = 3) {
    this.periodK = kPeriod < 1 ? 1 : kPeriod;
    this.highs = new Float64Array(this.periodK);
    this.lows = new Float64Array(this.periodK);
    this.kSmooth = new Sma(kSmoothing < 1 ? 1 : kSmoothing);
    this.dSmooth = new Sma(dPeriod < 1 ? 1 : dPeriod);
  }
  update(high: f64, low: f64, close: f64): f64 {
    if (this.count >= this.periodK) {
      if (isNaN(this.highs[this.idx]) || isNaN(this.lows[this.idx])) { this.bad -= 1; }
    } else {
      this.count += 1;
    }
    this.highs[this.idx] = high;
    this.lows[this.idx] = low;
    if (isNaN(high) || isNaN(low)) { this.bad += 1; }
    this.idx += 1;
    if (this.idx >= this.periodK) this.idx = 0;
    if (this.count < this.periodK) {
      this.k = 0.0;
      this.d = 0.0;
      return 0.0;
    }
    if (this.bad > 0 || isNaN(close)) {
      this.k = 50.0;
      this.d = 50.0;
      return 50.0;
    }
    let hh: f64 = -Infinity;
    let ll: f64 = Infinity;
    for (let k: i32 = 0; k < this.periodK; k += 1) {
      const pos = (this.idx + k) % this.periodK;
      const h = this.highs[pos];
      const l = this.lows[pos];
      if (h > hh) hh = h;
      if (l < ll) ll = l;
    }
    const raw = hh == ll ? 50.0 : 100.0 * (close - ll) / (hh - ll);
    let kValue = this.kSmooth.update(raw);
    if (isNaN(kValue)) kValue = 50.0;
    let dValue = this.dSmooth.update(kValue);
    if (isNaN(dValue)) dValue = 50.0;
    this.k = kValue;
    this.d = dValue;
    return kValue;
  }
}

class Obv {
  private prev: f64 = NaN;
  private total: f64 = 0.0;
  update(close: f64, volume: f64): f64 {
    if (isNaN(close) || isNaN(volume)) return NaN;
    if (isNaN(this.prev)) {
      this.prev = close;
      return 0.0;
    }
    if (close > this.prev) this.total += volume;
    else if (close < this.prev) this.total -= volume;
    this.prev = close;
    return this.total;
  }
}

function __wataVwapAnchor(anchor: string): i32 {
  if (anchor.length == 0) return 0;
  const c0 = anchor.charCodeAt(0);
  if (c0 >= 48 && c0 <= 57) return 6;
  if (c0 == 100 || c0 == 68) return 1;
  if (c0 == 119 || c0 == 87) return 2;
  if (c0 == 109 || c0 == 77) return 3;
  if (c0 == 113 || c0 == 81) return 4;
  if (c0 == 121 || c0 == 89) return 5;
  return 0;
}

function __wataVwapPrice(kind: string): i32 {
  const len = kind.length;
  if (len == 0) return 3;
  const c0 = kind.charCodeAt(0);
  if (c0 == 99 || c0 == 67) return 4;
  if (c0 == 111 || c0 == 79) return 2;
  if (len == 3) {
    const c2 = kind.charCodeAt(2);
    if (c2 == 50) return 1;
    return 3;
  }
  if (len == 5) return 5;
  return 3;
}

class Vwap {
  private anchorKind: i32 = 0;
  private anchorWidth: f64 = 0.0;
  private priceKind: i32 = 3;
  private bucket: f64 = NaN;
  private sumPV: f64 = 0.0;
  private sumV: f64 = 0.0;
  private poisoned: bool = false;
  constructor(anchor: string = "", price: string = "hlc3") {
    this.anchorKind = __wataVwapAnchor(anchor);
    if (this.anchorKind == 6) {
      let value = 0.0;
      for (let i: i32 = 0; i < anchor.length; i += 1) {
        const digit = anchor.charCodeAt(i) - 48;
        if (digit >= 0 && digit <= 9) value = value * 10.0 + f64(digit);
      }
      this.anchorWidth = value;
      if (value <= 0.0) this.anchorKind = 0;
    }
    this.priceKind = __wataVwapPrice(price);
  }
  private bucketFor(ms: f64): f64 {
    if (this.anchorKind == 0) return 0.0;
    if (this.anchorKind == 6) return Math.floor(ms / this.anchorWidth);
    const days = Math.floor(ms / 1000.0 / 86400.0);
    if (this.anchorKind == 1) return days;
    if (this.anchorKind == 2) return Math.floor((days + 3.0) / 7.0);
    const z = days + 719468.0;
    const era = Math.floor(z / 146097.0);
    const doe = z - era * 146097.0;
    const yoe = Math.floor(
      (doe - Math.floor(doe / 1460.0) + Math.floor(doe / 36524.0) - Math.floor(doe / 146096.0)) /
        365.0,
    );
    const y = yoe + era * 400.0;
    const doy = doe - (365.0 * yoe + Math.floor(yoe / 4.0) - Math.floor(yoe /100.0));
    const mp = Math.floor((5.0 * doy + 2.0) / 153.0);
    const m = mp + (mp < 10.0 ? 3.0 : -9.0);
    const year = y + (m <= 2.0 ? 1.0 : 0.0);
    if (this.anchorKind == 3) return year * 12.0 + m;
    if (this.anchorKind == 4) return Math.floor((year * 12.0 + m - 1.0) / 3.0);
    return year;
  }
  update(open: f64, high: f64, low: f64, close: f64, volume: f64, tsMs: f64 = NaN): f64 {
    let ms = tsMs;
    if (isNaN(ms)) {
      const t = bar.time();
      ms = isNaN(t) ? NaN : t < 100000000000.0 ? t * 1000.0 : t;
    }
    if (this.anchorKind != 0 && isNaN(ms)) return NaN;
    const bucket = this.anchorKind == 0 ? 0.0 : this.bucketFor(ms);
    if (isNaN(this.bucket) || bucket != this.bucket) {
      this.bucket = bucket;
      this.sumPV = 0.0;
      this.sumV = 0.0;
      this.poisoned = false;
    }
    let price = close;
    if (this.priceKind == 1) price = (high + low) / 2.0;
    else if (this.priceKind == 2) price = (open + high + low + close) / 4.0;
    else if (this.priceKind == 3) price = (high + low + close) / 3.0;
    else if (this.priceKind == 5) price = (high + low + close + close) / 4.0;
    if (isNaN(price) || isNaN(volume)) {
      this.poisoned = true;
      return NaN;
    }
    if (this.poisoned) return NaN;
    this.sumPV += price * volume;
    this.sumV += volume;
    if (this.sumV == 0.0) return NaN;
    return this.sumPV / this.sumV;
  }
}

/* ---------- Tendencia y volatilidad ---------- */

class Adx {
  adx: f64 = NaN;
  plusDi: f64 = NaN;
  minusDi: f64 = NaN;
  private period: i32;
  private prevHigh: f64 = NaN;
  private prevLow: f64 = NaN;
  private prevClose: f64 = NaN;
  private seeded: bool = false;
  private dead: bool = false;
  private seedBars: i32 = 0;
  private trSum: f64 = 0.0;
  private plusSum: f64 = 0.0;
  private minusSum: f64 = 0.0;
  private dxSum: f64 = 0.0;
  private dxCount: i32 = 0;
  private adxValue: f64 = NaN;
  constructor(period: i32 = 14) {
    this.period = period < 1 ? 1 : period;
  }
  update(high: f64, low: f64, close: f64): f64 {
    if (this.dead) return NaN;
    if (isNaN(high) || isNaN(low) || isNaN(close)) {
      if (this.seeded) this.dead = true;
      return NaN;
    }
    if (isNaN(this.prevClose)) {
      this.prevHigh = high;
      this.prevLow = low;
      this.prevClose = close;
      return NaN;
    }
    const upMove = high - this.prevHigh;
    const downMove = this.prevLow - low;
    const plusDm = upMove > downMove && upMove > 0.0 ? upMove : 0.0;
    const minusDm = downMove > upMove && downMove > 0.0 ? downMove : 0.0;
    let tr = high - low;
    const hc = Math.abs(high - this.prevClose);
    const lc = Math.abs(low - this.prevClose);
    if (hc > tr) tr = hc;
    if (lc > tr) tr = lc;
    this.prevHigh = high;
    this.prevLow = low;
    this.prevClose = close;
    const p = f64(this.period);
    if (!this.seeded) {
      this.trSum += tr;
      this.plusSum += plusDm;
      this.minusSum += minusDm;
      this.seedBars += 1;
      if (this.seedBars < this.period) return NaN;
      this.seeded = true;
    } else {
      this.trSum = this.trSum - this.trSum / p + tr;
      this.plusSum = this.plusSum - this.plusSum / p + plusDm;
      this.minusSum = this.minusSum - this.minusSum / p + minusDm;
    }
    const plusDi = this.trSum == 0.0 ? 0.0 : 100.0 * this.plusSum / this.trSum;
    const minusDi = this.trSum == 0.0 ? 0.0 : 100.0 * this.minusSum / this.trSum;
    this.plusDi = plusDi;
    this.minusDi = minusDi;
    const sum = plusDi + minusDi;
    const dx = sum == 0.0 ? 0.0 : 100.0 * Math.abs(plusDi - minusDi) / sum;
    this.dxCount += 1;
    if (this.dxCount <= this.period) {
      this.dxSum += dx;
      if (this.dxCount < this.period) {
        this.adx = NaN;
        return NaN;
      }
      this.adxValue = this.dxSum / p;
    } else {
      this.adxValue = (this.adxValue * (p - 1.0) + dx) / p;
    }
    this.adx = this.adxValue;
    return this.adxValue;
  }
}

class Ichimoku {
  tenkan: f64 = NaN;
  kijun: f64 = NaN;
  senkouA: f64 = NaN;
  senkouB: f64 = NaN;
  chikou: f64 = NaN;
  private conversion: i32;
  private base: i32;
  private lagging: i32;
  private size: i32;
  private highs: Float64Array = new Float64Array(1);
  private lows: Float64Array = new Float64Array(1);
  private idx: i32 = 0;
  private count: i32 = 0;
  constructor(
    conversionPeriod: i32 = 9,
    basePeriod: i32 = 26,
    laggingSpanPeriod: i32 = 52,
    displacement: i32 = 26,
  ) {
    this.conversion = conversionPeriod < 1 ? 1 : conversionPeriod;
    this.base = basePeriod < 1 ? 1 : basePeriod;
    this.lagging = laggingSpanPeriod < 1 ? 1 : laggingSpanPeriod;
    let size = this.lagging;
    if (this.base > size) size = this.base;
    if (this.conversion > size) size = this.conversion;
    this.size = size;
    this.highs = new Float64Array(size);
    this.lows = new Float64Array(size);
  }
  private mid(window: i32): f64 {
    const span = window < this.count ? window : this.count;
    let hh: f64 = -Infinity;
    let ll: f64 = Infinity;
    for (let k: i32 = 0; k < span; k += 1) {
      const pos = (this.idx - 1 - k + this.size * 2) % this.size;
      const h = this.highs[pos];
      const l = this.lows[pos];
      if (isNaN(h) || isNaN(l)) return NaN;
      if (h > hh) hh = h;
      if (l < ll) ll = l;
    }
    if (hh == -Infinity || ll == Infinity) return NaN;
    return (hh + ll) / 2.0;
  }
  update(high: f64, low: f64, close: f64): f64 {
    this.highs[this.idx] = high;
    this.lows[this.idx] = low;
    this.idx += 1;
    if (this.idx >= this.size) this.idx = 0;
    if (this.count < this.size) this.count += 1;
    let tenkan = this.mid(this.conversion);
    let kijun = this.mid(this.base);
    const senkouA = (tenkan + kijun) / 2.0;
    const senkouB = this.mid(this.lagging);
    if (isNaN(tenkan)) tenkan = 0.0;
    if (isNaN(kijun)) kijun = 0.0;
    this.tenkan = tenkan;
    this.kijun = kijun;
    this.senkouA = isNaN(senkouA) ? 0.0 : senkouA;
    this.senkouB = isNaN(senkouB) ? 0.0 : senkouB;
    this.chikou = isNaN(close) ? 0.0 : close;
    return tenkan;
  }
}

class Psar {
  private start: f64;
  private increment: f64;
  private maxValue: f64;
  private bars: i32 = 0;
  private trend: i32 = 0;
  private sarValue: f64 = NaN;
  private ep: f64 = NaN;
  private af: f64 = NaN;
  private prevHigh: f64 = NaN;
  private prevLow: f64 = NaN;
  private prevClose: f64 = NaN;
  private dead: bool = false;
  constructor(start: f64 = 0.02, increment: f64 = 0.02, maxValue: f64 = 0.2) {
    this.start = start > 0.0 ? start : 0.02;
    this.increment = increment > 0.0 ? increment : 0.02;
    this.maxValue = maxValue >= this.increment ? maxValue : this.increment;
  }
  update(high: f64, low: f64, close: f64): f64 {
    if (this.dead) return NaN;
    if (isNaN(high) || isNaN(low) || isNaN(close)) {
      if (this.bars >= 2) this.dead = true;
      return NaN;
    }
    if (this.bars == 0) {
      this.prevHigh = high;
      this.prevLow = low;
      this.prevClose = close;
      this.bars = 1;
      return NaN;
    }
    if (this.bars == 1) {
      this.trend = close >= this.prevClose ? 1 : -1;
      this.sarValue = this.trend == 1 ? this.prevLow : this.prevHigh;
      this.ep = this.trend == 1 ? Math.max(this.prevHigh, high) : Math.min(this.prevLow, low);
      this.af = this.start;
      this.prevHigh = high;
      this.prevLow = low;
      this.prevClose = close;
      this.bars = 2;
      return this.sarValue;
    }
    let sar = this.sarValue + this.af * (this.ep - this.sarValue);
    if (this.trend == 1) {
      const cap = this.prevLow < low ? this.prevLow : low;
      if (sar > cap) sar = cap;
      if (low < sar) {
        this.trend = -1;
        sar = this.ep;
        this.ep = low;
        this.af = this.start;
      } else {
        if (high > this.ep) {
          this.ep = high;
          this.af = Math.min(this.maxValue, this.af + this.increment);
        }
      }
    } else {
      const cap = this.prevHigh > high ? this.prevHigh : high;
      if (sar < cap) sar = cap;
      if (high > sar) {
        this.trend = 1;
        sar = this.ep;
        this.ep = high;
        this.af = this.start;
      } else {
        if (low < this.ep) {
          this.ep = low;
          this.af = Math.min(this.maxValue, this.af + this.increment);
        }
      }
    }
    this.sarValue = sar;
    this.prevHigh = high;
    this.prevLow = low;
    this.prevClose = close;
    return sar;
  }
}

class Supertrend {
  line: f64 = NaN;
  direction: f64 = NaN;
  private factor: f64;
  private atr: Atr = new Atr(10);
  private prevClose: f64 = NaN;
  private prevUpper: f64 = NaN;
  private prevLower: f64 = NaN;
  constructor(factor: f64 = 3.0, atrPeriod: i32 = 10) {
    this.factor = factor;
    this.atr = new Atr(atrPeriod);
  }
  update(high: f64, low: f64, close: f64): f64 {
    const atrValue = this.atr.update(high, low, close);
    if (isNaN(atrValue) || isNaN(close)) {
      this.line = NaN;
      this.direction = NaN;
      return NaN;
    }
    const mid = (high + low) / 2.0;
    let upper = mid + this.factor * atrValue;
    let lower = mid - this.factor * atrValue;
    if (!isNaN(this.prevLower)) {
      if (!(upper < this.prevUpper || this.prevClose > this.prevUpper)) upper = this.prevUpper;
      if (!(lower > this.prevLower || this.prevClose < this.prevLower)) lower = this.prevLower;
    }
    let direction = 1.0;
    if (isNaN(this.direction)) {
      direction = close >= mid ? 1.0 : -1.0;
    } else if (this.direction > 0.0) {
      direction = close < lower ? -1.0 : 1.0;
    } else {
      direction = close > upper ? 1.0 : -1.0;
    }
    this.line = direction > 0.0 ? lower : upper;
    this.direction = direction;
    this.prevUpper = upper;
    this.prevLower = lower;
    this.prevClose = close;
    return this.line;
  }
}

/* ---------- Extremos y eventos ---------- */

class HighestBars {
  value: f64 = NaN;
  private period: i32;
  private buf: Float64Array = new Float64Array(1);
  private idx: i32 = 0;
  private count: i32 = 0;
  private bad: i32 = 0;
  constructor(period: i32 = 14) {
    this.period = period < 1 ? 1 : period;
    this.buf = new Float64Array(this.period);
  }
  update(x: f64): f64 {
    if (this.count >= this.period) {
      if (isNaN(this.buf[this.idx])) { this.bad -= 1; }
    } else {
      this.count += 1;
    }
    this.buf[this.idx] = x;
    if (isNaN(x)) { this.bad += 1; }
    const newest = this.idx;
    this.idx += 1;
    if (this.idx >= this.period) this.idx = 0;
    if (this.count < this.period || this.bad > 0) {
      this.value = NaN;
      return NaN;
    }
    let best: f64 = -Infinity;
    let offset: i32 = 0;
    for (let k: i32 = 0; k < this.period; k += 1) {
      const pos = (newest - k + this.period) % this.period;
      const candidate = this.buf[pos];
      if (candidate > best) {
        best = candidate;
        offset = k;
      }
    }
    this.value = best;
    return f64(-offset);
  }
}

class LowestBars {
  value: f64 = NaN;
  private period: i32;
  private buf: Float64Array = new Float64Array(1);
  private idx: i32 = 0;
  private count: i32 = 0;
  private bad: i32 = 0;
  constructor(period: i32 = 14) {
    this.period = period < 1 ? 1 : period;
    this.buf = new Float64Array(this.period);
  }
  update(x: f64): f64 {
    if (this.count >= this.period) {
      if (isNaN(this.buf[this.idx])) { this.bad -= 1; }
    } else {
      this.count += 1;
    }
    this.buf[this.idx] = x;
    if (isNaN(x)) { this.bad += 1; }
    const newest = this.idx;
    this.idx += 1;
    if (this.idx >= this.period) this.idx = 0;
    if (this.count < this.period || this.bad > 0) {
      this.value = NaN;
      return NaN;
    }
    let best: f64 = Infinity;
    let offset: i32 = 0;
    for (let k: i32 = 0; k < this.period; k += 1) {
      const pos = (newest - k + this.period) % this.period;
      const candidate = this.buf[pos];
      if (candidate < best) {
        best = candidate;
        offset = k;
      }
    }
    this.value = best;
    return f64(-offset);
  }
}

class Rising {
  private period: i32;
  private buf: Float64Array = new Float64Array(1);
  private idx: i32 = 0;
  private count: i32 = 0;
  constructor(period: i32 = 1) {
    this.period = period < 1 ? 1 : period;
    this.buf = new Float64Array(this.period);
  }
  update(x: f64): f64 {
    if (this.count < this.period) {
      this.buf[this.count] = x;
      this.count += 1;
      if (this.count < this.period) return NaN;
      this.idx = 0;
      return NaN;
    }
    if (isNaN(x)) {
      this.buf[this.idx] = x;
      this.idx += 1;
      if (this.idx >= this.period) this.idx = 0;
      return NaN;
    }
    let rising = 1.0;
    for (let k: i32 = 0; k < this.period; k += 1) {
      if (!(x > this.buf[k])) rising = 0.0;
    }
    this.buf[this.idx] = x;
    this.idx += 1;
    if (this.idx >= this.period) this.idx = 0;
    return rising;
  }
}

class Falling {
  private period: i32;
  private buf: Float64Array = new Float64Array(1);
  private idx: i32 = 0;
  private count: i32 = 0;
  constructor(period: i32 = 1) {
    this.period = period < 1 ? 1 : period;
    this.buf = new Float64Array(this.period);
  }
  update(x: f64): f64 {
    if (this.count < this.period) {
      this.buf[this.count] = x;
      this.count += 1;
      if (this.count < this.period) return NaN;
      this.idx = 0;
      return NaN;
    }
    if (isNaN(x)) {
      this.buf[this.idx] = x;
      this.idx += 1;
      if (this.idx >= this.period) this.idx = 0;
      return NaN;
    }
    let falling = 1.0;
    for (let k: i32 = 0; k < this.period; k += 1) {
      if (!(x < this.buf[k])) falling = 0.0;
    }
    this.buf[this.idx] = x;
    this.idx += 1;
    if (this.idx >= this.period) this.idx = 0;
    return falling;
  }
}

class PivotHigh {
  private left: i32;
  private right: i32;
  private size: i32;
  private buf: Float64Array = new Float64Array(1);
  private idx: i32 = 0;
  private count: i32 = 0;
  constructor(leftBars: i32 = 5, rightBars: i32 = 5) {
    this.left = leftBars < 0 ? 0 : leftBars;
    this.right = rightBars < 0 ? 0 : rightBars;
    this.size = this.left + this.right + 1;
    this.buf = new Float64Array(this.size);
  }
  update(high: f64): f64 {
    this.buf[this.idx] = high;
    const newest = this.idx;
    this.idx += 1;
    if (this.idx >= this.size) this.idx = 0;
    if (this.count < this.size) this.count += 1;
    if (this.count < this.size) return NaN;
    let candidatePos = newest - this.right;
    while (candidatePos < 0) candidatePos += this.size;
    const candidate = this.buf[candidatePos];
    if (isNaN(candidate)) return NaN;
    for (let k: i32 = 1; k <= this.left; k += 1) {
      let pos = candidatePos - k;
      if (pos < 0) pos += this.size;
      const value = this.buf[pos];
      if (value >= candidate) return NaN;
    }
    for (let k: i32 = 1; k <= this.right; k += 1) {
      let pos = candidatePos + k;
      if (pos >= this.size) pos -= this.size;
      const value = this.buf[pos];
      if (value >= candidate) return NaN;
    }
    return candidate;
  }
}

class PivotLow {
  private left: i32;
  private right: i32;
  private size: i32;
  private buf: Float64Array = new Float64Array(1);
  private idx: i32 = 0;
  private count: i32 = 0;
  constructor(leftBars: i32 = 5, rightBars: i32 = 5) {
    this.left = leftBars < 0 ? 0 : leftBars;
    this.right = rightBars < 0 ? 0 : rightBars;
    this.size = this.left + this.right + 1;
    this.buf = new Float64Array(this.size);
  }
  update(low: f64): f64 {
    this.buf[this.idx] = low;
    const newest = this.idx;
    this.idx += 1;
    if (this.idx >= this.size) this.idx = 0;
    if (this.count < this.size) this.count += 1;
    if (this.count < this.size) return NaN;
    let candidatePos = newest - this.right;
    while (candidatePos < 0) candidatePos += this.size;
    const candidate = this.buf[candidatePos];
    if (isNaN(candidate)) return NaN;
    for (let k: i32 = 1; k <= this.left; k += 1) {
      let pos = candidatePos - k;
      if (pos < 0) pos += this.size;
      const value = this.buf[pos];
      if (value <= candidate) return NaN;
    }
    for (let k: i32 = 1; k <= this.right; k += 1) {
      let pos = candidatePos + k;
      if (pos >= this.size) pos -= this.size;
      const value = this.buf[pos];
      if (value <= candidate) return NaN;
    }
    return candidate;
  }
}

class ValueWhen {
  private occurrence: i32;
  private buf: Float64Array = new Float64Array(1);
  private see: Uint8Array = new Uint8Array(1);
  private idx: i32 = 0;
  private count: i32 = 0;
  private found: bool = false;
  private stored: f64 = NaN;
  constructor(occurrence: i32 = 0) {
    const n = occurrence < 0 ? 0 : occurrence;
    this.occurrence = n;
    this.buf = new Float64Array(n + 1);
    this.see = new Uint8Array(n + 1);
  }
  update(x: f64, when: f64): f64 {
    let out = this.stored;
    if (!this.found && when > 0.0) {
      if (this.count < this.occurrence + 1) this.count += 1;
      let back = this.occurrence;
      if (back >= this.count) back = this.count - 1;
      if (back >= 0) {
        let pos = this.idx - back;
        while (pos < 0) pos += this.buf.length;
        if (this.see[pos] == 1) {
          out = this.buf[pos];
          this.stored = out;
          this.found = true;
        }
      }
    }
    this.buf[this.idx] = x;
    this.see[this.idx] = when > 0.0 ? 1 : 0;
    this.idx += 1;
    if (this.idx >= this.buf.length) this.idx = 0;
    return out;
  }
}

class BarsSince {
  private buf: Float64Array = new Float64Array(4);
  private idx: i32 = 0;
  private bars: i32 = 0;
  private found: bool = false;
  private last: i32 = 0;
  update(cond: f64): f64 {
    if (cond > 0.0) {
      this.found = true;
      this.last = this.bars;
    }
    this.buf[this.idx] = cond;
    this.idx += 1;
    if (this.idx >= 4) this.idx = 0;
    this.bars += 1;
    if (!this.found) return NaN;
    return f64(this.bars - 1 - this.last);
  }
}

class PineCross {
  private cross: Cross = new Cross();
  update(a: f64, b: f64): f64 {
    if (isNaN(a) || isNaN(b)) return 0.0;
    return f64(this.cross.update(a, b));
  }
}

/* ---------- ta-plus (clases extra de openmarket) ---------- */

class Dev {
  private period: i32;
  private buf: Float64Array = new Float64Array(1);
  private idx: i32 = 0;
  private count: i32 = 0;
  private bad: i32 = 0;
  constructor(period: i32 = 14) {
    this.period = period < 1 ? 1 : period;
    this.buf = new Float64Array(this.period);
  }
  update(x: f64): f64 {
    if (this.count >= this.period) {
      if (isNaN(this.buf[this.idx])) { this.bad -= 1; }
    } else {
      this.count += 1;
    }
    this.buf[this.idx] = x;
    if (isNaN(x)) { this.bad += 1; }
    if (this.count < this.period || this.bad > 0) {
      this.idx += 1;
      if (this.idx >= this.period) this.idx = 0;
      return NaN;
    }
    const p = f64(this.period);
    let total: f64 = 0.0;
    for (let k: i32 = 0; k < this.period; k += 1) total += this.buf[k];
    const mean = total / p;
    let dev: f64 = 0.0;
    for (let k: i32 = 0; k < this.period; k += 1) {
      dev += Math.abs(this.buf[k] - mean);
    }
    this.idx += 1;
    if (this.idx >= this.period) this.idx = 0;
    return dev / p;
  }
}

class PercentRank {
  private period: i32;
  private buf: Float64Array = new Float64Array(1);
  private idx: i32 = 0;
  private count: i32 = 0;
  private bad: i32 = 0;
  constructor(period: i32 = 14) {
    this.period = period < 1 ? 1 : period;
    this.buf = new Float64Array(this.period);
  }
  update(x: f64): f64 {
    if (this.count < this.period) {
      this.buf[this.idx] = x;
      if (isNaN(x)) { this.bad += 1; }
      this.count += 1;
      this.idx += 1;
      if (this.idx >= this.period) this.idx = 0;
      return NaN;
    }
    let out: f64 = NaN;
    if (this.bad == 0 && !isNaN(x)) {
      let hits: i32 = 0;
      for (let k: i32 = 0; k < this.period; k += 1) {
        if (this.buf[k] <= x) hits += 1;
      }
      out = 100.0 * f64(hits) / f64(this.period);
    }
    const old = this.buf[this.idx];
    if (isNaN(old)) { this.bad -= 1; }
    this.buf[this.idx] = x;
    if (isNaN(x)) { this.bad += 1; }
    this.idx += 1;
    if (this.idx >= this.period) this.idx = 0;
    return out;
  }
}

class Bbw {
  private bb: Bb = new Bb(20, 2.0);
  basis: f64 = NaN;
  upper: f64 = NaN;
  lower: f64 = NaN;
  constructor(period: i32 = 20, mult: f64 = 2.0) {
    this.bb = new Bb(period < 1 ? 1 : period, mult);
  }
  update(x: f64): f64 {
    const value = this.bb.update(x);
    this.basis = this.bb.basis;
    this.upper = this.bb.upper;
    this.lower = this.bb.lower;
    if (isNaN(value) || isNaN(this.basis) || this.basis == 0.0) return NaN;
    if (isNaN(this.upper) || isNaN(this.lower)) return NaN;
    return (this.upper - this.lower) / this.basis;
  }
}

class Kcw {
  private keltner: Keltner = new Keltner(20, 2.0, 10);
  basis: f64 = NaN;
  upper: f64 = NaN;
  lower: f64 = NaN;
  constructor(period: i32 = 20, mult: f64 = 2.0, atrPeriod: i32 = 10) {
    this.keltner = new Keltner(
      period < 1 ? 1 : period,
      mult,
      atrPeriod < 1 ? 1 : atrPeriod,
    );
  }
  update(x: f64, high: f64, low: f64, close: f64): f64 {
    const value = this.keltner.update(x, high, low, close);
    this.basis = this.keltner.basis;
    this.upper = this.keltner.upper;
    this.lower = this.keltner.lower;
    if (isNaN(value) || isNaN(this.basis) || this.basis == 0.0) return NaN;
    if (isNaN(this.upper) || isNaN(this.lower)) return NaN;
    return (this.upper - this.lower) / this.basis;
  }
}

class AccDist {
  private total: f64 = 0.0;
  private poisoned: bool = false;
  reset(): void {
    this.total = 0.0;
    this.poisoned = false;
  }
  update(high: f64, low: f64, close: f64, volume: f64): f64 {
    if (this.poisoned) return NaN;
    if (isNaN(high) || isNaN(low) || isNaN(close) || isNaN(volume)) {
      this.poisoned = true;
      return NaN;
    }
    if (high != low) {
      this.total += ((2.0 * close - high - low) / (high - low)) * volume;
    }
    return this.total;
  }
}

class Wad {
  private total: f64 = 0.0;
  private prevClose: f64 = NaN;
  private started: bool = false;
  private poisoned: bool = false;
  reset(): void {
    this.total = 0.0;
    this.prevClose = NaN;
    this.started = false;
    this.poisoned = false;
  }
  update(high: f64, low: f64, close: f64): f64 {
    if (this.poisoned) return NaN;
    if (isNaN(high) || isNaN(low) || isNaN(close)) {
      this.poisoned = true;
      return NaN;
    }
    if (!this.started) {
      this.started = true;
      this.prevClose = close;
      return this.total;
    }
    if (close > this.prevClose) {
      this.total += close - Math.min(low, this.prevClose);
    } else if (close < this.prevClose) {
      this.total += close - Math.max(high, this.prevClose);
    }
    this.prevClose = close;
    return this.total;
  }
}

class Wvad {
  update(open: f64, high: f64, low: f64, close: f64, volume: f64): f64 {
    if (isNaN(open) || isNaN(high) || isNaN(low) || isNaN(close) || isNaN(volume)) {
      return NaN;
    }
    const range = high - low;
    if (range == 0.0) return NaN;
    return ((close - open) / range) * volume;
  }
}

class Nvi {
  private value: f64 = 1.0;
  private prevClose: f64 = NaN;
  private prevVolume: f64 = NaN;
  private started: bool = false;
  reset(): void {
    this.value = 1.0;
    this.prevClose = NaN;
    this.prevVolume = NaN;
    this.started = false;
  }
  update(close: f64, volume: f64): f64 {
    if (!this.started) {
      this.started = true;
      this.prevClose = close;
      this.prevVolume = volume;
      return this.value;
    }
    if (
      !isNaN(close) && close != 0.0 &&
      !isNaN(this.prevClose) && this.prevClose != 0.0 &&
      !isNaN(volume) && !isNaN(this.prevVolume) &&
      volume < this.prevVolume
    ) {
      this.value = this.value + ((close - this.prevClose) / this.prevClose) * this.value;
    }
    this.prevClose = close;
    if (!isNaN(volume)) this.prevVolume = volume;
    return this.value;
  }
}

class Pvi {
  private value: f64 = 1.0;
  private prevClose: f64 = NaN;
  private prevVolume: f64 = NaN;
  private started: bool = false;
  reset(): void {
    this.value = 1.0;
    this.prevClose = NaN;
    this.prevVolume = NaN;
    this.started = false;
  }
  update(close: f64, volume: f64): f64 {
    if (!this.started) {
      this.started = true;
      this.prevClose = close;
      this.prevVolume = volume;
      return this.value;
    }
    if (
      !isNaN(close) && close != 0.0 &&
      !isNaN(this.prevClose) && this.prevClose != 0.0 &&
      !isNaN(volume) && !isNaN(this.prevVolume) &&
      volume > this.prevVolume
    ) {
      this.value = this.value + ((close - this.prevClose) / this.prevClose) * this.value;
    }
    this.prevClose = close;
    if (!isNaN(volume)) this.prevVolume = volume;
    return this.value;
  }
}

class Pvt {
  private total: f64 = 0.0;
  private prevClose: f64 = NaN;
  private started: bool = false;
  private poisoned: bool = false;
  reset(): void {
    this.total = 0.0;
    this.prevClose = NaN;
    this.started = false;
    this.poisoned = false;
  }
  update(close: f64, volume: f64): f64 {
    if (this.poisoned) return NaN;
    if (isNaN(close) || isNaN(volume)) {
      this.poisoned = true;
      return NaN;
    }
    if (!this.started) {
      this.started = true;
      this.prevClose = close;
      return this.total;
    }
    if (this.prevClose != 0.0) {
      this.total += ((close - this.prevClose) / this.prevClose) * volume;
    }
    this.prevClose = close;
    return this.total;
  }
}

class RunningMax {
  private best: f64 = NaN;
  reset(): void {
    this.best = NaN;
  }
  update(x: f64): f64 {
    if (isFinite(x)) {
      if (isNaN(this.best) || x > this.best) this.best = x;
    }
    return this.best;
  }
}

class RunningMin {
  private best: f64 = NaN;
  reset(): void {
    this.best = NaN;
  }
  update(x: f64): f64 {
    if (isFinite(x)) {
      if (isNaN(this.best) || x < this.best) this.best = x;
    }
    return this.best;
  }
}

class Mode {
  private period: i32;
  private buf: Float64Array = new Float64Array(1);
  private idx: i32 = 0;
  private count: i32 = 0;
  private bad: i32 = 0;
  constructor(period: i32 = 14) {
    this.period = period < 1 ? 1 : period;
    this.buf = new Float64Array(this.period);
  }
  update(x: f64): f64 {
    if (this.count >= this.period) {
      if (isNaN(this.buf[this.idx])) { this.bad -= 1; }
    } else {
      this.count += 1;
    }
    this.buf[this.idx] = x;
    if (isNaN(x)) { this.bad += 1; }
    if (this.count < this.period || this.bad > 0) {
      this.idx += 1;
      if (this.idx >= this.period) this.idx = 0;
      return NaN;
    }
    let best: f64 = NaN;
    let bestCount: i32 = 0;
    for (let i: i32 = 0; i < this.period; i += 1) {
      const v = this.buf[i];
      let freq: i32 = 0;
      for (let j: i32 = 0; j < this.period; j += 1) {
        if (this.buf[j] == v) freq += 1;
      }
      if (freq > bestCount || (freq == bestCount && v < best)) {
        bestCount = freq;
        best = v;
      }
    }
    this.idx += 1;
    if (this.idx >= this.period) this.idx = 0;
    return best;
  }
}

class Range {
  private highest: Highest = new Highest(1);
  private lowest: Lowest = new Lowest(1);
  constructor(period: i32 = 14) {
    const p = period < 1 ? 1 : period;
    this.highest = new Highest(p);
    this.lowest = new Lowest(p);
  }
  update(x: f64): f64 {
    const h = this.highest.update(x);
    const l = this.lowest.update(x);
    if (isNaN(h) || isNaN(l)) return NaN;
    return h - l;
  }
}

class Cog {
  private period: i32;
  private buf: Float64Array = new Float64Array(1);
  private idx: i32 = 0;
  private count: i32 = 0;
  private bad: i32 = 0;
  constructor(period: i32 = 10) {
    this.period = period < 1 ? 1 : period;
    this.buf = new Float64Array(this.period);
  }
  update(x: f64): f64 {
    if (this.count >= this.period) {
      if (isNaN(this.buf[this.idx])) { this.bad -= 1; }
    } else {
      this.count += 1;
    }
    const newest = this.idx;
    this.buf[this.idx] = x;
    if (isNaN(x)) { this.bad += 1; }
    this.idx += 1;
    if (this.idx >= this.period) this.idx = 0;
    if (this.count < this.period || this.bad > 0) return NaN;
    let weighted: f64 = 0.0;
    let sum: f64 = 0.0;
    for (let k: i32 = 0; k < this.period; k += 1) {
      let pos = newest - k;
      if (pos < 0) pos += this.period;
      const v = this.buf[pos];
      weighted += v * f64(k + 1);
      sum += v;
    }
    if (sum == 0.0) return NaN;
    return -weighted / sum;
  }
}

class Iii {
  update(high: f64, low: f64, close: f64, volume: f64): f64 {
    if (isNaN(high) || isNaN(low) || isNaN(close) || isNaN(volume)) return NaN;
    const denom = (high - low) * volume;
    if (denom == 0.0) return NaN;
    return (2.0 * close - high - low) / denom;
  }
}

class Dema {
  private e1: Ema = new Ema(1);
  private e2: Ema = new Ema(1);
  constructor(period: i32 = 20) {
    const p = period < 1 ? 1 : period;
    this.e1 = new Ema(p);
    this.e2 = new Ema(p);
  }
  update(x: f64): f64 {
    const a = this.e1.update(x);
    if (isNaN(a)) return NaN;
    const b = this.e2.update(a);
    if (isNaN(b)) return NaN;
    return 2.0 * a - b;
  }
}

class Tema {
  private e1: Ema = new Ema(1);
  private e2: Ema = new Ema(1);
  private e3: Ema = new Ema(1);
  constructor(period: i32 = 20) {
    const p = period < 1 ? 1 : period;
    this.e1 = new Ema(p);
    this.e2 = new Ema(p);
    this.e3 = new Ema(p);
  }
  update(x: f64): f64 {
    const a = this.e1.update(x);
    if (isNaN(a)) return NaN;
    const b = this.e2.update(a);
    if (isNaN(b)) return NaN;
    const c = this.e3.update(b);
    if (isNaN(c)) return NaN;
    return 3.0 * a - 3.0 * b + c;
  }
}

class Zlema {
  private ema: Ema = new Ema(1);
  private history: _PrevN = new _PrevN(1);
  private lag: i32 = 0;
  constructor(period: i32 = 20) {
    const p = period < 1 ? 1 : period;
    this.ema = new Ema(p);
    this.lag = (p - 1) / 2;
    this.history = new _PrevN(this.lag < 1 ? 1 : this.lag);
  }
  update(x: f64): f64 {
    let old = x;
    if (this.lag > 0) {
      old = this.history.update(x);
    }
    if (isNaN(x) || isNaN(old)) return NaN;
    return this.ema.update(x + (x - old));
  }
}

class Trix {
  private e1: Ema = new Ema(1);
  private e2: Ema = new Ema(1);
  private e3: Ema = new Ema(1);
  private signalEma: Ema = new Ema(1);
  private prev: f64 = NaN;
  trix: f64 = NaN;
  signal: f64 = NaN;
  constructor(period: i32 = 15, signalPeriod: i32 = 9) {
    const p = period < 1 ? 1 : period;
    this.e1 = new Ema(p);
    this.e2 = new Ema(p);
    this.e3 = new Ema(p);
    this.signalEma = new Ema(signalPeriod < 1 ? 1 : signalPeriod);
  }
  update(x: f64): f64 {
    if (isNaN(x) || x <= 0.0) {
      this.trix = NaN;
      this.signal = NaN;
      return NaN;
    }
    const lx = Math.log(x);
    const a = this.e1.update(lx);
    if (isNaN(a)) {
      this.trix = NaN;
      this.signal = NaN;
      return NaN;
    }
    const b = this.e2.update(a);
    if (isNaN(b)) {
      this.trix = NaN;
      this.signal = NaN;
      return NaN;
    }
    const c = this.e3.update(b);
    if (isNaN(c)) {
      this.trix = NaN;
      this.signal = NaN;
      return NaN;
    }
    let out: f64 = NaN;
    if (!isNaN(this.prev)) out = (c - this.prev) * 10000.0;
    this.prev = c;
    this.trix = out;
    if (isNaN(out)) {
      this.signal = NaN;
      return NaN;
    }
    this.signal = this.signalEma.update(out);
    return out;
  }
}

class Ultimate {
  private p1: i32;
  private p2: i32;
  private p3: i32;
  private bp: Float64Array = new Float64Array(1);
  private tr: Float64Array = new Float64Array(1);
  private idx: i32 = 0;
  private count: i32 = 0;
  private bad: i32 = 0;
  private prevClose: f64 = NaN;
  private started: bool = false;
  constructor(p1: i32 = 7, p2: i32 = 14, p3: i32 = 28) {
    this.p1 = p1 < 1 ? 1 : p1;
    this.p2 = p2 < 1 ? 1 : p2;
    this.p3 = p3 < 1 ? 1 : p3;
    this.bp = new Float64Array(this.p3);
    this.tr = new Float64Array(this.p3);
  }
  private lastSum(data: Float64Array, n: i32): f64 {
    const span = n > this.p3 ? this.p3 : n;
    let total: f64 = 0.0;
    for (let k: i32 = 0; k < span; k += 1) {
      let pos = this.idx - 1 - k;
      while (pos < 0) pos += this.p3;
      total += data[pos];
    }
    return total;
  }
  update(high: f64, low: f64, close: f64): f64 {
    if (!this.started) {
      if (isNaN(high) || isNaN(low) || isNaN(close)) return NaN;
      this.started = true;
      this.prevClose = close;
      return NaN;
    }
    let bpVal: f64 = NaN;
    let trVal: f64 = NaN;
    if (!isNaN(high) && !isNaN(low) && !isNaN(close)) {
      const lowOrPrev = Math.min(low, this.prevClose);
      const highOrPrev = Math.max(high, this.prevClose);
      bpVal = close - lowOrPrev;
      trVal = highOrPrev - lowOrPrev;
      this.prevClose = close;
    }
    if (this.count >= this.p3) {
      if (isNaN(this.bp[this.idx])) { this.bad -= 1; }
    } else {
      this.count += 1;
    }
    this.bp[this.idx] = bpVal;
    this.tr[this.idx] = trVal;
    if (isNaN(bpVal)) { this.bad += 1; }
    this.idx += 1;
    if (this.idx >= this.p3) this.idx = 0;
    if (this.count < this.p3 || this.bad > 0) return NaN;
    const tr3 = this.lastSum(this.tr, this.p3);
    const tr2 = this.lastSum(this.tr, this.p2);
    const tr1 = this.lastSum(this.tr, this.p1);
    if (tr1 == 0.0 || tr2 == 0.0 || tr3 == 0.0) return NaN;
    const avg1 = this.lastSum(this.bp, this.p1) / tr1;
    const avg2 = this.lastSum(this.bp, this.p2) / tr2;
    const avg3 = this.lastSum(this.bp, this.p3) / tr3;
    return 100.0 * (4.0 * avg1 + 2.0 * avg2 + avg3) / 7.0;
  }
}

class Vortex {
  private period: i32;
  private vmPlus: Float64Array = new Float64Array(1);
  private vmMinus: Float64Array = new Float64Array(1);
  private trBuf: Float64Array = new Float64Array(1);
  private idx: i32 = 0;
  private count: i32 = 0;
  private bad: i32 = 0;
  private prevHigh: f64 = NaN;
  private prevLow: f64 = NaN;
  private prevClose: f64 = NaN;
  private started: bool = false;
  plus: f64 = NaN;
  minus: f64 = NaN;
  constructor(period: i32 = 14) {
    this.period = period < 1 ? 1 : period;
    this.vmPlus = new Float64Array(this.period);
    this.vmMinus = new Float64Array(this.period);
    this.trBuf = new Float64Array(this.period);
  }
  update(high: f64, low: f64, close: f64): f64 {
    if (!this.started) {
      if (isNaN(high) || isNaN(low) || isNaN(close)) return NaN;
      this.started = true;
      this.prevHigh = high;
      this.prevLow = low;
      this.prevClose = close;
      return NaN;
    }
    let vp: f64 = NaN;
    let vm: f64 = NaN;
    let tr: f64 = NaN;
    if (!isNaN(high) && !isNaN(low) && !isNaN(close)) {
      vp = Math.abs(high - this.prevLow);
      vm = Math.abs(low - this.prevHigh);
      tr = Math.max(high, this.prevClose) - Math.min(low, this.prevClose);
      this.prevHigh = high;
      this.prevLow = low;
      this.prevClose = close;
    }
    if (this.count >= this.period) {
      if (isNaN(this.vmPlus[this.idx])) { this.bad -= 1; }
    } else {
      this.count += 1;
    }
    this.vmPlus[this.idx] = vp;
    this.vmMinus[this.idx] = vm;
    this.trBuf[this.idx] = tr;
    if (isNaN(vp)) { this.bad += 1; }
    this.idx += 1;
    if (this.idx >= this.period) this.idx = 0;
    if (this.count < this.period || this.bad > 0) {
      this.plus = NaN;
      this.minus = NaN;
      return NaN;
    }
    let sumPlus: f64 = 0.0;
    let sumMinus: f64 = 0.0;
    let sumTr: f64 = 0.0;
    for (let k: i32 = 0; k < this.period; k += 1) {
      sumPlus += this.vmPlus[k];
      sumMinus += this.vmMinus[k];
      sumTr += this.trBuf[k];
    }
    if (sumTr == 0.0) {
      this.plus = NaN;
      this.minus = NaN;
      return NaN;
    }
    this.plus = sumPlus / sumTr;
    this.minus = sumMinus / sumTr;
    return this.plus;
  }
}

class Aroon {
  private period: i32;
  private highest: Highest = new Highest(1);
  private lowest: Lowest = new Lowest(1);
  up: f64 = NaN;
  down: f64 = NaN;
  osc: f64 = NaN;
  constructor(period: i32 = 14) {
    this.period = period < 1 ? 1 : period;
    this.highest = new Highest(this.period + 1);
    this.lowest = new Lowest(this.period + 1);
  }
  update(high: f64, low: f64): f64 {
    const h = this.highest.update(high);
    const l = this.lowest.update(low);
    if (isNaN(h) || isNaN(l)) {
      this.up = NaN;
      this.down = NaN;
      this.osc = NaN;
      return NaN;
    }
    const p = f64(this.period);
    this.up = 100.0 * (f64(this.highest.bars) + p) / p;
    this.down = 100.0 * (f64(this.lowest.bars) + p) / p;
    this.osc = this.up - this.down;
    return this.osc;
  }
}

class Choppiness {
  private period: i32;
  private highs: Float64Array = new Float64Array(1);
  private lows: Float64Array = new Float64Array(1);
  private trs: Float64Array = new Float64Array(1);
  private idx: i32 = 0;
  private count: i32 = 0;
  private bad: i32 = 0;
  private tr: Tr = new Tr();
  constructor(period: i32 = 14) {
    this.period = period < 1 ? 1 : period;
    this.highs = new Float64Array(this.period);
    this.lows = new Float64Array(this.period);
    this.trs = new Float64Array(this.period);
  }
  update(high: f64, low: f64, close: f64): f64 {
    const trValue = this.tr.update(high, low, close);
    if (this.count >= this.period) {
      if (isNaN(this.highs[this.idx])) { this.bad -= 1; }
    } else {
      this.count += 1;
    }
    this.highs[this.idx] = high;
    this.lows[this.idx] = low;
    this.trs[this.idx] = trValue;
    if (isNaN(high) || isNaN(low) || isNaN(close)) { this.bad += 1; }
    this.idx += 1;
    if (this.idx >= this.period) this.idx = 0;
    if (this.count < this.period || this.bad > 0) return NaN;
    let sumTr: f64 = 0.0;
    let hh: f64 = -Infinity;
    let ll: f64 = Infinity;
    for (let k: i32 = 0; k < this.period; k += 1) {
      sumTr += this.trs[k];
      if (this.highs[k] > hh) hh = this.highs[k];
      if (this.lows[k] < ll) ll = this.lows[k];
    }
    const range = hh - ll;
    const denom = Math.log10(f64(this.period));
    if (range == 0.0 || denom == 0.0 || sumTr <= 0.0) return NaN;
    return 100.0 * Math.log10(sumTr / range) / denom;
  }
}

class Efficiency {
  private period: i32;
  private changes: Float64Array = new Float64Array(1);
  private idx: i32 = 0;
  private count: i32 = 0;
  private bad: i32 = 0;
  private prev: f64 = NaN;
  private hasPrev: bool = false;
  private history: _PrevN = new _PrevN(1);
  constructor(period: i32 = 10) {
    this.period = period < 1 ? 1 : period;
    this.changes = new Float64Array(this.period);
    this.history = new _PrevN(this.period);
  }
  update(x: f64): f64 {
    const old = this.history.update(x);
    if (!this.hasPrev) {
      this.hasPrev = true;
      this.prev = x;
      return NaN;
    }
    let change: f64 = NaN;
    if (!isNaN(x) && !isNaN(this.prev)) change = Math.abs(x - this.prev);
    this.prev = x;
    if (this.count >= this.period) {
      if (isNaN(this.changes[this.idx])) { this.bad -= 1; }
    } else {
      this.count += 1;
    }
    this.changes[this.idx] = change;
    if (isNaN(change)) { this.bad += 1; }
    this.idx += 1;
    if (this.idx >= this.period) this.idx = 0;
    if (this.count < this.period || this.bad > 0 || isNaN(x) || isNaN(old)) return NaN;
    let total: f64 = 0.0;
    for (let k: i32 = 0; k < this.period; k += 1) total += this.changes[k];
    if (total == 0.0) return NaN;
    return Math.abs(x - old) / total;
  }
}

class Kama {
  private efficiency: Efficiency = new Efficiency(1);
  private fastSc: f64 = 0.0;
  private slowSc: f64 = 0.0;
  private value: f64 = NaN;
  constructor(period: i32 = 10, fast: i32 = 2, slow: i32 = 30) {
    const p = period < 1 ? 1 : period;
    const f = fast < 1 ? 1 : fast;
    const s = slow < 1 ? 1 : slow;
    this.efficiency = new Efficiency(p);
    this.fastSc = 2.0 / (f64(f) + 1.0);
    this.slowSc = 2.0 / (f64(s) + 1.0);
  }
  update(x: f64): f64 {
    const er = this.efficiency.update(x);
    if (isNaN(er) || isNaN(x)) {
      this.value = NaN;
      return NaN;
    }
    if (isNaN(this.value)) {
      this.value = x;
      return this.value;
    }
    const sc = er * (this.fastSc - this.slowSc) + this.slowSc;
    this.value = this.value + sc * sc * (x - this.value);
    return this.value;
  }
}

/* ---------- Estrategias ---------- */

let __wataOrderId: f64 = 0.0;
let __wataOrderSide: f64 = 1.0;
let __wataOrderFrom: f64 = 0.0;
let __wataOrderQty: f64 = NaN;
let __wataOrderLimit: f64 = NaN;
let __wataOrderStop: f64 = NaN;
let __wataOrderProfit: f64 = NaN;
let __wataOrderLoss: f64 = NaN;
let __wataOrderTrail: f64 = NaN;
let __wataOrderIsExit: bool = false;

function __wataIdHash(id: string): f64 {
  let h: i32 = 0;
  const len = id.length > 24 ? 24 : id.length;
  for (let i: i32 = 0; i < len; i += 1) {
    h = (h * 31 + id.charCodeAt(i)) | 0;
  }
  return f64(h & 0x7fffffff);
}

function __wataResetOrder(): void {
  __wataOrderId = 0.0;
  __wataOrderFrom = 0.0;
  __wataOrderQty = NaN;
  __wataOrderLimit = NaN;
  __wataOrderStop = NaN;
  __wataOrderProfit = NaN;
  __wataOrderLoss = NaN;
  __wataOrderTrail = NaN;
}

class WataOrder {
  private exitOrder: bool = false;
  private side: f64 = 1.0;
  private id: f64 = 0.0;
  private fromId: f64 = 0.0;
  private qtyValue: f64 = NaN;
  private limitValue: f64 = NaN;
  private stopValue: f64 = NaN;
  private profitValue: f64 = NaN;
  private lossValue: f64 = NaN;
  private trailValue: f64 = NaN;
  constructor(exitOrder: bool, side: f64, id: f64) {
    this.exitOrder = exitOrder;
    this.side = side;
    this.id = id;
  }
  qty(n: f64): WataOrder {
    this.qtyValue = n;
    return this;
  }
  qtyPercent(p: f64): WataOrder {
    this.qtyValue = -p;
    return this;
  }
  from(entryId: string): WataOrder {
    this.fromId = __wataIdHash(entryId);
    return this;
  }
  limit(px: f64): WataOrder {
    this.limitValue = px;
    return this;
  }
  stop(px: f64): WataOrder {
    this.stopValue = px;
    return this;
  }
  profit(pts: f64): WataOrder {
    this.profitValue = pts;
    return this;
  }
  loss(pts: f64): WataOrder {
    this.lossValue = pts;
    return this;
  }
  profitTicks(n: f64): WataOrder {
    this.profitValue = n * strategy.tickSize();
    return this;
  }
  lossTicks(n: f64): WataOrder {
    this.lossValue = n * strategy.tickSize();
    return this;
  }
  trail(points: f64, offset: f64): WataOrder {
    this.trailValue = points;
    return this;
  }
  trailTicks(ticks: f64, offsetTicks: f64): WataOrder {
    this.trailValue = ticks * strategy.tickSize();
    return this;
  }
  oca(name: string): WataOrder {
    return this;
  }
  comment(text: string): WataOrder {
    return this;
  }
  send(): void {
    if (this.exitOrder) {
      __wata_cmd(
        2,
        this.id,
        this.fromId,
        this.qtyValue,
        this.limitValue,
        this.stopValue,
        this.profitValue,
        this.lossValue,
        this.trailValue,
      );
      return;
    }
    __wata_cmd(
      1,
      this.side,
      this.id,
      this.qtyValue,
      this.limitValue,
      this.stopValue,
      0.0,
      0.0,
      0.0,
    );
  }
  sendStopLimit(): void {
    this.send();
  }
}

namespace strategy {
  export function long(id: string): WataOrder {
    return new WataOrder(false, 1.0, __wataIdHash(id));
  }
  export function short(id: string): WataOrder {
    return new WataOrder(false, -1.0, __wataIdHash(id));
  }
  export function entry(id: string, direction: string): WataOrder {
    const isShort =
      direction.length > 0 &&
      (direction.charCodeAt(0) == 115 || direction.charCodeAt(0) == 83);
    return new WataOrder(false, isShort ? -1.0 : 1.0, __wataIdHash(id));
  }
  export function exit(id: string): WataOrder {
    return new WataOrder(true, 0.0, __wataIdHash(id));
  }
  export function close(id: string): void {
    __wata_cmd(3, __wataIdHash(id), 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0);
  }
  export function closeAll(): void {
    __wata_cmd(5, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0);
  }
  export function closeQty(id: string, qty: f64): void {
    __wata_cmd(3, __wataIdHash(id), qty, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0);
  }
  export function closePercent(id: string, pct: f64): void {
    __wata_cmd(4, __wataIdHash(id), pct, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0);
  }
  export function cancel(id: string): void {
    __wata_cmd(6, __wataIdHash(id), 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0);
  }
  export function cancelAll(): void {
    __wata_cmd(7, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0);
  }
  export function positionSize(): f64 {
    return __wata_pos(0);
  }
  export function positionAvgPrice(): f64 {
    return __wata_pos(1);
  }
  export function equity(): f64 {
    return __wata_pos(2);
  }
  export function cash(): f64 {
    return __wata_pos(3);
  }
  export function openProfit(): f64 {
    return __wata_pos(4);
  }
  export function netProfit(): f64 {
    return __wata_pos(5);
  }
  export function closedTrades(): f64 {
    return __wata_pos(6);
  }
  export function winningTrades(): f64 {
    return __wata_pos(7);
  }
  export function tickSize(): f64 {
    return __wata_pos(8);
  }
  export function positionEntryPrice(): f64 {
    return __wata_pos(1);
  }
}
`;
