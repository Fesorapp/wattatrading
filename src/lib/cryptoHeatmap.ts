/**
 * Datos públicos de CryptoHeatmap (snapshot de mercado de CoinMarketCap):
 * 1000 monedas con precio, capitalización, volumen, variaciones por periodo
 * e IDs de exchange, categoría y ecosistema.
 */

export const CRYPTO_SNAPSHOT_URL = "https://api.cryptoheatmap.app/api/v1/snapshot";

export type CryptoTimeframeId = "m15" | "h1" | "h4" | "h24" | "d7" | "d30" | "y1";

export const CRYPTO_TIMEFRAMES: Array<{ id: CryptoTimeframeId; label: string; title: string }> = [
  { id: "m15", label: "15m", title: "Últimos 15 minutos" },
  { id: "h1", label: "1h", title: "Última hora" },
  { id: "h4", label: "4h", title: "Últimas 4 horas" },
  { id: "h24", label: "24h", title: "Últimas 24 horas" },
  { id: "d7", label: "7d", title: "Últimos 7 días" },
  { id: "d30", label: "30d", title: "Últimos 30 días" },
  { id: "y1", label: "1a", title: "Último año" },
];

export interface CryptoChanges {
  m15?: number | null;
  h1?: number | null;
  h4?: number | null;
  h24?: number | null;
  d7?: number | null;
  d30?: number | null;
  d90?: number | null;
  y1?: number | null;
}

export interface CryptoCoin {
  id: number;
  symbol: string;
  name: string;
  rank: number;
  price: number | null;
  mcap: number | null;
  vol: number | null;
  ch: CryptoChanges;
  cat: number[];
  eco: number[];
  ex: number[];
  stable: boolean;
}

export interface CryptoMetaItem {
  id: number;
  code: string;
  title: string;
  iconUrl?: string;
  tradeUrl?: string;
}

export interface CryptoSnapshotMeta {
  generatedAt: number | null;
  total: number;
  categories: CryptoMetaItem[];
  ecosystems: CryptoMetaItem[];
  exchanges: CryptoMetaItem[];
}

export interface CryptoSnapshot {
  coins: CryptoCoin[];
  meta: CryptoSnapshotMeta;
}

const CACHE_TTL_MS = 45_000;
let snapshotCache: { at: number; snapshot: CryptoSnapshot } | null = null;
let inflight: Promise<CryptoSnapshot> | null = null;

function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function idList(value: unknown): number[] {
  return Array.isArray(value)
    ? value.filter((item): item is number => typeof item === "number" && Number.isFinite(item))
    : [];
}

function normalizeMeta(raw: unknown): CryptoSnapshotMeta {
  const source = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const items = (value: unknown): CryptoMetaItem[] =>
    Array.isArray(value)
      ? value
          .map((entry): CryptoMetaItem | null => {
            if (!entry || typeof entry !== "object") return null;
            const item = entry as Record<string, unknown>;
            if (typeof item.id !== "number" || typeof item.title !== "string") return null;
            return {
              id: item.id,
              code: typeof item.code === "string" ? item.code : "",
              title: item.title,
              iconUrl: typeof item.iconUrl === "string" ? item.iconUrl : undefined,
              tradeUrl: typeof item.tradeUrl === "string" ? item.tradeUrl : undefined,
            };
          })
          .filter((item): item is CryptoMetaItem => item !== null)
      : [];
  return {
    generatedAt: num(source.generatedAt),
    total: num(source.total) ?? 0,
    categories: items(source.categories),
    ecosystems: items(source.ecosystems),
    exchanges: items(source.exchanges),
  };
}

function normalizeSnapshot(raw: unknown): CryptoSnapshot {
  const root = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  if (!Array.isArray(root.data)) {
    throw new Error("La API de CryptoHeatmap respondió sin datos de monedas.");
  }
  const coins: CryptoCoin[] = [];
  for (const entry of root.data) {
    if (!entry || typeof entry !== "object") continue;
    const item = entry as Record<string, unknown>;
    if (typeof item.id !== "number" || typeof item.symbol !== "string") continue;
    const name = typeof item.name === "string" && item.name.trim() ? item.name.trim() : item.symbol;
    const changes = (item.ch && typeof item.ch === "object" ? item.ch : {}) as Record<string, unknown>;
    coins.push({
      id: item.id,
      symbol: item.symbol.trim(),
      name,
      rank: num(item.rank) ?? Number.MAX_SAFE_INTEGER,
      price: num(item.price),
      mcap: num(item.mcap),
      vol: num(item.vol),
      ch: {
        m15: num(changes.m15),
        h1: num(changes.h1),
        h4: num(changes.h4),
        h24: num(changes.h24),
        d7: num(changes.d7),
        d30: num(changes.d30),
        d90: num(changes.d90),
        y1: num(changes.y1),
      },
      cat: idList(item.cat),
      eco: idList(item.eco),
      ex: idList(item.ex),
      stable: item.stable === true,
    });
  }
  coins.sort((a, b) => a.rank - b.rank || a.id - b.id);
  const meta = normalizeMeta(root.meta);
  return { coins, meta: { ...meta, total: meta.total || coins.length } };
}

