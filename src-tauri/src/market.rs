// Rutas de datos de mercado — port de server/api.py de ChartDesk.
// chart (v8/finance/chart), quotes (v7/finance/quote con crumb, con respaldo spark),
// sparks (v8/finance/spark), search (v1/finance/search) y fred (CSV público).
// Cada ruta valida sus parámetros, usa la caché TTL y sirve el último buen dato si el
// proveedor falla.

use crate::cache::TtlCache;
use crate::fred::parse_fred_csv;
use crate::models::{
    ChartResponse, Candle, FredPoint, Quote, SearchResult, SparkSeries,
};
use crate::upstream::{encode_component, Yahoo, TOOL_UA, YAHOO_BASE};
use serde_json::Value;

const TTL_CHART_LIVE: u64 = 5;
const TTL_CHART_PAST: u64 = 60;
const TTL_CHART_LONG: u64 = 300;
const TTL_QUOTE: u64 = 4;
const TTL_SPARK: u64 = 60;
const TTL_SEARCH: u64 = 60;
const TTL_SEARCH_EMPTY: u64 = 5;
const TTL_FRED: u64 = 6 * 3600;
const QUOTE_MAX: usize = 50;
const SPARK_MAX: usize = 100;
const SPARK_CHUNK: usize = 20;
const FRED_BASE: &str = "https://fred.stlouisfed.org/";

pub const INTERVALS: &[&str] = &[
    "1m", "2m", "5m", "15m", "30m", "60m", "90m", "1h", "1d", "5d", "1wk", "1mo", "3mo",
];
pub const CHART_RANGES: &[&str] = &[
    "1d", "5d", "2d", "7d", "10d", "20d", "30d", "60d", "1mo", "3mo", "6mo", "1y", "2y", "5y",
    "10y", "ytd", "max",
];

pub struct MarketService {
    yahoo: Yahoo,
    cache: TtlCache,
}

impl MarketService {
    pub fn new() -> Self {
        Self {
            yahoo: Yahoo::new(),
            cache: TtlCache::new(),
        }
    }

    // ---- capa de caché + proveedor -------------------------------------------------------

    async fn load_json(&self, url: &str) -> Result<Value, String> {
        let (status, body) = self.yahoo.get(url, "application/json").await?;
        let parsed: Option<Value> = serde_json::from_slice(&body).ok();
        if (200..300).contains(&status) {
            return parsed.ok_or_else(|| "Yahoo envió una respuesta ilegible".to_string());
        }
        Err(provider_error(parsed.as_ref(), status))
    }

    async fn load_json_with_crumb(&self, url: &str) -> Result<Value, String> {
        let (status, body) = self.yahoo.get_with_crumb(url, "application/json").await?;
        let parsed: Option<Value> = serde_json::from_slice(&body).ok();
        if (200..300).contains(&status) {
            return parsed.ok_or_else(|| "Yahoo envió una respuesta ilegible".to_string());
        }
        Err(provider_error(parsed.as_ref(), status))
    }

    async fn fetch(
        &self,
        url: &str,
        ttl: u64,
        crumb: bool,
    ) -> Result<(Value, String, u64), String> {
        if let Some((body, age)) = self.cache.get(url) {
            return Ok((body, "hit".to_string(), age));
        }
        let loaded = if crumb {
            self.load_json_with_crumb(url).await
        } else {
            self.load_json(url).await
        };
        match loaded {
            Ok(body) => {
                self.cache.put(url, ttl, body.clone());
                Ok((body, "miss".to_string(), 0))
            }
            Err(err) => {
                if let Some((body, age)) = self.cache.stale(url) {
                    Ok((body, "stale".to_string(), age))
                } else {
                    Err(err)
                }
            }
        }
    }

    // ---- chart ----------------------------------------------------------------------------

