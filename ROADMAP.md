# Hoja de ruta

Estado y próximos pasos de WATATRADING. Este archivo es también el punto de traspaso entre sesiones: si retomas el proyecto, empieza por aquí y por [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Estado actual

- **Versión:** `0.2.0` (20 de diciembre de 2026).
- **Fases 1-3:** implementadas el 20 de diciembre de 2026 (ver [CHANGELOG.md](CHANGELOG.md) y [docs/PARIDAD.md](docs/PARIDAD.md)).
- **Base:** app de escritorio Tauri 2 (Windows), instalador NSIS funcional (`src-tauri/target/release/bundle/nsis/WATATRADING_0.2.0_x64-setup.exe`).
- **Verificación:** `npx tsc -b` sin errores; `npm run lint` sin errores (quedan avisos menores de hooks); `cargo test` con 39 pruebas en el código (29 previas en verde; se añaden 9 de `extras.rs` y 1 en `exchanges.rs`, incluye exchanges, paginación/remuestreo y parseo); scripts wrun-ts probados vía `jiti` (21 elementos de biblioteca compilan y ejecutan, 26 comprobaciones del bróker y smoke del kit TA), en navegador (modo demo) y en la **app de escritorio empaquetada** (compilación WASM con la CSP corregida, testador y ajustes); **MCP probado en vivo** contra la app abierta (21 herramientas: estado, catálogo, instalar/ajustar/ejecutar/guardar/borrar scripts, navegación, panel, lista, orden límite y cancelación, Pine) y en modo sin app (initialize, tools/list, resources, búsqueda con categoría/exchange, cotizaciones, velas reales de Binance Spot/Futuros, Coinbase y Bybit, incluida paginación 1D en 1m con 1442 velas); explorador de mercados probado en navegador (modo demo: filtros, Binance + BTC/USDT al gráfico, intervalos válidos) y backend contra las APIs públicas reales; visor probado en escritorio con datos reales de BTC-USD; identidad WATATRADING comprobada en la app recompilada. FRED respondió con error de red en el equipo de prueba (el proveedor devolvía HTTP 403 también a `curl`); la herramienta devuelve el error en español sin romper nada.
- **Repositorio:** [Fesorapp/wattatrading](https://github.com/Fesorapp/wattatrading) (público), rama `main`, CI de GitHub Actions en `.github/workflows/ci.yml`.

## Hecho

### Aplicación base

- [x] Base: identidad, paleta oscura, tokens, fuentes Inter y Geist Mono.
- [x] Backend Rust: Yahoo Finance, FRED, caché, reintentos, estado JSON con respaldos.
- [x] Ventana sin marco con barra propia y Mica; instalador NSIS.
- [x] Cartera FIFO, órdenes a mercado y límite, historial de patrimonio, lista de seguimiento, KPI, cinta de precios y paleta de comandos.
- [x] Modo demo en navegador con persistencia en `localStorage`.

### Gráfico

- [x] **Explorador de mercados** con categorías y exchanges públicos (Yahoo Finance, Binance Spot/Futuros, Coinbase, Bybit Spot/Futuros): búsqueda y catálogo popular, resultados agrupados, símbolos con prefijo (`BINANCE:BTCUSDT`) y legibles (`BTC/USDT`), velas reales con paginación/remuestreo, cotizaciones y sparklines por exchange, intervalos por exchange y selector en la lista de seguimiento. También en MCP (`wata_market_search` con `category`/`exchange`).
- [x] Barra de intervalos `1m → 1 mes` y rangos `1D → MAX`.
- [x] Ajuste automático de rango según intervalo y memoria de rango/intervalo por activo.
- [x] Tiempo real: tick de la vela actual, vela nueva por periodo y resincronización silenciosa cada 20 s.

### Visor ampliado

- [x] Apertura por botón «Visor» o doble clic; cierre con «Volver» o `Esc`.
- [x] Dibujos (tendencia, horizontal, vertical, rectángulo, Fibonacci) con borrador, deshacer/rehacer, borrar todo y persistencia por activo e intervalo.
- [x] Indicadores SMA, EMA, Bollinger, VWAP, RSI y MACD con parámetros editables y paneles propios para osciladores.
- [x] Scripts propios con mini-lenguaje seguro y editor con validación.
- [x] Sintaxis de scripts estilo TradingView: prefijos `ta.*`/`math.*`, comparaciones y lógica, ternario, `crossover`/`crossunder`, `nz`, funciones matemáticas extra y `plot` con `title`/`color`. Referencia en `docs/SCRIPTING.md`.
- [x] Leyenda OHLC en vivo y panel de métricas del periodo.
- [x] Identidad WATATRADING: wordmark neón más grande en la barra, logo cyberpunk (cian/lime/magenta, cortes glitch, nodos), favicon e iconos de escritorio regenerados con `npx tauri icon src-tauri/icons/app-icon.svg`.

### Automatización con agentes de IA

- [x] Servidor **MCP** por stdio en el mismo ejecutable (`wattatrading.exe --mcp`, protocolo `2025-06-18`): 21 herramientas `wata_*`, recurso `wata://docs/scripting`, errores en español y respaldo sin app para mercado y lectura de cartera. Ver `docs/MCP.md`.
- [x] Puente local de la app abierta (`bridge.rs`): HTTP en `127.0.0.1` con token aleatorio en `bridge.json`, reenvío a la interfaz por eventos de Tauri (`wata-bridge-request`, `bridge_ready`, `bridge_reply`) y ejecución con los mismos setters que los botones (`src/lib/bridge.ts`); `ui.open_panel` abre el diálogo en la pestaña y el script pedidos (`dialogRequest` en `ChartViewer`).
- [x] Scripts wrun-ts operativos en la **app empaquetada**: CSP con `'wasm-unsafe-eval'` en `script-src` y `data:` en `connect-src` (antes solo compilaban en desarrollo).

### Fases 1-3: investigación, alertas y análisis (20-dic-2026)

- [x] **Investigación y datos** (`src-tauri/src/extras.rs`): fundamentales, financieros, noticias, calendario, opciones, cribador, ganadores/perdedores, webhooks de Telegram/Discord y exportación a archivo con nombres únicos.
- [x] **Alertas:** hasta 200 reglas con 8 condiciones, recurrencia/cooldown, historial y canales (toast, escritorio, sonido, título, Telegram, Discord), con pestaña «Alertas» en el panel derecho.
- [x] **Gráfico:** 11 tipos de serie, escalas Auto/Log/%/100 e invertida, zona horaria, horario extendido, configuración de volumen/cuadrícula/eventos, cuenta atrás, marcadores de eventos, PNG, explorador de datos con tabla/estadísticas/gráfico rápido/CSV local y exportación CSV/TSV/JSON.
- [x] **Apariencia:** 5 temas (incluido Abisal, azul petróleo con paneles de vidrio), 3 esquemas de color, densidad, radios y brillo/efectos neón; ayuda de atajos con `Alt+I` y `Alt+P`.
- [x] **Lista de seguimiento, tabla, mapa de calor y cribador:** vistas Lista/Tabla/Mapa, rendimiento 1S/1M/YTD/1A, RSI, SMA50/200, P/E, dividendo, capitalización, resultados, mapa por periodo y peso, cribador con presets/filtros/búsqueda/pantallas/CSV y listas con nombre.
- [x] **Centro de análisis («Análisis»):** detalles/fundamentales, rendimiento y riesgo (métricas, caída, comparativa SPY), financieros, noticias, agenda, comparar hasta 4 activos, opciones, notas y tesis, macro y mercados.
- [x] **Calculadora de tamaño de posición** (`Alt+P`): riesgo %/USD, largos/cortos, entrada/stop/objetivo, ATR, R:R, win rate de equilibrio y futuros ES/MES/NQ/MNQ/GC/MGC/CL/MCL.
- [x] **Multi-gráfico:** 5 diseños, sincronización de símbolo/intervalo/rango y crosshair, preset multi-temporalidad y 30 diseños con nombre.
- [x] **Cartera contable («Contable»):** varias cuentas, movimientos, FIFO corto/largo, posiciones con P&L y peso, efectivo, XIRR, TWR aproximado, evolución/asignación e importación CSV de bróker con detección de columnas y duplicados.
- [x] **Dibujos y plantillas:** lista de objetos (ocultar, bloquear, duplicar, eliminar), imán al OHLC, permanencia de herramienta, deshacer de 50 pasos y hasta 30 plantillas de indicadores.
- [x] **Respaldo:** exportar y restaurar toda la configuración/estado en JSON desde «Respaldo y datos».
- **Límites conocidos:** arrastrar/mover dibujos ya creados sin implementar, TWR aproximado, Telegram/Discord con credenciales del usuario, importación de cartera local y datos de fundamentales/noticias/opciones de Yahoo según proveedor.

## Próximos pasos

Ordenados por valor para quien usa la app. Marca cada punto al completarlo y anótalo en `CHANGELOG.md`.

1. **Más indicadores integrados (hecho, 20-dic-2026)**
   - 91 indicadores nativos en 7 categorías (incluye el monitor Multi-estrategias LPWN de Lupown en Estrategias, Estocástico, ATR, ADX, OBV, Williams %R, Donchian, SuperTrend…); ver ítem 11 y [docs/PARIDAD.md](docs/PARIDAD.md).

2. **Más herramientas de dibujo (base hecha)**
   - **Hecho:** 73 herramientas en 8 grupos (canal paralelo, línea extendida/rayo, texto/nota, etc.), lista de objetos con ocultar/bloquear/duplicar/eliminar, imán al OHLC, permanencia de herramienta y deshacer de 50 pasos.
   - **Pendiente:** arrastrar/mover anclas de un dibujo ya creado y cambiar color/grosor/estilo después de crearlo.

3. **Alertas y gestión de riesgo (alertas hechas)**
   - **Hecho:** alertas sobre símbolos y niveles, indicadores, extremos de 52 semanas, volumen, líneas dibujadas y recordatorios de fecha, con canales locales/Telegram/Discord.
   - **Pendiente:** stop-loss / take-profit asociados a posiciones.

4. **Más histórico**
   - Cargar velas anteriores al arrastrar hacia la izquierda (paginación del histórico de Yahoo).

5. **Comparación y organización (base hecha)**
   - **Hecho:** comparativa con SPY en Rendimiento, Comparar hasta 4 activos con normalización y ratio, explorador de datos con exportación CSV/TSV/JSON, exportación CSV de la tabla y del cribador.
   - **Pendiente:** reordenar y fijar elementos de la lista de seguimiento.

6. **Más exchanges públicos**
   - Kraken, OKX y otros exchanges con API pública sin clave; ampliar el catálogo popular y las monedas con nombre conocido.

7. **Distribución**
   - **Hecho (21-dic-2026):** repositorio público en GitHub (`Fesorapp/wattatrading`), releases `v0.1.0`/`v0.2.0` y flujo de publicación con `npm run release` (`scripts/release.mjs`); **actualizador automático** en Windows (plugin oficial de Tauri con firma minisign y NSIS pasivo) y en Android (aviso, descarga del APK con SHA-256 e instalador del sistema). Versión 0.3.4 (con LPWN fiel a TradingView y su overlay sobre las velas, noticias de mercado en la portada y selector de activo por panel; el aviso flotante de versión nueva funciona desde la 0.3.2). Guía en [docs/UPDATES.md](docs/UPDATES.md).
   - **Pendiente:** certificado de firma de código (Authenticode) para quitar el aviso de SmartScreen del instalador `.exe`; comprobar la CI de `.github/workflows/ci.yml` en GitHub Actions tras el primer envío.

8. **Scripts wrun-ts, biblioteca, estrategias y testador (base hecha)**
   - **Hecho (19-dic-2026):** motor wrun-ts propio: AssemblyScript 0.27.37 compilado a WebAssembly en el navegador, `//@lang=wrun-ts`, `param`/`param.int`/`param.bool`/`param.choice`, `output` con estilos (`line`, `histogram`, `stepline`, `dots`, `none`) y panel inferior propio, `onStart`/`onBar`, `bar.*`, errores con línea/columna en español, **ajustes por script** (parámetros, color y visibilidad) y **Copiar para IA**.
   - **Hecho (19-dic-2026):** kit TA ampliado a más de 50 clases (Alma, Swma, Linreg, Median, Percentile, Correlation, Cmo, Tsi, Cci, Mfi, Wpr, Stoch, Obv, Vwap anclado, Adx, Ichimoku, Psar, Supertrend, PivotHigh/Low, ValueWhen, BarsSince, Rising/Falling, HighestBars/LowestBars, PineCross…), biblioteca con 21 indicadores/estrategias, buscador y categorías, y conversor de un subconjunto Pine open source con avisos.
   - **Hecho (19-dic-2026):** estrategias con `strategy(...)` y espacio `strategy` (`long/short/exit/close*/cancel*`, lecturas de posición y cuenta), bróker con llenado en apertura siguiente o cierre, limitadas/stop, brackets, trailing, cierres parciales, inversión, comisiones, deslizamiento y stop por caída máxima; **Testador** bajo el gráfico (métricas, curva de capital, operaciones) y marcadores de compra/venta en las velas.
   - **Pendiente de esta línea:** piramidación, optimización de parámetros, fuentes `input()` externas, `plotshape` y objetos gráficos, Squeeze/Stochastic RSI y más clases del kit. El conversor Pine no cubre `request.security`, funciones de usuario, bucles, `plotshape`, `bgcolor` ni objetos gráficos, y no ejecuta Pine propietario/protegido.
   - *El compilador de AssemblyScript es open source (Apache-2.0); el kit TA es una implementación propia.*

9. **Scripts (siguiente nivel)**
   - `plotshape` / señales visuales configurable dentro de scripts, estilos de línea reales (`stepline`/`dots`), curvas de parámetros y más indicadores nativos en `src/lib/indicators.ts` o en la biblioteca.

10. **Automatización MCP (siguiente nivel)**
   - Herramientas para dibujos e indicadores nativos, alertas y recursos MCP con estado/velas, y un modo de confirmación para órdenes si se publica fuera de la cartera de práctica.

11. **Paridad con TradingView (fases 1-3 hechas, 20-dic-2026)**
   - **Hecho antes (indicadores y dibujo, 20-dic-2026):** 91 indicadores nativos en 7 categorías con buscador en el catálogo (Multi-estrategias LPWN de Lupown, VWAP con bandas, SuperTrend, Ichimoku, PSAR, Alligator, ADX, pivotes estándar/Fibonacci, Chandelier Exit, Volatility Stop, Ulcer Index, ADR, CVD, NVI/PVI, Connors RSI, KST, Fisher, SMI…), 73 herramientas de dibujo en 8 grupos con menús desplegables, hit-test geométrico, anclajes extrapolados fuera del rango, perfil de volumen fijo con POC/VAH/VAL, Cypher y rectángulo girado. Correcciones: Connors RSI, Chande Kroll, RVI con SWMA, VWAP diario, 52 semanas por tiempo, horquilla interior y VWAP anclado. Tabla completa en `docs/PARIDAD.md`.
   - **Hecho en las fases 1-3 (20-dic-2026):** investigación y datos (`extras.rs`: fundamentales, financieros, noticias, calendario, opciones, cribador, ganadores/perdedores, webhooks y exportación), alertas (200 reglas, condiciones, recurrencia/cooldown, historial y canales), gráfico (11 tipos de serie, escalas, zona horaria, horario extendido, eventos, cuenta atrás, PNG, explorador de datos y exportación CSV/TSV/JSON), apariencia (4 temas, 3 esquemas, densidad, radios, brillo), lista de seguimiento (Lista/Tabla/Mapa de calor, cribador, listas con nombre), centro de análisis («Análisis»), calculadora de tamaño de posición, multi-gráfico (5 diseños, sincronización de símbolo/intervalo/rango y crosshair, multi-temporalidad y 30 diseños guardados), cartera contable («Contable»), gestión de dibujos (lista de objetos, imán al OHLC, permanencia, 50 pasos de deshacer, plantillas) y respaldo JSON. Detalle por módulo en `docs/PARIDAD.md`.
   - **Pendiente de paridad y límites conocidos:** arrastrar/mover dibujos ya creados y cambiar color/grosor/estilo después de crear; Volume Profile como indicador visible/por sesión; auto-herramientas (tendencia, Fibonacci, horquilla; los niveles automáticos S/R ya existen); scripts de estructura de mercado (BOS/CHoCH, order blocks, FVG, divergencias, fractales, RVOL, timeframe superior) y kits `structure`/`levels`/`order-flow`; marcadores sobre velas en indicadores nativos (Pivot High/Low, Williams Fractal, MA Cross con señal); Ichimoku con nube y proyección futura; correlación/beta frente a un benchmark arbitrario (hoy es frente a SPY). Además sigue pendiente del ítem 7 la firma de código (Authenticode) del instalador.

## Ideas aparcadas

- Compatibilidad Pine más amplia (funciones de usuario, bucles, `plotshape`, `bgcolor`, `request.security`); mucho esfuerzo para cobertura parcial.

## Notas para retomar

- El visor vive en `src/components/ChartViewer.tsx`; el motor de gráfico reutilizable (con `workspace` opcional para dibujos/indicadores/scripts) está en `src/components/PriceChart.tsx`.
- Los scripts nuevos son wrun-ts y viven en `src/lib/wrun/` (`source.ts` declaraciones, `kit.ts` clases TA y `strategy`, `compiler.ts` AssemblyScript→WASM, `runtime.ts` ejecución por velas, `strategy.ts` bróker/testador, `pine.ts` conversor, `catalog.ts` biblioteca, `useScriptResults.ts` hook). Los scripts antiguos siguen en `src/lib/script.ts`. Al cambiar el lenguaje, actualiza `docs/SCRIPTING.md` y la ayuda del diálogo del visor.
- El testador se pinta en `StrategyTesterPanel` dentro de `ChartViewer.tsx` y se alimenta de `ScriptView.strategy`; los marcadores de compra/venta y los paneles inferiores se dibujan en `PriceChart.tsx`. Los ajustes por script se editan en `ScriptSettingsPanel` y se guardan en `settings.scripts[].params`/`plotStyles`.
- Los indicadores y sus cálculos están en `src/lib/indicators.ts`; los dibujos, en `src/lib/drawings.ts` y `src/lib/drawingsPrimitive.ts`.
- El estado persistente incluye `settings.chartDrawings`, `settings.indicators` y `settings.scripts`; `normalizeState` en `src/lib/trading.ts` los sanea al cargar.
- **MCP y puente:** `src-tauri/src/mcp.rs` (servidor stdio, 21 herramientas, recurso `wata://docs/scripting`), `src-tauri/src/bridge.rs` (puente HTTP local de la app; `bridge.json` en `%APPDATA%\com.wattatrading.desktop\`), `src/lib/bridge.ts` (manejador en la interfaz y hook `useMcpBridge` en `App.tsx`). Guía de uso en `docs/MCP.md`. Para prueba manual por stdio: `cmd /c "wattatrading.exe --mcp < entrada.jsonl > salida.jsonl"` (PowerShell no pasa bien la entrada a un ejecutable con subsistema de ventanas). El servidor MCP hereda la ventana abierta; si `bridge.json` es huérfano, pasa a modo sin app.
- **Lección de la CSP:** en la app empaquetada, `tauri.conf.json` debe permitir `'wasm-unsafe-eval'` en `script-src` y `data:` en `connect-src`. Sin ello, `wata_script_run`/`script_save`/el visor fallan con `CompileError` o `Failed to fetch` dentro de `asc-*.js` (el compilador instancia WebAssembly y descarga sus wasm embebidos como `data:`), aunque en `npm run dev` funcionen.
- **Fases 1-3:** backend en `src-tauri/src/extras.rs` (comandos registrados en `lib.rs`: `fetch_fundamentals`, `fetch_financials`, `fetch_news`, `fetch_calendar`, `fetch_options`, `fetch_screener`, `fetch_market_movers`, `send_webhook`, `save_export`). Frontend: `src/lib/alerts.ts`, `appearance.ts`, `chartView.ts`, `dataExplorer.ts`, `ledger.ts`, `macroCalc.ts`, `notes.ts`, `options.ts`, `performance.ts`, `positionSize.ts`, `screener.ts`; componentes `ResearchDock`, `AlertsPanel`/`AlertEditorDialog`, `LedgerPanel` + `components/ledger/`, `MultiChartWorkspace`, `PositionSizeDialog`, `DataExplorer`, `AppearanceMenu`, `BackupDialog`, `ShortcutsDialog`, `WatchTableView`, `WatchHeatmapView`, `ScreenerPanel`, `ComparePanel`, `DetailsPanel`, `PerformancePanel`, `FinancialsPanel`, `NewsPanel`, `CalendarPanel`, `OptionsPanel` + `components/options/`, `NotesPanel`, `MacroPanel` y `MarketsPanel`.
- El estado nuevo (`settings.appearance`, `settings.chartDisplay`, `settings.alerts`, `settings.alertLog`, `settings.alertChannels`, `settings.notes`, `settings.theses`, `settings.ledgerAccounts`/`settings.ledgerEntries`, `settings.layouts`, `settings.watchLists`, `settings.savedScreens`, `settings.indicatorTemplates`, `settings.drawingTools`…) se sanea en `normalizeState` (`src/lib/trading.ts`).
- **Crosshair del multi-gráfico (20-dic-2026):** sincronizado con el chip «Crosshair»; `PriceChart` expone `setExternalCrosshair`/`clearExternalCrosshair` en `PriceChartHandle`, `onCrosshairSync` emite `{ time, price }` por rAF y `MultiChartWorkspace` reparte a los demás paneles; los diseños se guardan con `version: 2` (los antiguos cargan con la sincronización activada). La vela se busca por tiempo (misma fecha UTC preferida), el precio horizontal se comparte solo con el mismo símbolo y el crosshair se oculta si la fecha es anterior al histórico del panel o queda fuera de su rango visible.
- **Memoria (20-dic-2026):** `TtlCache` de Rust acotada a 16 MiB estimados / 400 entradas (omite cuerpos > 8 MiB; `cache::tests::enforces_byte_budget` y `skips_oversized_bodies`); `dailyBarsCache` de alertas a 24 símbolos; las sparklines solo guardan los símbolos de la lista activa. Medido con CDP: heap JS ~25–29 MB y la cuadrícula 2×2 abierta/cerrada vuelve a la línea base; el consumo base (~500 MB) es de WebView2. Si se cambia entre intradiario y diario/semanal, `PriceChart` recrea el gráfico (`intraday` en las dependencias de creación) para no mezclar timestamps con fechas de texto.
- **Límites documentados:** arrastrar/mover dibujos no está implementado, el TWR es aproximado y la importación de cartera es local; Telegram/Discord necesitan credenciales del usuario.
- Antes de dar algo por terminado: `npx tsc -b`, `npm run lint`, `npm run build`, `cargo test --manifest-path src-tauri/Cargo.toml` y, si aplica, `$env:CI='false'; npm run app:build`.
- Para probar `runScript` sin abrir la app se puede usar `jiti` (ya está en `node_modules`) con `tsconfigPaths` apuntando a `tsconfig.app.json`; así se ejecutan los módulos TypeScript con los alias `@/`.
- Toda la documentación de trabajo está en el repositorio (no depende del historial de conversaciones).
