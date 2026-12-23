import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { LAB_TEMPLATES, getLabTemplate, type LabTemplate } from "../../src/lib/lab/templates.ts";
import { describeStrategy, runLab } from "../../src/lib/lab/engine/index.ts";
import type { LabBars, LabExecution, LabRunInput } from "../../src/lib/lab/engine/types.ts";

const SLOW = { timeout: 120_000 };

function sha256Hex(text: string): string {
  return createHash("sha256").update(Buffer.from(text, "utf8")).digest("hex");
}

function strategyDir(template: LabTemplate): string {
  return join(process.cwd(), "lab", "strategies", template.id);
}

/* ---------------------- Datos sintéticos ---------------------- */

const HOUR = 3600;
const BASE_TIME = 1_700_000_000;

/**
 * 300 velas horarias deterministas: tendencia con retrocesos marcados y una
 * oscilación suave para que crucen las EMAs, el RSI salga de sobreventa y el
 * cierre rompa máximos/mínimos previos. OHLC coherente, sin huecos.
 */
function syntheticBars(count = 300): LabBars {
  const anchors: Array<[number, number]> = [
    [0, 100],
    [60, 132],
    [90, 108],
    [150, 175],
    [182, 134],
    [242, 212],
    [270, 170],
    [count - 1, 228],
  ];
  const t: number[] = [];
  const o: number[] = [];
  const h: number[] = [];
  const l: number[] = [];
  const c: number[] = [];
  const v: number[] = [];
  let previousClose = 100;
  for (let i = 0; i < count; i += 1) {
    let segment = 0;
    while (segment < anchors.length - 2 && i > anchors[segment + 1][0]) segment += 1;
    const [i0, p0] = anchors[segment];
    const [i1, p1] = anchors[segment + 1];
    const ratio = i1 === i0 ? 0 : (i - i0) / (i1 - i0);
    const base = p0 + (p1 - p0) * ratio;
    const wiggle = 0.009 * Math.sin(i * 0.8) + 0.005 * Math.cos(i * 1.9);
    const close = base * (1 + wiggle);
    const open = i === 0 ? close * 0.999 : previousClose;
    const wick = Math.max(0.05, close * 0.006 + 0.04 * Math.abs(Math.sin(i * 1.3)));
    const high = Math.max(open, close) + wick;
    const low = Math.min(open, close) - wick;
    t.push(BASE_TIME + i * HOUR);
    o.push(open);
    h.push(high);
    l.push(low);
    c.push(close);
    v.push(1000 + 200 * Math.abs(Math.sin(i * 0.37)));
    previousClose = close;
  }
  return { t, o, h, l, c, v };
}

function executionFor(template: LabTemplate): LabExecution {
  return {
    initialCapital: 10_000,
    commissionBps: 5,
    halfSpreadBps: 1,
    slippageBps: 2,
    sizing: { type: "risk", riskPct: 1 },
    safetyStop: template.safetyStop,
    maxDrawdownPercent: template.maxDrawdownPercent,
    fillTiming: "next_open",
    allowedSide: "long",
  };
}

/* ---------------------- 1. Coherencia de archivos ---------------------- */

