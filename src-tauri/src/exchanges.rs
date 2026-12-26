// Proveedores de mercado con API pública: Yahoo Finance (base), Binance Spot,
// Binance USDⓈ-M Futures, Coinbase Exchange, Bybit Spot y Bybit Futuros lineal.
// Este módulo solo contiene funciones puras: construcción de URLs, parseo de
// respuestas, taxonomía de símbolos y catálogo popular. La red y la caché viven
// en `market.rs`.

use crate::models::{Candle, OpenInterestPoint, OrderBookLevel, Quote, SearchResult};
use crate::upstream::encode_component;
use serde_json::Value;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Exchange {
    Yahoo,
    Binance,
    BinanceFutures,
    Coinbase,
    Bybit,
    BybitFutures,
}

pub struct ExchangeMeta {
    pub exchange: Exchange,
    pub id: &'static str,
    pub label: &'static str,
    pub prefix: Option<&'static str>,
}

pub const EXCHANGES: &[ExchangeMeta] = &[
    ExchangeMeta {
        exchange: Exchange::Yahoo,
        id: "yahoo",
        label: "Yahoo Finance",
        prefix: None,
    },
    ExchangeMeta {
        exchange: Exchange::Binance,
        id: "binance",
        label: "Binance",
        prefix: Some("BINANCE"),
    },
    ExchangeMeta {
        exchange: Exchange::BinanceFutures,
        id: "binance_futures",
        label: "Binance Futuros",
        prefix: Some("BINANCE_FUTURES"),
    },
    ExchangeMeta {
        exchange: Exchange::Coinbase,
        id: "coinbase",
        label: "Coinbase",
        prefix: Some("COINBASE"),
    },
    ExchangeMeta {
        exchange: Exchange::Bybit,
        id: "bybit",
        label: "Bybit",
        prefix: Some("BYBIT"),
    },
    ExchangeMeta {
        exchange: Exchange::BybitFutures,
        id: "bybit_futures",
        label: "Bybit Futuros",
        prefix: Some("BYBIT_FUTURES"),
    },
];

const BINANCE_BASE: &str = "https://api.binance.com";
const BINANCE_VISION_BASE: &str = "https://data-api.binance.vision";
const BINANCE_FUTURES_BASE: &str = "https://fapi.binance.com";
const COINBASE_BASE: &str = "https://api.exchange.coinbase.com";
const BYBIT_BASE: &str = "https://api.bybit.com";

/// Respaldo oficial de solo lectura de Binance Spot si `api.binance.com` falla o bloquea.
pub fn binance_vision_fallback_url(url: &str) -> Option<String> {
    url.strip_prefix(BINANCE_BASE)
        .map(|rest| format!("{BINANCE_VISION_BASE}{rest}"))
}

/// URL pública del libro de órdenes L2 según el exchange.
pub fn order_book_url(exchange: Exchange, raw: &str, levels: u32) -> Result<String, String> {
    let want = levels.clamp(1, 50);
    let sym = encode_component(raw);
    match exchange {
        Exchange::Binance => {
            let limit = [5, 10, 20, 50]
                .into_iter()
                .find(|x| *x >= want)
                .unwrap_or(50);
            Ok(format!("{BINANCE_BASE}/api/v3/depth?symbol={sym}&limit={limit}"))
        }
        Exchange::BinanceFutures => {
            let limit = [5, 10, 20, 50]
                .into_iter()
                .find(|x| *x >= want)
                .unwrap_or(50);
            Ok(format!("{BINANCE_FUTURES_BASE}/fapi/v1/depth?symbol={sym}&limit={limit}"))
        }
        Exchange::Coinbase => Ok(format!("{COINBASE_BASE}/products/{sym}/book?level=2")),
        Exchange::Bybit => Ok(format!(
            "{BYBIT_BASE}/v5/market/orderbook?category=spot&symbol={sym}&limit={want}"
        )),
        Exchange::BybitFutures => Ok(format!(
            "{BYBIT_BASE}/v5/market/orderbook?category=linear&symbol={sym}&limit={want}"
        )),
        Exchange::Yahoo => Err("El libro de órdenes L2 solo está disponible para exchanges cripto.".to_string()),
    }
}

fn parse_book_levels(arr: Option<&Vec<Value>>, limit: usize) -> Vec<OrderBookLevel> {
    let Some(rows) = arr else {
        return Vec::new();
    };
    rows.iter()
        .filter_map(|row| {
            let pair = row.as_array()?;
            let price = pair.first()?.as_str()?.parse::<f64>().ok()?;
            let size = pair.get(1)?.as_str()?.parse::<f64>().ok()?;
            if price.is_finite() && price > 0.0 && size.is_finite() && size >= 0.0 {
                Some(OrderBookLevel { price, size })
            } else {
                None
            }
        })
        .take(limit)
        .collect()
}

/// Parsea el libro L2 devuelto por Binance, Coinbase o Bybit.
pub fn parse_order_book(
    exchange: Exchange,
    body: &Value,
    levels: u32,
) -> (Vec<OrderBookLevel>, Vec<OrderBookLevel>) {
    let limit = levels.clamp(1, 50) as usize;
    match exchange {
        Exchange::Binance | Exchange::BinanceFutures | Exchange::Coinbase => (
            parse_book_levels(body.get("bids").and_then(Value::as_array), limit),
            parse_book_levels(body.get("asks").and_then(Value::as_array), limit),
        ),
        Exchange::Bybit | Exchange::BybitFutures => {
            let result = body.get("result").unwrap_or(body);
            (
                parse_book_levels(result.get("b").and_then(Value::as_array), limit),
                parse_book_levels(result.get("a").and_then(Value::as_array), limit),
            )
        }
        Exchange::Yahoo => (Vec::new(), Vec::new()),
    }
}

const QUOTE_SUFFIXES: &[&str] = &[
    "FDUSD", "USDT", "USDC", "BUSD", "USD", "BTC", "ETH", "EUR", "TRY",
];

pub fn meta(exchange: Exchange) -> &'static ExchangeMeta {
    EXCHANGES
        .iter()
        .find(|m| m.exchange == exchange)
        .unwrap_or(&EXCHANGES[0])
}

pub fn from_id(id: &str) -> Option<Exchange> {
    let needle = id.trim().to_ascii_lowercase();
    EXCHANGES
        .iter()
        .find(|m| m.id == needle)
        .map(|m| m.exchange)
}

pub fn clean_raw(input: &str) -> Result<String, String> {
    let sym = input.trim().to_ascii_uppercase();
    let ok_len = !sym.is_empty() && sym.len() <= 30;
    let ok_chars = sym
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '^' | '.' | '=' | '&' | '-' | '+'));
    if ok_len && ok_chars {
        Ok(sym)
    } else {
        Err(format!("Símbolo no válido: {input}"))
    }
}

/// "BINANCE:BTCUSDT" -> (Binance, "BTCUSDT"); sin prefijo -> (Yahoo, raw).
pub fn parse_symbol(input: &str) -> Result<(Exchange, String), String> {
    let trimmed = input.trim();
    if let Some((prefix, rest)) = trimmed.split_once(':') {
        let exchange = from_id(prefix)
            .ok_or_else(|| format!("Exchange desconocido: {prefix}"))?;
        let raw = clean_raw(rest)?;
        Ok((exchange, raw))
    } else {
        Ok((Exchange::Yahoo, clean_raw(trimmed)?))
    }
}

pub fn canonical_symbol(exchange: Exchange, raw: &str) -> String {
    match meta(exchange).prefix {
        Some(prefix) => format!("{prefix}:{raw}"),
        None => raw.to_string(),
    }
}

/// Separa un símbolo nativo en (base, quote). Yahoo devuelve ("", "").
pub fn pair_parts(exchange: Exchange, raw: &str) -> (String, String) {
    match exchange {
        Exchange::Yahoo => (String::new(), String::new()),
        Exchange::Coinbase => match raw.split_once('-') {
            Some((base, quote)) => (base.to_string(), quote.to_string()),
            None => (raw.to_string(), String::new()),
        },
        _ => {
            for suffix in QUOTE_SUFFIXES {
                if raw.len() > suffix.len() && raw.ends_with(suffix) {
                    let base = &raw[..raw.len() - suffix.len()];
                    return (base.to_string(), (*suffix).to_string());
                }
            }
            (raw.to_string(), String::new())
        }
    }
}

