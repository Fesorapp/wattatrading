// Servidor MCP (Model Context Protocol) de WATATRADING.
//
// Se arranca con `wattatrading.exe --mcp`: el cliente de IA lo lanza como
// subproceso y habla JSON-RPC 2.0 por stdin/stdout (un mensaje JSON por línea,
// transporte estándar "stdio" de MCP). Las herramientas `wata_*` controlan la
// app de escritorio abierta a través del puente local (`bridge.rs`) y, para
// datos de mercado, funcionan aunque la app esté cerrada.

use crate::bridge::{app_data_dir, bridge_file_path, BridgeInfo};
use crate::market::{MarketService, CHART_RANGES, INTERVALS};
use serde_json::{json, Value};
use std::io::{self, BufRead, Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::sync::OnceLock;
use std::time::Duration;

const DEFAULT_PROTOCOL_VERSION: &str = "2025-06-18";
const SUPPORTED_PROTOCOL_VERSIONS: &[&str] = &["2025-06-18", "2025-03-26", "2024-11-05"];
const SCRIPTING_DOC: &str = include_str!("../../docs/SCRIPTING.md");
const RESOURCE_SCRIPTING: &str = "wata://docs/scripting";

const INSTRUCTIONS: &str = "\
Servidor MCP de WATATRADING, una terminal de trading de escritorio (datos de Yahoo Finance y FRED, cartera de práctica simulada y scripts wrun-ts compilados a WebAssembly).

- Para controlar la app en vivo, WATATRADING debe estar abierto en el escritorio. Las herramientas wata_* actúan sobre la ventana abierta: navegar por activos y temporalidades, abrir paneles, editar la lista de seguimiento, instalar/editar scripts, operar en la cartera simulada y ejecutar el testador.
- Antes de escribir o modificar un script wrun-ts, lee el recurso wata://docs/scripting. Usa wata_script_run para compilar y simular sin tocar la cartera ni el gráfico, y wata_script_save o wata_script_install para dejarlo instalado.
- Para probar estrategias con el registro del Laboratorio (IS/OOS 70/30, costes obligatorios y ranking persistente) usa wata_lab_templates, wata_lab_run, wata_lab_results y wata_lab_reveal_oos. Requieren la app abierta. El OOS de cada experimento solo se puede revelar una vez.
- wata_market_search, wata_market_quotes, wata_market_chart y wata_market_fred funcionan aunque la app esté cerrada.
- Todas las órdenes de wata_place_order son simuladas en la cartera de práctica local; no se envía nada a ningún bróker real.";

// ---------------------------------------------------------------------------
// Transporte stdio
// ---------------------------------------------------------------------------

/// Bucle principal del servidor MCP: lee mensajes JSON-RPC de stdin y escribe
/// las respuestas en stdout. Termina cuando el cliente cierra stdin.
pub fn run() {
    let stdin = io::stdin();
    let stdout = io::stdout();
    let mut out = io::BufWriter::new(stdout.lock());
    for line in stdin.lock().lines() {
        let line = match line {
            Ok(line) => line,
            Err(_) => break,
        };
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let message: Value = match serde_json::from_str(trimmed) {
            Ok(value) => value,
            Err(_) => {
                let _ = write_message(
                    &mut out,
                    &json!({
                        "jsonrpc": "2.0",
                        "id": Value::Null,
                        "error": { "code": -32700, "message": "JSON inválido" }
                    }),
                );
                continue;
            }
        };
        if let Some(response) = handle_message(&message) {
            if write_message(&mut out, &response).is_err() {
                break;
            }
        }
    }
}

fn write_message(out: &mut impl Write, message: &Value) -> io::Result<()> {
    let text = serde_json::to_string(message).unwrap_or_else(|_| "{}".to_string());
    out.write_all(text.as_bytes())?;
    out.write_all(b"\n")?;
    out.flush()
}

fn handle_message(message: &Value) -> Option<Value> {
    let method = message.get("method").and_then(Value::as_str);
    let id = message.get("id").cloned();
    let Some(method) = method else {
        return if id.is_some() {
            None
        } else if message.is_object() {
            Some(json!({
                "jsonrpc": "2.0",
                "id": Value::Null,
                "error": { "code": -32600, "message": "Mensaje JSON-RPC inválido" }
            }))
        } else {
            Some(json!({
                "jsonrpc": "2.0",
                "id": Value::Null,
                "error": { "code": -32600, "message": "Mensaje JSON-RPC inválido" }
            }))
        };
    };
    if method.starts_with("notifications/") {
        return None;
    }
    let outcome: Result<Value, (i64, String)> = match method {
        "initialize" => Ok(initialize_result(message)),
        "ping" => Ok(json!({})),
        "tools/list" => Ok(json!({ "tools": tools() })),
        "tools/call" => tools_call(message),
        "resources/list" => Ok(json!({ "resources": resources() })),
        "resources/read" => resources_read(message),
        "resources/templates/list" => Ok(json!({ "resourceTemplates": [] })),
        "logging/setLevel" => Ok(json!({})),
        _ => Err((-32601, format!("Método no soportado: {method}"))),
    };
    let Some(id) = id else {
        return None;
    };
    Some(match outcome {
        Ok(result) => json!({ "jsonrpc": "2.0", "id": id, "result": result }),
        Err((code, message)) => json!({
            "jsonrpc": "2.0",
            "id": id,
            "error": { "code": code, "message": message }
        }),
    })
}

fn initialize_result(message: &Value) -> Value {
    let requested = message
        .pointer("/params/protocolVersion")
        .and_then(Value::as_str)
        .unwrap_or(DEFAULT_PROTOCOL_VERSION);
    let protocol = if SUPPORTED_PROTOCOL_VERSIONS.contains(&requested) {
        requested.to_string()
    } else {
        DEFAULT_PROTOCOL_VERSION.to_string()
    };
    json!({
        "protocolVersion": protocol,
        "capabilities": {
            "tools": { "listChanged": false },
            "resources": { "subscribe": false, "listChanged": false }
        },
        "serverInfo": {
            "name": "wattatrading",
            "title": "WATATRADING",
            "version": env!("CARGO_PKG_VERSION")
        },
        "instructions": INSTRUCTIONS
    })
}

// ---------------------------------------------------------------------------
// Recursos
// ---------------------------------------------------------------------------

fn resources() -> Value {
    json!([
        {
            "uri": RESOURCE_SCRIPTING,
            "name": "Guía de scripts wrun-ts",
            "title": "WATATRADING · Scripts wrun-ts",
            "description": "Referencia del lenguaje wrun-ts (params, outputs, kit TA, estrategias, testador, biblioteca) para escribir scripts que aceptan wata_script_save y wata_script_run.",
            "mimeType": "text/markdown"
        }
    ])
}

fn resources_read(message: &Value) -> Result<Value, (i64, String)> {
    let uri = message
        .pointer("/params/uri")
        .and_then(Value::as_str)
        .ok_or_else(|| (-32602, "Falta params.uri.".to_string()))?;
    match uri {
        RESOURCE_SCRIPTING => Ok(json!({
            "contents": [{
                "uri": RESOURCE_SCRIPTING,
                "mimeType": "text/markdown",
                "text": SCRIPTING_DOC
            }]
        })),
        _ => Err((-32002, format!("Recurso no encontrado: {uri}"))),
    }
}

// ---------------------------------------------------------------------------
// Definición de herramientas
// ---------------------------------------------------------------------------

fn tool(name: &str, title: &str, description: &str, properties: Value, required: &[&str]) -> Value {
    json!({
        "name": name,
        "title": title,
        "description": description,
        "inputSchema": {
            "type": "object",
            "properties": properties,
            "required": required
        }
    })
}

fn range_property(description: &str) -> Value {
    json!({
        "type": "string",
        "enum": ["1D", "5D", "1M", "3M", "6M", "YTD", "1A", "5A", "MAX"],
        "description": description
    })
}

fn interval_property(description: &str) -> Value {
    json!({
        "type": "string",
        "enum": ["1m", "2m", "5m", "15m", "30m", "60m", "90m", "1d", "1wk", "1mo"],
        "description": description
    })
}

fn tools() -> Vec<Value> {
    vec![
        tool(
            "wata_status",
            "Estado de WATATRADING",
            "Comprueba si WATATRADING está abierto y devuelve un resumen del estado actual: activo, rango e intervalo visibles, si el visor está abierto, cartera (efectivo, capital, posiciones, órdenes abiertas), scripts instalados y versión. Úsala primero para orientarte.",
            json!({}),
            &[],
        ),
        tool(
            "wata_get_state",
            "Estado completo de la app",
            "Estado detallado de WATATRADING: cartera y posiciones con precio y ganancia, órdenes y últimas ejecuciones, lista de seguimiento, indicadores y scripts instalados con sus parámetros, salidas y declaración de estrategia. Si la app está cerrada, devuelve el último userdata.json guardado.",
            json!({}),
            &[],
        ),
        tool(
            "wata_navigate",
            "Navegar por el gráfico",
            "Cambia lo que se ve en WATATRADING: activo (ticker de Yahoo Finance como AAPL, NVDA, BTC-USD, ^GSPC, EURUSD=X o símbolo con exchange como BINANCE:BTCUSDT, BINANCE_FUTURES:BTCUSDT, COINBASE:BTC-USD, BYBIT:BTCUSDT), rango temporal, intervalo de velas, y abre o cierra el visor. Si el intervalo no cabe en el rango pedido, se ajusta el rango; en exchanges cripto no existen 2m ni 90m. Devuelve la vista resultante.",
            json!({
                "symbol": { "type": "string", "description": "Ticker de Yahoo Finance (AAPL, BTC-USD, ^GSPC, EURUSD=X) o símbolo con exchange (BINANCE:BTCUSDT, BINANCE_FUTURES:BTCUSDT, COINBASE:BTC-USD, BYBIT:BTCUSDT, BYBIT_FUTURES:BTCUSDT)." },
                "range": range_property("Rango temporal de la vista (por defecto se conserva el actual)."),
                "interval": interval_property("Intervalo de las velas (por defecto se conserva el actual)."),
                "viewer": { "type": "boolean", "description": "true abre el visor de gráfico a pantalla completa; false vuelve al panel principal." }
            }),
            &[],
        ),
        tool(
            "wata_open_panel",
            "Mostrar panel en la interfaz",
            "Muestra un panel en la ventana para el usuario: 'dashboard' (panel principal), 'viewer' (visor de gráfico), 'scripts' (diálogo de indicadores/scripts) o 'indicators' (diálogo de indicadores). Con panel 'scripts' puedes indicar scriptId para abrir los ajustes de ese script.",
            json!({
                "panel": {
                    "type": "string",
                    "enum": ["dashboard", "viewer", "scripts", "indicators"],
                    "description": "Panel que se muestra en la ventana."
                },
                "scriptId": { "type": "string", "description": "Id del script cuyos ajustes se abren (solo con panel 'scripts')." }
            }),
            &["panel"],
        ),
        tool(
            "wata_watchlist_add",
            "Añadir a la lista de seguimiento",
            "Añade un símbolo a la lista de seguimiento de WATATRADING. La sección se deduce del tipo de símbolo si no se indica (Favoritos, Índices, Cripto, Macro).",
            json!({
                "symbol": { "type": "string", "description": "Ticker a añadir, p. ej. MSFT, BTC-USD o BINANCE:BTCUSDT." },
                "name": { "type": "string", "description": "Nombre visible del activo (opcional)." },
                "section": { "type": "string", "description": "Sección de la lista (opcional): Favoritos, Índices, Cripto o Macro." }
            }),
            &["symbol"],
        ),
        tool(
            "wata_watchlist_remove",
            "Quitar de la lista de seguimiento",
            "Quita un símbolo de la lista de seguimiento de WATATRADING.",
            json!({
                "symbol": { "type": "string", "description": "Ticker a quitar de la lista." }
            }),
            &["symbol"],
        ),
        tool(
            "wata_place_order",
            "Colocar orden simulada",
            "Coloca una orden en la cartera de práctica de WATATRADING. type 'market' se ejecuta al precio actual; 'limit' queda abierta hasta que el precio cruce limitPrice. quantity va en unidades del activo. Si falla (poder de compra, cantidad, índice no operable) devuelve el motivo.",
            json!({
                "symbol": { "type": "string", "description": "Ticker operable, p. ej. AAPL, BTC-USD o BINANCE:BTCUSDT." },
                "side": { "type": "string", "enum": ["buy", "sell"], "description": "Compra o venta." },
                "type": { "type": "string", "enum": ["market", "limit"], "description": "Orden a mercado o limitada." },
                "quantity": { "type": "number", "exclusiveMinimum": 0, "description": "Cantidad en unidades del activo." },
                "limitPrice": { "type": "number", "exclusiveMinimum": 0, "description": "Precio límite (obligatorio si type es 'limit')." }
            }),
            &["symbol", "side", "type", "quantity"],
        ),
        tool(
            "wata_cancel_order",
            "Cancelar orden abierta",
            "Cancela una orden límite abierta de la cartera de práctica. El id se obtiene con wata_get_state o wata_place_order (empieza por 'ord_').",
            json!({
                "orderId": { "type": "string", "description": "Id de la orden abierta." }
            }),
            &["orderId"],
        ),
        tool(
            "wata_catalog_list",
            "Listar la Biblioteca",
            "Lista la Biblioteca de WATATRADING: indicadores y estrategias wrun-ts propios con id, nombre, descripción, categoría y si están instalados. Filtra por categoría (Medias, Osciladores, Volatilidad, Tendencia, Volumen, Estrategias) y por texto. Con includeSource=true incluye el código wrun-ts de cada entrada.",
            json!({
                "query": { "type": "string", "description": "Texto a buscar en nombre, descripción o categoría." },
                "category": { "type": "string", "description": "Categoría exacta: Medias, Osciladores, Volatilidad, Tendencia, Volumen o Estrategias." },
                "includeSource": { "type": "boolean", "description": "true para incluir el código wrun-ts de cada entrada." }
            }),
            &[],
        ),
        tool(
            "wata_script_install",
            "Instalar de la Biblioteca",
            "Instala en el gráfico una entrada de la Biblioteca (indicador o estrategia) por su catalogId. Si ya está instalada no la duplica. Requiere la app abierta.",
            json!({
                "catalogId": { "type": "string", "description": "Id de la entrada en la Biblioteca (ver wata_catalog_list)." }
            }),
            &["catalogId"],
        ),
        tool(
            "wata_script_uninstall",
            "Desinstalar de la Biblioteca",
            "Quita del gráfico el script instalado que corresponde a un catalogId de la Biblioteca.",
            json!({
                "catalogId": { "type": "string", "description": "Id de la entrada en la Biblioteca." }
            }),
            &["catalogId"],
        ),
        tool(
            "wata_script_toggle",
            "Activar o desactivar script",
            "Activa o desactiva un script instalado (por id o por catalogId) sin borrarlo.",
            json!({
                "id": { "type": "string", "description": "Id del script instalado." },
                "catalogId": { "type": "string", "description": "Id de Biblioteca del script instalado (alternativa a id)." },
                "enabled": { "type": "boolean", "description": "true para activarlo, false para ocultarlo." }
            }),
            &["enabled"],
        ),
        tool(
            "wata_script_save",
            "Guardar script en el gráfico",
            "Crea o actualiza un script en el gráfico. Acepta wrun-ts (marca //@lang=wrun-ts; consulta el recurso wata://docs/scripting) o el mini-lenguaje antiguo. Valida compilando y ejecutando sobre las velas cargadas del activo actual; si hay error devuelve el mensaje en español con línea y columna y no guarda nada. Sin id crea uno nuevo; con id actualiza nombre y código.",
            json!({
                "id": { "type": "string", "description": "Id del script existente a actualizar (omítelo para crear uno nuevo)." },
                "name": { "type": "string", "description": "Nombre visible (máx. 60 caracteres)." },
                "source": { "type": "string", "description": "Código del script (máx. 16000 caracteres)." },
                "catalogId": { "type": "string", "description": "Id de Biblioteca si el script procede de una entrada convertida (opcional)." }
            }),
            &["name", "source"],
        ),
        tool(
            "wata_script_delete",
            "Borrar script del gráfico",
            "Elimina un script instalado del gráfico por su id.",
            json!({
                "id": { "type": "string", "description": "Id del script a eliminar." }
            }),
            &["id"],
        ),
        tool(
            "wata_script_configure",
            "Configurar script",
            "Cambia los ajustes de un script instalado: valores de sus param(...) y estilo (color #RRGGBB y visibilidad) de sus output(...). En params cada clave es el nombre del param: número para number/int, booleano para bool y para choice el índice (0, 1…) o el texto de la opción. En plotStyles cada clave es el nombre de la salida: { color, visible }. Con reset=true vuelve a sus valores por defecto.",
            json!({
                "id": { "type": "string", "description": "Id del script instalado." },
                "catalogId": { "type": "string", "description": "Id de Biblioteca del script instalado (alternativa a id)." },
                "params": { "type": "object", "description": "Valores por nombre de param: { \"periodo\": 10 }." },
                "plotStyles": { "type": "object", "description": "Estilo por salida: { \"rsi\": { \"color\": \"#22D3EE\", \"visible\": true } }." },
                "reset": { "type": "boolean", "description": "true para restablecer todos los ajustes del script." }
            }),
            &[],
        ),
        tool(
            "wata_script_run",
            "Probar o simular script",
            "Compila y ejecuta un script wrun-ts sobre las velas del activo, rango e intervalo indicados (por defecto los de la vista actual) y devuelve el último valor de cada output y, si declara strategy(...), las métricas del testador y las operaciones. Úsala para validar y ajustar estrategias antes de guardarlas o instalarlas. El script puede venir en source o ser uno ya instalado (id o catalogId); params permite probar valores sin guardarlos. No modifica la cartera ni el gráfico.",
            json!({
                "source": { "type": "string", "description": "Código wrun-ts a probar." },
                "id": { "type": "string", "description": "Id de un script instalado a probar (alternativa a source)." },
                "catalogId": { "type": "string", "description": "Id de Biblioteca de un script instalado a probar." },
                "symbol": { "type": "string", "description": "Ticker a usar (por defecto el activo de la vista actual)." },
                "range": range_property("Rango temporal (por defecto el de la vista actual)."),
                "interval": interval_property("Intervalo de velas (por defecto el de la vista actual)."),
                "params": { "type": "object", "description": "Valores de param(...) para esta prueba: { \"periodo\": 20 }." },
                "tradeLimit": { "type": "integer", "minimum": 1, "maximum": 200, "description": "Máximo de operaciones cerradas a devolver (por defecto 30)." }
            }),
            &[],
        ),
        tool(
            "wata_lab_templates",
            "Plantillas y datasets del Laboratorio",
            "Lista las plantillas de estrategia del Laboratorio (id, versión, parámetros con rango y paso, reglas, perfil de ejecución y dataset requerido si lo hay), los datasets disponibles (demo, Binance/Bybit y Candl Replay USDJPY 5M) y las reglas del harness: reparto IS/OOS 70/30, ejecución editable por plantilla (riesgo, stop, lado y costes no nulos en bps o pips) y llenado en apertura siguiente. Requiere la app abierta. Empieza siempre por aquí para conocer templateId y datasetId.",
            json!({}),
            &[],
        ),
        tool(
            "wata_lab_run",
            "Ejecutar experimento del Laboratorio",
            "Ejecuta una estrategia en el harness del Laboratorio sobre el tramo en muestra (IS, primeras 70 % velas) y guarda el experimento en el historial con su inputHash. Indica templateId (plantilla existente con un params válido) o source (código wrun-ts nuevo con onBar(); ejecución por defecto: stop de seguridad 4 % y caída máxima 20 %). En plantillas puedes pasar execution para ajustar riesgo, stop, lado y costes; los costes deben ser mayores que cero. Devuelve métricas IS, avisos, id del experimento y una muestra de operaciones. El OOS queda congelado: solo wata_lab_reveal_oos lo revela, una sola vez. Requiere la app abierta.",
            json!({
                "templateId": { "type": "string", "description": "Id de plantilla (p. ej. cruce-emas-2atr). Alternativa a source." },
                "source": { "type": "string", "description": "Código wrun-ts nuevo de la estrategia. Alternativa a templateId." },
                "name": { "type": "string", "description": "Nombre legible para una estrategia con source." },
                "strategyId": { "type": "string", "description": "Id estable opcional para una estrategia con source." },
                "strategyVersion": { "type": "string", "description": "Versión opcional para una estrategia con source (por defecto 0.1.0)." },
                "params": { "type": "object", "description": "Valores de parámetros: { \"rapida\": 20, \"lenta\": 50 }. Si faltan, se usan los valores por defecto." },
                "execution": { "type": "object", "description": "Ajustes opcionales de ejecución sobre la plantilla: riskPct, safetyStop {mode, value}, allowedSide (long/short/both), commissionBps, halfSpreadBps, slippageBps y, en plantillas forex, halfSpreadPips y slippagePips." },
                "datasetId": { "type": "string", "description": "Dataset del Laboratorio (ver wata_lab_templates). Por defecto el dataset demo." },
                "tradeLimit": { "type": "integer", "minimum": 1, "maximum": 50, "description": "Operaciones cerradas a devolver en la respuesta (por defecto 10)." }
            }),
            &[],
        ),
        tool(
            "wata_lab_results",
            "Historial y ranking del Laboratorio",
            "Devuelve los experimentos guardados en el Laboratorio con sus métricas IS, avisos y estado OOS (el OOS solo incluye métricas si ya fue revelado). Ordena por la métrica indicada (por defecto returnPct) y permite filtrar por datasetId y templateId. Úsala para comparar variantes y decidir la siguiente hipótesis. Requiere la app abierta.",
            json!({
                "datasetId": { "type": "string", "description": "Filtra por dataset." },
                "templateId": { "type": "string", "description": "Filtra por plantilla." },
                "metric": {
                    "type": "string",
                    "enum": ["returnPct", "maxDrawdownPct", "profitFactor", "sharpe", "winRatePct", "expectancyR", "trades"],
                    "description": "Métrica IS de ordenación (por defecto returnPct)."
                },
                "limit": { "type": "integer", "minimum": 1, "maximum": 100, "description": "Máximo de experimentos a devolver (por defecto 20)." },
                "includeSource": { "type": "boolean", "description": "true para incluir el código wrun-ts guardado de cada estrategia." }
            }),
            &[],
        ),
        tool(
            "wata_lab_reveal_oos",
            "Revelar OOS del Laboratorio (una vez)",
            "Evalúa el tramo fuera de muestra (OOS, últimas 30 % velas) de un experimento guardado y lo fija en su registro. Solo se puede revelar una vez por experimento: un segundo intento devuelve error. Devuelve las métricas OOS y el experimento actualizado. Requiere la app abierta.",
            json!({
                "experimentId": { "type": "string", "description": "Id del experimento (completo o prefijo único de al menos 8 caracteres) devuelto por wata_lab_run o wata_lab_results." }
            }),
            &["experimentId"],
        ),
        tool(
            "wata_pine_convert",
            "Convertir Pine a wrun-ts",
            "Convierte un script de Pine Script open source (subconjunto: input.*, ta.*, plot, hline, colores y asignaciones) a wrun-ts y avisa de lo que no se pudo traducir. No ejecuta Pine propietario ni cubre todo el lenguaje. Devuelve title, source y warnings; después puedes guardarlo con wata_script_save.",
            json!({
                "source": { "type": "string", "description": "Código Pine Script open source a convertir." }
            }),
            &["source"],
        ),
        tool(
            "wata_market_search",
            "Buscar símbolos",
            "Busca activos por nombre o ticker en Yahoo Finance, Binance Spot, Binance Futuros, Coinbase y Bybit. Con query vacía devuelve el catálogo popular filtrado por categoría y exchange. Devuelve símbolo canónico (p. ej. BINANCE:BTCUSDT), nombre, exchange, tipo, categoría y símbolo legible.",
            json!({
                "query": { "type": "string", "description": "Texto a buscar, p. ej. 'nvidia', 'bitcoin' o 'BTC'. Vacío u omitido para ver el catálogo popular." },
                "category": {
                    "type": "string",
                    "enum": ["todas", "acciones", "futuros", "cripto", "materias-primas", "indices", "divisas"],
                    "description": "Filtro de categoría (por defecto 'todas')."
                },
                "exchange": {
                    "type": "string",
                    "enum": ["todos", "yahoo", "binance", "binance_futures", "coinbase", "bybit", "bybit_futures"],
                    "description": "Filtro por exchange con API pública (por defecto 'todos')."
                }
            }),
            &[],
        ),
        tool(
            "wata_market_quotes",
            "Cotizaciones actuales",
            "Cotizaciones actuales de Yahoo Finance, Binance Spot/Futuros, Coinbase y Bybit (precio, cambio, cambio %, máximo/mínimo del día, volumen, estado de mercado, moneda) para hasta 50 símbolos. Acepta tickers de Yahoo y símbolos con prefijo de exchange. Funciona aunque la app esté cerrada.",
            json!({
                "symbols": {
                    "type": "array",
                    "items": { "type": "string" },
                    "minItems": 1,
                    "maxItems": 50,
                    "description": "Tickers a consultar, p. ej. [\"AAPL\", \"NVDA\", \"BTC-USD\", \"BINANCE:BTCUSDT\", \"COINBASE:BTC-USD\", \"BYBIT:ETHUSDT\"]."
                }
            }),
            &["symbols"],
        ),
        tool(
            "wata_market_chart",
            "Velas OHLCV",
            "Descarga velas OHLCV de Yahoo Finance, Binance Spot/Futuros, Coinbase o Bybit para un símbolo y devuelve los metadatos del activo, el total de velas y las últimas N velas (por defecto 30, máximo 300) con su cierre. Acepta tickers de Yahoo (sin prefijo) y símbolos con prefijo de exchange. Funciona aunque la app esté cerrada. Para intradía (1m–90m) usa rangos cortos (1D–5D o 1M); para 1d usa 6M–MAX. En exchanges cripto no existen 2m ni 90m.",
            json!({
                "symbol": { "type": "string", "description": "Ticker de Yahoo (AAPL, BTC-USD, ^GSPC) o símbolo con exchange: BINANCE:BTCUSDT, BINANCE_FUTURES:BTCUSDT, COINBASE:BTC-USD, BYBIT:BTCUSDT, BYBIT_FUTURES:BTCUSDT." },
                "range": range_property("Rango temporal (por defecto 6M)."),
                "interval": interval_property("Intervalo de velas (por defecto 1d)."),
                "limit": { "type": "integer", "minimum": 1, "maximum": 300, "description": "Cuántas velas recientes devolver (por defecto 30)." },
                "prepost": { "type": "boolean", "description": "true para incluir operaciones previas y posteriores al mercado." }
            }),
            &["symbol"],
        ),
        tool(
            "wata_market_fred",
            "Serie macroeconómica (FRED)",
            "Descarga una serie macroeconómica de FRED (Reserva Federal de San Luis), p. ej. DFF (tipos de interés), CPIAUCSL (inflación), T10Y2Y (pendiente de tipos) o UNRATE (desempleo). Funciona aunque la app esté cerrada.",
            json!({
                "id": { "type": "string", "description": "Id de la serie en FRED, p. ej. DFF, CPIAUCSL, T10Y2Y, UNRATE." }
            }),
            &["id"],
        ),
    ]
}

// ---------------------------------------------------------------------------
// Ejecución de herramientas
// ---------------------------------------------------------------------------

fn tools_call(message: &Value) -> Result<Value, (i64, String)> {
    let params = message.get("params").cloned().unwrap_or(Value::Null);
    let name = params
        .get("name")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|name| !name.is_empty())
        .ok_or_else(|| (-32602, "Falta params.name.".to_string()))?;
    if !tools()
        .iter()
        .any(|tool| tool.get("name").and_then(Value::as_str) == Some(name))
    {
        return Err((-32602, format!("Herramienta desconocida: {name}")));
    }
    let args = match params.get("arguments") {
        Some(Value::Object(map)) => Value::Object(map.clone()),
        None | Some(Value::Null) => json!({}),
        _ => return Err((-32602, "params.arguments debe ser un objeto.".to_string())),
    };
    Ok(match call_tool(name, &args) {
        Ok(result) => tool_ok(&result),
        Err(error) => tool_error(&error),
    })
}

