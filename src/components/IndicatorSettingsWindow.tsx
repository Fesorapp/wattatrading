import * as React from "react";
import { Eye, EyeOff, GripVertical, RotateCcw, Trash2, X } from "lucide-react";
import { IndicatorParamInput } from "@/components/IndicatorParamInput";
import type { IndicatorMeta } from "@/lib/indicators";
import type { IndicatorConfig } from "@/lib/types";
import { cn } from "@/lib/utils";

const MINI_BUTTON =
  "inline-flex items-center gap-1 rounded-[7px] px-1.5 py-1 text-[10.5px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 max-lg:min-h-8 max-lg:gap-1.5 max-lg:px-2.5 max-lg:py-1.5 max-lg:text-[11.5px]";

export interface IndicatorSettingsWindowProps {
  config: IndicatorConfig;
  meta: IndicatorMeta;
  title: string;
  /** Color de acento (primera línea del indicador). */
  color: string;
  /** Contenedor del gráfico sobre el que flota; acota el arrastre. */
  boundsRef: React.RefObject<HTMLDivElement | null>;
  onChange: (key: string, value: number) => void;
  onReset: () => void;
  onToggle: () => void;
  onRemove: () => void;
  onClose: () => void;
}

/**
 * Ventana flotante y arrastrable con toda la configuración de un indicador:
 * módulos sí/no, parámetros numéricos y acciones (restablecer, ocultar, quitar).
 */