pub fn pretty_symbol(exchange: Exchange, raw: &str) -> String {
    if exchange == Exchange::Yahoo {
        return raw.to_string();
    }
    let (base, quote) = pair_parts(exchange, raw);
    if base.is_empty() || quote.is_empty() {
        raw.to_string()
    } else {
        format!("{base}/{quote}")
    }
}

pub fn coin_name(base: &str) -> &'static str {
    match base {
        "BTC" | "XBT" => "Bitcoin",
        "ETH" => "Ethereum",
        "SOL" => "Solana",
        "BNB" => "BNB",
        "XRP" => "XRP",
        "DOGE" => "Dogecoin",
        "ADA" => "Cardano",
        "AVAX" => "Avalanche",
        "DOT" => "Polkadot",
        "LINK" => "Chainlink",
        "MATIC" | "POL" => "Polygon",
        "LTC" => "Litecoin",
        "TRX" => "TRON",
        "SHIB" => "Shiba Inu",
        "UNI" => "Uniswap",
        "ATOM" => "Cosmos",
        "XLM" => "Stellar",
        "BCH" => "Bitcoin Cash",
        "ETC" => "Ethereum Classic",
        "NEAR" => "NEAR Protocol",
        "APT" => "Aptos",
        "ARB" => "Arbitrum",
        "OP" => "Optimism",
        "SUI" => "Sui",
        "TON" => "Toncoin",
        "PEPE" | "1000PEPE" => "Pepe",
        "WIF" => "dogwifhat",
        "AAVE" => "Aave",
        "FIL" => "Filecoin",
        "INJ" => "Injective",
        "TIA" => "Celestia",
        "SEI" => "Sei",
        "LDO" => "Lido DAO",
        "CRV" => "Curve DAO",
        _ => "",
    }
}

pub fn instrument_name(exchange: Exchange, raw: &str) -> String {
    let (base, quote) = pair_parts(exchange, raw);
    if base.is_empty() || quote.is_empty() {
        return raw.to_string();
    }
    let known = coin_name(&base);
    if known.is_empty() {
        format!("{base} / {quote}")
    } else {
        format!("{known} / {quote}")
    }
}

const COMMODITY_ROOTS: &[&str] = &[
    "CL", "GC", "SI", "NG", "HG", "ZC", "ZW", "ZS", "BZ", "LE", "HE", "KC", "CT", "SB", "CC",
    "OJ", "PL", "PA",
];

pub fn category_for(exchange: Exchange, raw: &str, quote_type: Option<&str>) -> &'static str {
    match exchange {
        Exchange::Binance | Exchange::Coinbase | Exchange::Bybit => return "cripto",
        Exchange::BinanceFutures | Exchange::BybitFutures => return "futuros",
        Exchange::Yahoo => {}
    }
    if let Some(qt) = quote_type {
        match qt.to_ascii_uppercase().as_str() {
            "EQUITY" | "ETF" => return "acciones",
            "CRYPTOCURRENCY" => return "cripto",
            "INDEX" => return "indices",
            "CURRENCY" => return "divisas",
            "FUTURE" => {
                let root = raw.split('=').next().unwrap_or(raw);
                return if COMMODITY_ROOTS.contains(&root) {
                    "materias-primas"
                } else {
                    "futuros"
                };
            }
            _ => {}
        }
    }
    if raw.starts_with('^') {
        return "indices";
    }
    if raw.ends_with("=X") {
        return "divisas";
    }
    if raw.ends_with("=F") {
        let root = raw.split('=').next().unwrap_or(raw);
        return if COMMODITY_ROOTS.contains(&root) {
            "materias-primas"
        } else {
            "futuros"
        };
    }
    if raw.ends_with("-USD") {
        return "cripto";
    }
    "acciones"
}

pub fn type_disp(category: &str) -> &'static str {
    match category {
        "acciones" => "Acción",
        "futuros" => "Futuro",
        "cripto" => "Cripto",
        "materias-primas" => "Materia prima",
        "indices" => "Índice",
        "divisas" => "Divisa",
        _ => "Activo",
    }
}

pub fn quote_type_for(exchange: Exchange, raw: &str, category: &str) -> &'static str {
    if exchange == Exchange::Yahoo {
        return match category {
            "acciones" => {
                if matches!(raw, "SPY" | "QQQ" | "IWM" | "GLD" | "SLV") {
                    "ETF"
                } else {
                    "EQUITY"
                }
            }
            "futuros" | "materias-primas" => "FUTURE",
            "cripto" => "CRYPTOCURRENCY",
            "indices" => "INDEX",
            "divisas" => "CURRENCY",
            _ => "EQUITY",
        };
    }
    match category {
        "futuros" => "FUTURE",
        _ => "CRYPTOCURRENCY",
    }
}

fn normalize_category(value: &str) -> String {
    let v = value.trim().to_ascii_lowercase();
    if v.is_empty() || v == "todos" || v == "todas" || v == "all" {
        String::new()
    } else {
        v
    }
}

fn normalize_exchange(value: &str) -> String {
    let v = value.trim().to_ascii_lowercase();
    if v.is_empty() || v == "todos" || v == "todas" || v == "all" {
        String::new()
    } else {
        v
    }
}

fn make_result(
    exchange: Exchange,
    raw: &str,
    name: String,
    venue: Option<&str>,
    quote_type: &str,
    category: &str,
) -> SearchResult {
    let ti = if quote_type == "ETF" {
        "ETF"
    } else {
        type_disp(category)
    };
    SearchResult {
        symbol: canonical_symbol(exchange, raw),
        name,
        exchange: Some(
            venue
                .map(|v| v.to_string())
                .unwrap_or_else(|| meta(exchange).label.to_string()),
        ),
        quote_type: Some(quote_type.to_string()),
        type_disp: Some(ti.to_string()),
        source: Some(meta(exchange).id.to_string()),
        category: Some(category.to_string()),
        display: Some(pretty_symbol(exchange, raw)),
    }
}

// ---- catálogo popular -------------------------------------------------------------------

struct PopularDef {
    exchange: Exchange,
    raw: &'static str,
    name: &'static str,
    venue: Option<&'static str>,
    quote_type: &'static str,
}

const fn p(
    exchange: Exchange,
    raw: &'static str,
    name: &'static str,
    venue: Option<&'static str>,
    quote_type: &'static str,
) -> PopularDef {
    PopularDef {
        exchange,
        raw,
        name,
        venue,
        quote_type,
    }
}

