/**
 * Telemetría del Laboratorio: riesgo y estado en la vela actual, resultado
 * del tramo en muestra (IS), mini curva de capital y revelado del OOS.
 */
import * as React from "react";
import {
  AlertTriangle,
  Info,
  Loader2,
  Lock,
  Unlock,
  Wallet,
} from "lucide-react";
import { LAB_LIMITS, type LabFlag, type LabMetrics, type LabRun } from "@/lib/lab/engine";
import type { LabBars } from "@/lib/lab/history";
import type { LabTemplate } from "@/lib/lab/templates";
import {
  describeLabFlags,
  equityPointsUpTo,
  formatLabCompact,
  formatLabInteger,
  formatLabMoney,
  formatLabNumber,
  formatLabPercent,
  formatLabPrice,
  formatLabQty,
  formatLabR,
  formatLabSignedMoney,
  formatLabSignedPercent,
  formatLeverage,
  formatLotSize,
  formatStopRule,
  metricsAtCursor,
  type LabEventTone,
} from "@/lib/lab/replay";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export interface LabTelemetryProps {
  run: LabRun;
  bars: LabBars;
  cursor: number;
  isBars: number;
  template: LabTemplate;
  oosRun: LabRun | null;
  oosRevealed: boolean;
  oosLoading: boolean;
  oosProgress: number;
  oosError: string | null;
  onRevealOos: () => void;
}

const TONE_TEXT: Record<LabEventTone, string> = {
  up: "text-up",
  down: "text-down",
  warn: "text-[#FBBF24]",
  brand: "text-[#8BE9FD]",
  neutral: "text-fg/90",
};

function signedTone(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value) || value === 0) return "text-fg/90";
  return value > 0 ? "text-up" : "text-down";
}

function stopText(template: LabTemplate): string {
  return formatStopRule(template.execution.safetyStop, template.execution.pipSize);
}

function MetricRow({
  label,
  value,
  tone = "text-fg/90",
  hint,
}: {
  label: string;
  value: string;
  tone?: string;
  hint?: string;
}) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-line/60 py-1 last:border-b-0">
      <span className="text-[11.5px] text-muted">{label}</span>
      <span className="min-w-0 text-right">
        <span className={cn("num block text-[12px] tabular-nums", tone)}>{value}</span>
        {hint ? <span className="block text-[10px] leading-tight text-dim">{hint}</span> : null}
      </span>
    </div>
  );
}

function SectionHeading({
  title,
  icon: Icon,
  right,
}: {
  title: string;
  icon: React.ComponentType<{ className?: string }>;
  right?: React.ReactNode;
}) {
  return (
    <header className="mb-2 flex items-center justify-between gap-2">
      <div className="flex min-w-0 items-center gap-1.5">
        <Icon className="h-3.5 w-3.5 shrink-0 text-muted" />
        <h2 className="truncate text-[12px] font-semibold text-fg">{title}</h2>
      </div>
      {right}
    </header>
  );
}

const MAX_EQUITY_POINTS = 260;

interface EquitySample {
  index: number;
  value: number;
}

