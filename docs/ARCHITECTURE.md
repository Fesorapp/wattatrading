# Arquitectura

Mapa técnico de Wattatrading para orientarse rápido antes de tocar código.

## Visión general

```mermaid
flowchart LR
  subgraph Escritorio["Tauri 2 (Windows)"]
    UI["Frontend React 19<br/>src/"] -->|invoke IPC| Rust["Backend Rust<br/>src-tauri/src/"]
    Rust --> Cache[(Caché en memoria)]
    Rust --> Upstream["Yahoo Finance · Binance · Coinbase<br/>Bybit · FRED"]
    Rust --> Disk[("%APPDATA%\\com.wattatrading.desktop\\<br/>userdata.json + respaldos")]
  end
  UI -. "sin puente Tauri (navegador)" .-> Demo["Proveedor demo<br/>src/lib/demo.ts + localStorage"]
  Agent["Agente de IA<br/>(cliente MCP)"] <-->|"stdio JSON-RPC"| MCP["wattatrading.exe --mcp<br/>mcp.rs"]
  MCP -->|"127.0.0.1 + token<br/>POST /rpc"| Bridge["Puente local<br/>bridge.rs"]
  Bridge -->|"evento Tauri"| UI
```

- **Frontend:** React 19 + TypeScript + Vite + Tailwind CSS v4. Componentes de `components/ui` (shadcn/ui sobre Radix), gráficas de `components/tremor` (adaptadas con Recharts) y Lightweight Charts para velas.
- **Backend:** Rust con comandos Tauri (`market.rs`), catálogo y proveedores de exchanges públicos (`exchanges.rs`), clientes HTTP (`upstream.rs`, `fred.rs`), caché (`cache.rs`) y almacenamiento (`storage.rs`).
- **Automatización:** el mismo ejecutable arranca en modo `--mcp` un servidor MCP por stdio (`mcp.rs`) que, con la app abierta, manda órdenes a la interfaz a través de un puente local en `127.0.0.1` (`bridge.rs` → evento `wata-bridge-request` → `lib/bridge.ts`).
- **Sin servidor externo:** todo el estado vive en disco; en el navegador se usa un proveedor demo determinista.

## Frontend (`src/`)

