/** Estado de la comprobación de actualizaciones (Rust: `update_check`). */
export interface UpdateStatus {
  /** Versión que está ejecutando este dispositivo. */
  currentVersion: string;
  available: boolean;
  /** Última versión publicada en GitHub Releases. */
  latestVersion: string | null;
  /** Notas de la versión (texto plano o Markdown sencillo). */
  notes: string | null;
  pubDate: string | null;
}

/** Resultado de `update_install`. */
export interface UpdateInstallOutcome {
  /** `installing` (escritorio), `started` (instalador de Android abierto) o `permission_required`. */
  status: string;
  message: string | null;
}

export interface UpdateProgress {
  downloaded: number;
  total: number | null;
}

export type UpdatePhase =
  | "idle"
  | "checking"
  | "available"
  | "downloading"
  | "installing"
  | "started"
  | "permission"
  | "error";

/** Clave de localStorage con la versión que el usuario pospuso («Luego»). */
export const DISMISS_KEY = "wata.update.dismissed.v1";

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "0 MB";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace(".", ",")} MB`;
}

/** Porcentaje 0–100 cuando se conoce el total; `null` si no. */
export function progressPercent(progress: UpdateProgress | null): number | null {
  if (!progress || !progress.total || progress.total <= 0) return null;
  return Math.max(0, Math.min(100, Math.round((progress.downloaded / progress.total) * 100)));
}

export interface NoteLine {
  kind: "item" | "text" | "heading";
  text: string;
}

/** Convierte las notas Markdown sencillas de la release en líneas legibles. */
export function parseNotes(notes: string | null | undefined): NoteLine[] {
  if (!notes) return [];
  const lines: NoteLine[] = [];
  for (const raw of notes.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith("###") || line.startsWith("##") || line.startsWith("# ")) {
      lines.push({ kind: "heading", text: cleanInline(line.replace(/^#+\s*/, "")) });
      continue;
    }
    if (/^[-*•]\s+/.test(line)) {
      lines.push({ kind: "item", text: cleanInline(line.replace(/^[-*•]\s+/, "")) });
      continue;
    }
    lines.push({ kind: "text", text: cleanInline(line) });
  }
  return lines;
}

function cleanInline(text: string): string {
  return text
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/__([^_]+)__/g, "$1");
}
