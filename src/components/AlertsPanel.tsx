import * as React from "react";
import {
  AppWindow,
  Bell,
  BellOff,
  BellPlus,
  ChartLine,
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  MessageCircle,
  Monitor,
  Pencil,
  Plus,
  Search,
  Send,
  ShieldCheck,
  Trash,
  Volume2,
  X,
} from "lucide-react";
import { AlertEditorDialog } from "@/components/AlertEditorDialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  ALERT_CHANNELS,
  ALERT_CHANNEL_LABELS,
  ALERT_RECURRENCE_LABELS,
  MAX_ALERTS,
  describeAlert,
  describeCondition,
  effectiveChannels,
  isChannelConfigured,
  sendAlertWebhook,
} from "@/lib/alerts";
import { formatDateTime, formatQuotePrice } from "@/lib/format";
import type {
  AlertChannel,
  AlertChannelSettings,
  AlertLogEntry,
  AlertRule,
  Drawing,
  ToastTone,
} from "@/lib/types";
import { cn } from "@/lib/utils";

export interface AlertsPanelProps {
  symbol: string;
  name: string;
  price: number | null;
  alerts: AlertRule[];
  log: AlertLogEntry[];
  channels: AlertChannelSettings;
  drawings: Drawing[];
  onChangeAlerts: (next: AlertRule[]) => void;
  onChangeChannels: (next: AlertChannelSettings) => void;
  onClearLog: () => void;
  onSelectSymbol: (symbol: string) => void;
  onOpenInChart?: (alert: AlertRule) => void;
  pushToast?: (tone: ToastTone, title: string, description?: string) => void;
}

const CHANNEL_ICONS: Record<AlertChannel, typeof Bell> = {
  toast: Bell,
  desktop: Monitor,
  sound: Volume2,
  title: AppWindow,
  telegram: Send,
  discord: MessageCircle,
};

const LOCAL_CHANNELS: Array<{
  key: "toast" | "desktop" | "sound" | "title";
  label: string;
  hint: string;
}> = [
  { key: "toast", label: "Toast", hint: "Aviso en pantalla" },
  { key: "desktop", label: "Escritorio", hint: "Notificación del sistema" },
  { key: "sound", label: "Sonido", hint: "Pitido breve" },
  { key: "title", label: "Título", hint: "Parpadeo del título de la ventana" },
];

// Referencias estables para los respaldos cuando falta alguna prop.
const EMPTY_ALERTS: AlertRule[] = [];
const EMPTY_LOG: AlertLogEntry[] = [];
const EMPTY_DRAWINGS: Drawing[] = [];