/** Reduce la curva conservando los extremos (mínimo y máximo) por bloque. */
function downsampleEquity(
  points: number[],
  initialCapital: number,
  maxPoints = MAX_EQUITY_POINTS,
): { samples: EquitySample[]; min: number; max: number } {
  let min = initialCapital;
  let max = initialCapital;
  for (let i = 0; i < points.length; i += 1) {
    const v = points[i];
    if (v < min) min = v;
    if (v > max) max = v;
  }
  if (points.length <= maxPoints) {
    const samples: EquitySample[] = new Array(points.length);
    for (let i = 0; i < points.length; i += 1) {
      samples[i] = { index: i, value: points[i] };
    }
    return { samples, min, max };
  }

  const samples: EquitySample[] = [{ index: 0, value: points[0] }];
  const interiorCount = points.length - 2;
  const bucketCount = Math.max(1, Math.floor((maxPoints - 2) / 2));
  const bucketSize = interiorCount / bucketCount;

  for (let b = 0; b < bucketCount; b += 1) {
    const start = 1 + Math.floor(b * bucketSize);
    const end =
      b === bucketCount - 1
        ? points.length - 1
        : Math.min(points.length - 1, 1 + Math.floor((b + 1) * bucketSize));
    if (start >= end) continue;
    let minIdx = start;
    let maxIdx = start;
    let minVal = points[start];
    let maxVal = points[start];
    for (let i = start + 1; i < end; i += 1) {
      const v = points[i];
      if (v < minVal) {
        minVal = v;
        minIdx = i;
      }
      if (v > maxVal) {
        maxVal = v;
        maxIdx = i;
      }
    }
    if (minIdx === maxIdx) {
      samples.push({ index: minIdx, value: minVal });
    } else if (minIdx < maxIdx) {
      samples.push({ index: minIdx, value: minVal });
      samples.push({ index: maxIdx, value: maxVal });
    } else {
      samples.push({ index: maxIdx, value: maxVal });
      samples.push({ index: minIdx, value: minVal });
    }
  }

  const lastIdx = points.length - 1;
  samples.push({ index: lastIdx, value: points[lastIdx] });
  return { samples, min, max };
}

const EquityMiniChart = React.memo(function EquityMiniChart({
  points,
  initialCapital,
}: {
  points: number[];
  initialCapital: number;
}) {
  const width = 180;
  const height = 54;
  const padX = 5;
  const padY = 6;

  const geometry = React.useMemo(() => {
    if (points.length === 0) return null;
    const { samples, min: rawMin, max: rawMax } = downsampleEquity(points, initialCapital);
    let min = rawMin;
    let max = rawMax;
    if (!(max > min)) {
      min -= 1;
      max += 1;
    }
    const span = max - min;
    const denom = Math.max(1, points.length - 1);
    const xAt = (index: number) =>
      points.length === 1 ? width - padX : padX + (index / denom) * (width - padX * 2);
    const yAt = (value: number) => padY + (1 - (value - min) / span) * (height - padY * 2);
    const coords: string[] = new Array(samples.length);
    for (let i = 0; i < samples.length; i += 1) {
      const sample = samples[i];
      coords[i] = `${xAt(sample.index).toFixed(2)},${yAt(sample.value).toFixed(2)}`;
    }
    const last = points[points.length - 1];
    return {
      polyline: coords.join(" "),
      last,
      lastX: xAt(points.length - 1),
      lastY: yAt(last),
      baseY: yAt(initialCapital),
    };
  }, [points, initialCapital]);

  if (!geometry) return null;
  const positive = geometry.last >= initialCapital;
  const stroke = positive ? "#22C55E" : "#EF4444";

  return (
    <div className="mt-2 rounded-[9px] border border-line bg-black/25 px-2 pb-1 pt-1.5">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-[58px] w-full"
        role="img"
        aria-label="Curva de capital simulado hasta la vela actual"
      >
        <line
          x1={padX}
          x2={width - padX}
          y1={geometry.baseY}
          y2={geometry.baseY}
          stroke="rgba(237,240,245,0.2)"
          strokeWidth={1}
          strokeDasharray="3 3"
        />
        <polyline
          points={geometry.polyline}
          fill="none"
          stroke={stroke}
          strokeWidth={1.7}
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        <circle
          cx={geometry.lastX}
          cy={geometry.lastY}
          r={2.5}
          fill={stroke}
        />
      </svg>
      <div className="mt-0.5 flex items-center justify-between text-[9.5px] text-dim">
        <span>Línea base: {formatLabMoney(initialCapital, 0)}</span>
        <span className={cn("num", positive ? "text-up" : "text-down")}>
          {formatLabSignedMoney(geometry.last - initialCapital)}
        </span>
      </div>
    </div>
  );
});

