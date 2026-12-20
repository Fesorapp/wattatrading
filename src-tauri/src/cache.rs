// Caché TTL en memoria — port de server/cache.py de ChartDesk, adaptado a comandos Tauri.
// Cada entrada guarda el último buen cuerpo (serde_json::Value) con su caducidad. Si la
// llamada al proveedor falla, el llamador puede pedir `stale()` y servir el último dato bueno.

use serde_json::Value;
use std::collections::{HashMap, VecDeque};
use std::sync::Mutex;
use std::time::{Duration, Instant};

const MAX_ENTRIES: usize = 400;
/// Presupuesto aproximado de memoria para los cuerpos cacheados.
const MAX_BYTES: usize = 16 * 1024 * 1024;

struct Entry {
    body: Value,
    stored: Instant,
    expires: Instant,
    /// Tamaño aproximado del cuerpo en memoria (ver `estimate_json_bytes`).
    size: usize,
}

struct Inner {
    entries: HashMap<String, Entry>,
    order: VecDeque<String>,
    total_bytes: usize,
}

/// Estimación del espacio que ocupa un `serde_json::Value` ya parseado:
/// cada valor en línea ocupa el tamaño de la enum; cadenas y claves suman su
/// longitud, y arrays/objetos añaden la sobrecarga del contenedor. Sirve para
/// acotar la caché sin serializar cada respuesta.
fn estimate_json_bytes(value: &Value) -> usize {
    let slot = std::mem::size_of::<Value>();
    match value {
        Value::String(text) => slot + text.len(),
        Value::Array(items) => {
            24 + items.iter().map(estimate_json_bytes).sum::<usize>()
        }
        Value::Object(map) => {
            48 + map
                .iter()
                .map(|(key, item)| key.len() + 40 + estimate_json_bytes(item))
                .sum::<usize>()
        }
        _ => slot,
    }
}

pub struct TtlCache {
    inner: Mutex<Inner>,
}

impl TtlCache {
    pub fn new() -> Self {
        Self {
            inner: Mutex::new(Inner {
                entries: HashMap::new(),
                order: VecDeque::new(),
                total_bytes: 0,
            }),
        }
    }

    /// Cuerpo vigente y antigüedad en segundos, si la entrada no ha caducado.
    pub fn get(&self, key: &str) -> Option<(Value, u64)> {
        let inner = self.inner.lock().ok()?;
        let entry = inner.entries.get(key)?;
        if Instant::now() < entry.expires {
            Some((entry.body.clone(), entry.stored.elapsed().as_secs()))
        } else {
            None
        }
    }

    /// Último buen dato guardado, aunque haya caducado (servido como "stale").
    pub fn stale(&self, key: &str) -> Option<(Value, u64)> {
        let inner = self.inner.lock().ok()?;
        let entry = inner.entries.get(key)?;
        Some((entry.body.clone(), entry.stored.elapsed().as_secs()))
    }

    pub fn put(&self, key: &str, ttl_secs: u64, body: Value) {
        let size = estimate_json_bytes(&body);
        // Un cuerpo que por sí solo se come medio presupuesto no se cachea:
        // dejaría sin sitio a las respuestas recientes y pequeñas.
        if size > MAX_BYTES / 2 {
            return;
        }
        let Ok(mut inner) = self.inner.lock() else {
            return;
        };
        let now = Instant::now();
        if let Some(previous) = inner.entries.remove(key) {
            inner.total_bytes = inner.total_bytes.saturating_sub(previous.size);
            inner.order.retain(|k| k != key);
        }
        inner.entries.insert(
            key.to_string(),
            Entry {
                body,
                stored: now,
                expires: now + Duration::from_secs(ttl_secs),
                size,
            },
        );
        inner.order.push_back(key.to_string());
        inner.total_bytes += size;
        while inner.order.len() > MAX_ENTRIES || inner.total_bytes > MAX_BYTES {
            let Some(old) = inner.order.pop_front() else {
                break;
            };
            if old == key {
                break;
            }
            if let Some(entry) = inner.entries.remove(&old) {
                inner.total_bytes = inner.total_bytes.saturating_sub(entry.size);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn caches_and_expires() {
        let cache = TtlCache::new();
        cache.put("k", 60, json!({"a": 1}));
        let (body, age) = cache.get("k").expect("hit");
        assert_eq!(body["a"], 1);
        assert_eq!(age, 0);
        cache.put("short", 0, json!({"b": 2}));
        assert!(cache.get("short").is_none());
        assert!(cache.stale("short").is_some());
    }

    #[test]
    fn enforces_byte_budget() {
        let cache = TtlCache::new();
        let chunk = "x".repeat(128 * 1024);
        for i in 0..400 {
            cache.put(&format!("k{i}"), 60, Value::String(chunk.clone()));
        }
        let inner = cache.inner.lock().expect("lock");
        assert!(inner.total_bytes <= MAX_BYTES, "{}", inner.total_bytes);
        assert!(inner.entries.len() < 400);
        assert!(inner.entries.len() >= 100);
        // La entrada más reciente sobrevive a la poda.
        assert!(inner.entries.contains_key("k399"));
        drop(inner);
        assert!(cache.get("k0").is_none());
    }

    #[test]
    fn skips_oversized_bodies() {
        let cache = TtlCache::new();
        cache.put("huge", 60, Value::String("y".repeat(MAX_BYTES / 2 + 1)));
        assert!(cache.get("huge").is_none());
        cache.put("ok", 60, json!({"a": 1}));
        assert!(cache.get("ok").is_some());
    }
}
