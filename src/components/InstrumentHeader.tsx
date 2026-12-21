import * as React from "react";
import { motion } from "motion/react";
import {
  ArrowDownRight,
  ArrowUpRight,
  Maximize2,
  RefreshCw,
  Star,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { intervalsForSymbol, prettySymbol } from "@/lib/catalog";
import {
  formatCompact,
  formatQuotePrice,
  formatSignedPercent,
  formatSignedQuoteChange,
} from "@/lib/format";
import {
  INTERVAL_BAR,
  INTERVAL_LABELS,
  INTERVAL_SHORT_LABELS,
  RANGES,
} from "@/lib/market";
import type {
  ChartResponse,
  IntervalKey,
  OrderSide,
  Quote,
  RangeKey,
} from "@/lib/types";
import { cn } from "@/lib/utils";

const TYPE_LABEL: Record<string, string> = {
  EQUITY: "Acción",
  ETF: "ETF",
  INDEX: "Índice",
  CRYPTOCURRENCY: "Cripto",
  CURRENCY: "Divisa",
  FUTURE: "Futuro",
};

function marketLabel(
  symbol: string,
  quote: Quote | undefined,
  instrumentType?: string | null,
): string {
  // Los exchanges cripto (spot y futuros) cotizan 24 h.
  if (
    symbol.includes(":") ||
    instrumentType === "CRYPTOCURRENCY" ||
    quote?.quoteType === "CRYPTOCURRENCY"
  ) {
    return "24 h";
  }
  switch (quote?.marketState) {
    case "REGULAR":
      return "Mercado abierto";
    case "PRE":
    case "PREPRE":
      return "Preapertura";
    case "POST":
    case "POSTPOST":
      return "Postcierre";
    case "CLOSED":
    case "CLOSE":
      return "Mercado cerrado";
    default:
      return quote?.marketState ?? "";
  }
}

function Stat({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <span className="inline-flex items-baseline gap-1.5 whitespace-nowrap">
      <span className="text-[10px] font-medium uppercase tracking-[0.09em] text-dim">
        {label}
      </span>
      <span className="num text-[11px] text-fg/85">{children}</span>
    </span>
  );
}

export interface InstrumentHeaderProps {
  symbol: string;
  fallbackName?: string;
  quote?: Quote;
  meta?: ChartResponse | null;
  rangeKey: RangeKey;
  intervalKey: IntervalKey;
  onRange: (key: RangeKey) => void;
  onInterval: (key: IntervalKey) => void;
  onRefresh: () => void;
  onExpand: () => void;
  refreshing: boolean;
  inWatchlist: boolean;
  onToggleWatchlist: () => void;
  tradable: boolean;
  onTrade: (side: OrderSide) => void;
}

export function InstrumentHeader({
  symbol,
  fallbackName,
  quote,
  meta,
  rangeKey,
  intervalKey,
  onRange,
  onInterval,
  onRefresh,
  onExpand,
  refreshing,
  inWatchlist,
  onToggleWatchlist,
  tradable,
  onTrade,
}: InstrumentHeaderProps) {
  const handleMove = (event: React.MouseEvent<HTMLDivElement>) => {
    const el = event.currentTarget;
    const rect = el.getBoundingClientRect();
    el.style.setProperty("--mx", `${event.clientX - rect.left}px`);
    el.style.setProperty("--my", `${event.clientY - rect.top}px`);
  };

  const price = quote?.price ?? meta?.regularMarketPrice ?? null;
  const previousClose = quote?.previousClose ?? meta?.previousClose ?? null;
  const change =
    quote?.change ??
    (price != null && previousClose != null ? price - previousClose : null);
  const changePercent =
    quote?.changePercent ??
    (change != null && previousClose ? (change / previousClose) * 100 : null);
  const name = quote?.name ?? meta?.name ?? fallbackName ?? symbol;
  const instrumentType = quote?.quoteType ?? meta?.instrumentType;
  const exchange = quote?.exchange ?? meta?.exchange;
  const dayHigh = quote?.dayHigh ?? meta?.dayHigh ?? null;
  const dayLow = quote?.dayLow ?? meta?.dayLow ?? null;
  const high52 = quote?.fiftyTwoWeekHigh ?? meta?.fiftyTwoWeekHigh ?? null;
  const low52 = quote?.fiftyTwoWeekLow ?? meta?.fiftyTwoWeekLow ?? null;
  const volume = quote?.volume ?? meta?.volume ?? null;
  const currency = quote?.currency ?? meta?.currency ?? "USD";

  const up = changePercent != null ? changePercent > 0 : null;
  const tone =
    changePercent == null || changePercent === 0
      ? "text-muted"
      : up
        ? "text-up"
        : "text-down";
  const typeLabel = instrumentType ? TYPE_LABEL[instrumentType] : undefined;
  const displaySymbol = prettySymbol(symbol);
  const allowedIntervals = intervalsForSymbol(symbol);
  const intervalButtons = INTERVAL_BAR.filter((interval) =>
    allowedIntervals.includes(interval),
  );

  return (
    <motion.section
      key={symbol}
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18, ease: [0.2, 0, 0, 1] }}
      className="spotlight panel relative shrink-0 overflow-hidden px-4 pb-3 pt-3.5 max-lg:px-3 max-lg:pb-2.5 max-lg:pt-3"
      onMouseMove={handleMove}
    >
      <div className="relative flex flex-wrap items-start justify-between gap-x-6 gap-y-2.5 max-lg:gap-x-0 max-lg:gap-y-2">
        <div className="min-w-0 max-lg:w-full">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <h1 className="num text-[19px] font-semibold leading-none tracking-[-0.01em] text-fg">
              {displaySymbol}
            </h1>
            <span className="max-w-[300px] truncate text-[12.5px] text-muted" title={name}>
              {name}
            </span>
            {exchange ? <Badge variant="neutral">{exchange}</Badge> : null}
            {typeLabel ? <Badge variant="neutral">{typeLabel}</Badge> : null}
            {!tradable ? <Badge variant="warn">Solo seguimiento</Badge> : null}
          </div>
          <div className="mt-2.5 flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
            <span className="num text-[30px] font-semibold leading-none tracking-[-0.02em] text-fg max-sm:text-[26px]">
              {formatQuotePrice(symbol, price)}
            </span>
            <span
              className={cn(
                "num inline-flex items-center gap-0.5 text-[13px] font-medium",
                tone,
              )}
            >
              {changePercent != null ? (
                up ? (
                  <ArrowUpRight className="h-3.5 w-3.5" />
                ) : (
                  <ArrowDownRight className="h-3.5 w-3.5" />
                )
              ) : null}
              {change != null
                ? formatSignedQuoteChange(symbol, change, price != null && price < 1 ? 4 : 2)
                : "—"}
              {changePercent != null ? ` (${formatSignedPercent(changePercent)})` : ""}
            </span>
            <span className="text-[10.5px] text-dim">
              {currency}
              {marketLabel(symbol, quote, instrumentType)
                ? ` · ${marketLabel(symbol, quote, instrumentType)}`
                : ""}
            </span>
          </div>
        </div>

        <div className="ml-auto flex flex-col items-end gap-2 max-lg:ml-0 max-lg:w-full max-lg:items-stretch max-lg:gap-1.5">
          <div className="flex flex-wrap items-center justify-end gap-1.5 max-lg:justify-start max-lg:gap-1">
            <div
              className="flex items-center rounded-[10px] border border-line bg-panel-2 p-0.5 max-lg:max-w-full max-lg:flex-nowrap max-lg:overflow-x-auto max-lg:[scrollbar-width:none] max-lg:[&::-webkit-scrollbar]:hidden"
              role="group"
              aria-label="Intervalo de las velas"
            >
              {intervalButtons.map((interval) => (
                <button
                  key={interval}
                  type="button"
                  onClick={() => onInterval(interval)}
                  aria-pressed={interval === intervalKey}
                  title={INTERVAL_LABELS[interval]}
                  className={cn(
                    "num h-7 min-w-[26px] shrink-0 rounded-[8px] px-1.5 text-[11px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 max-lg:h-8 max-lg:min-w-[34px]",
                    interval === intervalKey
                      ? "bg-brand/15 text-brand shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]"
                      : "text-muted hover:text-fg",
                  )}
                >
                  {INTERVAL_SHORT_LABELS[interval]}
                </button>
              ))}
            </div>
            <div
              className="flex items-center rounded-[10px] border border-line bg-panel-2 p-0.5 max-lg:max-w-full max-lg:flex-nowrap max-lg:overflow-x-auto max-lg:[scrollbar-width:none] max-lg:[&::-webkit-scrollbar]:hidden"
              role="group"
              aria-label="Rango temporal"
            >
              {RANGES.map((r) => (
                <button
                  key={r.key}
                  type="button"
                  onClick={() => onRange(r.key)}
                  aria-pressed={r.key === rangeKey}
                  className={cn(
                    "h-7 shrink-0 rounded-[8px] px-2 text-[11.5px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 max-lg:h-8 max-lg:px-2.5",
                    r.key === rangeKey
                      ? "bg-white/[0.09] text-fg shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]"
                      : "text-muted hover:text-fg",
                  )}
                >
                  {r.key}
                </button>
              ))}
            </div>
            <Button
              variant="ghost"
              size="icon"
              onClick={onRefresh}
              aria-label="Actualizar gráfico"
              title="Actualizar gráfico"
            >
              <RefreshCw
                className={cn(
                  "h-3.5 w-3.5",
                  refreshing ? "animate-spin" : undefined,
                )}
              />
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={onExpand}
              title="Abrir visor ampliado con dibujos, indicadores y métricas"
              className="max-lg:h-8"
            >
              <Maximize2 className="h-3 w-3" />
              Visor
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={onToggleWatchlist}
              className="max-lg:h-8 max-lg:w-8"
              aria-label={
                inWatchlist
                  ? `Quitar ${displaySymbol} de la lista`
                  : `Añadir ${displaySymbol} a la lista`
              }
              title={inWatchlist ? "Quitar de la lista" : "Añadir a la lista"}
            >
              <Star
                className={cn(
                  "h-3.5 w-3.5",
                  inWatchlist ? "fill-warn text-warn" : undefined,
                )}
              />
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={!tradable}
              onClick={() => onTrade("buy")}
              className="max-lg:h-9"
              title={!tradable ? "Los índices son solo de seguimiento" : undefined}
            >
              Comprar
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={!tradable}
              onClick={() => onTrade("sell")}
              className="max-lg:h-9"
              title={!tradable ? "Los índices son solo de seguimiento" : undefined}
            >
              Vender
            </Button>
          </div>
        </div>
      </div>

      <Separator className="my-3" />

      <div className="relative flex flex-wrap items-center gap-x-5 gap-y-1.5 max-lg:gap-x-4 max-lg:gap-y-1">
        <Stat label="Cierre ant.">{formatQuotePrice(symbol, previousClose)}</Stat>
        <Stat label="Rango día">
          {formatQuotePrice(symbol, dayLow)} – {formatQuotePrice(symbol, dayHigh)}
        </Stat>
        <Stat label="52 semanas">
          {formatQuotePrice(symbol, low52)} – {formatQuotePrice(symbol, high52)}
        </Stat>
        <Stat label="Volumen">{formatCompact(volume)}</Stat>
      </div>
    </motion.section>
  );
}