function FlagsAndWarnings({
  flags,
  warnings,
  tradesSizedDown,
}: {
  flags: ReadonlyArray<LabFlag | string>;
  warnings: ReadonlyArray<string>;
  tradesSizedDown: number;
}) {
  const notices = describeLabFlags(flags, tradesSizedDown);
  const extraWarnings = notices.length === 0 ? warnings : [];
  if (notices.length === 0 && extraWarnings.length === 0) return null;
  return (
    <div className="mt-2 flex flex-col gap-1.5">
      {notices.map((notice) => (
        <div
          key={notice.flag}
          className={cn(
            "flex items-start gap-1.5 rounded-[8px] border px-2 py-1.5 text-[10.5px] leading-snug",
            notice.tone === "down"
              ? "border-down/25 bg-down/10 text-down"
              : "border-[#F59E0B]/25 bg-[#F59E0B]/10 text-[#FBBF24]",
          )}
        >
          <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
          <span>{notice.text}</span>
        </div>
      ))}
      {extraWarnings.map((warning, index) => (
        <div
          key={`warning-${index}`}
          className="flex items-start gap-1.5 rounded-[8px] border border-line bg-white/[0.03] px-2 py-1.5 text-[10.5px] leading-snug text-muted"
        >
          <Info className="mt-0.5 h-3 w-3 shrink-0 text-dim" />
          <span>{warning}</span>
        </div>
      ))}
    </div>
  );
}

function MetricsBlock({
  metrics,
  flags,
  warnings,
}: {
  metrics: LabMetrics;
  flags: ReadonlyArray<LabFlag | string>;
  warnings: ReadonlyArray<string>;
}) {
  const pfInfinite = flags.includes("pf_infinite");
  const profitFactor = pfInfinite
    ? "∞"
    : metrics.profitFactor == null
      ? "—"
      : formatLabNumber(metrics.profitFactor, 2);
  const winRate = metrics.winRatePct == null ? "—" : formatLabPercent(metrics.winRatePct, 1);
  const deltaVsHold = metrics.returnPct - metrics.buyHoldNetPct;
  const comparison =
    Math.abs(deltaVsHold) < 0.005
      ? "El resultado neto simulado iguala al B&H neto."
      : `El resultado neto simulado queda ${deltaVsHold > 0 ? "por encima" : "por debajo"} del B&H neto en ${formatLabNumber(Math.abs(deltaVsHold), 2)} pp.`;

  return (
    <div>
      <MetricRow
        label="Operaciones"
        value={formatLabInteger(metrics.trades)}
        hint={
          metrics.trades > 0
            ? `${formatLabInteger(metrics.wins)} ganadas · ${formatLabInteger(metrics.losses)} perdidas${metrics.breakeven > 0 ? ` · ${formatLabInteger(metrics.breakeven)} neutras` : ""}`
            : undefined
        }
      />
      <MetricRow label="Acierto" value={winRate} />
      <MetricRow
        label="Factor de beneficio (PF)"
        value={profitFactor}
        hint={pfInfinite ? "Sin operaciones perdedoras" : undefined}
      />
      <MetricRow
        label="Retorno neto simulado"
        value={formatLabSignedPercent(metrics.returnPct)}
        tone={signedTone(metrics.returnPct)}
      />
      <MetricRow
        label="Caída máxima"
        value={formatLabPercent(metrics.maxDrawdownPct)}
        tone={metrics.maxDrawdownPct > 0 ? TONE_TEXT.warn : "text-fg/90"}
      />
      <MetricRow
        label="Expectancy R"
        value={formatLabR(metrics.expectancyR)}
        tone={signedTone(metrics.expectancyR)}
      />
      <MetricRow
        label="Comprar y mantener (B&H neto)"
        value={formatLabSignedPercent(metrics.buyHoldNetPct)}
        tone={signedTone(metrics.buyHoldNetPct)}
        hint={comparison}
      />
      <MetricRow label="Comisiones" value={formatLabMoney(metrics.feesPaid)} />
      <FlagsAndWarnings
        flags={flags}
        warnings={warnings}
        tradesSizedDown={metrics.tradesSizedDown}
      />
    </div>
  );
}

