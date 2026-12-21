// Cuentas de usuario y sincronización en la nube (Supabase).
// Contrato completo en docs/ACCOUNTS.md. Este módulo es la única parte que habla
// por HTTPS con Supabase (Auth + PostgREST); el frontend solo usa los comandos IPC.

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::State;
use time::format_description::well_known::Rfc3339;
use time::OffsetDateTime;

pub const ERR_NOT_CONFIGURED: &str = "Las cuentas en la nube no están configuradas.";
pub const ERR_NO_SESSION: &str = "No hay ninguna sesión iniciada.";
pub const ERR_SESSION_EXPIRED: &str = "Tu sesión ha caducado. Vuelve a iniciar sesión.";
pub const ERR_NETWORK: &str = "Sin conexión con el servidor de cuentas. Inténtalo de nuevo.";
pub const ERR_INVALID_EMAIL: &str = "Introduce un correo electrónico válido.";
pub const ERR_WEAK_PASSWORD: &str = "La contraseña debe tener al menos 6 caracteres.";
pub const ERR_INVALID_USERNAME: &str = "El nombre de usuario debe tener entre 3 y 24 caracteres y solo puede usar letras, números, puntos, guiones y guiones bajos.";
pub const ERR_USERNAME_TAKEN: &str = "Ese nombre de usuario ya está en uso.";
pub const ERR_INVALID_CREDENTIALS: &str = "Correo o contraseña incorrectos.";
pub const ERR_EMAIL_NOT_CONFIRMED: &str = "Confirma tu correo antes de iniciar sesión.";
pub const ERR_EMAIL_TAKEN: &str = "Ya existe una cuenta con ese correo.";
pub const ERR_GENERIC: &str = "No se pudo completar la operación con la cuenta. Inténtalo de nuevo.";
pub const ERR_LINK_INVALID: &str = "El código no es válido. Revísalo e inténtalo de nuevo.";
pub const ERR_LINK_EXPIRED: &str = "El código ha caducado o ya se usó. Genera uno nuevo en el otro dispositivo.";
pub const ERR_RESET_CODE_INVALID: &str = "El código no es válido o ha caducado. Pide uno nuevo.";
pub const ERR_RATE_LIMIT: &str = "Demasiados intentos seguidos. Espera unos minutos y vuelve a probar.";
pub const ERR_PASSWORD_SAME: &str = "La contraseña nueva no puede ser igual a la actual. Escribe una diferente.";
const ERR_INVALID_SYNC: &str = "Los datos de sincronización no son válidos.";

const LINK_PATH: &str = "/functions/v1/device-link";
const LINK_CODE_ALPHABET: &str = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const LINK_CODE_LEN: usize = 10;
const RESET_CODE_MIN: usize = 6;
const RESET_CODE_MAX: usize = 10;

const SESSION_FILE: &str = "account-session.json";
const DEVICE_FILE: &str = "device.json";
const CONNECT_TIMEOUT: Duration = Duration::from_secs(10);
const HTTP_TIMEOUT: Duration = Duration::from_secs(20);
const LOGOUT_TIMEOUT: Duration = Duration::from_secs(5);
const PREFER_UPSERT: &str = "resolution=merge-duplicates,return=minimal";

// ---------------------------------------------------------------------------
// Tipos del contrato IPC (camelCase en JS)
// ---------------------------------------------------------------------------

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AccountUser {
    pub id: String,
    pub email: String,
    pub username: Option<String>,
    #[serde(default)]
    pub created_at: Option<String>,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct AccountStatus {
    pub configured: bool,
    pub signed_in: bool,
    pub user: Option<AccountUser>,
}

#[derive(Serialize, Clone, Debug)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum AuthOutcome {
    SignedIn { user: AccountUser },
    ConfirmationRequired { email: String },
}

/// Código de vinculación que el dispositivo sin sesión muestra en pantalla.
#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct LinkStart {
    pub code: String,
    pub expires_at: String,
}

/// Resultado de consultar un código de vinculación desde el dispositivo nuevo.
#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(tag = "status", rename_all = "snake_case")]
pub enum LinkPoll {
    Pending,
    Expired,
    Session { user: AccountUser },
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct SyncRow {
    pub collection: String,
    pub item_id: String,
    #[serde(default)]
    pub data: Value,
    pub updated_at: String,
    #[serde(default)]
    pub deleted: bool,
}

/// Fila de `public.user_items` tal como la devuelve PostgREST.
#[derive(Deserialize)]
struct CloudRow {
    collection: String,
    item_id: String,
    #[serde(default)]
    data: Value,
    updated_at: String,
    #[serde(default)]
    deleted: bool,
}

// ---------------------------------------------------------------------------
// Configuración (supabase.json + variables de entorno)
// ---------------------------------------------------------------------------

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct FileConfig {
    #[serde(default)]
    url: String,
    #[serde(default, alias = "anon_key")]
    anon_key: String,
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct SupabaseConfig {
    pub url: String,
    pub anon_key: String,
}

impl SupabaseConfig {
    /// Precedencia por campo: variable de entorno no vacía > archivo. Recorta espacios
    /// y barras finales de la URL.
    pub fn from_sources(file_json: &str, env_url: Option<String>, env_key: Option<String>) -> Self {
        let file: FileConfig = serde_json::from_str(file_json).unwrap_or_default();
        let pick = |env: Option<String>, fallback: String| -> String {
            match env {
                Some(v) if !v.trim().is_empty() => v.trim().to_string(),
                _ => fallback.trim().to_string(),
            }
        };
        let url = pick(env_url, file.url).trim_end_matches('/').to_string();
        let anon_key = pick(env_key, file.anon_key);
        Self { url, anon_key }
    }

    pub fn from_env() -> Self {
        Self::from_sources(
            include_str!("../supabase.json"),
            std::env::var("WATTATRADING_SUPABASE_URL").ok(),
            std::env::var("WATTATRADING_SUPABASE_ANON_KEY").ok(),
        )
    }

    pub fn is_configured(&self) -> bool {
        !self.url.is_empty() && !self.anon_key.is_empty()
    }
}

// ---------------------------------------------------------------------------
// Sesión persistida en account-session.json
// ---------------------------------------------------------------------------

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
struct SessionFile {
    access_token: String,
    refresh_token: String,
    expires_at: i64,
    user: AccountUser,
}

#[derive(Deserialize, Clone, Debug, Default)]
struct AuthUser {
    #[serde(default)]
    id: String,
    #[serde(default)]
    email: Option<String>,
    #[serde(default)]
    user_metadata: Value,
    #[serde(default)]
    created_at: Option<String>,
}

impl AuthUser {
    fn to_account_user(&self, fallback_email: Option<&str>) -> Option<AccountUser> {
        let id = self.id.trim();
        if id.is_empty() {
            return None;
        }
        let email = self
            .email
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string)
            .or_else(|| fallback_email.map(str::to_string))?;
        let username = self
            .user_metadata
            .get("username")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string);
        let created_at = self
            .created_at
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string);
        Some(AccountUser {
            id: id.to_string(),
            email,
            username,
            created_at,
        })
    }
}

