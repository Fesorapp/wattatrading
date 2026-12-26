/**
 * Creador de estrategias local del Laboratorio: diálogo con configuración
 * editable (entrada RSI o cruce de medias, filtro de tendencia, salida por
 * objetivo/señal/tiempo, stop de seguridad y tamaño por riesgo o por margen ×
 * apalancamiento). Genera wrun-ts y guarda la estrategia en el almacén local.
 */
import * as React from "react";
import { AlertTriangle, Save, Wand2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  defaultLocalStrategyConfig,
  formatLocalSizing,
  localStrategyMoneySummary,
  localStrategyRules,
  localTargetPricePct,
  validateLocalStrategyConfig,
  type LocalEntryKind,
  type LocalMaKind,
  type LocalRsiMode,
  type LocalStrategyConfig,
  type LocalTargetMode,
  type LocalTrendFilter,
} from "@/lib/lab/builder";
import { saveLocalStrategy, type LocalStrategyRecord } from "@/lib/lab/localStrategies";
import { formatLabCompact, formatLabMoney } from "@/lib/lab/replay";
import { cn } from "@/lib/utils";

export interface LabStrategyBuilderProps {
  open: boolean;
  /** Registro en edición; null para crear uno nuevo. */
  record: LocalStrategyRecord | null;
  /** Configuración inicial opcional (p. ej. duplicar). */
  initialConfig?: LocalStrategyConfig | null;
  onClose: () => void;
  /** Guardado correcto; `use` indica si además debe seleccionarse en el Laboratorio. */
  onSaved: (record: LocalStrategyRecord, use: boolean) => void;
}

function cloneConfig(config: LocalStrategyConfig): LocalStrategyConfig {
  return JSON.parse(JSON.stringify(config)) as LocalStrategyConfig;
}

function toNumber(raw: string): number {
  const clean = raw.trim().replace(",", ".");
  if (clean === "") return NaN;
  return Number(clean);
}

function roundClean(value: number): number {
  if (!Number.isFinite(value)) return value;
  return Math.round(value * 1e4) / 1e4;
}

function finiteOr(value: number, fallback: number, positiveOnly = false): number {
  if (!Number.isFinite(value)) return fallback;
  if (positiveOnly && value <= 0) return fallback;
  return value;
}

/** Construye una copia sin NaN/<=0 para que «Resumen en vivo» no parpadee al teclear. */
function previewConfig(
  draft: LocalStrategyConfig,
  fallback: LocalStrategyConfig,
): LocalStrategyConfig {
  return {
    ...draft,
    entry: {
      ...draft.entry,
      rsiPeriod: finiteOr(draft.entry.rsiPeriod, fallback.entry.rsiPeriod, true),
      rsiLevel: finiteOr(draft.entry.rsiLevel, fallback.entry.rsiLevel),
      rsiShortLevel: finiteOr(draft.entry.rsiShortLevel, fallback.entry.rsiShortLevel),
      maFast: finiteOr(draft.entry.maFast, fallback.entry.maFast, true),
      maSlow: finiteOr(draft.entry.maSlow, fallback.entry.maSlow, true),
      trendPeriod: finiteOr(draft.entry.trendPeriod, fallback.entry.trendPeriod, true),
    },
    exit: {
      ...draft.exit,
      targetValue: finiteOr(draft.exit.targetValue, fallback.exit.targetValue, true),
      stopPct: finiteOr(draft.exit.stopPct, fallback.exit.stopPct, true),
      rsiExitLevel: finiteOr(draft.exit.rsiExitLevel, fallback.exit.rsiExitLevel),
      maxBars: finiteOr(draft.exit.maxBars, fallback.exit.maxBars),
    },
    sizing:
      draft.sizing.mode === "margin"
        ? {
            mode: "margin",
            capitalPct: finiteOr(
              draft.sizing.capitalPct,
              fallback.sizing.mode === "margin" ? fallback.sizing.capitalPct : 5,
              true,
            ),
            leverage: finiteOr(
              draft.sizing.leverage,
              fallback.sizing.mode === "margin" ? fallback.sizing.leverage : 10,
              true,
            ),
          }
        : {
            mode: "risk",
            riskPct: finiteOr(
              draft.sizing.riskPct,
              fallback.sizing.mode === "risk" ? fallback.sizing.riskPct : 1,
              true,
            ),
          },
    execution: {
      initialCapital: finiteOr(
        draft.execution.initialCapital,
        fallback.execution.initialCapital,
        true,
      ),
      maxDrawdownPercent: finiteOr(
        draft.execution.maxDrawdownPercent,
        fallback.execution.maxDrawdownPercent,
        true,
      ),
      commissionBps: finiteOr(draft.execution.commissionBps, fallback.execution.commissionBps),
      halfSpreadBps: finiteOr(draft.execution.halfSpreadBps, fallback.execution.halfSpreadBps),
      slippageBps: finiteOr(draft.execution.slippageBps, fallback.execution.slippageBps),
    },
  };
}

