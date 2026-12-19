// Caché TTL en memoria — port de server/cache.py de ChartDesk, adaptado a comandos Tauri.
// Cada entrada guarda el último buen cuerpo (serde_json::Value) con su caducidad. Si la
// llamada al proveedor falla, el llamador puede pedir `stale()` y servir el último dato bueno.

use serde_json::Value;
use std::collections::{HashMap, VecDeque};
use std::sync::Mutex;
use std::time::{Duration, Instant};

const MAX_ENTRIES: usize = 400;

struct Entry {
    body: Value,
    stored: Instant,
    expires: Instant,
}

struct Inner {
    entries: HashMap<String, Entry>,
    order: VecDeque<String>,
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
        let Ok(mut inner) = self.inner.lock() else {
            return;
        };
        let now = Instant::now();
        if inner.entries.contains_key(key) {
            inner.order.retain(|k| k != key);
        }
        inner.entries.insert(
            key.to_string(),
            Entry {
                body,
                stored: now,
                expires: now + Duration::from_secs(ttl_secs),
            },
        );
        inner.order.push_back(key.to_string());
        while inner.order.len() > MAX_ENTRIES {
            if let Some(old) = inner.order.pop_front() {
                inner.entries.remove(&old);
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
}
