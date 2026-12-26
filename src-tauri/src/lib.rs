mod accounts;
mod cache;
mod exchanges;
mod extras;
mod fred;
mod lab;
pub mod bridge;
pub mod market;
pub mod mcp;
pub mod models;
mod storage;
mod updates;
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
async fn fetch_order_book(
    state: tauri::State<'_, Arc<Backend>>,
    symbol: String,
    levels: Option<u32>,
) -> Result<models::OrderBookResponse, String> {
    state
        .market
        .order_book(&symbol, levels.unwrap_or(14))
        .await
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
    let builder = tauri::Builder::default()
        .on_permission_request(|webview, kind| {
            // Cámara para leer el QR de vinculación: en escritorio se concede solo a
            // la propia app (scanner del diálogo de cuenta). En Android se devuelve
            // Default para que wry pida el permiso nativo en tiempo de ejecución.
            #[cfg(not(target_os = "android"))]
            {
                if matches!(kind, tauri::webview::PermissionKind::Camera) {
                    let own_page = webview
                        .url()
                        .map(|url| {
                            matches!(url.host_str(), Some("tauri.localhost") | Some("localhost"))
                        })
                        .unwrap_or(false);
                    if own_page {
                        return tauri::webview::PermissionResponse::Allow;
                    }
                }
            }
            let _ = (webview, kind);
            tauri::webview::PermissionResponse::Default
        })
        .setup(|app| {
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }
            // `WATTATRADING_DATA_DIR` permite aislar una instancia de prueba (ver bridge.rs).
            let data_dir = match bridge::app_data_dir() {
                Some(dir) => dir,
                None => app.path().app_data_dir()?,
            };
            let storage = storage::Storage::new(data_dir.clone())
                .map_err(|e| -> Box<dyn std::error::Error> { e.into() })?;
            let market = Arc::new(market::MarketService::new());
            let accounts = Arc::new(
                accounts::Accounts::new(data_dir.clone(), accounts::SupabaseConfig::from_env())
                    .map_err(|e| -> Box<dyn std::error::Error> { e.into() })?,
            );
            let bridge = bridge::Bridge::start(
                app.handle().clone(),
                data_dir,
                Arc::clone(&market),
            )
            .map_err(|e| -> Box<dyn std::error::Error> { e.into() })?;
            app.manage(accounts);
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
            fetch_order_book,
            load_state,
            save_state,
            app_info,
            bridge_ready,
            bridge_reply,
            extras::fetch_fundamentals,
            extras::fetch_financials,
            extras::fetch_news,
            extras::fetch_market_news,
            extras::fetch_calendar,
            extras::fetch_options,
            extras::fetch_screener,
            extras::fetch_market_movers,
            extras::send_webhook,
            extras::save_export,
            lab::lab_history_sync,
            lab::lab_history_list,
            lab::lab_history_read,
            lab::lab_experiments_list,
            lab::lab_experiment_save,
            lab::lab_experiment_delete,
            lab::lab_experiments_import_from_dir,
            accounts::account_status,
            accounts::account_sign_up,
            accounts::account_sign_in,
            accounts::account_request_password_reset,
            accounts::account_reset_password,
            accounts::account_change_password,
            accounts::account_sign_out,
            accounts::account_delete_cloud_data,
            accounts::sync_pull,
            accounts::sync_push,
            accounts::account_link_start,
            accounts::account_link_poll,
            accounts::account_link_approve,
            updates::update_check,
            updates::update_install
        ]);

    // Actualizador oficial de Tauri (solo escritorio; Android no lo admite).
    #[cfg(desktop)]
    let builder = builder.plugin(tauri_plugin_updater::Builder::new().build());

    // Puente con el plugin Kotlin que abre el instalador del APK en Android.
    #[cfg(target_os = "android")]
    let builder = builder.plugin(updates::android_installer_plugin());

    builder
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
