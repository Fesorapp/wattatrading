/**
 * Streaming WebSocket en tiempo real de Binance Spot (solo lectura, sin API key).
 *
 * Usa `wss://data-stream.binance.vision` con un único socket para el símbolo
 * activo:
 * - No guarda historial de trades crudos en RAM (consumo < 1-2 MB).
 * - Deduplica trades por `aggTrade.a` y books por `bookTicker.u`.
 * - Watchdog de 15 s: si el stream se queda mudo, marca `stale`/`reconnecting`,
 *   pausa la emisión de ticks y al reconectar avisa `onGapRecovered` para
 *   resincronizar las velas perdidas.
 */

export type StreamStatus = "off" | "connecting" | "live" | "reconnecting";

export interface StreamTick {
  symbol: string;
  price: number;
  at: number;
  /** Delta de volumen desde el último tick emitido. */
  volumeDelta: number;
  bid?: number;
  ask?: number;
  changePercent?: number;
}

export interface BinanceStreamOptions {
  /** Símbolo canónico de WATATRADING, p. ej. `BINANCE:BTCUSDT`. */
  symbol: string;
  onTick: (tick: StreamTick) => void;
  onStatus?: (status: StreamStatus) => void;
  /** Se dispara cuando el stream vuelve tras un corte (> STALE_MS). */
  onGapRecovered?: () => void;
  /** Inyección opcional para tests. */
  WebSocketImpl?: typeof WebSocket;
  staleMs?: number;
  reconnectMs?: number;
  emitMs?: number;
}

export const BINANCE_VISION_WS = "wss://data-stream.binance.vision/stream?streams=";
export const BINANCE_FUTURES_WS = "wss://fstream.binance.com/stream?streams=";
export const DEFAULT_STALE_MS = 15_000;
const DEFAULT_RECONNECT_MS = 3_000;
const DEFAULT_EMIT_MS = 500;

/** Extrae el par Spot en minúsculas si el símbolo es `BINANCE:<PAR>`. */
export function parseBinanceSpotPair(symbol: string): string | null {
  const trimmed = symbol.trim().toUpperCase();
  if (!trimmed.startsWith("BINANCE:")) return null;
  const raw = trimmed.slice("BINANCE:".length);
  if (!/^[A-Z0-9]{4,20}$/.test(raw)) return null;
  return raw.toLowerCase();
}

/** Resuelve el endpoint WebSocket público (Spot o Futuros USDⓈ-M) para un símbolo Binance. */
export function parseBinanceStreamTarget(
  symbol: string,
): { pair: string; baseUrl: string } | null {
  const trimmed = symbol.trim().toUpperCase();
  if (trimmed.startsWith("BINANCE:")) {
    const raw = trimmed.slice("BINANCE:".length);
    if (!/^[A-Z0-9]{4,20}$/.test(raw)) return null;
    return { pair: raw.toLowerCase(), baseUrl: BINANCE_VISION_WS };
  }
  if (trimmed.startsWith("BINANCE_FUTURES:")) {
    const raw = trimmed.slice("BINANCE_FUTURES:".length);
    if (!/^[A-Z0-9]{4,20}$/.test(raw)) return null;
    return { pair: raw.toLowerCase(), baseUrl: BINANCE_FUTURES_WS };
  }
  return null;
}

export interface BinanceStreamHandle {
  close: () => void;
  getStatus: () => StreamStatus;
}

