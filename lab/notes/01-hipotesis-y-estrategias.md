# 01 · Hipótesis y estrategias

Nota Maestra del Estratega. Una hipótesis registrada aquí es **texto inmutable**: no se reescribe aunque falle. Corregir o cambiar de idea = registrar una hipótesis nueva o un clon con un único cambio.

## Reglas de registro

- **Una hipótesis = una idea falsable**: tesis, mecanismo, mercado/horizonte y predicción numérica que pueda resultar falsa.
- **Un clon = exactamente un cambio** (un parámetro o una regla), con `family` y `lineage` (padre, versión, `exp-id`, cambio y motivo). Máximo 2 clones activos por padre y 3 runs por mutación.
- **Máximo 4 parámetros** por estrategia.
- **Una hipótesis fallida no se reescribe**: se marca como descartada y, si hay algo que rescatar, se registra otra hipótesis o un clon.
- Una estrategia no se considera «rentable» en N1: con < 10 operaciones cerradas se etiqueta «muestra insuficiente».
- Mercado v1: spot long/flat; sin cortos, funding, margen ni apalancamiento.
- **v2 (`lab-rules-v2`)**: permite cortos y forex (USDJPY 5M de Candl Replay) con perfiles de ejecución editables por plantilla; los costes siguen siendo obligatorios y no nulos. Las estrategias cripto de v1 conservan su perfil 5/1/2 bps y solo largo.
- **v3 (`lab-rules-v3`, motor `0.3.0`)**: simulación con cuentas realistas de 100 $ editables; en forex añade margen y apalancamiento (1:100 base), lote mínimo/paso 0,01, lote máximo 1,0 y margen máximo del 30 %; corrige la conversión de P&L de USDJPY (yenes → dólares). El spot cripto sigue sin apalancamiento.

## Índice de estrategias

| `strategy-id` | Nombre | Versión | Nivel | Estado | Linaje | Último veredicto |
|---|---|---|---|---|---|---|
| `cruce-emas-2atr` | Cruce de EMAs con stop ATR | 0.1.0 | N1 | borrador | raíz | — |
| `rsi-reversion` | Reversión RSI con stop fijo | 0.1.0 | N1 | borrador | raíz | — |
| `donchian-ruptura` | Ruptura Donchian con trailing ATR | 0.1.0 | N1 | borrador | raíz | — |
| `tokyo-fix-gotobi` | Tokyo Fix USDJPY (Gotobi) | 0.1.0 | N1 | borrador | raíz | — |
| `tokyo-fix-control` | Tokyo Fix USDJPY (Control) | 0.1.0 | N1 | borrador | raíz | — |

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

### H-004 · Reversión del fixing de Tokio en fechas Gotobi (USDJPY)

- **Familia**: anomalía de calendario / fixing de Tokio (`tokio-fix`).
- **Tesis**: «En fechas Gotobi, el flujo de fixing de las 09:55 JST lleva al USDJPY a un extremo de corto plazo que se revierte hacia las 11:00 JST; un corto de 00:55 a 02:00 UTC captura esa reversión.»
- **Mecanismo**: en los días 5, 10, 15, 20, 25, 30 o último del mes abundan los flujos corporativos de exportadores y fondos de pensiones japoneses antes del fixing; tras el fixing, el flujo se agota y el precio tiende a corregir. No se filtra por festivos japoneses y un Gotobi en fin de semana se salta, nunca se traslada.
- **Mercado / horizonte**: forex USDJPY, velas de 5M UTC (Candl Replay), 2022-01-01 → 2026-11-12; horizonte de ~1 h 5 min por operación.
- **Reglas**: fecha de Tokio laborable con día 5, 10, 15, 20, 25, 30 o último del mes; señal al cierre de la vela 00:50 UTC; entrada en la apertura de 00:55 UTC; stop de seguridad a 15 pips (0,15 en USDJPY) anclado a la entrada; salida al cierre de la vela 01:55 UTC con llenado en la apertura de 02:00 UTC; máximo una operación por fecha; solo corto.
- **Ejecución original (v2, histórica; superada por v3)**: riesgo 0,5 %, capital 10.000, caída máxima 20 %, spread 1 pip por lado (2 pips ida y vuelta), comisión 0, deslizamiento 0; todos editables en Ejecución. Sin apalancamiento (regla v2): el tope de capital limita el corto a ~86–100 unidades y lo marca `sizedDown`; el riesgo efectivo ronda 0,1–0,15 % y el R/expectancy por operación no cambian.
- **Ejecución efectiva v3 (`lab-rules-v3`, motor `0.3.0`, 2026-12-24)**: perfil micro operable: capital 100 $, riesgo 1,5 %, apalancamiento 1:100, lote mínimo y paso 0,01, lote máximo 1,0, margen máximo 30 % del margen libre, caída máxima 20 %, spread 1 pip por lado (2 pips ida y vuelta), comisión 0, deslizamiento 0; todo editable en Ejecución.
- **Corrección de motor y OOS (2026-12-24)**: el motor 0.2.0 contaba el P&L de USDJPY en yenes como dólares; PF, R y expectancy no cambian, pero el neto % y los importes USD de los experimentos 0.2.0 no son válidos. El OOS de H-004 y H-005 ya se observó con 0.2.0 (dato conocido y declarado); se repite con motor 0.3.0 para tener cifras realistas y el OOS nuevo se revela una sola vez.
- **Parámetros (0)**: sin parámetros ajustables; las reglas de calendario y horario son fijas.
- **Predicción falsable**: con la ejecución base y datos 5M (no ticks), el tramo OOS (último 30 %) debe dar PF ≥ 1,20, neto > 0 y expectancy R > 0 tras costes; el control H-005 debe rendir peor. Si el OOS da PF < 1,20 o neto ≤ 0, la hipótesis queda falsada.
- **Referencia externa**: EA ForexLab, `open-source-forex-ea`, experimento `tokyo-fix-usdjpy-h1-darwinex-2022-2026` (resultado publicado: 264 operaciones, PF 1,77, neto $401,28, MaxDD 7,44 % en ticks reales; no es OOS ni fue replicado por el autor). Implementación propia en wrun-ts.
- **`registeredAt`**: 2026-12-24.
- **Estado**: registrada, pendiente de ejecutar.
- **Estrategia**: `tokyo-fix-gotobi` (v0.1.0).

