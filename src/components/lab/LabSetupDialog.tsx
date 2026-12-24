/**
 * Pantalla de configuración del Laboratorio («Antes de empezar»):
 * plantilla, dataset (historial local o demostración), parámetros y resumen
 * de riesgo. Al iniciar entrega la configuración a `LabView`.
 */
import * as React from "react";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Database,
  FlaskConical,
  Info,
  Loader2,
  RefreshCw,
  ShieldAlert,
} from "lucide-react";
import {
  isLabHistoryAvailable,
  labHistoryList,
  labHistorySync,
  type LabDatasetMeta,
  type LabExchange,
} from "@/lib/lab/history";
import { LAB_TEMPLATES, type LabTemplate } from "@/lib/lab/templates";
import { LAB_LIMITS } from "@/lib/lab/engine";
import { DEMO_DATASET_ID, DEMO_DATASET_LABEL, makeDemoBars } from "@/lib/lab/demoBars";
import {
  datasetValidationError,
  formatLabCompact,
  formatLabInteger,
  formatLabTime,
  labSplit,
} from "@/lib/lab/replay";
import { buildSweepPlan, defaultSweepValuesText } from "@/lib/lab/sweep";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";

export interface LabSetupPayload {
  template: LabTemplate;
  params: Record<string, number>;
  meta: LabDatasetMeta;
  /** Si existe, ejecuta un barrido con estos valores por parámetro. */
  sweepAxes?: Record<string, string>;
}

export interface LabSetupDialogProps {
  onStart: (payload: LabSetupPayload) => void;
  startError: string | null;
  /** Aviso heredado (p. ej. el OOS ya se reveló en el experimento anterior). */
  notice: string | null;
}

const FAMILY_LABEL: Record<LabTemplate["family"], string> = {
  "cruce-emas": "Tendencia",
  reversion: "Reversión",
  ruptura: "Ruptura",
};

const INTERVALS = ["15m", "1h", "4h", "1d"] as const;
type LabInterval = (typeof INTERVALS)[number];

const RANGES = ["6mo", "1y", "2y"] as const;
type LabRange = (typeof RANGES)[number];

const RANGE_LABEL: Record<LabRange, string> = {
  "6mo": "6 meses",
  "1y": "1 año",
  "2y": "2 años",
};

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function stopSummary(template: LabTemplate | null): string {
  if (!template) return "Elige una plantilla para ver su stop de seguridad.";
  const { mode, value } = template.safetyStop;
  const amount = formatLabCompact(value);
  if (mode === "atr") return `${amount} × ATR(14) anclado a la entrada`;
  return `${amount} % desde la entrada`;
}

function SectionCard({
  step,
  title,
  description,
  children,
}: {
  step: string;
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-[12px] border border-line bg-panel p-3.5">
      <header className="mb-2.5 flex items-start gap-2">
        <span className="num mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-line-strong bg-white/[0.04] text-[10px] font-semibold text-muted">
          {step}
        </span>
        <div className="min-w-0">
          <h2 className="text-[12.5px] font-semibold text-fg">{title}</h2>
          {description ? (
            <p className="mt-0.5 text-[11px] leading-snug text-muted">{description}</p>
          ) : null}
        </div>
      </header>
      {children}
    </section>
  );
}

