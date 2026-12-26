// Rutas de datos de mercado — port de server/api.py de ChartDesk.
// chart (v8/finance/chart), quotes (v7/finance/quote con crumb, con respaldo spark),
// sparks (v8/finance/spark), search (v1/finance/search) y fred (CSV público).
// Cada ruta valida sus parámetros, usa la caché TTL y sirve el último buen dato si el
// proveedor falla.

use crate::cache::TtlCache;
use crate::exchanges::{self, Exchange};
use crate::fred::parse_fred_csv;
use crate::models::{
    ChartEvent, ChartResponse, Candle, FredPoint, OpenInterestPoint, OrderBookResponse, Quote,
    SearchResult, SparkSeries,
};
use crate::upstream::{encode_component, Yahoo, TOOL_UA, YAHOO_BASE};
use serde_json::Value;
use std::collections::HashMap;
use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};

const TTL_CHART_LIVE: u64 = 5;
const TTL_CHART_PAST: u64 = 60;
const TTL_CHART_LONG: u64 = 300;
const TTL_QUOTE: u64 = 4;
const TTL_ORDER_BOOK: u64 = 2;
/// El open interest histórico de Binance cambia por periodo; 5 min basta y evita golpear la API.
const TTL_OPEN_INTEREST: u64 = 300;
const TTL_SPARK: u64 = 60;
const TTL_SEARCH: u64 = 60;
const TTL_SEARCH_EMPTY: u64 = 5;
const TTL_INSTRUMENTS: u64 = 12 * 3600;
const TTL_FRED: u64 = 6 * 3600;
const QUOTE_MAX: usize = 50;
const SPARK_MAX: usize = 100;
const SPARK_CHUNK: usize = 20;
/// Tope de velas base al paginar Coinbase (su API da 300 por petición; ~10 años diarios).
const COINBASE_MAX_BASE: i64 = 3654;
/// Peticiones simultáneas por oleada al paginar Coinbase.
const COINBASE_WAVE: usize = 6;
const FRED_BASE: &str = "https://fred.stlouisfed.org/";

pub const INTERVALS: &[&str] = &[
    "1m", "2m", "5m", "15m", "30m", "60m", "90m", "4h", "1h", "1d", "5d", "1wk", "1mo", "3mo",
];
pub const CHART_RANGES: &[&str] = &[
    "1d", "5d", "2d", "7d", "10d", "20d", "30d", "60d", "1mo", "3mo", "6mo", "1y", "2y", "5y",
    "10y", "ytd", "max",
];

#[derive(Clone)]
pub struct MarketService {
    yahoo: Arc<Yahoo>,
    cache: Arc<TtlCache>,
}