fn tool_ok(value: &Value) -> Value {
    let text = serde_json::to_string_pretty(value).unwrap_or_else(|_| "{}".to_string());
    let mut result = json!({
        "content": [{ "type": "text", "text": text }],
        "isError": false
    });
    if value.is_object() {
        result["structuredContent"] = value.clone();
    }
    result
}

fn tool_error(message: &str) -> Value {
    json!({
        "content": [{ "type": "text", "text": message }],
        "isError": true
    })
}

fn call_tool(name: &str, args: &Value) -> Result<Value, String> {
    match name {
        "wata_status" => tool_status(),
        "wata_get_state" => match bridge_call("state.get", &json!({})) {
            BridgeOutcome::Ok(value) => Ok(value),
            BridgeOutcome::Failed(error) => Err(error),
            BridgeOutcome::NotRunning => read_saved_state(),
        },
        "wata_navigate" => {
            let mut params = pick(args, &["symbol", "range", "interval", "viewer"]);
            if let Some(symbol) = params.get("symbol").and_then(Value::as_str) {
                let cleaned = clean_symbol(symbol)?;
                if let Some(map) = params.as_object_mut() {
                    map.insert("symbol".to_string(), Value::String(cleaned));
                }
            }
            ui_call("ui.navigate", &params)
        }
        "wata_open_panel" => {
            let panel = required_string(args, "panel")?.to_ascii_lowercase();
            if !matches!(
                panel.as_str(),
                "dashboard" | "viewer" | "scripts" | "indicators" | "lab"
            ) {
                return Err(
                    "panel debe ser 'dashboard', 'viewer', 'scripts', 'indicators' o 'lab'."
                        .into(),
                );
            }
            let mut params = json!({ "panel": panel });
            if let Some(script_id) = optional_string(args, "scriptId") {
                params["scriptId"] = Value::String(script_id);
            }
            ui_call("ui.open_panel", &params)
        }
        "wata_watchlist_add" => {
            let symbol = clean_symbol(&required_string(args, "symbol")?)?;
            let mut params = json!({ "symbol": symbol });
            if let Some(name) = optional_string(args, "name") {
                params["name"] = Value::String(name);
            }
            if let Some(section) = optional_string(args, "section") {
                params["section"] = Value::String(section);
            }
            ui_call("watchlist.add", &params)
        }
        "wata_watchlist_remove" => {
            let symbol = clean_symbol(&required_string(args, "symbol")?)?;
            ui_call("watchlist.remove", &json!({ "symbol": symbol }))
        }
        "wata_place_order" => {
            let symbol = clean_symbol(&required_string(args, "symbol")?)?;
            let side = required_string(args, "side")?.to_ascii_lowercase();
            if side != "buy" && side != "sell" {
                return Err("side debe ser 'buy' o 'sell'.".into());
            }
            let order_type = required_string(args, "type")?.to_ascii_lowercase();
            if order_type != "market" && order_type != "limit" {
                return Err("type debe ser 'market' o 'limit'.".into());
            }
            let quantity = args
                .get("quantity")
                .and_then(Value::as_f64)
                .ok_or_else(|| "Falta el argumento numérico 'quantity'.".to_string())?;
            if !quantity.is_finite() || quantity <= 0.0 {
                return Err("quantity debe ser un número mayor que cero.".into());
            }
            let mut params = json!({
                "symbol": symbol,
                "side": side,
                "type": order_type,
                "quantity": quantity
            });
            if let Some(limit) = args.get("limitPrice").and_then(Value::as_f64) {
                if !limit.is_finite() || limit <= 0.0 {
                    return Err("limitPrice debe ser un número mayor que cero.".into());
                }
                params["limitPrice"] = json!(limit);
            } else if order_type == "limit" {
                return Err("Una orden limit necesita 'limitPrice'.".into());
            }
            ui_call("portfolio.order", &params)
        }
        "wata_cancel_order" => {
            let order_id = required_string(args, "orderId")?;
            ui_call("portfolio.cancel_order", &json!({ "orderId": order_id }))
        }
        "wata_catalog_list" => {
            let params = pick(args, &["query", "category", "includeSource"]);
            ui_call("script.catalog", &params)
        }
        "wata_script_install" => {
            let catalog_id = required_string(args, "catalogId")?;
            ui_call("script.install", &json!({ "catalogId": catalog_id }))
        }
        "wata_script_uninstall" => {
            let catalog_id = required_string(args, "catalogId")?;
            ui_call("script.uninstall", &json!({ "catalogId": catalog_id }))
        }
        "wata_script_toggle" => {
            let enabled = args
                .get("enabled")
                .and_then(Value::as_bool)
                .ok_or_else(|| "Falta el argumento booleano 'enabled' (true o false).".to_string())?;
            let mut params = pick(args, &["id", "catalogId"]);
            if params.get("id").is_none() && params.get("catalogId").is_none() {
                return Err("Indica 'id' o 'catalogId' del script.".into());
            }
            params["enabled"] = json!(enabled);
            ui_call("script.toggle", &params)
        }
        "wata_script_save" => {
            let name = required_string(args, "name")?;
            let source = args
                .get("source")
                .and_then(Value::as_str)
                .map(str::to_string)
                .filter(|source| !source.trim().is_empty())
                .ok_or_else(|| "Falta el argumento 'source' con el código del script.".to_string())?;
            let mut params = json!({ "name": name, "source": source });
            if let Some(id) = optional_string(args, "id") {
                params["id"] = Value::String(id);
            }
            if let Some(catalog_id) = optional_string(args, "catalogId") {
                params["catalogId"] = Value::String(catalog_id);
            }
            ui_call("script.save", &params)
        }
        "wata_script_delete" => {
            let id = required_string(args, "id")?;
            ui_call("script.delete", &json!({ "id": id }))
        }
        "wata_script_configure" => {
            let params = pick(args, &["id", "catalogId", "params", "plotStyles", "reset"]);
            if params.get("id").is_none() && params.get("catalogId").is_none() {
                return Err("Indica 'id' o 'catalogId' del script.".into());
            }
            if let Some(value) = params.get("params") {
                if !value.is_object() {
                    return Err("'params' debe ser un objeto { nombre: valor }.".into());
                }
            }
            if let Some(value) = params.get("plotStyles") {
                if !value.is_object() {
                    return Err("'plotStyles' debe ser un objeto { salida: { color, visible } }.".into());
                }
            }
            ui_call("script.configure", &params)
        }
        "wata_script_run" => {
            let params = pick(
                args,
                &["source", "id", "catalogId", "symbol", "range", "interval", "params", "tradeLimit"],
            );
            if params.get("source").is_none()
                && params.get("id").is_none()
                && params.get("catalogId").is_none()
            {
                return Err("Indica el código en 'source' o un script instalado con 'id'/'catalogId'.".into());
            }
            if params.get("params").is_some_and(|value| !value.is_object()) {
                return Err("'params' debe ser un objeto { nombre: valor }.".into());
            }
            ui_call("script.run", &params)
        }
        "wata_pine_convert" => {
            let source = args
                .get("source")
                .and_then(Value::as_str)
                .map(str::to_string)
                .filter(|source| !source.trim().is_empty())
                .ok_or_else(|| "Falta el argumento 'source' con el código Pine.".to_string())?;
            ui_call("pine.convert", &json!({ "source": source }))
        }
        "wata_lab_templates" => ui_call("lab.templates", &json!({})),
        "wata_lab_run" => {
            let params = pick(
                args,
                &[
                    "templateId",
                    "source",
                    "name",
                    "strategyId",
                    "strategyVersion",
                    "params",
                    "execution",
                    "datasetId",
                    "tradeLimit",
                ],
            );
            let has_template = params.get("templateId").is_some();
            let has_source = params.get("source").is_some();
            if !has_template && !has_source {
                return Err(
                    "Indica una plantilla con 'templateId' o el código wrun-ts en 'source'."
                        .into(),
                );
            }
            if has_template && has_source {
                return Err("Indica 'templateId' o 'source', no ambos.".into());
            }
            if params.get("params").is_some_and(|value| !value.is_object()) {
                return Err("'params' debe ser un objeto { nombre: valor }.".into());
            }
            if params.get("execution").is_some_and(|value| !value.is_object()) {
                return Err("'execution' debe ser un objeto con los campos editables.".into());
            }
            if let Some(limit) = params.get("tradeLimit") {
                let valid = limit
                    .as_f64()
                    .is_some_and(|value| value.fract() == 0.0 && (1.0..=50.0).contains(&value));
                if !valid {
                    return Err("tradeLimit debe ser un entero entre 1 y 50.".into());
                }
            }
            ui_call("lab.run", &params)
        }
        "wata_lab_results" => {
            let params = pick(
                args,
                &[
                    "datasetId",
                    "templateId",
                    "metric",
                    "limit",
                    "includeSource",
                ],
            );
            if let Some(metric) = params.get("metric").and_then(Value::as_str) {
                if !matches!(
                    metric,
                    "returnPct"
                        | "maxDrawdownPct"
                        | "profitFactor"
                        | "sharpe"
                        | "winRatePct"
                        | "expectancyR"
                        | "trades"
                ) {
                    return Err(
                        "metric no válida. Usa returnPct, maxDrawdownPct, profitFactor, sharpe, winRatePct, expectancyR o trades."
                            .into(),
                    );
                }
            }
            if let Some(limit) = params.get("limit") {
                let valid = limit
                    .as_f64()
                    .is_some_and(|value| value.fract() == 0.0 && (1.0..=100.0).contains(&value));
                if !valid {
                    return Err("limit debe ser un entero entre 1 y 100.".into());
                }
            }
            ui_call("lab.results", &params)
        }
        "wata_lab_reveal_oos" => {
            let experiment_id = required_string(args, "experimentId")?;
            ui_call(
                "lab.reveal_oos",
                &json!({ "experimentId": experiment_id }),
            )
        }
        "wata_market_search" => {
            let query = optional_string(args, "query").unwrap_or_default();
            let category = optional_string(args, "category");
            let exchange = optional_string(args, "exchange");
            let results = market_search(&query, category.as_deref(), exchange.as_deref())?;
            Ok(json!({
                "query": query,
                "category": category.unwrap_or_else(|| "todas".into()),
                "exchange": exchange.unwrap_or_else(|| "todos".into()),
                "results": results
            }))
        }
        "wata_market_quotes" => {
            let symbols = required_string_list(args, "symbols")?;
            if symbols.len() > 50 {
                return Err("Máximo 50 símbolos por consulta.".into());
            }
            let quotes = market_quotes(&symbols)?;
            Ok(json!({ "symbols": symbols, "quotes": quotes }))
        }
        "wata_market_chart" => market_chart(args),
        "wata_market_fred" => {
            let id = required_string(args, "id")?;
            let points = market_fred(&id)?;
            let count = points.as_array().map(Vec::len).unwrap_or(0);
            Ok(json!({ "id": id, "count": count, "points": points }))
        }
        _ => Err(format!("Herramienta no implementada: {name}")),
    }
}

