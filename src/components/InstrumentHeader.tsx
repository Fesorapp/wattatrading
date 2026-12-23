import * as React from "react";
import { motion } from "motion/react";
import { Popover as PopoverPrimitive } from "radix-ui";
import {
  ArrowDownRight,
  ArrowUpRight,
  Check,
  ChevronDown,
  Maximize2,
  RefreshCw,
  Search,
  SlidersHorizontal,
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
  DEFAULT_TIMEFRAMES,
  INTERVAL_BAR,
  INTERVAL_LABELS,
  INTERVAL_SHORT_LABELS,
  RANGE_HINTS,
  RANGE_LABELS,
  RANGES,
} from "@/lib/market";
import type {
  ChartResponse,
  IntervalKey,
  OrderSide,
  Quote,
  RangeKey,
  WatchItem,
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
      <span className="text-[10px] font-medium uppercase tracking-[0.09em] text-dim max-lg:text-[9px]">
        {label}
      </span>
      <span className="num text-[11px] text-fg/85 max-lg:text-[10px]">{children}</span>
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
  /** Activos de la lista para el desplegable que abre el símbolo. */
  assets?: WatchItem[];
  quotes?: Record<string, Quote>;
  onSelectSymbol?: (symbol: string) => void;
  onOpenPalette?: () => void;
  /** Temporalidades elegidas para la barra de la cabecera. */
  timeframes?: IntervalKey[];
  onTimeframesChange?: (next: IntervalKey[]) => void;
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
  assets,
  quotes,
  onSelectSymbol,
  onOpenPalette,
  timeframes,
  onTimeframesChange,
}: InstrumentHeaderProps) {
  const [pickerOpen, setPickerOpen] = React.useState(false);
  const activeOptionRef = React.useRef<HTMLButtonElement | null>(null);
  React.useEffect(() => {
    if (!pickerOpen) return;
    const raf = requestAnimationFrame(() => {
      activeOptionRef.current?.scrollIntoView({ block: "nearest" });
    });
    return () => cancelAnimationFrame(raf);
  }, [pickerOpen]);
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
  const chosenTimeframes =
    timeframes && timeframes.length > 0 ? timeframes : INTERVAL_BAR;
  // El desplegable solo ofrece intervalos que el activo actual puede mostrar.
  const timeframeOptions = INTERVAL_BAR.filter((key) =>
    allowedIntervals.includes(key),
  );
  const chosenCount = timeframeOptions.filter((key) =>
    chosenTimeframes.includes(key),
  ).length;
  // La barra solo muestra las elegidas (más el intervalo activo si no está elegido).
  const intervalButtons = INTERVAL_BAR.filter(
    (interval) =>
      allowedIntervals.includes(interval) &&
      (chosenTimeframes.includes(interval) || interval === intervalKey),
  );
  const toggleTimeframe = (key: IntervalKey) => {
    if (chosenTimeframes.includes(key)) {
      if (chosenTimeframes.length <= 1) return;
      onTimeframesChange?.(
        INTERVAL_BAR.filter((item) => chosenTimeframes.includes(item) && item !== key),
      );
    } else {
      onTimeframesChange?.(
        INTERVAL_BAR.filter((item) => chosenTimeframes.includes(item) || item === key),
      );
    }
  };

  return (
    <motion.section
      key={symbol}
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18, ease: [0.2, 0, 0, 1] }}
      className="spotlight panel relative shrink-0 overflow-hidden px-4 pb-3 pt-3.5 max-lg:px-3 max-lg:pb-2 max-lg:pt-2.5"
      onMouseMove={handleMove}
    >
      <div className="relative flex flex-wrap items-start justify-between gap-x-6 gap-y-2.5 max-lg:gap-x-0 max-lg:gap-y-1.5">
        <div className="min-w-0 max-lg:w-full">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 max-lg:gap-x-2">
            <PopoverPrimitive.Root open={pickerOpen} onOpenChange={setPickerOpen}>
              <PopoverPrimitive.Trigger asChild>
                <button
                  type="button"
                  title="Cambiar de activo"
                  aria-label={`Cambiar de activo (ahora ${displaySymbol})`}
                  className="-my-1 -ml-1.5 inline-flex items-center gap-0.5 rounded-[8px] py-1 pl-1.5 pr-1 text-left transition-colors duration-150 hover:bg-white/[0.06] active:bg-white/[0.09] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 max-lg:-my-1.5 max-lg:py-1.5"
                >
                  <span className="num text-[19px] font-semibold leading-none tracking-[-0.01em] text-fg max-lg:text-[17px]">
                    {displaySymbol}
                  </span>
                  <ChevronDown
                    className={cn(
                      "h-3.5 w-3.5 text-muted transition-transform duration-150",
                      pickerOpen && "rotate-180",
                    )}
                  />
                </button>
              </PopoverPrimitive.Trigger>
              <PopoverPrimitive.Portal>
                <PopoverPrimitive.Content
                  side="bottom"
                  align="start"
                  sideOffset={8}
                  collisionPadding={12}
                  aria-label="Elegir activo"
                  onOpenAutoFocus={(event) => {
                    const target = activeOptionRef.current;
                    if (!target) return;
                    event.preventDefault();
                    target.focus({ preventScroll: true });
                  }}
                  className="panel z-[70] flex w-[286px] max-w-[calc(100vw-1.5rem)] origin-[var(--radix-popover-content-transform-origin)] flex-col overflow-hidden p-0 outline-none data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 data-[state=closed]:duration-100 data-[state=open]:duration-150"
                >
                  <div className="flex items-baseline justify-between gap-2 border-b border-line px-3 pb-2 pt-2.5">
                    <span className="text-[9.5px] font-semibold uppercase tracking-[0.14em] text-dim">
                      Elegir activo
                    </span>
                    {assets && assets.length > 0 ? (
                      <span className="num text-[10px] text-dim">
                        {assets.length} en la lista
                      </span>
                    ) : null}
                  </div>
                  <div
                    className="max-h-[min(56vh,344px)] overflow-y-auto p-1.5"
                    role="listbox"
                    aria-label="Activos de la lista"
                  >
                    {assets && assets.length > 0 ? (
                      assets.map((asset) => {
                        const assetQuote = quotes?.[asset.symbol];
                        const pct = assetQuote?.changePercent ?? null;
                        const active = asset.symbol === symbol;
                        return (
                          <button
                            key={asset.symbol}
                            ref={active ? activeOptionRef : undefined}
                            type="button"
                            role="option"
                            aria-selected={active}
                            onClick={() => {
                              setPickerOpen(false);
                              if (!active) onSelectSymbol?.(asset.symbol);
                            }}
                            className={cn(
                              "flex w-full items-center gap-2 rounded-[9px] px-2 py-1.5 text-left transition-colors duration-150 hover:bg-white/[0.06] active:bg-white/[0.09] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20",
                              active && "bg-white/[0.07]",
                            )}
                          >
                            <span className="min-w-0 flex-1">
                              <span className="flex items-center gap-1.5">
                                <span className="num text-[12px] font-semibold leading-tight text-fg">
                                  {prettySymbol(asset.symbol)}
                                </span>
                                {active ? (
                                  <Check className="h-3 w-3 shrink-0 text-brand" />
                                ) : null}
                              </span>
                              <span className="block truncate text-[10px] leading-tight text-muted">
                                {asset.name}
                              </span>
                            </span>
                            <span className="flex shrink-0 flex-col items-end gap-px">
                              <span className="num text-[11px] leading-tight text-fg/90">
                                {assetQuote
                                  ? formatQuotePrice(asset.symbol, assetQuote.price)
                                  : "—"}
                              </span>
                              <span
                                className={cn(
                                  "num text-[10px] leading-tight",
                                  pct == null
                                    ? "text-dim"
                                    : pct >= 0
                                      ? "text-up"
                                      : "text-down",
                                )}
                              >
                                {pct != null ? formatSignedPercent(pct) : ""}
                              </span>
                            </span>
                          </button>
                        );
                      })
                    ) : (
                      <p className="px-2 py-3 text-[11px] text-muted">
                        La lista de seguimiento está vacía.
                      </p>
                    )}
                  </div>
                  {onOpenPalette ? (
                    <div className="border-t border-line p-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setPickerOpen(false);
                          onOpenPalette();
                        }}
                        className="flex w-full items-center gap-2 rounded-[9px] px-2 py-2 text-left text-[11.5px] font-medium text-muted transition-colors duration-150 hover:bg-white/[0.06] hover:text-fg active:bg-white/[0.09] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20"
                      >
                        <Search className="h-3.5 w-3.5 shrink-0 text-dim" />
                        Buscar otro activo…
                      </button>
                    </div>
                  ) : null}
                </PopoverPrimitive.Content>
              </PopoverPrimitive.Portal>
            </PopoverPrimitive.Root>
            <span
              className="max-w-[300px] truncate text-[12.5px] text-muted max-lg:max-w-[168px] max-lg:text-[11.5px]"
              title={name}
            >
              {name}
            </span>
            {exchange ? (
              <Badge variant="neutral" className="max-lg:px-1.5 max-lg:text-[9.5px]">
                {exchange}
              </Badge>
            ) : null}
            {typeLabel ? (
              <Badge variant="neutral" className="max-lg:px-1.5 max-lg:text-[9.5px]">
                {typeLabel}
              </Badge>
            ) : null}
            {!tradable ? (
              <Badge variant="warn" className="max-lg:px-1.5 max-lg:text-[9.5px]">
                Solo seguimiento
              </Badge>
            ) : null}
          </div>
          <div className="mt-2.5 flex flex-wrap items-baseline gap-x-2.5 gap-y-1 max-lg:mt-2">
            <span className="num text-[30px] font-semibold leading-none tracking-[-0.02em] text-fg max-lg:text-[24px]">
              {formatQuotePrice(symbol, price)}
            </span>
            <span
              className={cn(
                "num inline-flex items-center gap-0.5 text-[13px] font-medium max-lg:text-[12px]",
                tone,
              )}
            >
              {changePercent != null ? (
                up ? (
                  <ArrowUpRight className="h-3.5 w-3.5 max-lg:h-3 max-lg:w-3" />
                ) : (
                  <ArrowDownRight className="h-3.5 w-3.5 max-lg:h-3 max-lg:w-3" />
                )
              ) : null}
              {change != null
                ? formatSignedQuoteChange(symbol, change, price != null && price < 1 ? 4 : 2)
                : "—"}
              {changePercent != null ? ` (${formatSignedPercent(changePercent)})` : ""}
            </span>
            <span className="text-[10.5px] text-dim max-lg:text-[10px]">
              {currency}
              {marketLabel(symbol, quote, instrumentType)
                ? ` · ${marketLabel(symbol, quote, instrumentType)}`
                : ""}
            </span>
          </div>
        </div>

        <div className="ml-auto flex flex-col items-end gap-2 max-lg:ml-0 max-lg:w-full max-lg:flex-row max-lg:flex-wrap max-lg:items-center max-lg:gap-1">
          <div className="flex flex-wrap items-center justify-end gap-1.5 max-lg:contents">
            <div
              className="flex items-center rounded-[10px] border border-line bg-panel-2 p-0.5 max-lg:order-1 max-lg:min-w-0 max-lg:flex-nowrap max-lg:overflow-x-auto max-lg:[scrollbar-width:none] max-lg:[&::-webkit-scrollbar]:hidden"
              role="group"
              aria-label="Intervalo de las velas"
            >
              <span className="shrink-0 pl-1.5 pr-1 text-[10px] font-semibold uppercase tracking-[0.08em] text-muted">
                Velas
              </span>
              {intervalButtons.map((interval) => (
                <button
                  key={interval}
                  type="button"
                  onClick={() => onInterval(interval)}
                  aria-pressed={interval === intervalKey}
                  title={INTERVAL_LABELS[interval]}
                  className={cn(
                    "num h-7 min-w-[26px] shrink-0 rounded-[8px] px-1.5 text-[11px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 max-lg:h-7 max-lg:min-w-[30px] max-lg:px-1 max-lg:text-[10px]",
                    interval === intervalKey
                      ? "bg-brand/15 text-brand shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]"
                      : "text-muted hover:text-fg",
                  )}
                >
                  {INTERVAL_SHORT_LABELS[interval]}
                </button>
              ))}
            </div>
            <PopoverPrimitive.Root>
              <PopoverPrimitive.Trigger asChild>
                <button
                  type="button"
                  title="Elegir temporalidades"
                  aria-label="Elegir temporalidades"
                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] border border-line bg-panel-2 text-muted transition-colors duration-150 hover:border-line-strong hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 max-lg:order-2 max-lg:ml-auto"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                </button>
              </PopoverPrimitive.Trigger>
              <PopoverPrimitive.Portal>
                <PopoverPrimitive.Content
                  side="bottom"
                  align="start"
                  sideOffset={8}
                  collisionPadding={12}
                  aria-label="Elegir temporalidades"
                  className="panel z-[70] flex w-[300px] max-w-[calc(100vw-1.5rem)] origin-[var(--radix-popover-content-transform-origin)] flex-col overflow-hidden p-0 outline-none data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 data-[state=closed]:duration-100 data-[state=open]:duration-150"
                >
                  <div className="border-b border-line px-3.5 py-3">
                    <p className="text-[12.5px] font-semibold text-fg">Temporalidades</p>
                    <p className="mt-0.5 text-[10.5px] leading-snug text-muted">
                      Elige las que quieres tener a mano. La barra se mantiene en una
                      sola línea.
                    </p>
                  </div>
                  <div
                    className="grid grid-cols-2 gap-1.5 p-3"
                    role="group"
                    aria-label="Temporalidades visibles"
                  >
                    {timeframeOptions.map((key) => {
                      const active = chosenTimeframes.includes(key);
                      const last = active && chosenTimeframes.length <= 1;
                      return (
                        <button
                          key={key}
                          type="button"
                          aria-pressed={active}
                          disabled={last}
                          title={
                            last
                              ? "Deja al menos una temporalidad visible"
                              : INTERVAL_LABELS[key]
                          }
                          onClick={() => toggleTimeframe(key)}
                          className={cn(
                            "flex items-center justify-between gap-1.5 rounded-[9px] border px-2 py-1.5 text-left text-[11px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 disabled:cursor-not-allowed disabled:opacity-50",
                            active
                              ? "border-brand/50 bg-brand/10 text-fg"
                              : "border-line bg-white/[0.02] text-muted hover:border-line-strong hover:bg-white/[0.04] hover:text-fg",
                          )}
                        >
                          <span className="flex items-center gap-1.5">
                            <span
                              aria-hidden="true"
                              className={cn(
                                "flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-[4px] border transition-colors duration-150",
                                active
                                  ? "border-brand bg-brand/25 text-brand"
                                  : "border-line-strong bg-white/[0.03]",
                              )}
                            >
                              {active ? <Check className="h-2.5 w-2.5" /> : null}
                            </span>
                            {INTERVAL_LABELS[key]}
                          </span>
                          <span className="num text-[9.5px] text-dim">
                            {INTERVAL_SHORT_LABELS[key]}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  <div className="flex items-center justify-between gap-2 border-t border-line px-3.5 py-2.5">
                    <span className="num text-[10px] text-dim">
                      {chosenCount} de {timeframeOptions.length}
                    </span>
                    <button
                      type="button"
                      onClick={() => onTimeframesChange?.([...DEFAULT_TIMEFRAMES])}
                      className="rounded-[7px] px-1.5 py-1 text-[10.5px] font-medium text-brand transition-colors duration-150 hover:bg-brand/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20"
                    >
                      Restablecer
                    </button>
                  </div>
                </PopoverPrimitive.Content>
              </PopoverPrimitive.Portal>
            </PopoverPrimitive.Root>
            <div
              className="flex items-center rounded-[10px] border border-line bg-panel-2 p-0.5 max-lg:hidden"
              role="group"
              aria-label="Rango temporal"
            >
              <span className="shrink-0 pl-1.5 pr-1 text-[10px] font-semibold uppercase tracking-[0.08em] text-muted">
                Rango
              </span>
              {RANGES.map((r) => (
                <button
                  key={r.key}
                  type="button"
                  onClick={() => onRange(r.key)}
                  aria-pressed={r.key === rangeKey}
                  title={RANGE_HINTS[r.key]}
                  className={cn(
                    "h-7 shrink-0 rounded-[8px] px-2 text-[11.5px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20",
                    r.key === rangeKey
                      ? "bg-white/[0.09] text-fg shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]"
                      : "text-muted hover:text-fg",
                  )}
                >
                  {RANGE_LABELS[r.key]}
                </button>
              ))}
            </div>
            <PopoverPrimitive.Root>
              <PopoverPrimitive.Trigger asChild>
                <button
                  type="button"
                  aria-label={`Rango temporal (${rangeKey})`}
                  title="Rango temporal"
                  className="inline-flex h-7 shrink-0 items-center gap-0.5 rounded-[8px] border border-line bg-panel-2 px-2 text-[10px] font-medium text-fg transition-colors duration-150 hover:border-line-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 max-lg:order-3 lg:hidden"
                >
                  {RANGE_LABELS[rangeKey]}
                  <ChevronDown className="h-3 w-3 text-muted" />
                </button>
              </PopoverPrimitive.Trigger>
              <PopoverPrimitive.Portal>
                <PopoverPrimitive.Content
                  side="bottom"
                  align="end"
                  sideOffset={8}
                  collisionPadding={12}
                  aria-label="Elegir rango temporal"
                  className="panel z-[70] flex w-[148px] max-w-[calc(100vw-1.5rem)] origin-[var(--radix-popover-content-transform-origin)] flex-col gap-0.5 p-1.5 outline-none data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 data-[state=closed]:duration-100 data-[state=open]:duration-150"
                >
                  {RANGES.map((r) => (
                    <PopoverPrimitive.Close asChild key={r.key}>
                      <button
                        type="button"
                        onClick={() => onRange(r.key)}
                        aria-pressed={r.key === rangeKey}
                        className={cn(
                          "flex items-center justify-between gap-2 rounded-[8px] px-2.5 py-1.5 text-left text-[11.5px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20",
                          r.key === rangeKey
                            ? "bg-white/[0.09] text-fg"
                            : "text-muted hover:bg-white/[0.06] hover:text-fg",
                        )}
                      >
                        {RANGE_LABELS[r.key]}
                        {r.key === rangeKey ? (
                          <Check className="h-3 w-3 text-brand" />
                        ) : null}
                      </button>
                    </PopoverPrimitive.Close>
                  ))}
                </PopoverPrimitive.Content>
              </PopoverPrimitive.Portal>
            </PopoverPrimitive.Root>
            <Button
              variant="ghost"
              size="icon"
              onClick={onRefresh}
              aria-label="Actualizar gráfico"
              title="Actualizar gráfico"
              className="max-lg:order-4 max-lg:h-8 max-lg:w-8"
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
              className="max-lg:order-5 max-lg:h-8 max-lg:px-2 max-lg:text-[10.5px]"
            >
              <Maximize2 className="h-3 w-3" />
              Visor
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 max-lg:contents">
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={onToggleWatchlist}
              className="max-lg:order-6 max-lg:ml-auto max-lg:h-8 max-lg:w-8"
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
              className="max-lg:order-7 max-lg:h-8 max-lg:px-2.5 max-lg:text-[10.5px]"
              title={!tradable ? "Los índices son solo de seguimiento" : undefined}
            >
              Comprar
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={!tradable}
              onClick={() => onTrade("sell")}
              className="max-lg:order-8 max-lg:h-8 max-lg:px-2.5 max-lg:text-[10.5px]"
              title={!tradable ? "Los índices son solo de seguimiento" : undefined}
            >
              Vender
            </Button>
          </div>
        </div>
      </div>

      <Separator className="my-3 max-lg:my-2" />

      <div className="relative flex flex-wrap items-center gap-x-5 gap-y-1.5 max-lg:gap-x-3.5 max-lg:gap-y-1">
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