| Archivo | Responsabilidad |
| --- | --- |
| `App.tsx` | Estado raíz (`AppStateData`), carga/guardado con retardo de 650 ms, temporizadores de cotizaciones (5 s) y resincronización (20 s), apertura del visor, toasts y composición del layout. También registra el puente MCP con `useMcpBridge` (solo en Tauri) y le pasa `dialogRequest` al visor. |
| `components/PriceChart.tsx` | Motor del gráfico: velas, volumen, escala de tiempo, zoom/desplazamiento, tick en vivo y, opcionalmente, dibujos + indicadores + scripts mediante `workspace`. |
| `components/ChartViewer.tsx` | Visor ampliado: cabecera, barra de intervalos/rangos, riel de dibujo, leyenda OHLC, panel de métricas y diálogo de indicadores/scripts. |
| `components/InstrumentHeader.tsx` | Cabecera del activo en la vista principal; botón «Visor». |
| `components/WatchSidebar.tsx`, `TickerMarquee.tsx`, `CommandPalette.tsx` | Lista de seguimiento con filtros de categoría/exchange, cinta de precios y explorador de mercados (`Ctrl+K`): categorías, exchanges, resultados agrupados y comandos. |
| `components/KpiCards.tsx`, `SummaryCard.tsx` | Tarjetas KPI y resumen de patrimonio. |
| `components/OrderPanel.tsx`, `OrdersList.tsx`, `PositionsTable.tsx` | Órdenes, historial y posiciones. |
| `components/TitleBar.tsx`, `Toasts.tsx`, `WattMark.tsx` | Ventana sin marco, notificaciones y marca. |
| `lib/api.ts` | Capa tipada sobre IPC: decide entre backend Rust o demo. |
| `lib/bridge.ts` | Manejador del puente MCP en la interfaz: `state.get`, `ui.navigate`, `ui.open_panel`, lista de seguimiento, órdenes, catálogo/scripts/ajustes/backtests y conversión Pine, con validación de argumentos; `useMcpBridge` escucha `wata-bridge-request` y responde con `bridge_reply`. |
| `lib/demo.ts` | Backend simulado para navegador (comandos `fetch_chart`, `fetch_quotes`, … y estado en `localStorage`). |
| `lib/market.ts` | Rangos, intervalos, etiquetas, `rangeForInterval`, lista de seguimiento por defecto y helpers de símbolos (incluye secciones para símbolos con prefijo). |
| `lib/catalog.ts` | Catálogo del explorador: categorías (`ASSET_CATEGORIES`), exchanges (`EXCHANGES` con su color y etiquetas), catálogo popular local (`POPULAR_RESULTS`), prefijos (`prettySymbol`/`rawSymbol`), categoría y tipo de un símbolo, e `intervalsForSymbol` (qué intervalos soporta cada exchange). |
| `lib/types.ts` | Tipos compartidos de dominio, ajustes y estado. |
| `lib/trading.ts` | Estado inicial, normalización/saneado (`normalizeState`), cartera FIFO, órdenes y cálculos de P&L. |
| `lib/live.ts` | `applyLiveTick`: aplica un tick a la última vela o abre una nueva según el periodo. |
| `lib/chartTime.ts` | Conversión de tiempos, etiquetas y `prepareBars` (ordena y limpia velas). |
| `lib/indicators.ts` | Matemática de series (SMA, EMA, RSI, desviación, máximos/mínimos), indicadores integrados, `INDICATOR_META` y `computeMetrics`. |
| `lib/script.ts` | Tokenizador, analizador y evaluador del mini-lenguaje antiguo de scripts (sin `eval`); se conserva por compatibilidad. |
| `lib/wrun/source.ts`, `compiler.ts`, `runtime.ts` | Scripts wrun-ts: declaraciones `param`/`output`/`strategy`, compilación AssemblyScript→WebAssembly en el navegador, ejecución vela a vela. |
| `lib/wrun/kit.ts`, `strategy.ts` | Kit TA y espacio `strategy`/`bar`; bróker y testador (órdenes, comisiones, trailing, métricas). |
| `lib/wrun/pine.ts`, `catalog.ts`, `useScriptResults.ts` | Conversor de Pine open source, biblioteca de indicadores/estrategias y hook de compilación/ejecución en React. |
| `lib/drawings.ts` | Tipos, colores, niveles de Fibonacci y saneado de dibujos. |
| `lib/drawingsPrimitive.ts` | Primitiva de Lightweight Charts que dibuja y detecta clics sobre los dibujos. |
| `lib/format.ts` | Formato de precios, porcentajes, volumen y números. |
| `lib/utils.ts` | Utilidad `cn` (clsx + tailwind-merge). |

### Flujo de datos y estado

1. **Arranque:** `App` llama a `api.loadState()`. Si no hay estado, `defaultState()` crea cartera demo y lista de seguimiento. El modo backend se decide en `resolveBackend()` invocando `app_info` y comprobando `backend === "rust"` (el navegador integrado de Nyxs también expone `__TAURI_INTERNALS__`, así que no basta con esa comprobación).
2. **Guardado:** cualquier cambio de estado se persiste con un retardo de 650 ms (`api.saveState`). En Rust se escribe de forma atómica con respaldo diario; en demo, en `localStorage` bajo `wattatrading:demo-state`.
3. **Gráfico:** al cambiar símbolo, rango o intervalo se pide `fetch_chart`. El intervalo efectivo puede ajustarse con `rangeForInterval` si no cabe en el rango. Cada activo guarda su `{ range, interval }` en `settings.chartPrefs`.
4. **Tiempo real:** cada 5 s se pide `fetch_quotes` para los símbolos visibles. Si el mercado está abierto (o es cripto) se aplica `applyLiveTick` a la última vela; cada 20 s se vuelve a pedir el gráfico sin tocar zoom ni desplazamiento. La cotización en vivo se guarda en el estado para cabecera, leyenda y métricas.
5. **Visor:** al abrirse, sustituye la vista principal (la barra de título permanece). Recibe el gráfico cargado, la cotización en vivo y `onUpdateSettings`, que aplica cambios parciales sobre `settings`.