export function connectBinanceStream(options: BinanceStreamOptions): BinanceStreamHandle | null {
  const target = parseBinanceStreamTarget(options.symbol);
  const WS = options.WebSocketImpl ?? (typeof WebSocket !== "undefined" ? WebSocket : null);
  if (!target || !WS) return null;
  const { pair, baseUrl } = target;

  const staleMs = options.staleMs ?? DEFAULT_STALE_MS;
  const reconnectMs = options.reconnectMs ?? DEFAULT_RECONNECT_MS;
  const emitMs = options.emitMs ?? DEFAULT_EMIT_MS;

  let closed = false;
  let status: StreamStatus = "connecting";
  let ws: WebSocket | null = null;
  let lastMsgAt = Date.now();
  let openedAt = 0;
  let wasStale = false;

  let lastPrice: number | null = null;
  let lastTradeId: number | null = null;
  let lastBookId: number | null = null;
  let pendingVolume = 0;
  let bid: number | undefined;
  let ask: number | undefined;
  let changePercent: number | undefined;
  let dirty = false;

  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

  const setStatus = (next: StreamStatus) => {
    if (status === next) return;
    status = next;
    options.onStatus?.(next);
  };

  const open = () => {
    if (closed) return;
    const streams = `${pair}@aggTrade/${pair}@bookTicker/${pair}@miniTicker`;
    let socket: WebSocket;
    try {
      socket = new WS(`${baseUrl}${streams}`);
    } catch {
      // p. ej. CSP o red bloqueando WebSocket: reintentar más tarde sin romper la UI.
      wasStale = true;
      setStatus("reconnecting");
      reconnectTimer = setTimeout(open, reconnectMs);
      return;
    }
    ws = socket;
    openedAt = Date.now();
    if (status !== "reconnecting") setStatus("connecting");

    socket.onmessage = (event: MessageEvent) => {
      if (ws !== socket || closed) return;
      let msg: { data?: Record<string, unknown> };
      try {
        msg = JSON.parse(String(event.data));
      } catch {
        return;
      }
      const d = msg?.data;
      if (!d || typeof d !== "object") return;

      lastMsgAt = Date.now();
      if (wasStale) {
        wasStale = false;
        options.onGapRecovered?.();
      }
      setStatus("live");

      const num = (v: unknown): number => {
        const n = Number(v);
        return Number.isFinite(n) ? n : Number.NaN;
      };

      if (d.e === "aggTrade") {
        const tid = d.a === undefined ? Number.NaN : num(d.a);
        if (Number.isFinite(tid)) {
          if (lastTradeId != null && tid <= lastTradeId) return;
          lastTradeId = tid;
        }
        const p = num(d.p);
        const q = num(d.q);
        if (!(p > 0)) return;
        lastPrice = p;
        if (q > 0) pendingVolume += q;
        dirty = true;
      } else if (d.e === "24hrMiniTicker") {
        const o = num(d.o);
        const c = num(d.c);
        if (o > 0 && c > 0) changePercent = ((c - o) / o) * 100;
        if (lastPrice == null && c > 0) {
          lastPrice = c;
          dirty = true;
        }
      } else if (d.b !== undefined && d.a !== undefined) {
        const u = d.u === undefined ? Number.NaN : num(d.u);
        if (Number.isFinite(u)) {
          if (lastBookId != null && u <= lastBookId) return;
          lastBookId = u;
        }
        const b = num(d.b);
        const a = num(d.a);
        if (b > 0 && a > 0) {
          bid = b;
          ask = a;
          dirty = true;
        }
      }
    };

    socket.onclose = () => {
      if (closed || ws !== socket) return;
      ws = null;
      wasStale = true;
      setStatus("reconnecting");
      reconnectTimer = setTimeout(open, reconnectMs);
    };

    socket.onerror = () => {
      try {
        socket.close();
      } catch {
        // Ignorado al cerrar.
      }
    };
  };

  // Emitir a lo sumo cada `emitMs` para no saturar React ni Lightweight Charts.
  const emitTimer = setInterval(() => {
    if (closed || wasStale || !dirty || lastPrice == null) return;
    dirty = false;
    const volumeDelta = pendingVolume;
    pendingVolume = 0;
    options.onTick({
      symbol: options.symbol,
      price: lastPrice,
      at: Math.floor(Date.now() / 1000),
      volumeDelta,
      bid,
      ask,
      changePercent,
    });
  }, emitMs);

  // Watchdog: detecta streams silenciosos (p. ej. micro-corte sin evento `close`).
  const watchdogTimer = setInterval(() => {
    if (closed) return;
    const now = Date.now();
    if (now - lastMsgAt <= staleMs) return;
    wasStale = true;
    setStatus("reconnecting");
    if (now - openedAt <= staleMs) return;
    const current = ws;
    ws = null;
    if (current) {
      current.onclose = null;
      try {
        current.close();
      } catch {
        // Ignorado al cerrar.
      }
    }
    if (reconnectTimer) clearTimeout(reconnectTimer);
    open();
  }, Math.min(5_000, Math.max(500, Math.floor(staleMs / 3))));

  options.onStatus?.("connecting");
  open();

  return {
    getStatus: () => status,
    close: () => {
      closed = true;
      clearInterval(emitTimer);
      clearInterval(watchdogTimer);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      const current = ws;
      ws = null;
      if (current) {
        current.onclose = null;
        try {
          current.close();
        } catch {
          // Ignorado al cerrar.
        }
      }
      setStatus("off");
    },
  };
}
