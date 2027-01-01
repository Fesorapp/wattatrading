/// <reference types="node" />
import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_DIVERGENCE_CONFIG,
  buildDivergences,
  type DivergenceConfig,
} from "../../src/lib/divergenceEngine.ts";
import type { ChartBar } from "../../src/lib/chartTime.ts";

const T0 = 1_700_000_000;

function makeBars(
  closes: number[],
  opts?: {
    wickAt?: Record<number, { high?: number; low?: number }>;
    volumeAt?: (i: number, prevClose: number, close: number) => number;
  },
): ChartBar[] {
  const bars: ChartBar[] = [];
  for (let i = 0; i < closes.length; i += 1) {
    const close = closes[i];
    const open = i > 0 ? closes[i - 1] : close;
    const baseHigh = Math.max(open, close) + 0.4;
    const baseLow = Math.min(open, close) - 0.4;
    const wick = opts?.wickAt?.[i];
    const volume = opts?.volumeAt ? opts.volumeAt(i, open, close) : 1000;
    bars.push({
      time: (T0 + i * 3600) as unknown as ChartBar["time"],
      raw: T0 + i * 3600,
      open,
      high: wick?.high != null ? Math.max(baseHigh, wick.high) : baseHigh,
      low: wick?.low != null ? Math.min(baseLow, wick.low) : baseLow,
      close,
      volume,
    });
  }
  return bars;
}

function cfg(overrides: Partial<DivergenceConfig> = {}): DivergenceConfig {
  return {
    ...DEFAULT_DIVERGENCE_CONFIG,
    minScore: 0,
    leftBars: 2,
    rightBars: 2,
    minBars: 5,
    maxBars: 50,
    ...overrides,
  };
}

/** Construye una serie con divergencia regular bajista clara (HH en precio, LH en RSI). */
function buildRegularBearishCloses(): number[] {
  const closes: number[] = [];
  // Calentamiento lateral
  for (let i = 0; i < 20; i += 1) closes.push(100 + Math.sin(i * 0.5) * 0.5);
  // Impulso 1 explosivo (RSI muy alto)
  const leg1 = [101, 103, 106, 110, 115, 121, 126, 129, 130];
  closes.push(...leg1);
  // Retroceso moderado
  const pb = [126, 122, 119, 117, 118, 120];
  closes.push(...pb);
  // Impulso 2 más lento pero logra Higher High en cierre (133 > 130), RSI hará Lower High
  const leg2 = [121.5, 123, 124.2, 125.5, 126.8, 128, 129.2, 130.5, 131.6, 132.4, 133];
  closes.push(...leg2);
  // Caída posterior para confirmar pivote y potencial CHoCH
  const drop = [131.2, 129.5, 127.8, 125, 121, 116, 114];
  closes.push(...drop);
  return closes;
}

/** Construye una serie con divergencia regular alcista clara (LL en precio, HL en RSI). */
function buildRegularBullishCloses(): number[] {
  const closes: number[] = [];
  for (let i = 0; i < 20; i += 1) closes.push(120 + Math.cos(i * 0.5) * 0.5);
  // Caída 1 fuerte (RSI muy bajo)
  const leg1 = [119, 116, 112, 107, 102, 97, 93, 91, 90];
  closes.push(...leg1);
  // Rebote
  const bounce = [93, 96, 99, 101, 100, 98.5];
  closes.push(...bounce);
  // Caída 2 lenta a nuevo Lower Low (87 < 90), RSI más alto
  const leg2 = [97, 95.8, 94.6, 93.4, 92.2, 91.2, 90.2, 89.2, 88.3, 87.6, 87];
  closes.push(...leg2);
  // Recuperación para confirmar pivote
  const up = [88.5, 90.2, 92.5, 96, 100, 103, 105];
  closes.push(...up);
  return closes;
}

