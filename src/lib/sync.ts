/**
 * Sincronización local-first con Supabase: lógica pura de unidades y
 * last-write-wins por unidad. El contrato está en docs/ACCOUNTS.md.
 *
 * - collection "state": claves de nivel superior de AppStateData (sin `version`).
 * - collection "settings": todas las claves de `state.settings` menos las
 *   preferencias por dispositivo (lastSymbol, lastRange, lastInterval).
 * - Las marcas de tiempo locales (`collection:itemId` → ISO UTC) se guardan en
 *   localStorage; nunca dentro de userdata.json.
 */

import type { AppStateData } from "@/lib/types";
import type { SyncRow } from "@/lib/accounts";

export type SyncCollection = "state" | "settings";

export const STATE_UNIT_KEYS = [
  "startingCash",
  "cash",
  "positions",
  "orders",
  "fills",
  "watchlist",
  "equityHistory",
  "dayHistory",
] as const;

export const DEVICE_ONLY_SETTING_KEYS: ReadonlySet<string> = new Set([
  "lastSymbol",
  "lastRange",
  "lastInterval",
]);

const STAMPS_STORAGE_KEY = "wata.sync.units.v1";

export interface LocalUnit {
  collection: SyncCollection;
  itemId: string;
  data: unknown;
}

/** Mapa `collection:itemId` → instante ISO UTC de la última edición local conocida. */
export type SyncStampMap = Record<string, string>;

export type SyncStatus = "idle" | "syncing" | "synced" | "error";

export function unitKey(collection: SyncCollection, itemId: string): string {
  return `${collection}:${itemId}`;
}

/** Descompone el estado en unidades independientes. */
export function extractUnits(state: AppStateData): LocalUnit[] {
  const units: LocalUnit[] = [];
  const root = state as unknown as Record<string, unknown>;
  for (const key of STATE_UNIT_KEYS) {
    units.push({ collection: "state", itemId: key, data: root[key] ?? null });
  }
  const settings = (state.settings ?? {}) as unknown as Record<string, unknown>;
  for (const key of Object.keys(settings)) {
    if (DEVICE_ONLY_SETTING_KEYS.has(key)) continue;
    units.push({ collection: "settings", itemId: key, data: settings[key] ?? null });
  }
  return units;
}

export function indexUnits(units: LocalUnit[]): Map<string, LocalUnit> {
  const map = new Map<string, LocalUnit>();
  for (const unit of units) map.set(unitKey(unit.collection, unit.itemId), unit);
  return map;
}

function stableStringify(value: unknown): string {
  try {
    return JSON.stringify(value) ?? "null";
  } catch {
    return String(value);
  }
}

/** Comparación estructural suficiente para valores de estado (JSON). */
export function valuesEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a == null || b == null) return false;
  if (typeof a !== "object" || typeof b !== "object") return false;
  return stableStringify(a) === stableStringify(b);
}

/** Claves de unidad cuyo valor cambió entre dos instantáneas del estado. */
export function diffLocalChanges(
  previous: Map<string, LocalUnit>,
  nextUnits: LocalUnit[],
): string[] {
  const changed: string[] = [];
  for (const unit of nextUnits) {
    const key = unitKey(unit.collection, unit.itemId);
    const before = previous.get(key);
    if (!before || !valuesEqual(before.data, unit.data)) changed.push(key);
  }
  return changed;
}

// ---------------------------------------------------------------------------
// Persistencia de marcas locales
// ---------------------------------------------------------------------------

export function loadStamps(): SyncStampMap {
  if (typeof localStorage === "undefined") return {};
  try {
    const raw = localStorage.getItem(STAMPS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: SyncStampMap = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value === "string" && Number.isFinite(Date.parse(value))) out[key] = value;
    }
    return out;
  } catch {
    return {};
  }
}

export function saveStamps(stamps: SyncStampMap): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(STAMPS_STORAGE_KEY, JSON.stringify(stamps));
  } catch {
    // Sin localStorage (modo privado/cuota): las marcas quedan solo en memoria.
  }
}

