import * as React from "react";
import {
  AppWindow,
  Bell,
  Check,
  MessageCircle,
  Monitor,
  Send,
  Volume2,
} from "lucide-react";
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
  ALERT_CHANNELS,
  ALERT_CHANNEL_LABELS,
  ALERT_RECURRENCE_HINTS,
  ALERT_RECURRENCE_LABELS,
  ALERT_TYPE_LABELS,
  DEFAULT_ALERT_COOLDOWN_SEC,
  createAlertRule,
  describeCondition,
  drawingLabel,
  drawingPriceAt,
  isChannelConfigured,
} from "@/lib/alerts";
import { formatQuotePrice, priceDigits } from "@/lib/format";
import type {
  AlertChannel,
  AlertChannelSettings,
  AlertCondition,
  AlertConditionType,
  AlertDirection,
  AlertRecurrence,
  AlertRule,
  Drawing,
} from "@/lib/types";
import { cn } from "@/lib/utils";

export interface AlertEditorDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  symbol: string;
  name: string;
  price: number | null;
  drawings?: Drawing[];
  channels: AlertChannelSettings;
  initial?: AlertRule | null;
  initialLevel?: number | null;
  onSave: (rule: AlertRule) => void;
}

type FieldKey =
  | "level"
  | "pct"
  | "period"
  | "multiple"
  | "drawingId"
  | "reminder"
  | "cooldown"
  | "channels"
  | "form";

type FormErrors = Partial<Record<FieldKey, string>>;

const CHANNEL_ICONS: Record<AlertChannel, typeof Bell> = {
  toast: Bell,
  desktop: Monitor,
  sound: Volume2,
  title: AppWindow,
  telegram: Send,
  discord: MessageCircle,
};

const CHANNEL_SHORT_LABELS: Record<AlertChannel, string> = {
  toast: "Toast",
  desktop: "Escritorio",
  sound: "Sonido",
  title: "Título",
  telegram: "Telegram",
  discord: "Discord",
};

const RECURRENCES: AlertRecurrence[] = ["once", "once_per_session", "always"];
const INDICATORS: Array<"sma" | "ema" | "rsi"> = ["sma", "ema", "rsi"];
const DIRECTIONS: AlertDirection[] = ["above", "below", "either"];

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function sanitizeDecimal(raw: string): string {
  const cleaned = raw.replace(/,/g, ".").replace(/[^\d.]/g, "");
  const firstDot = cleaned.indexOf(".");
  if (firstDot === -1) return cleaned.slice(0, 16);
  return (
    cleaned.slice(0, firstDot + 1) +
    cleaned.slice(firstDot + 1).replace(/\./g, "").slice(0, 10)
  );
}

function sanitizeInteger(raw: string): string {
  return raw.replace(/[^\d]/g, "").slice(0, 7);
}

function parseDecimal(raw: string): number | null {
  const normalized = raw.replace(",", ".").trim();
  if (!normalized) return null;
  const value = Number(normalized);
  return Number.isFinite(value) ? value : null;
}

function trimNumber(value: number): string {
  if (!Number.isFinite(value)) return "";
  if (Number.isInteger(value)) return String(value);
  return value.toFixed(4).replace(/0+$/, "").replace(/\.$/, "");
}

