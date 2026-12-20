import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import { formatQuotePrice, formatSignedPercent } from "@/lib/format";
import { TICKER_SYMBOLS } from "@/lib/market";
import type { Quote } from "@/lib/types";
import { cn } from "@/lib/utils";

const SHORT_LABELS: Record<string, string> = {
  "^GSPC": "S&P 500",
  "^IXIC": "NASDAQ",
  "^DJI": "DOW 30",
  "^RUT": "RUSSELL 2000",
  "^VIX": "VIX",
  "^TNX": "US 10A",
  "BTC-USD": "BTC",
  "ETH-USD": "ETH",
  "EURUSD=X": "EUR/USD",
  "GC=F": "ORO",
  "CL=F": "WTI",
};

export function TickerMarquee({
  quotes,
  ready,
  onSelect,
  symbols,
}: {
  quotes: Record<string, Quote>;
  ready: boolean;
  onSelect: (symbol: string) => void;
  /** Símbolos de la cinta; por defecto, los índices y activos principales. */
  symbols?: string[];
}) {
  const strip = symbols && symbols.length > 0 ? symbols : TICKER_SYMBOLS;
  return (
    <div
      className="marquee-mask relative flex h-[34px] shrink-0 items-center overflow-hidden border-b border-line/70 bg-[#0B0D12]/60"
      aria-label="Cinta de cotizaciones"
    >
      {!ready ? (
        <div className="flex items-center gap-7 px-4">
          {Array.from({ length: 9 }).map((_, index) => (
            <div key={index} className="skeleton h-3 w-24 rounded" />
          ))}
        </div>
      ) : (
        <div className="marquee-track flex w-max items-center">
          {[0, 1].map((copy) => (
            <div
              key={copy}
              className="flex shrink-0 items-center"
              aria-hidden={copy === 1 ? true : undefined}
            >
              {strip.map((symbol) => {
                const quote = quotes[symbol];
                if (!quote) return null;
                const pct = quote.changePercent ?? 0;
                const up = pct >= 0;
                return (
                  <button
                    key={`${copy}-${symbol}`}
                    type="button"
                    tabIndex={copy === 1 ? -1 : 0}
                    onClick={() => onSelect(symbol)}
                    className="group flex items-center gap-2 border-r border-line/60 px-4 py-1.5 text-left transition-colors duration-150 hover:bg-white/[0.035] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white/15"
                  >
                    <span className="num text-[10.5px] font-medium uppercase tracking-[0.08em] text-muted transition-colors group-hover:text-fg">
                      {SHORT_LABELS[symbol] ?? symbol}
                    </span>
                    <span className="num text-[11.5px] text-fg/90">
                      {formatQuotePrice(symbol, quote.price)}
                    </span>
                    <span
                      className={cn(
                        "num inline-flex items-center gap-0.5 text-[10.5px]",
                        up ? "text-up" : "text-down",
                      )}
                    >
                      {up ? (
                        <ArrowUpRight className="h-3 w-3" />
                      ) : (
                        <ArrowDownRight className="h-3 w-3" />
                      )}
                      {formatSignedPercent(pct)}
                    </span>
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
