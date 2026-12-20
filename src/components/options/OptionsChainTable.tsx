import type { CSSProperties } from "react";
import {
  formatCompact,
  formatPct,
  formatPrice,
  formatStrike,
  normalizeIv,
  quoteAtStrike,
  quoteChangePct,
  strikesAround,
} from "@/lib/options";
import type { OptionChain } from "@/lib/options";
import { cn } from "@/lib/utils";

export interface OptionsChainTableProps {
  chain: OptionChain;
  spot: number | null;
  atmStrike: number | null;
}

const CALL_HEADS = ["OI", "Vol", "IV %", "Último", "Var %"] as const;
const PUT_HEADS = ["Último", "Var %", "IV %", "Vol", "OI"] as const;

const HEAD_CLASS =
  "whitespace-nowrap px-2 py-1.5 text-[10px] font-medium uppercase tracking-[0.08em] text-dim";
const CELL_CLASS = "num whitespace-nowrap px-2 py-1.5 text-[11.5px] leading-none";

function NumberCell({ value, align }: { value: string; align: "left" | "right" }) {
  const missing = value === "—";
  return (
    <td
      className={cn(
        CELL_CLASS,
        align === "right" ? "text-right" : "text-left",
        missing ? "text-dim" : "text-fg",
      )}
    >
      {value}
    </td>
  );
}

function ChangeCell({ value, align }: { value: number | null; align: "left" | "right" }) {
  const flat = value == null || value === 0;
  const style: CSSProperties | undefined = flat
    ? undefined
    : { color: value > 0 ? "var(--up)" : "var(--down)" };
  return (
    <td
      style={style}
      className={cn(
        CELL_CLASS,
        align === "right" ? "text-right" : "text-left",
        flat ? "text-muted" : undefined,
      )}
    >
      {formatPct(value, 1, true)}
    </td>
  );
}

export function OptionsChainTable({ chain, spot, atmStrike }: OptionsChainTableProps) {
  const strikes = strikesAround(chain, spot, 10);

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[660px] border-collapse text-[12px]">
        <thead>
          <tr className="border-b border-line">
            <th
              colSpan={5}
              scope="colgroup"
              className="h-7 px-2 pb-0 pr-3 text-right text-[11px] font-semibold uppercase tracking-[0.12em]"
              style={{ color: "var(--up)" }}
            >
              Calls
            </th>
            <th
              rowSpan={2}
              scope="col"
              className="w-[92px] border-x border-line px-2 text-center align-middle text-[10px] font-medium uppercase tracking-[0.09em] text-dim"
            >
              Strike
            </th>
            <th
              colSpan={5}
              scope="colgroup"
              className="h-7 px-2 pb-0 pl-3 text-left text-[11px] font-semibold uppercase tracking-[0.12em]"
              style={{ color: "var(--down)" }}
            >
              Puts
            </th>
          </tr>
          <tr className="border-b border-line bg-panel-2/60">
            {CALL_HEADS.map((head) => (
              <th key={`call-${head}`} scope="col" className={cn(HEAD_CLASS, "text-right")}>
                {head}
              </th>
            ))}
            {PUT_HEADS.map((head) => (
              <th key={`put-${head}`} scope="col" className={cn(HEAD_CLASS, "text-left")}>
                {head}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {strikes.map((strike) => {
            const call = quoteAtStrike(chain.calls, strike);
            const put = quoteAtStrike(chain.puts, strike);
            const isAtm = atmStrike != null && strike === atmStrike;
            return (
              <tr
                key={strike}
                className={cn(
                  "border-b border-line/60 last:border-b-0 transition-colors",
                  isAtm ? "bg-brand/[0.08]" : "hover:bg-white/[0.025]",
                )}
              >
                <NumberCell value={formatCompact(call?.openInterest)} align="right" />
                <NumberCell value={formatCompact(call?.volume)} align="right" />
                <NumberCell
                  value={formatPct(normalizeIv(call?.impliedVolatility), 1)}
                  align="right"
                />
                <NumberCell value={formatPrice(call?.lastPrice)} align="right" />
                <ChangeCell value={quoteChangePct(call)} align="right" />
                <td className="border-x border-line/70 px-2 py-1.5 text-center">
                  <div className="flex flex-col items-center gap-1">
                    <span
                      className={cn(
                        "num text-[12px] font-semibold leading-none",
                        isAtm ? "text-brand" : "text-fg",
                      )}
                    >
                      {formatStrike(strike)}
                    </span>
                    {isAtm ? (
                      <span className="text-[8.5px] font-semibold uppercase leading-none tracking-[0.1em] text-brand">
                        ATM
                      </span>
                    ) : null}
                  </div>
                </td>
                <NumberCell value={formatPrice(put?.lastPrice)} align="left" />
                <ChangeCell value={quoteChangePct(put)} align="left" />
                <NumberCell
                  value={formatPct(normalizeIv(put?.impliedVolatility), 1)}
                  align="left"
                />
                <NumberCell value={formatCompact(put?.volume)} align="left" />
                <NumberCell value={formatCompact(put?.openInterest)} align="left" />
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
