# Reporte Semanal · YYYY-Www

| Campo | Valor |
|---|---|
| Semana ISO | `YYYY-Www` (lunes a domingo) |
| Estrategia | `<strategy-id>` · `<nombre>` |
| Versión congelada | `vX.Y.Z` · `codeSha256`: `<sha256>` |
| Nivel | `N1 / N2 / N3` |
| Estado | `borrador / activa / pausada / en-demo / rechazada` |
| Periodo forward | `YYYY-MM-DD` → `YYYY-MM-DD` (`N` semanas · `N` sesiones) |
| Redactor | `agente-redactor` |
| Fecha de emisión | `YYYY-MM-DD` |

> Solo se copian datos de `experiment.json`, `trades.json` y `audit.json`. Sin interpretaciones fuera de esos artefactos.

## 1. Resumen ejecutivo

- Hecho principal de la semana:
- Veredicto vigente: `APROBAR / PAUSAR / CLONAR / RECHAZAR` (auditoría `aud-…`).
- Decisión propuesta: `mantener / promover / pausar / clonar / rechazar`.

## 2. Cambios de nivel y estado

| Estrategia | Versión | Nivel anterior | Nivel nuevo | Estado | `auditId` |
|---|---|---|---|---|---|
| `<strategy-id>` | `vX.Y.Z` | N1 | N2 | activa | `aud-…` |

## 3. Experimentos de la semana

| `exp-id` | `kind` | Dataset | Trades | Neto | PF | MaxDD % | Veredicto |
|---|---|---|---|---|---|---|---|
| `<exp-id>` | `is / oos / sweep / stress / shadow` | `<datasetId>` | 0 | 0.00 | 0.00 | 0.00 | `—` |

## 4. Veredictos del Auditor

- **Auditoría `aud-<expId>-<n>`** · `scope`: `N1->N2 / N2->N3 / continuidad` · `verdict`: `APROBAR / PAUSAR / CLONAR / RECHAZAR` · `levelGranted`: `N`
  - Motivos: `…` (cita `archivo:línea` o `exp-id#campo`).
  - Acciones requeridas: `…`.
  - Sugerencia de clon: `…` o `null`.

## 5. Estrategias N3 en demo (forward)

| Estrategia | Versión congelada | Semanas | Sesiones | Trades forward | Neto forward | PF forward | DD forward % | DD OOS % |
|---|---|---|---|---|---|---|---|---|
| `<strategy-id>` | `vX.Y.Z` | 0 | 0 | 0 | 0.00 | 0.00 | 0.00 | 0.00 |

### Operaciones forward

| `entryTime` | `exitTime` | Lado | Qty | Entrada | Salida | Stop | PnL | PnL R | `exitReason` | `sizedDown` |
|---|---|---|---|---|---|---|---|---|---|---|
| — | — | long | 0.000 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | `stop / safety_stop / target / trail / signal / end` | `false` |

### Desviación frente al backtest OOS

| Métrica | OOS (congelado) | Forward | Desviación |
|---|---|---|---|
| Neto / retorno % | 0.00 | 0.00 | 0.00 |
| Profit Factor | 0.00 | 0.00 | 0.00 |
| MaxDD % | 0.00 | 0.00 | 0.00 |
| Trades | 0 | 0 | 0 |
| Expectancy R | 0.00 | 0.00 | 0.00 |

- Backtest sombra del mismo periodo forward: PF `0.00` (requisito: ≥ 0,5 × PF OOS = `0.00`).
- Hashes sin cambios: `sí / no` (`codeSha256`, `inputHash`, `datasetHash`).

### Riesgo

- Riesgo por operación: `1.0 %` (tope `2 %`); ruina: `20 %`; stop de seguridad: `sí`.
- Trades con `sizedDown`: `0` de `0` (`0 %`; aviso si > 20 % → «no evaluable a tamaño real»).
- Racha de pérdidas actual: `0` (pausa si 2 pérdidas consecutivas o caída > mitad del MaxDD OOS).
- DD forward vs límites: ≤ `1.25 × DD OOS` y ≤ `25 %` absoluto.
- Costes aplicados: comisión `5 bps` + medio spread `1 bp` + deslizamiento `2 bps` por pata.

## 6. Hipótesis y clones

- Hipótesis registradas esta semana: `H-###` (falsable, enlace a `notes/01-hipotesis-y-estrategias.md`).
- Clones creados (1 cambio por clon, máx. 2 activos por padre, 3 runs por mutación): `…`.
- Hipótesis descartadas: `…`.

## 7. Alertas cerca de umbral

- `exp-id`: métrica a `X` del umbral `Y` (umbral en `rulesets/lab-rules-v1.json`).

## 8. Próxima semana

- Experimentos previstos: `…`.
- Revisiones/auditorías pendientes: `…`.

## Decisión

- **Decisión final**: `mantener / promover / pausar / clonar / rechazar`.
- Responsable: `coordinador / Teachme`.
- Motivo: `…`.

## Firmas y hashes

| Rol | Agente | Fecha | Firma / hash |
|---|---|---|---|
| Redactor | `agente-redactor` | `YYYY-MM-DD` | `sha256:…` |
| Auditor | `agente-auditor` | `YYYY-MM-DD` | `aud-…` · `sha256:…` |
| Coordinador | `coordinador` | `YYYY-MM-DD` | `sha256:…` |
| Teachme | `Teachme` | `YYYY-MM-DD` | `—` |

- `reportHash`: `sha256:…` (hash canónico del contenido sin esta sección).
- Artefactos referenciados: `experiment.json` (`sha256:…`), `audit.json` (`sha256:…`).
