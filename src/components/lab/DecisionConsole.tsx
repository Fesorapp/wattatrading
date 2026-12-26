/**
 * Consola de Decisiones: eventos del run hasta la vela actual, con las reglas
 * de la plantilla fijas arriba. El evento más reciente va primero.
 */
import * as React from "react";
import {
  Ban,
  ChevronDown,
  ChevronRight,
  Flag,
  ListChecks,
  LogIn,
  LogOut,
  OctagonX,
  PauseCircle,
  ShieldAlert,
  TrendingDown,
  TrendingUp,
  Zap,
} from "lucide-react";
import type { LabEvent, LabRun } from "@/lib/lab/engine/types";
import type { LabTemplate } from "@/lib/lab/templates";
import {
  describeLabEvent,
  eventsAtBar,
  eventsUpToBar,
  formatLabHour,
  formatLabInteger,
  formatLabNumber,
  formatLotSize,
  type LabEventDescription,
  type LabEventTone,
} from "@/lib/lab/replay";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const MAX_VISIBLE_EVENTS = 150;

const TONE_ICON: Record<LabEventTone, string> = {
  up: "border-up/25 bg-up/10 text-up",
  down: "border-down/25 bg-down/10 text-down",
  warn: "border-[#F59E0B]/25 bg-[#F59E0B]/10 text-[#FBBF24]",
  brand: "border-[#22D3EE]/25 bg-[#22D3EE]/10 text-[#8BE9FD]",
  neutral: "border-line bg-white/[0.04] text-muted",
};

const TONE_CARD: Record<LabEventTone, string> = {
  up: "border-up/20",
  down: "border-down/20",
  warn: "border-[#F59E0B]/20",
  brand: "border-[#22D3EE]/20",
  neutral: "border-line",
};

function renderEventIcon(description: LabEventDescription): React.ReactElement {
  const className = "h-3.5 w-3.5";
  switch (description.kind) {
    case "signal":
      return <Zap className={className} />;
    case "entry":
      return <LogIn className={className} />;
    case "exit":
      if (
        description.detail === "safety_stop" ||
        description.detail === "stop" ||
        description.detail === "liquidation"
      ) {
        return <ShieldAlert className={className} />;
      }
      if (description.detail === "trail") return <TrendingDown className={className} />;
      if (description.detail === "end" || description.detail === "target") {
        return <Flag className={className} />;
      }
      return <LogOut className={className} />;
    case "blocked":
      return <Ban className={className} />;
    case "cooldown":
      return <PauseCircle className={className} />;
    case "halt":
      return <OctagonX className={className} />;
    case "end":
      return <Flag className={className} />;
  }
}

