// Almacenamiento local — port de server/storage.py de ChartDesk.
// Un único userdata.json en la carpeta de datos de la app, con escritura atómica
// (temporal + sync + rename) y un backup diario (se conservan los 30 últimos).

use crate::models::SaveInfo;
use serde_json::Value;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};
use time::OffsetDateTime;

const MAX_BYTES: usize = 16 * 1024 * 1024;
const MAX_BACKUPS: usize = 30;

pub struct Storage {
    dir: PathBuf,
    state_file: PathBuf,
    backups_dir: PathBuf,
    lock: Mutex<()>,
}

impl Storage {
    pub fn new(dir: PathBuf) -> Result<Self, String> {
        let backups_dir = dir.join("backups");
        fs::create_dir_all(&backups_dir)
            .map_err(|e| format!("No se pudo crear la carpeta de datos: {e}"))?;
        Ok(Self {
            state_file: dir.join("userdata.json"),
            backups_dir,
            dir,
            lock: Mutex::new(()),
        })
    }

    pub fn dir(&self) -> &Path {
        &self.dir
    }

    pub fn state_file(&self) -> &Path {
        &self.state_file
    }

    pub fn load(&self) -> Result<Option<Value>, String> {
        let _guard = self.lock.lock().map_err(|_| "cerrojo envenenado")?;
        match fs::read(&self.state_file) {
            Ok(bytes) => {
                let value: Value = serde_json::from_slice(&bytes)
                    .map_err(|e| format!("userdata.json está dañado: {e}"))?;
                if value.is_object() {
                    Ok(Some(value))
                } else {
                    Err("userdata.json no contiene un objeto válido".into())
                }
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
            Err(e) => Err(format!("No se pudo leer userdata.json: {e}")),
        }
    }

    pub fn save(&self, state: &Value) -> Result<SaveInfo, String> {
        if !state.is_object() {
            return Err("El estado debe ser un objeto JSON".into());
        }
        let bytes = serde_json::to_vec_pretty(state)
            .map_err(|e| format!("No se pudo serializar el estado: {e}"))?;
        if bytes.len() > MAX_BYTES {
            return Err("El estado supera el límite de 16 MB".into());
        }
        let _guard = self.lock.lock().map_err(|_| "cerrojo envenenado")?;
        fs::create_dir_all(&self.dir)
            .map_err(|e| format!("No se pudo crear la carpeta de datos: {e}"))?;
        self.daily_backup()?;
        let tmp = self.dir.join("userdata.json.tmp");
        {
            let mut file = fs::File::create(&tmp)
                .map_err(|e| format!("No se pudo abrir el archivo temporal: {e}"))?;
            file.write_all(&bytes)
                .map_err(|e| format!("No se pudo escribir el estado: {e}"))?;
            file.sync_all()
                .map_err(|e| format!("No se pudo sincronizar el estado: {e}"))?;
        }
        fs::rename(&tmp, &self.state_file)
            .map_err(|e| format!("No se pudo reemplazar userdata.json: {e}"))?;
        let backups = self.backups()?.len();
        Ok(SaveInfo {
            path: self.state_file.to_string_lossy().to_string(),
            bytes: bytes.len() as u64,
            backups,
            saved_at: unix_now(),
        })
    }

    /// Copia userdata.json a backups/userdata-YYYY-MM-DD.json una vez al día y poda a 30.
    fn daily_backup(&self) -> Result<(), String> {
        if !self.state_file.exists() {
            return Ok(());
        }
        let dest = self
            .backups_dir
            .join(format!("userdata-{}.json", today_stamp()));
        if !dest.exists() {
            fs::copy(&self.state_file, &dest)
                .map_err(|e| format!("No se pudo crear el backup diario: {e}"))?;
        }
        let mut list = self.backups()?;
        while list.len() > MAX_BACKUPS {
            let oldest = list.remove(0);
            let _ = fs::remove_file(oldest);
        }
        Ok(())
    }

    pub fn backups(&self) -> Result<Vec<PathBuf>, String> {
        let mut files: Vec<PathBuf> = match fs::read_dir(&self.backups_dir) {
            Ok(entries) => entries
                .filter_map(|e| e.ok().map(|e| e.path()))
                .filter(|p| {
                    p.file_name()
                        .and_then(|n| n.to_str())
                        .map(|n| n.starts_with("userdata-") && n.ends_with(".json"))
                        .unwrap_or(false)
                })
                .collect(),
            Err(_) => Vec::new(),
        };
        files.sort();
        Ok(files)
    }
}

fn today_stamp() -> String {
    let now = OffsetDateTime::now_utc();
    format!(
        "{:04}-{:02}-{:02}",
        now.year(),
        u8::from(now.month()),
        now.day()
    )
}

fn unix_now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "wattatrading-test-{name}-{}",
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn saves_loads_and_creates_daily_backup() {
        let dir = temp_dir("storage");
        let storage = Storage::new(dir.clone()).unwrap();
        assert!(storage.load().unwrap().is_none());

        let first = json!({"version": 1, "cash": 100000});
        let info = storage.save(&first).unwrap();
        assert!(info.bytes > 0);
        assert_eq!(storage.load().unwrap().unwrap()["cash"], 100000);

        // Segundo guardado del día: el backup diario conserva la versión anterior.
        let second = json!({"version": 1, "cash": 99000});
        storage.save(&second).unwrap();
        let backups = storage.backups().unwrap();
        assert_eq!(backups.len(), 1);
        let backed: Value =
            serde_json::from_slice(&fs::read(&backups[0]).unwrap()).unwrap();
        assert_eq!(backed["cash"], 100000);
        assert_eq!(storage.load().unwrap().unwrap()["cash"], 99000);

        // No queda archivo temporal.
        assert!(!dir.join("userdata.json.tmp").exists());
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn rejects_non_object_state() {
        let dir = temp_dir("reject");
        let storage = Storage::new(dir.clone()).unwrap();
        assert!(storage.save(&json!([1, 2, 3])).is_err());
        let _ = fs::remove_dir_all(dir);
    }
}
