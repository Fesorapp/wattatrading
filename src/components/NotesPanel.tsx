import * as React from "react";
import {
  BookOpen,
  Check,
  NotebookPen,
  Pin,
  PinOff,
  Plus,
  Save,
  Target,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatQuotePrice } from "@/lib/format";
import {
  emptyThesis,
  formatNoteDate,
  newNoteId,
  notesForSymbol,
  thesisForSymbol,
  upsertThesis,
  type SymbolThesis,
} from "@/lib/notes";
import type { NoteEntry, NoteKind, ThesisEntry } from "@/lib/types";
import { cn } from "@/lib/utils";

interface ThesisDraft {
  why: string;
  target: string;
  exit: string;
  notes: string;
}

const EMPTY_DRAFT: ThesisDraft = { why: "", target: "", exit: "", notes: "" };

const TEXTAREA_CLASS =
  "w-full resize-y rounded-[10px] border border-line bg-panel-2 px-2.5 py-1.5 text-[12px] leading-relaxed text-fg placeholder:text-dim transition-[border-color,box-shadow] duration-150 selection:bg-brand/25 focus-visible:border-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/10";

function draftFrom(thesis: SymbolThesis | null): ThesisDraft {
  if (!thesis) return { ...EMPTY_DRAFT };
  return {
    why: thesis.why,
    target: thesis.target,
    exit: thesis.exit,
    notes: thesis.notes ?? "",
  };
}

