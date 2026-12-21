import * as React from "react";
import { AlertTriangle, ArrowLeft, CheckCircle2, Loader2, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import {
  errorMessage,
  MSG_WEAK_PASSWORD,
  validateSignupPassword,
} from "@/lib/accounts";

const INPUT_MOBILE = "max-lg:h-10 max-lg:text-[16px]";

export interface PasswordChangeProps {
  /** Volver a la vista de cuenta. */
  onClose: () => void;
}

/**
 * Cambia la contraseña con la sesión ya iniciada. No pide la contraseña actual:
 * la sesión está verificada y así sirve también para quien entró por QR y no
 * recuerda la clave vieja.
 */
export function PasswordChange({ onClose }: PasswordChangeProps): React.ReactElement {
  const [password, setPassword] = React.useState("");
  const [repeat, setRepeat] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [done, setDone] = React.useState(false);

  const submit = async () => {
    if (busy) return;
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
      await api.accountChangePassword(password);
      setPassword("");
      setRepeat("");
      setDone(true);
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
          onClick={onClose}
          disabled={busy}
          aria-label="Volver"
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] text-muted transition-colors hover:bg-white/[0.06] hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 disabled:opacity-40 max-lg:h-9 max-lg:w-9"
        >
          <ArrowLeft className="h-4 w-4" />
        </button>
        <div className="min-w-0 flex-1">
          <p className="text-[12.5px] font-semibold text-fg">Cambiar contraseña</p>
          <p className="text-[11px] text-muted">Elige una contraseña nueva para tu cuenta.</p>
        </div>
      </div>

      {done ? (
        <div className="flex flex-col items-center gap-3 py-3 text-center">
          <span className="flex h-11 w-11 items-center justify-center rounded-full border border-up/30 bg-up/10 text-up">
            <CheckCircle2 className="h-5 w-5" />
          </span>
          <div className="flex flex-col gap-1">
            <p role="status" className="text-[12.5px] font-semibold text-fg">
              Contraseña actualizada.
            </p>
            <p className="text-[11.5px] leading-relaxed text-muted">
              Usa la contraseña nueva la próxima vez que inicies sesión.
            </p>
          </div>
          <Button type="button" variant="primary" size="sm" className="max-lg:h-9" onClick={onClose}>
            Listo
          </Button>
        </div>
      ) : (
        <form
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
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
            {busy ? "Guardando…" : "Guardar contraseña"}
          </Button>

          <p className="text-[10.5px] leading-relaxed text-dim">
            Tu sesión actual ya está verificada, así que no hace falta la contraseña anterior.
          </p>
        </form>
      )}
    </div>
  );
}