#[derive(Deserialize, Default)]
struct TokenPayload {
    #[serde(default)]
    access_token: Option<String>,
    #[serde(default)]
    refresh_token: Option<String>,
    #[serde(default)]
    expires_in: Option<i64>,
    #[serde(default)]
    expires_at: Option<i64>,
    #[serde(default)]
    user: Option<AuthUser>,
}

fn non_empty(value: &Option<String>) -> Option<String> {
    value
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

/// Construye la sesión a partir de una respuesta de token de Supabase. Devuelve
/// `None` si faltan tokens o el usuario no se puede determinar.
fn build_session(
    payload: &TokenPayload,
    fallback_email: Option<&str>,
    previous: Option<&SessionFile>,
) -> Option<SessionFile> {
    let access_token = non_empty(&payload.access_token)?;
    let refresh_token = non_empty(&payload.refresh_token)?;
    let user = match &payload.user {
        Some(u) => u.to_account_user(fallback_email)?,
        None => previous?.user.clone(),
    };
    let now = unix_now();
    let expires_at = payload
        .expires_at
        .unwrap_or_else(|| now + payload.expires_in.unwrap_or(3600));
    Some(SessionFile {
        access_token,
        refresh_token,
        expires_at,
        user,
    })
}

// ---------------------------------------------------------------------------
// Validaciones y utilidades puras
// ---------------------------------------------------------------------------

pub fn normalize_email(raw: &str) -> Result<String, String> {
    let email = raw.trim();
    let valid = !email.is_empty()
        && !email.chars().any(char::is_whitespace)
        && email.matches('@').count() == 1
        && match email.split_once('@') {
            Some((local, domain)) => {
                !local.is_empty()
                    && !domain.is_empty()
                    && domain.contains('.')
                    && !domain.starts_with('.')
                    && !domain.ends_with('.')
            }
            None => false,
        };
    if valid {
        Ok(email.to_string())
    } else {
        Err(ERR_INVALID_EMAIL.into())
    }
}

pub fn normalize_username(raw: &str) -> Result<String, String> {
    let name = raw.trim();
    let ok = (3..=24).contains(&name.len())
        && name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '.' | '-'));
    if ok {
        Ok(name.to_ascii_lowercase())
    } else {
        Err(ERR_INVALID_USERNAME.into())
    }
}

pub fn validate_signup_password(password: &str) -> Result<(), String> {
    if password.chars().count() >= 6 {
        Ok(())
    } else {
        Err(ERR_WEAK_PASSWORD.into())
    }
}

/// Quita guiones y espacios, pasa a mayúsculas y exige 10 caracteres del alfabeto.
pub fn normalize_link_code(raw: &str) -> Result<String, String> {
    let clean: String = raw
        .chars()
        .filter(|c| !c.is_whitespace() && *c != '-')
        .map(|c| c.to_ascii_uppercase())
        .collect();
    let valid = clean.chars().count() == LINK_CODE_LEN
        && clean.chars().all(|c| LINK_CODE_ALPHABET.contains(c));
    if valid {
        Ok(clean)
    } else {
        Err(ERR_LINK_INVALID.into())
    }
}

/// Código OTP de recuperación: de 6 a 10 dígitos (se ignoran espacios y guiones).
/// El largo lo decide el «Email OTP Length» de Supabase Auth (6 por defecto; el proyecto está en 8).
pub fn normalize_reset_code(raw: &str) -> Result<String, String> {
    let clean: String = raw
        .chars()
        .filter(|c| !c.is_whitespace() && *c != '-')
        .collect();
    let len = clean.chars().count();
    if (RESET_CODE_MIN..=RESET_CODE_MAX).contains(&len) && clean.chars().all(|c| c.is_ascii_digit()) {
        Ok(clean)
    } else {
        Err(ERR_RESET_CODE_INVALID.into())
    }
}

fn valid_iso_instant(value: &str) -> bool {
    OffsetDateTime::parse(value, &Rfc3339).is_ok()
}

fn is_safe_uid(uid: &str) -> bool {
    !uid.is_empty() && uid.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
}

fn error_haystack(body: &str) -> String {
    let mut hay = body.to_lowercase();
    if let Ok(Value::Object(map)) = serde_json::from_str::<Value>(body) {
        for key in [
            "error_code",
            "msg",
            "message",
            "error_description",
            "error",
            "details",
            "code",
            "hint",
        ] {
            if let Some(value) = map.get(key) {
                hay.push(' ');
                match value {
                    Value::String(s) => hay.push_str(&s.to_lowercase()),
                    other => hay.push_str(&other.to_string().to_lowercase()),
                }
            }
        }
    }
    hay
}

fn error_code(body: &str) -> String {
    serde_json::from_str::<Value>(body)
        .ok()
        .and_then(|v| v.get("code").cloned())
        .map(|code| match code {
            Value::String(s) => s,
            other => other.to_string(),
        })
        .unwrap_or_default()
}

