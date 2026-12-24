/**
 * Almacén local de estrategias creadas en el Laboratorio (localStorage, dentro
 * del estado de UI del Laboratorio `wata.lab.ui.v1`). Cada registro guarda su
 * configuración editable; el código wrun-ts y la ejecución se regeneran a partir de ella.
 */
import {
  LOCAL_STRATEGY_ID_PREFIX,
  validateLocalStrategyConfig,
  type LocalStrategyConfig,
} from "./builder.ts";

export interface LocalStrategyRecord {
  schemaVersion: 1;
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  config: LocalStrategyConfig;
}

interface LabUiStore {
  schemaVersion?: number;
  strategies?: LocalStrategyRecord[];
  [key: string]: unknown;
}

function readStore(): LabUiStore {
  try {
    if (typeof localStorage === "undefined") return {};
    const raw = localStorage.getItem("wata.lab.ui.v1");
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return {};
    return parsed as LabUiStore;
  } catch {
    return {};
  }
}

function readAll(): LocalStrategyRecord[] {
  const list = readStore().strategies;
  if (!Array.isArray(list)) return [];
  return list.filter(
    (item): item is LocalStrategyRecord =>
      typeof item === "object" &&
      item !== null &&
      typeof (item as LocalStrategyRecord).id === "string" &&
      typeof (item as LocalStrategyRecord).config === "object" &&
      (item as LocalStrategyRecord).config !== null,
  );
}

function writeAll(records: LocalStrategyRecord[]): void {
  if (typeof localStorage === "undefined") {
    throw new Error("El almacenamiento local no está disponible para guardar la estrategia.");
  }
  const store = readStore();
  localStorage.setItem(
    "wata.lab.ui.v1",
    JSON.stringify({ ...store, schemaVersion: 1, strategies: records }),
  );
}

function slugify(name: string): string {
  const base = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 36);
  return base || "estrategia";
}

function nextId(name: string, records: LocalStrategyRecord[]): string {
  const taken = new Set(records.map((record) => record.id));
  const base = `${LOCAL_STRATEGY_ID_PREFIX}${slugify(name)}`;
  if (!taken.has(base)) return base;
  for (let index = 2; index < 1000; index += 1) {
    const candidate = `${base}-${index}`;
    if (!taken.has(candidate)) return candidate;
  }
  return `${base}-${Date.now()}`;
}

export function listLocalStrategies(): LocalStrategyRecord[] {
  return [...readAll()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function getLocalStrategy(id: string): LocalStrategyRecord | null {
  return readAll().find((record) => record.id === id) ?? null;
}

export function saveLocalStrategy(input: {
  id?: string | null;
  config: LocalStrategyConfig;
  now?: string;
}): LocalStrategyRecord {
  const errors = validateLocalStrategyConfig(input.config);
  if (errors.length > 0) throw new Error(errors[0]);
  const records = readAll();
  const now = input.now ?? new Date().toISOString();
  const existing = input.id ? records.find((record) => record.id === input.id) : undefined;
  const config: LocalStrategyConfig = {
    ...input.config,
    name: input.config.name.trim(),
    description: input.config.description.trim(),
  };
  const record: LocalStrategyRecord = {
    schemaVersion: 1,
    id: existing ? existing.id : nextId(config.name, records),
    name: config.name,
    createdAt: existing ? existing.createdAt : now,
    updatedAt: now,
    config,
  };
  const next = existing
    ? records.map((item) => (item.id === record.id ? record : item))
    : [...records, record];
  writeAll(next);
  return record;
}

export function deleteLocalStrategy(id: string): void {
  writeAll(readAll().filter((record) => record.id !== id));
}

export function duplicateLocalStrategy(id: string, now?: string): LocalStrategyRecord | null {
  const source = getLocalStrategy(id);
  if (!source) return null;
  const baseName = `${source.name} (copia)`.slice(0, 80);
  const names = new Set(readAll().map((record) => record.name));
  let name = baseName;
  for (let index = 2; names.has(name) && index < 1000; index += 1) {
    name = `${source.name} (copia ${index})`.slice(0, 80);
  }
  const config: LocalStrategyConfig = {
    ...source.config,
    name,
  };
  return saveLocalStrategy({ id: null, config, now });
}
