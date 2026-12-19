# Scripts del visor

Wattatrading incluye un mini-lenguaje para escribir indicadores propios desde el visor. Se interpreta de forma segura en `src/lib/script.ts` (tokenizador → analizador → evaluador, sin `eval`).

> **No es Pine Script de TradingView.** La sintaxis es parecida en la intención (series, funciones técnicas y `plot`) para que resulte familiar, pero un script de TradingView no se ejecuta tal cual. Ver [ROADMAP.md](../ROADMAP.md) para la evolución prevista del lenguaje.

## Estructura de un script

Cada línea es una de estas dos cosas:

```text
nombre = expresión
plot(expresión)
```

- Se permiten líneas en blanco y comentarios con `//`.
- Varias sentencias pueden ir en la misma línea separadas por `;`.
- Se dibujan como máximo **8** `plot(...)` por script.
- El script debe tener al menos un `plot(...)`.

### Ejemplo

```text
// Cruce de medias
rapida = ema(close, 9)
lenta = ema(close, 21)
diferencia = rapida - lenta
plot("EMA rápida", rapida)
plot("EMA lenta", lenta)
plot("Diferencia", diferencia)
```

## Valores

- **Número:** constante (p. ej. `14`, `0.5`).
- **Serie:** un valor por vela del gráfico; puede tener huecos (`null`) al principio de una media o cuando una operación no es válida.
- Las operaciones mezclan números y series sin problema: `close * 2`, `sma(close, 20) + 1`.

## Variables integradas

| Variable | Significado |
| --- | --- |
| `open`, `high`, `low`, `close` | Precio de cada vela. |
| `volume` | Volumen de cada vela. |
| `hl2` | `(high + low) / 2`. |
| `hlc3` | `(high + low + close) / 3`. |
| `ohlc4` | `(open + high + low + close) / 4`. |

## Funciones

| Función | Devuelve |
| --- | --- |
| `sma(x, n)` | Media móvil simple de `x` en `n` velas. |
| `ema(x, n)` | Media móvil exponencial. |
| `rsi(x, n)` | Índice de fuerza relativa (0–100, suavizado de Wilder). |
| `stdev(x, n)` | Desviación típica de `x` en `n` velas. |
| `highest(x, n)` / `lowest(x, n)` | Máximo / mínimo de `x` en las últimas `n` velas. |
| `change(x, n)` | Diferencia `x[i] − x[i−n]` (por defecto `n = 1`). |
| `shift(x, n)` | Valor de `x` desplazado `n` velas hacia atrás (por defecto `n = 1`). |
| `abs(x)` , `sqrt(x)` | Valor absoluto y raíz cuadrada. |
| `max(a, b)` , `min(a, b)` | Máximo y mínimo entre dos valores o series. |

## Operadores

- Aritméticos: `+`, `-`, `*`, `/` (prioridad habitual y paréntesis).
- Unarios: `-x`, `+x`.
- Paréntesis para agrupar.

La división entre cero o la raíz de un negativo en una serie produce un hueco (`null`) en esa vela; en una constante, un error de línea.

## `plot`

```text
plot(expresión)
plot("Título", expresión)
plot(expresión, "Título")
```

- Sin título, la serie se llama `Serie 1`, `Serie 2`, …
- Cada plot se dibuja como una línea en el panel principal del gráfico y aparece en la leyenda y en el panel lateral del visor.
- Los colores salen de una paleta fija para distinguir varias series.

## Errores

Los errores incluyen el número de línea y se muestran en el editor antes de guardar:

- Texto sin cerrar, carácter no reconocido, paréntesis o comilla sin pareja.
- Variable o función desconocida.
- Número incorrecto de argumentos o periodo no válido (`< 1`).
- Nombre reservado usado como variable.
- Falta de `plot(...)` o más de 8.

## Límites

- No hay bucles, condicionales ni funciones definidas por el usuario.
- No hay acceso a red ni al sistema: solo series del gráfico y matemática.
- Los scripts se guardan con los ajustes de la app y se aplican a todos los activos; se calculan sobre las velas cargadas en ese momento (rango e intervalo activos).