export function IndicatorSettingsWindow({
  config,
  meta,
  title,
  color,
  boundsRef,
  onChange,
  onReset,
  onToggle,
  onRemove,
  onClose,
}: IndicatorSettingsWindowProps) {
  const windowRef = React.useRef<HTMLDivElement>(null);
  const [position, setPosition] = React.useState<{ left: number; top: number } | null>(null);
  const dragRef = React.useRef<{
    pointerId: number;
    offsetX: number;
    offsetY: number;
    compact: boolean;
  } | null>(null);

  // Escape cierra la ventana salvo que haya un diálogo modal encima.
  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (document.querySelector('[role="dialog"][data-state="open"]')) return;
      onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const startDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    if ((event.target as HTMLElement).closest("button")) return;
    const node = windowRef.current;
    const bounds = boundsRef.current;
    if (!node || !bounds) return;
    const nodeRect = node.getBoundingClientRect();
    const boundsRect = bounds.getBoundingClientRect();
    dragRef.current = {
      pointerId: event.pointerId,
      offsetX: event.clientX - nodeRect.left,
      offsetY: event.clientY - nodeRect.top,
      compact: window.matchMedia("(max-width: 1023px)").matches,
    };
    setPosition({ left: nodeRect.left - boundsRect.left, top: nodeRect.top - boundsRect.top });
    event.currentTarget.setPointerCapture(event.pointerId);
    event.preventDefault();
  };

  const moveDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const node = windowRef.current;
    const bounds = boundsRef.current;
    if (!node || !bounds) return;
    const boundsRect = bounds.getBoundingClientRect();
    const maxLeft = Math.max(0, boundsRect.width - node.offsetWidth);
    // En móvil la ventana ocupa casi todo el ancho y el alto disponible: se mantiene entera dentro.
    const maxTop = drag.compact
      ? Math.max(0, boundsRect.height - node.offsetHeight)
      : Math.max(0, boundsRect.height - Math.min(node.offsetHeight, 44));
    setPosition({
      left: Math.min(maxLeft, Math.max(0, event.clientX - boundsRect.left - drag.offsetX)),
      top: Math.min(maxTop, Math.max(0, event.clientY - boundsRect.top - drag.offsetY)),
    });
  };

  const endDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.pointerId !== event.pointerId) return;
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const booleanParams = meta.params.filter((param) => param.boolean);
  const numericParams = meta.params.filter((param) => !param.boolean);

  return (
    <div
      ref={windowRef}
      role="group"
      aria-label={`Configuración de ${meta.name}`}
      className="pointer-events-auto absolute right-[86px] top-3 z-30 flex max-h-[calc(100%-24px)] w-[318px] max-w-[calc(100%-16px)] flex-col overflow-hidden rounded-[12px] border border-line bg-panel shadow-[var(--shadow-panel)] max-lg:left-2 max-lg:right-auto max-lg:top-3 max-lg:max-h-[calc(100%-16px)] max-lg:w-[calc(100%-16px)] max-lg:max-w-none max-lg:shadow-[0_24px_80px_-20px_rgba(0,0,0,0.9)]"
      style={position ? { left: position.left, top: position.top, right: "auto" } : undefined}
    >
      <div
        onPointerDown={startDrag}
        onPointerMove={moveDrag}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        title="Arrastra para mover la ventana"
        className="flex shrink-0 cursor-grab touch-none select-none items-start gap-2 border-b border-line bg-panel-2/70 px-3 py-2.5 active:cursor-grabbing"
      >
        <span
          className="mt-[5px] h-2 w-2 shrink-0 rounded-full"
          style={{ backgroundColor: color }}
        />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[12px] font-semibold text-fg" title={title}>
            {title}
          </p>
          <p className="truncate text-[10.5px] text-dim" title={meta.name}>
            {meta.name}
          </p>
        </div>
        <GripVertical className="mt-0.5 h-3.5 w-3.5 shrink-0 text-dim max-lg:h-4 max-lg:w-4" aria-hidden="true" />
        <button
          type="button"
          onClick={onClose}
          title="Cerrar configuración"
          aria-label="Cerrar configuración"
          className="-mr-1 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[7px] text-muted transition-colors hover:bg-white/[0.08] hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 max-lg:h-8 max-lg:w-8"
        >
          <X className="h-3.5 w-3.5 max-lg:h-4 max-lg:w-4" />
        </button>
      </div>

      <div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto overscroll-contain px-3 py-3 max-lg:space-y-3">
        {meta.description ? (
          <p className="text-[10.5px] leading-relaxed text-muted max-lg:text-[11.5px]">
            {meta.description}
          </p>
        ) : null}
        {meta.params.length === 0 ? (
          <p className="rounded-[10px] border border-dashed border-line px-3 py-3 text-[11px] leading-relaxed text-muted">
            Este indicador no tiene parámetros configurables.
          </p>
        ) : null}
        {booleanParams.length > 0 ? (
          <section>
            <h4 className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-dim">
              Módulos
            </h4>
            <div className="flex flex-wrap gap-1.5 max-lg:gap-2">
              {booleanParams.map((param) => {
                const active = (config.params[param.key] ?? param.default) >= 0.5;
                return (
                  <button
                    key={param.key}
                    type="button"
                    role="switch"
                    aria-checked={active}
                    onClick={() => onChange(param.key, active ? 0 : 1)}
                    className={cn(
                      "rounded-full border px-2.5 py-1 text-[11px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 max-lg:px-3 max-lg:py-1.5 max-lg:text-[12px]",
                      active
                        ? "border-brand/40 bg-brand/10 text-brand"
                        : "border-line text-muted hover:border-line-strong hover:text-fg",
                    )}
                  >
                    {param.label}
                  </button>
                );
              })}
            </div>
          </section>
        ) : null}
        {numericParams.length > 0 ? (
          <section>
            <h4 className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-dim">
              Parámetros
            </h4>
            <div className="grid grid-cols-2 gap-x-2 gap-y-1.5 max-lg:gap-y-2">
              {numericParams.map((param) => (
                <label
                  key={param.key}
                  className="flex items-center justify-between gap-2 rounded-[8px] border border-line/70 bg-panel-2/50 px-2 py-1 text-[10.5px] text-muted max-lg:py-1.5 max-lg:text-[11px]"
                >
                  <span className="min-w-0 truncate" title={param.label}>
                    {param.label}
                  </span>
                  <IndicatorParamInput
                    value={config.params[param.key] ?? param.default}
                    param={param}
                    onChange={(value) => onChange(param.key, value)}
                    className="h-6 w-[56px] rounded-[6px] px-1.5 text-[10.5px] max-lg:h-8 max-lg:w-[62px] max-lg:px-2 max-lg:text-[12px]"
                  />
                </label>
              ))}
            </div>
          </section>
        ) : null}
      </div>

      <div className="flex shrink-0 items-center justify-between gap-2 border-t border-line px-3 py-2 max-lg:gap-1.5 max-lg:px-2.5 max-lg:py-2">
        <button
          type="button"
          onClick={onReset}
          title="Restablecer los valores por defecto"
          className={cn(MINI_BUTTON, "text-muted hover:bg-white/[0.06] hover:text-fg")}
        >
          <RotateCcw className="h-3 w-3 max-lg:h-3.5 max-lg:w-3.5" />
          Restablecer
        </button>
        <span className="flex items-center gap-1 max-lg:gap-1.5">
          <button
            type="button"
            onClick={onToggle}
            title={config.enabled ? "Ocultar en el gráfico" : "Mostrar en el gráfico"}
            className={cn(MINI_BUTTON, "text-muted hover:bg-white/[0.06] hover:text-fg")}
          >
            {config.enabled ? (
              <Eye className="h-3 w-3 max-lg:h-3.5 max-lg:w-3.5" />
            ) : (
              <EyeOff className="h-3 w-3 max-lg:h-3.5 max-lg:w-3.5" />
            )}
            {config.enabled ? "Ocultar" : "Mostrar"}
          </button>
          <button
            type="button"
            onClick={onRemove}
            title="Quitar el indicador del gráfico"
            className={cn(MINI_BUTTON, "text-muted hover:bg-down/10 hover:text-down")}
          >
            <Trash2 className="h-3 w-3 max-lg:h-3.5 max-lg:w-3.5" />
            Quitar
          </button>
        </span>
      </div>
    </div>
  );
}
