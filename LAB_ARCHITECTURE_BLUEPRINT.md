# LAB_ARCHITECTURE_BLUEPRINT

Arquitectura del **Laboratorio de Aprendizaje, Backtesting y Demos Multiagente** de WATATRADING.

- Fecha: 2026-12-21
- Versión del documento: 1.0
- Estado: propuesta para aprobación de Teachme. No es código de producción.
- Alcance: laboratorio local dentro de WATATRADING v0.3.5. Parte de cero estrategias propias.
- Producido por 4 roles en dos rondas (propuesta y debate): A Arquitectura y Datos, B Quant y Rigor, C Flujo Multiagente y Memoria, D UX Educativa y Riesgo; unificados por el coordinador.

---

## 0. Resumen de decisiones

| Tema | Decisión |
|---|---|
| Motor | Núcleo nuevo, TypeScript puro, desacoplado, en `src/lib/lab/engine/`, ejecutado en un Web Worker. `StrategyBroker` aporta la mecánica de órdenes; la contabilidad única (caja, costes, trades, métricas) se deriva de los `fills[]` en el motor del laboratorio. |
| Datos | Velas OHLCV en NDJSON por serie, en `%APPDATA%\com.wattatrading.desktop\lab\history\` (caché local, no git). Comandos Rust nuevos `lab_history_sync` y `lab_history_read`. Índice `lab/data/registry.json` en git con sha256 de cada dataset. |
| Artefactos del lab | `wattatrading/lab/` en git: `notes/`, `strategies/`, `experiments/`, `data/registry.json`, `reports/`, `rulesets/`, `templates/`. Lo pesado generado (curvas de equity, fills por vela, logs) va a caché local no versionada. |
| Aislamiento | Nada del laboratorio vive en `settings`, en `userdata.json` ni en Supabase. Sin claves de exchange ni endpoints de órdenes. Vista solo de simulación, etiquetada «DEMO · SIMULACIÓN». |
| Mercado v1 | Spot long/flat. Sin cortos, sin funding, sin margen ni apalancamiento. Stop de seguridad obligatorio anclado a la entrada. Tamaño por riesgo (1 % por defecto, tope duro 2 %). Ruina ≤ 20 %. Costes obligatorios y no nulos. |
| Validación | In-Sample / Out-of-Sample 70/30 con OOS congelado; embudo N1 → N2 → N3 con umbrales numéricos en `lab-rules-v1.json`; Auditor «Abogado del Diablo» con veredicto escrito. |
| Ejecución para agentes | Runner headless `node scripts/lab-run.mjs` sobre el mismo motor y datasets congelados. `wata_script_run` (MCP) no sirve para esto. |
| UI v1 | Vista «Laboratorio» a pantalla completa que reutiliza `PriceChart`: Gráfico Sandbox, Reproductor vela a vela, Consola de Decisiones y Telemetría. |

---

## 1. Diagnóstico del stack actual y compatibilidad

### 1.1 Qué hay hoy (verificado en código)

| Capa | Situación | Evidencia |
|---|---|---|
| App | Tauri 2 + Rust (backend) + React 19 + TS estricto + Vite 8 + Tailwind v4 + lightweight-charts 5.4. Plugins Tauri: solo `log` y `updater`. | `package.json:18-50`, `src-tauri/src/lib.rs:162-169`, `src-tauri/capabilities/default.json:6-13` |
| Red | Toda la red sale de Rust; la CSP del WebView no permite `fetch` externo: `connect-src ipc: http://ipc.localhost data:`. | `src-tauri/tauri.conf.json:34` |
| Velas | `fetchChart()` → `invoke("fetch_chart")` → `MarketService::chart` devuelve el `ChartResponse` completo (`candles[]` en JSON). Solo rangos predefinidos, sin consulta por rango libre. | `src/lib/api.ts:73-85`, `src-tauri/src/lib.rs:23-35`, `src-tauri/src/market.rs:179-214` |
| Fuentes | Binance spot/futuros, Bybit, Coinbase, Yahoo, FRED. Paginado de 1000 velas por página; tope duro de **9000 velas** por descarga. | `src-tauri/src/exchanges.rs:67-70`, `:1240-1246` |
| Caché | Solo en memoria: 400 entradas / 16 MiB estimados; descarta cuerpos > 8 MiB. Sin caché histórica en disco. | `src-tauri/src/cache.rs:10-12`, `:82-88` |
| Persistencia | Un `userdata.json` de hasta 16 MB en `%APPDATA%\com.wattatrading.desktop`; escritura atómica; 30 backups diarios. `WATTATRADING_DATA_DIR` sobrescribe la carpeta (pruebas). | `src-tauri/src/storage.rs:14-15`, `:62-93`, `src-tauri/src/bridge.rs:271-274` |
| Gráfico | `prepareBars()` normaliza y ordena; `PriceChart` hace `setData` de la serie completa; marcadores agrupados por tiempo. | `src/lib/chartTime.ts:62-89`, `src/components/PriceChart.tsx:1020-1051`, `:1495-1534` |
| Scripting | wrun compila TypeScript con AssemblyScript a WASM y lo ejecuta **síncrono** dentro de `useMemo` de React, sin Workers. | `src/lib/wrun/compiler.ts:143-186`, `src/lib/wrun/useScriptResults.ts:87-163` |
| MCP | 21 herramientas; `wata_script_run` limita a 200 trades (30 por defecto), exige app abierta y corre sobre datos en vivo; el puente corta a 120 s. | `src-tauri/src/mcp.rs:375-388`, `src-tauri/src/bridge.rs:26-29` |
| Sync | Sube `state` (8 unidades) y **todas** las claves de `settings` salvo `lastSymbol`, `lastRange`, `lastInterval`. Rust solo acepta colecciones `state`/`settings`. | `src/lib/sync.ts:17-32`, `:52-63`, `src-tauri/src/accounts.rs:453` |
| Dependencias aprovechables | `assemblyscript`, `lightweight-charts`, `recharts`, `radix-ui`, `motion`. En Rust: serde, tokio, reqwest, sha2, uuid, time. No hay SQLite, Parquet, Arrow ni DuckDB. | `package.json:18-38`, `src-tauri/Cargo.toml` |
| Tests | Solo `cargo test` en Rust. No hay runner de tests en el frontend ni en `package.json`. | `package.json:8-17`, `.github/workflows/ci.yml` |
| Config | `.oxlintrc.json` en la raíz de la app; `tsconfig.app.json` incluye solo `src`; `kit.ts` usa `namespace`. | `wattatrading/.oxlintrc.json`, `tsconfig.app.json:25`, `src/lib/wrun/kit.ts:9`, `:2874` |

### 1.2 Defectos confirmados que afectan al laboratorio

El simulador actual (`StrategyBroker`) no sirve tal cual como base contable del laboratorio:

| Defecto | Evidencia |
|---|---|
| No evalúa salidas (ni stop) en la vela de entrada. | `src/lib/wrun/strategy.ts:331`, `:456` |
| `exit.qty` se guarda pero se ignora: el primer objetivo cierra el 100 %. Sin parciales reales. | `:545-548`, `:587-592` |
| Al invertir largo→corto, el cierre vacía `pendingExits` y borra el stop nuevo. | `:425-428`, `:545-548` |
| El drawdown compara caída absoluta y no porcentual. | `:341-346` |
| No hay margen, liquidación ni funding. Un «20x» se emula con tamaño > 100 % y deja equity negativo. | `:430-438`, `:459-469` |
| Costes por defecto 0 si el script no los declara; sin spread ni maker/taker; limitadas siempre sin slippage. | `src/lib/wrun/source.ts:532-533`, `src/lib/wrun/strategy.ts:476-480` |
| Incluye la vela en curso (posible look-ahead en señales). | `src/lib/wrun/runtime.ts:155-173`, `src-tauri/src/exchanges.rs:578-619` |
| Sin IS/OOS, sin hashes, sin calidad de datos, sin mínimo de trades; se recalcula en cada render. | `src/lib/wrun/useScriptResults.ts:128` |
| Plantilla RSI: stop del 4 % recalculado sobre el cierre de cada vela, no sobre la entrada. | `src/lib/wrun/catalog.ts:853` |
| Nadaraya repinta 500 velas (usar solo como decorativo; no es señal del lab). | `src/lib/indicators.ts:2781-2829` |

