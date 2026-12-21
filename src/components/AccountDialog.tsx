import * as React from "react";
import {
  AlertTriangle,
  Check,
  CloudOff,
  Download,
  KeyRound,
  Loader2,
  LogIn,
  LogOut,
  MonitorSmartphone,
  QrCode,
  RefreshCw,
  ScanLine,
  ShieldAlert,
  Smartphone,
  Trash2,
  UserRound,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { DeviceLinkApprove } from "@/components/DeviceLinkApprove";
import { DeviceLinkQr } from "@/components/DeviceLinkQr";
import { DeviceLinkScan } from "@/components/DeviceLinkScan";
import { DeviceLinkShowQr } from "@/components/DeviceLinkShowQr";
import { PasswordChange } from "@/components/PasswordChange";
import { PasswordRecover } from "@/components/PasswordRecover";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import {
  errorMessage,
  MSG_PASSWORD_REQUIRED,
  normalizeEmail,
  normalizeUsername,
  validateEmail,
  validateSignupPassword,
  validateUsername,
  type AccountStatus,
  type AccountUser,
} from "@/lib/accounts";
import { formatTime } from "@/lib/format";
import type { SyncStatus } from "@/lib/sync";
import type { UpdateCheckResult } from "@/lib/useAppUpdate";
import { cn } from "@/lib/utils";

export interface AccountDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** `null` mientras se comprueba el estado de la cuenta al abrir. */
  status: AccountStatus | null;
  syncStatus: SyncStatus;
  lastSyncedAt: number | null;
  syncError: string | null;
  onSignedIn: (user: AccountUser) => void;
  onSignedOut: () => Promise<void> | void;
  onSyncNow: () => Promise<void> | void;
  onDeleteCloudData: () => Promise<void>;
  /** Versión instalada de la app (fila inferior). */
  appVersion?: string | null;
  /** Última versión publicada si hay actualización disponible. */
  updateVersion?: string | null;
  /** Comprueba actualizaciones a petición del usuario. */
  onCheckUpdate?: () => Promise<UpdateCheckResult>;
  /** Abre el diálogo de actualización. */
  onOpenUpdate?: () => void;
}

type AuthMode = "signin" | "signup";
type DialogView =
  | "home"
  | "qr"
  | "link"
  | "showqr"
  | "scan"
  | "recover"
  | "change-password";

const INPUT_MOBILE = "max-lg:h-10 max-lg:text-[16px]";

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-[11px] font-medium text-muted">{label}</span>
      {children}
      {hint ? <span className="text-[10.5px] leading-relaxed text-dim">{hint}</span> : null}
    </label>
  );
}