/// Traduce cualquier error de Supabase a un mensaje en español listo para mostrar.
fn map_error(body: &str, profile_context: bool) -> String {
    let hay = error_haystack(body);
    let code = error_code(body);
    let has = |needle: &str| hay.contains(needle);

    if has("invalid login credentials") || has("invalid_credentials") {
        return ERR_INVALID_CREDENTIALS.into();
    }
    if has("email not confirmed") || has("email_not_confirmed") {
        return ERR_EMAIL_NOT_CONFIRMED.into();
    }
    if has("user already registered")
        || has("already been registered")
        || has("user_already_exists")
        || has("email_exists")
    {
        return ERR_EMAIL_TAKEN.into();
    }
    if has("profiles_username_lower_key")
        || (code == "23505" && (profile_context || has("profiles")))
        || (has("duplicate key") && has("profiles"))
    {
        return ERR_USERNAME_TAKEN.into();
    }
    if has("weak_password")
        || has("password should be at least 6")
        || has("password is too short")
    {
        return ERR_WEAK_PASSWORD.into();
    }
    if has("same_password") || has("should be different from the old password") {
        return ERR_PASSWORD_SAME.into();
    }
    if has("email_address_invalid")
        || has("unable to validate email")
        || (has("invalid format") && has("email"))
    {
        return ERR_INVALID_EMAIL.into();
    }
    if has("over_email_send_rate_limit")
        || has("over_request_rate_limit")
        || has("rate_limit")
        || has("too many requests")
        || has("email rate limit")
    {
        return ERR_RATE_LIMIT.into();
    }
    ERR_GENERIC.into()
}

fn build_push_payload(
    rows: &[SyncRow],
    user_id: &str,
    device_id: &str,
) -> Result<Vec<Value>, String> {
    let mut out = Vec::with_capacity(rows.len());
    for row in rows {
        if row.collection != "state" && row.collection != "settings" {
            return Err(ERR_INVALID_SYNC.into());
        }
        if row.item_id.trim().is_empty() {
            return Err(ERR_INVALID_SYNC.into());
        }
        if !valid_iso_instant(&row.updated_at) {
            return Err(ERR_INVALID_SYNC.into());
        }
        out.push(json!({
            "user_id": user_id,
            "collection": row.collection,
            "item_id": row.item_id,
            "data": row.data.clone(),
            "updated_at": row.updated_at,
            "device_id": device_id,
            // Fase 1: el borrado lógico está reservado; se fuerza a false.
            "deleted": false,
        }));
    }
    Ok(out)
}

fn unix_now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

fn write_json_atomic(dir: &Path, file_name: &str, value: &Value) -> Result<(), String> {
    fs::create_dir_all(dir).map_err(|e| format!("No se pudo crear la carpeta de datos: {e}"))?;
    let bytes = serde_json::to_vec_pretty(value)
        .map_err(|e| format!("No se pudo serializar {file_name}: {e}"))?;
    let tmp = dir.join(format!("{file_name}.tmp"));
    {
        let mut file = fs::File::create(&tmp)
            .map_err(|e| format!("No se pudo abrir {file_name}.tmp: {e}"))?;
        file.write_all(&bytes)
            .map_err(|e| format!("No se pudo escribir {file_name}: {e}"))?;
        file.sync_all()
            .map_err(|e| format!("No se pudo sincronizar {file_name}: {e}"))?;
    }
    fs::rename(&tmp, dir.join(file_name))
        .map_err(|e| format!("No se pudo guardar {file_name}: {e}"))?;
    Ok(())
}

fn load_session_file(dir: &Path) -> Option<SessionFile> {
    let path = dir.join(SESSION_FILE);
    let bytes = fs::read(&path).ok()?;
    let parsed = serde_json::from_slice::<SessionFile>(&bytes).ok();
    match parsed {
        Some(session)
            if !session.access_token.trim().is_empty()
                && !session.refresh_token.trim().is_empty()
                && !session.user.id.trim().is_empty() =>
        {
            Some(session)
        }
        // Archivo corrupto o incompleto: se ignora y se elimina.
        _ => {
            let _ = fs::remove_file(&path);
            None
        }
    }
}

fn load_or_create_device_id(dir: &Path) -> String {
    let path = dir.join(DEVICE_FILE);
    if let Ok(bytes) = fs::read(&path) {
        if let Ok(value) = serde_json::from_slice::<Value>(&bytes) {
            if let Some(id) = value
                .get("deviceId")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty())
            {
                return id.to_string();
            }
        }
    }
    let id = uuid::Uuid::new_v4().to_string();
    if let Err(e) = write_json_atomic(dir, DEVICE_FILE, &json!({ "deviceId": id })) {
        log::warn!("No se pudo guardar device.json: {e}");
    }
    id
}

// ---------------------------------------------------------------------------
// Servicio
// ---------------------------------------------------------------------------

struct HttpResponse {
    status: u16,
    body: String,
}

impl HttpResponse {
    fn ok(&self) -> bool {
        (200..300).contains(&self.status)
    }
}

pub struct Accounts {
    dir: PathBuf,
    config: SupabaseConfig,
    client: reqwest::Client,
    session: Mutex<Option<SessionFile>>,
    device_id: String,
    refresh_lock: tokio::sync::Mutex<()>,
}

