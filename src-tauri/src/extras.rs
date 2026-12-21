// Comandos de investigación, integraciones y exportación (fase 1+):
// fundamentales, financieros, noticias, calendario, opciones, screener,
// mercados destacados, webhooks (Telegram/Discord) y guardado en Descargas.

use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde_json::{json, Value};

use crate::market::{clean_symbol, MarketService};
use crate::models::*;
use crate::upstream::{encode_component, Yahoo};

const YAHOO: &str = "https://query1.finance.yahoo.com";
const DAY_MS: i64 = 86_400_000;

// ---- utilidades --------------------------------------------------------------------------

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

/// Número de Yahoo: acepta number, string numérico o `{ raw: n }`.
fn num(v: &Value) -> Option<f64> {
    match v {
        Value::Number(n) => n.as_f64(),
        Value::String(s) => s.trim().replace(',', "").parse::<f64>().ok(),
        Value::Object(map) => map.get("raw").and_then(num),
        _ => None,
    }
}

fn at<'a>(v: &'a Value, path: &str) -> Option<&'a Value> {
    v.pointer(path).filter(|x| !x.is_null())
}

fn n_at(v: &Value, path: &str) -> Option<f64> {
    at(v, path).and_then(num).filter(|x| x.is_finite())
}

/// Texto: string no vacío, o `fmt` de un objeto de Yahoo.
fn s_at(v: &Value, path: &str) -> Option<String> {
    match at(v, path)? {
        Value::String(s) => {
            let t = s.trim();
            if t.is_empty() {
                None
            } else {
                Some(t.to_string())
            }
        }
        Value::Object(map) => {
            if let Some(f) = map.get("fmt").and_then(|f| f.as_str()) {
                let t = f.trim();
                if !t.is_empty() {
                    return Some(t.to_string());
                }
            }
            map.get("raw").and_then(|r| match r {
                Value::String(s) if !s.trim().is_empty() => Some(s.trim().to_string()),
                Value::Number(n) => Some(n.to_string()),
                _ => None,
            })
        }
        Value::Number(n) => Some(n.to_string()),
        _ => None,
    }
}

fn first<T>(values: Vec<Option<T>>) -> Option<T> {
    values.into_iter().flatten().next()
}

/// Epoch en segundos o ms → ms.
fn epoch_ms(v: Option<f64>) -> Option<i64> {
    v.filter(|x| x.is_finite() && *x > 0.0).map(|x| {
        if x.abs() < 1e11 {
            (x * 1000.0) as i64
        } else {
            x as i64
        }
    })
}

fn pct100(v: Option<f64>) -> Option<f64> {
    v.map(|x| x * 100.0)
}

fn civil_from_days(z: i64) -> (i64, u32, u32) {
    let z = z + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let m = if mp < 10 { mp + 3 } else { mp - 9 } as u32;
    (if m <= 2 { y + 1 } else { y }, m, d)
}

fn iso_date_from_ms(ms: i64) -> String {
    let (y, m, d) = civil_from_days(ms.div_euclid(DAY_MS));
    format!("{y:04}-{m:02}-{d:02}")
}

fn iso_date_at(v: &Value, path: &str) -> Option<String> {
    if let Some(fmt) = s_at(v, path) {
        if fmt.len() >= 10 && fmt.as_bytes().get(4) == Some(&b'-') {
            return Some(fmt.chars().take(10).collect());
        }
    }
    epoch_ms(n_at(v, path)).map(iso_date_from_ms)
}

fn date_from_quarter(q: &Value) -> String {
    if let Some(fmt) = s_at(q, "/fmt") {
        if fmt.len() >= 10 && fmt.as_bytes().get(4) == Some(&b'-') {
            return fmt.chars().take(10).collect();
        }
        return fmt;
    }
    epoch_ms(num(q)).map(iso_date_from_ms).unwrap_or_default()
}

fn fnv_hash(text: &str) -> u64 {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for b in text.bytes() {
        hash ^= b as u64;
        hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
    }
    hash
}

async fn get_json(yahoo: &Yahoo, url: &str) -> Result<Value, String> {
    let (status, body) = yahoo.get_with_crumb(url, "application/json").await?;
    if status != 200 {
        return Err(format!("Yahoo respondió HTTP {status}"));
    }
    serde_json::from_slice(&body).map_err(|e| format!("Respuesta inválida de Yahoo: {e}"))
}

// ---- fundamentales -------------------------------------------------------------------------

pub fn parse_fundamentals(body: &Value, symbol: &str, now: i64) -> Result<Fundamentals, String> {
    let root = body
        .pointer("/quoteSummary/result/0")
        .ok_or_else(|| format!("Yahoo no devolvió datos fundamentales para {symbol}"))?;
    let profile = root.get("assetProfile").unwrap_or(&Value::Null);
    let summary = root.get("summaryDetail").unwrap_or(&Value::Null);
    let stats = root.get("defaultKeyStatistics").unwrap_or(&Value::Null);
    let fin = root.get("financialData").unwrap_or(&Value::Null);
    let price = root.get("price").unwrap_or(&Value::Null);
    let fund = root.get("fundProfile").unwrap_or(&Value::Null);
    let cal = root.get("calendarEvents").unwrap_or(&Value::Null);
    let holdings = root.get("topHoldings").unwrap_or(&Value::Null);

    let out = Fundamentals {
        symbol: symbol.to_string(),
        as_of: now,
        name: first(vec![
            s_at(price, "/longName"),
            s_at(price, "/shortName"),
            s_at(profile, "/longName"),
        ]),
        sector: s_at(profile, "/sector"),
        industry: s_at(profile, "/industry"),
        website: s_at(profile, "/website"),
        country: s_at(profile, "/country"),
        employees: n_at(profile, "/fullTimeEmployees").map(|v| v as i64),
        summary: s_at(profile, "/longBusinessSummary"),
        quote_type: s_at(price, "/quoteType"),
        currency: first(vec![s_at(price, "/currency"), s_at(summary, "/currency")]),
        exchange: first(vec![
            s_at(price, "/exchangeName"),
            s_at(price, "/fullExchangeName"),
        ]),
        market_cap: first(vec![
            n_at(price, "/marketCap"),
            n_at(summary, "/marketCap"),
        ]),
        enterprise_value: n_at(stats, "/enterpriseValue"),
        trailing_pe: n_at(summary, "/trailingPE"),
        forward_pe: first(vec![
            n_at(summary, "/forwardPE"),
            n_at(stats, "/forwardPE"),
        ]),
        peg_ratio: first(vec![
            n_at(stats, "/pegRatio"),
            n_at(stats, "/trailingPegRatio"),
        ]),
        price_to_book: n_at(stats, "/priceToBook"),
        price_to_sales: first(vec![
            n_at(summary, "/priceToSalesTrailing12Months"),
            n_at(stats, "/priceToSalesTrailing12Months"),
        ]),
        eps_trailing: n_at(stats, "/trailingEps"),
        eps_forward: n_at(stats, "/forwardEps"),
        dividend_rate: n_at(summary, "/dividendRate"),
        dividend_yield: pct100(n_at(summary, "/dividendYield")),
        payout_ratio: n_at(summary, "/payoutRatio"),
        ex_dividend_date: epoch_ms(first(vec![
            n_at(summary, "/exDividendDate"),
            n_at(cal, "/exDividendDate"),
        ])),
        five_year_avg_dividend_yield: n_at(summary, "/fiveYearAvgDividendYield"),
        beta: first(vec![n_at(summary, "/beta"), n_at(stats, "/beta")]),
        fifty_two_week_high: n_at(summary, "/fiftyTwoWeekHigh"),
        fifty_two_week_low: n_at(summary, "/fiftyTwoWeekLow"),
        fifty_day_average: n_at(summary, "/fiftyDayAverage"),
        two_hundred_day_average: n_at(summary, "/twoHundredDayAverage"),
        shares_outstanding: n_at(stats, "/sharesOutstanding"),
        float_shares: n_at(stats, "/floatShares"),
        held_percent_insiders: pct100(n_at(stats, "/heldPercentInsiders")),
        held_percent_institutions: pct100(n_at(stats, "/heldPercentInstitutions")),
        short_percent_of_float: pct100(n_at(stats, "/shortPercentOfFloat")),
        short_ratio: n_at(stats, "/shortRatio"),
        avg_volume: n_at(summary, "/averageVolume"),
        volume: n_at(summary, "/volume"),
        revenue: first(vec![
            n_at(fin, "/totalRevenue"),
            n_at(summary, "/totalRevenue"),
        ]),
        revenue_growth: pct100(n_at(fin, "/revenueGrowth")),
        gross_margins: n_at(fin, "/grossMargins"),
        operating_margins: n_at(fin, "/operatingMargins"),
        profit_margins: n_at(fin, "/profitMargins"),
        ebitda: n_at(fin, "/ebitda"),
        return_on_equity: n_at(fin, "/returnOnEquity"),
        return_on_assets: n_at(fin, "/returnOnAssets"),
        total_cash: n_at(fin, "/totalCash"),
        total_debt: n_at(fin, "/totalDebt"),
        debt_to_equity: n_at(fin, "/debtToEquity"),
        current_ratio: n_at(fin, "/currentRatio"),
        quick_ratio: n_at(fin, "/quickRatio"),
        free_cashflow: n_at(fin, "/freeCashflow"),
        operating_cashflow: n_at(fin, "/operatingCashflow"),
        book_value: first(vec![n_at(stats, "/bookValue"), n_at(price, "/bookValue")]),
        recommendation_key: s_at(fin, "/recommendationKey"),
        recommendation_mean: n_at(fin, "/recommendationMean"),
        number_of_analyst_opinions: n_at(fin, "/numberOfAnalystOpinions").map(|v| v as i64),
        target_mean: n_at(fin, "/targetMeanPrice"),
        target_high: n_at(fin, "/targetHighPrice"),
        target_low: n_at(fin, "/targetLowPrice"),
        target_median: n_at(fin, "/targetMedianPrice"),
        earnings_date: epoch_ms(n_at(cal, "/earnings/earningsDate/0")),
        revenue_estimate: n_at(cal, "/earnings/revenueAverage"),
        earnings_estimate: n_at(cal, "/earnings/earningsAverage"),
        net_assets: first(vec![
            n_at(summary, "/totalAssets"),
            n_at(holdings, "/totalNetAssets"),
        ]),
        expense_ratio: pct100(first(vec![
            n_at(fund, "/feesExpensesInvestment/annualReportExpenseRatio"),
            n_at(stats, "/annualReportExpenseRatio"),
        ])),
        category: first(vec![
            s_at(fund, "/categoryName"),
            s_at(stats, "/category"),
        ]),
        nav_price: n_at(summary, "/navPrice"),
        total_holdings: holdings
            .get("holdings")
            .and_then(|v| v.as_array())
            .map(|a| a.len() as i64)
            .or_else(|| n_at(stats, "/totalHoldings").map(|v| v as i64)),
    };
    if out.name.is_none() && out.market_cap.is_none() && out.trailing_pe.is_none() && out.summary.is_none() {
        return Err(format!("Sin datos fundamentales para {symbol}"));
    }
    Ok(out)
}

