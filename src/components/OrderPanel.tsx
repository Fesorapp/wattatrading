import * as React from "react";
import { Info } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  formatMoney,
  formatQuantity,
  formatQuotePrice,
  priceDigits,
} from "@/lib/format";
import { prettySymbol } from "@/lib/catalog";
import type { OrderInput } from "@/lib/trading";
import type { OrderSide, OrderType, Quote } from "@/lib/types";
import { cn } from "@/lib/utils";

function sanitizeNumber(raw: string): string {
  const cleaned = raw.replace(/,/g, ".").replace(/[^\d.]/g, "");
  const firstDot = cleaned.indexOf(".");
  if (firstDot === -1) return cleaned.slice(0, 16);
  return (
    cleaned.slice(0, firstDot + 1) +
    cleaned.slice(firstDot + 1).replace(/\./g, "").slice(0, 10)
  );
}

function parseNumber(raw: string): number {
  const parsed = Number.parseFloat(raw.replace(",", "."));
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

export interface OrderPanelProps {
  symbol: string;
  name: string;
  quote?: Quote;
  tradable: boolean;
  cash: number;
  held: number;
  ready: boolean;
  sideRequest: { side: OrderSide; tick: number } | null;
  onSubmit: (input: OrderInput) => { ok: true } | { ok: false; error: string };
}

export function OrderPanel({
  symbol,
  name,
  quote,
  tradable,
  cash,
  held,
  ready,
  sideRequest,
  onSubmit,
}: OrderPanelProps) {
  const [side, setSide] = React.useState<OrderSide>("buy");
  const [type, setType] = React.useState<OrderType>("market");
  const [quantity, setQuantity] = React.useState("");
  const [limitPrice, setLimitPrice] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const qtyRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    setQuantity("");
    setLimitPrice("");
    setError(null);
  }, [symbol]);

  React.useEffect(() => {
    if (!sideRequest) return;
    setSide(sideRequest.side);
    setError(null);
    const timer = window.setTimeout(() => {
      qtyRef.current?.focus();
      qtyRef.current?.select();
    }, 40);
    return () => window.clearTimeout(timer);
  }, [sideRequest]);

  const quotePrice =
    quote?.price != null && Number.isFinite(quote.price) && quote.price > 0
      ? quote.price
      : null;
  const parsedQty = parseNumber(quantity);
  const parsedLimit = parseNumber(limitPrice);
  const referencePrice =
    type === "limit"
      ? Number.isFinite(parsedLimit) && parsedLimit > 0
        ? parsedLimit
        : quotePrice
      : quotePrice;
  const validQty = Number.isFinite(parsedQty) && parsedQty > 0 ? parsedQty : null;
  const amount =
    validQty != null && referencePrice != null
      ? validQty * referencePrice
      : null;
  const projectedCash =
    amount != null ? (side === "buy" ? cash - amount : cash + amount) : null;

  const switchSide = (next: OrderSide) => {
    setSide(next);
    setError(null);
  };

  const switchType = (next: OrderType) => {
    setType(next);
    setError(null);
    if (
      next === "limit" &&
      limitPrice === "" &&
      quotePrice != null
    ) {
      setLimitPrice(
        quotePrice.toFixed(Math.max(2, priceDigits(symbol, quotePrice))),
      );
    }
  };

  const applyFraction = (fraction: number) => {
    if (referencePrice == null || referencePrice <= 0) return;
    const budget = side === "buy" ? cash * fraction : held * fraction;
    let qty = budget / referencePrice;
    if (!Number.isFinite(qty) || qty <= 0) {
      setQuantity("");
      return;
    }
    if (qty >= 1) {
      qty = Math.floor(qty * 100) / 100;
    } else {
      qty = Math.floor(qty * 1_000_000) / 1_000_000;
    }
    if (side === "buy") {
      let guard = 0;
      while (qty * referencePrice > cash + 1e-9 && guard < 40 && qty > 0) {
        qty = Math.floor((qty - 1e-6) * 1_000_000) / 1_000_000;
        guard += 1;
      }
    }
    if (qty <= 0) {
      setQuantity("");
      return;
    }
    setQuantity(formatQuantity(qty));
    setError(null);
  };

  const submit = () => {
    if (!tradable) return;
    const qty = parseNumber(quantity);
    if (!Number.isFinite(qty) || qty <= 0) {
      setError("Introduce una cantidad mayor que cero.");
      qtyRef.current?.focus();
      return;
    }
    let limit: number | null = null;
    if (type === "limit") {
      limit = parseNumber(limitPrice);
      if (!Number.isFinite(limit) || limit <= 0) {
        setError("Introduce un precio límite válido.");
        return;
      }
    }
    const result = onSubmit({
      symbol,
      name,
      side,
      type,
      quantity: qty,
      limitPrice: limit,
    });
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setError(null);
    setQuantity("");
    if (type === "limit") setLimitPrice("");
  };

  return (
    <section className="panel p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[10.5px] font-semibold uppercase tracking-[0.11em] text-muted">
          Nueva orden
        </h2>
        <span className="num truncate text-[10.5px] text-dim">
          {prettySymbol(symbol)}
          {quote ? ` · ${formatQuotePrice(symbol, quote.price)}` : ""}
        </span>
      </div>

      {!tradable ? (
        <div className="mt-3 flex items-start gap-2 rounded-[10px] border border-warn/25 bg-warn/10 px-3 py-2.5 text-[11.5px] leading-relaxed text-warn">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            Los índices son solo de seguimiento: no se pueden comprar ni vender
            en la cartera de práctica.
          </span>
        </div>
      ) : (
        <form
          className="mt-3"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <Tabs
            value={side}
            onValueChange={(value) => switchSide(value as OrderSide)}
          >
            <TabsList className="grid w-full grid-cols-2">
              <TabsTrigger
                value="buy"
                className="data-[state=active]:bg-up/15 data-[state=active]:text-up"
              >
                Comprar
              </TabsTrigger>
              <TabsTrigger
                value="sell"
                className="data-[state=active]:bg-down/15 data-[state=active]:text-down"
              >
                Vender
              </TabsTrigger>
            </TabsList>
          </Tabs>

          <div
            className="mt-2 grid grid-cols-2 gap-0.5 rounded-[10px] border border-line bg-panel-2 p-0.5"
            role="group"
            aria-label="Tipo de orden"
          >
            {(
              [
                ["market", "Mercado"],
                ["limit", "Límite"],
              ] as Array<[OrderType, string]>
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => switchType(value)}
                aria-pressed={type === value}
                className={cn(
                  "h-7 rounded-[8px] text-[11.5px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20",
                  type === value
                    ? "bg-white/[0.09] text-fg shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]"
                    : "text-muted hover:text-fg",
                )}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="mt-3 space-y-2.5">
            <label className="block">
              <span className="mb-1 flex items-center justify-between text-[10px] font-medium uppercase tracking-[0.09em] text-dim">
                <span>Cantidad</span>
                {side === "sell" ? (
                  <span className="num normal-case tracking-normal">
                    Disponible: {formatQuantity(held)}
                  </span>
                ) : null}
              </span>
              <Input
                ref={qtyRef}
                value={quantity}
                onChange={(event) => {
                  setQuantity(sanitizeNumber(event.target.value));
                  setError(null);
                }}
                inputMode="decimal"
                placeholder="0"
                autoComplete="off"
                spellCheck={false}
                aria-label="Cantidad"
                aria-invalid={error ? true : undefined}
                className={cn(
                  "num h-9 text-[13px]",
                  error ? "border-down/50" : undefined,
                )}
              />
            </label>

            <div className="flex items-center gap-1.5">
              {(
                [
                  [0.25, "25%"],
                  [0.5, "50%"],
                  [1, "Máx."],
                ] as Array<[number, string]>
              ).map(([fraction, label]) => (
                <button
                  key={label}
                  type="button"
                  onClick={() => applyFraction(fraction)}
                  disabled={referencePrice == null}
                  className="h-6 flex-1 rounded-[7px] border border-line bg-white/[0.025] text-[10.5px] font-medium text-muted transition-colors duration-150 hover:border-line-strong hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 disabled:pointer-events-none disabled:opacity-40"
                  title={
                    side === "buy"
                      ? "Usar parte de tu poder de compra"
                      : "Usar parte de tus unidades disponibles"
                  }
                >
                  {label}
                </button>
              ))}
            </div>

            {type === "limit" ? (
              <label className="block">
                <span className="mb-1 flex items-center justify-between text-[10px] font-medium uppercase tracking-[0.09em] text-dim">
                  <span>Precio límite</span>
                  <button
                    type="button"
                    onClick={() => {
                      if (quotePrice != null) {
                        setLimitPrice(
                          quotePrice.toFixed(
                            Math.max(2, priceDigits(symbol, quotePrice)),
                          ),
                        );
                        setError(null);
                      }
                    }}
                    disabled={quotePrice == null}
                    className="rounded text-[10px] normal-case tracking-normal text-muted underline-offset-2 transition-colors hover:text-fg hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 disabled:opacity-40"
                  >
                    Usar precio actual
                  </button>
                </span>
                <Input
                  value={limitPrice}
                  onChange={(event) => {
                    setLimitPrice(sanitizeNumber(event.target.value));
                    setError(null);
                  }}
                  inputMode="decimal"
                  placeholder={
                    quote ? formatQuotePrice(symbol, quote.price) : "0.00"
                  }
                  autoComplete="off"
                  spellCheck={false}
                  aria-label="Precio límite"
                  className="num h-9 text-[13px]"
                />
              </label>
            ) : null}
          </div>

          <div className="mt-3 space-y-1 rounded-[10px] border border-line/80 bg-white/[0.02] px-3 py-2 text-[11px]">
            <div className="flex justify-between">
              <span className="text-dim">Poder de compra</span>
              <span className="num text-fg/85">{formatMoney(cash)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-dim">
                {type === "market" ? "Importe estimado" : "Importe límite"}
              </span>
              <span className="num text-fg/85">
                {amount != null ? formatMoney(amount) : "—"}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-dim">Efectivo después</span>
              <span
                className={cn(
                  "num",
                  projectedCash != null && projectedCash < 0
                    ? "text-down"
                    : "text-fg/85",
                )}
              >
                {projectedCash != null ? formatMoney(projectedCash) : "—"}
              </span>
            </div>
          </div>

          {error ? (
            <p
              role="alert"
              className="mt-2.5 rounded-[9px] border border-down/25 bg-down/10 px-2.5 py-2 text-[11px] leading-snug text-down"
            >
              {error}
            </p>
          ) : null}

          <Button
            type="submit"
            variant={side === "buy" ? "primary" : "danger"}
            className="mt-3 w-full"
            disabled={!ready || (side === "buy" && quotePrice == null)}
          >
            {side === "buy"
              ? type === "market"
                ? "Comprar a mercado"
                : "Colocar orden de compra"
              : type === "market"
                ? "Vender a mercado"
                : "Colocar orden de venta"}
          </Button>

          {type === "limit" ? (
            <p className="mt-2 text-center text-[10px] leading-relaxed text-dim">
              Las órdenes límite se ejecutan solas cuando el precio cruza tu
              nivel.
            </p>
          ) : null}
        </form>
      )}
    </section>
  );
}
