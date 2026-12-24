// Historial de velas del Laboratorio: descarga (Binance spot / Bybit spot),
// validación, almacenamiento NDJSON canónico con sha256 y registro local.
//
// Formato fijo (lo consumen el runner y la UI):
// - {data_dir}/lab/history/{exchange}/{symbol}/{interval}.ndjson  (una vela por línea: t,o,h,l,c,v)
// - {data_dir}/lab/history/{exchange}/{symbol}/{interval}.meta.json
// - {data_dir}/lab/registry.json = { schemaVersion: 1, datasets: [LabDatasetMeta, …] }

use crate::models::Candle;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

const SCHEMA_VERSION: u32 = 1;
const GAPS_POLICY: &str = "reject";
const MIN_BARS: usize = 30;
const PAGE_LIMIT: usize = 1000;
const USER_AGENT: &str = "Wattatrading/0.3.5";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct LabQuality {
    pub gaps: usize,
    pub duplicates: usize,
    pub dropped: usize,
    pub gaps_policy: String,
    pub closed_only: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct LabDatasetMeta {
    pub schema_version: u32,
    pub id: String,
    pub exchange: String,
    pub symbol: String,
    pub interval: String,
    pub kind: String,
    pub from: i64,
    pub to: i64,
    pub bars: usize,
    pub first: i64,
    pub last: i64,
    pub sha256: String,
    pub source: String,
    pub fetched_at: String,
    pub quality: LabQuality,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LabBars {
    pub meta: LabDatasetMeta,
    pub t: Vec<i64>,
    pub o: Vec<f64>,
    pub h: Vec<f64>,
    pub l: Vec<f64>,
    pub c: Vec<f64>,
    pub v: Vec<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct LabRegistry {
    #[serde(default = "default_schema_version")]
    schema_version: u32,
    #[serde(default)]
    datasets: Vec<LabDatasetMeta>,
}

fn default_schema_version() -> u32 {
    SCHEMA_VERSION
}

/// Línea canónica del NDJSON (claves en orden `t,o,h,l,c,v`).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
struct NdjsonBar {
    t: i64,
    o: f64,
    h: f64,
    l: f64,
    c: f64,
    v: f64,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
struct QualityCounts {
    duplicates: usize,
    dropped: usize,
    gaps: usize,
}

// ---- comandos Tauri ---------------------------------------------------------------------

#[tauri::command]
pub async fn lab_history_sync(
    exchange: String,
    symbol: String,
    interval: String,
    range: String,
) -> Result<LabDatasetMeta, String> {
    let dir = data_dir()?;
    sync_in(&dir, &exchange, &symbol, &interval, &range).await
}

#[tauri::command]
pub fn lab_history_list() -> Result<Vec<LabDatasetMeta>, String> {
    let dir = data_dir()?;
    list_in(&dir)
}

#[tauri::command]
pub fn lab_history_read(id: String) -> Result<LabBars, String> {
    let dir = data_dir()?;
    read_in(&dir, &id)
}

#[tauri::command]
pub fn lab_experiments_list() -> Result<Vec<serde_json::Value>, String> {
    let dir = data_dir()?;
    list_experiments_in(&dir)
}

#[tauri::command]
pub fn lab_experiment_save(record: serde_json::Value) -> Result<(), String> {
    let dir = data_dir()?;
    save_experiment_in(&dir, &record)
}

#[tauri::command]
pub fn lab_experiment_delete(id: String) -> Result<(), String> {
    let dir = data_dir()?;
    delete_experiment_in(&dir, &id)
}

#[tauri::command]
pub fn lab_experiments_import_from_dir(dir: String) -> Result<LabImportSummary, String> {
    let data = data_dir()?;
    let source = dir.trim();
    if source.is_empty() {
        return Err("Indica la carpeta que contiene los experimentos del VPS.".to_string());
    }
    import_experiments_in(&data, Path::new(source))
}

// ---- descarga ---------------------------------------------------------------------------

async fn sync_in(
    data_dir: &Path,
    exchange_raw: &str,
    symbol_raw: &str,
    interval: &str,
    range: &str,
) -> Result<LabDatasetMeta, String> {
    let exchange = exchange_slug(exchange_raw).ok_or_else(|| {
        "Laboratorio v1 solo descarga de Binance spot y Bybit spot.".to_string()
    })?;
    let symbol = validate_symbol(symbol_raw)?;
    if crate::exchanges::interval_seconds(interval).is_none() {
        return Err(format!("Intervalo del Laboratorio no válido: {interval}"));
    }
    let (api_interval, source) = match exchange {
        "binance" => (
            crate::exchanges::binance_interval(interval)
                .ok_or_else(|| format!("Intervalo no disponible en Binance: {interval}"))?,
            "binance /api/v3/klines",
        ),
        _ => (
            crate::exchanges::bybit_interval(interval)
                .ok_or_else(|| format!("Intervalo no disponible en Bybit: {interval}"))?,
            "bybit /v5/market/kline",
        ),
    };

    let now = now_secs();
    let (step, desired, pages) = crate::exchanges::plan_pages(range, interval, now);
    let step = step as i64;

    let client = reqwest::Client::builder()
        .user_agent(USER_AGENT)
        .timeout(std::time::Duration::from_secs(20))
        .build()
        .map_err(|e| format!("No se pudo crear el cliente HTTP: {e}"))?;

    let mut candles: Vec<Candle> = Vec::new();
    let mut remaining = desired;
    let mut end_time: Option<i64> = None;

    for _ in 0..pages {
        let limit = remaining.min(PAGE_LIMIT);
        if limit == 0 {
            break;
        }
        let result = if exchange == "binance" {
            match crate::exchanges::binance_klines_url(false, &symbol, api_interval, limit, end_time) {
                Ok(url) => fetch_page(&client, &url, &symbol)
                    .await
                    .map(|body| crate::exchanges::parse_binance_klines(&body)),
                Err(err) => Err(err),
            }
        } else {
            let url =
                crate::exchanges::bybit_kline_url(false, &symbol, api_interval, limit, end_time);
            fetch_page(&client, &url, &symbol)
                .await
                .map(|body| crate::exchanges::parse_bybit_klines(&body))
        };
        let batch = match result {
            Ok(batch) => batch,
            // Si falla una página antigua se conserva lo descargado; la primera sí aborta.
            Err(err) => {
                if candles.is_empty() {
                    return Err(err);
                }
                break;
            }
        };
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

    let (candles, quality) = prepare_candles(candles, step, desired, now, &symbol, interval)?;
    let ndjson = candles_to_ndjson(&candles)?;
    let sha256 = sha256_hex(ndjson.as_bytes());
    let fetched_at = crate::exchanges::iso8601_utc(now_secs());
    let meta = build_meta(
        exchange,
        &symbol,
        interval,
        &candles,
        &sha256,
        source,
        &fetched_at,
        &quality,
    )?;
    save_dataset(data_dir, &meta, ndjson.as_bytes())?;
    Ok(meta)
}

async fn fetch_page(
    client: &reqwest::Client,
    url: &str,
    symbol: &str,
) -> Result<serde_json::Value, String> {
    let res = client
        .get(url)
        .send()
        .await
        .map_err(|e| format!("No se pudo descargar el historial de {symbol}: {e}"))?;
    let status = res.status();
    if !status.is_success() {
        return Err(format!(
            "El exchange rechazó la descarga del historial de {symbol} (HTTP {}).",
            status.as_u16()
        ));
    }
    res.json::<serde_json::Value>()
        .await
        .map_err(|e| format!("La respuesta del historial de {symbol} no es válida: {e}"))
}

// ---- post-proceso (funciones puras) ----------------------------------------------------

fn process_candles(
    mut raw: Vec<Candle>,
    step: i64,
    desired: usize,
    now: i64,
) -> (Vec<Candle>, QualityCounts) {
    raw.sort_by_key(|c| c.time);

    let mut unique: Vec<Candle> = Vec::with_capacity(raw.len());
    let mut duplicates = 0usize;
    for candle in raw {
        if unique.last().map(|last| last.time) == Some(candle.time) {
            duplicates += 1;
            continue;
        }
        unique.push(candle);
    }

    let mut dropped = 0usize;
    let mut candles: Vec<Candle> = Vec::with_capacity(unique.len());
    for candle in unique {
        let closed = step > 0 && candle.time + step <= now;
        if !closed || !candle_valid(&candle) {
            dropped += 1;
            continue;
        }
        candles.push(candle);
    }

    if desired > 0 && candles.len() > desired {
        let start = candles.len() - desired;
        candles.drain(..start);
    }

    let gaps = count_gaps(&candles, step);
    (
        candles,
        QualityCounts {
            duplicates,
            dropped,
            gaps,
        },
    )
}

fn prepare_candles(
    raw: Vec<Candle>,
    step: i64,
    desired: usize,
    now: i64,
    symbol: &str,
    interval: &str,
) -> Result<(Vec<Candle>, QualityCounts), String> {
    let (candles, quality) = process_candles(raw, step, desired, now);
    if candles.len() < MIN_BARS {
        return Err(format!(
            "Historial insuficiente: {} velas cerradas; se necesitan al menos {MIN_BARS}.",
            candles.len()
        ));
    }
    if quality.gaps > 0 {
        return Err(format!(
            "El historial de {symbol} {interval} tiene {} velas huecas; el Laboratorio no admite datasets con huecos.",
            quality.gaps
        ));
    }
    Ok((candles, quality))
}

fn candle_valid(c: &Candle) -> bool {
    let prices = [c.open, c.high, c.low, c.close];
    if prices.iter().any(|p| !p.is_finite() || *p <= 0.0) {
        return false;
    }
    if !c.volume.is_finite() || c.volume < 0.0 {
        return false;
    }
    if c.high < c.open.max(c.close) {
        return false;
    }
    if c.low > c.open.min(c.close) {
        return false;
    }
    true
}

fn count_gaps(candles: &[Candle], step: i64) -> usize {
    if candles.len() < 2 || step <= 0 {
        return 0;
    }
    candles
        .windows(2)
        .map(|pair| gaps_between(pair[0].time, pair[1].time, step))
        .sum()
}

fn gaps_between(prev: i64, next: i64, step: i64) -> usize {
    if step <= 0 || next <= prev {
        return 0;
    }
    let diff = next - prev;
    if diff <= step {
        return 0;
    }
    if diff % step == 0 {
        ((diff / step) - 1) as usize
    } else {
        1
    }
}

// ---- serialización y huella -------------------------------------------------------------

fn candles_to_ndjson(candles: &[Candle]) -> Result<String, String> {
    let mut out = String::with_capacity(candles.len() * 72);
    for candle in candles {
        let bar = NdjsonBar {
            t: candle.time,
            o: candle.open,
            h: candle.high,
            l: candle.low,
            c: candle.close,
            v: candle.volume,
        };
        let line = serde_json::to_string(&bar)
            .map_err(|e| format!("No se pudo serializar el historial: {e}"))?;
        out.push_str(&line);
        out.push('\n');
    }
    Ok(out)
}

fn parse_ndjson(bytes: &[u8]) -> Result<Vec<NdjsonBar>, String> {
    let text = std::str::from_utf8(bytes)
        .map_err(|_| "El archivo de historial está dañado: no es UTF-8 válido.".to_string())?;
    let mut bars = Vec::new();
    for line in text.lines() {
        let line = line.trim();
        if line.is_empty() {
            continue;
        }
        let bar: NdjsonBar = serde_json::from_str(line)
            .map_err(|e| format!("El archivo de historial está dañado: {e}"))?;
        bars.push(bar);
    }
    Ok(bars)
}

fn sha256_hex(bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    hasher
        .finalize()
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

fn build_meta(
    exchange: &str,
    symbol: &str,
    interval: &str,
    candles: &[Candle],
    sha256: &str,
    source: &str,
    fetched_at: &str,
    quality: &QualityCounts,
) -> Result<LabDatasetMeta, String> {
    let first = candles
        .first()
        .map(|c| c.time)
        .ok_or_else(|| "Historial vacío: no hay velas para guardar.".to_string())?;
    let last = candles.last().map(|c| c.time).unwrap_or(first);
    let short = sha256
        .get(..8)
        .ok_or_else(|| "No se pudo calcular el id del dataset (sha256 incompleto).".to_string())?;
    let id = format!("{exchange}-{symbol}-{interval}-{first}-{last}-{short}");
    Ok(LabDatasetMeta {
        schema_version: SCHEMA_VERSION,
        id,
        exchange: exchange.to_string(),
        symbol: symbol.to_string(),
        interval: interval.to_string(),
        kind: "spot".to_string(),
        from: first,
        to: last,
        bars: candles.len(),
        first,
        last,
        sha256: sha256.to_string(),
        source: source.to_string(),
        fetched_at: fetched_at.to_string(),
        quality: LabQuality {
            gaps: quality.gaps,
            duplicates: quality.duplicates,
            dropped: quality.dropped,
            gaps_policy: GAPS_POLICY.to_string(),
            closed_only: true,
        },
    })
}

// ---- almacenamiento ---------------------------------------------------------------------

fn now_secs() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

fn data_dir() -> Result<PathBuf, String> {
    crate::bridge::app_data_dir()
        .ok_or_else(|| "No se pudo resolver la carpeta de datos de la app.".to_string())
}

fn exchange_slug(input: &str) -> Option<&'static str> {
    match input.trim().to_ascii_lowercase().as_str() {
        "binance" => Some("binance"),
        "bybit" => Some("bybit"),
        _ => None,
    }
}

fn validate_symbol(input: &str) -> Result<String, String> {
    let trimmed = input.trim();
    if trimmed.is_empty() {
        return Err("Símbolo no válido: está vacío.".to_string());
    }
    if !trimmed
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'))
    {
        return Err(format!(
            "Símbolo no válido: {trimmed}. Usa solo letras, números, punto, guion o guion bajo."
        ));
    }
    if trimmed.len() > 24 {
        return Err("Símbolo no válido: supera 24 caracteres.".to_string());
    }
    if trimmed == "." || trimmed == ".." {
        return Err("Símbolo no válido: no puede ser un nombre de ruta.".to_string());
    }
    Ok(trimmed.to_ascii_uppercase())
}

fn sanitize_symbol(input: &str) -> String {
    input
        .trim()
        .to_ascii_uppercase()
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-') {
                c
            } else {
                '_'
            }
        })
        .collect()
}

fn dataset_paths(
    data_dir: &Path,
    exchange: &str,
    symbol: &str,
    interval: &str,
) -> Result<(PathBuf, PathBuf), String> {
    let exch = exchange_slug(exchange)
        .ok_or_else(|| format!("Exchange no válido para el Laboratorio: {exchange}"))?;
    let sym = sanitize_symbol(symbol);
    if sym.is_empty() || sym == "." || sym == ".." {
        return Err("Símbolo no válido para la ruta del historial.".to_string());
    }
    let interval_ok = crate::exchanges::interval_seconds(interval).is_some()
        && if exch == "binance" {
            crate::exchanges::binance_interval(interval).is_some()
        } else {
            crate::exchanges::bybit_interval(interval).is_some()
        };
    if !interval_ok {
        return Err(format!("Intervalo no válido para el Laboratorio: {interval}"));
    }
    let dir = data_dir
        .join("lab")
        .join("history")
        .join(exch)
        .join(&sym);
    Ok((
        dir.join(format!("{interval}.ndjson")),
        dir.join(format!("{interval}.meta.json")),
    ))
}

fn registry_path(data_dir: &Path) -> PathBuf {
    data_dir.join("lab").join("registry.json")
}

fn read_registry(data_dir: &Path) -> Result<LabRegistry, String> {
    let path = registry_path(data_dir);
    match fs::read(&path) {
        Ok(bytes) => serde_json::from_slice::<LabRegistry>(&bytes)
            .map_err(|e| format!("El registro del Laboratorio está dañado: {e}")),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(LabRegistry {
            schema_version: SCHEMA_VERSION,
            datasets: Vec::new(),
        }),
        Err(e) => Err(format!("No se pudo leer el registro del Laboratorio: {e}")),
    }
}

fn upsert_registry(data_dir: &Path, meta: &LabDatasetMeta) -> Result<(), String> {
    let mut registry = read_registry(data_dir)?;
    registry.schema_version = SCHEMA_VERSION;
    let same = |d: &LabDatasetMeta| {
        d.exchange.eq_ignore_ascii_case(&meta.exchange)
            && d.symbol.eq_ignore_ascii_case(&meta.symbol)
            && d.interval.eq_ignore_ascii_case(&meta.interval)
    };
    if let Some(existing) = registry.datasets.iter_mut().find(|d| same(d)) {
        *existing = meta.clone();
    } else {
        registry.datasets.push(meta.clone());
    }
    let bytes = serde_json::to_vec_pretty(&registry)
        .map_err(|e| format!("No se pudo serializar el registro del Laboratorio: {e}"))?;
    write_atomic(&registry_path(data_dir), &bytes)
}

fn experiments_dir(data_dir: &Path) -> PathBuf {
    data_dir.join("lab").join("experiments")
}

fn validate_experiment_id(raw: &str) -> Result<String, String> {
    let id = raw.trim();
    if id.is_empty()
        || id.len() > 80
        || !id
            .chars()
            .all(|ch| ch.is_ascii_alphanumeric() || ch == '-' || ch == '_')
    {
        return Err("Id de experimento no válido.".to_string());
    }
    Ok(id.to_string())
}

fn experiment_path(data_dir: &Path, id: &str) -> Result<PathBuf, String> {
    Ok(experiments_dir(data_dir).join(format!("{}.json", validate_experiment_id(id)?)))
}

fn save_experiment_in(data_dir: &Path, record: &serde_json::Value) -> Result<(), String> {
    let id = record
        .get("id")
        .and_then(|value| value.as_str())
        .ok_or_else(|| "El experimento debe incluir 'id'.".to_string())?;
    let path = experiment_path(data_dir, id)?;
    let bytes = serde_json::to_vec_pretty(record)
        .map_err(|e| format!("No se pudo serializar el experimento: {e}"))?;
    write_atomic(&path, &bytes)
}

fn list_experiments_in(data_dir: &Path) -> Result<Vec<serde_json::Value>, String> {
    let dir = experiments_dir(data_dir);
    if !dir.exists() {
        return Ok(Vec::new());
    }
    let entries = fs::read_dir(&dir)
        .map_err(|e| format!("No se pudo leer la carpeta de experimentos: {e}"))?;
    let mut out = Vec::new();
    for entry in entries {
        let entry = entry.map_err(|e| format!("No se pudo leer un experimento: {e}"))?;
        let path = entry.path();
        if path.extension().and_then(|ext| ext.to_str()) != Some("json") {
            continue;
        }
        let Ok(content) = fs::read_to_string(&path) else {
            continue;
        };
        if let Ok(value) = serde_json::from_str::<serde_json::Value>(&content) {
            if value.is_object() {
                out.push(value);
            }
        }
    }
    out.sort_by(|a, b| {
        let av = a.get("updatedAt").and_then(|v| v.as_str()).unwrap_or("");
        let bv = b.get("updatedAt").and_then(|v| v.as_str()).unwrap_or("");
        bv.cmp(av)
    });
    Ok(out)
}

fn delete_experiment_in(data_dir: &Path, id: &str) -> Result<(), String> {
    let path = experiment_path(data_dir, id)?;
    match fs::remove_file(&path) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(format!("No se pudo borrar el experimento: {e}")),
    }
}

const MAX_IMPORTED_EXPERIMENT_BYTES: u64 = 4 * 1024 * 1024;

#[derive(Debug, Default, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LabImportSummary {
    pub added: usize,
    pub updated: usize,
    pub skipped: usize,
    pub invalid: usize,
    pub total: usize,
}

