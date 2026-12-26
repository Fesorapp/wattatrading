/**
 * Barra flotante compacta de Bar Replay para el gráfico principal (solo visual).
 */
import { ChevronLeft, ChevronRight, Pause, Play, X } from "lucide-react";
import {
  CHART_REPLAY_SPEEDS,
  type ChartReplaySpeed,
  type ChartReplayState,
} from "@/lib/chartReplay";
import { cn } from "@/lib/utils";

export interface ChartReplayBarProps {
  state: ChartReplayState;
  totalBars: number;
  currentLabel?: string | null;
  onTogglePlay: () => void;
  onStep: (delta: number) => void;
  onSpeed: (speed: ChartReplaySpeed) => void;
  onSeek: (index: number) => void;
  onExit: () => void;
}

export function ChartReplayBar({
  state,
  totalBars,
  currentLabel,
  onTogglePlay,
  onStep,
  onSpeed,
  onSeek,
  onExit,
}: ChartReplayBarProps) {
  if (state.status === "off") return null;
  const maxIndex = Math.max(0, totalBars - 1);
  const playing = state.status === "playing";
  const atEnd = state.cursor >= maxIndex;

  return (
    <div
      className="flex max-w-[95%] flex-wrap items-center gap-1.5 rounded-[10px] border border-line bg-panel/95 px-2.5 py-1.5 text-[11px] shadow-2xl backdrop-blur-md"
      title="Replay solo del gráfico: no modifica alertas ni cartera"
    >
      <span className="inline-flex items-center gap-1 rounded-full border border-brand/30 bg-brand/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.06em] text-brand">
        Replay · Solo gráfico
      </span>

      <button
        type="button"
        onClick={() => onStep(-1)}
        disabled={state.cursor <= 0}
        title="Vela anterior"
        aria-label="Vela anterior"
        className="flex h-6 w-6 items-center justify-center rounded-md text-fg transition-colors hover:bg-white/[0.08] disabled:opacity-35"
      >
        <ChevronLeft className="h-3.5 w-3.5" />
      </button>

      <button
        type="button"
        onClick={onTogglePlay}
        disabled={!playing && atEnd}
        title={playing ? "Pausar" : "Reproducir"}
        aria-label={playing ? "Pausar" : "Reproducir"}
        className="flex h-6 w-6 items-center justify-center rounded-md bg-brand/20 text-brand transition-colors hover:bg-brand/30 disabled:opacity-35"
      >
        {playing ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
      </button>

      <button
        type="button"
        onClick={() => onStep(state.speed)}
        disabled={atEnd}
        title="Avanzar"
        aria-label="Avanzar"
        className="flex h-6 w-6 items-center justify-center rounded-md text-fg transition-colors hover:bg-white/[0.08] disabled:opacity-35"
      >
        <ChevronRight className="h-3.5 w-3.5" />
      </button>

      <input
        type="range"
        min={0}
        max={maxIndex}
        value={Math.min(state.cursor, maxIndex)}
        onChange={(event) => onSeek(Number(event.target.value))}
        aria-label="Posición del replay"
        className="h-1.5 w-24 accent-cyan-400 sm:w-32"
      />

      <span className="num text-[10.5px] text-muted">
        {state.cursor + 1}/{totalBars}
        {currentLabel ? ` · ${currentLabel}` : ""}
      </span>

      <div className="flex items-center gap-0.5 rounded-md border border-line/70 bg-white/[0.02] p-0.5">
        {CHART_REPLAY_SPEEDS.map((speed) => (
          <button
            key={speed}
            type="button"
            onClick={() => onSpeed(speed)}
            className={cn(
              "num rounded px-1.5 py-0.5 text-[10px] font-medium transition-colors",
              state.speed === speed
                ? "bg-brand/25 text-brand"
                : "text-muted hover:bg-white/[0.06] hover:text-fg",
            )}
          >
            {speed}×
          </button>
        ))}
      </div>

      <button
        type="button"
        onClick={onExit}
        title="Salir de Replay"
        aria-label="Salir de Replay"
        className="flex h-6 w-6 items-center justify-center rounded-md text-muted transition-colors hover:bg-white/[0.08] hover:text-fg"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
