import type { IndicatorParamMeta } from "@/lib/indicators";
import { cn } from "@/lib/utils";

/** Campo numérico para un parámetro de indicador, con límites y redondeo según su meta. */
export function IndicatorParamInput({
  value,
  param,
  onChange,
  className,
}: {
  value: number;
  param: IndicatorParamMeta;
  onChange: (value: number) => void;
  className?: string;
}) {
  return (
    <input
      type="number"
      value={value}
      min={param.min}
      max={param.max}
      step={param.step}
      onChange={(event) => {
        const raw = event.target.valueAsNumber;
        if (!Number.isFinite(raw)) return;
        const clamped = Math.min(param.max, Math.max(param.min, raw));
        onChange(param.integer ? Math.round(clamped) : clamped);
      }}
      aria-label={param.label}
      className={cn(
        "num h-7 w-[66px] rounded-[7px] border border-line bg-panel-2 px-2 text-[11px] text-fg outline-none transition-colors focus-visible:border-white/20 focus-visible:ring-2 focus-visible:ring-white/10 max-lg:h-8 max-lg:w-[68px] max-lg:px-2 max-lg:text-[12px]",
        className,
      )}
    />
  );
}

/** Deslizador para un parámetro numérico continuo, con el valor visible a la derecha. */
export function IndicatorParamSlider({
  value,
  param,
  onChange,
  track,
  accent,
  unit = "",
}: {
  value: number;
  param: IndicatorParamMeta;
  onChange: (value: number) => void;
  /** Fondo opcional de la pista (p. ej. la paleta del mapa de calor). */
  track?: string;
  accent?: string;
  /** Sufijo del valor numérico (" %"). */
  unit?: string;
}) {
  const span = param.max - param.min;
  const clamped = Math.min(param.max, Math.max(param.min, value));
  const pct = span > 0 ? ((clamped - param.min) / span) * 100 : 0;
  const fill =
    track
      ? `linear-gradient(90deg, rgba(8,9,13,0.8) 0%, rgba(8,9,13,0.8) var(--pct), rgba(8,9,13,0) var(--pct), rgba(8,9,13,0) 100%), ${track}`
      : `linear-gradient(90deg, ${accent ?? "#FBBF24"} 0%, ${accent ?? "#FBBF24"} var(--pct), rgba(255,255,255,0.12) var(--pct), rgba(255,255,255,0.12) 100%)`;
  return (
    <label className="block rounded-[8px] border border-line/70 bg-panel px-2.5 py-1.5">
      <span className="flex items-center justify-between gap-2 text-[10.5px] text-muted max-lg:text-[11px]">
        <span className="min-w-0 truncate" title={param.label}>
          {param.label}
        </span>
        <span className="num shrink-0 text-[10.5px] font-semibold text-fg max-lg:text-[11.5px]">
          {Math.round(clamped)}
          {unit}
        </span>
      </span>
      <input
        type="range"
        min={param.min}
        max={param.max}
        step={param.step}
        value={clamped}
        aria-label={param.label}
        onChange={(event) => {
          const raw = event.target.valueAsNumber;
          if (!Number.isFinite(raw)) return;
          const next = Math.min(param.max, Math.max(param.min, raw));
          onChange(param.integer ? Math.round(next) : next);
        }}
        style={{ background: fill, ["--pct" as string]: `${pct}%` }}
        className="mt-1.5 h-1.5 w-full cursor-pointer appearance-none rounded-full outline-none focus-visible:ring-2 focus-visible:ring-white/30 focus-visible:ring-offset-2 focus-visible:ring-offset-panel [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-panel [&::-webkit-slider-thumb]:bg-fg [&::-webkit-slider-thumb]:shadow-[0_0_0_1px_rgba(255,255,255,0.45),0_2px_6px_rgba(0,0,0,0.6)]"
      />
    </label>
  );
}