#[tauri::command]
pub async fn fetch_fundamentals(symbol: String) -> Result<Fundamentals, String> {
    let sym = clean_symbol(&symbol)?;
    let yahoo = Yahoo::new();
    let url = format!(
        "{YAHOO}/v10/finance/quoteSummary/{}?modules=assetProfile,summaryDetail,defaultKeyStatistics,financialData,price,fundProfile,topHoldings,calendarEvents",
        encode_component(&sym)
    );
    let body = get_json(&yahoo, &url).await?;
    parse_fundamentals(&body, &sym, now_ms())
}

// ---- financieros ---------------------------------------------------------------------------

fn cash_map(v: Option<&Value>) -> HashMap<String, (Option<f64>, Option<f64>)> {
    let mut map = HashMap::new();
    if let Some(arr) = v.and_then(|x| x.as_array()) {
        for item in arr {
            let Some(date) = iso_date_at(item, "/endDate") else {
                continue;
            };
            let free = n_at(item, "/freeCashFlow");
            let operating = first(vec![
                n_at(item, "/operatingCashFlow"),
                n_at(item, "/totalCashFromOperatingActivities"),
            ]);
            map.insert(date, (free, operating));
        }
    }
    map
}

fn parse_periods(
    v: Option<&Value>,
    cash: &HashMap<String, (Option<f64>, Option<f64>)>,
) -> Vec<FinancialPeriod> {
    let mut out = Vec::new();
    if let Some(arr) = v.and_then(|x| x.as_array()) {
        for item in arr {
            let Some(date) = iso_date_at(item, "/endDate") else {
                continue;
            };
            let (free, operating) = cash.get(&date).cloned().unwrap_or((None, None));
            out.push(FinancialPeriod {
                revenue: n_at(item, "/totalRevenue"),
                net_income: n_at(item, "/netIncome"),
                eps: first(vec![
                    n_at(item, "/dilutedEPS"),
                    n_at(item, "/basicEPS"),
                ]),
                gross_profit: n_at(item, "/grossProfit"),
                operating_income: n_at(item, "/operatingIncome"),
                ebitda: n_at(item, "/ebitda"),
                free_cash_flow: free,
                operating_cash_flow: operating,
                date,
            });
        }
    }
    out
}

pub fn parse_financials(body: &Value, symbol: &str) -> Result<Financials, String> {
    let root = body
        .pointer("/quoteSummary/result/0")
        .ok_or_else(|| format!("Yahoo no devolvió estados financieros para {symbol}"))?;
    let cf_annual = cash_map(root.pointer("/cashflowStatementHistory/cashflowStatements"));
    let cf_quarter = cash_map(
        root.pointer("/cashflowStatementHistoryQuarterly/cashflowStatements"),
    );
    let mut annual = parse_periods(
        root.pointer("/incomeStatementHistory/incomeStatementHistory"),
        &cf_annual,
    );
    let mut quarterly = parse_periods(
        root.pointer("/incomeStatementHistoryQuarterly/incomeStatementHistory"),
        &cf_quarter,
    );
    annual.sort_by(|a, b| a.date.cmp(&b.date));
    quarterly.sort_by(|a, b| a.date.cmp(&b.date));

    let mut eps_history: Vec<EpsPoint> = Vec::new();
    let mut earnings_surprises: Vec<EarningsSurprise> = Vec::new();
    if let Some(arr) = root
        .pointer("/earningsHistory/history")
        .and_then(|v| v.as_array())
    {
        for item in arr {
            let quarter = item.get("quarter").unwrap_or(&Value::Null);
            let date = date_from_quarter(quarter);
            if date.is_empty() {
                continue;
            }
            let actual = item.get("epsActual").and_then(num).filter(|x| x.is_finite());
            let estimate = item.get("epsEstimate").and_then(num).filter(|x| x.is_finite());
            let surprise = item
                .get("surprisePercent")
                .and_then(num)
                .filter(|x| x.is_finite())
                .map(|v| if v.abs() < 1.0 { v * 100.0 } else { v });
            if let Some(a) = actual {
                eps_history.push(EpsPoint {
                    date: date.clone(),
                    eps: a,
                });
            }
            if actual.is_some() || estimate.is_some() {
                earnings_surprises.push(EarningsSurprise {
                    date,
                    actual,
                    estimate,
                    surprise_pct: surprise,
                });
            }
        }
    }
    if eps_history.is_empty() {
        if let Some(arr) = root
            .pointer("/earnings/earningsChart/quarterly")
            .and_then(|v| v.as_array())
        {
            for item in arr {
                let label = s_at(item, "/date").unwrap_or_default();
                if let Some(a) = item.get("actual").and_then(num).filter(|x| x.is_finite()) {
                    if !label.is_empty() {
                        eps_history.push(EpsPoint {
                            date: label,
                            eps: a,
                        });
                    }
                }
            }
        }
    }
    eps_history.sort_by(|a, b| a.date.cmp(&b.date));
    earnings_surprises.sort_by(|a, b| a.date.cmp(&b.date));

    let mut recommendations = Vec::new();
    if let Some(trend) = root
        .pointer("/recommendationTrend/trend")
        .and_then(|v| v.as_array())
    {
        let count = |item: &Value, key: &str| item.get(key).and_then(num).unwrap_or(0.0) as i64;
        for item in trend {
            let raw_period = s_at(item, "/period").unwrap_or_default();
            let period = match raw_period.as_str() {
                "0m" => "Actual".to_string(),
                "-1m" => "Hace 1 mes".to_string(),
                "-2m" => "Hace 2 meses".to_string(),
                "-3m" => "Hace 3 meses".to_string(),
                other if other.is_empty() => "Actual".to_string(),
                other => other.to_string(),
            };
            recommendations.push(RecommendationTrend {
                period,
                strong_buy: count(item, "strongBuy"),
                buy: count(item, "buy"),
                hold: count(item, "hold"),
                sell: count(item, "sell"),
                strong_sell: count(item, "strongSell"),
            });
        }
    }

    let fin = root.get("financialData").unwrap_or(&Value::Null);
    let targets = PriceTargets {
        current: n_at(fin, "/currentPrice"),
        low: n_at(fin, "/targetLowPrice"),
        median: first(vec![
            n_at(fin, "/targetMedianPrice"),
            n_at(fin, "/targetMeanPrice"),
        ]),
        high: n_at(fin, "/targetHighPrice"),
    };
    let targets = if targets.current.is_none()
        && targets.low.is_none()
        && targets.median.is_none()
        && targets.high.is_none()
    {
        None
    } else {
        Some(targets)
    };

    if annual.is_empty() && quarterly.is_empty() && recommendations.is_empty() && targets.is_none() {
        return Err(format!("Sin estados financieros para {symbol}"));
    }

    Ok(Financials {
        symbol: symbol.to_string(),
        annual,
        quarterly,
        eps_history,
        earnings_surprises,
        recommendations,
        targets,
    })
}

