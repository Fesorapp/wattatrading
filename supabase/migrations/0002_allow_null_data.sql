-- ============================================================================
-- WATATRADING · Cuentas de usuario y sincronización en la nube (fase 1)
-- Migración 0002: permite valores nulos en user_items.data
--
-- Cómo usarla:
--   Supabase → SQL Editor → pegar este archivo completo → Run.
--
-- Motivo:
--   Algunas unidades de sincronización pueden valer `null` (por ejemplo los
--   ajustes `activeLayoutId` y `activeWatchListId` cuando no hay ninguno
--   activo). PostgREST traduce el `null` de JSON a NULL de SQL, y la columna
--   `data jsonb not null` de la migración 0001 rechazaba el lote completo con
--   el error 23502. Con la columna anulable, esos valores se sincronizan como
--   cualquier otro y respetan el last-write-wins.
--
-- Es idempotente: si la columna ya es anulable, no hace nada.
-- ============================================================================

alter table public.user_items
  alter column data drop not null;
