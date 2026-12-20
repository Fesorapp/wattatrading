import * as React from "react";
import type { LedgerAccount, LedgerEntry, LedgerEntryType } from "@/lib/types";
import { newLedgerEntry, validateLedgerEntry } from "@/lib/ledger";
import { Button } from "@/components/ui/button";

export interface LedgerEntryFormProps {
  accounts: LedgerAccount[];
  defaultAccountId?: string | null;
  initial?: LedgerEntry | null;
  onSubmit: (entry: LedgerEntry) => void;
  onCancel?: () => void;
}

type Field = "symbol" | "name" | "quantity" | "price" | "amount" | "ratio" | "fee" | "note";

const TYPE_LABELS: Record<LedgerEntryType, string> = {
  buy: "Compra",
  sell: "Venta",
  dividend: "Dividendo",
  split: "Split",
  deposit: "Depósito",
  withdraw: "Retirada",
  fee: "Comisión",
  interest: "Interés",
};

const TYPE_ORDER: LedgerEntryType[] = [
  "buy",
  "sell",
  "dividend",
  "split",
  "deposit",
  "withdraw",
  "fee",
  "interest",
];

const FIELDS: Record<LedgerEntryType, readonly Field[]> = {
  buy: ["symbol", "name", "quantity", "price", "fee", "note"],
  sell: ["symbol", "name", "quantity", "price", "fee", "note"],
  dividend: ["symbol", "amount", "note"],
  split: ["symbol", "ratio", "note"],
  deposit: ["amount", "note"],
  withdraw: ["amount", "note"],
  fee: ["amount", "note"],
  interest: ["symbol", "amount", "note"],
};

const INPUT_CLASS =
  "h-8 w-full rounded-[8px] border border-line bg-panel-2 px-2 text-[11.5px] text-fg outline-none focus-visible:border-white/20 focus-visible:ring-2 focus-visible:ring-white/10";
const LABEL_CLASS = "text-[10px] uppercase tracking-wide text-muted";

function parseNum(raw: string): number | null {
  const cleaned = raw.replace(/\s+/g, "").replace(/[^\d.,+-]/g, "");
  if (!cleaned) return null;
  let normalized: string;
  if (cleaned.includes(",") && cleaned.includes(".")) {
    normalized = cleaned.lastIndexOf(",") > cleaned.lastIndexOf(".")
      ? cleaned.replace(/\./g, "").replace(",", ".")
      : cleaned.replace(/,/g, "");
  } else {
    normalized = cleaned.replace(",", ".");
  }
  const value = Number(normalized);
  return Number.isFinite(value) ? value : null;
}

function numToInput(value: number | null | undefined): string {
  return value == null || !Number.isFinite(value) ? "" : String(value);
}

