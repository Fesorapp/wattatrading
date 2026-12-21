import * as React from "react";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  Download,
  Loader2,
  ShieldAlert,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  formatBytes,
  parseNotes,
  progressPercent,
  type UpdatePhase,
  type UpdateProgress,
  type UpdateStatus,
} from "@/lib/update";

export interface UpdateDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  status: UpdateStatus | null;
  phase: UpdatePhase;
  progress: UpdateProgress | null;
  error: string | null;
  /** Plataforma actual (`android`, `windows`…), para adaptar los textos. */
  platform: string | null;
  onInstall: () => void;
  onDismiss: () => void;
}

export function UpdateDialog({
  open,
  onOpenChange,
  status,
  phase,
  progress,
  error,
  platform,
  onInstall,
  onDismiss,
}: UpdateDialogProps): React.ReactElement | null {
  const busy = phase === "downloading" || phase === "installing";

  React.useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || busy) return;
      onOpenChange(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, busy, onOpenChange]);

  if (!open) return null;

  const latest = status?.latestVersion ?? null;
  const current = status?.currentVersion ?? null;
  const isAndroid = platform === "android";
  const notes = parseNotes(status?.notes ?? null);
  const pct = progressPercent(progress);
  const downloaded = progress?.downloaded ?? 0;
  const total = progress?.total ?? null;

  const close = () => {
    if (busy) return;
    onOpenChange(false);
  };

  return (
    <div className="fixed inset-0 z-[95] flex items-center justify-center p-4">
      <button
        type="button"
        aria-label="Cerrar actualización"
        tabIndex={-1}
        onClick={close}
        className="absolute inset-0 cursor-default bg-black/60 backdrop-blur-[2px]"
      />
      <section
        role="dialog"
        aria-modal="true"
        aria-label="Actualización de WATATRADING"
        className="relative flex max-h-[calc(100dvh-2rem)] w-full max-w-[430px] flex-col overflow-hidden rounded-[14px] border border-line bg-panel shadow-[0_30px_80px_-20px_rgba(0,0,0,0.85)] max-sm:max-h-[calc(100dvh-1.5rem)]"
      >
        <header className="flex shrink-0 items-center gap-2.5 border-b border-line px-4 py-3 max-lg:px-3">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] border border-[#22D3EE]/30 bg-[#22D3EE]/10 text-[#8BE9FD]">
            {busy ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Download className="h-4 w-4" />
            )}
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="text-[13px] font-semibold text-fg">
              Actualización disponible
            </h2>
            <p className="text-[11px] text-muted">
              {latest ? `WATATRADING ${latest}` : "Nueva versión de WATATRADING"}
            </p>
          </div>
          <button
            type="button"
            onClick={close}
            disabled={busy}
            aria-label="Cerrar"
            className="inline-flex h-7 w-7 items-center justify-center rounded-[8px] text-muted transition-colors hover:bg-white/[0.06] hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 disabled:opacity-40 max-lg:h-9 max-lg:w-9"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4 max-lg:p-3">
          {current && latest ? (
            <div className="flex items-center justify-center gap-2 rounded-[10px] border border-line bg-panel-2/60 px-3 py-2.5">
              <span className="num rounded-[7px] border border-line bg-white/[0.03] px-2 py-1 text-[11.5px] text-muted">
                {current}
              </span>
              <ArrowRight className="h-3.5 w-3.5 text-dim" />
              <span className="num rounded-[7px] border border-[#22D3EE]/35 bg-[#22D3EE]/10 px-2 py-1 text-[11.5px] font-semibold text-[#8BE9FD]">
                {latest}
              </span>
            </div>
          ) : null}

          {phase === "available" || phase === "checking" || phase === "idle" ? (
            <>
              {notes.length > 0 ? (
                <div className="max-h-[220px] overflow-y-auto rounded-[10px] border border-line bg-panel-2/50 px-3 py-2.5">
                  <p className="mb-1.5 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-dim">
                    Novedades
                  </p>
                  <ul className="flex flex-col gap-1.5">
                    {notes.map((line, index) =>
                      line.kind === "item" ? (
                        <li
                          key={index}
                          className="flex gap-2 text-[11.5px] leading-relaxed text-fg/85"
                        >
                          <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-[#22D3EE]/80" />
                          <span>{line.text}</span>
                        </li>
                      ) : (
                        <li
                          key={index}
                          className={cn(
                            "text-[11.5px] leading-relaxed",
                            line.kind === "heading"
                              ? "font-semibold text-fg"
                              : "text-muted",
                          )}
                        >
                          {line.text}
                        </li>
                      ),
                    )}
                  </ul>
                </div>
              ) : null}

              <p className="text-[10.5px] leading-relaxed text-dim">
                {isAndroid
                  ? "Se descargará el APK y Android te pedirá confirmar la instalación. Tus datos se conservan."
                  : "Se descargará e instalará sola; la app se reiniciará para aplicar la versión nueva. Tus datos se conservan."}
              </p>

              <div className="flex items-center justify-end gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="max-lg:h-9"
                  onClick={() => {
                    onDismiss();
                    onOpenChange(false);
                  }}
                >
                  Luego
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  className="max-lg:h-9"
                  onClick={onInstall}
                >
                  <Download className="h-3.5 w-3.5" />
                  Actualizar ahora
                </Button>
              </div>
            </>
          ) : null}

          {phase === "downloading" ? (
            <div className="flex flex-col gap-2 rounded-[10px] border border-[#22D3EE]/20 bg-[#22D3EE]/[0.05] px-3 py-3">
              <div className="flex items-center gap-2 text-[12px] text-fg">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#22D3EE]" />
                <span className="font-medium">Descargando actualización…</span>
                {pct != null ? (
                  <span className="num ml-auto text-[11.5px] text-muted">
                    {pct} %
                  </span>
                ) : null}
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.07]">
                <div
                  className={cn(
                    "h-full rounded-full bg-[#22D3EE] transition-[width] duration-200",
                    pct == null && "animate-pulse",
                  )}
                  style={{ width: pct != null ? `${Math.max(3, pct)}%` : "38%" }}
                />
              </div>
              <p className="num text-[10.5px] text-dim">
                {total
                  ? `${formatBytes(downloaded)} de ${formatBytes(total)}`
                  : downloaded > 0
                    ? `${formatBytes(downloaded)} descargados`
                    : "Conectando con GitHub…"}
              </p>
            </div>
          ) : null}

          {phase === "installing" ? (
            <div className="flex items-start gap-2.5 rounded-[10px] border border-up/25 bg-up/[0.07] px-3 py-3 text-[11.5px] leading-relaxed text-fg/90">
              <Loader2 className="mt-0.5 h-3.5 w-3.5 shrink-0 animate-spin text-up" />
              <span>
                Aplicando la actualización… La app se cerrará y volverá a abrirse
                {latest ? ` con la versión ${latest}` : ""}.
              </span>
            </div>
          ) : null}

          {phase === "started" ? (
            <>
              <div className="flex items-start gap-2.5 rounded-[10px] border border-up/25 bg-up/[0.07] px-3 py-3 text-[11.5px] leading-relaxed text-fg/90">
                <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-up" />
                <span>
                  Instalador de Android abierto. Pulsa «Instalar» en el aviso del
                  sistema; la app se reiniciará
                  {latest ? ` con la versión ${latest}` : ""}.
                </span>
              </div>
              <div className="flex items-center justify-end">
                <Button
                  type="button"
                  variant="default"
                  size="sm"
                  className="max-lg:h-9"
                  onClick={() => onOpenChange(false)}
                >
                  Entendido
                </Button>
              </div>
            </>
          ) : null}

          {phase === "permission" ? (
            <>
              <div className="flex items-start gap-2.5 rounded-[10px] border border-warn/30 bg-warn/[0.08] px-3 py-3 text-[11.5px] leading-relaxed text-fg/90">
                <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warn" />
                <span>
                  Android necesita permiso para instalar apps desconocidas: actívalo
                  para WATATRADING en la pantalla que se abrió, vuelve aquí y pulsa
                  «Instalar».
                </span>
              </div>
              <div className="flex items-center justify-end gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="max-lg:h-9"
                  onClick={() => onOpenChange(false)}
                >
                  Cancelar
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  className="max-lg:h-9"
                  onClick={onInstall}
                >
                  <Download className="h-3.5 w-3.5" />
                  Ya lo permití: instalar
                </Button>
              </div>
            </>
          ) : null}

          {phase === "error" ? (
            <>
              <div
                role="alert"
                className="flex items-start gap-2 rounded-[10px] border border-down/30 bg-down/10 px-3 py-2 text-[11.5px] leading-relaxed text-down"
              >
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{error ?? "No se pudo actualizar. Inténtalo de nuevo."}</span>
              </div>
              <div className="flex items-center justify-end gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="max-lg:h-9"
                  onClick={() => onOpenChange(false)}
                >
                  Cerrar
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  className="max-lg:h-9"
                  onClick={onInstall}
                >
                  <Download className="h-3.5 w-3.5" />
                  Reintentar
                </Button>
              </div>
            </>
          ) : null}
        </div>
      </section>
    </div>
  );
}
