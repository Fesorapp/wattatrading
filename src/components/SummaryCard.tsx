import { AreaChart } from "@/components/tremor/AreaChart";
import { Card } from "@/components/tremor/Card";
import {
  formatMoney,
  formatSignedMoney,
  formatSignedPercent,
  formatTime,
  toneClass,
} from "@/lib/format";
import type { EquityPoint } from "@/lib/types";
import { cn } from "@/lib/utils";

const axisNumber = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 2,
});

export interface SummaryCardProps {
  equityHistory: EquityPoint[];
  equity: number;
  startingCash: number;
  totalPnl: number;
  totalPnlPercent: number;
  ready: boolean;
}

export function SummaryCard({
  equityHistory,
  equity,
  startingCash,
  totalPnl,
  totalPnlPercent,
  ready,
}: SummaryCardProps) {
  const live = equityHistory.length >= 2;
  const points: EquityPoint[] = live
    ? equityHistory
    : [
        { t: 0, v: startingCash },
        { t: Date.now(), v: equity },
      ];
  const chartData = points.map((point) => ({
    label: point.t ? formatTime(point.t) : "Inicio",
    value: point.v,
  }));
  const values = chartData.map((point) => point.value);
  let domainMin = Math.min(...values);
  let domainMax = Math.max(...values);
  const minSpan = Math.max(Math.abs(domainMin), Math.abs(domainMax), 1) * 0.006;
  if (domainMax - domainMin < minSpan) {
    const pad = (minSpan - (domainMax - domainMin)) / 2;
    domainMin -= pad;
    domainMax += pad;
  }
  const tone = totalPnl >= 0 ? "up" : "down";
  const last = equityHistory[equityHistory.length - 1];

  return (
    <Card className="p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[10.5px] font-medium uppercase tracking-[0.1em] text-dim">
            Evolución del patrimonio
          </p>
          <p className="num mt-1.5 text-[19px] font-semibold leading-none tracking-[-0.01em] text-fg">
            {ready ? (
              formatMoney(equity)
            ) : (
              <span className="skeleton inline-block h-5 w-28 rounded-[6px] align-middle" />
            )}
          </p>
        </div>
        <div className="shrink-0 text-right">
          <p
            className={cn(
              "num text-[11.5px] font-medium leading-none",
              toneClass(totalPnl),
            )}
          >
            {ready ? formatSignedMoney(totalPnl) : "—"}
          </p>
          <p className="num mt-1.5 text-[10.5px] leading-none text-dim">
            {ready ? formatSignedPercent(totalPnlPercent) : ""}
          </p>
        </div>
      </div>

      <AreaChart
        className="mt-3 h-[126px] w-full"
        data={chartData}
        index="label"
        categories={["value"]}
        colors={[tone]}
        valueFormatter={(value) => `$${axisNumber.format(value)}`}
        showXAxis={false}
        showYAxis
        yAxisWidth={48}
        minValue={domainMin}
        maxValue={domainMax}
        showGridLines
        tickGap={30}
      />

      <div className="mt-1.5 flex items-center justify-between gap-2 border-t border-line/70 pt-2 text-[10px] text-dim">
        <span className="truncate">
          {live
            ? `${equityHistory.length} ${equityHistory.length === 1 ? "punto" : "puntos"} · ${last ? formatTime(last.t) : ""}`
            : "Desde el inicio · reuniendo historial"}
        </span>
        <span className="shrink-0">
          Inicio{" "}
          <span className="num text-fg/80">
            {formatMoney(startingCash, 0)}
          </span>
        </span>
      </div>
    </Card>
  );
}