/** El contable agrupa y muestra fechas en UTC (formatLedgerDate), así que el input también. */
function msToDateInput(ms: number | null | undefined): string {
  const d = ms != null && Number.isFinite(ms) && ms > 0 ? new Date(ms) : new Date();
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function LedgerEntryForm(props: LedgerEntryFormProps): React.ReactElement {
  const { accounts, defaultAccountId, initial, onSubmit, onCancel } = props;
  const uid = React.useId();

  const resolveAccountId = (): string => {
    if (initial?.accountId && accounts.some((a) => a.id === initial.accountId)) {
      return initial.accountId;
    }
    if (defaultAccountId && accounts.some((a) => a.id === defaultAccountId)) {
      return defaultAccountId;
    }
    return accounts[0]?.id ?? "";
  };

  const [type, setType] = React.useState<LedgerEntryType>(initial?.type ?? "buy");
  const [accountId, setAccountId] = React.useState<string>(resolveAccountId);
  const [date, setDate] = React.useState<string>(() => msToDateInput(initial?.date));
  const [symbol, setSymbol] = React.useState<string>(initial?.symbol ?? "");
  const [name, setName] = React.useState<string>(initial?.name ?? "");
  const [quantity, setQuantity] = React.useState<string>(numToInput(initial?.quantity));
  const [price, setPrice] = React.useState<string>(numToInput(initial?.price));
  const [amount, setAmount] = React.useState<string>(numToInput(initial?.amount));
  const [ratio, setRatio] = React.useState<string>(numToInput(initial?.ratio));
  const [fee, setFee] = React.useState<string>(numToInput(initial?.fee));
  const [note, setNote] = React.useState<string>(initial?.note ?? "");
  const [errors, setErrors] = React.useState<string[]>([]);

  const fields = FIELDS[type];
  const has = (f: Field) => fields.includes(f);

  const handleSubmit: React.ComponentProps<"form">["onSubmit"] = (e) => {
    e.preventDefault();
    // Mediodía UTC: evita que la fecha cambie de día al mostrarla en UTC o en husos extremos.
    const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
    const time = dateMatch
      ? Date.UTC(Number(dateMatch[1]), Number(dateMatch[2]) - 1, Number(dateMatch[3]), 12)
      : Number.NaN;
    const campos = {
      accountId,
      type,
      date: time,
      symbol: has("symbol") ? symbol.trim().toUpperCase() || null : null,
      name: has("name") ? name.trim() || null : null,
      quantity: has("quantity") ? parseNum(quantity) : null,
      price: has("price") ? parseNum(price) : null,
      amount: has("amount") ? parseNum(amount) : null,
      ratio: has("ratio") ? parseNum(ratio) : null,
      fee: has("fee") ? parseNum(fee) : null,
      note: has("note") ? note.trim() || null : null,
    };
    const entry: LedgerEntry = initial
      ? { ...initial, ...campos }
      : newLedgerEntry(campos);
    const problems = validateLedgerEntry(entry, accounts);
    if (problems.length > 0) {
      setErrors(problems);
      return;
    }
    setErrors([]);
    onSubmit(entry);
    if (!initial) {
      setQuantity("");
      setPrice("");
      setAmount("");
      setRatio("");
      setFee("");
      setNote("");
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="flex flex-col gap-2.5 rounded-[10px] border border-line bg-panel-2/50 p-2.5"
    >
      <div className="text-[12px] font-medium text-fg">
        {initial ? "Editar operación" : "Nueva operación"}
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div className="flex flex-col gap-1">
          <label htmlFor={`${uid}-type`} className={LABEL_CLASS}>
            Operación
          </label>
          <select
            id={`${uid}-type`}
            value={type}
            onChange={(e) => {
              setType(e.target.value as LedgerEntryType);
              setErrors([]);
            }}
            className={INPUT_CLASS}
          >
            {TYPE_ORDER.map((t) => (
              <option key={t} value={t}>
                {TYPE_LABELS[t]}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-col gap-1">
          <label htmlFor={`${uid}-account`} className={LABEL_CLASS}>
            Cuenta
          </label>
          <select
            id={`${uid}-account`}
            value={accountId}
            onChange={(e) => setAccountId(e.target.value)}
            className={INPUT_CLASS}
          >
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-col gap-1">
          <label htmlFor={`${uid}-date`} className={LABEL_CLASS}>
            Fecha
          </label>
          <input
            id={`${uid}-date`}
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className={INPUT_CLASS}
          />
        </div>

        {has("symbol") && (
          <div className="flex flex-col gap-1">
            <label htmlFor={`${uid}-symbol`} className={LABEL_CLASS}>
              Símbolo
            </label>
            <input
              id={`${uid}-symbol`}
              type="text"
              value={symbol}
              onChange={(e) => setSymbol(e.target.value.toUpperCase())}
              placeholder="AAPL"
              className={INPUT_CLASS}
            />
          </div>
        )}

        {has("name") && (
          <div className="col-span-2 flex flex-col gap-1">
            <label htmlFor={`${uid}-name`} className={LABEL_CLASS}>
              Nombre
            </label>
            <input
              id={`${uid}-name`}
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Apple Inc."
              className={INPUT_CLASS}
            />
          </div>
        )}

        {has("quantity") && (
          <div className="flex flex-col gap-1">
            <label htmlFor={`${uid}-quantity`} className={LABEL_CLASS}>
              Cantidad
            </label>
            <input
              id={`${uid}-quantity`}
              type="text"
              inputMode="decimal"
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              className={INPUT_CLASS}
            />
          </div>
        )}

        {has("price") && (
          <div className="flex flex-col gap-1">
            <label htmlFor={`${uid}-price`} className={LABEL_CLASS}>
              Precio
            </label>
            <input
              id={`${uid}-price`}
              type="text"
              inputMode="decimal"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              className={INPUT_CLASS}
            />
          </div>
        )}

        {has("amount") && (
          <div className="flex flex-col gap-1">
            <label htmlFor={`${uid}-amount`} className={LABEL_CLASS}>
              Importe
            </label>
            <input
              id={`${uid}-amount`}
              type="text"
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className={INPUT_CLASS}
            />
          </div>
        )}

        {has("ratio") && (
          <div className="flex flex-col gap-1">
            <label htmlFor={`${uid}-ratio`} className={LABEL_CLASS}>
              Ratio
            </label>
            <input
              id={`${uid}-ratio`}
              type="text"
              inputMode="decimal"
              value={ratio}
              onChange={(e) => setRatio(e.target.value)}
              placeholder="2 = 2×1"
              className={INPUT_CLASS}
            />
          </div>
        )}

        {has("fee") && (
          <div className="flex flex-col gap-1">
            <label htmlFor={`${uid}-fee`} className={LABEL_CLASS}>
              Comisión
            </label>
            <input
              id={`${uid}-fee`}
              type="text"
              inputMode="decimal"
              value={fee}
              onChange={(e) => setFee(e.target.value)}
              className={INPUT_CLASS}
            />
          </div>
        )}

        {has("note") && (
          <div className="col-span-2 flex flex-col gap-1">
            <label htmlFor={`${uid}-note`} className={LABEL_CLASS}>
              Nota
            </label>
            <input
              id={`${uid}-note`}
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className={INPUT_CLASS}
            />
          </div>
        )}
      </div>

      {errors.length > 0 && (
        <ul role="alert" className="flex list-disc flex-col gap-0.5 pl-4 text-[11px] text-down">
          {errors.map((msg, i) => (
            <li key={i}>{msg}</li>
          ))}
        </ul>
      )}

      <div className="flex items-center justify-end gap-2">
        {onCancel && (
          <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
            Cancelar
          </Button>
        )}
        <Button type="submit" variant="primary" size="sm">
          Guardar operación
        </Button>
      </div>
    </form>
  );
}
