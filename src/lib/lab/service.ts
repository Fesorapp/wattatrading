/**
 * Servicio de experimentos del Laboratorio ligado a la app: conecta el núcleo
 * portable con el worker del motor y con el almacenamiento local (Tauri o
 * respaldo de navegador). El runner headless usa el mismo núcleo con otro
 * entorno (ver `scripts/lab-mcp.mjs`).
 */
import { disposeLabWorker, runLabInWorker } from "./engine/client.ts";
import type { LabRun, LabRunInput } from "./engine/types.ts";
import {
  labAvailableDatasets,
  labDatasetBars,
  labExperimentGet,
  labExperimentSave,
} from "./history.ts";
import {
  createLabService,
  OosAlreadyRevealedError,
  type ExperimentResult,
  type LabServiceRuntime,
  type ReplayExperimentResult,
  type RunExperimentRequest,
  type SweepProgress,
  type SweepResult,
} from "./serviceCore.ts";

export { OosAlreadyRevealedError };
export type {
  ExperimentResult,
  ReplayExperimentResult,
  RunExperimentRequest,
  SweepProgress,
  SweepResult,
};

let activeRuns = 0;

async function trackedRunInput(
  input: LabRunInput,
  onProgress?: (pct: number) => void,
): Promise<LabRun> {
  activeRuns += 1;
  try {
    return await runLabInWorker(input, onProgress);
  } finally {
    activeRuns = Math.max(0, activeRuns - 1);
  }
}

/** Número de ejecuciones activas actualmente sobre el worker compartido del Laboratorio. */
export function activeLabRunsCount(): number {
  return activeRuns;
}

/**
 * Cierra el worker del Laboratorio solo si no hay ejecuciones activas
 * (p. ej. una llamada MCP desde el bridge mientras se desmonta la vista).
 */
export function disposeLabWorkerIfIdle(): boolean {
  if (activeRuns > 0) return false;
  disposeLabWorker();
  return true;
}

const appRuntime: LabServiceRuntime = {
  runInput: trackedRunInput,
  getRecord: labExperimentGet,
  saveRecord: labExperimentSave,
  listDatasets: labAvailableDatasets,
  readBars: labDatasetBars,
};

const appService = createLabService(appRuntime);

export const runExperiment = appService.runExperiment;
export const revealExperimentOos = appService.revealExperimentOos;
export const loadExperimentForReplay = appService.loadExperimentForReplay;
export const runExperimentSweep = appService.runExperimentSweep;
