import * as React from "react";
import {
  ArrowDownRight,
  ArrowUpRight,
  Plus,
  RefreshCw,
  Star,
  StarOff,
  TrendingUp,
} from "lucide-react";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { api } from "@/lib/api";
import {
  formatQuotePrice,
  formatSignedPercent,
  toneClass,
} from "@/lib/format";
import { RANGES } from "@/lib/market";
import type {
  OrderSide,
  Quote,
  RangeKey,
  SearchResult,
  WatchItem,
} from "@/lib/types";
import { cn } from "@/lib/utils";

interface PaletteAction {
  id: string;
  label: string;
  hint?: string;
  icon: React.ReactNode;
  keywords: string[];
  run: () => void;
}

export interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  watchlist: WatchItem[];
  quotes: Record<string, Quote>;
  selectedSymbol: string;
  selectedName: string;
  tradable: boolean;
  onSelectSymbol: (symbol: string) => void;
  onAddSymbol: (item: { symbol: string; name: string }) => void;
  onRemoveSymbol: (symbol: string) => void;
  onSelectRange: (key: RangeKey) => void;
  onRefresh: () => void;
  onTrade: (side: OrderSide) => void;
}

export function CommandPalette({
  open,
  onOpenChange,
  watchlist,
  quotes,
  selectedSymbol,
  selectedName,
  tradable,
  onSelectSymbol,
  onAddSymbol,
  onRemoveSymbol,
  onSelectRange,
  onRefresh,
  onTrade,
}: CommandPaletteProps) {
  const [query, setQuery] = React.useState("");
  const [remote, setRemote] = React.useState<SearchResult[]>([]);
  const [searching, setSearching] = React.useState(false);

  React.useEffect(() => {
    if (!open) {
      setQuery("");
      setRemote([]);
      setSearching(false);
    }
  }, [open]);

  React.useEffect(() => {
    if (!open) return;
    const q = query.trim();
    if (!q) {
      setRemote([]);
      setSearching(false);
      return;
    }
    let cancelled = false;
    setSearching(true);
    const timer = window.setTimeout(async () => {
      try {
        const results = await api.searchSymbols(q);
        if (!cancelled) setRemote(results);
      } catch {
        if (!cancelled) setRemote([]);
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 220);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query, open]);

  const run = (fn: () => void) => {
    onOpenChange(false);
    fn();
  };

  const actions = React.useMemo<PaletteAction[]>(() => {
    const list: PaletteAction[] = [];
    if (tradable) {
      list.push({
        id: "buy",
        label: `Comprar ${selectedSymbol}`,
        hint: selectedName,
        icon: <ArrowUpRight className="text-up" />,
        keywords: ["comprar", "compra", "orden", "buy", selectedSymbol],
        run: () => onTrade("buy"),
      });
      list.push({
        id: "sell",
        label: `Vender ${selectedSymbol}`,
        hint: selectedName,
        icon: <ArrowDownRight className="text-down" />,
        keywords: ["vender", "venta", "orden", "sell", selectedSymbol],
        run: () => onTrade("sell"),
      });
    }
    const inList = watchlist.some((item) => item.symbol === selectedSymbol);
    list.push({
      id: "watchlist",
      label: inList
        ? `Quitar ${selectedSymbol} de la lista`
        : `Añadir ${selectedSymbol} a la lista`,
      icon: inList ? <StarOff /> : <Star />,
      keywords: [
        "lista",
        "seguimiento",
        "favorito",
        "watchlist",
        inList ? "quitar" : "añadir",
        selectedSymbol,
      ],
      run: () =>
        inList
          ? onRemoveSymbol(selectedSymbol)
          : onAddSymbol({ symbol: selectedSymbol, name: selectedName }),
    });
    list.push({
      id: "refresh",
      label: "Actualizar gráfico",
      hint: "Vuelve a pedir las velas",
      icon: <RefreshCw />,
      keywords: ["actualizar", "refrescar", "recargar", "refresh"],
      run: onRefresh,
    });
    for (const range of RANGES) {
      list.push({
        id: `range-${range.key}`,
        label: `Rango temporal: ${range.key}`,
        hint: range.range,
        icon: <TrendingUp />,
        keywords: ["rango", "periodo", "tiempo", "range", range.key.toLowerCase()],
        run: () => onSelectRange(range.key),
      });
    }
    return list;
  }, [
    tradable,
    selectedSymbol,
    selectedName,
    watchlist,
    onTrade,
    onAddSymbol,
    onRemoveSymbol,
    onSelectRange,
    onRefresh,
  ]);

  const trimmed = query.trim();
  const q = trimmed.toLowerCase();
  const watchedSymbols = React.useMemo(
    () => new Set(watchlist.map((item) => item.symbol)),
    [watchlist],
  );
  const assetMatches = (
    q
      ? watchlist.filter(
          (item) =>
            item.symbol.toLowerCase().includes(q) ||
            item.name.toLowerCase().includes(q),
        )
      : watchlist
  ).slice(0, q ? 8 : 30);
  const remoteMatches = q
    ? remote.filter((item) => !watchedSymbols.has(item.symbol)).slice(0, 6)
    : [];
  const actionMatches = actions.filter(
    (action) =>
      !q ||
      action.label.toLowerCase().includes(q) ||
      action.keywords.some((keyword) => keyword.toLowerCase().includes(q)),
  );

  const hasAnyResult =
    assetMatches.length > 0 ||
    remoteMatches.length > 0 ||
    actionMatches.length > 0 ||
    (q.length > 0 && searching);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showClose={false}
        className="max-w-[600px] overflow-hidden p-0"
      >
        <DialogTitle className="sr-only">Búsqueda y comandos</DialogTitle>
        <DialogDescription className="sr-only">
          Busca activos por ticker o nombre, o ejecuta comandos de la terminal.
        </DialogDescription>
        <Command shouldFilter={false} loop className="rounded-[14px]">
          <CommandInput
            value={query}
            onValueChange={setQuery}
            placeholder="Busca un activo o escribe un comando…"
            aria-label="Buscar activos o comandos"
          />
          <CommandList>
            {!hasAnyResult ? (
              <CommandEmpty>
                Sin resultados para «{trimmed}». Prueba con un ticker como NVDA
                o un comando como «comprar».
              </CommandEmpty>
            ) : null}

            {assetMatches.length > 0 ? (
              <CommandGroup heading={q ? "En tu lista" : "Ir a activo"}>
                {assetMatches.map((item) => {
                  const quote = quotes[item.symbol];
                  return (
                    <CommandItem
                      key={`asset-${item.symbol}`}
                      value={`asset-${item.symbol}`}
                      onSelect={() =>
                        run(() => onSelectSymbol(item.symbol))
                      }
                    >
                      <span className="num w-[88px] shrink-0 text-[12px] font-semibold text-fg">
                        {item.symbol}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-[11.5px] text-muted">
                        {quote?.name ?? item.name}
                      </span>
                      {quote ? (
                        <>
                          <span className="num shrink-0 text-[11.5px] text-fg/85">
                            {formatQuotePrice(item.symbol, quote.price)}
                          </span>
                          <span
                            className={cn(
                              "num w-[56px] shrink-0 text-right text-[11px]",
                              toneClass(quote.changePercent),
                            )}
                          >
                            {formatSignedPercent(quote.changePercent)}
                          </span>
                        </>
                      ) : null}
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            ) : null}

            {remoteMatches.length > 0 || (q.length > 0 && searching) ? (
              <>
                {assetMatches.length > 0 ? <CommandSeparator /> : null}
                <CommandGroup heading="Añadir a la lista">
                  {remoteMatches.map((result) => (
                    <CommandItem
                      key={`remote-${result.symbol}`}
                      value={`remote-${result.symbol}`}
                      onSelect={() =>
                        run(() =>
                          onAddSymbol({
                            symbol: result.symbol,
                            name: result.name,
                          }),
                        )
                      }
                    >
                      <span className="num w-[88px] shrink-0 text-[12px] font-semibold text-fg">
                        {result.symbol}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-[11.5px] text-muted">
                        {result.name}
                      </span>
                      {result.typeDisp ? (
                        <span className="shrink-0 rounded-full border border-line px-1.5 py-px text-[9.5px] text-muted">
                          {result.typeDisp}
                        </span>
                      ) : null}
                      <Plus className="text-muted" />
                    </CommandItem>
                  ))}
                  {remoteMatches.length === 0 && searching ? (
                    <div className="flex items-center gap-2 px-2.5 py-2 text-[11.5px] text-dim">
                      <span className="skeleton h-3 w-3 rounded-full" />
                      Buscando en el mercado…
                    </div>
                  ) : null}
                </CommandGroup>
              </>
            ) : null}

            {actionMatches.length > 0 ? (
              <>
                {assetMatches.length > 0 || remoteMatches.length > 0 ? (
                  <CommandSeparator />
                ) : null}
                <CommandGroup heading="Acciones">
                  {actionMatches.map((action) => (
                    <CommandItem
                      key={action.id}
                      value={`action-${action.id}`}
                      onSelect={() => run(action.run)}
                    >
                      {action.icon}
                      <span className="min-w-0 flex-1 truncate">
                        {action.label}
                      </span>
                      {action.hint ? (
                        <span className="max-w-[170px] shrink-0 truncate text-[10.5px] text-dim">
                          {action.hint}
                        </span>
                      ) : null}
                    </CommandItem>
                  ))}
                </CommandGroup>
              </>
            ) : null}
          </CommandList>
          <div className="flex items-center justify-between border-t border-line px-4 py-2 text-[10px] text-dim">
            <div className="flex items-center gap-3">
              <span className="flex items-center gap-1">
                <span className="kbd">↑</span>
                <span className="kbd">↓</span> navegar
              </span>
              <span className="flex items-center gap-1">
                <span className="kbd">↵</span> abrir
              </span>
              <span className="flex items-center gap-1">
                <span className="kbd">Esc</span> cerrar
              </span>
            </div>
            <span className="hidden sm:inline">Wattatrading · comandos</span>
          </div>
        </Command>
      </DialogContent>
    </Dialog>
  );
}