export function AccountDialog({
  open,
  onOpenChange,
  status,
  syncStatus,
  lastSyncedAt,
  syncError,
  onSignedIn,
  onSignedOut,
  onSyncNow,
  onDeleteCloudData,
  appVersion,
  updateVersion,
  onCheckUpdate,
  onOpenUpdate,
}: AccountDialogProps): React.ReactElement | null {
  const [mode, setMode] = React.useState<AuthMode>("signin");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [username, setUsername] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [signingOut, setSigningOut] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = React.useState(false);
  const [deleting, setDeleting] = React.useState(false);
  const [deletedNotice, setDeletedNotice] = React.useState<string | null>(null);
  const [view, setView] = React.useState<DialogView>("home");
  const [checkingUpdate, setCheckingUpdate] = React.useState(false);
  const [updateCheckMessage, setUpdateCheckMessage] = React.useState<string | null>(null);
  const [updateCheckFailed, setUpdateCheckFailed] = React.useState(false);

  const resetTransient = React.useCallback(() => {
    setView("home");
    setMode("signin");
    setPassword("");
    setError(null);
    setNotice(null);
    setConfirmDelete(false);
    setDeleting(false);
    setDeletedNotice(null);
    setCheckingUpdate(false);
    setUpdateCheckMessage(null);
    setUpdateCheckFailed(false);
  }, []);

  React.useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || busy || signingOut || deleting) return;
      if (view !== "home") {
        resetTransient();
        return;
      }
      resetTransient();
      onOpenChange(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onOpenChange, busy, signingOut, deleting, resetTransient, view]);

  // Si la sesión desaparece mientras se está en una vista de cuenta, volver al inicio.
  React.useEffect(() => {
    if (!open) return;
    const needsSession =
      view === "link" || view === "showqr" || view === "change-password";
    if (needsSession && !(status?.configured && status?.signedIn)) setView("home");
  }, [open, view, status]);

  if (!open) return null;

  const requestClose = () => {
    if (busy || signingOut || deleting) return;
    resetTransient();
    onOpenChange(false);
  };

  const configured = status?.configured === true;
  const signedIn = configured && status?.signedIn === true && status.user != null;
  const user = signedIn ? status.user : null;
  const disabled = busy || !configured;

  const switchMode = (next: AuthMode) => {
    if (busy || next === mode) return;
    setMode(next);
    setError(null);
    setNotice(null);
  };

  const handleSubmit = async () => {
    if (disabled) return;
    setNotice(null);
    const cleanEmail = normalizeEmail(email);
    const emailError = validateEmail(cleanEmail);
    if (mode === "signin") {
      if (emailError) {
        setError(emailError);
        return;
      }
      if (!password) {
        setError(MSG_PASSWORD_REQUIRED);
        return;
      }
      setBusy(true);
      setError(null);
      try {
        const signedUser = await api.accountSignIn(cleanEmail, password);
        setPassword("");
        onSignedIn(signedUser);
      } catch (err) {
        setError(errorMessage(err));
      } finally {
        setBusy(false);
      }
      return;
    }
    const usernameError = validateUsername(username);
    if (usernameError) {
      setError(usernameError);
      return;
    }
    if (emailError) {
      setError(emailError);
      return;
    }
    const passwordError = validateSignupPassword(password);
    if (passwordError) {
      setError(passwordError);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const outcome = await api.accountSignUp(
        cleanEmail,
        password,
        normalizeUsername(username),
      );
      if (outcome.state === "signed_in") {
        setPassword("");
        setUsername("");
        onSignedIn(outcome.user);
      } else {
        setMode("signin");
        setEmail(outcome.email);
        setPassword("");
        setUsername("");
        setNotice(
          `Te hemos enviado un correo a ${outcome.email} para confirmar tu cuenta. Confírmalo y después inicia sesión.`,
        );
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    setError(null);
    try {
      await onSignedOut();
      setMode("signin");
      setView("home");
      setConfirmDelete(false);
      setDeletedNotice(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSigningOut(false);
    }
  };

  const handleSyncNow = async () => {
    if (syncStatus === "syncing") return;
    await onSyncNow();
  };

  const handleDelete = async () => {
    if (deleting) return;
    setDeleting(true);
    setError(null);
    try {
      await onDeleteCloudData();
      setConfirmDelete(false);
      setDeletedNotice(
        "Copia en la nube eliminada. La próxima sincronización volverá a subir el estado de este dispositivo.",
      );
    } catch (err) {
      setError(errorMessage(err));
      setConfirmDelete(false);
    } finally {
      setDeleting(false);
    }
  };

  const displayName = user ? (user.username ? user.username : user.email) : "";
  const initial = displayName.slice(0, 1).toUpperCase() || "?";

  const handleCheckUpdate = async () => {
    if (checkingUpdate || !onCheckUpdate) return;
    setCheckingUpdate(true);
    setUpdateCheckMessage(null);
    setUpdateCheckFailed(false);
    try {
      const result = await onCheckUpdate();
      if (!result.ok) {
        setUpdateCheckFailed(true);
        setUpdateCheckMessage(
          result.error ?? "No se pudo comprobar la actualización.",
        );
      } else if (!result.available) {
        setUpdateCheckMessage("Estás al día.");
      }
    } finally {
      setCheckingUpdate(false);
    }
  };

  let syncTone = "text-muted";
  let syncIcon: React.ReactNode = <CloudOff className="h-3.5 w-3.5 shrink-0" />;
  let syncLabel = "Listo para sincronizar";
  if (syncStatus === "syncing") {
    syncTone = "text-muted";
    syncIcon = <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-brand" />;
    syncLabel = "Sincronizando…";
  } else if (syncStatus === "error") {
    syncTone = "text-down";
    syncIcon = <AlertTriangle className="h-3.5 w-3.5 shrink-0" />;
    syncLabel = syncError ?? "No se pudo sincronizar.";
  } else if (syncStatus === "synced") {
    syncTone = "text-up";
    syncIcon = <Check className="h-3.5 w-3.5 shrink-0" />;
    syncLabel = lastSyncedAt
      ? `Sincronizado · ${formatTime(lastSyncedAt)}`
      : "Sincronizado";
  }

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center p-4">
      <button
        type="button"
        aria-label="Cerrar cuenta"
        tabIndex={-1}
        onClick={requestClose}
        className="absolute inset-0 cursor-default bg-black/60 backdrop-blur-[2px]"
      />
      <section
        role="dialog"
        aria-modal="true"
        aria-label="Cuenta y sincronización"
        className="relative flex max-h-[calc(100dvh-2rem)] w-full max-w-[430px] flex-col overflow-hidden rounded-[14px] border border-line bg-panel shadow-[0_30px_80px_-20px_rgba(0,0,0,0.85)] max-sm:max-h-[calc(100dvh-1.5rem)]"
      >
        <header className="flex shrink-0 items-center gap-2.5 border-b border-line px-4 py-3 max-lg:px-3">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] border border-brand/30 bg-brand/10 text-brand">
            <UserRound className="h-4 w-4" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="text-[13px] font-semibold text-fg">Cuenta y sincronización</h2>
            <p className="text-[11px] text-muted">
              Tu cartera, listas, indicadores y dibujos en Windows y Android.
            </p>
          </div>
          <button
            type="button"
            onClick={requestClose}
            disabled={busy || signingOut || deleting}
            aria-label="Cerrar"
            className="inline-flex h-7 w-7 items-center justify-center rounded-[8px] text-muted transition-colors hover:bg-white/[0.06] hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 disabled:opacity-40 max-lg:h-9 max-lg:w-9"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4 max-lg:p-3">
          {status == null ? (
            <div className="flex items-center gap-2 py-6 text-[12px] text-muted">
              <Loader2 className="h-4 w-4 animate-spin text-brand" />
              Comprobando tu cuenta…
            </div>
          ) : !configured ? (
            <div className="flex flex-col gap-2 rounded-[10px] border border-line bg-panel-2/60 p-3">
              <div className="flex items-center gap-2">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] border border-line bg-white/[0.03] text-muted">
                  <CloudOff className="h-4 w-4" />
                </span>
                <p className="text-[12px] font-medium text-fg">
                  Cuentas en la nube no configuradas
                </p>
              </div>
              <p className="text-[11.5px] leading-relaxed text-muted">
                Las cuentas y la sincronización entre Windows y Android necesitan un
                proyecto Supabase. Añade la URL del proyecto y la clave pública{" "}
                <code className="rounded bg-white/[0.06] px-1 py-0.5 text-[10.5px] text-fg/85">
                  anon
                </code>{" "}
                en{" "}
                <code className="rounded bg-white/[0.06] px-1 py-0.5 text-[10.5px] text-fg/85">
                  src-tauri/supabase.json
                </code>{" "}
                y vuelve a abrir la app. Mientras tanto, todo funciona en local como siempre.
              </p>
            </div>
          ) : user ? (
            view === "link" ? (
              <DeviceLinkApprove user={user} onClose={() => setView("home")} />
            ) : view === "showqr" ? (
              <DeviceLinkShowQr onClose={() => setView("home")} />
            ) : view === "change-password" ? (
              <PasswordChange onClose={() => setView("home")} />
            ) : (
            <>
              <div className="flex items-center gap-3 rounded-[10px] border border-line bg-panel-2/60 p-3">
                <span
                  aria-hidden="true"
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-brand/35 bg-brand/15 text-[17px] font-semibold text-brand"
                >
                  {initial}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-semibold text-fg">
                    {user.username ? user.username : user.email}
                  </p>
                  <p className="truncate text-[11.5px] text-muted">{user.email}</p>
                </div>
              </div>

              <div className="flex items-center gap-2 rounded-[10px] border border-line bg-panel-2/40 px-3 py-2.5">
                <span className={cn("flex items-center", syncTone)}>{syncIcon}</span>
                <span className={cn("min-w-0 flex-1 break-words text-[11.5px]", syncTone)}>
                  {syncLabel}
                </span>
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  className="max-lg:h-9 shrink-0"
                  onClick={() => void handleSyncNow()}
                  disabled={syncStatus === "syncing"}
                >
                  <RefreshCw
                    className={cn("h-3.5 w-3.5", syncStatus === "syncing" && "animate-spin")}
                  />
                  Sincronizar ahora
                </Button>
              </div>

              <p className="text-[10.5px] leading-relaxed text-dim">
                Se sincronizan la cartera y el diario, las listas de seguimiento, gráficos
                guardados, indicadores y scripts, dibujos, alertas, notas, contabilidad y
                ajustes. El activo, rango e intervalo seleccionados son de cada dispositivo.
              </p>

              <Button
                type="button"
                variant="outline"
                size="sm"
                className="max-lg:h-9 w-full"
                onClick={() => void handleSignOut()}
                disabled={signingOut || deleting}
              >
                {signingOut ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <LogOut className="h-3.5 w-3.5" />
                )}
                {signingOut ? "Cerrando sesión…" : "Cerrar sesión"}
              </Button>

              <Button
                type="button"
                variant="outline"
                size="sm"
                className="max-lg:h-9 w-full"
                onClick={() => setView("link")}
                disabled={signingOut || deleting}
              >
                <Smartphone className="h-3.5 w-3.5" />
                Vincular otro dispositivo
              </Button>
              <p className="-mt-1 text-[10.5px] leading-relaxed text-dim">
                En el otro dispositivo (Android o Windows), abre Cuenta y sincronización → Mostrar
                QR desde este dispositivo. Escanea su QR o escribe su código aquí para que entre
                sin contraseña.
              </p>

              <Button
                type="button"
                variant="outline"
                size="sm"
                className="max-lg:h-9 w-full"
                onClick={() => setView("showqr")}
                disabled={signingOut || deleting}
              >
                <MonitorSmartphone className="h-3.5 w-3.5" />
                Mostrar QR para entrar en el móvil
              </Button>
              <p className="-mt-1 text-[10.5px] leading-relaxed text-dim">
                Muestra el QR en esta pantalla y escanéalo desde el móvil (Cuenta y sincronización
                → Escanear QR del PC). Entra sin contraseña; tu sesión aquí no cambia.
              </p>

              <Button
                type="button"
                variant="outline"
                size="sm"
                className="max-lg:h-9 w-full"
                onClick={() => setView("change-password")}
                disabled={signingOut || deleting}
              >
                <KeyRound className="h-3.5 w-3.5" />
                Cambiar contraseña
              </Button>

              <div className="mt-1 flex flex-col gap-2 rounded-[10px] border border-down/25 bg-down/[0.05] p-3">
                <div className="flex items-center gap-2 text-[12px] font-medium text-fg">
                  <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-down" />
                  Borrar copia en la nube
                </div>
                <p className="text-[11px] leading-relaxed text-muted">
                  Elimina los datos guardados en la nube de tu cuenta. Tu cuenta y los datos
                  de este dispositivo no se borran; la próxima sincronización volverá a subir
                  el estado local.
                </p>
                {deletedNotice ? (
                  <p className="rounded-[8px] border border-up/25 bg-up/[0.07] px-2.5 py-2 text-[11px] text-up">
                    {deletedNotice}
                  </p>
                ) : null}
                {confirmDelete ? (
                  <div className="flex flex-col gap-2">
                    <p className="text-[11.5px] text-fg/85">
                      ¿Seguro? Se borrarán los datos de tu cuenta en la nube.
                    </p>
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="max-lg:h-9"
                        onClick={() => setConfirmDelete(false)}
                        disabled={deleting}
                      >
                        Cancelar
                      </Button>
                      <Button
                        type="button"
                        variant="danger"
                        size="sm"
                        className="max-lg:h-9"
                        onClick={() => void handleDelete()}
                        disabled={deleting}
                      >
                        {deleting ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Trash2 className="h-3.5 w-3.5" />
                        )}
                        {deleting ? "Borrando…" : "Sí, borrar copia en la nube"}
                      </Button>
                    </div>
                  </div>
                ) : (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="max-lg:h-9 self-start border-down/35 text-down hover:bg-down/10 hover:text-down"
                    onClick={() => {
                      setDeletedNotice(null);
                      setConfirmDelete(true);
                    }}
                    disabled={deleting}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Borrar copia en la nube
                  </Button>
                )}
              </div>
            </>
            )
          ) : view === "qr" ? (
            <DeviceLinkQr
              onSignedIn={(signedUser) => {
                setView("home");
                onSignedIn(signedUser);
              }}
              onBack={() => setView("home")}
            />
          ) : view === "scan" ? (
            <DeviceLinkScan
              onSignedIn={(signedUser) => {
                setView("home");
                onSignedIn(signedUser);
              }}
              onBack={() => setView("home")}
            />
          ) : view === "recover" ? (
            <PasswordRecover
              initialEmail={email}
              onSignedIn={(signedUser) => {
                setView("home");
                onSignedIn(signedUser);
              }}
              onBack={() => setView("home")}
            />
          ) : (
            <>
              <div
                role="tablist"
                aria-label="Acceso"
                className="grid grid-cols-2 gap-1 rounded-[10px] border border-line bg-panel-2/60 p-1"
              >
                {(
                  [
                    { id: "signin", label: "Iniciar sesión", icon: LogIn },
                    { id: "signup", label: "Crear cuenta", icon: UserRound },
                  ] as const
                ).map((tab) => {
                  const Icon = tab.icon;
                  const active = mode === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => switchMode(tab.id)}
                      className={cn(
                        "inline-flex h-8 items-center justify-center gap-1.5 rounded-[8px] text-[12px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 max-lg:h-9",
                        active
                          ? "bg-white/[0.09] text-fg shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]"
                          : "text-muted hover:text-fg",
                      )}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              <form
                className="flex flex-col gap-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  void handleSubmit();
                }}
              >
                {mode === "signup" ? (
                  <Field
                    label="Nombre de usuario"
                    hint="De 3 a 24 caracteres: letras, números, puntos, guiones y guiones bajos."
                  >
                    <Input
                      value={username}
                      onChange={(event) => setUsername(event.target.value)}
                      placeholder="ana_trader"
                      autoComplete="username"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      disabled={disabled}
                      className={INPUT_MOBILE}
                    />
                  </Field>
                ) : null}
                <Field label="Correo electrónico">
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
                    disabled={disabled}
                    className={INPUT_MOBILE}
                  />
                </Field>
                <Field
                  label="Contraseña"
                  hint={mode === "signup" ? "Mínimo 6 caracteres." : undefined}
                >
                  <Input
                    type="password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    placeholder="••••••••"
                    autoComplete={mode === "signup" ? "new-password" : "current-password"}
                    disabled={disabled}
                    className={INPUT_MOBILE}
                  />
                </Field>

                {notice ? (
                  <div
                    role="status"
                    className="flex items-start gap-2 rounded-[10px] border border-up/25 bg-up/[0.07] px-3 py-2 text-[11.5px] leading-relaxed text-up"
                  >
                    <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>{notice}</span>
                  </div>
                ) : null}
                {error ? (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-[10px] border border-down/30 bg-down/10 px-3 py-2 text-[11.5px] leading-relaxed text-down"
                  >
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>{error}</span>
                  </div>
                ) : null}

                <Button
                  type="submit"
                  variant="primary"
                  className="w-full max-lg:h-10"
                  disabled={disabled}
                >
                  {busy ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : mode === "signin" ? (
                    <LogIn className="h-3.5 w-3.5" />
                  ) : (
                    <UserRound className="h-3.5 w-3.5" />
                  )}
                  {busy
                    ? mode === "signin"
                      ? "Iniciando sesión…"
                      : "Creando cuenta…"
                    : mode === "signin"
                      ? "Iniciar sesión"
                      : "Crear cuenta"}
                </Button>
              </form>

              {mode === "signin" ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setError(null);
                      setNotice(null);
                      setView("recover");
                    }}
                    disabled={disabled}
                    className="self-end text-[11px] font-medium text-brand transition-colors hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 disabled:opacity-40"
                  >
                    ¿Olvidaste tu contraseña?
                  </button>
                  <div className="flex items-center gap-2 text-[10.5px] uppercase tracking-[0.14em] text-dim">
                    <span className="h-px flex-1 bg-line" />
                    o
                    <span className="h-px flex-1 bg-line" />
                  </div>
                  <Button
                    type="button"
                    variant="primary"
                    className="w-full max-lg:h-10"
                    onClick={() => setView("scan")}
                    disabled={disabled}
                  >
                    <ScanLine className="h-3.5 w-3.5" />
                    Escanear QR del PC
                  </Button>
                  <p className="-mt-1 text-[10.5px] leading-relaxed text-dim">
                    Si el PC ya tiene tu sesión, muestra el QR allí (Cuenta y sincronización →
                    Mostrar QR para entrar en el móvil) y escanéalo aquí.
                  </p>
                  <Button
                    type="button"
                    variant="outline"
                    className="w-full max-lg:h-10"
                    onClick={() => setView("qr")}
                    disabled={disabled}
                  >
                    <QrCode className="h-3.5 w-3.5" />
                    Mostrar QR desde este dispositivo
                  </Button>
                  <p className="-mt-1 text-[10.5px] leading-relaxed text-dim">
                    Este dispositivo muestra el QR; el otro, con la sesión abierta, lo aprueba
                    desde «Vincular otro dispositivo».
                  </p>
                </>
              ) : null}

              <p className="text-[10.5px] leading-relaxed text-dim">
                Al iniciar sesión, tus datos locales se combinan con los de tu cuenta (gana la
                edición más reciente de cada elemento). Sin conexión la app sigue funcionando
                en local y se sincroniza cuando vuelve la red.
              </p>
            </>
          )}

          {view === "home" ? (
            <div className="mt-auto flex flex-col gap-1.5 border-t border-line pt-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="num text-[10.5px] text-dim">
                  WATATRADING{appVersion ? ` ${appVersion}` : ""}
                </span>
                {updateVersion && onOpenUpdate ? (
                  <button
                    type="button"
                    onClick={onOpenUpdate}
                    className="inline-flex items-center gap-1.5 rounded-[8px] border border-[#22D3EE]/35 bg-[#22D3EE]/10 px-2 py-1 text-[10.5px] font-semibold text-[#8BE9FD] transition-colors hover:bg-[#22D3EE]/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 max-lg:px-2.5 max-lg:py-1.5 max-lg:text-[11.5px]"
                  >
                    <Download className="h-3 w-3" />
                    Nueva versión {updateVersion} · Actualizar
                  </button>
                ) : onCheckUpdate ? (
                  <button
                    type="button"
                    onClick={() => void handleCheckUpdate()}
                    disabled={checkingUpdate}
                    className="inline-flex items-center gap-1.5 rounded-[8px] px-1.5 py-1 text-[10.5px] text-muted transition-colors hover:bg-white/[0.06] hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 disabled:opacity-50 max-lg:text-[11.5px]"
                  >
                    {checkingUpdate ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <RefreshCw className="h-3 w-3" />
                    )}
                    {checkingUpdate ? "Buscando…" : "Buscar actualizaciones"}
                  </button>
                ) : null}
              </div>
              {updateCheckMessage ? (
                <p
                  role="status"
                  className={cn(
                    "text-[10.5px] leading-relaxed",
                    updateCheckFailed ? "text-down" : "text-up",
                  )}
                >
                  {updateCheckMessage}
                </p>
              ) : null}
            </div>
          ) : null}
        </div>
      </section>
    </div>
  );
}
