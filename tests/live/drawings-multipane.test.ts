import assert from "node:assert/strict";
import test from "node:test";
import { drawingPriceAt } from "../../src/lib/alerts";
import {
  classifyDivergence,
  drawingPointCount,
  isDragOrClickLineKind,
  isDrawingKind,
  sanitizeDrawings,
} from "../../src/lib/drawings";
import { draftDrawing } from "../../src/lib/drawingsPrimitive";

test("linear_pencil and divergence are valid 2-point drag-or-click tools", () => {
  assert.equal(isDrawingKind("linear_pencil"), true);
  assert.equal(isDrawingKind("divergence"), true);
  assert.equal(drawingPointCount("linear_pencil"), 2);
  assert.equal(drawingPointCount("divergence"), 2);
  assert.equal(isDragOrClickLineKind("linear_pencil"), true);
  assert.equal(isDragOrClickLineKind("divergence"), true);
  assert.equal(isDragOrClickLineKind("trend"), false);
});

test("classifyDivergence detects regular, hidden, and confirmation states", () => {
  // Regular bullish: lower low in price, higher low in oscillator (lowSide = true)
  const bull = classifyDivergence({
    price1: 100,
    price2: 92,
    osc1: 28,
    osc2: 36,
    lowSide: true,
  });
  assert.equal(bull.kind, "bullish");
  assert.equal(bull.dashed, false);

  // Regular bearish: higher high in price, lower high in oscillator (lowSide = false)
  const bear = classifyDivergence({
    price1: 100,
    price2: 112,
    osc1: 74,
    osc2: 65,
    lowSide: false,
  });
  assert.equal(bear.kind, "bearish");
  assert.equal(bear.dashed, false);

  // Hidden bullish: higher low in price, lower low in oscillator (lowSide = true)
  const hBull = classifyDivergence({
    price1: 90,
    price2: 96,
    osc1: 35,
    osc2: 26,
    lowSide: true,
  });
  assert.equal(hBull.kind, "hidden_bullish");
  assert.equal(hBull.dashed, true);

  // Hidden bearish: lower high in price, higher high in oscillator (lowSide = false)
  const hBear = classifyDivergence({
    price1: 120,
    price2: 112,
    osc1: 62,
    osc2: 72,
    lowSide: false,
  });
  assert.equal(hBear.kind, "hidden_bearish");
  assert.equal(hBear.dashed, true);

  // Confirmation: same direction
  const conf = classifyDivergence({
    price1: 100,
    price2: 108,
    osc1: 40,
    osc2: 55,
    lowSide: true,
  });
  assert.equal(conf.kind, "convergence");
  assert.equal(conf.dashed, true);
});

test("sanitizeDrawings preserves pane and pairId and strips invalid values", () => {
  const sanitized = sanitizeDrawings([
    {
      id: "d1",
      kind: "divergence",
      color: "#22C55E",
      text: "Div. Alcista",
      pane: "ind_lpwn_1",
      pairId: "div_abc",
      points: [
        { time: "2026-12-01", price: 0.0003 },
        { time: "2026-12-10", price: 0.0004 },
      ],
    },
    {
      id: "d2",
      kind: "linear_pencil",
      color: "#3B82F6",
      pane: "main",
      pairId: "   ",
      points: [
        { time: "2026-12-01", price: 0.003 },
        { time: "2026-12-10", price: 0.004 },
      ],
    },
  ]);

  assert.equal(sanitized.length, 2);
  assert.equal(sanitized[0].pane, "ind_lpwn_1");
  assert.equal(sanitized[0].pairId, "div_abc");
  assert.equal(sanitized[1].pane, undefined);
  assert.equal(sanitized[1].pairId, undefined);
});

test("draftDrawing propagates pane ownership", () => {
  const draft = draftDrawing({
    kind: "linear_pencil",
    color: "#3B82F6",
    pane: "ind_rsi_1",
    points: [{ time: "2026-12-01", price: 32 }],
    cursor: { time: "2026-12-05", price: 48 },
  });
  assert.ok(draft);
  assert.equal(draft.pane, "ind_rsi_1");
  assert.equal(draft.points.length, 2);
});

test("drawingPriceAt ignores sub-pane drawings and divergence lines", () => {
  const now = Date.UTC(2026, 11, 5);
  assert.equal(
    drawingPriceAt(
      {
        id: "sub",
        kind: "horizontal",
        color: "#3B82F6",
        pane: "ind_lpwn_1",
        points: [{ time: "2026-12-01", price: 0.0005 }],
      },
      now,
    ),
    null,
  );
  assert.equal(
    drawingPriceAt(
      {
        id: "div",
        kind: "divergence",
        color: "#22C55E",
        points: [
          { time: "2026-12-01", price: 100 },
          { time: "2026-12-10", price: 90 },
        ],
      },
      now,
    ),
    null,
  );
  const price = drawingPriceAt(
    {
      id: "lp",
      kind: "linear_pencil",
      color: "#3B82F6",
      points: [
        { time: "2026-12-01", price: 100 },
        { time: "2026-12-09", price: 108 },
      ],
    },
    Date.UTC(2026, 11, 5),
  );
  assert.equal(price, 104);
});
