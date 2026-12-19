# Scripts del visor

Wattatrading incluye un mini-lenguaje para escribir indicadores propios desde el visor. Se interpreta de forma segura en `src/lib/script.ts` (tokenizador → analizador → evaluador, sin `eval`).

> **No es Pine Script de TradingView.** La sintaxis sigue el estilo de Pine (series, funciones con prefijo `ta.` / `math.`, `plot` con argumentos con nombre, comparaciones y ternario) para que resulte familiar, pero un script de TradingView no se ejecuta tal cual. La sintaxis antigua sin prefijos (`sma(close, 14)`) sigue funcionando.

## Estructura de un script

Cada línea es una de estas dos cosas:

```text
nombre = expresión
plot(expresión, title="Título", color="#3B82F6")
```

- Se permiten líneas en blanco y comentarios con `//`.
- Varias sentencias pueden ir en la misma línea separadas por `;`.
- Se dibujan como máximo **8** `plot(...)` por script.
- El script debe tener al menos un `plot(...)`.

### Ejemplo

```text
// Cruce de medias
rapida = ta.ema(close, 9)
lenta = ta.ema(close, 21)
plot(rapida, title="EMA rápida", color="#3B82F6")
plot(lenta, title="EMA lenta", color="#F59E0B")
```

## Valores

- **Número:** constante (p. ej. `14`, `0.5`).
- **Serie:** un valor por vela del gráfico; puede tener huecos (`null`) al principio de una media o cuando una operación no es válida.
- Las operaciones mezclan números y series sin problema: `close * 2`, `ta.sma(close, 20) + 1`.
- Las comparaciones y la lógica devuelven `1` (verdadero) o `0` (falso), por vela. `true` y `false` son `1` y `0`.

## Variables integradas

| Variable | Significado |
| --- | --- |
| `open`, `high`, `low`, `close` | Precio de cada vela. |
| `volume` | Volumen de cada vela. |
| `hl2` | `(high + low) / 2`. |
| `hlc3` | `(high + low + close) / 3`. |
| `ohlc4` | `(open + high + low + close) / 4`. |
| `true`, `false` | `1` y `0`. |

## Funciones

Con prefijo (estilo Pine) o sin él: `ta.ema(close, 20)` y `ema(close, 20)` son equivalentes.

| Función | Devuelve |
| --- | --- |
| `ta.sma(x, n)` | Media móvil simple de `x` en `n` velas. |
| `ta.ema(x, n)` | Media móvil exponencial. |
| `ta.rsi(x, n)` | Índice de fuerza relativa (0–100, suavizado de Wilder). |
| `ta.stdev(x, n)` | Desviación típica de `x` en `n` velas. |
| `ta.highest(x, n)` / `ta.lowest(x, n)` | Máximo / mínimo de `x` en las últimas `n` velas. |
| `ta.change(x, n)` | Diferencia `x[i] − x[i−n]` (por defecto `n = 1`). |
| `ta.shift(x, n)` | Valor de `x` desplazado `n` velas hacia atrás (por defecto `n = 1`). |
| `ta.crossover(a, b)` | `1` en la vela en que `a` cruza por encima de `b`; `0` en el resto. |
| `ta.crossunder(a, b)` | `1` en la vela en que `a` cruza por debajo de `b`; `0` en el resto. |
| `nz(x, valor)` | Sustituye los huecos (`null`) de `x` por `valor` (por defecto `0`). |
| `math.abs(x)`, `math.sqrt(x)` | Valor absoluto y raíz cuadrada. |
| `math.max(a, b)`, `math.min(a, b)` | Máximo y mínimo. |
| `math.round(x)`, `math.floor(x)`, `math.ceil(x)` | Redondeo al entero más cercano, hacia abajo y hacia arriba. |
| `math.log(x)` | Logaritmo natural (`null` donde `x ≤ 0`). |

## Operadores

- Aritméticos: `+`, `-`, `*`, `/` (prioridad habitual y paréntesis).
- Unarios: `-x`, `+x`, `not x`.
- Comparaciones: `>`, `<`, `>=`, `<=`, `==`, `!=` (devuelven `1` o `0`).
- Lógica: `and`, `or`, `not` (valores distintos de cero son verdadero).
- Condicional (ternario): `cond ? valorSiVerdadero : valorSiFalso`, también sobre series. Anidables: `a ? 1 : b ? 2 : 3`.

Prioridad de mayor a menor: paréntesis y llamadas → unarios `-`/`+` → `*` `/` → `+` `-` → comparaciones → `not` → `and` → `or` → ternario `?:`.

La división entre cero o la raíz/logaritmo de un valor no válido en una serie produce un hueco (`null`) en esa vela; en una constante, un error de línea.

## `plot`

```text
plot(expresión)
plot(expresión, title="Título")
plot(expresión, color="#3B82F6")
plot(expresión, title="Título", color="#3B82F6")
plot("Título", expresión)          // sintaxis anterior, sigue valiendo
plot(expresión, "Título")          // sintaxis anterior, sigue valiendo
```

- Sin título, la serie se llama `Serie 1`, `Serie 2`, …
- `title` debe ser texto entre comillas.
- `color` debe ser un hexadecimal de 6 dígitos como `"#3B82F6"`; si se omite, se usa la paleta automática del visor.
- Cada plot se dibuja como una línea en el panel principal del gráfico y aparece en la leyenda y en el panel lateral del visor.

## Otros ejemplos

Bandas alrededor de una media:

```text
media = ta.sma(close, 20)
desv = ta.stdev(close, 20)
plot(media + desv * 2, title="Banda superior", color="#A78BFA")
plot(media, title="Media", color="#3B82F6")
plot(media - desv * 2, title="Banda inferior", color="#A78BFA")
```

Marca de cruce y filtro:

```text
rapida = ta.ema(close, 9)
lenta = ta.ema(close, 21)
cruce = ta.crossover(rapida, lenta)
plot(cruce ? rapida : nz(rapida, close), title="Cruce al alza", color="#22C55E")
```

## Errores

Los errores incluyen el número de línea y se muestran en el editor antes de guardar:

- Texto sin cerrar, carácter no reconocido, paréntesis o comilla sin pareja.
- Variable o función desconocida; argumentos de más o de menos; periodo no válido (`< 1`).
- Nombre reservado usado como variable o nombre de variable con punto (`ta.ema = 1`).
- Falta de `plot(...)`, más de 8, `title` que no es texto, `color` no hexadecimal o argumento repetido.
- Falta de `:` en una expresión condicional.

## Límites

- No hay bucles, condicionales por bloque ni funciones definidas por el usuario.
- No hay acceso a red ni al sistema: solo series del gráfico y matemática.
- Los scripts se guardan con los ajustes de la app y se aplican a todos los activos; se calculan sobre las velas cargadas en ese momento (rango e intervalo activos).