### 1.3 Compatibilidad y restricciones que el diseño respeta

- **Aislamiento de sync**: todo lo que esté en `settings` se sube a Supabase. El laboratorio no puede escribir nada en `settings`. (Higiene aparte, fuera de este blueprint: `alertChannels` también viaja en claro y convendría excluirlo de la sync.)
- **Red**: el laboratorio no hace red por su cuenta; la descarga de velas pasará por Rust.
- **Tamaño de `userdata.json`**: 16 MB máx. — los runs, curvas y velas no caben ahí.
- **hilo de UI**: el motor actual corre síncrono en el hilo principal; 9000+ velas y multiagente exigen Worker.
- **Android/Windows**: rutas por `app_data_dir()`, sin rutas de escritorio fijas.
- **CI/lint**: `oxlint` escanearía `lab/**` si se ejecuta sin ruta → añadir `"ignorePatterns": ["lab/**"]` en `.oxlintrc.json`.
- **Node headless**: `kit.ts` usa `namespace` y Node 24 no lo erosiona; el runner necesitará `tsx` o `jiti` como devDependency, o un bundle SSR de Vite.

---

## 2. Decisiones técnicas (comparativa y elección)

### 2.1 Motor de simulación

**Elegido: núcleo nuevo en `src/lib/lab/engine/`, TypeScript puro, en Web Worker.**

- Contabilidad única: el núcleo consume los fills que produce la mecánica de órdenes (reutilizando `StrategyBroker` como mecánica o adaptador) y deriva de ellos caja, costes, sizing, trades, curva de equity y métricas. No existen dos libros.
- Sin React, sin DOM, sin red, sin `Date.now()` ni aleatoriedad sin semilla. Determinista.
- Testeable sin UI (`node:test` con `tsx`): fixtures calculados a mano y pruebas de propiedades.
- El Worker compila el WASM de AssemblyScript y recorre las velas; devuelve un `LabRun` inmutable. La UI no recalcula nada al mover el cursor.
- `StrategyBroker` (`src/lib/wrun/strategy.ts`) se corrige igualmente en la Fase 1 (salidas en vela de entrada, `exit.qty`, inversión que conserva el stop, drawdown relativo) y comparte pruebas de paridad con el núcleo para que el gráfico y el lab no cuenten historias distintas.

| Alternativa | Velocidad | Test sin UI | Determinismo / aislamiento | Esfuerzo | Veredicto |
|---|---|---|---|---|---|
| Extender `StrategyBroker` | aceptable | mala (atado a React y WASM) | comparte estado del visor | bajo | Descartado como motor del lab; se queda como mecánica/adaptador del gráfico |
| **TS puro + Worker** | alta | `node:test` sin UI | total | medio | **Elegido** |
| Rust nativo | máxima | `cargo test` | total | alto: duplica kit y DSL, IPC de datos | Se difiere; disparador medido en §2.6 |

**Pruebas de oro mínimas** (fixtures a mano, no salida del motor): llenado en apertura siguiente (t+1), hueco a través del stop (llena a la apertura), stop y objetivo en la misma vela (gana el stop), `exit.qty`, brackets, costes por pata, redondeo de tamaño, drawdown relativo; propiedades: neto = Σ pnl, todo trade con motivo de salida, precios dentro de [low, high], sin qty negativa, caja ≥ 0, mismo hash compilando AS en hilo principal y en Worker.

### 2.2 Almacenamiento de velas e histórico

**Elegido hoy: NDJSON por serie en `%APPDATA%\com.wattatrading.desktop\lab\history\<exchange>\<symbol>\<interval>.ndjson` + sidecar `meta.json`** (`firstTime`, `lastTime`, `count`, `source`, `updatedAt`, `sha256`). Una vela cerrada por línea: `{"t":1732104000,"o":91250.5,"h":91310.0,"l":91180.0,"c":91290.2,"v":12.47}`.

- Cero dependencias nuevas; funciona en Windows y Android; inspeccionable y exportable.
- Escritura por merge + dedup y reemplazo atómico (patrón de `storage.rs:62-93`).
- Nombre de archivo saneado (los símbolos llevan `:` en el formato canónico).
- `fetch_chart` no sirve para esto (atado a rangos de UI y a la caché de 16 MiB).

| Opción | Deps / tamaño | Escritura | Consulta | Tauri/Win/Android | Esfuerzo | Veredicto |
|---|---|---|---|---|---|---|
| **NDJSON/serie** | 0 deps; ~100 B/vela (~0,9 MB / 9000 velas) | merge y reemplazo atómico | por archivo y rango lineal | `std::fs`, ya usado | bajo | **Elegido v1** |
| SQLite (`rusqlite` bundled) | +~1 MB y compilación C | upsert/WAL ACID | índice `(symbol, interval, time)`, SQL por rango | Android por validar | medio | **Escalado** cuando haya muchas series, > ~100 MB o consultas cruzadas |
| Parquet | arrow/parquet, binario grande | malo para append y vela en curso | columnar excelente | pesado | alto | Descartado |
| DuckDB | decenas de MB | OLAP, sobredimensionado | excelente | pesado | alto | Descartado |
| Binario propio | 0 deps, ~40 B/vela | rápido | sin herramientas | portable | medio | Solo si el rendimiento lo exige |

**Comandos Rust nuevos** (sin tocar `fetch_chart`):

- `lab_history_sync(exchange, symbol, interval, from, to)` — descarga velas **cerradas** (excluye la vela en curso), aplica calidad (huecos, duplicados, OHLC inválido), calcula sha256 de las líneas canónicas, escribe NDJSON + `meta.json` y emite evento de progreso. En v1 respeta el tope de 9000 velas por sincronización.
- `lab_history_read(exchange, symbol, interval, from, to)` — devuelve las barras (idealmente arrays columnares) para el Worker.

**Índice de datasets** en git: `lab/data/registry.json`, con `datasetId = sha256(fuente|exchange|symbol|interval|from|to|sha256(líneas))` y `quality` (huecos, duplicados, descartadas, `gapsPolicy`). El runner headless lee el mismo NDJSON (vía `WATTATRADING_DATA_DIR` o ruta resuelta), verifica el sha256 contra el registro y aborta si no coincide. CSV solo como exportación opcional.

**Límite conocido**: 9000 velas = 93,75 días en 15m, 375 días en 1h, 10 277 días en 1d. Para v1 los experimentos N2 en tendencia se harán sobre 1h/4h/1d; 15m queda limitado a ~94 días. Subir el tope para el lab (backfill paginado con `endTime` por el proveedor) es Fase 4.

### 2.3 Contrato motor ↔ UI

Worker con `postMessage` tipado; `schemaVersion: 1` en todo mensaje y artefacto; `engineVersion`; `datasetId` + `inputHash`; nada de IPC por vela.

- `run.request`: `{ schemaVersion, runId, spec: { dataset: { exchange, symbol, interval, datasetId, from, to, bars }, strategy: { kind: "lab", source, params }, execution: { fillTiming: "next_open", commissionBps, halfSpreadBps, slippageBps, sizing, safetyStop: { mode: "%"|"atr", value }, maxDrawdownPercent }, validation: { scheme: "70/30", oosFrozen: true } } }`
- Eventos: `run.started`; `run.progress { runId, barIndex, totalBars }`; `run.done { runId, result: LabRun }`; `run.error { runId, message, line? }`; `run.cancel`.
- `LabRun` (inmutable): `{ schemaVersion, engineVersion, datasetId, inputHash, bars: { t[], o[], h[], l[], c[], v[] }, eventsByBar, fills, trades, equity[], drawdown[], stats, flags[], warnings[] }`.
- Replay: el Worker devuelve el `LabRun` completo; la UI solo mueve un cursor (`cursor++`) y deriva la vista. No se recalcula nada al retroceder.
- Trades y fills llevan `barIndex` **y** `time` UTC (segundos): `PriceChart` agrupa marcadores por tiempo.