function NumberField({
  id,
  label,
  value,
  onChange,
  hint,
  disabled,
}: {
  id: string;
  label: string;
  value: number;
  onChange: (value: number) => void;
  hint?: string;
  step?: number | "any";
  min?: number;
  max?: number;
  disabled?: boolean;
}) {
  const [rawText, setRawText] = React.useState(() => (Number.isFinite(value) ? String(value) : ""));
  const lastEmittedRef = React.useRef<number>(value);

  // Sincroniza cuando el padre cambia `value` desde fuera (p. ej. al reescalar el objetivo).
  React.useEffect(() => {
    if (!Object.is(value, lastEmittedRef.current)) {
      lastEmittedRef.current = value;
      setRawText(Number.isFinite(value) ? String(value) : "");
    }
  }, [value]);

  const invalid = !Number.isFinite(value);

  return (
    <label htmlFor={id} className="flex min-w-0 flex-col gap-1">
      <span className="text-[11px] font-medium text-fg/90">{label}</span>
      <Input
        id={id}
        type="text"
        inputMode="decimal"
        value={rawText}
        disabled={disabled}
        aria-invalid={invalid}
        onChange={(event) => {
          const nextRaw = event.target.value;
          setRawText(nextRaw);
          const parsed = toNumber(nextRaw);
          lastEmittedRef.current = parsed;
          onChange(parsed);
        }}
        className={cn(
          "num h-8 text-right text-[12px]",
          invalid && "border-down/60 focus-visible:border-down/70",
        )}
      />
      {hint ? <span className="text-[10px] leading-snug text-dim">{hint}</span> : null}
    </label>
  );
}

function SelectField<T extends string>({
  id,
  label,
  value,
  onChange,
  options,
  hint,
}: {
  id: string;
  label: string;
  value: T;
  onChange: (value: T) => void;
  options: Array<{ value: T; label: string }>;
  hint?: string;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className="text-[11px] font-medium text-fg/90">
        {label}
      </label>
      <Select value={value} onValueChange={(next) => onChange(next as T)}>
        <SelectTrigger id={id} className="h-8 w-full text-[12px]">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {hint ? <span className="text-[10px] leading-snug text-dim">{hint}</span> : null}
    </div>
  );
}

function Toggle({
  id,
  checked,
  onChange,
  label,
  hint,
}: {
  id: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  hint?: string;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <label htmlFor={id} className="flex min-w-0 flex-col">
        <span className="text-[11px] font-medium text-fg/90">{label}</span>
        {hint ? <span className="text-[10px] leading-snug text-dim">{hint}</span> : null}
      </label>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={cn(
          "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20",
          checked
            ? "border-[#22C55E]/50 bg-[#22C55E]/25"
            : "border-line bg-white/[0.05]",
        )}
      >
        <span
          className={cn(
            "inline-block h-3.5 w-3.5 rounded-full bg-fg transition-transform duration-150",
            checked ? "translate-x-[18px]" : "translate-x-[3px]",
          )}
        />
      </button>
    </div>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-[10px] border border-line bg-white/[0.02] p-3">
      <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-muted">{title}</h3>
      <div className="flex flex-col gap-2.5">{children}</div>
    </section>
  );
}