/** Hora relativa compacta en español; a partir de una semana, fecha y hora. */
function relativeTime(at: number, now: number): string {
  if (!Number.isFinite(at)) return "";
  const diff = Math.max(0, now - at);
  if (diff < 45_000) return "ahora mismo";
  const minutes = Math.round(diff / 60_000);
  if (minutes < 60) return `hace ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `hace ${hours} h`;
  const days = Math.round(hours / 24);
  if (days <= 7) return `hace ${days} d`;
  return formatDateTime(at);
}

function Toggle({
  checked,
  onChange,
  label,
  disabled = false,
  size = "md",
}: {
  checked: boolean;
  onChange: () => void;
  label: string;
  disabled?: boolean;
  size?: "sm" | "md";
}) {
  const small = size === "sm";
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onChange}
      className={cn(
        "relative inline-flex shrink-0 items-center rounded-full border transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 disabled:cursor-not-allowed disabled:opacity-40",
        small ? "h-4 w-7" : "h-5 w-9",
        checked
          ? "border-brand/50 bg-brand/30"
          : "border-line-strong bg-white/[0.04] hover:bg-white/[0.08]",
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "inline-block rounded-full shadow-sm transition-[transform,background-color] duration-150",
          small ? "h-3 w-3" : "h-3.5 w-3.5",
          checked ? "bg-fg" : "bg-muted",
          checked ? (small ? "translate-x-[13px]" : "translate-x-[18px]") : "translate-x-[3px]",
        )}
      />
    </button>
  );
}

export function AlertsPanel({
  symbol,
  name,
  price,
  alerts,
  log,
  channels,
  drawings,
  onChangeAlerts,
  onChangeChannels,
  onClearLog,
  onSelectSymbol,
  onOpenInChart,
  pushToast,
}: AlertsPanelProps) {
  const [query, setQuery] = React.useState("");
  const [editorOpen, setEditorOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<AlertRule | null>(null);
  const [channelsOpen, setChannelsOpen] = React.useState(false);
  const [showTelegram, setShowTelegram] = React.useState(false);
  const [showDiscord, setShowDiscord] = React.useState(false);
  const [testing, setTesting] = React.useState<"telegram" | "discord" | null>(null);
  const [testState, setTestState] = React.useState<{
    channel: "telegram" | "discord";
    ok: boolean;
    message: string;
  } | null>(null);

  const [now, setNow] = React.useState<number>(() => Date.now());

  // Refresca las horas relativas del historial y de los últimos disparos.
  React.useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const safeAlerts = Array.isArray(alerts) ? alerts : EMPTY_ALERTS;
  const safeLog = Array.isArray(log) ? log : EMPTY_LOG;
  const safeDrawings = (Array.isArray(drawings) ? drawings : EMPTY_DRAWINGS).filter(
    (drawing) => !drawing.pane,
  );
  const activeCount = safeAlerts.filter((alert) => alert.enabled).length;
  const atLimit = safeAlerts.length >= MAX_ALERTS;

  const trimmedQuery = query.trim().toLowerCase();
  const sortedAlerts = React.useMemo(() => {
    const filtered = safeAlerts.filter((alert) => {
      if (!trimmedQuery) return true;
      const haystack = [
        alert.symbol,
        alert.name,
        describeAlert(alert),
        describeCondition(alert.condition, alert.symbol),
        alert.condition.type,
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(trimmedQuery);
    });
    return [...filtered].sort((a, b) => {
      if (a.enabled !== b.enabled) return a.enabled ? -1 : 1;
      return (b.createdAt ?? 0) - (a.createdAt ?? 0);
    });
  }, [safeAlerts, trimmedQuery]);

  const recentLog = React.useMemo(
    () => [...safeLog].sort((a, b) => b.at - a.at).slice(0, 30),
    [safeLog],
  );

  const updateChannels = (patch: Partial<AlertChannelSettings>) => {
    onChangeChannels({ ...channels, ...patch });
  };

  const openNew = () => {
    if (atLimit) {
      pushToast?.(
        "error",
        "Límite de alertas alcanzado",
        `Solo se pueden guardar ${MAX_ALERTS} alertas.`,
      );
      return;
    }
    setEditing(null);
    setEditorOpen(true);
  };

  const openEdit = (alert: AlertRule) => {
    setEditing(alert);
    setEditorOpen(true);
  };

  const handleEditorOpenChange = (open: boolean) => {
    setEditorOpen(open);
    if (!open) setEditing(null);
  };

  const handleSave = (rule: AlertRule) => {
    const exists = safeAlerts.some((alert) => alert.id === rule.id);
    if (exists) {
      onChangeAlerts(safeAlerts.map((alert) => (alert.id === rule.id ? rule : alert)));
      pushToast?.("success", "Alerta actualizada", describeAlert(rule));
      return;
    }
    if (safeAlerts.length >= MAX_ALERTS) {
      pushToast?.(
        "error",
        "Límite de alertas alcanzado",
        `Solo se pueden guardar ${MAX_ALERTS} alertas.`,
      );
      return;
    }
    onChangeAlerts([...safeAlerts, rule]);
    pushToast?.("success", "Alerta creada", describeAlert(rule));
  };

  const toggleAlert = (alert: AlertRule) => {
    if (alert.enabled) {
      onChangeAlerts(
        safeAlerts.map((item) =>
          item.id === alert.id ? { ...item, enabled: false } : item,
        ),
      );
      return;
    }
    // Al reactivar una alerta "una vez" se limpia su último disparo para que
    // pueda volver a dispararse (también los recordatorios ya vencidos).
    const reactivated: AlertRule =
      alert.recurrence === "once"
        ? { ...alert, enabled: true, lastTriggeredAt: null, lastFiredKey: null }
        : { ...alert, enabled: true };
    onChangeAlerts(
      safeAlerts.map((item) => (item.id === alert.id ? reactivated : item)),
    );
  };

  const deleteAlert = (alert: AlertRule) => {
    onChangeAlerts(safeAlerts.filter((item) => item.id !== alert.id));
    pushToast?.("info", "Alerta eliminada", describeAlert(alert));
  };

  const handleTest = async (channel: "telegram" | "discord") => {
    if (testing) return;
    const label = channel === "telegram" ? "Telegram" : "Discord";
    setTesting(channel);
    setTestState(null);
    const text = `WATATRADING · Alerta de prueba (${new Date().toLocaleString("es-ES")})`;
    const result = await sendAlertWebhook(channel, text, channels);
    setTesting(null);
    if (result.ok) {
      setTestState({
        channel,
        ok: true,
        message: "Mensaje de prueba enviado.",
      });
      pushToast?.("success", `${label}: mensaje de prueba enviado`);
    } else {
      const message = result.error ?? "No se pudo enviar el mensaje de prueba.";
      setTestState({ channel, ok: false, message });
      pushToast?.("error", `No se pudo enviar la prueba a ${label}`, message);
    }
  };

  const configuredChannels = ALERT_CHANNELS.filter((channel) =>
    isChannelConfigured(channel, channels),
  ).length;
  const canTestTelegram =
    channels.telegramToken.trim() !== "" && channels.telegramChatId.trim() !== "";
  const canTestDiscord = channels.discordWebhookUrl.trim() !== "";

  const renderAlert = (alert: AlertRule) => {
    const active = alert.enabled;
    const effChannels = effectiveChannels(alert.channels, channels);
    const conditionText = describeCondition(alert.condition, alert.symbol);
    const title = describeAlert(alert);
    const last = alert.lastTriggeredAt;
    const inactiveLabel =
      alert.recurrence === "once" && last != null ? "Disparada" : "Desactivada";
    return (
      <div
        key={alert.id}
        className={cn(
          "rounded-[10px] border p-2.5 transition-colors",
          active
            ? "border-line bg-panel-2/80"
            : "border-line/60 bg-panel-2/35 opacity-85",
        )}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => onSelectSymbol(alert.symbol)}
                title={`Ir a ${alert.symbol}`}
                className="num rounded-full border border-line bg-white/[0.04] px-1.5 py-0.5 text-[10px] font-medium text-fg/90 transition-colors hover:border-line-strong hover:bg-white/[0.08] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20"
              >
                {alert.symbol}
              </button>
              <span
                className={cn(
                  "rounded-full border px-1.5 py-0.5 text-[9.5px] font-medium leading-none",
                  active
                    ? "border-brand/30 bg-brand/10 text-brand"
                    : "border-line bg-white/[0.03] text-dim",
                )}
              >
                {active ? "Activa" : inactiveLabel}
              </span>
            </div>

            <p className="mt-1.5 text-[12px] font-medium leading-snug text-fg [overflow-wrap:anywhere]">
              {title}
            </p>
            {title !== conditionText ? (
              <p className="mt-0.5 text-[10.5px] leading-snug text-muted [overflow-wrap:anywhere]">
                {conditionText}
              </p>
            ) : null}

            <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-dim">
              <span>
                {ALERT_RECURRENCE_LABELS[alert.recurrence]}
                {alert.recurrence === "always" ? ` · ${alert.cooldownSec} s` : ""}
              </span>
              {alert.triggerCount > 0 ? (
                <span className="num">{alert.triggerCount}×</span>
              ) : null}
              {last != null ? (
                <span title={formatDateTime(last)}>{relativeTime(last, now)}</span>
              ) : null}
            </div>

            <div className="mt-1.5 flex flex-wrap items-center gap-1">
              {(Array.isArray(alert.channels) ? alert.channels : []).map((channel) => {
                const Icon = CHANNEL_ICONS[channel] ?? Bell;
                const enabledChannel = effChannels.includes(channel);
                return (
                  <span
                    key={channel}
                    title={`${ALERT_CHANNEL_LABELS[channel]}${
                      enabledChannel ? "" : " (inactivo en la configuración global)"
                    }`}
                    aria-label={`${ALERT_CHANNEL_LABELS[channel]}${
                      enabledChannel ? "" : " (inactivo)"
                    }`}
                    className={cn(
                      "inline-flex h-5 w-5 items-center justify-center rounded-[6px] border",
                      enabledChannel
                        ? "border-line bg-white/[0.04] text-muted"
                        : "border-line/50 bg-transparent text-dim/50",
                    )}
                  >
                    <Icon className="h-3 w-3" />
                  </span>
                );
              })}
            </div>
          </div>

          <div className="flex shrink-0 flex-col items-end gap-1.5">
            <Toggle
              checked={active}
              onChange={() => toggleAlert(alert)}
              label={active ? "Desactivar alerta" : "Activar alerta"}
              size="sm"
            />
            <div className="flex items-center gap-0.5">
              {onOpenInChart ? (
                <button
                  type="button"
                  onClick={() => onOpenInChart(alert)}
                  aria-label="Ver en gráfico"
                  title="Ver en gráfico"
                  className="inline-flex h-6 w-6 items-center justify-center rounded-[7px] text-muted transition-colors hover:bg-white/[0.06] hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20"
                >
                  <ChartLine className="h-3.5 w-3.5" />
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => openEdit(alert)}
                aria-label="Editar alerta"
                title="Editar"
                className="inline-flex h-6 w-6 items-center justify-center rounded-[7px] text-muted transition-colors hover:bg-white/[0.06] hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20"
              >
                <Pencil className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => deleteAlert(alert)}
                aria-label="Borrar alerta"
                title="Borrar"
                className="inline-flex h-6 w-6 items-center justify-center rounded-[7px] text-muted transition-colors hover:bg-down/10 hover:text-down focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20"
              >
                <Trash className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  };

  return (
    <aside className="panel flex h-full min-h-0 w-full flex-col overflow-hidden">
      <div className="shrink-0 px-3 pb-2 pt-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h2 className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-muted">
              <Bell className="h-3.5 w-3.5" />
              Alertas
            </h2>
            <span
              className={cn(
                "num rounded-full border px-1.5 py-px text-[9.5px]",
                atLimit
                  ? "border-warn/30 bg-warn/10 text-warn"
                  : "border-line bg-white/[0.03] text-dim",
              )}
              title="Alertas guardadas / máximo"
            >
              {safeAlerts.length} / {MAX_ALERTS}
            </span>
          </div>
          <span className="num text-[10px] text-dim">{activeCount} activas</span>
        </div>

        <Button
          type="button"
          variant="primary"
          size="sm"
          className="mt-2.5 w-full"
          onClick={openNew}
          disabled={atLimit}
          title={
            atLimit
              ? `Límite de ${MAX_ALERTS} alertas alcanzado`
              : "Crear una alerta para el activo actual"
          }
        >
          <BellPlus className="h-3.5 w-3.5" />
          Nueva alerta
        </Button>

        {safeAlerts.length > 0 ? (
          <div className="relative mt-2">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-dim" />
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape") setQuery("");
              }}
              placeholder="Filtrar alertas…"
              aria-label="Filtrar alertas"
              className="h-8 rounded-[9px] pl-8 pr-7 text-[12px]"
              spellCheck={false}
              autoComplete="off"
            />
            {query ? (
              <button
                type="button"
                onClick={() => setQuery("")}
                aria-label="Limpiar filtro de alertas"
                className="absolute right-1.5 top-1/2 inline-flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-[6px] text-muted transition-colors hover:bg-white/[0.06] hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20"
              >
                <X className="h-3 w-3" />
              </button>
            ) : null}
          </div>
        ) : null}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-4">
        {safeAlerts.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-1.5 rounded-[10px] border border-dashed border-line px-4 py-8 text-center">
            <BellOff className="h-5 w-5 text-dim" />
            <p className="text-[12px] text-muted">Sin alertas configuradas</p>
            <p className="text-[10.5px] leading-relaxed text-dim">
              Crea una alerta para recibir un aviso cuando el precio cruce un
              nivel, se mueva un indicador, cambie el volumen o llegue una fecha.
            </p>
            <Button
              type="button"
              size="sm"
              variant="default"
              className="mt-1.5"
              onClick={openNew}
            >
              <Plus className="h-3 w-3" />
              Nueva alerta
            </Button>
          </div>
        ) : sortedAlerts.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-1.5 rounded-[10px] border border-dashed border-line px-4 py-8 text-center">
            <Search className="h-5 w-5 text-dim" />
            <p className="text-[12px] text-muted">
              Sin resultados para <span className="text-fg">«{query.trim()}»</span>
            </p>
            <p className="text-[10.5px] leading-relaxed text-dim">
              Prueba con el símbolo, el tipo de condición o parte de la descripción.
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-1.5">
            {sortedAlerts.map((alert) => renderAlert(alert))}
          </div>
        )}

        <section className="mt-4">
          <div className="flex items-center justify-between gap-2 px-1">
            <h3 className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-muted">
              Historial
              <span className="num rounded-full border border-line bg-white/[0.03] px-1.5 py-px text-[9.5px] font-normal tracking-normal text-dim">
                {safeLog.length}
              </span>
            </h3>
            <button
              type="button"
              onClick={onClearLog}
              disabled={safeLog.length === 0}
              className="rounded-[7px] px-1.5 py-0.5 text-[10.5px] text-muted transition-colors hover:bg-white/[0.05] hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-muted"
            >
              Limpiar
            </button>
          </div>
          {recentLog.length === 0 ? (
            <p className="mt-2 rounded-[10px] border border-dashed border-line px-3 py-4 text-center text-[10.5px] leading-relaxed text-dim">
              Aún no hay avisos. Aquí aparecerán las alertas cuando se disparen.
            </p>
          ) : (
            <div className="mt-2 flex flex-col gap-1">
              {recentLog.map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  onClick={() => onSelectSymbol(entry.symbol)}
                  title={entry.detail || entry.title}
                  className="flex w-full items-start gap-2 rounded-[9px] border border-line/70 bg-panel-2/40 px-2.5 py-1.5 text-left transition-colors hover:border-line-strong hover:bg-white/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20"
                >
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className="num truncate text-[10.5px] font-medium text-fg/90">
                        {entry.symbol}
                      </span>
                      <span className="shrink-0 text-[9.5px] text-dim">
                        {relativeTime(entry.at, now)}
                      </span>
                    </span>
                    <span className="mt-0.5 line-clamp-2 block text-[10.5px] leading-snug text-muted">
                      {entry.title}
                    </span>
                  </span>
                  {entry.price != null ? (
                    <span className="num mt-0.5 shrink-0 text-[10.5px] text-fg/80">
                      {formatQuotePrice(entry.symbol, entry.price)}
                    </span>
                  ) : null}
                </button>
              ))}
            </div>
          )}
          {safeLog.length > recentLog.length ? (
            <p className="mt-1.5 px-1 text-[10px] text-dim">
              Mostrando los últimos {recentLog.length} de {safeLog.length} avisos.
            </p>
          ) : null}
        </section>

        <section className="mt-4">
          <button
            type="button"
            onClick={() => setChannelsOpen((open) => !open)}
            aria-expanded={channelsOpen}
            className="flex w-full items-center justify-between gap-2 rounded-[8px] px-1 py-1 text-left transition-colors hover:bg-white/[0.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20"
          >
            <span className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-muted">
              Canales de aviso
              <span className="num rounded-full border border-line bg-white/[0.03] px-1.5 py-px text-[9.5px] font-normal tracking-normal text-dim">
                {configuredChannels} activos
              </span>
            </span>
            {channelsOpen ? (
              <ChevronDown className="h-3.5 w-3.5 text-muted" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5 text-muted" />
            )}
          </button>

          {channelsOpen ? (
            <div className="mt-2 space-y-2.5">
              <div className="grid grid-cols-2 gap-1.5">
                {LOCAL_CHANNELS.map((item) => {
                  const Icon = CHANNEL_ICONS[item.key];
                  return (
                    <div
                      key={item.key}
                      title={item.hint}
                      className="flex items-center justify-between gap-2 rounded-[9px] border border-line bg-panel-2/60 px-2 py-1.5"
                    >
                      <span className="flex min-w-0 items-center gap-1.5">
                        <Icon className="h-3.5 w-3.5 shrink-0 text-muted" />
                        <span className="truncate text-[11px] text-fg/90">
                          {item.label}
                        </span>
                      </span>
                      <Toggle
                        checked={channels[item.key] === true}
                        onChange={() =>
                          updateChannels({ [item.key]: !channels[item.key] })
                        }
                        label={`${item.label}: ${item.hint}`}
                        size="sm"
                      />
                    </div>
                  );
                })}
              </div>

              <div className="rounded-[10px] border border-line bg-panel-2/60 p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5">
                    <Send className="h-3.5 w-3.5 text-muted" />
                    <span className="text-[11.5px] font-medium text-fg">Telegram</span>
                  </span>
                  <Toggle
                    checked={channels.telegramEnabled === true}
                    onChange={() =>
                      updateChannels({ telegramEnabled: !channels.telegramEnabled })
                    }
                    label="Activar avisos por Telegram"
                    size="sm"
                  />
                </div>
                <div className="mt-2 space-y-1.5">
                  <div className="relative">
                    <Input
                      type={showTelegram ? "text" : "password"}
                      value={channels.telegramToken}
                      onChange={(event) =>
                        updateChannels({ telegramToken: event.target.value })
                      }
                      placeholder="Token del bot"
                      aria-label="Token del bot de Telegram"
                      autoComplete="off"
                      spellCheck={false}
                      className="num h-8 rounded-[8px] pr-8 text-[11.5px]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowTelegram((value) => !value)}
                      aria-label={showTelegram ? "Ocultar token" : "Mostrar token"}
                      title={showTelegram ? "Ocultar token" : "Mostrar token"}
                      className="absolute right-1.5 top-1/2 inline-flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-[6px] text-muted transition-colors hover:bg-white/[0.06] hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20"
                    >
                      {showTelegram ? (
                        <EyeOff className="h-3.5 w-3.5" />
                      ) : (
                        <Eye className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                  <Input
                    value={channels.telegramChatId}
                    onChange={(event) =>
                      updateChannels({ telegramChatId: event.target.value })
                    }
                    placeholder="Chat ID"
                    aria-label="Chat ID de Telegram"
                    autoComplete="off"
                    spellCheck={false}
                    className="num h-8 rounded-[8px] text-[11.5px]"
                  />
                  <div className="flex items-center justify-between gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="default"
                      disabled={!canTestTelegram || testing !== null}
                      title={
                        canTestTelegram
                          ? "Enviar un mensaje de prueba por Telegram"
                          : "Introduce el token y el chat ID"
                      }
                      onClick={() => void handleTest("telegram")}
                    >
                      {testing === "telegram" ? "Enviando…" : "Probar"}
                    </Button>
                    {testState?.channel === "telegram" ? (
                      <span
                        className={cn(
                          "min-w-0 flex-1 text-right text-[10.5px] leading-snug",
                          testState.ok ? "text-up" : "text-down",
                        )}
                      >
                        {testState.message}
                      </span>
                    ) : (
                      <span className="text-[10px] text-dim">Token y chat ID del bot</span>
                    )}
                  </div>
                </div>
              </div>

              <div className="rounded-[10px] border border-line bg-panel-2/60 p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5">
                    <MessageCircle className="h-3.5 w-3.5 text-muted" />
                    <span className="text-[11.5px] font-medium text-fg">Discord</span>
                  </span>
                  <Toggle
                    checked={channels.discordEnabled === true}
                    onChange={() =>
                      updateChannels({ discordEnabled: !channels.discordEnabled })
                    }
                    label="Activar avisos por Discord"
                    size="sm"
                  />
                </div>
                <div className="mt-2 space-y-1.5">
                  <div className="relative">
                    <Input
                      type={showDiscord ? "text" : "password"}
                      value={channels.discordWebhookUrl}
                      onChange={(event) =>
                        updateChannels({ discordWebhookUrl: event.target.value })
                      }
                      placeholder="URL del webhook"
                      aria-label="URL del webhook de Discord"
                      autoComplete="off"
                      spellCheck={false}
                      className="num h-8 rounded-[8px] pr-8 text-[11.5px]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowDiscord((value) => !value)}
                      aria-label={
                        showDiscord ? "Ocultar URL del webhook" : "Mostrar URL del webhook"
                      }
                      title={showDiscord ? "Ocultar URL" : "Mostrar URL"}
                      className="absolute right-1.5 top-1/2 inline-flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-[6px] text-muted transition-colors hover:bg-white/[0.06] hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20"
                    >
                      {showDiscord ? (
                        <EyeOff className="h-3.5 w-3.5" />
                      ) : (
                        <Eye className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="default"
                      disabled={!canTestDiscord || testing !== null}
                      title={
                        canTestDiscord
                          ? "Enviar un mensaje de prueba por Discord"
                          : "Introduce la URL del webhook"
                      }
                      onClick={() => void handleTest("discord")}
                    >
                      {testing === "discord" ? "Enviando…" : "Probar"}
                    </Button>
                    {testState?.channel === "discord" ? (
                      <span
                        className={cn(
                          "min-w-0 flex-1 text-right text-[10.5px] leading-snug",
                          testState.ok ? "text-up" : "text-down",
                        )}
                      >
                        {testState.message}
                      </span>
                    ) : (
                      <span className="text-[10px] text-dim">Webhook del canal</span>
                    )}
                  </div>
                </div>
              </div>

              <p className="flex items-start gap-1.5 px-1 text-[10px] leading-relaxed text-dim">
                <ShieldCheck className="mt-px h-3 w-3 shrink-0" />
                Las credenciales se guardan solo en este equipo (userdata.json).
              </p>
            </div>
          ) : null}
        </section>
      </div>

      <AlertEditorDialog
        open={editorOpen}
        onOpenChange={handleEditorOpenChange}
        symbol={symbol}
        name={name}
        price={price}
        drawings={safeDrawings}
        channels={channels}
        initial={editing}
        onSave={handleSave}
      />
    </aside>
  );
}