### 2.4 Ejecución headless para agentes

**Runner obligatorio en v1**: `node scripts/lab-run.mjs --experiment <id>` (o `--strategy <id> --dataset <id>`), importando el **mismo motor** `src/lib/lab/engine/` con `tsx`/`jiti` como devDependency (o bundle SSR de Vite). Escribe `lab/experiments/<exp-id>/{experiment.json, trades.json}` y los artefactos pesados en `lab/cache/runs/<exp-id>/` (ignorado por git).

Por qué no vale `wata_script_run`: exige la app abierta, corta a 200 trades, corre sobre datos en vivo, usa `StrategyBroker` sin IS/OOS ni costes obligatorios y el puente bloquea 120 s. Las herramientas MCP del lab (`wata_lab_run`, `wata_lab_report`) serán jobs asíncronos en Fase 3.

### 2.5 Mapa único de almacenamiento

| Dónde | Qué | Versionado |
|---|---|---|
| Git: `wattatrading/lab/` | `notes/`, `strategies/`, `experiments/<id>/{experiment.json, trades.json, audit.json}`, `data/registry.json`, `reports/`, `rulesets/`, `templates/`, `README.md` | Sí |
| Caché local: `%APPDATA%\com.wattatrading.desktop\lab\history\` | Velas NDJSON + `meta.json` por serie | No |
| Caché local: `wattatrading/lab/cache/` (en `.gitignore`) | Salidas del runner headless: `runs/<exp-id>/equity.csv`, `fills.json`, logs, barridos | No |
| Memoria UI: `localStorage["wata.lab.ui.v1"]` | Cursor, preferencias de vista y formulario | No; nunca resultados |
| Prohibido | `settings`, `userdata.json`, Supabase, `AppStateData` | — |

La UI del laboratorio consume los ficheros de `app_data_dir/lab/` y `lab/` por IPC/comandos; no depende de exportar CSV a mano.

### 2.6 Presupuesto de memoria y papel de Rust

Línea base medida el 2026-12-21 con la app abierta y sin laboratorio: `wattatrading.exe` ~63 MB de working set; WebView2 de la app ~572 MB en 6 procesos (renderer ~253 MB, browser ~138 MB, GPU ~98 MB, utilidades ~66 MB, crashpad ~17 MB). Cifras de working set, con páginas compartidas contadas por proceso: sirven de orden de magnitud. El coste dominante es el WebView y el gráfico, no el cálculo.

Estimación del laboratorio por experimento de 9 000 velas:

- Velas (6 columnas): ~432 KB en `Float64Array` (frente a ~1–2 MB como objetos JSON).
- Equity + drawdown: ~144 KB; eventos dispersos (no un objeto por vela) y trades: unos KB.
- Worker: pocos MB de base; se reutiliza uno y se termina al salir de la vista.
- Total esperado: ~1–3 MB por experimento; pico del laboratorio objetivo **< 30 MB adicionales** sobre la app actual. Presupuesto a medir en Fase 1.

Reglas para que se cumpla:

- Las velas viven en disco (NDJSON); Rust las lee y filtra y entrega arrays columnares; al Worker por transferibles (sin copia); IPC crudo de Tauri 2 en vez de JSON por vela (a validar en Fase 1).
- Solo un `LabRun` activo en memoria; los experimentos guardados viven en disco; el replay no recalcula ni guarda vistas (deriva del run y el cursor).
- Al avanzar el cursor, el gráfico se actualiza con `series.update()`; solo al retroceder se rehace `setData(prefijo)`.
- Salir de la vista termina el Worker y libera el `LabRun`.

Qué hace Rust y qué no:

- **Rust ya en v1**: descarga y paginado de velas, validación y calidad, NDJSON, sha256, `lab_history_read` y eventos de progreso. Es la parte que toca disco y red, en streaming y sin cargar todo en JS.
- **Motor de backtest en Rust (diferido)**: no reduce de forma apreciable la RAM total (el cálculo son ~0,6 MB por experimento y el WebView pesa cientos de MB) y obliga a duplicar el DSL/kit de estrategias o a meter un runtime WASM en Rust (`wasmtime`/`wasmi`, binario y compilación más pesados). Disparador para moverlo en Fase 4: > 100 000 velas por experimento, barridos masivos o ejecuciones multiagente en paralelo. El contrato `run.request → LabRun` está aislado para cambiar el Worker por un comando Rust sin tocar la UI.

---

## 3. Estándar científico mínimo (B)

### 3.1 Dato OHLCV canónico y calidad

```json
{ "time": 1732104000, "open": 91250.5, "high": 91310.0, "low": 91180.0, "close": 91290.2, "volume": 12.47 }
```

- `time`: entero, **segundos Unix UTC**, hora de apertura (coincide con `Candle` del backend y `bar.time()`). Rechazar > 1e11 (parece milisegundos). Rejilla alineada al intervalo.
- OHLC finitos, > 0, `high ≥ max(open, close)`, `low ≤ min(open, close)`, `high ≥ low`; `volume` finito ≥ 0 (base).
- Clave de instrumento: `exchange` ∈ `binance | binance_futures | coinbase | bybit | yahoo`, `symbol` crudo en mayúsculas (`BTCUSDT`, `BTC-USD`), `interval` ∈ `1m | 5m | 15m | 30m | 60m | 1d | 1wk | 1mo`, `kind: spot | perp | equity`.
- Huecos: en cripto 24/7, `t[i+1] − t[i] != step` es hueco **no permitido** (rechazar dataset o trocear). En renta variable se permiten fines de semana/festivos y se marca sesión. Nunca rellenar precios sintéticos ni forward-fill para señales.
- Duplicados, no monótonos u OHLC inválido: se descartan y se cuentan en `quality`.
- **Vela en curso excluida**: solo velas con `time + step ≤ cutoffAt` (`lastBarClosed: true` obligatorio en el lab).
- Mínimos: dataset ≥ `max(500, warmup + 100)` velas y ≥ 200 velas por tramo; `quality` sin huecos prohibidos.

### 3.2 Costes (obligatorios, nunca 0 por defecto)

- Comisión taker por lado sobre nocional: **5 bps** (0,05 %). Maker 2 bps solo en limitadas que el precio atraviesa y sin slippage.
- Half-spread: **1 bp** sumado al taker.
- Slippage: **2 bps** en órdenes a mercado.
- Coste típico ida y vuelta: 16–25 bps, visible en la ficha de cada operación.
- **Funding**: en v1 solo spot long/flat → no aplica (prohibido simular perpetuos). Si en el futuro se abre el modo perpetuo: tasa fija bps/8 h aplicada a las 00:00/08:00/16:00 UTC sobre el nocional abierto, más margen. Nunca cortos «gratis» como hoy.

### 3.3 Protocolo de validación

- Split cronológico **70/30** (IS primeros 70 %, OOS últimos 30 %; OOS ≥ 25 % del histórico). Sin barajar.
- El OOS arranca con warmup de indicadores alimentado con velas previas, pero **sin posiciones heredadas**.
- Congelación antes de ver OOS: `inputHash`, `datasetHash`, `frozenAt`. Al evaluar el OOS se escribe `oosRevealedAt`. **El OOS se toca una sola vez**; un segundo OOS ya no es OOS y se registra en `trials`.
- Prohibido re-optimizar tras ver OOS. Señal en cierre de vela t → llenado en apertura de t+1.
- Sin optimización en N1/N2; walk-forward opcional en fases posteriores (3 pliegues 60/20, informar eficiencia WFO).

### 3.4 Métricas (fórmulas)

- **PnL neto** = Σ `pnl_i` de operaciones cerradas, neto de comisión, spread y slippage.
- **Retorno %** = `(equity_N / equity_0 − 1) × 100`.
- **Profit Factor** = `Σ ganancias / |Σ pérdidas|` (cerradas netas; `null` + flag `pf_infinite` si no hay pérdidas).
- **Max Drawdown %** = `max_t (1 − equity_t / peak_t) × 100`, con `peak_t = max_{s≤t} equity_s`; pico a valle sobre la equity marcada al cierre de cada vela, **sin reiniciar el pico**. Absoluto = `max_t (peak_t − equity_t)`.
- **Expectancy** = `PnL_neto / n_trades` = `winRate × avgWin − (1 − winRate) × |avgLoss|`; **expectancy R** = media de `pnl_i / riesgo_inicial_i` con `riesgo_inicial = qty × |entrada − stop|`.
- **Win rate** = `wins / n × 100` (`pnl > 0` gana, `< 0` pierde, `= 0` breakeven).
- **Trades** = ciclos de posición completa (apertura → cierre total; parciales agrupadas). **Duración media** en barras y horas.
- **Buy & Hold** del mismo tramo: compra en la apertura de la primera vela y venta en el cierre de la última; bruto y **neto con los mismos costes**.
- **Sharpe**: informativo, nunca requisito.

### 3.5 Estrategias plantilla (3 familias didácticas, reformuladas)

Mismas ideas que las 3 del catálogo, con reglas deterministas, costes explícitos, stop fijo anclado a la entrada y evaluado ya en la vela de entrada; sizing por riesgo 1 % (`qty = (equity × 1 %) / (entrada − stop)`); fill a apertura siguiente; warmup = periodo lento + 10; solo spot long/flat en v1.

| Estrategia | Hipótesis | Reglas | Aprende |
|---|---|---|---|
| **Cruce de EMAs (tendencia)** | «Tras el cruce de la EMA rápida sobre la lenta, la tendencia suele continuar.» | Params: EMA 20/50, stop = entrada − 2·ATR(14), `permitirCortos=false`. Entra en `Cross(EMA20, EMA50) == 1`; sale en `Cross(EMA50, EMA20) == 1` o stop. | Tendencia, paciencia y por qué un trend-following tiene win rate bajo y PF dependiente de pocas operaciones grandes. |
| **Reversión RSI** | «Una sobreventa extrema (RSI < 30) suele rebotar hacia la media.» | Params: RSI 14, sobreventa 30, salida 55, stop 4 % **anclado a la entrada** (`entrada × 0,96`), máximo 20 velas. Entra en `Cross(RSI, 30) == 1`; sale al recuperar RSI 55, por stop o por tiempo. | Contra-tendencia, win rate alto con expectancy frágil y «cuchillo cayendo». |
| **Ruptura Donchian** | «Romper el máximo de 20 velas señala continuación.» | Params: canal 20, ATR 14, stop inicial = entrada − 2·ATR, trailing 2·ATR explícito, salida por `close < Low(10)`. Entra long en `close > High(20) previo`. | Breakouts, falsos rompimientos y por qué el stop inicial no se recalcula con cada cierre. |

### 3.6 Brechas del motor actual respecto al estándar

**Imprescindibles** (las resuelve el núcleo nuevo; `StrategyBroker` se corrige en paralelo):
1. Salidas en la vela de entrada.
2. `exit.qty` y parciales reales (solo si conservan el stop de entrada; inversión fuera de v1).
3. Inversión que conserva el stop nuevo.
4. Drawdown porcentual correcto.
5. Vela en curso excluida.
6. Costes obligatorios (taker, half-spread, slippage; maker solo si atraviesa).
7. Sin cortos/funding/margen en v1; sizing por riesgo.
8. IS/OOS congelado, hash de inputs, calidad de datos, mínimo de trades.
9. Plantillas con stop anclado a la entrada y sizing con la apertura de llenado (no con el cierre de la vela de señal).
10. `pnlR`, duración, breakeven, flags de seguridad.

**Deseables (fases posteriores)**: piramidación, participación sobre volumen, MDD intrabar, walk-forward/PBO, informe de velas descartadas, `processOrdersOnClose` prohibido en el lab.

---

## 4. Estructura de carpetas, esquemas y protocolo multiagente (C)

### 4.1 Árbol exacto (`wattatrading/lab/`)

```text
wattatrading/lab/
├─ README.md                       # roles, matriz de permisos, flujo de trabajo
├─ .gitignore                      # contiene: cache/
├─ rulesets/lab-rules-v1.json      # umbrales versionados (espejo de la nota 04)
├─ templates/
│  ├─ strategy.template.json
│  ├─ experiment.template.json
│  ├─ audit.template.json
│  └─ weekly-report.template.md
├─ notes/
│  ├─ 01-hipotesis-y-estrategias.md
│  ├─ 02-datos-y-metodologia.md
│  ├─ 03-bitacora-de-experimentos.md
│  └─ 04-riesgo-y-reglas-de-promocion.md
├─ strategies/<strategy-id>/       # id kebab-case estable
│  ├─ strategy.json                # ficha: versión, nivel, estado, linaje, params
│  ├─ strategy.wrun.ts             # código vigente, exactamente lo ejecutado
│  └─ CHANGELOG.md
├─ experiments/<exp-id>/
│  ├─ experiment.json              # inputs congelados + métricas + hashes
│  ├─ trades.json                  # una fila por operación cerrada (pequeño)
│  └─ audit.json                   # veredicto (en el run auditado)
├─ data/registry.json              # catálogo de datasets: id, fuente, sha256…
├─ reports/YYYY-Www.md             # Reporte Semanal (semana ISO)
└─ cache/                          # IGNORADO por git
   └─ runs/<exp-id>/{equity.csv,fills.json,run.json,sweep.json}
