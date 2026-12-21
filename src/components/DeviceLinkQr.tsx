import * as React from "react";
import { AlertTriangle, ArrowLeft, Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { QrSvg } from "@/components/QrSvg";
import { api } from "@/lib/api";
import { errorMessage, type AccountUser } from "@/lib/accounts";
import { cn } from "@/lib/utils";

const POLL_INTERVAL_MS = 1500;
const TICK_MS = 500;

type Phase = "loading" | "ready" | "expired" | "error";

export interface DeviceLinkQrProps {
  /** El otro dispositivo aprobó el código: ya hay sesión guardada en este. */
  onSignedIn: (user: AccountUser) => void;
  /** Volver al formulario de correo y contraseña. */
  onBack: () => void;
}

/**
 * Dispositivo SIN sesión: muestra un QR (y el código debajo) y consulta cada
 * pocos segundos si el dispositivo con sesión ya lo aprobó. Caduca a los 120 s.
 */
export function DeviceLinkQr({ onSignedIn, onBack }: DeviceLinkQrProps): React.ReactElement {
  const [phase, setPhase] = React.useState<Phase>("loading");
  const [code, setCode] = React.useState<string | null>(null);
  const [expiresAtMs, setExpiresAtMs] = React.useState<number | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [now, setNow] = React.useState(() => Date.now());
  const runIdRef = React.useRef(0);
  const onSignedInRef = React.useRef(onSignedIn);
  onSignedInRef.current = onSignedIn;

  const start = React.useCallback(async () => {
    const runId = ++runIdRef.current;
    setPhase("loading");
    setError(null);
    try {
      const result = await api.accountLinkStart();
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

  React.useEffect(() => {
    if (phase !== "ready" || !code) return;
    let cancelled = false;
    let timer: number | null = null;
    const tick = async () => {
      if (cancelled) return;
      try {
        const outcome = await api.accountLinkPoll(code);
        if (cancelled) return;
        if (outcome.status === "session") {
          cancelled = true;
          onSignedInRef.current(outcome.user);
          return;
        }
        if (outcome.status === "expired") {
          cancelled = true;
          setPhase("expired");
          return;
        }
      } catch {
        // Fallo puntual de red: se reintenta en el siguiente ciclo.
      }
      if (!cancelled) timer = window.setTimeout(() => void tick(), POLL_INTERVAL_MS);
    };
    timer = window.setTimeout(() => void tick(), 1200);
    return () => {
      cancelled = true;
      if (timer != null) window.clearTimeout(timer);
    };
  }, [phase, code]);

  const remainingMs = expiresAtMs != null ? Math.max(0, expiresAtMs - now) : 0;
  const remainingSecs = Math.ceil(remainingMs / 1000);
  const countdown = `${Math.floor(remainingSecs / 60)}:${String(remainingSecs % 60).padStart(2, "0")}`;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onBack}
          aria-label="Volver"
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] text-muted transition-colors hover:bg-white/[0.06] hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 max-lg:h-9 max-lg:w-9"
        >
          <ArrowLeft className="h-4 w-4" />
        </button>
        <div className="min-w-0 flex-1">
          <p className="text-[12.5px] font-semibold text-fg">Iniciar sesión con QR</p>
          <p className="text-[11px] text-muted">
            Escanea o escribe el código desde el dispositivo donde ya tienes sesión.
          </p>
        </div>
      </div>

      {phase === "loading" ? (
        <div className="flex items-center justify-center gap-2 py-10 text-[12px] text-muted">
          <Loader2 className="h-4 w-4 animate-spin text-brand" />
          Generando código…
        </div>
      ) : phase === "error" ? (
        <div className="flex flex-col gap-2">
          <div
            role="alert"
            className="flex items-start gap-2 rounded-[10px] border border-down/30 bg-down/10 px-3 py-2 text-[11.5px] leading-relaxed text-down"
          >
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{error ?? "No se pudo generar el código."}</span>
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
          <p className="text-[12px] text-fg">El código ha caducado.</p>
          <p className="text-[11px] text-muted">Genera uno nuevo y vuelve a escanearlo.</p>
          <Button
            type="button"
            variant="primary"
            size="sm"
            className="max-lg:h-9"
            onClick={() => void start()}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Generar código nuevo
          </Button>
        </div>
      ) : code ? (
        <>
          <div className="mx-auto rounded-[14px] border border-line bg-white p-2.5 shadow-[0_16px_40px_-18px_rgba(0,0,0,0.8)]">
            <QrSvg text={code} size={196} className="block rounded-[6px]" />
          </div>

          <div className="text-center">
            <p className="text-[11px] text-muted">O escribe este código en el otro dispositivo:</p>
            <p className="mt-1 select-all font-mono text-[20px] font-semibold tracking-[0.14em] text-fg">
              {code}
            </p>
          </div>

          <div
            role="status"
            className="flex items-center justify-center gap-1.5 text-[11px] text-muted"
          >
            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-brand" />
            <span>Esperando aprobación · caduca en</span>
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
            En el otro dispositivo: Cuenta y sincronización → Vincular otro dispositivo → escanea
            este QR o escribe el código.
          </p>

          <Button
            type="button"
            variant="outline"
            size="sm"
            className="max-lg:h-9 w-full"
            onClick={() => void start()}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Generar otro código
          </Button>
        </>
      ) : null}
    </div>
  );
}
