/// <reference types="node" />
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildSweepPlan,
  defaultSweepValuesText,
  LAB_SWEEP_MAX_COMBINATIONS,
  parseSweepValues,
} from "../../src/lib/lab/sweep.ts";
import { getLabTemplate } from "../../src/lib/lab/templates.ts";

const template = getLabTemplate("cruce-emas-2atr")!;
const rapida = template.params.find((param) => param.name === "rapida")!;
const lenta = template.params.find((param) => param.name === "lenta")!;

test("parseSweepValues acepta listas, ordena y quita duplicados", () => {
  const parsed = parseSweepValues(rapida, "30, 20 20; 25");
  assert.equal(parsed.error, null);
  assert.deepEqual(parsed.values, [20, 25, 30]);
});

test("parseSweepValues rechaza vacío, texto, fuera de rango y pasos inválidos", () => {
  assert.match(parseSweepValues(rapida, "  ").error ?? "", /al menos un valor/);
  assert.match(parseSweepValues(rapida, "20, abc").error ?? "", /no es un número/);
  assert.match(parseSweepValues(rapida, "201").error ?? "", /entre/);
  assert.match(parseSweepValues(rapida, "20.5").error ?? "", /enteros/);
  assert.match(
    parseSweepValues(rapida, "10, 11, 12, 13, 14, 15, 16, 17, 18").error ?? "",
    /Máximo/,
  );
});

test("buildSweepPlan genera el producto cartesiano en orden estable", () => {
  const plan = buildSweepPlan(template, { rapida: 20, lenta: 50 }, { rapida: "10, 20", lenta: "40, 50" });
  assert.deepEqual(plan.errors, {});
  assert.equal(plan.combinations.length, 4);
  assert.deepEqual(
    plan.combinations.map((combo) => combo.params),
    [
      { rapida: 10, lenta: 40 },
      { rapida: 10, lenta: 50 },
      { rapida: 20, lenta: 40 },
      { rapida: 20, lenta: 50 },
    ],
  );
  assert.equal(plan.combinations[0].label, `${rapida.label} 10 · ${lenta.label} 40`);
  assert.deepEqual(plan.combinations[3].varied, { rapida: 20, lenta: 50 });
});

test("buildSweepPlan mantiene los parámetros base fuera del barrido", () => {
  const plan = buildSweepPlan(
    template,
    { rapida: 20, lenta: 50, stopAtr: 2.5 },
    { rapida: "10, 15" },
  );
  assert.equal(plan.combinations.length, 2);
  assert.equal(plan.combinations[0].params.lenta, 50);
  assert.equal(plan.combinations[0].params.stopAtr, 2.5);
});

test("buildSweepPlan informa errores por parámetro y por exceso de combinaciones", () => {
  const invalid = buildSweepPlan(template, { rapida: 20, lenta: 50 }, { rapida: "" });
  assert.match(invalid.errors.rapida ?? "", /al menos un valor/);

  const many = buildSweepPlan(template, { rapida: 20, lenta: 50 }, { rapida: "10,11,12,13,14,15", lenta: "40,41,42,43,44,45" });
  assert.match(many.errors._general ?? "", new RegExp(`máximo es ${LAB_SWEEP_MAX_COMBINATIONS}`));
  assert.equal(many.combinations.length, 0);

  assert.deepEqual(buildSweepPlan(template, { rapida: 20, lenta: 50 }, {}).combinations, []);
});

test("defaultSweepValuesText sugiere valores válidos dentro del parámetro", () => {
  const text = defaultSweepValuesText(rapida);
  const parsed = parseSweepValues(rapida, text);
  assert.equal(parsed.error, null);
  assert.ok(parsed.values.length >= 1);
  assert.ok(parsed.values.includes(20));
  for (const value of parsed.values) {
    assert.ok(value >= rapida.min && value <= rapida.max);
  }
});

test("parseSweepValues soporta comas decimales en español en pasos fraccionales sin romper listas enteras", () => {
  const donchian = getLabTemplate("donchian-ruptura")!;
  const factor = donchian.params.find((param) => param.name === "factor")!;

  const semi = parseSweepValues(factor, "1,5; 2,0");
  assert.equal(semi.error, null);
  assert.deepEqual(semi.values, [1.5, 2]);

  const spaced = parseSweepValues(factor, "1,5 2,0");
  assert.equal(spaced.error, null);
  assert.deepEqual(spaced.values, [1.5, 2]);

  const commaSpaced = parseSweepValues(factor, "1,5, 2,0");
  assert.equal(commaSpaced.error, null);
  assert.deepEqual(commaSpaced.values, [1.5, 2]);

  const dotTight = parseSweepValues(factor, "1.5,2.0,2.5");
  assert.equal(dotTight.error, null);
  assert.deepEqual(dotTight.values, [1.5, 2, 2.5]);

  const intTight = parseSweepValues(rapida, "10,20,30");
  assert.equal(intTight.error, null);
  assert.deepEqual(intTight.values, [10, 20, 30]);
});

test("buildSweepPlan exige rapida < lenta en cruce-emas-2atr", () => {
  const invalid = buildSweepPlan(template, { rapida: 20, lenta: 50 }, { rapida: "30, 50", lenta: "40, 60" });
  assert.equal(invalid.combinations.length, 0);
  assert.match(invalid.errors._general ?? "", /EMA rápida debe ser menor/);
});
