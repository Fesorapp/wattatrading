# Paridad con TradingView

Estado de los módulos, indicadores y herramientas de dibujo de WATATRADING
frente a la lista oficial de TradingView. Revisado el 2026-12-20.
Incluye la paridad por módulos de las fases 1-3 y la revisión de indicadores y
dibujo.

## Paridad por módulos (fases 1-3, 20-dic-2026)

| Módulo | Implementado | Pendiente / límites |
| --- | --- | --- |
| **Investigación y datos** (`src-tauri/src/extras.rs`) | Fundamentales, financieros, noticias, calendario, opciones, cribador, ganadores/perdedores, webhooks de Telegram/Discord y exportación a archivo (`save_export` con nombre saneado y único). | Datos de Yahoo/FRED según proveedor (pueden ir con retraso); FRED puede fallar por red/403 según entorno; los webhooks requieren credenciales del usuario; sin datos on-chain ni funding. |
| **Alertas** (`src/lib/alerts.ts`, `AlertsPanel`, `AlertEditorDialog`) | Hasta 200 reglas; condiciones de cruce de precio, cambio diario ±%, cruce de SMA/EMA, cruce de RSI, nuevo máximo/mínimo de 52 semanas, volumen ≥ x× la media, cruce de línea dibujada y recordatorio por fecha; recurrencia y enfriamiento; historial de 200; canales toast, notificación de escritorio, sonido, parpadeo del título, Telegram y Discord; pestaña propia. | La evaluación depende de las cotizaciones/velas que carga la app (no hay motor en segundo plano con la app cerrada); notificación de escritorio sujeta a permiso; Telegram/Discord requieren token/webhook. |
| **Gráfico** (`chartView.ts`, `PriceChart`, `ChartViewer`) | 11 tipos de serie, escalas Auto/Log/%/100 e invertida, zona horaria, horario extendido, retorno total, niveles automáticos S/R, volumen/cuadrícula/eventos, cuenta atrás, marcadores de dividendos/splits/resultados/noticias, exportación PNG, explorador de datos (tabla, estadísticas, gráfico rápido, historial, CSV local) y exportación CSV/TSV/JSON. | PNG es captura local del gráfico; CSV local en memoria (5 MB/50 000 filas); sin Volume Profile de sesión como indicador (sigue como dibujo fijo); sin histórico anterior paginado en el gráfico. |
| **Leyendas y configuración de indicadores** (`ChartViewer`, `PriceChart`, `IndicatorSettingsWindow`) | Leyenda propia por indicador y por panel con sus valores (o los del crosshair), botones de ocultar y configuración; fila «Ocultos» con chips para recuperarlos; ventana flotante arrastrable con descripción, módulos sí/no, parámetros numéricos, Restablecer, Ocultar/Mostrar y Quitar; scripts con ojo y ajustes en la leyenda. | La ventana edita parámetros (no color, grosor ni estilo de línea); ocultar deja de dibujar el indicador en lugar de atenuarlo; las leyendas de scripts en panel propio siguen mostrándose en la leyenda principal. |
| **Apariencia** (`appearance.ts`, `AppearanceMenu`) | 5 temas (Cyberpunk, Medianoche, Claro, Dorado y Abisal, azul petróleo con paneles de vidrio, verde menta y rosa empolvado), 3 esquemas (clásico, accesible, monocromo), 3 densidades, radios y brillo/efectos neón; atajos `Alt+I` y `Alt+P` en la ayuda. | Sin editor de temas personalizados. |
| **Lista de seguimiento** (`WatchSidebar`, `WatchTableView`, `WatchHeatmapView`, `ScreenerPanel`) | Vistas Lista/Tabla/Mapa de calor; tabla con 1S/1M/YTD/1A, RSI, SMA50/200, P/E, dividendo, capitalización y resultados; mapa por periodo y peso (capital/igual); cribador con presets, filtros numéricos, búsqueda, pantallas guardadas y CSV; listas con nombre. | La tabla y el mapa dependen de `fetch_screener` y de las cotizaciones (si falla el backend se usan las disponibles); falta reordenar/fijar elementos. |
| **Centro de análisis** (`ResearchDock` y paneles) | Detalles/fundamentales; rendimiento y riesgo (rentabilidad total, CAGR, volatilidad, máx. caída con pico/valle/recuperación, Sharpe, Sortino, beta, correlación, captura alcista/bajista, cruce dorado/muerte, gráfico de caída y comparativa SPY); financieros; noticias; agenda; comparar hasta 4 activos; opciones; notas/tesis; macro; mercados. | Beta/correlación/capturas solo frente a SPY; fundamentales solo acciones/ETF; opciones informativas con posible retraso (Yahoo); macro vía FRED. |
| **Tamaño de posición** (`positionSize.ts`, `PositionSizeDialog`) | Riesgo % o USD, largos/cortos, entrada/stop/objetivo, ATR, R:R, win rate de equilibrio, valor, apalancamiento y futuros ES/MES/NQ/MNQ/GC/MGC/CL/MCL. | Cálculo local e informativo; no descuenta comisiones/deslizamiento ni envía órdenes. |
| **Multi-gráfico** (`MultiChartWorkspace`) | 5 diseños (1, 2 columnas, 2 filas, 1+2, 2×2), sincronización de símbolo/intervalo/rango y crosshair (chip «Crosshair», activado por defecto), preset multi-temporalidad y hasta 30 diseños con nombre. El crosshair comparte la hora saltando a la vela más cercana de cada intervalo y, con el mismo símbolo, también el precio horizontal. | El crosshair sincroniza por tiempo (no por porcentaje de pantalla): con símbolos distintos cada panel usa el cierre de su vela y se oculta si la fecha es anterior a su histórico o cae fuera de su ventana visible. |
| **Cartera contable** (`ledger.ts`, `LedgerPanel`, `components/ledger/`) | Pestaña «Contable» separada de las órdenes de práctica; varias cuentas; movimientos de compra, venta, dividendo, split, depósito, retirada, comisión e interés; FIFO con realizado corto/largo; posiciones con P&L y peso; efectivo; XIRR; TWR aproximado; evolución y asignación; importación CSV/TSV con detección de columnas y omisión de duplicados. | TWR aproximado; importación local; valoración con las cotizaciones disponibles (pueden ir con retraso). |
| **Dibujos y plantillas** (`ChartViewer`, `drawings.ts`, `drawingsPrimitive.ts`) | Lista de objetos (ocultar, bloquear, duplicar, eliminar), imán al OHLC, permanencia de herramienta, deshacer de 50 pasos, respeto de ocultos/bloqueados y hasta 30 plantillas de indicadores. | Arrastrar/mover anclas de dibujos ya creados y cambiar color/grosor/estilo después de crear. |
| **Respaldo** (`BackupDialog`) | Exportar y restaurar toda la configuración y el estado en JSON desde el botón «Respaldo y datos». | La importación reemplaza el estado actual (la interfaz lo advierte); el respaldo es local. |

