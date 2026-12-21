import * as React from "react";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Loader2,
  QrCode,
  ScanLine,
  ShieldCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { QrScanner } from "@/components/QrScanner";
import { api } from "@/lib/api";
import {
  errorMessage,
  formatLinkCode,
  MSG_LINK_INVALID,
  normalizeLinkCode,
  type AccountUser,
} from "@/lib/accounts";

type Step = "input" | "confirm" | "done";

export interface DeviceLinkApproveProps {
  /** Cuenta con la que se iniciará sesión en el otro dispositivo. */
  user: AccountUser;
  /** Volver a la vista de cuenta. */
  onClose: () => void;
}

/**
 * Dispositivo CON sesión: lee el QR del otro dispositivo con la cámara (o acepta
 * el código escrito) y aprueba la vinculación con la cuenta actual.
 */
export function DeviceLinkApprove({
  user,
  onClose,
}: DeviceLinkApproveProps): React.ReactElement {
  const [step, setStep] = React.useState<Step>("input");
  const [code, setCode] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  const accept = (clean: string) => {
    setError(null);
    setCode(formatLinkCode(clean));
    setStep("confirm");
  };

  const submitCode = () => {
    const clean = normalizeLinkCode(code);
    if (!clean) {
      setError(MSG_LINK_INVALID);
      return;
    }
    setError(null);
    setCode(formatLinkCode(clean));
    setStep("confirm");
  };

  const confirm = async () => {
    if (busy) return;
    const clean = normalizeLinkCode(code);
    if (!clean) {
      setError(MSG_LINK_INVALID);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.accountLinkApprove(clean);
      setStep("done");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const backToInput = () => {
    setError(null);
    setCode("");
    setStep("input");
  };

  const displayName = user.username ? user.username : user.email;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={step === "confirm" ? backToInput : onClose}
          disabled={busy}
          aria-label={step === "confirm" ? "Volver al código" : "Volver"}
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] text-muted transition-colors hover:bg-white/[0.06] hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 disabled:opacity-40 max-lg:h-9 max-lg:w-9"
        >
          <ArrowLeft className="h-4 w-4" />
        </button>
        <div className="min-w-0 flex-1">
          <p className="text-[12.5px] font-semibold text-fg">
            {step === "done" ? "Dispositivo vinculado" : "Vincular otro dispositivo"}
          </p>
          <p className="text-[11px] text-muted">
            {step === "done"
              ? "El otro dispositivo ya puede entrar con tu cuenta."
              : `Iniciará sesión como ${displayName}.`}
          </p>
        </div>
      </div>

      {step === "input" ? (
        <>
          <QrScanner active={step === "input"} onCode={accept} />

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
              <span className="sr-only">Código del otro dispositivo</span>
              <Input
                value={code}
                onChange={(event) => setCode(event.target.value.toUpperCase())}
                placeholder="ABCDE-FGHJK"
                autoComplete="off"
                autoCapitalize="characters"
                autoCorrect="off"
                spellCheck={false}
                maxLength={12}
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
              <ScanLine className="h-3.5 w-3.5" />
              Continuar
            </Button>
          </form>

          {error ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-[10px] border border-down/30 bg-down/10 px-3 py-2 text-[11.5px] leading-relaxed text-down"
            >
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{error}</span>
            </div>
          ) : null}

          <p className="text-[10.5px] leading-relaxed text-dim">
            Solo vincula un código que aparezca en tu propio dispositivo. El código caduca a los
            2 minutos y sirve una sola vez.
          </p>
        </>
      ) : null}

      {step === "confirm" ? (
        <>
          <div className="flex items-center gap-3 rounded-[10px] border border-line bg-panel-2/60 p-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[9px] border border-brand/30 bg-brand/10 text-brand">
              <QrCode className="h-4 w-4" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-mono text-[17px] font-semibold tracking-[0.14em] text-fg">
                {code}
              </p>
              <p className="text-[11px] text-muted">Código de vinculación</p>
            </div>
          </div>

          <p className="text-[11.5px] leading-relaxed text-fg/85">
            El otro dispositivo iniciará sesión como{" "}
            <span className="font-semibold text-fg">{displayName}</span> y sincronizará tu cartera,
            listas, gráficos e indicadores.
          </p>

          {error ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-[10px] border border-down/30 bg-down/10 px-3 py-2 text-[11.5px] leading-relaxed text-down"
            >
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{error}</span>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="max-lg:h-9"
              onClick={backToInput}
              disabled={busy}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              className="max-lg:h-9"
              onClick={() => void confirm()}
              disabled={busy}
            >
              {busy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <ShieldCheck className="h-3.5 w-3.5" />
              )}
              {busy ? "Vinculando…" : "Vincular dispositivo"}
            </Button>
          </div>

          <p className="text-[10.5px] leading-relaxed text-dim">
            Si el código ha caducado, vuelve atrás y genera uno nuevo en el otro dispositivo.
          </p>
        </>
      ) : null}

      {step === "done" ? (
        <div className="flex flex-col items-center gap-3 py-3 text-center">
          <span className="flex h-11 w-11 items-center justify-center rounded-full border border-up/30 bg-up/10 text-up">
            <CheckCircle2 className="h-5 w-5" />
          </span>
          <div className="flex flex-col gap-1">
            <p role="status" className="text-[12.5px] font-semibold text-fg">
              Dispositivo vinculado.
            </p>
            <p className="text-[11.5px] leading-relaxed text-muted">
              El otro dispositivo ya está iniciando sesión como {displayName}. Sus datos se
              sincronizarán automáticamente.
            </p>
          </div>
          <Button
            type="button"
            variant="primary"
            size="sm"
            className="max-lg:h-9"
            onClick={onClose}
          >
            Listo
          </Button>
        </div>
      ) : null}
    </div>
  );
}
