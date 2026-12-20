# Changelog

Todos los cambios relevantes de WATATRADING se documentan en este archivo.

El formato sigue [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/) y el proyecto usa [Versionado Semántico](https://semver.org/lang/es/).

## [0.2.0] — 2026-12-20

### Añadido — Crosshair sincronizado y optimización de memoria (2026-12-20)

- **Multi-gráfico:**
  - El **crosshair se sincroniza entre paneles** con el chip «Crosshair» (activado por defecto y guardado en cada diseño con `version: 2`).
  - La línea vertical comparte el tiempo: cada panel salta a su vela más cercana (prefiere la misma fecha UTC) y se traduce entre intervalos (diario ↔ semanal ↔ 60m ↔ 5m). La línea horizontal comparte el precio exacto del cursor cuando el panel es del mismo símbolo y ese precio es visible; si el símbolo difiere, cada panel usa el cierre de su propia vela.
  - Si la fecha sincronizada es anterior al histórico del panel o cae fuera de su ventana visible (p. ej. 5D frente a 1A), su crosshair se oculta; al sacar el cursor del gráfico se limpian todos.
  - **Correcciones asociadas:** cambiar entre intervalo intradiario y diario/semanal reconstruye el gráfico (antes la misma serie mezclaba timestamps numéricos con fechas de texto y quedaba en blanco o sin ejes); cada respuesta guarda la clave de su vista para encajar el contenido al llegar en vez de heredar el zoom de la vista anterior; las peticiones canceladas ya no pisan a las vigentes.
- **Optimización de memoria:**
  - Caché TTL del backend Rust (`src-tauri/src/cache.rs`): presupuesto de 16 MiB estimados y 400 entradas con expulsión de las más antiguas; omite respuestas mayores de 8 MiB. Pruebas nuevas `enforces_byte_budget` y `skips_oversized_bodies` (41 pruebas Rust en total).
  - Caché de velas diarias de alertas (`src/lib/alerts.ts`) limitada a 24 símbolos con expulsión LRU.
  - Las sparklines de la cinta KPI (`App.tsx`) se reconstruyen solo con los símbolos de la lista activa y descartan los eliminados.
  - Medición con CDP sobre la app empaquetada: heap JS 25–29 MB; abrir/cerrar la cuadrícula 2×2 devuelve nodos DOM (2.348) y heap (25,9 MB) a la línea base, sin fuga. El consumo base (~500 MB) corresponde al runtime WebView2 de Windows.

### Añadido — Fases 1-3: investigación, alertas, gráfico, análisis y contable (2026-12-20)

- **Investigación y datos** (`src-tauri/src/extras.rs`):
  - Comandos nuevos `fetch_fundamentals`, `fetch_financials`, `fetch_news`, `fetch_calendar`, `fetch_options`, `fetch_screener` y `fetch_market_movers`, además de `send_webhook` (Telegram y Discord) y `save_export` (nombre saneado y único; guarda en Descargas o, si no existe, en `%APPDATA%\com.wattatrading.desktop\exports`).
  - Fundamentales, estados financieros, noticias, agenda, cadenas de opciones, cribador, ganadores/perdedores/más activos, webhooks y exportación a archivo desde la interfaz.
- **Alertas:**
  - Hasta 200 reglas con condiciones de cruce de precio, cambio diario ±%, cruce de SMA/EMA, cruce de RSI, nuevo máximo/mínimo de 52 semanas, volumen ≥ x× la media, cruce de línea dibujada y recordatorio por fecha.
  - Recurrencia (una vez, una vez al día o siempre) con enfriamiento, historial de hasta 200 avisos y canales seleccionables: aviso local/toast, notificación de escritorio, sonido, parpadeo del título, Telegram y Discord.
  - Pestaña propia «Alertas» en el panel derecho, con editor de reglas, historial y configuración de canales (incluye mensaje de prueba).
- **Gráfico:**
  - 11 tipos de serie: velas, huecas, Heikin-Ashi, barras OHLC, barras HLC, línea, línea con puntos, escalera, área, línea base y columnas.
  - Escalas Auto/Log/%/100 e invertida, zona horaria (bolsa/local/UTC), horario extendido (premercado/trascierre), retorno total, niveles automáticos, volumen, cuadrícula, eventos D/S/R/N y cuenta atrás de cierre de vela.
  - Marcadores de eventos (dividendos, splits, resultados y noticias) y exportación del gráfico a PNG.
  - Explorador de datos con tabla, estadísticas, gráfico rápido, historial de exportaciones y CSV local (pegar o cargar); exportación a CSV, TSV y JSON.
- **Apariencia y temas:**
  - 4 temas (Cyberpunk, Medianoche, Claro y Dorado), 3 esquemas de color (clásico, accesible y monocromo), densidad, radios de esquina y brillo/efectos neón.
  - Ayuda de atajos actualizada: `Alt+I` (indicadores y scripts) y `Alt+P` (tamaño de posición).
- **Lista de seguimiento, tabla, mapa de calor y cribador:**
  - Vistas Lista, Tabla y Mapa de calor; la tabla muestra rendimiento 1S/1M/YTD/1A, RSI, distancias a SMA50/SMA200, P/E, dividendo, capitalización y próximos resultados.
  - Mapa de calor por periodo y peso (capitalización o igual); cribador con presets, filtros numéricos, búsqueda, pantallas guardadas y exportación CSV.
  - Listas con nombre: guardar, cambiar y eliminar.
- **Centro de análisis («Análisis»):**
  - Detalles/fundamentales y rendimiento y riesgo: rentabilidad total, CAGR, volatilidad, máx. caída con pico/valle/recuperación, Sharpe, Sortino, beta, correlación, captura alcista/bajista, cruce dorado/muerte, gráfico de caída y comparativa con SPY.
  - Financieros (ingresos, beneficio neto, EPS, flujo de caja libre, YoY, sorpresas de resultados, recomendaciones de analistas y rango de precios objetivo), noticias y agenda (resultados/dividendos).
  - Comparar hasta 4 activos con normalización y ratio; opciones con hasta 4 vencimientos, straddle ATM, movimiento implícito, IV, volumen/OI, max pain y cadena ±10 strikes.
  - Notas y tesis por símbolo con diario valorado a precio; macro (curva de tipos 3M/2A/10A, diferencial 10A–2A, Fed Funds, IPC interanual y desempleo) y mercados (mapa de sectores y listas de ganadores, perdedores y más activos).
- **Calculadora de tamaño de posición** (`Alt+P` o botón en el visor): riesgo en % o USD, largos/cortos, entrada/stop/objetivo, ATR, R:R, win rate de equilibrio y futuros ES/MES/NQ/MNQ/GC/MGC/CL/MCL.
- **Multi-gráfico:** overlay con 5 diseños (1, 2 columnas, 2 filas, 1+2 y 2×2), sincronización de símbolo/intervalo/rango y crosshair, preset multi-temporalidad y hasta 30 diseños guardados con nombre.
- **Cartera contable («Contable»)**, separada del panel de órdenes de práctica:
  - Varias cuentas y movimientos (compra, venta, dividendo, split, depósito, retirada, comisión e interés); FIFO con realizado a corto/largo plazo, posiciones con P&L y peso, efectivo, XIRR, TWR aproximado, evolución y asignación.
  - Importación CSV/TSV de bróker con detección de columnas y omisión de duplicados.
- **Gestión de dibujos:** lista de objetos con ocultar, bloquear, duplicar y eliminar; imán al OHLC, permanencia de herramienta, deshacer de 50 pasos y respeto de objetos ocultos/bloqueados. Plantillas de indicadores para guardar, aplicar y eliminar (hasta 30).
- **Respaldo:** exportar y restaurar toda la configuración y el estado en JSON desde el botón «Respaldo y datos».
- **Límites conocidos:** arrastrar/mover dibujos ya creados no está implementado; el TWR es aproximado; Telegram/Discord requieren un webhook configurado por el usuario; la importación de cartera es local; los datos de fundamentales, noticias y opciones son de Yahoo según proveedor.

### Añadido

- **Paridad de indicadores y dibujo con TradingView** (ver [docs/PARIDAD.md](docs/PARIDAD.md)):
  - **90 indicadores nativos** en `src/lib/indicators.ts` (antes 6), en 6 categorías (Medias, Bandas, Tendencia, Osciladores, Volumen, Otros) con buscador y filtros en el diálogo del visor; todos con parámetros editables, paneles propios, líneas de nivel y títulos en español. Nuevos: WMA, SMMA/RMA, DEMA, TEMA, HMA, ALMA, VWMA, KAMA, McGinley, LSMA, pendiente de regresión, MA2/MA3, Guppy, Envelopes, BBW, %B, Keltner, Donchian, Canal de precio, Canal de medias, SuperTrend, PSAR, Ichimoku, Alligator, Pivotes (estándar y Fibonacci), Zig Zag, 52 semanas, error estándar, precio medio/típico/mediano, Estocástico, Stoch RSI, CCI, Williams %R, CMO, Momentum, ROC, TRIX, Ultimate, Awesome, Accelerator, Fisher, KST, Klinger, RVI, TSI, Connors RSI, Coppock, DPO, Price Oscillator, BOP, CMF, ADL, Oscilador de Chaikin, Chaikin Volatility, EOM, EFI, MFI, OBV, PVT, Volumen neto, CVD aproximado, NVI, PVI, Volumen, Volume Oscillator, ADX, Aroon, Vortex, Choppiness, SMI, Mass Index, desviación estándar, volatilidad histórica, ATR, ASI, Chande Kroll, Chandelier Exit, Volatility Stop, Ulcer Index, ADR y **VWAP con bandas de desviación** (reinicia cada sesión; en velas diarias es el precio típico).
  - **73 herramientas de dibujo** en 8 grupos con menús desplegables en la barra del visor: Líneas (10), Canales (5: paralelo, regresión lineal con banda ±2σ y R², techos/suelos planos, disjunto y **VWAP anclado**), Fibonacci y Gann (14), Horquillas (4: estándar, Schiff, Schiff modificada e interior), Formas (10), Anotaciones (8, con campo de texto para la nueva anotación), Patrones (14) y Posición y medición (8: larga, corta, pronóstico, rangos, medir y **perfil de volumen fijo** con POC, VAH y VAL). Trazo libre (pincel, resaltador), polilínea con doble clic para terminar, rectángulo girado y patrón Cypher.
  - Pista contextual debajo del gráfico según la herramienta activa, vista previa en vivo mientras se colocan los puntos, doble clic en modo cursor para volver a la terminal y anclajes extrapolados si el rango visible ya no contiene la vela original (el dibujo sigue viéndose y se puede borrar).
  - Hit-test del borrador ajustado a la geometría real de abanicos, horquillas, canales, círculos, Fibonacci, seno, curvas y arcos.
- **Explorador de mercados** en la paleta (`Ctrl+K`) y en el buscador de la lista de seguimiento:
  - Filtros por **categoría** (Todas, Acciones, Futuros, Cripto, Materias primas, Índices, Divisas) y por **exchange con API pública** (Yahoo Finance, Binance, Binance Futuros, Coinbase, Bybit, Bybit Futuros), con resultados agrupados por exchange, símbolo legible (`BTC/USDT`), nombre, tipo y cotización; al elegir un resultado se añade a la lista y se abre su gráfico.
  - **Nuevos proveedores públicos sin clave** en `src-tauri/src/exchanges.rs`: Binance Spot (`api.binance.com`), Binance Futuros USDⓈ-M (`fapi.binance.com`), Coinbase Exchange (`api.exchange.coinbase.com`) y Bybit Spot/Futuros (`api.bybit.com`), además de Yahoo Finance. Catálogos de instrumentos en caché (12 h), búsqueda por ticker/nombre/moneda (también pegar `BINANCE:BTCUSDT` o `BTC/USDT`), velas reales con paginación (hasta 9000 velas; `endTime` en Binance y Bybit, paginado en oleadas y remuestreo con semanas en lunes y meses el día 1 en Coinbase), cotizaciones agrupadas por exchange y sparklines derivadas de velas.
  - **Símbolos canónicos con prefijo** (`BINANCE:BTCUSDT`, `BINANCE_FUTURES:BTCUSDT`, `COINBASE:BTC-USD`, `BYBIT:BTCUSDT`, `BYBIT_FUTURES:BTCUSDT`; sin prefijo = Yahoo Finance) para que gráfico, preferencias, dibujos, lista, cartera, puente MCP y scripts sigan funcionando igual.
  - Intervalos por exchange (sin `2m` ni `90m` en cripto), ajuste automático a un intervalo válido, sección «Cripto» para futuros cripto en la lista y símbolos legibles en cabecera, visor, órdenes y posiciones.
  - `wata_market_search` admite `category` y `exchange` opcionales y `query` vacía para explorar el catálogo popular; `wata_market_chart`, `wata_market_quotes` y `wata_navigate` aceptan los símbolos con prefijo. El modo demo del navegador incluye el catálogo y precios sintéticos para los nuevos exchanges.
- Scripts **wrun-ts**:
  - Compilador AssemblyScript 0.27.37 a WebAssembly en el navegador (`src/lib/wrun/compiler.ts`), ejecución vela a vela con `onStart()`/`onBar()`, `bar.*`, `input`/`output` y estado de módulo.
  - Declaraciones `//@lang=wrun-ts`, `param(...)`/`param.int`/`param.bool` y `output(...)` con colores, título, panel y máximo de 8 series; accesores `p_*()`/`out_*()`.
  - Kit TA compatible: Sma, Ema, Rma, Wma, Hma, Vwma, Rsi, Stdev, Variance, Zscore, Bb, Keltner, Donchian, Macd, Atr, Tr, Highest, Lowest, Cross, Change, Mom, Roc, Sum, Cum, Fixnan; `nz`/`na` y `Math.*`.
  - Errores de compilación traducidos al español con línea y columna del código del usuario; los scripts antiguos del mini-lenguaje se conservan.
  - **Biblioteca** ampliada a 21 indicadores y estrategias propios con categorías, buscador, instalables/desinstalables desde el visor (cruce de EMAs, ALMA, RSI, Estocástico, MACD, CCI, Williams %R, Bollinger, ATR, Keltner, Donchian, SuperTrend, ADX, Ichimoku, PSAR, VWAP anclado, OBV, MFI y estrategias de cruce de EMAs, reversión RSI y ruptura Donchian), con `catalogId` y `origin` persistentes y saneados.
  - **Convertir desde Pine**: traductor de un subconjunto open source (`input.*`, `ta.*`, `plot`, `hline`, colores, asignaciones) a wrun-ts, con avisos de lo omitido.
  - **Kit TA ampliado**: Alma, Swma, Linreg, Median, Percentile, Correlation, Cmo, Tsi, Cci, Mfi, Wpr, Stoch/Stochastic, Obv, Vwap anclado, Adx, Ichimoku, Psar, Supertrend, HighestBars/LowestBars, Rising/Falling, PivotHigh/PivotLow, ValueWhen, BarsSince, PineCross y atajos `hl2`/`hlc3`/`ohlc4`/`hlcc4`.
  - **Estrategias y testador**: declaración `strategy(...)` (capital, tamaño fijo/efectivo/porcentaje, comisión, deslizamiento, pyramiding, dirección permitida, stop por caída máxima, órdenes al cierre), espacio `strategy` (`long/short/exit/close/closeQty/closePercent/closeAll/cancel/cancelAll` y lecturas de posición y cuenta), bróker propio con llenados en la apertura siguiente, limitadas/stop, brackets stop/objetivo, trailing sin mirar el futuro, cierres parciales, comisiones por pata e inversión de posición. Panel **Testador** bajo el gráfico con métricas, curva de capital y operaciones; marcadores de compra/venta sobre las velas.
  - **Ajustes por script**: edición de `param` (números, enteros, booleanos y `choice`), color y visibilidad de cada `output`, resumen de estrategia y restablecer; `params`/`plotStyles` persistentes y saneados.
  - **Estilos y paneles de salida**: `output(..., histogram, lower)` dibuja histogramas y cada script con salidas `lower` abre su propio panel inferior.
  - **Copiar para IA** en el editor: prompt con reglas del lenguaje, script numerado y error actual; plantilla de **Estrategia** y `param.choice` (`ps_*()`).
- **Servidor MCP para agentes de IA** (`wattatrading.exe --mcp`, JSON-RPC 2.0 sobre stdio, protocolo `2025-06-18`): 21 herramientas (`wata_status`, `wata_get_state`, `wata_navigate`, `wata_open_panel`, `wata_watchlist_add/remove`, `wata_place_order`, `wata_cancel_order`, `wata_catalog_list`, `wata_script_install/uninstall/toggle/save/delete/configure/run`, `wata_pine_convert`, `wata_market_search/quotes/chart/fred`) y el recurso `wata://docs/scripting`. Documentación en `docs/MCP.md`.
- **Puente local** (`src-tauri/src/bridge.rs`) entre el servidor MCP y la ventana abierta: HTTP en `127.0.0.1` con token aleatorio (`bridge.json`), reenvío a la interfaz por eventos de Tauri (`wata-bridge-request`, `bridge_ready`, `bridge_reply`) y respuesta directa en Rust para los datos de mercado. La interfaz ejecuta cada orden con los mismos setters que los botones (`src/lib/bridge.ts`), abre los paneles del visor a petición del agente y valida argumentos en ambos lados. Con la app cerrada el servidor MCP consulta Yahoo/FRED por su cuenta y lee la cartera guardada en solo lectura.
- Estructura de repositorio: git, documentación (`README`, `docs/`), hoja de ruta, guía de contribución y CI de GitHub.
- Capturas para el README en `docs/screenshots/` (terminal, explorador de mercados, visor con indicadores y dibujos, biblioteca de scripts y testador) y galería en el README con insignias de licencia, versión y plataforma.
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

- Indicadores nativos: Connors RSI ya se dibuja (la racha empezaba en nulo), Chande Kroll aplica la segunda pasada de máximos/mínimos como TradingView, RVI usa SWMA (1,2,2,1)/6, VWAP reinicia en cada vela diaria o mayor, «52 semanas» usa una ventana real de 365 días y no 252 velas, y las bandas del histograma de volumen se colorean según la dirección de la vela.
- Dibujos: el VWAP anclado ya no añade un día extra al rango, los rangos de medición/perfil no extienden una hora, las anotaciones nacen sin texto «Nota» impuesto (el marcador de flecha y el poste indicador guardan su texto), Elliott WXYXZ etiqueta sus 7 puntos y la horquilla interior usa la geometría correcta (medias entre el origen y las patas).
- Explorador de mercados: Bybit pagina todas las páginas (antes `1D/1m` mostraba 16 h en vez de 24 h), el cierre anterior de los gráficos cripto es el de hace 24 h (antes usaba la vela previa inmediata), los futuros de Binance derivan `previousClose` de `priceChange`, la búsqueda reparte el cupo de 40 resultados entre exchanges (Bybit Futuros ya no desaparece en «todos») y acepta prefijos de exchange, las ventanas de Coinbase quedan alineadas al intervalo (la caché sirve) y sus errores muestran el mensaje del proveedor.
- Interfaz: el visor filtra los intervalos según el exchange y `wata_navigate` rechaza intervalos no disponibles o ajusta uno heredado; cabecera y visor muestran «24 h» y cambios sin `$` en pares cripto; las cotizaciones y sparklines se piden por lotes para listas de más de 50/100 símbolos; los avisos de lista del puente usan el símbolo legible.
- Scripts wrun-ts en la app empaquetada: la CSP de Tauri bloqueaba compilar e instanciar WebAssembly y cargar los módulos `data:` embebidos del compilador AssemblyScript, así que los scripts solo funcionaban en desarrollo. Ahora `script-src` incluye `'wasm-unsafe-eval'` y `connect-src` incluye `data:`.
- Avisos de lint: expresión regular de códigos ANSI en `compiler.ts` sin caracteres de control y dependencia `revision` sustituida por una instantánea de caché en `useScriptResults.ts`.

## [0.1.0] — 2026-12-19

Primera versión empaquetada de Wattatrading.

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

[No publicado]: https://github.com/Fesorapp/wattatrading/compare/v0.2.0...HEAD
[0.2.0]: https://github.com/Fesorapp/wattatrading/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/Fesorapp/wattatrading/releases/tag/v0.1.0