const POPULAR: &[PopularDef] = &[
    // Acciones (Yahoo)
    p(Exchange::Yahoo, "AAPL", "Apple Inc.", Some("NASDAQ"), "EQUITY"),
    p(Exchange::Yahoo, "NVDA", "NVIDIA Corporation", Some("NASDAQ"), "EQUITY"),
    p(Exchange::Yahoo, "MSFT", "Microsoft Corporation", Some("NASDAQ"), "EQUITY"),
    p(Exchange::Yahoo, "TSLA", "Tesla, Inc.", Some("NASDAQ"), "EQUITY"),
    p(Exchange::Yahoo, "AMZN", "Amazon.com, Inc.", Some("NASDAQ"), "EQUITY"),
    p(Exchange::Yahoo, "META", "Meta Platforms, Inc.", Some("NASDAQ"), "EQUITY"),
    p(Exchange::Yahoo, "GOOGL", "Alphabet Inc.", Some("NASDAQ"), "EQUITY"),
    p(Exchange::Yahoo, "SPY", "SPDR S&P 500 ETF", Some("NYSEArca"), "ETF"),
    p(Exchange::Yahoo, "QQQ", "Invesco QQQ Trust", Some("NASDAQ"), "ETF"),
    p(Exchange::Yahoo, "JPM", "JPMorgan Chase & Co.", Some("NYSE"), "EQUITY"),
    p(Exchange::Yahoo, "AMD", "Advanced Micro Devices, Inc.", Some("NASDAQ"), "EQUITY"),
    p(Exchange::Yahoo, "NFLX", "Netflix, Inc.", Some("NASDAQ"), "EQUITY"),
    // Futuros (Yahoo)
    p(Exchange::Yahoo, "ES=F", "Futuro S&P 500", Some("CBOT"), "FUTURE"),
    p(Exchange::Yahoo, "NQ=F", "Futuro Nasdaq 100", Some("CBOT"), "FUTURE"),
    p(Exchange::Yahoo, "YM=F", "Futuro Dow Jones", Some("CBOT"), "FUTURE"),
    p(Exchange::Yahoo, "RTY=F", "Futuro Russell 2000", Some("CBOT"), "FUTURE"),
    p(Exchange::Yahoo, "ZB=F", "Futuro Bono 30 años", Some("CBOT"), "FUTURE"),
    p(Exchange::Yahoo, "ZN=F", "Futuro Bono 10 años", Some("CBOT"), "FUTURE"),
    // Materias primas (Yahoo)
    p(Exchange::Yahoo, "CL=F", "Petróleo WTI", Some("NYMEX"), "FUTURE"),
    p(Exchange::Yahoo, "GC=F", "Oro", Some("COMEX"), "FUTURE"),
    p(Exchange::Yahoo, "SI=F", "Plata", Some("COMEX"), "FUTURE"),
    p(Exchange::Yahoo, "NG=F", "Gas natural", Some("NYMEX"), "FUTURE"),
    p(Exchange::Yahoo, "HG=F", "Cobre", Some("COMEX"), "FUTURE"),
    p(Exchange::Yahoo, "ZC=F", "Maíz", Some("CBOT"), "FUTURE"),
    p(Exchange::Yahoo, "ZW=F", "Trigo", Some("CBOT"), "FUTURE"),
    p(Exchange::Yahoo, "ZS=F", "Soja", Some("CBOT"), "FUTURE"),
    p(Exchange::Yahoo, "BZ=F", "Petróleo Brent", Some("NYMEX"), "FUTURE"),
    // Índices
    p(Exchange::Yahoo, "^GSPC", "S&P 500", Some("SNP"), "INDEX"),
    p(Exchange::Yahoo, "^IXIC", "Nasdaq Composite", Some("NASDAQ"), "INDEX"),
    p(Exchange::Yahoo, "^DJI", "Dow Jones Industrial Average", Some("DJI"), "INDEX"),
    p(Exchange::Yahoo, "^RUT", "Russell 2000", Some("RUT"), "INDEX"),
    // Divisas
    p(Exchange::Yahoo, "EURUSD=X", "EUR/USD", Some("CCY"), "CURRENCY"),
    p(Exchange::Yahoo, "GBPUSD=X", "GBP/USD", Some("CCY"), "CURRENCY"),
    p(Exchange::Yahoo, "USDJPY=X", "USD/JPY", Some("CCY"), "CURRENCY"),
    // Cripto (Yahoo)
    p(Exchange::Yahoo, "BTC-USD", "Bitcoin", Some("CCC"), "CRYPTOCURRENCY"),
    p(Exchange::Yahoo, "ETH-USD", "Ethereum", Some("CCC"), "CRYPTOCURRENCY"),
    p(Exchange::Yahoo, "SOL-USD", "Solana", Some("CCC"), "CRYPTOCURRENCY"),
    p(Exchange::Yahoo, "XRP-USD", "XRP", Some("CCC"), "CRYPTOCURRENCY"),
    p(Exchange::Yahoo, "DOGE-USD", "Dogecoin", Some("CCC"), "CRYPTOCURRENCY"),
    // Binance Spot
    p(Exchange::Binance, "BTCUSDT", "Bitcoin / USDT", None, "CRYPTOCURRENCY"),
    p(Exchange::Binance, "ETHUSDT", "Ethereum / USDT", None, "CRYPTOCURRENCY"),
    p(Exchange::Binance, "SOLUSDT", "Solana / USDT", None, "CRYPTOCURRENCY"),
    p(Exchange::Binance, "BNBUSDT", "BNB / USDT", None, "CRYPTOCURRENCY"),
    p(Exchange::Binance, "XRPUSDT", "XRP / USDT", None, "CRYPTOCURRENCY"),
    p(Exchange::Binance, "DOGEUSDT", "Dogecoin / USDT", None, "CRYPTOCURRENCY"),
    p(Exchange::Binance, "ADAUSDT", "Cardano / USDT", None, "CRYPTOCURRENCY"),
    p(Exchange::Binance, "LINKUSDT", "Chainlink / USDT", None, "CRYPTOCURRENCY"),
    // Binance Futuros
    p(Exchange::BinanceFutures, "BTCUSDT", "Bitcoin / USDT", None, "FUTURE"),
    p(Exchange::BinanceFutures, "ETHUSDT", "Ethereum / USDT", None, "FUTURE"),
    p(Exchange::BinanceFutures, "SOLUSDT", "Solana / USDT", None, "FUTURE"),
    p(Exchange::BinanceFutures, "XRPUSDT", "XRP / USDT", None, "FUTURE"),
    p(Exchange::BinanceFutures, "DOGEUSDT", "Dogecoin / USDT", None, "FUTURE"),
    // Coinbase
    p(Exchange::Coinbase, "BTC-USD", "Bitcoin / USD", None, "CRYPTOCURRENCY"),
    p(Exchange::Coinbase, "ETH-USD", "Ethereum / USD", None, "CRYPTOCURRENCY"),
    p(Exchange::Coinbase, "SOL-USD", "Solana / USD", None, "CRYPTOCURRENCY"),
    p(Exchange::Coinbase, "XRP-USD", "XRP / USD", None, "CRYPTOCURRENCY"),
    p(Exchange::Coinbase, "ADA-USD", "Cardano / USD", None, "CRYPTOCURRENCY"),
    // Bybit Spot
    p(Exchange::Bybit, "BTCUSDT", "Bitcoin / USDT", None, "CRYPTOCURRENCY"),
    p(Exchange::Bybit, "ETHUSDT", "Ethereum / USDT", None, "CRYPTOCURRENCY"),
    p(Exchange::Bybit, "SOLUSDT", "Solana / USDT", None, "CRYPTOCURRENCY"),
    p(Exchange::Bybit, "XRPUSDT", "XRP / USDT", None, "CRYPTOCURRENCY"),
    // Bybit Futuros
    p(Exchange::BybitFutures, "BTCUSDT", "Bitcoin / USDT", None, "FUTURE"),
    p(Exchange::BybitFutures, "ETHUSDT", "Ethereum / USDT", None, "FUTURE"),
];

/// Catálogo curado para la búsqueda vacía y para abrir el explorador.
pub fn popular(category: &str, exchange: &str) -> Vec<SearchResult> {
    let cat_filter = normalize_category(category);
    let ex_filter = normalize_exchange(exchange);
    POPULAR
        .iter()
        .filter(|item| {
            let cat = category_for(item.exchange, item.raw, Some(item.quote_type));
            let ok_cat = cat_filter.is_empty() || cat == cat_filter;
            let ok_ex = ex_filter.is_empty() || meta(item.exchange).id == ex_filter;
            ok_cat && ok_ex
        })
        .map(|item| {
            let cat = category_for(item.exchange, item.raw, Some(item.quote_type));
            make_result(
                item.exchange,
                item.raw,
                item.name.to_string(),
                item.venue,
                item.quote_type,
                cat,
            )
        })
        .collect()
}

// ---- URLs y parseo: Binance -------------------------------------------------------------

fn binance_host(futures: bool) -> &'static str {
    if futures {
        BINANCE_FUTURES_BASE
    } else {
        BINANCE_BASE
    }
}

pub fn binance_symbols_url(futures: bool) -> String {
    if futures {
        format!("{BINANCE_FUTURES_BASE}/fapi/v1/exchangeInfo")
    } else {
        format!("{BINANCE_BASE}/api/v3/exchangeInfo")
    }
}

pub fn parse_binance_symbols(body: &Value, futures: bool) -> Vec<(String, String, String)> {
    let mut out = Vec::new();
    let Some(arr) = body.get("symbols").and_then(|v| v.as_array()) else {
        return out;
    };
    for item in arr {
        let Some(symbol) = item.get("symbol").and_then(|v| v.as_str()) else {
            continue;
        };
        if symbol.is_empty()
            || symbol.len() > 24
            || !symbol.chars().all(|c| c.is_ascii_alphanumeric())
        {
            continue;
        }
        let status = item.get("status").and_then(|v| v.as_str()).unwrap_or("");
        if status != "TRADING" {
            continue;
        }
        if futures {
            let contract = item
                .get("contractType")
                .and_then(|v| v.as_str())
                .unwrap_or("");
            if contract != "PERPETUAL" && !contract.is_empty() {
                continue;
            }
        }
        let base = item
            .get("baseAsset")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        let quote = item
            .get("quoteAsset")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        if base.is_empty() || quote.is_empty() {
            continue;
        }
        let allowed_quote = if futures {
            matches!(quote.as_str(), "USDT" | "USDC")
        } else {
            QUOTE_SUFFIXES.contains(&quote.as_str())
        };
        if !allowed_quote {
            continue;
        }
        out.push((symbol.to_string(), base, quote));
    }
    out
}