test("detecta divergencia regular bajista con narrativa, niveles y checklist de 8 puntos", () => {
  const closes = buildRegularBearishCloses();
  const bars = makeBars(closes, {
    // Mecha que barre el máximo del primer pico (130.4) en el segundo pico
    wickAt: { 45: { high: 134.5 } },
  });
  const res = buildDivergences(
    bars,
    cfg({
      useRsi: true,
      useMacdHist: true,
      useObv: false,
      showHidden: false,
      showExaggerated: false,
    }),
  );
  const bear = res.signals.find((s) => s.type === "regular" && s.direction === "bearish");
  assert.ok(bear, "debe detectar divergencia regular bajista");
  assert.ok(bear.score >= 40 && bear.score <= 100);
  assert.equal(bear.checklist.length, 8);
  assert.ok(bear.why.length > 20);
  assert.ok(bear.how.length > 20);
  assert.ok(bear.levels.stopPrice > bear.p2Price);
  assert.ok(bear.levels.tp1Price < bear.levels.triggerPrice);
  assert.ok(bear.confirmedAt <= bars.length - 1);
});

test("detecta divergencia regular alcista y confirma niveles defensivos", () => {
  const closes = buildRegularBullishCloses();
  const bars = makeBars(closes);
  const res = buildDivergences(
    bars,
    cfg({
      useRsi: true,
      useMacdHist: false,
      useObv: false,
      showHidden: false,
      showExaggerated: false,
    }),
  );
  const bull = res.signals.find((s) => s.type === "regular" && s.direction === "bullish");
  assert.ok(bull, "debe detectar divergencia regular alcista");
  assert.ok(bull.p2Price < bull.p1Price, "LL en precio");
  assert.ok(bull.oscillators[0].p2Value > bull.oscillators[0].p1Value, "HL en RSI");
  assert.ok(bull.levels.stopPrice < bull.p2Price);
  assert.ok(bull.levels.tp1Price > bull.levels.triggerPrice);
  assert.ok(["confirmed", "triggered"].includes(bull.state));
});

test("causalidad estricta: antes de p2 + rightBars NO es confirmada, solo en formación", () => {
  const closes = buildRegularBearishCloses();
  // Cortar exactamente en el segundo pico (índice 45 = 20 + 9 + 6 + 11 - 1 = 45)
  const cut = closes.slice(0, 46);
  const bars = makeBars(cut);
  const res = buildDivergences(
    bars,
    cfg({
      rightBars: 3,
      useRsi: true,
      useMacdHist: false,
      useObv: false,
      showForming: true,
    }),
  );
  const atLive = res.signals.filter((s) => s.p2Index >= cut.length - 3);
  for (const sig of atLive) {
    assert.equal(sig.state, "forming", "una señal dentro de las últimas rightBars no puede estar confirmada");
    assert.ok(sig.warnings.some((w) => w.toLowerCase().includes("en formación")));
  }
  const forming = res.signals.find((s) => s.state === "forming" && s.direction === "bearish");
  assert.ok(forming, "debe marcar la divergencia bajista en formación en la vela viva");
});

test("detecta divergencia oculta alcista y aplica proyección Cardwell en TP2", () => {
  const closes: number[] = [];
  // Tendencia alcista previa con calentamiento
  for (let i = 0; i < 20; i += 1) closes.push(100 + i * 0.4);
  // Pequeño retroceso suave P1 (sostiene RSI alto ~50-55)
  closes.push(107.6, 107.2, 106.8, 106.5, 107.5, 109, 111, 113, 114.5, 115.2);
  // Retroceso brusco P2 que hunde el RSI por debajo de P1 pero mantiene HL en precio (108.5 > 106.5)
  closes.push(113.5, 111.5, 109.8, 108.5, 109.6, 111.2, 113, 115, 116.5);
  const bars = makeBars(closes);
  const res = buildDivergences(
    bars,
    cfg({
      useRsi: true,
      useMacdHist: false,
      useObv: false,
      showRegular: false,
      showExaggerated: false,
      showHidden: true,
      minRsiDelta: 1,
    }),
  );
  const hid = res.signals.find((s) => s.type === "hidden" && s.direction === "bullish");
  assert.ok(hid, "debe detectar divergencia oculta alcista");
  assert.ok(hid.p2Price > hid.p1Price, "HL en precio");
  assert.ok(hid.oscillators[0].p2Value < hid.oscillators[0].p1Value, "LL en RSI");
  assert.ok(hid.levels.tp2Price > hid.p2Price, "TP2 Cardwell proyectado al alza");
});