impl Accounts {
    pub fn new(dir: PathBuf, config: SupabaseConfig) -> Result<Self, String> {
        fs::create_dir_all(&dir)
            .map_err(|e| format!("No se pudo crear la carpeta de datos: {e}"))?;
        let client = reqwest::Client::builder()
            .connect_timeout(CONNECT_TIMEOUT)
            .timeout(HTTP_TIMEOUT)
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());
        let session = load_session_file(&dir);
        let device_id = load_or_create_device_id(&dir);
        Ok(Self {
            dir,
            config,
            client,
            session: Mutex::new(session),
            device_id,
            refresh_lock: tokio::sync::Mutex::new(()),
        })
    }

    fn current_session(&self) -> Option<SessionFile> {
        self.session.lock().ok().and_then(|guard| guard.clone())
    }

    fn persist_session(&self, session: &SessionFile) -> Result<(), String> {
        let value = serde_json::to_value(session)
            .map_err(|_| ERR_GENERIC.to_string())?;
        write_json_atomic(&self.dir, SESSION_FILE, &value)?;
        if let Ok(mut guard) = self.session.lock() {
            *guard = Some(session.clone());
        }
        Ok(())
    }

    fn clear_session(&self) {
        if let Ok(mut guard) = self.session.lock() {
            *guard = None;
        }
        let _ = fs::remove_file(self.dir.join(SESSION_FILE));
    }

    fn require_session(&self) -> Result<SessionFile, String> {
        if !self.config.is_configured() {
            return Err(ERR_NOT_CONFIGURED.into());
        }
        self.current_session()
            .ok_or_else(|| ERR_NO_SESSION.to_string())
    }

    pub fn status(&self) -> AccountStatus {
        let configured = self.config.is_configured();
        match self.current_session() {
            Some(session) if configured => AccountStatus {
                configured: true,
                signed_in: true,
                user: Some(session.user),
            },
            _ => AccountStatus {
                configured,
                signed_in: false,
                user: None,
            },
        }
    }

    // -- HTTP ---------------------------------------------------------------

    async fn send(
        &self,
        method: reqwest::Method,
        path_and_query: &str,
        bearer: Option<&str>,
        body: Option<&Value>,
        prefer: Option<&str>,
    ) -> Result<HttpResponse, String> {
        let url = format!("{}{}", self.config.url, path_and_query);
        let mut request = self
            .client
            .request(method, &url)
            .header("apikey", &self.config.anon_key);
        if let Some(token) = bearer {
            request = request.bearer_auth(token);
        }
        if let Some(prefer) = prefer {
            request = request.header("Prefer", prefer);
        }
        if let Some(body) = body {
            request = request.json(body);
        }
        let response = match request.send().await {
            Ok(r) => r,
            Err(e) => {
                log::warn!("Supabase sin respuesta: {e}");
                return Err(ERR_NETWORK.into());
            }
        };
        let status = response.status().as_u16();
        let body = match response.text().await {
            Ok(t) => t,
            Err(e) => {
                log::warn!("Supabase respuesta ilegible: {e}");
                return Err(ERR_NETWORK.into());
            }
        };
        Ok(HttpResponse { status, body })
    }

    /// Renueva los tokens una sola vez. Serializado con `refresh_lock` para que
    /// dos llamadas simultáneas no gasten el refresh token dos veces.
    async fn refresh_session(&self, failed_access_token: &str) -> Result<SessionFile, String> {
        let _guard = self.refresh_lock.lock().await;
        let session = self
            .current_session()
            .ok_or_else(|| ERR_NO_SESSION.to_string())?;
        if session.access_token != failed_access_token {
            // Otra llamada ya renovó la sesión.
            return Ok(session);
        }
        let body = json!({ "refresh_token": session.refresh_token });
        let response = self
            .send(
                reqwest::Method::POST,
                "/auth/v1/token?grant_type=refresh_token",
                None,
                Some(&body),
                None,
            )
            .await?;
        if !response.ok() {
            let hay = error_haystack(&response.body);
            let expired = response.status == 401
                || (response.status == 400
                    && (hay.contains("invalid_grant")
                        || hay.contains("refresh token")
                        || hay.contains("refresh_token")));
            if expired {
                self.clear_session();
                return Err(ERR_SESSION_EXPIRED.into());
            }
            return Err(ERR_GENERIC.into());
        }
        let payload: TokenPayload = serde_json::from_str(&response.body)
            .map_err(|_| ERR_GENERIC.to_string())?;
        let previous = self.current_session();
        let Some(renewed) = build_session(&payload, None, previous.as_ref()) else {
            self.clear_session();
            return Err(ERR_SESSION_EXPIRED.into());
        };
        self.persist_session(&renewed)?;
        Ok(renewed)
    }

    /// Petición autenticada con la regla de renovación en 401 (un solo reintento).
    async fn send_authed(
        &self,
        method: reqwest::Method,
        path_and_query: &str,
        body: Option<&Value>,
        prefer: Option<&str>,
    ) -> Result<HttpResponse, String> {
        let session = self
            .current_session()
            .ok_or_else(|| ERR_NO_SESSION.to_string())?;
        let first = self
            .send(
                method.clone(),
                path_and_query,
                Some(&session.access_token),
                body,
                prefer,
            )
            .await?;
        if first.status != 401 {
            return Ok(first);
        }
        let renewed = self.refresh_session(&session.access_token).await?;
        let second = self
            .send(
                method,
                path_and_query,
                Some(&renewed.access_token),
                body,
                prefer,
            )
            .await?;
        if second.status == 401 {
            self.clear_session();
            return Err(ERR_SESSION_EXPIRED.into());
        }
        Ok(second)
    }

    // -- Operaciones --------------------------------------------------------

    pub async fn sign_up(
        &self,
        email: &str,
        password: &str,
        username: &str,
    ) -> Result<AuthOutcome, String> {
        if !self.config.is_configured() {
            return Err(ERR_NOT_CONFIGURED.into());
        }
        let email = normalize_email(email)?;
        validate_signup_password(password)?;
        let username = normalize_username(username)?;

        let body = json!({
            "email": email,
            "password": password,
            "data": { "username": username },
        });
        let response = self
            .send(reqwest::Method::POST, "/auth/v1/signup", None, Some(&body), None)
            .await?;
        if !response.ok() {
            return Err(map_error(&response.body, false));
        }
        let payload: TokenPayload = serde_json::from_str(&response.body)
            .map_err(|_| ERR_GENERIC.to_string())?;

        let has_tokens = non_empty(&payload.access_token).is_some()
            && non_empty(&payload.refresh_token).is_some();
        if !has_tokens {
            let returned_email = payload
                .user
                .as_ref()
                .and_then(|u| u.email.as_deref())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string)
                .unwrap_or_else(|| email.clone());
            return Ok(AuthOutcome::ConfirmationRequired {
                email: returned_email,
            });
        }

        let mut session = build_session(&payload, Some(&email), None)
            .ok_or_else(|| ERR_GENERIC.to_string())?;
        let mut user = session.user.clone();
        user.username = Some(username.clone());
        session.user = user.clone();

        // Upsert del perfil con el token recién creado; si choca el username no
        // se persiste la sesión.
        let profile = json!({
            "id": user.id,
            "username": username,
            "display_name": username,
        });
        let upsert = self
            .send(
                reqwest::Method::POST,
                "/rest/v1/profiles?on_conflict=id",
                Some(&session.access_token),
                Some(&profile),
                Some(PREFER_UPSERT),
            )
            .await?;
        if !upsert.ok() {
            return Err(map_error(&upsert.body, true));
        }
        self.persist_session(&session)?;
        Ok(AuthOutcome::SignedIn { user })
    }

    pub async fn sign_in(&self, email: &str, password: &str) -> Result<AccountUser, String> {
        if !self.config.is_configured() {
            return Err(ERR_NOT_CONFIGURED.into());
        }
        let email = normalize_email(email)?;
        if password.is_empty() {
            return Err(ERR_INVALID_CREDENTIALS.into());
        }
        let body = json!({ "email": email, "password": password });
        let response = self
            .send(
                reqwest::Method::POST,
                "/auth/v1/token?grant_type=password",
                None,
                Some(&body),
                None,
            )
            .await?;
        if !response.ok() {
            return Err(map_error(&response.body, false));
        }
        let payload: TokenPayload = serde_json::from_str(&response.body)
            .map_err(|_| ERR_GENERIC.to_string())?;
        let session = build_session(&payload, Some(&email), None)
            .ok_or_else(|| ERR_GENERIC.to_string())?;
        let user = session.user.clone();
        self.persist_session(&session)?;
        Ok(user)
    }

    /// Pide a Supabase el correo de recuperación (código de 6 dígitos si la
    /// plantilla «Reset Password» usa `{{ .Token }}`). Responde bien aunque el
    /// correo no exista, para no revelar qué cuentas hay.
    pub async fn request_password_reset(&self, email: &str) -> Result<(), String> {
        if !self.config.is_configured() {
            return Err(ERR_NOT_CONFIGURED.into());
        }
        let email = normalize_email(email)?;
        let body = json!({ "email": email });
        let response = self
            .send(reqwest::Method::POST, "/auth/v1/recover", None, Some(&body), None)
            .await?;
        if !response.ok() {
            return Err(map_error(&response.body, false));
        }
        Ok(())
    }

    /// Canjea el código del correo por una sesión de recuperación y fija la
    /// contraseña nueva con esa sesión. Al terminar, la sesión queda guardada.
    pub async fn reset_password(
        &self,
        email: &str,
        code: &str,
        new_password: &str,
    ) -> Result<AccountUser, String> {
        if !self.config.is_configured() {
            return Err(ERR_NOT_CONFIGURED.into());
        }
        let email = normalize_email(email)?;
        validate_signup_password(new_password)?;
        let token = normalize_reset_code(code)?;
        let body = json!({ "type": "recovery", "email": email, "token": token });
        let response = self
            .send(reqwest::Method::POST, "/auth/v1/verify", None, Some(&body), None)
            .await?;
        if !response.ok() {
            let hay = error_haystack(&response.body);
            if response.status == 400 || response.status == 401 || response.status == 403 {
                if hay.contains("expired") || hay.contains("invalid") || hay.contains("otp") {
                    return Err(ERR_RESET_CODE_INVALID.into());
                }
            }
            return Err(map_error(&response.body, false));
        }
        let payload: TokenPayload = serde_json::from_str(&response.body)
            .map_err(|_| ERR_GENERIC.to_string())?;
        let session = build_session(&payload, Some(&email), None)
            .ok_or_else(|| ERR_GENERIC.to_string())?;
        let update = self
            .send(
                reqwest::Method::PUT,
                "/auth/v1/user",
                Some(&session.access_token),
                Some(&json!({ "password": new_password })),
                None,
            )
            .await?;
        if !update.ok() {
            return Err(map_error(&update.body, false));
        }
        let user = session.user.clone();
        self.persist_session(&session)?;
        Ok(user)
    }

    /// Cambia la contraseña con la sesión actual (no pide la anterior: la
    /// sesión ya está verificada, y sirve para quien entró por QR y no la recuerda).
    pub async fn change_password(&self, new_password: &str) -> Result<(), String> {
        self.require_session()?;
        validate_signup_password(new_password)?;
        let body = json!({ "password": new_password });
        let response = self
            .send_authed(reqwest::Method::PUT, "/auth/v1/user", Some(&body), None)
            .await?;
        if !response.ok() {
            return Err(map_error(&response.body, false));
        }
        Ok(())
    }

    pub async fn sign_out(&self) {
        let session = self.current_session();
        if let Some(session) = session {
            if self.config.is_configured() {
                let url = format!("{}/auth/v1/logout", self.config.url);
                let request = self
                    .client
                    .post(&url)
                    .header("apikey", &self.config.anon_key)
                    .bearer_auth(&session.access_token)
                    .timeout(LOGOUT_TIMEOUT);
                // Mejor esfuerzo: se ignora cualquier error, código o timeout.
                let _ = request.send().await;
            }
        }
        self.clear_session();
    }

    pub async fn delete_cloud_data(&self) -> Result<(), String> {
        let session = self.require_session()?;
        let uid = session.user.id.trim();
        if !is_safe_uid(uid) {
            return Err(ERR_GENERIC.into());
        }
        let path = format!("/rest/v1/user_items?user_id=eq.{uid}");
        let response = self
            .send_authed(reqwest::Method::DELETE, &path, None, None)
            .await?;
        if !response.ok() {
            return Err(map_error(&response.body, false));
        }
        Ok(())
    }

    pub async fn sync_pull(&self) -> Result<Vec<SyncRow>, String> {
        self.require_session()?;
        let response = self
            .send_authed(
                reqwest::Method::GET,
                "/rest/v1/user_items?select=collection,item_id,data,updated_at,deleted&deleted=eq.false",
                None,
                None,
            )
            .await?;
        if !response.ok() {
            return Err(map_error(&response.body, false));
        }
        let rows: Vec<CloudRow> = serde_json::from_str(&response.body)
            .map_err(|_| ERR_GENERIC.to_string())?;
        Ok(rows
            .into_iter()
            .map(|row| SyncRow {
                collection: row.collection,
                item_id: row.item_id,
                data: row.data,
                updated_at: row.updated_at,
                deleted: row.deleted,
            })
            .collect())
    }

    pub async fn sync_push(&self, rows: &[SyncRow]) -> Result<(), String> {
        let session = self.require_session()?;
        if rows.is_empty() {
            return Ok(());
        }
        let payload = build_push_payload(rows, session.user.id.trim(), &self.device_id)?;
        let response = self
            .send_authed(
                reqwest::Method::POST,
                "/rest/v1/user_items?on_conflict=user_id,collection,item_id",
                Some(&Value::Array(payload)),
                Some(PREFER_UPSERT),
            )
            .await?;
        if !response.ok() {
            return Err(map_error(&response.body, false));
        }
        Ok(())
    }

    // -- Vinculación de dispositivos por QR -----------------------------------

    /// Dispositivo sin sesión: pide un código nuevo para mostrar en el QR.
    pub async fn link_start(&self) -> Result<LinkStart, String> {
        if !self.config.is_configured() {
            return Err(ERR_NOT_CONFIGURED.into());
        }
        let body = json!({ "action": "create" });
        let response = self
            .send(reqwest::Method::POST, LINK_PATH, None, Some(&body), None)
            .await?;
        if !response.ok() {
            return Err(ERR_GENERIC.into());
        }
        let value: Value =
            serde_json::from_str(&response.body).map_err(|_| ERR_GENERIC.to_string())?;
        let code = value
            .get("code")
            .and_then(Value::as_str)
            .map(str::trim)
            .unwrap_or("")
            .to_string();
        let expires_at = value
            .get("expiresAt")
            .and_then(Value::as_str)
            .map(str::trim)
            .unwrap_or("")
            .to_string();
        if code.is_empty() || !valid_iso_instant(&expires_at) {
            return Err(ERR_GENERIC.into());
        }
        Ok(LinkStart { code, expires_at })
    }

    /// Dispositivo sin sesión: consulta si el código ya fue aprobado. Cuando lo
    /// está, guarda la sesión nueva que emite la Edge Function.
    pub async fn link_poll(&self, code: &str) -> Result<LinkPoll, String> {
        if !self.config.is_configured() {
            return Err(ERR_NOT_CONFIGURED.into());
        }
        let token = normalize_link_code(code)?;
        let body = json!({ "action": "poll", "token": token });
        let response = self
            .send(reqwest::Method::POST, LINK_PATH, None, Some(&body), None)
            .await?;
        if !response.ok() {
            return Err(ERR_GENERIC.into());
        }
        let value: Value =
            serde_json::from_str(&response.body).map_err(|_| ERR_GENERIC.to_string())?;
        match value.get("status").and_then(Value::as_str).unwrap_or("") {
            "pending" => Ok(LinkPoll::Pending),
            "session" => {
                let session_value = value.get("session").cloned().unwrap_or(Value::Null);
                let payload: TokenPayload = serde_json::from_value(session_value)
                    .map_err(|_| ERR_GENERIC.to_string())?;
                let session = build_session(&payload, None, None)
                    .ok_or_else(|| ERR_GENERIC.to_string())?;
                self.persist_session(&session)?;
                Ok(LinkPoll::Session {
                    user: session.user,
                })
            }
            _ => Ok(LinkPoll::Expired),
        }
    }

    /// Dispositivo con sesión: aprueba el código escaneado o escrito.
    pub async fn link_approve(&self, code: &str) -> Result<(), String> {
        self.require_session()?;
        let token = normalize_link_code(code)?;
        let body = json!({ "action": "approve", "token": token });
        let response = self
            .send_authed(reqwest::Method::POST, LINK_PATH, Some(&body), None)
            .await?;
        if !response.ok() {
            return Err(ERR_GENERIC.into());
        }
        let value: Value =
            serde_json::from_str(&response.body).map_err(|_| ERR_GENERIC.to_string())?;
        match value.get("status").and_then(Value::as_str).unwrap_or("") {
            "approved" => Ok(()),
            "expired" => Err(ERR_LINK_EXPIRED.into()),
            _ => Err(ERR_GENERIC.into()),
        }
    }
}

