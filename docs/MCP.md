# Servidor MCP: controlar WATATRADING desde agentes de IA

WATATRADING incluye un servidor **MCP (Model Context Protocol)** por stdio dentro del mismo ejecutable de escritorio. Cualquier cliente compatible (Claude Desktop, Claude Code, Cursor, etc.) puede conectarse para leer el estado de la app, navegar por activos, editar la lista de seguimiento, operar en la cartera simulada, instalar y ajustar scripts wrun-ts, ejecutar el testador, probar estrategias con el registro del Laboratorio y consultar datos de mercado.

- **Protocolo:** JSON-RPC 2.0 sobre stdio (un mensaje JSON compacto por línea), versión `2025-06-18`; se aceptan también `2025-03-26` y `2024-11-05`.
- **Ejecutable:** `wattatrading.exe --mcp` (el instalador incluye el mismo binario).
- **Sin puertos abiertos a la red:** el puente local escucha solo en `127.0.0.1` y exige un token aleatorio por petición.
- **Órdenes simuladas:** `wata_place_order` opera sobre la cartera de práctica local; nunca se envía nada a un bróker real.

## Cómo funciona

```mermaid
flowchart LR
  Agent["Agente de IA<br/>(cliente MCP)"] <-->|"stdio: JSON-RPC 2.0"<br/>por línea| MCP["wattatrading.exe --mcp<br/>servidor MCP (Rust)"]
  MCP -->|"127.0.0.1 + token<br/>POST /rpc"| Bridge["App de escritorio abierta<br/>puente local (bridge.rs)"]
  Bridge -->|"evento wata-bridge-request"| UI["Interfaz React<br/>lib/bridge.ts"]
  UI -->|"mismos setters que los botones"| App["Estado y visor"]
  MCP -->|"app cerrada"| Yahoo["Yahoo Finance · Binance · Coinbase · Bybit<br/>FRED y cartera guardada"]
```

El agente lanza `wattatrading.exe --mcp` como proceso hijo y habla con él por su entrada/salida estándar (los registros van a stderr). El servidor MCP tiene dos modos según esté abierta o no la aplicación:

| App abierta | Qué se puede hacer |
| --- | --- |
| **Sí** | Todo: las herramientas de interfaz, cartera, scripts y Laboratorio viajan al puente local y se ejecutan en la ventana abierta, así que el gráfico, los paneles, el testador, el historial y los avisos cambian en pantalla y todo se guarda como si se hubiera hecho con el ratón. |
| **No** | `wata_market_search`, `wata_market_quotes`, `wata_market_chart` y `wata_market_fred` funcionan igual (el backend Rust consulta directamente Yahoo Finance, Binance, Coinbase, Bybit y FRED). `wata_status` y `wata_get_state` avisan de que la app está cerrada y `wata_get_state` devuelve la última cartera guardada (`userdata.json`) en modo lectura. |

### El puente local

Al arrancar la ventana, el backend Rust (`src-tauri/src/bridge.rs`):

