// Puente local de WATATRADING.
//
// La app de escritorio abre un servidor HTTP mínimo en 127.0.0.1 con un puerto
// efímero y un token aleatorio que guarda en `bridge.json` (junto a
// userdata.json). El servidor MCP (`wattatrading.exe --mcp`) lee ese archivo y
// usa el puente para dos cosas:
//   - datos de mercado: los atiende Rust directamente con MarketService;
//   - órdenes de interfaz, estado, scripts y cartera: se reenvían a la ventana
//     con un evento de Tauri y se responden con el comando `bridge_reply`.

use crate::market::MarketService;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::fs;
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::mpsc::{self, SyncSender};
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter};

pub const BRIDGE_FILE: &str = "bridge.json";
pub const BRIDGE_EVENT: &str = "wata-bridge-request";
const MAX_HEADER_BYTES: usize = 16 * 1024;
const MAX_BODY_BYTES: usize = 2 * 1024 * 1024;
const UI_TIMEOUT: Duration = Duration::from_secs(120);

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BridgeInfo {
    pub port: u16,
    pub token: String,
    pub pid: u32,
    pub started_at: u64,
    pub version: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct BridgeRequest {
    pub id: u64,
    pub method: String,
    pub params: Value,
}

#[derive(Debug)]
pub struct BridgeReply {
    pub ok: bool,
    pub result: Value,
    pub error: Option<String>,
}

pub struct Bridge {
    app: AppHandle,
    market: Arc<MarketService>,
    info: BridgeInfo,
    data_dir: PathBuf,
    state_file: PathBuf,
    pending: Mutex<HashMap<u64, SyncSender<BridgeReply>>>,
    next_id: AtomicU64,
    ready: AtomicBool,
}

impl Bridge {
    pub fn start(
        app: AppHandle,
        data_dir: PathBuf,
        market: Arc<MarketService>,
    ) -> Result<Arc<Self>, String> {
        let listener = TcpListener::bind(("127.0.0.1", 0))
            .map_err(|e| format!("No se pudo abrir el puente local: {e}"))?;
        let port = listener
            .local_addr()
            .map_err(|e| format!("No se pudo obtener el puerto del puente local: {e}"))?
            .port();
        let info = BridgeInfo {
            port,
            token: generate_token(),
            pid: std::process::id(),
            started_at: unix_now(),
            version: app.package_info().version.to_string(),
        };
        let state_file = data_dir.join("userdata.json");
        write_bridge_file(&data_dir.join(BRIDGE_FILE), &info)?;
        let bridge = Arc::new(Self {
            app,
            market,
            info,
            data_dir,
            state_file,
            pending: Mutex::new(HashMap::new()),
            next_id: AtomicU64::new(1),
            ready: AtomicBool::new(false),
        });
        let accepting = Arc::clone(&bridge);
        std::thread::Builder::new()
            .name("wata-bridge".into())
            .spawn(move || {
                for stream in listener.incoming().flatten() {
                    let handler = Arc::clone(&accepting);
                    std::thread::spawn(move || handler.serve(stream));
                }
            })
            .map_err(|e| format!("No se pudo iniciar el hilo del puente local: {e}"))?;
        log::info!("Puente MCP local escuchando en 127.0.0.1:{port}");
        Ok(bridge)
    }

    pub fn mark_ready(&self) {
        self.ready.store(true, Ordering::Release);
    }

    pub fn resolve(&self, id: u64, ok: bool, result: Value, error: Option<String>) -> bool {
        let sender = self.pending.lock().ok().and_then(|mut map| map.remove(&id));
        match sender {
            Some(tx) => tx.send(BridgeReply { ok, result, error }).is_ok(),
            None => false,
        }
    }

    fn serve(self: Arc<Self>, mut stream: TcpStream) {
        let _ = stream.set_read_timeout(Some(Duration::from_secs(20)));
        let _ = stream.set_write_timeout(Some(Duration::from_secs(20)));
        let response = match read_http_request(&mut stream) {
            Ok(request) => self.respond(&request),
            Err((status, message)) => http_response(status, &json!({ "ok": false, "error": message })),
        };
        let _ = stream.write_all(&response);
        let _ = stream.flush();
    }

    fn respond(&self, request: &HttpRequest) -> Vec<u8> {
        if request.method != "POST" || request.path != "/rpc" {
            let status = if request.path != "/rpc" { 404 } else { 405 };
            return http_response(status, &json!({ "ok": false, "error": "Ruta no disponible." }));
        }
        let authorized = request
            .headers
            .get("authorization")
            .and_then(|value| value.strip_prefix("Bearer "))
            .map(|token| tokens_match(token, &self.info.token))
            .unwrap_or(false);
        if !authorized {
            return http_response(401, &json!({ "ok": false, "error": "No autorizado." }));
        }
        match parse_rpc_body(&request.body)
            .and_then(|(method, params)| self.dispatch(&method, &params))
        {
            Ok(result) => http_response(200, &json!({ "ok": true, "result": result })),
            Err(error) => http_response(200, &json!({ "ok": false, "error": error })),
        }
    }

    fn dispatch(&self, method: &str, params: &Value) -> Result<Value, String> {
        match method {
            "bridge.ping" => Ok(json!({
                "ok": true,
                "version": self.info.version,
                "pid": self.info.pid,
            })),
            "app.info" => Ok(json!({
                "name": "WATATRADING",
                "version": self.info.version,
                "dataDir": self.data_dir.to_string_lossy(),
                "stateFile": self.state_file.to_string_lossy(),
                "platform": std::env::consts::OS,
                "backend": "rust",
                "mcpBridge": true,
            })),
            "market.chart" => {
                let symbol = required_param(params, "symbol")?;
                let range = optional_param(params, "range").unwrap_or_else(|| "6mo".to_string());
                let interval =
                    optional_param(params, "interval").unwrap_or_else(|| "1d".to_string());
                let prepost = params.get("prepost").and_then(Value::as_bool).unwrap_or(false);
                let chart = tauri::async_runtime::block_on(
                    self.market.chart(&symbol, &range, &interval, prepost),
                )?;
                serde_json::to_value(chart)
                    .map_err(|e| format!("No se pudo serializar el gráfico: {e}"))
            }
            "market.quotes" => {
                let symbols = string_list_param(params, "symbols")?;
                let quotes = tauri::async_runtime::block_on(self.market.quotes(&symbols))?;
                serde_json::to_value(quotes)
                    .map_err(|e| format!("No se pudo serializar las cotizaciones: {e}"))
            }
            "market.search" => {
                let query = params
                    .get("query")
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .trim()
                    .to_string();
                let category = optional_param(params, "category");
                let exchange = optional_param(params, "exchange");
                let results = tauri::async_runtime::block_on(self.market.search(
                    &query,
                    category.as_deref(),
                    exchange.as_deref(),
                ))?;
                serde_json::to_value(results)
                    .map_err(|e| format!("No se pudo serializar la búsqueda: {e}"))
            }
            "market.fred" => {
                let id = required_param(params, "id")?;
                let points = tauri::async_runtime::block_on(self.market.fred(&id))?;
                serde_json::to_value(points)
                    .map_err(|e| format!("No se pudo serializar la serie FRED: {e}"))
            }
            _ => self.forward_to_ui(method, params),
        }
    }

    fn forward_to_ui(&self, method: &str, params: &Value) -> Result<Value, String> {
        if !self.ready.load(Ordering::Acquire) {
            return Err(
                "La interfaz de WATATRADING aún no está lista. Espera unos segundos y vuelve a intentarlo."
                    .into(),
            );
        }
        let id = self.next_id.fetch_add(1, Ordering::Relaxed);
        let (tx, rx) = mpsc::sync_channel::<BridgeReply>(1);
        {
            let mut pending = self.pending.lock().map_err(|_| "cerrojo envenenado")?;
            pending.insert(id, tx);
        }
        let payload = BridgeRequest {
            id,
            method: method.to_string(),
            params: params.clone(),
        };
        if let Err(error) = self.app.emit(BRIDGE_EVENT, payload) {
            if let Ok(mut pending) = self.pending.lock() {
                pending.remove(&id);
            }
            return Err(format!("No se pudo enviar la orden a la interfaz: {error}"));
        }
        let outcome = rx.recv_timeout(UI_TIMEOUT);
        if let Ok(mut pending) = self.pending.lock() {
            pending.remove(&id);
        }
        match outcome {
            Ok(reply) if reply.ok => Ok(reply.result),
            Ok(reply) => Err(reply
                .error
                .unwrap_or_else(|| "La interfaz devolvió un error.".into())),
            Err(mpsc::RecvTimeoutError::Timeout) => {
                Err("La interfaz tardó demasiado en responder. Inténtalo de nuevo.".into())
            }
            Err(mpsc::RecvTimeoutError::Disconnected) => Err("La interfaz no respondió.".into()),
        }
    }
}

impl Drop for Bridge {
    fn drop(&mut self) {
        let path = self.data_dir.join(BRIDGE_FILE);
        if let Ok(raw) = fs::read(&path) {
            if let Ok(info) = serde_json::from_slice::<BridgeInfo>(&raw) {
                if info.token == self.info.token {
                    let _ = fs::remove_file(&path);
                }
            }
        }
    }
}

/// Carpeta de datos de la app (coincide con `app.path().app_data_dir()` de Tauri).
/// `WATTATRADING_DATA_DIR` la sobrescribe para pruebas.
pub fn app_data_dir() -> Option<PathBuf> {
    if let Ok(value) = std::env::var("WATTATRADING_DATA_DIR") {
        if !value.trim().is_empty() {
            return Some(PathBuf::from(value));
        }
    }
    #[cfg(target_os = "windows")]
    {
        std::env::var_os("APPDATA")
            .map(|base| PathBuf::from(base).join("com.wattatrading.desktop"))
    }
    #[cfg(target_os = "macos")]
    {
        std::env::var_os("HOME")
            .map(|base| PathBuf::from(base).join("Library/Application Support/com.wattatrading.desktop"))
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        std::env::var_os("XDG_DATA_HOME")
            .map(|base| PathBuf::from(base).join("com.wattatrading.desktop"))
            .or_else(|| {
                std::env::var_os("HOME")
                    .map(|base| PathBuf::from(base).join(".local/share/com.wattatrading.desktop"))
            })
    }
}

/// Ruta de `bridge.json`; `WATA_BRIDGE_FILE` la sobrescribe para pruebas.
pub fn bridge_file_path() -> Option<PathBuf> {
    if let Ok(path) = std::env::var("WATA_BRIDGE_FILE") {
        if !path.trim().is_empty() {
            return Some(PathBuf::from(path));
        }
    }
    app_data_dir().map(|dir| dir.join(BRIDGE_FILE))
}

fn write_bridge_file(path: &Path, info: &BridgeInfo) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("No se pudo crear la carpeta del puente local: {e}"))?;
    }
    let bytes = serde_json::to_vec_pretty(info)
        .map_err(|e| format!("No se pudo serializar bridge.json: {e}"))?;
    let tmp = path.with_extension("json.tmp");
    fs::write(&tmp, bytes).map_err(|e| format!("No se pudo escribir bridge.json: {e}"))?;
    fs::rename(&tmp, path).map_err(|e| format!("No se pudo instalar bridge.json: {e}"))?;
    Ok(())
}

