import { WRUN_TEMPLATE } from "./template";

export interface WrunCatalogItem {
  id: string;
  name: string;
  description: string;
  source: string;
}

/**
 * Biblioteca de indicadores propios escritos en wrun-ts. Se instalan y se
 * quitan desde el visor, como la librería comunitaria de openmarket.xyz.
 */
export const WRUN_CATALOG: WrunCatalogItem[] = [
  {
    id: "cruce-emas",
    name: "Cruce de EMAs",
    description: "EMA rápida (9) y lenta (21) sobre el precio.",
    source: WRUN_TEMPLATE,
  },
  {
    id: "rsi-14",
    name: "RSI (14)",
    description: "Índice de fuerza relativa de Wilder con periodo editable.",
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
    id: "bollinger",
    name: "Bandas de Bollinger",
    description: "Media de 20 velas con bandas a ±2 desviaciones típicas.",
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
    id: "macd",
    name: "MACD (12, 26, 9)",
    description: "Línea MACD, señal e histograma.",
    source: `//@lang=wrun-ts
param.int("rapida", 12, { min: 1, max: 200, description: "EMA rápida" });
param.int("lenta", 26, { min: 2, max: 400, description: "EMA lenta" });
param.int("senal", 9, { min: 1, max: 200, description: "EMA de señal" });
output("macd", line, lower, { color: "#22D3EE", description: "MACD" });
output("senal", line, lower, { color: "#F59E0B", description: "Señal" });
output("histograma", line, lower, { color: "#A3E635", description: "Histograma" });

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
    id: "atr-14",
    name: "ATR (14)",
    description: "Rango verdadero medio de Wilder; útil para volatilidad.",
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
    id: "donchian-20",
    name: "Canal de Donchian",
    description: "Máximo y mínimo de las últimas 20 velas con línea media.",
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
];
