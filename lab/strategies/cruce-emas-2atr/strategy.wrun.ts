//@lang=wrun-ts
// Cruce de EMAs solo largo: entra cuando la EMA rápida cruza al alza la
// lenta y sale cuando la cruza a la baja. El stop de seguridad (2 × ATR)
// lo aplica el motor del Laboratorio.
param.int("rapida", 20, { min: 2, max: 200, description: "Periodo de la EMA rápida" });
param.int("lenta", 50, { min: 3, max: 400, description: "Periodo de la EMA lenta" });
output("rapida", line, overlay, { color: "#22D3EE", width: 2, description: "EMA rápida" });
output("lenta", line, overlay, { color: "#F472B6", width: 2, description: "EMA lenta" });

let emaRapida = new Ema(20);
let emaLenta = new Ema(50);
let cruce = new Cross();

function onStart(): void {
  emaRapida = new Ema(i32(p_rapida()));
  emaLenta = new Ema(i32(p_lenta()));
  cruce = new Cross();
}

function onBar(): void {
  const cierre = bar.close();
  const rapida = emaRapida.update(cierre);
  const lenta = emaLenta.update(cierre);
  if (isNaN(rapida) || isNaN(lenta)) return;
  out_rapida(rapida);
  out_lenta(lenta);
  const cruceValor = cruce.update(rapida, lenta);
  if (cruceValor == 1 && strategy.positionSize() <= 0) strategy.long("Cruce").send();
  if (cruceValor == -1 && strategy.positionSize() > 0) strategy.closeAll();
}