fn tool_status() -> Result<Value, String> {
    match bridge_call("state.get", &json!({})) {
        BridgeOutcome::Ok(state) => {
            let scripts = state
                .get("scripts")
                .and_then(Value::as_array)
                .cloned()
                .unwrap_or_default();
            let active_scripts = scripts
                .iter()
                .filter(|script| script.get("enabled").and_then(Value::as_bool).unwrap_or(false))
                .count();
            let portfolio = state.get("portfolio").cloned().unwrap_or(Value::Null);
            let positions = portfolio
                .get("positions")
                .and_then(Value::as_array)
                .map(Vec::len)
                .unwrap_or(0);
            let open_orders = portfolio
                .get("openOrders")
                .and_then(Value::as_array)
                .map(Vec::len)
                .unwrap_or(0);
            let watchlist = state
                .get("watchlist")
                .and_then(Value::as_array)
                .map(Vec::len)
                .unwrap_or(0);
            let names: Vec<Value> = scripts
                .iter()
                .filter_map(|script| script.get("name").cloned())
                .collect();
            Ok(json!({
                "appOpen": true,
                "version": state.pointer("/app/version"),
                "view": state.get("view"),
                "portfolio": {
                    "cash": portfolio.get("cash"),
                    "equity": portfolio.get("equity"),
                    "totalPnlPercent": portfolio.get("totalPnlPercent"),
                    "positions": positions,
                    "openOrders": open_orders
                },
                "scripts": {
                    "installed": scripts.len(),
                    "active": active_scripts,
                    "names": names
                },
                "watchlist": watchlist
            }))
        }
        BridgeOutcome::Failed(error) => Err(error),
        BridgeOutcome::NotRunning => {
            let state_saved = app_data_dir()
                .map(|dir| dir.join("userdata.json").exists())
                .unwrap_or(false);
            Ok(json!({
                "appOpen": false,
                "version": env!("CARGO_PKG_VERSION"),
                "note": "La app de escritorio no está abierta. Las herramientas de interfaz, scripts y cartera necesitan WATATRADING abierto; wata_market_* sí funcionan sin la app.",
                "savedState": state_saved,
                "bridgeFile": bridge_file_path().map(|path| path.to_string_lossy().to_string())
            }))
        }
    }
}

