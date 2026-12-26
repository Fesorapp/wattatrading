/**
 * Controlador puro de Bar Replay para el gráfico principal (solo visual).
 *
 * Inspirado en el anclaje por timestamp de OpenTick: además del índice `cursor`,
 * guarda `replayTime` (segundos UTC de la vela actual). Si llegan velas nuevas o
 * se recorta el histórico, el cursor se re-ubica por búsqueda binaria sobre
 * `replayTime`, evitando que el replay salte a otra vela.
 */

export const CHART_REPLAY_SPEEDS = [1, 2, 5, 10] as const;
export type ChartReplaySpeed = (typeof CHART_REPLAY_SPEEDS)[number];

export type ChartReplayStatus = "off" | "paused" | "playing";

export interface ChartReplayState {
  status: ChartReplayStatus;
  /** Índice 0-based de la última vela visible. */
  cursor: number;
  /** Timestamp Unix (segundos) de la vela actual para re-anclar tras resyncs. */
  replayTime: number;
  /** Velas que avanza por tick (1, 2, 5 o 10). */
  speed: ChartReplaySpeed;
}

export interface TimedBar {
  /** Marca de tiempo Unix en segundos (monótonamente creciente). */
  time: number;
}

export function initialChartReplay(): ChartReplayState {
  return { status: "off", cursor: 0, replayTime: 0, speed: 1 };
}

/**
 * Índice de la última vela cuyo `time <= targetTime` (búsqueda binaria).
 * Devuelve -1 si `bars` está vacío o todas las velas son posteriores.
 */
export function findBarIndexAtOrBefore(bars: readonly TimedBar[], targetTime: number): number {
  const n = bars.length;
  if (n === 0 || !Number.isFinite(targetTime)) return -1;
  let lo = 0;
  let hi = n;
  while (lo < hi) {
    const mid = lo + ((hi - lo) >> 1);
    if (bars[mid].time <= targetTime) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  return lo - 1;
}

function clampIndex(index: number, len: number): number {
  if (len <= 0) return 0;
  if (!Number.isFinite(index)) return len - 1;
  return Math.max(0, Math.min(len - 1, Math.floor(index)));
}

/** Inicia el replay en pausa en `index` (por defecto ~100 velas antes del final). */
export function startChartReplay(
  bars: readonly TimedBar[],
  index?: number,
  speed: ChartReplaySpeed = 1,
): ChartReplayState {
  const n = bars.length;
  if (n === 0) return initialChartReplay();
  const fallback = Math.max(0, n - Math.min(100, Math.floor(n / 2) || 1));
  const cursor = clampIndex(index ?? fallback, n);
  return {
    status: "paused",
    cursor,
    replayTime: bars[cursor].time,
    speed,
  };
}

export function stopChartReplay(): ChartReplayState {
  return initialChartReplay();
}

export function togglePlayChartReplay(state: ChartReplayState): ChartReplayState {
  if (state.status === "off") return state;
  return { ...state, status: state.status === "playing" ? "paused" : "playing" };
}

export function setChartReplaySpeed(
  state: ChartReplayState,
  speed: ChartReplaySpeed,
): ChartReplayState {
  if (!CHART_REPLAY_SPEEDS.includes(speed)) return state;
  return { ...state, speed };
}

export function seekChartReplay(
  state: ChartReplayState,
  bars: readonly TimedBar[],
  index: number,
): ChartReplayState {
  if (state.status === "off" || bars.length === 0) return state;
  const cursor = clampIndex(index, bars.length);
  return { ...state, cursor, replayTime: bars[cursor].time };
}

/** Re-ancla el cursor por `replayTime` tras crecer o recortarse el histórico. */
export function reanchorChartReplay(
  state: ChartReplayState,
  bars: readonly TimedBar[],
): ChartReplayState {
  if (state.status === "off" || bars.length === 0) return state;
  const found = findBarIndexAtOrBefore(bars, state.replayTime);
  const cursor = found >= 0 ? found : 0;
  return { ...state, cursor, replayTime: bars[cursor].time };
}

/** Avanza o retrocede `delta` velas (por defecto `+speed`). Al final se pausa. */
export function stepChartReplay(
  state: ChartReplayState,
  bars: readonly TimedBar[],
  delta?: number,
): ChartReplayState {
  if (state.status === "off" || bars.length === 0) return state;
  const anchored = reanchorChartReplay(state, bars);
  const step = delta ?? anchored.speed;
  const target = anchored.cursor + step;
  if (target >= bars.length - 1) {
    const end = bars.length - 1;
    return { ...anchored, status: "paused", cursor: end, replayTime: bars[end].time };
  }
  const cursor = clampIndex(target, bars.length);
  return { ...anchored, cursor, replayTime: bars[cursor].time };
}

/** Recorta las velas visibles según el replay (evita look-ahead en indicadores). */
export function sliceBarsForReplay<T extends TimedBar>(
  bars: readonly T[],
  state: ChartReplayState,
): readonly T[] {
  if (state.status === "off" || bars.length === 0) return bars;
  const found = findBarIndexAtOrBefore(bars, state.replayTime);
  const end = found >= 0 ? found : 0;
  return bars.slice(0, end + 1);
}
