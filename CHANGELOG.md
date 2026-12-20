# Changelog

Todos los cambios relevantes de WATATRADING se documentan en este archivo.

El formato sigue [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/) y el proyecto usa [Versionado Semántico](https://semver.org/lang/es/).

## [No publicado]

### Añadido

- Scripts **wrun-ts** al estilo de openmarket.xyz:
  - Compilador AssemblyScript 0.27.37 a WebAssembly en el navegador (`src/lib/wrun/compiler.ts`), ejecución vela a vela con `onStart()`/`onBar()`, `bar.*`, `input`/`output` y estado de módulo.
  - Declaraciones `//@lang=wrun-ts`, `param(...)`/`param.int`/`param.bool` y `output(...)` con colores, título, panel y máximo de 8 series; accesores `p_*()`/`out_*()`.
  - Kit TA compatible: Sma, Ema, Rma, Wma, Hma, Vwma, Rsi, Stdev, Variance, Zscore, Bb, Keltner, Donchian, Macd, Atr, Tr, Highest, Lowest, Cross, Change, Mom, Roc, Sum, Cum, Fixnan; `nz`/`na` y `Math.*`.
  - Errores de compilación traducidos al español con línea y columna del código del usuario; los scripts antiguos del mini-lenguaje se conservan.
  - **Biblioteca** ampliada a 21 indicadores y estrategias propios con categorías, buscador, instalables/desinstalables desde el visor (cruce de EMAs, ALMA, RSI, Estocástico, MACD, CCI, Williams %R, Bollinger, ATR, Keltner, Donchian, SuperTrend, ADX, Ichimoku, PSAR, VWAP anclado, OBV, MFI y estrategias de cruce de EMAs, reversión RSI y ruptura Donchian), con `catalogId` y `origin` persistentes y saneados.
  - **Convertir desde Pine**: traductor de un subconjunto open source (`input.*`, `ta.*`, `plot`, `hline`, colores, asignaciones) a wrun-ts, con avisos de lo omitido.
  - **Kit TA ampliado**: Alma, Swma, Linreg, Median, Percentile, Correlation, Cmo, Tsi, Cci, Mfi, Wpr, Stoch/Stochastic, Obv, Vwap anclado, Adx, Ichimoku, Psar, Supertrend, HighestBars/LowestBars, Rising/Falling, PivotHigh/PivotLow, ValueWhen, BarsSince, PineCross y atajos `hl2`/`hlc3`/`ohlc4`/`hlcc4`.
  - **Estrategias y testador** al estilo de openmarket.xyz: declaración `strategy(...)` (capital, tamaño fijo/efectivo/porcentaje, comisión, deslizamiento, pyramiding, dirección permitida, stop por caída máxima, órdenes al cierre), espacio `strategy` (`long/short/exit/close/closeQty/closePercent/closeAll/cancel/cancelAll` y lecturas de posición y cuenta), bróker propio con llenados en la apertura siguiente, limitadas/stop, brackets stop/objetivo, trailing sin mirar el futuro, cierres parciales, comisiones por pata e inversión de posición. Panel **Testador** bajo el gráfico con métricas, curva de capital y operaciones; marcadores de compra/venta sobre las velas.
  - **Ajustes por script**: edición de `param` (números, enteros, booleanos y `choice`), color y visibilidad de cada `output`, resumen de estrategia y restablecer; `params`/`plotStyles` persistentes y saneados.
  - **Estilos y paneles de salida**: `output(..., histogram, lower)` dibuja histogramas y cada script con salidas `lower` abre su propio panel inferior.
  - **Copiar para IA** en el editor: prompt con reglas del lenguaje, script numerado y error actual; plantilla de **Estrategia** y `param.choice` (`ps_*()`).
- **Servidor MCP para agentes de IA** (`wattatrading.exe --mcp`, JSON-RPC 2.0 sobre stdio, protocolo `2025-06-18`): 21 herramientas (`wata_status`, `wata_get_state`, `wata_navigate`, `wata_open_panel`, `wata_watchlist_add/remove`, `wata_place_order`, `wata_cancel_order`, `wata_catalog_list`, `wata_script_install/uninstall/toggle/save/delete/configure/run`, `wata_pine_convert`, `wata_market_search/quotes/chart/fred`) y el recurso `wata://docs/scripting`. Documentación en `docs/MCP.md`.
- **Puente local** (`src-tauri/src/bridge.rs`) entre el servidor MCP y la ventana abierta: HTTP en `127.0.0.1` con token aleatorio (`bridge.json`), reenvío a la interfaz por eventos de Tauri (`wata-bridge-request`, `bridge_ready`, `bridge_reply`) y respuesta directa en Rust para los datos de mercado. La interfaz ejecuta cada orden con los mismos setters que los botones (`src/lib/bridge.ts`), abre los paneles del visor a petición del agente y valida argumentos en ambos lados. Con la app cerrada el servidor MCP consulta Yahoo/FRED por su cuenta y lee la cartera guardada en solo lectura.
- Estructura de repositorio: git, documentación (`README`, `docs/`), hoja de ruta, guía de contribución y CI de GitHub.
- Identidad WATATRADING: nombre de marca más grande en la barra de título con tratamiento neón, logo cyberpunk nuevo (doble trazo cian/lime/magenta, cortes glitch, nodos y marco HUD) en la app, pantalla de carga, favicon y todos los iconos de escritorio (`.ico`, `.icns`, PNG y NSIS).
- Scripts del visor con sintaxis estilo TradingView:
  - Prefijos `ta.*` y `math.*` (`ta.sma`, `ta.ema`, `ta.rsi`, `ta.crossover`, `math.abs`, `math.round`…) manteniendo los nombres sin prefijo.
  - Comparaciones (`>`, `<`, `>=`, `<=`, `==`, `!=`), lógica (`and`, `or`, `not`, `true`/`false`) y condicional `cond ? a : b`.
  - Funciones nuevas `crossover`, `crossunder`, `nz`, `round`, `floor`, `ceil` y `log`.
  - `plot(expresión, title="Título", color="#RRGGBB")` con color propio por serie; sigue aceptando `plot("Título", expresión)`.

### Cambiado

- Plantilla de script nuevo y ayuda del editor del visor actualizadas a la nueva sintaxis.
- Colores de los plots de scripts: se usa el color indicado en `plot(..., color=...)` o la paleta automática si no se indica.
- Leyenda de scripts: cada salida usa su formato (precio o valor plano) y respeta las salidas ocultas.
- Panel de la biblioteca con búsqueda y filtros por categoría; filas de script con acceso directo a ajustes y resumen de estrategia.
- Recuento de la biblioteca corregido a 21 elementos en README, CHANGELOG y ROADMAP.

### Corregido

- Scripts wrun-ts en la app empaquetada: la CSP de Tauri bloqueaba compilar e instanciar WebAssembly y cargar los módulos `data:` embebidos del compilador AssemblyScript, así que los scripts solo funcionaban en desarrollo. Ahora `script-src` incluye `'wasm-unsafe-eval'` y `connect-src` incluye `data:`.
- Avisos de lint: expresión regular de códigos ANSI en `compiler.ts` sin caracteres de control y dependencia `revision` sustituida por una instantánea de caché en `useScriptResults.ts`.

## [0.1.0] — 2026-12-19

Primera versión empaquetada de Wattatrading (fork de ChartDesk).

### Añadido

- Aplicación de escritorio con Tauri 2: ventana sin marco, barra de título propia con arrastre y controles, efecto Mica en Windows 11, instalador NSIS para Windows x64.
- Backend Rust con comandos `app_info`, `load_state`, `save_state`, `fetch_chart`, `fetch_quotes`, `fetch_sparks`, `search_symbols` y `fetch_fred`; caché en memoria, reintentos, almacenamiento atómico con respaldo diario y 11 pruebas unitarias.
- Gráfico de velas con Lightweight Charts: barra de intervalos `1m → 1 mes`, rangos `1D → MAX`, volumen, cierre anterior y línea de precio; ajuste automático de rango cuando el intervalo no cabe.
- Preferencias de gráfico por activo (rango e intervalo) con herencia del último usado.
- Gráfico en tiempo real: sondeo de cotizaciones cada 5 s, movimiento de la vela actual, apertura de vela nueva al cambiar de periodo y resincronización silenciosa cada 20 s sin perder zoom ni desplazamiento (solo con mercado abierto o cripto).
- Visor ampliado de activo (botón «Visor» o doble clic):
  - Dibujos: tendencia, horizontal, vertical, rectángulo y Fibonacci; borrador, deshacer/rehacer, borrar todos y persistencia por activo e intervalo.
  - Indicadores: SMA, EMA, Bandas de Bollinger, VWAP, RSI y MACD (estos dos en paneles propios), con parámetros editables.
  - Scripts propios con mini-lenguaje seguro: variables `open/high/low/close/volume/hl2/hlc3/ohlc4`, funciones `sma`, `ema`, `rsi`, `stdev`, `highest`, `lowest`, `change`, `shift`, `abs`, `sqrt`, `max`, `min`, hasta 8 `plot(...)`, errores con línea y editor con validación.
  - Leyenda OHLC en vivo, panel de métricas del periodo (variación, rango medio, ATR 14, volatilidad anual estimada, volumen total y medio, velas) y tarjetas de indicadores/scripts activos.
- Cartera FIFO con precio medio, P&L realizado/no realizado, efectivo y exposición; historial de patrimonio.
- Órdenes a mercado y límite simuladas, con ejecución de límites, historial y cancelación.
- Lista de seguimiento con sparklines, búsqueda remota y secciones; cinta de precios, tarjetas KPI, gráfica de resumen y paleta de comandos (`Ctrl+K`).
- Proveedor demo para navegador con persistencia en `localStorage`.
- Licencia AGPL-3.0-only, avisos de terceros y README inicial.

[No publicado]: https://github.com/
[0.1.0]: https://github.com/
