/**
 * Aritmética de punto fijo (micro-unidades = 10^-6) con BigInt para el
 * Laboratorio de simulación.
 *
 * Inspirado en OpenTick: llevar caja, comisiones y P&L realizado en enteros
 * escalados evita errores acumulados de punto flotante (p. ej. 0.1 + 0.2 =
 * 0.30000000000000004) tras cientos o miles de operaciones simuladas.
 */

export const MICRO_SCALE = 1_000_000n;
const MICRO_SCALE_NUM = 1_000_000;

/** Convierte un número finito a micro-unidades enteras (redondeo half-away-from-zero). */
export function toMicro(value: number): bigint {
  if (!Number.isFinite(value)) {
    throw new Error(`Valor no finito en punto fijo: ${value}`);
  }
  return BigInt(Math.round(value * MICRO_SCALE_NUM));
}

/** Convierte micro-unidades enteras de vuelta a número JS para visualización/métricas. */
export function fromMicro(value: bigint): number {
  return Number(value) / MICRO_SCALE_NUM;
}

/** Valor nocional `price * qty` redondeado a micro-unidades. */
export function notionalMicro(priceMicro: bigint, qtyMicro: bigint): bigint {
  return (priceMicro * qtyMicro) / MICRO_SCALE;
}

/** Comisión en basis points (4 = 0,04 %) sobre un nocional en micro-unidades. */
export function feeMicro(notional: bigint, feeBps: bigint): bigint {
  return (notional * feeBps) / 10_000n;
}

/** P&L firmado en micro-unidades: `(exit - entry) * qty` para largos, inverso para cortos. */
export function pnlMicro(
  side: "long" | "short",
  entryMicro: bigint,
  markMicro: bigint,
  qtyMicro: bigint,
): bigint {
  const diff = side === "long" ? markMicro - entryMicro : entryMicro - markMicro;
  return (diff * qtyMicro) / MICRO_SCALE;
}

/**
 * Libro de caja exacto en pico-unidades (10^-12) con BigInt para acumular flujos
 * de una simulación sin deriva decimal ni pérdida de precisión frente a f64.
 * Divide parte entera y fraccionaria para soportar capitales altos sin saturar
 * el entero seguro de IEEE-754 (2^53 - 1).
 */
const LEDGER_SCALE = 1_000_000_000_000n;
const LEDGER_SCALE_NUM = 1_000_000_000_000;

function toPico(value: number): bigint {
  if (!Number.isFinite(value)) {
    throw new Error(`Valor no finito en punto fijo: ${value}`);
  }
  const sign = value < 0 ? -1n : 1n;
  const abs = Math.abs(value);
  const whole = Math.trunc(abs);
  const frac = Math.round((abs - whole) * LEDGER_SCALE_NUM);
  return sign * (BigInt(whole) * LEDGER_SCALE + BigInt(frac));
}

function fromPico(value: bigint): number {
  const sign = value < 0n ? -1 : 1;
  const abs = value < 0n ? -value : value;
  const whole = abs / LEDGER_SCALE;
  const frac = abs % LEDGER_SCALE;
  return sign * (Number(whole) + Number(frac) / LEDGER_SCALE_NUM);
}

export class FixedCashLedger {
  private balance: bigint;
  private realizedPnl = 0n;
  private fees = 0n;

  constructor(initialCapital: number) {
    this.balance = toPico(initialCapital);
  }

  /** Descuenta una cantidad positiva (p. ej. coste o comisión de entrada). */
  debit(amount: number): void {
    this.balance -= toPico(amount);
  }

  /** Abona una cantidad positiva (p. ej. venta o devolución de nocional). */
  credit(amount: number): void {
    this.balance += toPico(amount);
  }

  /** Registra una comisión exacta (la suma a `fees` y la descuenta del saldo). */
  chargeFee(fee: number): void {
    const f = toPico(fee);
    this.fees += f;
    this.balance -= f;
  }

  /** Registra el P&L realizado neto de una salida cerrada. */
  recordPnl(pnl: number): void {
    this.realizedPnl += toPico(pnl);
  }

  getBalance(): number {
    return fromPico(this.balance);
  }

  getRealizedPnl(): number {
    return fromPico(this.realizedPnl);
  }

  getFees(): number {
    return fromPico(this.fees);
  }
}
