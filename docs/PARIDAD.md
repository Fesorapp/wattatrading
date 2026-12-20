# Paridad con TradingView y openmarket.xyz

Estado de los indicadores y herramientas de dibujo de WATATRADING frente a la
lista oficial de TradingView y a los scripts de openmarket.xyz. Revisado el
2026-12-20 con un agente revisor independiente.

## Indicadores nativos (90)

Todos en `src/lib/indicators.ts` (`INDICATOR_META` + `computeIndicator`), con
parámetros editables, paneles propios y título en español. En el visor se
buscan por nombre o concepto y se filtran por categoría.

| Categoría | Indicadores |
| --- | --- |
| Medias (16) | SMA, EMA, WMA, SMMA/RMA, DEMA, TEMA, HMA, ALMA, VWMA, KAMA, McGinley, LSMA, pendiente de regresión, MA2, MA3, Guppy |
| Bandas (13) | Bollinger, Envelopes, Keltner, Donchian, canal de precio, canal de medias, BBW, %B, error estándar, desviación estándar, volatilidad histórica, ATR, 52 semanas (365 días reales) |
| Tendencia (15) | SuperTrend, PSAR, Ichimoku, Alligator, ADX (+DI/−DI), Aroon, Vortex, Choppiness, Mass Index, Chande Kroll, Chandelier Exit, Volatility Stop, ASI, pivotes estándar, pivotes Fibonacci, Zig Zag |
| Osciladores (27) | RSI, MACD, Estocástico, Stoch RSI, CCI, Williams %R, CMO, Momentum, ROC, TRIX, Ultimate, Awesome, Accelerator, Fisher, KST, Klinger, RVI (SWMA), TSI, Connors RSI, Coppock, DPO, Price Oscillator, BOP, SMI, Chaikin Volatility, Ulcer Index, ADR |
| Volumen (15) | VWAP (con bandas de desviación), OBV, MFI, ADL, oscilador de Chaikin, CMF, EOM, EFI, PVT, volumen neto, CVD aproximado, NVI, PVI, volumen, Volume Oscillator |
| Otros (3) | precio medio, precio típico, precio mediano |

Notas de cálculo: el VWAP reinicia en cada sesión y en velas diarias o mayores
equivale al precio típico; el RVI usa SWMA (1, 2, 2, 1) / 6; Chande Kroll hace
la segunda pasada de máximos/mínimos; las velas diarias y pivotes agrupan por
día UTC.

## Scripts wrun-ts (34 scripts, kit de 53 clases públicas + 26 extra)

Biblioteca instalable en el visor (`src/lib/wrun/catalog.ts`) con más de 50
clases TA compatibles con el esquema de openmarket.xyz (`//@lang=wrun-ts`,
`param`, `output`, `strategy`, `onStart`/`onBar`). Ver
[docs/SCRIPTING.md](SCRIPTING.md).

## Herramientas de dibujo (73)

Todas en `src/lib/drawings.ts` (catálogo y puntos), `src/lib/drawingsPrimitive.ts`
(render + hit-test) y la barra agrupada de `src/components/ChartViewer.tsx`.

| Grupo | Herramientas |
| --- | --- |
| Líneas (10) | tendencia, rayo, extendida, flecha, información, ángulo, horizontal, rayo horizontal, vertical, cruz |
| Canales (5) | paralelo, regresión lineal (±2σ, R²), techos y suelos planos, disjunto, VWAP anclado |
| Fibonacci y Gann (14) | retroceso, extensión, canal, zona y tiempo de Fibonacci, abanico, círculos, arcos, cuña, espiral, abanico de horquilla, caja, cuadrado y abanico de Gann |
| Horquillas (4) | estándar, Schiff, Schiff modificada, interior |
| Formas (10) | rectángulo, rectángulo girado, círculo, elipse, triángulo, polilínea, pincel, resaltador, curva, arco |
| Anotaciones (8) | texto, nota, llamada, etiqueta y nota de precio, marcador de flecha, bandera, poste indicador |
| Patrones (14) | XABCD, Cypher, ABCD, triángulo delimitado, tres impulsos, hombro-cabeza-hombro, Elliott ABC/impulso/WXY/WXYXZ/triángulo, líneas cíclicas, ciclos de tiempo, línea seno |
| Posición y medición (8) | posición larga, posición corta, pronóstico, rango de precio, rango de fechas, rango fecha-precio, medir, perfil de volumen fijo (POC, VAH, VAL) |

Capacidades: vista previa en vivo, pista contextual por herramienta, campo de
texto para la anotación nueva, borrador por clic con hit-test geométrico,
deshacer/rehacer, borrar todos, doble clic con cursor para volver a la
terminal y anclajes extrapolados si la vela original queda fuera del rango
cargado.

## Huecos conocidos (pendientes)

De la revisión de paridad quedan como siguientes pasos, no bloqueantes:

- **Edición de dibujos**: arrastrar anclas, cambiar color/grosor/estilo después
  de crear y panel de objetos (lista, bloquear, ocultar, duplicar).
- **Volume Profile como indicador**: perfil de rango visible y por sesión
  (hoy existe como dibujo fijo con POC/VAH/VAL).
- **Auto-herramientas**: líneas de tendencia, Fibonacci, horquilla y niveles
  clave automáticos.
- **Scripts de estructura de mercado** (BOS/CHoCH, order blocks, FVG,
  divergencias RSI, fractales, RVOL, timeframe superior) y los kits `structure`,
  `levels` y `order-flow` de openmarket: requieren marcadores sobre el precio
  en scripts wrun-ts.
- **Indicadores con marcadores sobre velas** (Pivot Points High/Low, Williams
  Fractal, MA Cross con señal): el motor nativo dibuja líneas, no marcadores.
- **Ichimoku**: falta relleno de nube y proyección al futuro (el motor no
  dibuja series en zona futura).
- Fuera de alcance razonable: datos on-chain, fundamentales, funding,
  open interest, correlación con otro símbolo o estacionalidad.
