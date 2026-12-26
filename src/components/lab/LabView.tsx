/**
 * Vista de pantalla completa del Laboratorio (Fase 2 + registro de
 * experimentos): configuración → simulación/barrido → reproductor vela a vela
 * → historial y ranking con OOS bloqueado tras un único revelado.
 *
 * Aislamiento: no importa trading/sync/accounts/ledger/bridge ni ejecuta
 * órdenes reales; todo ocurre sobre velas simuladas en memoria y el registro
 * local de experimentos del Laboratorio.
 */
import * as React from "react";
import {
  ArrowLeft,
  BarChart3,
  FlaskConical,
  Loader2,
  RotateCcw,
  ShieldAlert,
  X,
} from "lucide-react";
import { disposeLabWorker, runLabInWorker } from "@/lib/lab/engine";
import type { LabRun } from "@/lib/lab/engine/types";
import { localStrategyRules } from "@/lib/lab/builder";
import { getLocalStrategy } from "@/lib/lab/localStrategies";
import {
  labExperimentDelete,
  labExperimentsImportFromDir,
  labExperimentsList,
  type LabBars,
} from "@/lib/lab/history";
import type { LabExperimentRecord } from "@/lib/lab/experiments";
import { DEMO_DATASET_ID, DEMO_DATASET_LABEL } from "@/lib/lab/demoBars";
import { buildOosInput, datasetLabel } from "@/lib/lab/harness";
import type { LabTemplate } from "@/lib/lab/templates";
import {
  clampCursor,
  formatLabInteger,
  LAB_RELEVANT_EVENT_KINDS,
  nextRelevantBar,
  openTradeAt,
  replayIntervalMs,
  type LabReplaySpeed,
} from "@/lib/lab/replay";
import {
  loadExperimentForReplay,
  revealExperimentOos,
  runExperiment,
  runExperimentSweep,
} from "@/lib/lab/service";
import { WindowControls } from "@/components/TitleBar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { LabSetupDialog, type LabSetupPayload } from "./LabSetupDialog";
import { LabChart } from "./LabChart";
import { ReplayBar } from "./ReplayBar";
import { DecisionConsole } from "./DecisionConsole";
import { LabTelemetry } from "./LabTelemetry";
import { LabHistory } from "./LabHistory";

interface LabExperiment {
  record: LabExperimentRecord;
  template: LabTemplate;
  bars: LabBars;
  /** Vela donde empieza el OOS (también = número de velas jugables IS). */
  split: number;
  run: LabRun;
  oosRevealedAt: string | null;
}

interface RunningInfo {
  templateName: string;
  datasetLabel: string;
  isSweep?: boolean;
  sweepLabel?: string;
}

type LabPhase = "config" | "running" | "replay";
type LabPanel = "setup" | "history";

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isDemoMeta(meta: { exchange: string; id: string }): boolean {
  return meta.exchange === "demo" || meta.id === DEMO_DATASET_ID;
}

function prevRelevantBar(run: Pick<LabRun, "events">, bar: number): number | null {
  let best: number | null = null;
  for (const event of run.events) {
    if (!LAB_RELEVANT_EVENT_KINDS.includes(event.kind)) continue;
    if (event.bar >= bar || event.bar < 0) continue;
    if (best === null || event.bar > best) best = event.bar;
  }
  return best;
}

function resolveTemplateWithLocalRules(
  template: LabTemplate,
  record: LabExperimentRecord,
  fallbackRules?: LabTemplate["rules"],
): LabTemplate {
  if (fallbackRules) {
    return { ...template, rules: fallbackRules };
  }
  if (record.templateId === null) {
    const local = getLocalStrategy(record.strategy.id);
    if (local) {
      return { ...template, rules: localStrategyRules(local.config) };
    }
  }
  return template;
}

