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
