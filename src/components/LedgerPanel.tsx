import * as React from "react";
import { Check, ChevronDown, ChevronUp, Pencil, Plus, Trash2, Wallet, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { LedgerCharts } from "@/components/ledger/LedgerCharts";
import { LedgerEntryForm } from "@/components/ledger/LedgerEntryForm";
import { LedgerImport } from "@/components/ledger/LedgerImport";
import { cn } from "@/lib/utils";
import {
  computeLedgerSeries,
  computeLedgerSummary,
  formatLedgerDate,
  newLedgerAccount,
  validateLedgerEntry,
} from "@/lib/ledger";
import {
  formatMoney,
  formatPercent,
  formatQuotePrice,
  formatSignedMoney,
  formatSignedPercent,
} from "@/lib/format";
import type {
  LedgerAccount,
  LedgerAccountKind,
  LedgerEntry,
  LedgerEntryType,
  LedgerSettings,
  Quote,
} from "@/lib/types";

export interface LedgerPanelProps {
  accounts: LedgerAccount[];
  entries: LedgerEntry[];
  ledgerSettings: LedgerSettings;
  quotes: Record<string, Quote>;
  onChangeAccounts: (accounts: LedgerAccount[]) => void;
  onChangeEntries: (entries: LedgerEntry[]) => void;
  onChangeSettings: (settings: LedgerSettings) => void;
  onSelectSymbol?: (symbol: string) => void;
  pushToast?: (tone: "success" | "error" | "info" | "warning", message: string) => void;
  className?: string;
}

const ACCOUNT_KINDS: Array<{ value: LedgerAccountKind; label: string }> = [
  { value: "broker", label: "Bróker" },
  { value: "retirement", label: "Jubilación" },
  { value: "crypto", label: "Cripto" },
  { value: "other", label: "Otra" },
];

const CURRENCIES: string[] = ["USD", "EUR", "GBP"];

const ENTRY_TYPES: LedgerEntryType[] = [
  "buy",
  "sell",
  "dividend",
  "split",
  "deposit",
  "withdraw",
  "fee",
  "interest",
];

const ENTRY_TYPE_LABELS: Record<LedgerEntryType, string> = {
  buy: "Compra",
  sell: "Venta",
  dividend: "Dividendo",
  split: "Split",
  deposit: "Depósito",
  withdraw: "Retirada",
  fee: "Comisión",
  interest: "Interés",
};

const TYPE_BADGE: Record<LedgerEntryType, string> = {
  buy: "border-[color-mix(in_srgb,var(--up)_45%,transparent)] bg-[color-mix(in_srgb,var(--up)_12%,transparent)] text-[var(--up)]",
  sell: "border-[color-mix(in_srgb,var(--down)_45%,transparent)] bg-[color-mix(in_srgb,var(--down)_12%,transparent)] text-[var(--down)]",
  dividend: "border-cyan-400/40 bg-cyan-400/10 text-cyan-300",
  interest: "border-cyan-400/40 bg-cyan-400/10 text-cyan-300",
  split: "border-line bg-white/[0.04] text-muted",
  deposit: "border-amber-400/40 bg-amber-400/10 text-amber-300",
  withdraw: "border-amber-400/40 bg-amber-400/10 text-amber-300",
  fee: "border-line bg-white/[0.04] text-muted",
};

const quantityFormatter = new Intl.NumberFormat("es-ES", { maximumFractionDigits: 4 });

function formatQuantity(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "—";
  return quantityFormatter.format(value);
}

function pnlClass(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value) || value === 0) return "text-fg";
  return value > 0 ? "text-[var(--up)]" : "text-[var(--down)]";
}

/** Tasa decimal (0.12 = 12 %) → porcentaje con signo y 2 decimales. */
function formatRatePercent(rate: number | null | undefined): string {
  if (rate == null || !Number.isFinite(rate)) return "—";
  return formatSignedPercent(rate * 100, 2);
}