const EventCard = React.memo(function EventCard({
  event,
  rules,
  execution,
  current,
  onSeekEvent,
}: {
  event: LabEvent;
  rules: LabTemplate["rules"];
  execution?: LabTemplate["execution"];
  current: boolean;
  onSeekEvent?: (barIndex: number) => void;
}) {
  const description = describeLabEvent(
    event,
    rules,
    execution ? { forex: execution.forex } : undefined,
  );
  const content = (
    <>
      <span
        className={cn(
          "mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[7px] border",
          TONE_ICON[description.tone],
        )}
        aria-hidden="true"
      >
        {renderEventIcon(description)}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="truncate text-[11.5px] font-semibold text-fg/95">
            {description.title}
          </h3>
          <span className="num shrink-0 text-[10px] text-dim">
            #{formatLabInteger(event.bar + 1)} · {formatLabHour(event.time)}
          </span>
        </div>
        <p className="mt-0.5 text-[11.5px] leading-snug text-muted">
          {description.text}
        </p>
        {description.kind === "entry" && event.kind === "entry" ? (
          <p className="num mt-1 text-[10.5px] text-dim">
            {execution?.forex
              ? `${formatLotSize(event.qty, execution.forex)} · nocional ${formatLabNumber(event.qty, 0)} USD`
              : `Cantidad ${event.qty.toLocaleString("es-ES", { maximumFractionDigits: 6 })}`}{" "}
            · comisión{" "}
            {event.fee.toLocaleString("es-ES", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} $
          </p>
        ) : null}
      </div>
    </>
  );

  const cardClass = cn(
    "flex w-full gap-2 rounded-[10px] border bg-white/[0.025] px-2.5 py-2 text-left transition-colors duration-150",
    TONE_CARD[description.tone],
    current && "bg-white/[0.055] ring-1 ring-white/15",
  );

  if (onSeekEvent) {
    return (
      <button
        type="button"
        onClick={() => onSeekEvent(event.bar)}
        title={`Ir a la vela #${formatLabInteger(event.bar + 1)}`}
        className={cn(
          cardClass,
          "cursor-pointer hover:border-line-strong hover:bg-white/[0.055] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/25",
        )}
      >
        {content}
      </button>
    );
  }

  return <article className={cardClass}>{content}</article>;
});

function RuleRow({
  label,
  text,
  icon: Icon,
  tone,
}: {
  label: string;
  text: string;
  icon: React.ComponentType<{ className?: string }>;
  tone: LabEventTone;
}) {
  return (
    <div className="flex items-start gap-2 rounded-[8px] border border-line bg-white/[0.02] px-2 py-1.5">
      <span
        className={cn(
          "mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-[6px] border",
          TONE_ICON[tone],
        )}
        aria-hidden="true"
      >
        <Icon className="h-3 w-3" />
      </span>
      <div className="min-w-0">
        <span className="text-[9.5px] font-semibold uppercase tracking-[0.12em] text-muted">
          {label}
        </span>
        <p className="text-[11px] leading-snug text-fg/85">{text}</p>
      </div>
    </div>
  );
}

export interface DecisionConsoleProps {
  run: Pick<LabRun, "events">;
  cursor: number;
  rules: LabTemplate["rules"];
  execution?: LabTemplate["execution"];
  onSeekEvent?: (barIndex: number) => void;
}

export function DecisionConsole({
  run,
  cursor,
  rules,
  execution,
  onSeekEvent,
}: DecisionConsoleProps) {
  const [rulesOpen, setRulesOpen] = React.useState(() =>
    typeof window !== "undefined" ? window.innerHeight >= 860 && window.innerWidth >= 1100 : false,
  );
  const [expandedRun, setExpandedRun] = React.useState<Pick<LabRun, "events"> | null>(null);
  const showAll = expandedRun === run;

  const currentBar = Math.max(0, cursor - 1);
  const events = React.useMemo(() => eventsUpToBar(run, currentBar), [run, currentBar]);
  const currentCount = React.useMemo(() => eventsAtBar(run, currentBar).length, [run, currentBar]);
  const newestFirst = React.useMemo(
    () => events.map((event, index) => ({ event, index })).reverse(),
    [events],
  );
  const isTruncated = !showAll && newestFirst.length > MAX_VISIBLE_EVENTS;
  const visibleEvents = React.useMemo(
    () => (isTruncated ? newestFirst.slice(0, MAX_VISIBLE_EVENTS) : newestFirst),
    [isTruncated, newestFirst],
  );

  return (
    <section className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-[12px] border border-line bg-panel">
      <header className="flex shrink-0 items-center justify-between gap-2 border-b border-line px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <ListChecks className="h-3.5 w-3.5 shrink-0 text-muted" />
          <h2 className="truncate text-[12px] font-semibold text-fg">Consola de decisiones</h2>
        </div>
        <span className="shrink-0 text-[10.5px] text-muted">
          <span className="num">{formatLabInteger(events.length)}</span> evento(s) hasta la vela{" "}
          <span className="num">{formatLabInteger(cursor)}</span>
        </span>
      </header>

      <div className="shrink-0 border-b border-line">
        <button
          type="button"
          aria-expanded={rulesOpen}
          onClick={() => setRulesOpen((prev) => !prev)}
          className="flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left text-[11px] font-medium text-muted transition-colors duration-150 hover:bg-white/[0.03] hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20"
        >
          <span className="flex items-center gap-1.5">
            {rulesOpen ? (
              <ChevronDown className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5 shrink-0" />
            )}
            <span>Reglas de la estrategia</span>
          </span>
          <span className="text-[10px] text-dim">
            {rulesOpen ? "Ocultar" : "Entrada · Salida · Stop"}
          </span>
        </button>
        {rulesOpen ? (
          <div className="flex flex-col gap-1.5 px-3 pb-2">
            <RuleRow label="Entrada" text={rules.entry} icon={TrendingUp} tone="brand" />
            <RuleRow label="Salida" text={rules.exit} icon={LogOut} tone="neutral" />
            <RuleRow label="Stop" text={rules.stop} icon={ShieldAlert} tone="warn" />
          </div>
        ) : null}
      </div>

      {currentCount === 0 ? (
        <div className="shrink-0 border-b border-line bg-white/[0.02] px-3 py-1.5 text-[11px] text-muted">
          Sin decisiones en esta vela.
        </div>
      ) : null}

      <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto px-3 py-2">
        {visibleEvents.length === 0 ? (
          <p className="text-[11.5px] text-muted">
            Todavía no hay decisiones registradas en las velas visibles.
          </p>
        ) : (
          <>
            {visibleEvents.map(({ event, index }) => (
              <EventCard
                key={`${index}-${event.bar}-${event.kind}`}
                event={event}
                rules={rules}
                execution={execution}
                current={event.bar === currentBar}
                onSeekEvent={onSeekEvent}
              />
            ))}
            {isTruncated ? (
              <div className="pt-1 text-center">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="w-full justify-center text-[11px]"
                  onClick={() => setExpandedRun(run)}
                >
                  Mostrar todos ({formatLabInteger(newestFirst.length)})
                </Button>
              </div>
            ) : showAll && newestFirst.length > MAX_VISIBLE_EVENTS ? (
              <div className="pt-1 text-center">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="w-full justify-center text-[11px]"
                  onClick={() => setExpandedRun(null)}
                >
                  Mostrar solo los últimos {MAX_VISIBLE_EVENTS}
                </Button>
              </div>
            ) : null}
          </>
        )}
      </div>
    </section>
  );
}
