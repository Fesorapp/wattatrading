# Hoja de ruta

Estado y próximos pasos de WATATRADING. Este archivo es también el punto de traspaso entre sesiones: si retomas el proyecto, empieza por aquí y por [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Estado actual

- **Versión:** `0.1.0` (19 de diciembre de 2026).
- **Base:** app de escritorio Tauri 2 (Windows), instalador NSIS funcional (`src-tauri/target/release/bundle/nsis/WATATRADING_0.1.0_x64-setup.exe`).
- **Verificación:** `npx tsc -b` sin errores; `npm run lint` sin errores (quedan avisos menores de hooks); `cargo test` con 29 pruebas en verde (incluye exchanges, paginación/remuestreo y parseo); scripts wrun-ts probados vía `jiti` (21 elementos de biblioteca compilan y ejecutan, 26 comprobaciones del bróker y smoke del kit TA), en navegador (modo demo) y en la **app de escritorio empaquetada** (compilación WASM con la CSP corregida, testador y ajustes); **MCP probado en vivo** contra la app abierta (21 herramientas: estado, catálogo, instalar/ajustar/ejecutar/guardar/borrar scripts, navegación, panel, lista, orden límite y cancelación, Pine) y en modo sin app (initialize, tools/list, resources, búsqueda con categoría/exchange, cotizaciones, velas reales de Binance Spot/Futuros, Coinbase y Bybit, incluida paginación 1D en 1m con 1442 velas); explorador de mercados probado en navegador (modo demo: filtros, Binance + BTC/USDT al gráfico, intervalos válidos) y backend contra las APIs públicas reales; visor probado en escritorio con datos reales de BTC-USD; identidad WATATRADING comprobada en la app recompilada. FRED respondió con error de red en el equipo de prueba (el proveedor devolvía HTTP 403 también a `curl`); la herramienta devuelve el error en español sin romper nada.
- **Repositorio:** [angelofesor-droid/wattatrading](https://github.com/angelofesor-droid/wattatrading) (privado), rama `main`, CI de GitHub Actions en `.github/workflows/ci.yml`.

## Hecho

### Aplicación base

- [x] Fork de ChartDesk: identidad, paleta oscura, tokens, fuentes Inter y Geist Mono.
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

## Próximos pasos

Ordenados por valor para quien usa la app. Marca cada punto al completarlo y anótalo en `CHANGELOG.md`.

1. **Más indicadores integrados**
   - Estocástico, ATR/ADX, OBV, Williams %R, Donchian o SuperTrend, reutilizando el motor de `src/lib/indicators.ts` y la metadata `INDICATOR_META`.

2. **Más herramientas de dibujo**
   - Canal paralelo, línea extendida/rayo, texto/nota, selección de un dibujo para recolorear o mover, y ajuste fino a OHLC.

3. **Alertas y gestión de riesgo**
   - Alertas de precio sobre símbolos y niveles; stop-loss / take-profit asociados a posiciones.

4. **Más histórico**
   - Cargar velas anteriores al arrastrar hacia la izquierda (paginación del histórico de Yahoo).

5. **Comparación y organización**
   - Comparar un activo contra un índice (p. ej. S&P 500) en el mismo gráfico.
   - Reordenar y fijar elementos de la lista de seguimiento; exportar velas u operaciones a CSV.

6. **Más exchanges públicos**
   - Kraken, OKX y otros exchanges con API pública sin clave; ampliar el catálogo popular y las monedas con nombre conocido.

7. **Distribución**
   - Firma de código del instalador, auto-actualizador y flujo de GitHub Releases.
   - Publicar el repositorio en GitHub y activar la CI incluida en `.github/workflows/ci.yml`.

8. **Scripts wrun-ts, biblioteca, estrategias y testador (base hecha)**
   - **Hecho (19-dic-2026):** motor wrun-ts propio con el mismo esquema de openmarket.xyz: AssemblyScript 0.27.37 compilado a WebAssembly en el navegador, `//@lang=wrun-ts`, `param`/`param.int`/`param.bool`/`param.choice`, `output` con estilos (`line`, `histogram`, `stepline`, `dots`, `none`) y panel inferior propio, `onStart`/`onBar`, `bar.*`, errores con línea/columna en español, **ajustes por script** (parámetros, color y visibilidad) y **Copiar para IA**.
   - **Hecho (19-dic-2026):** kit TA ampliado a más de 50 clases (Alma, Swma, Linreg, Median, Percentile, Correlation, Cmo, Tsi, Cci, Mfi, Wpr, Stoch, Obv, Vwap anclado, Adx, Ichimoku, Psar, Supertrend, PivotHigh/Low, ValueWhen, BarsSince, Rising/Falling, HighestBars/LowestBars, PineCross…), biblioteca con 21 indicadores/estrategias, buscador y categorías, y conversor de un subconjunto Pine open source con avisos.
   - **Hecho (19-dic-2026):** estrategias estilo openmarket.xyz con `strategy(...)` y espacio `strategy` (`long/short/exit/close*/cancel*`, lecturas de posición y cuenta), bróker con llenado en apertura siguiente o cierre, limitadas/stop, brackets, trailing, cierres parciales, inversión, comisiones, deslizamiento y stop por caída máxima; **Testador** bajo el gráfico (métricas, curva de capital, operaciones) y marcadores de compra/venta en las velas.
   - **Pendiente de esta línea:** piramidación, optimización de parámetros, fuentes `input()` externas, `plotshape` y objetos gráficos, Squeeze/Stochastic RSI y más clases del kit. El conversor Pine no cubre `request.security`, funciones de usuario, bucles, `plotshape`, `bgcolor` ni objetos gráficos, y no ejecuta Pine propietario/protegido.
   - *OpenMarket no publica su compilador/kit propietario; se usa el mismo compilador open source (Apache-2.0) y una implementación compatible propia.*

9. **Scripts (siguiente nivel)**
   - `plotshape` / señales visuales configurable dentro de scripts, estilos de línea reales (`stepline`/`dots`), curvas de parámetros y más indicadores nativos en `src/lib/indicators.ts` o en la biblioteca.

10. **Automatización MCP (siguiente nivel)**
   - Herramientas para dibujos e indicadores nativos, alertas y recursos MCP con estado/velas, y un modo de confirmación para órdenes si se publica fuera de la cartera de práctica.

11. **Paridad de indicadores y dibujo con TradingView / openmarket (base hecha, 20-dic-2026)**
   - **Hecho:** 90 indicadores nativos en 6 categorías con buscador en el catálogo (VWAP con bandas, SuperTrend, Ichimoku, PSAR, Alligator, ADX, pivotes estándar/Fibonacci, Chandelier Exit, Volatility Stop, Ulcer Index, ADR, CVD, NVI/PVI, Connors RSI, KST, Fisher, SMI…), 73 herramientas de dibujo en 8 grupos con menús desplegables, hit-test geométrico, anclajes extrapolados fuera del rango, perfil de volumen fijo con POC/VAH/VAL, Cypher y rectángulo girado. Correcciones: Connors RSI, Chande Kroll, RVI con SWMA, VWAP diario, 52 semanas por tiempo, horquilla interior y VWAP anclado. Tabla completa y huecos en `docs/PARIDAD.md`.
   - **Pendiente (revisión de paridad):** edición de dibujos (arrastrar anclas, color/grosor, panel de objetos con bloquear/ocultar/duplicar), Volume Profile como indicador visible/sesión, auto-herramientas (tendencia, Fibonacci, horquilla, niveles clave), scripts de estructura de mercado (BOS/CHoCH, order blocks, FVG, divergencias, fractales, RVOL, timeframe superior) y kits `structure`/`levels`/`order-flow`, marcadores sobre velas en indicadores nativos (Pivot High/Low, Williams Fractal, MA Cross con señal) e Ichimoku con nube y proyección futura.

## Ideas aparcadas

- Compatibilidad Pine más amplia (funciones de usuario, bucles, `plotshape`, `bgcolor`, `request.security`); mucho esfuerzo para cobertura parcial.
- Modo claro / densidad ajustable de interfaz.

## Notas para retomar

- El visor vive en `src/components/ChartViewer.tsx`; el motor de gráfico reutilizable (con `workspace` opcional para dibujos/indicadores/scripts) está en `src/components/PriceChart.tsx`.
- Los scripts nuevos son wrun-ts y viven en `src/lib/wrun/` (`source.ts` declaraciones, `kit.ts` clases TA y `strategy`, `compiler.ts` AssemblyScript→WASM, `runtime.ts` ejecución por velas, `strategy.ts` bróker/testador, `pine.ts` conversor, `catalog.ts` biblioteca, `useScriptResults.ts` hook). Los scripts antiguos siguen en `src/lib/script.ts`. Al cambiar el lenguaje, actualiza `docs/SCRIPTING.md` y la ayuda del diálogo del visor.
- El testador se pinta en `StrategyTesterPanel` dentro de `ChartViewer.tsx` y se alimenta de `ScriptView.strategy`; los marcadores de compra/venta y los paneles inferiores se dibujan en `PriceChart.tsx`. Los ajustes por script se editan en `ScriptSettingsPanel` y se guardan en `settings.scripts[].params`/`plotStyles`.
- Los indicadores y sus cálculos están en `src/lib/indicators.ts`; los dibujos, en `src/lib/drawings.ts` y `src/lib/drawingsPrimitive.ts`.
- El estado persistente incluye `settings.chartDrawings`, `settings.indicators` y `settings.scripts`; `normalizeState` en `src/lib/trading.ts` los sanea al cargar.
- **MCP y puente:** `src-tauri/src/mcp.rs` (servidor stdio, 21 herramientas, recurso `wata://docs/scripting`), `src-tauri/src/bridge.rs` (puente HTTP local de la app; `bridge.json` en `%APPDATA%\com.wattatrading.desktop\`), `src/lib/bridge.ts` (manejador en la interfaz y hook `useMcpBridge` en `App.tsx`). Guía de uso en `docs/MCP.md`. Para prueba manual por stdio: `cmd /c "wattatrading.exe --mcp < entrada.jsonl > salida.jsonl"` (PowerShell no pasa bien la entrada a un ejecutable con subsistema de ventanas). El servidor MCP hereda la ventana abierta; si `bridge.json` es huérfano, pasa a modo sin app.
- **Lección de la CSP:** en la app empaquetada, `tauri.conf.json` debe permitir `'wasm-unsafe-eval'` en `script-src` y `data:` en `connect-src`. Sin ello, `wata_script_run`/`script_save`/el visor fallan con `CompileError` o `Failed to fetch` dentro de `asc-*.js` (el compilador instancia WebAssembly y descarga sus wasm embebidos como `data:`), aunque en `npm run dev` funcionen.
- Antes de dar algo por terminado: `npx tsc -b`, `npm run lint`, `npm run build`, `cargo test --manifest-path src-tauri/Cargo.toml` y, si aplica, `$env:CI='false'; npm run app:build`.
- Para probar `runScript` sin abrir la app se puede usar `jiti` (ya está en `node_modules`) con `tsconfigPaths` apuntando a `tsconfig.app.json`; así se ejecutan los módulos TypeScript con los alias `@/`.
- Toda la documentación de trabajo está en el repositorio (no depende del historial de conversaciones).
