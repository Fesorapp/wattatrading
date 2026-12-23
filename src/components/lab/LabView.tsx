/**
 * Vista de pantalla completa del Laboratorio (Fase 2):
 * configuración → simulación en worker → reproductor vela a vela con
 * telemetría, consola de decisiones y revelado del fuera de muestra (OOS).
 *
 * Aislamiento: no importa trading/sync/accounts/ledger/bridge ni ejecuta
 * órdenes reales; todo ocurre sobre velas simuladas en memoria.
 */
import * as React from "react";
import {
  ArrowLeft,
  FlaskConical,
  Loader2,
  RotateCcw,
  ShieldAlert,
} from "lucide-react";
import {
  disposeLabWorker,
  runLabInWorker,
} from "@/lib/lab/engine";
import type {
  LabExecution,
  LabRun,
  LabRunInput,
} from "@/lib/lab/engine/types";
import {
  isLabHistoryAvailable,
  labHistoryRead,
  type LabBars,
  type LabDatasetMeta,
} from "@/lib/lab/history";
import { LAB_COSTS, LAB_LIMITS } from "@/lib/lab/engine";
import type { LabTemplate } from "@/lib/lab/templates";
import { DEMO_DATASET_ID, DEMO_DATASET_LABEL, makeDemoBars } from "@/lib/lab/demoBars";
import {
  clampCursor,
  datasetValidationError,
  formatLabInteger,
  labSplit,
  nextRelevantBar,
  replayIntervalMs,
  type LabReplaySpeed,
} from "@/lib/lab/replay";
import { WindowControls } from "@/components/TitleBar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { LabSetupDialog, type LabSetupPayload } from "./LabSetupDialog";
import { LabChart } from "./LabChart";
import { ReplayBar } from "./ReplayBar";
import { DecisionConsole } from "./DecisionConsole";
import { LabTelemetry } from "./LabTelemetry";

interface LabExperiment {
  template: LabTemplate;
  params: Record<string, number>;
  meta: LabDatasetMeta;
  bars: LabBars;
  /** Vela donde empieza el OOS (también = número de velas jugables IS). */
  split: number;
  run: LabRun;
}

type LabPhase = "config" | "running" | "replay";

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function makeExecution(template: LabTemplate): LabExecution {
  return {
    initialCapital: LAB_LIMITS.defaultCapital,
    commissionBps: LAB_COSTS.commissionBps,
    halfSpreadBps: LAB_COSTS.halfSpreadBps,
    slippageBps: LAB_COSTS.slippageBps,
    sizing: { type: "risk", riskPct: LAB_LIMITS.defaultRiskPct },
    safetyStop: template.safetyStop,
    maxDrawdownPercent: template.maxDrawdownPercent,
    fillTiming: "next_open",
    allowedSide: "long",
  };
}

function prefixBars(bars: LabBars, count: number): LabBars {
  return {
    meta: bars.meta,
    t: bars.t.slice(0, count),
    o: bars.o.slice(0, count),
    h: bars.h.slice(0, count),
    l: bars.l.slice(0, count),
    c: bars.c.slice(0, count),
    v: bars.v.slice(0, count),
  };
}

async function loadBarsForMeta(meta: LabDatasetMeta): Promise<LabBars> {
  if (!isLabHistoryAvailable() || meta.exchange === "demo" || meta.id === DEMO_DATASET_ID) {
    return makeDemoBars().bars;
  }
  return labHistoryRead(meta.id);
}

function isDemoMeta(meta: LabDatasetMeta): boolean {
  return meta.exchange === "demo" || meta.id === DEMO_DATASET_ID;
}

