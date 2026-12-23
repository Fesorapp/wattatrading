//@lang=wrun-ts
// Reversión RSI solo largo: entra cuando el RSI cruza al alza la sobreventa,
// sale al cruzar al alza la salida o al cumplir el máximo de velas en posición.
param.int("periodo", 14, { min: 2, max: 100, description: "Periodo del RSI" });
param("sobreventa", 30, { min: 5, max: 45, description: "Nivel de sobreventa" });
param("salida", 55, { min: 50, max: 95, description: "Nivel de salida" });
param.int("maxVelas", 20, { min: 2, max: 200, description: "Máximo de velas en posición" });
output("rsi", line, lower, { color: "#F472B6", description: "RSI" });

let rsi = new Rsi(14);
let senalEntrada = new Cross();
let senalSalida = new Cross();
let velasEnPosicion: i32 = 0;

function onStart(): void {
  rsi = new Rsi(i32(p_periodo()));
  senalEntrada = new Cross();
  senalSalida = new Cross();
  velasEnPosicion = 0;
}

function onBar(): void {
  const valor = rsi.update(bar.close());
  if (isNaN(valor)) return;
  out_rsi(valor);
  const entra = senalEntrada.update(valor, p_sobreventa());
  const sale = senalSalida.update(valor, p_salida());
  const tamano = strategy.positionSize();
  if (tamano > 0) {
    velasEnPosicion += 1;
    if (sale == 1 || velasEnPosicion >= i32(p_maxVelas())) {
      strategy.closeAll();
      velasEnPosicion = 0;
    }
  } else {
    velasEnPosicion = 0;
    if (entra == 1) strategy.long("Reversion").send();
  }
}
