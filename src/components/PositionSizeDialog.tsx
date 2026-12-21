import * as React from "react";
import { Info } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { formatMoney, formatQuotePrice, priceDigits } from "@/lib/format";
import {
  atrFromBars,
  computePositionSize,
  FUTURES_CONTRACTS,
  futuresContracts,
  type PositionSide,
  type RiskMode,
} from "@/lib/positionSize";
import type { Candle } from "@/lib/types";
import { cn } from "@/lib/utils";

export interface PositionSizeDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  symbol: string;
  price?: number | null;
  bars?: Candle[];
  formatPrice?: (value: number) => string;
  className?: string;
}

const DASH = "—";

/** Deja solo dígitos y un separador decimal; acepta coma o punto (y separadores de miles). */
function sanitizeDecimal(raw: string): string {
  let text = raw.replace(/[^\d.,]/g, "");
  const hasComma = text.includes(",");
  const hasDot = text.includes(".");
  if (hasComma && hasDot) {
    if (text.lastIndexOf(",") > text.lastIndexOf(".")) {
      text = text.replace(/\./g, "").replace(",", ".");
    } else {
      text = text.replace(/,/g, "");
    }
  } else {
    text = text.replace(/,/g, ".");
  }
  const firstDot = text.indexOf(".");
  if (firstDot === -1) return text.slice(0, 14);
  return text.slice(0, firstDot + 1) + text.slice(firstDot + 1).replace(/\./g, "").slice(0, 8);
}

function parseDecimal(raw: string): number {
  const text = raw.trim().replace(",", ".");
  if (text === "" || text === ".") return Number.NaN;
  const value = Number(text);
  return Number.isFinite(value) ? value : Number.NaN;
}

function fmtNum(value: number | null | undefined, digits: number): string {
  if (value == null || !Number.isFinite(value)) return DASH;
  return new Intl.NumberFormat("es-ES", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value);
}

function fmtInt(value: number): string {
  if (!Number.isFinite(value)) return DASH;
  return new Intl.NumberFormat("es-ES", { maximumFractionDigits: 0 }).format(value);
}

function priceInputText(symbol: string, value: number): string {
  return value.toFixed(Math.max(2, priceDigits(symbol, value)));
}

function Stat({
  label,
  value,
  tone = null,
  strong = false,
}: {
  label: string;
  value: string;
  tone?: "up" | "down" | null;
  strong?: boolean;
}) {
  return (
    <div className="min-w-0">
      <div className="text-[10px] font-medium uppercase tracking-[0.08em] text-dim">
        {label}
      </div>
      <div
        className={cn(
          "num mt-0.5 truncate font-semibold",
          strong ? "text-[15px] text-fg" : "text-[13px]",
          !strong && tone === "up" ? "text-up" : undefined,
          !strong && tone === "down" ? "text-down" : undefined,
          !strong && tone == null ? "text-fg/90" : undefined,
        )}
      >
        {value}
      </div>
    </div>
  );
}

