import * as React from "react";
import { Info } from "lucide-react";
import { SparkAreaChart } from "@/components/tremor/SparkChart";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  formatMoney,
  formatPercent,
  formatQuotePrice,
  formatSignedMoney,
  formatSignedPercent,
  toneClass,
} from "@/lib/format";
import type { PortfolioMetrics } from "@/lib/trading";
import type { EquityPoint, Quote } from "@/lib/types";
import { cn } from "@/lib/utils";

function ensureSpread(values: number[]): number[] {
  if (values.length < 2) return values;
  let min = Infinity;
  let max = -Infinity;
  for (const value of values) {
    if (value < min) min = value;
    if (value > max) max = value;
  }
  if (min === max) {
    const pad = Math.max(1, Math.abs(min) * 0.01);
    return [min - pad, max + pad];
  }
  return values;
}

function MiniSpark({ values, tone }: { values: number[]; tone: "up" | "down" }) {
  const safe = ensureSpread(values);
  if (safe.length < 2) {
    return <Skeleton className="h-full w-full rounded-[6px]" />;
  }
  return (
    <SparkAreaChart
      data={safe.map((value, index) => ({ i: index, v: value }))}
      index="i"
      categories={["v"]}
      colors={[tone]}
      className="pointer-events-none h-6 w-full"
      autoMinValue
    />
  );
}

function KpiCard({
  title,
  info,
  value,
  delta,
  valueClassName,
  chart,
}: {
  title: string;
  info: string;
  value: React.ReactNode;
  delta: React.ReactNode;
  valueClassName?: string;
  chart?: React.ReactNode;
}) {
  return (
    <div className="panel relative overflow-hidden rounded-[12px] p-3">
      <div className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-[0.09em] text-dim">
        <span className="truncate">{title}</span>
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              aria-label={`Información sobre ${title}`}
              className="relative inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full text-dim/80 transition-colors hover:text-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 max-lg:after:absolute max-lg:after:-inset-2.5 max-lg:after:content-['']"
            >
              <Info className="h-3 w-3" />
            </button>
          </TooltipTrigger>
          <TooltipContent>{info}</TooltipContent>
        </Tooltip>
      </div>
      <div
        className={cn(
          "num mt-1.5 truncate text-[18px] font-semibold leading-none tracking-[-0.01em]",
          valueClassName ?? "text-fg",
        )}
      >
        {value}
      </div>
      <div className="mt-1.5 flex items-center gap-1 whitespace-nowrap text-[10.5px] leading-none">
        {delta}
      </div>
      <div className="mt-2.5 h-6 w-full">{chart}</div>
    </div>
  );
}

export interface KpiCardsProps {
  metrics: PortfolioMetrics;
  ready: boolean;
  startingCash: number;
  equityHistory: EquityPoint[];
  dayHistory: EquityPoint[];
  selectedSymbol: string;
  selectedQuote?: Quote;
  selectedSpark?: number[];
}

export function KpiCards({
  metrics,
  ready,
  startingCash,
  equityHistory,
  dayHistory,
  selectedSymbol,
  selectedQuote,
  selectedSpark,
}: KpiCardsProps) {
  const equitySeries =
    equityHistory.length >= 2
      ? equityHistory.map((point) => point.v)
      : [startingCash, metrics.equity];
  const daySeries =
    dayHistory.length >= 2
      ? dayHistory.map((point) => point.v)
      : [0, metrics.dayPnl];
  const selectedTrend = (selectedQuote?.changePercent ?? 0) >= 0 ? "up" : "down";
  const pnlTone = metrics.totalPnl >= 0 ? "up" : "down";
  const dayTone = metrics.dayPnl >= 0 ? "up" : "down";
  const exposure = Math.min(100, Math.max(0, metrics.exposurePercent));

  return (
    <div className="grid shrink-0 grid-cols-2 gap-3 max-sm:gap-2 xl:grid-cols-4">
      <KpiCard
        title="Patrimonio"
        info="Patrimonio total: efectivo disponible más el valor de mercado de todas tus posiciones."
        value={
          ready ? formatMoney(metrics.equity) : <Skeleton className="h-4 w-28" />
        }
        delta={
          ready ? (
            <>
              <span className={cn("num font-medium", toneClass(metrics.totalPnl))}>
                {formatSignedMoney(metrics.totalPnl)}
              </span>
              <span className="num text-dim">
                ({formatSignedPercent(metrics.totalPnlPercent)})
              </span>
            </>
          ) : (
            <Skeleton className="h-2.5 w-24" />
          )
        }
        chart={<MiniSpark values={equitySeries} tone={pnlTone} />}
      />
      <KpiCard
        title="P&L del día"
        info="Variación de las posiciones abiertas frente al cierre del día anterior."
        value={
          ready ? (
            formatSignedMoney(metrics.dayPnl)
          ) : (
            <Skeleton className="h-4 w-24" />
          )
        }
        valueClassName={ready ? toneClass(metrics.dayPnl) : "text-fg"}
        delta={
          ready ? (
            <>
              <span className={cn("num font-medium", toneClass(metrics.dayPnl))}>
                {formatSignedPercent(metrics.dayPnlPercent)}
              </span>
              <span className="text-dim">hoy</span>
            </>
          ) : (
            <Skeleton className="h-2.5 w-20" />
          )
        }
        chart={<MiniSpark values={daySeries} tone={dayTone} />}
      />
      <KpiCard
        title="Exposición"
        info="Porcentaje de tu patrimonio invertido en el mercado. El resto es efectivo."
        value={
          ready ? (
            formatPercent(metrics.exposurePercent)
          ) : (
            <Skeleton className="h-4 w-14" />
          )
        }
        delta={
          ready ? (
            <>
              <span className="num text-fg/85">
                {formatPercent(metrics.cashPercent)}
              </span>
              <span className="text-dim">en efectivo</span>
            </>
          ) : (
            <Skeleton className="h-2.5 w-24" />
          )
        }
        chart={
          ready ? (
            <div className="flex h-full w-full items-center">
              <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-white/[0.07]">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#16A34A] to-[#4ADE80] transition-[width] duration-300"
                  style={{ width: `${exposure}%` }}
                />
              </div>
            </div>
          ) : (
            <div className="flex h-full w-full items-center">
              <Skeleton className="h-1.5 w-full rounded-full" />
            </div>
          )
        }
      />
      <KpiCard
        title="En pantalla"
        info="Cotización y variación de hoy del activo que estás viendo en el gráfico."
        value={
          selectedQuote ? (
            formatQuotePrice(selectedSymbol, selectedQuote.price)
          ) : (
            <Skeleton className="h-4 w-24" />
          )
        }
        delta={
          selectedQuote ? (
            <>
              <span
                className={cn(
                  "num font-medium",
                  toneClass(selectedQuote.changePercent),
                )}
              >
                {formatSignedPercent(selectedQuote.changePercent)}
              </span>
              <span className="text-dim">hoy</span>
            </>
          ) : (
            <Skeleton className="h-2.5 w-16" />
          )
        }
        chart={
          selectedSpark && selectedSpark.length > 1 ? (
            <MiniSpark values={selectedSpark} tone={selectedTrend} />
          ) : (
            <Skeleton className="h-full w-full rounded-[6px]" />
          )
        }
      />
    </div>
  );
}