```

Cambios de soporte: `"ignorePatterns": ["lab/**"]` en `.oxlintrc.json`. `tsconfig.app.json` ya solo incluye `src`, así que `lab/` no entra en el typecheck de la app.

### 4.2 Esquemas

**`strategy.json`**

```json
{
  "schemaVersion": 1,
  "id": "cruce-emas-2atr",
  "name": "Cruce de EMAs con stop ATR",
  "version": "0.1.0",
  "level": 1,
  "state": "borrador",
  "family": "cruce-emas",
  "hypothesisId": "H-001",
  "lineage": { "parent": null },
  "symbols": ["BTCUSDT"],
  "timeframe": "1h",
  "params": {
    "default": { "rapida": 20, "lenta": 50, "stopAtr": 2.0 },
    "sweep": { "rapida": [15, 20, 25], "lenta": [45, 50, 55] }
  },
  "execution": {
    "initialCapital": 10000,
    "sizing": { "type": "risk", "riskPct": 1.0 },
    "commissionBps": 5, "halfSpreadBps": 1, "slippageBps": 2,
    "fillTiming": "next_open",
    "safetyStop": { "mode": "atr", "value": 2.0 },
    "maxDrawdownPercent": 20
  },
  "code": { "file": "strategy.wrun.ts", "sha256": "…" },
  "datasetId": "binance-BTCUSDT-1h-1732104000-1735603200-…",
  "audit": { "lastAuditId": null, "lastVerdict": null, "lastScope": null },
  "frozen": null,
  "ruleset": "lab-rules-v1"
}
```

`state`: `borrador | activa | pausada | en-demo | rechazada`. Hijo clonado: `lineage.parent = { parentId, parentVersion, parentExpId, change: { target, from, to, rationale } }`.

**`experiment.json`**

```json
{
  "schemaVersion": 1,
  "id": "cruce-emas-2atr-v0.1.0-is-3f9a1c02be44",
  "kind": "is",
  "createdAt": "2026-12-21T10:00:00Z",
  "strategy": { "id": "cruce-emas-2atr", "version": "0.1.0", "codeSha256": "…" },
  "engine": { "name": "wata-lab-engine", "version": "0.1.0", "app": "0.3.5", "ruleset": "lab-rules-v1" },
  "dataset": {
    "id": "…", "exchange": "binance", "symbol": "BTCUSDT", "interval": "1h", "kind": "spot",
    "from": 1732104000, "to": 1735603200, "bars": 4050, "cutoffAt": 1735603200,
    "lastBarClosed": true, "hash": "sha256:…",
    "quality": { "gaps": 0, "duplicates": 0, "dropped": 0, "gapsPolicy": "reject" }
  },
  "partition": {
    "scheme": "70/30", "isBars": [0, 2835], "oosBars": [2835, 4050], "warmupBars": 60,
    "frozenAt": "2026-12-21T10:05:00Z", "oosRevealedAt": null
  },
  "inputs": {
    "params": { "rapida": 20, "lenta": 50, "stopAtr": 2.0 },
    "execution": { "commissionBps": 5, "halfSpreadBps": 1, "slippageBps": 2, "sizing": { "type": "risk", "riskPct": 1.0 }, "safetyStop": { "mode": "atr", "value": 2.0 } },
    "seed": 0
  },
  "inputHash": "sha256:…",
  "metrics": {
    "status": "ok", "bars": 1215, "initialCapital": 10000, "finalEquity": 10850.5,
    "netPnl": 850.5, "returnPct": 8.505, "grossProfit": 2100.0, "grossLoss": -1249.5,
    "profitFactor": 1.681, "trades": 42, "wins": 18, "losses": 22, "breakeven": 2,
    "winRatePct": 42.857, "avgWin": 116.67, "avgLoss": -56.8, "expectancy": 20.25, "expectancyR": 0.31,
    "maxDrawdownPct": 7.42, "maxDrawdownAbs": 780.0,
    "maxDrawdownStart": 1734200000, "maxDrawdownEnd": 1734800000, "maxDrawdownBars": 85,
    "avgDurationBars": 26.3, "avgDurationHours": 6.58, "exposurePct": 61.2,
    "feesPaid": 46.2, "spreadCost": 9.2, "slippageCost": 18.4,
    "buyHoldGrossPct": 6.1, "buyHoldNetPct": 5.98, "sharpe": 0.92,
    "tradesSizedDown": 0, "warnings": []
  },
  "flags": [],
  "artifacts": {
    "trades": { "path": "trades.json", "sha256": "…", "count": 42 },
    "equityCurve": { "path": "lab/cache/runs/<id>/equity.csv", "versioned": false }
  },
  "auditId": null
}
```

`kind`: `is | oos | sweep | stress | shadow`. `exp-id` determinista: `<strategy-id>-v<version>-<kind>-<hash12(inputs canónicos)>`; mismos inputs → mismo id. Canonical: JSON con claves ordenadas sin espacios, LF, UTF-8; params siempre materializados; sha256 del código normalizado. `flags`: `sizedDown`, `pf_infinite`, `insufficient_sample`, `short_sample`, `position_open_at_end`.

**`trades.json`**

```json
{
  "expId": "…",
  "columns": ["entryTime", "exitTime", "side", "qty", "entryPrice", "exitPrice", "stopPrice", "riskAmount", "pnl", "pnlR", "fees", "exitReason", "sizedDown"],
  "trades": [[1732104000, 1732107600, "long", 0.011, 91250.5, 91520.0, 90480.0, 100.0, 2.96, 0.63, 0.030, "stop", false]]
}
```

`exitReason`: `stop | safety_stop | target | trail | signal | end`. La salida por stop de seguridad se etiqueta `safety_stop` y cuenta como pérdida real.

**`audit.json`**

```json
{
  "schemaVersion": 1,
  "id": "aud-<expId>-<n>",
  "expIds": ["…is", "…oos"],
  "strategy": { "id": "…", "version": "0.1.0", "codeSha256": "…" },
  "scope": "N1->N2",
  "ruleset": "lab-rules-v1",
  "auditor": "agente-auditor",
  "createdAt": "2026-12-21T12:00:00Z",
  "checks": [
    { "id": "B.lookahead", "result": "pass", "observed": 0, "threshold": 0,
      "evidence": [{ "file": "strategy.wrun.ts", "line": 42, "quote": "…" }] }
  ],
  "verdict": "APROBAR",
  "levelGranted": 2,
  "reasons": ["…"],
  "requiredActions": [],
  "cloneSuggestion": null
}
```

`scope`: `N1->N2 | N2->N3 | continuidad`. `verdict`: `APROBAR | PAUSAR | CLONAR | RECHAZAR`. Solo el Auditor escribe `audit.json`.

**`data/registry.json`**

```json
{
  "schemaVersion": 1,
  "datasets": [
    {
      "id": "binance-BTCUSDT-1h-1732104000-1735603200-a1b2c3d4",
      "exchange": "binance", "symbol": "BTCUSDT", "interval": "1h", "kind": "spot",
      "from": 1732104000, "to": 1735603200, "bars": 4050, "first": 1732104000, "last": 1735603200,
      "sha256": "…", "source": "api.binance.com klines", "fetchedAt": "2026-12-21T09:40:00Z",
      "quality": { "gaps": 0, "duplicates": 0, "dropped": 0, "gapsPolicy": "reject" }
    }
  ]
}
```

**`rulesets/lab-rules-v1.json`**: espejo máquina-legible de la matriz de validación (§4.5) y de los criterios de pausa/clon. Cambiar un umbral = versión nueva del ruleset; no es retroactiva.

### 4.3 Notas Maestras (4 archivos Markdown, secciones fijas)

| Nota | Quién escribe | Contenido |
|---|---|---|
| `01-hipotesis-y-estrategias.md` | Estratega | Índice de estrategias (id, versión, nivel, estado, linaje, último veredicto); hipótesis `H-###` (tesis, mecanismo, mercado/horizonte, predicción falsable, `registeredAt`, estado) — texto inmutable una vez registrado —; descartadas; árbol de linaje; próximos experimentos. |
| `02-datos-y-metodologia.md` | Auditor + Agente de Datos | Regla de hash; catálogo de datasets; configuración base del motor y costes; partición IS/OOS (70/30, OOS congelado, una sola evaluación por versión); limitaciones del motor; convenciones de ids. |
| `03-bitacora-de-experimentos.md` | Ejecutor (append-only) | Tabla maestra de runs; entrada `## fecha · exp-id` con pregunta, hipótesis, cambio vs run anterior, inputs, observaciones, métricas, veredicto y enlace. Corregir = entrada nueva. |
| `04-riesgo-y-reglas-de-promocion.md` | Coordinador/Teachme (propone Auditor) | Niveles N1–N3; matriz de requisitos (= `lab-rules-v1.json`); pausa/clon/rechazo; límites de riesgo en demo; presupuesto semanal; prohibiciones; enmiendas. |