test("detecta divergencia exagerada (doble techo plano) dentro de tolerancia ATR", () => {
  const closes: number[] = [];
  for (let i = 0; i < 20; i += 1) closes.push(100 + Math.sin(i * 0.5) * 0.5);
  // Primer pico fuerte en 120
  closes.push(102, 106, 111, 116, 119.5, 120);
  // Retroceso
  closes.push(116, 112, 110, 112, 114, 115.5);
  // Segundo pico plano prácticamente igual (120.05) con menos impulso
  closes.push(116.5, 117.4, 118.2, 119.0, 119.6, 120.05);
  // Caída posterior
  closes.push(118.5, 116.5, 114.5, 112.5);
  const bars = makeBars(closes);
  const res = buildDivergences(
    bars,
    cfg({
      useRsi: true,
      useMacdHist: false,
      useObv: false,
      showRegular: false,
      showHidden: false,
      showExaggerated: true,
      exagAtrTol: 0.3,
    }),
  );
  const ex = res.signals.find((s) => s.type === "exaggerated" && s.direction === "bearish");
  assert.ok(ex, "debe detectar divergencia exagerada bajista en doble techo plano");
});

test("maneja activos sin volumen sin fallar (omite OBV/CVD/MFI limpiamente)", () => {
  const closes = buildRegularBearishCloses();
  const bars = makeBars(closes, { volumeAt: () => 0 });
  const res = buildDivergences(
    bars,
    cfg({
      useRsi: false,
      useMacdHist: false,
      useObv: true,
      useCvd: true,
      useMfi: true,
    }),
  );
  // Debe caer a RSI como respaldo sin lanzar excepciones
  assert.ok(Array.isArray(res.signals));
  assert.ok(res.signals.every((s) => Number.isFinite(s.score)));
});

test("agrupa confluencia multi-oscilador en una sola señal de mayor puntuación", () => {
  // Calentamiento suficiente (> 35 velas) para que MACD Hist (12/26/9) esté activo en P1
  const closes: number[] = [];
  for (let i = 0; i < 40; i += 1) closes.push(100 + Math.sin(i * 0.4) * 0.5);
  // Impulso 1 explosivo (40..48)
  closes.push(101, 103, 106, 110, 115, 121, 126, 129, 130);
  // Retroceso (49..54)
  closes.push(126, 122, 119, 117, 118, 120);
  // Impulso 2 lento pero HH en precio (55..65)
  closes.push(121.5, 123, 124.2, 125.5, 126.8, 128, 129.2, 130.5, 131.6, 132.4, 133);
  // Caída posterior para confirmar pivote
  closes.push(131.2, 129.5, 127.8, 125, 121, 116, 114);
  const bars = makeBars(closes, {
    // Volumen alto en impulso 1 y venta fuerte en retroceso, bajo volumen en impulso 2
    volumeAt: (i) =>
      i >= 40 && i <= 48 ? 6000 : i >= 49 && i <= 52 ? 5000 : i >= 55 && i <= 65 ? 600 : 1200,
  });
  const multi = buildDivergences(
    bars,
    cfg({
      useRsi: true,
      useMacdHist: true,
      useObv: true,
      showHidden: false,
      showExaggerated: false,
    }),
  );
  const bear = multi.signals.find((s) => s.type === "regular" && s.direction === "bearish");
  assert.ok(bear, "debe detectar la señal agrupada");
  assert.ok(bear.oscillators.length >= 2, `esperaba >=2 osciladores, obtuvo ${bear.oscillators.length}`);
});

