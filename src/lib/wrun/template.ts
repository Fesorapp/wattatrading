export const WRUN_TEMPLATE = `//@lang=wrun-ts
// Cruce de medias: sintaxis TypeScript (AssemblyScript) compilada a WebAssembly,
// el mismo esquema de scripts que usa openmarket.xyz (wrun) para este subconjunto.
param("rapida", 9, { min: 1, max: 200, description: "Periodo de la EMA rapida" });
param("lenta", 21, { min: 1, max: 400, description: "Periodo de la EMA lenta" });
output("rapida", line, overlay, { color: "#3B82F6", width: 2, description: "EMA rapida" });
output("lenta", line, overlay, { color: "#F59E0B", width: 2, description: "EMA lenta" });

let fast = new Ema(9);
let slow = new Ema(21);

function onStart(): void {
  fast = new Ema(i32(p_rapida()));
  slow = new Ema(i32(p_lenta()));
}

function onBar(): void {
  const close = bar.close();
  const f = fast.update(close);
  const s = slow.update(close);
  if (isNaN(f) || isNaN(s)) return;
  out_rapida(f);
  out_lenta(s);
}
`;

export const WRUN_TEMPLATE_PINE = `//@version=5
indicator("EMA 9 / 21", overlay=true)
rapida = ta.ema(close, 9)
lenta = ta.ema(close, 21)
plot(rapida, title="EMA rapida", color=color.blue)
plot(lenta, title="EMA lenta", color=color.orange)`;

export const WRUN_STRATEGY_TEMPLATE = `//@lang=wrun-ts
// Estrategia de ejemplo: cruce de EMAs, largo y corto.
strategy({ initialCapital: 10000, qtyType: "percentOfEquity", qtyValue: 100, commissionPercent: 0.05, slippageBps: 2 });
param.int("rapida", 20, { min: 2, max: 200, description: "Periodo de la EMA rapida" });
param.int("lenta", 50, { min: 3, max: 400, description: "Periodo de la EMA lenta" });
output("rapida", line, overlay, { color: "#3B82F6", width: 2, description: "EMA rapida" });
output("lenta", line, overlay, { color: "#F59E0B", width: 2, description: "EMA lenta" });

let fast = new Ema(20);
let slow = new Ema(50);
let crossUp = new Cross();
let crossDown = new Cross();

function onStart(): void {
  fast = new Ema(i32(p_rapida()));
  slow = new Ema(i32(p_lenta()));
  crossUp = new Cross();
  crossDown = new Cross();
}

function onBar(): void {
  const close = bar.close();
  const f = fast.update(close);
  const s = slow.update(close);
  if (isNaN(f) || isNaN(s)) return;
  out_rapida(f);
  out_lenta(s);
  if (crossUp.update(f, s) == 1 && strategy.positionSize() <= 0) {
    strategy.long("Cruce").send();
  }
  if (crossDown.update(s, f) == 1 && strategy.positionSize() >= 0) {
    strategy.short("Cruce").send();
  }
}
`;