export function LabSetupDialog({ onStart, startError, notice }: LabSetupDialogProps) {
  const [historyAvailable, setHistoryAvailable] = React.useState<boolean | null>(null);

  const [templateId, setTemplateId] = React.useState<string | null>(null);
  const [paramsText, setParamsText] = React.useState<Record<string, string>>({});
  const [sweepAxesText, setSweepAxesText] = React.useState<Record<string, string>>({});

  const [datasets, setDatasets] = React.useState<LabDatasetMeta[]>([]);
  const [datasetsLoading, setDatasetsLoading] = React.useState(true);
  const [datasetsError, setDatasetsError] = React.useState<string | null>(null);
  const [selectedId, setSelectedId] = React.useState<string | null>(null);

  // El puente IPC puede pertenecer al host de una vista previa: se sondea el backend real.
  React.useEffect(() => {
    let cancelled = false;
    void isLabHistoryAvailable()
      .then((available) => {
        if (cancelled) return;
        setHistoryAvailable(available);
        if (!available) {
          setDatasets([makeDemoBars().meta]);
          setSelectedId(DEMO_DATASET_ID);
          setDatasetsLoading(false);
        }
      })
      .catch(() => {
        if (cancelled) return;
        setHistoryAvailable(false);
        setDatasets([makeDemoBars().meta]);
        setSelectedId(DEMO_DATASET_ID);
        setDatasetsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const [exchange, setExchange] = React.useState<LabExchange>("binance");
  const [symbol, setSymbol] = React.useState("BTCUSDT");
  const [interval, setInterval] = React.useState<LabInterval>("1h");
  const [range, setRange] = React.useState<LabRange>("1y");
  const [syncLoading, setSyncLoading] = React.useState(false);
  const [syncMessage, setSyncMessage] = React.useState<{
    tone: "ok" | "error";
    text: string;
  } | null>(null);

  const mountedRef = React.useRef(true);
  React.useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // En escritorio se lee el registro local al montar; en navegador ya está el demo.
  React.useEffect(() => {
    if (historyAvailable !== true) return;
    let cancelled = false;
    void (async () => {
      try {
        const list = await labHistoryList();
        if (cancelled) return;
        setDatasets(list);
        setSelectedId((prev) =>
          prev && list.some((item) => item.id === prev) ? prev : list[0]?.id ?? null,
        );
      } catch (error) {
        if (!cancelled) {
          setDatasetsError(`No se pudo leer el historial local: ${messageOf(error)}`);
        }
      } finally {
        if (!cancelled) setDatasetsLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [historyAvailable]);

  const reloadDatasets = React.useCallback(() => {
    setDatasetsLoading(true);
    setDatasetsError(null);
    void (async () => {
      try {
        const list = await labHistoryList();
        if (!mountedRef.current) return;
        setDatasets(list);
        setSelectedId((prev) =>
          prev && list.some((item) => item.id === prev) ? prev : list[0]?.id ?? null,
        );
      } catch (error) {
        if (mountedRef.current) {
          setDatasetsError(`No se pudo leer el historial local: ${messageOf(error)}`);
        }
      } finally {
        if (mountedRef.current) setDatasetsLoading(false);
      }
    })();
  }, []);

  const template = React.useMemo(
    () => (templateId ? LAB_TEMPLATES.find((item) => item.id === templateId) ?? null : null),
    [templateId],
  );
  const selectedDataset = React.useMemo(
    () => datasets.find((item) => item.id === selectedId) ?? null,
    [datasets, selectedId],
  );

  const paramState = React.useMemo(() => {
    const values: Record<string, number> = {};
    const errors: Record<string, string> = {};
    if (!template) return { values, errors };
    for (const param of template.params) {
      const raw = (paramsText[param.name] ?? "").trim().replace(",", ".");
      const steps = param.step === undefined ? "any" : formatLabCompact(param.step);
      if (raw === "") {
        errors[param.name] = "Introduce un número válido.";
        continue;
      }
      const numeric = Number(raw);
      if (!Number.isFinite(numeric)) {
        errors[param.name] = "Introduce un número válido.";
        continue;
      }
      if (numeric < param.min || numeric > param.max) {
        errors[param.name] =
          `Debe estar entre ${formatLabCompact(param.min)} y ${formatLabCompact(param.max)}.`;
        continue;
      }
      if (param.step === 1 && !Number.isInteger(numeric)) {
        errors[param.name] = `Debe ser un número entero (paso ${steps}).`;
        continue;
      }
      if (param.step !== undefined && param.step !== 1) {
        const ratio = numeric / param.step;
        if (Math.abs(ratio - Math.round(ratio)) > 1e-6) {
          errors[param.name] = `Debe ir en pasos de ${steps}.`;
          continue;
        }
      }
      values[param.name] = numeric;
    }
    return { values, errors };
  }, [template, paramsText]);

  const paramErrorCount = Object.keys(paramState.errors).length;
  const datasetError = selectedDataset
    ? datasetValidationError(selectedDataset.bars)
    : null;
  const splitInfo = selectedDataset ? labSplit(selectedDataset.bars) : null;

  const sweepEnabled = Object.keys(sweepAxesText).length > 0;
  const sweepPlan = React.useMemo(() => {
    if (!template || !sweepEnabled || paramErrorCount > 0) return null;
    return buildSweepPlan(template, paramState.values, sweepAxesText);
  }, [template, sweepEnabled, paramErrorCount, paramState.values, sweepAxesText]);
  const sweepErrors = sweepPlan?.errors ?? {};
  const sweepErrorCount = Object.keys(sweepErrors).length;
  const sweepCombinations = sweepPlan?.combinations ?? [];
  const sweepReady = !sweepEnabled || (sweepErrorCount === 0 && sweepCombinations.length > 0);

  const canStart = Boolean(
    template &&
      selectedDataset &&
      !datasetError &&
      paramErrorCount === 0 &&
      sweepReady,
  );
  const startHint = !template
    ? "Elige una plantilla para continuar."
    : !selectedDataset
      ? "Elige un dataset para continuar."
      : datasetError
        ? datasetError
        : paramErrorCount > 0
          ? "Corrige los parámetros marcados antes de iniciar."
          : sweepErrorCount > 0
            ? "Revisa los valores del barrido antes de iniciar."
            : !sweepReady
              ? "Marca al menos un parámetro con valores válidos para el barrido."
              : null;

  function selectTemplate(next: LabTemplate) {
    setTemplateId(next.id);
    setParamsText(
      Object.fromEntries(next.params.map((param) => [param.name, String(param.value)])),
    );
    setSweepAxesText({});
  }

  function toggleSweepAxis(param: LabTemplate["params"][number]) {
    setSweepAxesText((prev) => {
      if (Object.prototype.hasOwnProperty.call(prev, param.name)) {
        const next = { ...prev };
        delete next[param.name];
        return next;
      }
      return { ...prev, [param.name]: defaultSweepValuesText(param) };
    });
  }

  async function handleSync(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (historyAvailable !== true || syncLoading) return;
    const cleanSymbol = symbol.trim().toUpperCase();
    if (!/^[A-Z0-9][A-Z0-9._-]{1,23}$/.test(cleanSymbol)) {
      setSyncMessage({
        tone: "error",
        text: "Introduce un símbolo válido, por ejemplo BTCUSDT.",
      });
      return;
    }
    setSyncLoading(true);
    setSyncMessage(null);
    try {
      const created = await labHistorySync({
        exchange,
        symbol: cleanSymbol,
        interval,
        range,
      });
      let list: LabDatasetMeta[] = [];
      try {
        list = await labHistoryList();
      } catch {
        list = [created];
      }
      if (list.length === 0) list = [created];
      const found = list.find((item) => item.id === created.id);
      if (!found) list = [created, ...list];
      if (!mountedRef.current) return;
      setDatasets(list);
      setSelectedId(created.id);
      setDatasetsError(null);
      setSyncMessage({
        tone: "ok",
        text: `Historial sincronizado: ${created.symbol} · ${created.interval} · ${formatLabInteger(created.bars)} velas.`,
      });
    } catch (error) {
      if (!mountedRef.current) return;
      setSyncMessage({
        tone: "error",
        text: `No se pudo sincronizar el historial: ${messageOf(error)}`,
      });
    } finally {
      if (mountedRef.current) setSyncLoading(false);
    }
  }

  function handleStart() {
    if (!template || !selectedDataset || !canStart) return;
    onStart({
      template,
      params: { ...paramState.values },
      meta: selectedDataset,
      sweepAxes: sweepEnabled ? { ...sweepAxesText } : undefined,
    });
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-3 px-4 py-4">
        {notice ? (
          <div className="flex items-start gap-2 rounded-[10px] border border-[#F59E0B]/30 bg-[#F59E0B]/10 px-3 py-2 text-[11.5px] leading-snug text-[#FBBF24]">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{notice}</span>
          </div>
        ) : null}
        {startError ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-[10px] border border-down/30 bg-down/10 px-3 py-2 text-[11.5px] leading-snug text-down"
          >
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>No se pudo iniciar la simulación: {startError}</span>
          </div>
        ) : null}

        <SectionCard
          step="1"
          title="Elige una plantilla"
          description="Tres estrategias didácticas, solo largo, con stop de seguridad obligatorio y costes incluidos."
        >
          <div className="grid gap-2.5 md:grid-cols-3">
            {LAB_TEMPLATES.map((item) => {
              const selected = item.id === templateId;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => selectTemplate(item)}
                  className={cn(
                    "flex h-full flex-col rounded-[11px] border p-3 text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20",
                    selected
                      ? "border-[#22C55E]/60 bg-[#22C55E]/[0.07] ring-1 ring-[#22C55E]/25"
                      : "border-line bg-white/[0.02] hover:border-line-strong hover:bg-white/[0.045]",
                  )}
                >
                  <div className="mb-2 flex items-start justify-between gap-2">
                    <span
                      className={cn(
                        "inline-flex h-7 w-7 items-center justify-center rounded-[8px] border",
                        selected
                          ? "border-[#22C55E]/35 bg-[#22C55E]/15 text-up"
                          : "border-line bg-white/[0.04] text-muted",
                      )}
                    >
                      <FlaskConical className="h-3.5 w-3.5" />
                    </span>
                    <div className="flex flex-wrap items-center justify-end gap-1">
                      <Badge variant={selected ? "up" : "neutral"}>
                        {FAMILY_LABEL[item.family]}
                      </Badge>
                      <Badge variant="neutral">{item.hypothesisId}</Badge>
                      {selected ? (
                        <CheckCircle2 className="h-4 w-4 text-up" aria-label="Seleccionada" />
                      ) : null}
                    </div>
                  </div>
                  <h3 className="text-[13px] font-semibold text-fg">{item.name}</h3>
                  <p className="mt-1 flex-1 text-[11px] leading-snug text-muted">
                    {item.description}
                  </p>
                  <dl className="mt-2.5 space-y-1 border-t border-line/70 pt-2 text-[10.5px]">
                    <div className="flex items-start justify-between gap-2">
                      <dt className="text-dim">Hipótesis</dt>
                      <dd className="num text-right text-fg/85">{item.hypothesisId}</dd>
                    </div>
                    <div className="flex items-start justify-between gap-2">
                      <dt className="text-dim">Stop de seguridad</dt>
                      <dd className="text-right text-fg/85">{stopSummary(item)}</dd>
                    </div>
                    <div className="flex items-start justify-between gap-2">
                      <dt className="text-dim">Familia</dt>
                      <dd className="text-right text-fg/85">{FAMILY_LABEL[item.family]}</dd>
                    </div>
                  </dl>
                </button>
              );
            })}
          </div>
        </SectionCard>

        <div className="grid gap-3 min-[1100px]:grid-cols-[minmax(0,1fr)_360px]">
          <div className="flex min-w-0 flex-col gap-3">
            <SectionCard
              step="2"
              title="Parámetros de la plantilla"
              description={
                template
                  ? `Ajusta los parámetros de «${template.name}» dentro de sus rangos permitidos.`
                  : "Elige una plantilla arriba para configurar sus parámetros."
              }
            >
              {template ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  {template.params.map((param) => {
                    const error = paramState.errors[param.name];
                    const value = paramsText[param.name] ?? String(param.value);
                    const inputId = `lab-param-${template.id}-${param.name}`;
                    return (
                      <div key={param.name} className="flex min-w-0 flex-col gap-1">
                        <label
                          htmlFor={inputId}
                          className="flex items-baseline justify-between gap-2 text-[11px]"
                        >
                          <span className="font-medium text-fg/90">{param.label}</span>
                          <span className="num shrink-0 text-[10px] text-dim">
                            {formatLabCompact(param.min)} – {formatLabCompact(param.max)}
                          </span>
                        </label>
                        <Input
                          id={inputId}
                          type="number"
                          inputMode="decimal"
                          value={value}
                          min={param.min}
                          max={param.max}
                          step={param.step ?? "any"}
                          aria-invalid={Boolean(error)}
                          onChange={(event) =>
                            setParamsText((prev) => ({
                              ...prev,
                              [param.name]: event.target.value,
                            }))
                          }
                          className={cn(
                            "num h-8 text-right text-[12px]",
                            error && "border-down/60 focus-visible:border-down/70",
                          )}
                        />
                        {error ? (
                          <span className="text-[10.5px] leading-snug text-down">{error}</span>
                        ) : (
                          <span className="text-[10px] text-dim">
                            Por defecto {formatLabCompact(param.value)} · nombre «{param.name}»
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="rounded-[9px] border border-dashed border-line px-3 py-4 text-center text-[11.5px] text-muted">
                  Sin plantilla seleccionada.
                </p>
              )}
            </SectionCard>

            <SectionCard
              step="3"
              title="Barrido de parámetros (opcional)"
              description="Marca uno o varios parámetros y escribe sus valores separados por comas. Cada combinación se ejecuta y se guarda como experimento; máximo 25 variantes."
            >
              {template ? (
                <div className="flex flex-col gap-2">
                  <div className="grid gap-2 sm:grid-cols-2">
                    {template.params.map((param) => {
                      const enabled = Object.prototype.hasOwnProperty.call(
                        sweepAxesText,
                        param.name,
                      );
                      const error = sweepErrors[param.name];
                      const inputId = `lab-sweep-${template.id}-${param.name}`;
                      return (
                        <div
                          key={param.name}
                          className={cn(
                            "rounded-[10px] border p-2.5 transition-colors duration-150",
                            enabled
                              ? "border-[#22D3EE]/40 bg-[#22D3EE]/[0.04]"
                              : "border-line bg-white/[0.02]",
                          )}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <button
                              type="button"
                              role="checkbox"
                              aria-checked={enabled}
                              onClick={() => toggleSweepAxis(param)}
                              className="flex min-w-0 items-center gap-2 rounded-[6px] text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20"
                            >
                              <span
                                className={cn(
                                  "inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border",
                                  enabled
                                    ? "border-[#22D3EE]/60 bg-[#22D3EE]/20 text-[#8BE9FD]"
                                    : "border-line-strong bg-white/[0.03] text-transparent",
                                )}
                              >
                                <Check className="h-3 w-3" />
                              </span>
                              <span className="truncate text-[11.5px] font-medium text-fg/90">
                                {param.label}
                              </span>
                            </button>
                            <span className="num shrink-0 text-[10px] text-dim">
                              {formatLabCompact(param.min)} – {formatLabCompact(param.max)}
                            </span>
                          </div>
                          {enabled ? (
                            <div className="mt-2 flex flex-col gap-1">
                              <label
                                htmlFor={inputId}
                                className="text-[10px] uppercase tracking-[0.08em] text-dim"
                              >
                                Valores
                              </label>
                              <Input
                                id={inputId}
                                type="text"
                                value={sweepAxesText[param.name] ?? ""}
                                placeholder="20, 30, 40"
                                aria-invalid={Boolean(error)}
                                onChange={(event) =>
                                  setSweepAxesText((prev) => ({
                                    ...prev,
                                    [param.name]: event.target.value,
                                  }))
                                }
                                className={cn(
                                  "num h-8 text-[12px]",
                                  error && "border-down/60 focus-visible:border-down/70",
                                )}
                              />
                              {error ? (
                                <span className="text-[10.5px] leading-snug text-down">
                                  {error}
                                </span>
                              ) : (
                                <span className="text-[10px] text-dim">
                                  Separados por comas o espacios · paso{" "}
                                  {formatLabCompact(param.step ?? 1)}
                                </span>
                              )}
                            </div>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                  {sweepErrors._general ? (
                    <p
                      role="alert"
                      className="flex items-start gap-1.5 rounded-[8px] border border-down/25 bg-down/10 px-2 py-1.5 text-[11px] leading-snug text-down"
                    >
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      {sweepErrors._general}
                    </p>
                  ) : null}
                  {!sweepEnabled ? (
                    <p className="text-[10.5px] leading-snug text-muted">
                      Sin barrido: se ejecuta solo la combinación de parámetros de arriba.
                    </p>
                  ) : sweepErrorCount === 0 && sweepCombinations.length > 0 ? (
                    <div className="flex flex-wrap items-center gap-1.5 rounded-[8px] border border-[#22D3EE]/25 bg-[#22D3EE]/[0.05] px-2 py-1.5 text-[10.5px] text-fg/85">
                      <span className="font-medium text-[#8BE9FD]">
                        {formatLabInteger(sweepCombinations.length)}{" "}
                        {sweepCombinations.length === 1 ? "variante" : "variantes"}
                      </span>
                      <span className="text-muted">
                        {sweepCombinations.slice(0, 4).map((combo) => combo.label).join(" · ")}
                        {sweepCombinations.length > 4 ? " · …" : ""}
                      </span>
                    </div>
                  ) : null}
                </div>
              ) : (
                <p className="rounded-[9px] border border-dashed border-line px-3 py-4 text-center text-[11.5px] text-muted">
                  Elige una plantilla para configurar un barrido.
                </p>
              )}
            </SectionCard>

            <SectionCard
              step="4"
              title="Dataset"
              description="Velas cerradas en UTC. El reparto es cronológico 70 % en muestra (IS) y 30 % fuera de muestra (OOS)."
            >
              {historyAvailable === false ? (
                <div className="mb-2.5 flex items-start gap-2 rounded-[9px] border border-[#F59E0B]/25 bg-[#F59E0B]/10 px-2.5 py-2 text-[11px] leading-snug text-[#FBBF24]">
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>
                    Datos de demostración (navegador). El historial real de Binance y
                    Bybit requiere la app de escritorio.
                  </span>
                </div>
              ) : null}

              {datasetsLoading ? (
                <div className="flex items-center gap-2 rounded-[9px] border border-line bg-white/[0.02] px-3 py-3 text-[11.5px] text-muted">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Leyendo historial local…
                </div>
              ) : datasetsError ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-[9px] border border-down/25 bg-down/10 px-2.5 py-2 text-[11px] text-down">
                  <span className="flex items-start gap-1.5">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    {datasetsError}
                  </span>
                  <Button
                    type="button"
                    variant="default"
                    size="sm"
                    onClick={reloadDatasets}
                  >
                    <RefreshCw className="h-3 w-3" />
                    Reintentar
                  </Button>
                </div>
              ) : datasets.length === 0 ? (
                <p className="rounded-[9px] border border-dashed border-line px-3 py-4 text-center text-[11.5px] text-muted">
                  No hay datasets locales. Sincroniza historial con el formulario.
                </p>
              ) : (
                <div className="flex flex-col gap-1.5" role="radiogroup" aria-label="Datasets disponibles">
                  {datasets.map((item) => {
                    const selected = item.id === selectedId;
                    const isDemo = item.id === DEMO_DATASET_ID || item.exchange === "demo";
                    const itemError = datasetValidationError(item.bars);
                    return (
                      <button
                        key={item.id}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        onClick={() => setSelectedId(item.id)}
                        className={cn(
                          "flex w-full items-center justify-between gap-3 rounded-[10px] border px-2.5 py-2 text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20",
                          selected
                            ? "border-[#22C55E]/55 bg-[#22C55E]/[0.06]"
                            : "border-line bg-white/[0.02] hover:border-line-strong hover:bg-white/[0.04]",
                        )}
                      >
                        <span className="min-w-0">
                          <span className="flex flex-wrap items-center gap-1.5">
                            <span className="num text-[12px] font-semibold text-fg">
                              {item.symbol}
                            </span>
                            <Badge variant="neutral">{item.exchange}</Badge>
                            <Badge variant="neutral">{item.interval}</Badge>
                            {isDemo ? (
                              <Badge
                                variant="warn"
                                className="border-[#F59E0B]/30 bg-[#F59E0B]/10 text-[#FBBF24]"
                              >
                                {DEMO_DATASET_LABEL}
                              </Badge>
                            ) : null}
                          </span>
                          <span className="mt-0.5 block text-[10.5px] text-muted">
                            <span className="num">{formatLabInteger(item.bars)}</span> velas ·{" "}
                            {formatLabTime(item.first)} → {formatLabTime(item.last)}
                          </span>
                          <span className="block truncate text-[10px] text-dim">{item.id}</span>
                        </span>
                        <span className="flex shrink-0 flex-col items-end gap-1">
                          {selected ? (
                            <CheckCircle2 className="h-4 w-4 text-up" aria-hidden="true" />
                          ) : (
                            <span className="h-4 w-4 rounded-full border border-line-strong" aria-hidden="true" />
                          )}
                          {itemError ? (
                            <Badge variant="down">No válido</Badge>
                          ) : null}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              {selectedDataset && splitInfo ? (
                <div className="mt-2 flex flex-col gap-1">
                  <p className="text-[10.5px] text-muted">
                    Reparto 70/30:{" "}
                    <span className="num text-fg/85">{formatLabInteger(splitInfo.isBars)}</span>{" "}
                    velas en muestra (IS) ·{" "}
                    <span className="num text-fg/85">{formatLabInteger(splitInfo.oosBars)}</span>{" "}
                    velas fuera de muestra (OOS).
                  </p>
                  {datasetError ? (
                    <p
                      role="alert"
                      className="flex items-start gap-1.5 rounded-[8px] border border-down/25 bg-down/10 px-2 py-1.5 text-[11px] leading-snug text-down"
                    >
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      {datasetError}
                    </p>
                  ) : null}
                </div>
              ) : null}

              {historyAvailable === true ? (
                <form
                  onSubmit={(event) => void handleSync(event)}
                  className="mt-3 rounded-[10px] border border-line bg-white/[0.02] p-2.5"
                >
                  <div className="mb-2 flex items-center gap-2">
                    <Database className="h-3.5 w-3.5 text-muted" />
                    <h3 className="text-[11.5px] font-semibold text-fg">
                      Sincronizar historial
                    </h3>
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                    <label className="flex flex-col gap-1">
                      <span className="text-[10px] uppercase tracking-[0.1em] text-dim">
                        Exchange
                      </span>
                      <Select
                        value={exchange}
                        onValueChange={(value) =>
                          setExchange(value === "bybit" ? "bybit" : "binance")
                        }
                      >
                        <SelectTrigger className="h-8 w-full" aria-label="Exchange">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="binance">Binance</SelectItem>
                          <SelectItem value="bybit">Bybit</SelectItem>
                        </SelectContent>
                      </Select>
                    </label>
                    <label className="flex flex-col gap-1">
                      <span className="text-[10px] uppercase tracking-[0.1em] text-dim">
                        Símbolo
                      </span>
                      <Input
                        value={symbol}
                        onChange={(event) => setSymbol(event.target.value)}
                        placeholder="BTCUSDT"
                        aria-label="Símbolo"
                        className="num h-8 text-[12px] uppercase"
                      />
                    </label>
                    <label className="flex flex-col gap-1">
                      <span className="text-[10px] uppercase tracking-[0.1em] text-dim">
                        Intervalo
                      </span>
                      <Select
                        value={interval}
                        onValueChange={(value) => {
                          const found = INTERVALS.find((item) => item === value);
                          if (found) setInterval(found);
                        }}
                      >
                        <SelectTrigger className="h-8 w-full" aria-label="Intervalo">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {INTERVALS.map((item) => (
                            <SelectItem key={item} value={item}>
                              {item}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </label>
                    <label className="flex flex-col gap-1">
                      <span className="text-[10px] uppercase tracking-[0.1em] text-dim">
                        Rango
                      </span>
                      <Select
                        value={range}
                        onValueChange={(value) => {
                          const found = RANGES.find((item) => item === value);
                          if (found) setRange(found);
                        }}
                      >
                        <SelectTrigger className="h-8 w-full" aria-label="Rango">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {RANGES.map((item) => (
                            <SelectItem key={item} value={item}>
                              {RANGE_LABEL[item]} ({item})
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </label>
                  </div>
                  <div className="mt-2.5 flex flex-wrap items-center gap-2">
                    <Button type="submit" variant="default" size="sm" disabled={syncLoading}>
                      {syncLoading ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <RefreshCw className="h-3.5 w-3.5" />
                      )}
                      {syncLoading ? "Sincronizando historial…" : "Sincronizar historial"}
                    </Button>
                    <span className="text-[10px] text-dim">
                      Descarga velas cerradas y las guarda en el almacén local del Laboratorio.
                    </span>
                  </div>
                  {syncMessage ? (
                    <p
                      role={syncMessage.tone === "error" ? "alert" : "status"}
                      className={cn(
                        "mt-2 flex items-start gap-1.5 rounded-[8px] border px-2 py-1.5 text-[11px] leading-snug",
                        syncMessage.tone === "ok"
                          ? "border-up/25 bg-up/10 text-up"
                          : "border-down/25 bg-down/10 text-down",
                      )}
                    >
                      {syncMessage.tone === "ok" ? (
                        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      ) : (
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      )}
                      {syncMessage.text}
                    </p>
                  ) : null}
                </form>
              ) : null}
            </SectionCard>
          </div>

          <aside className="flex min-w-0 flex-col gap-3">
            <section className="rounded-[12px] border border-[#F59E0B]/25 bg-panel p-3.5">
              <header className="mb-2.5 flex items-start gap-2">
                <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-[#F59E0B]/35 bg-[#F59E0B]/10 text-[#FBBF24]">
                  <ShieldAlert className="h-3 w-3" />
                </span>
                <div>
                  <h2 className="text-[12.5px] font-semibold text-fg">Antes de empezar</h2>
                  <p className="mt-0.5 text-[11px] leading-snug text-muted">
                    Riesgo y límites de esta simulación.
                  </p>
                </div>
              </header>
              <dl className="space-y-1.5 text-[11.5px]">
                <div className="flex items-baseline justify-between gap-3 border-b border-line/70 pb-1.5">
                  <dt className="text-muted">Capital inicial</dt>
                  <dd className="num text-right text-fg/90">
                    {formatLabInteger(LAB_LIMITS.defaultCapital)}{" "}
                    <span className="text-[10px] text-dim">(moneda simulada)</span>
                  </dd>
                </div>
                <div className="flex items-baseline justify-between gap-3 border-b border-line/70 pb-1.5">
                  <dt className="text-muted">Riesgo por operación</dt>
                  <dd className="num text-right text-fg/90">
                    {formatLabCompact(LAB_LIMITS.defaultRiskPct)} %
                    <span className="text-[10px] text-dim">
                      {" "}
                      (fijo en UI v1, máx. {formatLabCompact(LAB_LIMITS.maxRiskPct)} %)
                    </span>
                  </dd>
                </div>
                <div className="flex items-baseline justify-between gap-3 border-b border-line/70 pb-1.5">
                  <dt className="text-muted">Stop de seguridad</dt>
                  <dd className="text-right text-fg/90">{stopSummary(template)}</dd>
                </div>
                <div className="flex items-baseline justify-between gap-3 border-b border-line/70 pb-1.5">
                  <dt className="text-muted">Caída máxima</dt>
                  <dd className="num text-right text-fg/90">
                    {formatLabCompact(template?.maxDrawdownPercent ?? LAB_LIMITS.defaultRuinPct)} %
                    <span className="text-[10px] text-dim"> (detiene la simulación)</span>
                  </dd>
                </div>
                <div className="flex items-baseline justify-between gap-3">
                  <dt className="text-muted">Mercado</dt>
                  <dd className="text-right text-fg/90">
                    Solo largo · sin apalancamiento · sin dinero real
                  </dd>
                </div>
              </dl>

              <div className="mt-3 rounded-[9px] border border-[#22C55E]/25 bg-[#22C55E]/[0.06] px-2.5 py-2 text-[11px] leading-snug text-fg/85">
                <p className="font-medium text-[#86EFAC]">
                  Simulación educativa. No ejecuta órdenes reales.
                </p>
                <p className="mt-1 text-muted">
                  Estás en un laboratorio: ninguna orden sale a un mercado real ni se usa
                  dinero real. Los resultados son «resultado neto simulado» y pueden ser
                  negativos.
                </p>
              </div>

              {startHint ? (
                <p className="mt-2.5 text-[10.5px] leading-snug text-[#FBBF24]">
                  {startHint}
                </p>
              ) : null}
              <Button
                type="button"
                variant="primary"
                size="lg"
                className="mt-2 w-full justify-center"
                disabled={!canStart}
                onClick={handleStart}
              >
                {sweepEnabled
                  ? `Iniciar barrido (${formatLabInteger(sweepCombinations.length)})`
                  : "Iniciar simulación"}
                <ArrowRight className="h-4 w-4" />
              </Button>
              <p className="mt-2 text-center text-[10px] text-dim">
                {sweepEnabled
                  ? "Cada variante ejecuta su tramo IS (70 %) en un Web Worker local y se guarda en el historial."
                  : "Se ejecuta el tramo en muestra (70 %) en un Web Worker local y se guarda en el historial."}
              </p>
            </section>
          </aside>
        </div>
      </div>
    </div>
  );
}