**`reports/YYYY-Www.md`** (Reporte Semanal, escribe el Redactor): 1) resumen ejecutivo; 2) cambios de nivel/estado; 3) experimentos de la semana; 4) veredictos del Auditor (motivos + citas); 5) estrategias N3 en demo (forward); 6) hipótesis/clones; 7) alertas cerca de umbral; 8) próxima semana. Solo copia datos de `experiment.json` / `audit.json`.

### 4.4 Protocolo del Agente Auditor («Abogado del Diablo»)

**Roles aislados**: Estratega, Ejecutor, Auditor (solo lectura) y Redactor. El Auditor no comparte contexto con Estratega/Ejecutor.

- **Recibe**: petición (`expIds`, `scope`, `ruleset`, auditoría previa), hipótesis registrada (vía commit de la nota 01, no el relato del autor), `strategy.json`, código, `experiment.json`, `trades.json`, caché y ruleset. No ve la narrativa de la bitácora ni argumentos del autor; no edita nada; puede recalcular y re-ejecutar.
- **Checklist**:
  - **A. Integridad y determinismo**: hashes, versión, re-ejecución idéntica.
  - **B. Look-ahead**: solo velas pasadas; fill en apertura siguiente; warmup; vela en curso excluida; salida pesimista.
  - **C. Overfitting**: ≤ 4 parámetros, grid preregistrado, nº de runs de la familia, OOS evaluado una sola vez (OOS quemado = fallo).
  - **D. Muestra y concentración**: umbrales de trades, trades/año, racha máxima de pérdidas, neto excluyendo las 3 mejores, peso del top-5, subperiodos.
  - **E. Costes**: realistas, prueba con costes × 2, peso de comisiones, `halted`.
  - **F. IS/OOS y robustez**: PF, neto, DD, B&H neto, degradación, vecinos ±20 %, acantilados.
  - **G. Huecos y datos**: gaps adversos > 2·ATR en entradas/stops, velas sin volumen, estrés en el histórico, posición abierta final.
  - **H. Linaje**: un solo cambio, versión, CHANGELOG, presupuesto de clones.
  - **I. Matriz de riesgo**: preflight, stop de seguridad, avisos de `sizedDown`.
