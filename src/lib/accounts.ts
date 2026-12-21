/**
 * Cuentas de usuario (Supabase) — tipos y validaciones de cliente.
 * Contrato completo en docs/ACCOUNTS.md. Las llamadas IPC viven en `api`
 * (src/lib/api.ts) y la sincronización en src/lib/sync.ts.
 */

export interface AccountUser {
  id: string;
  email: string;
  username: string | null;
  createdAt?: string | null;
}

export interface AccountStatus {
  configured: boolean;
  signedIn: boolean;
  user: AccountUser | null;
}

export type AuthOutcome =
  | { state: "signed_in"; user: AccountUser }
  | { state: "confirmation_required"; email: string };

export interface SyncRow {
  collection: "state" | "settings";
  itemId: string;
  data: unknown;
  updatedAt: string;
  deleted: boolean;
}

export const ERR_NOT_CONFIGURED = "Las cuentas en la nube no están configuradas.";
export const ERR_SESSION_EXPIRED = "Tu sesión ha caducado. Vuelve a iniciar sesión.";

export const MSG_INVALID_EMAIL = "Introduce un correo electrónico válido.";
export const MSG_WEAK_PASSWORD = "La contraseña debe tener al menos 6 caracteres.";
export const MSG_INVALID_USERNAME =
  "El nombre de usuario debe tener entre 3 y 24 caracteres y solo puede usar letras, números, puntos, guiones y guiones bajos.";
export const MSG_PASSWORD_REQUIRED = "Introduce tu contraseña.";
export const MSG_RESET_CODE_INVALID = "Escribe el código que te llegó por correo.";
export const MSG_RESET_EMAIL_SENT =
  "Si existe una cuenta con ese correo, te enviamos un código. Revisa tu bandeja de entrada y la carpeta de spam.";
export const MSG_RESET_LINK_EXPIRED =
  "El QR ha caducado o ya se usó. Genera uno nuevo en el PC.";
export const MSG_RESET_NOT_PC_QR =
  "Ese QR no es de un PC con sesión. Si el QR lo muestra un dispositivo sin sesión, abre «Vincular otro dispositivo» en el que ya tiene sesión.";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const USERNAME_RE = /^[a-zA-Z0-9_.-]{3,24}$/;

export function normalizeEmail(raw: string): string {
  return raw.trim();
}

/** Devuelve el mensaje de error o `null` si el correo es válido. */
export function validateEmail(raw: string): string | null {
  return EMAIL_RE.test(raw.trim()) ? null : MSG_INVALID_EMAIL;
}

/** Solo registro: mínimo 6 caracteres, sin recortar. */
export function validateSignupPassword(password: string): string | null {
  return password.length >= 6 ? null : MSG_WEAK_PASSWORD;
}

/** Devuelve el mensaje de error o `null`. Acepta mayúsculas; se normaliza a minúsculas. */
export function validateUsername(raw: string): string | null {
  return USERNAME_RE.test(raw.trim()) ? null : MSG_INVALID_USERNAME;
}

export function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase();
}

/** Extrae siempre un string mostrable de un error de Tauri (string) o de JS (Error). */
export function errorMessage(error: unknown): string {
  if (typeof error === "string") return error;
  if (error instanceof Error) return error.message;
  return String(error);
}

// -- Vinculación de dispositivos por QR --------------------------------------

/** Código recién creado para mostrar en el QR (formato `ABCDE-FGHJK`). */
export interface LinkStart {
  code: string;
  expiresAt: string;
}

export type LinkPollOutcome =
  | { status: "pending" }
  | { status: "expired" }
  | { status: "session"; user: AccountUser };

export const MSG_LINK_INVALID = "El código no es válido. Revísalo e inténtalo de nuevo.";

const LINK_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const LINK_CODE_LEN = 10;

/** Quita guiones/espacios, pasa a mayúsculas y exige 10 caracteres válidos. */
export function normalizeLinkCode(raw: string): string | null {
  const clean = raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (clean.length !== LINK_CODE_LEN) return null;
  for (const ch of clean) {
    if (!LINK_CODE_ALPHABET.includes(ch)) return null;
  }
  return clean;
}

/** `ABCDE-FGHJK` para mostrar o leer en voz alta. */
export function formatLinkCode(clean: string): string {
  return `${clean.slice(0, 5)}-${clean.slice(5)}`;
}

/** Código contenido en el texto leído de un QR (o `null` si no es un código nuestro). */
export function parseLinkQrText(raw: string): string | null {
  return normalizeLinkCode(raw.trim());
}

// -- Recuperación de contraseña ----------------------------------------------

/** Código de recuperación: de 6 a 10 dígitos según el Email OTP Length del proyecto (se ignoran espacios y guiones). */
export function normalizeResetCode(raw: string): string | null {
  const clean = raw.replace(/[\s-]/g, "");
  return /^\d{6,10}$/.test(clean) ? clean : null;
}
