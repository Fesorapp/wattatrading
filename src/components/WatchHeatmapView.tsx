import * as React from "react";
import { LayoutGrid, Loader2 } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { prettySymbol } from "@/lib/catalog";
import { formatQuotePrice, formatSignedPercent } from "@/lib/format";
import {
  heatmapColor,
  heatmapFlexGrow,
  heatmapPeriodValue,
} from "@/lib/screener";
import type {
  HeatmapPeriod,
  HeatmapWeight,
  Quote,
  ScreenerRow,
  WatchFlag,
} from "@/lib/types";
import { cn } from "@/lib/utils";

export interface WatchHeatmapViewProps {
  rows: ScreenerRow[];
  quotes: Record<string, Quote>;
  selectedSymbol: string;
  onSelect: (symbol: string) => void;
  period: HeatmapPeriod;
  weight: HeatmapWeight;
  onPeriodChange?: (period: HeatmapPeriod) => void;
  onWeightChange?: (weight: HeatmapWeight) => void;
  flags?: Record<string, WatchFlag | undefined>;
  loading?: boolean;
  emptyHint?: string;
}

const PERIOD_OPTIONS: Array<{
  value: HeatmapPeriod;
  label: string;
  title: string;
}> = [
  { value: "1D", label: "1D", title: "Variación del día" },
  { value: "1W", label: "1S", title: "Rentabilidad de la última semana" },
  { value: "1M", label: "1M", title: "Rentabilidad del último mes" },
  { value: "YTD", label: "YTD", title: "Rentabilidad en lo que va de año" },
  { value: "1Y", label: "1A", title: "Rentabilidad del último año" },
];

const WEIGHT_OPTIONS: Array<{
  value: HeatmapWeight;
  label: string;
  title: string;
}> = [
  { value: "cap", label: "Capital", title: "Tamaño según capitalización" },
  { value: "equal", label: "Igual", title: "Tamaño uniforme por activo" },
];

const FLAG_DOT_CLASS: Record<WatchFlag, string> = {
  red: "bg-[#ef4444]",
  amber: "bg-[#f59e0b]",
  green: "bg-[#22c55e]",
  blue: "bg-[#38bdf8]",
};

const TILE_MIN_WIDTH = 88;
const TILE_HEIGHT = 84;

interface HeatmapCell {
  row: ScreenerRow;
  perf: number | null;
  price: number | null;
  weight: number;
  colors: { backgroundColor: string; borderColor: string; textColor: string };
}

