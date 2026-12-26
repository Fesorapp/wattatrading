/**
 * Panel compacto de profundidad de mercado (DOM / Libro de órdenes L2, solo lectura).
 * Solo consulta la API mientras está montado y visible para no consumir red ni RAM.
 */
import * as React from "react";
import { Loader2, RefreshCw, X } from "lucide-react";
import { api } from "@/lib/api";
import { prettySymbol } from "@/lib/catalog";
import { formatQuotePrice } from "@/lib/format";
import {
  buildOrderBookSnapshot,
  supportsOrderBook,
  type OrderBookSnapshot,
} from "@/lib/orderBook";
import { cn } from "@/lib/utils";

export interface OrderBookPanelProps {
  symbol: string;
  levels?: number;
  pollMs?: number;
  onClose?: () => void;
  className?: string;
}

function formatSize(size: number): string {
  if (!Number.isFinite(size)) return "—";
  if (size >= 1000) return size.toLocaleString("es-ES", { maximumFractionDigits: 1 });
  if (size >= 1) return size.toLocaleString("es-ES", { maximumFractionDigits: 3 });
  return size.toLocaleString("es-ES", { maximumFractionDigits: 5 });
}

interface BookViewState {
  forSymbol: string;
  snapshot: OrderBookSnapshot | null;
  error: string | null;
  refreshing: boolean;
}

