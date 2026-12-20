# WATATRADING

[![Licencia: AGPL-3.0](https://img.shields.io/badge/licencia-AGPL--3.0-blue.svg)](LICENSE.txt)
![Versión](https://img.shields.io/badge/versi%C3%B3n-0.1.0-informational)
![Plataforma](https://img.shields.io/badge/plataforma-Windows%2010%2F11-0078D6)
<!-- Insignia dinámica del CI: se activa cuando el repositorio sea público
[![CI](https://github.com/angelofesor-droid/wattatrading/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/angelofesor-droid/wattatrading/actions/workflows/ci.yml)
-->

Terminal de trading de escritorio para Windows: gráfico de velas, visor de análisis estilo TradingView, cartera con P&L en tiempo real, órdenes a mercado y límite, lista de seguimiento y resumen de patrimonio. Escritorio nativo con **Tauri 2** (WebView2) y backend de datos en **Rust**, sin Electron ni servidor externo.

Es un fork/derivado de [ChartDesk](https://github.com/0xh0ll0w/ChartDesk) con interfaz nueva en React + TypeScript, backend portado a Rust y empaquetado de escritorio con Tauri.

> **Estado:** `v0.1.0` — funcional y empaquetada (instalador NSIS para Windows 64 bits). En desarrollo activo; ver [ROADMAP.md](ROADMAP.md).

## Capturas

Las capturas están tomadas de la interfaz en **modo demo** (mismos componentes que la app de escritorio, con datos sintéticos).

![Terminal de WATATRADING: gráfico de velas de AAPL, lista de seguimiento, cartera, panel de órdenes y evolución del patrimonio](docs/screenshots/terminal.png)

| | |
| --- | --- |
| ![Visor ampliado: indicadores EMA, Bollinger, RSI y MACD, línea de tendencia y retroceso de Fibonacci](docs/screenshots/visor-dibujos.png) | ![Testador de estrategias: métricas, curva de capital y lista de operaciones](docs/screenshots/testador.png) |
| **Visor ampliado.** Indicadores nativos (EMA, Bollinger, RSI, MACD, VWAP) con paneles propios, línea de tendencia y retroceso de Fibonacci entre las 73 herramientas de dibujo. | **Testador.** Estrategia wrun-ts de ruptura Donchian con métricas del bróker, curva de capital, operaciones y marcadores sobre las velas. |
| ![Explorador de mercados con la búsqueda «bitcoin» agrupada por exchange](docs/screenshots/explorador-mercados.png) | ![Diálogo de scripts: estrategias instaladas y biblioteca de wrun-ts](docs/screenshots/scripts-biblioteca.png) |
| **Explorador de mercados.** `Ctrl+K` con filtros por categoría y exchange (Yahoo Finance, Binance, Binance Futuros, Coinbase, Bybit y Bybit Futuros). | **Scripts wrun-ts.** Biblioteca de indicadores y estrategias instalables, ajustes por script y resumen de resultados. |

## Funcionalidad

### Gráfico

- Velas (TradingView Lightweight Charts) con barra de intervalos estilo TradingView (`1m → 1 mes`), rangos `1D → MAX`, volumen, cierre anterior y línea de precio.
- Si el intervalo pedido no cabe en el rango activo (p. ej. `5m` con `6M`), la app salta sola al mayor rango que Yahoo permite (`5D` para 5 min, `1D` para 1 min).
- Cada activo recuerda su rango e intervalo (BTC en 5 min, AAPL en diario); los activos nuevos heredan el último usado.
- **Tiempo real:** con el mercado abierto (o en cripto, 24 h) las cotizaciones se piden cada 5 s, la última vela se mueve con cada tick (cierre, máximo, mínimo y volumen) y al cambiar de periodo se abre una vela nueva; cada 20 s se resincroniza con el backend sin perder zoom ni desplazamiento. Con el mercado cerrado el gráfico queda quieto.

### Visor ampliado

Se abre con el botón **«Visor»** o con doble clic sobre el gráfico, y se cierra con **«Volver»** o `Esc`.

- **Dibujos:** **73 herramientas** agrupadas en 8 menús (Líneas, Canales, Fibonacci y Gann, Horquillas, Formas, Anotaciones, Patrones, Posición y medición): tendencias y rayos, canal paralelo, canal de regresión lineal, techos y suelos planos, canal disjunto, VWAP anclado, retrocesos/extensiones/canal/tiempo/abanico/círculos/arcos/cuña/espiral de Fibonacci, cajas y abanicos de Gann, horquillas estándar/Schiff/Schiff modificada/interior, rectángulo (también girado), círculo, elipse, triángulo, polilínea, pincel, resaltador, curva, arco, texto, nota, llamada, etiquetas y banderas, patrones XABCD/Cypher/ABCD/HCH/Elliott, ciclos, línea seno, posiciones larga/corta, pronóstico, rangos, medición y perfil de volumen fijo con POC/VAH/VAL. Borrador por clic, deshacer/rehacer (`Ctrl+Z` / `Ctrl+Y`), borrar todos, pista contextual y vista previa mientras se traza. Se guardan por activo e intervalo (`"NVDA|1m"`) y siguen anclados a precio y tiempo al cambiar de rango, zoom o intervalo.
- **Indicadores:** **90 indicadores nativos** en 6 categorías (Medias, Bandas, Tendencia, Osciladores, Volumen, Otros) con buscador y filtros en el catálogo: medias (SMA, EMA, WMA, SMMA, DEMA, TEMA, HMA, ALMA, VWMA, KAMA, McGinley, LSMA, Guppy…), bandas y volatilidad (Bollinger, Keltner, Donchian, ATR, VWAP con bandas…), tendencia (SuperTrend, PSAR, Ichimoku, Alligator, ADX, Aroon, pivotes estándar/Fibonacci, Chandelier Exit, Volatility Stop…), osciladores (RSI, MACD, Estocástico, CCI, Williams %R, Fisher, KST, Connors RSI, SMI…) y volumen (OBV, MFI, ADL, CMF, CVD, NVI/PVI…), con parámetros editables y paneles propios. Ver [docs/PARIDAD.md](docs/PARIDAD.md).
- **Scripts wrun-ts:** indicadores y estrategias en sintaxis TypeScript (AssemblyScript 0.27.37) compilados a WebAssembly en tu equipo y ejecutados vela a vela con el mismo esquema que [openmarket.xyz](https://openmarket.xyz): marcador `//@lang=wrun-ts`, `param(...)`/`param.choice`, `output(...)` con estilos y paneles inferiores, `strategy(...)`, estado de módulo, `onStart()`/`onBar()`, `bar.*`, kit TA de más de 50 clases y **ajustes por script** (parámetros, color y visibilidad). Incluye **Biblioteca** con 21 indicadores y estrategias instalables, **testador** bajo el gráfico (métricas, curva de capital, operaciones y marcadores en las velas), **Copiar para IA** y **Convertir desde Pine** (subconjunto open source) con avisos. Los scripts antiguos del mini-lenguaje siguen funcionando. Ver [docs/SCRIPTING.md](docs/SCRIPTING.md). *No ejecuta Pine Script de TradingView tal cual.*
- **Leyenda OHLC en vivo** bajo el símbolo y **panel de métricas** del periodo: último precio, variación, apertura, máximo, mínimo, rango medio, ATR (14), volatilidad anual estimada, volumen total/medio y número de velas.
- Todo (dibujos, indicadores, scripts) persiste al reabrir la app.

### Agentes de IA (MCP)

- **Servidor MCP** por stdio en el mismo ejecutable (`wattatrading.exe --mcp`, protocolo `2025-06-18`): 21 herramientas para que Claude Desktop, Claude Code, Cursor u otro cliente compatible consulte el estado, navegue por activos, abra paneles, edite la lista de seguimiento, opere en la cartera simulada, instale y ajuste scripts, ejecute el testador (métricas del bróker y operaciones) y consulte datos de mercado (Yahoo Finance, Binance Spot/Futuros, Coinbase, Bybit y FRED). Incluye el recurso `wata://docs/scripting` con la guía de wrun-ts.
- Con la app abierta, las órdenes llegan por un **puente local** (`127.0.0.1` + token en `bridge.json`) y se ejecutan con los mismos setters que los botones: el gráfico, el testador y los avisos cambian en pantalla y se guardan como siempre. Con la app cerrada funcionan las herramientas de mercado y la lectura de la última cartera guardada. Ver [docs/MCP.md](docs/MCP.md).

### Cartera y seguimiento

- **Explorador de mercados** (`Ctrl+K` y buscador de la lista): filtros por categoría (acciones, futuros, cripto, materias primas, índices, divisas) y por exchange con API pública (Yahoo Finance, Binance Spot, Binance Futuros, Coinbase, Bybit y Bybit Futuros), resultados agrupados por exchange con símbolo legible y cotización, y elección directa al gráfico. Los símbolos usan prefijo (`BINANCE:BTCUSDT`, `COINBASE:BTC-USD`, `BYBIT:BTCUSDT`); sin prefijo siguen siendo de Yahoo Finance. Cada exchange tiene sus intervalos y velas reales (paginación en Binance y remuestreo en Coinbase).
- Lista de seguimiento con sparklines, búsqueda remota, filtros de categoría/exchange y secciones (Favoritos, Índices, Cripto, Macro).
- Panel de órdenes: compra/venta a mercado y límite, porcentajes rápidos (25/50/Máx), validación de poder de compra y unidades disponibles.
- Ejecución de órdenes límite con las cotizaciones periódicas, historial y cancelación.
- Cartera FIFO con precio medio, P&L realizado/no realizado, día, efectivo y exposición; historial de patrimonio.
- Cinta de precios, tarjetas KPI con sparklines, gráfica de resumen y paleta de comandos (`Ctrl+K`).
- Datos de mercado vía Yahoo Finance, Binance (Spot y Futuros USDⓈ-M), Coinbase Exchange y Bybit (Spot y Futuros lineales), todos con API pública sin clave, más FRED; caché TTL y último dato bueno ante fallos. Estado persistente en JSON con copias de seguridad.

## Stack

- **Escritorio:** Tauri 2 (ventana sin marco, barra propia, Mica en Windows 11).
- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS v4, primitivas shadcn/ui sobre Radix + cmdk, gráficas Tremor (adaptadas), Recharts, Lightweight Charts, Motion, lucide-react, Inter y Geist Mono locales.
- **Backend:** Rust (comandos Tauri) — `reqwest`, `serde`, `tokio`, `time`; caché en memoria, almacenamiento atómico con respaldo diario.

## Requisitos

- Windows 10/11 con WebView2 (incluido en Windows 11).
- Node.js 20+ y Rust estable (para compilar).
- Para el instalador NSIS, `tauri build` descarga las herramientas la primera vez.

## Comandos

```bash
npm install          # dependencias del frontend
npm run dev          # solo interfaz en el navegador (modo demo, datos simulados)
npm run build        # typecheck + build del frontend
npm run lint         # oxlint
npm run app:dev      # app de escritorio en desarrollo (Tauri + Vite)
npm run app:build    # ejecutable + instalador NSIS en src-tauri/target/release/bundle/nsis/
```

Si `tauri build` falla con `invalid value '1' for '--ci'`, ejecuta con `CI=false` en el entorno:

```powershell
$env:CI = 'false'; npm run app:build
```

Pruebas del backend:

```bash
cargo test --manifest-path src-tauri/Cargo.toml
```

## Estructura

```
wattatrading/
├─ src/                     interfaz React
│  ├─ components/           pantallas y componentes (PriceChart, ChartViewer, …)
│  ├─ components/ui/        primitivas shadcn/ui (Radix)
│  ├─ components/tremor/    tarjetas y gráficas Tremor adaptadas
│  └─ lib/                  dominio: mercado, indicadores, scripts, dibujos, cartera
├─ src-tauri/               app Tauri y backend Rust (market, upstream, cache, storage, fred, bridge, mcp)
├─ docs/                    arquitectura, paridad, referencia de scripts y guía MCP
│  └─ screenshots/          capturas usadas en el README
├─ .github/                 CI y plantillas de issues / pull requests
├─ CHANGELOG.md             historial de versiones
├─ ROADMAP.md               estado, próximos pasos e ideas
└─ CONTRIBUTING.md          convenciones de trabajo
```

## Documentación

| Documento | Contenido |
| --- | --- |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Cómo está montada la app: capas, módulos, flujos de datos, persistencia y visor. |
| [docs/PARIDAD.md](docs/PARIDAD.md) | Cobertura de indicadores y herramientas de dibujo frente a TradingView y openmarket.xyz, y huecos pendientes. |
| [docs/SCRIPTING.md](docs/SCRIPTING.md) | Referencia de scripts wrun-ts: kit TA, estrategias, testador, biblioteca y conversor Pine. |
| [docs/MCP.md](docs/MCP.md) | Servidor MCP para agentes de IA: configuración, puente local, herramientas y recursos. |
| [ROADMAP.md](ROADMAP.md) | Qué está hecho, qué sigue y notas para retomar el trabajo. |
| [CHANGELOG.md](CHANGELOG.md) | Cambios por versión. |
| [CONTRIBUTING.md](CONTRIBUTING.md) | Convenciones de código, commits y verificación. |
| [THIRD-PARTY.txt](THIRD-PARTY.txt) | Créditos y licencias de terceros. |

## Datos y privacidad

- Todo se ejecuta en local; no hay backend remoto.
- El estado de la cartera y las preferencias se guardan en `%APPDATA%\com.wattatrading.desktop\` (`userdata.json` + respaldos diarios).
- El servidor MCP (`wattatrading.exe --mcp`) se comunica por stdio; con la app abierta usa un puente local en `127.0.0.1` con token aleatorio (`bridge.json`), que se borra al cerrar la app. Nada se expone a la red.
- En el navegador (sin Tauri) la app usa un proveedor demo determinista con persistencia en `localStorage`, para revisar la interfaz sin conexión.

## Licencia y créditos

- Código bajo **AGPL-3.0-only** (ver `LICENSE.txt`).
- Créditos de terceros en `THIRD-PARTY.txt` (ChartDesk, Lightweight Charts, Tremor Raw, Radix, Recharts, Motion, lucide, fuentes…).
- Los datos de mercado son informativos; las órdenes son simuladas sobre el efectivo de la cartera local. Wattatrading no está afiliado a Yahoo ni a TradingView.
