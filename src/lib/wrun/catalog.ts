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
