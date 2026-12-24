# 02 · Datos y metodología

Nota Maestra del Auditor y del Agente de Datos. Fija cómo se construye el dato, cómo se parte, cómo se cuentan los costes y qué métricas se publican. Los umbrales cripto v1 viven en `rulesets/lab-rules-v1.json`; los añadidos de cortos y forex viven en `rulesets/lab-rules-v2.json`; la cuenta realista de 100 $, el margen forex y la corrección USDJPY viven en `rulesets/lab-rules-v3.json`.

## Dato OHLCV canónico

Vela en **segundos Unix UTC**, hora de apertura, alineada al intervalo:

```json
{ "time": 1732104000, "open": 91250.5, "high": 91310.0, "low": 91180.0, "close": 91290.2, "volume": 12.47 }
```

- `time`: entero en segundos UTC (rechazar > 1e11: serían milisegundos).
- OHLC finitos y > 0; `high ≥ max(open, close)`, `low ≤ min(open, close)`, `high ≥ low`; `volume` finito ≥ 0 (base).
- Instrumento: `exchange` ∈ `binance | binance_futures | coinbase | bybit | yahoo`; `symbol` crudo en mayúsculas (`BTCUSDT`, `BTC-USD`); `interval` ∈ `1m | 5m | 15m | 30m | 60m | 1d | 1wk | 1mo`; `kind: spot | perp | equity`.
- **Velas cerradas**: solo `time + step ≤ cutoffAt` (`lastBarClosed: true` obligatorio). La vela en curso se excluye siempre.
- Almacén local: NDJSON por serie en `%APPDATA%\com.wattatrading.desktop\lab\history\<exchange>\<symbol>\<interval>.ndjson` + `meta.json` (`firstTime`, `lastTime`, `count`, `source`, `updatedAt`, `sha256`). Una vela cerrada por línea.
- Índice versionado: `lab/data/registry.json` (`schemaVersion`, `datasets[]` con `id`, `exchange`, `symbol`, `interval`, `kind`, `from`, `to`, `bars`, `first`, `last`, `sha256`, `source`, `fetchedAt`, `quality`).

### Regla de hash

- `datasetId = sha256(fuente|exchange|symbol|interval|from|to|sha256(líneas canónicas))`.
- `sha256` de las líneas canónicas del NDJSON (claves ordenadas, sin espacios, LF, UTF-8).
- El runner verifica el `sha256` del dataset contra el registro y **aborta si no coincide**.
- Canonicalización de inputs: JSON con claves ordenadas, sin espacios, LF, UTF-8; `params` siempre materializados; hash del código normalizado. Mismos inputs → mismo `exp-id` y mismo resultado.

## Calidad del dataset

- **Huecos**: en cripto 24/7, `t[i+1] − t[i] != step` es hueco **no permitido** (`gapsPolicy: "reject"`): se rechaza el dataset o se trocea. En renta variable se permiten fines de semana/festivos y se marca sesión. Nunca se rellenan precios sintéticos ni `forward-fill` para señales.
- **Duplicados**, barras no monótonas u OHLC inválido: se descartan y se cuentan en `quality` (`gaps`, `duplicates`, `dropped`).
- **Mínimos**: dataset ≥ `max(500, warmup + 100)` velas y ≥ 200 velas por tramo; `quality` sin huecos prohibidos.
- El dato congelado se registra con su `sha256`; si el hash cambia, la estrategia se pausa y se audita.

## Partición IS/OOS

- **Split cronológico 70/30**: IS = primeras 70 % de las velas; OOS = últimas 30 %. Sin barajar. El OOS debe ser **≥ 25 % del histórico**.
- **OOS congelado**: antes de mirarlo se fijan `inputHash`, `datasetHash` y `frozenAt`. Al evaluarlo se escribe `oosRevealedAt`.
- **El OOS se toca una sola vez**: un segundo OOS ya no es OOS y se registra en `trials`. Prohibido re-optimizar tras ver el OOS.
- **Warmup del OOS**: los indicadores del OOS se alimentan con velas previas (histórico del IS), pero la partición arranca **sin posiciones heredadas**; en `experiment.json`, `partition.warmupBars` (p. ej. periodo lento + 10) lo declara.
- **Causalidad**: señal en cierre de vela `t` → llenado en apertura de `t+1` (`fillTiming: "next_open"`). En la misma vela, si stop y objetivo coinciden, gana el stop (salida pesimista). Un hueco a través del stop llena a la apertura.
- Sin optimización en N1/N2; walk-forward opcional en fases posteriores.

## Costes (obligatorios, nunca 0 por defecto)

| Concepto | v1 |
|---|---|
| Comisión taker por lado | 5 bps (0,05 %) sobre nocional |
| Half-spread | 1 bp sumado al taker |
| Slippage a mercado | 2 bps por lado |
| Maker | 2 bps solo en limitadas que el precio atraviesa y sin slippage |
| Prueba de estrés | Costes × 2: neto OOS > 0 y PF ≥ 1,0 |

