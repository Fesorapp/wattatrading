import * as React from "react";
import { AlertTriangle, ArrowLeft, Loader2, ScanLine } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { QrScanner } from "@/components/QrScanner";
import { api } from "@/lib/api";
import {
  errorMessage,
  MSG_LINK_INVALID,
  MSG_RESET_LINK_EXPIRED,
  MSG_RESET_NOT_PC_QR,
  normalizeLinkCode,
  type AccountUser,
} from "@/lib/accounts";

export interface DeviceLinkScanProps {
  /** El código del PC se canjeó: ya hay sesión guardada en este dispositivo. */
  onSignedIn: (user: AccountUser) => void;
  /** Volver al formulario de correo y contraseña. */
  onBack: () => void;
}

/**
 * Dispositivo SIN sesión: escanea el QR que muestra el PC con sesión (o escribe
 * su código) y canjea la sesión al instante.
 */
export function DeviceLinkScan({ onSignedIn, onBack }: DeviceLinkScanProps): React.ReactElement {
  const [code, setCode] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [scanning, setScanning] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const onSignedInRef = React.useRef(onSignedIn);
  onSignedInRef.current = onSignedIn;

  const redeem = async (clean: string) => {
    if (busy) return;
    setScanning(false);
    setBusy(true);
    setError(null);
    try {
      const outcome = await api.accountLinkPoll(clean);
      if (outcome.status === "session") {
        onSignedInRef.current(outcome.user);
        return;
      }
      setCode("");
      setError(outcome.status === "pending" ? MSG_RESET_NOT_PC_QR : MSG_RESET_LINK_EXPIRED);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleScanned = (clean: string) => {
    if (busy) return;
    void redeem(clean);
  };

  const submitCode = () => {
    if (busy) return;
    const clean = normalizeLinkCode(code);
    if (!clean) {
      setError(MSG_LINK_INVALID);
      return;
    }
    void redeem(clean);
  };

  const retry = () => {
    setError(null);
    setCode("");
    setScanning(true);
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onBack}
          disabled={busy}
          aria-label="Volver"
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] text-muted transition-colors hover:bg-white/[0.06] hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 disabled:opacity-40 max-lg:h-9 max-lg:w-9"
        >
          <ArrowLeft className="h-4 w-4" />
        </button>
        <div className="min-w-0 flex-1">
          <p className="text-[12.5px] font-semibold text-fg">Entrar con QR del PC</p>
          <p className="text-[11px] text-muted">
            Apunta la cámara al QR que muestra WATATRADING en el PC con tu sesión.
          </p>
        </div>
      </div>

      <QrScanner active={scanning && !busy} onCode={handleScanned} />

      <div className="flex items-center gap-2 text-[10.5px] uppercase tracking-[0.14em] text-dim">
        <span className="h-px flex-1 bg-line" />
        o escribe el código
        <span className="h-px flex-1 bg-line" />
      </div>

      <form
        className="flex items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          submitCode();
        }}
      >
        <label className="flex min-w-0 flex-1 flex-col gap-1.5">
          <span className="sr-only">Código del PC</span>
          <Input
            value={code}
            onChange={(event) => setCode(event.target.value.toUpperCase())}
            placeholder="ABCDE-FGHJK"
            autoComplete="off"
            autoCapitalize="characters"
            autoCorrect="off"
            spellCheck={false}
            maxLength={12}
            disabled={busy}
            className="text-center font-mono text-[16px] tracking-[0.12em] max-lg:h-10"
          />
        </label>
        <Button
          type="submit"
          variant="primary"
          size="sm"
          className="max-lg:h-10 h-9 shrink-0"
          disabled={busy}
        >
          {busy ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <ScanLine className="h-3.5 w-3.5" />
          )}
          {busy ? "Entrando…" : "Entrar"}
        </Button>
      </form>

      {error ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-[10px] border border-down/30 bg-down/10 px-3 py-2 text-[11.5px] leading-relaxed text-down"
        >
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <div className="min-w-0 flex-1">
            <span>{error}</span>
            <div className="mt-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="max-lg:h-9"
                onClick={retry}
                disabled={busy}
              >
                Reintentar
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      <p className="text-[10.5px] leading-relaxed text-dim">
        El QR se genera en el PC (Cuenta y sincronización → Mostrar QR para entrar en el móvil),
        caduca a los 2 minutos y sirve una sola vez.
      </p>
    </div>
  );
}