## Indicadores nativos (91)

Todos en `src/lib/indicators.ts` (`INDICATOR_META` + `computeIndicator`), con
parámetros editables, paneles propios y título en español. En el visor se
buscan por nombre o concepto y se filtran por categoría.

| Categoría | Indicadores |
| --- | --- |
| Estrategias (1) | Multi-estrategias LPWN (Lupown): Squeeze Momentum (área), estado de compresión, ADX, RSI, RSI+MFI, Cipher (WaveTrend) y divergencias; módulos opcionales DI ±, AO, MACD, estocástico, Koncorde, CCI y ballena, todos escalados con `ni/scale` |
| Medias (16) | SMA, EMA, WMA, SMMA/RMA, DEMA, TEMA, HMA, ALMA, VWMA, KAMA, McGinley, LSMA, pendiente de regresión, MA2, MA3, Guppy |
| Bandas (13) | Bollinger, Envelopes, Keltner, Donchian, canal de precio, canal de medias, BBW, %B, error estándar, desviación estándar, volatilidad histórica, ATR, 52 semanas (365 días reales) |
| Tendencia (15) | SuperTrend, PSAR, Ichimoku, Alligator, ADX (+DI/−DI), Aroon, Vortex, Choppiness, Mass Index, Chande Kroll, Chandelier Exit, Volatility Stop, ASI, pivotes estándar, pivotes Fibonacci, Zig Zag |
| Osciladores (27) | RSI, MACD, Estocástico, Stoch RSI, CCI, Williams %R, CMO, Momentum, ROC, TRIX, Ultimate, Awesome, Accelerator, Fisher, KST, Klinger, RVI (SWMA), TSI, Connors RSI, Coppock, DPO, Price Oscillator, BOP, SMI, Chaikin Volatility, Ulcer Index, ADR |
| Volumen (15) | VWAP (con bandas de desviación), OBV, MFI, ADL, oscilador de Chaikin, CMF, EOM, EFI, PVT, volumen neto, CVD aproximado, NVI, PVI, volumen, Volume Oscillator |
| Otros (3) | precio medio, precio típico, precio mediano |