test("detecta régimen de mercado, saturación y filtra por puntuación mínima", () => {
  const closes = buildRegularBearishCloses();
  const bars = makeBars(closes);
  const all = buildDivergences(bars, cfg({ minScore: 0 }));
  const strict = buildDivergences(bars, cfg({ minScore: 80 }));
  assert.ok(all.regime.rsi != null && Number.isFinite(all.regime.rsi));
  assert.ok(all.regime.atr != null && all.regime.atr > 0);
  const strictNonForming = strict.signals.filter((s) => s.state !== "forming");
  assert.ok(strictNonForming.every((s) => s.score >= 80));
  assert.ok(strict.confirmedCount + strict.triggeredCount <= all.confirmedCount + all.triggeredCount);
});

test("ID estable para señales en formación y texto exacto de velas restantes", () => {
  const closes = buildRegularBearishCloses();
  // Cortar en el segundo pico (índice 45) con rightBars=3
  const bars1 = makeBars(closes.slice(0, 46));
  const bars2 = makeBars([...closes.slice(0, 46), 132.7]); // 1 vela después, aún faltan 2
  const r1 = buildDivergences(
    bars1,
    cfg({ rightBars: 3, useRsi: true, useMacdHist: false, useObv: false, showForming: true }),
  );
  const r2 = buildDivergences(
    bars2,
    cfg({ rightBars: 3, useRsi: true, useMacdHist: false, useObv: false, showForming: true }),
  );
  const f1 = r1.signals.find((s) => s.state === "forming" && s.direction === "bearish");
  const f2 = r2.signals.find((s) => s.state === "forming" && s.direction === "bearish");
  assert.ok(f1 && f2, "ambos cortes deben mantener la señal en formación");
  assert.equal(f1.id, f2.id, "el ID de una señal en formación debe mantenerse estable en vivo");
  assert.ok(f1.how.includes("3 velas"), `esperaba '3 velas' en: ${f1.how}`);
  assert.ok(f2.how.includes("2 velas"), `esperaba '2 velas' en: ${f2.how}`);
});

test("regla de Elder en MACD Hist exige extremos en el lado correcto del cero", () => {
  const closes: number[] = [];
  for (let i = 0; i < 40; i += 1) closes.push(100 + Math.sin(i * 0.35) * 0.4);
  // Impulso 1 fuerte (hist > 0), retroceso profundo (hist < 0), impulso 2 menor pero HH (hist > 0 menor)
  closes.push(102, 105, 109, 114, 119, 123, 126, 127);
  closes.push(123, 119, 115, 113, 112, 113, 115, 117);
  closes.push(119, 121, 123, 124.8, 126.4, 127.8, 129);
  closes.push(127, 124.5, 121, 118, 115);
  const bars = makeBars(closes);
  const res = buildDivergences(
    bars,
    cfg({
      useRsi: false,
      useMacdHist: true,
      useObv: false,
      requireElderZeroCross: true,
      showHidden: false,
      showExaggerated: false,
    }),
  );
  const bear = res.signals.find((s) => s.type === "regular" && s.direction === "bearish");
  assert.ok(bear, "debe aceptar divergencia MACD Hist bajista con cruce real por debajo de 0");
  const mh = bear.oscillators.find((o) => o.id === "macd_hist");
  assert.ok(mh && mh.elderZeroCross && mh.p1Value > 0 && mh.p2Value > 0);
});

