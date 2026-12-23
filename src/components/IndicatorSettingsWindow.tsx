import * as React from "react";
import { ChevronDown, Eye, EyeOff, GripVertical, RotateCcw, Trash2, X } from "lucide-react";
import { IndicatorParamInput, IndicatorParamSlider } from "@/components/IndicatorParamInput";
import type { IndicatorMeta } from "@/lib/indicators";
import { liquidationPaletteGradient } from "@/lib/liquidationHeatmap";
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
  onChange: (key: string, value: number | string) => void;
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

  const modules = meta.modules ?? [];
  const hasModules = modules.length > 0;
  const booleanParams = meta.params.filter((param) => param.boolean);
  const numericParams = meta.params.filter(
    (param) => !param.boolean && !param.color && !param.options && !param.slider,
  );
  // Pista del deslizador con la paleta del mapa para ver qué intensidad se recorta.
  const sliderTrack =
    meta.kind === "liq_heatmap" ? liquidationPaletteGradient(config.params.palette) : undefined;
  // Módulos desplegados en el acordeón, ligados al indicador: al cambiar de indicador
  // se abre solo el primero y los demás quedan como filas compactas.
  const [openState, setOpenState] = React.useState<{
    configId: string;
    ids: string[];
  } | null>(null);
  const openIds =
    openState?.configId === config.id ? openState.ids : modules[0] ? [modules[0].id] : [];
  const toggleModule = (moduleId: string) => {
    const next = openIds.includes(moduleId)
      ? openIds.filter((id) => id !== moduleId)
      : [...openIds, moduleId];
    setOpenState({ configId: config.id, ids: next });
  };

  const isOn = (key: string, fallback: number | string): boolean => {
    const raw = config.params[key] ?? fallback;
    return typeof raw === "number" ? raw >= 0.5 : false;
  };
  const numberValue = (key: string, fallback: number | string): number => {
    const raw = config.params[key] ?? fallback;
    return typeof raw === "number" ? raw : 0;
  };
  const colorValue = (key: string, fallback: number | string): string => {
    const raw = config.params[key] ?? fallback;
    if (typeof raw === "string" && /^#[0-9A-Fa-f]{6}$/.test(raw)) return raw.toUpperCase();
    return typeof fallback === "string" ? fallback : "#FFFFFF";
  };

  return (
    <div
      ref={windowRef}
      role="group"
      aria-label={`Configuración de ${meta.name}`}
      className={cn(
        "pointer-events-auto absolute right-[86px] top-3 z-30 flex max-h-[calc(100%-24px)] max-w-[calc(100%-16px)] flex-col overflow-hidden rounded-[12px] border border-line bg-panel shadow-[var(--shadow-panel)] max-lg:left-2 max-lg:right-auto max-lg:top-3 max-lg:max-h-[calc(100%-16px)] max-lg:w-[calc(100%-16px)] max-lg:max-w-none max-lg:shadow-[0_24px_80px_-20px_rgba(0,0,0,0.9)]",
        hasModules ? "w-[340px]" : "w-[318px]",
      )}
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
        {hasModules ? (
          <section>
            <h4 className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-dim">
              Módulos
            </h4>
            <div className="space-y-1.5 max-lg:space-y-2">
              {modules.map((module) => {
                const open = openIds.includes(module.id);
                const toggleParam = module.toggle
                  ? meta.params.find((param) => param.key === module.toggle)
                  : undefined;
                const on = module.toggle
                  ? isOn(module.toggle, toggleParam?.default ?? 1)
                  : true;
                const moduleParams = meta.params.filter((param) => param.module === module.id);
                const numeric = moduleParams.filter(
                  (param) =>
                    !param.boolean && !param.color && !param.options && !param.slider && param.key !== module.toggle,
                );
                const sliders = moduleParams.filter(
                  (param) => param.slider && param.key !== module.toggle,
                );
                const selects = moduleParams.filter((param) => Boolean(param.options));
                const booleans = moduleParams.filter(
                  (param) => param.boolean && param.key !== module.toggle,
                );
                const colors = moduleParams.filter((param) => param.color);
                const panelId = `indicator-module-${config.id}-${module.id}`;
                return (
                  <div
                    key={module.id}
                    className={cn(
                      "overflow-hidden rounded-[10px] border transition-colors",
                      open
                        ? "border-line-strong bg-panel-2/50"
                        : "border-line bg-panel-2/25 hover:border-line-strong",
                    )}
                  >
                    <div className="flex items-center gap-1.5 pr-2">
                      <button
                        type="button"
                        aria-expanded={open}
                        aria-controls={panelId}
                        title={module.description}
                        onClick={() => {
                          toggleModule(module.id);
                          if (module.toggle && !on) onChange(module.toggle, 1);
                        }}
                        className="flex min-w-0 flex-1 items-center gap-2 rounded-[9px] px-2.5 py-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20"
                      >
                        <ChevronDown
                          aria-hidden="true"
                          className={cn(
                            "h-3.5 w-3.5 shrink-0 text-dim transition-transform",
                            !open && "-rotate-90",
                          )}
                        />
                        <span
                          aria-hidden="true"
                          className={cn(
                            "h-1.5 w-1.5 shrink-0 rounded-full",
                            on ? "bg-brand" : "border border-dim bg-transparent",
                          )}
                        />
                        <span
                          className={cn(
                            "truncate text-[11.5px] font-medium max-lg:text-[12.5px]",
                            on ? "text-fg" : "text-dim",
                          )}
                        >
                          {module.label}
                        </span>
                      </button>
                      {module.toggle && toggleParam ? (
                        <button
                          type="button"
                          role="switch"
                          aria-checked={on}
                          aria-label={`Mostrar ${module.label} en el gráfico`}
                          onClick={() => onChange(module.toggle as string, on ? 0 : 1)}
                          className={cn(
                            "inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 max-lg:px-2.5 max-lg:py-1 max-lg:text-[11px]",
                            on
                              ? "border-brand/40 bg-brand/10 text-brand"
                              : "border-line text-muted hover:text-fg",
                          )}
                        >
                          {on ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
                          {on ? "Visible" : "Oculto"}
                        </button>
                      ) : null}
                    </div>
                    {open ? (
                      <div
                        id={panelId}
                        role="region"
                        aria-label={module.label}
                        className="border-t border-line/70 px-2.5 pb-2.5 pt-2"
                      >
                        {module.description ? (
                          <p className="text-[10px] leading-relaxed text-muted max-lg:text-[11px]">
                            {module.description}
                          </p>
                        ) : null}

                        {selects.length > 0 ? (
                          <div className="mt-2 grid grid-cols-2 gap-x-2 gap-y-1.5 max-lg:gap-y-2">
                            {selects.map((param) => {
                              const options = param.options ?? [];
                              const raw = config.params[param.key];
                              const fallback =
                                typeof param.default === "string" ? param.default : (options[0] ?? "");
                              const value =
                                typeof raw === "string" && options.includes(raw) ? raw : fallback;
                              return (
                                <label
                                  key={param.key}
                                  className="flex items-center justify-between gap-2 rounded-[8px] border border-line/70 bg-panel px-2 py-1 text-[10.5px] text-muted max-lg:py-1.5 max-lg:text-[11px]"
                                >
                                  <span className="min-w-0 truncate">{param.label}</span>
                                  <select
                                    value={value}
                                    aria-label={`${param.label} del módulo ${module.label}`}
                                    onChange={(event) => onChange(param.key, event.target.value)}
                                    className="h-6 w-[74px] shrink-0 rounded-[6px] border border-line bg-panel-2 px-1 text-[10.5px] text-fg outline-none transition-colors focus-visible:border-white/20 focus-visible:ring-2 focus-visible:ring-white/10 max-lg:h-8 max-lg:w-[84px] max-lg:text-[12px]"
                                  >
                                    {options.map((option) => (
                                      <option key={option} value={option}>
                                        {option}
                                      </option>
                                    ))}
                                  </select>
                                </label>
                              );
                            })}
                          </div>
                        ) : null}

                        {sliders.length > 0 ? (
                          <div className="mt-2 space-y-1.5 max-lg:space-y-2">
                            {sliders.map((param) => (
                              <IndicatorParamSlider
                                key={param.key}
                                value={numberValue(param.key, param.default)}
                                param={param}
                                onChange={(value) => onChange(param.key, value)}
                                track={sliderTrack}
                                accent={color}
                                unit={meta.kind === "liq_heatmap" ? " %" : ""}
                              />
                            ))}
                          </div>
                        ) : null}

                        {numeric.length > 0 ? (
                          <div className="mt-2 grid grid-cols-2 gap-x-2 gap-y-1.5 max-lg:gap-y-2">
                            {numeric.map((param) => (
                              <label
                                key={param.key}
                                className="flex items-center justify-between gap-2 rounded-[8px] border border-line/70 bg-panel px-2 py-1 text-[10.5px] text-muted max-lg:py-1.5 max-lg:text-[11px]"
                              >
                                <span className="min-w-0 truncate" title={param.label}>
                                  {param.label}
                                </span>
                                <IndicatorParamInput
                                  value={numberValue(param.key, param.default)}
                                  param={param}
                                  onChange={(value) => onChange(param.key, value)}
                                  className="h-6 w-[56px] rounded-[6px] px-1.5 text-[10.5px] max-lg:h-8 max-lg:w-[62px] max-lg:px-2 max-lg:text-[12px]"
                                />
                              </label>
                            ))}
                          </div>
                        ) : null}

                        {booleans.length > 0 ? (
                          <div className="mt-2 flex flex-wrap items-center gap-1.5 max-lg:gap-2">
                            {booleans.map((param) => {
                              const active = isOn(param.key, param.default);
                              return (
                                <button
                                  key={param.key}
                                  type="button"
                                  role="switch"
                                  aria-checked={active}
                                  onClick={() => onChange(param.key, active ? 0 : 1)}
                                  className={cn(
                                    "rounded-full border px-2.5 py-1 text-[10.5px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 max-lg:px-3 max-lg:py-1.5 max-lg:text-[12px]",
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
                        ) : null}

                        {colors.length > 0 ? (
                          <div className="mt-2.5">
                            <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-dim">
                              Colores
                            </p>
                            <div className="grid grid-cols-2 gap-x-2 gap-y-1.5 max-lg:gap-y-2">
                              {colors.map((param) => {
                                const value = colorValue(param.key, param.default);
                                return (
                                  <label
                                    key={param.key}
                                    title={`${param.label}: ${value}`}
                                    className="flex items-center justify-between gap-2 rounded-[8px] border border-line/70 bg-panel px-2 py-1 text-[10.5px] text-muted max-lg:py-1.5 max-lg:text-[11px]"
                                  >
                                    <span className="min-w-0 truncate">{param.label}</span>
                                    <span
                                      className="relative inline-flex h-5 w-7 shrink-0 items-center justify-center overflow-hidden rounded-[5px] border border-white/15 max-lg:h-6 max-lg:w-8"
                                      style={{ backgroundColor: value }}
                                    >
                                      <input
                                        type="color"
                                        value={value}
                                        aria-label={`${param.label} del módulo ${module.label}`}
                                        onChange={(event) =>
                                          onChange(param.key, event.target.value.toUpperCase())
                                        }
                                        className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                                      />
                                    </span>
                                  </label>
                                );
                              })}
                            </div>
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </section>
        ) : null}
        {!hasModules && booleanParams.length > 0 ? (
          <section>
            <h4 className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-dim">
              Módulos
            </h4>
            <div className="flex flex-wrap gap-1.5 max-lg:gap-2">
              {booleanParams.map((param) => {
                const active = isOn(param.key, param.default);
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
        {!hasModules && numericParams.length > 0 ? (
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
                    value={numberValue(param.key, param.default)}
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