### H-005 · Control negativo: mismo corto en días laborables no Gotobi

- **Familia**: control de calendario (`tokio-fix`).
- **Tesis**: «Si la ventaja de H-004 viene del efecto Gotobi, el mismo corto de 00:55 a 02:00 UTC en días laborables no Gotobi tendrá un PF y una expectancy inferiores, cercanos a la deriva general del horario.»
- **Mecanismo**: control negativo con idéntico horario, stop, costes y ejecución que H-004. Aísla el efecto calendario de cualquier sesgo direccional general del USDJPY en la ventana de Tokio.
- **Mercado / horizonte**: forex USDJPY, velas de 5M UTC (Candl Replay), 2022-01-01 → 2026-11-12; horizonte de ~1 h 5 min por operación.
- **Reglas**: fecha de Tokio laborable que **no** es Gotobi (distinto de 5, 10, 15, 20, 25, 30 y del último día del mes); misma señal, entrada, salida, stop de 15 pips y una operación por fecha; solo corto.
- **Ejecución original (v2, histórica; superada por v3)**: idéntica a H-004 (riesgo 0,5 %, spread 2 pips ida y vuelta, sin comisión ni deslizamiento; editable en Ejecución).
- **Ejecución efectiva v3**: idéntica a H-004 (capital 100 $, riesgo 1,5 %, apalancamiento 1:100, lote 0,01–1,0, margen máx. 30 %, spread 2 pips ida y vuelta).
- **Parámetros (0)**.
- **Predicción falsable**: su PF OOS debe ser al menos 0,20 inferior al de H-004 y su expectancy R ≤ 0 (o claramente menor). Si el control iguala o supera a Gotobi, el calendario no aporta ventaja y H-004 queda en duda aunque su PF sea alto.
- **`registeredAt`**: 2026-12-24.
- **Estado**: registrada, pendiente de ejecutar.
- **Estrategia**: `tokyo-fix-control` (v0.1.0).

## Hipótesis descartadas

_Ninguna todavía._

## Árbol de linaje

```text
cruce-emas-2atr (raíz)
rsi-reversion (raíz)
donchian-ruptura (raíz)
tokyo-fix-gotobi (raíz)
tokyo-fix-control (raíz)
```

## Próximos experimentos

1. Preflight de H-001/H-002/H-003 (N1): comprobar código compilable, stop de seguridad, riesgo ≤ 2 % y costes no nulos.
2. Run IS de las tres plantillas y, solo si pasan muestra mínima, congelar y revelar el OOS una única vez.
3. Auditoría N1 → N2 de la primera candidata que cumpla los umbrales de `rulesets/lab-rules-v1.json`.
4. Sincronizar USDJPY 5M (Candl Replay, 2022-01-01 → 2026-11-12), ejecutar IS de H-004 y H-005 con el perfil `lab-rules-v2` y revelar el OOS una sola vez por experimento.
5. Comparar Gotobi contra control (PF, expectancy R y neto OOS) antes de cualquier auditoría N1 → N2.
6. Re-ejecutar H-004 y H-005 con motor 0.3.0 y perfil `lab-rules-v3` (capital 100 $) tras la corrección USDJPY; el OOS anterior (motor 0.2.0) queda declarado como ya observado.