fn generate_token() -> String {
    use std::collections::hash_map::RandomState;
    use std::hash::{BuildHasher, Hasher};
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let mut token = String::new();
    for round in 0..3u64 {
        let state = RandomState::new();
        let mut hasher = state.build_hasher();
        hasher.write_u128(nanos);
        hasher.write_u32(std::process::id());
        hasher.write_u64(round);
        token.push_str(&format!("{:016x}", hasher.finish()));
    }
    token
}

fn unix_now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn tokens_match(a: &str, b: &str) -> bool {
    let a = a.as_bytes();
    let b = b.as_bytes();
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (x, y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

struct HttpRequest {
    method: String,
    path: String,
    headers: HashMap<String, String>,
    body: Vec<u8>,
}

fn find_bytes(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    haystack.windows(needle.len()).position(|window| window == needle)
}

fn read_http_request(stream: &mut TcpStream) -> Result<HttpRequest, (u16, String)> {
    let mut buffer = Vec::new();
    let mut chunk = [0u8; 4096];
    let header_end;
    loop {
        let read = stream
            .read(&mut chunk)
            .map_err(|_| (400, "No se pudo leer la petición.".to_string()))?;
        if read == 0 {
            return Err((400, "Petición vacía.".into()));
        }
        buffer.extend_from_slice(&chunk[..read]);
        if let Some(position) = find_bytes(&buffer, b"\r\n\r\n") {
            header_end = position;
            break;
        }
        if buffer.len() > MAX_HEADER_BYTES {
            return Err((413, "Cabeceras demasiado grandes.".into()));
        }
    }
    let head = String::from_utf8_lossy(&buffer[..header_end]).to_string();
    let mut lines = head.split("\r\n");
    let request_line = lines
        .next()
        .ok_or_else(|| (400, "Petición inválida.".to_string()))?;
    let mut parts = request_line.split_whitespace();
    let method = parts.next().unwrap_or("").to_ascii_uppercase();
    let path = parts
        .next()
        .unwrap_or("")
        .split('?')
        .next()
        .unwrap_or("")
        .to_string();
    let mut headers = HashMap::new();
    for line in lines {
        if let Some((name, value)) = line.split_once(':') {
            headers.insert(name.trim().to_ascii_lowercase(), value.trim().to_string());
        }
    }
    let content_length: usize = headers
        .get("content-length")
        .and_then(|value| value.parse().ok())
        .unwrap_or(0);
    if content_length > MAX_BODY_BYTES {
        return Err((413, "Cuerpo demasiado grande.".into()));
    }
    let mut body = buffer[(header_end + 4).min(buffer.len())..].to_vec();
    while body.len() < content_length {
        let read = stream
            .read(&mut chunk)
            .map_err(|_| (400, "No se pudo leer el cuerpo.".to_string()))?;
        if read == 0 {
            break;
        }
        body.extend_from_slice(&chunk[..read]);
    }
    body.truncate(content_length);
    Ok(HttpRequest {
        method,
        path,
        headers,
        body,
    })
}

fn parse_rpc_body(body: &[u8]) -> Result<(String, Value), String> {
    let value: Value =
        serde_json::from_slice(body).map_err(|_| "Cuerpo JSON inválido.".to_string())?;
    let method = value
        .get("method")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|method| !method.is_empty())
        .ok_or_else(|| "Falta 'method'.".to_string())?
        .to_string();
    let params = value.get("params").cloned().unwrap_or(Value::Null);
    if !params.is_object() && !params.is_null() {
        return Err("'params' debe ser un objeto.".into());
    }
    Ok((method, params))
}

fn http_response(status: u16, body: &Value) -> Vec<u8> {
    let reason = match status {
        200 => "OK",
        400 => "Bad Request",
        401 => "Unauthorized",
        404 => "Not Found",
        405 => "Method Not Allowed",
        413 => "Payload Too Large",
        _ => "Error",
    };
    let bytes = serde_json::to_vec(body).unwrap_or_else(|_| b"{}".to_vec());
    let head = format!(
        "HTTP/1.1 {status} {reason}\r\nContent-Type: application/json; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\nCache-Control: no-store\r\n\r\n",
        bytes.len()
    );
    let mut out = head.into_bytes();
    out.extend_from_slice(&bytes);
    out
}

fn required_param(params: &Value, key: &str) -> Result<String, String> {
    optional_param(params, key).ok_or_else(|| format!("Falta el parámetro '{key}'."))
}

fn optional_param(params: &Value, key: &str) -> Option<String> {
    params
        .get(key)
        .and_then(Value::as_str)
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
}

fn string_list_param(params: &Value, key: &str) -> Result<Vec<String>, String> {
    let items = params
        .get(key)
        .and_then(Value::as_array)
        .ok_or_else(|| format!("Falta el parámetro '{key}' (lista de textos)."))?;
    let list: Vec<String> = items
        .iter()
        .filter_map(Value::as_str)
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
        .collect();
    if list.is_empty() {
        return Err(format!("El parámetro '{key}' no puede estar vacío."));
    }
    Ok(list)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tokens_match_only_equal_values() {
        assert!(tokens_match("abc123", "abc123"));
        assert!(!tokens_match("abc123", "abc124"));
        assert!(!tokens_match("abc123", "abc12"));
    }

    #[test]
    fn finds_header_separator() {
        let buffer = b"POST /rpc HTTP/1.1\r\nHost: x\r\n\r\nbody";
        assert_eq!(find_bytes(buffer, b"\r\n\r\n"), Some(27));
        assert_eq!(find_bytes(buffer, b"\n\n"), None);
    }

    #[test]
    fn parses_rpc_body() {
        let (method, params) =
            parse_rpc_body(br#"{"method":"state.get","params":{"a":1}}"#).unwrap();
        assert_eq!(method, "state.get");
        assert_eq!(params["a"], 1);
        assert!(parse_rpc_body(br#"{"params":{}}"#).is_err());
        assert!(parse_rpc_body(br#"{"method":"x","params":[1]}"#).is_err());
    }
}
