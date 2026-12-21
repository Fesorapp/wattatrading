//! Actualizaciones de la app.
//!
//! - Escritorio: plugin oficial de Tauri (`tauri-plugin-updater`) contra el
//!   manifiesto `latest.json` publicado en cada release de GitHub. Las
//!   actualizaciones van firmadas (minisign) y el plugin las verifica antes
//!   de instalar; en Windows el instalador NSIS cierra la app y la reabre solo.
//! - Android: no existe actualizador oficial fuera de Play Store, así que se
//!   lee `latest-android.json` del mismo release, se descarga el APK a la
//!   caché con progreso, se comprueba su SHA-256 y se abre el instalador del
//!   sistema (el usuario confirma la instalación).

use serde::Serialize;
#[cfg(any(target_os = "android", test))]
use serde::Deserialize;

/// Último manifiesto de Android publicado en cada release de GitHub.
#[cfg(target_os = "android")]
pub const ANDROID_MANIFEST_URL: &str =
    "https://github.com/Fesorapp/wattatrading/releases/latest/download/latest-android.json";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateStatus {
    pub current_version: String,
    pub available: bool,
    pub latest_version: Option<String>,
    /// Mejoras principales de la versión nueva (campo `highlights` del manifiesto).
    pub highlights: Vec<String>,
    pub notes: Option<String>,
    pub pub_date: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallOutcome {
    /// `installing` (escritorio, la app se cierra y se reabre), `started`
    /// (Android abrió el instalador) o `permission_required` (Android pidió
    /// activar «Instalar apps desconocidas»).
    pub status: String,
    pub message: Option<String>,
}

/// Contenido de `latest-android.json`, generado por `scripts/release.mjs`.
#[cfg(any(target_os = "android", test))]
#[cfg_attr(not(target_os = "android"), allow(dead_code))]
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AndroidManifest {
    pub version: String,
    #[serde(default)]
    #[cfg_attr(target_os = "android", allow(dead_code))]
    pub version_code: Option<u32>,
    pub url: String,
    /// Mejoras principales para el aviso de actualización.
    #[serde(default)]
    pub highlights: Vec<String>,
    #[serde(default)]
    pub notes: Option<String>,
    #[serde(default)]
    pub pub_date: Option<String>,
    #[serde(default)]
    pub sha256: Option<String>,
    #[serde(default)]
    pub size: Option<u64>,
}

/// Compara versiones «major.minor.patch» (se ignora un prefijo `v` y los
/// sufijos `-`/`+`) y devuelve verdadero si `latest` es posterior a `current`.
#[cfg(any(target_os = "android", test))]
pub fn version_is_newer(latest: &str, current: &str) -> bool {
    fn parts(v: &str) -> [u64; 3] {
        let trimmed = v.trim().trim_start_matches(['v', 'V']);
        let core = trimmed.split(['-', '+']).next().unwrap_or(trimmed);
        let mut out = [0u64; 3];
        for (i, piece) in core.split('.').take(3).enumerate() {
            out[i] = piece.trim().parse().unwrap_or(0);
        }
        out
    }
    parts(latest) > parts(current)
}

#[tauri::command]
pub async fn update_check(app: tauri::AppHandle) -> Result<UpdateStatus, String> {
    #[cfg(desktop)]
    {
        return desktop::check(&app).await;
    }
    #[cfg(target_os = "android")]
    {
        return android::check(&app).await;
    }
    #[cfg(not(any(desktop, target_os = "android")))]
    {
        let _ = app;
        Err("Las actualizaciones no están disponibles en esta plataforma.".to_string())
    }
}

#[tauri::command]
pub async fn update_install(app: tauri::AppHandle) -> Result<InstallOutcome, String> {
    #[cfg(desktop)]
    {
        return desktop::install(&app).await;
    }
    #[cfg(target_os = "android")]
    {
        return android::install(&app).await;
    }
    #[cfg(not(any(desktop, target_os = "android")))]
    {
        let _ = app;
        Err("Las actualizaciones no están disponibles en esta plataforma.".to_string())
    }
}

#[cfg(desktop)]
mod desktop {
    use super::*;
    use tauri::{AppHandle, Emitter};
    use tauri_plugin_updater::UpdaterExt;

    /// Traduce los errores más habituales del plugin (en inglés) a un motivo claro.
    pub(super) fn describe_update_error(raw: &str) -> String {
        let lower = raw.to_ascii_lowercase();
        if lower.contains("valid release json") {
            "GitHub no devolvió un manifiesto de actualización válido.".to_string()
        } else if lower.contains("dns")
            || lower.contains("connect")
            || lower.contains("timed out")
            || lower.contains("network")
            || lower.contains("sending request")
            || lower.contains("tls")
        {
            "No hay conexión con GitHub para comprobar la actualización.".to_string()
        } else if lower.contains("signature") || lower.contains("minisign") {
            "La firma de la actualización no es válida.".to_string()
        } else {
            raw.to_string()
        }
    }

    /// Lee las mejoras principales (`highlights`) del manifiesto bruto.
    pub(super) fn highlights_from_raw(raw: &serde_json::Value) -> Vec<String> {
        raw.get("highlights")
            .and_then(|value| value.as_array())
            .map(|items| {
                items
                    .iter()
                    .filter_map(|item| item.as_str())
                    .map(str::trim)
                    .filter(|text| !text.is_empty())
                    .map(str::to_string)
                    .collect()
            })
            .unwrap_or_default()
    }

    pub async fn check(app: &AppHandle) -> Result<UpdateStatus, String> {
        let updater = app.updater().map_err(|e| e.to_string())?;
        let update = updater.check().await.map_err(|e| {
            format!(
                "No se pudo comprobar la actualización: {}",
                describe_update_error(&e.to_string())
            )
        })?;
        Ok(match update {
            Some(update) => UpdateStatus {
                current_version: update.current_version.clone(),
                available: true,
                latest_version: Some(update.version.clone()),
                highlights: highlights_from_raw(&update.raw_json),
                notes: update.body.clone(),
                pub_date: update
                    .date
                    .map(|d| d.format(&time::format_description::well_known::Rfc3339).unwrap_or_default()),
            },
            None => UpdateStatus {
                current_version: app.package_info().version.to_string(),
                available: false,
                latest_version: None,
                highlights: Vec::new(),
                notes: None,
                pub_date: None,
            },
        })
    }

    pub async fn install(app: &AppHandle) -> Result<InstallOutcome, String> {
        let updater = app.updater().map_err(|e| e.to_string())?;
        let update = updater
            .check()
            .await
            .map_err(|e| {
                format!(
                    "No se pudo comprobar la actualización: {}",
                    describe_update_error(&e.to_string())
                )
            })?
            .ok_or_else(|| "No hay ninguna actualización disponible.".to_string())?;
        let progress_app = app.clone();
        let finish_app = app.clone();
        update
            .download_and_install(
                move |downloaded, total| {
                    let _ = progress_app.emit(
                        "update-progress",
                        serde_json::json!({ "downloaded": downloaded, "total": total }),
                    );
                },
                move || {
                    let _ = finish_app.emit("update-installing", ());
                },
            )
            .await
            .map_err(|e| {
                format!(
                    "No se pudo instalar la actualización: {}",
                    describe_update_error(&e.to_string())
                )
            })?;
        // En Windows el instalador ya cerró el proceso y reabrirá la app; si la
        // llamada vuelve (otras plataformas), se reinicia para arrancar la nueva.
        app.restart()
    }
}

#[cfg(target_os = "android")]
mod android {
    use super::*;
    use sha2::{Digest, Sha256};
    use std::io::Write;
    use tauri::plugin::PluginHandle;
    use tauri::{AppHandle, Emitter, Manager};

    /// Handle del plugin Kotlin `UpdaterPlugin` (abre el instalador del sistema).
    pub struct InstallerHandle(pub PluginHandle<tauri::Wry>);

    fn http_client(timeout_secs: u64) -> Result<reqwest::Client, String> {
        reqwest::Client::builder()
            .user_agent(format!("WATATRADING/{}", env!("CARGO_PKG_VERSION")))
            .timeout(std::time::Duration::from_secs(timeout_secs))
            .build()
            .map_err(|e| e.to_string())
    }

    pub async fn fetch_manifest() -> Result<AndroidManifest, String> {
        let res = http_client(20)?
            .get(ANDROID_MANIFEST_URL)
            .send()
            .await
            .map_err(|e| format!("No se pudo comprobar la actualización: {e}"))?;
        let status = res.status();
        if !status.is_success() {
            return Err(format!(
                "No se pudo comprobar la actualización (HTTP {}).",
                status.as_u16()
            ));
        }
        res.json::<AndroidManifest>()
            .await
            .map_err(|e| format!("El manifiesto de actualización no es válido: {e}"))
    }

    pub async fn check(app: &AppHandle) -> Result<UpdateStatus, String> {
        let manifest = fetch_manifest().await?;
        let current = app.package_info().version.to_string();
        let available = version_is_newer(&manifest.version, &current);
        Ok(UpdateStatus {
            current_version: current,
            available,
            latest_version: Some(manifest.version),
            highlights: manifest.highlights,
            notes: manifest.notes,
            pub_date: manifest.pub_date,
        })
    }

    #[derive(Serialize)]
    struct InstallArgs<'a> {
        path: &'a str,
    }

    #[derive(Deserialize)]
    struct NativeInstallResult {
        status: Option<String>,
    }

    fn file_sha256_hex(path: &std::path::Path) -> Option<String> {
        use std::io::Read;
        let mut file = std::fs::File::open(path).ok()?;
        let mut hasher = Sha256::new();
        let mut buf = [0u8; 64 * 1024];
        loop {
            let read = file.read(&mut buf).ok()?;
            if read == 0 {
                break;
            }
            hasher.update(&buf[..read]);
        }
        Some(hasher.finalize().iter().map(|b| format!("{b:02x}")).collect())
    }

    pub async fn install(app: &AppHandle) -> Result<InstallOutcome, String> {
        let manifest = fetch_manifest().await?;
        let current = app.package_info().version.to_string();
        if !version_is_newer(&manifest.version, &current) {
            return Err("No hay ninguna actualización disponible.".to_string());
        }
        let cache = app.path().app_cache_dir().map_err(|e| e.to_string())?;
        std::fs::create_dir_all(&cache).map_err(|e| e.to_string())?;
        let apk_path = cache.join("wattatrading-update.apk");
        let expected_hash = manifest
            .sha256
            .as_deref()
            .map(|s| s.trim().to_ascii_lowercase())
            .filter(|s| !s.is_empty());

        // Si el APK ya se descargó en un intento anterior (p. ej. tras conceder
        // el permiso de instalar apps desconocidas), se reutiliza sin volver a bajarlo.
        let cached_ok = expected_hash
            .as_deref()
            .and_then(|expected| file_sha256_hex(&apk_path).map(|got| got == expected))
            .unwrap_or(false);

        if cached_ok {
            let size = std::fs::metadata(&apk_path).map(|m| m.len()).unwrap_or(0);
            let _ = app.emit(
                "update-progress",
                serde_json::json!({ "downloaded": size, "total": size }),
            );
        } else {
            let _ = std::fs::remove_file(&apk_path);
            let mut res = http_client(300)?
                .get(&manifest.url)
                .send()
                .await
                .map_err(|e| format!("No se pudo descargar la actualización: {e}"))?;
            let status = res.status();
            if !status.is_success() {
                return Err(format!(
                    "No se pudo descargar la actualización (HTTP {}).",
                    status.as_u16()
                ));
            }
            let total = manifest.size.or_else(|| res.content_length());
            let mut file = std::fs::File::create(&apk_path).map_err(|e| e.to_string())?;
            let mut hasher = Sha256::new();
            let mut downloaded: u64 = 0;
            while let Some(chunk) = res
                .chunk()
                .await
                .map_err(|e| format!("Se interrumpió la descarga de la actualización: {e}"))?
            {
                file.write_all(&chunk).map_err(|e| e.to_string())?;
                hasher.update(&chunk);
                downloaded += chunk.len() as u64;
                let _ = app.emit(
                    "update-progress",
                    serde_json::json!({ "downloaded": downloaded, "total": total }),
                );
            }
            file.flush().map_err(|e| e.to_string())?;
            drop(file);
            if let Some(expected) = expected_hash.as_deref() {
                let got = hasher
                    .finalize()
                    .iter()
                    .map(|b| format!("{b:02x}"))
                    .collect::<String>();
                if got != expected {
                    let _ = std::fs::remove_file(&apk_path);
                    return Err(
                        "El archivo descargado no coincide con el publicado. Inténtalo de nuevo."
                            .to_string(),
                    );
                }
            }
        }
        let _ = app.emit("update-installing", ());

        let handle = app
            .try_state::<InstallerHandle>()
            .ok_or_else(|| "El instalador de Android no está disponible.".to_string())?;
        let path = apk_path.to_string_lossy().into_owned();
        let result: NativeInstallResult = handle
            .0
            .run_mobile_plugin_async("installApk", InstallArgs { path: &path })
            .await
            .map_err(|e| format!("No se pudo abrir el instalador de Android: {e}"))?;
        Ok(InstallOutcome {
            status: result.status.unwrap_or_else(|| "started".to_string()),
            message: None,
        })
    }
}