/** Descarga el snapshot; reutiliza la última copia durante 45 s salvo que se fuerce. */
export async function fetchCryptoSnapshot(
  options: { force?: boolean } = {},
): Promise<CryptoSnapshot> {
  const { force = false } = options;
  if (!force && snapshotCache && Date.now() - snapshotCache.at < CACHE_TTL_MS) {
    return snapshotCache.snapshot;
  }
  if (!force && inflight) return inflight;

  const request = (async () => {
    const response = await fetch(CRYPTO_SNAPSHOT_URL, {
      cache: "no-store",
      headers: { Accept: "application/json" },
    });
    if (!response.ok) {
      throw new Error(`CryptoHeatmap respondió ${response.status}.`);
    }
    const snapshot = normalizeSnapshot(await response.json());
    snapshotCache = { at: Date.now(), snapshot };
    return snapshot;
  })();

  if (!force) {
    inflight = request;
    request.finally(() => {
      if (inflight === request) inflight = null;
    }).catch(() => undefined);
  }
  return request;
}

export function cryptoChange(
  coin: CryptoCoin,
  timeframe: CryptoTimeframeId,
): number | null {
  const value = coin.ch[timeframe];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function coinLogoUrl(id: number): string {
  return `https://s2.coinmarketcap.com/static/img/coins/128x128/${id}.png`;
}

export function formatCryptoPrice(value: number | null): string {
  if (value == null) return "—";
  const abs = Math.abs(value);
  let digits: number;
  if (abs >= 1000) digits = 2;
  else if (abs >= 1) digits = 4;
  else if (abs >= 0.01) digits = 4;
  else if (abs >= 0.0001) digits = 6;
  else if (abs > 0) digits = Math.min(10, Math.max(4, Math.ceil(-Math.log10(abs)) + 4));
  else digits = 2;
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: digits,
  }).format(value);
}

