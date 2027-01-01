import * as React from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Compass,
  ShieldAlert,
  Sparkles,
  Target,
  TrendingDown,
  TrendingUp,
  X,
  XCircle,
} from "lucide-react";
import type {
  DivergenceChecklistItem,
  DivergenceConfig,
  DivergenceSignal,
} from "@/lib/divergenceEngine";
import { cn } from "@/lib/utils";

export interface DivergencePopupProps {
  signal: DivergenceSignal;
  config: DivergenceConfig;
  index: number;
  total: number;
  /** Coordenadas sugeridas relativas al contenedor del gráfico. */
  anchor: { x: number; y: number } | null;
  containerSize: { width: number; height: number };
  formatPrice: (price: number) => string;
  onPrev: () => void;
  onNext: () => void;
  onClose: () => void;
}

const STATE_META: Record<
  DivergenceSignal["state"],
  { label: string; className: string }
> = {
  forming: {
    label: "En formación",
    className: "border-warn/45 bg-warn/15 text-warn",
  },
  confirmed: {
    label: "Confirmada",
    className: "border-brand/45 bg-brand/15 text-brand",
  },
  triggered: {
    label: "Gatillo activo",
    className: "border-up/45 bg-up/15 text-up",
  },
  invalidated: {
    label: "Invalidada",
    className: "border-down/45 bg-down/15 text-down",
  },
};

const GRADE_STYLE: Record<DivergenceSignal["grade"], string> = {
  "A+": "bg-up/15 text-up border-up/45",
  A: "bg-brand/15 text-brand border-brand/45",
  B: "bg-warn/15 text-warn border-warn/45",
  C: "bg-panel-2 text-muted border-line",
};

function accentFor(sig: DivergenceSignal, cfg: DivergenceConfig): string {
  if (sig.state === "invalidated") return "#64748B";
  if (sig.type === "hidden") {
    return sig.direction === "bullish" ? cfg.hiddenBullColor : cfg.hiddenBearColor;
  }
  return sig.direction === "bullish" ? cfg.bullColor : cfg.bearColor;
}

function ChecklistIcon({ status }: { status: DivergenceChecklistItem["status"] }) {
  if (status === "pass") return <CheckCircle2 className="h-3 w-3 shrink-0 text-up" />;
  if (status === "fail") return <XCircle className="h-3 w-3 shrink-0 text-down" />;
  if (status === "warn") return <AlertTriangle className="h-3 w-3 shrink-0 text-warn" />;
  return <Clock className="h-3 w-3 shrink-0 text-muted" />;
}

function fmtOsc(val: number): string {
  if (!Number.isFinite(val)) return "—";
  const abs = Math.abs(val);
  if (abs === 0) return "0";
  if (abs >= 1_000_000_000) return `${(val / 1_000_000_000).toFixed(1)}B`;
  if (abs >= 1_000_000) return `${(val / 1_000_000).toFixed(1)}M`;
  if (abs >= 10_000) return `${(val / 1_000).toFixed(1)}K`;
  if (abs >= 10) return val.toFixed(1);
  if (abs >= 0.01) return val.toFixed(2);
  // Micro-valores como MACD Hist en 1000PEPE (ej. -0.000048) sin colapsar a "-0.00".
  const digits = Math.min(7, Math.max(4, Math.ceil(-Math.log10(abs)) + 2));
  return val.toFixed(digits);
}

/**
 * Popup compacto y profesional sobre el gráfico que explica POR QUÉ se forma
 * una divergencia, CÓMO validarla/operarla, sus niveles (gatillo, stop, TP) y
 * el checklist operativo de 8 puntos.
 */
