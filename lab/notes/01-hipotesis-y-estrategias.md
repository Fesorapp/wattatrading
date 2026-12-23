# 01 · Hipótesis y estrategias

Nota Maestra del Estratega. Una hipótesis registrada aquí es **texto inmutable**: no se reescribe aunque falle. Corregir o cambiar de idea = registrar una hipótesis nueva o un clon con un único cambio.

## Reglas de registro

- **Una hipótesis = una idea falsable**: tesis, mecanismo, mercado/horizonte y predicción numérica que pueda resultar falsa.
- **Un clon = exactamente un cambio** (un parámetro o una regla), con `family` y `lineage` (padre, versión, `exp-id`, cambio y motivo). Máximo 2 clones activos por padre y 3 runs por mutación.
- **Máximo 4 parámetros** por estrategia.
- **Una hipótesis fallida no se reescribe**: se marca como descartada y, si hay algo que rescatar, se registra otra hipótesis o un clon.
- Una estrategia no se considera «rentable» en N1: con < 10 operaciones cerradas se etiqueta «muestra insuficiente».
- Mercado v1: spot long/flat; sin cortos, funding, margen ni apalancamiento.

## Índice de estrategias

| `strategy-id` | Nombre | Versión | Nivel | Estado | Linaje | Último veredicto |
|---|---|---|---|---|---|---|
| `cruce-emas-2atr` | Cruce de EMAs con stop ATR | 0.1.0 | N1 | borrador | raíz | — |
| `rsi-reversion` | Reversión RSI con stop fijo | 0.1.0 | N1 | borrador | raíz | — |
| `donchian-ruptura` | Ruptura Donchian con trailing ATR | 0.1.0 | N1 | borrador | raíz | — |

(El detalle vive en `strategies/<strategy-id>/strategy.json`; esta tabla es el índice de lectura.)

## Hipótesis registradas

### H-001 · Continuación de tendencia tras cruce de EMAs

- **Familia**: tendencia / cruce de medias (`cruce-emas`).
- **Tesis**: «Tras el cruce de la EMA rápida sobre la lenta, la tendencia suele continuar.»
- **Mecanismo**: el cruce al alza de medias exponenciales captura un cambio de impulso; si los compradores mantienen el control, el precio tiende a extenderse más allá del ruido de corto plazo. Un trend-following tendrá win rate bajo y dependerá de pocas operaciones grandes.
- **Mercado / horizonte**: cripto spot (BTCUSDT), velas de 1h (N2) y 1d para contrastar; horizonte de días a semanas.
- **Reglas**: EMA rápida 20 y lenta 50; entra en `Cross(EMA20, EMA50) == 1`; sale en `Cross(EMA50, EMA20) == 1` o por stop; stop inicial = entrada − 2×ATR(14), anclado a la entrada; sin cortos.
- **Parámetros (3)**: `rapida = 20`, `lenta = 50`, `stopAtr = 2.0`.
- **Predicción falsable**: con costes 5/1/2 bps y sizing por riesgo al 1 %, el tramo OOS de BTCUSDT 1h debe dar PF OOS ≥ 1,20 (y ≥ 0,7 × PF IS), neto OOS > 0 y MaxDD ≤ 25 %. Si el OOS da PF < 1,20 o neto ≤ 0, la hipótesis queda falsada para esa versión.
- **`registeredAt`**: 2026-12-22.
- **Estado**: registrada, pendiente de ejecutar.
- **Estrategia**: `cruce-emas-2atr` (v0.1.0).

### H-002 · Rebote tras sobreventa extrema (RSI 14)

- **Familia**: reversión a la media (`rsi-reversion`).
- **Tesis**: «Una sobreventa extrema (RSI < 30) suele rebotar hacia la media.»
- **Mecanismo**: tras una caída abrupta, el exceso de venta se agota y el precio vuelve hacia su media de corto plazo; el RSI bajo marca ese agotamiento. Contra-tendencia: win rate alto pero expectancy frágil («cuchillo cayendo»).
- **Mercado / horizonte**: cripto spot (BTCUSDT), velas de 1h; horizonte de horas a pocos días.
- **Reglas**: RSI 14; entra en `Cross(RSI, 30) == 1`; sale al recuperar RSI 55, por stop o al cumplir 20 velas; stop del 4 % anclado a la entrada (`entrada × 0,96`); máximo 20 velas en posición; sin cortos.
- **Parámetros (4)**: `rsiPeriodo = 14`, `sobreventa = 30`, `salida = 55`, `stopPct = 4.0` (ventana máxima de 20 velas fija por regla).
- **Predicción falsable**: con costes 5/1/2 bps y sizing por riesgo al 1 %, el OOS de BTCUSDT 1h debe dar PF OOS ≥ 1,20 y expectancy R > 0 tras costes. Si el rebote no supera los costes (PF OOS < 1,20 o expectancy ≤ 0), la hipótesis queda falsada.
- **`registeredAt`**: 2026-12-22.
- **Estado**: registrada, pendiente de ejecutar.
- **Estrategia**: `rsi-reversion` (v0.1.0).

### H-003 · Continuación tras ruptura del máximo de 20 velas

- **Familia**: ruptura / breakout (`donchian-ruptura`).
- **Tesis**: «Romper el máximo de 20 velas señala continuación.»
- **Mecanismo**: el máximo reciente actúa como nivel de oferta; superarlo con cierre implica que esa oferta se absorbió y abre espacio a nuevos compradores. Aprende breakouts, falsos rompimientos y por qué el stop inicial no se recalcula con cada cierre (solo lo mueve el trailing explícito).
- **Mercado / horizonte**: cripto spot (BTCUSDT), velas de 1h y 1d; horizonte de días.
- **Reglas**: canal Donchian de 20; entra long cuando el cierre supera el `High(20)` previo; salida por `close < Low(10)`; stop inicial = entrada − 2×ATR(14) anclado a la entrada; trailing 2×ATR explícito; sin cortos.
- **Parámetros (4)**: `canal = 20`, `salidaCanal = 10`, `atrPeriodo = 14`, `atrMult = 2.0`.
- **Predicción falsable**: con costes 5/1/2 bps y sizing por riesgo al 1 %, el OOS de BTCUSDT 1h debe dar PF OOS ≥ 1,20, ≥ 2 de 3 tercios IS positivos y vecindario ±20 % sin acantilado. Si el OOS da PF < 1,20 o el resultado depende de una sola ruptura (neto sin las 3 mejores ≤ 0), la hipótesis queda falsada.
- **`registeredAt`**: 2026-12-22.
- **Estado**: registrada, pendiente de ejecutar.
- **Estrategia**: `donchian-ruptura` (v0.1.0).

## Hipótesis descartadas

_Ninguna todavía._

## Árbol de linaje

```text
cruce-emas-2atr (raíz)
rsi-reversion (raíz)
donchian-ruptura (raíz)
```

## Próximos experimentos

1. Preflight de H-001/H-002/H-003 (N1): comprobar código compilable, stop de seguridad, riesgo ≤ 2 % y costes no nulos.
2. Run IS de las tres plantillas y, solo si pasan muestra mínima, congelar y revelar el OOS una única vez.
3. Auditoría N1 → N2 de la primera candidata que cumpla los umbrales de `rulesets/lab-rules-v1.json`.