pub fn binance_klines_url(
    futures: bool,
    raw: &str,
    interval: &str,
    limit: usize,
    end_time: Option<i64>,
) -> Result<String, String> {
    let lim = limit.clamp(1, 1000);
    let mut url = if futures {
        format!(
            "{BINANCE_FUTURES_BASE}/fapi/v1/klines?symbol={}&interval={}&limit={}",
            encode_component(raw),
            interval,
            lim
        )
    } else {
        format!(
            "{}/api/v3/klines?symbol={}&interval={}&limit={}",
            binance_host(false),
            encode_component(raw),
            interval,
            lim
        )
    };
    if let Some(end) = end_time {
        url.push_str(&format!("&endTime={end}"));
    }
    Ok(url)
}

fn value_num(v: &Value) -> Option<f64> {
    match v {
        Value::Number(n) => n.as_f64(),
        Value::String(s) => s.parse::<f64>().ok(),
        _ => None,
    }
}

pub fn parse_binance_klines(body: &Value) -> Vec<Candle> {
    let mut out = Vec::new();
    let Some(rows) = body.as_array() else {
        return out;
    };
    for row in rows {
        let Some(cols) = row.as_array() else {
            continue;
        };
        if cols.len() < 6 {
            continue;
        }
        let Some(open_time) = value_num(&cols[0]) else {
            continue;
        };
        let nums: Vec<Option<f64>> = (1..6).map(|i| value_num(&cols[i])).collect();
        let (Some(open), Some(high), Some(low), Some(close)) =
            (nums[0], nums[1], nums[2], nums[3])
        else {
            continue;
        };
        let volume = nums[4].unwrap_or(0.0);
        if !(open.is_finite() && high.is_finite() && low.is_finite() && close.is_finite()) {
            continue;
        }
        let time = (open_time / 1000.0) as i64;
        if time <= 0 {
            continue;
        }
        out.push(Candle {
            time,
            open,
            high,
            low,
            close,
            volume: if volume.is_finite() { volume } else { 0.0 },
        });
    }
    out.sort_by_key(|c| c.time);
    out.dedup_by_key(|c| c.time);
    out
}

/// Símbolo de perpetuo USDT-M de Binance equivalente al par ("BTCUSDT").
/// Devuelve None si el par no es un USDT alfanumérico (acciones, forex, BTC-USD…).
pub fn open_interest_symbol(raw: &str) -> Option<String> {
    if raw.len() > 4 && raw.ends_with("USDT") && raw.chars().all(|c| c.is_ascii_alphanumeric()) {
        Some(raw.to_string())
    } else {
        None
    }
}

/// Periodo de `openInterestHist` de Binance equivalente al intervalo del gráfico.
pub fn open_interest_period(interval: &str) -> Option<&'static str> {
    match interval {
        "5m" => Some("5m"),
        "15m" => Some("15m"),
        "30m" => Some("30m"),
        "60m" | "1h" => Some("1h"),
        "4h" => Some("4h"),
        "1d" => Some("1d"),
        _ => None,
    }
}

pub fn binance_open_interest_url(
    symbol: &str,
    period: &str,
    limit: usize,
    end_time_ms: Option<i64>,
) -> String {
    match end_time_ms {
        Some(end) => format!(
            "{BINANCE_FUTURES_BASE}/futures/data/openInterestHist?symbol={symbol}&period={period}&limit={limit}&endTime={end}"
        ),
        None => format!(
            "{BINANCE_FUTURES_BASE}/futures/data/openInterestHist?symbol={symbol}&period={period}&limit={limit}"
        ),
    }
}

/// Parsea `openInterestHist`: valor nocional en dólares por periodo, orden ascendente.
pub fn parse_binance_open_interest(body: &Value) -> Vec<OpenInterestPoint> {
    fn as_f64(value: &Value) -> Option<f64> {
        value
            .as_f64()
            .or_else(|| value.as_str().and_then(|text| text.trim().parse::<f64>().ok()))
    }
    let mut out: Vec<OpenInterestPoint> = body
        .as_array()
        .map(|items| {
            items
                .iter()
                .filter_map(|item| {
                    let timestamp = item.get("timestamp")?.as_i64()?;
                    let value = item
                        .get("sumOpenInterestValue")
                        .and_then(as_f64)
                        .or_else(|| item.get("sumOpenInterest").and_then(as_f64))?;
                    let time = timestamp / 1000;
                    if time <= 0 || !value.is_finite() || value <= 0.0 {
                        return None;
                    }
                    Some(OpenInterestPoint { time, value })
                })
                .collect()
        })
        .unwrap_or_default();
    out.sort_by_key(|p| p.time);
    out.dedup_by_key(|p| p.time);
    out
}

pub fn binance_tickers_url(futures: bool, raws: &[String]) -> Result<String, String> {
    if raws.is_empty() {
        return Err("Sin símbolos para cotizar".into());
    }
    let list: Vec<String> = raws.iter().take(50).cloned().collect();
    let json = serde_json::to_string(&list).map_err(|e| format!("Símbolos no válidos: {e}"))?;
    let encoded = encode_component(&json);
    if futures {
        Ok(format!(
            "{BINANCE_FUTURES_BASE}/fapi/v1/ticker/24hr?symbols={encoded}"
        ))
    } else {
        Ok(format!(
            "{BINANCE_BASE}/api/v3/ticker/24hr?symbols={encoded}"
        ))
    }
}

pub fn parse_binance_tickers(body: &Value, exchange: Exchange) -> Vec<Quote> {
    let items: Vec<&Value> = match body {
        Value::Array(arr) => arr.iter().collect(),
        Value::Object(_) => vec![body],
        _ => Vec::new(),
    };
    let futures = matches!(exchange, Exchange::BinanceFutures);
    let mut out = Vec::new();
    for item in items {
        let Some(raw) = item.get("symbol").and_then(|v| v.as_str()) else {
            continue;
        };
        let Some(price) = item.get("lastPrice").and_then(value_num) else {
            continue;
        };
        if !price.is_finite() || price <= 0.0 {
            continue;
        }
        let prev = item
            .get("prevClosePrice")
            .and_then(value_num)
            .filter(|p| p.is_finite() && *p > 0.0);
        let change = item
            .get("priceChange")
            .and_then(value_num)
            .or_else(|| prev.map(|p| price - p));
        // Los futuros de Binance no envían prevClosePrice: se deriva de priceChange.
        let previous_close = prev.or_else(|| {
            change
                .map(|c| price - c)
                .filter(|p| p.is_finite() && *p > 0.0)
        });
        let change_percent = item
            .get("priceChangePercent")
            .and_then(value_num)
            .or_else(|| {
                previous_close
                    .filter(|p| *p != 0.0)
                    .map(|p| (price - p) / p * 100.0)
            });
        let (_, quote) = pair_parts(exchange, raw);
        let currency = if quote.is_empty() {
            Some("USDT".to_string())
        } else {
            Some(quote.clone())
        };
        out.push(Quote {
            symbol: canonical_symbol(exchange, raw),
            name: instrument_name(exchange, raw),
            price,
            previous_close,
            change,
            change_percent,
            day_high: item.get("highPrice").and_then(value_num),
            day_low: item.get("lowPrice").and_then(value_num),
            volume: item.get("volume").and_then(value_num),
            currency,
            exchange: Some(meta(exchange).label.to_string()),
            market_state: Some("REGULAR".to_string()),
            quote_type: Some(if futures { "FUTURE" } else { "CRYPTOCURRENCY" }.to_string()),
            fifty_two_week_high: None,
            fifty_two_week_low: None,
            market_cap: None,
            fallback: false,
            ..Default::default()
        });
    }
    out
}

// ---- URLs y parseo: Coinbase ------------------------------------------------------------

