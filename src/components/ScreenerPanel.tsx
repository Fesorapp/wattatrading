import * as React from "react";
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Download,
  Inbox,
  ListPlus,
  Loader2,
  Plus,
  RefreshCw,
  Save,
  Search,
  SlidersHorizontal,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { formatSignedPercent, toneClass } from "@/lib/format";
import {
  SCREEN_FIELDS,
  SCREEN_PRESETS,
  formatScreenValue,
  parseTvList,
  screenFieldMeta,
  screenPresetById,
  screenerAmplitude,
} from "@/lib/screener";
import type {
  SavedScreen,
  ScreenField,
  ScreenFilter,
  ScreenerRow,
  ToastTone,
} from "@/lib/types";
import { cn } from "@/lib/utils";

export interface ScreenerPanelProps {
  /** Todas las filas cargadas (para amplitud y total). */
  rows: ScreenerRow[];
  /** Filas que quedan tras aplicar búsqueda, preset y filtros. */
  shownCount: number;
  presetId: string;
  onPresetChange: (id: string) => void;
  query: string;
  onQueryChange: (q: string) => void;
  filters: ScreenFilter[];
  onFiltersChange: (filters: ScreenFilter[]) => void;
  savedScreens: SavedScreen[];
  onSaveScreen: (name: string) => void;
  onApplyScreen: (screen: SavedScreen) => void;
  onDeleteScreen: (id: string) => void;
  onExportCsv: () => void;
  onImportList: (text: string, mode: "replace" | "add") => void;
  onExportList: () => void;
  watchlistCount: number;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  pushToast?: (tone: ToastTone, title: string, description?: string) => void;
}

function parseNumberInput(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === "") return null;
  const normalized = trimmed.replace(",", ".");
  const value = Number(normalized);
  return Number.isFinite(value) ? value : null;
}

function unitHint(unit: "%" | "$" | "x" | "n"): string {
  if (unit === "%") return " (%)";
  if (unit === "$") return " ($)";
  if (unit === "x") return " (×)";
  return "";
}

/** Campo numérico de filtro: conserva el texto tecleado (signo menos, coma decimal). */
function FilterNumberField({
  value,
  onChange,
  placeholder,
  ariaLabel,
}: {
  value: number | null;
  onChange: (value: number | null) => void;
  placeholder: string;
  ariaLabel: string;
}): React.ReactElement {
  const [text, setText] = React.useState(() =>
    value == null ? "" : String(value).replace(".", ","),
  );
  React.useEffect(() => {
    setText((prev) => {
      if (parseNumberInput(prev) === value) return prev;
      return value == null ? "" : String(value).replace(".", ",");
    });
  }, [value]);
  return (
    <Input
      type="text"
      inputMode="decimal"
      value={text}
      onChange={(event) => {
        const raw = event.target.value;
        setText(raw);
        onChange(parseNumberInput(raw));
      }}
      placeholder={placeholder}
      aria-label={ariaLabel}
      className="num h-7 rounded-[8px] px-1.5 text-right text-[11px]"
    />
  );
}