#[tauri::command]
pub async fn fetch_financials(symbol: String) -> Result<Financials, String> {
    let sym = clean_symbol(&symbol)?;
    let yahoo = Yahoo::new();
    let url = format!(
        "{YAHOO}/v10/finance/quoteSummary/{}?modules=incomeStatementHistory,incomeStatementHistoryQuarterly,cashflowStatementHistory,cashflowStatementHistoryQuarterly,earnings,earningsHistory,recommendationTrend,financialData,defaultKeyStatistics,price",
        encode_component(&sym)
    );
    let body = get_json(&yahoo, &url).await?;
    parse_financials(&body, &sym)
}

// ---- noticias ------------------------------------------------------------------------------

pub fn parse_news_body(body: &Value, symbol: &str) -> Vec<NewsItem> {
    let mut out = Vec::new();
    if let Some(arr) = body.get("news").and_then(|v| v.as_array()) {
        for item in arr {
            let title = s_at(item, "/title").unwrap_or_default();
            let link = first(vec![
                s_at(item, "/link"),
                s_at(item, "/clickThroughUrl/url"),
            ])
            .unwrap_or_default();
            if title.is_empty() || link.is_empty() {
                continue;
            }
            let id = s_at(item, "/uuid")
                .or_else(|| s_at(item, "/id"))
                .unwrap_or_else(|| format!("news_{:x}", fnv_hash(&link)));
            let published_at = n_at(item, "/providerPublishTime")
                .and_then(|v| epoch_ms(Some(v)))
                .unwrap_or(0);
            out.push(NewsItem {
                id,
                title,
                publisher: s_at(item, "/publisher"),
                link,
                published_at,
                symbols: vec![symbol.to_string()],
                thumbnail: s_at(item, "/thumbnail/resolutions/0/url"),
            });
        }
    }
    out
}

#[tauri::command]
pub async fn fetch_news(symbols: Vec<String>) -> Result<Vec<NewsItem>, String> {
    let mut clean: Vec<String> = Vec::new();
    for raw in symbols {
        if clean.len() >= 15 {
            break;
        }
        if let Ok(sym) = clean_symbol(&raw) {
            if !clean.contains(&sym) {
                clean.push(sym);
            }
        }
    }
    if clean.is_empty() {
        return Ok(Vec::new());
    }
    let yahoo = Yahoo::new();
    let mut items: Vec<NewsItem> = Vec::new();
    let mut seen: HashSet<String> = HashSet::new();
    let mut last_error: Option<String> = None;
    for sym in &clean {
        let url = format!(
            "{YAHOO}/v1/finance/search?q={}&newsCount=10&quotesCount=0&enableFuzzyQuery=false",
            encode_component(sym)
        );
        match get_json(&yahoo, &url).await {
            Ok(body) => {
                for item in parse_news_body(&body, sym) {
                    let key = if item.link.is_empty() { item.id.clone() } else { item.link.clone() };
                    if seen.insert(key) {
                        items.push(item);
                    }
                }
            }
            Err(error) => {
                if last_error.is_none() {
                    last_error = Some(error);
                }
            }
        }
    }
    if items.is_empty() {
        if let Some(error) = last_error {
            return Err(format!("No se pudieron cargar las noticias: {error}"));
        }
        return Ok(Vec::new());
    }
    items.sort_by(|a, b| b.published_at.cmp(&a.published_at));
    items.truncate(80);
    Ok(items)
}

// ---- noticias de mercado (RSS de CoinDesk, Investing.com y FXStreet) -------------------------

const MARKET_NEWS_TTL: Duration = Duration::from_secs(60);
const MARKET_NEWS_MAX_PER_SOURCE: usize = 24;

struct MarketNewsSource {
    id: &'static str,
    urls: &'static [&'static str],
}

const MARKET_NEWS_SOURCES: &[MarketNewsSource] = &[
    MarketNewsSource {
        id: "coindesk",
        urls: &["https://feeds.feedburner.com/CoinDesk"],
    },
    MarketNewsSource {
        id: "investing",
        urls: &[
            "https://es.investing.com/rss/news_25.rss",
            "https://es.investing.com/rss/market_overview.rss",
        ],
    },
    MarketNewsSource {
        id: "fxstreet",
        urls: &["https://www.fxstreet.es/rss/news"],
    },
];

static MARKET_NEWS_CACHE: OnceLock<Mutex<Option<(Instant, Vec<MarketNewsItem>)>>> = OnceLock::new();

fn month_number(name: &str) -> Option<u32> {
    let key: String = name.chars().take(3).collect::<String>().to_ascii_lowercase();
    match key.as_str() {
        "jan" => Some(1),
        "feb" => Some(2),
        "mar" => Some(3),
        "apr" => Some(4),
        "may" => Some(5),
        "jun" => Some(6),
        "jul" => Some(7),
        "aug" => Some(8),
        "sep" => Some(9),
        "oct" => Some(10),
        "nov" => Some(11),
        "dec" => Some(12),
        _ => None,
    }
}

fn days_from_civil(year: i64, month: u32, day: u32) -> i64 {
    let y = if month <= 2 { year - 1 } else { year };
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = y - era * 400;
    let mp = ((month + 9) % 12) as i64;
    let doy = (153 * mp + 2) / 5 + day as i64 - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe - 719_468
}

fn ymdhms_to_ms(y: i64, mo: u32, d: u32, h: u32, mi: u32, s: u32, offset_secs: i64) -> i64 {
    (days_from_civil(y, mo, d) * 86_400 + h as i64 * 3600 + mi as i64 * 60 + s as i64 - offset_secs)
        * 1000
}

fn parse_clock(text: &str) -> Option<(u32, u32, u32)> {
    let mut parts = text.split(':');
    let h = parts.next()?.parse().ok()?;
    let mi = parts.next()?.parse().ok()?;
    let s = parts.next().and_then(|v| v.parse().ok()).unwrap_or(0);
    Some((h, mi, s))
}

fn parse_tz_offset(text: &str) -> i64 {
    let t = text.trim().to_ascii_uppercase().replace(':', "");
    if t.len() == 5 && (t.starts_with('+') || t.starts_with('-')) {
        let sign = if t.starts_with('-') { -1 } else { 1 };
        if let (Ok(h), Ok(m)) = (t[1..3].parse::<i64>(), t[3..5].parse::<i64>()) {
            return sign * (h * 3600 + m * 60);
        }
    }
    match t.as_str() {
        "EST" => -5 * 3600,
        "EDT" => -4 * 3600,
        "CST" => -6 * 3600,
        "CDT" => -5 * 3600,
        "MST" => -7 * 3600,
        "MDT" => -6 * 3600,
        "PST" => -8 * 3600,
        "PDT" => -7 * 3600,
        _ => 0,
    }
}

/// Fecha de un feed RSS: RFC 2822 ("Mon, 21 Dec 2026 15:00:48 GMT"), ISO
/// ("2026-12-21 15:48:27") o "Dec 21, 2026 11:16 GMT". Devuelve ms o 0 si no se entiende.
pub fn parse_feed_date(raw: &str) -> i64 {
    let text = raw.trim();
    if text.is_empty() {
        return 0;
    }
    let bytes = text.as_bytes();
    if text.len() >= 19
        && bytes[4] == b'-'
        && bytes[7] == b'-'
        && (bytes[10] == b' ' || bytes[10] == b'T')
    {
        if let (Ok(y), Ok(mo), Ok(d), Some((h, mi, s))) = (
            text[0..4].parse::<i64>(),
            text[5..7].parse::<u32>(),
            text[8..10].parse::<u32>(),
            parse_clock(&text[11..19]),
        ) {
            let offset = if text.len() > 19 {
                parse_tz_offset(&text[19..])
            } else {
                0
            };
            return ymdhms_to_ms(y, mo, d, h, mi, s, offset);
        }
    }
    let cleaned = text.replace(',', " ");
    let parts: Vec<&str> = cleaned.split_whitespace().collect();
    let Some(index) = parts.iter().position(|part| month_number(part).is_some()) else {
        return 0;
    };
    let Some(month) = month_number(parts[index]) else {
        return 0;
    };
    let (day, year_index) = if index > 0 && parts[index - 1].parse::<u32>().is_ok() {
        (parts[index - 1].parse::<u32>().unwrap_or(1), index + 1)
    } else {
        (
            parts.get(index + 1).and_then(|v| v.parse::<u32>().ok()).unwrap_or(1),
            index + 2,
        )
    };
    let Some(year) = parts.get(year_index).and_then(|v| v.parse::<i64>().ok()) else {
        return 0;
    };
    let Some((h, mi, s)) = parts.get(year_index + 1).and_then(|v| parse_clock(v)) else {
        return 0;
    };
    let offset = parts
        .get(year_index + 2)
        .map(|v| parse_tz_offset(v))
        .unwrap_or(0);
    ymdhms_to_ms(year, month, day, h, mi, s, offset)
}

