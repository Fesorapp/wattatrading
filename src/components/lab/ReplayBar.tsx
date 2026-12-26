/**
 * Controles del reproductor vela a vela del Laboratorio.
 */
import { Slider as SliderPrimitive } from "radix-ui";
import {
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  formatLabInteger,
  LAB_REPLAY_SPEEDS,
  type LabReplaySpeed,
} from "@/lib/lab/replay";
import { cn } from "@/lib/utils";

const SPEED_LABEL: Record<LabReplaySpeed, string> = {
  0.5: "0,5×",
  1: "1×",
  2: "2×",
  4: "4×",
  8: "8×",
};

export interface ReplayBarProps {
  cursor: number;
  isBars: number;
  playing: boolean;
  speed: LabReplaySpeed;
  hasPrev?: boolean;
  hasNext: boolean;
  onTogglePlay: () => void;
  onStep: (delta: number) => void;
  onPrevOperation?: () => void;
  onNextOperation: () => void;
  onRewind: () => void;
  onSpeedChange: (speed: LabReplaySpeed) => void;
  onSeek: (cursor: number) => void;
}

const ICON_BTN = "h-8 w-8";

export function ReplayBar({
  cursor,
  isBars,
  playing,
  speed,
  hasPrev = false,
  hasNext,
  onTogglePlay,
  onStep,
  onPrevOperation,
  onNextOperation,
  onRewind,
  onSpeedChange,
  onSeek,
}: ReplayBarProps) {
  const atEnd = cursor >= isBars;
  const hiddenBars = Math.max(0, isBars - cursor);
  const stateLabel = playing ? "Reproduciendo" : atEnd ? "Fin de los datos" : "Pausa";

  return (
    <div className="shrink-0 rounded-[12px] border border-line bg-panel px-3 py-2">
      <div className="flex items-center gap-2.5">
        <SliderPrimitive.Root
          value={[cursor]}
          min={1}
          max={Math.max(1, isBars)}
          step={1}
          disabled={isBars <= 1}
          onValueChange={(values) => {
            const next = values[0];
            if (typeof next === "number") onSeek(next);
          }}
          aria-label="Posición del reproductor en las velas jugables"
          className="relative flex h-5 min-w-0 flex-1 touch-none select-none items-center data-[disabled]:opacity-50"
        >
          <SliderPrimitive.Track className="relative h-1.5 w-full grow overflow-hidden rounded-full bg-white/[0.08]">
            <SliderPrimitive.Range className="absolute h-full bg-[#22C55E]/80" />
          </SliderPrimitive.Track>
          <SliderPrimitive.Thumb
            className={cn(
              "block h-3.5 w-3.5 rounded-full border border-white/30 bg-fg shadow-[0_2px_8px_rgba(0,0,0,0.6)] transition-transform duration-100",
              "hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/25",
              "data-[disabled]:pointer-events-none",
            )}
          />
        </SliderPrimitive.Root>

        <div className="flex shrink-0 items-center gap-2">
          <span
            className={cn(
              "hidden items-center rounded-full border px-2 py-0.5 text-[10px] font-medium uppercase tracking-[0.1em] sm:inline-flex",
              playing
                ? "border-up/30 bg-up/10 text-up"
                : atEnd
                  ? "border-line bg-white/[0.04] text-muted"
                  : "border-[#F59E0B]/25 bg-[#F59E0B]/10 text-[#FBBF24]",
            )}
          >
            {stateLabel}
          </span>
          <Select
            value={String(speed)}
            onValueChange={(value) => {
              const next = Number(value);
              const found = LAB_REPLAY_SPEEDS.find((item) => item === next);
              if (found !== undefined) onSpeedChange(found);
            }}
          >
            <SelectTrigger
              className="h-8 w-[76px] px-2 text-[11.5px]"
              aria-label="Velocidad de reproducción"
              title="Velocidad de reproducción"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {LAB_REPLAY_SPEEDS.map((item) => (
                <SelectItem key={item} value={String(item)}>
                  {SPEED_LABEL[item]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className={ICON_BTN}
          onClick={onRewind}
          disabled={cursor <= 1}
          title="Rebobinar al inicio"
          aria-label="Rebobinar al inicio"
        >
          <RotateCcw className="h-3.5 w-3.5" />
        </Button>
        <Button
          type="button"
          variant="default"
          size="icon"
          className={ICON_BTN}
          onClick={() => onStep(-1)}
          disabled={cursor <= 1}
          title="Vela anterior (←)"
          aria-label="Vela anterior"
        >
          <ChevronLeft className="h-4 w-4" />
        </Button>
        <Button
          type="button"
          variant="primary"
          size="icon"
          className={ICON_BTN}
          onClick={onTogglePlay}
          title={playing ? "Pausar (Espacio)" : atEnd ? "Reproducir desde el inicio (Espacio)" : "Reproducir (Espacio)"}
          aria-label={playing ? "Pausar" : "Reproducir"}
        >
          {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
        </Button>
        <Button
          type="button"
          variant="default"
          size="icon"
          className={ICON_BTN}
          onClick={() => onStep(1)}
          disabled={atEnd}
          title="Vela siguiente (→)"
          aria-label="Vela siguiente"
        >
          <ChevronRight className="h-4 w-4" />
        </Button>
        {onPrevOperation ? (
          <Button
            type="button"
            variant="default"
            size="sm"
            className="ml-1 h-8"
            onClick={onPrevOperation}
            disabled={!hasPrev}
            title="Saltar a la señal, entrada o salida anterior (Mayús + ←)"
          >
            <SkipBack className="h-3.5 w-3.5" />
            <span>Operación anterior</span>
          </Button>
        ) : null}
        <Button
          type="button"
          variant="default"
          size="sm"
          className={onPrevOperation ? "h-8" : "ml-1 h-8"}
          onClick={onNextOperation}
          disabled={!hasNext}
          title="Saltar a la siguiente señal, entrada o salida (Mayús + →)"
        >
          <SkipForward className="h-3.5 w-3.5" />
          <span>Siguiente operación</span>
        </Button>

        <span className="ml-auto text-right text-[11px] text-muted">
          <span className="num text-fg/90">
            Vela {formatLabInteger(cursor)} / {formatLabInteger(isBars)}
          </span>
          {" · "}
          <span className="num">{formatLabInteger(hiddenBars)}</span>{" "}
          {hiddenBars === 1 ? "vela futura oculta" : "velas futuras ocultas"}
        </span>
      </div>
    </div>
  );
}
