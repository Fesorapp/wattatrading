/**
 * Puente con el historial de velas del Laboratorio (comandos Rust:
 * `lab_history_sync`, `lab_history_list`, `lab_history_read`).
 *
 * Los datasets se guardan como NDJSON canónico con sha256 y un registro local;
 * solo existe en la app de escritorio (Tauri).
 */
import { invoke } from "@tauri-apps/api/core";
import { hasNativeBackend } from "@/lib/api";
import { DEMO_DATASET_ID, makeDemoBars } from "./demoBars.ts";
import type { LabExperimentRecord } from "./experiments.ts";

export interface LabQuality {
  gaps: number;
  duplicates: number;
  dropped: number;
  gapsPolicy: "reject" | "allow_forex_sessions";
  closedOnly: boolean;
}

export interface LabDatasetMeta {
  schemaVersion: number;
  id: string;
  exchange: string;
  symbol: string;
  interval: string;
  kind: "spot" | "forex";
  from: number;
  to: number;
  bars: number;
  first: number;
  last: number;
  sha256: string;
  source: string;
  fetchedAt: string;
  quality: LabQuality;
}

export interface LabBars {
  meta: LabDatasetMeta;
  t: number[];
  o: number[];
  h: number[];
  l: number[];
  c: number[];
  v: number[];
}

export type LabExchange = "binance" | "bybit" | "candlreplay";

const DESKTOP_ONLY = "El historial del Laboratorio solo está disponible en la app de escritorio.";

export async function isLabHistoryAvailable(): Promise<boolean> {
  return hasNativeBackend();
}

export async function labHistorySync(req: {
  exchange: LabExchange;
  symbol: string;
  interval: string;
  range: string;
  /** Solo Candl Replay: rango explícito en fechas UTC YYYY-MM-DD (ambas incluidas). */
  from?: string;
  to?: string;
}): Promise<LabDatasetMeta> {
  if (!(await hasNativeBackend())) throw new Error(DESKTOP_ONLY);
  return invoke<LabDatasetMeta>("lab_history_sync", {
    exchange: req.exchange,
    symbol: req.symbol,
    interval: req.interval,
    range: req.range,
    from: req.from ?? null,
    to: req.to ?? null,
  });
}

export async function labHistoryList(): Promise<LabDatasetMeta[]> {
  if (!(await hasNativeBackend())) throw new Error(DESKTOP_ONLY);
  return invoke<LabDatasetMeta[]>("lab_history_list");
}

export async function labHistoryRead(id: string): Promise<LabBars> {
  if (!(await hasNativeBackend())) throw new Error(DESKTOP_ONLY);
  return invoke<LabBars>("lab_history_read", { id });
}

/** Carga las velas de un dataset: demo en navegador o historial local en escritorio. */
export async function labDatasetBars(meta: LabDatasetMeta): Promise<LabBars> {
  if (meta.id === DEMO_DATASET_ID || meta.exchange === "demo") {
    return makeDemoBars().bars;
  }
  if (!(await hasNativeBackend())) {
    throw new Error(
      `El dataset «${meta.id}» solo está disponible en la app de escritorio.`,
    );
  }
  return labHistoryRead(meta.id);
}

/** Catálogo de datasets para el agente: demo + historial local (si existe). */
export async function labAvailableDatasets(): Promise<LabDatasetMeta[]> {
  const demo = makeDemoBars().meta;
  if (!(await hasNativeBackend())) return [demo];
  const history = await labHistoryList();
  return [demo, ...history.filter((item) => item.id !== demo.id)];
}

/* --------------------------- Experimentos guardados --------------------------- */

// Respaldo de demostración (navegador). En escritorio los experimentos viven en
// `{data_dir}/lab/experiments/<id>.json` mediante los comandos Rust.
const BROWSER_EXPERIMENTS_KEY = "wata.lab.experiments.v1";

function readBrowserExperiments(): LabExperimentRecord[] {
  if (typeof localStorage === "undefined") return [];
  try {
    const raw = localStorage.getItem(BROWSER_EXPERIMENTS_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is LabExperimentRecord =>
        Boolean(item) &&
        typeof item === "object" &&
        typeof (item as { id?: unknown }).id === "string",
    );
  } catch {
    return [];
  }
}

function writeBrowserExperiments(records: LabExperimentRecord[]): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(BROWSER_EXPERIMENTS_KEY, JSON.stringify(records));
  } catch (error) {
    const detail = error instanceof Error && error.message ? ` (${error.message})` : "";
    throw new Error(
      `No se pudo guardar el experimento en el almacenamiento del navegador (cuota llena o almacenamiento bloqueado)${detail}. Elimina experimentos antiguos o usa la app de escritorio.`,
    );
  }
}

function sortExperiments(records: LabExperimentRecord[]): LabExperimentRecord[] {
  return records.slice().sort((a, b) => {
    const bUpdated = typeof b?.updatedAt === "string" ? b.updatedAt : "";
    const aUpdated = typeof a?.updatedAt === "string" ? a.updatedAt : "";
    return bUpdated.localeCompare(aUpdated);
  });
}

export async function labExperimentsList(): Promise<LabExperimentRecord[]> {
  if (await hasNativeBackend()) {
    const records = await invoke<LabExperimentRecord[]>("lab_experiments_list");
    return sortExperiments(records);
  }
  return sortExperiments(readBrowserExperiments());
}

export async function labExperimentGet(id: string): Promise<LabExperimentRecord | null> {
  const records = await labExperimentsList();
  return records.find((record) => record.id === id) ?? null;
}

export async function labExperimentSave(record: LabExperimentRecord): Promise<void> {
  if (await hasNativeBackend()) {
    await invoke("lab_experiment_save", { record });
    return;
  }
  const records = readBrowserExperiments().filter((item) => item.id !== record.id);
  records.push(record);
  writeBrowserExperiments(records);
}

export async function labExperimentDelete(id: string): Promise<void> {
  if (await hasNativeBackend()) {
    await invoke("lab_experiment_delete", { id });
    return;
  }
  writeBrowserExperiments(readBrowserExperiments().filter((item) => item.id !== id));
}

export interface LabImportSummary {
  added: number;
  updated: number;
  skipped: number;
  invalid: number;
  total: number;
}

/** Importa experimentos desde una carpeta (p. ej. la del runner MCP del VPS). */
export async function labExperimentsImportFromDir(dir: string): Promise<LabImportSummary> {
  if (!(await hasNativeBackend())) {
    throw new Error("La importación desde carpeta solo está disponible en la app de escritorio.");
  }
  const source = dir.trim();
  if (!source) throw new Error("Indica la carpeta que contiene los experimentos del VPS.");
  return invoke<LabImportSummary>("lab_experiments_import_from_dir", { dir: source });
}