fn xml_unescape(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut rest = input;
    while let Some(pos) = rest.find('&') {
        out.push_str(&rest[..pos]);
        let after = &rest[pos..];
        if let Some(end) = after.find(';').filter(|end| *end <= 10) {
            let entity = &after[1..end];
            let decoded = match entity {
                "amp" => Some('&'),
                "lt" => Some('<'),
                "gt" => Some('>'),
                "quot" => Some('"'),
                "apos" => Some('\''),
                "nbsp" => Some(' '),
                _ => {
                    let code = entity
                        .strip_prefix("#x")
                        .or_else(|| entity.strip_prefix("#X"))
                        .and_then(|hex| u32::from_str_radix(hex, 16).ok())
                        .or_else(|| entity.strip_prefix('#').and_then(|dec| dec.parse::<u32>().ok()));
                    code.and_then(char::from_u32)
                }
            };
            if let Some(ch) = decoded {
                out.push(ch);
                rest = &after[end + 1..];
                continue;
            }
        }
        out.push('&');
        rest = &after[1..];
    }
    out.push_str(rest);
    out
}

fn strip_html(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut in_tag = false;
    for ch in input.chars() {
        match ch {
            '<' => in_tag = true,
            '>' => {
                in_tag = false;
                out.push(' ');
            }
            _ if !in_tag => out.push(ch),
            _ => {}
        }
    }
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn truncate_chars(text: &str, max: usize) -> String {
    let mut out = String::with_capacity(max + 4);
    for (count, ch) in text.chars().enumerate() {
        if count >= max {
            out.push('…');
            return out;
        }
        out.push(ch);
    }
    out
}

fn rss_tag(item: &str, name: &str) -> Option<String> {
    let open = format!("<{name}");
    let start = item.find(&open)?;
    let after_open = &item[start + open.len()..];
    let gt = after_open.find('>')?;
    let end_tag = format!("</{name}>");
    let body = &after_open[gt + 1..];
    let end = body.find(&end_tag)?;
    let raw = body[..end].trim();
    let inner = raw
        .strip_prefix("<![CDATA[")
        .and_then(|text| text.strip_suffix("]]>"))
        .unwrap_or(raw)
        .trim();
    if inner.is_empty() {
        None
    } else {
        Some(xml_unescape(inner))
    }
}

fn rss_attr(item: &str, tag: &str, attr: &str) -> Option<String> {
    let open = format!("<{tag}");
    let start = item.find(&open)?;
    let after = &item[start..];
    let close = after.find('>').map(|i| &after[..i]).unwrap_or(after);
    let pattern = format!("{attr}=\"");
    let idx = close.find(&pattern)?;
    let rest = &close[idx + pattern.len()..];
    let end = rest.find('"')?;
    let value = xml_unescape(rest[..end].trim());
    if value.is_empty() {
        None
    } else {
        Some(value)
    }
}

pub fn parse_rss_items(xml: &str, source: &str) -> Vec<MarketNewsItem> {
    let mut out = Vec::new();
    let mut rest = xml;
    while let Some(start) = rest.find("<item") {
        let after = &rest[start + 5..];
        let Some(first) = after.chars().next() else {
            break;
        };
        if first != '>' && !first.is_whitespace() {
            rest = after;
            continue;
        }
        let Some(end_rel) = after.find("</item>") else {
            break;
        };
        let item = &after[..end_rel];
        rest = &after[end_rel + 7..];
        let Some(title) = rss_tag(item, "title") else {
            continue;
        };
        let Some(link) = rss_tag(item, "link") else {
            continue;
        };
        if !link.starts_with("http://") && !link.starts_with("https://") {
            continue;
        }
        let published_at = rss_tag(item, "pubDate")
            .map(|value| parse_feed_date(&value))
            .unwrap_or(0);
        let summary = rss_tag(item, "description")
            .map(|value| strip_html(&value))
            .filter(|value| !value.is_empty())
            .map(|value| truncate_chars(&value, 240));
        let image = rss_attr(item, "media:content", "url")
            .or_else(|| rss_attr(item, "enclosure", "url"))
            .filter(|url| url.starts_with("https://") || url.starts_with("http://"));
        out.push(MarketNewsItem {
            id: format!("mnews_{}_{:x}", source, fnv_hash(&link)),
            source: source.to_string(),
            title: truncate_chars(&strip_html(&title), 180),
            link,
            published_at,
            summary,
            image,
        });
    }
    out
}

/// Noticias de mercado de CoinDesk, Investing.com y FXStreet, ordenadas de más reciente a más
/// antigua. Sin `force`, reutiliza la última descarga durante 60 s.
#[tauri::command]
pub async fn fetch_market_news(force: Option<bool>) -> Result<Vec<MarketNewsItem>, String> {
    let force = force.unwrap_or(false);
    let cache = MARKET_NEWS_CACHE.get_or_init(|| Mutex::new(None));
    if !force {
        if let Ok(guard) = cache.lock() {
            if let Some((at, items)) = guard.as_ref() {
                if at.elapsed() < MARKET_NEWS_TTL && !items.is_empty() {
                    return Ok(items.clone());
                }
            }
        }
    }
    let client = reqwest::Client::builder()
        .user_agent(crate::upstream::UA)
        .connect_timeout(Duration::from_secs(6))
        .timeout(Duration::from_secs(12))
        .build()
        .map_err(|e| format!("No se pudo preparar la descarga de noticias: {e}"))?;
    let mut items: Vec<MarketNewsItem> = Vec::new();
    let mut seen: HashSet<String> = HashSet::new();
    let mut last_error: Option<String> = None;
    for source in MARKET_NEWS_SOURCES {
        let mut count = 0usize;
        for url in source.urls {
            let response = client
                .get(*url)
                .header(
                    reqwest::header::ACCEPT,
                    "application/rss+xml, application/xml, text/xml, */*",
                )
                .send()
                .await;
            match response {
                Ok(resp) => {
                    let status = resp.status();
                    if !status.is_success() {
                        if last_error.is_none() {
                            last_error = Some(format!("{} respondió HTTP {}", source.id, status.as_u16()));
                        }
                        continue;
                    }
                    match resp.text().await {
                        Ok(body) => {
                            for item in parse_rss_items(&body, source.id) {
                                if count >= MARKET_NEWS_MAX_PER_SOURCE {
                                    break;
                                }
                                if seen.insert(item.link.clone()) {
                                    items.push(item);
                                    count += 1;
                                }
                            }
                        }
                        Err(error) => {
                            if last_error.is_none() {
                                last_error = Some(error.to_string());
                            }
                        }
                    }
                }
                Err(error) => {
                    if last_error.is_none() {
                        last_error = Some(error.to_string());
                    }
                }
            }
        }
    }
    if items.is_empty() {
        if let Some(error) = last_error {
            return Err(format!("No se pudieron cargar las noticias: {error}"));
        }
        return Ok(Vec::new());
    }
    items.sort_by(|a, b| b.published_at.cmp(&a.published_at));
    items.truncate(90);
    if let Ok(mut guard) = cache.lock() {
        *guard = Some((Instant::now(), items.clone()));
    }
    Ok(items)
}

// ---- calendario ----------------------------------------------------------------------------

pub fn parse_calendar_summary(body: &Value, symbol: &str, now: i64) -> Vec<CalendarEvent> {
    let Some(root) = body.pointer("/quoteSummary/result/0") else {
        return Vec::new();
    };
    let name = first(vec![
        s_at(root, "/price/longName"),
        s_at(root, "/price/shortName"),
    ])
    .unwrap_or_else(|| symbol.to_string());
    let min_ms = now - DAY_MS;
    let max_earnings = now + 45 * DAY_MS;
    let max_dividend = now + 60 * DAY_MS;
    let mut out = Vec::new();

    if let Some(cal) = root.pointer("/calendarEvents") {
        let estimate = n_at(cal, "/earnings/earningsAverage");
        if let Some(dates) = cal
            .pointer("/earnings/earningsDate")
            .and_then(|v| v.as_array())
        {
            for value in dates {
                if let Some(ms) = epoch_ms(num(value)) {
                    if ms >= min_ms && ms <= max_earnings {
                        out.push(CalendarEvent {
                            id: format!("cal_earnings_{symbol}_{ms}"),
                            symbol: symbol.to_string(),
                            name: name.clone(),
                            kind: "earnings".to_string(),
                            date: ms,
                            time: None,
                            amount: None,
                            estimate,
                            detail: Some("Resultados trimestrales".to_string()),
                        });
                    }
                }
            }
        }
    }

    let amount = first(vec![
        n_at(root, "/summaryDetail/dividendRate"),
        n_at(root, "/summaryDetail/trailingAnnualDividendRate"),
    ]);
    let ex_secs = first(vec![
        n_at(root, "/calendarEvents/exDividendDate"),
        n_at(root, "/summaryDetail/exDividendDate"),
    ]);
    if let Some(ms) = epoch_ms(ex_secs) {
        if ms >= min_ms && ms <= max_dividend {
            out.push(CalendarEvent {
                id: format!("cal_ex_dividend_{symbol}_{ms}"),
                symbol: symbol.to_string(),
                name: name.clone(),
                kind: "ex_dividend".to_string(),
                date: ms,
                time: None,
                amount,
                estimate: None,
                detail: Some("Fecha ex-dividendo".to_string()),
            });
        }
    }
    let pay_secs = first(vec![
        n_at(root, "/calendarEvents/dividendDate"),
        n_at(root, "/summaryDetail/dividendDate"),
    ]);
    if let Some(ms) = epoch_ms(pay_secs) {
        if ms >= min_ms && ms <= max_dividend {
            out.push(CalendarEvent {
                id: format!("cal_dividend_{symbol}_{ms}"),
                symbol: symbol.to_string(),
                name: name.clone(),
                kind: "dividend".to_string(),
                date: ms,
                time: None,
                amount,
                estimate: None,
                detail: Some("Pago de dividendo".to_string()),
            });
        }
    }
    out
}

#[tauri::command]
pub async fn fetch_calendar(symbols: Vec<String>) -> Result<Vec<CalendarEvent>, String> {
    let mut clean: Vec<String> = Vec::new();
    for raw in symbols {
        if clean.len() >= 40 {
            break;
        }
        if let Ok(sym) = clean_symbol(&raw) {
            if !clean.contains(&sym) {
                clean.push(sym);
            }
        }
    }
    if clean.is_empty() {
        return Ok(Vec::new());
    }
    let yahoo = Yahoo::new();
    let now = now_ms();
    let mut events: Vec<CalendarEvent> = Vec::new();
    let mut last_error: Option<String> = None;
    for sym in &clean {
        let url = format!(
            "{YAHOO}/v10/finance/quoteSummary/{}?modules=calendarEvents,summaryDetail,price",
            encode_component(sym)
        );
        match get_json(&yahoo, &url).await {
            Ok(body) => events.extend(parse_calendar_summary(&body, sym, now)),
            Err(error) => {
                if last_error.is_none() {
                    last_error = Some(error);
                }
            }
        }
    }
    if events.is_empty() {
        if let Some(error) = last_error {
            return Err(format!("No se pudo cargar el calendario: {error}"));
        }
        return Ok(Vec::new());
    }
    events.sort_by(|a, b| a.date.cmp(&b.date));
    Ok(events)
}

// ---- opciones ------------------------------------------------------------------------------

fn option_list(v: Option<&Value>) -> Vec<OptionQuote> {
    let mut out: Vec<OptionQuote> = v
        .and_then(|x| x.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|item| {
                    let strike = item.get("strike").and_then(num)?;
                    Some(OptionQuote {
                        contract_symbol: s_at(item, "/contractSymbol"),
                        strike,
                        last_price: n_at(item, "/lastPrice"),
                        bid: n_at(item, "/bid"),
                        ask: n_at(item, "/ask"),
                        change: n_at(item, "/change"),
                        percent_change: n_at(item, "/percentChange"),
                        volume: n_at(item, "/volume"),
                        open_interest: n_at(item, "/openInterest"),
                        implied_volatility: n_at(item, "/impliedVolatility"),
                        in_the_money: item
                            .get("inTheMoney")
                            .and_then(|b| b.as_bool())
                            .unwrap_or(false),
                    })
                })
                .collect()
        })
        .unwrap_or_default();
    out.sort_by(|a, b| {
        a.strike
            .partial_cmp(&b.strike)
            .unwrap_or(std::cmp::Ordering::Equal)
    });
    out
}