1. Abre un listener TCP en `127.0.0.1` con puerto efímero.
2. Genera un token aleatorio (48 caracteres hexadecimales) y escribe `bridge.json` en `%APPDATA%\com.wattatrading.desktop\`:

   ```json
   { "port": 50592, "token": "…", "pid": 66312, "startedAt": 1797728500, "version": "0.2.0" }
   ```

3. Acepta solo `POST /rpc` con cabecera `Authorization: Bearer <token>` (comparación en tiempo constante) y cuerpo `{ "method": "…", "params": { … } }`.
4. Los métodos de mercado (`market.chart`, `market.quotes`, `market.search`, `market.fred`) se responden directamente en Rust; el resto se reenvía a la interfaz con el evento de Tauri `wata-bridge-request`. La interfaz responde con los comandos `bridge_reply` (y anuncia que está lista con `bridge_ready`).
5. Al cerrarse limpiamente la app se borra `bridge.json`; un archivo huérfano con un puerto que ya no responde se ignora y el servidor MCP pasa al modo sin app.

Variables de entorno útiles para pruebas: `WATTATRADING_DATA_DIR` (carpeta de datos alternativa) y `WATA_BRIDGE_FILE` (ruta alternativa de `bridge.json`).

- La interfaz ejecuta cada orden con el mismo código que usan los botones (`lib/trading.ts`, `lib/indicators.ts`, `lib/wrun/*`), y valida los argumentos otra vez antes de aplicarlos (símbolos, rangos, intervalos, nombres de parámetros, salidas y colores). Los errores vuelven al agente en español como resultado con `isError: true`.
- La CSP de la app (`src-tauri/tauri.conf.json`) permite `'wasm-unsafe-eval'` en `script-src` y `data:` en `connect-src` para que el compilador AssemblyScript cargue su WebAssembly embebido dentro de la app empaquetada.

## Configurar el cliente MCP

Usa la ruta del `wattatrading.exe` que prefieras (el del instalador o `src-tauri/target/release/wattatrading.exe`).

**Claude Desktop / clientes con configuración JSON** (`claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "wattatrading": {
      "command": "C:\\Program Files\\WATATRADING\\wattatrading.exe",
      "args": ["--mcp"]
    }
  }
}
```

**Claude Code:**

```bash
claude mcp add wattatrading -- "C:\ruta\a\wattatrading.exe" --mcp
```

Al conectarse, el servidor anuncia el recurso `wata://docs/scripting` (la referencia completa de wrun-ts, la misma de [docs/SCRIPTING.md](SCRIPTING.md)) para que el agente pueda leerla antes de escribir scripts.

## Herramientas

Todas devuelven texto JSON legible (y `structuredContent` cuando el resultado es un objeto). Las fechas de velas y operaciones van en segundos Unix; los precios en la moneda del activo.

### Estado y navegación

| Herramienta | Argumentos | Qué hace |
| --- | --- | --- |
| `wata_status` | — | Resumen: app abierta, versión, vista actual (símbolo, rango, intervalo, en vivo), cartera (efectivo, patrimonio, P&L, posiciones y órdenes abiertas), scripts instalados/activos, tamaño de la lista de seguimiento. Con la app cerrada indica el estado guardado y dónde está `bridge.json`. |
| `wata_get_state` | — | Estado completo: vista, cartera con posiciones y cotizaciones, lista de seguimiento, indicadores, scripts (parámetros, estilos, metadatos de estrategia) y ajustes. Con la app cerrada lee `userdata.json` en solo lectura. |
| `wata_navigate` | `symbol?`, `range?`, `interval?`, `viewer?` | Cambia el activo, rango (`1D`, `5D`, `1M`, `3M`, `6M`, `YTD`, `1A`, `5A`, `MAX`) e intervalo (`1m`…`1mo`; `1h` equivale a `60m`). Si el intervalo no cabe en el rango se ajusta como en la interfaz. `viewer: true/false` abre o cierra el visor ampliado. |
| `wata_open_panel` | `panel` (`dashboard`, `viewer`, `scripts`, `indicators`, `lab`), `scriptId?` | Abre el visor y el diálogo en la pestaña pedida; con `scriptId` (id o `catalogId`) muestra los ajustes de ese script. `lab` abre el Laboratorio y `dashboard` vuelve a la vista principal. |

### Lista de seguimiento

| Herramienta | Argumentos | Qué hace |
| --- | --- | --- |
| `wata_watchlist_add` | `symbol`, `name?`, `section?` | Añade el activo (sección automática por tipo si se omite: Favoritos, Índices, Cripto, Macro). |
| `wata_watchlist_remove` | `symbol` | Quita el activo de la lista. |

### Cartera simulada

| Herramienta | Argumentos | Qué hace |
| --- | --- | --- |
| `wata_place_order` | `symbol`, `side` (`buy`/`sell`), `type` (`market`/`limit`), `quantity`, `limitPrice?` | Envía una orden a la cartera de práctica. Las de mercado se ejecutan al precio actual; las límite quedan abiertas hasta que el sondeo las cruce y pueden cancelarse. Devuelve la orden, el llenado (si lo hubo) y la cartera resultante. |
| `wata_cancel_order` | `orderId` | Cancela una orden límite abierta. |

### Scripts wrun-ts

| Herramienta | Argumentos | Qué hace |
| --- | --- | --- |
| `wata_catalog_list` | `query?`, `category?`, `includeSource?` | Lista la Biblioteca (21 indicadores y estrategias) con categoría, si está instalado y su id; `includeSource` añade el código wrun-ts. |
| `wata_script_install` | `catalogId` | Instala un elemento de la Biblioteca en la lista de scripts del visor. |
| `wata_script_uninstall` | `catalogId` | Desinstala el script instalado desde ese elemento. |
| `wata_script_toggle` | `id?` o `catalogId?`, `enabled` | Activa o desactiva un script instalado. |
| `wata_script_save` | `id?`, `name`, `source`, `catalogId?` | Crea (`id` ausente) o actualiza un script. Antes de guardarlo lo compila y lo ejecuta sobre las velas de la vista para validarlo; los errores de compilación vuelven con línea y columna. |
| `wata_script_delete` | `id` | Borra un script de la lista. |
| `wata_script_configure` | `id?` o `catalogId?`, `params?`, `plotStyles?`, `reset?` | Ajusta parámetros (`{ "periodo": 10 }`; `choice` por opción o índice, `bool` por true/false, números con límites del `param`) y estilos de salida (`{ "superior": { "color": "#FF00AA", "visible": false } }`). `reset: true` borra todos los ajustes. |
| `wata_script_run` | `source?` o `id`/`catalogId`, `symbol?`, `range?`, `interval?`, `params?`, `tradeLimit?` | Compila y ejecuta sin tocar la cartera ni el gráfico. Devuelve por cada salida sus puntos, primer/último valor, mínimo y máximo; y si es estrategia, las estadísticas del bróker (requiere el mismo motor que el Testador), posición abierta, curva de capital y las últimas operaciones cerradas (`tradeLimit`, 1–200, por defecto 30). |
| `wata_pine_convert` | `source` | Convierte un subconjunto de Pine Script a wrun-ts y devuelve el código, el título, si es overlay y los avisos de lo omitido. |

Ejemplo de flujo típico:

1. `wata_script_run` con `source` para probar una idea sobre `AAPL`, `1A`, `1d`.
2. `wata_script_save` para dejarla instalada.
3. `wata_script_configure` para retocar `params` y ver el resultado en el Testador.
4. `wata_open_panel` con `panel: "scripts"` y el `id` para que el usuario vea los ajustes en pantalla.

### Laboratorio de estrategias

El Laboratorio usa un harness común: reparto cronológico 70 % en muestra (IS) y 30 % fuera de muestra (OOS), llenado en la apertura siguiente, stop de seguridad obligatorio y costes no nulos. Cada simulación parte de 100 $ de capital editable (motor `0.3.0`, reglas `lab-rules-v3` para forex). Cada plantilla trae un perfil de ejecución editable (capital inicial, riesgo, stop, lado `long`/`short`/`both`, costes en bps o pips y, en forex, apalancamiento): las cripto salen con 5 + 1 + 2 bps, riesgo 1 %, solo largo y spot sin apalancamiento; Tokyo Fix USDJPY sale con riesgo 1,5 %, stop de 15 pips, solo corto, spread de 2 pips por ida y vuelta y cuenta forex realista (1:100, lote mínimo y paso 0,01, lote máximo 1,0, margen máximo 30 % del margen libre por operación). En USDJPY el P&L en yenes se convierte a dólares y el lote se redondea a la baja; si no llega al lote mínimo o al margen, la entrada se salta. Los ajustes quedan guardados en el experimento. Cada experimento se guarda con su `inputHash` en `%APPDATA%\com.wattatrading.desktop%\lab\experiments\` y aparece en Historial y ranking. El OOS se revela una sola vez por experimento; después queda fijado en su registro y no se puede volver a evaluar.

| Herramienta | Argumentos | Qué hace |
| --- | --- | --- |
| `wata_lab_templates` | — | Lista las plantillas del Laboratorio (id, versión, parámetros con rango y paso, reglas, perfil de ejecución y dataset requerido), los datasets disponibles (demo, Binance/Bybit y Candl Replay USDJPY 5M) y las reglas del harness, incluida la ejecución de estrategias `source`. Empieza por aquí para conocer `templateId` y `datasetId`. |
| `wata_lab_run` | `templateId?` o `source?`, `name?`, `strategyId?`, `strategyVersion?`, `params?`, `execution?`, `datasetId?`, `tradeLimit?` | Ejecuta la estrategia sobre el tramo IS y guarda el experimento en el historial. `params` acepta valores válidos de la plantilla; si se omite, usa los predeterminados. `execution` permite ajustar `initialCapital` (10–1 000 000 $, por defecto 100), `riskPct`, `safetyStop`, `allowedSide`, `commissionBps`, `halfSpreadBps`, `slippageBps`, y en plantillas forex `leverage` (entero 1–500), `halfSpreadPips` y `slippagePips`. El tamaño puede ser por riesgo (`sizing.type: "risk"`, `riskPct` ≤ 2 %) o por margen en cripto (`sizing.type: "margin"`, `capitalPct` 1–100 % y `leverage` entero 1–100; p. ej. 5 % × 10 = 50 $ de posición con 5 $ de garantía, con liquidación si se agota). Con `source` (wrun-ts nuevo con `onBar()`, máximo 16 000 caracteres) puedes pasar una `execution` completa (tamaño por riesgo o por margen, stop obligatorio y costes > 0) o dejar la ejecución fija por defecto (riesgo 1 %, stop 4 %, caída máxima 20 %). `datasetId` por defecto es el demo. Devuelve el experimento resumido, `existed` (ya existía con ese hash), el split y las últimas operaciones cerradas (`tradeLimit` 1–50, por defecto 10). Si el experimento ya tenía OOS revelado, no lo vuelve a ejecutar. |
| `wata_lab_results` | `datasetId?`, `templateId?`, `metric?`, `limit?`, `includeSource?` | Devuelve el historial ordenado por la métrica IS elegida (`returnPct` por defecto; también `maxDrawdownPct`, `profitFactor`, `sharpe`, `winRatePct`, `expectancyR` o `trades`), con filtros por dataset y plantilla, `limit` 1–100 (20 por defecto) y código de la estrategia si `includeSource: true`. El OOS solo trae métricas cuando ya fue revelado. |
| `wata_lab_reveal_oos` | `experimentId` | Evalúa el tramo OOS del experimento y lo fija en su registro. Acepta el id completo o un prefijo único de al menos 8 caracteres. Un segundo intento devuelve error y remite a `wata_lab_results`. |

Flujo típico para un agente:

1. `wata_lab_templates` para leer plantillas, datasets y reglas.
2. `wata_lab_run` con una plantilla y `params`, o con `source` para una estrategia propia.
3. `wata_lab_results` para comparar variantes por la métrica IS elegida.
4. Solo cuando la hipótesis esté cerrada, `wata_lab_reveal_oos` con el id del experimento.
5. `wata_open_panel` con `panel: "lab"` para que el usuario lo vea en pantalla.

### Modo VPS: runner headless (sin la app abierta)

Las cuatro herramientas `wata_lab_*` del ejecutable de escritorio necesitan la app abierta porque viajan por el puente local. Para que un agente trabaje en una máquina remota (VPS) sin depender de tu PC existe un runner sin ventana con el mismo motor, el mismo harness y los mismos experimentos:

- **Script:** `scripts/lab-mcp.mjs` (requiere Node 20+ y el repositorio con `npm ci`).
- **Arranque:** `npx tsx scripts/lab-mcp.mjs --mcp --data-dir <carpeta>`; también está el script `npm run lab:mcp`.
- **Datos:** el dataset demo siempre está disponible. Para históricos reales copia `lab/registry.json` y `lab/history/` de `%APPDATA%\com.wattatrading.desktop\` al VPS y pásalos con `--datasets-dir <carpeta>` (o déjalos dentro de `--data-dir`).
- **Guardado:** cada experimento queda en `<data-dir>/lab/experiments/<id>.json`, el mismo formato que lee la app.
- **Seguridad:** solo lee datos públicos/históricos y escribe experimentos; no abre cuentas, claves ni conexión a exchanges.

Configuración típica en un cliente MCP (Claude Code, Antigravity, etc.):

```json
{
  "mcpServers": {
    "wattatrading-lab": {
      "command": "npx",
      "args": [
        "tsx",
        "scripts/lab-mcp.mjs",
        "--mcp",
        "--data-dir",
        "/ruta/datos-lab"
      ],
      "cwd": "/ruta/al/repo/wattatrading"
    }
  }
}
```

Herramientas, validaciones, ranking y bloqueo de OOS son idénticos a los del modo local (mismo `serviceCore` y mismos handlers en `src/lib/lab/tools.ts`).

**Traer los resultados a tu PC:** copia la carpeta `experiments` del VPS a tu equipo (por `scp`, `rsync` o una carpeta sincronizada tipo Syncthing/OneDrive) y en la app abre **Laboratorio → Historial y ranking → Importar**, pega la ruta local de la carpeta y pulsa **Importar carpeta**. La importación añade los experimentos nuevos, actualiza los que traen un OOS recién revelado y nunca pisa un OOS ya revelado en tu equipo; los archivos inválidos se ignoran y se informan.

| Origen | Cómo se guarda | Cómo se ve |
| --- | --- | --- |
| Orden local (app abierta) | `wattatrading.exe --mcp` → puente → app → `lab/experiments/<id>.json` | Al instante en Historial y ranking |
| VPS (runner headless) | `scripts/lab-mcp.mjs --mcp` → motor directo en Node → `<data-dir>/lab/experiments/<id>.json` | Tras copiar la carpeta e importarla en Historial y ranking |

### Datos de mercado (funcionan con la app cerrada)

| Herramienta | Argumentos | Qué hace |
| --- | --- | --- |
| `wata_market_search` | `query?`, `category?`, `exchange?` | Busca activos por ticker o nombre en Yahoo Finance, Binance Spot/Futuros, Coinbase y Bybit. Con `query` vacía u omitida devuelve el catálogo popular filtrado por `category` (`todas`, `acciones`, `futuros`, `cripto`, `materias-primas`, `indices`, `divisas`) y `exchange` (`todos`, `yahoo`, `binance`, `binance_futures`, `coinbase`, `bybit`, `bybit_futures`). Cada resultado trae `symbol` canónico (`BINANCE:BTCUSDT`), `display` (`BTC/USDT`), `name`, `exchange`, `typeDisp`, `category` y `source`. |
| `wata_market_quotes` | `symbols` (1–50) | Cotizaciones: precio, variación, volumen, moneda, estado de mercado. Admite símbolos de todos los exchanges (`BINANCE:BTCUSDT`, `COINBASE:BTC-USD`, `BYBIT:ETHUSDT`, `BINANCE_FUTURES:BTCUSDT` o tickers de Yahoo sin prefijo). |
| `wata_market_chart` | `symbol`, `range?` (clave de la app; por defecto `6M`), `interval?` (por defecto `1d`), `limit?` (1–300, por defecto 30), `prepost?` | Velas OHLCV reales del rango pedido para cualquier exchange (`BINANCE:BTCUSDT`, `COINBASE:BTC-USD`, `BYBIT:BTCUSDT`, etc.); `candlesTotal` y `candlesShown` indican cuántas hay y cuántas se devuelven (las últimas `limit`), con `cache` y `age`. En cripto no existen `2m` ni `90m`. |
| `wata_market_fred` | `id` | Serie de FRED (p. ej. `DGS10`, `FEDFUNDS`): fecha y valor por punto. |

## Recursos

| URI | Contenido |
| --- | --- |
| `wata://docs/scripting` | Guía de scripts wrun-ts (`docs/SCRIPTING.md`): declaraciones `param`/`output`/`strategy`, kit TA, espacio `strategy`, bróker y testador, biblioteca y conversor Pine. |

## Errores y límites

- Herramienta desconocida o argumentos de protocolo inválidos → error JSON-RPC `-32602`; recurso desconocido → `-32002`.
- Los fallos de ejecución (script que no compila, símbolo inexistente, parámetro que no existe, orden sin precio límite, app cerrada para una acción de interfaz) llegan como resultado con `isError: true` y un mensaje en español que el agente puede corregir.
- La app debe estar abierta para las acciones de interfaz, cartera, scripts y Laboratorio del ejecutable de escritorio; si se cierra a mitad de una petición, el puente responde con error tras 120 s como máximo. Para el Laboratorio sin ventana (VPS) usa el runner headless de la sección anterior.
- Las herramientas del Laboratorio trabajan sobre los mismos experimentos que la interfaz: lo que ejecuta el agente aparece en Historial, y un OOS revelado desde la interfaz tampoco se puede volver a revelar desde MCP (y al revés).
- Mientras la interfaz aún arranca, las órdenes al puente se rechazan brevemente hasta que se registra `bridge_ready`.
- No se exponen dibujos del gráfico ni indicadores integrados como herramientas; se pueden inspeccionar en `wata_get_state`.