export function LabView({ onClose, desktop = false }: { onClose: () => void; desktop?: boolean }) {
  const [phase, setPhase] = React.useState<LabPhase>("config");
  const [panel, setPanel] = React.useState<LabPanel>("setup");
  const [runStage, setRunStage] = React.useState<"loading" | "simulating">("loading");
  const [progress, setProgress] = React.useState(0);
  const [startError, setStartError] = React.useState<string | null>(null);
  const [configNotice, setConfigNotice] = React.useState<string | null>(null);
  const [runningInfo, setRunningInfo] = React.useState<RunningInfo | null>(null);

  const [experiment, setExperiment] = React.useState<LabExperiment | null>(null);
  const [cursor, setCursor] = React.useState(1);
  const [playing, setPlaying] = React.useState(false);
  const [speed, setSpeed] = React.useState<LabReplaySpeed>(1);

  const [oosRun, setOosRun] = React.useState<LabRun | null>(null);
  const [oosLoading, setOosLoading] = React.useState(false);
  const [oosProgress, setOosProgress] = React.useState(0);
  const [oosError, setOosError] = React.useState<string | null>(null);

  const [records, setRecords] = React.useState<LabExperimentRecord[]>([]);
  const [historyLoading, setHistoryLoading] = React.useState(true);
  const [historyError, setHistoryError] = React.useState<string | null>(null);
  const [historyActionError, setHistoryActionError] = React.useState<string | null>(null);
  const [summaryGroupId, setSummaryGroupId] = React.useState<string | null>(null);
  const [sweepFailureNote, setSweepFailureNote] = React.useState<string | null>(null);
  const [busyRecordId, setBusyRecordId] = React.useState<string | null>(null);

  const cancelledRef = React.useRef(false);
  const runTokenRef = React.useRef(0);
  const phaseRef = React.useRef<LabPhase>(phase);
  const oosLoadingRef = React.useRef(oosLoading);

  React.useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  React.useEffect(() => {
    oosLoadingRef.current = oosLoading;
  }, [oosLoading]);

  const refreshHistory = React.useCallback(async () => {
    try {
      const list = await labExperimentsList();
      if (cancelledRef.current) return;
      setRecords(list);
      setHistoryError(null);
    } catch (error) {
      if (!cancelledRef.current) setHistoryError(messageOf(error));
    } finally {
      if (!cancelledRef.current) setHistoryLoading(false);
    }
  }, []);

  // Al desmontar (cerrar la vista) se destruye el worker del laboratorio.
  React.useEffect(() => {
    cancelledRef.current = false;
    void labExperimentsList()
      .then((list) => {
        if (cancelledRef.current) return;
        setRecords(list);
        setHistoryError(null);
      })
      .catch((error) => {
        if (!cancelledRef.current) setHistoryError(messageOf(error));
      })
      .finally(() => {
        if (!cancelledRef.current) setHistoryLoading(false);
      });
    return () => {
      cancelledRef.current = true;
      runTokenRef.current += 1;
      disposeLabWorker();
    };
  }, []);

  const resetReplayState = React.useCallback(() => {
    setCursor(1);
    setPlaying(false);
    setSpeed(1);
    setOosRun(null);
    oosLoadingRef.current = false;
    setOosLoading(false);
    setOosProgress(0);
    setOosError(null);
  }, []);

  const handleCancelRun = React.useCallback(() => {
    runTokenRef.current += 1;
    disposeLabWorker();
    setRunningInfo(null);
    setBusyRecordId(null);
    setProgress(0);
    phaseRef.current = "config";
    setPhase("config");
  }, []);

  const handleStart = React.useCallback(
    async (payload: LabSetupPayload) => {
      if (phaseRef.current === "running") return;
      phaseRef.current = "running";
      setStartError(null);
      setConfigNotice(null);
      setHistoryActionError(null);
      setSweepFailureNote(null);
      setSummaryGroupId(null);
      setRunningInfo({
        templateName: payload.template.name,
        datasetLabel: datasetLabel(payload.meta),
        isSweep: Boolean(payload.sweepAxes),
      });
      setPhase("running");
      setRunStage("loading");
      setProgress(0);
      const token = runTokenRef.current + 1;
      runTokenRef.current = token;

      try {
        if (payload.sweepAxes) {
          setRunningInfo({
            templateName: payload.template.name,
            datasetLabel: datasetLabel(payload.meta),
            isSweep: true,
          });
          setRunStage("simulating");
          const result = await runExperimentSweep({
            templateId: payload.template.id,
            baseParams: payload.params,
            axesText: payload.sweepAxes,
            execution: payload.execution,
            meta: payload.meta,
            onProgress: (info) => {
              if (cancelledRef.current || runTokenRef.current !== token) return;
              setProgress(Math.max(0, Math.min(100, Math.round(info.pct))));
              setRunningInfo({
                templateName: payload.template.name,
                datasetLabel: datasetLabel(payload.meta),
                isSweep: true,
                sweepLabel:
                  info.comboIndex < info.total
                    ? `${info.label} · variante ${info.comboIndex + 1} de ${info.total}`
                    : `${info.total} variantes completadas`,
              });
            },
          });
          if (cancelledRef.current || runTokenRef.current !== token) return;
          await refreshHistory();
          if (result.records.length === 0) {
            throw new Error(
              result.failures[0]?.error ?? "El barrido no produjo ningún resultado.",
            );
          }
          setSummaryGroupId(result.groupId);
          setSweepFailureNote(
            result.failures.length > 0
              ? `${result.failures.length} variante(s) fallaron: ${result.failures
                  .map((failure) => `${failure.label}: ${failure.error}`)
                  .join(" · ")}`
              : null,
          );
          setPanel("history");
          setRunningInfo(null);
          phaseRef.current = "config";
          setPhase("config");
          return;
        }

        setRunStage("simulating");
        setProgress(0);
        const onProgress = (pct: number) => {
          if (cancelledRef.current || runTokenRef.current !== token) return;
          const clean = Math.max(0, Math.min(100, Math.round(pct)));
          setProgress((prev) => Math.max(prev, clean));
        };
        const isLocalStrategy = payload.template.family === "personalizada";
        const result = await runExperiment(
          isLocalStrategy
            ? {
                source: payload.template.source,
                strategyId: payload.template.id,
                name: payload.template.name,
                strategyVersion: payload.template.version,
                params: { ...payload.params },
                execution: payload.localExecution,
                meta: payload.meta,
                origin: "ui",
                onProgress,
              }
            : {
                templateId: payload.template.id,
                params: payload.params,
                execution: payload.execution,
                meta: payload.meta,
                origin: "ui",
                onProgress,
              },
        );
        if (cancelledRef.current || runTokenRef.current !== token) return;

        let existingOosRun: LabRun | null = null;
        if (result.record.oos.revealedAt) {
          const oosInput = buildOosInput(result.strategy, result.bars, result.split);
          const recomputed = await runLabInWorker(oosInput);
          if (cancelledRef.current || runTokenRef.current !== token) return;
          if (
            !result.record.oos.inputHash ||
            recomputed.inputHash === result.record.oos.inputHash
          ) {
            existingOosRun = recomputed;
          }
        }
        const resolvedTemplate = resolveTemplateWithLocalRules(
          result.template,
          result.record,
          isLocalStrategy ? payload.template.rules : undefined,
        );
        setExperiment({
          record: result.record,
          template: resolvedTemplate,
          bars: result.bars,
          split: result.split,
          run: result.run,
          oosRevealedAt: result.record.oos.revealedAt,
        });
        resetReplayState();
        setOosRun(existingOosRun);
        await refreshHistory();
        if (cancelledRef.current || runTokenRef.current !== token) return;
        setRunningInfo(null);
        phaseRef.current = "replay";
        setPhase("replay");
      } catch (error) {
        if (cancelledRef.current || runTokenRef.current !== token) return;
        setStartError(messageOf(error));
        setRunningInfo(null);
        setPanel("setup");
        phaseRef.current = "config";
        setPhase("config");
      }
    },
    [refreshHistory, resetReplayState],
  );

  const handleOpenRecord = React.useCallback(
    async (record: LabExperimentRecord) => {
      if (busyRecordId || phaseRef.current === "running") return;
      phaseRef.current = "running";
      setHistoryActionError(null);
      setStartError(null);
      setConfigNotice(null);
      setSummaryGroupId(null);
      setBusyRecordId(record.id);
      setRunningInfo({
        templateName: record.strategy.name,
        datasetLabel: datasetLabel(record.dataset),
      });
      setRunStage("loading");
      setProgress(0);
      setPhase("running");
      const token = runTokenRef.current + 1;
      runTokenRef.current = token;
      try {
        const hydrated = await loadExperimentForReplay(record, (pct) => {
          if (cancelledRef.current || runTokenRef.current !== token) return;
          setRunStage("simulating");
          const clean = Math.max(0, Math.min(100, Math.round(pct)));
          setProgress((prev) => Math.max(prev, clean));
        });
        if (cancelledRef.current || runTokenRef.current !== token) return;
        const resolvedTemplate = resolveTemplateWithLocalRules(
          hydrated.template,
          hydrated.record,
        );
        setExperiment({
          record: hydrated.record,
          template: resolvedTemplate,
          bars: hydrated.bars,
          split: hydrated.split,
          run: hydrated.run,
          oosRevealedAt: hydrated.record.oos.revealedAt,
        });
        resetReplayState();
        setOosRun(hydrated.oosRun ?? null);
        setRunningInfo(null);
        phaseRef.current = "replay";
        setPhase("replay");
      } catch (error) {
        if (cancelledRef.current || runTokenRef.current !== token) return;
        setHistoryActionError(messageOf(error));
        setRunningInfo(null);
        phaseRef.current = "config";
        setPhase("config");
        setPanel("history");
      } finally {
        if (!cancelledRef.current && runTokenRef.current === token) {
          setBusyRecordId(null);
        }
      }
    },
    [busyRecordId, resetReplayState],
  );

  const handleDeleteRecord = React.useCallback(
    async (record: LabExperimentRecord): Promise<boolean> => {
      if (busyRecordId) return false;
      setBusyRecordId(record.id);
      setHistoryActionError(null);
      try {
        await labExperimentDelete(record.id);
        if (cancelledRef.current) return false;
        await refreshHistory();
        return true;
      } catch (error) {
        if (!cancelledRef.current) setHistoryActionError(messageOf(error));
        return false;
      } finally {
        if (!cancelledRef.current) setBusyRecordId(null);
      }
    },
    [busyRecordId, refreshHistory],
  );

  const split = experiment?.split ?? 1;
  const cursorSafe = experiment ? clampCursor(cursor, experiment.split) : 1;
  const oosRevealed = Boolean(experiment?.oosRevealedAt);
  const cursorRef = React.useRef(1);

  React.useEffect(() => {
    cursorRef.current = cursorSafe;
  }, [cursorSafe]);

  // Reproducción automática: 1× ≈ 600 ms/vela; se detiene sola al final.
  React.useEffect(() => {
    if (phase !== "replay" || !experiment || !playing) return;
    const max = experiment.split;
    const id = window.setInterval(() => {
      const current = cursorRef.current;
      if (current >= max) {
        window.clearInterval(id);
        setPlaying(false);
        return;
      }
      const next = current + 1;
      cursorRef.current = next;
      setCursor(next);
      if (next >= max) {
        window.clearInterval(id);
        setPlaying(false);
      }
    }, replayIntervalMs(speed));
    return () => window.clearInterval(id);
  }, [phase, experiment, playing, speed]);

  const handleTogglePlay = React.useCallback(() => {
    if (!experiment) return;
    if (playing) {
      setPlaying(false);
      return;
    }
    if (cursorSafe >= experiment.split) {
      cursorRef.current = 1;
      setCursor(1);
    }
    setPlaying(true);
  }, [experiment, playing, cursorSafe]);

  const handleStep = React.useCallback(
    (delta: number) => {
      if (!experiment) return;
      setPlaying(false);
      setCursor((prev) => clampCursor(prev + delta, experiment.split));
    },
    [experiment],
  );

  const handleSeek = React.useCallback(
    (next: number) => {
      if (!experiment) return;
      setPlaying(false);
      setCursor(clampCursor(next, experiment.split));
    },
    [experiment],
  );

  const handleRewind = React.useCallback(() => {
    if (!experiment) return;
    setPlaying(false);
    setCursor(1);
  }, [experiment]);

  const prevBar = React.useMemo(() => {
    if (!experiment) return null;
    return prevRelevantBar(experiment.run, cursorSafe - 1);
  }, [experiment, cursorSafe]);

  const nextBar = React.useMemo(() => {
    if (!experiment) return null;
    return nextRelevantBar(experiment.run, cursorSafe - 1, experiment.split);
  }, [experiment, cursorSafe]);

  const openTrade = React.useMemo(() => {
    if (!experiment) return null;
    return openTradeAt(experiment.run, cursorSafe - 1);
  }, [experiment, cursorSafe]);

  const handlePrevOperation = React.useCallback(() => {
    if (!experiment || prevBar === null) return;
    setPlaying(false);
    setCursor(clampCursor(prevBar + 1, experiment.split));
  }, [experiment, prevBar]);

  const handleNextOperation = React.useCallback(() => {
    if (!experiment || nextBar === null) return;
    setPlaying(false);
    setCursor(clampCursor(nextBar + 1, experiment.split));
  }, [experiment, nextBar]);

  const handleSpeedChange = React.useCallback((next: LabReplaySpeed) => {
    setSpeed(next);
  }, []);

  // Escape cierra el Laboratorio solo si no hay ningún diálogo o menú interno abierto.
  React.useEffect(() => {
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (
        document.querySelector(
          "[data-slot='dialog-content'], [role='listbox'], [role='menu'], [data-radix-popper-content-wrapper]",
        )
      ) {
        return;
      }
      event.preventDefault();
      onClose();
    };
    window.addEventListener("keydown", onEscape);
    return () => window.removeEventListener("keydown", onEscape);
  }, [onClose]);

  // Atajos: espacio = play/pausa; ←/→ = ±1 vela; Mayús+←/→ = operación anterior/siguiente.
  React.useEffect(() => {
    if (phase !== "replay" || !experiment) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target) {
        const tag = target.tagName;
        if (
          tag === "INPUT" ||
          tag === "TEXTAREA" ||
          tag === "SELECT" ||
          target.isContentEditable
        ) {
          return;
        }
        if (
          target.closest(
            "[role='slider'],[role='listbox'],[role='option'],[role='combobox'],[role='menu']",
          )
        ) {
          return;
        }
      }
      if (event.key === " " || event.code === "Space") {
        if (event.repeat) return;
        if (
          target &&
          (target.tagName === "BUTTON" ||
            target.closest("button, a, [role='button'], [role='switch'], [role='checkbox']"))
        ) {
          return;
        }
        event.preventDefault();
        handleTogglePlay();
        return;
      }
      if (event.key === "ArrowLeft") {
        if (event.shiftKey) {
          if (event.repeat) return;
          event.preventDefault();
          handlePrevOperation();
          return;
        }
        event.preventDefault();
        handleStep(-1);
        return;
      }
      if (event.key === "ArrowRight") {
        if (event.shiftKey) {
          if (event.repeat) return;
          event.preventDefault();
          handleNextOperation();
          return;
        }
        event.preventDefault();
        handleStep(1);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    phase,
    experiment,
    handleTogglePlay,
    handleStep,
    handlePrevOperation,
    handleNextOperation,
  ]);

  const handleRevealOos = React.useCallback(async () => {
    if (!experiment || oosLoading || experiment.oosRevealedAt) return;
    setPlaying(false);
    oosLoadingRef.current = true;
    setOosLoading(true);
    setOosError(null);
    setOosProgress(0);
    const token = runTokenRef.current + 1;
    runTokenRef.current = token;
    try {
      const { run, record } = await revealExperimentOos(experiment.record, (pct) => {
        if (cancelledRef.current || runTokenRef.current !== token) return;
        const clean = Math.max(0, Math.min(100, Math.round(pct)));
        setOosProgress((prev) => Math.max(prev, clean));
      });
      if (cancelledRef.current || runTokenRef.current !== token) return;
      setOosRun(run);
      setExperiment((prev) =>
        prev ? { ...prev, record, oosRevealedAt: record.oos.revealedAt } : prev,
      );
      void refreshHistory();
    } catch (error) {
      if (cancelledRef.current || runTokenRef.current !== token) return;
      setOosError(messageOf(error));
      void refreshHistory();
    } finally {
      if (!cancelledRef.current && runTokenRef.current === token) {
        oosLoadingRef.current = false;
        setOosLoading(false);
      }
    }
  }, [experiment, oosLoading, refreshHistory]);

  const handleNewExperiment = React.useCallback(() => {
    if (phase !== "replay") return;
    runTokenRef.current += 1;
    if (oosLoadingRef.current) disposeLabWorker();
    const hadRevealed = Boolean(experiment?.oosRevealedAt);
    setConfigNotice(
      hadRevealed
        ? "El fuera de muestra (OOS) ya se reveló en el experimento anterior. Un nuevo experimento es una prueba nueva: no reutilices el mismo OOS como validación."
        : null,
    );
    setExperiment(null);
    resetReplayState();
    setStartError(null);
    setRunningInfo(null);
    setSummaryGroupId(null);
    setSweepFailureNote(null);
    setHistoryActionError(null);
    setPanel("setup");
    setPhase("config");
  }, [phase, experiment, resetReplayState]);

  const handleGoHistory = React.useCallback(() => {
    runTokenRef.current += 1;
    if (oosLoadingRef.current) disposeLabWorker();
    setExperiment(null);
    resetReplayState();
    setRunningInfo(null);
    setStartError(null);
    setConfigNotice(null);
    setSummaryGroupId(null);
    setSweepFailureNote(null);
    setHistoryActionError(null);
    setPanel("history");
    setPhase("config");
    void refreshHistory();
  }, [refreshHistory, resetReplayState]);

  const handleGoSetup = React.useCallback(() => {
    setHistoryActionError(null);
    setSummaryGroupId(null);
    setSweepFailureNote(null);
    setPanel("setup");
  }, []);

  const demoDataset = experiment ? isDemoMeta(experiment.record.dataset) : false;

  return (
    <div
      className="fixed inset-0 z-[60] flex flex-col overflow-hidden bg-[#0A0B0F] text-fg"
      role="dialog"
      aria-modal="true"
      aria-label="Laboratorio de simulación"
    >
      <header
        data-tauri-drag-region
        className="flex shrink-0 select-none flex-wrap items-center justify-between gap-x-3 gap-y-1.5 border-b border-line bg-[#0B0D12]/95 px-3 py-2"
      >
        <div data-tauri-drag-region className="flex min-w-0 items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-8 w-8 shrink-0"
            onClick={onClose}
            title="Volver a la app"
            aria-label="Volver a la app"
          >
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] border border-[#22D3EE]/30 bg-[#22D3EE]/10 text-[#8BE9FD]">
            <FlaskConical className="h-4 w-4" />
          </span>
          <span className="text-[13.5px] font-semibold tracking-tight text-fg">
            Laboratorio
          </span>
          <Badge
            variant="warn"
            className="border-[#F59E0B]/35 bg-[#F59E0B]/10 text-[10px] uppercase tracking-[0.12em] text-[#FBBF24]"
          >
            <ShieldAlert className="h-3 w-3" />
            DEMO · SIMULACIÓN
          </Badge>
        </div>

        <div className="flex min-w-0 flex-1 items-center justify-end gap-2">
          {phase === "replay" && experiment ? (
            <div className="flex min-w-0 flex-col items-end leading-tight">
              <span className="max-w-[46vw] truncate text-[11.5px] font-medium text-fg/90">
                {experiment.template.name}
              </span>
              <span className="max-w-[46vw] truncate text-[10px] text-muted">
                {experiment.record.dataset.exchange} · {experiment.record.dataset.symbol} ·{" "}
                {experiment.record.dataset.interval} ·{" "}
                {formatLabInteger(experiment.bars.t.length)} velas
                {demoDataset ? ` · ${DEMO_DATASET_LABEL}` : ""}
              </span>
            </div>
          ) : phase === "config" && panel === "setup" ? (
            <span className="hidden text-[11px] text-muted sm:inline">
              Configuración del experimento · sin dinero real
            </span>
          ) : null}

          {phase === "config" ? (
            <div className="flex items-center gap-1 rounded-[9px] border border-line bg-white/[0.025] p-0.5">
              <button
                type="button"
                onClick={handleGoSetup}
                className={
                  panel === "setup"
                    ? "rounded-[7px] bg-white/[0.09] px-2.5 py-1 text-[11px] font-medium text-fg"
                    : "rounded-[7px] px-2.5 py-1 text-[11px] text-muted hover:text-fg"
                }
              >
                Configurar
              </button>
              <button
                type="button"
                onClick={handleGoHistory}
                className={
                  panel === "history"
                    ? "inline-flex items-center gap-1.5 rounded-[7px] bg-white/[0.09] px-2.5 py-1 text-[11px] font-medium text-fg"
                    : "inline-flex items-center gap-1.5 rounded-[7px] px-2.5 py-1 text-[11px] text-muted hover:text-fg"
                }
              >
                <BarChart3 className="h-3 w-3" />
                Historial
                <span className="num rounded-full bg-white/[0.08] px-1.5 text-[9.5px] text-muted">
                  {records.length}
                </span>
              </button>
            </div>
          ) : null}

          {phase === "replay" ? (
            <>
              <Button
                type="button"
                variant="default"
                size="sm"
                className="shrink-0"
                onClick={handleGoHistory}
                title="Ver historial y ranking de experimentos"
              >
                <BarChart3 className="h-3.5 w-3.5" />
                Historial
              </Button>
              <Button
                type="button"
                variant="default"
                size="sm"
                className="shrink-0"
                onClick={handleNewExperiment}
                title="Volver a configuración para plantear un experimento nuevo"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Nuevo experimento
              </Button>
            </>
          ) : null}
          {desktop ? (
            <WindowControls
              desktop={desktop}
              variant="inline"
              className="ml-1 shrink-0 border-l border-line/70 pl-2"
            />
          ) : null}
        </div>
      </header>

      {phase === "replay" && experiment ? (
        <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto p-3 min-[1100px]:flex-row min-[1100px]:overflow-hidden">
          <div className="flex h-[70vh] min-h-[430px] shrink-0 min-w-0 flex-col gap-2.5 min-[1100px]:h-auto min-[1100px]:min-h-0 min-[1100px]:shrink min-[1100px]:flex-1">
            <LabChart
              bars={experiment.bars}
              visibleCount={cursorSafe}
              isBars={split}
              events={experiment.run.events}
              side={experiment.template.execution.allowedSide}
              openTrade={openTrade}
            />
            <ReplayBar
              cursor={cursorSafe}
              isBars={split}
              playing={playing}
              speed={speed}
              hasPrev={prevBar !== null}
              hasNext={nextBar !== null}
              onTogglePlay={handleTogglePlay}
              onStep={handleStep}
              onPrevOperation={handlePrevOperation}
              onNextOperation={handleNextOperation}
              onRewind={handleRewind}
              onSpeedChange={handleSpeedChange}
              onSeek={handleSeek}
            />
          </div>

          <div className="flex min-h-0 w-full flex-col gap-2.5 min-[1100px]:w-[400px] min-[1100px]:shrink-0">
            <div className="min-h-0 shrink-0 min-[1100px]:max-h-[58%] min-[1100px]:overflow-y-auto min-[1100px]:pr-0.5">
              <LabTelemetry
                run={experiment.run}
                bars={experiment.bars}
                cursor={cursorSafe}
                isBars={split}
                template={experiment.template}
                oosRun={oosRun}
                oosRevealed={oosRevealed}
                oosLoading={oosLoading}
                oosProgress={oosProgress}
                oosError={oosError}
                onRevealOos={() => void handleRevealOos()}
              />
            </div>
            <div className="flex min-h-0 flex-1 flex-col max-[1099px]:h-[380px] max-[1099px]:flex-none">
              <DecisionConsole
                run={experiment.run}
                cursor={cursorSafe}
                rules={experiment.template.rules}
                execution={experiment.template.execution}
                onSeekEvent={(barIndex) => handleSeek(barIndex + 1)}
              />
            </div>
          </div>
        </div>
      ) : null}

      {phase !== "replay" && panel === "history" ? (
        <div
          inert={phase === "running"}
          aria-hidden={phase === "running"}
          className={cn(
            "flex min-h-0 flex-1 flex-col",
            phase === "running" && "pointer-events-none",
          )}
        >
          <LabHistory
            records={records}
            loading={historyLoading}
            error={historyError ?? historyActionError}
            sweepGroupId={summaryGroupId}
            busyId={busyRecordId}
            failureNote={sweepFailureNote}
            onOpen={(record) => void handleOpenRecord(record)}
            onDelete={handleDeleteRecord}
            onRefresh={() => void refreshHistory()}
            onImport={async (dir) => {
              const summary = await labExperimentsImportFromDir(dir);
              await refreshHistory();
              return summary;
            }}
            onBackToSetup={handleGoSetup}
          />
        </div>
      ) : null}

      {/* Mantenemos LabSetupDialog montado para preservar la selección entre Configurar ↔ Historial ↔ Replay */}
      <div
        className={cn(
          "relative flex min-h-0 flex-1 flex-col",
          !(phase !== "replay" && panel === "setup") && "hidden",
        )}
      >
        <div
          inert={phase !== "config" || panel !== "setup"}
          aria-hidden={phase !== "config" || panel !== "setup"}
          className={cn(
            "flex min-h-0 flex-1 flex-col",
            phase === "running" && "pointer-events-none",
          )}
        >
          <LabSetupDialog
            onStart={(payload) => void handleStart(payload)}
            startError={phase === "config" ? startError : null}
            notice={phase === "config" ? configNotice : null}
          />
        </div>
        {phase === "running" && panel === "setup" ? (
          <div className="absolute inset-0 z-10 flex items-center justify-center overflow-y-auto bg-[#0A0B0F]/95 p-4">
            <div className="panel w-full max-w-[480px] rounded-[14px] p-5 text-center">
              <span className="mx-auto inline-flex h-10 w-10 items-center justify-center rounded-[12px] border border-[#22D3EE]/30 bg-[#22D3EE]/10 text-[#8BE9FD]">
                <Loader2 className="h-5 w-5 animate-spin" />
              </span>
              <h2 className="num mt-3 text-[14px] font-semibold text-fg">
                {runningInfo?.isSweep ? "Simulando barrido…" : "Simulando…"}{" "}
                {runStage === "loading" ? 0 : progress} %
              </h2>
              {runningInfo ? (
                <p className="mt-1 text-[11.5px] text-muted">
                  {runningInfo.templateName} · {runningInfo.datasetLabel}
                </p>
              ) : null}
              {runningInfo?.sweepLabel ? (
                <p className="num mt-1 text-[11px] text-[#8BE9FD]">{runningInfo.sweepLabel}</p>
              ) : null}
              <p className="mt-1.5 text-[11px] leading-snug text-muted">
                {runStage === "loading"
                  ? "Cargando las velas del dataset…"
                  : runningInfo?.isSweep
                    ? "Compilando la estrategia, recorriendo cada variante en muestra (70 %) y guardando su registro."
                    : "Compilando la estrategia, recorriendo el tramo en muestra (70 %) y guardando el experimento."}
              </p>
              <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-white/[0.08]">
                <div
                  className="h-full rounded-full bg-[#22C55E]/80 transition-[width] duration-150"
                  style={{
                    width: `${runStage === "loading" ? 4 : Math.max(3, progress)}%`,
                  }}
                />
              </div>
              <div className="mt-3 flex items-center justify-between gap-2">
                <p className="text-[10.5px] text-dim">
                  Sin órdenes reales · se ejecuta en tu equipo
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleCancelRun}
                >
                  <X className="h-3.5 w-3.5" />
                  Cancelar
                </Button>
              </div>
            </div>
          </div>
        ) : null}
      </div>

      {phase === "running" && panel === "history" ? (
        <div className="absolute inset-0 z-40 flex items-center justify-center overflow-y-auto bg-[#0A0B0F]/95 p-4">
          <div className="panel w-full max-w-[480px] rounded-[14px] p-5 text-center">
            <span className="mx-auto inline-flex h-10 w-10 items-center justify-center rounded-[12px] border border-[#22D3EE]/30 bg-[#22D3EE]/10 text-[#8BE9FD]">
              <Loader2 className="h-5 w-5 animate-spin" />
            </span>
            <h2 className="num mt-3 text-[14px] font-semibold text-fg">
              Abriendo experimento… {progress} %
            </h2>
            {runningInfo ? (
              <p className="mt-1 text-[11.5px] text-muted">
                {runningInfo.templateName} · {runningInfo.datasetLabel}
              </p>
            ) : null}
            <p className="mt-1.5 text-[11px] leading-snug text-muted">
              {runStage === "loading"
                ? "Cargando las velas del dataset…"
                : "Reproduciendo el tramo IS y comprobando su hash de entrada."}
            </p>
            <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-white/[0.08]">
              <div
                className="h-full rounded-full bg-[#22C55E]/80 transition-[width] duration-150"
                style={{ width: `${runStage === "loading" ? 4 : Math.max(3, progress)}%` }}
              />
            </div>
            <div className="mt-3 flex items-center justify-between gap-2">
              <p className="text-[10.5px] text-dim">
                Reproducción determinista del experimento
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleCancelRun}
              >
                <X className="h-3.5 w-3.5" />
                Cancelar
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