### Motor del gráfico (`PriceChart`)

- Crea el gráfico y las series de velas/volumen una vez; los efectos posteriores actualizan datos (`prepareBars`), indicadores y dibujos.
- `workspace` es opcional: la vista principal lo omite y el visor lo aporta con herramienta activa, dibujos, indicadores, scripts y callbacks.
- **Dibujos:** los puntos se guardan como `{ time, price }`; al pintar se traducen a píxeles con `timeScale().logicalToCoordinate` y `series.priceToCoordinate`, por lo que siguen al activo al hacer zoom, desplazar o cambiar de rango. Los clics se convierten a la vela más cercana y a precio con `coordinateToLogical` / `coordinateToPrice`. El borrador se dibuja con trazo discontinuo.
- **Indicadores:** los superpuestos van al panel 0; los osciladores (`pane: true`) crean paneles nuevos con `chart.addPane()` y altura fija. Las líneas de precio (RSI 70/50/30, cero del MACD) se añaden con `createPriceLine`.
- **Scripts:** el visor aporta `scriptResults` ya compilados y ejecutados por `useScriptResults`. Las salidas `overlay` van al panel 0; cada script con salidas `lower` abre su propio panel; los estilos `histogram` usan `HistogramSeries`. Las estrategias dibujan marcadores de compra/venta agrupados por vela con `createSeriesMarkers`. Los errores se muestran en la lista y el panel lateral, sin romper el gráfico.
- **Tick en vivo:** actualiza la serie con `series.update`, mantiene `barsRef`/`barIndexRef` al día y emite la información de hover para la leyenda y las métricas.

### Visor (`ChartViewer`)

- **Clave de dibujos:** `${symbol}|${interval}` con el intervalo con el que se cargaron las velas. Cambiar de intervalo cambia de conjunto de dibujos.
- **Deshacer/rehacer:** pilas de hasta 24 instantáneas de `Drawing[]`; se limpian al cambiar de clave de dibujos. Atajos: `Ctrl/Cmd+Z`, `Ctrl/Cmd+Shift+Z` o `Ctrl+Y`; `Esc` vuelve a la herramienta de cursor.
- **Indicadores y scripts:** son globales (no por activo) y se guardan en `settings.indicators` y `settings.scripts` (los scripts wrun-ts añaden `catalogId`, `origin`, `params` y `plotStyles`). El diálogo tiene pestañas «Indicadores» (activos con parámetros + catálogo) y «Scripts» (editor wrun-ts o Pine, ajustes por script, lista y biblioteca con buscador/categorías); la validación compila y ejecuta sobre las velas actuales. El **Testador** (`StrategyTesterPanel`) se muestra bajo el gráfico cuando hay una estrategia activa. La prop `dialogRequest` (objeto `{ id, tab, scriptId }` desde `App`) abre el diálogo en la pestaña pedida cuando lo manda el puente MCP.
- **Métricas:** `computeMetrics(bars, interval)` calcula resumen del periodo; se muestran en el panel lateral y en la leyenda se ve el OHLC de la vela bajo el cursor (o de la última vela en vivo).

### Proveedor demo

- `demo.ts` implementa los mismos comandos que el backend Rust. `demoChart` genera hasta 320 velas deterministas; `demoQuote` añade una variación sinusoidal para simular ticks.
- Útil para revisar interfaz y visor con `npm run dev` sin compilar Tauri.

