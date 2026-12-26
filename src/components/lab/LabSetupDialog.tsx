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
  Copy,
  Database,
  FlaskConical,
  Info,
  Loader2,
  Pencil,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Trash2,
  Wand2,
} from "lucide-react";
import {
  isLabHistoryAvailable,
  labHistoryList,
  labHistorySync,
  type LabDatasetMeta,
  type LabExchange,
} from "@/lib/lab/history";
import { LAB_TEMPLATES, type LabTemplate } from "@/lib/lab/templates";
import { formatLocalSizing, templateFromLocalConfig } from "@/lib/lab/builder";
import {
  deleteLocalStrategy,
  duplicateLocalStrategy,
  listLocalStrategies,
  type LocalStrategyRecord,
} from "@/lib/lab/localStrategies";
import { LabStrategyBuilder } from "./LabStrategyBuilder";
import { LAB_LIMITS, type LabAllowedSide, type LabExecution } from "@/lib/lab/engine";
import { DEMO_DATASET_ID, DEMO_DATASET_LABEL, makeDemoBars } from "@/lib/lab/demoBars";
import {
  makeExecution,
  resolveExecutionOverrides,
  templateDatasetError,
  type LabExecutionOverrides,
} from "@/lib/lab/harness";
import {
  datasetValidationError,
  formatAccountSummary,
  formatCostsSummary,
  formatLabCompact,
  formatLabInteger,
  formatLabMoney,
  formatLabTime,
  formatLeverage,
  formatSideRule,
  formatStopRule,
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
  /** Ajustes de ejecución sobre el perfil de la plantilla. */
  execution?: LabExecutionOverrides;
  /** Si existe, ejecuta un barrido con estos valores por parámetro. */
  sweepAxes?: Record<string, string>;
  /** Estrategia local: ejecución completa (tamaño, stop, costes y capital ya resueltos). */
  localExecution?: LabExecution;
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
  "tokio-fix": "Fijo Tokio",
  personalizada: "Local",
};

const INTERVALS = ["15m", "1h", "4h", "1d"] as const;
type LabInterval = (typeof INTERVALS)[number] | "5m";

const RANGES = ["6mo", "1y", "2y"] as const;
type LabRange = (typeof RANGES)[number];

const RANGE_LABEL: Record<LabRange, string> = {
  "6mo": "6 meses",
  "1y": "1 año",
  "2y": "2 años",
};

const FOREX_RANGES = ["5y", "2y", "1y", "custom"] as const;
type ForexRange = (typeof FOREX_RANGES)[number];

const FOREX_RANGE_LABEL: Record<ForexRange, string> = {
  "5y": "5 años (2022-01 → 2026-11)",
  "2y": "2 años (2024-11 → 2026-11)",
  "1y": "1 año (2025-11 → 2026-11)",
  custom: "Fechas manuales",
};

const FOREX_START_DEFAULT = "2022-01-01";
const FOREX_END_DEFAULT = "2026-11-12";

