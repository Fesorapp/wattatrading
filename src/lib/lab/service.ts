/**
 * Servicio de experimentos del Laboratorio ligado a la app: conecta el núcleo
 * portable con el worker del motor y con el almacenamiento local (Tauri o
 * respaldo de navegador). El runner headless usa el mismo núcleo con otro
 * entorno (ver `scripts/lab-mcp.mjs`).
 */
import { runLabInWorker } from "./engine/client.ts";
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

const appRuntime: LabServiceRuntime = {
  runInput: runLabInWorker,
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