fn read_saved_state() -> Result<Value, String> {
    let Some(dir) = app_data_dir() else {
        return Err("No se pudo localizar la carpeta de datos de WATATRADING.".into());
    };
    let path = dir.join("userdata.json");
    let raw = std::fs::read(&path).map_err(|_| {
        "WATATRADING no está abierto y todavía no hay un estado guardado (userdata.json)."
            .to_string()
    })?;
    let state: Value = serde_json::from_slice(&raw)
        .map_err(|e| format!("userdata.json no se pudo leer: {e}"))?;
    Ok(json!({
        "source": "archivo",
        "note": "La app no está abierta: se muestra el último estado guardado en disco. Para cambiarlo, abre WATATRADING.",
        "stateFile": path.to_string_lossy(),
        "state": state
    }))
}

// ---------------------------------------------------------------------------
// Datos de mercado (puente o en proceso)
// ---------------------------------------------------------------------------

fn headless_market() -> &'static MarketService {
    static MARKET: OnceLock<MarketService> = OnceLock::new();
    MARKET.get_or_init(MarketService::new)
}

fn market_search(query: &str, category: Option<&str>, exchange: Option<&str>) -> Result<Value, String> {
    let mut params = json!({ "query": query });
    if let Some(category) = category {
        params["category"] = json!(category);
    }
    if let Some(exchange) = exchange {
        params["exchange"] = json!(exchange);
    }
    match bridge_call("market.search", &params) {
        BridgeOutcome::Ok(value) => Ok(value),
        BridgeOutcome::Failed(error) => Err(error),
        BridgeOutcome::NotRunning => {
            let results = tauri::async_runtime::block_on(headless_market().search(
                query, category, exchange,
            ))?;
            serde_json::to_value(results).map_err(|e| e.to_string())
        }
    }
}