export function LabView({ onClose, desktop = false }: { onClose: () => void; desktop?: boolean }) {
  const [phase, setPhase] = React.useState<LabPhase>("config");
  const [runStage, setRunStage] = React.useState<"loading" | "simulating">("loading");
  const [progress, setProgress] = React.useState(0);
  const [startError, setStartError] = React.useState<string | null>(null);
  const [configNotice, setConfigNotice] = React.useState<string | null>(null);
  const [runningInfo, setRunningInfo] = React.useState<{
    templateName: string;
    datasetLabel: string;
  } | null>(null);

  const [experiment, setExperiment] = React.useState<LabExperiment | null>(null);
  const [cursor, setCursor] = React.useState(1);
  const [playing, setPlaying] = React.useState(false);
  const [speed, setSpeed] = React.useState<LabReplaySpeed>(1);

  const [oosRun, setOosRun] = React.useState<LabRun | null>(null);
  const [oosRevealed, setOosRevealed] = React.useState(false);
  const [oosLoading, setOosLoading] = React.useState(false);
  const [oosProgress, setOosProgress] = React.useState(0);
  const [oosError, setOosError] = React.useState<string | null>(null);

  const cancelledRef = React.useRef(false);
  const runTokenRef = React.useRef(0);

  // Al desmontar (cerrar la vista) se destruye el worker del laboratorio.
  React.useEffect(() => {
    cancelledRef.current = false;
    return () => {
      cancelledRef.current = true;
      runTokenRef.current += 1;
      disposeLabWorker();
    };
  }, []);

  const handleStart = React.useCallback(async (payload: LabSetupPayload) => {
    setStartError(null);
    setConfigNotice(null);
    setRunningInfo({
      templateName: payload.template.name,
      datasetLabel: `${payload.meta.exchange} · ${payload.meta.symbol} · ${payload.meta.interval}`,
    });
    setPhase("running");
    setRunStage("loading");
    setProgress(0);
    const token = runTokenRef.current + 1;
    runTokenRef.current = token;

    try {
      const bars = await loadBarsForMeta(payload.meta);
      if (cancelledRef.current || runTokenRef.current !== token) return;
      const total = bars.t.length;
      const validation = datasetValidationError(total);
      if (validation) throw new Error(validation);
      const { split } = labSplit(total);

      setRunStage("simulating");
      setProgress(0);
      const input: LabRunInput = {
        schemaVersion: 1,
        strategy: {
          id: payload.template.id,
          version: payload.template.version,
          source: payload.template.source,
          params: payload.params,
        },
        // Tramo en muestra: solo las primeras `split` velas, tradeFromBar = 0.
        bars: prefixBars(bars, split),
        execution: makeExecution(payload.template),
        tradeFromBar: 0,
      };
      const run = await runLabInWorker(input, (pct) => {
        if (cancelledRef.current || runTokenRef.current !== token) return;
        const clean = Math.max(0, Math.min(100, Math.round(pct)));
        setProgress((prev) => Math.max(prev, clean));
      });
      if (cancelledRef.current || runTokenRef.current !== token) return;

      setExperiment({
        template: payload.template,
        params: payload.params,
        meta: payload.meta,
        bars,
        split,
        run,
      });
      setCursor(1);
      setPlaying(false);
      setSpeed(1);
      setOosRun(null);
      setOosRevealed(false);
      setOosLoading(false);
      setOosProgress(0);
      setOosError(null);
      setPhase("replay");
    } catch (error) {
      if (cancelledRef.current || runTokenRef.current !== token) return;
      setStartError(messageOf(error));
      setPhase("config");
    }
  }, []);

  const split = experiment?.split ?? 1;
  const cursorSafe = experiment ? clampCursor(cursor, experiment.split) : 1;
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

  const nextBar = React.useMemo(() => {
    if (!experiment) return null;
    return nextRelevantBar(experiment.run, cursorSafe - 1, experiment.split);
  }, [experiment, cursorSafe]);

  const handleNextOperation = React.useCallback(() => {
    if (!experiment || nextBar === null) return;
    setPlaying(false);
    setCursor(clampCursor(nextBar + 1, experiment.split));
  }, [experiment, nextBar]);

  const handleSpeedChange = React.useCallback((next: LabReplaySpeed) => {
    setSpeed(next);
  }, []);

  // Atajos: espacio = play/pausa; ←/→ = ±1 vela (solo en reproducción y sin foco en campos).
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
        event.preventDefault();
        handleTogglePlay();
        return;
      }
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        handleStep(-1);
        return;
      }
      if (event.key === "ArrowRight") {
        event.preventDefault();
        handleStep(1);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [phase, experiment, handleTogglePlay, handleStep]);

  const handleRevealOos = React.useCallback(async () => {
    if (!experiment || oosLoading || oosRevealed) return;
    setPlaying(false);
    setOosLoading(true);
    setOosError(null);
    setOosProgress(0);
    const token = runTokenRef.current + 1;
    runTokenRef.current = token;
    try {
      const { template, params, bars, split: oosStart } = experiment;
      const input: LabRunInput = {
        schemaVersion: 1,
        strategy: {
          id: template.id,
          version: template.version,
          source: template.source,
          params,
        },
        // OOS: todas las velas y tradeFromBar = split (calentamiento sin operar).
        bars,
        execution: makeExecution(template),
        tradeFromBar: oosStart,
      };
      const run = await runLabInWorker(input, (pct) => {
        if (cancelledRef.current || runTokenRef.current !== token) return;
        const clean = Math.max(0, Math.min(100, Math.round(pct)));
        setOosProgress((prev) => Math.max(prev, clean));
      });
      if (cancelledRef.current || runTokenRef.current !== token) return;
      setOosRun(run);
      setOosRevealed(true);
    } catch (error) {
      if (cancelledRef.current || runTokenRef.current !== token) return;
      setOosError(messageOf(error));
    } finally {
      if (!cancelledRef.current && runTokenRef.current === token) {
        setOosLoading(false);
      }
    }
  }, [experiment, oosLoading, oosRevealed]);

  const handleNewExperiment = React.useCallback(() => {
    if (phase !== "replay") return;
    runTokenRef.current += 1;
    setPlaying(false);
    setConfigNotice(
      oosRevealed
        ? "El fuera de muestra (OOS) ya se reveló en el experimento anterior. Un nuevo experimento es una prueba nueva: no reutilices el mismo OOS como validación."
        : null,
    );
    setExperiment(null);
    setCursor(1);
    setSpeed(1);
    setOosRun(null);
    setOosRevealed(false);
    setOosLoading(false);
    setOosProgress(0);
    setOosError(null);
    setStartError(null);
    setRunningInfo(null);
    setPhase("config");
  }, [phase, oosRevealed]);

  const demoDataset = experiment ? isDemoMeta(experiment.meta) : false;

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
                {experiment.meta.exchange} · {experiment.meta.symbol} ·{" "}
                {experiment.meta.interval} · {formatLabInteger(experiment.bars.t.length)}{" "}
                velas
                {demoDataset ? ` · ${DEMO_DATASET_LABEL}` : ""}
              </span>
            </div>
          ) : phase === "config" ? (
            <span className="hidden text-[11px] text-muted sm:inline">
              Configuración del experimento · sin dinero real
            </span>
          ) : null}

          {phase === "replay" ? (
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
          <div className="flex h-[70vh] min-h-[430px] min-w-0 flex-col gap-2.5 min-[1100px]:h-auto min-[1100px]:min-h-0 min-[1100px]:flex-1">
            <LabChart
              bars={experiment.bars}
              visibleCount={cursorSafe}
              isBars={split}
              events={experiment.run.events}
            />
            <ReplayBar
              cursor={cursorSafe}
              isBars={split}
              playing={playing}
              speed={speed}
              hasNext={nextBar !== null}
              onTogglePlay={handleTogglePlay}
              onStep={handleStep}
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
              />
            </div>
          </div>
        </div>
      ) : (
        <div className="relative flex min-h-0 flex-1 flex-col">
          <LabSetupDialog
            onStart={(payload) => void handleStart(payload)}
            startError={phase === "config" ? startError : null}
            notice={phase === "config" ? configNotice : null}
          />
          {phase === "running" ? (
            <div className="absolute inset-0 z-10 flex items-center justify-center overflow-y-auto bg-[#0A0B0F]/95 p-4">
              <div className="panel w-full max-w-[460px] rounded-[14px] p-5 text-center">
                <span className="mx-auto inline-flex h-10 w-10 items-center justify-center rounded-[12px] border border-[#22D3EE]/30 bg-[#22D3EE]/10 text-[#8BE9FD]">
                  <Loader2 className="h-5 w-5 animate-spin" />
                </span>
                <h2 className="num mt-3 text-[14px] font-semibold text-fg">
                  Simulando… {runStage === "loading" ? 0 : progress} %
                </h2>
                {runningInfo ? (
                  <p className="mt-1 text-[11.5px] text-muted">
                    {runningInfo.templateName} · {runningInfo.datasetLabel}
                  </p>
                ) : null}
                <p className="mt-1.5 text-[11px] leading-snug text-muted">
                  {runStage === "loading"
                    ? "Cargando las velas del dataset…"
                    : "Compilando la estrategia y recorriendo el tramo en muestra (70 %)."}
                </p>
                <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-white/[0.08]">
                  <div
                    className="h-full rounded-full bg-[#22C55E]/80 transition-[width] duration-150"
                    style={{
                      width: `${runStage === "loading" ? 4 : Math.max(3, progress)}%`,
                    }}
                  />
                </div>
                <p className="mt-2.5 text-[10.5px] text-dim">
                  Sin órdenes reales · la simulación se ejecuta en tu equipo
                </p>
              </div>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
