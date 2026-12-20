export type RangeKey = "1D" | "5D" | "1M" | "3M" | "6M" | "YTD" | "1A" | "5A" | "MAX";
export type IntervalKey =
  | "1m"
  | "2m"
  | "5m"
  | "15m"
  | "30m"
  | "60m"
  | "90m"
  | "1d"
  | "1wk"
  | "1mo";

export type OrderSide = "buy" | "sell";
export type OrderType = "market" | "limit";
export type OrderStatus = "open" | "filled" | "cancelled";

export interface Candle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface ChartResponse {
  symbol: string;
  name: string | null;
  currency: string | null;
  exchange: string | null;
  timezone: string | null;
  instrumentType: string | null;
  regularMarketPrice: number | null;
  previousClose: number | null;
  fiftyTwoWeekHigh: number | null;
  fiftyTwoWeekLow: number | null;
  dayHigh: number | null;
  dayLow: number | null;
  volume: number | null;
  candles: Candle[];
  cache: string;
  age: number;
}

export interface Quote {
  symbol: string;
  name: string;
  price: number;
  previousClose: number | null;
  change: number | null;
  changePercent: number | null;
  dayHigh: number | null;
  dayLow: number | null;
  volume: number | null;
  currency: string | null;
  exchange: string | null;
  marketState: string | null;
  quoteType: string | null;
  fiftyTwoWeekHigh: number | null;
  fiftyTwoWeekLow: number | null;
  marketCap: number | null;
  fallback: boolean;
}

export interface SearchResult {
  symbol: string;
  name: string;
  exchange: string | null;
  quoteType: string | null;
  typeDisp: string | null;
  source?: string | null;
  category?: string | null;
  display?: string | null;
}

export interface SparkSeries {
  symbol: string;
  closes: number[];
  previousClose: number | null;
}

export interface FredPoint {
  date: string;
  value: number;
}

export interface SaveInfo {
  path: string;
  bytes: number;
  backups: number;
  savedAt: number;
}

export interface AppInfo {
  name: string;
  version: string;
  dataDir: string;
  stateFile: string;
  platform: string;
  backend: string;
}

export interface WatchItem {
  symbol: string;
  name: string;
  section: string;
}

export interface Position {
  id: string;
  symbol: string;
  name: string;
  quantity: number;
  avgPrice: number;
  openedAt: number;
}

export interface Order {
  id: string;
  symbol: string;
  name: string;
  side: OrderSide;
  type: OrderType;
  quantity: number;
  limitPrice: number | null;
  status: OrderStatus;
  createdAt: number;
  filledAt: number | null;
  filledPrice: number | null;
  cancelledAt: number | null;
}

export interface Fill {
  id: string;
  symbol: string;
  side: OrderSide;
  quantity: number;
  price: number;
  total: number;
  at: number;
  orderType: OrderType;
}

export interface EquityPoint {
  t: number;
  v: number;
}

export interface ChartPref {
  range: RangeKey;
  interval: IntervalKey;
}

export type IndicatorKind =
  | "sma"
  | "ema"
  | "boll"
  | "vwap"
  | "rsi"
  | "macd"
  | "wma"
  | "smma"
  | "dema"
  | "tema"
  | "hma"
  | "alma"
  | "vwma"
  | "kama"
  | "mcginley"
  | "lsma"
  | "linreg_slope"
  | "ma2"
  | "ma3"
  | "guppy"
  | "envelopes"
  | "bbw"
  | "bbp"
  | "keltner"
  | "donchian"
  | "price_channel"
  | "ma_channel"
  | "supertrend"
  | "psar"
  | "ichimoku"
  | "alligator"
  | "pivot"
  | "zigzag"
  | "weeks52"
  | "std_err"
  | "avg_price"
  | "typical_price"
  | "median_price"
  | "stoch"
  | "stoch_rsi"
  | "cci"
  | "wpr"
  | "cmo"
  | "mom"
  | "roc"
  | "trix"
  | "ultimate"
  | "awesome"
  | "accelerator"
  | "fisher"
  | "kst"
  | "klinger"
  | "rvi"
  | "tsi"
  | "connors_rsi"
  | "coppock"
  | "dpo"
  | "price_osc"
  | "bop"
  | "cmf"
  | "adl"
  | "chaikin_osc"
  | "chaikin_vol"
  | "eom"
  | "efi"
  | "mfi"
  | "obv"
  | "pvt"
  | "net_volume"
  | "volume"
  | "volume_osc"
  | "adx"
  | "aroon"
  | "vortex"
  | "choppiness"
  | "smi"
  | "mass_index"
  | "stdev"
  | "hist_vol"
  | "atr"
  | "asi"
  | "chande_kroll"
  | "chandelier"
  | "ulcer"
  | "adr"
  | "vstop"
  | "nvi"
  | "pvi"
  | "cvd"
  | "pivot_fib";

