import * as React from "react";
import { AlertTriangle, Check, FileText, Upload, X } from "lucide-react";
import type { LedgerAccount, LedgerEntry } from "@/lib/types";
import {
  formatLedgerDate,
  parseBrokerCsv,
  type CsvImportResult,
} from "@/lib/ledger";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export interface LedgerImportProps {
  accounts: LedgerAccount[];
  entries: LedgerEntry[];
  defaultAccountId?: string | null;
  onImport: (rows: LedgerEntry[]) => void;
  pushToast?: (
    tone: "success" | "error" | "info" | "warning",
    message: string,
  ) => void;
  className?: string;
}

const TYPE_LABELS: Record<string, string> = {
  buy: "Compra",
  sell: "Venta",
  dividend: "Dividendo",
  split: "Split",
  deposit: "Ingreso",
  withdraw: "Retirada",
  fee: "Comisión",
  interest: "Interés",
};

const TYPE_TONES: Record<string, string> = {
  buy: "text-up",
  sell: "text-down",
  dividend: "text-brand",
  split: "text-fg",
  deposit: "text-up",
  withdraw: "text-down",
  fee: "text-muted",
  interest: "text-brand",
};

const fmtQty = new Intl.NumberFormat("es-ES", { maximumFractionDigits: 4 });
const fmtPrice = new Intl.NumberFormat("es-ES", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 4,
});
const fmtMoney = new Intl.NumberFormat("es-ES", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const MAX_VISIBLE_ERRORS = 8;
const MAX_PREVIEW_ROWS = 8;

function rowAmount(row: LedgerEntry): number | null {
  if (typeof row.amount === "number" && Number.isFinite(row.amount)) {
    return row.amount;
  }
  if (
    typeof row.quantity === "number" &&
    Number.isFinite(row.quantity) &&
    typeof row.price === "number" &&
    Number.isFinite(row.price)
  ) {
    return row.quantity * row.price;
  }
  return null;
}

function initialAccountId(
  accounts: LedgerAccount[],
  preferred?: string | null,
): string {
  if (preferred && accounts.some((account) => account.id === preferred)) {
    return preferred;
  }
  return accounts[0]?.id ?? "";
}

export function LedgerImport(props: LedgerImportProps): React.ReactElement {
  const {
    accounts,
    entries,
    defaultAccountId,
    onImport,
    pushToast,
    className,
  } = props;

  const fileInputId = React.useId();
  const selectId = React.useId();
  const textareaId = React.useId();

  const [accountId, setAccountId] = React.useState<string>(() =>
    initialAccountId(accounts, defaultAccountId),
  );
  const [text, setText] = React.useState("");
  const [fileName, setFileName] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [result, setResult] = React.useState<CsvImportResult | null>(null);

  React.useEffect(() => {
    if (!accounts.some((account) => account.id === accountId)) {
      setAccountId(initialAccountId(accounts, defaultAccountId));
    }
  }, [accounts, accountId, defaultAccountId]);

  const hasAccounts = accounts.length > 0;
  const selectedAccount = accounts.find((account) => account.id === accountId);
  const currency = selectedAccount?.currency ?? "";
  const canAnalyze = !busy && hasAccounts && accountId !== "" && text.trim() !== "";

  const handleFile = React.useCallback(async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const content = await file.text();
      setText(content);
      setFileName(file.name);
      setResult(null);
    } catch {
      setError(
        "No se pudo leer el archivo. Comprueba que sea un CSV o TSV de texto válido.",
      );
    } finally {
      setBusy(false);
    }
  }, []);

  const onFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    void handleFile(file);
    event.target.value = "";
  };

  const handleAnalyze = () => {
    if (!canAnalyze) return;
    setBusy(true);
    setError(null);
    try {
      const parsed = parseBrokerCsv(text, accountId, entries);
      setResult(parsed);
      if (parsed.rows.length === 0 && parsed.errors.length > 0) {
        pushToast?.("warning", "No se pudo importar ninguna operación.");
      }
    } catch {
      setResult(null);
      setError("No se pudo analizar el texto. Revisa el formato del archivo.");
      pushToast?.("error", "No se pudo analizar el CSV.");
    } finally {
      setBusy(false);
    }
  };

  const handleClear = () => {
    setText("");
    setFileName("");
    setError(null);
    setResult(null);
  };

  const handleImport = () => {
    if (!result || result.rows.length === 0) return;
    const count = result.rows.length;
    onImport(result.rows);
    pushToast?.(
      "success",
      count === 1
        ? "Se ha importado 1 operación."
        : `Se han importado ${count} operaciones.`,
    );
    setText("");
    setFileName("");
    setError(null);
    setResult(null);
  };

  const previewRows = result ? result.rows.slice(0, MAX_PREVIEW_ROWS) : [];
  const detectedList = result ? Object.entries(result.detectedColumns) : [];
  const hiddenErrors = result
    ? Math.max(0, result.errors.length - MAX_VISIBLE_ERRORS)
    : 0;

  return (
    <div className={cn("flex flex-col gap-2.5", className)}>
      {/* Cuenta de destino */}
      {hasAccounts ? (
        <div className="flex flex-col gap-1">
          <label
            htmlFor={selectId}
            className="text-[11px] font-medium text-muted"
          >
            Cuenta de destino
          </label>
          <select
            id={selectId}
            value={accountId}
            onChange={(event) => {
              setAccountId(event.target.value);
              setResult(null);
            }}
            disabled={busy}
            className="h-9 w-full rounded-[10px] border border-line bg-panel px-2.5 text-[12.5px] text-fg outline-none transition-colors focus-visible:border-line-strong focus-visible:ring-2 focus-visible:ring-white/20 disabled:opacity-45 [&>option]:bg-panel [&>option]:text-fg"
          >
            {accounts.map((account) => (
              <option key={account.id} value={account.id}>
                {account.name}
                {account.currency ? ` (${account.currency})` : ""}
              </option>
            ))}
          </select>
        </div>
      ) : (
        <div
          role="status"
          className="flex items-center gap-2 rounded-[10px] border border-line bg-panel-2 px-2.5 py-2 text-[11.5px] text-muted"
        >
          <AlertTriangle className="size-3.5 shrink-0 text-brand" />
          <span>Crea una cuenta primero para poder importar.</span>
        </div>
      )}

      {/* Zona de archivo */}
      <div className="flex flex-col gap-1.5 rounded-[10px] border border-dashed border-line bg-panel-2 px-2.5 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <input
            id={fileInputId}
            type="file"
            accept=".csv,.tsv,.txt"
            className="sr-only"
            onChange={onFileChange}
            disabled={busy}
          />
          <label
            htmlFor={fileInputId}
            aria-disabled={busy}
            className={cn(
              buttonVariants({ variant: "default" }),
              "cursor-pointer",
              busy && "pointer-events-none opacity-45",
            )}
          >
            <Upload className="size-3.5" />
            {busy && !result ? "Leyendo archivo…" : "Elegir archivo"}
          </label>
          {fileName ? (
            <span className="flex min-w-0 items-center gap-1.5 rounded-[8px] border border-line bg-panel px-2 py-1 text-[11.5px] text-fg">
              <FileText className="size-3.5 shrink-0 text-muted" />
              <span className="max-w-[220px] truncate" title={fileName}>
                {fileName}
              </span>
              <button
                type="button"
                onClick={handleClear}
                disabled={busy}
                aria-label="Quitar archivo"
                className="rounded-[6px] p-0.5 text-dim transition-colors hover:bg-white/[0.06] hover:text-fg disabled:opacity-45"
              >
                <X className="size-3" />
              </button>
            </span>
          ) : (
            <span className="text-[11px] text-dim">
              CSV, TSV o TXT con cabecera del bróker
            </span>
          )}
        </div>
      </div>

      {/* Pegar texto */}
      <div className="flex flex-col gap-1">
        <label
          htmlFor={textareaId}
          className="text-[11px] font-medium text-muted"
        >
          O pega el CSV/TSV del bróker
        </label>
        <textarea
          id={textareaId}
          value={text}
          rows={4}
          spellCheck={false}
          onChange={(event) => {
            setText(event.target.value);
            setResult(null);
          }}
          placeholder="Fecha;Tipo;Activo;Cantidad;Precio…"
          className="w-full resize-y rounded-[10px] border border-line bg-panel px-2.5 py-2 font-mono text-[11.5px] leading-relaxed text-fg placeholder:text-dim outline-none transition-colors focus-visible:border-line-strong focus-visible:ring-2 focus-visible:ring-white/20"
        />
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={handleAnalyze}
            disabled={!canAnalyze}
          >
            <Check className="size-3.5" />
            {busy ? "Analizando…" : "Analizar"}
          </Button>
          {!hasAccounts ? (
            <span className="text-[11px] text-dim">
              Necesitas una cuenta para analizar.
            </span>
          ) : null}
        </div>
      </div>

      {error ? (
        <p
          role="alert"
          className="flex items-start gap-1.5 text-[11px] leading-snug text-down"
        >
          <AlertTriangle className="mt-[1px] size-3 shrink-0" />
          <span className="min-w-0 break-words">{error}</span>
        </p>
      ) : null}

      {result ? (
        <div className="flex flex-col gap-2.5">
          {/* Resumen */}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <div className="rounded-[10px] border border-line bg-panel-2 px-2.5 py-2">
              <p className="text-[10px] uppercase tracking-wide text-dim">
                Filas leídas
              </p>
              <p className="text-[15px] font-semibold tabular-nums text-fg">
                {result.totalDataRows}
              </p>
            </div>
            <div className="rounded-[10px] border border-line bg-panel-2 px-2.5 py-2">
              <p className="text-[10px] uppercase tracking-wide text-dim">
                Válidas
              </p>
              <p className="text-[15px] font-semibold tabular-nums text-up">
                {result.rows.length}
              </p>
            </div>
            <div className="rounded-[10px] border border-line bg-panel-2 px-2.5 py-2">
              <p className="text-[10px] uppercase tracking-wide text-dim">
                Duplicadas omitidas
              </p>
              <p className="text-[15px] font-semibold tabular-nums text-muted">
                {result.skippedDuplicates}
              </p>
            </div>
            <div className="rounded-[10px] border border-line bg-panel-2 px-2.5 py-2">
              <p className="text-[10px] uppercase tracking-wide text-dim">
                Con error
              </p>
              <p
                className={cn(
                  "text-[15px] font-semibold tabular-nums",
                  result.skipped > 0 ? "text-down" : "text-muted",
                )}
              >
                {result.skipped}
              </p>
            </div>
          </div>

          {/* Errores */}
          {result.errors.length > 0 ? (
            <ul className="flex flex-col gap-1 rounded-[10px] border border-line bg-panel-2 p-2.5">
              {result.errors
                .slice(0, MAX_VISIBLE_ERRORS)
                .map((message, index) => (
                  <li
                    key={`${index}-${message}`}
                    className="flex items-start gap-1.5 text-[11px] leading-snug text-down"
                  >
                    <AlertTriangle className="mt-[1px] size-3 shrink-0" />
                    <span className="min-w-0 break-words">{message}</span>
                  </li>
                ))}
              {hiddenErrors > 0 ? (
                <li className="pl-[18px] text-[11px] text-dim">
                  … y {hiddenErrors} más
                </li>
              ) : null}
            </ul>
          ) : null}

          {/* Vista previa */}
          {previewRows.length > 0 ? (
            <div className="overflow-x-auto rounded-[10px] border border-line">
              <table className="w-full min-w-[540px] border-collapse text-left text-[11.5px]">
                <thead>
                  <tr className="bg-panel-2 text-[10px] uppercase tracking-wide text-dim">
                    <th className="px-2.5 py-1.5 font-medium">Fecha</th>
                    <th className="px-2.5 py-1.5 font-medium">Tipo</th>
                    <th className="px-2.5 py-1.5 font-medium">Activo</th>
                    <th className="px-2.5 py-1.5 text-right font-medium">Cant.</th>
                    <th className="px-2.5 py-1.5 text-right font-medium">Precio</th>
                    <th className="px-2.5 py-1.5 text-right font-medium">
                      Importe{currency ? ` (${currency})` : ""}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {previewRows.map((row) => {
                    const amount = rowAmount(row);
                    return (
                      <tr
                        key={row.id}
                        className="border-t border-line text-fg"
                      >
                        <td className="whitespace-nowrap px-2.5 py-1.5 tabular-nums text-muted">
                          {formatLedgerDate(row.date)}
                        </td>
                        <td className="px-2.5 py-1.5">
                          <span
                            className={cn(
                              "inline-flex items-center rounded-[6px] border border-line bg-panel-2 px-1.5 py-0.5 text-[10.5px] font-medium",
                              TYPE_TONES[row.type] ?? "text-muted",
                            )}
                          >
                            {TYPE_LABELS[row.type] ?? row.type}
                          </span>
                        </td>
                        <td className="max-w-[160px] truncate px-2.5 py-1.5 font-medium">
                          {row.symbol || row.name || "—"}
                        </td>
                        <td className="px-2.5 py-1.5 text-right tabular-nums">
                          {typeof row.quantity === "number" &&
                          Number.isFinite(row.quantity)
                            ? fmtQty.format(row.quantity)
                            : "—"}
                        </td>
                        <td className="px-2.5 py-1.5 text-right tabular-nums">
                          {typeof row.price === "number" &&
                          Number.isFinite(row.price)
                            ? fmtPrice.format(row.price)
                            : "—"}
                        </td>
                        <td className="whitespace-nowrap px-2.5 py-1.5 text-right tabular-nums">
                          {amount != null ? fmtMoney.format(amount) : "—"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {result.rows.length > previewRows.length ? (
                <p className="border-t border-line bg-panel-2 px-2.5 py-1.5 text-[10.5px] text-dim">
                  Mostrando las primeras {previewRows.length} de{" "}
                  {result.rows.length} operaciones.
                </p>
              ) : null}
            </div>
          ) : (
            <p className="rounded-[10px] border border-line bg-panel-2 px-2.5 py-2 text-[11.5px] text-muted">
              No hay operaciones válidas para previsualizar.
            </p>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleClear}
              disabled={busy}
            >
              Descartar
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={handleImport}
              disabled={busy || result.rows.length === 0}
            >
              <Check className="size-3.5" />
              Importar {result.rows.length}{" "}
              {result.rows.length === 1 ? "operación" : "operaciones"}
            </Button>
          </div>
        </div>
      ) : null}

      {/* Nota final */}
      <p className="text-[10.5px] leading-relaxed text-dim">
        El archivo se procesa en tu equipo; no se sube a ningún servidor.
        {result && detectedList.length > 0 ? (
          <>
            {" "}
            Últimas columnas detectadas:{" "}
            {detectedList
              .slice(0, 8)
              .map(([key, column]) => `${key} → ${column}`)
              .join(" · ")}
            {detectedList.length > 8
              ? ` · … y ${detectedList.length - 8} más`
              : ""}
            .
          </>
        ) : null}
      </p>
    </div>
  );
}
