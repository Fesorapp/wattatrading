# 04 · Riesgo y reglas de promoción

Nota Maestra del Coordinador/Teachme (la propone el Auditor). Los umbrales exactos y versionados viven en **`../rulesets/lab-rules-v1.json`**; esta nota es su lectura humana. Cambiar un umbral exige versión nueva del ruleset y no es retroactivo.

## Riesgo base (obligatorio en todos los niveles)

- **Mercado**: spot long/flat en v1. Prohibidos cortos, funding, margen y apalancamiento.
- **Tamaño por riesgo**: 1 % del capital por operación por defecto; **tope duro 2 %**.
- **Ruina**: 20 % máximo (`maxDrawdownPercent`) con cierre en apertura siguiente.
- **Stop de seguridad obligatorio**, anclado a la entrada; se toma el más cercano entre el de la estrategia y el de seguridad (solo se estrecha). Una salida por stop de seguridad se etiqueta `safety_stop` y cuenta como pérdida real.
- **Costes nunca nulos**: comisión taker 5 bps + half-spread 1 bp + slippage 2 bps por pata. Prueba de costes × 2 obligatoria en N2/N3.
- **Preflight**: el motor no crea el `LabRun` si falla (sin stop, stop del lado equivocado, riesgo > 2 %, ruina > 20 %, costes a cero o capital ≤ 0).
- **Aviso `sizedDown`**: si > 20 % de los trades tienen el tamaño recortado por la capa de riesgo → «no evaluable a tamaño real».
- **Aislamiento**: el Laboratorio **no puede ejecutar órdenes reales**. Sin claves de exchange ni endpoints de órdenes; nada de `lab/` entra en `settings`, `userdata.json`, `AppStateData` ni Supabase. La demo N3 es en papel y forward.

## Niveles del embudo

### N1 — estudio

- Hipótesis falsable registrada en `notes/01-hipotesis-y-estrategias.md`; reglas sin ambigüedad.
- Código compilable; `strategy.json` + `CHANGELOG.md`; `ruleset: "lab-rules-v1"`.
- Preflight OK (riesgo, ruina, stop de seguridad, costes no nulos).
- Dataset congelado con `sha256`, `quality` sin huecos prohibidos y vela en curso excluida.
- Partición IS/OOS 70/30 definida y OOS congelado.
- Buy & Hold neto publicado.
- **Muestra**: ≥ 10 operaciones cerradas o etiqueta «muestra insuficiente», nunca «rentable».

### N2 — candidata (backtest IS/OOS validado por el Auditor)

- Todo lo de N1 **+ hash de código** y **informe dual** (con y sin enfriamiento/ruina).
- **Partición**: 70/30 con OOS ≥ 25 % del histórico; OOS tocado **una sola vez** (OOS quemado = fallo).
- **Muestra mínima**: diario IS ≥ 30 / OOS ≥ 10; intradía IS ≥ 100 / OOS ≥ 30. Por debajo → «insuficiente», no sale de N1. Aviso «muestra corta» si OOS < 20 (diario) o < 50 (intradía).
- **Rentabilidad**: PF IS ≥ 1,30; PF OOS ≥ 1,20 **y** ≥ 0,7 × PF IS; neto OOS > 0; expectancy > 0 tras costes.
- **Caída**: MaxDD pico-valle ≤ 25 % en IS y en OOS.
- **Costes × 2**: neto OOS > 0 y PF ≥ 1,0.
- **Concentración y robustez**: neto sin las 3 mejores > 0; top-5 ≤ 60 % del bruto; ≥ 2 de 3 tercios IS positivos; ambas mitades OOS ≥ 0; vecinos ±20 % de parámetros con ≥ 70 % de ellos PF > 1,1 y sin acantilado; ≤ 4 parámetros.
- **B&H neto**: se compara con el mismo tramo; si gana menos y no tiene menor MaxDD → falla; si gana menos con menor MaxDD → lo valora el Auditor.
- **Sharpe**: OOS > 0,5 solo informativo.
- **Auditor**: veredicto `APROBAR`.

### N3 — demo congelada (forward en papel, nunca dinero real)

- Todo lo de N2 **+ congelado** (`frozenAt`, hashes, `oosEnd`); código y parámetros intactos; dataset forward congelado al inicio.
- **Duración mínima**: ≥ 4 semanas o ≥ 20 sesiones.
- **Operaciones forward**: ≥ 5; con < 10 el veredicto es «APROBAR CON RESERVA» (no aprobación plena).
- **Rentabilidad forward**: neto y PF forward ≥ 1,0.
- **Caída**: DD forward ≤ 1,25 × DD OOS y ≤ 25 % absoluto.
- **Backtest sombra** del mismo periodo forward: PF ≥ 0,5 × PF OOS.
- **Gobernanza**: 4 reportes semanales (`reports/YYYY-Www.md`), hashes sin cambios y veredicto `APROBAR` del Auditor.

## Pausa

Se **pausa y se audita** cuando ocurre cualquiera de estos disparadores:

- 2 pérdidas consecutivas, o caída > mitad del MaxDD OOS.
- DD forward > 1,25 × DD OOS o > 25 %.
- PF móvil de 20 trades < 1,0.
- 2 periodos de 4 semanas perdedores seguidos.
- Cambio de código o parámetros (pasa a versión nueva), divergencia con re-backtest sin causa, hash del dataset cambiado o 30 días sin datos ni reporte.

**Nunca «arreglar» en caliente**: no se toca la versión en demo ni el OOS. `PAUSAR` deja `state: "pausada"`, sin promover ni seguir demo; el Estratega puede proponer versión nueva y solo Teachme exime por escrito (sin promover).

## Clonación («gemelo»)

- Veredicto `CLONAR` o solicitud aprobada por el Auditor.
- **Exactamente 1 cambio** (un parámetro o una regla).
- El hijo nace en **N1** con `family` y `lineage` (`parentId`, `parentVersion`, `parentExpId`, `change: { target, from, to, rationale }`); el padre queda igual.
- **Máximo 2 clones activos por padre** y **3 ejecuciones por mutación**.

## Veredictos y jerarquía

- Veredictos: `APROBAR`, `PAUSAR`, `CLONAR`, `RECHAZAR`.
- Precedencia de mayor a menor severidad: **RECHAZAR > PAUSAR > CLONAR > APROBAR**. Si un check grave falla, el veredicto no puede ser más benigno.
- **Sin `APROBAR` del Auditor no se sube de nivel**: solo el Auditor concede el nivel (`levelGranted`) en `experiments/<exp-id>/audit.json`; el Ejecutor actualiza `strategy.json` y la nota 01.
- `RECHAZAR`: hipótesis a descartadas, sin más runs de esa versión; solo Teachme reabre. `CLONAR`: el Estratega crea el hijo con un único cambio. `PAUSAR`: se detiene la demo/promoción y se audita.

## Prohibiciones

- No escribir en `settings`, `userdata.json`, `AppStateData` ni Supabase.
- No re-optimizar tras ver el OOS ni reutilizar un OOS revelado.
- No usar cortos, funding, margen, apalancamiento ni costes a cero.
- No editar entradas pasadas de la bitácora ni reescribir hipótesis registradas.
