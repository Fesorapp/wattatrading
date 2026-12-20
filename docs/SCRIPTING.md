# Scripts del visor (wrun-ts)

WATATRADING usa **wrun-ts**, el mismo esquema de scripting que [openmarket.xyz](https://openmarket.xyz): escribes TypeScript (en realidad **AssemblyScript 0.27.37**) y se compila a **WebAssembly** dentro de tu equipo. Después el motor lo ejecuta **vela a vela** y dibuja cada `output(...)` sobre el gráfico. Si el script declara `strategy(...)`, además opera una cuenta simulada y el **testador** aparece bajo el gráfico.

El código está en `src/lib/wrun/`:

| Archivo | Función |
| --- | --- |
| `source.ts` | Detecta `//@lang=wrun-ts` y extrae `param(...)`, `output(...)` y `strategy(...)`. |
| `kit.ts` | Clases TA (Sma, Ema, Rsi, Bb, Supertrend, Ichimoku…) y extra `ta-plus` (Dev, Trix, Vortex, Kama…), además del espacio `strategy`/`bar`. |
| `compiler.ts` | Compila con `assemblyscript/asc` (en el navegador), genera accesores y traduce errores a español. |
| `runtime.ts` | Instancia el WASM, llama `onStart()` una vez y `onBar()` por vela; conecta el bróker. |
| `strategy.ts` | Bróker y testador: órdenes, llenados, comisiones, deslizamiento, trailing, métricas. |
| `pine.ts` | Conversor de un subconjunto de Pine open source a wrun-ts. |
| `catalog.ts` | Biblioteca de indicadores y estrategias propios instalables. |
| `useScriptResults.ts` | Hook que compila en segundo plano y devuelve las series a React. |

> **No es Pine Script de TradingView.** Un script protegido, invite-only o con funciones no soportadas no se ejecuta tal cual. Sí puedes convertir un subconjunto open source con **Desde Pine** en el diálogo de scripts.

## Estructura de un script

```ts
//@lang=wrun-ts
param.int("periodo", 20, { min: 2, max: 400, description: "Periodo de la media" });
output("media", line, overlay, { color: "#3B82F6", width: 2, description: "Media" });

let media = new Sma(20);

function onStart(): void {
  media = new Sma(i32(p_periodo()));
}

function onBar(): void {
  const valor = media.update(bar.close());
  if (!isNaN(valor)) out_media(valor);
}
```

- La primera línea `//@lang=wrun-ts` identifica el formato (también se detecta por tener `function onBar`).
- **Declaraciones** (fuera de `onBar`):
  - `param("nombre", 2.0, { min, max, description })`, `param.int(...)`, `param.bool(...)` y `param.choice("nombre", ["A", "B"], "A")` — como máximo 16.
  - `output("nombre", estilo, panel, { color: "#RRGGBB", width: 2, description: "Título" })` — como máximo 8. Estilos: `line`, `histogram`, `stepline`, `dots` o `none` (solo datos, no dibuja). Panel `overlay` dibuja sobre el precio; `lower`/`main` abren un panel inferior propio del script.
  - `strategy({ initialCapital, currency, qtyType: "fixed" | "percentOfEquity" | "cash", qtyValue, commissionPercent, slippageBps, pyramiding, allowEntryIn: "both" | "long" | "short", maxDrawdownPercent, processOrdersOnClose })` — como máximo una; exige `onBar`.
  - Cada `param` genera un accesor `p_nombre()` (`f64`), `pb_nombre()` (`bool`) o `ps_nombre()` (`string` para `choice`, con el índice `p_nombre()` guardado). Cada `output` genera `out_nombre(valor)`.
- **Hooks:** `onStart()` se ejecuta una vez al empezar; `onBar()` se ejecuta una vez por vela y es obligatorio. Las variables declaradas a nivel de módulo conservan su estado entre velas.
- **Datos de la vela:** `bar.open()`, `bar.high()`, `bar.low()`, `bar.close()`, `bar.volume()`, `bar.time()` (segundos), `bar.index()` (`i32`), `bar.isLast()`, `bar.count()`, `bar.isClosed()`. Atajos: `hl2()`, `hlc3()`, `ohlc4()`, `hlcc4()`.
- Los números son `f64`: escribe `1.0`, no `1`. Los periodos son `i32`: usa `i32(p_periodo())` o `i32(14)`.
- Escribe `NaN` o simplemente no llames a `out_nombre(...)` durante el calentamiento: esa vela queda vacía.
- Las declaraciones se borran en tiempo de compilación conservando el número de línea; el resto es AssemblyScript estricto (parámetros con tipo explícito, sin `any`).

## Kit TA

Cada clase se actualiza una vez por vela con `.update(...)`; devuelve `NaN` mientras no hay suficientes datos. Los campos públicos se leen tras `update`.

- **Medias:** `Sma`, `Ema`, `Rma`, `Wma`, `Hma`, `Vwma(periodo)` (`.update(serie, volumen)`), `Alma(longitud, desplazamiento, sigma)`, `Swma()`, `Linreg(periodo, offset)`.
- **Estadística:** `Variance`, `Stdev`, `Zscore`, `Median(periodo)`, `Percentile(periodo, pct)`, `Correlation(periodo)` (`.update(a, b)`), `Sum`.
- **Volatilidad / canales:** `Tr`, `Atr(periodo)`, `Bb(periodo, mult)` (campos `upper`, `basis`, `lower`), `Keltner(periodo, mult, atrPeriodo)` (`.update(x, high, low, close)`), `Donchian(periodo)` (`.update(high, low)`; campos `upper`, `lower`, `basis`).
- **Osciladores:** `Rsi(periodo)`, `Macd(rapida, lenta, senal)` (campos `macd`, `signal`, `hist`), `Cmo(longitud)`, `Tsi(corta, larga)`, `Cci(periodo, constante)` (`.update(high, low, close)`), `Wpr(longitud)` (`.update(high, low, close)`), `Stoch(kPeriodo, suavizadoK, periodoD)` y `Stochastic(...)` (campos `k`, `d`).
- **Volumen:** `Obv()` (`.update(close, volumen)`), `Mfi(periodo)` (`.update(high, low, close, volumen)`), `Vwap(ancla, precio)` con anclas `"day"`, `"week"`, `"month"`, `"quarter"`, `"year"` o milisegundos, y precios `"hl2"`, `"hlc3"`, `"ohlc4"`, `"hlcc4"`, `"close"` (`.update(open, high, low, close, volume)`).
- **Tendencia:** `Adx(periodo)` (campos `adx`, `plusDi`, `minusDi`), `Ichimoku(conversion, base, lagging, displace)` (campos `tenkan`, `kijun`, `senkouA`, `senkouB`, `chikou`), `Psar(step, maxStep)` o `Psar(start, increment, max)` (`.update(high, low, close)`), `Supertrend(factor, atrPeriodo)` (campos `line`, `direction`).
- **Extremos y eventos:** `Highest(periodo)`, `Lowest(periodo)` (campo `bars` = desplazamiento), `HighestBars(periodo)`, `LowestBars(periodo)` (devuelven el desplazamiento, campo `value`), `Rising(periodo)`, `Falling(periodo)`, `PivotHigh(izq, der)` / `PivotLow(izq, der)`, `ValueWhen(ocurrencia)` (`.update(x, cuando)`), `BarsSince()` (`.update(condición)`).
- **Series:** `Change`, `Mom`, `Roc`, `Cum`, `Fixnan`.
- **Cruces:** `Cross` → `update(a, b)` devuelve `1` al cruzar arriba, `-1` abajo o `0`; `PineCross` devuelve `1.0` o `0.0`.
- **Utilidades:** `Math.*`, `isNaN(x)`, `nz(x, respaldo)`, `na(x)`.

### Extra `ta-plus`

Las 26 clases equivalentes al módulo `./sdk/ta-plus` de openmarket. Siguen la misma regla: `NaN` durante el calentamiento y mientras un valor no finito esté dentro de la ventana; los campos públicos se leen tras `update`.

- **Dev(periodo)** — desviación media absoluta de los últimos `periodo` valores respecto a su `Sma`; `.update(x)`.
- **PercentRank(periodo)** — percentil 0–100 del valor actual entre los `periodo` valores previos (la vela actual no cuenta); `.update(x)`; primer valor en la barra `periodo`.
- **Bbw(periodo, mult)** — ancho de las bandas de Bollinger `(upper - lower) / basis`; `.update(x)`; campos `basis`, `upper`, `lower`.
- **Kcw(periodo, mult, atrPeriodo)** — ancho del canal de Keltner `(upper - lower) / basis`; `.update(x, high, low, close)`; campos `basis`, `upper`, `lower`.
- **AccDist()** — suma acumulada de `((2·close − high − low) / (high − low)) · volumen`; `.update(high, low, close, volumen)`; `reset()`.
- **Wad()** — Williams Accumulation/Distribution, suma acumulada según suba o baje el cierre; `.update(high, low, close)`; `reset()`.
- **Wvad()** — Williams Variable A/D de la vela `((close − open) / (high − low)) · volumen` (no acumulado; para una línea, pásalo por `Cum`); `.update(open, high, low, close, volumen)`.
- **Nvi()** / **Pvi()** — Negative/Positive Volume Index, empiezan en 1 y solo se mueven cuando el volumen baja (`Nvi`) o sube (`Pvi`); `.update(close, volumen)`; `reset()`.
- **Pvt()** — Price Volume Trend, suma acumulada de `((close − prevClose) / prevClose) · volumen`; `.update(close, volumen)`; `reset()`.
- **RunningMax()** / **RunningMin()** — máximo/mínimo acumulado sin ventana; ignoran valores no finitos; `.update(x)`; `reset()`.
- **Mode(periodo)** — valor más repetido de la ventana (igualdad exacta); los empates van al menor; `.update(x)`.
- **Range(periodo)** — `Highest − Lowest` de los últimos `periodo` valores; `.update(x)`.
- **Cog(periodo)** — Center of Gravity `−Σ(i + 1)·x[n − i] / Σx`; `NaN` si la suma es 0; `.update(x)`.
- **Iii()** — Intraday Intensity de la vela `(2·close − high − low) / ((high − low) · volumen)`; `.update(high, low, close, volumen)`.
- **Dema(periodo)** — doble EMA `2·e1 − e2`; `.update(x)`.
- **Tema(periodo)** — triple EMA `3·e1 − 3·e2 + e3`; `.update(x)`.
- **Zlema(periodo)** — EMA de `x + (x − x[lag])` con `lag = floor((periodo − 1) / 2)`; `.update(x)`.
- **Trix(periodo, senalPeriodo = 9)** — `10000 ×` el cambio de una vela de `Ema(Ema(Ema(ln x)))`; `.update(x)`; campos `trix`, `signal` (`signal` es opcional y usa `Ema(senalPeriodo)` del TRIX).
- **Ultimate(p1 = 7, p2 = 14, p3 = 28)** — Ultimate Oscillator `100·(4·avg1 + 2·avg2 + avg3) / 7`; `.update(high, low, close)`.
- **Vortex(periodo)** — `plus` = Σ|high − prevLow| / ΣTR, `minus` = Σ|low − prevHigh| / ΣTR; `.update(high, low, close)` devuelve `plus`; campos `plus`, `minus`.
- **Aroon(periodo)** — `up` y `down` desde `Highest`/`Lowest` de `periodo + 1` barras; `.update(high, low)` devuelve `osc = up − down`; campos `up`, `down`, `osc`.
- **Choppiness(periodo)** — `100 · log10(ΣTR / (Highest(high) − Lowest(low))) / log10(periodo)`; `.update(high, low, close)`.
- **Efficiency(periodo)** — ratio de eficiencia de Kaufman `|x − x[periodo]| / Σ|x − x[1]|`; `.update(x)`.
- **Kama(periodo, fast = 2, slow = 30)** — media móvil adaptativa de Kaufman; `.update(x)`.

## Estrategias y testador

Añade `strategy(...)` al principio del script y opera con el espacio `strategy`:

```ts
strategy({ initialCapital: 10000, qtyType: "percentOfEquity", qtyValue: 100, commissionPercent: 0.05, slippageBps: 2 });

function onBar(): void {
  if (señalCompra && strategy.positionSize() <= 0) strategy.long("Cruce").send();
  if (señalSalida) strategy.exit("Salida").from("Cruce").stop(close * 0.96).send();
  if (señalCierre) strategy.closeAll();
}
```

- **Entradas:** `strategy.long("id")` / `strategy.short("id")` devuelven una orden encadenable: `.qty(n)`, `.qtyPercent(p)`, `.limit(px)`, `.stop(px)`, `.send()`. Una entrada contraria cierra la posición actual al mismo precio (motivo `inversión`); la misma dirección se ignora (sin piramidación).
- **Salidas:** `strategy.exit("id").from("entrada")` con `.stop(px)` / `.loss(puntos)`, `.limit(px)` / `.profit(puntos)`, `.trail(puntos, offset)`, `.qty(n)` y `.send()`.
- **Cierres:** `strategy.close("id")`, `strategy.closeQty("id", n)`, `strategy.closePercent("id", pct)`, `strategy.closeAll()`. Órdenes pendientes: `strategy.cancel("id")`, `strategy.cancelAll()`.
- **Lecturas:** `strategy.positionSize()` (negativo en corto), `strategy.positionAvgPrice()`, `strategy.positionEntryPrice()`, `strategy.equity()`, `strategy.cash()`, `strategy.openProfit()`, `strategy.netProfit()`, `strategy.closedTrades()`, `strategy.winningTrades()`, `strategy.tickSize()`.
- **Ejecución:** las órdenes a mercado se llenan en la **apertura de la vela siguiente**; con `processOrdersOnClose: true` se llenan al cierre de la propia vela. Las limitadas/stop se llenan al tocar su nivel (sin deslizamiento en las limitadas). Las salidas por stop/objetivo/trailing se evalúan vela a vela con hipótesis pesimista: si la misma vela toca stop y objetivo, manda el stop. El trailing usa el extremo de velas anteriores y actualiza el extremo al final de cada vela.
- **Costes y tamaño:** comisión porcentual sobre el nocional de cada pata, deslizamiento adverso en `slippageBps`, tamaño fijo, en efectivo o porcentaje del capital, y parada automática al superar `maxDrawdownPercent` (cierra la posición en la apertura siguiente).
- **Testador bajo el gráfico:** si hay una estrategia activa aparece el panel **Testador** con capital neto, % de acierto, factor de beneficio, máxima caída, Sharpe, exposición, comisiones, comparación con *buy & hold*, largos/cortos, curva de capital, tabla de operaciones y posición abierta. Si hay varias estrategias se elige con sus chips. Las entradas y salidas se marcan sobre las velas con flechas `C` (compra) y `V` (venta).

## Ajustes por script

El icono de engranaje de cada script (lista del diálogo y barra lateral del visor) abre **Ajustes**: edita cada `param` respetando `min`, `max`, enteros y opciones `choice`; cambia el color de cada `output` con selector; oculta o muestra salidas; consulta el estado del script y, si es estrategia, su configuración. Los ajustes se guardan en `settings.scripts[].params` y `plotStyles` y se sanean al cargar. **Restablecer ajustes** vuelve a los valores del código.

## Copiar para IA

En el editor, **Copiar para IA** copia al portapapeles un prompt con las reglas del lenguaje (declaraciones, bar, kit TA, estrategia), tu script numerado y el error de compilación actual si lo hay, listo para pegar en un asistente y pegar después la respuesta de vuelta.

## Convertir desde Pine

En el diálogo **Indicadores → Scripts**, pulsa **Desde Pine**, pega el código open source de TradingView y elige **Convertir a wrun-ts**. El conversor traduce:

- `//@version`, `indicator("Título", overlay=...)` y `strategy(...)` (como indicador).
- `input.int`, `input.float`, `input.bool` y `input.source` (el origen se fija a `close` con aviso).
- `ta.sma`, `ema`, `rma`, `wma`, `hma`, `vwma`, `rsi`, `stdev`, `highest`, `lowest`, `atr`, `tr`, `change`, `mom`, `roc`, `cum`, `fixnan`, `crossover` y `crossunder`.
- Variables intermedias, `plot(expr, title=..., color=color.azul, linewidth=...)`, `hline(...)` y colores `color.*` / `#RRGGBB`.

Lo que no cubre lo indica como **aviso** y lo omite: `request.security`, `strategy.*`, `plotshape`, `plotchar`, `bgcolor`/`barcolor`/`fill`, `label`/`box`/`table`, alertas, funciones de usuario, condicionales y bucles. Los scripts en panel inferior (`overlay=false`) se dibujan en un panel propio.

## Biblioteca

La sección **Biblioteca** del visor trae indicadores y estrategias propios en wrun-ts listos para **Instalar** o **Quitar**, con buscador y categorías (Medias, Osciladores, Volatilidad, Tendencia, Volumen, Estrategias):

- **Medias:** Cruce de EMAs, ALMA (9), KAMA (10, 2, 30), DEMA (20), TEMA (20), ZLEMA (20).
- **Osciladores:** RSI (14), Estocástico (14, 3, 3), Estocástico RSI (14, 14, 3, 3), MACD (12, 26, 9), CCI (20), Williams %R (14), TRIX (15, 9), Ultimate Oscillator (7, 14, 28).
- **Volatilidad:** Bandas de Bollinger, ATR (14), Canales de Keltner.
- **Tendencia:** Canal de Donchian, SuperTrend (3, 10), ADX (14), Ichimoku (9, 26, 52), Parabólico SAR, Vortex (14), Aroon (14), Choppiness Index (14).
- **Volumen:** VWAP anclado (diario/semanal/mensual con `param.choice`), VWAP con bandas σ (anclaje diario/semanal/mensual y ±1σ con ±2σ opcionales), OBV, MFI (14), PVT, Acumulación / Distribución (ADL).
- **Estrategias:** Cruce de EMAs, Reversión RSI, Ruptura Donchian.

Al instalarlos se guardan en tus scripts con `catalogId` y `origin: "catalog"`; puedes editarlos y ajustar sus parámetros y siguen vinculados a la biblioteca hasta que los quites. No se descargan ni redistribuyen scripts de TradingView.

## Scripts antiguos

Los scripts creados con la versión anterior (mini-lenguaje interpretado en `src/lib/script.ts`, sin `eval`) siguen funcionando y se detectan automáticamente si no llevan `//@lang=wrun-ts`:

```text
rapida = ta.ema(close, 9)
lenta = ta.ema(close, 21)
plot(rapida, title="EMA rápida", color="#3B82F6")
plot(lenta, title="EMA lenta", color="#F59E0B")
```

## Límites conocidos

- El compilador (chunk de AssemblyScript) se carga la primera vez que se abre o usa un script wrun-ts; el primer script tarda un poco más en mostrar sus series.
- Una estrategia mantiene una sola posición a la vez (la piramidación mayor que 1 no está implementada) y no hay optimización de parámetros ni curvas por operación.
- Los estilos `stepline` y `dots` se dibujan como línea; no hay `plotshape` ni objetos gráficos dentro de scripts.
- No hay fuentes `input()` externas (solo `bar.*`).
- Los errores de compilación muestran línea y columna del código del usuario: p. ej. `Línea 5, columna 17: Cannot find name 'x'. (TS2304)`.
- La ejecución corre en el WebView; un bucle infinito en el script no está aislado con un límite de tiempo.
