/** Estado de la comprobación de actualizaciones (Rust: `update_check`). */
export interface UpdateStatus {
  /** Versión que está ejecutando este dispositivo. */
  currentVersion: string;
  available: boolean;
  /** Última versión publicada en GitHub Releases. */
  latestVersion: string | null;
  /** Mejoras principales de la versión nueva (campo `highlights` del manifiesto). */
  highlights?: string[];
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

/**
 * Mejoras principales para el aviso de actualización: usa el campo
 * `highlights` del manifiesto y, si no viene, resume los puntos de las notas.
 */
export function summarizeHighlights(
  highlights: string[] | null | undefined,
  notes: string | null | undefined,
  max = 3,
): string[] {
  const explicit = (highlights ?? []).filter(
    (line): line is string => typeof line === "string" && line.trim().length > 0,
  );
  const source =
    explicit.length > 0
      ? explicit
      : parseNotes(notes ?? null)
          .filter((line) => line.kind === "item" && !/^verificado\b/i.test(line.text))
          .map((line) => line.text);
  const out: string[] = [];
  for (const line of source) {
    const clean = shortenHighlight(line);
    if (clean && !out.includes(clean)) out.push(clean);
    if (out.length >= max) break;
  }
  return out;
}

/** Deja cada mejora en una línea corta y legible para la tarjeta de aviso. */
function shortenHighlight(text: string, limit = 78): string {
  let clean = text.replace(/\s+/g, " ").trim();
  const withoutParens = clean.replace(/\s*\([^)]*\)/g, "").trim();
  if (withoutParens.length >= 18) clean = withoutParens;
  const colon = clean.indexOf(":");
  if (colon >= 10 && colon <= 68) clean = clean.slice(0, colon).trim();
  if (clean.length <= limit) return clean;
  const cut = clean.slice(0, limit);
  const lastSpace = cut.lastIndexOf(" ");
  return `${cut.slice(0, lastSpace > 40 ? lastSpace : limit).trimEnd()}…`;
}