fn revealed_at(value: &serde_json::Value) -> Option<&str> {
    value
        .get("oos")
        .and_then(|oos| oos.get("revealedAt"))
        .and_then(|v| v.as_str())
        .filter(|text| !text.is_empty())
}

fn import_dir_with_experiments(source_dir: &Path) -> PathBuf {
    let has_json = |dir: &Path| {
        fs::read_dir(dir)
            .map(|entries| {
                entries
                    .filter_map(|entry| entry.ok())
                    .any(|entry| entry.path().extension().and_then(|ext| ext.to_str()) == Some("json"))
            })
            .unwrap_or(false)
    };
    if has_json(source_dir) {
        return source_dir.to_path_buf();
    }
    for candidate in [
        source_dir.join("experiments"),
        source_dir.join("lab").join("experiments"),
    ] {
        if candidate.is_dir() && has_json(&candidate) {
            return candidate;
        }
    }
    source_dir.to_path_buf()
}

fn should_replace_experiment(local: &serde_json::Value, incoming: &serde_json::Value) -> bool {
    let local_revealed = revealed_at(local).is_some();
    let incoming_revealed = revealed_at(incoming).is_some();
    if local_revealed && !incoming_revealed {
        return false;
    }
    if incoming_revealed && !local_revealed {
        return true;
    }
    let local_at = local.get("updatedAt").and_then(|v| v.as_str()).unwrap_or("");
    let incoming_at = incoming.get("updatedAt").and_then(|v| v.as_str()).unwrap_or("");
    incoming_at > local_at
}