fn market_quotes(symbols: &[String]) -> Result<Value, String> {
    match bridge_call("market.quotes", &json!({ "symbols": symbols })) {
        BridgeOutcome::Ok(value) => Ok(value),
        BridgeOutcome::Failed(error) => Err(error),
        BridgeOutcome::NotRunning => {
            let quotes = tauri::async_runtime::block_on(headless_market().quotes(symbols))?;
            serde_json::to_value(quotes).map_err(|e| e.to_string())
        }
    }
}

fn market_fred(id: &str) -> Result<Value, String> {
    match bridge_call("market.fred", &json!({ "id": id })) {
        BridgeOutcome::Ok(value) => Ok(value),
        BridgeOutcome::Failed(error) => Err(error),
        BridgeOutcome::NotRunning => {
            let points = tauri::async_runtime::block_on(headless_market().fred(id))?;
            serde_json::to_value(points).map_err(|e| e.to_string())
        }
    }
}

fn market_chart(args: &Value) -> Result<Value, String> {
    let symbol = clean_symbol(&required_string(args, "symbol")?)?;
    let range_key = optional_string(args, "range").unwrap_or_else(|| "6M".to_string());
    let range = normalize_range(&range_key)?;
    let interval = optional_string(args, "interval").unwrap_or_else(|| "1d".to_string());
    if !INTERVALS.contains(&interval.as_str()) {
        return Err(format!(
            "Intervalo no válido: {interval}. Usa 1m, 2m, 5m, 15m, 30m, 60m, 90m, 1d, 1wk o 1mo."
        ));
    }
    let prepost = args.get("prepost").and_then(Value::as_bool).unwrap_or(false);
    let limit = args
        .get("limit")
        .and_then(Value::as_u64)
        .unwrap_or(30)
        .clamp(1, 300) as usize;

    let chart = match bridge_call(
        "market.chart",
        &json!({ "symbol": symbol, "range": range, "interval": interval, "prepost": prepost }),
    ) {
        BridgeOutcome::Ok(value) => value,
        BridgeOutcome::Failed(error) => return Err(error),
        BridgeOutcome::NotRunning => {
            let response = tauri::async_runtime::block_on(headless_market().chart(
                &symbol, &range, &interval, prepost,
            ))?;
            serde_json::to_value(response).map_err(|e| e.to_string())?
        }
    };

    let candles = chart
        .get("candles")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    let total = candles.len();
    let tail: Vec<Value> = candles
        .iter()
        .skip(total.saturating_sub(limit))
        .cloned()
        .collect();
    Ok(json!({
        "symbol": chart.get("symbol"),
        "name": chart.get("name"),
        "currency": chart.get("currency"),
        "exchange": chart.get("exchange"),
        "instrumentType": chart.get("instrumentType"),
        "regularMarketPrice": chart.get("regularMarketPrice"),
        "previousClose": chart.get("previousClose"),
        "fiftyTwoWeekHigh": chart.get("fiftyTwoWeekHigh"),
        "fiftyTwoWeekLow": chart.get("fiftyTwoWeekLow"),
        "dayHigh": chart.get("dayHigh"),
        "dayLow": chart.get("dayLow"),
        "volume": chart.get("volume"),
        "range": range,
        "interval": interval,
        "timeUnit": "unixSeconds",
        "candlesTotal": total,
        "candlesShown": tail.len(),
        "candles": tail,
        "cache": chart.get("cache"),
        "age": chart.get("age")
    }))
}

