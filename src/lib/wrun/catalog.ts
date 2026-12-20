import { WRUN_STRATEGY_TEMPLATE, WRUN_TEMPLATE } from "./template";

export interface WrunCatalogItem {
  id: string;
  name: string;
  description: string;
  category: string;
  source: string;
}

export const WRUN_CATALOG_CATEGORIES = [
  "Todas",
  "Medias",
  "Osciladores",
  "Volatilidad",
  "Tendencia",
  "Volumen",
  "Estrategias",
] as const;

/**
 * Biblioteca de indicadores y estrategias propios escritos en wrun-ts. Se
 * instalan y se quitan desde el visor, como la librería comunitaria de
 * openmarket.xyz.
 */
export const WRUN_CATALOG: WrunCatalogItem[] = [
  {
    id: "cruce-emas",
    name: "Cruce de EMAs",
    description: "EMA rápida (9) y lenta (21) sobre el precio.",
    category: "Medias",
    source: WRUN_TEMPLATE,
  },
  {
    id: "alma",
    name: "ALMA (9)",
    description: "Media móvil de Arnaud Legoux, suave y centrada.",
    category: "Medias",
    source: `//@lang=wrun-ts
param.int("periodo", 9, { min: 1, max: 200, description: "Periodo de la ALMA" });
param("desplazamiento", 0.85, { min: 0.0, max: 1.0, description: "Centro de la gaussiana" });
param("sigma", 6.0, { min: 1.0, max: 20.0, description: "Ancho de la gaussiana" });
output("alma", line, overlay, { color: "#F472B6", width: 2, description: "ALMA" });

let alma = new Alma(9, 0.85, 6.0);

function onStart(): void {
  alma = new Alma(i32(p_periodo()), p_desplazamiento(), p_sigma());
}

function onBar(): void {
  const value = alma.update(bar.close());
  if (!isNaN(value)) out_alma(value);
}
`,
  },
  {
    id: "rsi-14",
    name: "RSI (14)",
    description: "Índice de fuerza relativa de Wilder con periodo editable.",
    category: "Osciladores",
    source: `//@lang=wrun-ts
param.int("periodo", 14, { min: 2, max: 200, description: "Periodo del RSI" });
output("rsi", line, lower, { color: "#F472B6", description: "RSI" });

let rsi = new Rsi(14);

function onStart(): void {
  rsi = new Rsi(i32(p_periodo()));
}

function onBar(): void {
  const value = rsi.update(bar.close());
  if (!isNaN(value)) out_rsi(value);
}
`,
  },
  {
    id: "estocastico",
    name: "Estocástico (14, 3, 3)",
    description: "%K suavizado y %D en panel inferior, de 0 a 100.",
    category: "Osciladores",
    source: `//@lang=wrun-ts
param.int("periodo", 14, { min: 1, max: 200, description: "Periodo de %K" });
param.int("suavizado", 3, { min: 1, max: 50, description: "Suavizado de %K" });
param.int("senal", 3, { min: 1, max: 50, description: "Periodo de %D" });
output("k", line, lower, { color: "#22D3EE", description: "%K" });
output("d", line, lower, { color: "#F59E0B", description: "%D" });

let stoch = new Stoch(14, 3, 3);

function onStart(): void {
  stoch = new Stoch(i32(p_periodo()), i32(p_suavizado()), i32(p_senal()));
}

function onBar(): void {
  const k = stoch.update(bar.high(), bar.low(), bar.close());
  if (isNaN(k)) return;
  out_k(k);
  if (!isNaN(stoch.d)) out_d(stoch.d);
}
`,
  },
  {
    id: "macd",
    name: "MACD (12, 26, 9)",
    description: "Línea MACD, señal e histograma.",
    category: "Osciladores",
    source: `//@lang=wrun-ts
param.int("rapida", 12, { min: 1, max: 200, description: "EMA rápida" });
param.int("lenta", 26, { min: 2, max: 400, description: "EMA lenta" });
param.int("senal", 9, { min: 1, max: 200, description: "EMA de señal" });
output("macd", line, lower, { color: "#22D3EE", description: "MACD" });
output("senal", line, lower, { color: "#F59E0B", description: "Señal" });
output("histograma", histogram, lower, { color: "#A3E635", description: "Histograma" });

let m = new Macd(12, 26, 9);

function onStart(): void {
  m = new Macd(i32(p_rapida()), i32(p_lenta()), i32(p_senal()));
}

function onBar(): void {
  m.update(bar.close());
  if (isNaN(m.macd)) return;
  out_macd(m.macd);
  if (!isNaN(m.signal)) {
    out_senal(m.signal);
    out_histograma(m.hist);
  }
}
`,
  },
  {
    id: "cci",
    name: "CCI (20)",
    description: "Índice de canal de materias primas sobre el precio típico.",
    category: "Osciladores",
    source: `//@lang=wrun-ts
param.int("periodo", 20, { min: 2, max: 200, description: "Periodo del CCI" });
param("constante", 0.015, { min: 0.001, max: 1.0, description: "Constante de escala" });
output("cci", line, lower, { color: "#F472B6", description: "CCI" });

let cci = new Cci(20, 0.015);

function onStart(): void {
  cci = new Cci(i32(p_periodo()), p_constante());
}

function onBar(): void {
  const value = cci.update(bar.high(), bar.low(), bar.close());
  if (!isNaN(value)) out_cci(value);
}
`,
  },
  {
    id: "williams-r",
    name: "Williams %R (14)",
    description: "Posición del cierre dentro del rango de las últimas 14 velas.",
    category: "Osciladores",
    source: `//@lang=wrun-ts
param.int("periodo", 14, { min: 1, max: 200, description: "Periodo de Williams %R" });
output("wr", line, lower, { color: "#22D3EE", description: "Williams %R" });

let wr = new Wpr(14);

function onStart(): void {
  wr = new Wpr(i32(p_periodo()));
}

function onBar(): void {
  const value = wr.update(bar.high(), bar.low(), bar.close());
  if (!isNaN(value)) out_wr(value);
}
`,
  },
  {
    id: "bollinger",
    name: "Bandas de Bollinger",
    description: "Media de 20 velas con bandas a ±2 desviaciones típicas.",
    category: "Volatilidad",
    source: `//@lang=wrun-ts
param.int("periodo", 20, { min: 2, max: 400, description: "Periodo de la media" });
param("multiplicador", 2.0, { min: 0.5, max: 5.0, description: "Desviaciones" });
output("superior", line, overlay, { color: "#F472B6", description: "Banda superior" });
output("media", line, overlay, { color: "#94A3B8", description: "Media" });
output("inferior", line, overlay, { color: "#22D3EE", description: "Banda inferior" });

let bb = new Bb(20, 2.0);

function onStart(): void {
  bb = new Bb(i32(p_periodo()), p_multiplicador());
}

function onBar(): void {
  bb.update(bar.close());
  if (isNaN(bb.upper)) return;
  out_superior(bb.upper);
  out_media(bb.basis);
  out_inferior(bb.lower);
}
`,
  },
  {
    id: "atr-14",
    name: "ATR (14)",
    description: "Rango verdadero medio de Wilder; útil para volatilidad.",
    category: "Volatilidad",
    source: `//@lang=wrun-ts
param.int("periodo", 14, { min: 1, max: 200, description: "Periodo del ATR" });
output("atr", line, lower, { color: "#22D3EE", description: "ATR" });

let atr = new Atr(14);

function onStart(): void {
  atr = new Atr(i32(p_periodo()));
}

function onBar(): void {
  const value = atr.update(bar.high(), bar.low(), bar.close());
  if (!isNaN(value)) out_atr(value);
}
`,
  },
  {
    id: "keltner",
    name: "Canales de Keltner",
    description: "EMA de 20 velas con canales a ±2 ATR.",
    category: "Volatilidad",
    source: `//@lang=wrun-ts
param.int("periodo", 20, { min: 2, max: 400, description: "Periodo de la EMA" });
param("multiplicador", 2.0, { min: 0.5, max: 10.0, description: "Multiplicador del ATR" });
param.int("atrPeriodo", 10, { min: 1, max: 200, description: "Periodo del ATR" });
output("superior", line, overlay, { color: "#F472B6", description: "Canal superior" });
output("media", line, overlay, { color: "#94A3B8", description: "Media" });
output("inferior", line, overlay, { color: "#22D3EE", description: "Canal inferior" });

let k = new Keltner(20, 2.0, 10);

function onStart(): void {
  k = new Keltner(i32(p_periodo()), p_multiplicador(), i32(p_atrPeriodo()));
}

function onBar(): void {
  k.update(bar.close(), bar.high(), bar.low(), bar.close());
  if (isNaN(k.upper)) return;
  out_superior(k.upper);
  out_media(k.basis);
  out_inferior(k.lower);
}
`,
  },
  {
    id: "donchian-20",
    name: "Canal de Donchian",
    description: "Máximo y mínimo de las últimas 20 velas con línea media.",
    category: "Tendencia",
    source: `//@lang=wrun-ts
param.int("periodo", 20, { min: 2, max: 400, description: "Periodo del canal" });
output("superior", line, overlay, { color: "#A3E635", description: "Máximo" });
output("media", line, overlay, { color: "#94A3B8", description: "Línea media" });
output("inferior", line, overlay, { color: "#F472B6", description: "Mínimo" });

let canal = new Donchian(20);

function onStart(): void {
  canal = new Donchian(i32(p_periodo()));
}

function onBar(): void {
  canal.update(bar.high(), bar.low());
  if (isNaN(canal.upper)) return;
  out_superior(canal.upper);
  out_media(canal.basis);
  out_inferior(canal.lower);
}
`,
  },
  {
    id: "supertrend",
    name: "SuperTrend (3, 10)",
    description: "Seguimiento de tendencia con stop dinámico basado en el ATR.",
    category: "Tendencia",
    source: `//@lang=wrun-ts
param("factor", 3.0, { min: 0.5, max: 10.0, description: "Multiplicador del ATR" });
param.int("periodo", 10, { min: 1, max: 200, description: "Periodo del ATR" });
output("supertrend", line, overlay, { color: "#22D3EE", width: 2, description: "SuperTrend" });

let st = new Supertrend(3.0, 10);

function onStart(): void {
  st = new Supertrend(p_factor(), i32(p_periodo()));
}

function onBar(): void {
  const line = st.update(bar.high(), bar.low(), bar.close());
  if (!isNaN(line)) out_supertrend(line);
}
`,
  },
  {
    id: "adx",
    name: "ADX (14)",
    description: "Fuerza de la tendencia con +DI y -DI.",
    category: "Tendencia",
    source: `//@lang=wrun-ts
param.int("periodo", 14, { min: 1, max: 200, description: "Periodo del ADX" });
output("adx", line, lower, { color: "#F472B6", description: "ADX" });
output("plusDi", line, lower, { color: "#22C55E", description: "+DI" });
output("minusDi", line, lower, { color: "#EF4444", description: "-DI" });

let adx = new Adx(14);

function onStart(): void {
  adx = new Adx(i32(p_periodo()));
}

function onBar(): void {
  const value = adx.update(bar.high(), bar.low(), bar.close());
  if (isNaN(value)) return;
  out_adx(value);
  out_plusDi(adx.plusDi);
  out_minusDi(adx.minusDi);
}
`,
  },
  {
    id: "ichimoku",
    name: "Ichimoku (9, 26, 52)",
    description: "Tenkan, Kijun, Senkou A/B y Chikou sobre el precio.",
    category: "Tendencia",
    source: `//@lang=wrun-ts
param.int("conversion", 9, { min: 1, max: 100, description: "Periodo Tenkan" });
param.int("base", 26, { min: 1, max: 200, description: "Periodo Kijun" });
param.int("lagging", 52, { min: 1, max: 400, description: "Periodo Senkou B" });
output("tenkan", line, overlay, { color: "#22D3EE", description: "Tenkan-sen" });
output("kijun", line, overlay, { color: "#F472B6", description: "Kijun-sen" });
output("senkouA", line, overlay, { color: "#22C55E", description: "Senkou A" });
output("senkouB", line, overlay, { color: "#EF4444", description: "Senkou B" });
output("chikou", line, overlay, { color: "#94A3B8", description: "Chikou" });

let ichi = new Ichimoku(9, 26, 52, 26);

function onStart(): void {
  ichi = new Ichimoku(i32(p_conversion()), i32(p_base()), i32(p_lagging()), 26);
}

function onBar(): void {
  ichi.update(bar.high(), bar.low(), bar.close());
  out_tenkan(ichi.tenkan);
  out_kijun(ichi.kijun);
  out_senkouA(ichi.senkouA);
  out_senkouB(ichi.senkouB);
  out_chikou(ichi.chikou);
}
`,
  },
  {
    id: "psar",
    name: "Parabólico SAR",
    description: "Stop and reverse parabólico sobre la acción del precio.",
    category: "Tendencia",
    source: `//@lang=wrun-ts
param("paso", 0.02, { min: 0.001, max: 0.5, description: "Incremento del AF" });
param("maximo", 0.2, { min: 0.01, max: 1.0, description: "AF máximo" });
output("psar", line, overlay, { color: "#E879F9", description: "SAR parabólico" });

let psar = new Psar(0.02, 0.02, 0.2);

function onStart(): void {
  psar = new Psar(p_paso(), p_paso(), p_maximo());
}

function onBar(): void {
  const value = psar.update(bar.high(), bar.low(), bar.close());
  if (!isNaN(value)) out_psar(value);
}
`,
  },
  {
    id: "vwap-diario",
    name: "VWAP anclado",
    description: "Precio medio ponderado por volumen, anclado por día, semana o mes.",
    category: "Volumen",
    source: `//@lang=wrun-ts
param.choice("ancla", ["Diario", "Semanal", "Mensual"], "Diario");
output("vwap", line, overlay, { color: "#A3E635", width: 2, description: "VWAP" });

let vwap = new Vwap("day", "hlc3");

function onStart(): void {
  const label = ps_ancla();
  let anchor = "day";
  if (label.length > 0) {
    const first = label.charCodeAt(0);
    if (first == 83) anchor = "week";
    else if (first == 77) anchor = "month";
  }
  vwap = new Vwap(anchor, "hlc3");
}

function onBar(): void {
  const value = vwap.update(bar.open(), bar.high(), bar.low(), bar.close(), bar.volume());
  if (!isNaN(value)) out_vwap(value);
}
`,
  },
  {
    id: "obv",
    name: "OBV",
    description: "Volumen acumulado según la dirección del cierre.",
    category: "Volumen",
    source: `//@lang=wrun-ts
output("obv", line, lower, { color: "#A78BFA", description: "OBV" });

let obv = new Obv();

function onBar(): void {
  const value = obv.update(bar.close(), bar.volume());
  if (!isNaN(value)) out_obv(value);
}
`,
  },
  {
    id: "mfi",
    name: "MFI (14)",
    description: "Índice de flujo de dinero: volumen y precio combinados.",
    category: "Volumen",
    source: `//@lang=wrun-ts
param.int("periodo", 14, { min: 1, max: 200, description: "Periodo del MFI" });
output("mfi", line, lower, { color: "#F59E0B", description: "MFI" });

let mfi = new Mfi(14);

function onStart(): void {
  mfi = new Mfi(i32(p_periodo()));
}

function onBar(): void {
  const value = mfi.update(bar.high(), bar.low(), bar.close(), bar.volume());
  if (!isNaN(value)) out_mfi(value);
}
`,
  },
  {
    id: "kama",
    name: "KAMA (10, 2, 30)",
    description: "Media móvil adaptativa de Kaufman: acelera cuando hay tendencia y frena en rango.",
    category: "Medias",
    source: `//@lang=wrun-ts
param.int("periodo", 10, { min: 1, max: 200, description: "Ventana del ratio de eficiencia" });
param.int("rapida", 2, { min: 1, max: 100, description: "Periodo de la EMA rápida" });
param.int("lenta", 30, { min: 1, max: 400, description: "Periodo de la EMA lenta" });
output("kama", line, overlay, { color: "#F59E0B", width: 2, description: "KAMA" });

let kama = new Kama(10, 2, 30);

function onStart(): void {
  kama = new Kama(i32(p_periodo()), i32(p_rapida()), i32(p_lenta()));
}

function onBar(): void {
  const value = kama.update(bar.close());
  if (!isNaN(value)) out_kama(value);
}
`,
  },
  {
    id: "dema",
    name: "DEMA (20)",
    description: "Media móvil exponencial doble: menos retardo que la EMA con un suavizado parecido.",
    category: "Medias",
    source: `//@lang=wrun-ts
param.int("periodo", 20, { min: 1, max: 400, description: "Periodo de las EMAs" });
output("dema", line, overlay, { color: "#3B82F6", width: 2, description: "DEMA" });

let dema = new Dema(20);

function onStart(): void {
  dema = new Dema(i32(p_periodo()));
}

function onBar(): void {
  const value = dema.update(bar.close());
  if (!isNaN(value)) out_dema(value);
}
`,
  },
  {
    id: "tema",
    name: "TEMA (20)",
    description: "Media móvil exponencial triple: muy suave y con menos retardo que la EMA.",
    category: "Medias",
    source: `//@lang=wrun-ts
param.int("periodo", 20, { min: 1, max: 400, description: "Periodo de las EMAs" });
output("tema", line, overlay, { color: "#8B5CF6", width: 2, description: "TEMA" });

let tema = new Tema(20);

function onStart(): void {
  tema = new Tema(i32(p_periodo()));
}

function onBar(): void {
  const value = tema.update(bar.close());
  if (!isNaN(value)) out_tema(value);
}
`,
  },
  {
    id: "zlema",
    name: "ZLEMA (20)",
    description: "Media móvil exponencial de retardo cero: corrige el desfase de la EMA.",
    category: "Medias",
    source: `//@lang=wrun-ts
param.int("periodo", 20, { min: 1, max: 400, description: "Periodo de la ZLEMA" });
output("zlema", line, overlay, { color: "#10B981", width: 2, description: "ZLEMA" });

let zlema = new Zlema(20);

function onStart(): void {
  zlema = new Zlema(i32(p_periodo()));
}

function onBar(): void {
  const value = zlema.update(bar.close());
  if (!isNaN(value)) out_zlema(value);
}
`,
  },
  {
    id: "trix",
    name: "TRIX (15, 9)",
    description: "Cambio porcentual de la triple EMA del logaritmo del precio, con línea de señal.",
    category: "Osciladores",
    source: `//@lang=wrun-ts
param.int("periodo", 15, { min: 1, max: 200, description: "Periodo de las EMAs" });
param.int("senal", 9, { min: 1, max: 200, description: "Periodo de la señal" });
output("trix", line, lower, { color: "#F472B6", description: "TRIX" });
output("senal", line, lower, { color: "#F59E0B", description: "Señal" });

let trix = new Trix(15, 9);

function onStart(): void {
  trix = new Trix(i32(p_periodo()), i32(p_senal()));
}

function onBar(): void {
  const value = trix.update(bar.close());
  if (isNaN(value)) return;
  out_trix(value);
  if (!isNaN(trix.signal)) out_senal(trix.signal);
}
`,
  },
  {
    id: "ultimate",
    name: "Ultimate Oscillator (7, 14, 28)",
    description: "Oscilador de presión compradora en tres marcos temporales; niveles habituales 30 y 70.",
    category: "Osciladores",
    source: `//@lang=wrun-ts
param.int("periodo1", 7, { min: 1, max: 200, description: "Primer periodo" });
param.int("periodo2", 14, { min: 1, max: 200, description: "Segundo periodo" });
param.int("periodo3", 28, { min: 1, max: 400, description: "Tercer periodo" });
output("ultimate", line, lower, { color: "#22D3EE", description: "Ultimate Oscillator" });

let uo = new Ultimate(7, 14, 28);

function onStart(): void {
  uo = new Ultimate(i32(p_periodo1()), i32(p_periodo2()), i32(p_periodo3()));
}

function onBar(): void {
  const value = uo.update(bar.high(), bar.low(), bar.close());
  if (!isNaN(value)) out_ultimate(value);
}
`,
  },
  {
    id: "stoch-rsi",
    name: "Estocástico RSI (14, 14, 3, 3)",
    description: "%K y %D del estocástico aplicado al RSI, en panel inferior.",
    category: "Osciladores",
    source: `//@lang=wrun-ts
param.int("rsiPeriodo", 14, { min: 2, max: 200, description: "Periodo del RSI" });
param.int("estocastico", 14, { min: 1, max: 200, description: "Ventana del estocástico sobre el RSI" });
param.int("suavizadoK", 3, { min: 1, max: 50, description: "Suavizado de %K" });
param.int("suavizadoD", 3, { min: 1, max: 50, description: "Suavizado de %D" });
output("k", line, lower, { color: "#22D3EE", description: "%K" });
output("d", line, lower, { color: "#F59E0B", description: "%D" });

let rsi = new Rsi(14);
let highest = new Highest(14);
let lowest = new Lowest(14);
let smoothK = new Sma(3);
let smoothD = new Sma(3);

function onStart(): void {
  rsi = new Rsi(i32(p_rsiPeriodo()));
  highest = new Highest(i32(p_estocastico()));
  lowest = new Lowest(i32(p_estocastico()));
  smoothK = new Sma(i32(p_suavizadoK()));
  smoothD = new Sma(i32(p_suavizadoD()));
}

function onBar(): void {
  const value = rsi.update(bar.close());
  if (isNaN(value)) return;
  const hh = highest.update(value);
  const ll = lowest.update(value);
  if (isNaN(hh) || isNaN(ll)) return;
  let raw = 0.0;
  if (hh > ll) raw = 100.0 * (value - ll) / (hh - ll);
  const k = smoothK.update(raw);
  if (isNaN(k)) return;
  out_k(k);
  const d = smoothD.update(k);
  if (!isNaN(d)) out_d(d);
}
`,
  },
  {
    id: "vortex",
    name: "Vortex (14)",
    description: "Indicador Vortex: VI+ y VI− comparan el movimiento alcista y bajista frente al rango.",
    category: "Tendencia",
    source: `//@lang=wrun-ts
param.int("periodo", 14, { min: 1, max: 200, description: "Periodo del Vortex" });
output("plus", line, lower, { color: "#22C55E", description: "VI+" });
output("minus", line, lower, { color: "#EF4444", description: "VI−" });

let vortex = new Vortex(14);

function onStart(): void {
  vortex = new Vortex(i32(p_periodo()));
}

function onBar(): void {
  const plus = vortex.update(bar.high(), bar.low(), bar.close());
  if (isNaN(plus)) return;
  out_plus(plus);
  if (!isNaN(vortex.minus)) out_minus(vortex.minus);
}
`,
  },
  {
    id: "aroon",
    name: "Aroon (14)",
    description: "Aroon Up y Aroon Down: distancia desde el máximo y el mínimo recientes.",
    category: "Tendencia",
    source: `//@lang=wrun-ts
param.int("periodo", 14, { min: 1, max: 200, description: "Periodo del Aroon" });
output("arriba", line, lower, { color: "#22C55E", description: "Aroon Up" });
output("abajo", line, lower, { color: "#EF4444", description: "Aroon Down" });

let aroon = new Aroon(14);

function onStart(): void {
  aroon = new Aroon(i32(p_periodo()));
}

function onBar(): void {
  const osc = aroon.update(bar.high(), bar.low());
  if (isNaN(osc)) return;
  out_arriba(aroon.up);
  out_abajo(aroon.down);
}
`,
  },
  {
    id: "choppiness",
    name: "Choppiness Index (14)",
    description: "Índice de agitación: cerca de 100 indica rango y cerca de 0 tendencia direccional.",
    category: "Tendencia",
    source: `//@lang=wrun-ts
param.int("periodo", 14, { min: 2, max: 200, description: "Periodo del Choppiness" });
output("choppiness", line, lower, { color: "#A78BFA", description: "Choppiness Index" });

let chop = new Choppiness(14);

function onStart(): void {
  chop = new Choppiness(i32(p_periodo()));
}

function onBar(): void {
  const value = chop.update(bar.high(), bar.low(), bar.close());
  if (!isNaN(value)) out_choppiness(value);
}
`,
  },
  {
    id: "vwap-bandas",
    name: "VWAP con bandas σ",
    description: "VWAP anclado al día, semana o mes con bandas de ±1σ (y ±2σ opcionales).",
    category: "Volumen",
    source: `//@lang=wrun-ts
// VWAP anclado al periodo en UTC con bandas de desviación típica ponderada
// por volumen: sigma = sqrt(sum(w * (tp - vwap)^2) / sum(w)).
param("desviaciones", 1.0, { min: 0.5, max: 4.0, description: "Ancho de las bandas en desviaciones típicas" });
param.bool("bandas2", false, { description: "Añadir bandas exteriores a ±2σ" });
param.choice("ancla", ["Día", "Semana", "Mes"], "Día");
output("vwap", stepline, overlay, { color: "#34D399", width: 2, description: "VWAP anclado" });
output("superior", stepline, overlay, { color: "#F472B6", description: "Banda superior" });
output("inferior", stepline, overlay, { color: "#F472B6", description: "Banda inferior" });
output("superior2", stepline, overlay, { color: "#F9A8D4", description: "Banda superior exterior" });
output("inferior2", stepline, overlay, { color: "#F9A8D4", description: "Banda inferior exterior" });

let anchorKind: i32 = 1;
let mult: f64 = 1.0;
let showSecond: bool = false;
let bucket: f64 = NaN;
let sumPV: f64 = 0.0;
let sumV: f64 = 0.0;
let sumPV2: f64 = 0.0;

function anchorBucket(t: f64): f64 {
  const days = Math.floor(t / 86400.0);
  if (anchorKind == 1) return days;
  if (anchorKind == 2) return Math.floor((days + 3.0) / 7.0);
  const z = days + 719468.0;
  const era = Math.floor(z / 146097.0);
  const doe = z - era * 146097.0;
  const yoe = Math.floor(
    (doe - Math.floor(doe / 1460.0) + Math.floor(doe / 36524.0) - Math.floor(doe / 146096.0)) /
      365.0,
  );
  const y = yoe + era * 400.0;
  const doy = doe - (365.0 * yoe + Math.floor(yoe / 4.0) - Math.floor(yoe / 100.0));
  const mp = Math.floor((5.0 * doy + 2.0) / 153.0);
  const m = mp + (mp < 10.0 ? 3.0 : -9.0);
  const year = y + (m <= 2.0 ? 1.0 : 0.0);
  return year * 12.0 + m;
}

function onStart(): void {
  mult = p_desviaciones();
  showSecond = pb_bandas2();
  const label = ps_ancla();
  anchorKind = 1;
  if (label.length > 0) {
    const first = label.charCodeAt(0);
    if (first == 83) anchorKind = 2;
    else if (first == 77) anchorKind = 3;
  }
  bucket = NaN;
  sumPV = 0.0;
  sumV = 0.0;
  sumPV2 = 0.0;
}

function onBar(): void {
  const high = bar.high();
  const low = bar.low();
  const close = bar.close();
  if (isNaN(high) || isNaN(low) || isNaN(close)) return;
  let volume = bar.volume();
  if (isNaN(volume)) volume = 0.0;
  const tp = (high + low + close) / 3.0;
  const t = bar.time();
  if (isNaN(t)) return;
  const current = anchorBucket(t);
  if (isNaN(bucket) || current != bucket) {
    bucket = current;
    sumPV = 0.0;
    sumV = 0.0;
    sumPV2 = 0.0;
  }
  sumPV += tp * volume;
  sumV += volume;
  sumPV2 += tp * tp * volume;
  if (sumV <= 0.0) return;
  const vwap = sumPV / sumV;
  let variance = sumPV2 / sumV - vwap * vwap;
  if (variance < 0.0) variance = 0.0;
  const sigma = Math.sqrt(variance);
  out_vwap(vwap);
  out_superior(vwap + mult * sigma);
  out_inferior(vwap - mult * sigma);
  if (showSecond) {
    out_superior2(vwap + 2.0 * mult * sigma);
    out_inferior2(vwap - 2.0 * mult * sigma);
  }
}
`,
  },
  {
    id: "pvt",
    name: "PVT",
    description: "Price Volume Trend: suma acumulada del cambio del precio ponderado por volumen.",
    category: "Volumen",
    source: `//@lang=wrun-ts
output("pvt", line, lower, { color: "#0891B2", description: "Price Volume Trend" });

let pvt = new Pvt();

function onBar(): void {
  const value = pvt.update(bar.close(), bar.volume());
  if (!isNaN(value)) out_pvt(value);
}
`,
  },
  {
    id: "adl",
    name: "Acumulación / Distribución (ADL)",
    description: "Línea de acumulación y distribución de Chaikin: presión compradora según cierre y rango.",
    category: "Volumen",
    source: `//@lang=wrun-ts
output("adl", line, lower, { color: "#2563EB", description: "Acumulación / Distribución" });

let adl = new AccDist();

function onBar(): void {
  const value = adl.update(bar.high(), bar.low(), bar.close(), bar.volume());
  if (!isNaN(value)) out_adl(value);
}
`,
  },
  {
    id: "estrategia-cruce-medias",
    name: "Estrategia: cruce de EMAs",
    description: "Opera largo y corto cuando la EMA rápida cruza la lenta.",
    category: "Estrategias",
    source: WRUN_STRATEGY_TEMPLATE,
  },
  {
    id: "estrategia-rsi-reversion",
    name: "Estrategia: reversión RSI",
    description: "Compra cuando el RSI sale de sobreventa, con stop del 4 %.",
    category: "Estrategias",
    source: `//@lang=wrun-ts
// Reversión con RSI y stop protector: compra cuando el RSI cruza al alza 30,
// protege un 4 % por debajo del cierre y cierra al recuperar 55.
strategy({ initialCapital: 10000, qtyType: "percentOfEquity", qtyValue: 25, commissionPercent: 0.05, slippageBps: 2 });
param.int("periodo", 14, { min: 2, max: 200, description: "Periodo del RSI" });
output("rsi", line, lower, { color: "#F472B6", description: "RSI" });

let rsi = new Rsi(14);
let dip = new Cross();
let recovery = new Cross();

function onStart(): void {
  rsi = new Rsi(i32(p_periodo()));
  dip = new Cross();
  recovery = new Cross();
}

function onBar(): void {
  const close = bar.close();
  const value = rsi.update(close);
  if (isNaN(value)) return;
  const dipped = dip.update(value, 30.0);
  const recovered = recovery.update(value, 55.0);
  if (dipped == 1) strategy.long("Dip").send();
  if (strategy.positionSize() > 0) strategy.exit("Protect").from("Dip").stop(close * 0.96).send();
  if (recovered == 1) strategy.closeAll();
  out_rsi(value);
}
`,
  },
  {
    id: "estrategia-donchian",
    name: "Estrategia: ruptura Donchian",
    description: "Ruptura del máximo/mínimo previo con stop ATR y trailing.",
    category: "Estrategias",
    source: `//@lang=wrun-ts
strategy({ initialCapital: 10000, qtyType: "percentOfEquity", qtyValue: 100, commissionPercent: 0.04, slippageBps: 1 });
param.int("canal", 20, { min: 2, max: 200, description: "Velas del canal" });
param.int("atrPeriodo", 14, { min: 1, max: 200, description: "Periodo del ATR" });
param("factor", 2.0, { min: 0.5, max: 10.0, description: "Multiplicador del ATR" });
output("maximo", line, overlay, { color: "#22C55E", description: "Máximo del canal" });
output("minimo", line, overlay, { color: "#EF4444", description: "Mínimo del canal" });

let hh = new Highest(20);
let ll = new Lowest(20);
let atr = new Atr(14);
let prevHigh = NaN;
let prevLow = NaN;

function onStart(): void {
  hh = new Highest(i32(p_canal()));
  ll = new Lowest(i32(p_canal()));
  atr = new Atr(i32(p_atrPeriodo()));
  prevHigh = NaN;
  prevLow = NaN;
}

function onBar(): void {
  const high = bar.high();
  const low = bar.low();
  const close = bar.close();
  const h = hh.update(high);
  const l = ll.update(low);
  const a = atr.update(high, low, close);
  if (!isNaN(h)) out_maximo(h);
  if (!isNaN(l)) out_minimo(l);
  if (isNaN(h) || isNaN(l) || isNaN(a) || isNaN(prevHigh) || isNaN(prevLow)) {
    prevHigh = h;
    prevLow = l;
    return;
  }
  const size = strategy.positionSize();
  if (close > prevHigh && size <= 0) strategy.long("Ruptura").send();
  if (close < prevLow && size >= 0) strategy.short("Ruptura").send();
  if (size > 0) strategy.exit("Salida").stop(close - p_factor() * a).trail(p_factor() * a, 0.0).send();
  if (size < 0) strategy.exit("Salida").stop(close + p_factor() * a).trail(p_factor() * a, 0.0).send();
  prevHigh = h;
  prevLow = l;
}
`,
  },
];