    pub async fn chart(
        &self,
        symbol: &str,
        range: &str,
        interval: &str,
        prepost: bool,
    ) -> Result<ChartResponse, String> {
        let sym = clean_symbol(symbol)?;
        if !CHART_RANGES.contains(&range) {
            return Err(format!("Rango no válido: {range}"));
        }
        if !INTERVALS.contains(&interval) {
            return Err(format!("Intervalo no válido: {interval}"));
        }
        let url = format!(
            "{YAHOO_BASE}v8/finance/chart/{}?range={}&interval={}&includePrePost={}&events=div,split",
            encode_component(&sym),
            range,
            interval,
            if prepost { "true" } else { "false" }
        );
        let ttl = match range {
            "1d" | "5d" | "2d" | "7d" => TTL_CHART_LIVE,
            "1mo" | "3mo" | "6mo" | "ytd" | "10d" | "20d" | "30d" | "60d" => TTL_CHART_PAST,
            _ => TTL_CHART_LONG,
        };
        let (body, cache, age) = self.fetch(&url, ttl, false).await?;
        let mut parsed = parse_chart(&body, &sym)?;
        parsed.cache = cache;
        parsed.age = age;
        Ok(parsed)
    }

    // ---- quotes ---------------------------------------------------------------------------

    pub async fn quotes(&self, symbols: &[String]) -> Result<Vec<Quote>, String> {
        let mut syms: Vec<String> = Vec::new();
        for raw in symbols {
            let sym = clean_symbol(raw)?;
            if !syms.contains(&sym) {
                syms.push(sym);
            }
        }
        if syms.is_empty() {
            return Ok(Vec::new());
        }
        if syms.len() > QUOTE_MAX {
            return Err(format!("Máximo {QUOTE_MAX} símbolos por consulta"));
        }
        let joined = syms
            .iter()
            .map(|s| encode_component(s))
            .collect::<Vec<_>>()
            .join(",");
        let url = format!("{YAHOO_BASE}v7/finance/quote?symbols={joined}");
        match self.fetch(&url, TTL_QUOTE, true).await {
            Ok((body, _cache, _age)) => {
                let parsed = parse_quotes(&body, &syms);
                if parsed.is_empty() {
                    self.quotes_from_spark(&syms).await
                } else {
                    Ok(parsed)
                }
            }
            // Sin crumb o sin conexión con v7: los precios salen del endpoint spark.
            Err(_) => self.quotes_from_spark(&syms).await,
        }
    }

    async fn quotes_from_spark(&self, syms: &[String]) -> Result<Vec<Quote>, String> {
        let series = self.sparks(syms, "1d", "15m").await?;
        let mut out = Vec::new();
        for s in series {
            let Some(&price) = s.closes.last() else {
                continue;
            };
            let prev = s.previous_close;
            let change = prev.map(|p| price - p);
            let change_percent = prev
                .filter(|p| *p != 0.0)
                .map(|p| (price - p) / p * 100.0);
            out.push(Quote {
                symbol: s.symbol.clone(),
                name: s.symbol,
                price,
                previous_close: prev,
                change,
                change_percent,
                day_high: None,
                day_low: None,
                volume: None,
                currency: None,
                exchange: None,
                market_state: None,
                quote_type: None,
                fifty_two_week_high: None,
                fifty_two_week_low: None,
                market_cap: None,
                fallback: true,
            });
        }
        Ok(out)
    }

    // ---- sparks ---------------------------------------------------------------------------

    pub async fn sparks(
        &self,
        symbols: &[String],
        range: &str,
        interval: &str,
    ) -> Result<Vec<SparkSeries>, String> {
        let mut syms: Vec<String> = Vec::new();
        for raw in symbols {
            let sym = clean_symbol(raw)?;
            if !syms.contains(&sym) {
                syms.push(sym);
            }
        }
        if syms.is_empty() {
            return Ok(Vec::new());
        }
        if syms.len() > SPARK_MAX {
            return Err(format!("Máximo {SPARK_MAX} símbolos por consulta"));
        }
        let mut out: Vec<SparkSeries> = Vec::new();
        for chunk in syms.chunks(SPARK_CHUNK) {
            let joined = chunk
                .iter()
                .map(|s| encode_component(s))
                .collect::<Vec<_>>()
                .join(",");
            let url = format!(
                "{YAHOO_BASE}v8/finance/spark?symbols={joined}&range={range}&interval={interval}"
            );
            let (body, _cache, _age) = self.fetch(&url, TTL_SPARK, false).await?;
            for series in parse_sparks(&body) {
                if !out.iter().any(|s| s.symbol == series.symbol) {
                    out.push(series);
                }
            }
        }
        Ok(out)
    }

    // ---- search ---------------------------------------------------------------------------