impl MarketService {
    pub fn new() -> Self {
        Self {
            yahoo: Arc::new(Yahoo::new()),
            cache: Arc::new(TtlCache::new()),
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

    async fn load_json_for(&self, url: &str, label: &str) -> Result<Value, String> {
        let (status, body) = self.yahoo.get(url, "application/json").await?;
        let parsed: Option<Value> = serde_json::from_slice(&body).ok();
        if (200..300).contains(&status) {
            return parsed.ok_or_else(|| format!("{label} envió una respuesta ilegible"));
        }
        Err(provider_error_named(parsed.as_ref(), status, label))
    }

    /// Igual que `fetch`, pero sin cookie/crumb y con el nombre del proveedor en los errores.
    async fn fetch_for(
        &self,
        url: &str,
        ttl: u64,
        label: &str,
    ) -> Result<(Value, String, u64), String> {
        if let Some((body, age)) = self.cache.get(url) {
            return Ok((body, "hit".to_string(), age));
        }
        match self.load_json_for(url, label).await {
            Ok(body) => {
                self.cache.put(url, ttl, body.clone());
                Ok((body, "miss".to_string(), 0))
            }
            Err(err) => {
                // Respaldo oficial de solo lectura de Binance Spot (data-api.binance.vision).
                if let Some(fallback_url) = exchanges::binance_vision_fallback_url(url) {
                    if let Ok(body) = self.load_json_for(&fallback_url, label).await {
                        self.cache.put(url, ttl, body.clone());
                        return Ok((body, "miss".to_string(), 0));
                    }
                }
                if let Some((body, age)) = self.cache.stale(url) {
                    Ok((body, "stale".to_string(), age))
                } else {
                    Err(err)
                }
            }
        }
    }

    /// Libro de órdenes L2 público (solo lectura) para exchanges cripto.
    /// En Coinbase `?level=2` devuelve decenas de miles de niveles (~4 MB): parseamos
    /// primero los niveles pedidos y solo guardamos en caché el resultado recortado.
    pub async fn order_book(
        &self,
        symbol: &str,
        levels: u32,
    ) -> Result<OrderBookResponse, String> {
        let (exchange, raw) = exchanges::parse_symbol(symbol)?;
        let want = levels.clamp(1, 50);
        let url = exchanges::order_book_url(exchange, &raw, want)?;
        let label = exchanges::meta(exchange).label;
        let ttl = if exchange == Exchange::Coinbase {
            5
        } else {
            TTL_ORDER_BOOK
        };
        let cache_key = format!("orderbook:{}:{want}", exchanges::canonical_symbol(exchange, &raw));
        if let Some((cached, _)) = self.cache.get(&cache_key) {
            if let Ok(parsed) = serde_json::from_value::<OrderBookResponse>(cached) {
                return Ok(parsed);
            }
        }
        let body = match self.load_json_for(&url, label).await {
            Ok(body) => body,
            Err(err) => {
                if let Some(fallback_url) = exchanges::binance_vision_fallback_url(&url) {
                    match self.load_json_for(&fallback_url, label).await {
                        Ok(body) => body,
                        Err(_) => {
                            if let Some((stale, _)) = self.cache.stale(&cache_key) {
                                if let Ok(parsed) = serde_json::from_value::<OrderBookResponse>(stale) {
                                    return Ok(parsed);
                                }
                            }
                            return Err(err);
                        }
                    }
                } else {
                    if let Some((stale, _)) = self.cache.stale(&cache_key) {
                        if let Ok(parsed) = serde_json::from_value::<OrderBookResponse>(stale) {
                            return Ok(parsed);
                        }
                    }
                    return Err(err);
                }
            }
        };
        let (bids, asks) = exchanges::parse_order_book(exchange, &body, want);
        let response = OrderBookResponse {
            symbol: exchanges::canonical_symbol(exchange, &raw),
            exchange: exchanges::meta(exchange).id.to_string(),
            bids,
            asks,
            timestamp_ms: SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap_or_default()
                .as_millis() as i64,
        };
        if let Ok(val) = serde_json::to_value(&response) {
            self.cache.put(&cache_key, ttl, val);
        }
        Ok(response)
    }

    async fn instruments_body(&self, url: String, label: &str) -> Result<Value, String> {
        self.fetch_for(&url, TTL_INSTRUMENTS, label)
            .await
            .map(|(body, _cache, _age)| body)
    }

    /// Descarga varias URL en oleadas concurrentes (paginación de Coinbase).
    async fn fetch_waves_for(
        &self,
        urls: Vec<String>,
        ttl: u64,
        label: &str,
        wave: usize,
    ) -> Vec<Result<(Value, String, u64), String>> {
        let mut out = Vec::with_capacity(urls.len());
        for group in urls.chunks(wave.max(1)) {
            let mut handles = Vec::with_capacity(group.len());
            for url in group {
                let service = self.clone();
                let url = url.clone();
                let label = label.to_string();
                handles.push(tauri::async_runtime::spawn(async move {
                    service.fetch_for(&url, ttl, &label).await
                }));
            }
            for handle in handles {
                out.push(match handle.await {
                    Ok(result) => result,
                    Err(err) => Err(format!("Consulta interrumpida: {err}")),
                });
            }
        }
        out
    }

    // ---- chart ----------------------------------------------------------------------------

    pub async fn chart(
        &self,
        symbol: &str,
        range: &str,
        interval: &str,
        prepost: bool,
    ) -> Result<ChartResponse, String> {
        let (exchange, raw) = exchanges::parse_symbol(symbol)?;
        if !CHART_RANGES.contains(&range) {
            return Err(format!("Rango no válido: {range}"));
        }
        if !INTERVALS.contains(&interval) {
            return Err(format!("Intervalo no válido: {interval}"));
        }
        let ttl = match range {
            "1d" | "5d" | "2d" | "7d" => TTL_CHART_LIVE,
            "1mo" | "3mo" | "6mo" | "ytd" | "10d" | "20d" | "30d" | "60d" => TTL_CHART_PAST,
            _ => TTL_CHART_LONG,
        };
        if exchange != Exchange::Yahoo {
            return self.chart_exchange(exchange, &raw, range, interval, ttl).await;
        }
        let sym = raw;
        // Yahoo no ofrece 4h: se pide 60m y se agrupa en cubos de 4 horas.
        let request_interval = if interval == "4h" { "60m" } else { interval };
        let url = format!(
            "{YAHOO_BASE}v8/finance/chart/{}?range={}&interval={}&includePrePost={}&events=div,split&includeAdjustedClose=true",
            encode_component(&sym),
            range,
            request_interval,
            if prepost { "true" } else { "false" }
        );
        let (body, cache, age) = self.fetch(&url, ttl, false).await?;
        let mut parsed = parse_chart(&body, &sym)?;
        if interval == "4h" {
            resample_chart(&mut parsed, 14_400);
        }
        parsed.cache = cache;
        parsed.age = age;
        Ok(parsed)
    }

    async fn chart_exchange(
        &self,
        exchange: Exchange,
        raw: &str,
        range: &str,
        interval: &str,
        ttl: u64,
    ) -> Result<ChartResponse, String> {
        let now = now_secs();
        let (_, desired, pages) = exchanges::plan_pages(range, interval, now);
        let label = exchanges::meta(exchange).label;
        let mut candles: Vec<Candle> = Vec::new();
        let mut cache_flag = "miss".to_string();
        let mut age_flag = 0u64;

        match exchange {
            Exchange::Binance | Exchange::BinanceFutures => {
                let futures = exchange == Exchange::BinanceFutures;
                let biv = exchanges::binance_interval(interval)
                    .ok_or_else(|| format!("Intervalo no disponible en {label}: {interval}"))?;
                let mut remaining = desired;
                let mut end_time: Option<i64> = None;
                for _ in 0..pages {
                    let limit = remaining.min(1000);
                    if limit == 0 {
                        break;
                    }
                    let url = exchanges::binance_klines_url(futures, raw, biv, limit, end_time)?;
                    let (body, cache, age) = self.fetch_for(&url, ttl, label).await?;
                    cache_flag = cache;
                    age_flag = age;
                    let batch = exchanges::parse_binance_klines(&body);
                    if batch.is_empty() {
                        break;
                    }
                    let earliest = batch.first().map(|c| c.time).unwrap_or(0);
                    candles.extend(batch);
                    remaining = remaining.saturating_sub(limit);
                    if remaining == 0 || earliest <= 0 {
                        break;
                    }
                    end_time = Some(earliest * 1000 - 1);
                }
            }
            Exchange::Coinbase => {
                let granularity = exchanges::coinbase_granularity(interval)
                    .ok_or_else(|| format!("Intervalo no disponible en {label}: {interval}"))?
                    as i64;
                let target = exchanges::interval_seconds(interval).unwrap_or(86_400) as i64;
                let want_secs = exchanges::range_seconds(range, now) as i64;
                // Ventana alineada al intervalo: la URL no cambia cada segundo y la caché sirve.
                let align = target.max(granularity);
                let aligned_now = now.div_euclid(align) * align;
                let need_base = ((want_secs + granularity - 1) / granularity + 2)
                    .clamp(10, COINBASE_MAX_BASE);
                let page_bars = 300i64;
                let page_span = page_bars * granularity;
                let page_count = ((need_base + page_bars - 1) / page_bars).max(1) as usize;
                let mut urls = Vec::with_capacity(page_count);
                for page in 0..page_count {
                    let page_end = aligned_now - (page as i64) * page_span;
                    let page_start = page_end - page_span;
                    urls.push(exchanges::coinbase_candles_url(
                        raw,
                        granularity as u32,
                        page_start,
                        page_end,
                    ));
                }
                for result in self.fetch_waves_for(urls, ttl, label, COINBASE_WAVE).await {
                    match result {
                        Ok((body, cache, age)) => {
                            cache_flag = cache;
                            age_flag = age;
                            candles.extend(exchanges::parse_coinbase_candles(&body));
                        }
                        // Si falla una página antigua se conserva lo descargado; la primera sí aborta.
                        Err(err) => {
                            if candles.is_empty() {
                                return Err(err);
                            }
                        }
                    }
                }
                candles = exchanges::resample(candles, target);
            }
            Exchange::Bybit | Exchange::BybitFutures => {
                let futures = exchange == Exchange::BybitFutures;
                let biv = exchanges::bybit_interval(interval)
                    .ok_or_else(|| format!("Intervalo no disponible en {label}: {interval}"))?;
                let mut remaining = desired;
                let mut end_time: Option<i64> = None;
                for _ in 0..pages {
                    let limit = remaining.min(1000);
                    if limit == 0 {
                        break;
                    }
                    let url = exchanges::bybit_kline_url(futures, raw, biv, limit, end_time);
                    let (body, cache, age) = self.fetch_for(&url, ttl, label).await?;
                    cache_flag = cache;
                    age_flag = age;
                    let batch = exchanges::parse_bybit_klines(&body);
                    if batch.is_empty() {
                        break;
                    }
                    let earliest = batch.first().map(|c| c.time).unwrap_or(0);
                    candles.extend(batch);
                    remaining = remaining.saturating_sub(limit);
                    if remaining == 0 || earliest <= 0 {
                        break;
                    }
                    end_time = Some(earliest * 1000 - 1);
                }
            }
            Exchange::Yahoo => unreachable!(),
        }

        candles.sort_by_key(|c| c.time);
        candles.dedup_by_key(|c| c.time);
        if candles.len() > desired {
            let start = candles.len() - desired;
            candles = candles[start..].to_vec();
        }
        let mut parsed = chart_from_candles(exchange, raw, candles)?;
        parsed.open_interest = self.open_interest_history(exchange, raw, interval).await;
        parsed.cache = cache_flag;
        parsed.age = age_flag;
        Ok(parsed)
    }

    /// Historial de open interest nocional (dólares) del perpetuo USDT-M de Binance.
    /// Solo aplica a pares USDT en intervalos soportados; si falla, devuelve None y el
    /// heatmap de liquidaciones usa su proxy de volumen.
    async fn open_interest_history(
        &self,
        exchange: Exchange,
        raw: &str,
        interval: &str,
    ) -> Option<Vec<OpenInterestPoint>> {
        if matches!(exchange, Exchange::Coinbase | Exchange::Yahoo) {
            return None;
        }
        let symbol = exchanges::open_interest_symbol(raw)?;
        let period = exchanges::open_interest_period(interval)?;
        let mut points: Vec<OpenInterestPoint> = Vec::new();
        let mut end_time: Option<i64> = None;
        for _ in 0..2 {
            let url = exchanges::binance_open_interest_url(&symbol, period, 500, end_time);
            let Ok((body, _, _)) = self.fetch_for(&url, TTL_OPEN_INTEREST, "Binance Futuros").await
            else {
                break;
            };
            let batch = exchanges::parse_binance_open_interest(&body);
            if batch.is_empty() {
                break;
            }
            let earliest = batch.first().map(|p| p.time).unwrap_or(0);
            points.extend(batch);
            if earliest <= 0 {
                break;
            }
            end_time = Some(earliest * 1000 - 1);
        }
        if points.is_empty() {
            return None;
        }
        points.sort_by_key(|p| p.time);
        points.dedup_by_key(|p| p.time);
        Some(points)
    }

    // ---- quotes ---------------------------------------------------------------------------

    pub async fn quotes(&self, symbols: &[String]) -> Result<Vec<Quote>, String> {
        let mut cleaned: Vec<(Exchange, String)> = Vec::new();
        for raw in symbols {
            let (exchange, raw_sym) = exchanges::parse_symbol(raw)?;
            let canonical = exchanges::canonical_symbol(exchange, &raw_sym);
            if !cleaned
                .iter()
                .any(|(e, r)| exchanges::canonical_symbol(*e, r) == canonical)
            {
                cleaned.push((exchange, raw_sym));
            }
        }
        if cleaned.is_empty() {
            return Ok(Vec::new());
        }
        if cleaned.len() > QUOTE_MAX {
            return Err(format!("Máximo {QUOTE_MAX} símbolos por consulta"));
        }
        let mut found: HashMap<String, Quote> = HashMap::new();

        let yahoo: Vec<String> = cleaned
            .iter()
            .filter(|(e, _)| *e == Exchange::Yahoo)
            .map(|(_, r)| r.clone())
            .collect();
        if !yahoo.is_empty() {
            for quote in self.quotes_yahoo(&yahoo).await? {
                found.insert(quote.symbol.clone(), quote);
            }
        }
        for (exchange, futures) in [(Exchange::Binance, false), (Exchange::BinanceFutures, true)] {
            let raws: Vec<String> = cleaned
                .iter()
                .filter(|(e, _)| *e == exchange)
                .map(|(_, r)| r.clone())
                .collect();
            if raws.is_empty() {
                continue;
            }
            let label = exchanges::meta(exchange).label;
            let url = exchanges::binance_tickers_url(futures, &raws)?;
            if let Ok((body, _c, _a)) = self.fetch_for(&url, TTL_QUOTE, label).await {
                for quote in exchanges::parse_binance_tickers(&body, exchange) {
                    found.insert(quote.symbol.clone(), quote);
                }
            }
        }
        for raw in cleaned
            .iter()
            .filter(|(e, _)| *e == Exchange::Coinbase)
            .map(|(_, r)| r.clone())
        {
            if let Ok(Some(quote)) = self.quote_coinbase(&raw).await {
                found.insert(quote.symbol.clone(), quote);
            }
        }
        for (exchange, futures) in [(Exchange::Bybit, false), (Exchange::BybitFutures, true)] {
            for raw in cleaned
                .iter()
                .filter(|(e, _)| *e == exchange)
                .map(|(_, r)| r.clone())
            {
                if let Ok(Some(quote)) = self.quote_bybit(futures, &raw).await {
                    found.insert(quote.symbol.clone(), quote);
                }
            }
        }

        // Se devuelve en el orden pedido; los que fallaron simplemente no aparecen.
        let mut out = Vec::new();
        for (exchange, raw) in &cleaned {
            let canonical = exchanges::canonical_symbol(*exchange, raw);
            if let Some(quote) = found.remove(&canonical) {
                out.push(quote);
            }
        }
        Ok(out)
    }

    async fn quotes_yahoo(&self, syms: &[String]) -> Result<Vec<Quote>, String> {
        let joined = syms
            .iter()
            .map(|s| encode_component(s))
            .collect::<Vec<_>>()
            .join(",");
        let url = format!("{YAHOO_BASE}v7/finance/quote?symbols={joined}");
        match self.fetch(&url, TTL_QUOTE, true).await {
            Ok((body, _cache, _age)) => {
                let parsed = parse_quotes(&body, syms);
                if parsed.is_empty() {
                    self.quotes_from_spark(syms).await
                } else {
                    Ok(parsed)
                }
            }
            // Sin crumb o sin conexión con v7: los precios salen del endpoint spark.
            Err(_) => self.quotes_from_spark(syms).await,
        }
    }

    async fn quote_coinbase(&self, raw: &str) -> Result<Option<Quote>, String> {
        let url = exchanges::coinbase_ticker_url(raw);
        let (body, _c, _a) = self.fetch_for(&url, TTL_QUOTE, "Coinbase").await?;
        let Some(mut quote) = exchanges::parse_coinbase_ticker(&body, Exchange::Coinbase, raw) else {
            return Ok(None);
        };
        // El ticker de Coinbase no trae cierre anterior: se toma de las dos últimas velas diarias.
        if quote.previous_close.is_none() {
            let now = now_secs();
            // Alineado a la hora para que la URL sea estable y la caché de 4 s sirva.
            let aligned = now.div_euclid(3600) * 3600;
            let start = aligned - 3 * 86_400;
            let url = exchanges::coinbase_candles_url(raw, 86_400, start, aligned);
            if let Ok((body, _c, _a)) = self.fetch_for(&url, TTL_QUOTE, "Coinbase").await {
                let mut candles = exchanges::parse_coinbase_candles(&body);
                candles.sort_by_key(|c| c.time);
                let prev = if candles.len() >= 2 {
                    Some(candles[candles.len() - 2].close)
                } else {
                    candles.first().map(|c| c.open)
                };
                if let Some(prev) = prev.filter(|p| p.is_finite() && *p > 0.0) {
                    quote.previous_close = Some(prev);
                    quote.change = Some(quote.price - prev);
                    quote.change_percent = Some((quote.price - prev) / prev * 100.0);
                }
                if let Some(last) = candles.last() {
                    quote.day_high = Some(last.high);
                    quote.day_low = Some(last.low);
                }
            }
        }
        Ok(Some(quote))
    }

    async fn quote_bybit(&self, futures: bool, raw: &str) -> Result<Option<Quote>, String> {
        let exchange = if futures {
            Exchange::BybitFutures
        } else {
            Exchange::Bybit
        };
        let url = exchanges::bybit_ticker_url(futures, raw);
        let (body, _c, _a) = self
            .fetch_for(&url, TTL_QUOTE, exchanges::meta(exchange).label)
            .await?;
        Ok(exchanges::parse_bybit_ticker(&body, exchange, raw))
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
                ..Default::default()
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
        let mut cleaned: Vec<(Exchange, String)> = Vec::new();
        for raw in symbols {
            let (exchange, raw_sym) = exchanges::parse_symbol(raw)?;
            let canonical = exchanges::canonical_symbol(exchange, &raw_sym);
            if !cleaned
                .iter()
                .any(|(e, r)| exchanges::canonical_symbol(*e, r) == canonical)
            {
                cleaned.push((exchange, raw_sym));
            }
        }
        if cleaned.is_empty() {
            return Ok(Vec::new());
        }
        if cleaned.len() > SPARK_MAX {
            return Err(format!("Máximo {SPARK_MAX} símbolos por consulta"));
        }
        let mut out: Vec<SparkSeries> = Vec::new();
        let yahoo: Vec<String> = cleaned
            .iter()
            .filter(|(e, _)| *e == Exchange::Yahoo)
            .map(|(_, r)| r.clone())
            .collect();
        for chunk in yahoo.chunks(SPARK_CHUNK) {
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
        // El resto de exchanges no tiene spark: se deriva de sus velas (mejor esfuerzo).
        for (exchange, raw) in cleaned.iter().filter(|(e, _)| *e != Exchange::Yahoo) {
            if let Ok(Some(series)) = self.spark_exchange(*exchange, raw, range, interval).await {
                if !out.iter().any(|s| s.symbol == series.symbol) {
                    out.push(series);
                }
            }
        }
        Ok(out)
    }

    async fn spark_exchange(
        &self,
        exchange: Exchange,
        raw: &str,
        range: &str,
        interval: &str,
    ) -> Result<Option<SparkSeries>, String> {
        let now = now_secs();
        let (_, desired, _) = exchanges::plan_pages(range, interval, now);
        let limit = desired.clamp(24, 300);
        let label = exchanges::meta(exchange).label;
        let candles: Vec<Candle> = match exchange {
            Exchange::Binance | Exchange::BinanceFutures => {
                let futures = exchange == Exchange::BinanceFutures;
                let biv = exchanges::binance_interval(interval)
                    .or_else(|| exchanges::binance_interval("15m"))
                    .unwrap_or("15m");
                let url = exchanges::binance_klines_url(futures, raw, biv, limit, None)?;
                let (body, _c, _a) = self.fetch_for(&url, TTL_SPARK, label).await?;
                exchanges::parse_binance_klines(&body)
            }
            Exchange::Bybit | Exchange::BybitFutures => {
                let futures = exchange == Exchange::BybitFutures;
                let biv = exchanges::bybit_interval(interval)
                    .or_else(|| exchanges::bybit_interval("15m"))
                    .unwrap_or("15");
                let url = exchanges::bybit_kline_url(futures, raw, biv, limit, None);
                let (body, _c, _a) = self.fetch_for(&url, TTL_SPARK, label).await?;
                exchanges::parse_bybit_klines(&body)
            }
            Exchange::Coinbase => {
                let granularity = exchanges::coinbase_granularity(interval).unwrap_or(900) as i64;
                let target = exchanges::interval_seconds(interval).unwrap_or(900) as i64;
                let bars = limit.min(300) as i64;
                let align = target.max(granularity).max(60);
                let end = now.div_euclid(align) * align;
                let start = end - bars * granularity;
                let url = exchanges::coinbase_candles_url(raw, granularity as u32, start, end);
                let (body, _c, _a) = self.fetch_for(&url, TTL_SPARK, label).await?;
                let parsed = exchanges::parse_coinbase_candles(&body);
                exchanges::resample(parsed, target)
            }
            Exchange::Yahoo => return Ok(None),
        };
        let closes: Vec<f64> = candles
            .iter()
            .map(|c| c.close)
            .filter(|v| v.is_finite())
            .collect();
        if closes.is_empty() {
            return Ok(None);
        }
        let previous_close = if candles.len() > 1 {
            Some(candles[candles.len() - 2].close)
        } else {
            None
        };
        Ok(Some(SparkSeries {
            symbol: exchanges::canonical_symbol(exchange, raw),
            closes,
            previous_close,
        }))
    }

    // ---- search ---------------------------------------------------------------------------

    pub async fn search(
        &self,
        query: &str,
        category: Option<&str>,
        exchange: Option<&str>,
    ) -> Result<Vec<SearchResult>, String> {
        let q = query.trim();
        if q.chars().count() > 64 {
            return Err("Búsqueda demasiado larga".into());
        }
        let cat_raw = category.unwrap_or("todas").trim().to_ascii_lowercase();
        let cat_filter = if matches!(cat_raw.as_str(), "" | "todas" | "todos" | "all") {
            String::new()
        } else {
            cat_raw
        };
        let ex_raw = exchange.unwrap_or("todos").trim().to_ascii_lowercase();
        let ex_filter = if matches!(ex_raw.as_str(), "" | "todos" | "todas" | "all") {
            String::new()
        } else {
            ex_raw
        };
        if q.is_empty() {
            return Ok(exchanges::popular(&cat_filter, &ex_filter));
        }
        // Si la consulta trae prefijo de exchange (p. ej. "BINANCE:BTCUSDT"), se busca solo allí.
        let mut query_text = q.to_string();
        let mut prefix_exchange: Option<Exchange> = None;
        if let Some((prefix, rest)) = q.split_once(':') {
            if !rest.trim().is_empty() {
                if let Some(exchange) = exchanges::from_id(prefix) {
                    prefix_exchange = Some(exchange);
                    query_text = rest.trim().to_string();
                }
            }
        }
        let wants = |id: &str| {
            if let Some(exchange) = prefix_exchange {
                return exchanges::meta(exchange).id == id;
            }
            ex_filter.is_empty() || ex_filter == id
        };
        let mut buckets: Vec<Vec<SearchResult>> = Vec::new();
        let mut last_error: Option<String> = None;

        if wants("yahoo")
            && (cat_filter.is_empty()
                || matches!(
                    cat_filter.as_str(),
                    "acciones" | "futuros" | "cripto" | "materias-primas" | "indices" | "divisas"
                ))
        {
            let url = format!(
                "{YAHOO_BASE}v1/finance/search?q={}&quotesCount=12&newsCount=0&listsCount=0",
                encode_component(&query_text)
            );
            match self.fetch(&url, TTL_SEARCH, false).await {
                Ok((body, cache, _age)) => {
                    let parsed: Vec<SearchResult> = parse_search(&body)
                        .into_iter()
                        .filter(|r| {
                            cat_filter.is_empty()
                                || r.category.as_deref() == Some(cat_filter.as_str())
                        })
                        .collect();
                    if parsed.is_empty() && cache == "miss" {
                        // Una respuesta vacía pudo ser un fallo momentáneo de Yahoo: se guarda poco tiempo.
                        self.cache.put(&url, TTL_SEARCH_EMPTY, body);
                    }
                    if !parsed.is_empty() {
                        buckets.push(parsed);
                    }
                }
                Err(err) => last_error = Some(err),
            }
        }

        let spot_ok = cat_filter.is_empty() || cat_filter == "cripto";
        let futures_ok = cat_filter.is_empty() || cat_filter == "futuros";
        if spot_ok || futures_ok {
            let cat_for_search = if cat_filter.is_empty() {
                "todas"
            } else {
                cat_filter.as_str()
            };
            if spot_ok && wants("binance") {
                match self
                    .instruments_body(exchanges::binance_symbols_url(false), "Binance")
                    .await
                {
                    Ok(body) => {
                        let found = exchanges::search_instruments(
                            Exchange::Binance,
                            &body,
                            &query_text,
                            cat_for_search,
                        );
                        if !found.is_empty() {
                            buckets.push(found);
                        }
                    }
                    Err(err) => last_error = Some(err),
                }
            }
            if futures_ok && wants("binance_futures") {
                match self
                    .instruments_body(exchanges::binance_symbols_url(true), "Binance Futuros")
                    .await
                {
                    Ok(body) => {
                        let found = exchanges::search_instruments(
                            Exchange::BinanceFutures,
                            &body,
                            &query_text,
                            cat_for_search,
                        );
                        if !found.is_empty() {
                            buckets.push(found);
                        }
                    }
                    Err(err) => last_error = Some(err),
                }
            }
            if spot_ok && wants("coinbase") {
                match self
                    .instruments_body(exchanges::coinbase_products_url(), "Coinbase")
                    .await
                {
                    Ok(body) => {
                        let found = exchanges::search_instruments(
                            Exchange::Coinbase,
                            &body,
                            &query_text,
                            cat_for_search,
                        );
                        if !found.is_empty() {
                            buckets.push(found);
                        }
                    }
                    Err(err) => last_error = Some(err),
                }
            }
            if spot_ok && wants("bybit") {
                match self
                    .instruments_body(exchanges::bybit_instruments_url(false), "Bybit")
                    .await
                {
                    Ok(body) => {
                        let found = exchanges::search_instruments(
                            Exchange::Bybit,
                            &body,
                            &query_text,
                            cat_for_search,
                        );
                        if !found.is_empty() {
                            buckets.push(found);
                        }
                    }
                    Err(err) => last_error = Some(err),
                }
            }
            if futures_ok && wants("bybit_futures") {
                match self
                    .instruments_body(exchanges::bybit_instruments_url(true), "Bybit Futuros")
                    .await
                {
                    Ok(body) => {
                        let found = exchanges::search_instruments(
                            Exchange::BybitFutures,
                            &body,
                            &query_text,
                            cat_for_search,
                        );
                        if !found.is_empty() {
                            buckets.push(found);
                        }
                    }
                    Err(err) => last_error = Some(err),
                }
            }
        }
        if buckets.is_empty() {
            if let Some(err) = last_error {
                return Err(err);
            }
        }
        // Cupo de 40 repartido por turnos entre exchanges: ninguno se queda fuera por ir último.
        const MAX_RESULTS: usize = 40;
        let mut results: Vec<SearchResult> = Vec::new();
        let mut rank = 0usize;
        while results.len() < MAX_RESULTS {
            let mut any = false;
            for bucket in &buckets {
                if let Some(item) = bucket.get(rank) {
                    results.push(item.clone());
                    any = true;
                    if results.len() >= MAX_RESULTS {
                        break;
                    }
                }
            }
            if !any {
                break;
            }
            rank += 1;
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
    let ok_len = !sym.is_empty() && sym.len() <= 40;
    let ok_chars = sym
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '^' | '.' | '=' | '&' | '-' | '+' | ':' | '_'));
    if ok_len && ok_chars {
        Ok(sym)
    } else {
        Err(format!("Símbolo no válido: {input}"))
    }
}

fn now_secs() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

fn chart_from_candles(
    exchange: Exchange,
    raw: &str,
    candles: Vec<Candle>,
) -> Result<ChartResponse, String> {
    if candles.is_empty() {
        return Err(format!(
            "Sin velas disponibles para {}",
            exchanges::pretty_symbol(exchange, raw)
        ));
    }
    let last = candles[candles.len() - 1].clone();
    let last_time = last.time;
    let day_start = last_time - 86_400;
    let day_candles: Vec<&Candle> = candles
        .iter()
        .rev()
        .take_while(|c| c.time > day_start)
        .collect();
    let day_high = day_candles.iter().map(|c| c.high).fold(f64::NEG_INFINITY, f64::max);
    let day_low = day_candles.iter().map(|c| c.low).fold(f64::INFINITY, f64::min);
    let day_volume: f64 = day_candles.iter().map(|c| c.volume).sum();
    let (_, quote) = exchanges::pair_parts(exchange, raw);
    // Cierre anterior real: última vela en o antes de hace 24 h (no la vela previa inmediata).
    let previous_close = candles
        .iter()
        .rev()
        .find(|c| c.time <= day_start)
        .map(|c| c.close)
        .or_else(|| if candles.len() > 1 { Some(candles[0].close) } else { None });
    let category = exchanges::category_for(exchange, raw, None);
    let meta = exchanges::meta(exchange);
    Ok(ChartResponse {
        symbol: exchanges::canonical_symbol(exchange, raw),
        name: Some(exchanges::instrument_name(exchange, raw)),
        currency: if quote.is_empty() { None } else { Some(quote) },
        exchange: Some(meta.label.to_string()),
        timezone: Some("UTC".to_string()),
        instrument_type: Some(exchanges::quote_type_for(exchange, raw, category).to_string()),
        regular_market_price: Some(last.close),
        previous_close,
        fifty_two_week_high: None,
        fifty_two_week_low: None,
        day_high: day_high.is_finite().then_some(day_high),
        day_low: day_low.is_finite().then_some(day_low),
        volume: day_volume.is_finite().then_some(day_volume),
        candles,
        open_interest: None,
        cache: "miss".to_string(),
        age: 0,
        events: None,
        adj_close: None,
        fifty_day_average: None,
        two_hundred_day_average: None,
        pre_market_high: None,
        pre_market_low: None,
        post_market_high: None,
        post_market_low: None,
    })
}

fn provider_error(parsed: Option<&Value>, status: u16) -> String {
    provider_error_named(parsed, status, "Yahoo")
}

fn provider_error_named(parsed: Option<&Value>, status: u16, label: &str) -> String {
    let detail = parsed.and_then(|v| {
        v.pointer("/chart/error/description")
            .or_else(|| v.pointer("/quoteResponse/error/description"))
            .or_else(|| v.pointer("/finance/error/description"))
            .or_else(|| v.pointer("/error/description"))
            .or_else(|| v.pointer("/retMsg"))
            .or_else(|| v.pointer("/msg"))
            .or_else(|| v.pointer("/message"))
            .or_else(|| v.pointer("/error"))
            .and_then(|d| d.as_str())
    });
    match detail {
        Some(d) if !d.is_empty() => format!("{label}: {d}"),
        _ => format!("{label} respondió HTTP {status}"),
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

    let mut rows: Vec<(Candle, usize)> = Vec::new();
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
        rows.push((
            Candle {
                time,
                open,
                high,
                low,
                close,
                volume: if volume.is_finite() { volume } else { 0.0 },
            },
            i,
        ));
    }
    if rows.is_empty() {
        return Err(format!("Sin velas disponibles para {symbol}"));
    }
    rows.sort_by_key(|(c, _)| c.time);

    // Cierres ajustados alineados con las velas (mismo índice de timestamp).
    let adj_close = result
        .pointer("/indicators/adjclose/0/adjclose")
        .and_then(|v| v.as_array())
        .filter(|a| !a.is_empty())
        .map(|arr| {
            rows.iter()
                .map(|(_, i)| {
                    arr.get(*i)
                        .and_then(|v| v.as_f64())
                        .filter(|v| v.is_finite())
                })
                .collect::<Vec<Option<f64>>>()
        });

    let events = parse_chart_events(result);
    let candles: Vec<Candle> = rows.into_iter().map(|(c, _)| c).collect();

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
        open_interest: None,
        cache: "miss".to_string(),
        age: 0,
        events,
        adj_close,
        fifty_day_average: num_from(&meta, "fiftyDayAverage"),
        two_hundred_day_average: num_from(&meta, "twoHundredDayAverage"),
        pre_market_high: num_from(&meta, "preMarketHigh"),
        pre_market_low: num_from(&meta, "preMarketLow"),
        post_market_high: num_from(&meta, "postMarketHigh"),
        post_market_low: num_from(&meta, "postMarketLow"),
    })
}

/// Agrupa las velas de un gráfico de Yahoo en cubos de `target_secs` manteniendo
/// `adj_close` alineado (último valor del cubo).
fn resample_chart(parsed: &mut ChartResponse, target_secs: i64) {
    if target_secs <= 0 || parsed.candles.len() < 2 {
        return;
    }
    let mut candles: Vec<Candle> = Vec::new();
    let old_adj = parsed.adj_close.take();
    let mut adj: Vec<Option<f64>> = Vec::new();
    let mut bucket = i64::MIN;
    for (index, candle) in parsed.candles.iter().enumerate() {
        let start = candle.time.div_euclid(target_secs) * target_secs;
        let value = old_adj
            .as_ref()
            .and_then(|list| list.get(index).copied().flatten());
        if start != bucket {
            bucket = start;
            candles.push(Candle {
                time: start,
                open: candle.open,
                high: candle.high,
                low: candle.low,
                close: candle.close,
                volume: candle.volume,
            });
            adj.push(value);
        } else if let Some(last) = candles.last_mut() {
            last.high = last.high.max(candle.high);
            last.low = last.low.min(candle.low);
            last.close = candle.close;
            last.volume += candle.volume;
            if value.is_some() {
                if let Some(slot) = adj.last_mut() {
                    *slot = value;
                }
            }
        }
    }
    parsed.candles = candles;
    parsed.adj_close = old_adj.map(|_| adj);
}

fn fmt_plain(value: f64) -> String {
    let rounded = (value * 1_000_000.0).round() / 1_000_000.0;
    format!("{rounded}")
}

fn parse_chart_events(result: &Value) -> Option<Vec<ChartEvent>> {
    let mut events: Vec<ChartEvent> = Vec::new();
    if let Some(divs) = result.pointer("/events/dividends").and_then(|v| v.as_object()) {
        for (key, item) in divs {
            let time = key
                .parse::<i64>()
                .ok()
                .or_else(|| item.get("date").and_then(|v| v.as_i64()))
                .unwrap_or(0);
            if time == 0 {
                continue;
            }
            let Some(amount) = item
                .get("amount")
                .and_then(|v| v.as_f64())
                .filter(|v| v.is_finite())
            else {
                continue;
            };
            events.push(ChartEvent {
                time,
                kind: "dividend".to_string(),
                label: format!("Dividendo {}", fmt_plain(amount)),
                value: Some(amount),
            });
        }
    }
    if let Some(splits) = result.pointer("/events/splits").and_then(|v| v.as_object()) {
        for (key, item) in splits {
            let time = key
                .parse::<i64>()
                .ok()
                .or_else(|| item.get("date").and_then(|v| v.as_i64()))
                .unwrap_or(0);
            if time == 0 {
                continue;
            }
            let numerator = item
                .get("numerator")
                .and_then(|v| v.as_f64())
                .filter(|v| v.is_finite());
            let denominator = item
                .get("denominator")
                .and_then(|v| v.as_f64())
                .filter(|v| v.is_finite());
            let (num, den) = match (numerator, denominator) {
                (Some(n), Some(d)) if d != 0.0 => (n, d),
                _ => {
                    let Some(ratio) = item.get("splitRatio").and_then(|v| v.as_str()) else {
                        continue;
                    };
                    let mut parts = ratio.split(|c| c == ':' || c == '/');
                    let n = parts.next().and_then(|s| s.trim().parse::<f64>().ok());
                    let d = parts.next().and_then(|s| s.trim().parse::<f64>().ok());
                    match (n, d) {
                        (Some(n), Some(d)) if d != 0.0 => (n, d),
                        _ => continue,
                    }
                }
            };
            events.push(ChartEvent {
                time,
                kind: "split".to_string(),
                label: format!("Split {}×{}", fmt_plain(num), fmt_plain(den)),
                value: Some(num / den),
            });
        }
    }
    if events.is_empty() {
        None
    } else {
        events.sort_by_key(|e| e.time);
        Some(events)
    }
}

fn secs_or_ms_to_ms(value: f64) -> Option<i64> {
    if !value.is_finite() || value <= 0.0 {
        return None;
    }
    let n = value as i64;
    Some(if n < 100_000_000_000 { n * 1000 } else { n })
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
            pre_market_price: num_from(item, "preMarketPrice"),
            pre_market_change: num_from(item, "preMarketChange"),
            pre_market_change_percent: num_from(item, "preMarketChangePercent"),
            post_market_price: num_from(item, "postMarketPrice"),
            post_market_change: num_from(item, "postMarketChange"),
            post_market_change_percent: num_from(item, "postMarketChangePercent"),
            regular_market_time: num_from(item, "regularMarketTime").and_then(secs_or_ms_to_ms),
            trailing_pe: num_from(item, "trailingPE"),
            dividend_yield: num_from(item, "dividendYield"),
            average_daily_volume: num_from(item, "averageDailyVolume"),
            bid: num_from(item, "bid"),
            ask: num_from(item, "ask"),
            earnings_timestamp: num_from(item, "earningsTimestamp")
                .or_else(|| num_from(item, "earningsTimestampStart"))
                .and_then(secs_or_ms_to_ms),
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
            let quote_type = str_from(item, "quoteType");
            let category = exchanges::category_for(Exchange::Yahoo, &symbol, quote_type.as_deref());
            let type_disp = if quote_type.as_deref() == Some("ETF") {
                "ETF".to_string()
            } else {
                exchanges::type_disp(category).to_string()
            };
            Some(SearchResult {
                symbol: symbol.clone(),
                name,
                exchange: str_from(item, "exchDisp").or_else(|| str_from(item, "exchange")),
                quote_type,
                type_disp: Some(type_disp),
                source: Some("yahoo".to_string()),
                category: Some(category.to_string()),
                display: Some(exchanges::pretty_symbol(Exchange::Yahoo, &symbol)),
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
        assert_eq!(
            clean_symbol("binance:btcusdt").unwrap(),
            "BINANCE:BTCUSDT"
        );
        assert_eq!(
            clean_symbol("BYBIT_FUTURES:BTCUSDT").unwrap(),
            "BYBIT_FUTURES:BTCUSDT"
        );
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
    fn parses_chart_events_and_adjusted_close() {
        let body = json!({
            "chart": {
                "result": [{
                    "meta": {
                        "longName": "Apple Inc.",
                        "regularMarketPrice": 231.5,
                        "fiftyDayAverage": 220.4,
                        "twoHundredDayAverage": 200.1,
                        "preMarketHigh": 233.0,
                        "postMarketLow": 230.2
                    },
                    "timestamp": [1700000000, 1700086400, 1700172800],
                    "indicators": {
                        "quote": [{
                            "open": [100.0, 101.0, 102.0],
                            "high": [101.0, 102.0, 103.0],
                            "low": [99.0, 100.0, 101.0],
                            "close": [100.5, 101.5, 102.5],
                            "volume": [1000, 2000, 3000]
                        }],
                        "adjclose": [{ "adjclose": [99.8, null, 101.9] }]
                    },
                    "events": {
                        "dividends": {
                            "1696118400": { "amount": 0.25, "date": 1696118400 }
                        },
                        "splits": {
                            "1700000000": { "date": 1700000000, "numerator": 4, "denominator": 2, "splitRatio": "4:2" }
                        }
                    }
                }],
                "error": null
            }
        });
        let chart = parse_chart(&body, "AAPL").unwrap();
        assert_eq!(chart.adj_close.as_ref().unwrap(), &vec![Some(99.8), None, Some(101.9)]);
        let events = chart.events.as_ref().unwrap();
        assert_eq!(events.len(), 2);
        assert_eq!(events[0].kind, "dividend");
        assert_eq!(events[0].label, "Dividendo 0.25");
        assert_eq!(events[0].value, Some(0.25));
        assert_eq!(events[0].time, 1696118400);
        assert_eq!(events[1].kind, "split");
        assert_eq!(events[1].label, "Split 4×2");
        assert_eq!(events[1].value, Some(2.0));
        assert_eq!(chart.fifty_day_average, Some(220.4));
        assert_eq!(chart.two_hundred_day_average, Some(200.1));
        assert_eq!(chart.pre_market_high, Some(233.0));
        assert_eq!(chart.post_market_low, Some(230.2));
        // El JSON camelCase expone "type" y omite los opcionales ausentes.
        let value = serde_json::to_value(&chart).unwrap();
        assert_eq!(value["events"][0]["type"], "dividend");
        assert!(value.get("preMarketLow").is_none());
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
        assert_eq!(results[0].category.as_deref(), Some("cripto"));
        assert_eq!(results[0].source.as_deref(), Some("yahoo"));
        assert_eq!(results[0].display.as_deref(), Some("BTC-USD"));
        assert_eq!(results[0].type_disp.as_deref(), Some("Cripto"));
    }
}
