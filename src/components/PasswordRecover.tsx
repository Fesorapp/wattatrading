import * as React from "react";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  KeyRound,
  Loader2,
  Mail,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import {
  errorMessage,
  MSG_RESET_CODE_INVALID,
  MSG_RESET_EMAIL_SENT,
  MSG_WEAK_PASSWORD,
  normalizeEmail,
  normalizeResetCode,
  validateEmail,
  validateSignupPassword,
  type AccountUser,
} from "@/lib/accounts";

const INPUT_MOBILE = "max-lg:h-10 max-lg:text-[16px]";

type Step = "request" | "confirm";

export interface PasswordRecoverProps {
  /** Correo ya escrito en el formulario de login, si lo había. */
  initialEmail?: string;
  /** Código canjeado y contraseña cambiada: sesión iniciada. */
  onSignedIn: (user: AccountUser) => void;
  /** Volver al formulario de correo y contraseña. */
  onBack: () => void;
}

/**
 * «¿Olvidaste tu contraseña?»: pide el correo, Supabase envía un código
 * (plantilla «Reset Password» con `{{ .Token }}`; 6 a 10 dígitos según el Email
 * OTP Length del proyecto) y con ese código la app fija la contraseña nueva y
 * deja la sesión iniciada.
 */
export function PasswordRecover({
  initialEmail = "",
  onSignedIn,
  onBack,
}: PasswordRecoverProps): React.ReactElement {
  const [step, setStep] = React.useState<Step>("request");
  const [email, setEmail] = React.useState(initialEmail);
  const [code, setCode] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [repeat, setRepeat] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  const requestCode = async () => {
    if (busy) return;
    const cleanEmail = normalizeEmail(email);
    const emailError = validateEmail(cleanEmail);
    if (emailError) {
      setError(emailError);
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await api.accountRequestPasswordReset(cleanEmail);
      setEmail(cleanEmail);
      setNotice(MSG_RESET_EMAIL_SENT);
      setStep("confirm");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const resetPassword = async () => {
    if (busy) return;
    const cleanCode = normalizeResetCode(code);
    if (!cleanCode) {
      setError(MSG_RESET_CODE_INVALID);
      return;
    }
    const passwordError = validateSignupPassword(password);
    if (passwordError) {
      setError(passwordError ?? MSG_WEAK_PASSWORD);
      return;
    }
    if (password !== repeat) {
      setError("Las contraseñas no coinciden.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const user = await api.accountResetPassword(email, cleanCode, password);
      setPassword("");
      setRepeat("");
      setCode("");
      onSignedIn(user);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => {
            if (busy) return;
            if (step === "confirm") {
              setError(null);
              setNotice(null);
              setStep("request");
            } else {
              onBack();
            }
          }}
          disabled={busy}
          aria-label="Volver"
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] text-muted transition-colors hover:bg-white/[0.06] hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 disabled:opacity-40 max-lg:h-9 max-lg:w-9"
        >
          <ArrowLeft className="h-4 w-4" />
        </button>
        <div className="min-w-0 flex-1">
          <p className="text-[12.5px] font-semibold text-fg">Recuperar contraseña</p>
          <p className="text-[11px] text-muted">
            {step === "request"
              ? "Te enviaremos un código a tu correo."
              : `Escribe el código que llegó a ${email}.`}
          </p>
        </div>
      </div>

      {step === "request" ? (
        <form
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            void requestCode();
          }}
        >
          <label className="flex flex-col gap-1.5">
            <span className="text-[11px] font-medium text-muted">Correo electrónico</span>
            <Input
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="ana@example.com"
              autoComplete="email"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              inputMode="email"
              disabled={busy}
              className={INPUT_MOBILE}
            />
          </label>

          {error ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-[10px] border border-down/30 bg-down/10 px-3 py-2 text-[11.5px] leading-relaxed text-down"
            >
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{error}</span>
            </div>
          ) : null}

          <Button type="submit" variant="primary" className="w-full max-lg:h-10" disabled={busy}>
            {busy ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Mail className="h-3.5 w-3.5" />
            )}
            {busy ? "Enviando…" : "Enviar código"}
          </Button>

          <p className="text-[10.5px] leading-relaxed text-dim">
            Si no recuerdas el correo de tu cuenta, entra desde otro dispositivo que ya tenga la
            sesión abierta con un QR (Mostrar QR para entrar en el móvil).
          </p>
        </form>
      ) : (
        <>
          {notice ? (
            <div
              role="status"
              className="flex items-start gap-2 rounded-[10px] border border-up/25 bg-up/[0.07] px-3 py-2 text-[11.5px] leading-relaxed text-up"
            >
              <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{notice}</span>
            </div>
          ) : null}

          <form
            className="flex flex-col gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              void resetPassword();
            }}
          >
            <label className="flex flex-col gap-1.5">
              <span className="text-[11px] font-medium text-muted">Código del correo</span>
              <Input
                value={code}
                onChange={(event) => setCode(event.target.value.replace(/[^\d\s-]/g, ""))}
                placeholder="12345678"
                autoComplete="one-time-code"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                inputMode="numeric"
                maxLength={13}
                disabled={busy}
                className="text-center font-mono text-[18px] tracking-[0.22em] max-lg:h-10"
              />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-[11px] font-medium text-muted">Contraseña nueva</span>
              <Input
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="••••••••"
                autoComplete="new-password"
                disabled={busy}
                className={INPUT_MOBILE}
              />
              <span className="text-[10.5px] leading-relaxed text-dim">Mínimo 6 caracteres.</span>
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-[11px] font-medium text-muted">Repite la contraseña</span>
              <Input
                type="password"
                value={repeat}
                onChange={(event) => setRepeat(event.target.value)}
                placeholder="••••••••"
                autoComplete="new-password"
                disabled={busy}
                className={INPUT_MOBILE}
              />
            </label>

            {error ? (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-[10px] border border-down/30 bg-down/10 px-3 py-2 text-[11.5px] leading-relaxed text-down"
              >
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{error}</span>
              </div>
            ) : null}

            <Button type="submit" variant="primary" className="w-full max-lg:h-10" disabled={busy}>
              {busy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <ShieldCheck className="h-3.5 w-3.5" />
              )}
              {busy ? "Cambiando contraseña…" : "Cambiar contraseña y entrar"}
            </Button>
          </form>

          <Button
            type="button"
            variant="outline"
            size="sm"
            className="w-full max-lg:h-9"
            onClick={() => void requestCode()}
            disabled={busy}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Enviar otro código
          </Button>

          <p className="text-[10.5px] leading-relaxed text-dim">
            <KeyRound className="mr-1 inline h-3 w-3 align-[-2px]" />
            El código caduca en 1 hora y sirve una sola vez. Si no llega en unos minutos, revisa la
            carpeta de spam.
          </p>
        </>
      )}
    </div>
  );
}