- **Jerarquía del veredicto**:
  1. Integridad, causalidad o manipulación → `RECHAZAR` (`invalid: true`).
  2. Hipótesis falsada o requisito obligatorio fallido → `RECHAZAR`, salvo fallo atribuible a un único parámetro/regla con vecindario positivo → `CLONAR`.
  3. Muestra insuficiente o estrés no superado → `PAUSAR`.
  4. Mejora con un único cambio identificable → `CLONAR`.
  5. Todo `pass` → `APROBAR`.
- Todo con motivos y citas (`archivo:línea` o `exp-id#campo`). Se registra en `experiments/<exp-id>/audit.json` (con `expIds` de todos los runs) y en la sección 4 del reporte semanal.
- **Poderes**: `APROBAR` → el Ejecutor actualiza `level/state`; `PAUSAR` → `state: "pausada"`, sin promover ni seguir demo; el Estratega puede proponer versión nueva; solo Teachme exime por escrito (y no promueve); `CLONAR` → el Estratega crea hijo N1 con un único cambio y linaje, el padre queda igual; `RECHAZAR` → hipótesis a descartadas, sin más runs de esa versión; solo Teachme reabre.

### 4.5 Matriz de validación (embudo N1 → N2 → N3)

**Niveles**: **N1** estudio (idea en papel + código compilable); **N2** candidata (backtest IS/OOS validado por el Auditor); **N3** demo en papel congelada (forward en el tiempo, nunca dinero real).

| Requisito | N1 — estudio | N2 — candidata | N3 — demo congelada |
|---|---|---|---|
| Hipótesis y papel | Hipótesis falsable registrada; reglas sin ambigüedad | Igual | Igual |
| Código y versión | Compilable; `strategy.json` + CHANGELOG | + hash de código | + congelado: fecha, hashes, `oosEnd`; código/params intactos |
| Mercado y política | Spot long/flat; sin cortos/funding/margen | Igual | Igual |
| Riesgo | Preflight OK: stop obligatorio anclado a la entrada, riesgo ≤ 2 %/op (1 % por defecto), ruina ≤ 20 %, costes no nulos | Igual; informe dual (con/sin enfriamiento y ruina); si > 20 % de trades con `sizedDown` → «no evaluable a tamaño real» | Igual |
| Datos | Dataset congelado con sha256; `quality` sin huecos prohibidos; vela en curso excluida | Igual | Dataset forward congelado al inicio |
| Partición | IS/OOS 70/30 definido y OOS congelado | IS/OOS 70/30 (OOS ≥ 25 %); OOS tocado una sola vez | Backtest sombra del mismo periodo forward |
| Muestra mínima | ≥ 10 trades cerrados o etiqueta «muestra insuficiente»; nunca «rentable» | Diario: IS ≥ 30 / OOS ≥ 10. Intradía: IS ≥ 100 / OOS ≥ 30. Por debajo → «insuficiente», no sale de N1. Aviso «muestra corta» si OOS < 20 diario / < 50 intradía | ≥ 4 semanas o ≥ 20 sesiones y ≥ 5 trades forward (< 10 → «APROBAR CON RESERVA»); 4 reportes semanales |
| Rentabilidad | — | PF IS ≥ 1,30; PF OOS ≥ 1,20 y ≥ 0,7 × PF IS; neto OOS > 0; expectancy > 0 tras costes | Neto y PF forward ≥ 1,0 |
| Riesgo de caída | — | MaxDD pico-valle ≤ 25 % en IS y OOS | DD forward ≤ 1,25 × DD OOS y ≤ 25 % absoluto |
| Costes | Comisión ≥ 5 bps/pata + half-spread 1 bp + slippage ≥ 2 bps | + Costes × 2: neto OOS > 0 y PF ≥ 1,0 | Igual |
| B&H neto | Se publica | Comparado con B&H neto del mismo tramo: si gana menos y no tiene menor MaxDD → falla; si gana menos con menor MaxDD → lo valora el Auditor | Igual |
| Concentración y robustez | — | Neto ex-top-3 > 0; top-5 ≤ 60 % del bruto; ≥ 2 de 3 tercios IS positivos; ambas mitades OOS ≥ 0; vecinos ±20 %: ≥ 70 % con PF > 1,1 y sin acantilado; ≤ 4 parámetros | PF forward ≥ 0,5 × PF OOS (sombra) |
| Sharpe | — | OOS > 0,5 solo informativo | — |
| Auditor | — | Veredicto `APROBAR` | Veredicto `APROBAR` |

**Pausar una estrategia** (en demo o en curso): cambio de código o parámetros (pasa a versión nueva); DD forward > 1,25 × DD OOS o > 25 %; PF móvil de 20 trades < 1,0; 2 periodos de 4 semanas perdedores seguidos; divergencia con re-backtest sin causa; hash del dataset cambiado; 30 días sin datos ni reporte.

**Clonar («gemelo»)**: veredicto `CLONAR` o solicitud aprobada; **exactamente 1 cambio** (parámetro o regla); hijo N1 con `family` y `lineage` (padre, versión, exp-id, cambio y motivo); máximo 2 clones activos por padre y 3 runs por mutación.

**Promover**: solo el Auditor concede el nivel (`levelGranted`) con `audit.json`; el Ejecutor actualiza `strategy.json` y la nota 01.

---

## 5. UX educativa y control de riesgo (D)

### 5.1 Sincronización de las 4 piezas

Una sola fuente de verdad para el tiempo: `LabReplay { cursor, status: "config" | "pausa" | "reproduciendo" | "fin" | "detenido", speed }`. Todo lo demás es derivado o inmutable.

| Estado | Naturaleza | Quién lo cambia |
|---|---|---|
| `LabExperiment` (símbolo, intervalo, tramo, estrategia, params, capital, costes, stop, riesgo, ruina) | Configuración local | Formulario «Nuevo experimento» |
| `LabRun` (velas, `eventsByBar`, fills, trades, equity, stats, presupuesto de riesgo) | Inmutable, calculado una vez en el Worker | Motor al validar |
| `LabReplay` | Único estado vivo | Reproductor |
| Vista (gráfico, consola, telemetría) | Derivada `f(LabRun, cursor)` | Nadie la guarda |

Cada vela produce un `LabStep(i)` con eventos tipados: `señal`, `orden_pendiente`, `entrada`, `stop_movido`, `salida(stop | safety_stop | objetivo | trail | señal | fin)`, `pausa_racha`, `ruina`. Un tick del reproductor solo avanza `cursor`: velas `[0..cursor]` al gráfico, marcadores/fills con `index ≤ cursor`, telemetría en `cursor`, consola con eventos hasta `cursor` (el nuevo expandido, los demás colapsados). Saltar o retroceder no recalcula nada.

