import { INTERVAL_SECONDS } from "@/lib/market";
import type { IntervalKey } from "@/lib/types";

/** Última vela dibujada en el gráfico, en el formato que usa Lightweight Charts. */
export interface LiveBar {
  /** Tiempo de la serie: segundos epoch en intradía o fecha "YYYY-MM-DD" en velas diarias. */
  time: number | string;
  /** Marca de tiempo original en segundos epoch. */
  raw: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface LiveTick {
  price: number;
  /** Segundos epoch del tick. */
  at: number;
  /** Volumen acumulado de la sesión (se usa su delta para la vela actual). */
  volume?: number | null;
  /** Delta exacto de volumen del tick (cuando proviene de WebSocket `aggTrade`). */
  volumeDelta?: number | null;
}

interface TickInput {
  price: number;
  at: number;
  volumeDelta: number;
}

export interface LiveUpdate {
  bar: LiveBar;
  /** true si la vela es nueva y se añade al final de la serie. */
  appended: boolean;
  /** false si el tick no cambió nada (mismo precio y sin volumen nuevo). */
  changed: boolean;
}

function isoDateUtc(epochSec: number): string {
  return new Date(epochSec * 1000).toISOString().slice(0, 10);
}

/**
 * Aplica un tick de precio a la última vela, al estilo TradingView:
 * dentro del mismo periodo actualiza cierre, máximo, mínimo y volumen;
 * al cambiar de periodo abre una vela nueva anclada a la anterior para respetar
 * aperturas reales (p. ej. 9:30 en velas de 1 h o lunes en velas semanales de Binance).
 * Devuelve null únicamente en intervalos mensuales (duración variable).
 */
export function applyLiveTick(
  last: LiveBar | null,
  tick: TickInput,
  interval: IntervalKey,
): LiveUpdate | null {
  if (!last) return null;
  if (!Number.isFinite(tick.price) || tick.price <= 0) return null;
  if (!Number.isFinite(tick.at)) return null;

  const step = INTERVAL_SECONDS[interval];
  // Meses tienen duración variable (28-31 días): se resincronizan con el backend.
  if (step > 604_800) return null;

  const price = tick.price;
  const volumeDelta = Number.isFinite(tick.volumeDelta)
    ? Math.max(0, tick.volumeDelta)
    : 0;

  // Velas semanales: ancladas al inicio de la última vela (p. ej. lunes UTC en Binance).
  if (step === 604_800) {
    if (typeof last.time !== "string") return null;
    const anchor = last.raw;
    if (tick.at < anchor) return null;
    const bucket = anchor + Math.floor((tick.at - anchor) / step) * step;
    if (bucket > anchor) {
      const open = last.close;
      return {
        bar: {
          time: isoDateUtc(bucket),
          raw: bucket,
          open,
          high: Math.max(open, price),
          low: Math.min(open, price),
          close: price,
          volume: volumeDelta,
        },
        appended: true,
        changed: true,
      };
    }
    const close = price;
    const high = Math.max(last.high, close);
    const low = Math.min(last.low, close);
    const volume = last.volume + volumeDelta;
    if (high === last.high && low === last.low && close === last.close && volume === last.volume) {
      return { bar: last, appended: false, changed: false };
    }
    return {
      bar: { ...last, high, low, close, volume },
      appended: false,
      changed: true,
    };
  }

  // Velas diarias: el tiempo de la serie es la fecha UTC "YYYY-MM-DD".
  if (step >= 86_400) {
    if (typeof last.time !== "string") return null;
    const date = isoDateUtc(tick.at);
    if (date < last.time) return null;
    if (date === last.time) {
      const close = price;
      const high = Math.max(last.high, close);
      const low = Math.min(last.low, close);
      const volume = last.volume + volumeDelta;
      if (high === last.high && low === last.low && close === last.close && volume === last.volume) {
        return { bar: last, appended: false, changed: false };
      }
      return {
        bar: { ...last, high, low, close, volume },
        appended: false,
        changed: true,
      };
    }
    const open = last.close;
    return {
      bar: {
        time: date,
        raw: tick.at,
        open,
        high: Math.max(open, price),
        low: Math.min(open, price),
        close: price,
        volume: volumeDelta,
      },
      appended: true,
      changed: true,
    };
  }

  // Intradía: segundos epoch anclados a la última vela.
  const anchor = last.raw;
  if (tick.at < anchor) return null;
  const bucket = anchor + Math.floor((tick.at - anchor) / step) * step;

  if (bucket > anchor) {
    const open = last.close;
    return {
      bar: {
        time: bucket,
        raw: bucket,
        open,
        high: Math.max(open, price),
        low: Math.min(open, price),
        close: price,
        volume: volumeDelta,
      },
      appended: true,
      changed: true,
    };
  }

  const close = price;
  const high = Math.max(last.high, close);
  const low = Math.min(last.low, close);
  const volume = last.volume + volumeDelta;
  if (high === last.high && low === last.low && close === last.close && volume === last.volume) {
    return { bar: last, appended: false, changed: false };
  }
  return {
    bar: { ...last, high, low, close, volume },
    appended: false,
    changed: true,
  };
}