test("invarianza causal de minScore: un gatillo futuro no resucita una señal descartada", () => {
  const closes = buildRegularBearishCloses();
  const bars = makeBars(closes);
  // Primero obtener el score causal exacto en confirmedAt
  const base = buildDivergences(
    bars,
    cfg({ minScore: 0, useRsi: true, useMacdHist: false, useObv: false, showHidden: false, showExaggerated: false }),
  );
  const sigFull = base.signals.find((s) => s.type === "regular" && s.direction === "bearish");
  assert.ok(sigFull, "debe existir señal base");
  const prefix = buildDivergences(
    bars.slice(0, sigFull.confirmedAt + 1),
    cfg({ minScore: 0, useRsi: true, useMacdHist: false, useObv: false, showHidden: false, showExaggerated: false }),
  );
  const sigPrefix = prefix.signals.find((s) => s.type === "regular" && s.direction === "bearish");
  assert.ok(sigPrefix, "debe existir señal en el prefijo causal");
  // Si exigimos un minScore justo por encima del score en confirmedAt, tampoco debe aparecer en el futuro
  const cutoff = sigPrefix.score + 2;
  const filteredFull = buildDivergences(
    bars,
    cfg({ minScore: cutoff, useRsi: true, useMacdHist: false, useObv: false, showHidden: false, showExaggerated: false }),
  );
  assert.equal(
    filteredFull.signals.find((s) => s.id === sigFull.id),
    undefined,
    "minScore debe evaluarse con el score causal en confirmedAt, sin bono futuro de gatillo",
  );
});

test("casos borde: pocas velas, velas planas/doji, micro-precios < 0.001 y showExaggerated=false", () => {
  // 1. Menos de 25 velas => vacío seguro
  const shortRes = buildDivergences(makeBars([100, 101, 102, 101, 100]), cfg());
  assert.equal(shortRes.signals.length, 0);

  // 2. Velas planas (high === low) con CVD y MFI no producen NaN
  const flatBars: ChartBar[] = Array.from({ length: 40 }, (_, i) => ({
    time: (T0 + i * 3600) as unknown as ChartBar["time"],
    raw: T0 + i * 3600,
    open: 50,
    high: 50,
    low: 50,
    close: 50,
    volume: 1000,
  }));
  const flatRes = buildDivergences(flatBars, cfg({ useCvd: true, useMfi: true }));
  assert.equal(flatRes.signals.length, 0);

  // 3. Micro-precios < 0.001 conservan decimales significativos
  const microCloses = buildRegularBearishCloses().map((v) => v * 0.000001);
  const microBars: ChartBar[] = microCloses.map((c, i) => {
    const o = i > 0 ? microCloses[i - 1] : c;
    return {
      time: (T0 + i * 3600) as unknown as ChartBar["time"],
      raw: T0 + i * 3600,
      open: o,
      high: Math.max(o, c) * 1.004,
      low: Math.min(o, c) * 0.996,
      close: c,
      volume: 1000,
    };
  });
  const microRes = buildDivergences(
    microBars,
    cfg({ useRsi: true, useMacdHist: false, useObv: false, showHidden: false, showExaggerated: false }),
  );
  const microSig = microRes.signals.find((s) => s.type === "regular" && s.direction === "bearish");
  assert.ok(microSig, "debe detectar señal en micro-precios");
  assert.ok(microSig.levels.stopPrice > microSig.p2Price);
  assert.ok(microSig.levels.tp2Price < microSig.levels.tp1Price);

  // 4. showExaggerated=false permite clasificar como regular un HH leve dentro de exagTol
  const closes = buildRegularBearishCloses();
  const bars = makeBars(closes);
  const noExag = buildDivergences(
    bars,
    cfg({
      useRsi: true,
      useMacdHist: false,
      useObv: false,
      showRegular: true,
      showHidden: false,
      showExaggerated: false,
      exagAtrTol: 5, // tolerancia enorme: sin el fix habría descartado la regular
    }),
  );
  assert.ok(
    noExag.signals.some((s) => s.type === "regular" && s.direction === "bearish"),
    "con showExaggerated=false no debe descartar divergencias regulares",
  );
});
