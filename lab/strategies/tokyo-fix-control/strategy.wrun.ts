//@lang=wrun-ts
// @ts-nocheck
// Tokyo Fix USDJPY (Control): corto en USDJPY tras el
// fixing de Tokio según el calendario de la variante. Cierre programado a las
// 02:00 UTC; el stop de seguridad en pips lo aplica el motor del Laboratorio.
// Reglas publicadas por EA ForexLab (open-source-forex-ea); implementación propia.
// Pensada para velas de 5 minutos en UTC.

output("senal", line, overlay, { color: "#0EA5E9", description: "Cierre de la vela 00:50 UTC" });
const SOLO_GOTOBI = false;

let gDia: number = 1.0;
let gMes: number = 1.0;
let gUltimoDia: number = 31.0;
let gDiaSemana: number = 4.0;
let ultimaFechaOperada: number = -1.0;

function cargaFecha(segundos: number): void {
  const dias = Math.floor(segundos / 86400.0);
  gDiaSemana = dias - Math.floor(dias / 7.0) * 7.0 + 4.0;
  if (gDiaSemana >= 7.0) gDiaSemana -= 7.0;
  const z = dias + 719468.0;
  const era = Math.floor(z / 146097.0);
  const doe = z - era * 146097.0;
  const yoe = Math.floor(
    (doe - Math.floor(doe / 1460.0) + Math.floor(doe / 36524.0) - Math.floor(doe / 146096.0)) /
      365.0,
  );
  let anio = yoe + era * 400.0;
  const doy = doe - (365.0 * yoe + Math.floor(yoe / 4.0) - Math.floor(yoe / 100.0));
  const mp = Math.floor((5.0 * doy + 2.0) / 153.0);
  const dia = doy - Math.floor((153.0 * mp + 2.0) / 5.0) + 1.0;
  const mes = mp < 10.0 ? mp + 3.0 : mp - 9.0;
  if (mes <= 2.0) anio += 1.0;
  gDia = dia;
  gMes = mes;
  let ultimo = 31.0;
  if (mes == 4.0 || mes == 6.0 || mes == 9.0 || mes == 11.0) {
    ultimo = 30.0;
  } else if (mes == 2.0) {
    const div4 = Math.floor(anio / 4.0) * 4.0 == anio;
    const div100 = Math.floor(anio / 100.0) * 100.0 == anio;
    const div400 = Math.floor(anio / 400.0) * 400.0 == anio;
    const bisiesto = (div4 && !div100) || div400;
    ultimo = bisiesto ? 29.0 : 28.0;
  }
  gUltimoDia = ultimo;
}

function esDiaGotobi(): boolean {
  return (
    gDia == 5.0 ||
    gDia == 10.0 ||
    gDia == 15.0 ||
    gDia == 20.0 ||
    gDia == 25.0 ||
    gDia == 30.0 ||
    gDia == gUltimoDia
  );
}

function onStart(): void {
  ultimaFechaOperada = -1.0;
}

function onBar(): void {
  const t = bar.time();
  const diaEntero = Math.floor(t / 86400.0);
  const segundosDia = t - diaEntero * 86400.0;
  // Cierre de la vela 01:55 UTC (o la primera disponible si falta esa vela o cambia de día):
  // la salida se llena en la apertura de la vela siguiente (02:00 UTC en flujo continuo).
  if (strategy.positionSize() != 0.0 && (segundosDia >= 6900.0 || diaEntero > ultimaFechaOperada)) {
    strategy.closeAll();
  }
  // Cierre de la vela 00:50 UTC: la orden entra en la apertura de 00:55 UTC.
  if (segundosDia == 3000.0) {
    out_senal(bar.close());
    cargaFecha(t);
    const finDeSemana = gDiaSemana == 0.0 || gDiaSemana == 6.0;
    const gotobi = esDiaGotobi();
    const tocaOperar = SOLO_GOTOBI ? gotobi : !gotobi;
    if (
      !finDeSemana &&
      tocaOperar &&
      strategy.positionSize() == 0.0 &&
      diaEntero != ultimaFechaOperada
    ) {
      strategy.short("TokioFix").send();
      ultimaFechaOperada = diaEntero;
    }
    return;
  }
}
