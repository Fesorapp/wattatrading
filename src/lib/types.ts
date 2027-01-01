export type RangeKey = "1D" | "5D" | "1M" | "3M" | "6M" | "YTD" | "1A" | "5A" | "MAX";
/** Temporalidades de las velas; la app deriva el rango de cada una. */
export type IntervalKey =
  | "1m"
  | "2m"
  | "5m"
  | "15m"
  | "30m"
  | "60m"
  | "90m"
  | "4h"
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

/** Open interest nocional en dólares de un periodo (cripto). */
export interface OpenInterestPoint {
  time: number;
  value: number;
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
  /** Historial de open interest (dólares) para el heatmap de liquidaciones. */
  openInterest?: OpenInterestPoint[];
  cache: string;
  age: number;
  /** Eventos del periodo (dividendos, splits, resultados, noticias). */
  events?: ChartEvent[];
  /** Cierres ajustados por dividendos/splits, alineados con `candles`. */
  adjClose?: (number | null)[];
  fiftyDayAverage?: number | null;
  twoHundredDayAverage?: number | null;
  preMarketHigh?: number | null;
  preMarketLow?: number | null;
  postMarketHigh?: number | null;
  postMarketLow?: number | null;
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
  /** Extras opcionales (premercado/trascierre, fundamentales ligeros, horario). */
  preMarketPrice?: number | null;
  preMarketChange?: number | null;
  preMarketChangePercent?: number | null;
  postMarketPrice?: number | null;
  postMarketChange?: number | null;
  postMarketChangePercent?: number | null;
  regularMarketTime?: number | null;
  trailingPE?: number | null;
  dividendYield?: number | null;
  averageDailyVolume?: number | null;
  bid?: number | null;
  ask?: number | null;
  earningsTimestamp?: number | null;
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

export type WatchFlag = "red" | "amber" | "green" | "blue";

export interface WatchItem {
  symbol: string;
  name: string;
  section: string;
  /** Banderita de color de la lista. */
  flag?: WatchFlag;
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
  | "lupown"
  | "lpwn_overlay"
  | "liq_heatmap"
  | "pro_divergence"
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
  /** Números (periodos, niveles, interruptores 0/1) y colores hexadecimales. */
  params: Record<string, number | string>;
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
  | "linear_pencil"
  | "divergence"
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
  /** Grosor del trazo en píxeles (1–4). Si falta, el grosor por defecto del tipo. */
  width?: number;
  locked?: boolean;
  hidden?: boolean;
  /** ID de la alerta de cruce vinculada (se elimina automáticamente al borrar el dibujo). */
  alertId?: string;
  /** Panel donde vive el dibujo: omitido = gráfico principal; si no, ID del indicador o "script:<id>". */
  pane?: string;
  /** ID compartido entre dos líneas de divergencia emparejadas (precio + oscilador). */
  pairId?: string;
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
  /** Apariencia: temas y modificadores visuales. */
  appearance: AppearanceSettings;
  /** Modo de presentación del gráfico (tipo de serie, escala, horario extendido…). */
  chartDisplay: ChartDisplaySettings;
  /** Símbolos superpuestos en la vista Comparar (máx. 4). */
  compareSymbols: string[];
  /** Alertas configuradas por el usuario (máx. 200). */
  alerts: AlertRule[];
  /** Historial de alertas disparadas (máx. 200). */
  alertLog: AlertLogEntry[];
  /** Configuración de canales de aviso (Telegram/Discord y avisos locales). */
  alertChannels: AlertChannelSettings;
  /** Diario y notas fijadas a velas. */
  notes: NoteEntry[];
  /** Tesis por símbolo ("AAPL" → tesis). */
  theses: Record<string, ThesisEntry>;
  /** Cartera contable (separada del panel de órdenes de práctica). */
  ledgerAccounts: LedgerAccount[];
  ledgerEntries: LedgerEntry[];
  ledgerSettings: LedgerSettings;
  /** Diseños de multi-gráfico. */
  layouts: ChartLayout[];
  activeLayoutId: string | null;
  /** Pantallas del screener guardadas. */
  savedScreens: SavedScreen[];
  watchlistView: WatchlistView;
  heatmapPeriod: HeatmapPeriod;
  heatmapWeight: HeatmapWeight;
  /** Listas de seguimiento con nombre (la lista activa se sincroniza con `state.watchlist`). */
  watchLists: WatchList[];
  activeWatchListId: string | null;
  /** Conjuntos de indicadores guardados como plantilla. */
  indicatorTemplates: IndicatorTemplate[];
  /** Plantillas completas de gráfico (tipo, indicadores y dibujos). */
  chartTemplates: ChartTemplate[];
  /** Preferencias de las herramientas de dibujo. */
  drawingTools: DrawingToolSettings;
  /** Símbolos de la cinta superior, editables por el usuario. */
  stripSymbols: string[];
  /** Temporalidades que se muestran en la barra de la cabecera (en orden de barra). */
  timeframes: IntervalKey[];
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

/* ------------------------------------------------------------------ */
/* Apariencia                                                          */
/* ------------------------------------------------------------------ */

export type ThemeId = "cyber" | "midnight" | "light" | "gold" | "abyss";
export type ColorSchemeId = "classic" | "colorblind" | "mono";
export type DensityId = "compact" | "normal" | "spacious";
export type RadiusId = "sharp" | "soft" | "round";

export interface AppearanceSettings {
  theme: ThemeId;
  colorScheme: ColorSchemeId;
  density: DensityId;
  radius: RadiusId;
  /** Brillos y sombras neón. */
  glow: boolean;
}

/* ------------------------------------------------------------------ */
/* Presentación del gráfico                                            */
/* ------------------------------------------------------------------ */

export type ChartType =
  | "candles"
  | "hollow"
  | "heikin_ashi"
  | "bars"
  | "hlc"
  | "line"
  | "line_markers"
  | "step"
  | "area"
  | "baseline"
  | "columns";

export type PriceScaleMode = "auto" | "log" | "percent" | "indexed";
export type ChartTimezoneMode = "exchange" | "local" | "utc";

export interface ChartDisplaySettings {
  chartType: ChartType;
  scaleMode: PriceScaleMode;
  invertScale: boolean;
  /** Incluye velas de premercado y trascierre (si el proveedor las da). */
  extendedHours: boolean;
  timezone: ChartTimezoneMode;
  showVolume: boolean;
  showGrid: boolean;
  /** Marcadores de dividendos, splits, resultados y noticias. */
  showEvents: boolean;
  showCountdown: boolean;
  /** Modo retorno total: usa cierres ajustados por dividendos cuando existen. */
  totalReturn: boolean;
  /** Niveles automáticos de soporte/resistencia (máximos y mínimos relevantes). */
  autoLevels: boolean;
}

export type ChartEventType = "dividend" | "split" | "earnings" | "news";

export interface ChartEvent {
  /** Marca temporal Unix en segundos. */
  time: number;
  type: ChartEventType;
  label: string;
  value?: number | null;
}

/* ------------------------------------------------------------------ */
/* Alertas                                                             */
/* ------------------------------------------------------------------ */

export type AlertConditionType =
  | "price_cross"
  | "percent_change"
  | "indicator_cross"
  | "week52"
  | "volume_multiple"
  | "drawing_cross"
  | "date_reminder";

export type AlertDirection = "above" | "below" | "either";
export type AlertRecurrence = "once" | "once_per_session" | "always";
export type AlertChannel =
  | "toast"
  | "desktop"
  | "sound"
  | "title"
  | "telegram"
  | "discord";

export interface AlertCondition {
  type: AlertConditionType;
  /** Nivel de precio, nivel de RSI o instante (ms) del recordatorio de fecha. */
  level?: number | null;
  direction?: AlertDirection;
  /** Variación diaria en % (valor absoluto) para percent_change. */
  pct?: number | null;
  /** Indicador a vigilar para indicator_cross. */
  indicator?: "sma" | "ema" | "rsi" | null;
  /** Periodo del indicador (20, 50, 200…). */
  period?: number | null;
  /** Máximo o mínimo de 52 semanas. */
  extreme?: "high" | "low" | null;
  /** Múltiplo del volumen medio para volume_multiple. */
  multiple?: number | null;
  /** Dibujo (línea) sobre el que avisar. */
  drawingId?: string | null;
  /** Texto del recordatorio de fecha o mensaje personalizado. */
  text?: string | null;
}

export interface AlertRule {
  id: string;
  symbol: string;
  name: string;
  condition: AlertCondition;
  recurrence: AlertRecurrence;
  /** Segundos mínimos entre avisos cuando recurrence === "always". */
  cooldownSec: number;
  channels: AlertChannel[];
  enabled: boolean;
  createdAt: number;
  lastTriggeredAt: number | null;
  /** Clave interna de sesión para "una vez por sesión". */
  lastFiredKey?: string | null;
  triggerCount: number;
}

export interface AlertLogEntry {
  id: string;
  ruleId: string;
  symbol: string;
  title: string;
  detail: string;
  price: number | null;
  at: number;
  channels: AlertChannel[];
}

export interface AlertChannelSettings {
  toast: boolean;
  desktop: boolean;
  sound: boolean;
  title: boolean;
  telegramEnabled: boolean;
  telegramToken: string;
  telegramChatId: string;
  discordEnabled: boolean;
  discordWebhookUrl: string;
}

/* ------------------------------------------------------------------ */
/* Notas, tesis y diario                                               */
/* ------------------------------------------------------------------ */

export type NoteKind = "journal" | "pin";

export interface NoteEntry {
  id: string;
  symbol: string;
  kind: NoteKind;
  text: string;
  /** Instante en ms en que se escribió. */
  at: number;
  /** Precio del activo al escribir la nota. */
  price: number | null;
  /** Vela a la que está fijada (notas "pin"): misma marca que usa el gráfico. */
  pinnedTime?: number | string | null;
  pinnedPrice?: number | null;
}

export interface ThesisEntry {
  why: string;
  target: string;
  exit: string;
  /** Notas libres del formulario de tesis (opcional). */
  notes?: string;
  updatedAt: number;
}

/* ------------------------------------------------------------------ */
/* Cartera contable (separada del panel de órdenes)                    */
/* ------------------------------------------------------------------ */

export type LedgerAccountKind = "broker" | "retirement" | "crypto" | "other";

export interface LedgerAccount {
  id: string;
  name: string;
  kind: LedgerAccountKind;
  currency: string;
  createdAt: number;
}

export type LedgerEntryType =
  | "buy"
  | "sell"
  | "dividend"
  | "split"
  | "deposit"
  | "withdraw"
  | "fee"
  | "interest";

export interface LedgerEntry {
  id: string;
  accountId: string;
  type: LedgerEntryType;
  /** Instante en ms. */
  date: number;
  symbol?: string | null;
  name?: string | null;
  quantity?: number | null;
  price?: number | null;
  /** Importe para dividendos, depósitos, retiradas, comisiones e intereses. */
  amount?: number | null;
  /** Ratio de split (2 = 2×1). */
  ratio?: number | null;
  fee?: number | null;
  note?: string | null;
}

export interface LedgerSettings {
  /** Símbolo de referencia para comparar la cartera (p. ej. SPY). */
  benchmark: string;
}

/* ------------------------------------------------------------------ */
/* Multi-gráfico                                                       */
/* ------------------------------------------------------------------ */

export type PaneLayoutId = "single" | "two_cols" | "two_rows" | "one_two" | "grid";

export interface LayoutPaneConfig {
  id: string;
  symbol: string;
  range: RangeKey;
  interval: IntervalKey;
}

export interface ChartLayout {
  id: string;
  name: string;
  layout: PaneLayoutId;
  panes: LayoutPaneConfig[];
  syncSymbol: boolean;
  syncInterval: boolean;
  syncCrosshair: boolean;
  syncTime: boolean;
  multiTimeframe?: boolean;
  /** Formato del diseño; desde 2 la sincronización de crosshair es configurable. */
  version?: number;
  updatedAt: number;
}

/* ------------------------------------------------------------------ */
/* Watchlist, tabla, mapa de calor y screener                          */
/* ------------------------------------------------------------------ */

export type WatchlistView = "list" | "table" | "heatmap";
export type HeatmapPeriod = "1D" | "1W" | "1M" | "YTD" | "1Y";
export type HeatmapWeight = "cap" | "equal";

export interface WatchList {
  id: string;
  name: string;
  items: WatchItem[];
}

export interface ScreenerRow {
  symbol: string;
  name: string;
  price: number | null;
  changePct: number | null;
  perf1w: number | null;
  perf1m: number | null;
  perfYtd: number | null;
  perf1y: number | null;
  rsi14: number | null;
  sma50: number | null;
  sma200: number | null;
  /** Distancia (%) al cierre respecto a la SMA de 50 sesiones. */
  dist50: number | null;
  dist200: number | null;
  /** Distancia (%) al máximo de 52 semanas (negativa o 0). */
  off52High: number | null;
  pe: number | null;
  dividendYield: number | null;
  marketCap: number | null;
  avgVolume: number | null;
  relVolume: number | null;
  /** Próxima fecha de resultados (ms) si se conoce. */
  nextEarnings: number | null;
  /** Cierres recientes para la minigráfica. */
  spark?: number[];
}

export type ScreenField =
  | "price"
  | "changePct"
  | "perf1w"
  | "perf1m"
  | "perfYtd"
  | "perf1y"
  | "rsi14"
  | "dist50"
  | "dist200"
  | "off52High"
  | "pe"
  | "dividendYield"
  | "marketCap"
  | "relVolume";

export interface ScreenFilter {
  field: ScreenField;
  min?: number | null;
  max?: number | null;
}

export interface SavedScreen {
  id: string;
  name: string;
  query: string;
  preset?: string | null;
  filters: ScreenFilter[];
  createdAt: number;
}

/* ------------------------------------------------------------------ */
/* Plantillas y herramientas de dibujo                                 */
/* ------------------------------------------------------------------ */

export interface IndicatorTemplate {
  id: string;
  name: string;
  indicators: IndicatorConfig[];
  createdAt: number;
}

/** Plantilla completa de gráfico: tipo de serie, indicadores y dibujos. */
export interface ChartTemplate {
  id: string;
  name: string;
  display: ChartDisplaySettings;
  indicators: IndicatorConfig[];
  drawings: Drawing[];
  createdAt: number;
}

export interface DrawingToolSettings {
  /** Imán: los puntos nuevos se ajustan al OHLC de la vela más cercana. */
  magnet: boolean;
  /** Mantener la herramienta activa tras crear un dibujo. */
  stayInMode: boolean;
}

/* ------------------------------------------------------------------ */
/* Investigación: fundamentales, financieros, noticias, calendario     */
/* ------------------------------------------------------------------ */

export interface Fundamentals {
  symbol: string;
  asOf: number;
  name?: string | null;
  sector?: string | null;
  industry?: string | null;
  website?: string | null;
  country?: string | null;
  employees?: number | null;
  summary?: string | null;
  quoteType?: string | null;
  currency?: string | null;
  exchange?: string | null;
  marketCap?: number | null;
  enterpriseValue?: number | null;
  trailingPE?: number | null;
  forwardPE?: number | null;
  pegRatio?: number | null;
  priceToBook?: number | null;
  priceToSales?: number | null;
  epsTrailing?: number | null;
  epsForward?: number | null;
  dividendRate?: number | null;
  dividendYield?: number | null;
  payoutRatio?: number | null;
  exDividendDate?: number | null;
  fiveYearAvgDividendYield?: number | null;
  beta?: number | null;
  fiftyTwoWeekHigh?: number | null;
  fiftyTwoWeekLow?: number | null;
  fiftyDayAverage?: number | null;
  twoHundredDayAverage?: number | null;
  sharesOutstanding?: number | null;
  floatShares?: number | null;
  heldPercentInsiders?: number | null;
  heldPercentInstitutions?: number | null;
  shortPercentOfFloat?: number | null;
  shortRatio?: number | null;
  avgVolume?: number | null;
  volume?: number | null;
  revenue?: number | null;
  revenueGrowth?: number | null;
  grossMargins?: number | null;
  operatingMargins?: number | null;
  profitMargins?: number | null;
  ebitda?: number | null;
  returnOnEquity?: number | null;
  returnOnAssets?: number | null;
  totalCash?: number | null;
  totalDebt?: number | null;
  debtToEquity?: number | null;
  currentRatio?: number | null;
  quickRatio?: number | null;
  freeCashflow?: number | null;
  operatingCashflow?: number | null;
  bookValue?: number | null;
  recommendationKey?: string | null;
  recommendationMean?: number | null;
  numberOfAnalystOpinions?: number | null;
  targetMean?: number | null;
  targetHigh?: number | null;
  targetLow?: number | null;
  targetMedian?: number | null;
  earningsDate?: number | null;
  revenueEstimate?: number | null;
  earningsEstimate?: number | null;
  netAssets?: number | null;
  expenseRatio?: number | null;
  category?: string | null;
  navPrice?: number | null;
  totalHoldings?: number | null;
}

export interface FinancialPeriod {
  date: string;
  revenue?: number | null;
  netIncome?: number | null;
  eps?: number | null;
  grossProfit?: number | null;
  operatingIncome?: number | null;
  ebitda?: number | null;
  freeCashFlow?: number | null;
  operatingCashFlow?: number | null;
}

export interface EarningsSurprise {
  date: string;
  actual?: number | null;
  estimate?: number | null;
  surprisePct?: number | null;
}

export interface RecommendationTrend {
  period: string;
  strongBuy: number;
  buy: number;
  hold: number;
  sell: number;
  strongSell: number;
}

export interface Financials {
  symbol: string;
  annual: FinancialPeriod[];
  quarterly: FinancialPeriod[];
  epsHistory: { date: string; eps: number }[];
  earningsSurprises: EarningsSurprise[];
  recommendations: RecommendationTrend[];
  targets: {
    current: number | null;
    low: number | null;
    median: number | null;
    high: number | null;
  } | null;
}

export interface NewsItem {
  id: string;
  title: string;
  publisher?: string | null;
  link: string;
  publishedAt: number;
  symbols: string[];
  thumbnail?: string | null;
}

/** Fuentes del visor de noticias de mercado. */
export type MarketNewsSourceId = "coindesk" | "investing" | "fxstreet";

/** Noticia de un feed RSS externo (CoinDesk, Investing.com o FXStreet). */
export interface MarketNewsItem {
  id: string;
  source: MarketNewsSourceId | string;
  title: string;
  link: string;
  /** Instante en ms (0 si el feed no trae fecha válida). */
  publishedAt: number;
  summary?: string | null;
  image?: string | null;
}

export interface CalendarEvent {
  id: string;
  symbol: string;
  name: string;
  type: "earnings" | "ex_dividend" | "dividend" | "split" | "macro";
  /** Instante en ms. */
  date: number;
  time?: "pre" | "post" | "during" | null;
  amount?: number | null;
  estimate?: number | null;
  detail?: string | null;
}

/* ------------------------------------------------------------------ */
/* Opciones                                                            */
/* ------------------------------------------------------------------ */

export interface OptionQuote {
  contractSymbol?: string | null;
  strike: number;
  lastPrice: number | null;
  bid: number | null;
  ask: number | null;
  change: number | null;
  percentChange: number | null;
  volume: number | null;
  openInterest: number | null;
  impliedVolatility: number | null;
  inTheMoney: boolean;
}

export interface OptionsSnapshot {
  symbol: string;
  underlyingPrice: number | null;
  /** Vencimientos disponibles (instantes en ms). */
  expirations: number[];
  /** Vencimiento de la cadena devuelta (ms). */
  expiration: number;
  calls: OptionQuote[];
  puts: OptionQuote[];
  fetchedAt: number;
}

/* ------------------------------------------------------------------ */
/* Mercados                                                            */
/* ------------------------------------------------------------------ */

export interface MoverRow {
  symbol: string;
  name: string;
  price: number | null;
  changePct: number | null;
  volume?: number | null;
  marketCap?: number | null;
}

export interface SectorRow {
  symbol: string;
  name: string;
  changePct: number | null;
}

export interface MarketMovers {
  gainers: MoverRow[];
  losers: MoverRow[];
  active: MoverRow[];
  trending: MoverRow[];
  sectors: SectorRow[];
  fetchedAt: number;
}

/* ------------------------------------------------------------------ */
/* Integraciones y exportaciones                                       */
/* ------------------------------------------------------------------ */

export interface WebhookInput {
  channel: "telegram" | "discord";
  token?: string;
  chatId?: string;
  webhookUrl?: string;
  text: string;
}

export interface WebhookResult {
  ok: boolean;
  error?: string | null;
}

export interface ExportResult {
  path: string;
}
