import * as React from "react";
import { cn } from "@/lib/utils";

/**
 * Asa vertical para cambiar el ancho de un panel. Se arrastra con puntero o se
 * ajusta con las flechas cuando tiene el foco.
 */
export function ResizeHandle({
  label,
  onDelta,
  className,
}: {
  label: string;
  /** Desplazamiento horizontal (px) desde el último evento. */
  onDelta: (dx: number) => void;
  className?: string;
}) {
  const drag = React.useRef<{ x: number; pointerId: number } | null>(null);

  React.useEffect(
    () => () => {
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    },
    [],
  );

  const finish = (event?: React.PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    drag.current = null;
    document.body.style.cursor = "";
    document.body.style.userSelect = "";
    if (event?.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      title={`${label}: arrastra o usa ← →`}
      tabIndex={0}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { x: event.clientX, pointerId: event.pointerId };
        document.body.style.cursor = "col-resize";
        document.body.style.userSelect = "none";
      }}
      onPointerMove={(event) => {
        const current = drag.current;
        if (!current || current.pointerId !== event.pointerId) return;
        const dx = event.clientX - current.x;
        if (dx === 0) return;
        current.x = event.clientX;
        onDelta(dx);
      }}
      onPointerUp={finish}
      onPointerCancel={finish}
      onLostPointerCapture={() => finish()}
      onKeyDown={(event) => {
        if (event.key === "ArrowLeft") {
          event.preventDefault();
          onDelta(-16);
        } else if (event.key === "ArrowRight") {
          event.preventDefault();
          onDelta(16);
        }
      }}
      className={cn(
        "group absolute top-0 z-20 hidden h-full w-3 cursor-col-resize touch-none select-none items-stretch justify-center focus-visible:outline-none lg:flex",
        className,
      )}
    >
      <span className="w-px bg-line/70 transition-colors duration-150 group-hover:bg-brand/70 group-focus-visible:bg-brand" />
    </div>
  );
}