// ---------------------------------------------------------------------------
// Comandos IPC
// ---------------------------------------------------------------------------

#[tauri::command]
pub fn account_status(state: State<'_, std::sync::Arc<Accounts>>) -> AccountStatus {
    state.status()
}

#[tauri::command]
pub async fn account_sign_up(
    state: State<'_, std::sync::Arc<Accounts>>,
    email: String,
    password: String,
    username: String,
) -> Result<AuthOutcome, String> {
    state.sign_up(&email, &password, &username).await
}

#[tauri::command]
pub async fn account_sign_in(
    state: State<'_, std::sync::Arc<Accounts>>,
    email: String,
    password: String,
) -> Result<AccountUser, String> {
    state.sign_in(&email, &password).await
}

#[tauri::command]
pub async fn account_request_password_reset(
    state: State<'_, std::sync::Arc<Accounts>>,
    email: String,
) -> Result<(), String> {
    state.request_password_reset(&email).await
}

#[tauri::command]
pub async fn account_reset_password(
    state: State<'_, std::sync::Arc<Accounts>>,
    email: String,
    code: String,
    new_password: String,
) -> Result<AccountUser, String> {
    state.reset_password(&email, &code, &new_password).await
}

#[tauri::command]
pub async fn account_change_password(
    state: State<'_, std::sync::Arc<Accounts>>,
    new_password: String,
) -> Result<(), String> {
    state.change_password(&new_password).await
}

