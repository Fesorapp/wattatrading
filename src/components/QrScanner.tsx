import * as React from "react";
import jsQR from "jsqr";
import { CameraOff, Loader2 } from "lucide-react";
import { parseLinkQrText } from "@/lib/accounts";
import { cn } from "@/lib/utils";

const SCAN_INTERVAL_MS = 180;
const SCAN_MAX_WIDTH = 640;

type CamState = "starting" | "live" | "error";

export interface QrScannerProps {
  /** Se llama con el código normalizado (10 caracteres) al leer un QR válido. */
  onCode: (clean: string) => void;
  /** Mientras es `false` la cámara está apagada. */
  active?: boolean;
}

/**
 * Vista de cámara con lectura de QR de vinculación. Dibuja un fotograma cada
 * ~180 ms y lo pasa a `jsQR`; ignorar los QR que no son códigos nuestros.
 */
export function QrScanner({ onCode, active = true }: QrScannerProps): React.ReactElement {
  const [camState, setCamState] = React.useState<CamState>("starting");
  const [camSlow, setCamSlow] = React.useState(false);
  const [camError, setCamError] = React.useState<string | null>(null);
  const videoRef = React.useRef<HTMLVideoElement | null>(null);
  const canvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const onCodeRef = React.useRef(onCode);
  onCodeRef.current = onCode;

  // Si el permiso de cámara tarda (aviso del sistema), mostrar una pista.
  React.useEffect(() => {
    if (!active || camState !== "starting") {
      setCamSlow(false);
      return;
    }
    const timer = window.setTimeout(() => setCamSlow(true), 4000);
    return () => window.clearTimeout(timer);
  }, [active, camState]);

  React.useEffect(() => {
    if (!active) return;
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
      stop();
      onCodeRef.current(parsed);
    };

    setCamState("starting");
    setCamError(null);

    if (!navigator.mediaDevices?.getUserMedia) {
      setCamState("error");
      setCamError("Este dispositivo no ofrece cámara. Escribe el código de abajo.");
      return stop;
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
  }, [active]);

  return (
    <div className="relative aspect-[4/3] w-full overflow-hidden rounded-[10px] border border-line bg-black">
      <video
        ref={videoRef}
        playsInline
        muted
        className={cn("h-full w-full object-cover", camState !== "live" && "opacity-0")}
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
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 flex items-center justify-center"
        >
          <div className="relative h-[58%] max-h-[200px] w-[62%] max-w-[220px]">
            <span className="absolute left-0 top-0 h-5 w-5 rounded-tl-[6px] border-l-2 border-t-2 border-brand" />
            <span className="absolute right-0 top-0 h-5 w-5 rounded-tr-[6px] border-r-2 border-t-2 border-brand" />
            <span className="absolute bottom-0 left-0 h-5 w-5 rounded-bl-[6px] border-b-2 border-l-2 border-brand" />
            <span className="absolute bottom-0 right-0 h-5 w-5 rounded-br-[6px] border-b-2 border-r-2 border-brand" />
          </div>
        </div>
      ) : null}
    </div>
  );
}