export interface IndicatorConfig {
  id: string;
  kind: IndicatorKind;
  params: Record<string, number>;
  enabled: boolean;
}

export interface ScriptPlotStyle {
  /** Color hexadecimal #RRGGBB que sustituye al declarado en output(...). */
  color?: string;
  /** Si es false, la salida se calcula pero no se dibuja. */
  visible?: boolean;
}

export interface ScriptConfig {
  id: string;
  name: string;
  source: string;
  enabled: boolean;
  /** Identificador en la biblioteca de WATATRADING, si se instaló desde ella. */
  catalogId?: string;
  /** Procedencia del script: escrito a mano, instalado de la biblioteca o convertido de Pine. */
  origin?: "user" | "catalog" | "pine";
  /** Valores personalizados de los param(...) del script, por nombre. */
  params?: Record<string, number | boolean>;
  /** Estilo por output (nombre del output): color y visibilidad. */
  plotStyles?: Record<string, ScriptPlotStyle>;
}

export type DrawingKind =
  | "trend"
  | "horizontal"
  | "vertical"
  | "rect"
  | "fib"
  | "ray"
  | "extended"
  | "arrow"
  | "info_line"
  | "trend_angle"
  | "horizontal_ray"
  | "crossline"
  | "parallel_channel"
  | "regression"
  | "flat_top_bottom"
  | "disjoint_channel"
  | "anchored_vwap"
  | "fib_extension"
  | "pitchfork"
  | "schiff"
  | "schiff_mod"
  | "pitchfork_inside"
  | "fib_channel"
  | "fib_time_zone"
  | "gann_box"
  | "gann_square"
  | "gann_fan"
  | "fib_fan"
  | "fib_time"
  | "fib_circles"
  | "fib_arcs"
  | "fib_wedge"
  | "fib_spiral"
  | "pitchfan"
  | "circle"
  | "ellipse"
  | "triangle"
  | "polyline"
  | "brush"
  | "highlighter"
  | "curve"
  | "arc"
  | "text"
  | "note"
  | "callout"
  | "price_label"
  | "price_note"
  | "arrow_marker"
  | "flag_mark"
  | "signpost"
  | "xabcd"
  | "abcd"
  | "triangle_pattern"
  | "three_drives"
  | "head_shoulders"
  | "elliott_abc"
  | "elliott_impulse"
  | "elliott_wxy"
  | "elliott_wxyxz"
  | "elliott_triangle"
  | "cyclic_lines"
  | "time_cycles"
  | "sine_line"
  | "long_position"
  | "short_position"
  | "forecast"
  | "price_range"
  | "date_range"
  | "date_price_range"
  | "measure"
  | "fixed_range_vp"
  | "rotated_rect"
  | "cypher";

export interface DrawingPoint {
  /** Misma marca temporal que usa el gráfico: segundos UTC (intradía) o "AAAA-MM-DD" (diario o mayor). */
  time: number | string | { year: number; month: number; day: number };
  price: number;
}

export interface Drawing {
  id: string;
  kind: DrawingKind;
  points: DrawingPoint[];
  color: string;
  /** Texto de las herramientas de anotación (texto, nota, llamada, nota de precio). */
  text?: string;
}

export interface Settings {
  lastSymbol: string;
  lastRange: RangeKey;
  lastInterval: IntervalKey;
  chartPrefs: Record<string, ChartPref>;
  /** Dibujos por activo e intervalo ("NVDA|1m"). */
  chartDrawings: Record<string, Drawing[]>;
  indicators: IndicatorConfig[];
  scripts: ScriptConfig[];
}

export interface AppStateData {
  version: number;
  startingCash: number;
  cash: number;
  positions: Position[];
  orders: Order[];
  fills: Fill[];
  watchlist: WatchItem[];
  equityHistory: EquityPoint[];
  dayHistory: EquityPoint[];
  settings: Settings;
}

export type ToastTone = "success" | "error" | "info" | "warning";

export interface ToastItem {
  id: string;
  title: string;
  description?: string;
  tone: ToastTone;
}