function finiteNumber(value: number | null | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function describeFilter(filter: ScreenFilter): string {
  const meta = screenFieldMeta(filter.field);
  const min = finiteNumber(filter.min);
  const max = finiteNumber(filter.max);
  if (min != null && max != null) {
    return `${meta.label} ${formatScreenValue(filter.field, min)}–${formatScreenValue(filter.field, max)}`;
  }
  if (min != null) return `${meta.label} ≥ ${formatScreenValue(filter.field, min)}`;
  if (max != null) return `${meta.label} ≤ ${formatScreenValue(filter.field, max)}`;
  return meta.label;
}

function describeScreen(screen: SavedScreen): string {
  const parts: string[] = [];
  const preset = screenPresetById(screen.preset);
  if (preset && preset.id !== "all") parts.push(preset.label);
  const query = screen.query.trim();
  if (query) parts.push(`«${query}»`);
  for (const filter of screen.filters ?? []) {
    const min = finiteNumber(filter.min);
    const max = finiteNumber(filter.max);
    if (min == null && max == null) continue;
    parts.push(describeFilter(filter));
  }
  return parts.length > 0 ? parts.join(" · ") : "Sin filtros";
}

export function ScreenerPanel({
  rows,
  shownCount,
  presetId,
  onPresetChange,
  query,
  onQueryChange,
  filters,
  onFiltersChange,
  savedScreens,
  onSaveScreen,
  onApplyScreen,
  onDeleteScreen,
  onExportCsv,
  onImportList,
  onExportList,
  watchlistCount,
  loading = false,
  error = null,
  onRetry,
  pushToast,
}: ScreenerPanelProps) {
  const [filtersOpen, setFiltersOpen] = React.useState(filters.length > 0);
  const [saveName, setSaveName] = React.useState("");
  const [saveError, setSaveError] = React.useState<string | null>(null);
  const [listOpen, setListOpen] = React.useState(false);
  const [importText, setImportText] = React.useState("");

  const amplitude = React.useMemo(() => screenerAmplitude(rows), [rows]);
  const parsedPreview = React.useMemo(
    () => (importText.trim() ? parseTvList(importText) : []),
    [importText],
  );

  const segments = [
    { key: "up", count: amplitude.up, color: "var(--up)" },
    { key: "flat", count: amplitude.flat, color: "var(--dim)" },
    { key: "down", count: amplitude.down, color: "var(--down)" },
    { key: "missing", count: amplitude.missing, color: "var(--line-strong)" },
  ].filter((segment) => segment.count > 0);

  const updateFilter = (index: number, patch: Partial<ScreenFilter>) => {
    onFiltersChange(
      filters.map((filter, i) => (i === index ? { ...filter, ...patch } : filter)),
    );
  };

  const addFilter = () => {
    const used = new Set(filters.map((filter) => filter.field));
    const nextField =
      SCREEN_FIELDS.find((item) => !used.has(item.field))?.field ?? "changePct";
    onFiltersChange([...filters, { field: nextField, min: null, max: null }]);
    setFiltersOpen(true);
  };

  const removeFilter = (index: number) => {
    onFiltersChange(filters.filter((_, i) => i !== index));
  };

  const resetAll = () => {
    onFiltersChange([]);
    onPresetChange("all");
    onQueryChange("");
  };

  const handleSave = () => {
    const name = saveName.trim();
    if (!name) {
      setSaveError("Escribe un nombre para la pantalla.");
      pushToast?.(
        "warning",
        "Falta el nombre",
        "Escribe un nombre antes de guardar la pantalla.",
      );
      return;
    }
    onSaveScreen(name);
    setSaveName("");
    setSaveError(null);
  };

  const handleImport = (mode: "replace" | "add") => {
    const parsed = parseTvList(importText);
    if (parsed.length === 0) {
      pushToast?.(
        "warning",
        "Lista vacía",
        "Pega al menos un símbolo válido (p. ej. NASDAQ:AAPL,Apple Inc.).",
      );
      return;
    }
    onImportList(importText, mode);
    setImportText("");
  };

  const initialLoading = loading && rows.length === 0;
  const isEmptyDataset = !loading && !error && rows.length === 0;
  const noMatches = rows.length > 0 && shownCount === 0;

  return (
    <section className="flex min-h-0 flex-col gap-3 p-3">
      {/* Cabecera */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <SlidersHorizontal className="h-3.5 w-3.5 text-muted" />
          <h2 className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-muted">
            Screener
          </h2>
          {loading && rows.length > 0 ? (
            <Loader2
              className="h-3 w-3 animate-spin text-muted"
              aria-label="Actualizando"
            />
          ) : null}
        </div>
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
      </div>

      {/* Error */}
      {error ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-[9px] border border-down/25 bg-down/10 px-2.5 py-2 text-[11px]"
        >
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-down" />
          <div className="min-w-0 flex-1">
            <p className="font-medium text-down">No se pudo cargar el screener</p>
            <p className="mt-0.5 break-words text-[10.5px] text-muted">{error}</p>
          </div>
          {onRetry ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={onRetry}
              className="h-6 shrink-0 gap-1 px-2 text-[10.5px]"
            >
              <RefreshCw className="h-3 w-3" />
              Reintentar
            </Button>
          ) : null}
        </div>
      ) : null}

      {initialLoading ? (
        <div
          className="flex flex-col gap-2.5"
          aria-busy="true"
          aria-label="Cargando screener"
        >
          <Skeleton className="h-[58px] w-full rounded-[10px]" />
          <div className="flex gap-1.5 overflow-hidden">
            {Array.from({ length: 5 }).map((_, index) => (
              <Skeleton
                key={index}
                className="h-6 w-16 shrink-0 rounded-full"
              />
            ))}
          </div>
          <Skeleton className="h-8 w-full rounded-[9px]" />
          {Array.from({ length: 5 }).map((_, index) => (
            <div
              key={index}
              className="flex items-center justify-between gap-2 py-1"
            >
              <Skeleton className="h-3 w-24" />
              <Skeleton className="h-3 w-14" />
              <Skeleton className="h-3 w-12" />
            </div>
          ))}
        </div>
      ) : (
        <>
          {/* Amplitud */}
          {isEmptyDataset ? (
            <div className="flex flex-col items-center justify-center gap-1.5 rounded-[10px] border border-line bg-white/[0.02] px-4 py-7 text-center">
              <Inbox className="h-5 w-5 text-dim" />
              <p className="text-[12px] text-muted">
                Aún no hay activos para analizar
              </p>
              <p className="max-w-[320px] text-[10.5px] leading-relaxed text-dim">
                Añade símbolos a tu lista de seguimiento o importa una lista de
                TradingView desde la sección inferior.
              </p>
            </div>
          ) : rows.length > 0 ? (
            <>
              <div className="rounded-[10px] border border-line bg-white/[0.02] px-2.5 py-2">
                <div
                  className="flex h-1.5 w-full gap-px overflow-hidden rounded-full bg-white/[0.05]"
                  role="img"
                  aria-label={`${amplitude.up} suben, ${amplitude.flat} planas, ${amplitude.down} bajan, ${amplitude.missing} sin precio`}
                >
                  {amplitude.total > 0
                    ? segments.map((segment) => (
                        <span
                          key={segment.key}
                          className="block h-full first:rounded-l-full last:rounded-r-full"
                          style={{
                            width: `${(segment.count / amplitude.total) * 100}%`,
                            backgroundColor: segment.color,
                          }}
                        />
                      ))
                    : null}
                </div>
                <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                  <p className="text-[10.5px] text-muted">
                    <span className="num text-up">{amplitude.up}</span> suben
                    <span className="mx-1 text-dim">·</span>
                    <span className="num text-fg/80">{amplitude.flat}</span>{" "}
                    planas
                    <span className="mx-1 text-dim">·</span>
                    <span className="num text-down">{amplitude.down}</span> bajan
                    {amplitude.missing > 0 ? (
                      <>
                        <span className="mx-1 text-dim">·</span>
                        <span className="num text-dim">{amplitude.missing}</span>{" "}
                        sin precio
                      </>
                    ) : null}
                  </p>
                  <span className="shrink-0 text-[10.5px] text-muted">
                    Media{" "}
                    <span
                      className={cn(
                        "num",
                        toneClass(amplitude.avgChangePct),
                      )}
                    >
                      {formatSignedPercent(amplitude.avgChangePct)}
                    </span>
                  </span>
                </div>
              </div>

              {/* Presets */}
              <div
                className="flex gap-1 overflow-x-auto pb-0.5"
                role="group"
                aria-label="Presets del screener"
              >
                {SCREEN_PRESETS.map((preset) => {
                  const active =
                    preset.id === presetId ||
                    (preset.id === "all" && !presetId);
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      title={preset.description}
                      aria-pressed={active}
                      onClick={() => onPresetChange(preset.id)}
                      className={cn(
                        "h-6 shrink-0 rounded-full border px-2 text-[10.5px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20",
                        active
                          ? "border-brand/40 bg-brand/15 text-fg"
                          : "border-line bg-white/[0.03] text-muted hover:border-line-strong hover:text-fg",
                      )}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>

              {/* Buscador + filtros */}
              <div className="flex items-center gap-1.5">
                <div className="relative min-w-0 flex-1">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-dim" />
                  <Input
                    value={query}
                    onChange={(event) => onQueryChange(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Escape") onQueryChange("");
                    }}
                    placeholder="Buscar símbolo o nombre…"
                    aria-label="Buscar en el screener"
                    className="h-8 rounded-[9px] pl-8 pr-7 text-[12px]"
                    spellCheck={false}
                    autoComplete="off"
                  />
                  {query ? (
                    <button
                      type="button"
                      onClick={() => onQueryChange("")}
                      aria-label="Limpiar búsqueda"
                      className="absolute right-1.5 top-1/2 inline-flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-[6px] text-muted transition-colors hover:bg-white/[0.06] hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  ) : null}
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant={filtersOpen || filters.length > 0 ? "default" : "outline"}
                  onClick={() => setFiltersOpen((open) => !open)}
                  aria-expanded={filtersOpen}
                  className="h-8 shrink-0 gap-1 px-2 text-[11px]"
                >
                  <SlidersHorizontal className="h-3 w-3" />
                  Filtros
                  {filters.length > 0 ? (
                    <span className="num rounded-full bg-brand/20 px-1.5 py-px text-[9.5px] text-fg">
                      {filters.length}
                    </span>
                  ) : null}
                </Button>
              </div>

              {/* Constructor de filtros */}
              {filtersOpen ? (
                <div className="flex flex-col gap-1.5 rounded-[10px] border border-line bg-white/[0.02] p-2">
                  {filters.length === 0 ? (
                    <p className="text-[10.5px] leading-relaxed text-dim">
                      Sin filtros numéricos. Añade uno para acotar por mínimo
                      y/o máximo.
                    </p>
                  ) : (
                    filters.map((filter, index) => {
                      const meta = screenFieldMeta(filter.field);
                      const hint = unitHint(meta.unit);
                      return (
                        <div
                          key={index}
                          className="grid grid-cols-[minmax(0,1fr)_66px_66px_24px] items-center gap-1"
                        >
                          <Select
                            value={filter.field}
                            onValueChange={(value) =>
                              updateFilter(index, {
                                field: value as ScreenField,
                              })
                            }
                          >
                            <SelectTrigger
                              aria-label={`Campo del filtro ${index + 1}`}
                              className="h-7 w-full min-w-0 rounded-[8px] bg-panel-2 px-2 text-[10.5px] [&>span]:min-w-0 [&>svg]:h-3 [&>svg]:w-3 [&>svg]:shrink-0"
                            >
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {SCREEN_FIELDS.map((item) => (
                                <SelectItem key={item.field} value={item.field}>
                                  {item.label}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <FilterNumberField
                            value={filter.min ?? null}
                            onChange={(value) => updateFilter(index, { min: value })}
                            placeholder={`Mín${hint}`}
                            ariaLabel={`Mínimo de ${meta.label}`}
                          />
                          <FilterNumberField
                            value={filter.max ?? null}
                            onChange={(value) => updateFilter(index, { max: value })}
                            placeholder={`Máx${hint}`}
                            ariaLabel={`Máximo de ${meta.label}`}
                          />
                          <button
                            type="button"
                            onClick={() => removeFilter(index)}
                            aria-label={`Quitar filtro de ${meta.label}`}
                            title="Quitar filtro"
                            className="inline-flex h-7 w-6 items-center justify-center rounded-[7px] text-muted transition-colors hover:bg-white/[0.06] hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </div>
                      );
                    })
                  )}
                  <div className="flex items-center justify-between gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={addFilter}
                      className="h-7 gap-1 px-2 text-[10.5px]"
                    >
                      <Plus className="h-3 w-3" />
                      Añadir filtro
                    </Button>
                    {filters.length > 0 ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => onFiltersChange([])}
                        className="h-7 gap-1 px-2 text-[10.5px]"
                      >
                        <Trash2 className="h-3 w-3" />
                        Limpiar filtros
                      </Button>
                    ) : null}
                  </div>
                </div>
              ) : null}

              {/* Contador / sin coincidencias */}
              {noMatches ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-[9px] border border-line bg-white/[0.02] px-2.5 py-1.5 text-[10.5px] text-muted">
                  <span>
                    Ningún activo cumple los filtros (
                    <span className="num text-fg">{rows.length}</span> en la
                    lista).
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={resetAll}
                    className="h-6 px-1.5 text-[10.5px]"
                  >
                    Restablecer
                  </Button>
                </div>
              ) : (
                <div className="flex items-center justify-between gap-2 text-[10.5px] text-muted">
                  <span>
                    Mostrando{" "}
                    <span className="num font-medium text-fg">{shownCount}</span>{" "}
                    de <span className="num font-medium text-fg">{rows.length}</span>{" "}
                    activos
                  </span>
                </div>
              )}
            </>
          ) : null}

          {/* Pantallas guardadas */}
          <div className="flex flex-col gap-1.5 rounded-[10px] border border-line bg-white/[0.02] p-2">
            <div className="flex items-center gap-1">
              <Input
                value={saveName}
                onChange={(event) => {
                  setSaveName(event.target.value);
                  if (saveError) setSaveError(null);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    handleSave();
                  }
                }}
                placeholder="Nombre de la pantalla…"
                aria-label="Nombre de la pantalla"
                aria-invalid={saveError ? true : undefined}
                maxLength={60}
                className="h-7 min-w-0 flex-1 rounded-[8px] px-2 text-[11px]"
              />
              <Button
                type="button"
                size="sm"
                variant="default"
                onClick={handleSave}
                className="h-7 shrink-0 gap-1 px-2 text-[10.5px]"
              >
                <Save className="h-3 w-3" />
                Guardar
              </Button>
            </div>
            {saveError ? (
              <p role="alert" className="text-[10.5px] text-down">
                {saveError}
              </p>
            ) : null}
            {savedScreens.length > 0 ? (
              <div className="flex flex-col gap-0.5">
                <p className="px-0.5 pt-0.5 text-[9.5px] font-medium uppercase tracking-[0.1em] text-dim">
                  Pantallas guardadas
                </p>
                {savedScreens.map((screen) => (
                  <div
                    key={screen.id}
                    className="group flex items-center gap-1 rounded-[8px] border border-transparent pr-0.5 transition-colors hover:border-line hover:bg-white/[0.03]"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onApplyScreen(screen);
                        if ((screen.filters ?? []).length > 0) setFiltersOpen(true);
                      }}
                      title={`Aplicar pantalla «${screen.name}»`}
                      className="min-w-0 flex-1 rounded-[8px] px-1.5 py-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20"
                    >
                      <span className="block truncate text-[11px] font-medium text-fg/90">
                        {screen.name}
                      </span>
                      <span className="line-clamp-2 break-words text-[9.5px] leading-snug text-dim">
                        {describeScreen(screen)}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteScreen(screen.id)}
                      aria-label={`Borrar pantalla ${screen.name}`}
                      title="Borrar pantalla"
                      className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] text-dim transition-colors hover:bg-white/[0.06] hover:text-down focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            ) : null}
          </div>

          {/* Lista: importar / exportar */}
          <div className="rounded-[10px] border border-line bg-white/[0.02]">
            <button
              type="button"
              onClick={() => setListOpen((open) => !open)}
              aria-expanded={listOpen}
              className="flex w-full items-center justify-between gap-2 rounded-[10px] px-2.5 py-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white/20"
            >
              <span className="flex items-center gap-1.5 text-[10.5px] font-medium text-muted">
                {listOpen ? (
                  <ChevronDown className="h-3.5 w-3.5 text-dim" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5 text-dim" />
                )}
                <ListPlus className="h-3.5 w-3.5 text-dim" />
                Lista: importar / exportar
              </span>
              <span className="num rounded-full border border-line bg-white/[0.03] px-1.5 py-px text-[9.5px] text-dim">
                {watchlistCount}
              </span>
            </button>
            {listOpen ? (
              <div className="flex flex-col gap-1.5 border-t border-line px-2.5 py-2">
                <textarea
                  value={importText}
                  onChange={(event) => setImportText(event.target.value)}
                  rows={4}
                  spellCheck={false}
                  placeholder={"NASDAQ:AAPL,Apple Inc.\nNYSE:MSFT,Microsoft"}
                  aria-label="Lista de TradingView para importar"
                  className="num min-h-[76px] w-full resize-y rounded-[9px] border border-line bg-panel-2 px-2.5 py-1.5 text-[11px] leading-relaxed text-fg placeholder:text-dim focus-visible:border-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/10"
                />
                <div className="flex items-center justify-between gap-2 text-[10px] text-dim">
                  <span>
                    {importText.trim() ? (
                      <>
                        <span className="num text-muted">
                          {parsedPreview.length}
                        </span>{" "}
                        símbolos detectados
                      </>
                    ) : (
                      "Una línea por activo; # para comentar."
                    )}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => handleImport("replace")}
                    disabled={parsedPreview.length === 0}
                    className="h-7 gap-1 px-2 text-[10.5px]"
                  >
                    <Upload className="h-3 w-3" />
                    Reemplazar lista
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => handleImport("add")}
                    disabled={parsedPreview.length === 0}
                    className="h-7 gap-1 px-2 text-[10.5px]"
                  >
                    <Plus className="h-3 w-3" />
                    Añadir a la lista
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={onExportList}
                    disabled={watchlistCount === 0}
                    className="h-7 gap-1 px-2 text-[10.5px]"
                  >
                    <Download className="h-3 w-3" />
                    Exportar lista actual
                  </Button>
                </div>
              </div>
            ) : null}
          </div>
        </>
      )}
    </section>
  );
}