    pub async fn search(&self, query: &str) -> Result<Vec<SearchResult>, String> {
        let q = query.trim();
        if q.is_empty() {
            return Ok(Vec::new());
        }
        if q.chars().count() > 64 {
            return Err("Búsqueda demasiado larga".into());
        }
        let url = format!(
            "{YAHOO_BASE}v1/finance/search?q={}&quotesCount=12&newsCount=0&listsCount=0",
            encode_component(q)
        );
        let (body, cache, _age) = self.fetch(&url, TTL_SEARCH, false).await?;
        let results = parse_search(&body);
        if results.is_empty() && cache == "miss" {
            // Una respuesta vacía pudo ser un fallo momentáneo de Yahoo: se guarda poco tiempo.
            self.cache.put(&url, TTL_SEARCH_EMPTY, body);
        }
        Ok(results)
    }

    // ---- fred -----------------------------------------------------------------------------

    pub async fn fred(&self, id: &str) -> Result<Vec<FredPoint>, String> {
        let sid = id.trim();
        let valid = !sid.is_empty()
            && sid.len() <= 40
            && sid
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '_');
        if !valid {
            return Err("id: un identificador de serie FRED como DGS10".into());
        }
        let url = format!("{FRED_BASE}graph/fredgraph.csv?id={sid}");
        if let Some((body, _age)) = self.cache.get(&url) {
            return Ok(parse_fred_csv(&body.as_str().unwrap_or("")));
        }
        match self.yahoo.get_with_ua(&url, "text/csv,*/*", TOOL_UA).await {
            Ok((status, bytes)) if (200..300).contains(&status) => {
                let text = String::from_utf8_lossy(&bytes).to_string();
                let body = Value::String(text.clone());
                self.cache.put(&url, TTL_FRED, body.clone());
                Ok(parse_fred_csv(&text))
            }
            Ok((status, _)) => {
                if let Some((body, _age)) = self.cache.stale(&url) {
                    return Ok(parse_fred_csv(&body.as_str().unwrap_or("")));
                }
                Err(format!("FRED respondió HTTP {status}"))
            }
            Err(err) => {
                if let Some((body, _age)) = self.cache.stale(&url) {
                    return Ok(parse_fred_csv(&body.as_str().unwrap_or("")));
                }
                Err(err)
            }
        }
    }
}

// ---- validación ---------------------------------------------------------------------------

pub fn clean_symbol(input: &str) -> Result<String, String> {
    let sym = input.trim().to_ascii_uppercase();
    let ok_len = !sym.is_empty() && sym.len() <= 20;
    let ok_chars = sym
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '^' | '.' | '=' | '&' | '-' | '+'));
    if ok_len && ok_chars {
        Ok(sym)
    } else {
        Err(format!("Símbolo no válido: {input}"))
    }
}

fn provider_error(parsed: Option<&Value>, status: u16) -> String {
    let detail = parsed.and_then(|v| {
        v.pointer("/chart/error/description")
            .or_else(|| v.pointer("/quoteResponse/error/description"))
            .or_else(|| v.pointer("/finance/error/description"))
            .or_else(|| v.pointer("/error"))
            .and_then(|d| d.as_str())
    });
    match detail {
        Some(d) if !d.is_empty() => format!("Yahoo: {d}"),
        _ => format!("Yahoo respondió HTTP {status}"),
    }
}

// ---- parseo -------------------------------------------------------------------------------

fn num_from(value: &Value, key: &str) -> Option<f64> {
    value.get(key).and_then(|v| v.as_f64())
}

fn str_from(value: &Value, key: &str) -> Option<String> {
    value
        .get(key)
        .and_then(|v| v.as_str())
        .map(|s| s.to_string())
        .filter(|s| !s.is_empty())
}

fn arr_at(arr: Option<&Vec<Value>>, index: usize) -> Option<f64> {
    arr.and_then(|a| a.get(index)).and_then(|v| v.as_f64())
}

