import * as React from "react";
import jsQR from "jsqr";
import {
  AlertTriangle,
  ArrowLeft,
  CameraOff,
  CheckCircle2,
  Loader2,
  QrCode,
  ScanLine,
  ShieldCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import {
  errorMessage,
  formatLinkCode,
  MSG_LINK_INVALID,
  normalizeLinkCode,
  parseLinkQrText,
  type AccountUser,
} from "@/lib/accounts";
import { cn } from "@/lib/utils";

const SCAN_INTERVAL_MS = 180;
const SCAN_MAX_WIDTH = 640;

type Step = "input" | "confirm" | "done";
type CamState = "starting" | "live" | "error";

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
  const [camState, setCamState] = React.useState<CamState>("starting");
  const [camSlow, setCamSlow] = React.useState(false);
  const [camError, setCamError] = React.useState<string | null>(null);
  const videoRef = React.useRef<HTMLVideoElement | null>(null);
  const canvasRef = React.useRef<HTMLCanvasElement | null>(null);

  // Si el permiso de cámara tarda (aviso del sistema), mostrar una pista.
  React.useEffect(() => {
    if (step !== "input" || camState !== "starting") {
      setCamSlow(false);
      return;
    }
    const timer = window.setTimeout(() => setCamSlow(true), 4000);
    return () => window.clearTimeout(timer);
  }, [step, camState]);

  // Cámara + lectura de QR mientras estamos en el paso de entrada.
  React.useEffect(() => {
    if (step !== "input") return;
    let cancelled = false;
    let stream: MediaStream | null = null;
    let raf = 0;
    let lastScan = 0;

    const stop = () => {
      cancelled = true;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      if (stream) {
        stream.getTracks().forEach((track) => track.stop());
        stream = null;
      }
      if (videoRef.current) videoRef.current.srcObject = null;
    };

    const accept = (clean: string) => {
      stop();
      setCamError(null);
      setError(null);
      setCode(formatLinkCode(clean));
      setStep("confirm");
    };

    const loop = () => {
      if (cancelled) return;
      raf = requestAnimationFrame(loop);
      const now = performance.now();
      if (now - lastScan < SCAN_INTERVAL_MS) return;
      lastScan = now;
      const video = videoRef.current;
      if (!video || video.readyState < 2 || video.videoWidth === 0) return;

      const canvas = canvasRef.current ?? (canvasRef.current = document.createElement("canvas"));
      const scale = Math.min(1, SCAN_MAX_WIDTH / video.videoWidth);
      const w = Math.max(1, Math.round(video.videoWidth * scale));
      const h = Math.max(1, Math.round(video.videoHeight * scale));
      if (canvas.width !== w) canvas.width = w;
      if (canvas.height !== h) canvas.height = h;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) return;
      ctx.drawImage(video, 0, 0, w, h);
      const image = ctx.getImageData(0, 0, w, h);
      const found = jsQR(image.data, w, h, { inversionAttempts: "dontInvert" });
      if (!found) return;
      const parsed = parseLinkQrText(found.data);
      if (!parsed) return;
      accept(parsed);
    };

    setCamState("starting");
    setCamError(null);

    if (!navigator.mediaDevices?.getUserMedia) {
      setCamState("error");
      setCamError("Este dispositivo no ofrece cámara. Escribe el código de abajo.");
      return;
    }

    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false })
      .then((opened) => {
        if (cancelled) {
          opened.getTracks().forEach((track) => track.stop());
          return;
        }
        stream = opened;
        const video = videoRef.current;
        if (video) {
          video.srcObject = opened;
          void video.play().catch(() => undefined);
        }
        setCamState("live");
        raf = requestAnimationFrame(loop);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const name =
          typeof err === "object" && err != null && "name" in err
            ? String((err as { name?: unknown }).name ?? "")
            : "";
        setCamState("error");
        setCamError(
          name === "NotAllowedError" || name === "SecurityError"
            ? "No hay permiso para usar la cámara. Escribe el código de abajo."
            : "No se pudo abrir la cámara. Escribe el código de abajo.",
        );
      });

    return stop;
  }, [step]);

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
          <div className="relative aspect-[4/3] w-full overflow-hidden rounded-[10px] border border-line bg-black">
            <video
              ref={videoRef}
              playsInline
              muted
              className={cn(
                "h-full w-full object-cover",
                camState !== "live" && "opacity-0",
              )}
            />
            {camState === "starting" ? (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 px-6 text-center text-[11.5px] leading-relaxed text-white/70">
                <Loader2 className="h-4 w-4 animate-spin" />
                {camSlow
                  ? "Esperando permiso de cámara… Si no aparece, escribe el código de abajo."
                  : "Abriendo cámara…"}
              </div>
            ) : null}
            {camState === "error" ? (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 px-6 text-center">
                <CameraOff className="h-5 w-5 text-white/50" />
                <p className="text-[11.5px] leading-relaxed text-white/70">
                  {camError ?? "Cámara no disponible."}
                </p>
              </div>
            ) : null}
            {camState === "live" ? (
              <div aria-hidden="true" className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="relative h-[58%] max-h-[200px] w-[62%] max-w-[220px]">
                  <span className="absolute left-0 top-0 h-5 w-5 rounded-tl-[6px] border-l-2 border-t-2 border-brand" />
                  <span className="absolute right-0 top-0 h-5 w-5 rounded-tr-[6px] border-r-2 border-t-2 border-brand" />
                  <span className="absolute bottom-0 left-0 h-5 w-5 rounded-bl-[6px] border-b-2 border-l-2 border-brand" />
                  <span className="absolute bottom-0 right-0 h-5 w-5 rounded-br-[6px] border-b-2 border-r-2 border-brand" />
                </div>
              </div>
            ) : null}
          </div>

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