function entryAmount(entry: LedgerEntry): number | null {
  const amount = entry.amount;
  if (amount != null && Number.isFinite(amount)) return amount;
  const quantity = entry.quantity;
  const price = entry.price;
  if (
    quantity != null &&
    price != null &&
    Number.isFinite(quantity) &&
    Number.isFinite(price)
  ) {
    return quantity * price;
  }
  return null;
}

function StatCard({
  label,
  value,
  sub,
  valueClassName,
}: {
  label: string;
  value: string;
  sub?: string;
  valueClassName?: string;
}): React.ReactElement {
  return (
    <div className="min-w-0 rounded-[10px] border border-line bg-panel-2/60 px-2.5 py-2">
      <div className="truncate text-[9.5px] font-medium uppercase tracking-wide text-muted">
        {label}
      </div>
      <div
        className={cn(
          "num mt-0.5 truncate text-[13px] font-semibold text-fg",
          valueClassName,
        )}
      >
        {value}
      </div>
      {sub !== undefined ? (
        <div className="num mt-0.5 truncate text-[10px] text-dim">{sub}</div>
      ) : null}
    </div>
  );
}

type TypeFilter = "all" | LedgerEntryType;

export function LedgerPanel({
  accounts,
  entries,
  ledgerSettings,
  quotes,
  onChangeAccounts,
  onChangeEntries,
  onChangeSettings,
  onSelectSymbol,
  pushToast,
  className,
}: LedgerPanelProps): React.ReactElement {
  const [selected, setSelected] = React.useState<string>("");
  const [accountFormOpen, setAccountFormOpen] = React.useState(false);
  const [newName, setNewName] = React.useState("");
  const [newKind, setNewKind] = React.useState<LedgerAccountKind>("broker");
  const [newCurrency, setNewCurrency] = React.useState("USD");
  const [accountError, setAccountError] = React.useState<string | null>(null);
  const [confirmDeleteAccount, setConfirmDeleteAccount] = React.useState(false);

  const [formOpen, setFormOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<LedgerEntry | null>(null);
  const formRef = React.useRef<HTMLDivElement | null>(null);

  const [search, setSearch] = React.useState("");
  const [typeFilter, setTypeFilter] = React.useState<TypeFilter>("all");
  const [visibleCount, setVisibleCount] = React.useState(100);
  const [confirmDeleteEntry, setConfirmDeleteEntry] = React.useState<string | null>(null);
  const [importOpen, setImportOpen] = React.useState(false);

  const selectedAccount =
    selected === "" ? null : (accounts.find((account) => account.id === selected) ?? null);

  React.useEffect(() => {
    if (selected !== "" && !accounts.some((account) => account.id === selected)) {
      setSelected("");
      setConfirmDeleteAccount(false);
    }
  }, [accounts, selected]);

  const accountId = selected === "" ? null : selected;
  const now = Date.now();

  const summary = React.useMemo(
    () => computeLedgerSummary({ accounts, entries, quotes, accountId, now }),
    [accounts, entries, quotes, accountId],
  );
  const series = React.useMemo(
    () => computeLedgerSeries({ accounts, entries, quotes, accountId, now }),
    [accounts, entries, quotes, accountId],
  );

  React.useEffect(() => {
    setVisibleCount(100);
  }, [search, typeFilter, accountId]);

  const filteredEntries = React.useMemo(() => {
    const query = search.trim().toLowerCase();
    return entries
      .filter((entry) => (accountId ? entry.accountId === accountId : true))
      .filter((entry) => (typeFilter === "all" ? true : entry.type === typeFilter))
      .filter((entry) => {
        if (!query) return true;
        const haystack = [
          entry.symbol ?? "",
          entry.name ?? "",
          entry.note ?? "",
          ENTRY_TYPE_LABELS[entry.type],
        ]
          .join(" ")
          .toLowerCase();
        return haystack.includes(query);
      })
      .slice()
      .sort((a, b) => b.date - a.date);
  }, [entries, accountId, typeFilter, search]);

  const visibleEntries = filteredEntries.slice(0, visibleCount);

  const realizedRows = summary.realizedBySymbol.filter(
    (row) => Math.abs(row.total) > 1e-9,
  );

  const unrealizedPct =
    summary.costBasis > 0 && Number.isFinite(summary.unrealizedPnl)
      ? (summary.unrealizedPnl / summary.costBasis) * 100
      : null;

  const openAccountForm = () => {
    setAccountFormOpen(true);
    setAccountError(null);
  };

  const closeAccountForm = () => {
    setAccountFormOpen(false);
    setAccountError(null);
    setNewName("");
    setNewKind("broker");
    setNewCurrency("USD");
  };

  const handleCreateAccount = () => {
    const name = newName.trim();
    if (!name) {
      setAccountError("Escribe un nombre para la cuenta.");
      return;
    }
    const account = newLedgerAccount({ name, kind: newKind, currency: newCurrency });
    onChangeAccounts([...accounts, account]);
    setSelected(account.id);
    setConfirmDeleteAccount(false);
    setAccountError(null);
    setNewName("");
    setNewKind("broker");
    setNewCurrency("USD");
    setAccountFormOpen(false);
    pushToast?.("success", `Cuenta «${account.name}» creada.`);
  };

  const handleDeleteAccount = () => {
    if (!selectedAccount) return;
    const id = selectedAccount.id;
    const name = selectedAccount.name;
    onChangeAccounts(accounts.filter((account) => account.id !== id));
    onChangeEntries(entries.filter((entry) => entry.accountId !== id));
    if (editing && editing.accountId === id) {
      setEditing(null);
      setFormOpen(false);
    }
    setSelected("");
    setConfirmDeleteAccount(false);
    pushToast?.("info", `Cuenta «${name}» eliminada.`);
  };

  const scrollToForm = () => {
    requestAnimationFrame(() => {
      formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  };

  const openNewEntry = () => {
    setEditing(null);
    setFormOpen(true);
    scrollToForm();
  };

  const openEditEntry = (entry: LedgerEntry) => {
    setEditing(entry);
    setFormOpen(true);
    setConfirmDeleteEntry(null);
    scrollToForm();
  };

  const closeEntryForm = () => {
    setFormOpen(false);
    setEditing(null);
  };

  const handleSubmitEntry = (entry: LedgerEntry) => {
    const errors = validateLedgerEntry(entry, accounts);
    if (errors.length > 0) {
      pushToast?.("error", errors[0] ?? "La operación no es válida.");
      return;
    }
    const isEdit = editing != null && entries.some((item) => item.id === editing.id);
    if (isEdit) {
      onChangeEntries(entries.map((item) => (item.id === entry.id ? entry : item)));
      pushToast?.("success", "Operación actualizada.");
    } else {
      onChangeEntries([...entries, entry]);
      pushToast?.("success", "Operación añadida.");
    }
    setFormOpen(false);
    setEditing(null);
  };

  const handleDeleteEntry = (id: string) => {
    onChangeEntries(entries.filter((entry) => entry.id !== id));
    if (editing?.id === id) {
      setEditing(null);
      setFormOpen(false);
    }
    setConfirmDeleteEntry(null);
    pushToast?.("info", "Operación eliminada.");
  };

  const defaultAccountId = selected || accounts[0]?.id || null;

  return (
    <section
      className={cn("panel flex h-full min-h-0 flex-col overflow-hidden", className)}
    >
      <header className="shrink-0 border-b border-line p-3">
        <div className="min-w-0">
          <h2 className="text-[13px] font-semibold text-fg">Cartera contable</h2>
          <p className="mt-0.5 text-[10.5px] text-muted">
            Contabilidad aparte de las órdenes de práctica
          </p>
        </div>

        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          <select
            aria-label="Cuenta contable"
            value={selected}
            onChange={(event) => {
              setSelected(event.target.value);
              setConfirmDeleteAccount(false);
            }}
            className="h-8 min-w-0 flex-1 rounded-[9px] border border-line bg-panel-2 px-2 text-[11.5px] text-fg outline-none transition-colors focus-visible:border-line-strong"
          >
            <option value="">Todas las cuentas</option>
            {accounts.map((account) => (
              <option key={account.id} value={account.id}>
                {account.name}
              </option>
            ))}
          </select>

          <Button
            type="button"
            size="sm"
            variant="default"
            onClick={accountFormOpen ? closeAccountForm : openAccountForm}
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            Nueva cuenta
          </Button>

          {selectedAccount ? (
            confirmDeleteAccount ? (
              <span className="inline-flex items-center gap-1 text-[10.5px] text-muted">
                <span>¿Eliminar?</span>
                <Button
                  type="button"
                  size="icon-sm"
                  variant="danger"
                  title="Sí, eliminar cuenta"
                  aria-label="Confirmar eliminación de cuenta"
                  onClick={handleDeleteAccount}
                >
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
                <Button
                  type="button"
                  size="icon-sm"
                  variant="ghost"
                  title="No"
                  aria-label="Cancelar eliminación de cuenta"
                  onClick={() => setConfirmDeleteAccount(false)}
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              </span>
            ) : (
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                title="Eliminar cuenta"
                aria-label="Eliminar cuenta"
                onClick={() => setConfirmDeleteAccount(true)}
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            )
          ) : null}
        </div>

        {accountFormOpen ? (
          <form
            className="mt-2.5 flex flex-col gap-2 rounded-[10px] border border-line bg-panel-2/60 p-2.5"
            onSubmit={(event) => {
              event.preventDefault();
              handleCreateAccount();
            }}
          >
            <div className="flex flex-col gap-1">
              <label
                htmlFor="ledger-account-name"
                className="text-[9.5px] font-medium uppercase tracking-wide text-muted"
              >
                Nombre
              </label>
              <input
                id="ledger-account-name"
                value={newName}
                onChange={(event) => {
                  setNewName(event.target.value);
                  if (accountError) setAccountError(null);
                }}
                placeholder="Cuenta principal"
                autoComplete="off"
                autoFocus
                className="h-8 rounded-[9px] border border-line bg-panel px-2 text-[12px] text-fg outline-none transition-colors placeholder:text-dim focus-visible:border-line-strong"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="flex flex-col gap-1">
                <label
                  htmlFor="ledger-account-kind"
                  className="text-[9.5px] font-medium uppercase tracking-wide text-muted"
                >
                  Tipo
                </label>
                <select
                  id="ledger-account-kind"
                  value={newKind}
                  onChange={(event) =>
                    setNewKind(event.target.value as LedgerAccountKind)
                  }
                  className="h-8 rounded-[9px] border border-line bg-panel px-2 text-[12px] text-fg outline-none transition-colors focus-visible:border-line-strong"
                >
                  {ACCOUNT_KINDS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-col gap-1">
                <label
                  htmlFor="ledger-account-currency"
                  className="text-[9.5px] font-medium uppercase tracking-wide text-muted"
                >
                  Moneda
                </label>
                <select
                  id="ledger-account-currency"
                  value={newCurrency}
                  onChange={(event) => setNewCurrency(event.target.value)}
                  className="h-8 rounded-[9px] border border-line bg-panel px-2 text-[12px] text-fg outline-none transition-colors focus-visible:border-line-strong"
                >
                  {CURRENCIES.map((currency) => (
                    <option key={currency} value={currency}>
                      {currency}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            {accountError ? (
              <p className="text-[11px] text-[var(--down)]" role="alert">
                {accountError}
              </p>
            ) : null}
            <div className="flex items-center justify-end gap-1.5">
              <Button type="button" size="sm" variant="ghost" onClick={closeAccountForm}>
                Cancelar
              </Button>
              <Button type="submit" size="sm" variant="primary">
                Guardar
              </Button>
            </div>
          </form>
        ) : null}
      </header>

      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3">
        {accounts.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 py-10 text-center">
            <span className="flex h-10 w-10 items-center justify-center rounded-full border border-line bg-panel-2/60 text-muted">
              <Wallet className="h-5 w-5" aria-hidden="true" />
            </span>
            <p className="text-[12.5px] font-medium text-fg">Aún no hay cuentas contables</p>
            <p className="max-w-[280px] text-[11px] leading-relaxed text-muted">
              Sirve para registrar compras, ventas, dividendos y depósitos con coste FIFO,
              separado de las órdenes de práctica.
            </p>
            <Button
              type="button"
              size="sm"
              variant="primary"
              className="mt-1"
              onClick={openAccountForm}
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Crear primera cuenta
            </Button>
          </div>
        ) : (
          <>
            {/* Resumen */}
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              <StatCard label="Valor total" value={formatMoney(summary.totalValue)} />
              <StatCard label="Efectivo" value={formatMoney(summary.cash)} />
              <StatCard label="Valor de mercado" value={formatMoney(summary.marketValue)} />
              <StatCard
                label="P&L no realizado"
                value={formatSignedMoney(summary.unrealizedPnl)}
                sub={formatSignedPercent(unrealizedPct, 2)}
                valueClassName={pnlClass(summary.unrealizedPnl)}
              />
              <StatCard
                label="P&L realizado"
                value={formatSignedMoney(summary.realizedTotal)}
                sub={`Corto ${formatMoney(summary.realizedShortTerm)} · Largo ${formatMoney(summary.realizedLongTerm)}`}
                valueClassName={pnlClass(summary.realizedTotal)}
              />
              <StatCard
                label="Dividendos e intereses"
                value={formatMoney(summary.dividends + summary.interest)}
                sub={`Div. ${formatMoney(summary.dividends)} · Int. ${formatMoney(summary.interest)}`}
              />
              <StatCard
                label="XIRR"
                value={formatRatePercent(summary.xirr)}
                valueClassName={pnlClass(summary.xirr)}
              />
              <StatCard
                label="TWR"
                value={formatRatePercent(summary.twr)}
                valueClassName={pnlClass(summary.twr)}
              />
              <StatCard
                label="Rentabilidad simple"
                value={formatSignedPercent(summary.simpleReturnPct, 2)}
                valueClassName={pnlClass(summary.simpleReturnPct)}
              />
            </div>

            {/* Nueva operación / edición */}
            <div ref={formRef} className="flex flex-col gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Button type="button" variant="primary" size="sm" onClick={openNewEntry}>
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  Nueva operación
                </Button>
                {editing ? (
                  <span className="truncate text-[10.5px] text-muted">
                    Editando operación del {formatLedgerDate(editing.date)}
                  </span>
                ) : null}
              </div>
              {formOpen ? (
                <div className="rounded-[10px] border border-line bg-panel-2/60 p-2.5">
                  <LedgerEntryForm
                    key={editing?.id ?? "new"}
                    accounts={accounts}
                    defaultAccountId={selected || accounts[0]?.id || null}
                    initial={editing}
                    onSubmit={handleSubmitEntry}
                    onCancel={closeEntryForm}
                  />
                </div>
              ) : null}
            </div>

            {/* Posiciones abiertas */}
            <div className="flex flex-col gap-1.5">
              <h3 className="text-[10px] font-semibold uppercase tracking-wide text-muted">
                Posiciones
              </h3>
              {summary.positions.length === 0 ? (
                <p className="text-[11px] text-dim">Sin posiciones abiertas.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[520px] border-collapse text-left">
                    <thead>
                      <tr className="text-[9.5px] uppercase tracking-wide text-muted">
                        <th className="pb-1 pr-2 font-medium">Activo</th>
                        <th className="pb-1 pr-2 text-right font-medium">Cant.</th>
                        <th className="pb-1 pr-2 text-right font-medium">Coste medio</th>
                        <th className="pb-1 pr-2 text-right font-medium">Precio</th>
                        <th className="pb-1 pr-2 text-right font-medium">Valor</th>
                        <th className="pb-1 pr-2 text-right font-medium">P&L</th>
                        <th className="pb-1 text-right font-medium">Peso %</th>
                      </tr>
                    </thead>
                    <tbody>
                      {summary.positions.map((position) => (
                        <tr
                          key={position.symbol}
                          className="border-t border-line/60 align-top text-[11px] text-fg"
                        >
                          <td className="py-1.5 pr-2">
                            <button
                              type="button"
                              onClick={() => onSelectSymbol?.(position.symbol)}
                              className="block max-w-[150px] truncate text-left font-medium text-brand hover:underline"
                            >
                              {position.symbol}
                            </button>
                            {position.name ? (
                              <span className="block max-w-[150px] truncate text-[10px] text-dim">
                                {position.name}
                              </span>
                            ) : null}
                          </td>
                          <td className="num py-1.5 pr-2 text-right">
                            {formatQuantity(position.quantity)}
                          </td>
                          <td className="num py-1.5 pr-2 text-right">
                            {formatQuotePrice(position.symbol, position.avgCost)}
                          </td>
                          <td className="num py-1.5 pr-2 text-right">
                            {formatQuotePrice(position.symbol, position.price)}
                          </td>
                          <td className="num py-1.5 pr-2 text-right">
                            {formatMoney(position.marketValue)}
                          </td>
                          <td className="py-1.5 pr-2 text-right">
                            <span
                              className={cn(
                                "num block",
                                pnlClass(position.unrealizedPnl),
                              )}
                            >
                              {formatSignedMoney(position.unrealizedPnl)}
                            </span>
                            <span
                              className={cn(
                                "num block text-[10px]",
                                pnlClass(position.unrealizedPnl),
                              )}
                            >
                              {formatSignedPercent(position.unrealizedPct, 2)}
                            </span>
                          </td>
                          <td className="num py-1.5 text-right">
                            {formatPercent(position.weightPct, 2)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Realizado por activo */}
            <div className="flex flex-col gap-1.5">
              <h3 className="text-[10px] font-semibold uppercase tracking-wide text-muted">
                Realizado por activo
              </h3>
              {realizedRows.length === 0 ? (
                <p className="text-[11px] text-dim">Sin resultados realizados.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[360px] border-collapse text-left">
                    <thead>
                      <tr className="text-[9.5px] uppercase tracking-wide text-muted">
                        <th className="pb-1 pr-2 font-medium">Activo</th>
                        <th className="pb-1 pr-2 text-right font-medium">Corto plazo</th>
                        <th className="pb-1 pr-2 text-right font-medium">Largo plazo</th>
                        <th className="pb-1 text-right font-medium">Total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {realizedRows.map((row) => (
                        <tr
                          key={row.symbol}
                          className="border-t border-line/60 text-[11px] text-fg"
                        >
                          <td className="py-1.5 pr-2">
                            <button
                              type="button"
                              onClick={() => onSelectSymbol?.(row.symbol)}
                              className="block max-w-[150px] truncate text-left font-medium text-brand hover:underline"
                            >
                              {row.symbol}
                            </button>
                          </td>
                          <td
                            className={cn(
                              "num py-1.5 pr-2 text-right",
                              pnlClass(row.shortTerm),
                            )}
                          >
                            {formatSignedMoney(row.shortTerm)}
                          </td>
                          <td
                            className={cn(
                              "num py-1.5 pr-2 text-right",
                              pnlClass(row.longTerm),
                            )}
                          >
                            {formatSignedMoney(row.longTerm)}
                          </td>
                          <td
                            className={cn(
                              "num py-1.5 text-right font-semibold",
                              pnlClass(row.total),
                            )}
                          >
                            {formatSignedMoney(row.total)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Movimientos */}
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-[10px] font-semibold uppercase tracking-wide text-muted">
                  Movimientos
                </h3>
                <span className="num text-[10px] text-dim">
                  {filteredEntries.length}{" "}
                  {filteredEntries.length === 1 ? "operación" : "operaciones"}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <input
                  type="search"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Buscar activo, nota…"
                  aria-label="Buscar movimientos"
                  className="h-8 min-w-0 flex-1 rounded-[9px] border border-line bg-panel-2 px-2 text-[11.5px] text-fg outline-none transition-colors placeholder:text-dim focus-visible:border-line-strong"
                />
                <select
                  aria-label="Filtrar por tipo"
                  value={typeFilter}
                  onChange={(event) => setTypeFilter(event.target.value as TypeFilter)}
                  className="h-8 rounded-[9px] border border-line bg-panel-2 px-2 text-[11.5px] text-fg outline-none transition-colors focus-visible:border-line-strong"
                >
                  <option value="all">Todos</option>
                  {ENTRY_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {ENTRY_TYPE_LABELS[type]}
                    </option>
                  ))}
                </select>
              </div>

              {filteredEntries.length === 0 ? (
                <p className="text-[11px] text-dim">
                  {search.trim() || typeFilter !== "all"
                    ? "Sin movimientos para este filtro."
                    : "Sin movimientos registrados."}
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[760px] border-collapse text-left">
                    <thead>
                      <tr className="text-[9.5px] uppercase tracking-wide text-muted">
                        <th className="pb-1 pr-2 font-medium">Fecha</th>
                        <th className="pb-1 pr-2 font-medium">Tipo</th>
                        <th className="pb-1 pr-2 font-medium">Activo</th>
                        <th className="pb-1 pr-2 text-right font-medium">Cant.</th>
                        <th className="pb-1 pr-2 text-right font-medium">Precio</th>
                        <th className="pb-1 pr-2 text-right font-medium">Importe</th>
                        <th className="pb-1 pr-2 text-right font-medium">Comisión</th>
                        <th className="pb-1 pr-2 font-medium">Nota</th>
                        <th className="pb-1 text-right font-medium">Acciones</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visibleEntries.map((entry) => {
                        const symbol = entry.symbol;
                        const deleting = confirmDeleteEntry === entry.id;
                        const price = entry.price;
                        const fee = entry.fee;
                        return (
                          <tr
                            key={entry.id}
                            className="border-t border-line/60 text-[11px] text-fg"
                          >
                            <td className="num whitespace-nowrap py-1.5 pr-2 text-muted">
                              {formatLedgerDate(entry.date)}
                            </td>
                            <td className="py-1.5 pr-2">
                              <span
                                className={cn(
                                  "inline-flex items-center rounded-full border px-1.5 py-0.5 text-[9.5px] font-medium",
                                  TYPE_BADGE[entry.type],
                                )}
                              >
                                {ENTRY_TYPE_LABELS[entry.type]}
                              </span>
                            </td>
                            <td className="py-1.5 pr-2">
                              {symbol ? (
                                <button
                                  type="button"
                                  onClick={() => onSelectSymbol?.(symbol)}
                                  className="block max-w-[120px] truncate text-left font-medium text-brand hover:underline"
                                >
                                  {symbol}
                                </button>
                              ) : (
                                <span className="text-dim">—</span>
                              )}
                              {entry.name ? (
                                <span className="block max-w-[120px] truncate text-[10px] text-dim">
                                  {entry.name}
                                </span>
                              ) : null}
                            </td>
                            <td className="num py-1.5 pr-2 text-right">
                              {formatQuantity(entry.quantity)}
                            </td>
                            <td className="num py-1.5 pr-2 text-right">
                              {price != null && Number.isFinite(price)
                                ? symbol
                                  ? formatQuotePrice(symbol, price)
                                  : formatMoney(price)
                                : "—"}
                            </td>
                            <td className="num py-1.5 pr-2 text-right">
                              {formatMoney(entryAmount(entry))}
                            </td>
                            <td className="num py-1.5 pr-2 text-right">
                              {fee != null && Number.isFinite(fee)
                                ? formatMoney(fee)
                                : "—"}
                            </td>
                            <td className="max-w-[160px] py-1.5 pr-2">
                              <span
                                className="block truncate text-muted"
                                title={entry.note ?? undefined}
                              >
                                {entry.note || "—"}
                              </span>
                            </td>
                            <td className="whitespace-nowrap py-1.5 text-right">
                              {deleting ? (
                                <span className="inline-flex items-center justify-end gap-1">
                                  <span className="text-[10px] text-muted">
                                    ¿Eliminar?
                                  </span>
                                  <Button
                                    type="button"
                                    size="icon-sm"
                                    variant="danger"
                                    title="Sí, eliminar"
                                    aria-label="Confirmar eliminación"
                                    onClick={() => handleDeleteEntry(entry.id)}
                                  >
                                    <Check className="h-3 w-3" aria-hidden="true" />
                                  </Button>
                                  <Button
                                    type="button"
                                    size="icon-sm"
                                    variant="ghost"
                                    title="No"
                                    aria-label="Cancelar eliminación"
                                    onClick={() => setConfirmDeleteEntry(null)}
                                  >
                                    <X className="h-3 w-3" aria-hidden="true" />
                                  </Button>
                                </span>
                              ) : (
                                <span className="inline-flex items-center justify-end gap-0.5">
                                  <Button
                                    type="button"
                                    size="icon-sm"
                                    variant="ghost"
                                    title="Editar"
                                    aria-label="Editar operación"
                                    onClick={() => openEditEntry(entry)}
                                  >
                                    <Pencil className="h-3 w-3" aria-hidden="true" />
                                  </Button>
                                  <Button
                                    type="button"
                                    size="icon-sm"
                                    variant="ghost"
                                    title="Eliminar"
                                    aria-label="Eliminar operación"
                                    onClick={() => setConfirmDeleteEntry(entry.id)}
                                  >
                                    <Trash2 className="h-3 w-3" aria-hidden="true" />
                                  </Button>
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              {filteredEntries.length > visibleEntries.length ? (
                <div className="flex justify-center">
                  <Button
                    type="button"
                    size="sm"
                    variant="default"
                    onClick={() => setVisibleCount((count) => count + 100)}
                  >
                    Mostrar más
                  </Button>
                </div>
              ) : null}
            </div>

            {/* Gráficos */}
            <LedgerCharts series={series} allocation={summary.allocation} />

            {/* Importar CSV */}
            <div className="flex flex-col gap-2 border-t border-line/60 pt-2">
              <button
                type="button"
                onClick={() => setImportOpen((open) => !open)}
                aria-expanded={importOpen}
                className="flex w-full items-center justify-between gap-2 rounded-[9px] px-1 py-1.5 text-left text-[11.5px] font-medium text-fg transition-colors hover:bg-white/[0.04]"
              >
                <span>Importar CSV del bróker</span>
                {importOpen ? (
                  <ChevronUp className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
                )}
              </button>
              {importOpen ? (
                <LedgerImport
                  accounts={accounts}
                  entries={entries}
                  defaultAccountId={defaultAccountId}
                  onImport={(rows) => {
                    onChangeEntries([...entries, ...rows]);
                  }}
                  pushToast={pushToast}
                />
              ) : null}
            </div>

            {/* Benchmark */}
            <label className="flex items-center justify-between gap-2 border-t border-line/60 pt-2 text-[10.5px] text-muted">
              <span>Benchmark</span>
              <input
                value={ledgerSettings.benchmark}
                onChange={(event) =>
                  onChangeSettings({
                    ...ledgerSettings,
                    benchmark: event.target.value.toUpperCase(),
                  })
                }
                placeholder="SPY"
                maxLength={12}
                aria-label="Símbolo de referencia (benchmark)"
                className="num h-7 w-24 rounded-[8px] border border-line bg-panel-2 px-2 text-right text-[11px] uppercase text-fg outline-none transition-colors placeholder:text-dim focus-visible:border-line-strong"
              />
            </label>
          </>
        )}
      </div>
    </section>
  );
}