### 5.2 Gráfico Sandbox

- Se reutiliza `PriceChart` con una `ChartResponse` cuyo `candles` es el prefijo hasta `cursor`: las velas futuras **no existen** en los datos (no se pueden arrastrar, hacer zoom ni leer).
- `viewKey` fija para conservar el zoom; los marcadores de entrada/salida reutilizan el contrato `C/V` de `PriceChart.tsx:1487-1534`.
- Marca de agua fija «LABORATORIO · DEMO». Líneas de entrada, stop y objetivo: añadir `setPriceLines` a `PriceChartHandle` (`PriceChart.tsx:114-129`), cambio pequeño y opcional.
- Cabecera del gráfico: «Datos hasta 12 mar 2025, 15:30 · 143/520 velas · 377 velas futuras ocultas».
- El tramo OOS se muestra con candado y hash del experimento; al revelarlo queda la marca permanente «OOS contaminado, no reutilizable».

### 5.3 Consola de Decisiones paso a paso

Una tarjeta por evento, con estados `pendiente`, `actual` (resaltada) y `pasada` (resumen). Ejemplos de texto:

- **Señal**: «Regla cumplida: EMA(20) cruzó por encima de EMA(50). Cierre 101,30 · EMA 101,20 > 100,80. Se enviará una orden simulada de compra».
- **Entrada**: «Compra simulada de 0,74 u. a 101,45 en la apertura siguiente. Comisión 0,05 % = 0,38 $. Stop en 99,10: si se toca, la pérdida máxima es 1,74 $ (1,00 % de la cuenta)».
- **Salida**: «Salida por stop a 99,05. Comisión 0,29 $. Resultado −1,77 $ (−1,01 %). Pérdida 1,0 R. Duración 6 velas».
- **Aviso de riesgo**: «Tamaño limitado por riesgo: 1,0 % → 0,8 % (tope de seguridad)».
- **Sin acción**: «Sin regla cumplida. Precio 100,90».
- Para scripts wrun arbitrarios el motor solo conoce hechos del bróker y la tarjeta dirá «La estrategia envió una orden simulada de venta», sin inventar razones. El «por qué» exacto se redacta para las plantillas del laboratorio (metadatos de regla + valores de parámetros).

### 5.4 Telemetría (el riesgo antes que el premio)

Orden fijo: «Capital simulado 10 000 $» → «Riesgo máx. por operación 100 $ (1 %)» → «Pérdida máxima del experimento 1 000 $ (10 %)» → «Pérdida/PnL −120 $ (−1,20 %)» → «Drawdown −3,2 % (máx. −7,8 %)» → «Racha 2 pérdidas (−240 $)» → «Operaciones 5 · 2 ganadas / 3 perdidas» → «Comisiones 18 $» → «Posición: largo 0,50 u. a 101,20 · stop 99,60». Números tabulares alineados a la derecha, `text-down` para pérdidas, curva de capital SVG del estilo de `ChartViewer.tsx:3731-3874`.

### 5.5 Reproductor vela a vela

- Controles: play/pausa (Espacio), paso ±1 vela (←/→), velocidad 0,5× / 1× / 2× / 4× / 8× (1× ≈ 2 velas/s), «Siguiente operación» (salta al siguiente fill de entrada), «Rebobinar», barra de progreso con contador de vela (arrastrable: es investigación).
- Estado visible: «Pausa · vela 143 cerrada · siguiente 144 a la apertura». Al final: «Fin de los datos · 520/520 velas».
- No hay velas futuras difuminadas: no están.

### 5.6 Bloqueos técnicos y salvaguardas

**De motor**:
- El `LabRun` no se crea si falla el preflight: sin stop, stop del lado equivocado, riesgo > 2 % por operación, ruina > 20 %, capital ≤ 0.
- Capa de riesgo (`src/lib/lab/risk.ts`), pura y probada: stop protector obligatorio por operación (% o ATR×k), el más cercano entre el de la estrategia y el de seguridad (solo se estrecha, anclado a la entrada); tamaño = mín(estrategia, riesgo/presupuesto/distancia al stop), sin apalancamiento; ruina = `maxDrawdownPercent` forzado y acotado con cierre en apertura siguiente; enfriamiento de N velas tras 2–3 pérdidas seguidas; costes mínimos no nulos; regla pesimista stop-antes-que-objetivo.
- Salida por stop de seguridad etiquetada `safety_stop`; flag `sizedDown` por trade si la capa recorta tamaño; si > 20 % de trades quedan limitados, el Auditor no evalúa N2 «a tamaño real».
- Sin claves ni endpoint de órdenes: el backend solo tiene datos públicos, sync, webhook y actualización.

**De datos**:
- Almacén propio fuera de `AppStateData` y de `settings`; prefijo `lab_`; registro con `sandbox: true`, `accountId: "demo-lab"`; exportar JSON local sí, nube no.
- Prueba-invariante: ningún id `lab_*` aparece en `AppStateData` ni en un `SyncRow`; `src/lib/lab/*` no importa `trading.ts`, `sync.ts` ni `accounts.ts`; no llama a `placeOrder`.

**De UI**:
- Insignia permanente «DEMO · SIMULACIÓN» en cabecera, marca de agua y diálogo de inicio: «Estás en un laboratorio: ninguna orden sale a un mercado real ni se usa dinero real».
- Léxico: «simular», «pérdida máxima», «resultado de la simulación»; prohibido «invertir», «ganar», «rentabilidad».
- Antes de arrancar: pantalla «Antes de empezar» con el riesgo y la pérdida máxima; los resultados históricos solo se ven después de ejecutar; pérdidas antes que ganancias en tarjetas y tablas.
- Confirmación explícita: «Entiendo que es una simulación y que puedo perder el capital simulado».
- Avisos no descartables: «Tamaño limitado por riesgo: 1,0 % → 0,8 % (tope)» en cada trade afectado y contador en métricas; si seguridad sustituye el stop, mostrar ambos.
- En móvil: pestañas Gráfico / Decisiones / Métricas.

### 5.7 Layout de la vista v1

Vista a pantalla completa hermana de `viewerOpen` (`src/App.tsx:1253-1273`), abierta desde un botón «Laboratorio» en `TitleBar` (junto a `onOpenResearch`, `App.tsx:1239`) y una acción en `CommandPalette.tsx`. No se toca `ChartViewer.tsx`.

- **Cabecera**: Volver · «Laboratorio» · badge DEMO · activo/intervalo · «Nuevo experimento».
- **Columna izquierda (300 px)**: «Experimento» (plantilla de `WRUN_CATALOG`, parámetros, costes, stop %/ATR, riesgo, ruina) y «Tu riesgo» (máximo por operación y pérdida máxima); en marcha se colapsa a resumen.
- **Centro**: `PriceChart` (flex) → barra del reproductor (48 px) → «Consola de decisiones» (~220 px, scroll, estilo lista de `ChartViewer.tsx:3878-3945`).
- **Derecha (300 px)**: telemetría (patrón del aside de métricas, `ChartViewer.tsx:2513-2530`).
- **Diálogo «Nuevo experimento»**: pasos Estrategia y datos (dataset del registro + sincronizar) → Riesgo obligatorio → Antes de empezar, con `Dialog`, `Tabs`, `Button`, `Badge` existentes.
- Estilo: paneles `#12141A`, fondo `#0A0B0F`, `up`/`down` solo para resultados, ámbar/neutro para riesgo, `.num` en todas las cifras.
- Archivos nuevos previstos: `src/lib/lab/{model,engine,risk,replay,storage}.ts`, `src/components/lab/{LabView,LabChart,LabTelemetry,ReplayBar,DecisionConsole,LabSetupDialog}.tsx`.

