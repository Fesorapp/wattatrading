import * as React from "react";
import { AlertTriangle, Inbox, Info, Layers, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { OptionsChainTable } from "@/components/options/OptionsChainTable";
import { OptionsSummary } from "@/components/options/OptionsSummary";
import { api } from "@/lib/api";
import { formatTime } from "@/lib/format";
import { daysToExpiry, nearestStrike, pickExpiries } from "@/lib/options";
import type { OptionChain } from "@/lib/options";
import type { OptionsSnapshot } from "@/lib/types";
import { cn } from "@/lib/utils";

export interface OptionsPanelProps {
  symbol: string;
  spot?: number | null;
  className?: string;
}

const EMPTY_MESSAGE = "Opciones disponibles solo para acciones y ETF.";
const DEFAULT_ERROR = "No se pudieron cargar las opciones.";

const expiryDateFormatter = new Intl.DateTimeFormat("es-ES", {
  day: "numeric",
  month: "short",
  year: "numeric",
});
const dayFormatter = new Intl.NumberFormat("es-ES", { maximumFractionDigits: 0 });

interface DataState {
  key: string;
  symbol: string;
  snapshot: OptionsSnapshot;
}

interface FailureState {
  key: string;
  message: string;
}

function describeError(error: unknown): string {
  if (error instanceof Error && error.message.trim()) return error.message.trim();
  if (typeof error === "string" && error.trim()) return error.trim();
  return DEFAULT_ERROR;
}

function expiryLabel(timestamp: number): string {
  return expiryDateFormatter.format(new Date(timestamp));
}

function daysLabel(days: number): string {
  if (days <= 0) return "vence hoy";
  if (days === 1) return "1 día";
  return `${dayFormatter.format(days)} días`;
}

function finiteSpot(value: number | null | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
}

function callsOf(snapshot: OptionsSnapshot): OptionsSnapshot["calls"] {
  return Array.isArray(snapshot.calls) ? snapshot.calls : [];
}

function putsOf(snapshot: OptionsSnapshot): OptionsSnapshot["puts"] {
  return Array.isArray(snapshot.puts) ? snapshot.puts : [];
}

function hasContracts(snapshot: OptionsSnapshot): boolean {
  return callsOf(snapshot).length > 0 || putsOf(snapshot).length > 0;
}

function buildExpiries(snapshot: OptionsSnapshot | null): number[] {
  if (!snapshot) return [];
  const raw = Array.isArray(snapshot.expirations) ? snapshot.expirations : [];
  const list = pickExpiries(raw, 4);
  const current = snapshot.expiration;
  if (Number.isFinite(current) && current > 0 && !list.includes(current)) {
    list.pop();
    list.push(current);
    list.sort((a, b) => a - b);
  }
  return list;
}

function LoadingState() {
  return (
    <div
      className="flex-1 space-y-3 p-4"
      aria-busy="true"
      aria-label="Cargando cadena de opciones"
    >
      <div className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-2">
        {Array.from({ length: 7 }, (_, index) => (
          <Skeleton key={index} className="h-[68px] rounded-[10px]" />
        ))}
      </div>
      <div className="overflow-hidden rounded-[10px] border border-line">
        <Skeleton className="h-9 rounded-none" />
        <div className="space-y-2 p-3">
          {Array.from({ length: 9 }, (_, index) => (
            <Skeleton key={index} className="h-5 rounded-[5px]" />
          ))}
        </div>
      </div>
    </div>
  );
}

function EmptyState({ message }: { message: string }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 py-12 text-center">
      <span className="flex h-10 w-10 items-center justify-center rounded-full border border-line bg-panel-2 text-muted">
        <Inbox className="h-4 w-4" aria-hidden="true" />
      </span>
      <p className="max-w-sm text-[12.5px] leading-relaxed text-muted">{message}</p>
    </div>
  );
}

function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 py-12 text-center">
      <span
        className="flex h-10 w-10 items-center justify-center rounded-full border border-line bg-panel-2"
        style={{ color: "var(--down)" }}
      >
        <AlertTriangle className="h-4 w-4" aria-hidden="true" />
      </span>
      <div className="space-y-1">
        <p className="text-[12.5px] font-medium text-fg">No se pudieron cargar las opciones</p>
        {message !== DEFAULT_ERROR ? (
          <p className="max-w-md text-[11.5px] leading-relaxed text-muted">{message}</p>
        ) : null}
      </div>
      <Button variant="default" size="sm" onClick={onRetry}>
        <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
        Reintentar
      </Button>
    </div>
  );
}

interface OptionsContentProps {
  snapshot: OptionsSnapshot;
  spotProp: number | null;
}

