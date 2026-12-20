import {
  Activity,
  Crosshair,
  Gauge,
  Layers,
  Scale,
  Target,
  TrendingUp,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import {
  atmStraddle,
  deriveAtmIv,
  formatCompact,
  formatPct,
  formatPrice,
  formatStrike,
  maxPain,
  putCallTotals,
} from "@/lib/options";
import type { OptionChain } from "@/lib/options";
import { cn } from "@/lib/utils";

export interface OptionsSummaryProps {
  chain: OptionChain;
  spot: number | null;
  expiration: number | null;
}

interface StatProps {
  icon: LucideIcon;
  label: string;
  value: string;
  sub?: string;
  accent?: boolean;
}

function Stat({ icon: Icon, label, value, sub, accent = false }: StatProps) {
  return (
    <div className="min-w-0 rounded-[10px] border border-line bg-panel-2 px-3 py-2.5">
      <div className="flex items-center gap-1.5 text-dim">
        <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
        <p className="truncate text-[10px] font-medium uppercase tracking-[0.09em]">{label}</p>
      </div>
      <p
        className={cn(
          "num mt-1.5 truncate text-[15px] font-semibold leading-none",
          accent ? "text-brand" : "text-fg",
        )}
      >
        {value}
      </p>
      {sub ? (
        <p className="num mt-1.5 truncate text-[10.5px] leading-none text-muted">{sub}</p>
      ) : null}
    </div>
  );
}

function ratioValue(ratio: number | null): string {
  return ratio == null ? "P/C —" : `P/C ${formatPrice(ratio, 2)}`;
}

export function OptionsSummary({ chain, spot, expiration }: OptionsSummaryProps) {
  const straddle = atmStraddle(chain, spot);
  const totals = putCallTotals(chain);
  const pain = maxPain(chain);

  const spotValue = spot != null && spot > 0 ? spot : null;
  const straddlePrice = straddle?.price ?? null;
  const movePct =
    spotValue != null && straddlePrice != null ? (straddlePrice / spotValue) * 100 : null;
  const rangeLow = spotValue != null && straddlePrice != null ? spotValue - straddlePrice : null;
  const rangeHigh = spotValue != null && straddlePrice != null ? spotValue + straddlePrice : null;
  const iv = straddle?.iv ?? deriveAtmIv(straddlePrice, spotValue, expiration);
  const painDiffPct =
    pain != null && spotValue != null ? ((pain - spotValue) / spotValue) * 100 : null;

  const rangeSub =
    rangeLow != null && rangeHigh != null
      ? `${formatPrice(rangeLow)} – ${formatPrice(rangeHigh)}`
      : "Sin spot";
  const ivSub =
    straddle?.iv != null
      ? "Media de calls y puts"
      : iv != null
        ? "Derivada del straddle"
        : undefined;
  const painSub = painDiffPct != null ? `${formatPct(painDiffPct, 1, true)} vs spot` : undefined;

  return (
    <section
      aria-label="Resumen de opciones"
      className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-2"
    >
      <Stat icon={Target} label="Precio actual" value={formatPrice(spotValue)} sub="Subyacente" />
      <Stat
        icon={Scale}
        label="Straddle ATM"
        value={formatPrice(straddlePrice)}
        sub={straddle ? `Strike ${formatStrike(straddle.strike)}` : "Sin contratos"}
      />
      <Stat
        icon={Gauge}
        label="Movimiento implícito"
        value={movePct != null ? `±${formatPct(movePct, 1)}` : "—"}
        sub={rangeSub}
      />
      <Stat icon={Activity} label="IV ATM" value={formatPct(iv, 1)} sub={ivSub} />
      <Stat
        icon={TrendingUp}
        label="Volumen"
        value={ratioValue(totals.volumeRatio)}
        sub={`Calls ${formatCompact(totals.callVolume)} · Puts ${formatCompact(totals.putVolume)}`}
      />
      <Stat
        icon={Layers}
        label="Interés abierto"
        value={ratioValue(totals.oiRatio)}
        sub={`Calls ${formatCompact(totals.callOpenInterest)} · Puts ${formatCompact(totals.putOpenInterest)}`}
      />
      <Stat
        icon={Crosshair}
        label="Max Pain"
        value={formatStrike(pain)}
        sub={painSub}
        accent={pain != null}
      />
    </section>
  );
}