## Backend Rust (`src-tauri/src/`)

| Módulo | Contenido |
| --- | --- |
| `lib.rs` | Arranque de Tauri, plugin de registro, estado compartido `Backend` (`market`, `storage`, `bridge`), comandos `bridge_ready`/`bridge_reply` y registro de comandos. |
| `main.rs` | Punto de entrada: con `--mcp` ejecuta `mcp::run()` sin ventana; si no, `wattatrading_lib::run()`. |
| `bridge.rs` | Puente local de la app abierta: listener TCP en `127.0.0.1` con puerto efímero, token en `bridge.json`, `POST /rpc` con `Authorization: Bearer`, métodos de mercado directos (`market.chart/quotes/search/fred`) y reenvío a la interfaz por evento `wata-bridge-request` con espera de 120 s. |
| `mcp.rs` | Servidor MCP por stdio: `initialize`/`ping`/`tools/list`/`tools/call` y recursos (`resources/list`, `resources/read`), 21 herramientas `wata_*`, validación de argumentos, recurso `wata://docs/scripting` (incluye `docs/SCRIPTING.md`), cliente HTTP del puente y respaldo sin app (Mercado con todos los proveedores, FRED y lectura de `userdata.json`). Pruebas unitarias del protocolo. |
| `market.rs` | Comandos Tauri: `fetch_chart`, `fetch_quotes`, `fetch_sparks`, `search_symbols`, `fetch_fred`, `load_state`, `save_state`, `app_info`; `MarketService` enruta por exchange según el prefijo del símbolo (Yahoo sin prefijo; `BINANCE:`, `BINANCE_FUTURES:`, `COINBASE:`, `BYBIT:`, `BYBIT_FUTURES:`), pagina/remuestrea velas, agrupa cotizaciones y combina la búsqueda de Yahoo con los catálogos de exchanges. Pruebas unitarias. `MarketService` también lo usa `mcp.rs` en modo sin app. |
| `exchanges.rs` | Catálogo de exchanges públicos y todo lo específico de cada uno: metadatos, parseo de símbolos con prefijo (`parse_symbol`), categorías/tipos, catálogo popular por categoría y exchange, URLs y parseo de instrumentos, velas, tickers y búsqueda puntuada de Binance Spot/Futuros, Coinbase y Bybit Spot/Futuros, además de conversión de intervalos, resampling y planificación de páginas. Pruebas unitarias. |
| `upstream.rs` | Cliente HTTP (cabeceras de navegador, reintentos, cookies y crumb de Yahoo). |
| `cache.rs` | Caché en memoria con caducidad para respuestas de mercado, acotada a 16 MiB estimados y 400 entradas (expulsa las más antiguas y omite cuerpos mayores de 8 MiB). |
| `storage.rs` | Lectura/escritura atómica de `userdata.json` y respaldos diarios. |
| `fred.rs` | Cliente de la API de FRED. |
| `models.rs` | Estructuras serde de respuestas y estado. |