---

## 6. Hoja de ruta por fases

### Fase 0 — Cimientos del repo (medio día)
- Crear `wattatrading/lab/` con el árbol de §4.1, las 4 Notas Maestras (esqueleto), `rulesets/lab-rules-v1.json`, plantillas, `.gitignore` (`cache/`) y `README.md`.
- Añadir `"ignorePatterns": ["lab/**"]` a `.oxlintrc.json` y la sección «Laboratorio» en el README de la app cuando toque.
- **Hecho cuando**: lint y typecheck actuales siguen en verde y `lab/` no puede entrar en la sync ni en `userdata.json`.

### Fase 1 — Núcleo de simulación y datos (1–2 semanas)
- `src/lib/lab/engine/`: núcleo de ejecución (política de llenado, costes, brackets, `exit.qty`), capa de riesgo, contabilidad y métricas del §3; Worker.
- Pruebas de oro + propiedades (librería de tests nueva con `tsx`/`node:test`, devDependency `tsx`).
- Corregir `src/lib/wrun/strategy.ts` (salidas en vela de entrada, `exit.qty`, inversión conserva stop, drawdown relativo) + pruebas de paridad con el núcleo.
- Rust: `lab_history_sync` / `lab_history_read`, NDJSON + `meta.json`, sha256, calidad, vela cerrada, evento de progreso.
- Runner headless `scripts/lab-run.mjs` → `lab/experiments/<id>/{experiment.json, trades.json}` + `lab/cache/runs/...`.
- 3 plantillas reformuladas en `lab/strategies/`.
- Medición de memoria: run de 9 000 velas con pico del laboratorio < 30 MB sobre la línea base, documentada en el reporte de fase.
- **Hecho cuando**: un run por CLI produce artefactos deterministas (mismo `inputHash` → mismo resultado), pasan las pruebas de oro y las de paridad, la medición de memoria entra en presupuesto, los tests Rust actuales siguen en verde y la app compila y pasa lint.

### Fase 2 — Vista Laboratorio (1–2 semanas)
- `LabView` con `PriceChart` en prefijo, marca de agua DEMO, reproductor, consola, telemetría y diálogo «Nuevo experimento».
- `setPriceLines` en `PriceChartHandle`; OOS con candado; avisos de riesgo; guardado en `lab/experiments` y lectura de `audit.json`.
- Pruebas de invariante de aislamiento (ningún `lab_*` en `AppStateData`/`SyncRow`; `src/lib/lab/*` no importa `trading`/`sync`/`accounts`).
- **Hecho cuando**: comprobado renderizado (preview/navegador) con un experimento de ~520 velas — play/pausa, paso a paso, retroceso, «Siguiente operación», consola y telemetría — y cero subidas a Supabase durante la sesión.

### Fase 3 — Flujo multiagente y Auditor (1 semana)
- Poblar las Notas Maestras y el protocolo del Auditor; primer ciclo real Estratega → Ejecutor → Auditor → reporte semanal sobre una plantilla.
- Herramientas MCP del lab como jobs asíncronos (`wata_lab_run`, `wata_lab_report`).
- Higiene aparte recomendada: excluir `alertChannels` de la sync.
- **Hecho cuando**: el primer `audit.json` y el primer reporte semanal existen y todo sale del runner, no de transcripción a mano.

### Fase 4 — Escalado y demo forward N3 (posterior)
- Subir el tope de 9000 velas para el lab con backfill paginado; evaluar SQLite si hay muchas series o > 100 MB.
- Si se cumple el disparador de §2.6 (> 100 000 velas, barridos masivos o ejecuciones multiagente en paralelo), mover el bucle del motor a Rust detrás del mismo contrato `run.request → LabRun`.
- Seguimiento de estrategias N3 (demo forward congelada) y comparador multiagente.
- **Hecho cuando**: un dataset de > 9000 velas se sincroniza paginado y el backtest lo usa con hash verificado.

---

## 7. Desacuerdos entre roles y resolución

| Tema | Posturas | Resolución |
|---|---|---|
| Motor | A: núcleo nuevo en Worker. D: envolver el mismo `StrategyBroker`. | Híbrido: núcleo nuevo en Worker; `StrategyBroker` como mecánica; contabilidad única desde `fills[]`; pruebas de paridad. Los dos cedieron. |
| Caché de velas | A: `app_data_dir` NDJSON. C: `lab/cache` CSV con sha256. D: localStorage/lab.json. | `app_data_dir/lab/history` en NDJSON; `lab/cache/` solo para salidas del runner (gitignored); `localStorage` solo para preferencias de UI. C y D cedieron; A aceptó CSV solo como export. |
| Formato de intercambio | A propuso CSV en el debate; C/D querían NDJSON. | NDJSON canónico de velas cerradas, UTC segundos, + `data/registry.json` con sha256 como índice. |
| Umbral de trades | B: ≥ 30 por tramo. C: diario IS ≥ 30 / OOS ≥ 10; intradía IS ≥ 100 / OOS ≥ 30. D: por debajo es «insuficiente». | Umbrales de C; B cedió con aviso «muestra corta»; por debajo del umbral no se sale de N1. |
| Nº máximo de parámetros | B: ≤ 4. C: ≤ 4 (y ≤ 5 en el debate). | ≤ 4. |
| Tope de 9000 velas | B: paginación > 9000 probada en v1. A/C: v1 con tope. | v1 respeta el tope (1h/4h/1d para N2); paginación en Fase 4. Desacuerdo residual, ver §8. |
| Runner headless | C: imprescindible en v1. A: MCP como jobs async. | Runner en Fase 1 con `tsx`; MCP en Fase 3. |
| Notas Maestras | D: «sin `.md` nuevos». C: las 4 notas son requisito. | D aclaró que se refería a documentación de la app; las notas de `lab/notes/` son contenido de la misión. |
| N3 con pocos trades | B: con < 10 trades, «APROBAR CON RESERVA» y no pleno. | Adoptado. |
| Costes | B: taker 5 bps + half-spread 1 bp + slippage 2 bps. C: comisión ≥ 0,05 %/pata y slippage ≥ 2 bps. | Mínimos de B. |

---

## 8. Riesgos, puntos débiles y lo no verificado

- **Tope de 9000 velas**: en 15m solo hay ~94 días; N2 en tendencia exigirá 1h/4h/1d o la paginación de Fase 4. Es el desacuerdo residual entre B y A/C.
- **Worker e IPC binario en WebView2**: no verificado en esta app; hay que probarlo al inicio de Fase 1.
- **`PriceChart` con velas prefijo que crecen/decrecen** (mismo `viewKey`, `setData` y restauración de rango): no verificado; riesgo visual de Fase 2.
- **`tsx`/`jiti` con Node 24 y `namespace` de `kit.ts`**: no probado; alternativa = bundle SSR de Vite.
- **Comportamiento real de los proveedores**: si devuelven la vela abierta y cómo tratan huecos/ajustes (Yahoo `adjClose`, splits); el defecto de vela en curso está confirmado por lectura, no en vivo.
- **`oxlint` con `ignorePatterns`**: sintaxis por confirmar en la versión instalada.
- **Expectativas de rentabilidad**: el embudo N2/N3 no promete ganancias; la mayoría de las estrategias morirá en N1/N2 y eso es el resultado esperado.
- **Sin ejecución**: no se ha corrido la app, ni benchmarks de rendimiento, ni compilación Android de `rusqlite` (solo relevante para el escalado SQLite).
- **Doble contabilidad**: el mayor riesgo técnico es mantener `StrategyBroker` y el núcleo del lab divergiendo; las pruebas de paridad en Fase 1 son la mitigación y deben ser bloqueantes de fase.

---

*Documento de diseño. Aprobado por Teachme → se ejecuta en el orden de §6. Ningún archivo de código de producción se ha tocado todavía.*