struct ChainParts {
    underlying: Option<f64>,
    expirations: Vec<i64>,
    expiration: i64,
    calls: Vec<OptionQuote>,
    puts: Vec<OptionQuote>,
}

fn parse_option_chain(body: &Value) -> Result<ChainParts, String> {
    let res = body
        .pointer("/optionChain/result/0")
        .ok_or_else(|| "Yahoo no devolvió la cadena de opciones".to_string())?;
    let underlying = n_at(res, "/quote/regularMarketPrice");
    let expirations: Vec<i64> = res
        .get("expirationDates")
        .and_then(|v| v.as_array())
        .map(|arr| arr.iter().filter_map(|x| epoch_ms(num(x))).collect())
        .unwrap_or_default();
    let expiration = epoch_ms(res.get("expiration").and_then(num))
        .unwrap_or_else(|| expirations.first().copied().unwrap_or(0));
    let chain = res.pointer("/options/0");
    let calls = option_list(chain.and_then(|c| c.get("calls")));
    let puts = option_list(chain.and_then(|c| c.get("puts")));
    Ok(ChainParts {
        underlying,
        expirations,
        expiration,
        calls,
        puts,
    })
}

#[tauri::command]
pub async fn fetch_options(symbol: String, expiration: Option<i64>) -> Result<OptionsSnapshot, String> {
    let sym = clean_symbol(&symbol)?;
    let yahoo = Yahoo::new();
    let base = format!("{YAHOO}/v7/finance/options/{}", encode_component(&sym));
    let first = get_json(&yahoo, &base).await?;
    let parsed = parse_option_chain(&first)?;
    if parsed.expirations.is_empty() && parsed.calls.is_empty() && parsed.puts.is_empty() {
        return Err(format!("{sym} no tiene cadena de opciones disponible"));
    }
    let target = match expiration {
        Some(req) if parsed.expirations.contains(&req) => req,
        _ if parsed.expiration != 0 => parsed.expiration,
        _ => parsed
            .expirations
            .first()
            .copied()
            .ok_or_else(|| format!("{sym} no tiene vencimientos disponibles"))?,
    };
    if target == parsed.expiration && (!parsed.calls.is_empty() || !parsed.puts.is_empty()) {
        return Ok(OptionsSnapshot {
            symbol: sym,
            underlying_price: parsed.underlying,
            expirations: parsed.expirations,
            expiration: target,
            calls: parsed.calls,
            puts: parsed.puts,
            fetched_at: now_ms(),
        });
    }
    let url = format!("{base}?date={}", target / 1000);
    let body = get_json(&yahoo, &url).await?;
    let second = parse_option_chain(&body)?;
    Ok(OptionsSnapshot {
        symbol: sym,
        underlying_price: second.underlying.or(parsed.underlying),
        expirations: if second.expirations.is_empty() {
            parsed.expirations
        } else {
            second.expirations
        },
        expiration: if second.expiration != 0 { second.expiration } else { target },
        calls: second.calls,
        puts: second.puts,
        fetched_at: now_ms(),
    })
}

// ---- screener ------------------------------------------------------------------------------

#[derive(Debug, Clone, Default)]
struct TechMetrics {
    perf1w: Option<f64>,
    perf1m: Option<f64>,
    perf_ytd: Option<f64>,
    perf1y: Option<f64>,
    rsi14: Option<f64>,
    sma50: Option<f64>,
    sma200: Option<f64>,
    dist50: Option<f64>,
    dist200: Option<f64>,
    off52_high: Option<f64>,
    avg_volume: Option<f64>,
    rel_volume: Option<f64>,
    spark: Option<Vec<f64>>,
}

fn pct_change(last: f64, base: f64) -> Option<f64> {
    if base > 0.0 && last > 0.0 && last.is_finite() && base.is_finite() {
        Some((last / base - 1.0) * 100.0)
    } else {
        None
    }
}

fn sma(closes: &[f64], n: usize) -> Option<f64> {
    if n == 0 || closes.len() < n {
        return None;
    }
    let sum: f64 = closes[closes.len() - n..].iter().sum();
    Some(sum / n as f64)
}

fn rsi(closes: &[f64], period: usize) -> Option<f64> {
    if period == 0 || closes.len() <= period {
        return None;
    }
    let mut gain = 0.0;
    let mut loss = 0.0;
    for i in 1..=period {
        let d = closes[i] - closes[i - 1];
        if d >= 0.0 {
            gain += d;
        } else {
            loss -= d;
        }
    }
    let p = period as f64;
    let mut avg_gain = gain / p;
    let mut avg_loss = loss / p;
    for i in (period + 1)..closes.len() {
        let d = closes[i] - closes[i - 1];
        let g = if d > 0.0 { d } else { 0.0 };
        let l = if d < 0.0 { -d } else { 0.0 };
        avg_gain = (avg_gain * (p - 1.0) + g) / p;
        avg_loss = (avg_loss * (p - 1.0) + l) / p;
    }
    if avg_loss == 0.0 {
        if avg_gain == 0.0 {
            Some(50.0)
        } else {
            Some(100.0)
        }
    } else {
        let rs = avg_gain / avg_loss;
        Some(100.0 - 100.0 / (1.0 + rs))
    }
}

fn candle_year(candle: &Candle) -> i64 {
    civil_from_days(candle.time.div_euclid(86_400)).0
}