function levelText(symbol: string, value: number): string {
  const digits = Math.max(2, priceDigits(symbol, value));
  return trimNumber(Number(value.toFixed(digits)));
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

/** ms → valor de `<input type="datetime-local">` en hora local. */
function toDateTimeLocal(ms: number): string {
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(
    d.getHours(),
  )}:${pad2(d.getMinutes())}`;
}

function fromDateTimeLocal(value: string): number | null {
  if (!value) return null;
  const ms = new Date(value).getTime();
  return Number.isFinite(ms) ? ms : null;
}

/** Canales que el usuario puede marcar en una alerta según la configuración global. */
function isSelectableChannel(
  channel: AlertChannel,
  channels: AlertChannelSettings,
): boolean {
  if (channel === "telegram" || channel === "discord") {
    return isChannelConfigured(channel, channels);
  }
  return true;
}

function defaultDirectionForType(type: AlertConditionType): AlertDirection {
  if (type === "drawing_cross") return "either";
  return "above";
}

function directionOptions(
  type: AlertConditionType,
  indicator: "sma" | "ema" | "rsi",
): Array<{ value: AlertDirection; label: string }> {
  if (type === "percent_change") {
    return [
      { value: "above", label: "Sube" },
      { value: "below", label: "Cae" },
      { value: "either", label: "Cualquiera" },
    ];
  }
  if (type === "indicator_cross" && indicator === "rsi") {
    return [
      { value: "above", label: "Al alza" },
      { value: "below", label: "A la baja" },
      { value: "either", label: "Cualquiera" },
    ];
  }
  return DIRECTIONS.map((value) => ({
    value,
    label:
      value === "above"
        ? "Por encima"
        : value === "below"
          ? "Por debajo"
          : type === "price_cross"
            ? "Toca el nivel"
            : "Cualquiera",
  }));
}

function Segmented<T extends string>({
  value,
  onChange,
  options,
  ariaLabel,
}: {
  value: T;
  onChange: (value: T) => void;
  options: Array<{ value: T; label: string }>;
  ariaLabel?: string;
}) {
  return (
    <div
      className="flex gap-0.5 rounded-[10px] border border-line bg-panel-2 p-0.5"
      role="group"
      aria-label={ariaLabel}
    >
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
          className={cn(
            "h-7 min-w-0 flex-1 truncate rounded-[8px] px-2 text-[11.5px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 max-lg:h-9",
            value === option.value
              ? "bg-white/[0.09] text-fg shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]"
              : "text-muted hover:text-fg",
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

function Field({
  label,
  hint,
  error,
  right,
  children,
}: {
  label: string;
  hint?: string;
  error?: string;
  right?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div>
      <div className="mb-1 flex items-center justify-between gap-2">
        <span className="text-[10px] font-medium uppercase tracking-[0.09em] text-dim">
          {label}
        </span>
        {right}
      </div>
      {children}
      {error ? (
        <p role="alert" className="mt-1 text-[10.5px] leading-snug text-down">
          {error}
        </p>
      ) : hint ? (
        <p className="mt-1 text-[10.5px] leading-snug text-dim">{hint}</p>
      ) : null}
    </div>
  );
}

interface InitialFormState {
  type: AlertConditionType;
  direction: AlertDirection;
  levelInput: string;
  pctInput: string;
  indicator: "sma" | "ema" | "rsi";
  periodInput: string;
  extreme: "high" | "low";
  multipleInput: string;
  drawingId: string;
  reminderInput: string;
  reminderText: string;
  recurrence: AlertRecurrence;
  cooldownInput: string;
  selectedChannels: AlertChannel[];
}

/** Valores iniciales del formulario a partir de la alerta a editar o del activo actual. */
function computeInitialState(args: {
  initial: AlertRule | null;
  initialLevel: number | null;
  ruleSymbol: string;
  quotePrice: number | null;
  drawings: Drawing[];
  channels: AlertChannelSettings;
}): InitialFormState {
  const { initial, initialLevel, ruleSymbol, quotePrice, drawings, channels } = args;
  const drawingList = Array.isArray(drawings) ? drawings : [];
  const selectable = (channel: AlertChannel) => isSelectableChannel(channel, channels);
  if (initial) {
    const c = initial.condition;
    return {
      type: c.type,
      direction: c.direction ?? defaultDirectionForType(c.type),
      levelInput: isFiniteNumber(c.level) ? levelText(ruleSymbol, c.level) : "",
      pctInput: isFiniteNumber(c.pct) ? trimNumber(c.pct) : "3",
      indicator: c.indicator === "ema" || c.indicator === "rsi" ? c.indicator : "sma",
      periodInput: String(
        isFiniteNumber(c.period)
          ? Math.round(c.period)
          : c.indicator === "rsi"
            ? 14
            : 50,
      ),
      extreme: c.extreme === "low" ? "low" : "high",
      multipleInput: isFiniteNumber(c.multiple) ? trimNumber(c.multiple) : "2",
      drawingId:
        c.drawingId && drawingList.some((d) => d.id === c.drawingId)
          ? c.drawingId
          : "",
      reminderInput: isFiniteNumber(c.level) ? toDateTimeLocal(c.level) : "",
      reminderText: c.text ?? "",
      recurrence: initial.recurrence ?? "once",
      cooldownInput: String(
        isFiniteNumber(initial.cooldownSec)
          ? Math.max(0, Math.round(initial.cooldownSec))
          : DEFAULT_ALERT_COOLDOWN_SEC,
      ),
      selectedChannels: (Array.isArray(initial.channels) ? initial.channels : []).filter(
        selectable,
      ),
    };
  }
  const level =
    initialLevel != null && Number.isFinite(initialLevel) && initialLevel > 0
      ? initialLevel
      : null;
  return {
    type: "price_cross",
    direction: level != null && quotePrice != null && level < quotePrice ? "below" : "above",
    levelInput: level != null ? levelText(ruleSymbol, level) : "",
    pctInput: "3",
    indicator: "sma",
    periodInput: "50",
    extreme: "high",
    multipleInput: "2",
    drawingId: drawingList[0]?.id ?? "",
    reminderInput: "",
    reminderText: "",
    recurrence: "once",
    cooldownInput: String(DEFAULT_ALERT_COOLDOWN_SEC),
    selectedChannels: ["toast"],
  };
}

function AlertEditorForm({
  onOpenChange,
  symbol,
  name,
  price,
  drawings = [],
  channels,
  initial = null,
  initialLevel = null,
  onSave,
}: Omit<AlertEditorDialogProps, "open">) {
  const ruleSymbol = (initial?.symbol ?? symbol ?? "").trim().toUpperCase();
  const displayName =
    initial && initial.symbol.toUpperCase() !== symbol.toUpperCase()
      ? initial.symbol
      : name;
  const quotePrice =
    price != null && Number.isFinite(price) && price > 0 ? price : null;

  const [init] = React.useState<InitialFormState>(() =>
    computeInitialState({
      initial,
      initialLevel,
      ruleSymbol,
      quotePrice,
      drawings,
      channels,
    }),
  );
  const [type, setType] = React.useState<AlertConditionType>(init.type);
  const [direction, setDirection] = React.useState<AlertDirection>(init.direction);
  const [levelInput, setLevelInput] = React.useState(init.levelInput);
  const [pctInput, setPctInput] = React.useState(init.pctInput);
  const [indicator, setIndicator] = React.useState<"sma" | "ema" | "rsi">(init.indicator);
  const [periodInput, setPeriodInput] = React.useState(init.periodInput);
  const [extreme, setExtreme] = React.useState<"high" | "low">(init.extreme);
  const [multipleInput, setMultipleInput] = React.useState(init.multipleInput);
  const [drawingId, setDrawingId] = React.useState(init.drawingId);
  const [reminderInput, setReminderInput] = React.useState(init.reminderInput);
  const [reminderText, setReminderText] = React.useState(init.reminderText);
  const [recurrence, setRecurrence] = React.useState<AlertRecurrence>(init.recurrence);
  const [cooldownInput, setCooldownInput] = React.useState(init.cooldownInput);
  const [selectedChannels, setSelectedChannels] = React.useState<AlertChannel[]>(
    init.selectedChannels,
  );
  const [errors, setErrors] = React.useState<FormErrors>({});

  const changeType = (next: AlertConditionType) => {
    setType(next);
    setErrors({});
    setDirection(defaultDirectionForType(next));
    if (next === "indicator_cross" && indicator === "rsi" && !levelInput) {
      setLevelInput("70");
    }
  };

  const changeIndicator = (next: "sma" | "ema" | "rsi") => {
    setIndicator(next);
    setErrors({});
    if (next === "rsi") {
      if (periodInput === "50") setPeriodInput("14");
      if (!levelInput) setLevelInput("70");
    } else if (periodInput === "14") {
      setPeriodInput("50");
    }
  };

  const useCurrentPrice = () => {
    if (quotePrice == null) return;
    setLevelInput(levelText(ruleSymbol, quotePrice));
    setErrors((prev) => ({ ...prev, level: undefined }));
  };

  const toggleChannel = (channel: AlertChannel) => {
    if (!isSelectableChannel(channel, channels)) return;
    setSelectedChannels((prev) =>
      prev.includes(channel) ? prev.filter((c) => c !== channel) : [...prev, channel],
    );
    setErrors((prev) => ({ ...prev, channels: undefined }));
  };

  const selectedDrawing = React.useMemo(
    () => drawings.find((drawing) => drawing.id === drawingId) ?? null,
    [drawings, drawingId],
  );

  const previewCondition = React.useMemo<AlertCondition>(() => {
    const level = parseDecimal(levelInput);
    const pct = parseDecimal(pctInput);
    const period = parseDecimal(periodInput);
    const multiple = parseDecimal(multipleInput);
    const reminder = fromDateTimeLocal(reminderInput);
    switch (type) {
      case "price_cross":
        return { type, level, direction };
      case "percent_change":
        return { type, pct, direction };
      case "indicator_cross":
        return indicator === "rsi"
          ? { type, indicator, period, level, direction }
          : { type, indicator, period, direction };
      case "week52":
        return { type, extreme };
      case "volume_multiple":
        return { type, multiple };
      case "drawing_cross":
        return { type, drawingId: drawingId || null, direction };
      case "date_reminder":
        return { type, level: reminder, text: reminderText.trim() || null };
      default:
        return { type };
    }
  }, [
    type,
    direction,
    levelInput,
    pctInput,
    indicator,
    periodInput,
    extreme,
    multipleInput,
    drawingId,
    reminderInput,
    reminderText,
  ]);

  const previewText = React.useMemo(() => {
    const base = describeCondition(previewCondition, ruleSymbol);
    if (type === "drawing_cross" && selectedDrawing) {
      return `${base} · ${drawingLabel(selectedDrawing, ruleSymbol)}`;
    }
    return base;
  }, [previewCondition, ruleSymbol, type, selectedDrawing]);

  const submit = () => {
    const nextErrors: FormErrors = {};
    let condition: AlertCondition | null = null;

    const level = parseDecimal(levelInput);
    const pct = parseDecimal(pctInput);
    const periodNum = parseDecimal(periodInput);
    const multiple = parseDecimal(multipleInput);
    const reminderMs = fromDateTimeLocal(reminderInput);
    const cooldownNum = parseDecimal(cooldownInput);

    switch (type) {
      case "price_cross": {
        if (level == null || level <= 0) {
          nextErrors.level = "Introduce un nivel de precio mayor que 0.";
        } else {
          condition = { type, level, direction };
        }
        break;
      }
      case "percent_change": {
        if (pct == null || pct <= 0) {
          nextErrors.pct = "Introduce una variación mayor que 0.";
        } else {
          condition = { type, pct: Math.abs(pct), direction };
        }
        break;
      }
      case "indicator_cross": {
        if (
          periodNum == null ||
          !Number.isInteger(periodNum) ||
          periodNum < 2 ||
          periodNum > 200
        ) {
          nextErrors.period = "El periodo debe ser un número entero entre 2 y 200.";
        }
        if (indicator === "rsi") {
          if (level == null || level < 1 || level > 99) {
            nextErrors.level = "El nivel del RSI debe estar entre 1 y 99.";
          } else if (!nextErrors.period) {
            condition = { type, indicator: "rsi", period: periodNum, level, direction };
          }
        } else if (!nextErrors.period) {
          condition = { type, indicator, period: periodNum, direction };
        }
        break;
      }
      case "week52": {
        condition = { type, extreme: extreme === "low" ? "low" : "high" };
        break;
      }
      case "volume_multiple": {
        if (multiple == null || multiple <= 0) {
          nextErrors.multiple = "Introduce un múltiplo mayor que 0.";
        } else {
          condition = { type, multiple };
        }
        break;
      }
      case "drawing_cross": {
        const found = drawings.find((drawing) => drawing.id === drawingId);
        if (!drawingId || !found) {
          nextErrors.drawingId = "Selecciona un dibujo del gráfico.";
        } else if (drawingPriceAt(found, Date.now()) == null) {
          nextErrors.drawingId =
            "El dibujo seleccionado no define una línea con precio (necesita dos puntos o ser horizontal).";
        } else {
          condition = { type, drawingId, direction };
        }
        break;
      }
      case "date_reminder": {
        if (reminderMs == null) {
          nextErrors.reminder = "Elige una fecha y hora para el recordatorio.";
        } else {
          const unchanged =
            initial?.condition.type === "date_reminder" &&
            initial.condition.level === reminderMs;
          if (!unchanged && reminderMs <= Date.now()) {
            nextErrors.reminder = "La fecha y hora deben ser futuras.";
          } else {
            condition = { type, level: reminderMs, text: reminderText.trim() || null };
          }
        }
        break;
      }
      default:
        nextErrors.form = "Tipo de condición no válido.";
    }

    if (
      cooldownNum == null ||
      !Number.isInteger(cooldownNum) ||
      cooldownNum < 0 ||
      cooldownNum > 604800
    ) {
      nextErrors.cooldown =
        "Indica un enfriamiento entero entre 0 y 604800 segundos.";
    }

    const orderedChannels = ALERT_CHANNELS.filter((channel) =>
      selectedChannels.includes(channel),
    );
    if (orderedChannels.length === 0) {
      nextErrors.channels = "Selecciona al menos un canal de aviso.";
    }

    if (Object.keys(nextErrors).length > 0 || !condition) {
      setErrors(
        Object.keys(nextErrors).length > 0
          ? nextErrors
          : { form: "Revisa los campos de la alerta." },
      );
      return;
    }

    setErrors({});
    const finalCondition = condition;
    const cooldownSec = cooldownNum as number;
    const generatedName = describeCondition(finalCondition, ruleSymbol);
    const rule: AlertRule = initial
      ? {
          ...initial,
          symbol: ruleSymbol,
          name: generatedName,
          condition: finalCondition,
          recurrence,
          cooldownSec,
          channels: orderedChannels,
          // Al editar la condición la alerta queda rearmada (aunque ya se hubiera disparado).
          enabled: true,
          lastFiredKey: null,
          lastTriggeredAt: null,
        }
      : createAlertRule({
          symbol: ruleSymbol,
          name: generatedName,
          condition: finalCondition,
          channels: orderedChannels,
          recurrence,
          cooldownSec,
        });
    onSave(rule);
    onOpenChange(false);
  };

  const dirOptions = directionOptions(type, indicator);
  const telegramSelectable = isSelectableChannel("telegram", channels);
  const discordSelectable = isSelectableChannel("discord", channels);
  const drawingValue = drawings.some((drawing) => drawing.id === drawingId)
    ? drawingId
    : "";

  return (
    <>
      <DialogHeader className="border-b border-line pr-10">
          <DialogTitle>
            {initial ? "Editar alerta" : "Nueva alerta"}
            {ruleSymbol ? (
              <span className="num ml-1.5 rounded-full border border-line bg-white/[0.04] px-1.5 py-0.5 text-[10.5px] font-medium text-muted">
                {ruleSymbol}
              </span>
            ) : null}
          </DialogTitle>
          <DialogDescription className="truncate">
            {displayName || ruleSymbol}
            {" · "}
            <span className="num text-fg/80">
              {quotePrice != null ? formatQuotePrice(ruleSymbol, quotePrice) : "sin cotización"}
            </span>
          </DialogDescription>
        </DialogHeader>

        <form
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
          noValidate
        >
          <div className="max-h-[min(64vh,600px)] space-y-4 overflow-y-auto px-5 py-4 max-sm:px-4">
            {errors.form ? (
              <p
                role="alert"
                className="rounded-[9px] border border-down/25 bg-down/10 px-2.5 py-2 text-[11px] leading-snug text-down"
              >
                {errors.form}
              </p>
            ) : null}

            <Field label="Tipo de condición">
              <Select
                value={type}
                onValueChange={(value) => changeType(value as AlertConditionType)}
              >
                <SelectTrigger
                  aria-label="Tipo de condición"
                  className="h-9 w-full rounded-[10px] text-[12.5px]"
                >
                  <SelectValue placeholder="Elige una condición" />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(ALERT_TYPE_LABELS) as AlertConditionType[]).map(
                    (key) => (
                      <SelectItem key={key} value={key}>
                        {ALERT_TYPE_LABELS[key]}
                      </SelectItem>
                    ),
                  )}
                </SelectContent>
              </Select>
            </Field>

            {type === "price_cross" ? (
              <>
                <Field
                  label="Nivel de precio"
                  error={errors.level}
                  hint="Avisa cuando el precio cruce este nivel en la dirección elegida."
                  right={
                    <button
                      type="button"
                      onClick={useCurrentPrice}
                      disabled={quotePrice == null}
                      className="rounded px-0.5 py-0.5 text-[10px] normal-case tracking-normal text-muted underline-offset-2 transition-colors hover:text-fg hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 disabled:opacity-40 max-lg:px-1.5 max-lg:py-1.5"
                    >
                      Usar precio actual
                    </button>
                  }
                >
                  <Input
                    value={levelInput}
                    onChange={(event) => {
                      setLevelInput(sanitizeDecimal(event.target.value));
                      setErrors((prev) => ({ ...prev, level: undefined }));
                    }}
                    inputMode="decimal"
                    placeholder={
                      quotePrice != null ? formatQuotePrice(ruleSymbol, quotePrice) : "0.00"
                    }
                    autoComplete="off"
                    spellCheck={false}
                    aria-label="Nivel de precio"
                    aria-invalid={errors.level ? true : undefined}
                    className={cn(
                      "num h-9 text-[13px]",
                      errors.level ? "border-down/50" : undefined,
                    )}
                  />
                </Field>
                <Field label="Dirección del cruce">
                  <Segmented
                    ariaLabel="Dirección del cruce"
                    value={direction}
                    onChange={setDirection}
                    options={dirOptions}
                  />
                </Field>
              </>
            ) : null}

            {type === "percent_change" ? (
              <>
                <Field
                  label="Variación diaria (%)"
                  error={errors.pct}
                  hint="Porcentaje absoluto de cambio diario. «Sube» avisa al alcanzar la subida; «Cae», al alcanzar la bajada."
                >
                  <div className="relative">
                    <Input
                      value={pctInput}
                      onChange={(event) => {
                        setPctInput(sanitizeDecimal(event.target.value));
                        setErrors((prev) => ({ ...prev, pct: undefined }));
                      }}
                      inputMode="decimal"
                      placeholder="3"
                      autoComplete="off"
                      spellCheck={false}
                      aria-label="Variación diaria en porcentaje"
                      aria-invalid={errors.pct ? true : undefined}
                      className={cn(
                        "num h-9 pr-8 text-[13px]",
                        errors.pct ? "border-down/50" : undefined,
                      )}
                    />
                    <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[12px] text-dim">
                      %
                    </span>
                  </div>
                </Field>
                <Field label="Dirección">
                  <Segmented
                    ariaLabel="Dirección de la variación"
                    value={direction}
                    onChange={setDirection}
                    options={dirOptions}
                  />
                </Field>
              </>
            ) : null}

            {type === "indicator_cross" ? (
              <>
                <Field label="Indicador">
                  <Segmented
                    ariaLabel="Indicador"
                    value={indicator}
                    onChange={changeIndicator}
                    options={INDICATORS.map((value) => ({
                      value,
                      label: value === "sma" ? "SMA" : value === "ema" ? "EMA" : "RSI",
                    }))}
                  />
                </Field>
                <div className="grid grid-cols-2 gap-3">
                  <Field
                    label="Periodo"
                    error={errors.period}
                    hint={indicator === "rsi" ? "Entero, p. ej. 14." : "Entero, p. ej. 50 o 200."}
                  >
                    <Input
                      value={periodInput}
                      onChange={(event) => {
                        setPeriodInput(sanitizeInteger(event.target.value));
                        setErrors((prev) => ({ ...prev, period: undefined }));
                      }}
                      inputMode="numeric"
                      placeholder={indicator === "rsi" ? "14" : "50"}
                      autoComplete="off"
                      spellCheck={false}
                      aria-label="Periodo del indicador"
                      aria-invalid={errors.period ? true : undefined}
                      className={cn(
                        "num h-9 text-[13px]",
                        errors.period ? "border-down/50" : undefined,
                      )}
                    />
                  </Field>
                  {indicator === "rsi" ? (
                    <Field label="Nivel del RSI" error={errors.level}>
                      <Input
                        value={levelInput}
                        onChange={(event) => {
                          setLevelInput(sanitizeDecimal(event.target.value));
                          setErrors((prev) => ({ ...prev, level: undefined }));
                        }}
                        inputMode="decimal"
                        placeholder="70"
                        autoComplete="off"
                        spellCheck={false}
                        aria-label="Nivel del RSI"
                        aria-invalid={errors.level ? true : undefined}
                        className={cn(
                          "num h-9 text-[13px]",
                          errors.level ? "border-down/50" : undefined,
                        )}
                      />
                    </Field>
                  ) : (
                    <div className="flex items-end pb-1">
                      <p className="text-[10.5px] leading-snug text-dim">
                        Se usan cierres diarios; las velas se cargan automáticamente.
                      </p>
                    </div>
                  )}
                </div>
                <Field
                  label={indicator === "rsi" ? "Dirección del cruce del RSI" : "Dirección del cruce"}
                  hint={
                    indicator === "rsi"
                      ? "«Al alza» avisa cuando el RSI cruza el nivel de abajo arriba; «a la baja», al contrario."
                      : "El precio cruza la media móvil en la dirección elegida."
                  }
                >
                  <Segmented
                    ariaLabel="Dirección del indicador"
                    value={direction}
                    onChange={setDirection}
                    options={dirOptions}
                  />
                </Field>
              </>
            ) : null}

            {type === "week52" ? (
              <Field
                label="Extremo de 52 semanas"
                hint="Comprueba si el precio marca un nuevo máximo o mínimo frente a los extremos de las últimas 52 semanas."
              >
                <Segmented
                  ariaLabel="Extremo de 52 semanas"
                  value={extreme}
                  onChange={setExtreme}
                  options={[
                    { value: "high", label: "Nuevo máximo" },
                    { value: "low", label: "Nuevo mínimo" },
                  ]}
                />
              </Field>
            ) : null}

            {type === "volume_multiple" ? (
              <Field
                label="Múltiplo del volumen medio"
                error={errors.multiple}
                hint="Avisa cuando el volumen actual sea igual o mayor que este múltiplo del volumen medio diario (p. ej. 2 = el doble)."
              >
                <div className="relative">
                  <Input
                    value={multipleInput}
                    onChange={(event) => {
                      setMultipleInput(sanitizeDecimal(event.target.value));
                      setErrors((prev) => ({ ...prev, multiple: undefined }));
                    }}
                    inputMode="decimal"
                    placeholder="2"
                    autoComplete="off"
                    spellCheck={false}
                    aria-label="Múltiplo del volumen medio"
                    aria-invalid={errors.multiple ? true : undefined}
                    className={cn(
                      "num h-9 pr-8 text-[13px]",
                      errors.multiple ? "border-down/50" : undefined,
                    )}
                  />
                  <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[12px] text-dim">
                    ×
                  </span>
                </div>
              </Field>
            ) : null}

            {type === "drawing_cross" ? (
              <>
                {drawings.length === 0 ? (
                  <div className="rounded-[10px] border border-warn/25 bg-warn/10 px-3 py-2.5 text-[11.5px] leading-relaxed text-warn">
                    No hay dibujos en este gráfico. Dibuja una línea (horizontal,
                    tendencia, rayo…) para poder crear la alerta.
                  </div>
                ) : (
                  <Field
                    label="Línea dibujada"
                    error={errors.drawingId}
                    hint="El precio de la línea se calcula en el instante actual (las horizontales usan su nivel; las inclinadas interpolan o extrapolan por tiempo)."
                  >
                    <Select value={drawingValue} onValueChange={setDrawingId}>
                      <SelectTrigger
                        aria-label="Línea dibujada"
                        className="h-9 w-full rounded-[10px] text-[12.5px] [&>span]:min-w-0 [&>span]:truncate"
                      >
                        <SelectValue placeholder="Elige un dibujo" />
                      </SelectTrigger>
                      <SelectContent>
                        {drawings.map((drawing) => (
                          <SelectItem key={drawing.id} value={drawing.id}>
                            {drawingLabel(drawing, ruleSymbol)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                )}
                <Field label="Dirección del cruce">
                  <Segmented
                    ariaLabel="Dirección del cruce de la línea"
                    value={direction}
                    onChange={setDirection}
                    options={dirOptions}
                  />
                </Field>
              </>
            ) : null}

            {type === "date_reminder" ? (
              <>
                <Field
                  label="Fecha y hora"
                  error={errors.reminder}
                  hint="Hora local del equipo. El aviso se dispara cuando el reloj alcanza este instante."
                >
                  <Input
                    type="datetime-local"
                    value={reminderInput}
                    onChange={(event) => {
                      setReminderInput(event.target.value);
                      setErrors((prev) => ({ ...prev, reminder: undefined }));
                    }}
                    aria-label="Fecha y hora del recordatorio"
                    aria-invalid={errors.reminder ? true : undefined}
                    className={cn(
                      "num h-9 text-[12.5px] [color-scheme:dark]",
                      errors.reminder ? "border-down/50" : undefined,
                    )}
                  />
                </Field>
                <Field label="Mensaje (opcional)" hint="Se muestra en el aviso y en el historial.">
                  <Input
                    value={reminderText}
                    onChange={(event) => setReminderText(event.target.value.slice(0, 160))}
                    maxLength={160}
                    placeholder="p. ej. Revisar resultados"
                    autoComplete="off"
                    spellCheck={false}
                    aria-label="Mensaje del recordatorio"
                    className="h-9 text-[12.5px]"
                  />
                </Field>
              </>
            ) : null}

            <Field label="Recurrencia" hint={ALERT_RECURRENCE_HINTS[recurrence]}>
              <Segmented
                ariaLabel="Recurrencia"
                value={recurrence}
                onChange={setRecurrence}
                options={RECURRENCES.map((value) => ({
                  value,
                  label: ALERT_RECURRENCE_LABELS[value],
                }))}
              />
            </Field>

            {recurrence === "always" ? (
              <Field
                label="Enfriamiento (segundos)"
                error={errors.cooldown}
                hint="Tiempo mínimo entre avisos mientras la condición siga cumpliéndose."
              >
                <div className="relative">
                  <Input
                    value={cooldownInput}
                    onChange={(event) => {
                      setCooldownInput(sanitizeInteger(event.target.value));
                      setErrors((prev) => ({ ...prev, cooldown: undefined }));
                    }}
                    inputMode="numeric"
                    placeholder="60"
                    autoComplete="off"
                    spellCheck={false}
                    aria-label="Enfriamiento en segundos"
                    aria-invalid={errors.cooldown ? true : undefined}
                    className={cn(
                      "num h-9 pr-7 text-[13px]",
                      errors.cooldown ? "border-down/50" : undefined,
                    )}
                  />
                  <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[11px] text-dim">
                    s
                  </span>
                </div>
              </Field>
            ) : null}

            <Field
              label="Canales de aviso"
              error={errors.channels}
              hint={
                telegramSelectable && discordSelectable
                  ? "Solo se enviarán los canales marcados que además estén activos en «Canales de aviso»."
                  : "Telegram y Discord se habilitan cuando están activos y configurados en «Canales de aviso»."
              }
            >
              <div
                className="grid grid-cols-2 gap-1.5"
                role="group"
                aria-label="Canales de aviso de la alerta"
              >
                {ALERT_CHANNELS.map((channel) => {
                  const Icon = CHANNEL_ICONS[channel];
                  const selectable = isSelectableChannel(channel, channels);
                  const checked = selectable && selectedChannels.includes(channel);
                  return (
                    <button
                      key={channel}
                      type="button"
                      role="checkbox"
                      aria-checked={checked}
                      disabled={!selectable}
                      title={
                        selectable
                          ? `${ALERT_CHANNEL_LABELS[channel]}: ${
                              checked ? "activado" : "desactivado"
                            }`
                          : `Activa y configura ${ALERT_CHANNEL_LABELS[channel]} en «Canales de aviso».`
                      }
                      onClick={() => toggleChannel(channel)}
                      className={cn(
                        "flex items-center gap-2 rounded-[9px] border px-2 py-1.5 text-left text-[11.5px] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 max-lg:py-2.5",
                        checked
                          ? "border-brand/35 bg-brand/10 text-fg"
                          : "border-line bg-panel-2 text-muted hover:border-line-strong hover:text-fg",
                        !selectable && "cursor-not-allowed opacity-40",
                      )}
                    >
                      <span
                        className={cn(
                          "inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-[5px] border",
                          checked
                            ? "border-brand bg-brand text-[#03130A]"
                            : "border-line-strong bg-transparent",
                        )}
                      >
                        {checked ? <Check className="h-3 w-3" strokeWidth={3} /> : null}
                      </span>
                      <Icon className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{CHANNEL_SHORT_LABELS[channel]}</span>
                    </button>
                  );
                })}
              </div>
            </Field>

            <div className="rounded-[10px] border border-line bg-panel-2/70 px-3 py-2.5">
              <p className="text-[10px] font-medium uppercase tracking-[0.09em] text-dim">
                Vista previa
              </p>
              <p className="mt-1 text-[12px] leading-snug text-fg">{previewText}</p>
            </div>
          </div>

          <DialogFooter className="border-t border-line px-5 pb-4 pt-3 max-sm:px-4">
            <Button
              type="button"
              variant="ghost"
              onClick={() => onOpenChange(false)}
            >
              Cancelar
            </Button>
            <Button type="submit" variant="primary">
              {initial ? "Guardar cambios" : "Crear alerta"}
            </Button>
          </DialogFooter>
        </form>
    </>
  );
}

/**
 * Diálogo reutilizable para crear o editar una alerta. El formulario vive dentro
 * de `DialogContent` (que se desmonta al cerrar), así que cada apertura parte de
 * los valores de `initial`/`initialLevel` sin efectos de reinicio.
 */
export function AlertEditorDialog({
  open,
  onOpenChange,
  ...rest
}: AlertEditorDialogProps) {
  const formKey = rest.initial?.id ?? "new";
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[520px] p-0">
        {open ? (
          <AlertEditorForm key={formKey} onOpenChange={onOpenChange} {...rest} />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
