/**
 * Puente con el historial de velas del Laboratorio (comandos Rust:
 * `lab_history_sync`, `lab_history_list`, `lab_history_read`).
 *
 * Los datasets se guardan como NDJSON canónico con sha256 y un registro local;
 * solo existe en la app de escritorio (Tauri).
 */
import { invoke } from "@tauri-apps/api/core";
import { hasNativeBackend } from "@/lib/api";

export interface LabQuality {
  gaps: number;
  duplicates: number;
  dropped: number;
  gapsPolicy: "reject";
  closedOnly: boolean;
}

export interface LabDatasetMeta {
  schemaVersion: number;
  id: string;
  exchange: string;
  symbol: string;
  interval: string;
  kind: "spot";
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

export type LabExchange = "binance" | "bybit";

const DESKTOP_ONLY = "El historial del Laboratorio solo está disponible en la app de escritorio.";

export async function isLabHistoryAvailable(): Promise<boolean> {
  return hasNativeBackend();
}

export async function labHistorySync(req: {
  exchange: LabExchange;
  symbol: string;
  interval: string;
  range: string;
}): Promise<LabDatasetMeta> {
  if (!(await hasNativeBackend())) throw new Error(DESKTOP_ONLY);
  return invoke<LabDatasetMeta>("lab_history_sync", {
    exchange: req.exchange,
    symbol: req.symbol,
    interval: req.interval,
    range: req.range,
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
