import * as React from "react";
import { ArrowDownRight, ArrowUpRight, ClipboardList } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  formatDateTime,
  formatQuantity,
  formatQuotePrice,
} from "@/lib/format";
import { prettySymbol } from "@/lib/catalog";
import type { Order } from "@/lib/types";
import { cn } from "@/lib/utils";

export interface OrdersListProps {
  orders: Order[];
  onCancel: (orderId: string) => void;
}

function statusVariant(
  status: Order["status"],
): "warn" | "up" | "neutral" {
  if (status === "open") return "warn";
  if (status === "filled") return "up";
  return "neutral";
}

export function OrdersList({ orders, onCancel }: OrdersListProps) {
  const [view, setView] = React.useState<"open" | "history">("open");
  const open = orders.filter((order) => order.status === "open");
  const history = orders
    .filter((order) => order.status !== "open")
    .slice(0, 12);
  const visible = view === "open" ? open : history;

  return (
    <section className="panel p-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="text-[10.5px] font-semibold uppercase tracking-[0.11em] text-muted">
            Órdenes
          </h2>
          {open.length > 0 ? <Badge variant="warn">{open.length}</Badge> : null}
        </div>
      </div>

      <Tabs
        className="mt-3"
        value={view}
        onValueChange={(value) => setView(value as "open" | "history")}
      >
        <TabsList className="grid w-full grid-cols-2">
          <TabsTrigger value="open">Abiertas ({open.length})</TabsTrigger>
          <TabsTrigger value="history">Historial ({orders.length - open.length})</TabsTrigger>
        </TabsList>
      </Tabs>

      {visible.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-1.5 px-4 py-4 text-center">
          <ClipboardList className="h-4 w-4 text-dim" />
          <p className="text-[11.5px] text-muted">
            {view === "open"
              ? "Sin órdenes abiertas"
              : "Todavía no hay órdenes ejecutadas"}
          </p>
          <p className="max-w-[230px] text-[10.5px] leading-relaxed text-dim">
            {view === "open"
              ? "Las órdenes límite pendientes aparecen aquí hasta que se ejecutan o las cancelas."
              : "Cada compra o venta que envíes quedará registrada en este historial."}
          </p>
        </div>
      ) : (
        <ul className="mt-3 flex flex-col gap-1.5">
          {visible.map((order) => {
            const buy = order.side === "buy";
            const statusLabel =
              order.status === "open"
                ? "Abierta"
                : order.status === "filled"
                  ? "Ejecutada"
                  : "Cancelada";
            return (
              <li
                key={order.id}
                className="flex items-center gap-2 rounded-[10px] border border-line/70 bg-white/[0.02] px-2.5 py-2"
              >
                <span
                  className={cn(
                    "inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[7px] border",
                    buy
                      ? "border-up/25 bg-up/10 text-up"
                      : "border-down/25 bg-down/10 text-down",
                  )}
                >
                  {buy ? (
                    <ArrowUpRight className="h-3 w-3" />
                  ) : (
                    <ArrowDownRight className="h-3 w-3" />
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
                    <span className="num text-[11.5px] font-medium text-fg">
                      {buy ? "Compra" : "Venta"} {formatQuantity(order.quantity)}{" "}
                      {prettySymbol(order.symbol)}
                    </span>
                    <Badge variant={statusVariant(order.status)}>
                      {statusLabel}
                    </Badge>
                  </div>
                  <div className="num mt-0.5 truncate text-[10px] text-dim">
                    {order.type === "market"
                      ? "A mercado"
                      : `Límite ${formatQuotePrice(order.symbol, order.limitPrice)}`}
                    {" · "}
                    {formatDateTime(order.createdAt)}
                    {order.status === "filled" && order.filledPrice != null
                      ? ` · a ${formatQuotePrice(order.symbol, order.filledPrice)}`
                      : ""}
                  </div>
                </div>
                {order.status === "open" ? (
                  <button
                    type="button"
                    onClick={() => onCancel(order.id)}
                    className="shrink-0 rounded-[7px] border border-line bg-white/[0.03] px-2 py-1 text-[10.5px] font-medium text-muted transition-colors duration-150 hover:border-down/40 hover:text-down focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20"
                  >
                    Cancelar
                  </button>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