function forexPresetDates(range: "5y" | "2y" | "1y"): { from: string; to: string } {
  if (range === "5y") return { from: FOREX_START_DEFAULT, to: FOREX_END_DEFAULT };
  if (range === "2y") return { from: "2024-11-12", to: FOREX_END_DEFAULT };
  return { from: "2025-11-12", to: FOREX_END_DEFAULT };
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

interface ExecutionFields {
  initialCapital: string;
  leverage: string;
  riskPct: string;
  stop: string;
  allowedSide: LabAllowedSide;
  commissionBps: string;
  halfSpreadBps: string;
  slippageBps: string;
  halfSpreadPips: string;
  slippagePips: string;
}

function executionFieldsFor(template: LabTemplate, fallbackCapital?: number): ExecutionFields {
  const ex = template.execution;
  const savedCapital =
    (ex as { initialCapital?: number }).initialCapital ??
    fallbackCapital ??
    LAB_LIMITS.defaultCapital;
  const stopValue =
    ex.safetyStop.mode === "price" && ex.pipSize
      ? ex.safetyStop.value / ex.pipSize
      : ex.safetyStop.value;
  return {
    initialCapital: String(savedCapital),
    leverage: ex.forex ? String(ex.leverage ?? LAB_LIMITS.defaultLeverage) : "",
    riskPct: ex.marginSizing ? "" : String(ex.riskPct),
    stop: String(Number(stopValue.toFixed(6))),
    allowedSide: ex.allowedSide,
    commissionBps: String(ex.commissionBps),
    halfSpreadBps: String(ex.halfSpreadBps),
    slippageBps: String(ex.slippageBps),
    halfSpreadPips: String(ex.halfSpreadPips ?? 0),
    slippagePips: String(ex.slippagePips ?? 0),
  };
}

function stopFieldLabel(template: LabTemplate): string {
  const mode = template.execution.safetyStop.mode;
  if (mode === "atr") return "Stop (× ATR)";
  if (mode === "price") return "Stop (pips)";
  return "Stop (%)";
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

function ExecField({
  id,
  label,
  value,
  error,
  hint,
  min,
  max,
  step,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  error?: string;
  hint?: string;
  min?: number;
  max?: number;
  step?: number | "any";
  onChange: (value: string) => void;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className="text-[11px] font-medium text-fg/90">
        {label}
      </label>
      <Input
        id={id}
        type="number"
        inputMode="decimal"
        value={value}
        min={min}
        max={max}
        step={step ?? "any"}
        aria-invalid={Boolean(error)}
        onChange={(event) => onChange(event.target.value)}
        className={cn(
          "num h-8 text-right text-[12px]",
          error && "border-down/60 focus-visible:border-down/70",
        )}
      />
      {error ? (
        <span className="text-[10.5px] leading-snug text-down">{error}</span>
      ) : hint ? (
        <span className="text-[10px] leading-snug text-dim">{hint}</span>
      ) : null}
    </div>
  );
}

export function LabSetupDialog({ onStart, startError, notice }: LabSetupDialogProps) {
  const [historyAvailable, setHistoryAvailable] = React.useState<boolean | null>(null);

  const [templateId, setTemplateId] = React.useState<string | null>(null);
  const [paramsText, setParamsText] = React.useState<Record<string, string>>({});
  const [sweepAxesText, setSweepAxesText] = React.useState<Record<string, string>>({});
  const [executionText, setExecutionText] = React.useState<ExecutionFields | null>(null);
  const [localRecords, setLocalRecords] = React.useState<LocalStrategyRecord[]>(() =>
    listLocalStrategies(),
  );
  const [builderOpen, setBuilderOpen] = React.useState(false);
  const [editingRecord, setEditingRecord] = React.useState<LocalStrategyRecord | null>(null);
  const [deleteArmedId, setDeleteArmedId] = React.useState<string | null>(null);
  const [localActionError, setLocalActionError] = React.useState<string | null>(null);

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
  const [range, setRange] = React.useState<string>("1y");
  const [fromDate, setFromDate] = React.useState(FOREX_START_DEFAULT);
  const [toDate, setToDate] = React.useState(FOREX_END_DEFAULT);
  const [syncLoading, setSyncLoading] = React.useState(false);
  const [syncMessage, setSyncMessage] = React.useState<{
    tone: "ok" | "error";
    text: string;
  } | null>(null);

  const mountedRef = React.useRef(true);
  const datasetsSeqRef = React.useRef(0);
  const datasetButtonRefs = React.useRef<Array<HTMLButtonElement | null>>([]);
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
    const seq = datasetsSeqRef.current + 1;
    datasetsSeqRef.current = seq;
    void (async () => {
      try {
        const list = await labHistoryList();
        if (cancelled || datasetsSeqRef.current !== seq) return;
        setDatasets(list);
        setSelectedId((prev) =>
          prev && list.some((item) => item.id === prev) ? prev : list[0]?.id ?? null,
        );
      } catch (error) {
        if (!cancelled && datasetsSeqRef.current === seq) {
          setDatasetsError(`No se pudo leer el historial local: ${messageOf(error)}`);
        }
      } finally {
        if (!cancelled && datasetsSeqRef.current === seq) setDatasetsLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [historyAvailable]);

  const reloadDatasets = React.useCallback(() => {
    const seq = datasetsSeqRef.current + 1;
    datasetsSeqRef.current = seq;
    setDatasetsLoading(true);
    setDatasetsError(null);
    void (async () => {
      try {
        const list = await labHistoryList();
        if (!mountedRef.current || datasetsSeqRef.current !== seq) return;
        setDatasets(list);
        setSelectedId((prev) =>
          prev && list.some((item) => item.id === prev) ? prev : list[0]?.id ?? null,
        );
      } catch (error) {
        if (mountedRef.current && datasetsSeqRef.current === seq) {
          setDatasetsError(`No se pudo leer el historial local: ${messageOf(error)}`);
        }
      } finally {
        if (mountedRef.current && datasetsSeqRef.current === seq) setDatasetsLoading(false);
      }
    })();
  }, []);

  const localTemplates = React.useMemo(
    () =>
      localRecords.map((record) =>
        templateFromLocalConfig({ id: record.id, name: record.name, config: record.config }),
      ),
    [localRecords],
  );
  const allTemplates = React.useMemo(
    () => [...LAB_TEMPLATES, ...localTemplates],
    [localTemplates],
  );
  const template = React.useMemo(
    () => (templateId ? allTemplates.find((item) => item.id === templateId) ?? null : null),
    [allTemplates, templateId],
  );
  const isLocalTemplate = template?.family === "personalizada";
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
  const datasetCompatError =
    template && selectedDataset ? templateDatasetError(template, selectedDataset) : null;
  const splitInfo = selectedDataset ? labSplit(selectedDataset.bars) : null;

  const execState = React.useMemo(() => {
    if (!template || !executionText) {
      return {
        errors: {} as Record<string, string>,
        general: null as string | null,
        overrides: undefined as LabExecutionOverrides | undefined,
        execution: null,
      };
    }
    const base = template.execution;
    const usesPips = base.pipSize !== undefined;
    const isMarginTemplate = base.marginSizing !== undefined;
    const errors: Record<string, string> = {};
    const readNumber = (key: keyof ExecutionFields): number | null => {
      const raw = executionText[key].trim().replace(",", ".");
      if (raw === "") {
        errors[key] = "Introduce un número.";
        return null;
      }
      const numeric = Number(raw);
      if (!Number.isFinite(numeric)) {
        errors[key] = "Introduce un número válido.";
        return null;
      }
      return numeric;
    };
    const capital = readNumber("initialCapital");
    if (
      capital !== null &&
      (capital < LAB_LIMITS.minCapital || capital > LAB_LIMITS.maxCapital)
    ) {
      errors.initialCapital = `Entre ${formatLabCompact(LAB_LIMITS.minCapital)} y ${formatLabCompact(LAB_LIMITS.maxCapital)} $.`;
    }
    let leverage: number | null = null;
    if (base.forex !== undefined) {
      leverage = readNumber("leverage");
      if (
        leverage !== null &&
        (!Number.isInteger(leverage) || leverage < 1 || leverage > LAB_LIMITS.maxLeverage)
      ) {
        errors.leverage = `Entero entre 1 y ${formatLabCompact(LAB_LIMITS.maxLeverage)}.`;
      }
    }
    let risk: number | null = 0;
    if (!isMarginTemplate) {
      risk = readNumber("riskPct");
      if (risk !== null && (risk <= 0 || risk > LAB_LIMITS.maxRiskPct)) {
        errors.riskPct = `Debe estar entre 0 y ${formatLabCompact(LAB_LIMITS.maxRiskPct)} % (sin incluir 0).`;
      }
    }
    const stopRaw = readNumber("stop");
    let stopValue: number | null = null;
    if (stopRaw !== null) {
      if (stopRaw <= 0) errors.stop = "Debe ser mayor que cero.";
      else if (base.safetyStop.mode === "pct" && stopRaw >= 100)
        errors.stop = "Debe ser menor que 100 %.";
      else {
        stopValue =
          base.safetyStop.mode === "price" && base.pipSize
            ? Math.round(stopRaw * base.pipSize * 1e6) / 1e6
            : stopRaw;
      }
    }
    const commission = readNumber("commissionBps");
    if (commission !== null && commission < 0) errors.commissionBps = "No puede ser negativo.";
    let halfSpreadBps: number | null = 0;
    let slippageBps: number | null = 0;
    let halfSpreadPips: number | null = 0;
    let slippagePips: number | null = 0;
    if (usesPips) {
      halfSpreadPips = readNumber("halfSpreadPips");
      if (halfSpreadPips !== null && halfSpreadPips < 0)
        errors.halfSpreadPips = "No puede ser negativo.";
      slippagePips = readNumber("slippagePips");
      if (slippagePips !== null && slippagePips < 0)
        errors.slippagePips = "No puede ser negativo.";
    } else {
      halfSpreadBps = readNumber("halfSpreadBps");
      if (halfSpreadBps !== null && halfSpreadBps < 0)
        errors.halfSpreadBps = "No puede ser negativo.";
      slippageBps = readNumber("slippageBps");
      if (slippageBps !== null && slippageBps < 0) errors.slippageBps = "No puede ser negativo.";
    }
    if (Object.keys(errors).length > 0) {
      return {
        errors,
        general: null as string | null,
        overrides: undefined as LabExecutionOverrides | undefined,
        execution: null,
      };
    }
    if (
      capital === null ||
      (base.forex !== undefined && leverage === null) ||
      (!isMarginTemplate && risk === null) ||
      stopValue === null ||
      commission === null ||
      halfSpreadBps === null ||
      slippageBps === null ||
      halfSpreadPips === null ||
      slippagePips === null
    ) {
      return {
        errors,
        general: "Revisa los campos de ejecución.",
        overrides: undefined as LabExecutionOverrides | undefined,
        execution: null,
      };
    }
    const rawOverrides: LabExecutionOverrides = {
      initialCapital: capital,
      ...(base.forex !== undefined && leverage !== null ? { leverage } : {}),
      ...(isMarginTemplate ? {} : { riskPct: risk as number }),
      allowedSide: executionText.allowedSide,
      safetyStop: { mode: base.safetyStop.mode, value: stopValue },
      commissionBps: commission,
      ...(usesPips
        ? { halfSpreadPips, slippagePips }
        : { halfSpreadBps, slippageBps }),
    };
    try {
      const overrides = resolveExecutionOverrides(template, rawOverrides);
      const execution = makeExecution(template, overrides);
      return { errors, general: null as string | null, overrides, execution };
    } catch (error) {
      return {
        errors,
        general: messageOf(error),
        overrides: undefined as LabExecutionOverrides | undefined,
        execution: null,
      };
    }
  }, [template, executionText]);
  const execErrorCount = Object.keys(execState.errors).length;
  const execution = execState.execution;
  const marginSizing =
    execution?.sizing.type === "margin"
      ? execution.sizing
      : template?.execution.marginSizing ?? null;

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
      !datasetCompatError &&
      execution &&
      !execState.general &&
      execErrorCount === 0 &&
      paramErrorCount === 0 &&
      sweepReady,
  );
  let startHint: string | null = null;
  if (!template) startHint = "Elige una plantilla para continuar.";
  else if (!selectedDataset) startHint = "Elige un dataset para continuar.";
  else if (datasetError) startHint = datasetError;
  else if (datasetCompatError) startHint = datasetCompatError;
  else if (paramErrorCount > 0) startHint = "Corrige los parámetros marcados antes de iniciar.";
  else if (execState.general) startHint = `Ejecución: ${execState.general}`;
  else if (execErrorCount > 0) startHint = "Corrige los campos de ejecución marcados antes de iniciar.";
  else if (sweepErrorCount > 0) startHint = "Revisa los valores del barrido antes de iniciar.";
  else if (!sweepReady)
    startHint = "Marca al menos un parámetro con valores válidos para el barrido.";

  const sideMismatchWarning = React.useMemo(() => {
    if (!template || !executionText) return null;
    const baseSide = template.execution.allowedSide;
    const chosen = executionText.allowedSide;
    if (baseSide === "long" && chosen === "short") {
      return `«${template.name}» solo genera señales en largo; elegir «Solo corto» bloqueará todas las entradas.`;
    }
    if (baseSide === "short" && chosen === "long") {
      return `«${template.name}» solo genera señales en corto; elegir «Solo largo» bloqueará todas las entradas.`;
    }
    return null;
  }, [template, executionText]);

  function applyForexSyncDefaults() {
    setExchange("candlreplay");
    setSymbol("USDJPY");
    setInterval("5m");
    setRange("5y");
    setFromDate(FOREX_START_DEFAULT);
    setToDate(FOREX_END_DEFAULT);
    setSyncMessage(null);
  }

  function selectTemplate(next: LabTemplate, fallbackCapital?: number) {
    setLocalActionError(null);
    setTemplateId(next.id);
    setParamsText(
      Object.fromEntries(next.params.map((param) => [param.name, String(param.value)])),
    );
    setSweepAxesText({});
    const localSavedCapital =
      fallbackCapital ??
      localRecords.find((record) => record.id === next.id)?.config.execution.initialCapital;
    setExecutionText(executionFieldsFor(next, localSavedCapital));
    const currentSelected = datasets.find((item) => item.id === selectedId) ?? null;
    if (!currentSelected || templateDatasetError(next, currentSelected)) {
      const compatible = datasets.find(
        (item) => !templateDatasetError(next, item) && !datasetValidationError(item.bars),
      ) ?? datasets.find((item) => !templateDatasetError(next, item));
      if (compatible) {
        setSelectedId(compatible.id);
      } else if (next.requiresDataset) {
        applyForexSyncDefaults();
      }
    }
  }

  function openCreateStrategy() {
    setLocalActionError(null);
    setEditingRecord(null);
    setDeleteArmedId(null);
    setBuilderOpen(true);
  }

  function openEditStrategy(record: LocalStrategyRecord) {
    setLocalActionError(null);
    setEditingRecord(record);
    setDeleteArmedId(null);
    setBuilderOpen(true);
  }

  function handleDuplicateStrategy(record: LocalStrategyRecord) {
    setLocalActionError(null);
    try {
      const copy = duplicateLocalStrategy(record.id);
      if (!copy) return;
      setLocalRecords(listLocalStrategies());
      setDeleteArmedId(null);
      selectTemplate(
        templateFromLocalConfig({ id: copy.id, name: copy.name, config: copy.config }),
        copy.config.execution.initialCapital,
      );
    } catch (error) {
      setLocalActionError(`No se pudo duplicar la estrategia: ${messageOf(error)}`);
    }
  }

  function handleDeleteStrategy(record: LocalStrategyRecord) {
    setLocalActionError(null);
    try {
      deleteLocalStrategy(record.id);
      setLocalRecords(listLocalStrategies());
      setDeleteArmedId(null);
      if (templateId === record.id) {
        setTemplateId(null);
        setExecutionText(null);
        setParamsText({});
        setSweepAxesText({});
      }
    } catch (error) {
      setLocalActionError(`No se pudo eliminar la estrategia: ${messageOf(error)}`);
    }
  }

  function handleBuilderSaved(saved: LocalStrategyRecord, use: boolean) {
    setLocalActionError(null);
    setLocalRecords(listLocalStrategies());
    if (use || templateId === saved.id) {
      selectTemplate(
        templateFromLocalConfig({ id: saved.id, name: saved.name, config: saved.config }),
        saved.config.execution.initialCapital,
      );
    }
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
    const isForex = exchange === "candlreplay";
    const cleanSymbol = isForex ? "USDJPY" : symbol.trim().toUpperCase();
    if (!isForex && !/^[A-Z0-9][A-Z0-9._-]{1,23}$/.test(cleanSymbol)) {
      setSyncMessage({
        tone: "error",
        text: "Introduce un símbolo válido, por ejemplo BTCUSDT.",
      });
      return;
    }
    if (isForex) {
      const datePattern = /^\d{4}-\d{2}-\d{2}$/;
      if (!datePattern.test(fromDate) || !datePattern.test(toDate)) {
        setSyncMessage({
          tone: "error",
          text: "Indica fechas válidas en formato YYYY-MM-DD.",
        });
        return;
      }
      if (fromDate > toDate) {
        setSyncMessage({
          tone: "error",
          text: "La fecha inicial debe ser anterior o igual a la final.",
        });
        return;
      }
    }
    setSyncLoading(true);
    setSyncMessage(null);
    const seq = datasetsSeqRef.current + 1;
    datasetsSeqRef.current = seq;
    try {
      const created = await labHistorySync({
        exchange,
        symbol: cleanSymbol,
        interval: isForex ? "5m" : interval,
        range,
        ...(isForex ? { from: fromDate, to: toDate } : {}),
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
      if (!mountedRef.current || datasetsSeqRef.current !== seq) return;
      setDatasets(list);
      setSelectedId(created.id);
      setDatasetsError(null);
      setSyncMessage({
        tone: "ok",
        text: `Historial sincronizado: ${created.exchange} · ${created.symbol} · ${created.interval} · ${formatLabInteger(created.bars)} velas.`,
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
      execution: isLocalTemplate ? undefined : execState.overrides,
      sweepAxes: !isLocalTemplate && sweepEnabled ? { ...sweepAxesText } : undefined,
      ...(isLocalTemplate && execution ? { localExecution: execution } : {}),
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
          title="Elige una plantilla o una estrategia local"
          description="Cinco plantillas con ejecución editable, stop de seguridad obligatorio y costes incluidos (las de cripto operan en largo; Tokyo Fix opera en corto sobre USDJPY), y tus estrategias locales con reglas editables."
        >
          <div className="grid gap-2.5 md:grid-cols-2 xl:grid-cols-3">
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
                      <dt className="text-dim">Lado</dt>
                      <dd className="text-right text-fg/85">
                        {formatSideRule(item.execution.allowedSide)}
                      </dd>
                    </div>
                    <div className="flex items-start justify-between gap-2">
                      <dt className="text-dim">Stop de seguridad</dt>
                      <dd className="text-right text-fg/85">
                        {formatStopRule(item.execution.safetyStop, item.execution.pipSize)}
                      </dd>
                    </div>
                  </dl>
                </button>
              );
            })}
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line/70 pt-2.5">
            <div>
              <h3 className="text-[12px] font-semibold text-fg">Mis estrategias locales</h3>
              <p className="text-[10.5px] text-muted">
                Creadas por ti con el creador: entrada, salida, tamaño y costes editables.
              </p>
            </div>
            <Button type="button" variant="outline" size="sm" onClick={openCreateStrategy}>
              <Wand2 className="h-3.5 w-3.5" />
              Crear estrategia
            </Button>
          </div>
          {localActionError ? (
            <p
              role="alert"
              className="mt-2 flex items-start gap-1.5 rounded-[8px] border border-down/25 bg-down/10 px-2.5 py-2 text-[11px] leading-snug text-down"
            >
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              {localActionError}
            </p>
          ) : null}
          {localRecords.length > 0 ? (
            <div className="mt-2.5 grid gap-2.5 md:grid-cols-2 xl:grid-cols-3">
              {localRecords.map((record) => {
                const localTemplate = localTemplates.find((item) => item.id === record.id);
                if (!localTemplate) return null;
                const selected = record.id === templateId;
                const armed = deleteArmedId === record.id;
                return (
                  <div
                    key={record.id}
                    className={cn(
                      "flex h-full flex-col rounded-[11px] border p-3",
                      selected
                        ? "border-[#22C55E]/60 bg-[#22C55E]/[0.07] ring-1 ring-[#22C55E]/25"
                        : "border-line bg-white/[0.02]",
                    )}
                  >
                    <button
                      type="button"
                      aria-pressed={selected}
                      onClick={() => selectTemplate(localTemplate)}
                      className="flex flex-1 flex-col rounded-[8px] text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20"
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
                          <Wand2 className="h-3.5 w-3.5" />
                        </span>
                        <div className="flex flex-wrap items-center justify-end gap-1">
                          <Badge variant={selected ? "up" : "neutral"}>Local</Badge>
                          {selected ? (
                            <CheckCircle2 className="h-4 w-4 text-up" aria-label="Seleccionada" />
                          ) : null}
                        </div>
                      </div>
                      <h3 className="text-[13px] font-semibold text-fg">{record.name}</h3>
                      <p className="mt-1 flex-1 text-[11px] leading-snug text-muted">
                        {record.config.description || localTemplate.description}
                      </p>
                      <dl className="mt-2.5 w-full space-y-1 border-t border-line/70 pt-2 text-[10.5px]">
                        <div className="flex items-start justify-between gap-2">
                          <dt className="text-dim">Tamaño</dt>
                          <dd className="text-right text-fg/85">
                            {formatLocalSizing(record.config)}
                          </dd>
                        </div>
                        <div className="flex items-start justify-between gap-2">
                          <dt className="text-dim">Stop de seguridad</dt>
                          <dd className="text-right text-fg/85">
                            {formatStopRule(
                              localTemplate.execution.safetyStop,
                              localTemplate.execution.pipSize,
                            )}
                          </dd>
                        </div>
                      </dl>
                    </button>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-line/70 pt-2">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-6 px-2"
                        onClick={() => openEditStrategy(record)}
                        aria-label={`Editar ${record.name}`}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        Editar
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-6 px-2"
                        onClick={() => handleDuplicateStrategy(record)}
                        aria-label={`Duplicar ${record.name}`}
                      >
                        <Copy className="h-3.5 w-3.5" />
                        Duplicar
                      </Button>
                      {armed ? (
                        <>
                          <span className="text-[10.5px] text-down">¿Eliminar?</span>
                          <Button
                            type="button"
                            variant="danger"
                            size="sm"
                            className="h-6 px-2"
                            onClick={() => handleDeleteStrategy(record)}
                          >
                            Sí
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-6 px-2"
                            onClick={() => setDeleteArmedId(null)}
                          >
                            No
                          </Button>
                        </>
                      ) : (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-6 px-2 text-down hover:text-down"
                          onClick={() => setDeleteArmedId(record.id)}
                          aria-label={`Eliminar ${record.name}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Eliminar
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="mt-2.5 rounded-[9px] border border-dashed border-line px-3 py-3 text-center text-[11px] text-muted">
              Aún no tienes estrategias locales. Pulsa «Crear estrategia» para configurar una:
              por ejemplo, compra al tocar sobreventa del RSI con margen 5 % × 10, stop 3 % y
              objetivo del 50 % sobre el margen.
            </p>
          )}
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
                template.params.length === 0 ? (
                  <p className="rounded-[9px] border border-dashed border-line px-3 py-3 text-[11.5px] leading-snug text-muted">
                    {isLocalTemplate
                      ? `«${template.name}» es una estrategia local: la entrada, la salida y el tamaño se editan con «Editar» en su tarjeta. Aquí abajo puedes ajustar el capital, el stop, el lado y los costes.`
                      : `«${template.name}» no tiene parámetros ajustables: sus reglas de calendario y horario son fijas. El riesgo, el stop, el lado y los costes se editan en Ejecución.`}
                  </p>
                ) : (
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
                )
              ) : (
                <p className="rounded-[9px] border border-dashed border-line px-3 py-4 text-center text-[11.5px] text-muted">
                  Sin plantilla seleccionada.
                </p>
              )}
            </SectionCard>

            <SectionCard
              step="3"
              title="Ejecución"
              description="Ajusta capital, riesgo, stop, lado y costes de esta simulación. Los costes deben ser mayores que cero y se guardan con el experimento."
            >
              {template && executionText ? (
                <div className="flex flex-col gap-3">
                  <div
                    className={cn(
                      "grid gap-3 sm:grid-cols-2",
                      template.execution.forex !== undefined ? "lg:grid-cols-5" : "lg:grid-cols-4",
                    )}
                  >
                    <ExecField
                      id="lab-exec-capital"
                      label="Capital inicial (USD)"
                      value={executionText.initialCapital}
                      error={execState.errors.initialCapital}
                      hint="Cuenta simulada"
                      min={LAB_LIMITS.minCapital}
                      max={LAB_LIMITS.maxCapital}
                      step={10}
                      onChange={(value) =>
                        setExecutionText((prev) =>
                          prev ? { ...prev, initialCapital: value } : prev,
                        )
                      }
                    />
                    {template.execution.forex !== undefined ? (
                      <ExecField
                        id="lab-exec-leverage"
                        label="Apalancamiento (1:N)"
                        value={executionText.leverage}
                        error={execState.errors.leverage}
                        hint={`Máximo 1:${LAB_LIMITS.maxLeverage}`}
                        min={1}
                        max={LAB_LIMITS.maxLeverage}
                        step={1}
                        onChange={(value) =>
                          setExecutionText((prev) =>
                            prev ? { ...prev, leverage: value } : prev,
                          )
                        }
                      />
                    ) : null}
                    <div className="flex min-w-0 flex-col gap-1">
                      <label htmlFor="lab-exec-allowed-side" className="text-[11px] font-medium text-fg/90">
                        Lado permitido
                      </label>
                      <Select
                        value={executionText.allowedSide}
                        onValueChange={(value) => {
                          if (value === "long" || value === "short" || value === "both") {
                            setExecutionText((prev) =>
                              prev ? { ...prev, allowedSide: value } : prev,
                            );
                          }
                        }}
                      >
                        <SelectTrigger
                          id="lab-exec-allowed-side"
                          className="h-8 w-full"
                          aria-label="Lado permitido"
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="long">Solo largo</SelectItem>
                          <SelectItem value="short">Solo corto</SelectItem>
                          <SelectItem value="both">Largo y corto</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    {template.execution.marginSizing ? (
                      <div className="flex min-w-0 flex-col gap-1">
                        <span className="text-[11px] font-medium text-fg/90">Tamaño por margen</span>
                        <div className="num flex h-8 items-center justify-end rounded-[10px] border border-line bg-white/[0.03] px-3 text-[12px] text-fg/90">
                          {formatLabCompact(template.execution.marginSizing.capitalPct)} % ×{" "}
                          {formatLabCompact(template.execution.marginSizing.leverage)}
                        </div>
                        <span className="text-[10px] leading-snug text-dim">
                          Se edita en el creador de la estrategia
                        </span>
                      </div>
                    ) : (
                      <ExecField
                        id="lab-exec-risk"
                        label="Riesgo por operación (%)"
                        value={executionText.riskPct}
                        error={execState.errors.riskPct}
                        hint={
                          template.execution.forex !== undefined
                            ? `Máx. ${formatLabCompact(LAB_LIMITS.maxRiskPct)} % · el lote mínimo puede saltar la entrada`
                            : `Máximo ${formatLabCompact(LAB_LIMITS.maxRiskPct)} %`
                        }
                        min={0.1}
                        max={LAB_LIMITS.maxRiskPct}
                        step={0.1}
                        onChange={(value) =>
                          setExecutionText((prev) => (prev ? { ...prev, riskPct: value } : prev))
                        }
                      />
                    )}
                    <ExecField
                      id="lab-exec-stop"
                      label={stopFieldLabel(template)}
                      value={executionText.stop}
                      error={execState.errors.stop}
                      hint={
                        template.execution.safetyStop.mode === "price"
                          ? "1 pip = 0,01 en USDJPY"
                          : template.execution.safetyStop.mode === "atr"
                            ? "Múltiplo del ATR(14)"
                            : "Porcentaje desde la entrada"
                      }
                      min={0.1}
                      step={template.execution.safetyStop.mode === "price" ? 1 : 0.1}
                      onChange={(value) =>
                        setExecutionText((prev) => (prev ? { ...prev, stop: value } : prev))
                      }
                    />
                  </div>
                  <div className="grid gap-3 sm:grid-cols-3">
                    {template.execution.pipSize !== undefined ? (
                      <>
                        <ExecField
                          id="lab-exec-half-spread"
                          label="Spread (pips por lado)"
                          value={executionText.halfSpreadPips}
                          error={execState.errors.halfSpreadPips}
                          min={0}
                          step={0.1}
                          onChange={(value) =>
                            setExecutionText((prev) =>
                              prev ? { ...prev, halfSpreadPips: value } : prev,
                            )
                          }
                        />
                        <ExecField
                          id="lab-exec-slippage"
                          label="Deslizamiento (pips)"
                          value={executionText.slippagePips}
                          error={execState.errors.slippagePips}
                          min={0}
                          step={0.1}
                          onChange={(value) =>
                            setExecutionText((prev) =>
                              prev ? { ...prev, slippagePips: value } : prev,
                            )
                          }
                        />
                        <ExecField
                          id="lab-exec-commission"
                          label="Comisión (bps)"
                          value={executionText.commissionBps}
                          error={execState.errors.commissionBps}
                          min={0}
                          step={0.1}
                          onChange={(value) =>
                            setExecutionText((prev) =>
                              prev ? { ...prev, commissionBps: value } : prev,
                            )
                          }
                        />
                      </>
                    ) : (
                      <>
                        <ExecField
                          id="lab-exec-commission"
                          label="Comisión (bps)"
                          value={executionText.commissionBps}
                          error={execState.errors.commissionBps}
                          min={0}
                          step={0.1}
                          onChange={(value) =>
                            setExecutionText((prev) =>
                              prev ? { ...prev, commissionBps: value } : prev,
                            )
                          }
                        />
                        <ExecField
                          id="lab-exec-half-spread"
                          label="Spread (bps por lado)"
                          value={executionText.halfSpreadBps}
                          error={execState.errors.halfSpreadBps}
                          min={0}
                          step={0.1}
                          onChange={(value) =>
                            setExecutionText((prev) =>
                              prev ? { ...prev, halfSpreadBps: value } : prev,
                            )
                          }
                        />
                        <ExecField
                          id="lab-exec-slippage"
                          label="Deslizamiento (bps)"
                          value={executionText.slippageBps}
                          error={execState.errors.slippageBps}
                          min={0}
                          step={0.1}
                          onChange={(value) =>
                            setExecutionText((prev) =>
                              prev ? { ...prev, slippageBps: value } : prev,
                            )
                          }
                        />
                      </>
                    )}
                  </div>
                  {template.execution.forex ? (
                    <p className="text-[10.5px] leading-snug text-muted">
                      Contrato USDJPY: lote {formatLabCompact(template.execution.forex.minLot, 3)}–
                      {formatLabCompact(template.execution.forex.maxLot)} · margen máx.{" "}
                      {formatLabCompact(template.execution.forex.maxMarginPercent)} % del margen libre por
                      operación · P&L en yenes convertido a dólares.
                    </p>
                  ) : null}
                  {sideMismatchWarning ? (
                    <p
                      role="alert"
                      className="flex items-start gap-1.5 rounded-[8px] border border-[#F59E0B]/30 bg-[#F59E0B]/10 px-2.5 py-2 text-[11px] leading-snug text-[#FBBF24]"
                    >
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      {sideMismatchWarning}
                    </p>
                  ) : null}
                  {execState.general ? (
                    <p
                      role="alert"
                      className="flex items-start gap-1.5 rounded-[8px] border border-down/25 bg-down/10 px-2.5 py-2 text-[11px] leading-snug text-down"
                    >
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      {execState.general}
                    </p>
                  ) : null}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line/70 pt-2.5">
                    <span className="min-w-0 text-[10.5px] leading-snug text-muted">
                      {execution ? (
                        <>
                          {formatAccountSummary(execution)} ·{" "}
                          <span className="text-fg/85">
                            {formatSideRule(execution.allowedSide)}
                          </span>{" "}
                          · {formatStopRule(execution.safetyStop, execution.pipSize)} ·{" "}
                          {formatCostsSummary(execution)}
                        </>
                      ) : (
                        "Corrige los campos para ver el resumen de ejecución."
                      )}
                    </span>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="shrink-0"
                      onClick={() => {
                        const savedCap = localRecords.find((r) => r.id === template.id)?.config
                          .execution.initialCapital;
                        setExecutionText(executionFieldsFor(template, savedCap));
                      }}
                    >
                      <RotateCcw className="h-3 w-3" />
                      Restaurar plantilla
                    </Button>
                  </div>
                </div>
              ) : (
                <p className="rounded-[9px] border border-dashed border-line px-3 py-4 text-center text-[11.5px] text-muted">
                  Elige una plantilla para ajustar su ejecución.
                </p>
              )}
            </SectionCard>

            <SectionCard
              step="4"
              title="Barrido de parámetros (opcional)"
              description="Marca uno o varios parámetros y escribe sus valores separados por comas o punto y coma (ej. 1,5; 2,0 o 1.5, 2.0). Cada combinación se ejecuta y se guarda como experimento; máximo 25 variantes."
            >
              {template ? (
                template.params.length === 0 ? (
                  <p className="rounded-[9px] border border-dashed border-line px-3 py-3 text-[11.5px] leading-snug text-muted">
                    {isLocalTemplate
                      ? "Las estrategias locales no tienen parámetros de barrido: cambia su configuración en el creador y relanza la simulación."
                      : "Esta plantilla no tiene parámetros: no hay barrido disponible. Cada experimento usa sus reglas fijas y la ejecución de arriba."}
                  </p>
                ) : (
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
                                  ej. 1,5; 2,0 o 1.5, 2.0 · paso{" "}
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
                )
              ) : (
                <p className="rounded-[9px] border border-dashed border-line px-3 py-4 text-center text-[11.5px] text-muted">
                  Elige una plantilla para configurar un barrido.
                </p>
              )}
            </SectionCard>

            <SectionCard
              step="5"
              title="Dataset"
              description="Velas cerradas en UTC. El reparto es cronológico 70 % en muestra (IS) y 30 % fuera de muestra (OOS)."
            >
              {historyAvailable === false ? (
                <div className="mb-2.5 flex items-start gap-2 rounded-[9px] border border-[#F59E0B]/25 bg-[#F59E0B]/10 px-2.5 py-2 text-[11px] leading-snug text-[#FBBF24]">
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>
                    Datos de demostración (navegador). El historial real de Binance, Bybit y
                    Candl Replay requiere la app de escritorio.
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
                  {datasets.map((item, index) => {
                    const selected = item.id === selectedId;
                    const rovingTabIndex = selected || (!selectedId && index === 0) ? 0 : -1;
                    const isDemo = item.id === DEMO_DATASET_ID || item.exchange === "demo";
                    const itemError = datasetValidationError(item.bars);
                    const itemCompat = template ? templateDatasetError(template, item) : null;
                    return (
                      <button
                        key={item.id}
                        ref={(node) => {
                          datasetButtonRefs.current[index] = node;
                        }}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        tabIndex={rovingTabIndex}
                        onClick={() => setSelectedId(item.id)}
                        onKeyDown={(event) => {
                          if (datasets.length <= 1) return;
                          let nextIdx: number | null = null;
                          if (event.key === "ArrowDown" || event.key === "ArrowRight") {
                            nextIdx = (index + 1) % datasets.length;
                          } else if (event.key === "ArrowUp" || event.key === "ArrowLeft") {
                            nextIdx = (index - 1 + datasets.length) % datasets.length;
                          }
                          if (nextIdx !== null) {
                            event.preventDefault();
                            setSelectedId(datasets[nextIdx].id);
                            datasetButtonRefs.current[nextIdx]?.focus();
                          }
                        }}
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
                            {item.kind === "forex" ? (
                              <Badge variant="neutral">forex</Badge>
                            ) : null}
                            {itemCompat ? (
                              <Badge
                                variant="warn"
                                className="border-[#F59E0B]/30 bg-[#F59E0B]/10 text-[#FBBF24]"
                              >
                                No compatible
                              </Badge>
                            ) : null}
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
                  {datasetCompatError ? (
                    <div
                      role="alert"
                      className="flex flex-col gap-1.5 rounded-[8px] border border-[#F59E0B]/25 bg-[#F59E0B]/10 px-2.5 py-2 text-[11px] leading-snug text-[#FBBF24]"
                    >
                      <span className="flex items-start gap-1.5">
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        {datasetCompatError}
                      </span>
                      {template?.requiresDataset && exchange !== "candlreplay" ? (
                        <button
                          type="button"
                          onClick={applyForexSyncDefaults}
                          className="w-fit rounded-[6px] border border-[#F59E0B]/35 bg-[#F59E0B]/10 px-2 py-1 text-[10.5px] font-medium text-[#FBBF24] transition-colors duration-150 hover:bg-[#F59E0B]/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20"
                        >
                          Preparar descarga USDJPY 5M (Candl Replay)
                        </button>
                      ) : null}
                    </div>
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
                    <div className="flex flex-col gap-1">
                      <label
                        htmlFor="lab-sync-exchange"
                        className="text-[10px] uppercase tracking-[0.1em] text-dim"
                      >
                        Exchange
                      </label>
                      <Select
                        value={exchange}
                        onValueChange={(value) => {
                          if (value === "candlreplay") {
                            applyForexSyncDefaults();
                            return;
                          }
                          if (exchange === "candlreplay") {
                            setSymbol("BTCUSDT");
                            setInterval("1h");
                            setRange("1y");
                          }
                          setExchange(value === "bybit" ? "bybit" : "binance");
                          setSyncMessage(null);
                        }}
                      >
                        <SelectTrigger
                          id="lab-sync-exchange"
                          className="h-8 w-full"
                          aria-label="Exchange"
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="binance">Binance</SelectItem>
                          <SelectItem value="bybit">Bybit</SelectItem>
                          <SelectItem value="candlreplay">Candl Replay (forex)</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="flex flex-col gap-1">
                      <label
                        htmlFor="lab-sync-symbol"
                        className="text-[10px] uppercase tracking-[0.1em] text-dim"
                      >
                        Símbolo
                      </label>
                      {exchange === "candlreplay" ? (
                        <Input
                          id="lab-sync-symbol"
                          value="USDJPY"
                          readOnly
                          aria-label="Símbolo"
                          className="num h-8 cursor-default text-[12px] uppercase"
                        />
                      ) : (
                        <Input
                          id="lab-sync-symbol"
                          value={symbol}
                          onChange={(event) => setSymbol(event.target.value)}
                          placeholder="BTCUSDT"
                          aria-label="Símbolo"
                          className="num h-8 text-[12px] uppercase"
                        />
                      )}
                    </div>
                    <div className="flex flex-col gap-1">
                      <label
                        htmlFor="lab-sync-interval"
                        className="text-[10px] uppercase tracking-[0.1em] text-dim"
                      >
                        Intervalo
                      </label>
                      {exchange === "candlreplay" ? (
                        <Input
                          id="lab-sync-interval"
                          value="5m"
                          readOnly
                          aria-label="Intervalo"
                          className="num h-8 cursor-default text-[12px]"
                        />
                      ) : (
                        <Select
                          value={interval}
                          onValueChange={(value) => {
                            const found = INTERVALS.find((item) => item === value);
                            if (found) setInterval(found);
                          }}
                        >
                          <SelectTrigger
                            id="lab-sync-interval"
                            className="h-8 w-full"
                            aria-label="Intervalo"
                          >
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
                      )}
                    </div>
                    <div className="flex flex-col gap-1">
                      <label
                        htmlFor="lab-sync-range"
                        className="text-[10px] uppercase tracking-[0.1em] text-dim"
                      >
                        Rango
                      </label>
                      {exchange === "candlreplay" ? (
                        <Select
                          value={range}
                          onValueChange={(value) => {
                            const found = FOREX_RANGES.find((item) => item === value);
                            if (!found) return;
                            setRange(found);
                            if (found !== "custom") {
                              const dates = forexPresetDates(found);
                              setFromDate(dates.from);
                              setToDate(dates.to);
                            }
                          }}
                        >
                          <SelectTrigger
                            id="lab-sync-range"
                            className="h-8 w-full"
                            aria-label="Rango"
                          >
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {FOREX_RANGES.map((item) => (
                              <SelectItem key={item} value={item}>
                                {FOREX_RANGE_LABEL[item]}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      ) : (
                        <Select
                          value={range}
                          onValueChange={(value) => {
                            const found = RANGES.find((item) => item === value);
                            if (found) setRange(found);
                          }}
                        >
                          <SelectTrigger
                            id="lab-sync-range"
                            className="h-8 w-full"
                            aria-label="Rango"
                          >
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
                      )}
                    </div>
                    {exchange === "candlreplay" ? (
                      <>
                        <div className="flex flex-col gap-1">
                          <label
                            htmlFor="lab-sync-from"
                            className="text-[10px] uppercase tracking-[0.1em] text-dim"
                          >
                            Desde (UTC)
                          </label>
                          <Input
                            id="lab-sync-from"
                            type="date"
                            value={fromDate}
                            aria-label="Fecha inicial"
                            onChange={(event) => {
                              setFromDate(event.target.value);
                              setRange("custom");
                            }}
                            className="num h-8 text-[12px]"
                          />
                        </div>
                        <div className="flex flex-col gap-1">
                          <label
                            htmlFor="lab-sync-to"
                            className="text-[10px] uppercase tracking-[0.1em] text-dim"
                          >
                            Hasta (UTC, incluida)
                          </label>
                          <Input
                            id="lab-sync-to"
                            type="date"
                            value={toDate}
                            aria-label="Fecha final"
                            onChange={(event) => {
                              setToDate(event.target.value);
                              setRange("custom");
                            }}
                            className="num h-8 text-[12px]"
                          />
                        </div>
                      </>
                    ) : null}
                  </div>
                  {exchange === "candlreplay" ? (
                    <p className="mt-2 text-[10px] leading-snug text-dim">
                      Candl Replay entrega velas de 5M en UTC en archivos de hasta un año; la
                      descarga de 5 años tarda aproximadamente 40 s. Uso personal: el archivo se
                      guarda solo en este equipo y no se redistribuye.
                    </p>
                  ) : null}
                  <div className="mt-2.5 flex flex-wrap items-center gap-2">
                    <Button type="submit" variant="default" size="sm" disabled={syncLoading}>
                      {syncLoading ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <RefreshCw className="h-3.5 w-3.5" />
                      )}
                      {syncLoading
                        ? exchange === "candlreplay"
                          ? "Descargando USDJPY 5M…"
                          : "Sincronizando historial…"
                        : "Sincronizar historial"}
                    </Button>
                    <span className="text-[10px] text-dim">
                      {exchange === "candlreplay"
                        ? "Descarga USDJPY 5M en UTC de Candl Replay y lo guarda en el almacén local."
                        : "Descarga velas cerradas y las guarda en el almacén local del Laboratorio."}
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
                    {formatLabMoney(execution?.initialCapital ?? LAB_LIMITS.defaultCapital)}{" "}
                    <span className="text-[10px] text-dim">(cuenta simulada)</span>
                  </dd>
                </div>
                {marginSizing ? (
                  <div className="flex items-baseline justify-between gap-3 border-b border-line/70 pb-1.5">
                    <dt className="text-muted">Tamaño por margen</dt>
                    <dd className="num text-right text-fg/90">
                      {formatLabCompact(marginSizing.capitalPct)} % ×{" "}
                      {formatLabCompact(marginSizing.leverage)}
                      <span className="text-[10px] text-dim">
                        {" "}
                        · garantía{" "}
                        {formatLabMoney(
                          ((execution?.initialCapital ?? LAB_LIMITS.defaultCapital) *
                            marginSizing.capitalPct) /
                            100,
                        )}{" "}
                        · posición{" "}
                        {formatLabMoney(
                          ((execution?.initialCapital ?? LAB_LIMITS.defaultCapital) *
                            marginSizing.capitalPct *
                            marginSizing.leverage) /
                            100,
                        )}
                      </span>
                    </dd>
                  </div>
                ) : (
                  <div className="flex items-baseline justify-between gap-3 border-b border-line/70 pb-1.5">
                    <dt className="text-muted">Riesgo por operación</dt>
                    <dd className="num text-right text-fg/90">
                      {formatLabCompact(
                        execution?.sizing.type === "risk"
                          ? execution.sizing.riskPct
                          : template?.execution.riskPct ?? LAB_LIMITS.defaultRiskPct,
                      )}{" "}
                      %
                      <span className="text-[10px] text-dim">
                        {" "}
                        (editable, máx. {formatLabCompact(LAB_LIMITS.maxRiskPct)} %)
                      </span>
                    </dd>
                  </div>
                )}
                {execution?.forex || template?.execution.forex ? (
                  <div className="flex items-baseline justify-between gap-3 border-b border-line/70 pb-1.5">
                    <dt className="text-muted">Apalancamiento</dt>
                    <dd className="num text-right text-fg/90">
                      {formatLeverage(execution?.leverage ?? template?.execution.leverage)}{" "}
                      <span className="text-[10px] text-dim">
                        · lote mín.{" "}
                        {formatLabCompact(
                          (execution?.forex ?? template?.execution.forex)?.minLot ?? 0.01,
                          3,
                        )}{" "}
                        · margen máx.{" "}
                        {formatLabCompact(
                          (execution?.forex ?? template?.execution.forex)?.maxMarginPercent ?? 0,
                        )}{" "}
                        %
                      </span>
                    </dd>
                  </div>
                ) : null}
                <div className="flex items-baseline justify-between gap-3 border-b border-line/70 pb-1.5">
                  <dt className="text-muted">Lado</dt>
                  <dd className="text-right text-fg/90">
                    {execution
                      ? formatSideRule(execution.allowedSide)
                      : template
                        ? formatSideRule(template.execution.allowedSide)
                        : "—"}
                  </dd>
                </div>
                <div className="flex items-baseline justify-between gap-3 border-b border-line/70 pb-1.5">
                  <dt className="text-muted">Stop de seguridad</dt>
                  <dd className="text-right text-fg/90">
                    {execution
                      ? formatStopRule(execution.safetyStop, execution.pipSize)
                      : template
                        ? formatStopRule(template.execution.safetyStop, template.execution.pipSize)
                        : "Elige una plantilla para ver su stop de seguridad."}
                  </dd>
                </div>
                <div className="flex items-baseline justify-between gap-3 border-b border-line/70 pb-1.5">
                  <dt className="text-muted">Costes</dt>
                  <dd className="max-w-[215px] text-right text-[10.5px] leading-snug text-fg/90">
                    {execution ? formatCostsSummary(execution) : "—"}
                  </dd>
                </div>
                <div className="flex items-baseline justify-between gap-3 border-b border-line/70 pb-1.5">
                  <dt className="text-muted">Caída máxima</dt>
                  <dd className="num text-right text-fg/90">
                    {formatLabCompact(
                      execution?.maxDrawdownPercent ??
                        template?.execution.maxDrawdownPercent ??
                        LAB_LIMITS.defaultRuinPct,
                    )}{" "}
                    %
                    <span className="text-[10px] text-dim"> (detiene la simulación)</span>
                  </dd>
                </div>
                <div className="flex items-baseline justify-between gap-3">
                  <dt className="text-muted">Mercado</dt>
                  <dd className="text-right text-fg/90">
                    {execution
                      ? formatSideRule(execution.allowedSide)
                      : template
                        ? formatSideRule(template.execution.allowedSide)
                        : "Sin lado"}{" "}
                    {execution?.forex
                      ? `· apalancamiento ${formatLeverage(execution.leverage)}`
                      : marginSizing
                        ? `· margen ${formatLabCompact(marginSizing.capitalPct)} % × ${formatLabCompact(marginSizing.leverage)}`
                        : "· sin apalancamiento"}{" "}
                    · sin dinero real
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
      {builderOpen ? (
        <LabStrategyBuilder
          key={editingRecord?.id ?? "nueva"}
          open
          record={editingRecord}
          onClose={() => {
            setBuilderOpen(false);
            setEditingRecord(null);
          }}
          onSaved={handleBuilderSaved}
        />
      ) : null}
    </div>
  );
}