pub fn parse_chart(body: &Value, symbol: &str) -> Result<ChartResponse, String> {
    let result = body
        .pointer("/chart/result/0")
        .ok_or_else(|| format!("Yahoo no devolvió datos para {symbol}"))?;
    let meta = result.get("meta").cloned().unwrap_or(Value::Null);
    let timestamps = result
        .get("timestamp")
        .and_then(|v| v.as_array())
        .cloned()
        .unwrap_or_default();
    let quote = result.pointer("/indicators/quote/0");
    let opens = quote.and_then(|q| q.get("open")).and_then(|v| v.as_array());
    let highs = quote.and_then(|q| q.get("high")).and_then(|v| v.as_array());
    let lows = quote.and_then(|q| q.get("low")).and_then(|v| v.as_array());
    let closes = quote
        .and_then(|q| q.get("close"))
        .and_then(|v| v.as_array());
    let volumes = quote
        .and_then(|q| q.get("volume"))
        .and_then(|v| v.as_array());

    let mut candles: Vec<Candle> = Vec::new();
    for (i, ts) in timestamps.iter().enumerate() {
        let Some(time) = ts.as_i64() else {
            continue;
        };
        let (Some(close), Some(open)) = (arr_at(closes, i), arr_at(opens, i)) else {
            continue;
        };
        if !close.is_finite() || !open.is_finite() {
            continue;
        }
        let high = arr_at(highs, i).unwrap_or(close.max(open));
        let low = arr_at(lows, i).unwrap_or(close.min(open));
        let volume = arr_at(volumes, i).unwrap_or(0.0);
        candles.push(Candle {
            time,
            open,
            high,
            low,
            close,
            volume: if volume.is_finite() { volume } else { 0.0 },
        });
    }
    if candles.is_empty() {
        return Err(format!("Sin velas disponibles para {symbol}"));
    }
    candles.sort_by_key(|c| c.time);

    let name = str_from(&meta, "longName").or_else(|| str_from(&meta, "shortName"));
    Ok(ChartResponse {
        symbol: symbol.to_string(),
        name,
        currency: str_from(&meta, "currency"),
        exchange: str_from(&meta, "fullExchangeName").or_else(|| str_from(&meta, "exchangeName")),
        timezone: str_from(&meta, "exchangeTimezoneName").or_else(|| str_from(&meta, "timezone")),
        instrument_type: str_from(&meta, "instrumentType"),
        regular_market_price: num_from(&meta, "regularMarketPrice"),
        previous_close: num_from(&meta, "chartPreviousClose")
            .or_else(|| num_from(&meta, "previousClose")),
        fifty_two_week_high: num_from(&meta, "fiftyTwoWeekHigh"),
        fifty_two_week_low: num_from(&meta, "fiftyTwoWeekLow"),
        day_high: num_from(&meta, "regularMarketDayHigh"),
        day_low: num_from(&meta, "regularMarketDayLow"),
        volume: num_from(&meta, "regularMarketVolume"),
        candles,
        cache: "miss".to_string(),
        age: 0,
    })
}

pub fn parse_quotes(body: &Value, requested: &[String]) -> Vec<Quote> {
    let arr = body
        .pointer("/quoteResponse/result")
        .and_then(|v| v.as_array())
        .cloned()
        .unwrap_or_default();
    let mut out = Vec::new();
    for item in &arr {
        let Some(symbol) = str_from(item, "symbol") else {
            continue;
        };
        let Some(price) = num_from(item, "regularMarketPrice") else {
            continue;
        };
        let previous_close =
            num_from(item, "regularMarketPreviousClose").or_else(|| num_from(item, "chartPreviousClose"));
        let change = num_from(item, "regularMarketChange")
            .or_else(|| previous_close.map(|p| price - p));
        let change_percent = num_from(item, "regularMarketChangePercent").or_else(|| {
            previous_close
                .filter(|p| *p != 0.0)
                .map(|p| (price - p) / p * 100.0)
        });
        let name = str_from(item, "shortName")
            .or_else(|| str_from(item, "longName"))
            .unwrap_or_else(|| symbol.clone());
        out.push(Quote {
            symbol,
            name,
            price,
            previous_close,
            change,
            change_percent,
            day_high: num_from(item, "regularMarketDayHigh"),
            day_low: num_from(item, "regularMarketDayLow"),
            volume: num_from(item, "regularMarketVolume"),
            currency: str_from(item, "currency"),
            exchange: str_from(item, "fullExchangeName").or_else(|| str_from(item, "exchange")),
            market_state: str_from(item, "marketState"),
            quote_type: str_from(item, "quoteType"),
            fifty_two_week_high: num_from(item, "fiftyTwoWeekHigh"),
            fifty_two_week_low: num_from(item, "fiftyTwoWeekLow"),
            market_cap: num_from(item, "marketCap"),
            fallback: false,
        });
    }
    // Conserva el orden pedido.
    out.sort_by_key(|q| {
        requested
            .iter()
            .position(|s| s == &q.symbol)
            .unwrap_or(usize::MAX)
    });
    out
}

