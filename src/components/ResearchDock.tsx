import * as React from "react";
import {
  ArrowLeftRight,
  BarChart3,
  CalendarDays,
  FileText,
  Flame,
  Globe,
  Layers,
  Newspaper,
  StickyNote,
  TrendingUp,
  X,
} from "lucide-react";
import { CalendarPanel } from "@/components/CalendarPanel";
import { ComparePanel } from "@/components/ComparePanel";
import { DetailsPanel } from "@/components/DetailsPanel";
import { FinancialsPanel } from "@/components/FinancialsPanel";
import { MacroPanel } from "@/components/MacroPanel";
import { MarketsPanel } from "@/components/MarketsPanel";
import { NewsPanel } from "@/components/NewsPanel";
import { NotesPanel } from "@/components/NotesPanel";
import { OptionsPanel } from "@/components/OptionsPanel";
import { PerformancePanel } from "@/components/PerformancePanel";
import type {
  Candle,
  IntervalKey,
  NoteEntry,
  RangeKey,
  ThesisEntry,
} from "@/lib/types";
import { cn } from "@/lib/utils";

export type ResearchTab =
  | "details"
  | "performance"
  | "financials"
  | "news"
  | "calendar"
  | "macro"
  | "markets"
  | "options"
  | "compare"
  | "notes";

const TABS: Array<{
  id: ResearchTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: "details", label: "Detalles", icon: FileText },
  { id: "performance", label: "Rendim.", icon: TrendingUp },
  { id: "financials", label: "Finanzas", icon: BarChart3 },
  { id: "news", label: "Noticias", icon: Newspaper },
  { id: "calendar", label: "Agenda", icon: CalendarDays },
  { id: "compare", label: "Comparar", icon: ArrowLeftRight },
  { id: "options", label: "Opciones", icon: Layers },
  { id: "notes", label: "Notas", icon: StickyNote },
  { id: "macro", label: "Macro", icon: Globe },
  { id: "markets", label: "Mercados", icon: Flame },
];

export interface ResearchDockProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialTab?: ResearchTab;
  symbol: string;
  name: string;
  price?: number | null;
  formatPrice?: (value: number) => string;
  candles: Candle[];
  interval: IntervalKey;
  rangeKey: RangeKey;
  watchSymbols: string[];
  notes: NoteEntry[];
  theses: Record<string, ThesisEntry>;
  onChangeNotes: (notes: NoteEntry[]) => void;
  onChangeTheses: (theses: Record<string, ThesisEntry>) => void;
  onSelectSymbol: (symbol: string) => void;
}