fn normalize_range(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    let mapped = match trimmed.to_ascii_uppercase().as_str() {
        "1D" => "1d",
        "5D" => "5d",
        "1M" => "1mo",
        "3M" => "3mo",
        "6M" => "6mo",
        "YTD" => "ytd",
        "1A" => "1y",
        "5A" => "5y",
        "MAX" => "max",
        _ => trimmed,
    };
    if CHART_RANGES.contains(&mapped) {
        Ok(mapped.to_string())
    } else {
        Err(format!(
            "Rango no válido: {raw}. Usa 1D, 5D, 1M, 3M, 6M, YTD, 1A, 5A o MAX."
        ))
    }
}

// ---------------------------------------------------------------------------
// Cliente del puente local
// ---------------------------------------------------------------------------

enum BridgeOutcome {
    NotRunning,
    Ok(Value),
    Failed(String),
}

fn bridge_call(method: &str, params: &Value) -> BridgeOutcome {
    let Some(path) = bridge_file_path() else {
        return BridgeOutcome::NotRunning;
    };
    let Ok(raw) = std::fs::read(&path) else {
        return BridgeOutcome::NotRunning;
    };
    let Ok(info) = serde_json::from_slice::<BridgeInfo>(&raw) else {
        return BridgeOutcome::NotRunning;
    };
    let addr = SocketAddr::from(([127, 0, 0, 1], info.port));
    let Ok(mut stream) = TcpStream::connect_timeout(&addr, Duration::from_millis(1200)) else {
        return BridgeOutcome::NotRunning;
    };
    let _ = stream.set_read_timeout(Some(Duration::from_secs(150)));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(10)));
    let body = match serde_json::to_vec(&json!({ "method": method, "params": params })) {
        Ok(bytes) => bytes,
        Err(error) => return BridgeOutcome::Failed(error.to_string()),
    };
    let head = format!(
        "POST /rpc HTTP/1.1\r\nHost: 127.0.0.1:{}\r\nAuthorization: Bearer {}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
        info.port,
        info.token,
        body.len()
    );
    if stream
        .write_all(head.as_bytes())
        .and_then(|_| stream.write_all(&body))
        .is_err()
    {
        return BridgeOutcome::Failed(
            "No se pudo enviar la orden al puente local de WATATRADING.".into(),
        );
    }
    let mut response = Vec::new();
    if stream.read_to_end(&mut response).is_err() {
        return BridgeOutcome::Failed("WATATRADING tardó demasiado en responder.".into());
    }
    let text = String::from_utf8_lossy(&response);
    let Some((head, body)) = text.split_once("\r\n\r\n") else {
        return BridgeOutcome::Failed("Respuesta inválida del puente local.".into());
    };
    let status = head
        .lines()
        .next()
        .and_then(|line| line.split_whitespace().nth(1))
        .and_then(|code| code.parse::<u16>().ok())
        .unwrap_or(0);
    if status == 401 {
        return BridgeOutcome::Failed(
            "El puente local rechazó el token. Reinicia WATATRADING y vuelve a intentarlo.".into(),
        );
    }
    let Ok(payload) = serde_json::from_str::<Value>(body) else {
        return BridgeOutcome::Failed("El puente local devolvió una respuesta ilegible.".into());
    };
    if payload.get("ok").and_then(Value::as_bool) == Some(true) {
        BridgeOutcome::Ok(payload.get("result").cloned().unwrap_or(Value::Null))
    } else {
        BridgeOutcome::Failed(
            payload
                .get("error")
                .and_then(Value::as_str)
                .unwrap_or("La app devolvió un error.")
                .to_string(),
        )
    }
}