- `state_json` se transporta como `serde_json::Value` genérico: añadir campos a `Settings` en TypeScript no requiere cambios en Rust.
- Ruta de datos: `%APPDATA%\com.wattatrading.desktop\` (`app_info` expone `dataDir` y `stateFile`).
- Configuración de la ventana en `src-tauri/tauri.conf.json`: sin marco, Mica oscuro, 1440×900, mínimos 1180×720, CSP restrictiva, instalador NSIS. La CSP debe incluir `'wasm-unsafe-eval'` en `script-src` y `data:` en `connect-src`: sin eso, los scripts wrun-ts no compilan en la app empaquetada (AssemblyScript instancia WebAssembly y carga sus módulos wasm embebidos como URI `data:`).

### Puente local y servidor MCP

- `bridge.json` (en `%APPDATA%\com.wattatrading.desktop\`, o `WATTATRADING_DATA_DIR`/`WATA_BRIDGE_FILE`) contiene `port`, `token`, `pid`, `startedAt` y `version`. Se escribe al arrancar la ventana y se borra al salir limpiamente. El token se compara en tiempo constante.
- La interfaz anuncia que está lista con `invoke("bridge_ready")` y responde cada orden con `invoke("bridge_reply", { id, ok, result, error })`; los métodos desconocidos o los errores de validación vuelven como `ok: false`.
- `mcp.rs` habla con el puente por HTTP/1.1 mínimo sobre `TcpListener`/`TcpStream` (sin dependencias nuevas); si `bridge.json` no existe o la conexión falla, las herramientas de mercado consultan `MarketService` en proceso con `tauri::async_runtime::block_on`. Todo el detalle de uso está en [docs/MCP.md](MCP.md).

## Persistencia

`AppStateData` (TypeScript) se guarda tal cual como JSON. Campos relevantes:

```jsonc
{
  "version": 1,
  "startingCash": 100000,
  "cash": 0,
  "positions": [],
  "orders": [],
  "fills": [],
  "watchlist": [],
  "equityHistory": [],
  "dayHistory": [],
  "settings": {
    "lastSymbol": "BTC-USD",
    "lastRange": "1D",
    "lastInterval": "5m",
    "chartPrefs": { "BTC-USD": { "range": "1D", "interval": "5m" } },
    "chartDrawings": {
      "NVDA|1m": [
        { "id": "drw_…", "kind": "horizontal", "color": "#3B82F6", "points": [{ "time": 1730000000, "price": 142.5 }] }
      ]
    },
    "indicators": [
      { "id": "ind_…", "kind": "ema", "params": { "length": 50 }, "enabled": true }
    ],
    "scripts": [
      { "id": "scr_…", "name": "Cruce de medias", "source": "rapida = ema(close, 9)\n…", "enabled": true }
    ]
  }
}
```

- `chartDrawings` solo guarda claves con dibujos; `sanitizeChartDrawings` elimina las vacías.
- `normalizeState` (`lib/trading.ts`) sanea dibujos, indicadores y scripts al cargar; los datos desconocidos o corruptos se descartan sin romper la app.
- Tiempos de dibujo: segundos UTC en intradía o `"AAAA-MM-DD"` en velas diarias o mayores, igual que la serie del gráfico.

## Verificación

```bash
npx tsc -b                                         # tipos (proyecto completo)
npm run lint                                       # oxlint
npm run build                                      # frontend de producción
cargo test --manifest-path src-tauri/Cargo.toml    # pruebas Rust
$env:CI = 'false'; npm run app:build               # escritorio + instalador NSIS (PowerShell)
```

El visor y los scripts se pueden probar rápido en `npm run dev` (modo demo). Para probar la app completa, `npm run app:dev` o el `.exe` generado.

Prueba manual del servidor MCP (por stdio, con líneas JSON-RPC):

```powershell
'{"jsonrpc":"2.0","id":1,"method":"tools/list"}' | & .\src-tauri\target\release\wattatrading.exe --mcp
```

En PowerShell conviene redirigir la entrada (`cmd /c "wattatrading.exe --mcp < entrada.jsonl > salida.jsonl"`): el ejecutable usa el subsistema de ventanas y PowerShell no le pasa bien la tubería. Con la app abierta, `wata_status` debe responder `"appOpen": true`.

## Convenciones visuales

- Tema oscuro de terminal financiero; tokens en `src/index.css` (`bg`, `panel`, `fg`, verde/rojo, ámbar).
- Inter para interfaz y Geist Mono para números, con `tabular-nums`.
- Radios 10–12 px, filas compactas, números alineados a la derecha.
- Iconos exclusivamente de `lucide-react`; sin emojis; sin `alert()`; sin controles nativos sin estilizar.
- Transiciones de 150–200 ms (fade + desplazamiento de 8 px, sin rebotes).