export function OrderBookPanel({
  symbol,
  levels = 12,
  pollMs = 2000,
  onClose,
  className,
}: OrderBookPanelProps) {
  const supported = supportsOrderBook(symbol);
  const [reloadNonce, setReloadNonce] = React.useState(0);
  const [state, setState] = React.useState<BookViewState>({
    forSymbol: symbol,
    snapshot: null,
    error: null,
    refreshing: false,
  });

  React.useEffect(() => {
    if (!supported) return;
    let cancelled = false;

    const load = async () => {
      try {
        const raw = await api.fetchOrderBook(symbol, levels);
        if (cancelled) return;
        setState({
          forSymbol: symbol,
          snapshot: buildOrderBookSnapshot(raw, levels),
          error: null,
          refreshing: false,
        });
      } catch (err) {
        if (cancelled) return;
        setState((prev) => ({
          forSymbol: symbol,
          snapshot: prev.forSymbol === symbol ? prev.snapshot : null,
          error: err instanceof Error ? err.message : "No se pudo leer el libro de órdenes.",
          refreshing: false,
        }));
      }
    };

    void load();
    const timer = window.setInterval(() => {
      void load();
    }, pollMs);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [symbol, levels, pollMs, supported, reloadNonce]);

  const currentMatch = state.forSymbol === symbol;
  const snapshot = supported && currentMatch ? state.snapshot : null;
  const error = supported && currentMatch ? state.error : null;
  const loading = supported && (!currentMatch || (!snapshot && !error) || state.refreshing);

  const asksReversed = React.useMemo(
    () => (snapshot ? [...snapshot.asks].reverse() : []),
    [snapshot],
  );
  const imbalancePct = snapshot ? Math.round(snapshot.imbalance * 100) : 0;
  const bidShare = snapshot ? Math.round(((snapshot.imbalance + 1) / 2) * 100) : 50;

  return (
    <div
      className={cn(
        "flex max-h-[calc(100%-24px)] w-[240px] flex-col overflow-y-auto rounded-[12px] border border-line bg-panel/95 p-2.5 text-[11px] shadow-2xl backdrop-blur-md",
        className,
      )}
    >
      <div className="mb-2 flex items-center justify-between gap-1.5">
        <div className="min-w-0">
          <p className="truncate text-[11.5px] font-semibold text-fg">
            Libro L2 · {prettySymbol(symbol)}
          </p>
          <p className="text-[10px] text-dim">
            {snapshot ? `${snapshot.exchange.toUpperCase()} · Solo lectura` : "Profundidad de mercado"}
          </p>
        </div>
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => {
              setState((prev) => ({ ...prev, refreshing: true }));
              setReloadNonce((n) => n + 1);
            }}
            disabled={!supported}
            title="Actualizar libro"
            aria-label="Actualizar libro"
            className="flex h-6 w-6 items-center justify-center rounded-md text-muted transition-colors hover:bg-white/[0.06] hover:text-fg disabled:opacity-35"
          >
            <RefreshCw className={cn("h-3 w-3", loading && "animate-spin")} />
          </button>
          {onClose ? (
            <button
              type="button"
              onClick={onClose}
              title="Cerrar libro L2"
              aria-label="Cerrar libro L2"
              className="flex h-6 w-6 items-center justify-center rounded-md text-muted transition-colors hover:bg-white/[0.06] hover:text-fg"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </div>
      </div>

      {!supported ? (
        <p className="rounded-[8px] border border-dashed border-line px-2.5 py-4 text-center text-[10.5px] text-muted">
          El libro L2 solo está disponible para símbolos de Binance, Coinbase o Bybit.
        </p>
      ) : error && !snapshot ? (
        <p className="rounded-[8px] border border-down/25 bg-down/10 px-2.5 py-3 text-center text-[10.5px] text-down">
          {error}
        </p>
      ) : !snapshot ? (
        <div className="flex items-center justify-center gap-1.5 py-6 text-muted">
          <Loader2 className="h-3.5 w-3.5 animate-spin text-brand" />
          Cargando…
        </div>
      ) : (
        <>
          <div className="mb-1 grid grid-cols-3 px-1 text-[9.5px] font-medium uppercase tracking-[0.06em] text-dim">
            <span>Precio</span>
            <span className="text-right">Cant.</span>
            <span className="text-right">Acum.</span>
          </div>

          <div className="flex flex-col gap-[1px]">
            {asksReversed.map((row) => {
              const pct =
                snapshot.maxCumulative > 0
                  ? Math.min(100, (row.cumulative / snapshot.maxCumulative) * 100)
                  : 0;
              return (
                <div
                  key={`a-${row.price}`}
                  className="num relative grid grid-cols-3 items-center rounded-[3px] px-1 py-[2px] text-[10.5px]"
                >
                  <span
                    className="pointer-events-none absolute inset-y-0 right-0 rounded-[3px] bg-down/15"
                    style={{ width: `${pct}%` }}
                  />
                  <span className="relative text-down">{formatQuotePrice(symbol, row.price)}</span>
                  <span className="relative text-right text-fg/90">{formatSize(row.size)}</span>
                  <span className="relative text-right text-dim">{formatSize(row.cumulative)}</span>
                </div>
              );
            })}
          </div>

          <div className="my-1.5 flex items-center justify-between rounded-[6px] border border-line/80 bg-white/[0.03] px-2 py-1 text-[10px]">
            <span className="text-muted">Spread</span>
            <span className="num font-medium text-fg">
              {snapshot.spread != null ? formatQuotePrice(symbol, snapshot.spread) : "—"}
              {snapshot.spreadPct != null ? (
                <span className="ml-1 text-dim">({snapshot.spreadPct.toFixed(3)}%)</span>
              ) : null}
            </span>
          </div>

          <div className="flex flex-col gap-[1px]">
            {snapshot.bids.map((row) => {
              const pct =
                snapshot.maxCumulative > 0
                  ? Math.min(100, (row.cumulative / snapshot.maxCumulative) * 100)
                  : 0;
              return (
                <div
                  key={`b-${row.price}`}
                  className="num relative grid grid-cols-3 items-center rounded-[3px] px-1 py-[2px] text-[10.5px]"
                >
                  <span
                    className="pointer-events-none absolute inset-y-0 right-0 rounded-[3px] bg-up/15"
                    style={{ width: `${pct}%` }}
                  />
                  <span className="relative text-up">{formatQuotePrice(symbol, row.price)}</span>
                  <span className="relative text-right text-fg/90">{formatSize(row.size)}</span>
                  <span className="relative text-right text-dim">{formatSize(row.cumulative)}</span>
                </div>
              );
            })}
          </div>

          <div className="mt-2 space-y-1 border-t border-line/70 pt-1.5">
            <div className="flex items-center justify-between text-[10px]">
              <span className="text-muted">Imbalance</span>
              <span
                className={cn(
                  "num font-medium",
                  imbalancePct > 0 ? "text-up" : imbalancePct < 0 ? "text-down" : "text-muted",
                )}
              >
                {imbalancePct > 0 ? "+" : ""}
                {imbalancePct}%
              </span>
            </div>
            <div className="flex h-1.5 overflow-hidden rounded-full bg-down/30">
              <div className="h-full bg-up/80 transition-all duration-300" style={{ width: `${bidShare}%` }} />
            </div>
          </div>
        </>
      )}
    </div>
  );
}