fn parse_spark_symbol(key: &str, val: &Value) -> Option<SparkSeries> {
    // Forma v8: { "symbol": "AAPL", "close": [...], "previousClose": 123.4 }
    if let Some(closes) = val.get("close").and_then(|v| v.as_array()) {
        let symbol = val
            .get("symbol")
            .and_then(|v| v.as_str())
            .unwrap_or(key)
            .to_string();
        if symbol.is_empty() {
            return None;
        }
        let closes: Vec<f64> = closes.iter().filter_map(|v| v.as_f64()).collect();
        if closes.is_empty() {
            return None;
        }
        let previous_close = val
            .get("previousClose")
            .and_then(|v| v.as_f64())
            .or_else(|| val.get("chartPreviousClose").and_then(|v| v.as_f64()));
        return Some(SparkSeries {
            symbol,
            closes,
            previous_close,
        });
    }
    // Forma v7: { "symbol": "AAPL", "response": [{ meta, indicators: { quote: [{ close }] } }] }
    if let Some(symbol) = val.get("symbol").and_then(|v| v.as_str()) {
        if let Some(resp) = val.pointer("/response/0") {
            let closes: Vec<f64> = resp
                .pointer("/indicators/quote/0/close")
                .and_then(|v| v.as_array())
                .map(|a| a.iter().filter_map(|v| v.as_f64()).collect())
                .unwrap_or_default();
            if closes.is_empty() {
                return None;
            }
            let previous_close = resp
                .pointer("/meta/previousClose")
                .and_then(|v| v.as_f64())
                .or_else(|| resp.pointer("/meta/chartPreviousClose").and_then(|v| v.as_f64()));
            return Some(SparkSeries {
                symbol: symbol.to_string(),
                closes,
                previous_close,
            });
        }
    }
    None
}

pub fn parse_sparks(body: &Value) -> Vec<SparkSeries> {
    let mut out = Vec::new();
    if let Some(obj) = body.as_object() {
        for (key, val) in obj {
            if key == "spark" {
                continue;
            }
            if let Some(series) = parse_spark_symbol(key, val) {
                out.push(series);
            }
        }
        if let Some(results) = body.pointer("/spark/result").and_then(|v| v.as_array()) {
            for item in results {
                let key = item.get("symbol").and_then(|v| v.as_str()).unwrap_or("");
                if let Some(series) = parse_spark_symbol(key, item) {
                    out.push(series);
                }
            }
        }
    }
    out
}

