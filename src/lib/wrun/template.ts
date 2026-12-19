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