fn import_experiments_in(data_dir: &Path, source_dir: &Path) -> Result<LabImportSummary, String> {
    if !source_dir.is_dir() {
        return Err(format!(
            "La carpeta no existe o no es un directorio: {}",
            source_dir.display()
        ));
    }
    let scan_dir = import_dir_with_experiments(source_dir);
    let entries = fs::read_dir(&scan_dir).map_err(|e| {
        format!(
            "No se pudo leer la carpeta {}: {e}",
            scan_dir.display()
        )
    })?;
    let mut summary = LabImportSummary::default();
    for entry in entries {
        let entry = entry.map_err(|e| format!("No se pudo leer un archivo de la carpeta: {e}"))?;
        let path = entry.path();
        if !path.is_file() || path.extension().and_then(|ext| ext.to_str()) != Some("json") {
            continue;
        }
        summary.total += 1;
        let Ok(metadata) = fs::metadata(&path) else {
            summary.invalid += 1;
            continue;
        };
        if metadata.len() > MAX_IMPORTED_EXPERIMENT_BYTES {
            summary.invalid += 1;
            continue;
        }
        let Ok(content) = fs::read_to_string(&path) else {
            summary.invalid += 1;
            continue;
        };
        let Ok(incoming) = serde_json::from_str::<serde_json::Value>(&content) else {
            summary.invalid += 1;
            continue;
        };
        let valid = incoming.get("schemaVersion").and_then(|v| v.as_u64()) == Some(1)
            && incoming.get("inputHash").and_then(|v| v.as_str()).is_some();
        let Some(id) = incoming.get("id").and_then(|v| v.as_str()) else {
            summary.invalid += 1;
            continue;
        };
        let Ok(target) = experiment_path(data_dir, id) else {
            summary.invalid += 1;
            continue;
        };
        if !valid {
            summary.invalid += 1;
            continue;
        }
        let existing = fs::read_to_string(&target)
            .ok()
            .and_then(|text| serde_json::from_str::<serde_json::Value>(&text).ok());
        match existing {
            None => {
                save_experiment_in(data_dir, &incoming)?;
                summary.added += 1;
            }
            Some(local) if should_replace_experiment(&local, &incoming) => {
                save_experiment_in(data_dir, &incoming)?;
                summary.updated += 1;
            }
            Some(_) => {
                summary.skipped += 1;
            }
        }
    }
    Ok(summary)
}

