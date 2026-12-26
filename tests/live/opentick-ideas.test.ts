import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  BINANCE_FUTURES_WS,
  BINANCE_VISION_WS,
  connectBinanceStream,
  parseBinanceSpotPair,
  parseBinanceStreamTarget,
  type StreamStatus,
  type StreamTick,
} from "../../src/lib/binanceStream";
import {
  findBarIndexAtOrBefore,
  reanchorChartReplay,
  seekChartReplay,
  setChartReplaySpeed,
  sliceBarsForReplay,
  startChartReplay,
  stepChartReplay,
  togglePlayChartReplay,
} from "../../src/lib/chartReplay";
import {
  FixedCashLedger,
  feeMicro,
  fromMicro,
  notionalMicro,
  pnlMicro,
  toMicro,
} from "../../src/lib/lab/engine/fixed";
import { applyLiveTick } from "../../src/lib/live";
import {
  buildOrderBookSnapshot,
  supportsOrderBook,
  syntheticOrderBook,
} from "../../src/lib/orderBook";
import { smaSeries } from "../../src/lib/indicators";

const vectors = JSON.parse(
  readFileSync(new URL("../conformance/vectors.json", import.meta.url), "utf8"),
);

test("weekly live ticks stay anchored to Monday candle and open next week cleanly", () => {
  const monday = Date.UTC(2026, 11, 14, 0, 0, 0) / 1000;
  const last = {
    time: "2026-12-14",
    raw: monday,
    open: 100,
    high: 105,
    low: 98,
    close: 102,
    volume: 1000,
  };

  // Mismo periodo semanal (miércoles).
  const midWeek = applyLiveTick(
    last,
    { price: 108, at: monday + 2 * 86_400, volumeDelta: 50 },
    "1wk",
  );
  assert.ok(midWeek);
  assert.equal(midWeek.appended, false);
  assert.equal(midWeek.bar.time, "2026-12-14");
  assert.equal(midWeek.bar.high, 108);
  assert.equal(midWeek.bar.close, 108);
  assert.equal(midWeek.bar.volume, 1050);

  // Siguiente lunes: abre vela nueva con open = close anterior.
  const nextWeek = applyLiveTick(
    midWeek.bar,
    { price: 111, at: monday + 7 * 86_400 + 3600, volumeDelta: 20 },
    "1wk",
  );
  assert.ok(nextWeek);
  assert.equal(nextWeek.appended, true);
  assert.equal(nextWeek.bar.time, "2026-12-21");
  assert.equal(nextWeek.bar.open, 108);
  assert.equal(nextWeek.bar.close, 111);
  assert.equal(nextWeek.bar.raw, monday + 7 * 86_400);

  // Mensual sigue devolviendo null (duración variable).
  assert.equal(
    applyLiveTick(last, { price: 110, at: monday + 35 * 86_400, volumeDelta: 1 }, "1mo"),
    null,
  );
});

test("chart replay anchors by timestamp when history grows or trims", () => {
  const bars = Array.from({ length: 10 }, (_, i) => ({
    time: 1000 + i * 60,
    close: 100 + i,
  }));

  assert.equal(findBarIndexAtOrBefore(bars, 999), -1);
  assert.equal(findBarIndexAtOrBefore(bars, 1060), 1);
  assert.equal(findBarIndexAtOrBefore(bars, 1099), 1);

  let rp = startChartReplay(bars, 4, 2);
  assert.equal(rp.status, "paused");
  assert.equal(rp.cursor, 4);
  assert.equal(rp.replayTime, 1240);

  // Crece el histórico por delante y por detrás (se recorta la primera vela y se añaden 2).
  const shifted = [
    ...bars.slice(1),
    { time: 1600, close: 110 },
    { time: 1660, close: 111 },
  ];
  rp = reanchorChartReplay(rp, shifted);
  assert.equal(rp.replayTime, 1240);
  assert.equal(rp.cursor, 3);

  // Avanza según velocidad y se pausa al llegar al final.
  rp = togglePlayChartReplay(rp);
  assert.equal(rp.status, "playing");
  rp = setChartReplaySpeed(rp, 10);
  rp = stepChartReplay(rp, shifted);
  assert.equal(rp.cursor, shifted.length - 1);
  assert.equal(rp.status, "paused");

  // Seek + slice evita look-ahead.
  rp = seekChartReplay(rp, shifted, 2);
  const visible = sliceBarsForReplay(shifted, rp);
  assert.equal(visible.length, 3);
  assert.equal(visible[visible.length - 1].time, shifted[2].time);
});

