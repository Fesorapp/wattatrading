//@lang=wrun-ts
// Ruptura Donchian solo largo: entra cuando el cierre supera el máximo previo
// del canal, sale cuando el cierre pierde el mínimo previo de salida y
// reenvía un trailing por ATR mientras hay posición.
param.int("canal", 20, { min: 5, max: 200, description: "Velas del canal de entrada" });
param.int("salida", 10, { min: 2, max: 100, description: "Velas del canal de salida" });
param.int("atrPeriodo", 14, { min: 2, max: 100, description: "Periodo del ATR" });
param("factor", 2.0, { min: 0.5, max: 10.0, description: "Multiplicador del ATR para el trailing" });
output("maximo", line, overlay, { color: "#22C55E", description: "Máximo del canal" });
output("minimo", line, overlay, { color: "#EF4444", description: "Mínimo del canal" });

let maximoCanal = new Highest(20);
let minimoCanal = new Lowest(20);
let minimoSalida = new Lowest(10);
let atr = new Atr(14);
let maximoPrevio = NaN;
let minimoSalidaPrevio = NaN;

function onStart(): void {
  maximoCanal = new Highest(i32(p_canal()));
  minimoCanal = new Lowest(i32(p_canal()));
  minimoSalida = new Lowest(i32(p_salida()));
  atr = new Atr(i32(p_atrPeriodo()));
  maximoPrevio = NaN;
  minimoSalidaPrevio = NaN;
}

function onBar(): void {
  const alto = bar.high();
  const bajo = bar.low();
  const cierre = bar.close();
  const maximo = maximoCanal.update(alto);
  const minimo = minimoCanal.update(bajo);
  const salida = minimoSalida.update(bajo);
  const rango = atr.update(alto, bajo, cierre);
  if (!isNaN(maximo)) out_maximo(maximo);
  if (!isNaN(minimo)) out_minimo(minimo);
  if (
    isNaN(maximo) ||
    isNaN(minimo) ||
    isNaN(salida) ||
    isNaN(rango) ||
    isNaN(maximoPrevio) ||
    isNaN(minimoSalidaPrevio)
  ) {
    maximoPrevio = maximo;
    minimoSalidaPrevio = salida;
    return;
  }
  const tamano = strategy.positionSize();
  if (tamano <= 0) {
    if (cierre > maximoPrevio) strategy.long("Ruptura").send();
  } else {
    if (cierre < minimoSalidaPrevio) strategy.closeAll();
    strategy.exit("Trailing").from("Ruptura").trail(p_factor() * rango, 0.0).send();
  }
  maximoPrevio = maximo;
  minimoSalidaPrevio = salida;
}