fn write_atomic(path: &Path, bytes: &[u8]) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("No se pudo crear la carpeta {}: {e}", parent.display()))?;
    }
    let mut tmp_name = path
        .file_name()
        .ok_or_else(|| format!("Ruta de archivo no válida: {}", path.display()))?
        .to_os_string();
    tmp_name.push(".tmp");
    let tmp = path.with_file_name(tmp_name);
    {
        let mut file = fs::File::create(&tmp)
            .map_err(|e| format!("No se pudo abrir el archivo temporal: {e}"))?;
        file.write_all(bytes)
            .map_err(|e| format!("No se pudo escribir el archivo temporal: {e}"))?;
        file.sync_all()
            .map_err(|e| format!("No se pudo sincronizar el archivo temporal: {e}"))?;
    }
    fs::rename(&tmp, path)
        .map_err(|e| format!("No se pudo reemplazar {}: {e}", path.display()))
}

fn save_dataset(data_dir: &Path, meta: &LabDatasetMeta, ndjson: &[u8]) -> Result<(), String> {
    let (ndjson_path, meta_path) =
        dataset_paths(data_dir, &meta.exchange, &meta.symbol, &meta.interval)?;
    write_atomic(&ndjson_path, ndjson)?;
    let meta_bytes = serde_json::to_vec_pretty(meta)
        .map_err(|e| format!("No se pudo serializar la meta del dataset: {e}"))?;
    write_atomic(&meta_path, &meta_bytes)?;
    upsert_registry(data_dir, meta)
}