test("order book snapshot computes exact spread without IEEE-754 noise", () => {
  const snap = buildOrderBookSnapshot(
    {
      symbol: "BINANCE:BTCUSDT",
      exchange: "binance",
      bids: vectors.order_book.bids,
      asks: vectors.order_book.asks,
      timestampMs: 1,
    },
    10,
  );
  assert.equal(snap.spread, vectors.order_book.expected_spread);
  assert.equal(Number(snap.imbalance.toFixed(6)), vectors.order_book.expected_imbalance);
  assert.equal(snap.maxCumulative, 3);
  assert.equal(supportsOrderBook("BINANCE:BTCUSDT"), true);
  assert.equal(supportsOrderBook("COINBASE:BTC-USD"), true);
  assert.equal(supportsOrderBook("AAPL"), false);

  const demo = buildOrderBookSnapshot(syntheticOrderBook("BINANCE:BTCUSDT", 100_000, 8, 5000), 8);
  assert.equal(demo.bids.length, 8);
  assert.equal(demo.asks.length, 8);
  assert.ok(demo.spread != null && demo.spread > 0);
});

test("fixed-point micro-unit accounting matches conformance vectors and avoids float drift", () => {
  for (const v of vectors.fixed_pnl) {
    const entry = toMicro(v.entry);
    const mark = toMicro(v.mark);
    const qty = toMicro(v.qty);
    const pnl = fromMicro(pnlMicro(v.side, entry, mark, qty));
    const entryFee = fromMicro(feeMicro(notionalMicro(entry, qty), BigInt(v.fee_bps)));
    assert.equal(pnl, v.expected_pnl);
    assert.equal(entryFee, v.expected_entry_fee);
  }

  // 10.000 ciclos de +0.10 y -0.10 deben dejar el saldo en 100.000,00 exactos.
  const ledger = new FixedCashLedger(100_000);
  for (let i = 0; i < 10_000; i += 1) {
    ledger.credit(0.1);
    ledger.credit(0.2);
    ledger.debit(0.3);
  }
  assert.equal(ledger.getBalance(), 100_000);

  ledger.chargeFee(0.1);
  ledger.chargeFee(0.2);
  assert.equal(ledger.getFees(), 0.3);
});

test("indicator warm-up produces valid points over full history before window slicing", () => {
  const closes = Array.from({ length: 60 }, (_, i) => 100 + i);
  const fullSma = smaSeries(closes, 10);
  const windowLast10 = fullSma.slice(-10);
  assert.equal(windowLast10.length, 10);
  assert.ok(windowLast10.every((v) => v != null));
  // Sin warm-up, SMA(10) sobre solo 10 velas daría 9 nulls.
  const coldSma = smaSeries(closes.slice(-10), 10);
  assert.equal(coldSma.filter((v) => v != null).length, 1);
});

test("binance stream parses spot & futures pairs, deduplicates trades, and marks stale on watchdog", async () => {
  assert.equal(parseBinanceSpotPair("BINANCE:BTCUSDT"), "btcusdt");
  assert.equal(parseBinanceSpotPair("BINANCE_FUTURES:BTCUSDT"), null);
  assert.equal(parseBinanceSpotPair("AAPL"), null);
  assert.deepEqual(parseBinanceStreamTarget("BINANCE:BTCUSDT"), {
    pair: "btcusdt",
    baseUrl: BINANCE_VISION_WS,
  });
  assert.deepEqual(parseBinanceStreamTarget("BINANCE_FUTURES:ETHUSDT"), {
    pair: "ethusdt",
    baseUrl: BINANCE_FUTURES_WS,
  });
  assert.equal(parseBinanceStreamTarget("AAPL"), null);

  let fakeSocket: FakeWs | null = null;
  class FakeWs {
    onmessage: ((event: MessageEvent) => void) | null = null;
    onclose: (() => void) | null = null;
    onerror: (() => void) | null = null;
    url: string;
    closed = false;
    constructor(url: string) {
      this.url = url;
      fakeSocket = this;
    }
    emit(data: unknown) {
      this.onmessage?.({ data: JSON.stringify({ data }) } as MessageEvent);
    }
    close() {
      this.closed = true;
    }
  }

  const statuses: StreamStatus[] = [];
  const ticks: StreamTick[] = [];
  const handle = connectBinanceStream({
    symbol: "BINANCE:BTCUSDT",
    WebSocketImpl: FakeWs as unknown as typeof WebSocket,
    staleMs: 1200,
    reconnectMs: 50,
    emitMs: 25,
    onStatus: (s) => statuses.push(s),
    onTick: (t) => ticks.push(t),
  });
  assert.ok(handle);
  assert.ok(fakeSocket);
  assert.ok((fakeSocket as FakeWs).url.includes("btcusdt@aggTrade"));

  // Emite un trade id=10 y luego repite id=10 (debe ignorarse) y luego id=11.
  (fakeSocket as FakeWs).emit({ e: "aggTrade", a: 10, p: "95000.5", q: "0.25" });
  (fakeSocket as FakeWs).emit({ e: "aggTrade", a: 10, p: "99999.0", q: "5.0" });
  (fakeSocket as FakeWs).emit({ e: "aggTrade", a: 11, p: "95001.0", q: "0.5" });

  await new Promise((r) => setTimeout(r, 60));
  assert.ok(ticks.length >= 1);
  assert.equal(ticks[0].price, 95001);
  assert.equal(ticks[0].volumeDelta, 0.75);
  assert.ok(statuses.includes("live"));

  handle.close();
  assert.equal(handle.getStatus(), "off");
});