pub fn coinbase_products_url() -> String {
    format!("{COINBASE_BASE}/products")
}

pub fn parse_coinbase_products(body: &Value) -> Vec<(String, String, String)> {
    let mut out = Vec::new();
    let Some(arr) = body.as_array() else {
        return out;
    };
    for item in arr {
        let Some(id) = item.get("id").and_then(|v| v.as_str()) else {
            continue;
        };
        if item.get("status").and_then(|v| v.as_str()).unwrap_or("") != "online" {
            continue;
        }
        if item
            .get("trading_disabled")
            .and_then(|v| v.as_bool())
            .unwrap_or(false)
        {
            continue;
        }
        let base = item
            .get("base_currency")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        let quote = item
            .get("quote_currency")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        if base.is_empty() || quote.is_empty() {
            continue;
        }
        if !matches!(quote.as_str(), "USD" | "USDT" | "USDC" | "EUR" | "BTC" | "ETH") {
            continue;
        }
        if !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') || id.len() > 24 {
            continue;
        }
        out.push((id.to_string(), base, quote));
    }
    out
}

pub fn coinbase_candles_url(raw: &str, granularity: u32, start: i64, end: i64) -> String {
    format!(
        "{COINBASE_BASE}/products/{}/candles?granularity={}&start={}&end={}",
        encode_component(raw),
        granularity,
        encode_component(&iso8601_utc(start)),
        encode_component(&iso8601_utc(end))
    )
}

pub fn parse_coinbase_candles(body: &Value) -> Vec<Candle> {
    let mut out = Vec::new();
    let Some(rows) = body.as_array() else {
        return out;
    };
    for row in rows {
        let Some(cols) = row.as_array() else {
            continue;
        };
        if cols.len() < 6 {
            continue;
        }
        // [time, low, high, open, close, volume]
        let Some(time) = value_num(&cols[0]) else {
            continue;
        };
        let (Some(low), Some(high), Some(open), Some(close)) = (
            value_num(&cols[1]),
            value_num(&cols[2]),
            value_num(&cols[3]),
            value_num(&cols[4]),
        ) else {
            continue;
        };
        let volume = value_num(&cols[5]).unwrap_or(0.0);
        if !(open.is_finite() && high.is_finite() && low.is_finite() && close.is_finite()) {
            continue;
        }
        out.push(Candle {
            time: time as i64,
            open,
            high,
            low,
            close,
            volume: if volume.is_finite() { volume } else { 0.0 },
        });
    }
    out.sort_by_key(|c| c.time);
    out.dedup_by_key(|c| c.time);
    out
}

pub fn coinbase_ticker_url(raw: &str) -> String {
    format!("{COINBASE_BASE}/products/{}/ticker", encode_component(raw))
}

pub fn parse_coinbase_ticker(body: &Value, exchange: Exchange, raw: &str) -> Option<Quote> {
    let price = body.get("price").and_then(value_num)?;
    if !price.is_finite() || price <= 0.0 {
        return None;
    }
    let prev = body
        .get("open")
        .and_then(value_num)
        .filter(|p| p.is_finite() && *p > 0.0)
        .or_else(|| {
            body.get("last")
                .and_then(value_num)
                .filter(|p| p.is_finite() && *p > 0.0)
        });
    let (_, quote) = pair_parts(exchange, raw);
    Some(Quote {
        symbol: canonical_symbol(exchange, raw),
        name: instrument_name(exchange, raw),
        price,
        previous_close: prev,
        change: prev.map(|p| price - p),
        change_percent: prev.map(|p| (price - p) / p * 100.0),
        day_high: None,
        day_low: None,
        volume: body.get("volume").and_then(value_num),
        currency: if quote.is_empty() {
            Some("USD".to_string())
        } else {
            Some(quote)
        },
        exchange: Some(meta(exchange).label.to_string()),
        market_state: Some("REGULAR".to_string()),
        quote_type: Some("CRYPTOCURRENCY".to_string()),
        fifty_two_week_high: None,
        fifty_two_week_low: None,
        market_cap: None,
        fallback: false,
        ..Default::default()
    })
}

// ---- URLs y parseo: Bybit ---------------------------------------------------------------

pub fn bybit_instruments_url(futures: bool) -> String {
    let category = if futures { "linear" } else { "spot" };
    format!("{BYBIT_BASE}/v5/market/instruments-info?category={category}")
}

pub fn parse_bybit_instruments(body: &Value, futures: bool) -> Vec<(String, String, String)> {
    let mut out = Vec::new();
    let Some(arr) = body
        .pointer("/result/list")
        .and_then(|v| v.as_array())
    else {
        return out;
    };
    for item in arr {
        let Some(symbol) = item.get("symbol").and_then(|v| v.as_str()) else {
            continue;
        };
        if item.get("status").and_then(|v| v.as_str()).unwrap_or("") != "Trading" {
            continue;
        }
        if symbol.is_empty()
            || symbol.len() > 24
            || !symbol.chars().all(|c| c.is_ascii_alphanumeric())
        {
            continue;
        }
        if futures {
            let contract = item
                .get("contractType")
                .and_then(|v| v.as_str())
                .unwrap_or("");
            if contract != "LinearPerpetual" && !contract.is_empty() {
                continue;
            }
        }
        let base = item
            .get("baseCoin")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        let quote = item
            .get("quoteCoin")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        if base.is_empty() || quote.is_empty() {
            continue;
        }
        if !matches!(quote.as_str(), "USDT" | "USDC" | "USD") {
            continue;
        }
        out.push((symbol.to_string(), base, quote));
    }
    out
}

pub fn bybit_kline_url(
    futures: bool,
    raw: &str,
    interval: &str,
    limit: usize,
    end_time: Option<i64>,
) -> String {
    let category = if futures { "linear" } else { "spot" };
    let lim = limit.clamp(1, 1000);
    let end = end_time.map(|ms| format!("&end={ms}")).unwrap_or_default();
    format!(
        "{BYBIT_BASE}/v5/market/kline?category={category}&symbol={}&interval={interval}&limit={lim}{end}",
        encode_component(raw)
    )
}

pub fn parse_bybit_klines(body: &Value) -> Vec<Candle> {
    let mut out = Vec::new();
    let Some(rows) = body
        .pointer("/result/list")
        .and_then(|v| v.as_array())
    else {
        return out;
    };
    for row in rows {
        let Some(cols) = row.as_array() else {
            continue;
        };
        if cols.len() < 6 {
            continue;
        }
        let Some(start) = value_num(&cols[0]) else {
            continue;
        };
        let (Some(open), Some(high), Some(low), Some(close)) = (
            value_num(&cols[1]),
            value_num(&cols[2]),
            value_num(&cols[3]),
            value_num(&cols[4]),
        ) else {
            continue;
        };
        let volume = value_num(&cols[5]).unwrap_or(0.0);
        if !(open.is_finite() && high.is_finite() && low.is_finite() && close.is_finite()) {
            continue;
        }
        let time = (start / 1000.0) as i64;
        if time <= 0 {
            continue;
        }
        out.push(Candle {
            time,
            open,
            high,
            low,
            close,
            volume: if volume.is_finite() { volume } else { 0.0 },
        });
    }
    out.sort_by_key(|c| c.time);
    out.dedup_by_key(|c| c.time);
    out
}

pub fn bybit_ticker_url(futures: bool, raw: &str) -> String {
    let category = if futures { "linear" } else { "spot" };
    format!(
        "{BYBIT_BASE}/v5/market/tickers?category={category}&symbol={}",
        encode_component(raw)
    )
}