/// Plugin puente con el Kotlin `UpdaterPlugin` que lanza el instalador del APK.
#[cfg(target_os = "android")]
pub fn android_installer_plugin(
) -> tauri::plugin::TauriPlugin<tauri::Wry, ()> {
    tauri::plugin::Builder::new("wata-updater")
        .setup(|app, api| {
            use tauri::Manager;
            let handle = api
                .register_android_plugin("com.wattatrading.desktop", "UpdaterPlugin")
                .map_err(|e| e.to_string())?;
            app.manage(android::InstallerHandle(handle));
            Ok(())
        })
        .build()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn versiones_se_comparan_por_numero() {
        assert!(version_is_newer("0.3.1", "0.3.0"));
        assert!(version_is_newer("0.3.0", "0.2.9"));
        assert!(version_is_newer("1.0.0", "0.9.9"));
        assert!(version_is_newer("v0.3.1", "0.3.0"));
        assert!(version_is_newer("0.3.1-beta.1", "0.3.0"));
        assert!(!version_is_newer("0.3.0", "0.3.0"));
        assert!(!version_is_newer("0.2.9", "0.3.0"));
        assert!(!version_is_newer("0.3", "0.3.0"));
        assert!(!version_is_newer("desconocida", "0.3.0"));
    }

    #[test]
    fn manifiesto_android_se_deserializa() {
        let raw = r#"{
            "version": "0.3.1",
            "versionCode": 3010,
            "url": "https://github.com/Fesorapp/wattatrading/releases/download/v0.3.1/WATATRADING_0.3.1_android-arm64.apk",
            "highlights": ["Aviso de actualización", "Mejoras en el gráfico"],
            "notes": "Correcciones",
            "pubDate": "2026-12-21T10:00:00Z",
            "sha256": "abc",
            "size": 123
        }"#;
        let manifest: AndroidManifest = serde_json::from_str(raw).expect("manifiesto válido");
        assert_eq!(manifest.version, "0.3.1");
        assert_eq!(manifest.version_code, Some(3010));
        assert_eq!(manifest.size, Some(123));
        assert_eq!(
            manifest.highlights,
            vec!["Aviso de actualización", "Mejoras en el gráfico"]
        );
        assert_eq!(manifest.notes.as_deref(), Some("Correcciones"));

        // Manifiestos antiguos sin `highlights`: lista vacía, sin fallar.
        let legacy: AndroidManifest = serde_json::from_str(
            r#"{ "version": "0.3.0", "url": "https://example.com/app.apk" }"#,
        )
        .expect("manifiesto antiguo válido");
        assert!(legacy.highlights.is_empty());
    }

    #[cfg(desktop)]
    #[test]
    fn las_mejoras_del_manifiesto_se_leen() {
        let raw = serde_json::json!({
            "version": "0.3.2",
            "highlights": ["Aviso nuevo", "  ", 4, "Otra mejora"]
        });
        assert_eq!(
            desktop::highlights_from_raw(&raw),
            vec!["Aviso nuevo".to_string(), "Otra mejora".to_string()]
        );
        assert!(desktop::highlights_from_raw(&serde_json::json!({})).is_empty());
    }

    #[cfg(desktop)]
    #[test]
    fn errores_del_actualizador_se_traducen() {
        assert_eq!(
            desktop::describe_update_error("Could not fetch a valid release JSON from the remote"),
            "GitHub no devolvió un manifiesto de actualización válido."
        );
        assert_eq!(
            desktop::describe_update_error("error sending request for url (https://github.com/...)"),
            "No hay conexión con GitHub para comprobar la actualización."
        );
        assert_eq!(
            desktop::describe_update_error("signature verification failed"),
            "La firma de la actualización no es válida."
        );
        assert_eq!(
            desktop::describe_update_error("otro fallo"),
            "otro fallo"
        );
    }
}