export function WatchHeatmapView({
  rows,
  quotes,
  selectedSymbol,
  onSelect,
  period,
  weight,
  onPeriodChange,
  onWeightChange,
  flags,
  loading = false,
  emptyHint,
}: WatchHeatmapViewProps) {
  // Relee los colores (--up / --down) cuando cambia el tema o el esquema en el documento.
  const [themeTick, setThemeTick] = React.useState(0);
  React.useEffect(() => {
    if (typeof MutationObserver === "undefined" || typeof document === "undefined") return;
    const observer = new MutationObserver(() => setThemeTick((value) => value + 1));
    observer.observe(document.documentElement, { attributes: true });
    return () => observer.disconnect();
  }, []);
  const palette = React.useMemo(() => {
    if (typeof window === "undefined" || typeof document === "undefined") {
      return { up: "#22c55e", down: "#ef4444" };
    }
    const styles = window.getComputedStyle(document.documentElement);
    return {
      up: styles.getPropertyValue("--up").trim() || "#22c55e",
      down: styles.getPropertyValue("--down").trim() || "#ef4444",
    };
  }, [themeTick]);

  const cells = React.useMemo<HeatmapCell[]>(() => {
    return rows.map((row) => {
      const quote = quotes[row.symbol];
      const periodPerf = heatmapPeriodValue(row, period);
      const fallbackPct =
        typeof quote?.changePercent === "number" &&
        Number.isFinite(quote.changePercent)
          ? quote.changePercent
          : null;
      const perf = period === "1D" ? (periodPerf ?? fallbackPct) : periodPerf;
      const ownPrice =
        typeof row.price === "number" && Number.isFinite(row.price)
          ? row.price
          : null;
      const quotePrice =
        typeof quote?.price === "number" && Number.isFinite(quote.price)
          ? quote.price
          : null;
      return {
        row,
        perf,
        price: ownPrice ?? quotePrice,
        weight: heatmapFlexGrow(row, weight),
        colors: heatmapColor(perf, palette.up, palette.down),
      };
    });
  }, [rows, quotes, period, weight, palette]);

  const initialLoading = loading && rows.length === 0;
  const showEmpty = !loading && rows.length === 0;

  return (
    <section className="panel flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      {/* Cabecera y controles */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 pb-2 pt-2.5">
        <div className="flex items-center gap-1.5">
          <LayoutGrid className="h-3.5 w-3.5 text-muted" />
          <h2 className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-muted">
            Mapa de calor
          </h2>
          <span className="num rounded-full border border-line bg-white/[0.03] px-1.5 py-px text-[9.5px] text-dim">
            {rows.length}
          </span>
          {loading && rows.length > 0 ? (
            <Loader2
              className="h-3 w-3 animate-spin text-muted"
              aria-label="Actualizando"
            />
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {onPeriodChange ? (
            <div
              className="flex items-center gap-0.5 rounded-[9px] border border-line bg-white/[0.02] p-0.5"
              role="group"
              aria-label="Periodo del mapa de calor"
            >
              {PERIOD_OPTIONS.map((option) => {
                const active = period === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    title={option.title}
                    aria-pressed={active}
                    onClick={() => onPeriodChange(option.value)}
                    className={cn(
                      "h-6 rounded-[7px] px-2 text-[10.5px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20",
                      active
                        ? "bg-brand/20 text-fg shadow-[inset_0_0_0_1px_var(--brand)]"
                        : "text-muted hover:bg-white/[0.05] hover:text-fg",
                    )}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
          ) : null}

          {onWeightChange ? (
            <div
              className="flex items-center gap-0.5 rounded-[9px] border border-line bg-white/[0.02] p-0.5"
              role="group"
              aria-label="Tamaño de los bloques"
            >
              {WEIGHT_OPTIONS.map((option) => {
                const active = weight === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    title={option.title}
                    aria-pressed={active}
                    onClick={() => onWeightChange(option.value)}
                    className={cn(
                      "h-6 rounded-[7px] px-2 text-[10.5px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20",
                      active
                        ? "bg-brand/20 text-fg shadow-[inset_0_0_0_1px_var(--brand)]"
                        : "text-muted hover:bg-white/[0.05] hover:text-fg",
                    )}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>
      </div>

      {initialLoading ? (
        <div
          className="flex flex-wrap gap-1.5 p-3"
          aria-busy="true"
          aria-label="Cargando mapa de calor"
        >
          {Array.from({ length: 12 }).map((_, index) => (
            <Skeleton
              key={index}
              className={cn(
                "rounded-[10px]",
                index % 4 === 0
                  ? "w-[190px]"
                  : index % 3 === 0
                    ? "w-[136px]"
                    : "w-[96px]",
              )}
              style={{ height: TILE_HEIGHT }}
            />
          ))}
        </div>
      ) : showEmpty ? (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 px-6 py-12 text-center">
          <LayoutGrid className="h-5 w-5 text-dim" />
          <p className="text-[12.5px] text-muted">
            {emptyHint ??
              "Añade activos a la lista para ver el mapa de calor."}
          </p>
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-auto px-3 pb-2.5">
          <div className="flex flex-wrap content-start gap-1.5">
            {cells.map((cell) => {
              const { row } = cell;
              const selected = row.symbol === selectedSymbol;
              const flag = flags?.[row.symbol];
              const display = prettySymbol(row.symbol);
              const basis = Math.max(
                TILE_MIN_WIDTH,
                Math.round(TILE_MIN_WIDTH * cell.weight),
              );
              return (
                <button
                  key={row.symbol}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => onSelect(row.symbol)}
                  title={row.name ? `${row.symbol} · ${row.name}` : row.symbol}
                  style={{
                    backgroundColor: cell.colors.backgroundColor,
                    borderColor: cell.colors.borderColor,
                    color: cell.colors.textColor,
                    flexGrow: cell.weight,
                    flexBasis: `${basis}px`,
                    minWidth: TILE_MIN_WIDTH,
                    boxShadow: selected
                      ? "inset 0 0 0 2px var(--brand)"
                      : undefined,
                  }}
                  className={cn(
                    "relative flex min-w-[88px] flex-col justify-between overflow-hidden rounded-[10px] border px-2 py-1.5 text-left transition-[filter] duration-150 hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand",
                    selected && "z-10",
                  )}
                >
                  <span className="flex items-start justify-between gap-1">
                    <span className="num min-w-0 truncate text-[11.5px] font-semibold leading-tight">
                      {display}
                    </span>
                    {flag ? (
                      <span
                        className={cn(
                          "mt-0.5 h-1.5 w-1.5 shrink-0 rounded-full",
                          FLAG_DOT_CLASS[flag],
                        )}
                        aria-hidden="true"
                      />
                    ) : null}
                  </span>
                  <span className="num block truncate text-[15px] font-semibold leading-tight">
                    {formatSignedPercent(cell.perf)}
                  </span>
                  <span className="num flex items-center justify-between gap-1 text-[10px] leading-none opacity-80">
                    <span className="truncate">
                      {cell.price == null
                        ? "—"
                        : formatQuotePrice(row.symbol, cell.price)}
                    </span>
                    {flag ? (
                      <span className="sr-only">Bandera {flag}</span>
                    ) : null}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Leyenda y nota de peso */}
      {!initialLoading && !showEmpty ? (
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 border-t border-line px-3 py-2">
          <div
            className="flex items-center gap-2"
            aria-label="Escala de colores: de -5 % a +5 %"
          >
            <span className="num text-[10px] text-dim">−5%</span>
            <span
              className="block h-2 w-28 rounded-full"
              style={{
                background: `linear-gradient(90deg, color-mix(in srgb, ${palette.down} 55%, transparent), color-mix(in srgb, var(--fg) 6%, transparent) 50%, color-mix(in srgb, ${palette.up} 55%, transparent))`,
              }}
            />
            <span className="num text-[10px] text-dim">+5%</span>
          </div>
          <span className="text-[10px] text-dim">
            {weight === "cap"
              ? "Tamaño según capitalización (√)."
              : "Tamaño uniforme por activo."}
          </span>
        </div>
      ) : null}
    </section>
  );
}
