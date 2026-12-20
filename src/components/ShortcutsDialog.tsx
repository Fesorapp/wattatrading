import * as React from "react";
import { Keyboard } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

export interface ShortcutsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

interface ShortcutRow {
  label: string;
  /** Combinación principal; "Mod" es Ctrl o Cmd según la plataforma. */
  keys: string[];
  /** Combinación alternativa opcional (solo escritorio no Mac). */
  alt?: string[];
  altLabel?: string;
}

interface ShortcutGroup {
  title: string;
  rows: ShortcutRow[];
}

const SHORTCUT_GROUPS: ShortcutGroup[] = [
  {
    title: "Global",
    rows: [
      { label: "Buscar activo o comando", keys: ["Mod", "K"] },
      { label: "Mostrar esta ayuda", keys: ["?"] },
      { label: "Cerrar diálogo o volver al cursor", keys: ["Esc"] },
    ],
  },
  {
    title: "Visor de gráfico",
    rows: [
      { label: "Deshacer el último cambio en los dibujos", keys: ["Mod", "Z"] },
      {
        label: "Rehacer el último cambio en los dibujos",
        keys: ["Mod", "Shift", "Z"],
        alt: ["Ctrl", "Y"],
        altLabel: "o",
      },
      { label: "Abrir indicadores y scripts", keys: ["Alt", "I"] },
      { label: "Calculadora de tamaño de posición", keys: ["Alt", "P"] },
    ],
  },
  {
    title: "Lista de seguimiento",
    rows: [
      { label: "Activo anterior de la lista", keys: [","] },
      { label: "Activo siguiente de la lista", keys: ["."] },
    ],
  },
  {
    title: "Gráfico",
    rows: [
      { label: "Acercar o alejar la vista", keys: ["Rueda"] },
      { label: "Desplazar la vista en el tiempo", keys: ["Arrastrar"] },
    ],
  },
];

function isMacPlatform(): boolean {
  return typeof navigator !== "undefined" && /Mac/i.test(navigator.platform);
}

function keyLabel(token: string, mac: boolean): string {
  if (token === "Mod") return mac ? "⌘" : "Ctrl";
  if (token === "Shift") return mac ? "⇧" : "Mayús";
  if (token === "Alt") return mac ? "⌥" : "Alt";
  return token;
}

function Keys({
  keys,
  mac,
}: {
  keys: string[];
  mac: boolean;
}): React.ReactElement {
  return (
    <span className="flex shrink-0 items-center gap-1">
      {keys.map((token, index) => (
        <React.Fragment key={`${token}-${index}`}>
          {index > 0 ? <span className="text-[9.5px] text-dim">+</span> : null}
          <kbd className="kbd h-[22px] min-w-[22px] px-1.5 text-[10.5px] text-fg/80">
            {keyLabel(token, mac)}
          </kbd>
        </React.Fragment>
      ))}
    </span>
  );
}

export function ShortcutsDialog({
  open,
  onOpenChange,
}: ShortcutsDialogProps): React.ReactElement {
  const mac = isMacPlatform();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[min(88vh,720px)] w-[calc(100%-2rem)] max-w-[520px] flex-col overflow-hidden p-0">
        <DialogHeader className="border-b border-line px-5 pb-3.5 pr-10 pt-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] border border-line bg-white/[0.03] text-brand">
              <Keyboard className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <DialogTitle>Atajos de teclado</DialogTitle>
              <DialogDescription>
                Referencia rápida de los atajos disponibles en la terminal.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {SHORTCUT_GROUPS.map((group) => (
            <section key={group.title} className="space-y-1.5">
              <h3 className="px-0.5 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-muted">
                {group.title}
              </h3>
              <div className="overflow-hidden rounded-[10px] border border-line bg-white/[0.02]">
                {group.rows.map((row, index) => (
                  <div
                    key={row.label}
                    className={cn(
                      "flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-3 py-2",
                      index > 0 && "border-t border-line/60",
                    )}
                  >
                    <span className="text-[12px] text-fg/90">{row.label}</span>
                    <span className="ml-auto flex items-center gap-1.5">
                      <Keys keys={row.keys} mac={mac} />
                      {row.alt && !mac ? (
                        <>
                          <span className="text-[9.5px] text-dim">
                            {row.altLabel ?? "o"}
                          </span>
                          <Keys keys={row.alt} mac={mac} />
                        </>
                      ) : null}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>

        <div className="border-t border-line px-5 py-3 text-[10.5px] leading-snug text-dim">
          La lista se ampliará a medida que se incorporen nuevos atajos al visor y
          a la lista de seguimiento.
        </div>
      </DialogContent>
    </Dialog>
  );
}