export function DivergencePopup({
  signal,
  config,
  index,
  total,
  anchor,
  containerSize,
  formatPrice,
  onPrev,
  onNext,
  onClose,
}: DivergencePopupProps) {
  const [showChecklist, setShowChecklist] = React.useState(false);
  const popupRef = React.useRef<HTMLDivElement>(null);

  // Teclado: Escape cierra; flechas izquierda/derecha recorren señales sin interferir con inputs/modales.
  React.useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (document.querySelector('[role="dialog"][data-state="open"]')) return;
      const tag = (event.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (event.key === "Escape") {
        onClose();
      } else if (total > 1 && event.key === "ArrowLeft") {
        event.preventDefault();
        onPrev();
      } else if (total > 1 && event.key === "ArrowRight") {
        event.preventDefault();
        onNext();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, onPrev, onNext, total]);

  const accent = accentFor(signal, config);
  const stateMeta = STATE_META[signal.state];
  const isBull = signal.direction === "bullish";
  const passedCount = signal.checklist.filter((c) => c.status === "pass").length;
  const stopDistPct =
    signal.levels.triggerPrice !== 0
      ? (Math.abs(signal.levels.triggerPrice - signal.levels.stopPrice) /
          Math.abs(signal.levels.triggerPrice)) *
        100
      : 0;
  const ageLabel =
    signal.ageBars === 0
      ? "En vivo"
      : signal.ageBars === 1
        ? "Hace 1 vela"
        : `Hace ${signal.ageBars} velas`;

  // Posicionamiento inteligente dentro de los límites del gráfico sin solapar paneles top-right ni cortarse.
  const popupWidth = 340;
  const estHeight = showChecklist ? 460 : 340;
  const margin = 10;
  const isNarrow = containerSize.width > 0 && containerSize.width < 640;

  let style: React.CSSProperties;
  if (isNarrow) {
    style = {
      left: 8,
      right: 8,
      bottom: 44,
      maxHeight: containerSize.height > 0 ? Math.max(180, containerSize.height - 88) : "72%",
    };
  } else if (!anchor) {
    // Al abrir desde la píldora, anclar abajo a la izquierda reservando la leyenda superior (~104px)
    // y dejando libres las velas vivas, niveles CHoCH/SL/TP y paneles de Settings / OrderBook.
    const availH = containerSize.height > 0 ? Math.max(180, containerSize.height - 152) : 420;
    style = {
      left: 14,
      bottom: 44,
      width: popupWidth,
      maxHeight: availH,
    };
  } else {
    const maxLeft = Math.max(margin, containerSize.width - popupWidth - margin - 68);
    const maxTop = Math.max(42, containerSize.height - estHeight - margin - 32);
    const desiredLeft = anchor.x + 16;
    const clampedLeft =
      desiredLeft > maxLeft && anchor.x - popupWidth - 16 >= margin
        ? anchor.x - popupWidth - 16
        : Math.max(margin, Math.min(maxLeft, desiredLeft));
    const desiredTop = anchor.y - 36;
    const clampedTop = Math.max(42, Math.min(maxTop, desiredTop));
    const availH =
      containerSize.height > 0 ? Math.max(180, containerSize.height - clampedTop - 36) : 440;
    style = {
      left: clampedLeft,
      top: clampedTop,
      width: popupWidth,
      maxHeight: availH,
    };
  }

  return (
    <div
      ref={popupRef}
      role="region"
      aria-label={`Detalle de divergencia ${signal.title}`}
      style={style}
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      className={cn(
        "pointer-events-auto isolate absolute z-40 flex flex-col overflow-hidden rounded-[12px] border border-line-strong bg-panel text-fg shadow-[var(--shadow-panel)]",
      )}
    >
      {/* Acento superior */}
      <div className="h-[2.5px] w-full shrink-0" style={{ backgroundColor: accent }} />

      {/* Cabecera */}
      <div className="flex items-start justify-between gap-2 border-b border-line px-3 py-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 text-[12px] font-semibold tracking-tight text-fg">
              {isBull ? (
                <TrendingUp className="h-3.5 w-3.5 shrink-0" style={{ color: accent }} />
              ) : (
                <TrendingDown className="h-3.5 w-3.5 shrink-0" style={{ color: accent }} />
              )}
              {signal.title}
            </span>
            <span
              className={cn(
                "rounded-full border px-1.5 py-0.25 text-[10px] font-semibold leading-tight",
                stateMeta.className,
              )}
            >
              {stateMeta.label}
            </span>
            <span
              className={cn(
                "rounded-[5px] border px-1 py-0.25 font-mono text-[10px] font-semibold tabular-nums leading-tight",
                GRADE_STYLE[signal.grade],
              )}
            >
              {signal.score} · {signal.grade}
            </span>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10px] text-muted">
            <span className="font-medium text-fg/85">{ageLabel}</span>
            <span>·</span>
            <span className="font-mono tabular-nums">{signal.barSpan} velas</span>
            <span>·</span>
            <span>{signal.priceMode === "close" ? "Cierres" : "Mechas"}</span>
            <span>·</span>
            <span>
              Régimen: <strong className="font-medium text-fg">{signal.regime}</strong>
            </span>
            {signal.adx != null ? (
              <>
                <span>·</span>
                <span className="font-mono tabular-nums">ADX {signal.adx.toFixed(0)}</span>
              </>
            ) : null}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          {total > 1 ? (
            <div className="mr-0.5 flex items-center rounded-[6px] border border-line bg-panel-2/80">
              <button
                type="button"
                onClick={onPrev}
                aria-label="Divergencia anterior"
                title="Divergencia anterior (←)"
                className="inline-flex h-6 w-6 items-center justify-center text-muted transition-colors hover:text-fg max-lg:h-7 max-lg:w-7"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <span className="px-0.5 font-mono text-[10px] tabular-nums text-muted">
                {index + 1}/{total}
              </span>
              <button
                type="button"
                onClick={onNext}
                aria-label="Siguiente divergencia"
                title="Siguiente divergencia (→)"
                className="inline-flex h-6 w-6 items-center justify-center text-muted transition-colors hover:text-fg max-lg:h-7 max-lg:w-7"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : null}
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar detalle de divergencia"
            title="Cerrar (Esc)"
            className="inline-flex h-6 w-6 items-center justify-center rounded-[6px] text-muted transition-colors hover:bg-panel-2 hover:text-fg max-lg:h-7 max-lg:w-7"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Cuerpo */}
      <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto px-3 py-2.5 text-[11px] leading-relaxed">
        {/* Chips de osciladores confirmantes */}
        <div className="flex flex-wrap gap-1">
          {signal.oscillators.map((osc) => (
            <span
              key={osc.id}
              className="inline-flex items-center gap-1 rounded-[5px] border border-line bg-panel-2/90 px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-fg"
            >
              <span className="font-sans font-medium text-muted">{osc.label}</span>
              <span>
                {fmtOsc(osc.p1Value)}→{fmtOsc(osc.p2Value)}
              </span>
              {osc.elderZeroCross ? (
                <span
                  title="Cruce por línea cero (regla de Alexander Elder en MACD Hist)"
                  className="rounded bg-warn/20 px-1 text-[9.5px] font-semibold text-warn"
                >
                  0×
                </span>
              ) : null}
              {osc.failureSwing ? (
                <span
                  title="Wilder Failure Swing: el oscilador rompió su pivote intermedio"
                  className="rounded bg-up/20 px-1 text-[9.5px] font-semibold text-up"
                >
                  FS
                </span>
              ) : null}
            </span>
          ))}
          {signal.sfpSweep ? (
            <span
              title="Swing Failure Pattern: la mecha barrió liquidez del pivote anterior y cerró dentro"
              className="inline-flex items-center gap-0.5 rounded-[5px] border border-brand/40 bg-brand/15 px-1.5 py-0.5 text-[10px] font-semibold text-brand"
            >
              <Sparkles className="h-2.5 w-2.5" />
              SFP
            </span>
          ) : null}
          {signal.rejectionCandle ? (
            <span
              title="Vela de rechazo (pin bar o envolvente) en el giro"
              className="inline-flex items-center rounded-[5px] border border-up/40 bg-up/15 px-1.5 py-0.5 text-[10px] font-semibold text-up"
            >
              Rechazo
            </span>
          ) : null}
        </div>

        {/* POR QUÉ */}
        <div className="space-y-0.5">
          <p className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-muted">
            <Compass className="h-3 w-3 text-brand" />
            Por qué se forma
          </p>
          <p className="text-[11px] leading-snug text-fg/95">{signal.why}</p>
        </div>

        {/* CÓMO */}
        <div className="space-y-0.5">
          <p className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-muted">
            <Target className="h-3 w-3 text-up" />
            Cómo validarla y operarla
          </p>
          <p className="text-[11px] leading-snug text-fg/95">{signal.how}</p>
        </div>

        {/* Niveles tácticos */}
        {signal.state !== "invalidated" ? (
          <div className="grid grid-cols-3 gap-1.5 rounded-[8px] border border-line bg-panel-2/60 p-2 font-mono text-[10px] tabular-nums">
            <div className="min-w-0">
              <div className="font-sans text-[10px] font-medium text-warn">
                {signal.levels.triggerLabel}
              </div>
              <div className="truncate font-semibold text-fg">
                {formatPrice(signal.levels.triggerPrice)}
              </div>
              <div className="truncate text-[10px] text-muted">
                ATR {formatPrice(signal.levels.atr)}
              </div>
            </div>
            <div className="min-w-0">
              <div className="font-sans text-[10px] font-medium text-down">
                Stop / Inval.
              </div>
              <div className="truncate font-semibold text-fg">
                {formatPrice(signal.levels.stopPrice)}
              </div>
              <div className="truncate text-[10px] text-muted">
                Riesgo {stopDistPct.toFixed(2)}%
              </div>
            </div>
            <div className="min-w-0">
              <div className="font-sans text-[10px] font-medium text-up">
                TP1 · TP2
              </div>
              <div className="flex items-baseline justify-between gap-1">
                <span className="truncate font-semibold text-fg">
                  {formatPrice(signal.levels.tp1Price)}
                </span>
                <span className="shrink-0 text-[9.5px] text-muted">1:{signal.levels.rr1}</span>
              </div>
              <div className="flex items-baseline justify-between gap-1 text-[10px] text-muted">
                <span className="truncate">{formatPrice(signal.levels.tp2Price)}</span>
                <span className="shrink-0 text-[9.5px]">1:{signal.levels.rr2}</span>
              </div>
            </div>
          </div>
        ) : (
          <div className="rounded-[8px] border border-down/30 bg-down/10 px-2.5 py-1.5 font-mono text-[10px] tabular-nums text-muted">
            Invalidada al cerrar más allá de{" "}
            <span className="font-semibold text-fg">
              {formatPrice(signal.levels.stopPrice)}
            </span>
          </div>
        )}

        {/* Advertencias críticas */}
        {signal.warnings.length > 0 ? (
          <div className="space-y-1 rounded-[8px] border border-warn/35 bg-warn/10 px-2 py-1.5">
            {signal.warnings.map((w, i) => (
              <div key={i} className="flex items-start gap-1.5 text-[10px] leading-snug text-fg/90">
                <ShieldAlert className="mt-0.5 h-3 w-3 shrink-0 text-warn" />
                <span>{w}</span>
              </div>
            ))}
          </div>
        ) : null}

        {/* Checklist desplegable de 8 puntos */}
        <div className="rounded-[8px] border border-line bg-panel-2/40">
          <button
            type="button"
            aria-expanded={showChecklist}
            onClick={() => setShowChecklist((open) => !open)}
            className="flex w-full items-center justify-between px-2.5 py-1.5 text-[10px] font-semibold text-muted transition-colors hover:text-fg"
          >
            <span>
              Checklist institucional ({passedCount}/{signal.checklist.length} OK)
            </span>
            {showChecklist ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </button>
          {showChecklist ? (
            <div className="space-y-1 border-t border-line px-2.5 py-2">
              {signal.checklist.map((item) => (
                <div key={item.id} className="flex items-start gap-1.5 text-[10px] leading-tight">
                  <ChecklistIcon status={item.status} />
                  <div className="min-w-0 flex-1">
                    <span className="font-medium text-fg">{item.label}: </span>
                    <span className="text-muted">{item.detail}</span>
                  </div>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
