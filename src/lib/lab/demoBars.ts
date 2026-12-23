/**
 * Dataset sintético de demostración para el modo navegador / desarrollo.
 *
 * 520 velas horarias deterministas (PRNG con semilla fija), precio alrededor
 * de 100 000 con tendencias y retrocesos, OHLC coherente, volumen > 0 y `t`
 * consecutivos terminando en una fecha fija UTC. No sustituye al historial
 * real: se etiqueta siempre «Datos de demostración (navegador)».
 */
import type { LabBars, LabDatasetMeta } from "./history.ts";

export const DEMO_DATASET_ID = "demo-BTCUSDT-1h";
export const DEMO_DATASET_LABEL = "Datos de demostración (navegador)";

const DEMO_BARS_COUNT = 520;
const HOUR = 3600;
/** Última vela: 12 mar 2025, 15:00 UTC (fecha fija, sin depender del reloj). */
const DEMO_LAST_TIME = Date.UTC(2025, 2, 12, 15, 0, 0) / 1000;
const DEMO_FETCHED_AT = "2025-03-12T15:00:00.000Z";

/** PRNG mulberry32: rápido, determinista y sin dependencias. */
function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Anclas de precio (índice de vela → precio) con tendencias y retrocesos. */
const ANCHORS: ReadonlyArray<readonly [number, number]> = [
  [0, 92_400],
  [68, 101_800],
  [112, 95_600],
  [188, 108_900],
  [246, 99_400],
  [318, 112_600],
  [372, 104_100],
  [448, 117_300],
  [488, 108_800],
  [DEMO_BARS_COUNT - 1, 112_400],
];

function basePriceAt(index: number): number {
  let segment = 0;
  while (segment < ANCHORS.length - 2 && index > ANCHORS[segment + 1][0]) {
    segment += 1;
  }
  const [i0, p0] = ANCHORS[segment];
  const [i1, p1] = ANCHORS[segment + 1];
  const ratio = i1 === i0 ? 0 : (index - i0) / (i1 - i0);
  return p0 + (p1 - p0) * ratio;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function buildDemo(): { meta: LabDatasetMeta; bars: LabBars } {
  const rng = mulberry32(0x5eed2025);
  const t: number[] = [];
  const o: number[] = [];
  const h: number[] = [];
  const l: number[] = [];
  const c: number[] = [];
  const v: number[] = [];

  const firstTime = DEMO_LAST_TIME - (DEMO_BARS_COUNT - 1) * HOUR;
  let previousClose = 92_400;
  let smoothNoise = 0;

  for (let i = 0; i < DEMO_BARS_COUNT; i += 1) {
    // Ruido suavizado para que las velas tengan textura sin volverse erráticas.
    smoothNoise = smoothNoise * 0.72 + (rng() - 0.5) * 0.012;
    const base = basePriceAt(i);
    const wave =
      0.018 * Math.sin(i * 0.21) +
      0.011 * Math.cos(i * 0.47) +
      0.007 * Math.sin(i * 0.83);
    const close = Math.max(1, round2(base * (1 + wave + smoothNoise)));
    const open =
      i === 0 ? round2(close * 0.997) : round2(previousClose * (1 + (rng() - 0.5) * 0.0016));

    const bodyHigh = Math.max(open, close);
    const bodyLow = Math.min(open, close);
    const range = Math.max(close * 0.004, base * (0.004 + 0.008 * rng()));
    const high = round2(bodyHigh + range * (0.25 + 0.6 * rng()));
    const low = Math.max(0.01, round2(bodyLow - range * (0.25 + 0.6 * rng())));

    const volume = Math.round(
      420 + 260 * rng() + 180 * Math.abs(Math.sin(i * 0.37)) + (range / base) * 28_000,
    );

    t.push(firstTime + i * HOUR);
    o.push(open);
    h.push(Math.max(high, open, close));
    l.push(Math.min(low, open, close));
    c.push(close);
    v.push(Math.max(1, volume));
    previousClose = close;
  }

  const meta: LabDatasetMeta = {
    schemaVersion: 1,
    id: DEMO_DATASET_ID,
    exchange: "demo",
    symbol: "BTCUSDT",
    interval: "1h",
    kind: "spot",
    from: t[0],
    to: t[t.length - 1],
    bars: t.length,
    first: t[0],
    last: t[t.length - 1],
    sha256: "demo",
    source: "Datos sintéticos de demostración (sin historial real)",
    fetchedAt: DEMO_FETCHED_AT,
    quality: {
      gaps: 0,
      duplicates: 0,
      dropped: 0,
      gapsPolicy: "reject",
      closedOnly: true,
    },
  };

  return {
    meta,
    bars: { meta, t, o, h, l, c, v },
  };
}

/**
 * Genera una copia nueva del dataset de demostración. Determinista: dos
 * llamadas devuelven exactamente los mismos valores.
 */
export function makeDemoBars(): { meta: LabDatasetMeta; bars: LabBars } {
  return buildDemo();
}
