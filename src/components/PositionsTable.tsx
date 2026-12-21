import { Briefcase } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  formatMoney,
  formatQuantity,
  formatQuotePrice,
  formatSignedMoney,
  formatSignedPercent,
  toneClass,
} from "@/lib/format";
import { prettySymbol } from "@/lib/catalog";
import type { PositionView } from "@/lib/trading";
import type { OrderSide } from "@/lib/types";
import { cn } from "@/lib/utils";

export interface PositionsTableProps {
  positions: PositionView[];
  totalValue: number;
  totalPnl: number;
  selectedSymbol: string;
  ready: boolean;
  onSelect: (symbol: string) => void;
  onTrade: (symbol: string, side: OrderSide) => void;
}

export function PositionsTable({
  positions,
  totalValue,
  totalPnl,
  selectedSymbol,
  ready,
  onSelect,
  onTrade,
}: PositionsTableProps) {
  return (
    <section className="panel shrink-0 overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 pb-1 pt-3 max-lg:px-3">
        <div className="flex items-center gap-2">
          <h2 className="text-[10.5px] font-semibold uppercase tracking-[0.11em] text-muted">
            Posiciones
          </h2>
          <Badge variant="neutral">{positions.length}</Badge>
        </div>
        {positions.length > 0 ? (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-0.5 text-[10.5px] text-dim">
            <span>
              Valor{" "}
              <span className="num text-fg/85">
                {ready ? formatMoney(totalValue) : "—"}
              </span>
            </span>
            <span>
              P&L no realizado{" "}
              <span className={cn("num", toneClass(totalPnl))}>
                {ready ? formatSignedMoney(totalPnl) : "—"}
              </span>
            </span>
          </div>
        ) : null}
      </div>

      {positions.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-1.5 px-6 py-9 text-center max-lg:px-4">
          <span className="flex h-9 w-9 items-center justify-center rounded-full border border-line bg-white/[0.03]">
            <Briefcase className="h-4 w-4 text-dim" />
          </span>
          <p className="mt-1 text-[12.5px] font-medium text-fg">
            Aún no tienes posiciones
          </p>
          <p className="max-w-[340px] text-[11px] leading-relaxed text-muted">
            Usa el panel de orden para comprar tu primer activo. Las posiciones
            aparecerán aquí con su P&L en tiempo real.
          </p>
        </div>
      ) : (
        <div className="px-1.5 pb-1.5">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-2.5">Activo</TableHead>
                <TableHead className="text-right">Cant.</TableHead>
                <TableHead className="text-right">P. medio</TableHead>
                <TableHead className="text-right">Precio</TableHead>
                <TableHead className="text-right">Valor</TableHead>
                <TableHead className="text-right">P&amp;L</TableHead>
                <TableHead className="text-right">P&amp;L %</TableHead>
                <TableHead className="text-right">Día</TableHead>
                <TableHead className="w-[64px] pr-2.5">
                  <span className="sr-only">Acciones</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {positions.map((position) => {
                const selected = position.symbol === selectedSymbol;
                return (
                  <TableRow
                    key={position.id}
                    data-state={selected ? "selected" : undefined}
                    onClick={() => onSelect(position.symbol)}
                    className="group cursor-pointer"
                  >
                    <TableCell className="pl-2.5">
                      <div className="flex items-center gap-2">
                        <span
                          className={cn(
                            "h-6 w-[3px] shrink-0 rounded-full transition-colors duration-150",
                            selected
                              ? "bg-brand shadow-[0_0_10px_rgba(34,197,94,0.8)]"
                              : "bg-white/[0.08]",
                          )}
                        />
                        <div className="min-w-0">
                          <div
                            className={cn(
                              "num text-[12px] font-medium leading-tight",
                              selected ? "text-fg" : "text-fg/90",
                            )}
                          >
                            {prettySymbol(position.symbol)}
                          </div>
                          <div className="max-w-[118px] truncate text-[10px] leading-tight text-dim">
                            {position.name}
                          </div>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="num text-right text-fg/90">
                      {formatQuantity(position.quantity)}
                    </TableCell>
                    <TableCell className="num text-right text-muted">
                      {formatQuotePrice(position.symbol, position.avgPrice)}
                    </TableCell>
                    <TableCell className="num text-right text-fg">
                      {position.price != null ? (
                        formatQuotePrice(position.symbol, position.price)
                      ) : (
                        <span className="skeleton ml-auto inline-block h-3 w-14 align-middle" />
                      )}
                    </TableCell>
                    <TableCell className="num text-right text-fg/90">
                      {position.value != null ? formatMoney(position.value) : "—"}
                    </TableCell>
                    <TableCell
                      className={cn(
                        "num text-right font-medium",
                        toneClass(position.pnl),
                      )}
                    >
                      {formatSignedMoney(position.pnl)}
                    </TableCell>
                    <TableCell
                      className={cn(
                        "num text-right",
                        toneClass(position.pnlPercent),
                      )}
                    >
                      {formatSignedPercent(position.pnlPercent)}
                    </TableCell>
                    <TableCell
                      className={cn(
                        "num text-right",
                        toneClass(position.dayPnl),
                      )}
                    >
                      {formatSignedMoney(position.dayPnl)}
                    </TableCell>
                    <TableCell className="pr-2.5 text-right">
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          onTrade(position.symbol, "sell");
                        }}
                        aria-label={`Vender ${position.symbol}`}
                        className="inline-flex h-6 items-center rounded-[7px] border border-line bg-white/[0.03] px-2 text-[10.5px] font-medium text-muted opacity-0 transition-[opacity,color,border-color] duration-150 hover:border-down/40 hover:text-down focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 group-hover:opacity-100 max-lg:h-8 max-lg:px-2.5 max-lg:opacity-100"
                      >
                        Vender
                      </button>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}
    </section>
  );
}
