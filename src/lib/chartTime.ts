import type { Time, UTCTimestamp } from "lightweight-charts";
import type { Candle, OpenInterestPoint } from "@/lib/types";

export function toTime(seconds: number, intraday: boolean): Time {
  if (intraday) return seconds as UTCTimestamp;
  return new Date(seconds * 1000).toISOString().slice(0, 10) as Time;
}

export function timeLabel(time: Time): string {
  if (typeof time === "number") {
    const date = new Date(time * 1000);
    return date.toLocaleString("es-ES", {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  }
  if (typeof time === "string") {
    const [y, m, d] = time.split("-").map(Number);
    return new Date(y, (m ?? 1) - 1, d ?? 1).toLocaleDateString("es-ES", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  }
  const { year, month, day } = time as { year: number; month: number; day: number };
  return new Date(year, month - 1, day).toLocaleDateString("es-ES", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

/** Clave estable de una marca temporal para buscar velas e indicadores. */
export function timeKey(time: Time): string {
  if (typeof time === "number") return `n:${time}`;
  if (typeof time === "string") return `s:${time}`;
  // lightweight-charts devuelve BusinessDay en callbacks aunque el dato sea texto:
  // se normaliza a la misma clave "YYYY-MM-DD" que usan las velas diarias.
  const { year, month, day } = time as { year: number; month: number; day: number };
  const mm = String(month).padStart(2, "0");
  const dd = String(day).padStart(2, "0");
  return `s:${year}-${mm}-${dd}`;
}

export interface ChartBar {
  time: Time;
  raw: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  /** Open interest nocional en dólares si el backend lo trajo para esta vela. */
  openInterest?: number | null;
}

/**
 * Convierte las velas del backend en velas listas para el gráfico: descarta valores
 * no finitos y garantiza tiempos estrictamente crecientes (en diario, dos marcas del
 * mismo día colapsan a la misma fecha). Si hay historial de open interest, lo alinea
 * con cada vela por su marca temporal.
 */
export function prepareBars(
  candles: Candle[],
  intraday: boolean,
  openInterest?: readonly OpenInterestPoint[],
): ChartBar[] {
  let oiByTime: Map<number, number> | null = null;
  if (openInterest && openInterest.length > 0) {
    oiByTime = new Map();
    for (const point of openInterest) {
      if (!Number.isFinite(point.time) || !Number.isFinite(point.value) || point.value <= 0) continue;
      oiByTime.set(point.time, point.value);
    }
  }
  const bars: ChartBar[] = [];
  let previousNumber = -Infinity;
  let previousDate = "";
  for (const candle of candles) {
    const values = [candle.time, candle.open, candle.high, candle.low, candle.close];
    if (!values.every((value) => Number.isFinite(value))) continue;
    const time = toTime(candle.time, intraday);
    if (typeof time === "number") {
      if (time <= previousNumber) continue;
      previousNumber = time;
    } else {
      const date = String(time);
      if (date <= previousDate) continue;
      previousDate = date;
    }
    let oi: number | null | undefined;
    if (oiByTime) {
      oi = oiByTime.get(candle.time);
      // En velas diarias el punto puede venir alineado al inicio del día UTC.
      if (oi == null && !intraday) {
        oi = oiByTime.get(Math.floor(candle.time / 86_400) * 86_400);
      }
    }
    bars.push({
      time,
      raw: candle.time,
      open: candle.open,
      high: candle.high,
      low: candle.low,
      close: candle.close,
      volume:
        Number.isFinite(candle.volume) && candle.volume > 0 ? candle.volume : 0,
      ...(oi != null ? { openInterest: oi } : {}),
    });
  }
  return bars;
}
