# 02 · Datos y metodología

Nota Maestra del Auditor y del Agente de Datos. Fija cómo se construye el dato, cómo se parte, cómo se cuentan los costes y qué métricas se publican. Los umbrales numéricos viven en `rulesets/lab-rules-v1.json`.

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
- **`tradesSizedDown`**: número de trades cuyo tamaño recortó la capa de riesgo/seguridad. Si > 20 % de los trades → «no evaluable a tamaño real»; el aviso se refleja en `metrics.warnings` y en `flags` (`sizedDown`).
- **Flags**: `sizedDown`, `pf_infinite`, `insufficient_sample`, `short_sample`, `position_open_at_end`.
- **`exitReason`**: `stop | safety_stop | target | trail | signal | end`; `safety_stop` cuenta como pérdida real.

## Convenciones de ids

- `strategy-id`: kebab-case estable (`cruce-emas-2atr`).
- `exp-id`: `<strategy-id>-v<version>-<kind>-<hash12(inputs canónicos)>`; mismo input → mismo id.
- `audit-id`: `aud-<expId>-<n>`.
- `datasetId`: ver «Regla de hash»; en `registry.json`.

## Catálogo de datasets

Los datasets vigentes se consultan en `lab/data/registry.json` (vacío en el esqueleto de Fase 0; se puebla al sincronizar velas con `lab_history_sync`).