export function LabStrategyBuilder({
  open,
  record,
  initialConfig,
  onClose,
  onSaved,
}: LabStrategyBuilderProps) {
  // El diálogo se monta al abrirse (con key por registro), así que el borrador
  // se inicializa aquí y no necesita efectos de sincronización.
  const initialDraft = React.useMemo(
    () => cloneConfig(record?.config ?? initialConfig ?? defaultLocalStrategyConfig()),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const [draft, setDraft] = React.useState<LocalStrategyConfig>(() => cloneConfig(initialDraft));
  const [saveError, setSaveError] = React.useState<string | null>(null);

  const errors = React.useMemo(() => validateLocalStrategyConfig(draft), [draft]);
  const safeDraft = React.useMemo(() => previewConfig(draft, initialDraft), [draft, initialDraft]);
  const rules = React.useMemo(() => localStrategyRules(safeDraft), [safeDraft]);
  const money = React.useMemo(() => localStrategyMoneySummary(safeDraft), [safeDraft]);
  const targetPricePct = localTargetPricePct(safeDraft);
  const isMarginSizing = draft.sizing.mode === "margin";
  const isRsi = draft.entry.kind === "rsi";

  const update = React.useCallback((mutate: (config: LocalStrategyConfig) => void) => {
    setDraft((prev) => {
      const next = cloneConfig(prev);
      mutate(next);
      return next;
    });
    setSaveError(null);
  }, []);

  function save(use: boolean) {
    try {
      const saved = saveLocalStrategy({ id: record?.id ?? null, config: draft });
      onSaved(saved, use);
      onClose();
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : String(error));
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent className="flex max-h-[calc(100dvh-2rem)] max-w-[760px] flex-col overflow-hidden">
        <DialogHeader className="shrink-0 border-b border-line/70">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-[8px] border border-[#22C55E]/35 bg-[#22C55E]/15 text-up">
              <Wand2 className="h-3.5 w-3.5" />
            </span>
            <DialogTitle>{record ? `Editar «${record.name}»` : "Crear estrategia local"}</DialogTitle>
          </div>
          <DialogDescription>
            Configura las reglas sin escribir código. Se genera el wrun-ts y se ejecuta con el
            mismo motor, costes y protocolo que las plantillas del Laboratorio.
          </DialogDescription>
        </DialogHeader>

        <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto px-5 py-3.5">
          <Group title="Nombre">
            <label htmlFor="lab-strategy-name" className="flex min-w-0 flex-col gap-1">
              <span className="text-[11px] font-medium text-fg/90">Nombre</span>
              <Input
                id="lab-strategy-name"
                value={draft.name}
                maxLength={80}
                onChange={(event) =>
                  update((config) => {
                    config.name = event.target.value;
                  })
                }
                className="h-8 text-[12px]"
                placeholder="Reversión RSI 10x"
              />
            </label>
            <label htmlFor="lab-strategy-description" className="flex min-w-0 flex-col gap-1">
              <span className="text-[11px] font-medium text-fg/90">Descripción</span>
              <Input
                id="lab-strategy-description"
                value={draft.description}
                maxLength={400}
                onChange={(event) =>
                  update((config) => {
                    config.description = event.target.value;
                  })
                }
                className="h-8 text-[12px]"
                placeholder="Cuándo compra, con qué tamaño y cómo sale"
              />
            </label>
          </Group>

          <Group title="Entrada">
            <div className="grid gap-2.5 sm:grid-cols-2">
              <SelectField<LocalEntryKind>
                id="lab-strategy-entry-kind"
                label="Señal de entrada"
                value={draft.entry.kind}
                onChange={(value) =>
                  update((config) => {
                    config.entry.kind = value;
                  })
                }
                options={[
                  { value: "rsi", label: "RSI (sobreventa / sobrecompra)" },
                  { value: "ma_cross", label: "Cruce de medias (EMA / SMA)" },
                ]}
              />
              <SelectField<"long" | "both">
                id="lab-strategy-side"
                label="Lado"
                value={draft.side}
                onChange={(value) =>
                  update((config) => {
                    config.side = value;
                  })
                }
                options={[
                  { value: "long", label: "Solo compras (largo)" },
                  { value: "both", label: "Compras y ventas (largo y corto)" },
                ]}
              />
            </div>

            {isRsi ? (
              <div className="grid gap-2.5 sm:grid-cols-3">
                <NumberField
                  id="lab-strategy-rsi-period"
                  label="Periodo del RSI"
                  value={draft.entry.rsiPeriod}
                  min={2}
                  max={50}
                  step={1}
                  onChange={(value) =>
                    update((config) => {
                      config.entry.rsiPeriod = value;
                    })
                  }
                />
                <NumberField
                  id="lab-strategy-rsi-level"
                  label="Nivel de sobreventa"
                  value={draft.entry.rsiLevel}
                  min={1}
                  max={99}
                  step={1}
                  hint="Para comprar; 30 es el clásico"
                  onChange={(value) =>
                    update((config) => {
                      config.entry.rsiLevel = value;
                    })
                  }
                />
                <SelectField<LocalRsiMode>
                  id="lab-strategy-rsi-mode"
                  label="Cuándo entra"
                  value={draft.entry.rsiMode}
                  onChange={(value) =>
                    update((config) => {
                      config.entry.rsiMode = value;
                    })
                  }
                  options={[
                    { value: "below", label: "Al tocar: RSI ≤ nivel" },
                    { value: "cross_up", label: "Cruce al alza del nivel" },
                    { value: "cross_down", label: "Cruce a la baja del nivel" },
                  ]}
                />
                {draft.side === "both" ? (
                  <NumberField
                    id="lab-strategy-rsi-short-level"
                    label="Nivel de sobrecompra (corto)"
                    value={draft.entry.rsiShortLevel}
                    min={1}
                    max={99}
                    step={1}
                    hint="Para vender en corto; 70 es el clásico"
                    onChange={(value) =>
                      update((config) => {
                        config.entry.rsiShortLevel = value;
                      })
                    }
                  />
                ) : null}
              </div>
            ) : (
              <div className="grid gap-2.5 sm:grid-cols-3">
                <SelectField<LocalMaKind>
                  id="lab-strategy-ma-kind"
                  label="Tipo de media"
                  value={draft.entry.maKind}
                  onChange={(value) =>
                    update((config) => {
                      config.entry.maKind = value;
                    })
                  }
                  options={[
                    { value: "ema", label: "EMA" },
                    { value: "sma", label: "SMA" },
                  ]}
                />
                <NumberField
                  id="lab-strategy-ma-fast"
                  label="Media rápida"
                  value={draft.entry.maFast}
                  min={2}
                  max={200}
                  step={1}
                  onChange={(value) =>
                    update((config) => {
                      config.entry.maFast = value;
                    })
                  }
                />
                <NumberField
                  id="lab-strategy-ma-slow"
                  label="Media lenta"
                  value={draft.entry.maSlow}
                  min={3}
                  max={400}
                  step={1}
                  onChange={(value) =>
                    update((config) => {
                      config.entry.maSlow = value;
                    })
                  }
                />
              </div>
            )}

            <div className="grid gap-2.5 sm:grid-cols-2">
              <SelectField<LocalTrendFilter>
                id="lab-strategy-trend"
                label="Filtro de tendencia"
                value={draft.entry.trend}
                onChange={(value) =>
                  update((config) => {
                    config.entry.trend = value;
                  })
                }
                options={[
                  { value: "none", label: "Sin filtro" },
                  { value: "ema", label: "Precio sobre EMA (largo) / bajo ella (corto)" },
                  { value: "sma", label: "Precio sobre SMA (largo) / bajo ella (corto)" },
                ]}
              />
              {draft.entry.trend !== "none" ? (
                <NumberField
                  id="lab-strategy-trend-period"
                  label="Periodo del filtro"
                  value={draft.entry.trendPeriod}
                  min={2}
                  max={400}
                  step={1}
                  onChange={(value) =>
                    update((config) => {
                      config.entry.trendPeriod = value;
                    })
                  }
                />
              ) : null}
            </div>
          </Group>

          <Group title="Salida y riesgo">
            <Toggle
              id="lab-strategy-target-enabled"
              checked={draft.exit.targetEnabled}
              onChange={(checked) =>
                update((config) => {
                  config.exit.targetEnabled = checked;
                })
              }
              label="Objetivo (take profit)"
              hint="Cierra la posición al alcanzar una ganancia"
            />
            {draft.exit.targetEnabled ? (
              <div className="grid gap-2.5 sm:grid-cols-3">
                <SelectField<LocalTargetMode>
                  id="lab-strategy-target-mode"
                  label="Medir el objetivo en"
                  value={draft.exit.targetMode}
                  onChange={(value) =>
                    update((config) => {
                      const prevMode = config.exit.targetMode;
                      if (value === prevMode) return;
                      if (value === "margin") {
                        if (config.sizing.mode !== "margin") {
                          config.sizing = { mode: "margin", capitalPct: 5, leverage: 10 };
                        }
                        const lev = config.sizing.leverage;
                        if (Number.isFinite(config.exit.targetValue) && lev > 0) {
                          config.exit.targetValue = roundClean(config.exit.targetValue * lev);
                        }
                      } else if (prevMode === "margin" && config.sizing.mode === "margin") {
                        const lev = config.sizing.leverage;
                        if (Number.isFinite(config.exit.targetValue) && lev > 0) {
                          config.exit.targetValue = roundClean(config.exit.targetValue / lev);
                        }
                      }
                      config.exit.targetMode = value;
                    })
                  }
                  options={[
                    { value: "price", label: "% de precio" },
                    { value: "margin", label: "% del margen" },
                  ]}
                />
                <NumberField
                  id="lab-strategy-target-value"
                  label={draft.exit.targetMode === "margin" ? "Objetivo (% del margen)" : "Objetivo (% de precio)"}
                  value={draft.exit.targetValue}
                  min={0}
                  step={0.5}
                  hint={
                    targetPricePct !== null
                      ? `= ${formatLabCompact(targetPricePct)} % de precio`
                      : draft.exit.targetMode === "margin"
                        ? "Necesita tamaño por margen × apalancamiento"
                        : undefined
                  }
                  onChange={(value) =>
                    update((config) => {
                      config.exit.targetValue = value;
                    })
                  }
                />
                <NumberField
                  id="lab-strategy-stop"
                  label="Stop de seguridad (% de precio)"
                  value={draft.exit.stopPct}
                  min={0.1}
                  max={50}
                  step={0.1}
                  hint="Siempre obligatorio, anclado a la entrada"
                  onChange={(value) =>
                    update((config) => {
                      config.exit.stopPct = value;
                    })
                  }
                />
              </div>
            ) : (
              <div className="grid gap-2.5 sm:grid-cols-3">
                <NumberField
                  id="lab-strategy-stop"
                  label="Stop de seguridad (% de precio)"
                  value={draft.exit.stopPct}
                  min={0.1}
                  max={50}
                  step={0.1}
                  hint="Siempre obligatorio, anclado a la entrada"
                  onChange={(value) =>
                    update((config) => {
                      config.exit.stopPct = value;
                    })
                  }
                />
              </div>
            )}

            <Toggle
              id="lab-strategy-exit-signal"
              checked={draft.exit.exitOnSignal}
              onChange={(checked) =>
                update((config) => {
                  config.exit.exitOnSignal = checked;
                })
              }
              label="Salir por señal"
              hint={
                isRsi
                  ? "Cierra cuando el RSI cruza el nivel de salida"
                  : "Cierra cuando las medias cruzan en sentido contrario"
              }
            />
            <div className="grid gap-2.5 sm:grid-cols-3">
              {draft.exit.exitOnSignal && isRsi ? (
                <NumberField
                  id="lab-strategy-exit-level"
                  label="Nivel de salida del RSI"
                  value={draft.exit.rsiExitLevel}
                  min={50}
                  max={95}
                  step={1}
                  hint="Largo al cruzar al alza; corto al cruzar a la baja su espejo"
                  onChange={(value) =>
                    update((config) => {
                      config.exit.rsiExitLevel = value;
                    })
                  }
                />
              ) : null}
              <NumberField
                id="lab-strategy-max-bars"
                label="Máximo de velas en posición"
                value={draft.exit.maxBars}
                min={0}
                max={2000}
                step={1}
                hint="0 = sin límite de tiempo"
                onChange={(value) =>
                  update((config) => {
                    config.exit.maxBars = value;
                  })
                }
              />
            </div>
          </Group>

          <Group title="Tamaño y ejecución">
            <div className="grid gap-2.5 sm:grid-cols-2">
              <SelectField<"risk" | "margin">
                id="lab-strategy-sizing-mode"
                label="Cómo calcula el tamaño"
                value={draft.sizing.mode}
                onChange={(value) =>
                  update((config) => {
                    if (value === config.sizing.mode) return;
                    if (value === "margin") {
                      config.sizing = { mode: "margin", capitalPct: 5, leverage: 10 };
                      if (config.exit.targetMode === "margin") config.exit.targetEnabled = true;
                    } else {
                      const prevLeverage =
                        config.sizing.mode === "margin" &&
                        Number.isFinite(config.sizing.leverage) &&
                        config.sizing.leverage > 0
                          ? config.sizing.leverage
                          : 1;
                      if (
                        config.exit.targetMode === "margin" &&
                        Number.isFinite(config.exit.targetValue)
                      ) {
                        config.exit.targetValue = roundClean(
                          config.exit.targetValue / prevLeverage,
                        );
                      }
                      config.sizing = { mode: "risk", riskPct: 1 };
                      config.exit.targetMode = "price";
                    }
                  })
                }
                options={[
                  { value: "risk", label: "Riesgo por operación (%)" },
                  { value: "margin", label: "Margen % del capital × apalancamiento" },
                ]}
              />
              {isMarginSizing ? (
                <div className="grid grid-cols-2 gap-2.5">
                  <NumberField
                    id="lab-strategy-margin-pct"
                    label="Margen (% del capital)"
                    value={draft.sizing.mode === "margin" ? draft.sizing.capitalPct : 0}
                    min={1}
                    max={100}
                    step={1}
                    onChange={(value) =>
                      update((config) => {
                        if (config.sizing.mode === "margin") config.sizing.capitalPct = value;
                      })
                    }
                  />
                  <NumberField
                    id="lab-strategy-leverage"
                    label="Apalancamiento (×)"
                    value={draft.sizing.mode === "margin" ? draft.sizing.leverage : 1}
                    min={1}
                    max={100}
                    step={1}
                    hint="10 = 10x"
                    onChange={(value) =>
                      update((config) => {
                        if (config.sizing.mode === "margin") config.sizing.leverage = value;
                      })
                    }
                  />
                </div>
              ) : (
                <NumberField
                  id="lab-strategy-risk-pct"
                  label="Riesgo por operación (%)"
                  value={draft.sizing.mode === "risk" ? draft.sizing.riskPct : 0}
                  min={0.1}
                  max={2}
                  step={0.1}
                  hint="Máximo 2 % (el stop define las unidades)"
                  onChange={(value) =>
                    update((config) => {
                      if (config.sizing.mode === "risk") config.sizing.riskPct = value;
                    })
                  }
                />
              )}
            </div>
            <div className="grid gap-2.5 sm:grid-cols-3">
              <NumberField
                id="lab-strategy-capital"
                label="Capital inicial (USD)"
                value={draft.execution.initialCapital}
                min={10}
                max={1_000_000}
                step={10}
                onChange={(value) =>
                  update((config) => {
                    config.execution.initialCapital = value;
                  })
                }
              />
              <NumberField
                id="lab-strategy-maxdd"
                label="Caída máxima (%)"
                value={draft.execution.maxDrawdownPercent}
                min={1}
                max={100}
                step={1}
                hint="Detiene la simulación"
                onChange={(value) =>
                  update((config) => {
                    config.execution.maxDrawdownPercent = value;
                  })
                }
              />
              <NumberField
                id="lab-strategy-commission"
                label="Comisión (bps)"
                value={draft.execution.commissionBps}
                min={0}
                step={0.5}
                onChange={(value) =>
                  update((config) => {
                    config.execution.commissionBps = value;
                  })
                }
              />
              <NumberField
                id="lab-strategy-halfspread"
                label="Medio spread (bps)"
                value={draft.execution.halfSpreadBps}
                min={0}
                step={0.5}
                onChange={(value) =>
                  update((config) => {
                    config.execution.halfSpreadBps = value;
                  })
                }
              />
              <NumberField
                id="lab-strategy-slippage"
                label="Deslizamiento (bps)"
                value={draft.execution.slippageBps}
                min={0}
                step={0.5}
                onChange={(value) =>
                  update((config) => {
                    config.execution.slippageBps = value;
                  })
                }
              />
            </div>
          </Group>

          <section className="rounded-[10px] border border-line-strong bg-panel-2 p-3">
            <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-muted">
              Resumen en vivo
            </h3>
            <dl className="space-y-1 text-[11.5px]">
              <div className="flex items-start justify-between gap-3">
                <dt className="text-dim">Entrada</dt>
                <dd className="max-w-[440px] text-right text-fg/90">{rules.entry}</dd>
              </div>
              <div className="flex items-start justify-between gap-3">
                <dt className="text-dim">Salida</dt>
                <dd className="max-w-[440px] text-right text-fg/90">{rules.exit}</dd>
              </div>
              <div className="flex items-start justify-between gap-3">
                <dt className="text-dim">Stop</dt>
                <dd className="text-right text-fg/90">{rules.stop}</dd>
              </div>
              <div className="flex items-start justify-between gap-3 border-t border-line/70 pt-1.5">
                <dt className="text-dim">Tamaño</dt>
                <dd className="num text-right text-fg/90">{formatLocalSizing(safeDraft)}</dd>
              </div>
              {isMarginSizing ? (
                <div className="flex items-start justify-between gap-3">
                  <dt className="text-dim">Importes al inicio</dt>
                  <dd className="num text-right text-fg/90">
                    garantía {formatLabMoney(money.margin ?? 0)} · posición{" "}
                    {formatLabMoney(money.notional ?? 0)}
                  </dd>
                </div>
              ) : null}
              <div className="flex items-start justify-between gap-3">
                <dt className="text-dim">Riesgo al stop</dt>
                <dd className="num text-right text-fg/90">
                  {formatLabMoney(money.riskAmount)} ({formatLabCompact(money.riskPct)} % del capital)
                </dd>
              </div>
              {money.targetAmount !== null ? (
                <div className="flex items-start justify-between gap-3">
                  <dt className="text-dim">Objetivo</dt>
                  <dd className="num text-right text-fg/90">
                    +{formatLabMoney(money.targetAmount)}
                    {money.targetPricePct !== null
                      ? ` (${formatLabCompact(money.targetPricePct)} % de precio`
                      : " ("}
                    {money.targetMarginPct !== null
                      ? ` · ${formatLabCompact(money.targetMarginPct)} % del margen`
                      : ""}
                    {")"}
                    {money.rewardRisk !== null
                      ? ` · R:R ${formatLabCompact(money.rewardRisk)}`
                      : ""}
                  </dd>
                </div>
              ) : null}
              <div className="flex items-start justify-between gap-3">
                <dt className="text-dim">Costes</dt>
                <dd className="num text-right text-fg/90">
                  {formatLabCompact(safeDraft.execution.commissionBps)} / {formatLabCompact(safeDraft.execution.halfSpreadBps)} / {formatLabCompact(safeDraft.execution.slippageBps)} bps
                </dd>
              </div>
            </dl>
          </section>
        </div>

        <div className="shrink-0 border-t border-line/70 bg-panel">
          {errors.length > 0 || saveError ? (
            <div className="flex max-h-24 flex-col gap-1.5 overflow-y-auto px-5 pt-3">
              {errors.length > 0 ? (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-[9px] border border-down/30 bg-down/10 px-3 py-2 text-[11px] leading-snug text-down"
                >
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <ul className="list-inside list-disc space-y-0.5">
                    {errors.map((error) => (
                      <li key={error}>{error}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {saveError ? (
                <p role="alert" className="text-[11px] leading-snug text-down">
                  {saveError}
                </p>
              ) : null}
            </div>
          ) : null}

          <DialogFooter className="pt-3">
            <Button type="button" variant="ghost" size="sm" onClick={onClose}>
              Cancelar
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={errors.length > 0}
              onClick={() => save(false)}
            >
              <Save className="h-3.5 w-3.5" />
              Guardar
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              disabled={errors.length > 0}
              onClick={() => save(true)}
            >
              <Save className="h-3.5 w-3.5" />
              Guardar y seleccionar
            </Button>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  );
}
