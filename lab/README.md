# Laboratorio de Aprendizaje, Backtesting y Demos

Simulación educativa de estrategias sobre datos históricos. **Nada de aquí toca trading real**: no hay claves de exchange, ni endpoints de órdenes, ni dinero real. La demo N3 es en papel y avanza en el tiempo (forward). Las estrategias cripto de `lab-rules-v1` son **solo largo/flat en spot**; `lab-rules-v2` añade cortos y forex (USDJPY 5M de Candl Replay) mediante perfiles de ejecución editables por plantilla; `lab-rules-v3` (motor `0.3.0`) simula cuentas realistas de 100 $ editables, con margen y apalancamiento solo en forex (lote 0,01–1,0, margen máx. 30 %) y P&L de USDJPY convertido a dólares. El motor `0.4.0` añade el tamaño por margen × apalancamiento en cripto (p. ej. 5 % × 10 = 50 $ de posición con 5 $ de garantía y liquidación si se agota) y el creador de estrategias local de la app sobre las mismas reglas.

Todo lo que vive en `lab/` es local y versionado en git; **no entra en el bundle de la app ni en la sincronización** (ni `settings`, ni `userdata.json`, ni Supabase).

## Mapa de carpetas

| Ruta | Contenido |
|---|---|
| `rulesets/lab-rules-v1.json` | Umbrales versionados del embudo N1 → N2 → N3, costes, riesgo, pausa, clonado y veredictos para cripto spot solo largo. Cambiar un umbral = versión nueva del ruleset. |
| `rulesets/lab-rules-v2.json` | Añade cortos, forex USDJPY 5M (Candl Replay) y perfiles de ejecución editables con costes no nulos; no es retroactivo con v1. |
| `rulesets/lab-rules-v3.json` | Cuenta realista de 100 $ editable, margen y apalancamiento forex (1:100 base, lote 0,01–1,0, margen máx. 30 %) y corrección de conversión yenes → dólares en USDJPY; no es retroactivo con v2. |
| `templates/` | Plantillas de `strategy.json`, `experiment.json`, `audit.json` y Reporte Semanal. |
| `notes/` | Notas Maestras: `01-hipotesis-y-estrategias.md`, `02-datos-y-metodologia.md`, `03-bitacora-de-experimentos.md`, `04-riesgo-y-reglas-de-promocion.md`. |
| `strategies/<strategy-id>/` | Ficha `strategy.json`, código `strategy.wrun.ts` y `CHANGELOG.md` por estrategia (id kebab-case estable). |
| `experiments/<exp-id>/` | `experiment.json` (inputs congelados + métricas + hashes), `trades.json`, `audit.json` en el run auditado. |
| `data/registry.json` | Catálogo de datasets con id y sha256 de cada uno. |
| `reports/YYYY-Www.md` | Reporte Semanal (semana ISO). |
| `cache/` | Salidas del runner (curvas, fills, logs, barridos). **Ignorado por git** (`.gitignore`). |
| `rulesets/`, `templates/`, `notes/`, `data/`, `reports/`, `strategies/`, `experiments/` | Versionados. Los directorios vacíos se sostienen con `.gitkeep`. |

Detalle de arquitectura y esquemas: `../LAB_ARCHITECTURE_BLUEPRINT.md` (§4 y §6).

## Ejecutar un experimento

El runner headless usa el mismo motor que la vista del Laboratorio y los datasets congelados del registro:

```powershell
npx tsx scripts/lab-run.mjs --strategy <id> --kind both
```

(`--kind both` ejecuta IS y OOS de la misma versión; también admite `is`, `oos`, `sweep`, `stress` y `shadow`.) El runner verifica el sha256 del dataset contra `data/registry.json` y aborta si no coincide, escribe `experiments/<exp-id>/{experiment.json, trades.json}` y deja lo pesado en `cache/runs/<exp-id>/` (ignorado por git).

### Tests

```powershell
npm run lab:test
```

Cubre el núcleo del motor, la capa de riesgo, las métricas y las pruebas de invariante de aislamiento.

## Historial de velas

Las velas se guardan como NDJSON por serie (una vela cerrada por línea) en:

```text
%APPDATA%\com.wattatrading.desktop\lab\history\<exchange>\<symbol>\<interval>.ndjson
```

junto a un `meta.json` por serie (`firstTime`, `lastTime`, `count`, `source`, `updatedAt`, `sha256`).

- **v1**: solo **Binance y Bybit spot**; tope de **9000 velas por dataset**; solo **velas cerradas** (la vela en curso se excluye); **sin huecos** (en cripto 24/7 `t[i+1] − t[i] != step` es hueco no permitido y el dataset se rechaza o se trocea).
- **v2**: añade **Candl Replay** como fuente forex para **USDJPY 5M UTC** (rango de prueba 2022-01-01 → 2026-11-12, descarga local por años, uso personal sin redistribución). En forex se permiten huecos de rollover, fin de semana y festivos; los huecos intradía no justificables rechazan el dataset. Tope de 500.000 velas y perfiles de ejecución editables (riesgo, stop, lado y costes en bps o pips, siempre mayores que cero).
- Tiempo en **segundos Unix UTC**, hora de apertura, OHLCV canónico; duplicados, barras no monótonas u OHLC inválido se descartan y se cuentan en `quality`.
- El índice versionado de datasets es `data/registry.json` (id, fuente, tramo, `bars`, `sha256`, `quality`). La caché local de velas no se versiona.

## Reglas de oro

- Una hipótesis = una idea falsable, registrada en la nota 01 antes de ejecutar.
- Un clon = exactamente un cambio (parámetro o regla).
- Máximo 4 parámetros por estrategia.
- Una hipótesis fallida no se reescribe: se registra otra.
- Costes obligatorios y no nulos: en cripto v1, 5 bps de comisión taker, 1 bp de medio spread y 2 bps de deslizamiento por pata; en v2 cada plantilla define su perfil (Tokyo Fix USDJPY: spread de 1 pip por lado, sin comisión ni deslizamiento por defecto) y el usuario puede editarlo sin dejarlo a cero.
- Solo el Auditor concede nivel (`audit.json` con `levelGranted`); sin veredicto `APROBAR` no se sube de nivel.
- Nunca «arreglar» una estrategia en caliente: si salta la pausa, se pausa y se audita.

## Aislamiento

- Prohibido escribir en `settings`, `userdata.json`, `AppStateData` o Supabase.
- `lab/**` está excluido de `oxlint` (`.oxlintrc.json` → `ignorePatterns`) y de `tsconfig.app.json` (que solo incluye `src`).
- Ningún archivo de `lab/` se importa desde el bundle de la app: la vista del Laboratorio, cuando exista, leerá estos datos por comandos/IPC locales.
