import * as React from "react";
import { AlertTriangle, DatabaseBackup, Download, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { normalizeState } from "@/lib/trading";
import type { AppStateData } from "@/lib/types";

export interface BackupDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  state: AppStateData;
  onImportState: (next: AppStateData) => void;
  pushToast?: (tone: "success" | "error" | "info" | "warning", message: string) => void;
}

interface BackupPreview {
  next: AppStateData;
  summary: string;
  error: string | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function numOr(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function arrOr<T>(value: unknown, fallback: T[]): T[] {
  return Array.isArray(value) ? (value as T[]) : fallback;
}

/** Mezcla un respaldo con la estructura actual para no perder ajustes nuevos. */
function mergeBackup(current: AppStateData, raw: unknown): BackupPreview {
  if (!isRecord(raw)) {
    return { next: current, summary: "", error: "El archivo no contiene un objeto JSON válido." };
  }
  const settingsRaw = isRecord(raw.settings) ? raw.settings : null;
  if (!settingsRaw) {
    return {
      next: current,
      summary: "",
      error: "El archivo no parece un respaldo de WATATRADING: falta el bloque «settings».",
    };
  }
  if (!Array.isArray(raw.watchlist)) {
    return {
      next: current,
      summary: "",
      error: "El archivo no parece un respaldo de WATATRADING: falta la lista de seguimiento.",
    };
  }
  const merged: AppStateData = {
    ...current,
    version: numOr(raw.version, current.version),
    startingCash: numOr(raw.startingCash, current.startingCash),
    cash: numOr(raw.cash, current.cash),
    positions: arrOr(raw.positions, current.positions),
    orders: arrOr(raw.orders, current.orders),
    fills: arrOr(raw.fills, current.fills),
    watchlist: arrOr(raw.watchlist, current.watchlist),
    equityHistory: arrOr(raw.equityHistory, current.equityHistory),
    dayHistory: arrOr(raw.dayHistory, current.dayHistory),
    settings: { ...current.settings, ...(settingsRaw as Partial<AppStateData["settings"]>) },
  };
  // Sanea tipos inválidos del archivo (arrays/objetos anidados) para no corromper el estado.
  const next: AppStateData = normalizeState(merged);
  const alerts = Array.isArray(next.settings.alerts) ? next.settings.alerts.length : 0;
  const notes = Array.isArray(next.settings.notes) ? next.settings.notes.length : 0;
  const drawings = isRecord(next.settings.chartDrawings)
    ? Object.values(next.settings.chartDrawings).reduce(
        (total, list) => total + (Array.isArray(list) ? list.length : 0),
        0,
      )
    : 0;
  const entries = Array.isArray(next.settings.ledgerEntries)
    ? next.settings.ledgerEntries.length
    : 0;
  return {
    next,
    summary: `${next.watchlist.length} activos en la lista · ${next.positions.length} posiciones · ${next.orders.length} órdenes · ${alerts} alertas · ${notes} notas · ${drawings} dibujos · ${entries} movimientos contables`,
    error: null,
  };
}

export function BackupDialog({
  open,
  onOpenChange,
  state,
  onImportState,
  pushToast,
}: BackupDialogProps): React.ReactElement | null {
  const [preview, setPreview] = React.useState<BackupPreview | null>(null);
  const [reading, setReading] = React.useState(false);
  const [exporting, setExporting] = React.useState(false);
  const inputRef = React.useRef<HTMLInputElement | null>(null);

  React.useEffect(() => {
    if (!open) {
      setPreview(null);
      setReading(false);
    }
  }, [open]);

  React.useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onOpenChange(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onOpenChange]);

  if (!open) return null;

  const handleExport = async () => {
    setExporting(true);
    try {
      await api.saveExport(
        "watatrading-respaldo.json",
        JSON.stringify(state, null, 2),
      );
      pushToast?.("success", "Respaldo exportado como watatrading-respaldo.json.");
    } catch (error) {
      pushToast?.(
        "error",
        `No se pudo exportar el respaldo: ${error instanceof Error ? error.message : String(error)}`,
      );
    } finally {
      setExporting(false);
    }
  };

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setReading(true);
    try {
      const text = await file.text();
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        setPreview({
          next: state,
          summary: "",
          error: "El archivo no es un JSON válido. Revisa que no esté dañado.",
        });
        return;
      }
      setPreview(mergeBackup(state, parsed));
    } catch (error) {
      setPreview({
        next: state,
        summary: "",
        error: `No se pudo leer el archivo: ${error instanceof Error ? error.message : String(error)}`,
      });
    } finally {
      setReading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  const drawingsCount = Object.values(state.settings.chartDrawings ?? {}).reduce(
    (total, list) => total + (Array.isArray(list) ? list.length : 0),
    0,
  );

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center p-4">
      <button
        type="button"
        aria-label="Cerrar respaldo"
        tabIndex={-1}
        onClick={() => onOpenChange(false)}
        className="absolute inset-0 cursor-default bg-black/60 backdrop-blur-[2px]"
      />
      <section
        role="dialog"
        aria-modal="true"
        aria-label="Respaldo y datos"
        className="relative flex max-h-[calc(100dvh-2rem)] w-full max-w-[460px] flex-col overflow-hidden rounded-[14px] border border-line bg-panel shadow-[0_30px_80px_-20px_rgba(0,0,0,0.85)] max-sm:max-h-[calc(100dvh-1.5rem)]"
      >
        <header className="flex shrink-0 items-center gap-2.5 border-b border-line px-4 py-3 max-lg:px-3">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] border border-brand/30 bg-brand/10 text-brand">
            <DatabaseBackup className="h-4 w-4" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="text-[13px] font-semibold text-fg">Respaldo y datos</h2>
            <p className="text-[11px] text-muted">
              Exporta o restaura toda tu configuración y cartera.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            aria-label="Cerrar"
            className="inline-flex h-7 w-7 items-center justify-center rounded-[8px] text-muted transition-colors hover:bg-white/[0.06] hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 max-lg:h-9 max-lg:w-9"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4 max-lg:p-3">
          <div className="rounded-[10px] border border-line bg-panel-2/60 p-3">
            <p className="text-[10px] uppercase tracking-[0.14em] text-muted">
              Contenido actual
            </p>
            <p className="mt-1 text-[11.5px] leading-relaxed text-fg/85">
              {state.watchlist.length} activos · {state.positions.length} posiciones ·{" "}
              {state.orders.length} órdenes · {state.settings.alerts.length} alertas ·{" "}
              {state.settings.notes.length} notas · {drawingsCount} dibujos ·{" "}
              {state.settings.ledgerEntries.length} movimientos contables
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              className="max-lg:h-9 max-sm:w-full"
              onClick={handleExport}
              disabled={exporting}
            >
              <Download className="h-3.5 w-3.5" />
              {exporting ? "Exportando…" : "Exportar respaldo (JSON)"}
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => inputRef.current?.click()}
              disabled={reading}
              className="max-lg:h-9 max-sm:w-full"
            >
              <DatabaseBackup className="h-3.5 w-3.5" />
              {reading ? "Leyendo…" : "Elegir respaldo para importar…"}
            </Button>
            <input
              ref={inputRef}
              type="file"
              accept=".json,application/json"
              className="sr-only"
              onChange={(event) => void handleFile(event.target.files?.[0])}
            />
          </div>
          <p className="text-[10.5px] leading-relaxed text-dim">
            El archivo se guarda y se lee en tu equipo; nada se envía a internet. La
            importación reemplaza listas, ajustes, alertas, notas, dibujos y la cartera
            contable, conservando los valores por defecto de esta versión para lo que
            falte en el archivo.
          </p>

          {preview ? (
            preview.error ? (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-[10px] border border-down/30 bg-down/10 px-3 py-2 text-[11.5px] text-down"
              >
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{preview.error}</span>
              </div>
            ) : (
              <div className="flex flex-col gap-2 rounded-[10px] border border-up/25 bg-up/[0.07] p-3">
                <p className="text-[10px] uppercase tracking-[0.14em] text-up">
                  Respaldo listo para importar
                </p>
                <p className="text-[11.5px] leading-relaxed text-fg/85">{preview.summary}</p>
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <Button
                    variant="ghost"
                    size="sm"
                    className="max-lg:h-9"
                    onClick={() => setPreview(null)}
                  >
                    Cancelar
                  </Button>
                  <Button
                    size="sm"
                    className="max-lg:h-9"
                    onClick={() => {
                      onImportState(preview.next);
                      pushToast?.("success", "Respaldo importado correctamente.");
                      setPreview(null);
                      onOpenChange(false);
                    }}
                  >
                    Importar y reemplazar
                  </Button>
                </div>
              </div>
            )
          ) : null}
        </div>
      </section>
    </div>
  );
}