pub fn parse_bybit_ticker(body: &Value, exchange: Exchange, raw: &str) -> Option<Quote> {
    let item = body.pointer("/result/list/0")?;
    let price = item.get("lastPrice").and_then(value_num)?;
    if !price.is_finite() || price <= 0.0 {
        return None;
    }
    let prev = item
        .get("prevPrice24h")
        .and_then(value_num)
        .filter(|p| p.is_finite() && *p > 0.0);
    let pct = item
        .get("price24hPcnt")
        .and_then(value_num)
        .map(|p| p * 100.0);
    let (_, quote) = pair_parts(exchange, raw);
    let futures = matches!(exchange, Exchange::BybitFutures | Exchange::BinanceFutures);
    Some(Quote {
        symbol: canonical_symbol(exchange, raw),
        name: instrument_name(exchange, raw),
        price,
        previous_close: prev,
        change: prev.map(|p| price - p),
        change_percent: pct.or_else(|| prev.map(|p| (price - p) / p * 100.0)),
        day_high: item.get("highPrice24h").and_then(value_num),
        day_low: item.get("lowPrice24h").and_then(value_num),
        volume: item.get("volume24h").and_then(value_num),
        currency: if quote.is_empty() {
            Some("USDT".to_string())
        } else {
            Some(quote)
        },
        exchange: Some(meta(exchange).label.to_string()),
        market_state: Some("REGULAR".to_string()),
        quote_type: Some(if futures { "FUTURE" } else { "CRYPTOCURRENCY" }.to_string()),
        fifty_two_week_high: None,
        fifty_two_week_low: None,
        market_cap: None,
        fallback: false,
        ..Default::default()
    })
}

// ---- búsqueda sobre listas de instrumentos ----------------------------------------------

fn quote_rank(quote: &str) -> u8 {
    match quote {
        "USDT" => 0,
        "USDC" => 1,
        "FDUSD" => 2,
        "USD" => 3,
        "BUSD" => 4,
        "BTC" => 5,
        "ETH" => 6,
        "EUR" => 7,
        "TRY" => 8,
        _ => 9,
    }
}

/// Filtra una lista de instrumentos ya parseada y devuelve hasta 12 resultados.
pub fn search_instruments(
    exchange: Exchange,
    body: &Value,
    query: &str,
    category: &str,
) -> Vec<SearchResult> {
    let q = query.trim().to_lowercase();
    let cat_filter = normalize_category(category);
    let items: Vec<(String, String, String)> = match exchange {
        Exchange::Binance => parse_binance_symbols(body, false),
        Exchange::BinanceFutures => parse_binance_symbols(body, true),
        Exchange::Coinbase => parse_coinbase_products(body),
        Exchange::Bybit => parse_bybit_instruments(body, false),
        Exchange::BybitFutures => parse_bybit_instruments(body, true),
        Exchange::Yahoo => return Vec::new(),
    };
    let cat = category_for(exchange, "", None);
    if !cat_filter.is_empty() && cat != cat_filter {
        return Vec::new();
    }
    let mut scored: Vec<(u8, u8, usize, SearchResult)> = Vec::new();
    for (raw, base, quote) in items {
        let name = instrument_name(exchange, &raw);
        let display = pretty_symbol(exchange, &raw);
        let score = if q.is_empty() {
            0u8
        } else {
            let raw_l = raw.to_lowercase();
            let base_l = base.to_lowercase();
            let known_l = coin_name(&base).to_lowercase();
            let name_l = name.to_lowercase();
            let display_l = display.to_lowercase();
            if raw_l == q || base_l == q || (!known_l.is_empty() && known_l == q) {
                0
            } else if raw_l.starts_with(&q)
                || base_l.starts_with(&q)
                || (!known_l.is_empty() && known_l.starts_with(&q))
            {
                1
            } else if raw_l.contains(&q)
                || base_l.contains(&q)
                || (!known_l.is_empty() && known_l.contains(&q))
                || name_l.contains(&q)
                || display_l.contains(&q)
            {
                2
            } else {
                continue;
            }
        };
        let qt = quote_type_for(exchange, &raw, cat);
        let result = make_result(exchange, &raw, name, None, qt, cat);
        scored.push((score, quote_rank(&quote), raw.len(), result));
    }
    scored.sort_by(|a, b| (a.0, a.1, a.2).cmp(&(b.0, b.1, b.2)));
    scored.into_iter().take(12).map(|x| x.3).collect()
}

// ---- intervalos, rangos y remuestreo ----------------------------------------------------

pub fn interval_seconds(interval: &str) -> Option<u64> {
    Some(match interval {
        "1m" => 60,
        "2m" => 120,
        "5m" => 300,
        "15m" => 900,
        "30m" => 1800,
        "60m" | "1h" => 3600,
        "90m" => 5400,
        "4h" => 14_400,
        "1d" => 86_400,
        "1wk" => 604_800,
        "1mo" | "3mo" => 2_592_000,
        _ => return None,
    })
}

pub fn range_seconds(range: &str, now: i64) -> u64 {
    let secs: i64 = match range {
        "1d" => 86_400,
        "2d" => 172_800,
        "5d" => 432_000,
        "7d" => 604_800,
        "10d" => 864_000,
        "20d" => 1_728_000,
        "30d" | "1mo" => 2_592_000,
        "60d" => 5_184_000,
        "3mo" => 7_776_000,
        "6mo" => 15_552_000,
        "1y" => 31_536_000,
        "2y" => 63_072_000,
        "5y" => 157_680_000,
        "10y" => 315_360_000,
        "ytd" => {
            let days = now.div_euclid(86_400);
            let (year, _, _) = civil_from_days(days);
            let year_start = days_from_civil(year, 1, 1) * 86_400;
            (now - year_start).max(86_400)
        }
        "max" => 315_360_000,
        _ => 15_552_000,
    };
    secs.max(86_400) as u64
}

pub fn binance_interval(interval: &str) -> Option<&'static str> {
    Some(match interval {
        "1m" => "1m",
        "5m" => "5m",
        "15m" => "15m",
        "30m" => "30m",
        "60m" | "1h" => "1h",
        "4h" => "4h",
        "1d" => "1d",
        "1wk" => "1w",
        "1mo" => "1M",
        _ => return None,
    })
}

pub fn coinbase_granularity(interval: &str) -> Option<u32> {
    Some(match interval {
        "1m" | "2m" => 60,
        "5m" => 300,
        "15m" | "30m" => 900,
        "60m" | "1h" | "90m" | "4h" => 3600,
        "1d" | "1wk" | "1mo" => 86_400,
        _ => return None,
    })
}

pub fn bybit_interval(interval: &str) -> Option<&'static str> {
    Some(match interval {
        "1m" => "1",
        "5m" => "5",
        "15m" => "15",
        "30m" => "30",
        "60m" | "1h" => "60",
        "4h" => "240",
        "1d" => "D",
        "1wk" => "W",
        "1mo" => "M",
        _ => return None,
    })
}

/// Agrupa velas en cubos de `target_secs` (open primero, high max, low min,
/// close último, volume suma).
pub fn resample(candles: Vec<Candle>, target_secs: i64) -> Vec<Candle> {
    if target_secs <= 0 || candles.len() < 2 {
        return candles;
    }
    let mut sorted = candles;
    sorted.sort_by_key(|c| c.time);
    let mut out: Vec<Candle> = Vec::new();
    let mut current_bucket: i64 = i64::MIN;
    for candle in sorted {
        if candle.time <= 0 {
            continue;
        }
        let bucket = bucket_start(candle.time, target_secs);
        if bucket != current_bucket {
            current_bucket = bucket;
            out.push(Candle {
                time: bucket,
                open: candle.open,
                high: candle.high,
                low: candle.low,
                close: candle.close,
                volume: candle.volume,
            });
        } else if let Some(last) = out.last_mut() {
            last.high = last.high.max(candle.high);
            last.low = last.low.min(candle.low);
            last.close = candle.close;
            last.volume += candle.volume;
        }
    }
    out
}

/// Inicio del cubo al que pertenece `time`. Las velas semanales empiezan en lunes y
/// las mensuales el día 1 (como en Binance, Bybit y Yahoo), no en múltiplos de época.
fn bucket_start(time: i64, target_secs: i64) -> i64 {
    if target_secs == 604_800 {
        let day = time.div_euclid(86_400);
        // 1970-01-01 fue jueves: el lunes anterior queda a 3 días.
        (day - (day + 3).rem_euclid(7)) * 86_400
    } else if target_secs == 2_592_000 {
        let day = time.div_euclid(86_400);
        let (year, month, _) = civil_from_days(day);
        days_from_civil(year, month, 1) * 86_400
    } else {
        time.div_euclid(target_secs) * target_secs
    }
}

/// Plan de paginación: (paso en segundos, barras deseadas, páginas de 1000).
pub fn plan_pages(range: &str, interval: &str, now: i64) -> (u64, usize, usize) {
    let step = interval_seconds(interval).unwrap_or(86_400) as i64;
    let want = (range_seconds(range, now) as i64 + step - 1) / step + 2;
    let desired = (want.clamp(10, 9000)) as usize;
    let pages = ((desired + 999) / 1000).max(1);
    (step as u64, desired, pages)
}