export function PositionSizeDialog({
  open,
  onOpenChange,
  symbol,
  price,
  bars,
  formatPrice,
  className,
}: PositionSizeDialogProps) {
  const [account, setAccount] = React.useState("10000");
  const [riskMode, setRiskMode] = React.useState<RiskMode>("pct");
  const [riskValue, setRiskValue] = React.useState("1");
  const [side, setSide] = React.useState<PositionSide>("long");
  // null = el usuario aún no ha escrito la entrada: se muestra el precio de referencia.
  const [entry, setEntry] = React.useState<string | null>(null);
  const [stop, setStop] = React.useState("");
  const [target, setTarget] = React.useState("");
  const [trackedSymbol, setTrackedSymbol] = React.useState(symbol);

  // Al cambiar de activo se reinician los campos dependientes del precio.
  if (trackedSymbol !== symbol) {
    setTrackedSymbol(symbol);
    setEntry(null);
    setStop("");
    setTarget("");
  }

  const formatValue = (value: number): string =>
    formatPrice ? formatPrice(value) : formatQuotePrice(symbol, value);

  const atr = React.useMemo(() => {
    if (!bars || bars.length === 0) return null;
    return atrFromBars(bars, 14);
  }, [bars]);

  const fallbackPrice =
    price != null && Number.isFinite(price) && price > 0 ? price : null;
  const entryValue =
    entry ?? (fallbackPrice != null ? priceInputText(symbol, fallbackPrice) : "");
  const parsedEntry = parseDecimal(entryValue);
  const stopBase =
    Number.isFinite(parsedEntry) && parsedEntry > 0 ? parsedEntry : fallbackPrice;
  const canApplyAtr = atr != null && atr > 0 && stopBase != null;

  const applyAtrStop = () => {
    if (atr == null || atr <= 0 || stopBase == null) return;
    const nextStop = side === "long" ? stopBase - atr * 1.5 : stopBase + atr * 1.5;
    if (nextStop > 0 && Number.isFinite(nextStop)) {
      setStop(priceInputText(symbol, nextStop));
    }
  };

  const switchRiskMode = (next: RiskMode) => {
    if (next === riskMode) return;
    const value = parseDecimal(riskValue);
    const accountValue = parseDecimal(account);
    if (
      Number.isFinite(value) &&
      value > 0 &&
      Number.isFinite(accountValue) &&
      accountValue > 0
    ) {
      const converted =
        next === "usd"
          ? (accountValue * value) / 100
          : (value / accountValue) * 100;
      if (Number.isFinite(converted) && converted > 0) {
        setRiskValue(Number(converted.toFixed(2)).toString());
      }
    }
    setRiskMode(next);
  };

  const result = React.useMemo(
    () =>
      computePositionSize({
        accountSize: parseDecimal(account),
        riskMode,
        riskValue: parseDecimal(riskValue),
        entry: parsedEntry,
        stop: parseDecimal(stop),
        target: target.trim() === "" ? null : parseDecimal(target),
        side,
      }),
    [account, riskMode, riskValue, parsedEntry, stop, target, side],
  );

  const stopDistance = result.perShareRisk;
  const futuresRows = FUTURES_CONTRACTS.map((contract) => ({
    ...contract,
    contracts:
      result.valid && stopDistance > 0
        ? futuresContracts(result.riskAmount, stopDistance, contract.multiplier)
        : 0,
  }));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className={cn("max-h-[90vh] max-w-[600px] overflow-y-auto", className)}
      >
        <DialogHeader>
          <DialogTitle>Calculadora de tamaño de posición</DialogTitle>
          <DialogDescription>
            {symbol}
            {price != null && Number.isFinite(price)
              ? ` · Precio de referencia ${formatValue(price)}`
              : ""}
            {atr != null ? ` · ATR(14) ${formatValue(atr)}` : ""}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 px-5 pb-5 max-sm:px-4">
          <div className="grid grid-cols-2 gap-2.5">
            <label className="block">
              <span className="mb-1 block text-[10px] font-medium uppercase tracking-[0.09em] text-dim">
                Cuenta ($)
              </span>
              <Input
                value={account}
                onChange={(event) => setAccount(sanitizeDecimal(event.target.value))}
                inputMode="decimal"
                placeholder="10000"
                autoComplete="off"
                spellCheck={false}
                aria-label="Tamaño de la cuenta en dólares"
                className="num h-9 text-[13px]"
              />
            </label>
            <div>
              <div className="mb-1 flex items-center justify-between gap-2">
                <span className="text-[10px] font-medium uppercase tracking-[0.09em] text-dim">
                  Riesgo ({riskMode === "pct" ? "%" : "$"})
                </span>
                <div
                  className="inline-flex rounded-[7px] border border-line bg-panel-2 p-0.5"
                  role="group"
                  aria-label="Modo de riesgo"
                >
                  {(["pct", "usd"] as RiskMode[]).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => switchRiskMode(mode)}
                      aria-pressed={riskMode === mode}
                      className={cn(
                        "h-[18px] rounded-[5px] px-2 text-[10px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 max-lg:h-7 max-lg:px-2.5",
                        riskMode === mode
                          ? "bg-white/[0.09] text-fg"
                          : "text-muted hover:text-fg",
                      )}
                    >
                      {mode === "pct" ? "%" : "$"}
                    </button>
                  ))}
                </div>
              </div>
              <Input
                value={riskValue}
                onChange={(event) => setRiskValue(sanitizeDecimal(event.target.value))}
                inputMode="decimal"
                placeholder={riskMode === "pct" ? "1" : "100"}
                autoComplete="off"
                spellCheck={false}
                aria-label={
                  riskMode === "pct" ? "Riesgo en porcentaje" : "Riesgo en dólares"
                }
                className="num h-9 text-[13px]"
              />
            </div>
          </div>

          <div
            className="grid grid-cols-2 gap-0.5 rounded-[10px] border border-line bg-panel-2 p-0.5"
            role="group"
            aria-label="Lado de la operación"
          >
            {(
              [
                ["long", "Largo"],
                ["short", "Corto"],
              ] as Array<[PositionSide, string]>
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => setSide(value)}
                aria-pressed={side === value}
                className={cn(
                  "h-7 rounded-[8px] text-[11.5px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 max-lg:h-9",
                  side === value
                    ? value === "long"
                      ? "bg-up/15 text-up"
                      : "bg-down/15 text-down"
                    : "text-muted hover:text-fg",
                )}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            <label className="block">
              <span className="mb-1 block text-[10px] font-medium uppercase tracking-[0.09em] text-dim">
                Entrada
              </span>
              <Input
                value={entryValue}
                onChange={(event) => setEntry(sanitizeDecimal(event.target.value))}
                inputMode="decimal"
                placeholder="0.00"
                autoComplete="off"
                spellCheck={false}
                aria-label="Precio de entrada"
                className="num h-9 text-[13px]"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-[10px] font-medium uppercase tracking-[0.09em] text-dim">
                Stop
              </span>
              <Input
                value={stop}
                onChange={(event) => setStop(sanitizeDecimal(event.target.value))}
                inputMode="decimal"
                placeholder="0.00"
                autoComplete="off"
                spellCheck={false}
                aria-label="Precio de stop"
                className="num h-9 text-[13px]"
              />
            </label>
            <label className="col-span-2 block sm:col-span-1">
              <span className="mb-1 block text-[10px] font-medium uppercase tracking-[0.09em] text-dim">
                Objetivo (opcional)
              </span>
              <Input
                value={target}
                onChange={(event) => setTarget(sanitizeDecimal(event.target.value))}
                inputMode="decimal"
                placeholder="0.00"
                autoComplete="off"
                spellCheck={false}
                aria-label="Precio objetivo"
                className="num h-9 text-[13px]"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="default"
              onClick={applyAtrStop}
              disabled={!canApplyAtr}
              title={
                atr == null
                  ? "Se necesitan al menos 15 velas para calcular el ATR(14)."
                  : "Coloca el stop a 1,5 ATR de la entrada"
              }
            >
              ATR × 1,5
            </Button>
            <span className="num text-[10.5px] text-dim">
              {atr != null
                ? `ATR(14): ${formatValue(atr)} · Stop ${side === "long" ? "por debajo" : "por encima"} de la entrada`
                : "ATR no disponible con estas velas"}
            </span>
          </div>

          <div className="rounded-[10px] border border-line bg-panel-2 p-3">
            <div className="text-[10px] font-medium uppercase tracking-[0.09em] text-dim">
              Resultado
            </div>
            <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2.5 sm:grid-cols-3">
              <Stat label="Acciones" value={fmtInt(result.shares)} strong />
              <Stat label="Riesgo" value={formatMoney(result.riskAmount)} />
              <Stat label="Valor de posición" value={formatValue(result.positionValue)} />
              <Stat
                label="% del riesgo"
                value={`${fmtNum(result.riskPctOfAccount, 2)}%`}
              />
              <Stat
                label="R:R"
                value={result.rr != null ? `${fmtNum(result.rr, 2)} : 1` : DASH}
              />
              <Stat
                label="Win rate equilibrio"
                value={
                  result.breakEvenWinRatePct != null
                    ? `${fmtNum(result.breakEvenWinRatePct, 1)}%`
                    : DASH
                }
              />
              <Stat
                label="Apalancamiento"
                value={`${fmtNum(result.leveragePct, 1)}%`}
                tone={result.leveragePct > 100 ? "down" : null}
              />
              <Stat
                label="Ganancia objetivo"
                value={
                  result.targetProfit != null ? formatValue(result.targetProfit) : DASH
                }
                tone={result.targetProfit != null ? "up" : null}
              />
            </div>
          </div>

          {result.errors.length > 0 ? (
            <div
              role={result.valid ? undefined : "alert"}
              className={cn(
                "rounded-[9px] border px-2.5 py-2 text-[11px] leading-snug",
                result.valid
                  ? "border-warn/25 bg-warn/10 text-warn"
                  : "border-down/25 bg-down/10 text-down",
              )}
            >
              {result.errors.length === 1 ? (
                <p>{result.errors[0]}</p>
              ) : (
                <ul className="list-disc space-y-0.5 pl-4">
                  {result.errors.map((message) => (
                    <li key={message}>{message}</li>
                  ))}
                </ul>
              )}
            </div>
          ) : null}

          <div className="overflow-hidden rounded-[10px] border border-line">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 border-b border-line bg-panel-2 px-3 py-2">
              <span className="text-[10px] font-medium uppercase tracking-[0.09em] text-dim">
                Futuros: contratos sugeridos
              </span>
              <span className="num text-[10.5px] text-dim">
                {result.valid && stopDistance > 0
                  ? `Stop ${fmtNum(stopDistance, 2)} pts`
                  : "Sin distancia de stop"}
              </span>
            </div>
            <div className="overflow-x-auto">
            <table className="w-full min-w-[320px] text-[11.5px]">
              <thead>
                <tr className="text-left text-[10px] uppercase tracking-[0.08em] text-dim">
                  <th className="px-3 py-1.5 font-medium">Contrato</th>
                  <th className="px-2 py-1.5 text-right font-medium">Mult.</th>
                  <th className="px-3 py-1.5 text-right font-medium">Contratos</th>
                </tr>
              </thead>
              <tbody>
                {futuresRows.map((row) => (
                  <tr key={row.symbol} className="border-t border-line/70">
                    <td className="px-3 py-1.5">
                      <span className="num font-semibold text-fg">{row.symbol}</span>
                      <span className="ml-2 text-muted">{row.name}</span>
                    </td>
                    <td className="num px-2 py-1.5 text-right text-muted">
                      {fmtInt(row.multiplier)}
                    </td>
                    <td
                      className={cn(
                        "num px-3 py-1.5 text-right font-semibold",
                        row.contracts > 0 ? "text-fg" : "text-dim",
                      )}
                    >
                      {row.contracts > 0 ? fmtInt(row.contracts) : DASH}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          </div>

          <p className="flex items-start gap-1.5 text-[10.5px] leading-relaxed text-dim">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>
              Los futuros usan la distancia de stop en puntos del contrato.
              Herramienta educativa; no es asesoramiento financiero.
            </span>
          </p>
        </div>
      </DialogContent>
    </Dialog>
  );
}