fn compute_tech(candles: &[Candle]) -> TechMetrics {
    if candles.is_empty() {
        return TechMetrics::default();
    }
    let closes: Vec<f64> = candles.iter().map(|c| c.close).collect();
    let Some(&last) = closes.last() else {
        return TechMetrics::default();
    };
    if !last.is_finite() || last <= 0.0 {
        return TechMetrics::default();
    }
    let len = closes.len();
    let perf1w = if len > 5 {
        pct_change(last, closes[len - 1 - 5])
    } else {
        pct_change(last, closes[0])
    };
    let perf1m = if len > 21 {
        pct_change(last, closes[len - 1 - 21])
    } else {
        pct_change(last, closes[0])
    };
    let perf1y = if len > 1 {
        pct_change(last, closes[0])
    } else {
        None
    };
    let last_year = candle_year(&candles[candles.len() - 1]);
    let year_start = candles
        .iter()
        .position(|c| candle_year(c) == last_year)
        .unwrap_or(0);
    let perf_ytd = pct_change(last, closes[year_start]);

    let sma50 = sma(&closes, 50);
    let sma200 = sma(&closes, 200);
    let dist50 = sma50.and_then(|m| pct_change(last, m));
    let dist200 = sma200.and_then(|m| pct_change(last, m));

    let max_high = candles
        .iter()
        .rev()
        .take(252)
        .map(|c| c.high.max(c.close))
        .fold(0.0_f64, f64::max);
    let off52_high = pct_change(last, max_high);

    let vols: Vec<f64> = candles
        .iter()
        .rev()
        .take(20)
        .map(|c| c.volume.max(0.0))
        .collect();
    let avg_volume = if vols.is_empty() {
        None
    } else {
        let avg = vols.iter().sum::<f64>() / vols.len() as f64;
        Some(avg)
    };
    let last_vol = candles[candles.len() - 1].volume;
    let rel_volume = avg_volume.and_then(|avg| {
        if avg > 0.0 {
            Some(last_vol / avg)
        } else {
            None
        }
    });

    let spark_start = closes.len().saturating_sub(30);
    let spark = Some(closes[spark_start..].to_vec());

    TechMetrics {
        perf1w,
        perf1m,
        perf_ytd,
        perf1y,
        rsi14: rsi(&closes, 14),
        sma50,
        sma200,
        dist50,
        dist200,
        off52_high,
        avg_volume,
        rel_volume,
        spark,
    }
}

fn normalize_yield(v: Option<f64>) -> Option<f64> {
    v.map(|x| if x > 0.0 && x < 0.05 { x * 100.0 } else { x })
}

fn build_screener_row(symbol: &str, quote: Option<&Quote>, tech: &TechMetrics) -> ScreenerRow {
    let name = quote
        .map(|q| q.name.clone())
        .filter(|n| !n.is_empty())
        .unwrap_or_else(|| symbol.to_string());
    ScreenerRow {
        symbol: symbol.to_string(),
        name,
        price: quote
            .map(|q| q.price)
            .filter(|p| p.is_finite() && *p > 0.0)
            .or_else(|| tech.spark.as_ref().and_then(|s| s.last().copied())),
        change_pct: quote.and_then(|q| q.change_percent),
        perf1w: tech.perf1w,
        perf1m: tech.perf1m,
        perf_ytd: tech.perf_ytd,
        perf1y: tech.perf1y,
        rsi14: tech.rsi14,
        sma50: tech.sma50,
        sma200: tech.sma200,
        dist50: tech.dist50,
        dist200: tech.dist200,
        off52_high: tech.off52_high,
        pe: quote.and_then(|q| q.trailing_pe),
        dividend_yield: normalize_yield(quote.and_then(|q| q.dividend_yield)),
        market_cap: quote.and_then(|q| q.market_cap),
        avg_volume: quote.and_then(|q| q.average_daily_volume).or(tech.avg_volume),
        rel_volume: tech.rel_volume,
        next_earnings: quote.and_then(|q| q.earnings_timestamp),
        spark: tech.spark.clone(),
    }
}

#[tauri::command]
pub async fn fetch_screener(symbols: Vec<String>) -> Result<Vec<ScreenerRow>, String> {
    let mut clean: Vec<String> = Vec::new();
    for raw in symbols {
        if clean.len() >= 50 {
            break;
        }
        if let Ok(sym) = clean_symbol(&raw) {
            if !clean.contains(&sym) {
                clean.push(sym);
            }
        }
    }
    if clean.is_empty() {
        return Ok(Vec::new());
    }
    let market = MarketService::new();
    let quotes = market.quotes(&clean).await.unwrap_or_default();
    let mut rows = Vec::with_capacity(clean.len());
    for sym in &clean {
        let quote = quotes
            .iter()
            .find(|q| q.symbol.eq_ignore_ascii_case(sym));
        let tech = match market.chart(sym, "1y", "1d", false).await {
            Ok(chart) => compute_tech(&chart.candles),
            Err(_) => TechMetrics::default(),
        };
        rows.push(build_screener_row(sym, quote, &tech));
    }
    Ok(rows)
}

// ---- mercados destacados -------------------------------------------------------------------

fn parse_movers(body: &Value) -> Vec<MoverRow> {
    body.pointer("/finance/result/0/quotes")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|item| {
                    let symbol = s_at(item, "/symbol")?;
                    let name = first(vec![
                        s_at(item, "/shortName"),
                        s_at(item, "/longName"),
                    ])
                    .unwrap_or_else(|| symbol.clone());
                    Some(MoverRow {
                        symbol,
                        name,
                        price: n_at(item, "/regularMarketPrice"),
                        change_pct: n_at(item, "/regularMarketChangePercent"),
                        volume: n_at(item, "/regularMarketVolume"),
                        market_cap: n_at(item, "/marketCap"),
                    })
                })
                .collect()
        })
        .unwrap_or_default()
}

const SECTORS: [(&str, &str); 11] = [
    ("XLK", "Tecnología"),
    ("XLF", "Financiero"),
    ("XLV", "Salud"),
    ("XLY", "Consumo discrecional"),
    ("XLP", "Consumo básico"),
    ("XLE", "Energía"),
    ("XLI", "Industrial"),
    ("XLB", "Materiales"),
    ("XLRE", "Inmobiliario"),
    ("XLU", "Servicios públicos"),
    ("XLC", "Comunicaciones"),
];

#[tauri::command]
pub async fn fetch_market_movers() -> Result<MarketMovers, String> {
    let yahoo = Yahoo::new();
    let lists = [
        ("day_gainers", 0usize),
        ("day_losers", 1),
        ("most_actives", 2),
        ("trending_tickers", 3),
    ];
    let mut results: [Vec<MoverRow>; 4] = [Vec::new(), Vec::new(), Vec::new(), Vec::new()];
    let mut last_error: Option<String> = None;
    for (id, index) in lists {
        let url = format!("{YAHOO}/v1/finance/screener/predefined/saved?scrIds={id}&count=8");
        match get_json(&yahoo, &url).await {
            Ok(body) => results[index] = parse_movers(&body),
            Err(error) => {
                if last_error.is_none() {
                    last_error = Some(error);
                }
            }
        }
    }
    if results.iter().all(|r| r.is_empty()) {
        if let Some(error) = last_error {
            return Err(format!("No se pudieron cargar los destacados: {error}"));
        }
    }
    let market = MarketService::new();
    let sector_symbols: Vec<String> = SECTORS.iter().map(|(s, _)| s.to_string()).collect();
    let sector_quotes = market.quotes(&sector_symbols).await.unwrap_or_default();
    let sectors: Vec<SectorRow> = SECTORS
        .iter()
        .map(|(sym, name)| {
            let quote = sector_quotes
                .iter()
                .find(|q| q.symbol.eq_ignore_ascii_case(sym));
            SectorRow {
                symbol: sym.to_string(),
                name: name.to_string(),
                change_pct: quote.and_then(|q| q.change_percent),
            }
        })
        .collect();
    let [gainers, losers, active, trending] = results;
    Ok(MarketMovers {
        gainers,
        losers,
        active,
        trending,
        sectors,
        fetched_at: now_ms(),
    })
}

// ---- webhooks (Telegram / Discord) ---------------------------------------------------------

fn snippet(text: &str, max: usize) -> String {
    let trimmed = text.trim();
    if trimmed.chars().count() <= max {
        trimmed.to_string()
    } else {
        let cut: String = trimmed.chars().take(max).collect();
        format!("{cut}…")
    }
}

async fn finish_webhook(resp: Result<reqwest::Response, reqwest::Error>, label: &str) -> WebhookResult {
    match resp {
        Ok(response) => {
            let status = response.status();
            if status.is_success() {
                WebhookResult {
                    ok: true,
                    error: None,
                }
            } else {
                let body = response.text().await.unwrap_or_default();
                WebhookResult {
                    ok: false,
                    error: Some(format!(
                        "{label} respondió HTTP {}: {}",
                        status.as_u16(),
                        snippet(&body, 240)
                    )),
                }
            }
        }
        Err(error) => WebhookResult {
            ok: false,
            error: Some(format!("Sin conexión con {label}: {error}")),
        },
    }
}