// ---- fechas sin dependencias ------------------------------------------------------------

/// Días desde 1970-01-01 (algoritmo civil-from-days de Howard Hinnant).
pub fn days_from_civil(year: i64, month: i64, day: i64) -> i64 {
    let y = if month <= 2 { year - 1 } else { year };
    let era = (if y >= 0 { y } else { y - 399 }) / 400;
    let yoe = y - era * 400;
    let mp = (month + 9) % 12;
    let doy = (153 * mp + 2) / 5 + day - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe - 719_468
}

pub fn civil_from_days(days: i64) -> (i64, i64, i64) {
    let z = days + 719_468;
    let era = (if z >= 0 { z } else { z - 146_096 }) / 146_097;
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    (if m <= 2 { y + 1 } else { y }, m, d)
}

pub fn iso8601_utc(secs: i64) -> String {
    let days = secs.div_euclid(86_400);
    let rem = secs.rem_euclid(86_400);
    let (y, m, d) = civil_from_days(days);
    let hh = rem / 3600;
    let mm = (rem % 3600) / 60;
    let ss = rem % 60;
    format!("{y:04}-{m:02}-{d:02}T{hh:02}:{mm:02}:{ss:02}Z")
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn parses_prefixed_symbols() {
        assert_eq!(
            parse_symbol("BINANCE:BTCUSDT").unwrap(),
            (Exchange::Binance, "BTCUSDT".to_string())
        );
        assert_eq!(
            parse_symbol(" coinbase:btc-usd ").unwrap(),
            (Exchange::Coinbase, "BTC-USD".to_string())
        );
        assert_eq!(
            parse_symbol("AAPL").unwrap(),
            (Exchange::Yahoo, "AAPL".to_string())
        );
        assert_eq!(
            parse_symbol("YAHOO:GC=F").unwrap(),
            (Exchange::Yahoo, "GC=F".to_string())
        );
        assert!(parse_symbol("NOPE:BTC").is_err());
        assert!(parse_symbol("BINANCE:../BTC").is_err());
        assert!(parse_symbol("").is_err());
    }

    #[test]
    fn pretty_and_canonical() {
        assert_eq!(pretty_symbol(Exchange::Binance, "BTCUSDT"), "BTC/USDT");
        assert_eq!(pretty_symbol(Exchange::BinanceFutures, "ETHUSDC"), "ETH/USDC");
        assert_eq!(pretty_symbol(Exchange::Coinbase, "BTC-USD"), "BTC/USD");
        assert_eq!(pretty_symbol(Exchange::Bybit, "SOLUSDT"), "SOL/USDT");
        assert_eq!(pretty_symbol(Exchange::BybitFutures, "BTCUSDT"), "BTC/USDT");
        assert_eq!(pretty_symbol(Exchange::Yahoo, "GC=F"), "GC=F");
        assert_eq!(
            canonical_symbol(Exchange::Binance, "BTCUSDT"),
            "BINANCE:BTCUSDT"
        );
        assert_eq!(canonical_symbol(Exchange::Yahoo, "AAPL"), "AAPL");
    }

    #[test]
    fn classifies_categories() {
        assert_eq!(category_for(Exchange::Yahoo, "AAPL", Some("EQUITY")), "acciones");
        assert_eq!(category_for(Exchange::Yahoo, "ES=F", Some("FUTURE")), "futuros");
        assert_eq!(
            category_for(Exchange::Yahoo, "GC=F", Some("FUTURE")),
            "materias-primas"
        );
        assert_eq!(category_for(Exchange::Yahoo, "^GSPC", None), "indices");
        assert_eq!(category_for(Exchange::Yahoo, "EURUSD=X", None), "divisas");
        assert_eq!(category_for(Exchange::Yahoo, "BTC-USD", None), "cripto");
        assert_eq!(
            category_for(Exchange::BinanceFutures, "BTCUSDT", None),
            "futuros"
        );
        assert_eq!(category_for(Exchange::Binance, "BTCUSDT", None), "cripto");
    }

    #[test]
    fn popular_filters_by_category_and_exchange() {
        let cripto = popular("cripto", "todos");
        assert!(cripto.iter().any(|r| r.symbol == "BINANCE:BTCUSDT"));
        assert!(cripto.iter().any(|r| r.symbol == "BTC-USD"));
        let binance = popular("todas", "binance");
        assert!(!binance.is_empty());
        assert!(binance.iter().all(|r| r.symbol.starts_with("BINANCE:")));
        let materias = popular("materias-primas", "todos");
        assert!(materias.iter().any(|r| r.symbol == "GC=F"));
        assert!(materias.iter().all(|r| r.category.as_deref() == Some("materias-primas")));
        let futuros = popular("futuros", "binance_futures");
        assert!(futuros.iter().all(|r| r.symbol.starts_with("BINANCE_FUTURES:")));
    }

    #[test]
    fn parses_binance_klines_and_tickers() {
        let body = json!([
            [1700000000000i64, "100.0", "101.0", "99.0", "100.5", "12.5", 1700000059999i64],
            [1700003600000i64, "100.5", "102.0", "100.0", "101.5", "8.0", 1700003659999i64]
        ]);
        let candles = parse_binance_klines(&body);
        assert_eq!(candles.len(), 2);
        assert_eq!(candles[0].time, 1_700_000_000);
        assert_eq!(candles[1].close, 101.5);
        assert_eq!(candles[1].volume, 8.0);

        let tickers = json!([
            {
                "symbol": "BTCUSDT",
                "lastPrice": "94520.10",
                "prevClosePrice": "93000.00",
                "priceChange": "1520.10",
                "priceChangePercent": "1.634",
                "highPrice": "95000.00",
                "lowPrice": "92500.00",
                "volume": "12345.6"
            }
        ]);
        let quotes = parse_binance_tickers(&tickers, Exchange::Binance);
        assert_eq!(quotes.len(), 1);
        assert_eq!(quotes[0].symbol, "BINANCE:BTCUSDT");
        assert_eq!(quotes[0].name, "Bitcoin / USDT");
        assert_eq!(quotes[0].currency.as_deref(), Some("USDT"));
        assert_eq!(quotes[0].exchange.as_deref(), Some("Binance"));
        assert_eq!(quotes[0].price, 94520.10);
    }

    #[test]
    fn parses_coinbase_and_bybit() {
        let coinbase_candles = json!([
            [1700003600, 99.0, 102.0, 100.0, 101.5, 8.0],
            [1700000000, 98.0, 101.0, 99.5, 100.5, 12.5]
        ]);
        let cb = parse_coinbase_candles(&coinbase_candles);
        assert_eq!(cb.len(), 2);
        assert_eq!(cb[0].time, 1_700_000_000);
        assert_eq!(cb[0].low, 98.0);
        assert_eq!(cb[0].high, 101.0);

        let products = json!([
            {"id": "BTC-USD", "base_currency": "BTC", "quote_currency": "USD", "status": "online", "trading_disabled": false},
            {"id": "FOO-BAR", "base_currency": "FOO", "quote_currency": "BAR", "status": "online", "trading_disabled": false}
        ]);
        assert_eq!(parse_coinbase_products(&products).len(), 1);

        let bybit_candles = json!({"result": {"list": [
            ["1700003600000", "100.5", "102.0", "100.0", "101.5", "8.0", "1"],
            ["1700000000000", "100.0", "101.0", "99.0", "100.5", "12.5", "1"]
        ]}});
        let by = parse_bybit_klines(&bybit_candles);
        assert_eq!(by.len(), 2);
        assert_eq!(by[0].time, 1_700_000_000);
        assert_eq!(by[1].close, 101.5);

        let bybit_ticker = json!({"result": {"list": [{
            "symbol": "BTCUSDT",
            "lastPrice": "94520.1",
            "prevPrice24h": "93000.0",
            "price24hPcnt": "0.01634",
            "highPrice24h": "95000",
            "lowPrice24h": "92500",
            "volume24h": "12345"
        }]}});
        let q = parse_bybit_ticker(&bybit_ticker, Exchange::Bybit, "BTCUSDT").unwrap();
        assert_eq!(q.symbol, "BYBIT:BTCUSDT");
        assert!((q.change_percent.unwrap() - 1.634).abs() < 1e-6);
    }

    #[test]
    fn searches_instruments_by_name_and_ticker() {
        let body = json!({"symbols": [
            {"symbol": "BTCUSDT", "status": "TRADING", "baseAsset": "BTC", "quoteAsset": "USDT"},
            {"symbol": "BTCEUR", "status": "TRADING", "baseAsset": "BTC", "quoteAsset": "EUR"},
            {"symbol": "ETHUSDT", "status": "TRADING", "baseAsset": "ETH", "quoteAsset": "USDT"}
        ]});
        let by_name = search_instruments(Exchange::Binance, &body, "bitcoin", "cripto");
        assert_eq!(by_name.len(), 2);
        assert_eq!(by_name[0].symbol, "BINANCE:BTCUSDT");
        let by_ticker = search_instruments(Exchange::Binance, &body, "eth", "todas");
        assert_eq!(by_ticker.len(), 1);
        assert_eq!(by_ticker[0].display.as_deref(), Some("ETH/USDT"));
        // Un filtro incompatible (futuros sobre spot) no devuelve nada.
        assert!(search_instruments(Exchange::Binance, &body, "btc", "futuros").is_empty());
    }

    #[test]
    fn resamples_and_maps_intervals() {
        let candles = vec![
            Candle { time: 3600, open: 1.0, high: 2.0, low: 0.5, close: 1.5, volume: 1.0 },
            Candle { time: 3660, open: 1.5, high: 3.0, low: 1.0, close: 2.0, volume: 2.0 },
            Candle { time: 3720, open: 2.0, high: 2.5, low: 1.5, close: 2.2, volume: 3.0 },
        ];
        let grouped = resample(candles, 7200);
        assert_eq!(grouped.len(), 1);
        assert_eq!(grouped[0].time, 0);
        assert_eq!(grouped[0].open, 1.0);
        assert_eq!(grouped[0].high, 3.0);
        assert_eq!(grouped[0].low, 0.5);
        assert_eq!(grouped[0].close, 2.2);
        assert_eq!(grouped[0].volume, 6.0);

        assert_eq!(days_from_civil(1970, 1, 1), 0);
        assert_eq!(civil_from_days(0), (1970, 1, 1));
        assert_eq!(days_from_civil(2024, 2, 29), 19_782);
        assert_eq!(civil_from_days(19_782), (2024, 2, 29));

        // Semanal alineado al lunes y mensual al día 1 (2026-12-17 es jueves).
        let thursday = days_from_civil(2026, 12, 17) * 86_400;
        let monday = days_from_civil(2026, 12, 14) * 86_400;
        let weekly = resample(
            vec![
                Candle { time: thursday, open: 1.0, high: 2.0, low: 0.5, close: 1.5, volume: 1.0 },
                Candle { time: thursday + 86_400, open: 1.5, high: 3.0, low: 1.0, close: 2.0, volume: 2.0 },
            ],
            604_800,
        );
        assert_eq!(weekly.len(), 1);
        assert_eq!(weekly[0].time, monday);
        let monthly = resample(
            vec![
                Candle { time: thursday, open: 1.0, high: 2.0, low: 0.5, close: 1.5, volume: 1.0 },
                Candle { time: days_from_civil(2026, 12, 31) * 86_400, open: 1.5, high: 3.0, low: 1.0, close: 2.0, volume: 2.0 },
            ],
            2_592_000,
        );
        assert_eq!(monthly.len(), 1);
        assert_eq!(monthly[0].time, days_from_civil(2026, 12, 1) * 86_400);

        assert_eq!(binance_interval("60m"), Some("1h"));
        assert_eq!(binance_interval("4h"), Some("4h"));
        assert_eq!(binance_interval("1wk"), Some("1w"));
        assert_eq!(binance_interval("2m"), None);
        assert_eq!(bybit_interval("1mo"), Some("M"));
        assert_eq!(bybit_interval("4h"), Some("240"));
        assert_eq!(coinbase_granularity("30m"), Some(900));
        assert_eq!(coinbase_granularity("4h"), Some(3600));
        assert_eq!(interval_seconds("90m"), Some(5400));
        assert_eq!(interval_seconds("4h"), Some(14_400));
        assert_eq!(iso8601_utc(0), "1970-01-01T00:00:00Z");
        assert_eq!(iso8601_utc(1_700_000_000), "2023-11-14T22:13:20Z");
    }

    #[test]
    fn parses_binance_open_interest() {
        assert_eq!(open_interest_symbol("BTCUSDT").as_deref(), Some("BTCUSDT"));
        assert_eq!(open_interest_symbol("BTC-USD"), None);
        assert_eq!(open_interest_symbol("AAPL"), None);
        assert_eq!(open_interest_symbol("USDT"), None);
        assert_eq!(open_interest_period("60m"), Some("1h"));
        assert_eq!(open_interest_period("5m"), Some("5m"));
        assert_eq!(open_interest_period("90m"), None);
        assert_eq!(open_interest_period("1wk"), None);

        let url = binance_open_interest_url("BTCUSDT", "1h", 500, Some(1_700_000_000_000));
        assert!(url.contains("symbol=BTCUSDT&period=1h&limit=500&endTime=1700000000000"));
        assert!(!binance_open_interest_url("BTCUSDT", "1h", 500, None).contains("endTime"));

        let body = json!([
            {"symbol": "BTCUSDT", "sumOpenInterest": "10.5", "sumOpenInterestValue": "1050000.0", "timestamp": 1700003600000_i64},
            {"symbol": "BTCUSDT", "sumOpenInterest": "9.0", "sumOpenInterestValue": "900000.0", "timestamp": 1700000000000_i64},
            {"symbol": "BTCUSDT", "sumOpenInterest": "0", "sumOpenInterestValue": "0", "timestamp": 1700007200000_i64},
            {"symbol": "BTCUSDT", "sumOpenInterest": "2.0", "timestamp": 1700010800000_i64}
        ]);
        let points = parse_binance_open_interest(&body);
        assert_eq!(points.len(), 3);
        assert_eq!(points[0].time, 1_700_000_000);
        assert_eq!(points[0].value, 900_000.0);
        assert_eq!(points[1].value, 1_050_000.0);
        // Sin sumOpenInterestValue cae a sumOpenInterest.
        assert_eq!(points[2].value, 2.0);
        assert!(parse_binance_open_interest(&json!({"msg": "error"})).is_empty());
    }

    #[test]
    fn builds_vision_fallback_and_parses_order_books() {
        assert_eq!(
            binance_vision_fallback_url("https://api.binance.com/api/v3/depth?symbol=BTCUSDT&limit=10").as_deref(),
            Some("https://data-api.binance.vision/api/v3/depth?symbol=BTCUSDT&limit=10")
        );
        assert_eq!(binance_vision_fallback_url("https://fapi.binance.com/fapi/v1/depth"), None);

        assert!(order_book_url(Exchange::Yahoo, "AAPL", 10).is_err());
        assert_eq!(
            order_book_url(Exchange::Binance, "BTCUSDT", 14).unwrap(),
            "https://api.binance.com/api/v3/depth?symbol=BTCUSDT&limit=20"
        );
        assert!(order_book_url(Exchange::Coinbase, "BTC-USD", 10)
            .unwrap()
            .contains("/products/BTC-USD/book?level=2"));
        assert!(order_book_url(Exchange::BybitFutures, "BTCUSDT", 15)
            .unwrap()
            .contains("category=linear&symbol=BTCUSDT&limit=15"));

        let binance_body = json!({
            "bids": [["95000.1", "1.5"], ["95000.0", "2.0"], ["0", "1.0"]],
            "asks": [["95000.2", "0.8"], ["95000.3", "1.2"]]
        });
        let (bids, asks) = parse_order_book(Exchange::Binance, &binance_body, 10);
        assert_eq!(bids.len(), 2);
        assert_eq!(bids[0].price, 95000.1);
        assert_eq!(asks[0].size, 0.8);

        let bybit_body = json!({
            "result": {
                "b": [["3000.5", "4.0"]],
                "a": [["3000.6", "3.5"]]
            }
        });
        let (bb, ba) = parse_order_book(Exchange::Bybit, &bybit_body, 5);
        assert_eq!(bb.len(), 1);
        assert_eq!(ba[0].price, 3000.6);
    }
}
