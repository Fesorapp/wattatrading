# 03 · Bitácora de experimentos

Nota Maestra del Ejecutor. **Append-only**: no se edita ni se borra una entrada; corregir algo = añadir una entrada nueva que enlace a la anterior.

## Formato de entrada

Cada run añade una entrada con esta forma:

```markdown
## YYYY-MM-DD · <exp-id>

- **Hipótesis**: H-### (enlace a `notes/01-hipotesis-y-estrategias.md`).
- **Estrategia / versión**: `<strategy-id>` vX.Y.Z · `codeSha256`: `<sha256>`.
- **Pregunta**: qué se quiere responder con este run.
- **Cambio vs run anterior**: `ninguno` (primera versión) o el único cambio (parámetro/regla) respecto al padre.
- **Dataset**: `<datasetId>` · `sha256:…` · tramo `from → to` · `quality` (gaps/duplicates/dropped).
- **Kind**: `is | oos | sweep | stress | shadow`.
- **Params / inputs**: valores materializados y costes (5/1/2 bps), sizing, stop de seguridad.
- **Métricas**: trades, neto, PF, MaxDD %, expectancy R, B&H neto, `tradesSizedDown`; o «muestra insuficiente».
- **Veredicto**: `APROBAR | PAUSAR | CLONAR | RECHAZAR` + `auditId` si lo hay.
- **Observaciones**: hechos objetivos del run (flags, warnings, incidencias).
- **Artefactos**: enlace a `experiments/<exp-id>/` (`experiment.json`, `trades.json`, `audit.json`); caché pesada en `cache/runs/<exp-id>/`.
```

Reglas de lectura: solo se escriben hechos del run; la interpretación y el veredicto vinculante son del Auditor (`audit.json`). Con < 10 operaciones cerradas se anota «muestra insuficiente» y nunca «rentable».

## Tabla maestra de runs

| Fecha | `exp-id` | Estrategia · versión | Hipótesis | Kind | Dataset | Trades | Neto | PF | MaxDD % | Veredicto | Enlace |
|---|---|---|---|---|---|---|---|---|---|---|---|
| — | — | — | — | — | — | — | — | — | — | — | — |

## Entradas

_Sin entradas todavía._
