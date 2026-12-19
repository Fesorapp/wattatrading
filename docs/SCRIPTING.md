# Scripts del visor (wrun-ts)

WATATRADING usa **wrun-ts**, el mismo esquema de scripting que [openmarket.xyz](https://openmarket.xyz): escribes TypeScript (en realidad **AssemblyScript 0.27.37**) y se compila a **WebAssembly** dentro de tu equipo. Después el motor lo ejecuta **vela a vela** y dibuja cada `output(...)` sobre el gráfico.

El código está en `src/lib/wrun/`:

| Archivo | Función |
| --- | --- |
| `source.ts` | Detecta `//@lang=wrun-ts` y extrae `param(...)`/`output(...)`. |
| `kit.ts` | Clases TA (`Sma`, `Ema`, `Rsi`, `Bb`, `Macd`, `Atr`, `Donchian`, `Cross`…) y `bar.*`. |
| `compiler.ts` | Compila con `assemblyscript/asc` (en el navegador) y traduce errores a español. |
| `runtime.ts` | Instancia el WASM y llama `onStart()` una vez y `onBar()` por vela. |
| `pine.ts` | Conversor de un subconjunto de Pine open source a wrun-ts. |
| `catalog.ts` | Biblioteca de indicadores propios instalables. |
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
  - `param("nombre", 2.0, { min, max, description })`, `param.int(...)`, `param.bool(...)` — como máximo 16.
  - `output("nombre", line, overlay, { color: "#RRGGBB", width: 2, description: "Título" })` — como máximo 8. El panel `overlay` dibuja sobre el precio; `lower`/`main` se aceptan como alias.
  - Cada `param` genera un accesor `p_nombre()` (`f64`) y, si es `bool`, `pb_nombre()` (`bool`). Cada `output` genera `out_nombre(valor)`.
- **Hooks:** `onStart()` se ejecuta una vez al empezar; `onBar()` se ejecuta una vez por vela y es obligatorio. Las variables declaradas a nivel de módulo conservan su estado entre velas.
- **Datos de la vela:** `bar.open()`, `bar.high()`, `bar.low()`, `bar.close()`, `bar.volume()`, `bar.time()` (segundos), `bar.index()` (`i32`), `bar.isLast()`, `bar.count()`, `bar.isClosed()`.
- Los números son `f64`: escribe `1.0`, no `1`. Los periodos son `i32`: usa `i32(p_periodo())` o `i32(14)`.
- Escribe `NaN` o simplemente no llames a `out_nombre(...)` durante el calentamiento: esa vela queda vacía.

## Kit TA

Cada clase se crea en `onStart()` y se actualiza una vez por vela con `.update(...)`; devuelve `NaN` mientras no hay suficientes datos.

- Medias: `Sma`, `Ema`, `Rma`, `Wma`, `Hma`, `Vwma(periodo)` (`.update(serie, volumen)`), `Sum`.
- Volatilidad/estadística: `Stdev`, `Variance`, `Zscore`, `Bb(periodo, multiplicador)` (campos `upper`, `basis`, `lower`), `Keltner(periodo, mult, atrPeriodo)`, `Donchian(periodo)`, `Atr`, `Tr`.
- Osciladores: `Rsi(periodo)`, `Macd(rapida, lenta, senal)` (campos `macd`, `signal`, `hist`).
- Series: `Highest(periodo)`, `Lowest(periodo)` (campo `bars` para desplazar), `Change`, `Mom`, `Roc`, `Cum`, `Fixnan`.
- Cruces: `Cross` → `update(a, b)` devuelve `1` al cruzar arriba, `-1` abajo o `0`.
- Utilidades: `Math.*`, `isNaN(x)`, `nz(x, respaldo)`, `na(x)`.

## Convertir desde Pine

En el diálogo **Indicadores → Scripts**, pulsa **Desde Pine**, pega el código open source de TradingView y elige **Convertir a wrun-ts**. El conversor traduce:

- `//@version`, `indicator("Título", overlay=...)` y `strategy(...)` (como indicador).
- `input.int`, `input.float`, `input.bool` y `input.source` (el origen se fija a `close` con aviso).
- `ta.sma`, `ema`, `rma`, `wma`, `hma`, `vwma`, `rsi`, `stdev`, `highest`, `lowest`, `atr`, `tr`, `change`, `mom`, `roc`, `cum`, `fixnan`, `crossover` y `crossunder`.
- Variables intermedias, `plot(expr, title=..., color=color.azul, linewidth=...)`, `hline(...)` y colores `color.*` / `#RRGGBB`.

Lo que no cubre lo indica como **aviso** y lo omite: `request.security`, `strategy.*`, `plotshape`, `plotchar`, `bgcolor`/`barcolor`/`fill`, `label`/`box`/`table`, alertas, funciones de usuario, condicionales y bucles. Los scripts en panel inferior (`overlay=false`) se dibujan sobre el precio.

## Biblioteca

La sección **Biblioteca** del visor trae indicadores propios en wrun-ts listos para **Instalar** o **Quitar**: cruce de EMAs, RSI (14), Bandas de Bollinger, MACD (12, 26, 9), ATR (14) y Canal de Donchian. Al instalarlos se guardan en tus scripts con `catalogId` y `origin: "catalog"`; puedes editarlos y siguen vinculados a la biblioteca hasta que los quites. No se descargan ni redistribuyen scripts de TradingView.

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
- No hay todavía edición de parámetros por script en la interfaz (se usan los valores por defecto de `param`) ni paneles inferiores separados.
- Los errores de compilación muestran línea y columna del código del usuario: p. ej. `Línea 5, columna 17: Cannot find name 'x'. (TS2304)`.
- La ejecución corre en el WebView; un bucle infinito en el script no está aislado con un límite de tiempo.
