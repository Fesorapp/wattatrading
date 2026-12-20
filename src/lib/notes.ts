import type { NoteEntry, ThesisEntry } from "@/lib/types";

/**
 * Tesis tal como la usa el panel: `ThesisEntry` real más el símbolo al que
 * pertenece. `notes` es un campo libre opcional para el formulario.
 */
export type SymbolThesis = ThesisEntry & {
  symbol: string;
  notes?: string;
};

function normalizeSymbol(symbol: string): string {
  return symbol.trim().toUpperCase();
}

/** Identificador único para una nota nueva (crypto.randomUUID con respaldo). */
export function newNoteId(): string {
  const rand =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `note_${rand}`;
}

/** Fecha y hora corta en es-ES, p. ej. «20 dic 2026, 14:05». */
export function formatNoteDate(ms: number): string {
  if (!Number.isFinite(ms)) return "—";
  return new Date(ms).toLocaleString("es-ES", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** Copia ordenada de notas de más reciente a más antigua, sin mutar la original. */
export function sortNotesDesc(notes: NoteEntry[]): NoteEntry[] {
  return [...notes].sort((a, b) => {
    if (b.at !== a.at) return b.at - a.at;
    return a.id.localeCompare(b.id);
  });
}

/** Notas del símbolo indicado (comparación sin distinguir mayúsculas), ordenadas. */
export function notesForSymbol(notes: NoteEntry[], symbol: string): NoteEntry[] {
  const key = normalizeSymbol(symbol);
  return sortNotesDesc(
    notes.filter((note) => normalizeSymbol(note.symbol) === key),
  );
}

/** Tesis guardada para un símbolo, o `null` si aún no existe. */
export function thesisForSymbol(
  theses: ThesisEntry[],
  symbol: string,
): SymbolThesis | null {
  const key = normalizeSymbol(symbol);
  for (const entry of theses) {
    const candidate = entry as Partial<SymbolThesis>;
    if (
      typeof candidate.symbol === "string" &&
      normalizeSymbol(candidate.symbol) === key
    ) {
      return {
        ...entry,
        symbol: key,
        notes: typeof candidate.notes === "string" ? candidate.notes : "",
      };
    }
  }
  return null;
}

/** Tesis vacía (aún sin guardar) para un símbolo. */
export function emptyThesis(symbol: string): SymbolThesis {
  return {
    symbol: normalizeSymbol(symbol),
    why: "",
    target: "",
    exit: "",
    notes: "",
    updatedAt: 0,
  };
}

/** Reemplaza la tesis del símbolo de `next` o la añade al final, sin mutar la lista. */
export function upsertThesis(
  theses: ThesisEntry[],
  next: SymbolThesis,
): ThesisEntry[] {
  const key = normalizeSymbol(next.symbol);
  const saved: SymbolThesis = { ...next, symbol: key };
  const out: ThesisEntry[] = [];
  let replaced = false;
  for (const entry of theses) {
    const candidate = entry as Partial<SymbolThesis>;
    const entryKey =
      typeof candidate.symbol === "string" ? normalizeSymbol(candidate.symbol) : "";
    if (entryKey === key) {
      if (!replaced) {
        out.push(saved);
        replaced = true;
      }
      continue;
    }
    out.push(entry);
  }
  if (!replaced) out.push(saved);
  return out;
}
