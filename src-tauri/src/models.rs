use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Candle {
    pub time: i64,
    pub open: f64,
    pub high: f64,
    pub low: f64,
    pub close: f64,
    pub volume: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ChartEvent {
    /// Marca temporal Unix en segundos.
    pub time: i64,
    #[serde(rename = "type")]
    pub kind: String,
    pub label: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub value: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct OpenInterestPoint {
    /// Marca temporal Unix en segundos (inicio del periodo).
    pub time: i64,
    /// Open interest nocional en dólares estadounidenses.
    pub value: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChartResponse {
    pub symbol: String,
    pub name: Option<String>,
    pub currency: Option<String>,
    pub exchange: Option<String>,
    pub timezone: Option<String>,
    pub instrument_type: Option<String>,
    pub regular_market_price: Option<f64>,
    pub previous_close: Option<f64>,
    pub fifty_two_week_high: Option<f64>,
    pub fifty_two_week_low: Option<f64>,
    pub day_high: Option<f64>,
    pub day_low: Option<f64>,
    pub volume: Option<f64>,
    pub candles: Vec<Candle>,
    /// Historial de open interest (dólares) de cripto para el heatmap de liquidaciones.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub open_interest: Option<Vec<OpenInterestPoint>>,
    /// "miss" (llamada a Yahoo), "hit" (caché) o "stale" (último buen dato conocido).
    pub cache: String,
    pub age: u64,
    /// Eventos del periodo (dividendos, splits).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub events: Option<Vec<ChartEvent>>,
    /// Cierres ajustados por dividendos/splits, alineados con `candles`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub adj_close: Option<Vec<Option<f64>>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fifty_day_average: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub two_hundred_day_average: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pre_market_high: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pre_market_low: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub post_market_high: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub post_market_low: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Quote {
    pub symbol: String,
    pub name: String,
    pub price: f64,
    pub previous_close: Option<f64>,
    pub change: Option<f64>,
    pub change_percent: Option<f64>,
    pub day_high: Option<f64>,
    pub day_low: Option<f64>,
    pub volume: Option<f64>,
    pub currency: Option<String>,
    pub exchange: Option<String>,
    pub market_state: Option<String>,
    pub quote_type: Option<String>,
    pub fifty_two_week_high: Option<f64>,
    pub fifty_two_week_low: Option<f64>,
    pub market_cap: Option<f64>,
    /// true cuando el precio viene del endpoint spark (sin crumb) en lugar de v7/quote.
    pub fallback: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pre_market_price: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pre_market_change: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pre_market_change_percent: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub post_market_price: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub post_market_change: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub post_market_change_percent: Option<f64>,
    /// Instante en ms.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub regular_market_time: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub trailing_pe: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub dividend_yield: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub average_daily_volume: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bid: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ask: Option<f64>,
    /// Instante en ms.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub earnings_timestamp: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchResult {
    pub symbol: String,
    pub name: String,
    pub exchange: Option<String>,
    pub quote_type: Option<String>,
    pub type_disp: Option<String>,
    /// Exchange o proveedor de datos: "yahoo", "binance", "binance_futures", "coinbase", "bybit"...
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source: Option<String>,
    /// Categoría normalizada: "acciones", "futuros", "cripto", "materias-primas", "indices", "divisas".
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub category: Option<String>,
    /// Símbolo legible para la interfaz, p. ej. "BTC/USDT".
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub display: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SparkSeries {
    pub symbol: String,
    pub closes: Vec<f64>,
    pub previous_close: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FredPoint {
    pub date: String,
    pub value: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveInfo {
    pub path: String,
    pub bytes: u64,
    pub backups: usize,
    pub saved_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    pub name: String,
    pub version: String,
    pub data_dir: String,
    pub state_file: String,
    pub platform: String,
    pub backend: String,
}

// ---- Investigación: fundamentales, financieros, noticias, calendario ----------------------

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Fundamentals {
    pub symbol: String,
    /// Instante en ms.
    pub as_of: i64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sector: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub industry: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub website: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub country: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub employees: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub summary: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub quote_type: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub currency: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub exchange: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub market_cap: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub enterprise_value: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub trailing_pe: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub forward_pe: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub peg_ratio: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub price_to_book: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub price_to_sales: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub eps_trailing: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub eps_forward: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub dividend_rate: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub dividend_yield: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub payout_ratio: Option<f64>,
    /// Instante en ms.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ex_dividend_date: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub five_year_avg_dividend_yield: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub beta: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fifty_two_week_high: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fifty_two_week_low: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fifty_day_average: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub two_hundred_day_average: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub shares_outstanding: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub float_shares: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub held_percent_insiders: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub held_percent_institutions: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub short_percent_of_float: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub short_ratio: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub avg_volume: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub volume: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub revenue: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub revenue_growth: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub gross_margins: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub operating_margins: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub profit_margins: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ebitda: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub return_on_equity: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub return_on_assets: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub total_cash: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub total_debt: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub debt_to_equity: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub current_ratio: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub quick_ratio: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub free_cashflow: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub operating_cashflow: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub book_value: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub recommendation_key: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub recommendation_mean: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub number_of_analyst_opinions: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub target_mean: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub target_high: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub target_low: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub target_median: Option<f64>,
    /// Instante en ms.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub earnings_date: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub revenue_estimate: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub earnings_estimate: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub net_assets: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub expense_ratio: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub category: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub nav_price: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub total_holdings: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct FinancialPeriod {
    pub date: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub revenue: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub net_income: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub eps: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub gross_profit: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub operating_income: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ebitda: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub free_cash_flow: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub operating_cash_flow: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct EpsPoint {
    pub date: String,
    pub eps: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct EarningsSurprise {
    pub date: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub actual: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub estimate: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub surprise_pct: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct RecommendationTrend {
    pub period: String,
    pub strong_buy: i64,
    pub buy: i64,
    pub hold: i64,
    pub sell: i64,
    pub strong_sell: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct PriceTargets {
    pub current: Option<f64>,
    pub low: Option<f64>,
    pub median: Option<f64>,
    pub high: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Financials {
    pub symbol: String,
    pub annual: Vec<FinancialPeriod>,
    pub quarterly: Vec<FinancialPeriod>,
    pub eps_history: Vec<EpsPoint>,
    pub earnings_surprises: Vec<EarningsSurprise>,
    pub recommendations: Vec<RecommendationTrend>,
    pub targets: Option<PriceTargets>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct NewsItem {
    pub id: String,
    pub title: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub publisher: Option<String>,
    pub link: String,
    /// Instante en ms.
    pub published_at: i64,
    pub symbols: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub thumbnail: Option<String>,
}

/// Noticia de mercado de un feed RSS externo (CoinDesk, Investing.com, FXStreet).
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct MarketNewsItem {
    pub id: String,
    /// Identificador de la fuente: "coindesk", "investing" o "fxstreet".
    pub source: String,
    pub title: String,
    pub link: String,
    /// Instante en ms.
    pub published_at: i64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub summary: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub image: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct CalendarEvent {
    pub id: String,
    pub symbol: String,
    pub name: String,
    #[serde(rename = "type")]
    pub kind: String,
    /// Instante en ms.
    pub date: i64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub time: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub amount: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub estimate: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
}

// ---- Opciones -----------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct OptionQuote {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub contract_symbol: Option<String>,
    pub strike: f64,
    pub last_price: Option<f64>,
    pub bid: Option<f64>,
    pub ask: Option<f64>,
    pub change: Option<f64>,
    pub percent_change: Option<f64>,
    pub volume: Option<f64>,
    pub open_interest: Option<f64>,
    pub implied_volatility: Option<f64>,
    pub in_the_money: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct OptionsSnapshot {
    pub symbol: String,
    pub underlying_price: Option<f64>,
    /// Vencimientos disponibles (instantes en ms).
    pub expirations: Vec<i64>,
    /// Vencimiento de la cadena devuelta (ms).
    pub expiration: i64,
    pub calls: Vec<OptionQuote>,
    pub puts: Vec<OptionQuote>,
    pub fetched_at: i64,
}

// ---- Screener y mercados ------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ScreenerRow {
    pub symbol: String,
    pub name: String,
    pub price: Option<f64>,
    pub change_pct: Option<f64>,
    pub perf1w: Option<f64>,
    pub perf1m: Option<f64>,
    pub perf_ytd: Option<f64>,
    pub perf1y: Option<f64>,
    pub rsi14: Option<f64>,
    pub sma50: Option<f64>,
    pub sma200: Option<f64>,
    pub dist50: Option<f64>,
    pub dist200: Option<f64>,
    pub off52_high: Option<f64>,
    pub pe: Option<f64>,
    pub dividend_yield: Option<f64>,
    pub market_cap: Option<f64>,
    pub avg_volume: Option<f64>,
    pub rel_volume: Option<f64>,
    /// Próxima fecha de resultados (ms) si se conoce.
    pub next_earnings: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub spark: Option<Vec<f64>>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct MoverRow {
    pub symbol: String,
    pub name: String,
    pub price: Option<f64>,
    pub change_pct: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub volume: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub market_cap: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct SectorRow {
    pub symbol: String,
    pub name: String,
    pub change_pct: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct MarketMovers {
    pub gainers: Vec<MoverRow>,
    pub losers: Vec<MoverRow>,
    pub active: Vec<MoverRow>,
    pub trending: Vec<MoverRow>,
    pub sectors: Vec<SectorRow>,
    /// Instante en ms.
    pub fetched_at: i64,
}

// ---- Integraciones y exportaciones --------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct WebhookResult {
    pub ok: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ExportResult {
    pub path: String,
}

// ---- Libro de órdenes (DOM L2, solo lectura) ----------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct OrderBookLevel {
    pub price: f64,
    pub size: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OrderBookResponse {
    pub symbol: String,
    pub exchange: String,
    pub bids: Vec<OrderBookLevel>,
    pub asks: Vec<OrderBookLevel>,
    /// Instante en ms.
    pub timestamp_ms: i64,
}