#[tauri::command]
pub async fn send_webhook(
    channel: String,
    token: Option<String>,
    chat_id: Option<String>,
    webhook_url: Option<String>,
    text: String,
) -> WebhookResult {
    let message = text.trim();
    if message.is_empty() {
        return WebhookResult {
            ok: false,
            error: Some("El mensaje está vacío.".to_string()),
        };
    }
    let client = match reqwest::Client::builder().timeout(Duration::from_secs(10)).build() {
        Ok(client) => client,
        Err(error) => {
            return WebhookResult {
                ok: false,
                error: Some(format!("No se pudo preparar la conexión: {error}")),
            };
        }
    };
    match channel.as_str() {
        "telegram" => {
            let token = token.unwrap_or_default().trim().to_string();
            let chat = chat_id.unwrap_or_default().trim().to_string();
            if token.is_empty() || chat.is_empty() {
                return WebhookResult {
                    ok: false,
                    error: Some("Falta el token del bot o el chat id de Telegram.".to_string()),
                };
            }
            let url = format!("https://api.telegram.org/bot{token}/sendMessage");
            let resp = client
                .post(&url)
                .json(&json!({
                    "chat_id": chat,
                    "text": message,
                    "disable_web_page_preview": true
                }))
                .send()
                .await;
            finish_webhook(resp, "Telegram").await
        }
        "discord" => {
            let url = webhook_url.unwrap_or_default().trim().to_string();
            if url.is_empty() {
                return WebhookResult {
                    ok: false,
                    error: Some("Falta la URL del webhook de Discord.".to_string()),
                };
            }
            if !url.starts_with("https://") {
                return WebhookResult {
                    ok: false,
                    error: Some("La URL del webhook de Discord debe empezar por https://".to_string()),
                };
            }
            let resp = client
                .post(&url)
                .json(&json!({ "content": message }))
                .send()
                .await;
            finish_webhook(resp, "Discord").await
        }
        other => WebhookResult {
            ok: false,
            error: Some(format!("Canal no soportado: {other}")),
        },
    }
}

// ---- exportaciones -------------------------------------------------------------------------

pub fn sanitize_file_name(input: &str) -> String {
    let cleaned: String = input
        .chars()
        .map(|c| match c {
            '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' => '_',
            c if c.is_control() => '_',
            c => c,
        })
        .collect();
    let trimmed = cleaned.trim().trim_matches('.').to_string();
    if trimmed.is_empty() {
        "export.txt".to_string()
    } else {
        trimmed.chars().take(120).collect()
    }
}

fn unique_export_path(dir: &std::path::Path, name: &str) -> PathBuf {
    let candidate = dir.join(name);
    if !candidate.exists() {
        return candidate;
    }
    let path = std::path::Path::new(name);
    let stem = path.file_stem().and_then(|s| s.to_str()).unwrap_or("export");
    let ext = path.extension().and_then(|s| s.to_str());
    for index in 2..10_000 {
        let file = match ext {
            Some(ext) => format!("{stem} ({index}).{ext}"),
            None => format!("{stem} ({index})"),
        };
        let next = dir.join(file);
        if !next.exists() {
            return next;
        }
    }
    candidate
}

/// Carpeta donde se guardan las exportaciones.
/// En escritorio se mantiene Descargas (o la carpeta de datos de siempre).
#[cfg(not(target_os = "android"))]
fn export_dir(_app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let downloads = std::env::var("USERPROFILE")
        .ok()
        .map(|home| PathBuf::from(home).join("Downloads"))
        .filter(|dir| dir.is_dir());
    Ok(match downloads {
        Some(dir) => dir,
        None => {
            let appdata = std::env::var("APPDATA").unwrap_or_else(|_| ".".to_string());
            PathBuf::from(appdata)
                .join("com.wattatrading.desktop")
                .join("exports")
        }
    })
}

/// En Android no existen USERPROFILE/APPDATA: se usa la carpeta de datos de la app.
#[cfg(target_os = "android")]
fn export_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    use tauri::Manager;
    let base = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("No se pudo obtener la carpeta de datos de la app: {e}"))?;
    Ok(base.join("exports"))
}

#[tauri::command]
pub fn save_export(
    app: tauri::AppHandle,
    file_name: String,
    content: String,
) -> Result<ExportResult, String> {
    let name = sanitize_file_name(&file_name);
    let dir = export_dir(&app)?;
    std::fs::create_dir_all(&dir)
        .map_err(|e| format!("No se pudo crear la carpeta de exportación: {e}"))?;
    let path = unique_export_path(&dir, &name);
    std::fs::write(&path, content.as_bytes())
        .map_err(|e| format!("No se pudo guardar el archivo: {e}"))?;
    Ok(ExportResult {
        path: path.to_string_lossy().to_string(),
    })
}

