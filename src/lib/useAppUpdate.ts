import * as React from "react";
import { listen } from "@tauri-apps/api/event";
import { api } from "@/lib/api";
import {
  DISMISS_KEY,
  type UpdateInstallOutcome,
  type UpdatePhase,
  type UpdateProgress,
  type UpdateStatus,
} from "@/lib/update";

function readDismissed(): string | null {
  try {
    return window.localStorage.getItem(DISMISS_KEY);
  } catch {
    return null;
  }
}

export interface UpdateCheckResult {
  ok: boolean;
  available: boolean;
  error?: string;
}

/**
 * Comprueba actualizaciones al arrancar (silencioso) y cada 6 horas, y expone
 * la comprobación manual, la instalación (con progreso) y el «Luego».
 */
export function useAppUpdate() {
  const [status, setStatus] = React.useState<UpdateStatus | null>(null);
  const [phase, setPhase] = React.useState<UpdatePhase>("idle");
  const [progress, setProgress] = React.useState<UpdateProgress | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [checkedAt, setCheckedAt] = React.useState<number | null>(null);
  const [dismissedVersion, setDismissedVersion] = React.useState<string | null>(
    readDismissed,
  );

  const phaseRef = React.useRef<UpdatePhase>("idle");
  const statusRef = React.useRef<UpdateStatus | null>(null);
  React.useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);
  React.useEffect(() => {
    statusRef.current = status;
  }, [status]);

  const checkNow = React.useCallback(
    async (opts?: { silent?: boolean }): Promise<UpdateCheckResult> => {
      const current = phaseRef.current;
      if (
        current === "downloading" ||
        current === "installing" ||
        current === "started" ||
        current === "permission"
      ) {
        return { ok: true, available: false };
      }
      if (!opts?.silent) setPhase("checking");
      try {
        const next = await api.updateCheck();
        setStatus(next);
        setCheckedAt(Date.now());
        setPhase(next.available ? "available" : "idle");
        return { ok: true, available: next.available };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        setCheckedAt(Date.now());
        if (!opts?.silent) setPhase("idle");
        return { ok: false, available: false, error: message };
      }
    },
    [],
  );

  const install = React.useCallback(async () => {
    const current = phaseRef.current;
    if (current === "downloading" || current === "installing") return;
    setError(null);
    setProgress({ downloaded: 0, total: null });
    setPhase("downloading");
    const unlisteners: Array<() => void> = [];
    try {
      unlisteners.push(
        await listen<UpdateProgress>("update-progress", (event) => {
          setProgress(event.payload);
        }),
      );
      unlisteners.push(
        await listen("update-installing", () => {
          setPhase("installing");
        }),
      );
      const outcome: UpdateInstallOutcome = await api.updateInstall();
      if (outcome.status === "permission_required") {
        setPhase("permission");
      } else if (outcome.status === "started") {
        setPhase("started");
      } else {
        setPhase("installing");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setPhase("error");
    } finally {
      for (const off of unlisteners) off();
    }
  }, []);

  const dismiss = React.useCallback(() => {
    const latest = statusRef.current?.latestVersion;
    if (!latest) return;
    try {
      window.localStorage.setItem(DISMISS_KEY, latest);
    } catch {
      // Sin localStorage: solo se oculta hasta reiniciar.
    }
    setDismissedVersion(latest);
  }, []);

  // Comprobación automática: 6 s después de abrir y luego cada 6 horas.
  React.useEffect(() => {
    const first = window.setTimeout(() => {
      void checkNow({ silent: true });
    }, 6000);
    const interval = window.setInterval(
      () => {
        void checkNow({ silent: true });
      },
      6 * 60 * 60 * 1000,
    );
    return () => {
      window.clearTimeout(first);
      window.clearInterval(interval);
    };
  }, [checkNow]);

  const latestVersion = status?.available ? status.latestVersion : null;
  const isDismissed =
    latestVersion != null && dismissedVersion === latestVersion;
  const busy = phase === "downloading" || phase === "installing";

  return {
    status,
    phase,
    progress,
    error,
    checkedAt,
    latestVersion,
    isDismissed,
    busy,
    checkNow,
    install,
    dismiss,
  };
}