fn ui_call(method: &str, params: &Value) -> Result<Value, String> {
    match bridge_call(method, params) {
        BridgeOutcome::Ok(value) => Ok(value),
        BridgeOutcome::Failed(error) => Err(error),
        BridgeOutcome::NotRunning => Err(
            "WATATRADING no está abierto. Abre la aplicación de escritorio WATATRADING y vuelve a intentarlo."
                .into(),
        ),
    }
}

// ---------------------------------------------------------------------------
// Utilidades de argumentos
// ---------------------------------------------------------------------------

fn pick(args: &Value, keys: &[&str]) -> Value {
    let mut picked = serde_json::Map::new();
    if let Some(object) = args.as_object() {
        for key in keys {
            if let Some(value) = object.get(*key) {
                if !value.is_null() {
                    picked.insert((*key).to_string(), value.clone());
                }
            }
        }
    }
    Value::Object(picked)
}

fn required_string(args: &Value, key: &str) -> Result<String, String> {
    optional_string(args, key)
        .ok_or_else(|| format!("Falta el argumento obligatorio '{key}' (texto no vacío)."))
}

fn optional_string(args: &Value, key: &str) -> Option<String> {
    args.get(key)
        .and_then(Value::as_str)
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
}

fn required_string_list(args: &Value, key: &str) -> Result<Vec<String>, String> {
    let items = args
        .get(key)
        .and_then(Value::as_array)
        .ok_or_else(|| format!("Falta el argumento '{key}' (lista de textos)."))?;
    let list: Vec<String> = items
        .iter()
        .filter_map(Value::as_str)
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
        .collect();
    if list.is_empty() {
        return Err(format!("El argumento '{key}' no puede estar vacío."));
    }
    Ok(list)
}