pub fn parse_search(body: &Value) -> Vec<SearchResult> {
    let arr = body
        .get("quotes")
        .and_then(|v| v.as_array())
        .cloned()
        .unwrap_or_default();
    arr.iter()
        .filter_map(|item| {
            let symbol = str_from(item, "symbol")?;
            let name = str_from(item, "shortname")
                .or_else(|| str_from(item, "longname"))
                .unwrap_or_else(|| symbol.clone());
            Some(SearchResult {
                symbol,
                name,
                exchange: str_from(item, "exchDisp").or_else(|| str_from(item, "exchange")),
                quote_type: str_from(item, "quoteType"),
                type_disp: str_from(item, "typeDisp"),
            })
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn validates_symbols() {
        assert_eq!(clean_symbol(" aapl ").unwrap(), "AAPL");
        assert_eq!(clean_symbol("^GSPC").unwrap(), "^GSPC");
        assert_eq!(clean_symbol("BTC-USD").unwrap(), "BTC-USD");
        assert!(clean_symbol("").is_err());
        assert!(clean_symbol("DROP TABLE").is_err());
        assert!(clean_symbol("../../etc").is_err());
    }

    #[test]
    fn parses_chart_with_nulls() {
        let body = json!({
            "chart": {
                "result": [{
                    "meta": {
                        "currency": "USD",
                        "symbol": "AAPL",
                        "fullExchangeName": "NasdaqGS",
                        "longName": "Apple Inc.",
                        "regularMarketPrice": 231.5,
                        "chartPreviousClose": 229.0,
                        "fiftyTwoWeekHigh": 260.1,
                        "fiftyTwoWeekLow": 164.08,
                        "exchangeTimezoneName": "America/New_York",
                        "instrumentType": "EQUITY"
                    },
                    "timestamp": [1700000000, 1700003600, 1700007200],
                    "indicators": {
                        "quote": [{
                            "open": [100.0, null, 102.0],
                            "high": [101.0, null, 104.0],
                            "low": [99.0, null, 101.5],
                            "close": [100.5, null, 103.0],
                            "volume": [1000, null, 2000]
                        }]
                    }
                }],
                "error": null
            }
        });
        let chart = parse_chart(&body, "AAPL").unwrap();
        assert_eq!(chart.symbol, "AAPL");
        assert_eq!(chart.name.as_deref(), Some("Apple Inc."));
        assert_eq!(chart.previous_close, Some(229.0));
        assert_eq!(chart.candles.len(), 2);
        assert_eq!(chart.candles[1].close, 103.0);
        assert_eq!(chart.candles[1].volume, 2000.0);
    }

    #[test]
    fn parses_quotes_and_keeps_order() {
        let body = json!({
            "quoteResponse": {
                "result": [
                    {
                        "symbol": "MSFT",
                        "shortName": "Microsoft Corporation",
                        "regularMarketPrice": 450.0,
                        "regularMarketPreviousClose": 445.0,
                        "regularMarketChange": 5.0,
                        "regularMarketChangePercent": 1.1236,
                        "marketState": "REGULAR",
                        "fullExchangeName": "NasdaqGS"
                    },
                    {
                        "symbol": "AAPL",
                        "shortName": "Apple Inc.",
                        "regularMarketPrice": 230.0,
                        "regularMarketPreviousClose": 232.0,
                        "regularMarketChange": -2.0,
                        "regularMarketChangePercent": -0.8621,
                        "marketState": "REGULAR"
                    }
                ],
                "error": null
            }
        });
        let requested = vec!["AAPL".to_string(), "MSFT".to_string()];
        let quotes = parse_quotes(&body, &requested);
        assert_eq!(quotes.len(), 2);
        assert_eq!(quotes[0].symbol, "AAPL");
        assert_eq!(quotes[1].symbol, "MSFT");
        assert_eq!(quotes[0].change, Some(-2.0));
    }

    #[test]
    fn parses_both_spark_shapes() {
        let v8 = json!({
            "AAPL": {"symbol": "AAPL", "timestamp": [1, 2], "close": [10.0, null, 11.0], "previousClose": 9.5},
            "MSFT": {"symbol": "MSFT", "close": [], "previousClose": 1.0}
        });
        let series = parse_sparks(&v8);
        assert_eq!(series.len(), 1);
        assert_eq!(series[0].symbol, "AAPL");
        assert_eq!(series[0].closes, vec![10.0, 11.0]);
        assert_eq!(series[0].previous_close, Some(9.5));

        let v7 = json!({"spark": {"result": [
            {"symbol": "NVDA", "response": [{"meta": {"previousClose": 100.0}, "indicators": {"quote": [{"close": [101.0, 102.0]}]}}]}
        ]}});
        let series = parse_sparks(&v7);
        assert_eq!(series.len(), 1);
        assert_eq!(series[0].symbol, "NVDA");
        assert_eq!(series[0].closes, vec![101.0, 102.0]);
    }

    #[test]
    fn parses_search() {
        let body = json!({
            "quotes": [
                {"symbol": "BTC-USD", "shortname": "Bitcoin USD", "exchDisp": "CCC", "quoteType": "CRYPTOCURRENCY", "typeDisp": "Cryptocurrency"},
                {"shortname": "sin símbolo"}
            ]
        });
        let results = parse_search(&body);
        assert_eq!(results.len(), 1);
        assert_eq!(results[0].symbol, "BTC-USD");
        assert_eq!(results[0].name, "Bitcoin USD");
        assert_eq!(results[0].exchange.as_deref(), Some("CCC"));
    }
}