fn list_in(data_dir: &Path) -> Result<Vec<LabDatasetMeta>, String> {
    let mut datasets = read_registry(data_dir)?.datasets;
    datasets.sort_by(|a, b| b.last.cmp(&a.last).then_with(|| a.id.cmp(&b.id)));
    Ok(datasets)
}

fn read_in(data_dir: &Path, id: &str) -> Result<LabBars, String> {
    let registry = read_registry(data_dir)?;
    let meta = registry
        .datasets
        .iter()
        .find(|d| d.id == id)
        .cloned()
        .ok_or_else(|| format!("Dataset no encontrado: {id}"))?;
    let (ndjson_path, _) = dataset_paths(data_dir, &meta.exchange, &meta.symbol, &meta.interval)?;
    let bytes = fs::read(&ndjson_path)
        .map_err(|e| format!("No se pudo leer el archivo de historial: {e}"))?;
    let actual = sha256_hex(&bytes);
    if !actual.eq_ignore_ascii_case(&meta.sha256) {
        return Err("El archivo de historial está dañado (sha256 no coincide).".to_string());
    }
    let bars = parse_ndjson(&bytes)?;
    let mut t = Vec::with_capacity(bars.len());
    let mut o = Vec::with_capacity(bars.len());
    let mut h = Vec::with_capacity(bars.len());
    let mut l = Vec::with_capacity(bars.len());
    let mut c = Vec::with_capacity(bars.len());
    let mut v = Vec::with_capacity(bars.len());
    for bar in bars {
        t.push(bar.t);
        o.push(bar.o);
        h.push(bar.h);
        l.push(bar.l);
        c.push(bar.c);
        v.push(bar.v);
    }
    Ok(LabBars {
        meta,
        t,
        o,
        h,
        l,
        c,
        v,
    })
}