// ---------------------------------------------------------------------------
// Last-write-wins por unidad
// ---------------------------------------------------------------------------

export interface MergeResult {
  /** Marcas locales resultantes (se persisten tal cual). */
  stamps: SyncStampMap;
  /** Unidades locales que hay que subir con `sync_push`. */
  push: SyncRow[];
  /** Unidades de la nube que hay que aplicar al estado local. */
  apply: Array<{ collection: SyncCollection; itemId: string; data: unknown }>;
}

/**
 * Funde las unidades locales con las filas de la nube:
 * - sin fila en la nube → subir (marca local o `nowIso` si nunca tuvo marca);
 * - nube más nueva (o sin marca local) → aplicar y fijar la marca al `updatedAt` de la nube;
 * - local más nueva → subir con su marca;
 * - mismo instante → nada;
 * - filas de la nube sin unidad local (ajustes nuevos) → aplicar y fijar marca.
 * Las filas `deleted: true` se ignoran en fase 1.
 */
export function mergeWithCloud(
  localUnits: LocalUnit[],
  localStamps: SyncStampMap,
  cloudRows: SyncRow[],
  nowIso: string,
): MergeResult {
  const cloudByKey = new Map<string, SyncRow>();
  for (const row of cloudRows) {
    if (row.deleted) continue;
    if (row.collection !== "state" && row.collection !== "settings") continue;
    cloudByKey.set(unitKey(row.collection, row.itemId), row);
  }
  const localByKey = indexUnits(localUnits);
  const stamps: SyncStampMap = { ...localStamps };
  const push: SyncRow[] = [];
  const apply: MergeResult["apply"] = [];

  for (const unit of localUnits) {
    const key = unitKey(unit.collection, unit.itemId);
    const cloud = cloudByKey.get(key);
    if (!cloud) {
      let stamp = localStamps[key];
      if (!stamp || !Number.isFinite(Date.parse(stamp))) {
        stamp = nowIso;
        stamps[key] = stamp;
      }
      push.push({
        collection: unit.collection,
        itemId: unit.itemId,
        data: unit.data,
        updatedAt: stamp,
        deleted: false,
      });
      continue;
    }
    const cloudTime = Date.parse(cloud.updatedAt);
    const localTime = localStamps[key] ? Date.parse(localStamps[key]) : Number.NaN;
    if (!localStamps[key] || !Number.isFinite(localTime) || cloudTime > localTime) {
      apply.push({ collection: unit.collection, itemId: unit.itemId, data: cloud.data });
      stamps[key] = cloud.updatedAt;
    } else if (localTime > cloudTime) {
      push.push({
        collection: unit.collection,
        itemId: unit.itemId,
        data: unit.data,
        updatedAt: localStamps[key],
        deleted: false,
      });
    }
    // Mismo instante: ya sincronizadas, no se hace nada.
  }

  // Unidades que solo existen en la nube (p. ej. ajustes nuevos de otra versión).
  for (const row of cloudRows) {
    if (row.deleted || row.collection !== "settings") continue;
    const key = unitKey(row.collection, row.itemId);
    if (localByKey.has(key)) continue;
    apply.push({ collection: row.collection, itemId: row.itemId, data: row.data });
    stamps[key] = row.updatedAt;
  }

  return { stamps, push, apply };
}

/** Aplica unidades de la nube sobre una copia del estado (sin normalizar todavía). */
export function applyCloudUnits(state: AppStateData, apply: MergeResult["apply"]): AppStateData {
  if (apply.length === 0) return state;
  let next = state;
  const settingsPatch: Record<string, unknown> = {};
  let hasSettings = false;
  for (const unit of apply) {
    if (unit.collection === "state") {
      next = { ...next, [unit.itemId]: unit.data } as AppStateData;
    } else {
      settingsPatch[unit.itemId] = unit.data;
      hasSettings = true;
    }
  }
  if (hasSettings) {
    next = {
      ...next,
      settings: { ...next.settings, ...(settingsPatch as Partial<AppStateData["settings"]>) },
    };
  }
  return next;
}
