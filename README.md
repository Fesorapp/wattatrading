# Wattatrading

Terminal de trading de escritorio para Windows: gráfico de velas, cartera con P&L en tiempo real, órdenes a mercado y límite, lista de seguimiento y resumen de patrimonio. Escritorio nativo con Tauri 2 (WebView2) y backend de datos en Rust, sin Electron ni servidor externo.

Es un fork/derivado de [ChartDesk](https://github.com/0xh0ll0w/ChartDesk) con interfaz nueva en React + TypeScript, backend portado a Rust y empaquetado de escritorio con Tauri.

## Funcionalidad

- Gráfico de velas (TradingView Lightweight Charts) con barra de intervalos estilo TradingView (`1m → 1 mes`), rangos `1D → MAX`, volumen, cierre anterior y línea de precio. Si el intervalo pedido no cabe en el rango activo (p. ej. `5m` con `6M`), la app salta sola al mayor rango que Yahoo permite (`5D` para 5 min, `1D` para 1 min).
- Cada activo recuerda su rango e intervalo (BTC en 5 min, AAPL en diario); los activos que abres por primera vez heredan el último usado.
- Gráfico en tiempo real: con el mercado abierto (o en cripto, 24 h) las cotizaciones se piden cada 5 s, la última vela se mueve con cada tick (cierre, máximo, mínimo y volumen) y al cambiar de periodo se abre una vela nueva; cada 20 s se resincroniza con el backend sin perder zoom ni desplazamiento. Con el mercado cerrado el gráfico queda quieto.
- Visor ampliado (botón «Visor» o doble clic en el gráfico): riel de dibujo con línea de tendencia, horizontal, vertical, rectángulo, Fibonacci y borrador, más deshacer/rehacer/borrar; indicadores SMA, EMA, Bollinger, VWAP, RSI y MACD (estos dos en paneles propios); scripts personalizados con un mini-lenguaje seguro (variables `open/high/low/close/volume`, funciones `sma`, `ema`, `rsi`, `stdev`, `highest`, `lowest`, `change`, `shift`, `abs`, `sqrt`, `max`, `min`, operadores y `plot`); leyenda OHLC en vivo y panel de métricas del periodo (variación, rango medio, ATR, volatilidad estimada, volumen). Los dibujos se guardan por activo e intervalo y todo persiste al reabrir.
- Lista de seguimiento con sparklines, búsqueda remota y secciones (Favoritos, Índices, Cripto, Macro).
- Panel de órdenes: compra/venta a mercado y límite, porcentajes rápidos (25/50/Máx), validación de poder de compra y unidades disponibles.
- Ejecución de órdenes límite con las cotizaciones periódicas, historial y cancelación.
- Cartera FIFO con precio medio, P&L realizado/no realizado, día, efectivo y exposición; historial de patrimonio.
- Cinta de precios, tarjetas KPI con sparklines, gráfica de resumen y paleta de comandos (`Ctrl+K`).
- Datos de mercado vía Yahoo Finance (con caché y reintentos) y FRED; estado persistente en JSON con copias de seguridad.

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
npm run app:dev      # app de escritorio en desarrollo (Tauri + Vite)
npm run app:build    # instalador NSIS en src-tauri/target/release/bundle/nsis/
npm run dev          # solo interfaz en el navegador (modo demo, datos simulados)
npm run build        # typecheck + build del frontend
```

Si `tauri build` falla con `invalid value '1' for '--ci'`, ejecuta con `CI=false` en el entorno.

## Datos y privacidad

- Todo se ejecuta en local; no hay backend remoto.
- El estado de la cartera se guarda en `%APPDATA%\com.wattatrading.desktop\` (`userdata.json` + respaldos diarios).
- En el navegador (sin Tauri) la app usa un proveedor demo determinista con persistencia en `localStorage`, para revisar la interfaz sin conexión.

## Estructura

```
src/                 interfaz React (componentes, lib de dominio, estilos)
src-tauri/           app Tauri y backend Rust (market, upstream, cache, fred, storage)
```

## Licencia y créditos

- Código bajo **AGPL-3.0-only** (ver `LICENSE.txt`).
- Créditos de terceros en `THIRD-PARTY.txt` (ChartDesk, Lightweight Charts, Tremor Raw, Radix, Recharts, Motion, lucide, fuentes…).
- Los datos de mercado son informativos; las órdenes son simuladas sobre el efectivo de la cartera local.