export function NotesPanel({
  symbol,
  name,
  price,
  notes,
  theses,
  onChangeNotes,
  onChangeTheses,
  formatPrice,
  className,
}: {
  symbol: string;
  name?: string;
  price?: number | null;
  notes: NoteEntry[];
  theses: ThesisEntry[];
  onChangeNotes: (notes: NoteEntry[]) => void;
  onChangeTheses: (theses: ThesisEntry[]) => void;
  formatPrice?: (value: number) => string;
  className?: string;
}) {
  const symbolKey = symbol.trim().toUpperCase();
  const displayName = name?.trim() || symbolKey;
  const savedThesis = thesisForSymbol(theses, symbolKey);
  const savedUpdatedAt = savedThesis?.updatedAt ?? 0;

  const [draft, setDraft] = React.useState<ThesisDraft>(() =>
    draftFrom(savedThesis),
  );
  const [journalDraft, setJournalDraft] = React.useState("");
  const [justSaved, setJustSaved] = React.useState(false);
  const flashTimer = React.useRef<number | null>(null);
  const lastSymbolRef = React.useRef(symbolKey);

  // Resincroniza el borrador al cambiar de símbolo o cuando llega una tesis
  // guardada nueva; el resto de renders no pisan lo que el usuario escribe.
  // `theses` se omite a propósito: solo importa el símbolo o su `updatedAt`.
  React.useEffect(() => {
    setDraft(draftFrom(thesisForSymbol(theses, symbolKey)));
    setJustSaved(false);
  }, [symbolKey, savedUpdatedAt]); // eslint-disable-line react-hooks/exhaustive-deps

  React.useEffect(() => {
    if (lastSymbolRef.current === symbolKey) return;
    lastSymbolRef.current = symbolKey;
    setJournalDraft("");
  }, [symbolKey]);

  React.useEffect(
    () => () => {
      if (flashTimer.current != null) window.clearTimeout(flashTimer.current);
    },
    [],
  );

  const baseline = draftFrom(savedThesis);
  const dirty =
    draft.why !== baseline.why ||
    draft.target !== baseline.target ||
    draft.exit !== baseline.exit ||
    draft.notes !== baseline.notes;

  const currentPriceText =
    typeof price === "number" && Number.isFinite(price)
      ? formatPrice
        ? formatPrice(price)
        : formatQuotePrice(symbolKey, price)
      : null;
  const symbolNotes = notesForSymbol(notes, symbolKey);

  function updateDraft(field: keyof ThesisDraft, value: string) {
    setDraft((current) => ({ ...current, [field]: value }));
  }

  function saveThesis() {
    const next: SymbolThesis = {
      ...emptyThesis(symbolKey),
      why: draft.why.trim(),
      target: draft.target.trim(),
      exit: draft.exit.trim(),
      notes: draft.notes.trim(),
      updatedAt: Date.now(),
    };
    onChangeTheses(upsertThesis(theses, next));
    setJustSaved(true);
    if (flashTimer.current != null) window.clearTimeout(flashTimer.current);
    flashTimer.current = window.setTimeout(() => setJustSaved(false), 2400);
  }

  function addJournalEntry() {
    const text = journalDraft.trim();
    if (!text) return;
    const entry: NoteEntry = {
      id: newNoteId(),
      symbol: symbolKey,
      kind: "journal",
      text,
      at: Date.now(),
      price: typeof price === "number" && Number.isFinite(price) ? price : null,
    };
    onChangeNotes([...notes, entry]);
    setJournalDraft("");
  }

  function togglePin(note: NoteEntry) {
    const kind: NoteKind = note.kind === "pin" ? "journal" : "pin";
    onChangeNotes(
      notes.map((item) => (item.id === note.id ? { ...item, kind } : item)),
    );
  }

  function removeNote(note: NoteEntry) {
    onChangeNotes(notes.filter((item) => item.id !== note.id));
  }

  function formatNotePrice(noteSymbol: string, value: number | null): string {
    if (value == null || !Number.isFinite(value)) return "—";
    if (formatPrice) return formatPrice(value);
    return formatQuotePrice(noteSymbol, value);
  }

  return (
    <section className={cn("panel flex min-h-0 flex-col p-4", className)}>
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[10.5px] font-semibold uppercase tracking-[0.11em] text-muted">
            Notas y diario
          </h2>
          <div className="mt-0.5 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span className="truncate text-[12.5px] font-medium text-fg">
              {displayName}
            </span>
            {displayName !== symbolKey ? (
              <span className="num text-[10.5px] text-dim">{symbolKey}</span>
            ) : null}
            {currentPriceText ? (
              <span className="num text-[11px] text-muted">{currentPriceText}</span>
            ) : null}
          </div>
        </div>
        <span className="num shrink-0 rounded-full border border-line bg-white/[0.03] px-2 py-0.5 text-[10px] leading-none text-muted">
          {symbolNotes.length} {symbolNotes.length === 1 ? "nota" : "notas"}
        </span>
      </header>

      <div className="mt-3 min-h-0 max-h-[560px] flex-1 space-y-4 overflow-y-auto pr-1">
        <div>
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
            <h3 className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.11em] text-muted">
              <Target className="h-3.5 w-3.5 text-dim" />
              Tesis de inversión
            </h3>
            {savedThesis && savedThesis.updatedAt > 0 ? (
              <span className="num text-[10px] text-dim">
                Actualizada: {formatNoteDate(savedThesis.updatedAt)}
              </span>
            ) : (
              <span className="text-[10px] text-dim">Sin tesis guardada</span>
            )}
          </div>

          <div className="mt-2 grid gap-2">
            <label className="block">
              <span className="mb-1 block text-[10.5px] text-muted">
                Por qué lo tengo
              </span>
              <textarea
                value={draft.why}
                onChange={(event) => updateDraft("why", event.target.value)}
                placeholder="Motivo de la posición, ventaja competitiva, catalizadores…"
                rows={2}
                className={TEXTAREA_CLASS}
              />
            </label>
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1 block text-[10.5px] text-muted">Objetivo</span>
                <Input
                  value={draft.target}
                  onChange={(event) => updateDraft("target", event.target.value)}
                  placeholder="Precio o capitalización objetivo"
                  className="h-8 text-[12px]"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-[10.5px] text-muted">Salida</span>
                <Input
                  value={draft.exit}
                  onChange={(event) => updateDraft("exit", event.target.value)}
                  placeholder="Criterio o nivel de salida"
                  className="h-8 text-[12px]"
                />
              </label>
            </div>
            <label className="block">
              <span className="mb-1 block text-[10.5px] text-muted">Notas</span>
              <textarea
                value={draft.notes}
                onChange={(event) => updateDraft("notes", event.target.value)}
                placeholder="Riesgos, seguimiento, recordatorios…"
                rows={2}
                className={TEXTAREA_CLASS}
              />
            </label>
          </div>

          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="primary"
              onClick={saveThesis}
              disabled={!dirty}
            >
              <Save className="h-3.5 w-3.5" />
              Guardar tesis
            </Button>
            {dirty ? (
              <span className="text-[10px] text-warn">Cambios sin guardar</span>
            ) : null}
            {justSaved ? (
              <span className="inline-flex items-center gap-1 text-[10px] text-up">
                <Check className="h-3 w-3" />
                Tesis guardada
              </span>
            ) : null}
          </div>
        </div>

        <div>
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
            <h3 className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.11em] text-muted">
              <NotebookPen className="h-3.5 w-3.5 text-dim" />
              Diario
            </h3>
            {currentPriceText ? (
              <span className="num text-[10px] text-dim">
                Precio de la nota: {currentPriceText}
              </span>
            ) : null}
          </div>

          <div className="mt-2">
            <textarea
              value={journalDraft}
              onChange={(event) => setJournalDraft(event.target.value)}
              placeholder={`Escribe una nota sobre ${symbolKey}…`}
              rows={3}
              aria-label={`Nueva nota del diario para ${symbolKey}`}
              className={TEXTAREA_CLASS}
            />
            <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
              <span className="text-[10px] text-dim">
                Se guarda con la fecha y el precio actuales.
              </span>
              <Button
                type="button"
                size="sm"
                variant="primary"
                onClick={addJournalEntry}
                disabled={journalDraft.trim().length === 0}
              >
                <Plus className="h-3.5 w-3.5" />
                Añadir al diario
              </Button>
            </div>
          </div>

          <div className="mt-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10.5px] font-medium text-muted">
                Notas de {symbolKey}
              </span>
              <span className="num text-[10px] text-dim">
                {symbolNotes.length}{" "}
                {symbolNotes.length === 1 ? "entrada" : "entradas"}
              </span>
            </div>
            {symbolNotes.length === 0 ? (
              <div className="mt-2 flex flex-col items-center justify-center gap-1.5 rounded-[10px] border border-dashed border-line bg-panel-2/50 px-4 py-5 text-center">
                <BookOpen className="h-4 w-4 text-dim" />
                <p className="text-[11.5px] text-muted">
                  Sin notas para {symbolKey}
                </p>
                <p className="max-w-[260px] text-[10.5px] leading-relaxed text-dim">
                  Escribe tu primera entrada del diario o fija una nota para
                  seguir la evolución de este activo.
                </p>
              </div>
            ) : (
              <ul className="mt-2 flex flex-col gap-1.5">
                {symbolNotes.map((note) => {
                  const pinned = note.kind === "pin";
                  return (
                    <li
                      key={note.id}
                      className={cn(
                        "rounded-[10px] border px-2.5 py-2",
                        pinned
                          ? "border-brand/30 bg-brand/[0.06]"
                          : "border-line/70 bg-white/[0.02]",
                      )}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
                          <span className="num text-[10.5px] text-muted">
                            {formatNoteDate(note.at)}
                          </span>
                          <span className="num text-[10.5px] text-dim">·</span>
                          <span className="num text-[10.5px] text-fg">
                            {formatNotePrice(note.symbol, note.price)}
                          </span>
                          {pinned ? (
                            <span className="inline-flex items-center gap-1 rounded-[6px] border border-brand/30 bg-brand/10 px-1.5 py-0.5 text-[9.5px] font-medium leading-none text-brand">
                              <Pin className="h-2.5 w-2.5" />
                              Fijada
                            </span>
                          ) : null}
                        </div>
                        <div className="flex shrink-0 items-center gap-0.5">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            onClick={() => togglePin(note)}
                            title={pinned ? "Desfijar nota" : "Fijar nota"}
                            aria-label={pinned ? "Desfijar nota" : "Fijar nota"}
                            aria-pressed={pinned}
                            className={cn(
                              pinned && "text-brand hover:text-brand",
                            )}
                          >
                            {pinned ? (
                              <PinOff className="h-3.5 w-3.5" />
                            ) : (
                              <Pin className="h-3.5 w-3.5" />
                            )}
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            onClick={() => removeNote(note)}
                            title="Borrar nota"
                            aria-label="Borrar nota"
                            className="hover:bg-down/10 hover:text-down"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </div>
                      <p className="mt-1.5 whitespace-pre-wrap break-words text-[12px] leading-relaxed text-fg">
                        {note.text}
                      </p>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