export function formatCryptoUsd(value: number | null): string {
  if (value == null) return "—";
  const abs = Math.abs(value);
  const units: Array<[number, string]> = [
    [1e12, "T"],
    [1e9, "B"],
    [1e6, "M"],
    [1e3, "K"],
  ];
  for (const [size, suffix] of units) {
    if (abs >= size) {
      return `$${(value / size).toLocaleString("en-US", { maximumFractionDigits: 2, minimumFractionDigits: 0 })}${suffix}`;
    }
  }
  return `$${value.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
}

export function formatCryptoPercent(value: number | null): string {
  if (value == null) return "—";
  const sign = value > 0 ? "+" : value < 0 ? "−" : "";
  return `${sign}${Math.abs(value).toFixed(Math.abs(value) >= 100 ? 0 : 1)}%`;
}

/** Color estable según variación: verde sube, rojo baja, neutro sin dato. */
export function cryptoToneColor(
  value: number | null,
  upColor = "var(--up, #22C55E)",
  downColor = "var(--down, #EF4444)",
): string {
  if (value == null || value === 0) return "var(--muted, #8A93A8)";
  return value > 0 ? upColor : downColor;
}

/* ------------------------------------------------------------------ */
/* Disposición de burbujas                                             */
/* ------------------------------------------------------------------ */

export interface PackedBubble {
  key: string;
  x: number;
  y: number;
  r: number;
}

/**
 * Empaqueta círculos en un ancho/alto dados: radio proporcional a la raíz del
 * peso (capitalización), espiral inicial y relajación para eliminar solapes.
 */
export function packBubbles(
  items: Array<{ key: string; weight: number }>,
  width: number,
  height: number,
): PackedBubble[] {
  if (items.length === 0 || width <= 0 || height <= 0) return [];
  const safe = items.map((item, index) => ({
    key: item.key,
    weight: Math.max(item.weight, 1),
    index,
  }));
  safe.sort((a, b) => b.weight - a.weight || a.index - b.index);

  const maxWeight = safe[0].weight;
  const minDim = Math.min(width, height);
  const maxRadius = Math.max(26, Math.min(minDim * 0.075, 62));
  const minRadius = Math.max(9, Math.min(maxRadius * 0.32, 18));
  const radiusRaw = safe.map((item) => Math.sqrt(item.weight / maxWeight));
  const scaledRadii = radiusRaw.map((ratio) => minRadius + ratio * (maxRadius - minRadius));

  const n = safe.length;
  const positions = scaledRadii.map((_, index) => {
    if (index === 0) return { x: 0, y: 0 };
    // Espiral en ángulo áureo: separa por área acumulada.
    let area = 0;
    for (let j = 0; j < index; j += 1) area += Math.PI * scaledRadii[j] * scaledRadii[j];
    const distance = Math.sqrt(area / Math.PI) * 0.98;
    const angle = index * 2.399963229728653;
    return { x: Math.cos(angle) * distance, y: Math.sin(angle) * distance };
  });

  const gap = n > 1 ? Math.max(1.5, minDim * 0.004) : 0;
  const iterations = n <= 30 ? 140 : n <= 80 ? 110 : 90;
  for (let step = 0; step < iterations; step += 1) {
    const damping = 0.5 + step * 0.02;
    for (let i = 0; i < n; i += 1) {
      for (let j = i + 1; j < n; j += 1) {
        const dx = positions[j].x - positions[i].x;
        const dy = positions[j].y - positions[i].y;
        const minDist = scaledRadii[i] + scaledRadii[j] + gap;
        const distSq = dx * dx + dy * dy;
        if (distSq >= minDist * minDist) continue;
        const dist = Math.sqrt(distSq) || 0.001;
        const push = ((minDist - dist) / dist) * 0.5 * damping;
        const px = dx * push;
        const py = dy * push;
        positions[i].x -= px;
        positions[i].y -= py;
        positions[j].x += px;
        positions[j].y += py;
      }
    }
    // Atracción suave al centro para compactar sin volver a solapar.
    if (step < iterations - 24) {
      for (const point of positions) {
        point.x *= 0.996;
        point.y *= 0.996;
      }
    }
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < n; i += 1) {
    minX = Math.min(minX, positions[i].x - scaledRadii[i]);
    maxX = Math.max(maxX, positions[i].x + scaledRadii[i]);
    minY = Math.min(minY, positions[i].y - scaledRadii[i]);
    maxY = Math.max(maxY, positions[i].y + scaledRadii[i]);
  }
  const contentW = Math.max(1, maxX - minX);
  const contentH = Math.max(1, maxY - minY);
  // Encajar en el lienzo manteniendo proporción y centrando; permite crecer
  // un poco para aprovechar el espacio cuando el grupo es compacto.
  const fit = Math.min(1.35, (width - 16) / contentW, (height - 16) / contentH);
  const centerX = (minX + maxX) / 2;
  const centerY = (minY + maxY) / 2;
  return safe.map((item, index) => ({
    key: item.key,
    x: width / 2 + (positions[index].x - centerX) * fit,
    y: height / 2 + (positions[index].y - centerY) * fit,
    r: Math.max(4, scaledRadii[index] * fit),
  }));
}

/* ------------------------------------------------------------------ */
/* Mapa de calor (treemap squarify)                                    */
/* ------------------------------------------------------------------ */

export interface HeatTile {
  key: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

function worstAspect(row: number[], side: number): number {
  if (row.length === 0) return Infinity;
  const sum = row.reduce((total, value) => total + value, 0);
  const max = Math.max(...row);
  const min = Math.min(...row);
  if (sum <= 0 || side <= 0) return Infinity;
  return Math.max((side * side * max) / (sum * sum), (sum * sum) / (side * side * min));
}

/** Treemap squarify: rectángulos proporcionales a la capitalización. */
export function layoutHeatTiles(
  items: Array<{ key: string; weight: number }>,
  x: number,
  y: number,
  width: number,
  height: number,
): HeatTile[] {
  const tiles: HeatTile[] = [];
  const source = items
    .map((item) => ({ key: item.key, weight: Math.max(item.weight, 1) }))
    .sort((a, b) => b.weight - a.weight);
  if (source.length === 0 || width <= 0 || height <= 0) return tiles;
  const total = source.reduce((sum, item) => sum + item.weight, 0);
  const areas = source.map((item) => (item.weight / total) * width * height);

  let cursorX = x;
  let cursorY = y;
  let cursorW = width;
  let cursorH = height;
  let index = 0;

  while (index < source.length) {
    const side = Math.min(cursorW, cursorH);
    const row: number[] = [];
    const rowItems: typeof source = [];
    let rowArea = 0;
    while (index < source.length) {
      const candidate = [...row, areas[index]];
      if (row.length > 0 && worstAspect(candidate, side) > worstAspect(row, side)) break;
      row.push(areas[index]);
      rowItems.push(source[index]);
      rowArea += areas[index];
      index += 1;
    }
    if (rowItems.length === 0) break;
    if (cursorW >= cursorH) {
      const colW = rowArea / cursorH;
      let tileY = cursorY;
      for (let i = 0; i < rowItems.length; i += 1) {
        const tileH = row[i] / colW;
        tiles.push({ key: rowItems[i].key, x: cursorX, y: tileY, w: colW, h: tileH });
        tileY += tileH;
      }
      cursorX += colW;
      cursorW -= colW;
    } else {
      const rowH = rowArea / cursorW;
      let tileX = cursorX;
      for (let i = 0; i < rowItems.length; i += 1) {
        const tileW = row[i] / rowH;
        tiles.push({ key: rowItems[i].key, x: tileX, y: cursorY, w: tileW, h: rowH });
        tileX += tileW;
      }
      cursorY += rowH;
      cursorH -= rowH;
    }
  }
  return tiles;
}
