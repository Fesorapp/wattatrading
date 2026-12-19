// Cliente HTTP hacia los proveedores — port de server/upstream.py de ChartDesk.
// Un único cliente con cookie jar (para la cookie de sesión de Yahoo) y el gestor de
// cookie + crumb que exigen las rutas v7/quote y v10/quoteSummary.
// Nunca se registra ni se devuelve el crumb en los errores.

use std::time::Duration;
use tokio::sync::Mutex;

pub const YAHOO_BASE: &str = "https://query1.finance.yahoo.com/";
pub const COOKIE_URL: &str = "https://fc.yahoo.com";
pub const CRUMB_URL: &str = "https://query1.finance.yahoo.com/v1/test/getcrumb";
pub const UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";
/// FRED bloquea agentes con aspecto de navegador; responde al instante a agentes de librería.
pub const TOOL_UA: &str = "curl/8.5.0";

pub struct Yahoo {
    client: reqwest::Client,
    crumb: Mutex<Option<String>>,
}

impl Yahoo {
    pub fn new() -> Self {
        let client = reqwest::Client::builder()
            .cookie_store(true)
            .user_agent(UA)
            .connect_timeout(Duration::from_secs(5))
            .timeout(Duration::from_secs(10))
            .build()
            .expect("no se pudo crear el cliente HTTP");
        Self {
            client,
            crumb: Mutex::new(None),
        }
    }

    async fn send(
        &self,
        url: &str,
        accept: &str,
        user_agent: Option<&str>,
    ) -> Result<(u16, Vec<u8>), String> {
        let mut req = self.client.get(url).header(reqwest::header::ACCEPT, accept);
        if let Some(agent) = user_agent {
            req = req.header(reqwest::header::USER_AGENT, agent);
        }
        let resp = req
            .send()
            .await
            .map_err(|e| format!("Sin conexión con el proveedor: {e}"))?;
        let status = resp.status().as_u16();
        let body = resp
            .bytes()
            .await
            .map_err(|e| format!("Respuesta interrumpida: {e}"))?
            .to_vec();
        Ok((status, body))
    }

    pub async fn get(&self, url: &str, accept: &str) -> Result<(u16, Vec<u8>), String> {
        self.send(url, accept, None).await
    }

    pub async fn get_with_ua(
        &self,
        url: &str,
        accept: &str,
        user_agent: &str,
    ) -> Result<(u16, Vec<u8>), String> {
        self.send(url, accept, Some(user_agent)).await
    }

    async fn acquire_crumb(&self) -> Result<String, String> {
        // fc.yahoo.com responde 404 pero deja la cookie de sesión en el jar del cliente.
        let _ = self.send(COOKIE_URL, "text/html,*/*", None).await?;
        let (status, body) = self.send(CRUMB_URL, "*/*", None).await?;
        let text = String::from_utf8_lossy(&body).trim().to_string();
        if status != 200 || !valid_crumb(&text) {
            return Err(format!(
                "crumb_unavailable: Yahoo respondió HTTP {status} sin crumb"
            ));
        }
        Ok(text)
    }

    pub async fn crumb(&self) -> Result<String, String> {
        let mut guard = self.crumb.lock().await;
        if let Some(current) = guard.as_ref() {
            return Ok(current.clone());
        }
        let fresh = self.acquire_crumb().await?;
        *guard = Some(fresh.clone());
        Ok(fresh)
    }

    async fn refresh_crumb(&self, bad: &str) -> Result<String, String> {
        let mut guard = self.crumb.lock().await;
        if let Some(current) = guard.as_ref() {
            if current != bad {
                return Ok(current.clone());
            }
        }
        *guard = None;
        let fresh = self.acquire_crumb().await?;
        *guard = Some(fresh.clone());
        Ok(fresh)
    }

    /// GET con crumb: ante un 401 renueva el crumb y reintenta una sola vez
    /// (port de App._get_with_crumb).
    pub async fn get_with_crumb(&self, url: &str, accept: &str) -> Result<(u16, Vec<u8>), String> {
        let sep = if url.contains('?') { '&' } else { '?' };
        let crumb = self.crumb().await?;
        let full = format!("{url}{sep}crumb={}", encode_component(&crumb));
        let (status, body) = self.get(&full, accept).await?;
        if status != 401 {
            return Ok((status, body));
        }
        let fresh = self.refresh_crumb(&crumb).await?;
        let full = format!("{url}{sep}crumb={}", encode_component(&fresh));
        let (status, body) = self.get(&full, accept).await?;
        if status == 401 {
            return Err("crumb_unavailable: Yahoo rechazó el crumb".into());
        }
        Ok((status, body))
    }
}

/// Un crumb válido son 8-20 caracteres ASCII imprimibles, sin '<' ni '{' (una página de
/// error HTML o JSON no es un crumb).
pub fn valid_crumb(text: &str) -> bool {
    let len = text.len();
    (8..=20).contains(&len)
        && text
            .chars()
            .all(|c| (33..127).contains(&(c as u32)) && c != '<' && c != '{')
}

/// Codifica como encodeURIComponent: letras, dígitos y - _ . ~ pasan; el resto en %XX.
pub fn encode_component(value: &str) -> String {
    let mut out = String::with_capacity(value.len() * 2);
    for b in value.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(b as char)
            }
            _ => out.push_str(&format!("%{b:02X}")),
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn crumb_validation() {
        assert!(valid_crumb("AbC123xyz9"));
        assert!(!valid_crumb("short"));
        assert!(!valid_crumb("<html>error-page</html>"));
        assert!(!valid_crumb("{\"error\":\"nope\"}"));
        assert!(!valid_crumb("has space inside"));
    }

    #[test]
    fn encodes_yahoo_symbols() {
        assert_eq!(encode_component("^GSPC"), "%5EGSPC");
        assert_eq!(encode_component("BTC-USD"), "BTC-USD");
        assert_eq!(encode_component("AAPL MSFT"), "AAPL%20MSFT");
        assert_eq!(encode_component("M&M.NS"), "M%26M.NS");
    }
}