export function ResearchDock({
  open,
  onOpenChange,
  initialTab,
  symbol,
  name,
  price,
  formatPrice,
  candles,
  interval,
  rangeKey,
  watchSymbols,
  notes,
  theses,
  onChangeNotes,
  onChangeTheses,
  onSelectSymbol,
}: ResearchDockProps): React.ReactElement | null {
  const [tab, setTab] = React.useState<ResearchTab>(initialTab ?? "details");

  React.useEffect(() => {
    if (open && initialTab) setTab(initialTab);
  }, [open, initialTab]);

  React.useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onOpenChange(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onOpenChange]);

  const thesisList = React.useMemo<ThesisEntry[]>(
    () => Object.entries(theses).map(([sym, thesis]) => ({ ...thesis, symbol: sym })),
    [theses],
  );

  const researchSymbols = React.useMemo(() => {
    const list: string[] = [];
    const seen = new Set<string>();
    for (const item of [symbol, ...watchSymbols]) {
      const key = item.trim().toUpperCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      list.push(key);
      if (list.length >= 15) break;
    }
    return list;
  }, [symbol, watchSymbols]);

  const handleTheses = React.useCallback(
    (list: ThesisEntry[]) => {
      const next: Record<string, ThesisEntry> = {};
      for (const item of list) {
        const sym = (item as ThesisEntry & { symbol?: string }).symbol;
        if (!sym) continue;
        next[sym.trim().toUpperCase()] = {
          why: item.why,
          target: item.target,
          exit: item.exit,
          ...(typeof item.notes === "string" && item.notes ? { notes: item.notes } : {}),
          updatedAt: item.updatedAt,
        };
      }
      onChangeTheses(next);
    },
    [onChangeTheses],
  );

  if (!open) return null;

  const panelClass = "flex h-full min-h-0 flex-1 flex-col";

  return (
    <div className="fixed inset-0 z-[85] flex justify-end">
      <button
        type="button"
        aria-label="Cerrar centro de análisis"
        onClick={() => onOpenChange(false)}
        className="absolute inset-0 cursor-default bg-black/50 backdrop-blur-[2px]"
        tabIndex={-1}
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={`Centro de análisis de ${symbol}`}
        className="relative flex h-full w-full max-w-[540px] flex-col border-l border-line bg-panel shadow-[-24px_0_60px_-20px_rgba(0,0,0,0.75)]"
      >
        <header className="flex shrink-0 items-center gap-2.5 border-b border-line px-4 py-3">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] border border-brand/30 bg-brand/10 text-brand">
            <BarChart3 className="h-4 w-4" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <h2 className="text-[13px] font-semibold text-fg">Centro de análisis</h2>
              <span className="num rounded-full border border-line bg-white/[0.04] px-1.5 py-0.5 text-[10px] font-medium text-brand">
                {symbol}
              </span>
            </div>
            <p className="truncate text-[11px] text-muted">
              {TABS.find((item) => item.id === tab)?.label} · {name}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            aria-label="Cerrar"
            title="Cerrar (Esc)"
            className="inline-flex h-7 w-7 items-center justify-center rounded-[8px] text-muted transition-colors hover:bg-white/[0.06] hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 max-lg:h-9 max-lg:w-9"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
          <nav
            aria-label="Secciones de análisis"
            className="flex w-full shrink-0 flex-row gap-0.5 overflow-x-auto border-b border-line bg-panel-2/40 p-1.5 max-lg:[scrollbar-width:none] max-lg:[&::-webkit-scrollbar]:hidden lg:w-[86px] lg:flex-col lg:overflow-x-hidden lg:overflow-y-auto lg:border-b-0 lg:border-r"
          >
            {TABS.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex shrink-0 flex-row items-center gap-1.5 rounded-[9px] px-2.5 py-2 text-[10.5px] font-medium leading-tight transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 lg:w-full lg:flex-col lg:gap-1 lg:px-1 lg:py-2 lg:text-[9.5px]",
                    active
                      ? "bg-brand/12 text-brand shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]"
                      : "text-muted hover:bg-white/[0.05] hover:text-fg",
                  )}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {item.label}
                </button>
              );
            })}
          </nav>

          <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden p-2.5">
            {tab === "details" ? (
              <DetailsPanel symbol={symbol} name={name} className={panelClass} />
            ) : null}
            {tab === "performance" ? (
              <PerformancePanel
                symbol={symbol}
                bars={candles}
                interval={interval}
                rangeKey={rangeKey}
                className={panelClass}
              />
            ) : null}
            {tab === "financials" ? (
              <FinancialsPanel symbol={symbol} name={name} className={panelClass} />
            ) : null}
            {tab === "news" ? (
              <NewsPanel
                symbols={researchSymbols}
                focusSymbol={symbol}
                onSelectSymbol={onSelectSymbol}
                className={panelClass}
              />
            ) : null}
            {tab === "calendar" ? (
              <CalendarPanel
                symbols={researchSymbols}
                onSelectSymbol={onSelectSymbol}
                className={panelClass}
              />
            ) : null}
            {tab === "compare" ? (
              <ComparePanel
                symbol={symbol}
                rangeKey={rangeKey}
                interval={interval}
                onSelectSymbol={onSelectSymbol}
                className={panelClass}
              />
            ) : null}
            {tab === "options" ? (
              <OptionsPanel
                symbol={symbol}
                spot={price}
                className={panelClass}
              />
            ) : null}
            {tab === "notes" ? (
              <NotesPanel
                symbol={symbol}
                name={name}
                price={price}
                notes={notes}
                theses={thesisList}
                onChangeNotes={onChangeNotes}
                onChangeTheses={handleTheses}
                formatPrice={formatPrice}
                className={panelClass}
              />
            ) : null}
            {tab === "macro" ? <MacroPanel className={panelClass} /> : null}
            {tab === "markets" ? (
              <MarketsPanel
                onSelectSymbol={onSelectSymbol}
                className={panelClass}
              />
            ) : null}
          </div>
        </div>
      </aside>
    </div>
  );
}