Coste típico ida y vuelta: 16–25 bps, visible en la ficha de cada operación. **Funding**: no aplica en v1 (solo spot long/flat; prohibido simular perpetuos).

## Límites de datos v1

- Solo **spot**, solo **largo/flat**: sin cortos, sin funding, sin margen ni apalancamiento.
- Solo **Binance y Bybit** como fuentes spot principales.
- Tope de **9000 velas por dataset** (≈ 93,75 días en 15m, 375 días en 1h, ~24,6 años en 1d). Por eso N2 en tendencia se hace sobre 1h/4h/1d; 15m queda limitado a ~94 días. El backfill paginado es Fase 4.
- Sin vela en curso; sin relleno sintético de huecos.

## Añadidos v2 (`lab-rules-v2`): forex, cortos y ejecución editable

- **Perfiles de ejecución**: cada plantilla define riesgo, lado permitido (`long`, `short`, `both`), modo de stop (`pct`, `atr`, `price`) y costes; el usuario puede editar esos campos en Ejecución y quedan guardados en el expediente del experimento. Los costes siguen siendo obligatorios y mayores que cero.
- **Cripto**: las tres plantillas v1 mantienen 5/1/2 bps, riesgo 1 % y solo largo por defecto.
- **Forex USDJPY**: fuente Candl Replay (`/api/export`, CSV 5M UTC en tramos anuales), rango de prueba 2022-01-01 → 2026-11-12. Sin ticks ni spread variable por minuto.
- **Huecos de sesión**: en forex se permiten huecos de rollover diario (~20:55–23:00 UTC), fin de semana (viernes ~20:55 → domingo ~21:00–22:15 UTC) y festivos de mercado; un hueco intradía no justificable se cuenta como hueco prohibido y rechaza el dataset.
- **Stop en precio**: el stop de seguridad en modo `price` se ancla a la entrada (`entrada ± valor` según lado); en USDJPY 15 pips = 0,15. El tamaño por riesgo usa esa distancia y el stop se evalúa con el alto/bajo de cada vela en sentido pesimista.
- **Costes en pips**: el spread y el deslizamiento en pips se aplican como distancia absoluta de precio en cada pata; para el B&H neto se convierten a bps con la apertura de la primera vela del tramo.
- **Tope de velas**: v2 admite hasta 500.000 velas por dataset para cubrir ~5 años de 5M (~350.000 velas).
- **Sin apalancamiento (v2, histórico)**: el tamaño de una operación no puede superar el capital disponible (`capital / precio`). En USDJPY con stop de 15 pips y riesgo 0,5 %, ese tope limita el corto a ~100 unidades (riesgo efectivo ~0,15 %) y marca `sizedDown` en todas las operaciones; el R y la expectancy de la estrategia no se ven afectados.
- **Uso personal**: el CSV de Candl Replay se guarda solo en este equipo y no se redistribuye.

## Añadidos v3 (`lab-rules-v3`, motor `0.3.0`): cuenta realista de 100 $ y corrección USDJPY

- **Capital inicial**: 100 $ por defecto y editable (10–1.000.000 $) en todas las plantillas; se guarda en el experimento.
- **Forex con margen**: solo en plantillas forex con contrato (USDJPY: 100.000 USD por lote). Apalancamiento editable 1–500 (base 1:100), lote mínimo y paso 0,01, lote máximo 1,0 y margen máximo del 30 % del margen libre por operación. Si el riesgo no llega al lote mínimo o el margen no cabe, la entrada se salta; el lote se redondea a la baja. `sizedDown` solo marca el recorte por lote máximo (forex) o capital (spot), no el redondeo.
- **P&L en USD**: USDJPY cotiza en yenes; el P&L realizado y abierto se divide por el precio actual para expresarlo en dólares. Riesgo, comisiones y costes se convierten igual. El motor 0.2.0 no lo hacía: PF, R y expectancy eran válidos, pero neto % e importes USD no.
- **Spot cripto**: sin margen ni apalancamiento; la cantidad sigue limitada al capital.
- **Perfil micro operable (decisión de Teachme, 2026-12-24)**: con 100 $, riesgo 1,5 %, apalancamiento 1:100, lote 0,01–1,0 y margen máximo 30 %. Con riesgo 0,5 % el lote mínimo de 0,01 no se alcanza y no habría operaciones.

## Métricas y fórmulas clave