test("las plantillas coinciden con lab/strategies: fuente, params y sha256", () => {
  assert.equal(LAB_TEMPLATES.length, 3);
  assert.equal(getLabTemplate("cruce-emas-2atr")?.family, "cruce-emas");
  assert.equal(getLabTemplate("rsi-reversion")?.family, "reversion");
  assert.equal(getLabTemplate("donchian-ruptura")?.family, "ruptura");
  assert.equal(getLabTemplate("no-existe"), undefined);

  const ids = new Set<string>();
  for (const template of LAB_TEMPLATES) {
    assert.ok(!ids.has(template.id), `id duplicado: ${template.id}`);
    ids.add(template.id);
    assert.equal(getLabTemplate(template.id), template);

    const dir = strategyDir(template);
    const wrun = readFileSync(join(dir, "strategy.wrun.ts"), "utf8");
    assert.equal(wrun, template.source, `${template.id}: strategy.wrun.ts debe ser el texto exacto de source`);
    assert.ok(wrun.startsWith("//@lang=wrun-ts"), `${template.id}: falta el marcador //@lang=wrun-ts`);
    assert.ok(!/\bstrategy\s*\(/.test(wrun), `${template.id}: no debe declarar strategy(...)`);
    assert.ok(!/\bstrategy\.short\b/.test(wrun), `${template.id}: solo largo, sin strategy.short`);

    const described = describeStrategy(template.source);
    assert.equal(described.hasStrategy, false, `${template.id}: el motor impone la ejecución`);
    assert.deepEqual(
      described.params.map((param) => param.name),
      template.params.map((param) => param.name),
      `${template.id}: nombres de parámetros`,
    );
    template.params.forEach((param, index) => {
      const declared = described.params[index];
      assert.equal(declared.default, param.value, `${template.id}/${param.name}: valor por defecto`);
      assert.equal(declared.min, param.min, `${template.id}/${param.name}: min`);
      assert.equal(declared.max, param.max, `${template.id}/${param.name}: max`);
      assert.ok(param.value >= param.min && param.value <= param.max, `${template.id}/${param.name}: rango`);
    });

    const strategy = JSON.parse(readFileSync(join(dir, "strategy.json"), "utf8")) as {
      schemaVersion: number;
      id: string;
      name: string;
      version: string;
      family: string;
      hypothesisId: string;
      execution: { safetyStop: LabTemplate["safetyStop"]; allowedSide: string; maxDrawdownPercent: number };
      params: { default: Record<string, number> };
      code: { file: string; sha256: string };
      ruleset: string;
    };
    assert.equal(strategy.schemaVersion, 1);
    assert.equal(strategy.id, template.id);
    assert.equal(strategy.name, template.name);
    assert.equal(strategy.version, template.version);
    assert.equal(strategy.family, template.family);
    assert.equal(strategy.hypothesisId, template.hypothesisId);
    assert.equal(strategy.ruleset, "lab-rules-v1");
    assert.equal(strategy.code.file, "strategy.wrun.ts");
    assert.equal(strategy.code.sha256, sha256Hex(wrun), `${template.id}: sha256 de strategy.json`);
    assert.deepEqual(strategy.execution.safetyStop, template.safetyStop);
    assert.equal(strategy.execution.allowedSide, "long");
    assert.equal(strategy.execution.maxDrawdownPercent, 20);
    assert.deepEqual(
      strategy.params.default,
      Object.fromEntries(template.params.map((param) => [param.name, param.value])),
    );

    const changelog = readFileSync(join(dir, "CHANGELOG.md"), "utf8");
    assert.ok(changelog.includes("## 0.1.0 — versión inicial"), `${template.id}: CHANGELOG`);
  }
});

/* ---------------------- 2. Ejecución real sobre 300 velas ---------------------- */

test("las plantillas compilan, terminan, operan y nunca abren cortos en 300 velas sintéticas", SLOW, async (t) => {
  const withTrades: string[] = [];

  for (const template of LAB_TEMPLATES) {
    const bars = syntheticBars(300);
    const params = Object.fromEntries(template.params.map((param) => [param.name, param.value]));
    const input: LabRunInput = {
      schemaVersion: 1,
      strategy: { id: template.id, version: template.version, source: template.source, params },
      bars,
      execution: executionFor(template),
      tradeFromBar: 0,
    };

    const run = await runLab(input);

    assert.equal(run.schemaVersion, 1);
    assert.equal(run.engineVersion, "0.1.0");
    assert.equal(run.equity.length, 300, `${template.id}: curva de capital completa`);
    assert.equal(run.drawdownPct.length, 300, `${template.id}: drawdown completo`);
    assert.ok(
      run.events.some((event) => event.kind === "end"),
      `${template.id}: debe emitir un evento end`,
    );
    assert.ok(run.metrics.status !== "halted", `${template.id}: no debe detenerse por ruina`);

    // Solo largo: ninguna operación corta, ningún fill de venta de entrada ni
    // bloqueo por corto.
    for (const trade of run.trades) {
      assert.equal(trade.side, "long", `${template.id}: operación no larga`);
      assert.ok(trade.qty > 0, `${template.id}: cantidad positiva`);
      assert.ok(trade.riskAmount > 0, `${template.id}: riesgo positivo`);
    }
    for (const fill of run.fills) {
      if (fill.kind === "entry") assert.equal(fill.side, "buy", `${template.id}: entrada comprada`);
      if (fill.kind === "exit") assert.equal(fill.side, "sell", `${template.id}: salida vendida`);
    }
    for (const event of run.events) {
      if (event.kind === "signal" || event.kind === "entry") {
        assert.equal(event.side, "long", `${template.id}: señal/entrada larga`);
      }
      if (event.kind === "blocked") {
        assert.notEqual(event.reason, "short", `${template.id}: no debe intentar cortos`);
      }
    }

    if (run.trades.length >= 1) withTrades.push(template.id);
    t.diagnostic(`${template.id}: ${run.trades.length} operaciones, ${run.flags.join(",") || "sin flags"}`);
  }

  assert.ok(
    withTrades.length >= 2,
    `al menos 2 de 3 plantillas deben operar; operaron: ${withTrades.join(", ") || "ninguna"}`,
  );
});