// ---- tests ------------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU64, Ordering};

    struct TempDir(PathBuf);

    impl TempDir {
        fn new(tag: &str) -> Self {
            static COUNTER: AtomicU64 = AtomicU64::new(0);
            let n = COUNTER.fetch_add(1, Ordering::SeqCst);
            let nanos = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or(0);
            let dir = std::env::temp_dir().join(format!(
                "wata-lab-{tag}-{}-{nanos}-{n}",
                std::process::id()
            ));
            fs::create_dir_all(&dir).expect("crear carpeta temporal");
            TempDir(dir)
        }

        fn path(&self) -> &Path {
            &self.0
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn candle_at(time: i64, base: f64) -> Candle {
        Candle {
            time,
            open: base,
            high: base + 1.0,
            low: base - 1.0,
            close: base + 0.5,
            volume: 10.0,
        }
    }

    fn make_candles(last_time: i64, count: usize, step: i64) -> Vec<Candle> {
        (0..count)
            .map(|i| {
                let offset = step * (count as i64 - 1 - i as i64);
                candle_at(last_time - offset, 100.0)
            })
            .collect()
    }

    fn save_sample(
        dir: &Path,
        exchange: &str,
        symbol: &str,
        interval: &str,
        last_time: i64,
        count: usize,
    ) -> LabDatasetMeta {
        let step = crate::exchanges::interval_seconds(interval).unwrap() as i64;
        let candles = make_candles(last_time, count, step);
        let ndjson = candles_to_ndjson(&candles).unwrap();
        let sha = sha256_hex(ndjson.as_bytes());
        let quality = QualityCounts::default();
        let meta = build_meta(
            exchange,
            symbol,
            interval,
            &candles,
            &sha,
            "test",
            "2026-12-22T10:15:00Z",
            &quality,
        )
        .unwrap();
        save_dataset(dir, &meta, ndjson.as_bytes()).unwrap();
        meta
    }

    #[test]
    fn sanitizes_and_validates_symbols() {
        assert_eq!(sanitize_symbol(" btc/usdt "), "BTC_USDT");
        assert_eq!(sanitize_symbol("eth-usd"), "ETH-USD");
        assert_eq!(sanitize_symbol("brk.b"), "BRK.B");
        assert_eq!(sanitize_symbol("a_b:c"), "A_B_C");
        assert_eq!(sanitize_symbol("sol/usd "), "SOL_USD");

        assert_eq!(validate_symbol(" btcusdt ").unwrap(), "BTCUSDT");
        assert_eq!(validate_symbol("1000PEPE-USDT").unwrap(), "1000PEPE-USDT");
        assert!(validate_symbol("").is_err());
        assert!(validate_symbol("   ").is_err());
        assert!(validate_symbol("BTC/USDT").is_err());
        assert!(validate_symbol("..").is_err());
        assert!(validate_symbol(&"A".repeat(25)).is_err());
        assert!(validate_symbol(&"A".repeat(24)).is_ok());
    }

    #[test]
    fn recognizes_only_binance_and_bybit() {
        assert_eq!(exchange_slug("binance"), Some("binance"));
        assert_eq!(exchange_slug(" ByBit "), Some("bybit"));
        assert_eq!(exchange_slug("coinbase"), None);
        assert_eq!(exchange_slug(""), None);
    }

    #[test]
    fn drops_open_candles() {
        let step = 3600i64;
        let now = 1_700_000_000i64;
        let current_open = now.div_euclid(step) * step;
        let mut raw: Vec<Candle> = (0..35)
            .map(|i| candle_at(current_open - step * (35 - i), 100.0))
            .collect();
        raw.push(candle_at(current_open, 100.0));
        raw.push(candle_at(current_open + step, 100.0));

        let (candles, quality) = process_candles(raw, step, 100, now);
        assert_eq!(quality.dropped, 2);
        assert_eq!(candles.len(), 35);
        assert!(candles.iter().all(|c| c.time + step <= now));
        assert_eq!(candles.last().unwrap().time, current_open - step);
    }

    #[test]
    fn drops_invalid_ohlc_and_volume() {
        let step = 3600i64;
        let now = 1_700_000_000i64;
        let base = now.div_euclid(step) * step - step * 40;
        let mut raw: Vec<Candle> = (0..5).map(|i| candle_at(base + step * i, 100.0)).collect();
        let mut bad_high = candle_at(base + step * 5, 100.0);
        bad_high.high = 100.1; // high < close
        let mut bad_low = candle_at(base + step * 6, 100.0);
        bad_low.low = 105.0; // low > open
        let mut negative = candle_at(base + step * 7, 100.0);
        negative.open = -1.0;
        let mut nan_price = candle_at(base + step * 8, 100.0);
        nan_price.close = f64::NAN;
        let mut bad_volume = candle_at(base + step * 9, 100.0);
        bad_volume.volume = -0.5;
        raw.extend([bad_high, bad_low, negative, nan_price, bad_volume]);

        let (candles, quality) = process_candles(raw, step, 100, now);
        assert_eq!(candles.len(), 5);
        assert_eq!(quality.dropped, 5);
        assert!(candles.iter().all(|c| c.open > 0.0 && c.volume >= 0.0));
    }

    #[test]
    fn counts_and_removes_duplicates() {
        let step = 3600i64;
        let now = 1_700_000_000i64;
        let current_open = now.div_euclid(step) * step;
        let base = current_open - step * 33;
        let mut raw: Vec<Candle> = (0..32).map(|i| candle_at(base + step * i, 100.0)).collect();
        raw.push(raw[5].clone());
        raw.push(raw[31].clone());
        raw.reverse();

        let (candles, quality) = process_candles(raw, step, 100, now);
        assert_eq!(quality.duplicates, 2);
        assert_eq!(quality.dropped, 0);
        assert_eq!(quality.gaps, 0);
        assert_eq!(candles.len(), 32);
        assert!(candles.windows(2).all(|pair| pair[0].time < pair[1].time));
    }

    #[test]
    fn truncates_to_desired_last_bars() {
        let step = 3600i64;
        let now = 1_700_000_000i64;
        let current_open = now.div_euclid(step) * step;
        let base = current_open - step * 45;
        let raw: Vec<Candle> = (0..40).map(|i| candle_at(base + step * i, 100.0)).collect();
        let (candles, quality) = process_candles(raw, step, 35, now);
        assert_eq!(candles.len(), 35);
        assert_eq!(quality.gaps, 0);
        assert_eq!(candles.last().unwrap().time, base + step * 39);
    }

    #[test]
    fn counts_gaps() {
        let step = 3600i64;
        assert_eq!(gaps_between(0, step, step), 0);
        assert_eq!(gaps_between(0, 2 * step, step), 1);
        assert_eq!(gaps_between(0, 3 * step, step), 2);
        assert_eq!(gaps_between(0, 2 * step + 500, step), 1);
        assert_eq!(gaps_between(step, 0, step), 0);

        let now = 1_700_000_000i64;
        let current_open = now.div_euclid(step) * step;
        let base = current_open - step * 40;
        // 35 huecos de 40 posibles: se omiten las velas 10 y 11 → 2 velas huecas.
        let raw: Vec<Candle> = (0..40)
            .filter(|i| *i != 10 && *i != 11)
            .map(|i| candle_at(base + step * i, 100.0))
            .collect();
        let (candles, quality) = process_candles(raw, step, 100, now);
        assert_eq!(candles.len(), 38);
        assert_eq!(quality.gaps, 2);
    }

    #[test]
    fn rejects_gaps_and_insufficient_history() {
        let step = 3600i64;
        let now = 1_700_000_000i64;
        let current_open = now.div_euclid(step) * step;

        let base = current_open - step * 40;
        let with_gap: Vec<Candle> = (0..40)
            .filter(|i| *i != 20)
            .map(|i| candle_at(base + step * i, 100.0))
            .collect();
        let err = prepare_candles(with_gap, step, 100, now, "BTCUSDT", "1h").unwrap_err();
        assert_eq!(
            err,
            "El historial de BTCUSDT 1h tiene 1 velas huecas; el Laboratorio no admite datasets con huecos."
        );

        let few: Vec<Candle> = (0..29)
            .map(|i| candle_at(current_open - step * (30 - i), 100.0))
            .collect();
        let err = prepare_candles(few, step, 100, now, "BTCUSDT", "1h").unwrap_err();
        assert_eq!(
            err,
            "Historial insuficiente: 29 velas cerradas; se necesitan al menos 30."
        );

        let ok: Vec<Candle> = (0..30)
            .map(|i| candle_at(current_open - step * (30 - i), 100.0))
            .collect();
        let (candles, quality) = prepare_candles(ok, step, 100, now, "BTCUSDT", "1h").unwrap();
        assert_eq!(candles.len(), 30);
        assert_eq!(quality.gaps, 0);
    }

    #[test]
    fn ndjson_is_canonical_and_sha256_is_stable() {
        let candles = vec![
            Candle {
                time: 1_700_000_000,
                open: 1.0,
                high: 2.0,
                low: 0.5,
                close: 1.5,
                volume: 10.0,
            },
            Candle {
                time: 1_700_003_600,
                open: 1.5,
                high: 2.5,
                low: 1.0,
                close: 2.0,
                volume: 12.5,
            },
        ];
        let ndjson = candles_to_ndjson(&candles).unwrap();
        assert_eq!(
            ndjson,
            "{\"t\":1700000000,\"o\":1.0,\"h\":2.0,\"l\":0.5,\"c\":1.5,\"v\":10.0}\n{\"t\":1700003600,\"o\":1.5,\"h\":2.5,\"l\":1.0,\"c\":2.0,\"v\":12.5}\n"
        );
        let a = sha256_hex(ndjson.as_bytes());
        let b = sha256_hex(ndjson.as_bytes());
        assert_eq!(a, b);
        assert_eq!(a.len(), 64);
        assert_eq!(
            sha256_hex(b"abc"),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );

        let bars = parse_ndjson(ndjson.as_bytes()).unwrap();
        assert_eq!(
            bars,
            vec![
                NdjsonBar {
                    t: 1_700_000_000,
                    o: 1.0,
                    h: 2.0,
                    l: 0.5,
                    c: 1.5,
                    v: 10.0,
                },
                NdjsonBar {
                    t: 1_700_003_600,
                    o: 1.5,
                    h: 2.5,
                    l: 1.0,
                    c: 2.0,
                    v: 12.5,
                },
            ]
        );
    }

    #[test]
    fn registry_roundtrip_and_read() {
        let dir = TempDir::new("registry");
        let step = 3600i64;
        let now = now_secs();
        let last_closed = now.div_euclid(step) * step - step;
        let candles = make_candles(last_closed, 35, step);
        let ndjson = candles_to_ndjson(&candles).unwrap();
        let sha = sha256_hex(ndjson.as_bytes());
        let quality = QualityCounts::default();
        let meta = build_meta(
            "binance",
            "BTCUSDT",
            "1h",
            &candles,
            &sha,
            "binance /api/v3/klines",
            "2026-12-22T10:15:00Z",
            &quality,
        )
        .unwrap();
        save_dataset(dir.path(), &meta, ndjson.as_bytes()).unwrap();

        let first = candles.first().unwrap().time;
        let last = candles.last().unwrap().time;
        assert_eq!(
            meta.id,
            format!("binance-BTCUSDT-1h-{first}-{last}-{}", &sha[..8])
        );
        assert_eq!(meta.from, first);
        assert_eq!(meta.to, last);
        assert_eq!(meta.bars, 35);
        assert_eq!(meta.kind, "spot");
        assert_eq!(meta.quality.gaps_policy, "reject");
        assert!(meta.quality.closed_only);

        let listed = list_in(dir.path()).unwrap();
        assert_eq!(listed, vec![meta.clone()]);

        let bars = read_in(dir.path(), &meta.id).unwrap();
        assert_eq!(bars.meta, meta);
        assert_eq!(bars.t.len(), 35);
        assert_eq!(bars.t[0], first);
        assert_eq!(bars.t[34], last);
        assert_eq!(bars.o[0], candles[0].open);
        assert_eq!(bars.h[0], candles[0].high);
        assert_eq!(bars.l[0], candles[0].low);
        assert_eq!(bars.c[34], candles[34].close);
        assert_eq!(bars.v[10], 10.0);

        let ndjson_path = dir
            .path()
            .join("lab")
            .join("history")
            .join("binance")
            .join("BTCUSDT")
            .join("1h.ndjson");
        assert!(ndjson_path.exists());
        assert!(fs::read_to_string(&ndjson_path).unwrap() == ndjson);
        assert!(dir
            .path()
            .join("lab")
            .join("history")
            .join("binance")
            .join("BTCUSDT")
            .join("1h.meta.json")
            .exists());

        let reg_path = dir.path().join("lab").join("registry.json");
        let reg: serde_json::Value =
            serde_json::from_slice(&fs::read(&reg_path).unwrap()).unwrap();
        assert_eq!(reg["schemaVersion"], 1);
        assert_eq!(reg["datasets"][0]["id"], meta.id.as_str());
        assert_eq!(reg["datasets"][0]["schemaVersion"], 1);
        assert_eq!(reg["datasets"][0]["fetchedAt"], "2026-12-22T10:15:00Z");
        assert_eq!(reg["datasets"][0]["quality"]["gaps"], 0);
        assert_eq!(reg["datasets"][0]["quality"]["duplicates"], 0);
        assert_eq!(reg["datasets"][0]["quality"]["dropped"], 0);
        assert_eq!(reg["datasets"][0]["quality"]["gapsPolicy"], "reject");
        assert_eq!(reg["datasets"][0]["quality"]["closedOnly"], true);
    }

    #[test]
    fn registry_replaces_same_dataset_and_sorts_by_last_desc() {
        let dir = TempDir::new("replace");
        let a = save_sample(dir.path(), "binance", "BTCUSDT", "1h", 1_700_000_000, 35);
        assert_eq!(list_in(dir.path()).unwrap().len(), 1);

        let b = save_sample(dir.path(), "binance", "BTCUSDT", "1h", 1_700_100_000, 35);
        assert_ne!(a.id, b.id);
        let listed = list_in(dir.path()).unwrap();
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0], b);

        let c = save_sample(dir.path(), "bybit", "ETHUSDT", "1h", 1_700_200_000, 35);
        let listed = list_in(dir.path()).unwrap();
        assert_eq!(listed.len(), 2);
        assert_eq!(listed[0], c);
        assert_eq!(listed[1], b);

        let d = save_sample(dir.path(), "bybit", "ETHUSDT", "1h", 1_700_050_000, 35);
        let listed = list_in(dir.path()).unwrap();
        assert_eq!(listed.len(), 2);
        assert_eq!(listed[0], b);
        assert_eq!(listed[1], d);
    }

    #[test]
    fn read_rejects_missing_and_damaged() {
        let dir = TempDir::new("damage");
        let meta = save_sample(dir.path(), "binance", "BTCUSDT", "1h", 1_700_000_000, 35);

        let err = read_in(dir.path(), "no-existe").unwrap_err();
        assert_eq!(err, "Dataset no encontrado: no-existe");

        let path = dir
            .path()
            .join("lab")
            .join("history")
            .join("binance")
            .join("BTCUSDT")
            .join("1h.ndjson");
        let mut bytes = fs::read(&path).unwrap();
        bytes[0] = b'x';
        fs::write(&path, bytes).unwrap();
        let err = read_in(dir.path(), &meta.id).unwrap_err();
        assert_eq!(
            err,
            "El archivo de historial está dañado (sha256 no coincide)."
        );
    }

    #[test]
    fn list_returns_empty_without_registry() {
        let dir = TempDir::new("empty");
        assert!(list_in(dir.path()).unwrap().is_empty());
    }

    #[test]
    fn experiments_roundtrip_save_list_and_delete() {
        let dir = TempDir::new("experiments");
        assert!(list_experiments_in(dir.path()).unwrap().is_empty());

        let first = serde_json::json!({
            "id": "a".repeat(64),
            "updatedAt": "2026-12-23T10:00:00.000Z",
            "is": { "metrics": { "returnPct": 1.5 } }
        });
        let second = serde_json::json!({
            "id": "b".repeat(64),
            "updatedAt": "2026-12-23T11:00:00.000Z"
        });
        save_experiment_in(dir.path(), &first).unwrap();
        save_experiment_in(dir.path(), &second).unwrap();
        let listed = list_experiments_in(dir.path()).unwrap();
        assert_eq!(listed.len(), 2);
        assert_eq!(listed[0]["updatedAt"], "2026-12-23T11:00:00.000Z");

        let path = experiment_path(dir.path(), &"a".repeat(64)).unwrap();
        assert!(path.exists());
        delete_experiment_in(dir.path(), &"a".repeat(64)).unwrap();
        assert!(!path.exists());
        assert_eq!(list_experiments_in(dir.path()).unwrap().len(), 1);
        // Borrar dos veces no es un error.
        delete_experiment_in(dir.path(), &"a".repeat(64)).unwrap();
    }

    #[test]
    fn experiments_reject_unsafe_ids_and_missing_id() {
        let dir = TempDir::new("experiments-id");
        let bad = serde_json::json!({ "id": "../escape" });
        assert_eq!(
            save_experiment_in(dir.path(), &bad).unwrap_err(),
            "Id de experimento no válido."
        );
        let missing = serde_json::json!({ "updatedAt": "2026-12-23T10:00:00.000Z" });
        assert_eq!(
            save_experiment_in(dir.path(), &missing).unwrap_err(),
            "El experimento debe incluir 'id'."
        );
        assert_eq!(
            delete_experiment_in(dir.path(), "../escape").unwrap_err(),
            "Id de experimento no válido."
        );
        assert!(validate_experiment_id("sweep-abc_123").is_ok());
        assert!(validate_experiment_id(&"a".repeat(81)).is_err());
    }

    fn experiment_fixture(id: &str, updated_at: &str, revealed_at: Option<&str>) -> serde_json::Value {
        serde_json::json!({
            "schemaVersion": 1,
            "id": id,
            "updatedAt": updated_at,
            "inputHash": id,
            "is": { "metrics": { "returnPct": 2.0 } },
            "oos": { "revealedAt": revealed_at }
        })
    }

    #[test]
    fn import_merges_remote_experiments_without_losing_revealed_oos() {
        let local = TempDir::new("import-local");
        let remote = TempDir::new("import-remote");
        let id_new = "1".repeat(64);
        let id_newer = "2".repeat(64);
        let id_local_oos = "3".repeat(64);
        let id_remote_oos = "4".repeat(64);

        fs::create_dir_all(experiments_dir(local.path())).unwrap();
        save_experiment_in(
            local.path(),
            &experiment_fixture(&id_newer, "2026-12-23T10:00:00.000Z", None),
        )
        .unwrap();
        save_experiment_in(
            local.path(),
            &experiment_fixture(
                &id_local_oos,
                "2026-12-23T10:00:00.000Z",
                Some("2026-12-23T10:00:00.000Z"),
            ),
        )
        .unwrap();
        save_experiment_in(
            local.path(),
            &experiment_fixture(&id_remote_oos, "2026-12-23T10:00:00.000Z", None),
        )
        .unwrap();

        fs::write(
            remote.path().join("new.json"),
            experiment_fixture(&id_new, "2026-12-23T11:00:00.000Z", None).to_string(),
        )
        .unwrap();
        fs::write(
            remote.path().join("newer.json"),
            experiment_fixture(&id_newer, "2026-12-23T11:00:00.000Z", None).to_string(),
        )
        .unwrap();
        fs::write(
            remote.path().join("local-oos.json"),
            experiment_fixture(&id_local_oos, "2026-12-23T12:00:00.000Z", None).to_string(),
        )
        .unwrap();
        fs::write(
            remote.path().join("remote-oos.json"),
            experiment_fixture(
                &id_remote_oos,
                "2026-12-23T09:00:00.000Z",
                Some("2026-12-23T09:00:00.000Z"),
            )
            .to_string(),
        )
        .unwrap();
        fs::write(remote.path().join("broken.json"), "{ no es json").unwrap();
        fs::write(
            remote.path().join("missing-id.json"),
            serde_json::json!({ "schemaVersion": 1, "inputHash": "x" }).to_string(),
        )
        .unwrap();

        let summary = import_experiments_in(local.path(), remote.path()).unwrap();
        assert_eq!(summary.added, 1);
        assert_eq!(summary.updated, 2);
        assert_eq!(summary.skipped, 1);
        assert_eq!(summary.invalid, 2);
        assert_eq!(summary.total, 6);

        let listed = list_experiments_in(local.path()).unwrap();
        assert_eq!(listed.len(), 4);
        let local_oos = listed
            .iter()
            .find(|value| value["id"] == id_local_oos)
            .unwrap();
        assert_eq!(local_oos["oos"]["revealedAt"], "2026-12-23T10:00:00.000Z");
        let remote_oos = listed
            .iter()
            .find(|value| value["id"] == id_remote_oos)
            .unwrap();
        assert_eq!(remote_oos["oos"]["revealedAt"], "2026-12-23T09:00:00.000Z");
    }

    #[test]
    fn import_finds_nested_experiments_folder_and_rejects_missing() {
        let local = TempDir::new("import-nested-local");
        let remote = TempDir::new("import-nested-remote");
        let nested = remote.path().join("lab").join("experiments");
        fs::create_dir_all(&nested).unwrap();
        fs::write(
            nested.join("x.json"),
            experiment_fixture(&"9".repeat(64), "2026-12-23T11:00:00.000Z", None).to_string(),
        )
        .unwrap();
        let summary = import_experiments_in(local.path(), remote.path()).unwrap();
        assert_eq!(summary.added, 1);
        assert_eq!(summary.total, 1);

        let missing = remote.path().join("no-existe");
        assert!(import_experiments_in(local.path(), &missing).is_err());
    }
}