- **PnL neto** = Σ `pnl_i` de operaciones cerradas, neto de comisión, spread y slippage.
- **Retorno %** = `(equity_N / equity_0 − 1) × 100`.
- **Profit Factor** = `Σ ganancias / |Σ pérdidas|` (cerradas netas; `null` + flag `pf_infinite` si no hay pérdidas).
- **Max Drawdown %** = `max_t (1 − equity_t / peak_t) × 100`, con `peak_t = max_{s≤t} equity_s`; pico a valle sobre la equity marcada al cierre de cada vela, **sin reiniciar el pico**. Absoluto = `max_t (peak_t − equity_t)`.
- **Expectancy** = `PnL_neto / n_trades` = `winRate × avgWin − (1 − winRate) × |avgLoss|`.
- **Expectancy R** = media de `pnl_i / riesgo_inicial_i`, con `riesgo_inicial = qty × |entrada − stop|`.
- **Win rate** = `wins / n × 100` (`pnl > 0` gana, `< 0` pierde, `= 0` breakeven).
- **Trades** = ciclos de posición completa (apertura → cierre total; parciales agrupadas). **Duración media** en barras y horas = `avgDurationBars`, `avgDurationHours`.
- **Exposición** = `exposurePct`: porcentaje de velas con posición abierta.
- **Buy & Hold neto** = compra en la apertura de la primera vela del tramo y venta en el cierre de la última, **con los mismos costes**; se publica bruto y neto (`buyHoldGrossPct`, `buyHoldNetPct`).
- **Sharpe**: informativo (`OOS > 0,5` solo como dato), nunca requisito.
- **`tradesSizedDown`**: número de trades cuyo tamaño recortó la capa de riesgo/seguridad. Si > 20 % de los trades → «no evaluable a tamaño real»; el aviso se refleja en `metrics.warnings` y en `flags` (`sizedDown`). En v3 el redondeo a la baja al lote mínimo no cuenta como `sizedDown`; solo el tope de lote (forex) o de capital (spot).
- **Flags**: `sizedDown`, `pf_infinite`, `insufficient_sample`, `short_sample`, `position_open_at_end`.
- **`exitReason`**: `stop | safety_stop | target | trail | signal | end`; `safety_stop` cuenta como pérdida real.

## Convenciones de ids

- `strategy-id`: kebab-case estable (`cruce-emas-2atr`).
- `exp-id`: `<strategy-id>-v<version>-<kind>-<hash12(inputs canónicos)>`; mismo input → mismo id.
- `audit-id`: `aud-<expId>-<n>`.
- `datasetId`: ver «Regla de hash»; en `registry.json`.

## Catálogo de datasets

Los datasets vigentes se consultan en `lab/data/registry.json` (vacío en el esqueleto de Fase 0; se puebla al sincronizar velas con `lab_history_sync`).

## Motor `0.4.0`: tamaño por margen en cripto y creador local

- **Tamaño por margen (cripto):** `sizing: { type: "margin", capitalPct, leverage }`. El margen comprometido es `capitalPct` % del capital actual (`equity`) y la posición nocional es `margen × leverage`; las unidades son `nocional / precio`; la comisión, el spread y el deslizamiento se aplican sobre el nocional; el efectivo solo baja por comisiones y `equity = efectivo + P&L abierto`. `capitalPct` 1–100, `leverage` entero 1–100; no se combina con `forex` (que sigue con tamaño por riesgo).
- **Liquidación:** si el precio de apertura de una vela ya está más allá de `entrada × (1 − 1/leverage)` (largo) o `entrada × (1 + 1/leverage)` (corto), o si no hay stop de seguridad más cercano y la vela toca ese precio, la posición se liquida (`exitReason: "liquidation"`). Con el stop de seguridad entre la entrada y la liquidación, un movimiento continuo dentro de la vela toca antes el stop.
- **Creador de estrategias local (app):** `src/lib/lab/builder.ts` valida la configuración (entrada RSI o cruce de medias, filtro de tendencia, objetivo por % de precio o % del margen, stop obligatorio, salida por señal, máximo de velas, tamaño por riesgo o por margen, capital y costes), genera el wrun-ts y construye la plantilla. Se guarda en `localStorage` dentro de `wata.lab.ui.v1` y se ejecuta con el mismo motor, split 70/30 y costes que las plantillas; las reglas `lab-rules-v3` siguen vigentes para las plantillas existentes.
- **Estrategia Reversión RSI 10x (BTC/USDT 1D, 24-12-2026):** compra al tocar sobreventa RSI(14) ≤ 30, margen 5 % × 10 (posición 50 %, garantía 5 $), stop 3 % de precio (riesgo ≈ 1,50 $) y objetivo 50 % sobre el margen (+5 % de precio, +2,50 $). Con datos reales de Binance (3.416 velas, IS 2.391 / OOS 1.025) las tres variantes de entrada pierden: al tocar −0,61 %/año IS y −5,47 %/año OOS (PF 0,92 / 0,50); cruce al alza −2,17 %/año IS y +1,70 %/año OOS (PF 0,49 / 1,50); cruce a la baja −0,15 %/año IS y −1,35 %/año OOS (PF 0,96 / 0,66). El acierto (22–28 %) queda por debajo del 37,5 % que exige una relación 5:3 sin costes.
