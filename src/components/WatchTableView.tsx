import * as React from "react";
import {
  ChevronDown,
  ChevronUp,
  ChevronsUpDown,
  Download,
  Flag,
  Inbox,
  Loader2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { prettySymbol } from "@/lib/catalog";
import {
  formatCompact,
  formatDayMonth,
  formatQuotePrice,
  formatSignedPercent,
  toneClass,
} from "@/lib/format";
import type { Quote, ScreenerRow, WatchFlag } from "@/lib/types";
import { cn } from "@/lib/utils";

export interface WatchTableViewProps {
  rows: ScreenerRow[];
  quotes: Record<string, Quote>;
  selectedSymbol: string;
  onSelect: (symbol: string) => void;
  onRemove?: (symbol: string) => void;
  onToggleFlag?: (symbol: string) => void;
  flags?: Record<string, WatchFlag | undefined>;
  onExportCsv?: () => void;
  loading?: boolean;
  emptyHint?: string;
}

type SortKey =
  | "symbol"
  | "price"
  | "changePct"
  | "perf1w"
  | "perf1m"
  | "perfYtd"
  | "perf1y"
  | "rsi14"
  | "dist50"
  | "dist200"
  | "off52High"
  | "pe"
  | "dividendYield"
  | "marketCap"
  | "nextEarnings";

type SortDir = "asc" | "desc";

interface SortState {
  key: SortKey;
  dir: SortDir;
}

const DASH = "—";

const FLAG_LABELS: Record<WatchFlag, string> = {
  red: "Roja",
  amber: "Ámbar",
  green: "Verde",
  blue: "Azul",
};

const FLAG_TEXT_CLASS: Record<WatchFlag, string> = {
  red: "text-[#ef4444]",
  amber: "text-[#f59e0b]",
  green: "text-[#22c55e]",
  blue: "text-[#38bdf8]",
};

const FLAG_DOT_CLASS: Record<WatchFlag, string> = {
  red: "bg-[#ef4444]",
  amber: "bg-[#f59e0b]",
  green: "bg-[#22c55e]",
  blue: "bg-[#38bdf8]",
};

function finiteOrNull(value: number | null | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function priceOf(row: ScreenerRow, quote: Quote | undefined): number | null {
  const own = finiteOrNull(row.price);
  if (own != null) return own;
  const live = finiteOrNull(quote?.price);
  return live;
}

function changeOf(row: ScreenerRow, quote: Quote | undefined): number | null {
  const own = finiteOrNull(row.changePct);
  if (own != null) return own;
  return finiteOrNull(quote?.changePercent);
}

function tone(value: number | null | undefined): string {
  const num = finiteOrNull(value);
  if (num == null) return "text-muted";
  return toneClass(num);
}

function formatEarnings(ms: number | null | undefined): {
  label: string;
  soon: boolean;
} {
  const stamp = finiteOrNull(ms);
  if (stamp == null) return { label: DASH, soon: false };
  const date = new Date(stamp);
  if (Number.isNaN(date.getTime())) return { label: DASH, soon: false };
  const diffDays = (stamp - Date.now()) / 86_400_000;
  return {
    label: formatDayMonth(stamp),
    soon: diffDays >= 0 && diffDays <= 7,
  };
}

interface CellValue {
  text: string;
  className?: string;
}

interface NumericColumn {
  key: SortKey;
  label: string;
  title: string;
  render: (row: ScreenerRow, quote: Quote | undefined) => CellValue;
}

const NUMERIC_COLUMNS: NumericColumn[] = [
  {
    key: "price",
    label: "Último",
    title: "Último precio",
    render: (row, quote) => {
      const value = priceOf(row, quote);
      return {
        text: value == null ? DASH : formatQuotePrice(row.symbol, value),
        className: value == null ? "text-dim" : "text-fg/90",
      };
    },
  },
  {
    key: "changePct",
    label: "Var. día",
    title: "Variación del día (%)",
    render: (row, quote) => {
      const value = changeOf(row, quote);
      return { text: formatSignedPercent(value), className: tone(value) };
    },
  },
  {
    key: "perf1w",
    label: "1S",
    title: "Rentabilidad de la última semana (%)",
    render: (row) => ({
      text: formatSignedPercent(row.perf1w),
      className: tone(row.perf1w),
    }),
  },
  {
    key: "perf1m",
    label: "1M",
    title: "Rentabilidad del último mes (%)",
    render: (row) => ({
      text: formatSignedPercent(row.perf1m),
      className: tone(row.perf1m),
    }),
  },
  {
    key: "perfYtd",
    label: "YTD",
    title: "Rentabilidad en lo que va de año (%)",
    render: (row) => ({
      text: formatSignedPercent(row.perfYtd),
      className: tone(row.perfYtd),
    }),
  },
  {
    key: "perf1y",
    label: "1A",
    title: "Rentabilidad del último año (%)",
    render: (row) => ({
      text: formatSignedPercent(row.perf1y),
      className: tone(row.perf1y),
    }),
  },
  {
    key: "rsi14",
    label: "RSI",
    title: "RSI de 14 sesiones",
    render: (row) => {
      const value = finiteOrNull(row.rsi14);
      if (value == null) return { text: DASH, className: "text-dim" };
      const className =
        value < 30 ? "text-up" : value > 70 ? "text-down" : "text-fg/85";
      return { text: value.toFixed(1), className };
    },
  },
  {
    key: "dist50",
    label: "50D",
    title: "Distancia al cierre respecto a la SMA de 50 sesiones (%)",
    render: (row) => ({
      text: formatSignedPercent(row.dist50),
      className: tone(row.dist50),
    }),
  },
  {
    key: "dist200",
    label: "200D",
    title: "Distancia al cierre respecto a la SMA de 200 sesiones (%)",
    render: (row) => ({
      text: formatSignedPercent(row.dist200),
      className: tone(row.dist200),
    }),
  },
  {
    key: "off52High",
    label: "Máx 52S",
    title: "Distancia al máximo de 52 semanas (%)",
    render: (row) => ({
      text: formatSignedPercent(row.off52High),
      className: tone(row.off52High),
    }),
  },
  {
    key: "pe",
    label: "P/E",
    title: "Relación precio-beneficio (P/E)",
    render: (row) => {
      const value = finiteOrNull(row.pe);
      if (value == null) return { text: DASH, className: "text-dim" };
      return {
        text: value.toFixed(1),
        className: value <= 0 ? "text-dim" : "text-fg/85",
      };
    },
  },
  {
    key: "dividendYield",
    label: "Rent.",
    title: "Rentabilidad por dividendo (%)",
    render: (row) => {
      const value = finiteOrNull(row.dividendYield);
      if (value == null) return { text: DASH, className: "text-dim" };
      return { text: `${value.toFixed(2)}%`, className: "text-fg/85" };
    },
  },
  {
    key: "marketCap",
    label: "Cap.",
    title: "Capitalización bursátil",
    render: (row) => {
      const value = finiteOrNull(row.marketCap);
      if (value == null) return { text: DASH, className: "text-dim" };
      return { text: `$${formatCompact(value)}`, className: "text-fg/85" };
    },
  },
  {
    key: "nextEarnings",
    label: "Resultados",
    title: "Próxima fecha de resultados",
    render: (row) => {
      const value = formatEarnings(row.nextEarnings);
      return {
        text: value.label,
        className: value.soon ? "text-warn" : value.label === DASH ? "text-dim" : "text-fg/85",
      };
    },
  },
];

function sortValue(
  row: ScreenerRow,
  key: SortKey,
  quote: Quote | undefined,
): number | string | null {
  switch (key) {
    case "symbol":
      return row.symbol;
    case "price":
      return priceOf(row, quote);
    case "changePct":
      return changeOf(row, quote);
    case "nextEarnings":
      return finiteOrNull(row.nextEarnings);
    default:
      return finiteOrNull(row[key]);
  }
}

export function WatchTableView({
  rows,
  quotes,
  selectedSymbol,
  onSelect,
  onRemove,
  onToggleFlag,
  flags,
  onExportCsv,
  loading = false,
  emptyHint,
}: WatchTableViewProps) {
  const [sort, setSort] = React.useState<SortState>({
    key: "changePct",
    dir: "desc",
  });

  const toggleSort = (key: SortKey) => {
    setSort((prev) => {
      if (prev.key === key) {
        return { key, dir: prev.dir === "asc" ? "desc" : "asc" };
      }
      return { key, dir: key === "symbol" ? "asc" : "desc" };
    });
  };

  const sortedRows = React.useMemo(() => {
    const decorated = rows.map((row, index) => ({
      row,
      index,
      quote: quotes[row.symbol],
    }));
    decorated.sort((a, b) => {
      const left = sortValue(a.row, sort.key, a.quote);
      const right = sortValue(b.row, sort.key, b.quote);
      if (left == null && right == null) return a.index - b.index;
      if (left == null) return 1;
      if (right == null) return -1;
      if (typeof left === "string" || typeof right === "string") {
        const cmp = String(left).localeCompare(String(right), "es", {
          numeric: true,
          sensitivity: "base",
        });
        return sort.dir === "asc" ? cmp : -cmp;
      }
      if (left === right) return a.index - b.index;
      const cmp = left < right ? -1 : 1;
      return sort.dir === "asc" ? cmp : -cmp;
    });
    return decorated.map((item) => item.row);
  }, [rows, quotes, sort]);

  const sortLabel =
    sort.key === "symbol"
      ? "Símbolo"
      : (NUMERIC_COLUMNS.find((column) => column.key === sort.key)?.label ??
        sort.key);
  const sortArrow = (key: SortKey) => {
    if (sort.key !== key) {
      return <ChevronsUpDown className="h-2.5 w-2.5 opacity-30" />;
    }
    return sort.dir === "asc" ? (
      <ChevronUp className="h-2.5 w-2.5 text-brand" />
    ) : (
      <ChevronDown className="h-2.5 w-2.5 text-brand" />
    );
  };

  const initialLoading = loading && rows.length === 0;
  const showEmpty = !loading && rows.length === 0;

  return (
    <section className="panel flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      {/* Cabecera */}
      <div className="flex items-center justify-between gap-2 px-3 pb-1.5 pt-2.5">
        <div className="flex items-center gap-1.5">
          <h2 className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-muted">
            Vista tabla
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
        {onExportCsv ? (
          <Button
            type="button"
            size="sm"
            variant="default"
            onClick={onExportCsv}
            disabled={rows.length === 0}
            className="h-7 gap-1 px-2 text-[11px]"
          >
            <Download className="h-3 w-3" />
            Exportar CSV
          </Button>
        ) : null}
      </div>

      {initialLoading ? (
        <div
          className="flex flex-col gap-2.5 p-3"
          aria-busy="true"
          aria-label="Cargando tabla"
        >
          {Array.from({ length: 8 }).map((_, index) => (
            <div key={index} className="flex items-center gap-3">
              <Skeleton className="h-3 w-24" />
              <Skeleton className="h-3 w-14" />
              <Skeleton className="ml-auto h-3 w-12" />
              <Skeleton className="h-3 w-12" />
              <Skeleton className="h-3 w-14" />
            </div>
          ))}
        </div>
      ) : showEmpty ? (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 px-6 py-12 text-center">
          <Inbox className="h-5 w-5 text-dim" />
          <p className="text-[12.5px] text-muted">
            {emptyHint ?? "No hay activos en la lista."}
          </p>
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-auto">
          <table className="w-full min-w-[1060px] border-separate border-spacing-0 text-[11.5px]">
            <thead>
              <tr>
                <th
                  scope="col"
                  aria-sort={
                    sort.key === "symbol"
                      ? sort.dir === "asc"
                        ? "ascending"
                        : "descending"
                      : undefined
                  }
                  className="sticky top-0 z-10 h-7 border-b border-line bg-panel px-2 text-left align-middle"
                >
                  <button
                    type="button"
                    onClick={() => toggleSort("symbol")}
                    title="Ordenar por símbolo"
                    className={cn(
                      "inline-flex items-center gap-1 text-[9.5px] font-semibold uppercase tracking-[0.08em] transition-colors hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20",
                      sort.key === "symbol" ? "text-fg" : "text-dim",
                    )}
                  >
                    Símbolo
                    {sortArrow("symbol")}
                  </button>
                </th>
                {NUMERIC_COLUMNS.map((column) => (
                  <th
                    key={column.key}
                    scope="col"
                    title={column.title}
                    aria-sort={
                      sort.key === column.key
                        ? sort.dir === "asc"
                          ? "ascending"
                          : "descending"
                        : undefined
                    }
                    className="sticky top-0 z-10 h-7 whitespace-nowrap border-b border-line bg-panel px-2 text-right align-middle"
                  >
                    <button
                      type="button"
                      onClick={() => toggleSort(column.key)}
                      title={`Ordenar por ${column.label}`}
                      className={cn(
                        "inline-flex items-center gap-1 text-[9.5px] font-semibold uppercase tracking-[0.08em] transition-colors hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20",
                        sort.key === column.key ? "text-fg" : "text-dim",
                      )}
                    >
                      {column.label}
                      {sortArrow(column.key)}
                    </button>
                  </th>
                ))}
                {onRemove ? (
                  <th
                    scope="col"
                    aria-label="Quitar"
                    className="sticky top-0 z-10 h-7 w-8 border-b border-line bg-panel px-1"
                  />
                ) : null}
              </tr>
            </thead>
            <tbody>
              {sortedRows.map((row) => {
                const quote = quotes[row.symbol];
                const selected = row.symbol === selectedSymbol;
                const flag = flags?.[row.symbol];
                const display = prettySymbol(row.symbol);
                return (
                  <tr
                    key={row.symbol}
                    tabIndex={0}
                    aria-selected={selected}
                    onClick={() => onSelect(row.symbol)}
                    onKeyDown={(event) => {
                      if (event.target !== event.currentTarget) return;
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        onSelect(row.symbol);
                      }
                    }}
                    className={cn(
                      "cursor-pointer transition-colors duration-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white/20",
                      selected
                        ? "bg-brand/10"
                        : "hover:bg-white/[0.035]",
                    )}
                  >
                    <td
                      className={cn(
                        "h-[30px] border-b border-line/60 px-2 py-0 align-middle",
                        selected && "shadow-[inset_2px_0_0_0_var(--brand)]",
                      )}
                    >
                      <div className="flex h-[30px] items-center gap-1.5">
                        {onToggleFlag ? (
                          <button
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation();
                              onToggleFlag(row.symbol);
                            }}
                            aria-label={
                              flag
                                ? `Cambiar bandera de ${display} (${FLAG_LABELS[flag]})`
                                : `Marcar ${display} con una bandera`
                            }
                            title={
                              flag
                                ? `Bandera: ${FLAG_LABELS[flag]}`
                                : "Marcar con bandera"
                            }
                            className={cn(
                              "inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-[6px] transition-colors hover:bg-white/[0.07] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20",
                              flag ? FLAG_TEXT_CLASS[flag] : "text-dim hover:text-muted",
                            )}
                          >
                            <Flag
                              className={cn("h-3 w-3", flag && "fill-current")}
                            />
                          </button>
                        ) : flag ? (
                          <span
                            className={cn(
                              "h-1.5 w-1.5 shrink-0 rounded-full",
                              FLAG_DOT_CLASS[flag],
                            )}
                            title={`Bandera: ${FLAG_LABELS[flag]}`}
                            aria-label={`Bandera ${FLAG_LABELS[flag]}`}
                          />
                        ) : null}
                        <div className="min-w-0">
                          <div
                            className="num truncate text-[11.5px] font-medium leading-tight text-fg"
                            title={
                              row.name
                                ? `${row.symbol} · ${row.name}`
                                : row.symbol
                            }
                          >
                            {display}
                          </div>
                          {row.name ? (
                            <div className="max-w-[150px] truncate text-[9.5px] leading-tight text-dim">
                              {row.name}
                            </div>
                          ) : null}
                        </div>
                      </div>
                    </td>
                    {NUMERIC_COLUMNS.map((column) => {
                      const cell = column.render(row, quote);
                      return (
                        <td
                          key={column.key}
                          className="h-[30px] whitespace-nowrap border-b border-line/60 px-2 py-0 text-right align-middle"
                        >
                          <span className={cn("num", cell.className)}>
                            {cell.text}
                          </span>
                        </td>
                      );
                    })}
                    {onRemove ? (
                      <td className="h-[30px] border-b border-line/60 px-1 py-0 text-center align-middle">
                        <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation();
                            onRemove(row.symbol);
                          }}
                          aria-label={`Quitar ${display} de la lista`}
                          title="Quitar de la lista"
                          className="inline-flex h-6 w-6 items-center justify-center rounded-[6px] text-dim transition-colors hover:bg-white/[0.06] hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </td>
                    ) : null}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Pie */}
      {!initialLoading && !showEmpty ? (
        <div className="flex items-center justify-between gap-2 border-t border-line px-3 py-1.5 text-[10px] text-dim">
          <span>
            <span className="num text-muted">{rows.length}</span>{" "}
            {rows.length === 1 ? "activo" : "activos"}
          </span>
          <span>
            Ordenado por <span className="text-muted">{sortLabel}</span> (
            {sort.dir === "asc" ? "asc" : "desc"})
          </span>
        </div>
      ) : null}
    </section>
  );
}
