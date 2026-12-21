import * as React from "react";
import { AlertTriangle, ArrowLeft, Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { QrSvg } from "@/components/QrSvg";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/accounts";
import { cn } from "@/lib/utils";

const TICK_MS = 500;

type Phase = "loading" | "ready" | "expired" | "error";

export interface DeviceLinkShowQrProps {
  /** Volver a la vista de cuenta. */
  onClose: () => void;
}

/**
 * Dispositivo CON sesión: genera un código, lo aprueba con su propia sesión y
 * muestra el QR para que el otro dispositivo (sin sesión) lo escanee y entre.
 * La sesión de este dispositivo no cambia.
 */
export function DeviceLinkShowQr({ onClose }: DeviceLinkShowQrProps): React.ReactElement {
  const [phase, setPhase] = React.useState<Phase>("loading");
  const [code, setCode] = React.useState<string | null>(null);
  const [expiresAtMs, setExpiresAtMs] = React.useState<number | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [now, setNow] = React.useState(() => Date.now());
  const runIdRef = React.useRef(0);

  const start = React.useCallback(async () => {
    const runId = ++runIdRef.current;
    setPhase("loading");
    setError(null);
    try {
      const result = await api.accountLinkStart();
      // La aprobación la hace la propia sesión: el código queda listo para que
      // el móvil lo canjee al escanearlo.
      await api.accountLinkApprove(result.code);
      if (runIdRef.current !== runId) return;
      setCode(result.code);
      setExpiresAtMs(Date.parse(result.expiresAt));
      setNow(Date.now());
      setPhase("ready");
    } catch (err) {
      if (runIdRef.current !== runId) return;
      setError(errorMessage(err));
      setPhase("error");
    }
  }, []);

  React.useEffect(() => {
    void start();
    return () => {
      runIdRef.current++;
    };
  }, [start]);

  React.useEffect(() => {
    if (phase !== "ready" || expiresAtMs == null) return;
    const timer = window.setInterval(() => setNow(Date.now()), TICK_MS);
    return () => window.clearInterval(timer);
  }, [phase, expiresAtMs]);

  React.useEffect(() => {
    if (phase === "ready" && expiresAtMs != null && now >= expiresAtMs) {
      runIdRef.current++;
      setPhase("expired");
    }
  }, [phase, expiresAtMs, now]);

  const remainingMs = expiresAtMs != null ? Math.max(0, expiresAtMs - now) : 0;
  const remainingSecs = Math.ceil(remainingMs / 1000);
  const countdown = `${Math.floor(remainingSecs / 60)}:${String(remainingSecs % 60).padStart(2, "0")}`;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onClose}
          aria-label="Volver"
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] text-muted transition-colors hover:bg-white/[0.06] hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 max-lg:h-9 max-lg:w-9"
        >
          <ArrowLeft className="h-4 w-4" />
        </button>
        <div className="min-w-0 flex-1">
          <p className="text-[12.5px] font-semibold text-fg">Mostrar QR para entrar en el móvil</p>
          <p className="text-[11px] text-muted">
            El móvil entrará con tu cuenta sin escribir la contraseña.
          </p>
        </div>
      </div>

      {phase === "loading" ? (
        <div className="flex items-center justify-center gap-2 py-10 text-[12px] text-muted">
          <Loader2 className="h-4 w-4 animate-spin text-brand" />
          Generando QR…
        </div>
      ) : phase === "error" ? (
        <div className="flex flex-col gap-2">
          <div
            role="alert"
            className="flex items-start gap-2 rounded-[10px] border border-down/30 bg-down/10 px-3 py-2 text-[11.5px] leading-relaxed text-down"
          >
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{error ?? "No se pudo generar el QR."}</span>
          </div>
          <Button
            type="button"
            variant="primary"
            size="sm"
            className="max-lg:h-9 w-full"
            onClick={() => void start()}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Reintentar
          </Button>
        </div>
      ) : phase === "expired" ? (
        <div className="flex flex-col items-center gap-3 py-4 text-center">
          <p className="text-[12px] text-fg">El QR ha caducado.</p>
          <p className="text-[11px] text-muted">Genera uno nuevo y vuelve a escanearlo desde el móvil.</p>
          <Button
            type="button"
            variant="primary"
            size="sm"
            className="max-lg:h-9"
            onClick={() => void start()}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Generar QR nuevo
          </Button>
        </div>
      ) : code ? (
        <>
          <div className="mx-auto rounded-[14px] border border-line bg-white p-2.5 shadow-[0_16px_40px_-18px_rgba(0,0,0,0.8)]">
            <QrSvg text={code} size={196} className="block rounded-[6px]" />
          </div>

          <div className="text-center">
            <p className="text-[11px] text-muted">O escribe este código en el móvil:</p>
            <p className="mt-1 select-all font-mono text-[20px] font-semibold tracking-[0.14em] text-fg">
              {code}
            </p>
          </div>

          <div
            role="status"
            className="flex items-center justify-center gap-1.5 text-[11px] text-muted"
          >
            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-brand" />
            <span>Esperando a que el móvil lo escanee · caduca en</span>
            <span
              className={cn(
                "font-mono tabular-nums",
                remainingSecs <= 20 && "font-semibold text-down",
              )}
            >
              {countdown}
            </span>
          </div>

          <p className="text-center text-[10.5px] leading-relaxed text-dim">
            En el móvil: WATATRADING → Cuenta y sincronización → Escanear QR del PC → apunta al
            QR o escribe el código. Tu sesión en este PC no cambia.
          </p>

          <Button
            type="button"
            variant="outline"
            size="sm"
            className="max-lg:h-9 w-full"
            onClick={() => void start()}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Generar otro QR
          </Button>
        </>
      ) : null}
    </div>
  );
}
