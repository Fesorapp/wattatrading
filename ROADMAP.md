# Hoja de ruta

Estado y próximos pasos de WATATRADING. Este archivo es también el punto de traspaso entre sesiones: si retomas el proyecto, empieza por aquí y por [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Estado actual

- **Versión:** `0.1.0` (19 de diciembre de 2026).
- **Base:** app de escritorio Tauri 2 (Windows), instalador NSIS funcional (`src-tauri/target/release/bundle/nsis/WATATRADING_0.1.0_x64-setup.exe`).
- **Verificación:** `npx tsc -b` sin errores; `npm run lint` sin errores (quedan avisos menores de hooks); `cargo test` con 11 pruebas en verde; lenguaje de scripts con 52 casos en verde (vía `jiti`); visor probado en navegador (modo demo) y en escritorio con datos reales de BTC-USD; identidad WATATRADING comprobada en la app recompilada.
- **Repositorio:** git inicializado en la rama `main`, sin remoto configurado todavía.

## Hecho

### Aplicación base

- [x] Fork de ChartDesk: identidad, paleta oscura, tokens, fuentes Inter y Geist Mono.
- [x] Backend Rust: Yahoo Finance, FRED, caché, reintentos, estado JSON con respaldos.
- [x] Ventana sin marco con barra propia y Mica; instalador NSIS.
- [x] Cartera FIFO, órdenes a mercado y límite, historial de patrimonio, lista de seguimiento, KPI, cinta de precios y paleta de comandos.
- [x] Modo demo en navegador con persistencia en `localStorage`.

### Gráfico

- [x] Barra de intervalos `1m → 1 mes` y rangos `1D → MAX`.
- [x] Ajuste automático de rango según intervalo y memoria de rango/intervalo por activo.
- [x] Tiempo real: tick de la vela actual, vela nueva por periodo y resincronización silenciosa cada 20 s.

### Visor ampliado

- [x] Apertura por botón «Visor» o doble clic; cierre con «Volver» o `Esc`.
- [x] Dibujos (tendencia, horizontal, vertical, rectángulo, Fibonacci) con borrador, deshacer/rehacer, borrar todo y persistencia por activo e intervalo.
- [x] Indicadores SMA, EMA, Bollinger, VWAP, RSI y MACD con parámetros editables y paneles propios para osciladores.
- [x] Scripts propios con mini-lenguaje seguro y editor con validación.
- [x] Sintaxis de scripts estilo TradingView: prefijos `ta.*`/`math.*`, comparaciones y lógica, ternario, `crossover`/`crossunder`, `nz`, funciones matemáticas extra y `plot` con `title`/`color`. Referencia en `docs/SCRIPTING.md`.
- [x] Leyenda OHLC en vivo y panel de métricas del periodo.
- [x] Identidad WATATRADING: wordmark neón más grande en la barra, logo cyberpunk (cian/lime/magenta, cortes glitch, nodos), favicon e iconos de escritorio regenerados con `npx tauri icon src-tauri/icons/app-icon.svg`.

## Próximos pasos

Ordenados por valor para quien usa la app. Marca cada punto al completarlo y anótalo en `CHANGELOG.md`.

1. **Más indicadores integrados**
   - Estocástico, ATR/ADX, OBV, Williams %R, Donchian o SuperTrend, reutilizando el motor de `src/lib/indicators.ts` y la metadata `INDICATOR_META`.

2. **Más herramientas de dibujo**
   - Canal paralelo, línea extendida/rayo, texto/nota, selección de un dibujo para recolorear o mover, y ajuste fino a OHLC.

3. **Alertas y gestión de riesgo**
   - Alertas de precio sobre símbolos y niveles; stop-loss / take-profit asociados a posiciones.

4. **Más histórico**
   - Cargar velas anteriores al arrastrar hacia la izquierda (paginación del histórico de Yahoo).

5. **Comparación y organización**
   - Comparar un activo contra un índice (p. ej. S&P 500) en el mismo gráfico.
   - Reordenar y fijar elementos de la lista de seguimiento; exportar velas u operaciones a CSV.

6. **Distribución**
   - Firma de código del instalador, auto-actualizador y flujo de GitHub Releases.
   - Publicar el repositorio en GitHub y activar la CI incluida en `.github/workflows/ci.yml`.

7. **Indicadores de TradingView: importador Pine abierto y catálogo instalable**
   - **Investigado (19-dic-2026):** Pine Script es propietario de TradingView y su motor solo corre en sus servidores; no hay runtime/compilador oficial que se pueda incrustar ni API pública oficial para listar, ejecutar o instalar scripts de la comunidad. Los scripts publicados como *open-source* dejan ver su código (licencia MPL-2.0 por defecto, sujetos a las reglas de TradingView); los *protected* e *invite-only* no permiten ver el código. Los scrapers/APIs de terceros no son oficiales y no dan ejecución en local.
   - **Plan recomendado:**
     - Traductor de un subconjunto de Pine abierto pegado por el usuario (`//@version`, `indicator()`, `input.int/float/source/bool`, `ta.sma/ema/rsi/stdev/highest/lowest/crossover/crossunder/change`, `plot(... title=, color=color.*)`, `hline`, `color.*`, asignaciones y expresiones compatibles). Mostrar avisos de lo omitido (`request.security`, `plotshape`, `bgcolor`, arrays, objetos, tablas, bucles, funciones…) y validar con `runScript` antes de instalar.
     - Pestaña **Tienda / Catálogo** en el diálogo del visor con indicadores propios listos para instalar/desinstalar (el usuario elige qué instalar; guardar `catalogId`/`origin` en `settings.scripts` y sanear en `sanitizeScripts`). No scrapear ni redistribuir scripts ajenos.
   - *Sigue sin ser Pine Script completo: no ejecuta scripts de TradingView tal cual (protegidos, invite-only o con features no soportadas).*

8. **Scripts (siguiente nivel)**
   - `plotshape` / señales visuales sobre velas, estilos de línea y `hline`, entradas `input()` para parámetros del usuario.

## Ideas aparcadas

- Compatibilidad Pine más amplia (funciones de usuario, bucles, `plotshape`, `bgcolor`, `request.security`); mucho esfuerzo para cobertura parcial.
- Modo claro / densidad ajustable de interfaz.
- Backtesting de scripts sobre el histórico visible.

## Notas para retomar

- El visor vive en `src/components/ChartViewer.tsx`; el motor de gráfico reutilizable (con `workspace` opcional para dibujos/indicadores/scripts) está en `src/components/PriceChart.tsx`.
- Los scripts se interpretan en `src/lib/script.ts` (tokenizador + parser + evaluador, sin `eval`). Al cambiar el lenguaje, actualiza `docs/SCRIPTING.md` y la ayuda del diálogo del visor.
- Los indicadores y sus cálculos están en `src/lib/indicators.ts`; los dibujos, en `src/lib/drawings.ts` y `src/lib/drawingsPrimitive.ts`.
- El estado persistente incluye `settings.chartDrawings`, `settings.indicators` y `settings.scripts`; `normalizeState` en `src/lib/trading.ts` los sanea al cargar.
- Antes de dar algo por terminado: `npx tsc -b`, `npm run lint`, `npm run build` y, si aplica, `$env:CI='false'; npm run app:build`.
- Para probar `runScript` sin abrir la app se puede usar `jiti` (ya está en `node_modules`) con `tsconfigPaths` apuntando a `tsconfig.app.json`; así se ejecutan los módulos TypeScript con los alias `@/`.
- Toda la documentación de trabajo está en el repositorio (no depende del historial de conversaciones).