Notas de cálculo: el VWAP reinicia en cada sesión y en velas diarias o mayores
equivalentes al precio típico; el RVI usa SWMA (1, 2, 2, 1) / 6; Chande Kroll hace
la segunda pasada de máximos/mínimos; las velas diarias y pivotes agrupan por
día UTC. El LPWN reproduce la escala dinámica `ni/scale` del Pine de Lupown
(con `|ni|` si el máximo acumulado del Squeeze es negativo) y omite lo que no
tiene equivalente nativo: etiqueta de estado (`label.new`), alertas, `bgcolor` y
rellenos entre líneas; Bollinger y Keltner comparten la longitud `BB/KC` y el
cruce de compresión usa blanco en lugar de negro.

## Scripts wrun-ts (34 scripts, kit de 53 clases públicas + 26 extra)

Biblioteca instalable en el visor (`src/lib/wrun/catalog.ts`) con más de 50
clases TA compatibles con el formato wrun-ts (`//@lang=wrun-ts`,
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

- **Edición de dibujos**: el panel de objetos (ocultar, bloquear, duplicar,
  eliminar), el imán al OHLC, la permanencia de herramienta y el historial de
  deshacer (50 pasos) ya están; quedan arrastrar/mover anclas y cambiar
  color/grosor/estilo después de crear.
- **Volume Profile como indicador**: perfil de rango visible y por sesión
  (hoy existe como dibujo fijo con POC/VAH/VAL).
- **Auto-herramientas**: los niveles automáticos de soporte/resistencia ya se
  dibujan como capa del gráfico; siguen pendientes las líneas de tendencia,
  Fibonacci, horquilla y niveles clave automáticos.
- **Scripts de estructura de mercado** (BOS/CHoCH, order blocks, FVG,
  divergencias RSI, fractales, RVOL, timeframe superior) y los kits `structure`,
  `levels` y `order-flow`: requieren marcadores sobre el precio
  en scripts wrun-ts.
- **Indicadores con marcadores sobre velas** (Pivot Points High/Low, Williams
  Fractal, MA Cross con señal): el motor nativo dibuja líneas, no marcadores.
- **Ichimoku**: falta relleno de nube y proyección al futuro (el motor no
  dibuja series en zona futura).
- **Correlación/beta**: se calculan frente a SPY; falta elegir un benchmark
  arbitrario.
- **Otros límites de las fases 1-3**: el TWR de la cartera contable es
  aproximado, la importación de cartera es local, los webhooks de Telegram y
  Discord requieren credenciales del usuario y los datos de fundamentales,
  noticias y opciones son de Yahoo según proveedor.
- Fuera de alcance razonable (siguen pendientes): datos on-chain, funding de
  futuros, open interest de futuros y estacionalidad.
