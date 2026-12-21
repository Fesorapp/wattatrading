import * as React from "react";
import { Popover as PopoverPrimitive } from "radix-ui";
import { Check, Palette, Sparkles } from "lucide-react";
import {
  COLOR_SCHEME_OPTIONS,
  DENSITY_OPTIONS,
  RADIUS_OPTIONS,
  THEME_OPTIONS,
} from "@/lib/appearance";
import type { AppearanceSettings, RadiusId } from "@/lib/types";
import { cn } from "@/lib/utils";

export interface AppearanceMenuProps {
  appearance: AppearanceSettings;
  onChange: (next: AppearanceSettings) => void;
}

const RADIUS_PREVIEW: Record<RadiusId, number> = {
  sharp: 3,
  soft: 8,
  round: 14,
};

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <h3 className="px-0.5 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-muted">
      {children}
    </h3>
  );
}

const OPTION_BASE =
  "border transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20";
const OPTION_ACTIVE = "border-brand/50 bg-white/[0.06] text-fg";
const OPTION_IDLE =
  "border-line bg-white/[0.02] text-muted hover:border-line-strong hover:bg-white/[0.04] hover:text-fg";

export function AppearanceMenu({
  appearance,
  onChange,
}: AppearanceMenuProps): React.ReactElement {
  const activeTheme =
    THEME_OPTIONS.find((theme) => theme.id === appearance.theme) ?? THEME_OPTIONS[0];
  const activeScheme =
    COLOR_SCHEME_OPTIONS.find((scheme) => scheme.id === appearance.colorScheme) ??
    COLOR_SCHEME_OPTIONS[0];
  const activeDensity =
    DENSITY_OPTIONS.find((option) => option.id === appearance.density) ??
    DENSITY_OPTIONS[0];
  const activeRadius =
    RADIUS_OPTIONS.find((option) => option.id === appearance.radius) ??
    RADIUS_OPTIONS[0];

  return (
    <PopoverPrimitive.Root>
      <PopoverPrimitive.Trigger asChild>
        <button
          type="button"
          aria-label="Tema y apariencia"
          title="Tema y apariencia"
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] border border-line bg-white/[0.03] text-muted transition-colors duration-150 hover:border-line-strong hover:bg-white/[0.06] hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/15 lg:h-7 lg:w-7"
        >
          <Palette className="h-3.5 w-3.5" />
        </button>
      </PopoverPrimitive.Trigger>

      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          data-slot="appearance-menu"
          side="bottom"
          align="end"
          sideOffset={8}
          collisionPadding={12}
          aria-label="Tema y apariencia"
          className="panel z-[70] flex max-h-[min(86vh,680px)] w-[332px] max-w-[calc(100vw-1.5rem)] origin-[var(--radix-popover-content-transform-origin)] flex-col overflow-hidden outline-none data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 data-[state=closed]:duration-100 data-[state=open]:duration-150"
        >
          <div className="flex items-start gap-2.5 border-b border-line px-3.5 py-3">
            <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-[7px] border border-line bg-white/[0.03] text-brand">
              <Palette className="h-3.5 w-3.5" />
            </span>
            <div className="min-w-0">
              <p className="text-[12.5px] font-semibold text-fg">Tema y apariencia</p>
              <p className="mt-0.5 text-[10.5px] leading-snug text-muted">
                Ajusta colores, contraste y escala de la terminal. Los cambios se
                aplican al instante.
              </p>
            </div>
          </div>

          <div className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto px-3.5 py-3">
            {/* Tema */}
            <section className="flex flex-col gap-1.5">
              <SectionLabel>Tema</SectionLabel>
              <div
                className="grid grid-cols-2 gap-1.5"
                role="group"
                aria-label="Tema"
              >
                {THEME_OPTIONS.map((theme) => {
                  const active = appearance.theme === theme.id;
                  return (
                    <button
                      key={theme.id}
                      type="button"
                      aria-pressed={active}
                      title={theme.description}
                      onClick={() => onChange({ ...appearance, theme: theme.id })}
                      className={cn(
                        OPTION_BASE,
                        "group relative flex flex-col gap-1.5 rounded-[10px] p-2 text-left",
                        active ? OPTION_ACTIVE : OPTION_IDLE,
                      )}
                    >
                      <span className="flex items-center gap-1" aria-hidden="true">
                        {theme.swatches.map((color, index) => (
                          <span
                            key={index}
                            className="h-5 flex-1 rounded-[4px] border border-black/20"
                            style={{ backgroundColor: color }}
                          />
                        ))}
                      </span>
                      <span className="flex items-center justify-between gap-1">
                        <span className="text-[11.5px] font-medium text-fg">
                          {theme.label}
                        </span>
                        {active ? (
                          <Check className="h-3 w-3 shrink-0 text-brand" />
                        ) : null}
                      </span>
                    </button>
                  );
                })}
              </div>
              <p className="px-0.5 text-[10px] leading-snug text-dim">
                {activeTheme.description}
              </p>
            </section>

            {/* Esquema de color */}
            <section className="flex flex-col gap-1.5">
              <SectionLabel>Esquema de color</SectionLabel>
              <div
                className="grid grid-cols-3 gap-1.5"
                role="group"
                aria-label="Esquema de color"
              >
                {COLOR_SCHEME_OPTIONS.map((scheme) => {
                  const active = appearance.colorScheme === scheme.id;
                  return (
                    <button
                      key={scheme.id}
                      type="button"
                      aria-pressed={active}
                      title={scheme.description}
                      onClick={() =>
                        onChange({ ...appearance, colorScheme: scheme.id })
                      }
                      className={cn(
                        OPTION_BASE,
                        "flex flex-col items-center gap-1.5 rounded-[9px] px-1.5 py-2",
                        active ? OPTION_ACTIVE : OPTION_IDLE,
                      )}
                    >
                      <span className="flex w-full gap-1" aria-hidden="true">
                        <span
                          className="h-2 flex-1 rounded-full border border-black/20"
                          style={{ backgroundColor: scheme.up }}
                        />
                        <span
                          className="h-2 flex-1 rounded-full border border-black/20"
                          style={{ backgroundColor: scheme.down }}
                        />
                      </span>
                      <span className="text-[10.5px] font-medium leading-none">
                        {scheme.label}
                      </span>
                    </button>
                  );
                })}
              </div>
              <p className="px-0.5 text-[10px] leading-snug text-dim">
                {activeScheme.description}
              </p>
            </section>

            {/* Densidad */}
            <section className="flex flex-col gap-1.5">
              <SectionLabel>Densidad</SectionLabel>
              <div
                className="grid grid-cols-3 gap-1.5"
                role="group"
                aria-label="Densidad de la interfaz"
              >
                {DENSITY_OPTIONS.map((option) => {
                  const active = appearance.density === option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      aria-pressed={active}
                      title={option.description}
                      onClick={() =>
                        onChange({ ...appearance, density: option.id })
                      }
                      className={cn(
                        OPTION_BASE,
                        "rounded-[9px] px-1.5 py-2 text-[11px] font-medium leading-none",
                        active ? OPTION_ACTIVE : OPTION_IDLE,
                      )}
                    >
                      {option.label}
                    </button>
                  );
                })}
              </div>
              <p className="px-0.5 text-[10px] leading-snug text-dim">
                {activeDensity.description}
              </p>
            </section>

            {/* Radio de las esquinas */}
            <section className="flex flex-col gap-1.5">
              <SectionLabel>Radio de las esquinas</SectionLabel>
              <div
                className="grid grid-cols-3 gap-1.5"
                role="group"
                aria-label="Radio de las esquinas"
              >
                {RADIUS_OPTIONS.map((option) => {
                  const active = appearance.radius === option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      aria-pressed={active}
                      title={option.description}
                      onClick={() => onChange({ ...appearance, radius: option.id })}
                      className={cn(
                        OPTION_BASE,
                        "flex items-center justify-center gap-1.5 rounded-[9px] px-1.5 py-2 text-[10.5px] font-medium leading-none",
                        active ? OPTION_ACTIVE : OPTION_IDLE,
                      )}
                    >
                      <span
                        aria-hidden="true"
                        className="h-3.5 w-3.5 shrink-0 border border-line-strong bg-panel-3"
                        style={{ borderRadius: RADIUS_PREVIEW[option.id] }}
                      />
                      {option.label}
                    </button>
                  );
                })}
              </div>
              <p className="px-0.5 text-[10px] leading-snug text-dim">
                {activeRadius.description}
              </p>
            </section>

            {/* Brillo y efectos neón */}
            <button
              type="button"
              role="switch"
              aria-checked={appearance.glow}
              onClick={() => onChange({ ...appearance, glow: !appearance.glow })}
              className={cn(
                "flex w-full items-center justify-between gap-3 rounded-[10px] border px-2.5 py-2.5 text-left",
                OPTION_BASE,
                appearance.glow ? OPTION_ACTIVE : OPTION_IDLE,
              )}
            >
              <span className="flex min-w-0 items-start gap-2">
                <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand" />
                <span className="min-w-0">
                  <span className="block text-[11.5px] font-medium text-fg">
                    Brillo y efectos neón
                  </span>
                  <span className="mt-0.5 block text-[10px] leading-snug text-muted">
                    Resplandor del logotipo, sombras y efectos luminosos.
                  </span>
                </span>
              </span>
              <span
                aria-hidden="true"
                className={cn(
                  "relative inline-flex h-[18px] w-8 shrink-0 items-center rounded-full border transition-colors duration-150",
                  appearance.glow
                    ? "border-brand/60 bg-brand/30"
                    : "border-line-strong bg-white/[0.06]",
                )}
              >
                <span
                  className={cn(
                    "absolute h-3 w-3 rounded-full bg-fg transition-transform duration-150",
                    appearance.glow ? "translate-x-[15px]" : "translate-x-[3px]",
                  )}
                />
              </span>
            </button>
          </div>
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}
