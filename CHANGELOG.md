# Changelog

Todos los cambios relevantes de WATATRADING se documentan en este archivo.

El formato sigue [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/) y el proyecto usa [Versionado Semántico](https://semver.org/lang/es/).

## [0.4.6] — 2027-01-01

### Añadido — Panel de momentum sincronizado en Divergencias Pro (2027-01-01)

- **Sub-panel inferior de momentum (`DivergenceOscPrimitive`)** (`src/lib/divergenceEngine.ts`, `src/lib/divergencePrimitive.ts`, `src/lib/indicators.ts`, `src/components/PriceChart.tsx`): **Divergencias Pro** ahora muestra automáticamente el oscilador de momentum debajo del precio (con líneas de referencia `30/50/70` en RSI, `20/50/80` en Estocástico/MFI y `0` en MACD/CVD) y dibuja las líneas de divergencia sincronizadas directamente sobre la curva del oscilador (`p1OscIndex → p2OscIndex`), resaltándose al unísono con *hover*, selección y ticks en vivo.
- **Nuevas opciones en *Visualización***: `Panel de momentum` (activado por defecto) y `Oscilador del panel` (`RSI`, `Auto`, `MACD Hist`, `MACD`, `Estocástico`, `OBV`, `CVD aprox.`, `MFI`).
- **Releases en la nube (GitHub Actions)**: `.github/workflows/release.yml` compila y firma Windows + Android en la nube al publicar un tag `v*` (gratis en repo público y sin usar CPU local).

### Verificado (2027-01-01)

- `npm run indicators:test`: **23/23**; `npm run build`: 0 errores; `oxlint`: 0 errores y 0 warnings en `divergenceEngine.ts`, `divergencePrimitive.ts` e `indicators.ts`. Probado en vivo en la app de escritorio (`tauri dev`).

## [0.4.5] — 2027-01-01

### Añadido — Indicador Divergencias Pro (Multi-Osc + SFP) (2027-01-01)

- **Motor cuantitativo causal** (`src/lib/divergenceEngine.ts`): detección estrictamente causal (`confirmedAt = p2 + rightBars`) de divergencias **regulares** (`REG`), **ocultas** (`OCU`, con proyección de Cardwell monotónica en TP2), **exageradas** (`EXA`, doble techo/suelo plano) y cadenas múltiples (`2×`, `3×+` con alerta de cascada). Incluye señales **en formación en tiempo real** con ID estable y recálculo en vivo (~3 Hz).
- **Confluencia de 7 osciladores y reglas institucionales**: combina `RSI (14)` (régimen de Constance Brown 40–80 / 20–60 y *Failure Swings* de Wilder en orden cronológico estricto), `MACD Hist` (cruce por cero de Alexander Elder), `MACD Línea`, `Estocástico`, `OBV`, `CVD aprox.` y `MFI`, con trazado consistente (`Coherente`/`Cierres`/`Mechas`), regla de no obstrucción proporcional al tramo, barridos de liquidez (**SFP**), último pivote interno local para **CHoCH/MSS** realista, alertas de saturación parabólica (ADX fuerte) y puntuación causal 0–100 (`A+`/`A`/`B`/`C`) sin *look-ahead*.
- **Capa visual interactiva y popup `¿Por qué? / ¿Cómo?`** (`src/lib/divergencePrimitive.ts`, `src/components/DivergencePopup.tsx`, `src/components/PriceChart.tsx`, `src/lib/indicators.ts`, `src/components/ChartViewer.tsx`): renderizado en 2 pasadas (etiquetas siempre encima de las líneas), micro-líneas de **CHoCH / Stop / TP1**, soporte de escalas Log/`%`/Indexado a 100/Invertida, píldora de alerta (`Formando` > `Gatillo` > `Div. Pro · N`), popup compacto con **Por qué**, **Cómo**, niveles tácticos (con `% riesgo`, `ATR`, `TP1` y `TP2`), frescura (`En vivo` / `Hace N velas`), **checklist desplegable de 8 puntos**, navegación `‹ / ›` / `←` / `→` con auto-centrado del gráfico, formato dinámico para micro-activos (`1000PEPE`) y volúmenes en billones (`B`).
- **Rendimiento y temas**: caché `DIV_RESULT_CACHE` entre `ChartViewer` y `PriceChart`, cero recálculos en *hover*, recorte de segmentos discontinuos en zoom extremo y tokens semánticos compatibles con todos los temas (incluido tema **Claro**).

### Verificado (2027-01-01)

- `npm run indicators:test`: **23/23** (`divergenceEngine.test.ts` + `liquidationHeatmap.test.ts`); `npm run build`: 0 errores; `oxlint`: 0 warnings y 0 errors en los 4 archivos nuevos. Probado en vivo en WATATRADING (`AAPL D`, `BTC-USD 15m`, `BTC-USD 4h`) y contra velas reales de Binance Futuros (`BTCUSDT 4h` y `1000PEPEUSDT 4h`).

## [0.4.4] — 2026-12-31

### Añadido — Dibujo en paneles inferiores, lápiz lineal y línea de divergencia (2026-12-31)

- **Dibujo multipanel sobre indicadores y scripts** (`src/lib/types.ts`, `src/lib/drawings.ts`, `src/lib/drawingsPrimitive.ts`, `src/components/PriceChart.tsx`, `ChartViewer.tsx`): cada panel inferior (p. ej. `LPWN`, `RSI`, `MACD` o scripts propios) cuenta ahora con su propio `DrawingsPrimitive`, hit-testing por rectángulo real del panel (`localY`), decimales adaptados al rango del oscilador (`6` decimales si `|valor| < 1`), y exclusión automática del imán OHLC y de las alertas de cruce por precio (`alerts.ts`, `AlertsPanel.tsx`). Los objetos en subpaneles muestran una etiqueta del indicador en **Objetos del gráfico** y `regression` / `anchored_vwap` / `fixed_range_vp` tienen respaldo limpio en subpaneles.
- **Lápiz lineal (`linear_pencil`)** (`drawings.ts`, `drawingsPrimitive.ts`, `ChartViewer.tsx`, `alerts.ts`): acceso directo de 1 clic en la barra izquierda y dentro del grupo **Líneas**. Permite trazar líneas rectas tanto arrastrando en un solo gesto (`>= 6 px`) como con dos clics, en el gráfico principal o en paneles inferiores. Compatible con alertas de cruce en el panel principal y con `drawing.width`.
- **Línea de divergencia (`divergence`)** (`drawings.ts`, `drawingsPrimitive.ts`, `ChartViewer.tsx`): acceso directo de 1 clic en la barra izquierda y dentro de **Líneas**. Empareja automáticamente dos líneas sincronizadas (`pairId`) entre el gráfico principal y el panel indicador visible en las mismas dos velas (un solo paso de deshacer), y clasifica automáticamente `Div. Alcista`, `Div. Bajista`, `Div. Oculta ↑`, `Div. Oculta ↓` o `Confirmación` sin importar si se traza de izquierda a derecha o al revés. Al borrar, ocultar o bloquear cualquiera de las dos líneas se actualiza el par completo; al duplicar se desvincula la copia.

### Verificado (2026-12-31)

- `tests/live/drawings-multipane.test.ts` + `tests/live/opentick-ideas.test.ts`: **11/11**; `npx tsc -b`: 0 errores; `oxlint`: 0 errores; `npm run build`: correcto. Probado visualmente en la app de escritorio (`tauri dev`).

## [0.4.3] — 2026-12-26

### Añadido — Tiempo real cripto, Bar Replay y DOM L2 en el Visor (2026-12-26)

- **WebSocket cripto en tiempo real con watchdog** (`src/lib/binanceStream.ts`, `App.tsx`, `ChartViewer.tsx`, `src-tauri/tauri.conf.json`): un único socket para `BINANCE:*` (`data-stream.binance.vision`) y `BINANCE_FUTURES:*` (`fstream.binance.com`), deduplicación de `aggTrade.a` y `bookTicker.u`, *watchdog* de 15 s (pausa ticks y alertas si se queda mudo y resincroniza velas al volver), volumen en tiempo real (`volumeDelta`) e indicador `WS…` / `LIVE` / `RECONECTANDO`. Fallback REST oficial a `data-api.binance.vision` en `exchanges.rs` y `market.rs`.
- **Velas semanales en vivo (`1wk`)** (`src/lib/live.ts`): los ticks se anclan al inicio de la última vela semanal (p. ej. lunes UTC en Binance).
- **Bar Replay en el gráfico principal** (`src/lib/chartReplay.ts`, `ChartReplayBar.tsx`, `ChartViewer.tsx`): anclado por timestamp con búsqueda binaria, velocidades `1×/2×/5×/10×`, slider y paso a paso (`Replay · Solo gráfico`), recortando velas, `adjClose`, eventos y Open Interest antes de dibujar o evaluar indicadores/scripts para evitar fugas de futuro.
- **Libro de órdenes L2 (DOM, solo lectura)** (`src/lib/orderBook.ts`, `OrderBookPanel.tsx`, `market.rs`, `exchanges.rs`, `lib.rs`): profundidad acumulada, spread exacto sin ruido IEEE-754 e *imbalance* para Binance Spot/Futuros, Coinbase y Bybit. Recorte previo a caché en Coinbase para evitar guardar JSONs de ~4 MB.
- **Alertas en 1 clic sobre líneas dibujadas** (`types.ts`, `drawings.ts`, `ChartViewer.tsx`): botón de campana en Objetos del gráfico con `cooldown` de 30 s (`alertId` vinculado) y limpieza automática al borrar o usar el borrador.
- **Cuentas exactas en punto fijo** (`src/lib/lab/engine/fixed.ts`, `src/lib/wrun/strategy.ts`): `FixedCashLedger` en pico-unidades (`10⁻¹²` con `BigInt`) para caja y comisiones sin deriva decimal.

### Corregido y mejorado — Auditoría integral del Laboratorio (2026-12-26)

- **Motor, broker y compilador WASM** (`compiler.ts`, `strategy.ts`, `core.ts`, `worker.ts`, `client.ts`, `metrics.ts`): caché LRU (64) con normalización CRLF y `WebAssembly.compile()` asíncrono; caché de módulos compilados en el worker para barridos; soporte de `AbortSignal`/`cancelLabRun`; eliminación de *look-ahead* en `safetyStop` por ATR (`atr[i - 1]`); `closePositionAtMarket("fin")` ahora actualiza `equity[last]` y `drawdownPct[last]`; liquidación con margen respeta stops más cercanos y no deja saldo negativo al 100 %; `basis` JPY con precio de entrada; objetivo límite sin deslizamiento de mercado; inversión segura con mismo `orderId` o `units <= 0`; `stop` vs `trail`, `stop-limit`, `close(id)`, `closeAll() + entry`, `position(7)` en `O(1)` y Sharpe con mediana de paso (`medianStepSeconds`).
- **Builder, plantillas, barrido y seguridad OOS** (`builder.ts`, `templates.ts`, `sweep.ts`, `serviceCore.ts`, `service.ts`, `history.ts`, `tools.ts`, `replay.ts`): `initialCapital` preservado en estrategias locales; filtro de tendencia actualizado antes del calentamiento y visible (`output("tendencia")`); Tokyo Fix cierra también si falta la vela `01:55 UTC`; `rapida < lenta` en `cruce-emas-2atr`; comas decimales en español en barridos; verificación estricta de `sha256` y longitud en OOS/replay con bloqueo concurrente; compatibilidad `spot`/`forex` también en estrategias locales; y progreso continuo IS+OOS.
- **Backend Rust** (`src-tauri/src/lab.rs`): `import_dir_with_experiments` prioriza `experiments/` y `lab/experiments/`; `is_expected_forex_gap` acota días en fines de semana, rollover y festivos; `write_atomic` con temporales únicos y `REGISTRY_LOCK`; detección de `retCode != 0` en Bybit, fallback `data-api.binance.vision`, propagación de errores en páginas 2..N y rechazo claro de `1mo`; comandos pesados `async` con `spawn_blocking`, parseo NDJSON directo a columnas, cliente HTTP compartido y límites de tamaño.
- **UI y experiencia visual del Laboratorio** (`src/components/lab/*`): `EquityMiniChart` iterativo con *downsampling* (evita *stack overflow* en 374k velas); saltos `> 60` velas con `setData()`, auto-seguimiento (**Seguir vela**), líneas horizontales de **Entrada** y **Stop** en vivo y marcadores de salida corta corregidos; botón **Cancelar** en overlays, bloqueo `inert` del fondo, persistencia de configuración, eventos clickeables y cabecera de reglas colapsable en `DecisionConsole`, botón **Operación anterior** (`Mayús + ←/→`), **modo comparativa lado a lado (2–3 experimentos)** en el Historial, corrección del falso aviso en Forex `0.3.0`, y creador de estrategias con cabecera/pie fijos sin destellos de `NaN`.

### Verificado (2026-12-26)

- `npm run lab:test`: **119/119**; `npm run indicators:test`: **11/11**; `tests/live/opentick-ideas.test.ts`: **6/6**; `cargo test`: **90/90** (0 warnings); `npx tsc -b`: 0 errores; `oxlint`: 0 errores; `npm run build`: correcto.

## [0.4.2] — 2026-12-24

### Añadido — Creador de estrategias local en el Laboratorio (2026-12-24)

- **Configuración sin código** (`src/lib/lab/builder.ts`, `src/components/lab/LabStrategyBuilder.tsx`, `LabSetupDialog.tsx`): nueva sección **Mis estrategias locales** en el paso 1 con **Crear estrategia**, editar, duplicar y eliminar. Define nombre y descripción; entrada por RSI (periodo, nivel y tres disparos: al tocar `RSI ≤ nivel`, cruce al alza o cruce a la baja; nivel de sobrecompra para cortos) o por cruce de EMA/SMA; filtro de tendencia EMA/SMA; lado solo compras o compras y ventas; salida por objetivo en % de precio o **% sobre el margen**, stop de seguridad obligatorio en % de precio, salida por señal (RSI o cruce contrario) y máximo de velas; tamaño por riesgo (%) o por **margen % del capital × apalancamiento**; capital, caída máxima, comisión, spread y deslizamiento. Resumen en vivo con garantía, posición, riesgo al stop, objetivo en dólares y R:R, y validación en español.
- **Generación y ejecución** (`builder.ts`, `localStrategies.ts`, `harness.ts`, `serviceCore.ts`, `LabView.tsx`, `tools.ts`, `docs/MCP.md`): el creador genera el código wrun-ts a partir de la configuración y lo ejecuta con el mismo motor, costes, split 70/30, OOS congelado e historial que las plantillas. `strategyFromCustom` acepta una ejecución completa y `wata_lab_run` la admite con `source`. Las estrategias locales se guardan en el almacén local de la UI del Laboratorio (`wata.lab.ui.v1`) y no salen del equipo.
- **Consola y telemetría** (`replay.ts`, `LabTelemetry.tsx`, `DecisionConsole.tsx`): las entradas con margen se narran como «Compra simulada: margen 5,00 $ × 10 = 50,00 $ de posición (…) a …; riesgo 1,50 $ (1,5 % del capital)»; la telemetría muestra «Tamaño por margen 5 % × 10» con garantía, posición y stop, y el resumen previo «Tamaño por margen · garantía · posición». Pasos 2 y 4 adaptados a estrategias locales.

### Añadido — Motor 0.4.0: margen × apalancamiento en cripto (2026-12-24)

- **Tamaño por margen** (`src/lib/lab/engine/`, `src/lib/wrun/strategy.ts`, `src/lib/lab/harness.ts`, `docs/MCP.md`): nuevo `sizing: { type: "margin", capitalPct, leverage }` para cripto (margen 1–100 % del capital actual, apalancamiento entero 1–100), incompatible con forex. Margen comprometido = `capitalPct` % de la equity; posición nocional = margen × apalancamiento; la caja solo paga comisiones y la equity es caja + P&L abierto; comisión, spread y deslizamiento sobre el nocional. El tamaño por riesgo (≤ 2 %) sigue siendo el de las plantillas y el forex.
- **Liquidación** (`strategy.ts`, `core.ts`, `types.ts`): nuevo motivo `liquidation` si el precio de apertura de una vela ya está más allá de entrada × (1 ∓ 1/apalancamiento) (gap) o si no hay un stop de seguridad más cercano y la vela toca ese precio. Con el stop entre la entrada y la liquidación, un movimiento continuo dentro de la vela toca antes el stop y no liquida. Tests de motor para 5 % × 10 con 100 $ (50 $ de posición, riesgo 1,50 $ al 3 %, P&L sobre el margen), prioridad del stop, liquidación y validaciones.

### Corregido — Diálogos por encima de las vistas a pantalla completa (2026-12-24)

- `src/components/ui/dialog.tsx`, `select.tsx` y `Toasts.tsx`: overlay 85 / contenido 86 / desplegables 88 / avisos 95 (antes 50/70/90). El creador abierto desde el Laboratorio (z-60) quedaba tapado; ahora los diálogos Radix y sus selectores se ven sobre Laboratorio, Crypto Burbujas (z-60) y multi-gráfico (z-80).

### Verificado (2026-12-24)

- Typecheck sin errores; `npx oxlint src` 0 errores (69 avisos preexistentes); `npm run lab:test` **105/105** (incluye `tests/lab/builder.test.ts` y los tests v4 de margen, liquidación y validaciones); `npm run indicators:test` 0 fallos; `cargo test` 84/84; `npm run build` correcto.
- **Renderizado en app de escritorio aislada** con BTC/USDT 1D (Binance, 3.416 velas): creador con la configuración de la estrategia de abajo, resumen en vivo (garantía 5,00 $ · posición 50,00 $ · riesgo 1,50 $ · objetivo +2,50 $ · R:R 1,67), tres tarjetas locales, simulación en muestra (44 operaciones, 27,3 % de acierto, PF 0,92, −3,95 %, idéntico al backtest directo), Consola con «Compra simulada: margen 5,00 $ × 10 = 50,00 $ de posición (0,015679 unidades) a 3.188,97. Stop de seguridad en 3.093,30; riesgo 1,50 $ (1,5 % del capital)» y stop en la misma vela (−1,56 $, −1,04 R); OOS revelado en el Historial (26 operaciones, 23,1 %, PF 0,50). Consola sin errores.

### Probado — Reversión RSI 10x de Teachme en BTC/USDT 1D (2026-12-24)

- Estrategia: RSI(14) 30/70, compra del 5 % de 100 $ como margen a 10x (50 $ de posición, 5 $ de garantía), stop 3 % de precio (riesgo 1,50 $), objetivo 50 % sobre el margen (+5 % de precio, +2,50 $). Sobre 3.416 velas reales (IS 2.391 / OOS 1.025), las tres variantes de entrada pierden: **al tocar RSI ≤ 30** −3,95 % IS (44 ops, PF 0,92) y −14,59 % OOS (26 ops, PF 0,50), −2,10 %/año en total; **cruce al alza de 30** −13,37 % IS (23 ops, PF 0,49) y +4,85 % OOS (11 ops, PF 1,50), −1,02 %/año; **cruce a la baja de 30** −0,98 % IS (25 ops, PF 0,96) y −3,75 % OOS (10 ops, PF 0,66), −0,51 %/año. El acierto (22–28 %) queda por debajo del 37,5 % que exige una relación 5:3 sin costes; queda documentado en `lab/notes/02-datos-y-metodologia.md`.

## [0.4.1] — 2026-12-24

### Añadido — Tema Abisal: azul petróleo con paneles de vidrio (2026-12-24)

- **Quinto tema «Abisal»** (`src/index.css`, `src/lib/appearance.ts`, `src/lib/types.ts`, `src/lib/trading.ts`): azul petróleo con luz suave en el fondo, paneles de vidrio translúcidos con desenfoque, verde menta para subidas y rosa empolvado para bajadas. Mismo diseño y colocación de todos los elementos; solo cambia el estilo visual. Se elige en **Tema y apariencia** y se guarda con el resto de la apariencia.
- **En toda la app:** portada, gráfico y velas, lista de seguimiento, cartera, menús y diálogos flotantes (casi opacos para leerse sobre cualquier contenido), barra de título, botones de compra y venta (menta y rosa), selección, brillos y foco, y el lienzo del Laboratorio. Cyberpunk, Medianoche, Claro y Dorado no cambian.

### Añadido — Laboratorio: cuenta realista de 100 $ y corrección USDJPY (motor 0.3.0) (2026-12-24)

- **Cuenta realista de 100 $** (`src/lib/lab/engine/`, `src/lib/lab/harness.ts`, `LabSetupDialog.tsx`, `src/lib/lab/tools.ts`, `docs/MCP.md`): capital inicial de 100 $ por defecto y editable (10–1 000 000 $) en todas las plantillas. Las plantillas forex añaden apalancamiento 1:100 editable (entero 1–500), contrato de 100 000 USD, lote mínimo y paso 0,01, lote máximo 1,0, margen máximo del 30 % del margen libre y riesgo 1,5 % por defecto (máx. 2 %). El lote se calcula por el riesgo hasta el stop y se redondea a la baja al paso; si no llega al lote mínimo o el margen supera el tope, la entrada se salta. El spot cripto sigue sin apalancamiento.
- **Corrección del P&L de USDJPY** (`src/lib/wrun/strategy.ts`, `src/lib/lab/replay.ts`, `LabTelemetry.tsx`, `DecisionConsole.tsx`): el par cotiza en yenes; el motor 0.2.0 contaba los yenes como dólares (PF, R y expectativa eran válidos; retorno neto e importes en USD no). El motor 0.3.0 convierte a dólares el P&L realizado y abierto, el riesgo, la comisión y los costes. Entradas y telemetría muestran lotes y nocional («0,01 lotes · nocional 1.000 USD»).
- **Reglas `lab-rules-v3` y plantillas Tokyo Fix** (`lab/rulesets/lab-rules-v3.json`, `lab/strategies/tokyo-fix-{gotobi,control}/strategy.json`, `src/lib/lab/templates.ts`, `scripts/lab-run.mjs`, notas del Laboratorio): perfil forex realista, plantillas y fichas cripto con 100 $, y runner con `initialCapital` y `leverage`.
- **Historial** (`LabHistory.tsx`): los experimentos USDJPY anteriores al motor 0.3.0 llevan la etiqueta «Motor 0.2.0 · USD no válido» y la ficha explica que PF y R son válidos, pero el retorno neto y los importes en dólares no; recomienda repetir el experimento con el motor 0.3.0.

### Verificado (2026-12-24)

- Typecheck sin errores; `npx oxlint src` con 0 errores (69 avisos preexistentes); `npm run indicators:test` 11/11; `npm run lab:test` 92/92; `cargo test` 84/84; `npm run build` correcto.
- **Gotobi (H-004) con motor 0.3.0 y 100 $:** IS 191 operaciones, PF 1,66, retorno neto +50,38 % (+50,38 $), caída máxima 9,90 %, expectativa +0,21 R; OOS 81 operaciones, PF 1,56, retorno neto +14,35 %, caída máxima 6,14 %, expectativa +0,18 R (comprar y mantener en OOS +10,49 %), solo aviso `short_sample`, sin operaciones reducidas (lotes de 0,01 y 0,02; riesgo 0,93–2,11 $ por operación). **Control (H-005):** IS 253 operaciones, PF 0,95, −6,48 % (detenido por caída máxima); OOS 49 operaciones, PF 0,38, −19,93 %, caída máxima 20,12 % (`short_sample` y `halted`). El OOS ya se había observado con 0.2.0; queda declarado en las notas.
- **Tema Abisal visto renderizado** en la app de escritorio (instancia aislada con `WATTATRADING_DATA_DIR`): menú **Tema y apariencia** con 5 temas y Abisal seleccionado, portada, gráfico, Laboratorio y menú flotante con vidrio azul legible; tokens menta/rosa y `blur(16px)` aplicados; consola sin errores. La app y los datos oficiales no se tocaron.

## [0.4.0] — 2026-12-24

### Añadido — Laboratorio v2: cortos, costes obligatorios y datos forex (2026-12-24)

- **Reglas v2 y motor `0.2.0`** (`lab/rulesets/lab-rules-v2.json`, `src/lib/lab/engine/`): lado permitido (`long`, `short` o `both`), stop de protección por precio absoluto además de ATR o porcentaje, y costes por pip (`pipSize`, `halfSpreadPips`, `slippagePips`). El motor exige al menos un coste mayor que cero y admite hasta 500 000 velas por dataset. Las plantillas cripto existentes y sus experimentos no cambian.
- **Ejecución editable** (`LabSetupDialog.tsx`, `src/lib/lab/harness.ts`): nueva sección «Ejecución» con lado, riesgo (0,1–2 %), stop, spread por lado, deslizamiento y comisión; se valida en línea, se guarda en el registro del experimento y se muestra en la ficha y el resumen.
- **Cortos en toda la interfaz:** entradas, salidas, stop, P&L abierto y marcadores «Venta» en el reproductor; resumen de lado, stop y costes en `replay.ts`; telemetría e historial con aviso `sizedDown` («Tamaño reducido»). Sin apalancamiento en v2: la cantidad se limita a capital/precio y el riesgo efectivo puede quedar por debajo del objetivo.
- **MCP y runner** (`src/lib/lab/tools.ts`, `scripts/lab-run.mjs`, `docs/MCP.md`): perfiles de ejecución y plantillas v2 en `wata_lab_run` y `wata_lab_templates`.

### Añadido — Datos forex de Candl Replay en el Laboratorio (2026-12-24)

- **Fuente forex Candl Replay** (`src-tauri/src/lab.rs`, `src/lib/lab/history.ts`, `serviceCore.ts`): descarga local de USDJPY 5M en tramos anuales desde la exportación pública de Candl Replay, con validación de huecos de sesión forex, `kind: "forex"`, registro y sincronización. Uso personal, sin redistribución y sin datos de spread. Las plantillas cripto no pueden ejecutarse sobre un dataset forex y Tokyo Fix solo acepta USDJPY 5M.

### Añadido — Plantillas Tokyo Fix USDJPY Gotobi y Control (2026-12-24)

- **«Tokyo Fix USDJPY (Gotobi)» (H-004) y control negativo «Tokyo Fix USDJPY (Control)» (H-005)** (`lab/strategies/tokyo-fix-gotobi/`, `lab/strategies/tokyo-fix-control/`, `src/lib/lab/templates.ts`): implementación propia en `wrun-ts` inspirada en la estrategia pública Tokyo Fix de EA ForexLab. Solo cortos en USDJPY: señal al cierre de la vela 00:50 UTC, entrada al abrir 00:55, stop fijo de 15 pips (0,15), sin objetivo y salida al abrir 02:00 (65 minutos). Gotobi opera solo los días 5, 10, 15, 20, 25, 30 y último del mes; los fines de semana se saltan sin desplazar. Perfil de ejecución: riesgo 0,5 %, spread 1 pip por lado (2,00 ida y vuelta), comisión 0, deslizamiento 0, capital inicial 10 000 y caída máxima 20 %.
- **Hipótesis registradas antes de ejecutar** (`lab/notes/01-hipotesis-y-estrategias.md`, `02-datos-y-metodologia.md`, `lab/README.md`): condiciones falsables de H-004 y H-005, fuente y límites de los datos, sin optimización de parámetros.

### Verificado (2026-12-24)

- Typecheck sin errores; `npx oxlint src` con 0 errores (69 avisos preexistentes); `npm run indicators:test` 11/11; `npm run lab:test` 86/86; `cargo test` 84/84; `npm run build` correcto.
- Sincronización real en instancia aislada: USDJPY 5M de Candl Replay, 361 980 velas del 2022-01-02 22:15 UTC al 2026-11-12 23:55 UTC, 1 920 huecos de sesión admitidos, partición de 253 385 velas IS y 108 595 OOS.
- **Gotobi (H-004):** IS 191 operaciones, PF 1,59, retorno neto +4,14 %, caída máxima 1,25 %, expectativa +0,20 R; OOS 81 operaciones, PF 1,55, retorno neto +1,43 %, caída máxima 0,63 %, expectativa +0,18 R (comprar y mantener en OOS: +10,49 %). Cumple la condición pre-registrada en OOS, pero con muestra corta (81 < 100 en intradía) y todas las operaciones reducidas por capital (`sizedDown`): no evaluable a tamaño real.
- **Control (H-005):** IS 691 operaciones, PF 0,94, retorno neto −2,14 %; OOS 296 operaciones, PF 0,65, retorno neto −4,50 %, caída máxima 5,15 %. Confirma que el efecto no es solo el horario.
- Visto renderizado en la app de escritorio (instancia aislada con `WATTATRADING_DATA_DIR`): 5 plantillas, perfil de ejecución Tokyo Fix, descarga real de Candl Replay, resultado Gotobi con marcador «Venta», validaciones de coste cero y riesgo, bloqueo cripto/forex, historial con ranking, ficha IS/OOS y avisos; sin errores de consola. La app y los datos oficiales no se tocaron.

## [0.3.9] — 2026-12-23

### Añadido — Laboratorio: historial, ranking, barrido y OOS de una sola vez (2026-12-23)

- **Historial y ranking de experimentos** (`src/lib/lab/experiments.ts`, `src/lib/lab/history.ts`, `src/components/lab/LabHistory.tsx`, comandos Rust `lab_experiments_list`, `lab_experiment_get`, `lab_experiment_save` y `lab_experiment_delete`): cada simulación se guarda con su `inputHash` (sha256) en `lab/experiments/`, ordenable por métrica IS (retorno neto, caída máxima, profit factor, Sharpe, acierto, expectativa R u operaciones) y filtrable por dataset y plantilla. El fuera de muestra (OOS) se revela una sola vez por experimento y queda fijado en su registro; la ficha muestra la comparativa IS vs OOS, los avisos y el acceso al reproductor.
- **Barrido de parámetros controlado** (`src/lib/lab/sweep.ts`, `LabSetupDialog.tsx`): hasta 8 valores por parámetro y 25 combinaciones; cada combinación se ejecuta como experimento independiente y se agrupa en los resultados del barrido.
- **MCP del Laboratorio** (`src/lib/lab/tools.ts`, `src/lib/bridge.ts`, `src-tauri/src/mcp.rs`, `docs/MCP.md`): nuevas herramientas `wata_lab_templates`, `wata_lab_run`, `wata_lab_results` y `wata_lab_reveal_oos`; `wata_open_panel` acepta `panel: "lab"`. Un agente puede consultar plantillas y datasets, ejecutar una plantilla o una estrategia `source`, ordenar el historial y revelar el OOS con las mismas reglas que la interfaz.

### Añadido — Runner headless del Laboratorio para VPS e importación de resultados (2026-12-23)

- **Núcleo portátil** (`src/lib/lab/serviceCore.ts`, `src/lib/lab/service.ts`, `src/lib/lab/tools.ts`): la lógica del Laboratorio (ejecución IS, barrido, OOS único y validaciones) y los handlers MCP se comparten entre la app y un entorno sin ventana, así que ambos producen los mismos hashes y métricas.
- **Runner MCP sin la app** (`scripts/lab-mcp.mjs`, `npm run lab:mcp`): servidor MCP por stdio que usa el motor `wrun-ts` directamente en Node; lee el dataset demo y los históricos reales de `--datasets-dir` (con verificación sha256) y guarda los experimentos en `<data-dir>/lab/experiments/<id>.json` con el mismo formato que la app. No necesita la ventana abierta ni toca cuentas o claves.
- **Importar carpeta** (`lab_experiments_import_from_dir` en `src-tauri/src/lab.rs` y botón **Importar** en Historial): fusiona los experimentos traídos del VPS —añade los nuevos, actualiza los que traen un OOS recién revelado y nunca pisa un OOS ya revelado en el equipo— e informa cuántos nuevos, actualizados, sin cambios e inválidos hubo. Acepta la carpeta del VPS, `<carpeta>/experiments` o `<carpeta>/lab/experiments`.

### Corregido — Crypto Burbujas al redimensionar (2026-12-23)

- **Burbujas adaptadas a la ventana** (`CryptoBubblesView.tsx`): al cambiar el tamaño del lienzo las burbujas se recolocan dentro de los nuevos límites y el bucle de física lee el tamaño actual sin reiniciarse; la deriva suave es algo más viva.

### Verificado (2026-12-23)

- Typecheck sin errores; `npx oxlint src` con 0 errores (69 avisos preexistentes); `npm run indicators:test` 11/11; `npm run lab:test` 76/76 (incluye historial, barrido, aislamiento y runner headless); `cargo test` 81/81; `npm run build` correcto.
- Runner headless comprobado por stdio en vivo: plantillas con dataset real, ejecución de `cruce-emas-2atr` con guardado en disco, `wata_lab_reveal_oos` una sola vez y rechazo del segundo intento con mensaje en español; `wata_lab_results` devuelve el OOS revelado.
- Visto renderizado en la app de escritorio (instancia aislada con copia del almacén): Laboratorio → Historial con 9 experimentos sobre Binance BTCUSDT 1h, ganadora marcada como «Revelado −12,84 %», ficha comparativa IS vs OOS y avisos; formulario **Importar** visible en escritorio (en navegador avisa de que solo está disponible en la app de escritorio).

## [0.3.8] — 2026-12-23

### Añadido — Crypto Burbujas: burbujas interactivas, lista y mapa de calor (2026-12-23)

- **Nueva sección «Crypto Burbujas»** (botón ámbar en la barra de título, menú «Más herramientas» y menú móvil; `src/components/crypto/CryptoBubblesView.tsx` y `src/lib/cryptoHeatmap.ts`): vista a pantalla completa con datos reales de `api.cryptoheatmap.app/api/v1/snapshot` (1000 monedas con precio, capitalización, volumen y variación en 15m, 1h, 4h, 24h, 7d, 30d y 1a; logos de CoinMarketCap). La CSP de `src-tauri/tauri.conf.json` permite la API y las imágenes.
- **Burbujas vivas:** la nube se reparte por todo el lienzo, flota y rebota con física propia; al pasar el ratón las burbujas cercanas se apartan y se pueden arrastrar con inercia y colisiones. El tamaño representa la capitalización y el color la variación del periodo elegido. Un clic abre la ficha de la moneda con los siete periodos, capitalización, volumen, categorías, ecosistemas, exchanges y «Abrir en Gráficos».
- **Modos y filtros:** Top o Favoritos (estrellas guardadas en el navegador), vista de burbujas, lista o mapa de calor rectangular; cambio de precio, movimientos (todas, al alza, a la baja), búsqueda, exchange, categoría (memes, DeFi, IA, acciones…), ecosistema, paginación de 100 en 100 e interruptor de stablecoins. En móvil los filtros se abren en un cajón lateral.

### Añadido — Panel derecho con notificaciones, alertas, calendario y métricas (2026-12-23)

- **Muelle derecho del gráfico** (`src/components/ChartViewer.tsx`): cuatro accesos — Notificaciones, Alertas, Calendario y Métricas — que abren su panel y se pliegan a la barra de iconos.
- **Alertas completas** (`src/components/AlertEditorDialog.tsx`, `src/components/AlertsPanel.tsx`, `src/lib/alerts.ts`): crear, editar, activar y borrar reglas, con dirección «Toca el nivel» para las que cruzan un precio.
- **Calendario** (`src/components/CalendarPanel.tsx`): resultados de acciones y ETF (sin índices, cripto ni materias primas).

### Añadido — Gráficos: pestañas, plantillas y captura para compartir (2026-12-23)

- **Pestañas de gráfico** (`src/App.tsx`): varias pestañas con activo y temporalidad propios, botón «+» para añadir y persistencia en `localStorage` (`wata:chart-tabs:v1`).
- **Plantillas y captura** (`src/components/ChartViewer.tsx`): guardar y aplicar plantillas de gráfico (tipo de gráfico, indicadores y dibujos) y un diálogo de captura para copiar, descargar en PNG o compartir la imagen.

### Añadido — Temporalidad de 4 horas y selector único de velas (2026-12-23)

- **4h en todos los proveedores** (`src-tauri/src/exchanges.rs`, `src-tauri/src/market.rs`): Binance, Bybit y Coinbase usan su intervalo de 4 horas y Yahoo agrupa velas de 60 minutos en bloques de 4 horas (con `adj_close` alineado). Aparece en el selector de temporalidades.
- **Un solo selector** (`src/App.tsx`, `src/components/ChartViewer.tsx`): la barra del gráfico muestra solo las velas; el rango se deriva del intervalo elegido, sin el selector duplicado de rango. Se corrige además el historial de velas de 5 minutos.

### Cambiado — Panel de seguimiento con categorías y panel lateral en Gráficos (2026-12-23)

- **Categorías de la lista** (`src/components/WatchSidebar.tsx`, `src/lib/types.ts`): 42 activos por defecto con migración automática de las listas antiguas y filtros por categoría y exchange.
- **Watchlist en el visor** (`src/App.tsx`): el panel izquierdo de la lista de seguimiento aparece en Gráficos, plegable y redimensionable, como el panel derecho. Se quita el bloque de activo de escritorio (`InstrumentHeader`) para dejar más sitio al gráfico.

### Cambiado — Controles de ventana en Laboratorio y Crypto Burbujas (2026-12-23)

- **Minimizar, maximizar/restaurar y cerrar** (`WindowControls` en `src/components/TitleBar.tsx`, usado en `LabView.tsx` y `CryptoBubblesView.tsx`): las vistas a pantalla completa llevan los controles de ventana en la cabecera, que además sirve para arrastrar la ventana; en móvil/navegador se mantiene la X para cerrar la vista.

### Verificado (2026-12-23)

- Typecheck sin errores; `npx oxlint src` con 0 errores (70 avisos preexistentes); `npm run indicators:test` 11/11; `npm run lab:test` 66/66; `cargo test` 74/74; `npm run build` correcto.
- Visto renderizado en Chrome headless a 1440×900, 1280×800 y 390×844: Crypto Burbujas con 100 burbujas (cobertura del 99 % en ancho y 98–99 % en alto, 60 fps de media), hover, arrastre sin abrir la ficha, clic posterior con ficha de BNB, lista, mapa de calor, detalle, favoritos y cajón de filtros móvil; sin errores de consola. En la ventana nativa de desarrollo se comprobó la carga de datos y logos con la CSP nueva y los controles de ventana en Crypto Burbujas.

## [0.3.7] — 2026-12-23

### Cambiado — Interfaz Android estilo TradingView (2026-12-23)

- **Navegación inferior en móvil** (`src/App.tsx`, `src/lib/useIsNarrow.ts`, `src/components/MobileMenu.tsx` y `src/components/RightPanel.tsx`): en pantallas de menos de 1024 px desaparece la barra de título superior y la app se organiza con cuatro pestañas abajo — **Mercado**, **Gráfico**, **Noticias** y **Menú** —, abriendo por **Noticias**. Tocar un activo de la lista abre directamente la pestaña Gráfico.
- **Menú con todo lo que estaba arriba:** tarjeta de cuenta, buscador de activos y comandos, y accesos agrupados a **Panel** (Órdenes, Alertas y Cartera contable, con las mismas vistas del panel lateral en subpantallas), **Herramientas** (Laboratorio, Centro de análisis, Multi-gráfico, Respaldo y datos y Atajos de teclado) y **Apariencia** (tema y apariencia).
- **Gráfico limpio con barra anclada abajo** (`src/components/ChartViewer.tsx`): la barra de herramientas del gráfico queda fija sobre la navegación, con el activo/velas/rango en una hoja desplegable, Indicadores, Tipo de gráfico, herramientas de dibujo y un botón **Más** con las acciones del gráfico en otra hoja. Las herramientas de dibujo y el menú de visualización se comparten con el raíl vertical de escritorio sin duplicar código.
- **Más espacio para las velas:** en móvil se oculta el bloque superior de activo, fecha y OHLC/Vol (el activo y las velas se ven en la barra inferior y en la lista/panel de Mercado) y la barra del gráfico y la navegación bajan de 48/52 px a 40/44 px. El escritorio mantiene la barra de título, las tres columnas, el panel lateral y el raíl vertical sin cambios.

### Corregido — Leyenda del mapa de calor ocultable por completo (2026-12-23)

- **«Leyenda» en el módulo Etiquetas y leyenda** (`src/lib/heatmapPrimitive.ts:242`): al desactivarla se oculta ahora todo el cuadro de «Liquidez estimada» (cabecera, gradiente, totales y clústeres) en lugar de dejar los clústeres flotando; al activarla vuelve completo. Comprobado en móvil 390×844 con el indicador configurado.

**Verificado (2026-12-23):** typecheck sin errores; `npx oxlint src` con 0 errores (64 avisos preexistentes); `npm run indicators:test` 11/11; `npm run lab:test` 66/66; `npm run build` correcto. Visto renderizado a 390×844 (táctil, 2×) y 1440×900: Noticias de inicio, cambio entre las cuatro pestañas, hojas de activo/velas/rango y Más, Menú y subpantallas de Órdenes y Contable, gráfico con y sin el bloque superior, leyenda del heatmap con el interruptor apagado/encendido y escritorio intacto.

## [0.3.6] — 2026-12-23

### Añadido — Mapa de calor de liquidaciones (2026-12-23)

- **Indicador «Mapa de calor de liquidaciones (test)»** (`liq_heatmap`, categoría Estrategias; motor en `src/lib/liquidationHeatmap.ts`, capa `HeatmapPrimitive` en `src/lib/heatmapPrimitive.ts` y `LineSpec.heatmap` en `src/lib/indicators.ts`): estima las posiciones abiertas vela a vela con el Open Interest (o el volumen como proxy), las reparte entre largos y cortos, precios de entrada y apalancamientos (3x–25x, 5x–100x o 20x–125x) y dibuja sus precios de liquidación como bandas finas de precio × tiempo detrás y alrededor de las velas. El eje de precio se ajusta a la ventana del mapa (**Ventana %**, 2–30 %) para que se vea siempre por encima y por debajo del precio; los niveles desaparecen cuando una mecha los atraviesa y decaen con el tiempo (**Vida media**).
- **Ajustes del mapa:** Datos (Auto OI, Solo OI o Volumen), Palanca, Reparto (Vela, Cierre o Mitad), OI baja (Dejar o Cerrar), Mant. %, Velas mapa, Ventana %, Paleta (Viridis, Magma, Inferno, Plasma o Cividis), Contraste, Opacidad, **Umbral** y Suavizar filas, con módulos para el perfil en vivo a la derecha de la última vela, las etiquetas de mayores clústeres y los barridos (burbujas en las velas que barren niveles).
- **Deslizador Umbral (0–95 %)** (`IndicatorParamSlider` en `src/components/IndicatorParamInput.tsx`, parámetros `slider: true` en `IndicatorMeta`): se ve en la ventana de configuración con la paleta del mapa como pista y recorta las bandas débiles (moradas) para dejar solo las de más liquidez (amarillas). La leyenda añade «· umbral X %» y el mínimo de la escala sube; el corte se aplica a celdas, perfil, etiquetas y totales. Prueba nueva en `tests/indicators/liquidationHeatmap.test.ts` (`npm run indicators:test`).
- **Leyenda más grande y legible** (`src/lib/heatmapPrimitive.ts`): caja de hasta 292 px con título «Liquidez estimada», modo, barra de gradiente redondeada con mínimo y máximo, totales de cortos arriba y largos abajo y los mayores clústeres por encima y por debajo del precio, con texto de 11–12 px.

### Añadido — Laboratorio de simulación y backtesting (2026-12-23)

- **Vista «Laboratorio»** a pantalla completa (`src/components/lab/LabView.tsx`, botón de matraz en la barra de título, menú «Más» y paleta de comandos): gráfico sandbox, reproductor vela a vela, consola de decisiones, telemetría, diálogo de configuración del experimento y etiqueta de simulación sin dinero real. Nada del laboratorio toca el trading real ni se mezcla con los ajustes, `userdata.json` o la nube.
- **Motor de backtesting y replay en TypeScript** (`src/lib/lab/engine/`, ejecutado en un Web Worker; replay, plantillas e historial en `src/lib/lab/`): velas OHLCV, costes, reglas de riesgo y métricas propias, con pruebas de invariante de aislamiento (`npm run lab:test`).
- **Historial de velas en Rust** (`src-tauri/src/lab.rs`: `lab_history_sync`, `lab_history_list` y `lab_history_read`): descarga de Binance y Bybit spot de hasta 9000 velas cerradas, guardadas en NDJSON por serie en `%APPDATA%\com.wattatrading.desktop\lab\history\`, con control de huecos, calidad y sha256. La variable `WATTATRADING_DATA_DIR` permite aislar la carpeta de datos en pruebas.
- **Repositorio del laboratorio** (`lab/`): notas, reglas (`rulesets/lab-rules-v1.json`), plantillas, estrategias de ejemplo (cruce de EMAs, Donchian y reversión RSI) y registro de datasets; runner headless `npm run lab:run` (`scripts/lab-run.mjs`) y arquitectura en `LAB_ARCHITECTURE_BLUEPRINT.md`.

### Añadido — Open Interest real de Binance para el mapa (2026-12-23)

- **Open Interest nocional de Binance Futuros** (`src-tauri/src/market.rs`, `exchanges.rs` y `models.rs`): para pares USDT en 5m, 15m, 30m, 1h y 1d la app consulta `futures/data/openInterestHist` (hasta dos páginas de 500 puntos en dólares, caché de 5 minutos) y lo devuelve en `ChartResponse.openInterest`; `prepareBars` (`src/lib/chartTime.ts`) alinea cada punto con su vela (`ChartBar.openInterest`). Si el activo o el intervalo no aplican (acciones, Yahoo, Coinbase o intervalos como 4h o semanal) o la API falla, el mapa usa el volumen como proxy; en modo demo el OI es sintético y mixto.

### Corregido — Simulador wrun, LPWN y rango del gráfico (2026-12-23)

- **Simulador wrun** (`src/lib/wrun/strategy.ts`): las salidas revisan también la vela en que se abrió la posición (una entrada a mercado ya puede tocar stop u objetivo ese día), las salidas parciales respetan unidades o porcentaje, el cambio de dirección conserva solo las salidas encoladas para la nueva entrada, la comisión y el cierre usan la posición correcta al invertir, el drawdown porcentual máximo se actualiza en cada vela (no solo cuando el monetario marca récord) y se registran los costes de spread y deslizamiento. Ampliaciones retrocompatibles para el Laboratorio: `BrokerProtection` (riesgo %, stop de seguridad anclado a la entrada con motivo `safety_stop`, solo largos), accesores de solo lectura y `WrunTrade.pnlR`.
- **LPWN:** Squeeze Momentum y Cruces EMA tienen interruptor Visible/Oculto en su módulo (`showSqueeze`, `showCross`); en el overlay sobre velas el cruce 1–3 (verde) se calculaba contra la media 2–3 y ahora cruza de verdad las medias 1 y 3.
- **Rango del gráfico:** al cambiar solo el rango (por ejemplo de 1 día a 5 días) el gráfico se redibujaba con el rango anterior mientras llegaban las velas y el mapa de calor desaparecía o el gráfico se veía cortado; ahora `App.tsx` guarda el rango con el que se cargó el gráfico (`chartRange`) y `ChartViewer.tsx` lo usa como `dataRange` para la vista.

### Cambiado — Barra del gráfico: Velas y Rango con nombres claros (2026-12-23)

- **Grupos rotulados en la barra** (`ChartViewer.tsx` e `InstrumentHeader.tsx`): **VELAS** para las temporalidades (5m, 15m, 1h, D, S…) y **RANGO** para los periodos (1 día, 5 días, 1 mes, 3 meses, 6 meses, YTD, 1 año, 5 años y Máx), con los rangos escritos en palabras en lugar de `1D/5D/1M` y ayuda emergente en cada botón (`RANGE_LABELS` y `RANGE_HINTS` en `src/lib/market.ts`); en móvil el desplegable muestra el nombre del rango. Así «D/S/M» de las velas no se confunde con «día/mes».

### Verificado (2026-12-23)

- Typecheck sin errores; `npx oxlint src` con 0 errores (64 avisos preexistentes); `npm run indicators:test` 11/11; `npm run lab:test` 66/66; `cargo test` 74/74; `npm run build` correcto. Comprobado en la app real aislada por CDP: leyenda del mapa legible a 1440×900, Umbral al 70 % en 1h/5 días (se ocultan las bandas moradas, cambian totales y mínimo de la escala, consola limpia) y vuelta a 0 %. Publicada como release `v0.3.6` (instalador NSIS de Windows, APK firmado de Android y manifiestos `latest.json` y `latest-android.json`).

## [0.3.5] — 2026-12-21

### Configurado — Recuperación real por Gmail (2026-12-21)

- Supabase: SMTP de Gmail (contraseña de aplicación) y plantilla «Reset Password» con `{{ .Token }}` guardados; el correo llega con el código de 6-8 dígitos. El proyecto genera OTP de 8 (Email OTP Length = 8).

### Añadido — Iniciar sesión en el móvil escaneando el QR del PC (2026-12-21)

- **«Mostrar QR para entrar en el móvil»** (`DeviceLinkShowQr.tsx`, en Cuenta y sincronización con la sesión abierta): el PC genera un QR y un código de 10 caracteres, los aprueba con su propia sesión y los muestra con cuenta atrás de 2 minutos y botón para generar otro. La sesión del PC no cambia. No hace falta tocar Supabase: usa las acciones `create`/`approve`/`poll` que ya existían.
- **«Escanear QR del PC»** (`DeviceLinkScan.tsx`, en el inicio de sesión del móvil): la cámara lee el QR del PC (o se escribe el código) y el dispositivo entra al instante con la sesión del PC. El flujo anterior («Mostrar QR desde este dispositivo» + «Vincular otro dispositivo») se mantiene.
- **Escáner compartido** (`QrScanner.tsx`): el visor de cámara con `jsQR` se extrae de `DeviceLinkApprove` y lo usan los dos flujos.

### Añadido — Recuperar la contraseña por código de un solo uso (2026-12-21)

- **«¿Olvidaste tu contraseña?»** (`PasswordRecover.tsx`): pide el correo, envía el código por Supabase Auth (`account_request_password_reset`) y con el código y la contraseña nueva deja la sesión iniciada (`account_reset_password`: `verify` recovery → `PUT /auth/v1/user`). Sin deep links ni backend nuevo.
- **Largo del código (6 a 10 dígitos):** el proyecto Supabase emite códigos de 8 (`Email OTP Length` = 8) y la primera versión solo aceptaba 6; ahora `normalize_reset_code` / `normalizeResetCode` aceptan de 6 a 10 y los textos ya no dicen «6 dígitos». Probado con el correo real de Gmail (código de 8 dígitos recibido).
- **«Cambiar contraseña»** desde la cuenta abierta (`PasswordChange.tsx`, `account_change_password`): sirve para quien entró por QR y no recuerda la clave anterior; no pide la actual porque la sesión ya está verificada.
- **Configuración:** la recuperación por correo necesita SMTP propio y la plantilla «Reset Password» con `{{ .Token }}`; con Gmail es gratis (contraseña de aplicación) y los pasos exactos están en `docs/ACCOUNTS.md` (sección 2, paso 7).
- **Rust:** `normalize_reset_code` (6 a 10 dígitos), `request_password_reset`, `reset_password`, `change_password`, comandos registrados en `lib.rs`, mapeo de `over_email_send_rate_limit`/429 a «Demasiados intentos seguidos…» y dos pruebas nuevas (60 en verde).
- **Verificado (2026-12-21):** typecheck y oxlint sin errores; 60 pruebas Rust en verde; comprobado en la app real por CDP: PC logueado → «Mostrar QR para entrar en el móvil» (QR nítido, código, cuenta atrás 2:00 y «Generar otro QR» que da un código nuevo) y canje real contra la Edge Function (`status: session` con la cuenta real); login sin sesión en vista móvil 390×844 con «Escanear QR del PC», «Mostrar QR desde este dispositivo» y «¿Olvidaste tu contraseña?»; recuperación con un correo inexistente (aviso de envío, paso 2 con código y contraseña nueva) y con código falso contra Supabase real («El código no es válido o ha caducado. Pide uno nuevo.»); canje desde el móvil escribiendo el código del PC → sesión iniciada como fesor y sincronizado. Configurado en Supabase (2026-12-21): SMTP de Gmail y plantilla «Reset Password» con `{{ .Token }}`; el código real (8 dígitos) llega a `iasor76@gmail.com` sin rebote.

### Corregido — Mensaje claro si la contraseña nueva es igual a la actual (2026-12-21)

- Al recuperar la contraseña, si la nueva coincide con la que ya tenía, Supabase responde 422 `same_password` («New password should be different from the old password») y la app mostraba el error genérico. Ahora `map_error` lo traduce a «La contraseña nueva no puede ser igual a la actual. Escribe una diferente.» (`ERR_PASSWORD_SAME`), con prueba nueva. Reproducido con una cuenta desechable contra el Supabase real: `verify` 200 → `PUT /auth/v1/user` 200 con contraseña distinta y 422 `same_password` con la misma.

## [0.3.4] — 2026-12-21

### Añadido — Indicador LPWN superpuesto sobre las velas (2026-12-21)

- **«Multiple Indicators [LPWN] (sobre velas)»** (`lpwn_overlay` en `src/lib/indicators.ts`, `lpwnOverlayLines`): se añade desde el catálogo (Estrategias) y dibuja sobre las velas lo que en TradingView enseña el estudio de arriba: 4 medias móviles con 13 tipos elegibles (SMA, EMA, WMA, LSMA, ALMA, HMA, KAMA, RMA, DEMA, TEMA, VWMA, SWMA y Wild), cruces EMA con fondo de color por vela, ShowTrend (color de MA3/MA4, relleno MA1–MA2 y triángulos), señales Buy/Sell TL (pivotes de Squeeze Momentum y ADX), señales Buy/Sell Koncorde, ballena y ballena invertida, Heikin Buy/Sell, VWAP de sesión, Parabolic SAR, Bollinger con relleno, ATR Stops en escalón, Ichimoku completo (tenkan, kijun, chikou y span A/B con kumo), divergencias del Squeeze y bandas Nadaraya-Watson con señales.
- **En el gráfico:** las líneas pueden ir en escalón, las marcas sobre las velas y el fondo por vela se dibujan desde el propio indicador (`LineSpec.step/markers/tints`, `BarTintPrimitive` en `src/lib/bandFillPrimitive.ts`) y `PriceChart.tsx` fusiona las marcas del indicador con las de la estrategia (una marca por vela). La ventana de configuración estrena desplegables estilizados para el tipo de media.
- **Fuera de esta versión:** Volume Profile, FVG multi-temporal, Pivotes A, Order Blocks, señales Sommi Flag/Diamond y alertas del Pine original.

### Cambiado — Panel LPWN fiel a TradingView y configurable por módulo (2026-12-21)

- **Panel «Multiple strategies [LPWN]»** (`lupownLines`): Squeeze Momentum como área sólida, fondo púrpura del RSI, bandas blancas, rellenos de AO/MACD/Koncorde, leyenda con 4 valores y la línea de estado (Info ADX, monitor y general), y decimales adaptativos en leyenda y eje.
- **Módulos configurables con color propio** (Squeeze, Compresión BB/KC, ADX, RSI, RSI+MFI, Cipher, Divergencias, AO, MACD, Estocástico, Koncorde, CCI, Ballena…): la tarjeta de la barra lateral y la leyenda abren la configuración con un engranaje; el ojo oculta o muestra el indicador y el chip «Ocultos» lo recupera. Los módulos se presentan en acordeón: varios abiertos a la vez con scroll.
- **Intervalos elegibles:** botón de engranaje junto a las temporalidades para elegir cuáles se muestran (solo los que el activo soporta, mínimo uno, guardado en los ajustes) y rango temporal en desplegable compacto; la barra cabe en una línea con scroll en móvil.

### Añadido — Noticias de mercado en la portada y selector de activo por panel (2026-12-21)

- **Visor de noticias en la portada** (`MarketNewsPanel.tsx`, `fetch_market_news` en `src-tauri/src/extras.rs`, caché de 5 minutos): en escritorio ocupa el centro de la pantalla inicial y en Android la pestaña del gráfico pasa a llamarse «Noticias». Lee CoinDesk, Investing.com ES y FXStreet ES; el gráfico sigue en «Visor» y en el multigráfico.
- **Selector de activo propio en cada panel del multigráfico** (`PaneSymbolPicker` en `MultiChartWorkspace.tsx`): pestañas Favoritos y Todos los activos, buscador con debounce, etiqueta del exchange para distinguir variantes y la opción «Aplicar a todos los paneles».
- **Verificado (2026-12-21):** typecheck y oxlint sin errores; 58 pruebas de Rust en verde; comprobado en la app de escritorio por CDP: overlay con medias (WMA/EMA), cruces, ShowTrend con 367 velas, VWAP, PSAR, Bollinger, ATR, Ichimoku, divergencias, Nadaraya y señales sobre las velas; noticias en portada en escritorio y móvil (390×844); multigráfico 2×2 con cuatro activos. Publicada como release `v0.3.4` (instalador 8 324 698 bytes, APK 22 347 164 bytes, `versionCode 3004`, manifiestos con `highlights: ["Indicador LPWN superpuesto sobre las velas", "Panel LPWN fiel a TradingView y configurable por módulo", "Noticias de mercado en la portada y selector de activo por panel"]` y SHA-256 del APK `52f41b6e3a3cc5b8…` igual al archivo local).

## [0.3.3] — 2026-12-21

### Cambiado — Versión de servicio para estrenar el aviso flotante (2026-12-21)

- **Mismo código que la 0.3.2, versión nueva para que salga la tarjeta:** quien ya tiene la 0.3.2 ve al abrir la app el aviso flotante arriba a la derecha («Salió WATATRADING 0.3.3») con el resumen de las mejoras principales, y desde la propia tarjeta puede actualizar. El resumen que muestra la tarjeta sale del subtítulo de esta sección.
- **Sin cambios funcionales:** no hay cambios de código respecto a la 0.3.2; solo sube el número de versión (y el `versionCode` de Android a 3003) para que el actualizador de Windows y Android tenga una versión nueva que ofrecer.
- **Verificado (2026-12-21):** publicada como release `v0.3.3` (instalador 7,91 MiB, APK 21,2 MB, `versionCode 3003`, manifiestos con `highlights: ["Versión de servicio para estrenar el aviso flotante"]`); la 0.3.2 instalada en Windows mostró a los ~6 s la tarjeta «Salió WATATRADING 0.3.3» con la mejora principal y los botones **Luego** / **Actualizar**.

## [0.3.2] — 2026-12-21

### Añadido — Aviso de actualización al abrir la app (2026-12-21)

- **Tarjeta flotante con las mejoras principales** (`src/components/UpdateNotice.tsx`, `App.tsx`, `src/lib/update.ts`): al abrir la app y detectar una versión nueva, aparece arriba a la derecha (bajo la barra de título) un aviso que dice qué versión salió («Salió WATATRADING 0.3.3») y resume las mejoras principales en una lista corta. **Actualizar** abre el diálogo con las novedades completas y la instalación; **Luego** (o la X) descarta el aviso para esa versión, igual que la píldora «Actualizar» de la barra de título, que se mantiene. En el móvil la tarjeta ocupa el ancho disponible bajo la cabecera. Mientras el diálogo de actualización está abierto, la tarjeta se oculta.
- **Manifiestos con `highlights`** (`scripts/release.mjs`, `src-tauri/src/updates.rs`): `latest.json` y `latest-android.json` incluyen `highlights` con los subtítulos `###` del CHANGELOG (hasta 4) como resumen de mejoras; `update_check` los devuelve en `UpdateStatus.highlights` (en escritorio se leen del JSON bruto del actualizador y en Android del manifiesto). Si un manifiesto antiguo no trae `highlights`, la app resume los puntos de las notas.
- **Verificado (2026-12-21):** compilación de prueba de la 0.3.2 con un manifiesto local que anuncia 0.4.0: la tarjeta sale arriba a la derecha a los ~6 s con «Salió WATATRADING 0.4.0» y las 3 primeras mejoras; **Actualizar** abre el diálogo y oculta la tarjeta (vuelve al cerrarlo); **Luego** oculta tarjeta y píldora y se recuerda tras recargar; en vista móvil (390×844) ocupa el ancho sin desbordar; sin `highlights` en el manifiesto, resume las viñetas de las notas. 56 pruebas Rust en verde. Publicada como release `v0.3.2` (instalador 7,91 MiB, APK 21,2 MB, `versionCode 3002`, manifiestos con `highlights: ["Aviso de actualización al abrir la app"]`).

## [0.3.1] — 2026-12-21

### Cambiado — Actualizador más estricto y avisos más claros (2026-12-21)

- **Windows — firma ligada a la versión:** `plugins.updater.requireSignedVersion: true` en `tauri.conf.json`; el actualizador exige que la versión firmada dentro del instalador (comentario de confianza de minisign) coincida con la del manifiesto `latest.json`, de modo que no se pueda reproducir un paquete antiguo válido.
- **Mensajes en español:** `src-tauri/src/updates.rs` traduce los fallos más habituales del plugin antes de mostrarlos en el diálogo: «GitHub no devolvió un manifiesto de actualización válido.», «No hay conexión con GitHub para comprobar la actualización.» y «La firma de la actualización no es válida.».
- **Verificado:** prueba de extremo a extremo del actualizador de Windows con releases reales (0.3.0 instalada en silencio → a los ~6 s aparece «Actualizar» → diálogo 0.3.0 → 0.3.1 → descarga firmada → instalación pasiva → reapertura sola en 0.3.1, con sesión y datos intactos) y comprobación de `latest.json`, `latest-android.json` (versionCode 3001, SHA-256 `7bb7a861…`) y el APK de 0.3.1; la actualización en teléfono físico queda pendiente de probar. Detalle en [docs/UPDATES.md](docs/UPDATES.md).

## [0.3.0] — 2026-12-21

### Añadido — Actualizaciones automáticas en Windows y Android (2026-12-21)

- **Aviso e instalación desde la propia app:** al abrirse (a los 6 s) y cada 6 horas la app consulta si hay versión nueva; si la hay aparece un botón cian **Actualizar** en la barra de título (y **Actualizar a X.Y.Z** en el menú «Más» del móvil) y, en **Cuenta y sincronización**, el pie muestra la versión instalada, **Buscar actualizaciones** y, si existe, **Nueva versión X.Y.Z · Actualizar**. El diálogo **Actualización disponible** enseña el salto de versión (`0.3.0 → 0.3.1`), las novedades y **Actualizar ahora**; «Luego» oculta el aviso para esa versión (guardado en `localStorage`, clave `wata.update.dismissed.v1`).
- **Windows — actualizador oficial de Tauri** (`tauri-plugin-updater` 2.14.1, `src-tauri/src/updates.rs`, `tauri.conf.json`): manifiesto `latest.json` en GitHub Releases (`releases/latest/download/latest.json`), instalador NSIS firmado con minisign (`.exe.sig` junto al `.exe`) y verificado contra la clave pública del proyecto antes de instalar. La app muestra la descarga con barra de progreso, ejecuta el instalador NSIS en modo pasivo (`/P`) y se reinicia sola con la versión nueva. La clave privada de firma vive fuera del repositorio (`%USERPROFILE%\.tauri\wattatrading-updater.key`).
- **Android — sin Play Store:** la app lee `latest-android.json` del mismo release, compara versiones (`version_is_newer`), descarga el APK a la caché con barra de progreso, comprueba el SHA-256 publicado y abre el instalador del sistema con un plugin Kotlin propio (`UpdaterPlugin.kt` + `FileProvider` existente, permiso `REQUEST_INSTALL_PACKAGES`, reglas de ProGuard incluidas). La primera vez Android pide activar «Instalar apps desconocidas» para WATATRADING: el diálogo lo explica y, al pulsar **Ya lo permití: instalar**, reutiliza el APK ya descargado (comprobado por hash) sin volver a bajarlo. Los datos de la app se conservan.
- **Publicación con un comando:** `npm run release` (`scripts/release.mjs`) compila Windows (con firma) y Android (APK firmado), genera `latest.json` y `latest-android.json` (versión, `versionCode`, SHA-256, tamaño, notas y fecha), prepara `release-out/` y crea en GitHub Releases `vX.Y.Z` con el instalador NSIS, el APK y ambos manifiestos (borrador → subida → publicación; admite `--no-build`, `--no-publish`, `--skip-android`, `--skip-windows` y `--notes-file`). El cuerpo de la release se arma desde este `CHANGELOG`. Guía completa en [docs/UPDATES.md](docs/UPDATES.md).
- **Compatibilidad:** la 0.2.0 no traía actualizador; para pasar de la 0.2.0 a la 0.3.0 hay que instalar una vez a mano. A partir de la 0.3.0, las siguientes llegan solas en Windows y con aviso + instalador en Android.

### Añadido — Vinculación de dispositivos por QR e inicio de sesión sin contraseña (2026-12-21)

- **Vincular Windows y Android por QR, en los dos sentidos** (`src/components/DeviceLinkQr.tsx`, `DeviceLinkApprove.tsx`, `QrSvg.tsx`, `AccountDialog.tsx`): el dispositivo sin sesión abre **Cuenta y sincronización → Iniciar sesión con QR desde otro dispositivo** y muestra un QR y un código de 10 caracteres (`XXXXX-XXXXX`) con cuenta atrás de 2 minutos; el dispositivo con sesión elige **Vincular otro dispositivo**, escanea el QR con la cámara (o escribe el código), confirma y el primero entra solo con una sesión nueva y sincroniza. El código caduca a los 120 s y es de un solo uso.
- **Backend y Supabase:** comandos `account_link_start`, `account_link_poll` y `account_link_approve` en `src-tauri/src/accounts.rs`; migración `supabase/migrations/0003_device_links.sql` (`public.device_links` con RLS sin políticas, solo accesible por `service_role`, y donde solo se guarda el hash SHA-256 del código); Edge Function `supabase/functions/device-link/index.ts` (acciones `create`, `poll` y `approve`; valida el JWT del usuario en `approve` y crea la sesión con la Admin API; la clave secreta nunca sale del servidor). Desplegada en el proyecto real con `verify_jwt = false`.
- **Cámara:** permiso `CAMERA` y `uses-feature android.hardware.camera.any required="false"` en `AndroidManifest.xml`; `on_permission_request` en `src-tauri/src/lib.rs` concede la cámara en escritorio solo a la propia página (`tauri.localhost`/`localhost`) y en Android deja que wry pida el permiso nativo. Escáner con `jsqr` (fotograma cada ~180 ms en un canvas) y QR con `qrcode-generator` en SVG; si no hay cámara o se deniega, queda el campo de código con aviso («No se pudo abrir la cámara…») y, si el permiso tarda, una pista a los 4 s.
- **Verificado contra el proyecto real (2026-12-21):** función completa (crear, aprobar con y sin token válido, canjear sesión, refresh, segundo canje rechazado, caducidad forzada, código inexistente); en la app empaquetada por CDP: Windows sin sesión mostró el QR y entró solo al aprobarlo desde fuera; Windows con sesión aprobó un código externo (confirmación, «Dispositivo vinculado.» y sesión válida en el otro lado), rechazó código mal formado («El código no es válido…») y caducado/inexistente («…ha caducado o ya se usó…»), y `Esc` vuelve a la vista anterior antes de cerrar el diálogo; escaneo real con la cámara falsa de WebView2 y un vídeo Y4M con el QR (sin aviso de permiso, confirmación automática y sesión emitida). Datos de prueba borrados y `userdata.json`/`device.json` restaurados. Instalador NSIS y APK recompilados. Contrato completo en [docs/ACCOUNTS.md](docs/ACCOUNTS.md) (sección 8).

### Añadido — Cuenta y sincronización en la nube con Supabase (2026-12-20)

- **Cuenta de usuario** (`src-tauri/src/accounts.rs`, `src/components/AccountDialog.tsx`, `src/lib/accounts.ts`): registro con nombre de usuario, correo y contraseña; inicio y cierre de sesión; sesión guardada en `account-session.json` (nunca dentro de `userdata.json`); mensajes de error en español (credenciales incorrectas, correo sin confirmar, correo o nombre de usuario ya en uso, sin conexión, sesión caducada). Botón de cuenta en la barra de título (con punto verde si hay sesión) que abre el diálogo **Cuenta y sincronización**.
- **Sincronización local-first entre Windows y Android** (`src/lib/sync.ts`, `App.tsx`, `src-tauri/src/accounts.rs`):
  - Se sincronizan por unidades independientes la cartera de práctica y su historial, las listas de seguimiento, los gráficos guardados y diseños, los indicadores, plantillas y scripts, los dibujos, las alertas, las notas y tesis, la contabilidad, y el resto de ajustes. El activo, rango e intervalo seleccionados y la versión del estado se quedan en cada dispositivo.
  - Resolución por «gana el último cambio» con marca de tiempo por unidad; solo se suben las unidades que cambiaron desde la última sincronización (2,5 s tras el cambio), más una pasada cada 60 s, al recuperar conexión o al volver a la app. Primera sincronización al iniciar sesión y fusión con lo que ya hubiera en la nube.
  - Renovación automática del token caducado; si la sesión ya no es válida se avisa («Tu sesión ha caducado…») y se cierra en local sin tocar los datos.
  - **Borrar copia en la nube** (con confirmación en dos pasos): elimina los datos de la cuenta en la nube, no la cuenta ni los datos del dispositivo; la siguiente sincronización vuelve a subir el estado local.
- **Backend:** comandos `account_status`, `account_sign_up`, `account_sign_in`, `account_sign_out`, `account_delete_cloud_data`, `sync_pull` y `sync_push` (Rust + `reqwest`; en Android usa TLS `rustls`). Configuración pública en `src-tauri/supabase.json` (`url` y `anonKey`), sobrescribible con `WATTATRADING_SUPABASE_URL` y `WATTATRADING_SUPABASE_ANON_KEY`. Esquema y políticas RLS en `supabase/migrations/0001_accounts.sql` (tablas `profiles` y `user_items`) y `supabase/migrations/0002_allow_null_data.sql` (`user_items.data` anulable para las unidades con valor `null`); contrato completo en [docs/ACCOUNTS.md](docs/ACCOUNTS.md).
- Prueba de extremo a extremo con un servidor Supabase simulado local: registro, confirmación de correo, inicio y cierre de sesión, errores, primera subida, fusión con cambios más recientes de la nube, subida por unidades tras operar, renovación de token, caducidad de sesión, borrado de la copia en la nube y aislamiento entre dos usuarios. **Conectado al proyecto Supabase real** (2026-12-21): `src-tauri/supabase.json` lleva su URL y la clave `publishable` (el instalador de Windows y el APK la incrustan), migraciones `0001` y `0002` aplicadas y prueba real completa: registro con «Confirm email» desactivado, inicio y cierre de sesión, errores (contraseña incorrecta, correo duplicado, correo no válido), subida inicial de las 34 unidades, fusión con un cambio más reciente de la nube, subida por unidades tras operar, orden hecha sin conexión subida al volver a iniciar sesión, renovación de token, persistencia de la sesión entre reinicios, borrado de la copia en la nube y resubida.

### Añadido — App Android (APK firmado) (2026-12-20)

- **APK release firmado para Android arm64** generado con Tauri 2.13.1 (`src-tauri/gen/android`, proyecto Android generado y versionado): paquete `com.wattatrading.desktop`, versión `0.2.0`, `minSdk 24`, `targetSdk 37`, ~21,8 MB, firma release propia (`signingConfigs` leyendo `keystore.properties`, keystore fuera de git). Guía completa en [docs/ANDROID.md](docs/ANDROID.md).
- **Backend Rust portable a Android:** `reqwest` usa `rustls-tls` en Android (sin OpenSSL) y mantiene `native-tls` en escritorio; `save_export` guarda en la carpeta de datos de la app en Android; el resto de módulos compila sin cambios.
- **Interfaz móvil (pantallas <1024 px)** (`src/lib/platform.ts`, `App.tsx`, `TitleBar.tsx`, `ChartViewer.tsx`, `IndicatorSettingsWindow.tsx`, `index.css`, `index.html`):
  - Barra de pestañas inferior con **Mercado**, **Gráfico** y **Panel**; cabecera sin botones de ventana; botón de cuenta siempre visible.
  - Activo y gráfico a ancho completo con filas de intervalo/rango y herramientas desplazables, panel de métricas superpuesto, ventana de configuración de indicadores adaptable y arrastrable, diálogos y cuenta a ancho completo con campos de 16 px (sin zoom al escribir).
  - Viewport sin zoom y sin rebote; en Android el relleno para la cámara y las barras del sistema lo aplica `MainActivity.kt` (edge-to-edge) con fondo oscuro e iconos claros; `windowSoftInputMode="adjustResize"` para que el teclado no tape los campos.
- **Verificado:** compilación Rust `aarch64-linux-android` + Gradle, `aapt2 dump badging`, `apksigner verify`, contenido del APK (librería nativa, assets de Tauri) e interfaz móvil emulada (390×844 táctil con user agent Android) sobre la app empaquetada: pestañas, lista de seguimiento, panel de órdenes, gráfico y diálogo de cuenta. Pendiente: instalación en un móvil físico.

## [0.2.0] — 2026-12-20

### Añadido — Leyendas de indicador en el gráfico y ventana flotante de configuración (2026-12-20)

- **Leyendas tipo TradingView sobre el gráfico** (`ChartViewer.tsx`, `PriceChart.tsx`):
  - Cada indicador activo tiene su fila propia con punto de color, título (con sus parámetros), botones de **ojo** (ocultar) y **engranaje** (configuración) y sus valores en el mismo renglón; los valores siguen al crosshair cuando se pasa el ratón sobre las velas.
  - Los indicadores superpuestos (SMA, EMA, Bollinger…) se listan bajo el OHLC del panel principal; los de panel propio (LPWN, RSI, MACD…) muestran la leyenda anclada arriba a la izquierda de su panel. `PriceChart` mide los paneles (`onPaneLayout`) y un `ResizeObserver` recoloca las leyendas al cambiar el tamaño de la ventana o al arrastrar el separador de paneles.
  - Al ocultar un indicador desaparecen su panel y su leyenda del gráfico y aparece una fila «Ocultos» bajo la leyenda principal con un chip por indicador para volver a mostrarlo.
  - Los scripts también tienen su fila en la leyenda principal, con ojo y ajustes propios.
- **Ventana flotante de configuración** (`IndicatorSettingsWindow.tsx`, `IndicatorParamInput.tsx`):
  - Se abre con el engranaje de la leyenda o del panel lateral; es arrastrable por la cabecera con el puntero (acotada al área del gráfico), se cierra con la X o `Esc` y aplica los cambios en vivo.
  - Muestra la descripción, los módulos sí/no como chips, todos los parámetros numéricos con sus límites y las acciones **Restablecer** (valores por defecto), **Ocultar/Mostrar** y **Quitar**.
  - Para LPWN agrupa sus 14 módulos y 8 parámetros; para el resto, sus parámetros habituales.
- El panel lateral de indicadores añade el botón de configuración junto a ojo y quitar; el diálogo de indicadores mantiene su edición en línea con el mismo campo numérico compartido.

### Añadido — Indicador Multi-estrategias LPWN de Lupown (2026-12-20)

- **Indicador nativo «Multi-estrategias LPWN (Lupown)»** (`src/lib/indicators.ts`), primero del catálogo en la categoría nueva **Estrategias** (91 indicadores nativos en 7 categorías):
  - Squeeze Momentum de LazyBear como área con cuatro tonos según signo y pendiente, cruces de estado de compresión sobre la línea cero (azul sin compresión, blanco comprimido, gris fuera) y la escala dinámica `ni/scale` (máximo acumulado del Squeeze) compartida por todos los módulos, igual que el Pine original.
  - Activos por defecto: ADX escalado frente al nivel 23 (blanco si sube, gris si baja), RSI con bandas 70/50/30, RSI+MFI como área, puntos Cipher (WaveTrend 9-12-3) al cruzar cero y divergencias regulares/ocultas de pivotes sobre Squeeze y RSI.
  - Opcionales con chip: DI ±, AO, MACD (histograma y líneas), Estocástico, Koncorde (marrón, verde, azul, media y diamantes), CCI y Ballena.
  - 22 parámetros (14 interruptores y 8 numéricos); el título en el gráfico resume MOM, BB/KC, Mult KC y Escala.
  - Primitivas nuevas en `PriceChart.tsx`: series de área con color por vela, colores por punto en líneas e histogramas, puntos sin trazo, líneas discontinuas y series auxiliares fuera de leyenda y panel lateral.
  - Límites: no se reproduce la etiqueta de estado (`label.new`), las alertas, el fondo `bgcolor` ni los rellenos entre líneas (fondo RSI, AO/MACD/Koncorde); Bollinger y Keltner comparten longitud; el cruce de compresión usa blanco translúcido en vez de negro para contrastar con el fondo oscuro; las líneas secundarias (±DI, %D, MACD/Señal, Koncorde verde/azul/media) no muestran etiqueta en el eje derecho para no saturarlo.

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