// ---- pruebas -------------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fundamentals_maps_raw_numbers_and_percentages() {
        let body = json!({
            "quoteSummary": { "result": [{
                "assetProfile": { "sector": "Technology", "industry": "Consumer Electronics", "fullTimeEmployees": 160000, "country": "United States", "longBusinessSummary": "Apple Inc." },
                "summaryDetail": {
                    "marketCap": { "raw": 3000000000000.0, "fmt": "3T" },
                    "trailingPE": { "raw": 31.5 },
                    "dividendYield": { "raw": 0.0052 },
                    "exDividendDate": { "raw": 1767139200 },
                    "fiveYearAvgDividendYield": { "raw": 0.9 },
                    "beta": { "raw": 1.2 },
                    "fiftyTwoWeekHigh": { "raw": 260.0 },
                    "averageVolume": { "raw": 55000000 }
                },
                "defaultKeyStatistics": { "sharesOutstanding": { "raw": 15000000000.0 }, "heldPercentInstitutions": { "raw": 0.62 }, "shortPercentOfFloat": { "raw": 0.01 }, "bookValue": { "raw": 4.5 } },
                "financialData": { "totalRevenue": { "raw": 400000000000.0 }, "revenueGrowth": { "raw": 0.06 }, "grossMargins": { "raw": 0.46 }, "targetMeanPrice": { "raw": 250.0 }, "recommendationKey": "buy", "numberOfAnalystOpinions": { "raw": 38 } },
                "price": { "longName": "Apple Inc.", "currency": "USD", "exchangeName": "NasdaqGS", "quoteType": "EQUITY" },
                "calendarEvents": { "earnings": { "earningsDate": [{ "raw": 1767225600 }], "earningsAverage": { "raw": 2.4 } } }
            }] }
        });
        let f = parse_fundamentals(&body, "AAPL", 1_700_000_000_000).unwrap();
        assert_eq!(f.name.as_deref(), Some("Apple Inc."));
        assert_eq!(f.market_cap, Some(3.0e12));
        assert!((f.dividend_yield.unwrap() - 0.52).abs() < 1e-9);
        assert!((f.held_percent_institutions.unwrap() - 62.0).abs() < 1e-9);
        assert!((f.revenue_growth.unwrap() - 6.0).abs() < 1e-9);
        assert_eq!(f.ex_dividend_date, Some(1_767_139_200_000));
        assert_eq!(f.earnings_date, Some(1_767_225_600_000));
        assert_eq!(f.employees, Some(160000));
        assert_eq!(f.number_of_analyst_opinions, Some(38));
        assert_eq!(f.target_mean, Some(250.0));
    }

    #[test]
    fn fundamentals_missing_result_is_error() {
        let body = json!({ "quoteSummary": { "error": { "code": "Not Found" } } });
        assert!(parse_fundamentals(&body, "NOPE", 0).is_err());
    }

    #[test]
    fn financials_merges_statements_and_handles_missing_modules() {
        let body = json!({
            "quoteSummary": { "result": [{
                "incomeStatementHistory": { "incomeStatementHistory": [
                    { "endDate": { "fmt": "2024-09-30" }, "totalRevenue": { "raw": 391000.0 }, "netIncome": { "raw": 93700.0 }, "dilutedEPS": { "raw": 6.08 } }
                ] },
                "incomeStatementHistoryQuarterly": { "incomeStatementHistory": [] },
                "cashflowStatementHistory": { "cashflowStatements": [
                    { "endDate": { "fmt": "2024-09-30" }, "freeCashFlow": { "raw": 108000.0 }, "operatingCashFlow": { "raw": 118000.0 } }
                ] },
                "earningsHistory": { "history": [
                    { "quarter": { "raw": 1735603200, "fmt": "2024-12-31" }, "epsActual": { "raw": 2.4 }, "epsEstimate": { "raw": 2.35 }, "surprisePercent": { "raw": 0.021 } }
                ] },
                "recommendationTrend": { "trend": [{ "period": "0m", "strongBuy": 20, "buy": 10, "hold": 5, "sell": 1, "strongSell": 0 }] },
                "financialData": { "currentPrice": { "raw": 230.0 }, "targetLowPrice": { "raw": 200.0 }, "targetMedianPrice": { "raw": 245.0 }, "targetHighPrice": { "raw": 300.0 } }
            }] }
        });
        let f = parse_financials(&body, "AAPL").unwrap();
        assert_eq!(f.annual.len(), 1);
        assert_eq!(f.annual[0].date, "2024-09-30");
        assert_eq!(f.annual[0].free_cash_flow, Some(108000.0));
        assert_eq!(f.annual[0].eps, Some(6.08));
        assert_eq!(f.eps_history.len(), 1);
        assert!((f.earnings_surprises[0].surprise_pct.unwrap() - 2.1).abs() < 1e-9);
        assert_eq!(f.recommendations[0].period, "Actual");
        assert_eq!(f.targets.as_ref().unwrap().median, Some(245.0));

        let empty = json!({ "quoteSummary": { "result": [{}] } });
        assert!(parse_financials(&empty, "X").is_err());
    }

    #[test]
    fn news_parses_and_deduplicates() {
        let body = json!({ "news": [
            { "uuid": "a1", "title": "Titular uno", "publisher": "Reuters", "link": "https://x.test/1", "providerPublishTime": 1700000000 },
            { "title": "Sin enlace", "providerPublishTime": 1700000000 },
            { "uuid": "a2", "title": "Titular dos", "link": "https://x.test/2", "providerPublishTime": 1700000100, "thumbnail": { "resolutions": [{ "url": "https://img.test/2.png" }] } }
        ] });
        let items = parse_news_body(&body, "AAPL");
        assert_eq!(items.len(), 2);
        assert_eq!(items[0].symbols, vec!["AAPL".to_string()]);
        assert_eq!(items[0].published_at, 1_700_000_000_000);
        assert_eq!(items[1].thumbnail.as_deref(), Some("https://img.test/2.png"));
    }

    #[test]
    fn calendar_filters_by_window() {
        let now = 1_700_000_000_000;
        let soon = (now + 5 * DAY_MS) / 1000;
        let far = (now + 90 * DAY_MS) / 1000;
        let body = json!({ "quoteSummary": { "result": [{
            "price": { "longName": "Apple Inc." },
            "calendarEvents": { "earnings": { "earningsDate": [{ "raw": soon }, { "raw": far }], "earningsAverage": { "raw": 2.4 } }, "exDividendDate": { "raw": soon }, "dividendDate": { "raw": soon } },
            "summaryDetail": { "dividendRate": { "raw": 1.0 } }
        }] } });
        let events = parse_calendar_summary(&body, "AAPL", now);
        assert_eq!(events.len(), 3);
        assert!(events.iter().all(|e| e.symbol == "AAPL"));
        assert!(events.iter().any(|e| e.kind == "earnings" && e.estimate == Some(2.4)));
        let ex = events.iter().find(|e| e.kind == "ex_dividend").unwrap();
        assert_eq!(ex.amount, Some(1.0));
    }

    #[test]
    fn options_chain_parses_and_sorts_strikes() {
        let body = json!({ "optionChain": { "result": [{
            "underlyingPrice": 200.0,
            "expirationDates": [1767225600, 1768435200],
            "expiration": 1767225600,
            "quote": { "regularMarketPrice": 201.5 },
            "options": [{ "calls": [
                { "contractSymbol": "AAPL260101C000210000", "strike": 210, "lastPrice": 3.2, "bid": 3.1, "ask": 3.3, "change": 0.2, "percentChange": 6.6, "volume": 1200, "openInterest": 5400, "impliedVolatility": 0.28, "inTheMoney": false },
                { "contractSymbol": "AAPL260101C000190000", "strike": 190, "lastPrice": 12.5, "bid": 12.4, "ask": 12.6, "volume": 800, "openInterest": 3000, "impliedVolatility": 0.25, "inTheMoney": true }
            ], "puts": [
                { "strike": 195, "lastPrice": 4.1, "openInterest": 2200, "impliedVolatility": 0.27, "inTheMoney": false }
            ] }]
        }] } });
        let parsed = parse_option_chain(&body).unwrap();
        assert_eq!(parsed.expirations.len(), 2);
        assert_eq!(parsed.expiration, 1_767_225_600_000);
        assert_eq!(parsed.underlying, Some(201.5));
        assert_eq!(parsed.calls.len(), 2);
        assert_eq!(parsed.calls[0].strike, 190.0);
        assert!(parsed.calls[0].in_the_money);
        assert_eq!(parsed.puts[0].open_interest, Some(2200.0));
        assert!(parse_option_chain(&json!({ "optionChain": { "result": [] } })).is_err());
    }

    #[test]
    fn movers_parse_predefined_quotes() {
        let body = json!({ "finance": { "result": [{ "quotes": [
            { "symbol": "NVDA", "shortName": "NVIDIA Corp", "regularMarketPrice": 180.2, "regularMarketChangePercent": 4.2, "regularMarketVolume": 250000000, "marketCap": 4400000000000u64 }
        ] }] } });
        let rows = parse_movers(&body);
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].symbol, "NVDA");
        assert_eq!(rows[0].change_pct, Some(4.2));
        assert_eq!(rows[0].volume, Some(250000000.0));
    }

    fn trend_candles(count: usize, step: f64) -> Vec<Candle> {
        let start = 1_700_000_000i64;
        (0..count)
            .map(|i| {
                let close = 100.0 + i as f64 * step;
                Candle {
                    time: start + i as i64 * 86_400,
                    open: close - step * 0.5,
                    high: close + 1.0,
                    low: close - 1.0,
                    close,
                    volume: if i == count - 1 { 2_000_000.0 } else { 1_000_000.0 },
                }
            })
            .collect()
    }

    #[test]
    fn screener_metrics_from_candles() {
        let up = trend_candles(260, 0.5);
        let m = compute_tech(&up);
        assert_eq!(m.rsi14, Some(100.0));
        assert!(m.perf1w.unwrap() > 0.0);
        assert!(m.perf1y.unwrap() > 100.0);
        assert!(m.sma50.unwrap() > m.sma200.unwrap());
        assert!(m.dist50.unwrap() > 0.0);
        assert!(m.off52_high.unwrap() < 0.0);
        assert_eq!(m.spark.as_ref().unwrap().len(), 30);
        assert_eq!(m.avg_volume, Some(1_050_000.0));
        assert!((m.rel_volume.unwrap() - 2.0 / 1.05).abs() < 1e-9);

        let flat: Vec<Candle> = (0..20)
            .map(|i| Candle { time: 1_700_000_000 + i * 86_400, open: 50.0, high: 50.0, low: 50.0, close: 50.0, volume: 0.0 })
            .collect();
        let mf = compute_tech(&flat);
        assert_eq!(mf.rsi14, Some(50.0));
        assert!(mf.sma200.is_none());
        assert!(mf.rel_volume.is_none());
        assert!(compute_tech(&[]).spark.is_none());
    }

    #[test]
    fn file_names_are_sanitized() {
        assert_eq!(sanitize_file_name("AAPL:1d/export?.csv"), "AAPL_1d_export_.csv");
        assert_eq!(sanitize_file_name("   "), "export.txt");
        assert_eq!(sanitize_file_name(".."), "export.txt");
    }

    #[test]
    fn feed_dates_are_parsed() {
        // 2026-12-21 15:48:27 UTC
        let expected = 1_797_868_107_000;
        assert_eq!(parse_feed_date("2026-12-21 15:48:27"), expected);
        assert_eq!(parse_feed_date("Mon, 21 Dec 2026 15:48:27 +0000"), expected);
        assert_eq!(parse_feed_date("Mon, 21 Dec 2026 15:48:27 GMT"), expected);
        assert_eq!(parse_feed_date("Dec 21, 2026 15:48:27 GMT"), expected);
        // Con zona: -0500 y con dos puntos.
        assert_eq!(
            parse_feed_date("Mon, 21 Dec 2026 10:48:27 -0500"),
            expected
        );
        assert_eq!(parse_feed_date("2026-12-21T10:48:27-05:00"), expected);
        assert_eq!(parse_feed_date("no es una fecha"), 0);
    }

    #[test]
    fn rss_items_are_parsed() {
        let xml = r#"<?xml version="1.0"?><rss><channel>
            <item><title><![CDATA[Bitcoin &amp; tasas]]></title>
              <link>https://www.coindesk.com/a</link>
              <media:content url="https://img.test/a.jpg?w=800&amp;h=450"/>
              <pubDate>Mon, 21 Dec 2026 13:59:30 +0000</pubDate>
              <description><![CDATA[<p>Resumen con <b>HTML</b> &quot;citado&quot;.</p>]]></description>
            </item>
            <item><title>Sin enlace</title></item>
            <item><title>Enlace inválido</title><link>javascript:alert(1)</link></item>
            <item><title>Noticia Investing</title><link>https://es.investing.com/n</link>
              <pubDate>2026-12-21 15:48:27</pubDate>
            </item>
        </channel></rss>"#;
        let items = parse_rss_items(xml, "coindesk");
        assert_eq!(items.len(), 2);
        assert_eq!(items[0].title, "Bitcoin & tasas");
        assert_eq!(items[0].source, "coindesk");
        assert_eq!(items[0].link, "https://www.coindesk.com/a");
        assert_eq!(items[0].image.as_deref(), Some("https://img.test/a.jpg?w=800&h=450"));
        assert_eq!(items[0].summary.as_deref(), Some("Resumen con HTML \"citado\"."));
        assert_eq!(items[0].published_at, 1_797_861_570_000);
        assert_eq!(items[1].summary, None);
        assert_eq!(items[1].image, None);
        assert_eq!(items[1].published_at, 1_797_868_107_000);
        assert_ne!(items[0].id, items[1].id);
    }
}