fn clean_symbol(raw: &str) -> Result<String, String> {
    let symbol = raw.trim().to_ascii_uppercase();
    if symbol.is_empty()
        || symbol.len() > 40
        || symbol
            .chars()
            .any(|ch| ch.is_whitespace() || ch.is_control())
    {
        return Err(
            "Símbolo no válido. Usa un ticker (AAPL, NVDA, BTC-USD, ^GSPC, EURUSD=X) o un símbolo con exchange (BINANCE:BTCUSDT, BINANCE_FUTURES:BTCUSDT, COINBASE:BTC-USD, BYBIT:BTCUSDT)."
                .into(),
        );
    }
    Ok(symbol)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn initialize_negotiates_protocol() {
        let message = json!({
            "jsonrpc": "2.0",
            "id": 1,
            "method": "initialize",
            "params": { "protocolVersion": "2025-06-18" }
        });
        let response = handle_message(&message).unwrap();
        assert_eq!(response["result"]["protocolVersion"], "2025-06-18");
        assert_eq!(response["result"]["serverInfo"]["name"], "wattatrading");
        assert!(response["result"]["capabilities"]["tools"].is_object());

        let older = json!({
            "jsonrpc": "2.0",
            "id": 2,
            "method": "initialize",
            "params": { "protocolVersion": "2024-11-05" }
        });
        let negotiated = handle_message(&older).unwrap();
        assert_eq!(negotiated["result"]["protocolVersion"], "2024-11-05");
    }

    #[test]
    fn notifications_produce_no_response() {
        let message = json!({ "jsonrpc": "2.0", "method": "notifications/initialized" });
        assert!(handle_message(&message).is_none());
    }

    #[test]
    fn lists_tools_with_unique_names() {
        let message = json!({ "jsonrpc": "2.0", "id": 3, "method": "tools/list" });
        let response = handle_message(&message).unwrap();
        let list = response["result"]["tools"].as_array().unwrap();
        assert!(list.len() >= 20);
        let mut names: Vec<&str> = list
            .iter()
            .filter_map(|tool| tool.get("name").and_then(Value::as_str))
            .collect();
        let total = names.len();
        names.sort_unstable();
        names.dedup();
        assert_eq!(names.len(), total, "los nombres de herramientas deben ser únicos");
        for tool in list {
            assert_eq!(tool["inputSchema"]["type"], "object");
        }
    }

    #[test]
    fn unknown_tool_is_protocol_error() {
        let message = json!({
            "jsonrpc": "2.0",
            "id": 4,
            "method": "tools/call",
            "params": { "name": "no_existe", "arguments": {} }
        });
        let response = handle_message(&message).unwrap();
        assert_eq!(response["error"]["code"], -32602);
    }

    #[test]
    fn missing_required_argument_is_tool_error() {
        let message = json!({
            "jsonrpc": "2.0",
            "id": 5,
            "method": "tools/call",
            "params": { "name": "wata_navigate", "arguments": { "symbol": "  " } }
        });
        let response = handle_message(&message).unwrap();
        assert_eq!(response["result"]["isError"], true);
        assert!(response["result"]["content"][0]["text"]
            .as_str()
            .unwrap()
            .contains("Símbolo"));
    }

    #[test]
    fn resource_read_returns_scripting_doc() {
        let message = json!({
            "jsonrpc": "2.0",
            "id": 6,
            "method": "resources/read",
            "params": { "uri": RESOURCE_SCRIPTING }
        });
        let response = handle_message(&message).unwrap();
        let text = response["result"]["contents"][0]["text"].as_str().unwrap();
        assert!(text.contains("wrun-ts"));
    }

    #[test]
    fn normalizes_chart_ranges() {
        assert_eq!(normalize_range("6M").unwrap(), "6mo");
        assert_eq!(normalize_range("MAX").unwrap(), "max");
        assert_eq!(normalize_range("3mo").unwrap(), "3mo");
        assert!(normalize_range("99X").is_err());
    }

    #[test]
    fn lists_lab_tools() {
        let message = json!({ "jsonrpc": "2.0", "id": 7, "method": "tools/list" });
        let response = handle_message(&message).unwrap();
        let list = response["result"]["tools"].as_array().unwrap();
        for name in [
            "wata_lab_templates",
            "wata_lab_run",
            "wata_lab_results",
            "wata_lab_reveal_oos",
        ] {
            let tool = list
                .iter()
                .find(|tool| tool["name"] == name)
                .unwrap_or_else(|| panic!("falta la herramienta {name}"));
            assert_eq!(tool["inputSchema"]["type"], "object");
        }
    }

    #[test]
    fn lab_reveal_requires_experiment_id() {
        let message = json!({
            "jsonrpc": "2.0",
            "id": 8,
            "method": "tools/call",
            "params": { "name": "wata_lab_reveal_oos", "arguments": {} }
        });
        let response = handle_message(&message).unwrap();
        assert_eq!(response["result"]["isError"], true);
        assert!(response["result"]["content"][0]["text"]
            .as_str()
            .unwrap()
            .contains("experimentId"));
    }

    #[test]
    fn lab_run_rejects_both_template_and_source() {
        let message = json!({
            "jsonrpc": "2.0",
            "id": 9,
            "method": "tools/call",
            "params": {
                "name": "wata_lab_run",
                "arguments": { "templateId": "cruce-emas-2atr", "source": "function onBar() {}" }
            }
        });
        let response = handle_message(&message).unwrap();
        assert_eq!(response["result"]["isError"], true);
        assert!(response["result"]["content"][0]["text"]
            .as_str()
            .unwrap()
            .contains("no ambos"));
    }
}