#[tauri::command]
pub async fn account_sign_out(state: State<'_, std::sync::Arc<Accounts>>) -> Result<(), String> {
    state.sign_out().await;
    Ok(())
}

#[tauri::command]
pub async fn account_delete_cloud_data(
    state: State<'_, std::sync::Arc<Accounts>>,
) -> Result<(), String> {
    state.delete_cloud_data().await
}

#[tauri::command]
pub async fn sync_pull(state: State<'_, std::sync::Arc<Accounts>>) -> Result<Vec<SyncRow>, String> {
    state.sync_pull().await
}

#[tauri::command]
pub async fn sync_push(
    state: State<'_, std::sync::Arc<Accounts>>,
    rows: Vec<SyncRow>,
) -> Result<(), String> {
    state.sync_push(&rows).await
}

#[tauri::command]
pub async fn account_link_start(
    state: State<'_, std::sync::Arc<Accounts>>,
) -> Result<LinkStart, String> {
    state.link_start().await
}

#[tauri::command]
pub async fn account_link_poll(
    state: State<'_, std::sync::Arc<Accounts>>,
    code: String,
) -> Result<LinkPoll, String> {
    state.link_poll(&code).await
}

#[tauri::command]
pub async fn account_link_approve(
    state: State<'_, std::sync::Arc<Accounts>>,
    code: String,
) -> Result<(), String> {
    state.link_approve(&code).await
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "wattatrading-accounts-test-{name}-{}",
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn test_config() -> SupabaseConfig {
        SupabaseConfig {
            url: "https://demo.supabase.co".into(),
            anon_key: "anon-key".into(),
        }
    }

    #[test]
    fn config_precedence_and_trims() {
        let file = r#"{ "url": "https://file.supabase.co/", "anonKey": " file-key " }"#;
        let cfg = SupabaseConfig::from_sources(file, Some(" https://env.supabase.co/// ".into()), None);
        assert_eq!(cfg.url, "https://env.supabase.co");
        assert_eq!(cfg.anon_key, "file-key");
        assert!(cfg.is_configured());

        let cfg = SupabaseConfig::from_sources(file, Some("   ".into()), Some("env-key".into()));
        assert_eq!(cfg.url, "https://file.supabase.co");
        assert_eq!(cfg.anon_key, "env-key");

        let empty = SupabaseConfig::from_sources(r#"{ "url": "", "anonKey": "" }"#, None, None);
        assert!(!empty.is_configured());

        let broken = SupabaseConfig::from_sources("no es json", Some("https://x.co".into()), Some("k".into()));
        assert_eq!(broken.url, "https://x.co");
        assert!(broken.is_configured());
    }

    #[test]
    fn validates_email() {
        assert_eq!(normalize_email("  ana@example.com ").unwrap(), "ana@example.com");
        for bad in ["", "ana", "ana@", "@example.com", "ana@example", "an a@example.com", "a@b@c.com", "ana@.com", "ana@com."] {
            assert_eq!(normalize_email(bad).unwrap_err(), ERR_INVALID_EMAIL, "email: {bad}");
        }
    }

    #[test]
    fn validates_username() {
        assert_eq!(normalize_username("  Ana_1.2-x ").unwrap(), "ana_1.2-x");
        for bad in ["ab", "a".repeat(25).as_str(), "ana gor", "ana@x", "ñandu"] {
            assert_eq!(normalize_username(bad).unwrap_err(), ERR_INVALID_USERNAME, "user: {bad}");
        }
        assert!(normalize_username(&"a".repeat(24)).is_ok());
    }

    #[test]
    fn validates_password() {
        assert!(validate_signup_password("secreto").is_ok());
        assert_eq!(validate_signup_password("corta").unwrap_err(), ERR_WEAK_PASSWORD);
        assert_eq!(validate_signup_password("").unwrap_err(), ERR_WEAK_PASSWORD);
    }

    #[test]
    fn maps_supabase_errors_to_spanish() {
        assert_eq!(
            map_error(r#"{"code":400,"error_code":"invalid_credentials","msg":"Invalid login credentials"}"#, false),
            ERR_INVALID_CREDENTIALS
        );
        assert_eq!(
            map_error(r#"{"code":400,"error_code":"email_not_confirmed","msg":"Email not confirmed"}"#, false),
            ERR_EMAIL_NOT_CONFIRMED
        );
        assert_eq!(
            map_error(r#"{"code":422,"error_code":"user_already_exists","msg":"User already registered"}"#, false),
            ERR_EMAIL_TAKEN
        );
        assert_eq!(
            map_error(r#"{"code":"23505","message":"duplicate key value violates unique constraint \"profiles_username_lower_key\""}"#, false),
            ERR_USERNAME_TAKEN
        );
        assert_eq!(
            map_error(r#"{"code":"23505","message":"duplicate key value violates unique constraint"}"#, true),
            ERR_USERNAME_TAKEN
        );
        assert_eq!(
            map_error(r#"{"code":422,"error_code":"weak_password","msg":"Password should be at least 6 characters"}"#, false),
            ERR_WEAK_PASSWORD
        );
        assert_eq!(
            map_error(r#"{"code":422,"error_code":"same_password","msg":"New password should be different from the old password."}"#, false),
            ERR_PASSWORD_SAME
        );
        assert_eq!(
            map_error(r#"{"error_code":"email_address_invalid","msg":"Email address is invalid"}"#, false),
            ERR_INVALID_EMAIL
        );
        assert_eq!(map_error("error interno 500", false), ERR_GENERIC);
    }

    #[test]
    fn serializes_contract_shapes() {
        let user = AccountUser {
            id: "uid".into(),
            email: "ana@example.com".into(),
            username: None,
            created_at: Some("2026-12-20T10:00:00.000Z".into()),
        };
        let value = serde_json::to_value(&user).unwrap();
        assert_eq!(value["createdAt"], "2026-12-20T10:00:00.000Z");
        assert!(value.get("created_at").is_none());
        assert!(value["username"].is_null());

        let status = AccountStatus { configured: true, signed_in: false, user: None };
        assert_eq!(serde_json::to_value(&status).unwrap(), json!({ "configured": true, "signedIn": false, "user": null }));

        let signed = serde_json::to_value(AuthOutcome::SignedIn { user: user.clone() }).unwrap();
        assert_eq!(signed["state"], "signed_in");
        let pending = serde_json::to_value(AuthOutcome::ConfirmationRequired { email: "ana@example.com".into() }).unwrap();
        assert_eq!(pending, json!({ "state": "confirmation_required", "email": "ana@example.com" }));

        let row: SyncRow = serde_json::from_value(json!({
            "collection": "state", "itemId": "cash", "data": 100000,
            "updatedAt": "2026-12-20T12:00:00.000Z", "deleted": false
        }))
        .unwrap();
        assert_eq!(row.item_id, "cash");
    }

    #[test]
    fn builds_push_payload_and_forces_deleted_false() {
        let rows = vec![SyncRow {
            collection: "settings".into(),
            item_id: "scripts".into(),
            data: json!([{ "id": "s1" }]),
            updated_at: "2026-12-20T12:00:00.000Z".into(),
            deleted: true,
        }];
        let payload = build_push_payload(&rows, "uid-1", "dev-1").unwrap();
        assert_eq!(payload.len(), 1);
        assert_eq!(payload[0]["user_id"], "uid-1");
        assert_eq!(payload[0]["device_id"], "dev-1");
        assert_eq!(payload[0]["deleted"], false);
        assert_eq!(payload[0]["item_id"], "scripts");
        assert_eq!(payload[0]["updated_at"], "2026-12-20T12:00:00.000Z");

        let bad_collection = vec![SyncRow { collection: "otra".into(), ..rows[0].clone() }];
        assert!(build_push_payload(&bad_collection, "uid", "dev").is_err());
        let bad_id = vec![SyncRow { item_id: "  ".into(), ..rows[0].clone() }];
        assert!(build_push_payload(&bad_id, "uid", "dev").is_err());
        let bad_date = vec![SyncRow { updated_at: "ayer".into(), ..rows[0].clone() }];
        assert!(build_push_payload(&bad_date, "uid", "dev").is_err());
    }

    #[test]
    fn session_file_roundtrip_and_corrupt_cleanup() {
        let dir = temp_dir("session");
        let accounts = Accounts::new(dir.clone(), test_config()).unwrap();
        assert!(!accounts.status().signed_in);

        let session = SessionFile {
            access_token: "tok".into(),
            refresh_token: "ref".into(),
            expires_at: 1797728500,
            user: AccountUser { id: "uid".into(), email: "ana@example.com".into(), username: Some("ana".into()), created_at: None },
        };
        accounts.persist_session(&session).unwrap();
        let raw: Value = serde_json::from_slice(&fs::read(dir.join(SESSION_FILE)).unwrap()).unwrap();
        assert_eq!(raw["accessToken"], "tok");
        assert_eq!(raw["refreshToken"], "ref");
        assert_eq!(raw["expiresAt"], 1797728500);
        assert!(!raw.get("access_token").is_some());

        let reloaded = Accounts::new(dir.clone(), test_config()).unwrap();
        let status = reloaded.status();
        assert!(status.configured && status.signed_in);
        assert_eq!(status.user.unwrap().username.as_deref(), Some("ana"));

        reloaded.clear_session();
        assert!(!dir.join(SESSION_FILE).exists());

        fs::write(dir.join(SESSION_FILE), b"{ roto").unwrap();
        let recovered = Accounts::new(dir.clone(), test_config()).unwrap();
        assert!(!recovered.status().signed_in);
        assert!(!dir.join(SESSION_FILE).exists(), "el archivo corrupto se elimina");
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn status_is_false_when_not_configured_even_with_session() {
        let dir = temp_dir("noconf");
        let accounts = Accounts::new(dir.clone(), SupabaseConfig::default()).unwrap();
        accounts
            .persist_session(&SessionFile {
                access_token: "tok".into(),
                refresh_token: "ref".into(),
                expires_at: 0,
                user: AccountUser { id: "uid".into(), email: "a@b.co".into(), username: None, created_at: None },
            })
            .unwrap();
        let status = accounts.status();
        assert!(!status.configured);
        assert!(!status.signed_in);
        assert!(status.user.is_none());
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn reset_code_normalization() {
        assert_eq!(normalize_reset_code("123456").unwrap(), "123456");
        assert_eq!(normalize_reset_code(" 123 456 ").unwrap(), "123456");
        assert_eq!(normalize_reset_code("12-34-56").unwrap(), "123456");
        assert_eq!(normalize_reset_code("58593785").unwrap(), "58593785");
        assert_eq!(normalize_reset_code("1234 5678 90").unwrap(), "1234567890");
        for bad in ["", "12345", "12345678901", "12345a", "abcdef", "١٢٣٤٥٦"] {
            assert_eq!(normalize_reset_code(bad).unwrap_err(), ERR_RESET_CODE_INVALID, "code: {bad}");
        }
    }

    #[test]
    fn maps_rate_limit_to_spanish() {
        assert_eq!(
            map_error(r#"{"error_code":"over_email_send_rate_limit","msg":"email rate limit exceeded"}"#, false),
            ERR_RATE_LIMIT
        );
        assert_eq!(map_error(r#"{"code":429,"message":"Too many requests"}"#, false), ERR_RATE_LIMIT);
    }

    #[test]
    fn link_code_normalization_and_contract() {
        assert_eq!(normalize_link_code("abcde-fghjk").unwrap(), "ABCDEFGHJK");
        assert_eq!(normalize_link_code("  ABCDE FGHJK ").unwrap(), "ABCDEFGHJK");
        assert!(normalize_link_code("ABCDE-FGHJ").is_err());
        assert!(normalize_link_code("ABCDE-FGHJ0").is_err()); // 0 no está en el alfabeto
        assert!(normalize_link_code("ABCDE-FGHJI").is_err()); // I tampoco
        assert!(normalize_link_code("").is_err());

        let start = LinkStart { code: "ABCDE-FGHJK".into(), expires_at: "2026-12-21T04:00:00Z".into() };
        let value = serde_json::to_value(&start).unwrap();
        assert_eq!(value["code"], "ABCDE-FGHJK");
        assert_eq!(value["expiresAt"], "2026-12-21T04:00:00Z");

        assert_eq!(serde_json::to_value(LinkPoll::Pending).unwrap(), json!({ "status": "pending" }));
        assert_eq!(serde_json::to_value(LinkPoll::Expired).unwrap(), json!({ "status": "expired" }));
        let user = AccountUser { id: "uid".into(), email: "ana@example.com".into(), username: Some("ana".into()), created_at: None };
        let session = serde_json::to_value(LinkPoll::Session { user }).unwrap();
        assert_eq!(session["status"], "session");
        assert_eq!(session["user"]["username"], "ana");
    }

    #[test]
    fn device_id_is_stable() {
        let dir = temp_dir("device");
        let first = Accounts::new(dir.clone(), test_config()).unwrap().device_id;
        let second = Accounts::new(dir.clone(), test_config()).unwrap().device_id;
        assert!(!first.is_empty());
        assert_eq!(first, second);
        let raw: Value = serde_json::from_slice(&fs::read(dir.join(DEVICE_FILE)).unwrap()).unwrap();
        assert_eq!(raw["deviceId"], first.as_str());
        let _ = fs::remove_dir_all(dir);
    }
}