export function LabTelemetry({
  run,
  bars,
  cursor,
  isBars,
  template,
  oosRun,
  oosRevealed,
  oosLoading,
  oosProgress,
  oosError,
  onRevealOos,
}: LabTelemetryProps) {
  const state = React.useMemo(
    () => metricsAtCursor(run, bars, cursor, { execution: template.execution }),
    [run, bars, cursor, template.execution],
  );
  const equityPoints = React.useMemo(() => equityPointsUpTo(run, cursor), [run, cursor]);
  const initialCapital = run.metrics.initialCapital;
  const oosBars = Math.max(0, bars.t.length - isBars);
  const metrics = run.metrics;
  const openTrade = state.openTrade;
  const forex = template.execution.forex;

  return (
    <div className="flex flex-col gap-2.5">
      {/* Estado actual: riesgo primero */}
      <section className="rounded-[12px] border border-line bg-panel p-3">
        <SectionHeading
          title={`Estado en la vela ${formatLabInteger(cursor)}`}
          icon={Wallet}
          right={
            <span className="num shrink-0 text-[10.5px] text-muted">
              {formatLabInteger(cursor)} / {formatLabInteger(isBars)}
            </span>
          }
        />
        <MetricRow
          label="Capital simulado (equity)"
          value={formatLabMoney(state.equity)}
          tone={signedTone(state.equity - initialCapital)}
          hint={`Inicial: ${formatLabMoney(initialCapital)}`}
        />
        {template.execution.marginSizing ? (
          <MetricRow
            label="Tamaño por margen"
            value={`${formatLabCompact(template.execution.marginSizing.capitalPct)} % × ${formatLabCompact(template.execution.marginSizing.leverage)}`}
            tone="text-fg/90"
            hint={`Garantía ${formatLabMoney((initialCapital * template.execution.marginSizing.capitalPct) / 100)} · posición ${formatLabMoney(
              (initialCapital * template.execution.marginSizing.capitalPct * template.execution.marginSizing.leverage) / 100,
            )} (capital inicial) · stop ${formatLabCompact(template.execution.safetyStop.value)} %`}
          />
        ) : (
          <MetricRow
            label="Riesgo por operación"
            value={`${formatLabCompact(template.execution.riskPct)} % (máx. ${formatLabCompact(LAB_LIMITS.maxRiskPct)} %)`}
            tone="text-fg/90"
            hint="Ajustable en Ejecución · presupuesto de riesgo"
          />
        )}
        {forex ? (
          <MetricRow
            label="Apalancamiento"
            value={formatLeverage(template.execution.leverage)}
            tone="text-fg/90"
            hint={`Lote mínimo ${formatLabNumber(forex.minLot, forex.lotStep < 0.01 ? 3 : 2)} · margen máx. ${formatLabCompact(forex.maxMarginPercent)} %`}
          />
        ) : null}
        <MetricRow
          label="Caída actual"
          value={formatLabPercent(state.drawdownPct)}
          tone={state.drawdownPct > 0 ? TONE_TEXT.warn : "text-fg/90"}
          hint={`Caída máxima del tramo: ${formatLabPercent(metrics.maxDrawdownPct)}`}
        />
        <MetricRow
          label="Stop de seguridad"
          value={stopText(template)}
          tone="text-fg/90"
        />
        <MetricRow
          label="P&L abierta"
          value={
            openTrade && state.openPnl != null
              ? formatLabSignedMoney(state.openPnl)
              : "Sin posición abierta"
          }
          tone={
            openTrade && state.openPnl != null ? signedTone(state.openPnl) : "text-muted"
          }
        />
        {openTrade ? (
          <div className="num mt-1 rounded-[8px] border border-line bg-white/[0.025] px-2 py-1.5 text-right text-[10.5px] leading-relaxed text-muted">
            <div>
              <span className="font-medium text-fg/85">
                {openTrade.side === "short" ? "Corto" : "Largo"}
              </span>{" "}
              · {forex ? formatLotSize(openTrade.qty, forex) : `${formatLabQty(openTrade.qty)} u.`} · entrada{" "}
              <span className="text-fg/85">{formatLabPrice(openTrade.entryPrice)}</span> · stop{" "}
              <span className="text-fg/85">{formatLabPrice(openTrade.stopPrice)}</span>
            </div>
            <div>
              Cierre actual <span className="text-fg/85">{formatLabPrice(state.close)}</span>
            </div>
          </div>
        ) : null}
        <EquityMiniChart points={equityPoints} initialCapital={initialCapital} />
      </section>

      {/* Resultado del tramo en muestra */}
      <section className="rounded-[12px] border border-line bg-panel p-3">
        <SectionHeading title="Resultado del tramo en muestra (IS)" icon={Info} />
        <MetricsBlock
          metrics={metrics}
          flags={run.flags}
          warnings={run.warnings}
        />
      </section>

      {/* Fuera de muestra con candado */}
      <section className="rounded-[12px] border border-line bg-panel p-3">
        <SectionHeading
          title="Fuera de muestra (OOS)"
          icon={oosRevealed ? Unlock : Lock}
          right={
            <span className="num shrink-0 text-[10.5px] text-muted">
              {formatLabInteger(oosBars)} velas · 30 %
            </span>
          }
        />

        {oosRevealed && oosRun ? (
          <div className="flex flex-col gap-2">
            <Badge
              variant="warn"
              className="w-fit border-[#F59E0B]/35 bg-[#F59E0B]/10 text-[10px] uppercase tracking-[0.08em] text-[#FBBF24]"
            >
              <Lock className="h-3 w-3" />
              OOS revelado · no reutilizable en este experimento
            </Badge>
            <MetricsBlock
              metrics={oosRun.metrics}
              flags={oosRun.flags}
              warnings={oosRun.warnings}
            />
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            <p className="text-[11px] leading-snug text-muted">
              {oosRevealed
                ? "El tramo fuera de muestra ya se reveló anteriormente en este experimento y no puede volver a revelarse. Consulta las métricas guardadas en el Historial."
                : `El tramo fuera de muestra (últimas ${formatLabInteger(oosBars)} velas) está congelado. Revélalo una sola vez cuando hayas terminado de estudiar el tramo en muestra; no se podrá reutilizar en este experimento.`}
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="w-full justify-center"
              onClick={onRevealOos}
              disabled={oosLoading || oosRevealed}
            >
              {oosLoading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : oosRevealed ? (
                <Lock className="h-3.5 w-3.5" />
              ) : (
                <Unlock className="h-3.5 w-3.5" />
              )}
              {oosLoading
                ? `Revelando fuera de muestra… ${oosProgress} %`
                : oosRevealed
                  ? "OOS ya revelado"
                  : "Revelar fuera de muestra (30 %)"}
            </Button>
            {oosLoading ? (
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
                <div
                  className="h-full rounded-full bg-[#F59E0B]/80 transition-[width] duration-150"
                  style={{ width: `${Math.max(2, Math.min(100, oosProgress))}%` }}
                />
              </div>
            ) : null}
            {oosError ? (
              <p className="rounded-[8px] border border-down/25 bg-down/10 px-2 py-1.5 text-[11px] leading-snug text-down">
                No se pudo revelar el fuera de muestra: {oosError}
              </p>
            ) : null}
          </div>
        )}
      </section>
    </div>
  );
}
