import * as React from "react";
import { AnimatePresence, motion } from "motion/react";
import { Download, X } from "lucide-react";
import { Button } from "@/components/ui/button";

export interface UpdateNoticeProps {
  /** Versión nueva cuando toca mostrar el aviso; `null` lo oculta. */
  version: string | null;
  /** Mejoras principales resumidas (máximo 3–4 líneas cortas). */
  highlights: string[];
  /** Abre el diálogo con las novedades completas y la instalación. */
  onUpdate: () => void;
  /** Descarta el aviso para esta versión («Luego» o la X). */
  onDismiss: () => void;
}

/**
 * Tarjeta flotante arriba a la derecha que avisa de una versión nueva al abrir
 * la app, con las mejoras principales en resumen.
 */
export function UpdateNotice({
  version,
  highlights,
  onUpdate,
  onDismiss,
}: UpdateNoticeProps): React.ReactElement {
  return (
    <AnimatePresence>
      {version ? (
        <motion.aside
          key="update-notice"
          role="status"
          aria-live="polite"
          aria-label={`Actualización disponible: WATATRADING ${version}`}
          initial={{ opacity: 0, x: 18, y: -4 }}
          animate={{ opacity: 1, x: 0, y: 0 }}
          exit={{ opacity: 0, x: 18 }}
          transition={{ duration: 0.22, ease: [0.2, 0, 0, 1] }}
          className="fixed right-3 top-[46px] z-[60] w-[360px] max-w-[calc(100vw-1.5rem)] overflow-hidden rounded-[14px] border border-[#22D3EE]/25 bg-panel/95 shadow-[0_28px_80px_-22px_rgba(0,0,0,0.92)] backdrop-blur-xl max-sm:left-2.5 max-sm:right-2.5 max-sm:w-auto max-sm:max-w-none"
        >
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#22D3EE]/70 to-transparent"
          />

          <div className="flex items-start gap-2.5 px-3.5 pb-2.5 pt-3.5 max-sm:px-3 max-sm:pb-2 max-sm:pt-3">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] border border-[#22D3EE]/30 bg-[#22D3EE]/10 text-[#8BE9FD]">
              <Download className="h-4 w-4" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[9.5px] font-semibold uppercase tracking-[0.16em] text-[#8BE9FD]/85">
                Actualización disponible
              </p>
              <h2 className="mt-0.5 text-[13px] font-semibold leading-snug text-fg">
                Salió WATATRADING{" "}
                <span className="num text-[#8BE9FD]">{version}</span>
              </h2>
            </div>
            <button
              type="button"
              onClick={onDismiss}
              title="Descartar aviso"
              aria-label="Descartar aviso de actualización"
              className="-mr-1 -mt-1 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] text-muted transition-colors duration-150 hover:bg-white/[0.06] hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 max-lg:h-8 max-lg:w-8"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="px-3.5 max-sm:px-3">
            {highlights.length > 0 ? (
              <div className="rounded-[10px] border border-line bg-panel-2/60 px-3 py-2.5 max-sm:px-2.5">
                <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-dim">
                  Mejoras principales
                </p>
                <ul className="flex flex-col gap-1.5">
                  {highlights.map((line, index) => (
                    <li
                      key={index}
                      className="flex gap-2 text-[11.5px] leading-snug text-fg/85"
                    >
                      <span className="mt-[6px] h-1 w-1 shrink-0 rounded-full bg-[#22D3EE]/80" />
                      <span>{line}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <p className="rounded-[10px] border border-line bg-panel-2/60 px-3 py-2.5 text-[11.5px] leading-snug text-muted max-sm:px-2.5">
                Incluye mejoras y correcciones. Ábrelo para ver las novedades
                completas.
              </p>
            )}
          </div>

          <div className="mt-3 flex items-center justify-end gap-2 px-3.5 pb-3.5 max-sm:px-3 max-sm:pb-3">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="max-lg:h-9"
              onClick={onDismiss}
            >
              Luego
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              className="max-lg:h-9"
              onClick={onUpdate}
            >
              <Download className="h-3.5 w-3.5" />
              Actualizar
            </Button>
          </div>
        </motion.aside>
      ) : null}
    </AnimatePresence>
  );
}