function OptionsContent({ snapshot, spotProp }: OptionsContentProps) {
  const chain = React.useMemo<OptionChain>(
    () => ({ calls: callsOf(snapshot), puts: putsOf(snapshot) }),
    [snapshot],
  );
  const spot = finiteSpot(spotProp) ?? finiteSpot(snapshot.underlyingPrice);
  const atmStrike = nearestStrike(chain, spot);

  return (
    <div className="flex flex-col gap-3 p-4">
      <OptionsSummary chain={chain} spot={spot} expiration={snapshot.expiration} />
      <div className="overflow-hidden rounded-[10px] border border-line bg-panel">
        <OptionsChainTable chain={chain} spot={spot} atmStrike={atmStrike} />
      </div>
    </div>
  );
}

export function OptionsPanel({ symbol, spot, className }: OptionsPanelProps) {
  const [selection, setSelection] = React.useState<{
    symbol: string;
    expiration: number | null;
  }>({ symbol, expiration: null });
  if (selection.symbol !== symbol) {
    setSelection({ symbol, expiration: null });
  }
  const activeExpiration = selection.symbol === symbol ? selection.expiration : null;
  const [data, setData] = React.useState<DataState | null>(null);
  const [failure, setFailure] = React.useState<FailureState | null>(null);
  const [attempt, setAttempt] = React.useState(0);

  React.useEffect(() => {
    if (!symbol) return;
    let cancelled = false;
    const key = `${symbol}|${activeExpiration ?? ""}`;
    api
      .fetchOptions(symbol, activeExpiration)
      .then((snapshot) => {
        if (!cancelled) setData({ key, symbol, snapshot });
      })
      .catch((error: unknown) => {
        if (!cancelled) setFailure({ key, message: describeError(error) });
      });
    return () => {
      cancelled = true;
    };
  }, [symbol, activeExpiration, attempt]);

  const requestKey = `${symbol}|${activeExpiration ?? ""}`;
  const dataForSymbol = data && data.symbol === symbol ? data : null;
  const activeSnapshot =
    dataForSymbol && dataForSymbol.key === requestKey ? dataForSymbol.snapshot : null;
  const shellSnapshot = activeSnapshot ?? dataForSymbol?.snapshot ?? null;
  const error = failure && failure.key === requestKey ? failure.message : null;

  const expiries = React.useMemo(() => buildExpiries(shellSnapshot), [shellSnapshot]);
  const selectedExpiration =
    activeExpiration != null && expiries.includes(activeExpiration)
      ? activeExpiration
      : (shellSnapshot?.expiration ?? expiries[0] ?? null);

  const reload = React.useCallback(() => {
    setData(null);
    setFailure(null);
    setAttempt((value) => value + 1);
  }, []);

  const handleExpirationChange = React.useCallback(
    (value: string) => {
      const next = Number(value);
      if (!Number.isFinite(next) || next <= 0) return;
      setSelection({ symbol, expiration: next });
    },
    [symbol],
  );

  let body: React.ReactNode;
  if (!symbol) {
    body = <EmptyState message={EMPTY_MESSAGE} />;
  } else if (error) {
    body = <ErrorState message={error} onRetry={reload} />;
  } else if (!activeSnapshot) {
    body = <LoadingState />;
  } else if (!hasContracts(activeSnapshot)) {
    body = <EmptyState message={EMPTY_MESSAGE} />;
  } else {
    body = <OptionsContent snapshot={activeSnapshot} spotProp={spot ?? null} />;
  }

  return (
    <section
      aria-label="Cadenas de opciones"
      className={cn("panel flex min-h-0 flex-col overflow-hidden", className)}
    >
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] border border-line bg-panel-2 text-brand">
            <Layers className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="text-[10px] font-medium uppercase tracking-[0.1em] text-dim">
              Cadenas de opciones
            </p>
            <p className="num truncate text-[13px] font-semibold leading-tight text-fg">
              {symbol || "—"}
            </p>
          </div>
        </div>

        {shellSnapshot && expiries.length > 0 ? (
          <div className="flex items-center gap-1.5">
            <Select
              value={selectedExpiration != null ? String(selectedExpiration) : undefined}
              onValueChange={handleExpirationChange}
            >
              <SelectTrigger className="h-8 min-w-[210px]" aria-label="Vencimiento">
                <SelectValue placeholder="Vencimiento" />
              </SelectTrigger>
              <SelectContent>
                {expiries.map((timestamp) => (
                  <SelectItem key={timestamp} value={String(timestamp)}>
                    <span>{expiryLabel(timestamp)}</span>
                    <span className="num ml-2 text-[11px] text-muted">
                      {daysLabel(daysToExpiry(timestamp))}
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={reload}
              aria-label="Actualizar cadena de opciones"
              title="Actualizar"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          </div>
        ) : null}
      </header>

      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">{body}</div>

      <footer className="flex shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-line px-4 py-2.5 text-[10.5px] leading-relaxed text-dim">
        <span className="inline-flex items-center gap-1.5">
          <Info className="h-3 w-3 shrink-0" aria-hidden="true" />
          Información solo informativa. Las cotizaciones pueden ir con retraso.
        </span>
        {activeSnapshot ? (
          <span className="num">
            Fuente: Yahoo Finance · Actualizado {formatTime(activeSnapshot.fetchedAt)}
          </span>
        ) : null}
      </footer>
    </section>
  );
}
