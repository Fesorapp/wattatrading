mod cache;
mod exchanges;
mod extras;
mod fred;
pub mod bridge;
pub mod market;
pub mod mcp;
pub mod models;
mod storage;
mod upstream;

use std::sync::Arc;
use tauri::Manager;

pub struct Backend {
    pub market: Arc<market::MarketService>,
    pub storage: storage::Storage,
    pub bridge: Option<Arc<bridge::Bridge>>,
}

#[tauri::command]
async fn fetch_chart(
    state: tauri::State<'_, Arc<Backend>>,
    symbol: String,
    range: String,
    interval: String,
    prepost: Option<bool>,
) -> Result<models::ChartResponse, String> {
    state
        .market
        .chart(&symbol, &range, &interval, prepost.unwrap_or(false))
        .await
}

#[tauri::command]
async fn fetch_quotes(
    state: tauri::State<'_, Arc<Backend>>,
    symbols: Vec<String>,
) -> Result<Vec<models::Quote>, String> {
    state.market.quotes(&symbols).await
}

#[tauri::command]
async fn fetch_sparks(
    state: tauri::State<'_, Arc<Backend>>,
    symbols: Vec<String>,
    range: Option<String>,
    interval: Option<String>,
) -> Result<Vec<models::SparkSeries>, String> {
    state
        .market
        .sparks(
            &symbols,
            range.as_deref().unwrap_or("1d"),
            interval.as_deref().unwrap_or("15m"),
        )
        .await
}

#[tauri::command]
async fn search_symbols(
    state: tauri::State<'_, Arc<Backend>>,
    query: String,
    category: Option<String>,
    exchange: Option<String>,
) -> Result<Vec<models::SearchResult>, String> {
    state
        .market
        .search(&query, category.as_deref(), exchange.as_deref())
        .await
}

#[tauri::command]
async fn fetch_fred(
    state: tauri::State<'_, Arc<Backend>>,
    id: String,
) -> Result<Vec<models::FredPoint>, String> {
    state.market.fred(&id).await
}

#[tauri::command]
fn load_state(
    state: tauri::State<'_, Arc<Backend>>,
) -> Result<Option<serde_json::Value>, String> {
    state.storage.load()
}

#[tauri::command]
fn save_state(
    state: tauri::State<'_, Arc<Backend>>,
    state_json: serde_json::Value,
) -> Result<models::SaveInfo, String> {
    state.storage.save(&state_json)
}

#[tauri::command]
fn bridge_ready(state: tauri::State<'_, Arc<Backend>>) -> bool {
    match &state.bridge {
        Some(bridge) => {
            bridge.mark_ready();
            true
        }
        None => false,
    }
}

#[tauri::command]
fn bridge_reply(
    state: tauri::State<'_, Arc<Backend>>,
    id: u64,
    ok: bool,
    result: Option<serde_json::Value>,
    error: Option<String>,
) -> bool {
    match &state.bridge {
        Some(bridge) => bridge.resolve(id, ok, result.unwrap_or(serde_json::Value::Null), error),
        None => false,
    }
}

#[tauri::command]
fn app_info(
    app: tauri::AppHandle,
    state: tauri::State<'_, Arc<Backend>>,
) -> models::AppInfo {
    models::AppInfo {
        name: "Wattatrading".into(),
        version: app.package_info().version.to_string(),
        data_dir: state.storage.dir().to_string_lossy().to_string(),
        state_file: state.storage.state_file().to_string_lossy().to_string(),
        platform: std::env::consts::OS.to_string(),
        backend: "rust".into(),
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }
            let data_dir = app.path().app_data_dir()?;
            let storage = storage::Storage::new(data_dir.clone())
                .map_err(|e| -> Box<dyn std::error::Error> { e.into() })?;
            let market = Arc::new(market::MarketService::new());
            let bridge = bridge::Bridge::start(
                app.handle().clone(),
                data_dir,
                Arc::clone(&market),
            )
            .map_err(|e| -> Box<dyn std::error::Error> { e.into() })?;
            app.manage(Arc::new(Backend {
                market,
                storage,
                bridge: Some(bridge),
            }));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            fetch_chart,
            fetch_quotes,
            fetch_sparks,
            search_symbols,
            fetch_fred,
            load_state,
            save_state,
            app_info,
            bridge_ready,
            bridge_reply,
            extras::fetch_fundamentals,
            extras::fetch_financials,
            extras::fetch_news,
            extras::fetch_calendar,
            extras::fetch_options,
            extras::fetch_screener,
            extras::fetch_market_movers,
            extras::send_webhook,
            extras::save_export
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
