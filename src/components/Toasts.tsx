import { AnimatePresence, motion } from "motion/react";
import {
  AlertTriangle,
  CheckCircle2,
  Info,
  X,
  XCircle,
} from "lucide-react";
import type { ToastItem, ToastTone } from "@/lib/types";
import { cn } from "@/lib/utils";

const TONE: Record<
  ToastTone,
  { icon: typeof Info; iconClass: string; borderClass: string }
> = {
  success: {
    icon: CheckCircle2,
    iconClass: "text-up",
    borderClass: "border-up/25",
  },
  error: {
    icon: XCircle,
    iconClass: "text-down",
    borderClass: "border-down/30",
  },
  warning: {
    icon: AlertTriangle,
    iconClass: "text-warn",
    borderClass: "border-warn/30",
  },
  info: {
    icon: Info,
    iconClass: "text-muted",
    borderClass: "border-line-strong",
  },
};

export function Toasts({
  items,
  onDismiss,
}: {
  items: ToastItem[];
  onDismiss: (id: string) => void;
}) {
  return (
    <div
      className="pointer-events-none fixed bottom-4 left-4 z-[90] flex w-[330px] max-w-[calc(100vw-2rem)] flex-col gap-2 max-lg:bottom-[64px] max-lg:left-3 max-lg:right-3 max-lg:w-auto max-lg:max-w-none"
      role="region"
      aria-label="Notificaciones"
      aria-live="polite"
    >
      <AnimatePresence initial={false}>
        {items.map((toast) => {
          const meta = TONE[toast.tone];
          const Icon = meta.icon;
          return (
            <motion.div
              key={toast.id}
              layout="position"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 8 }}
              transition={{ duration: 0.18, ease: [0.2, 0, 0, 1] }}
              className={cn(
                "pointer-events-auto flex items-start gap-2.5 rounded-[12px] border bg-panel-3/95 px-3.5 py-3 shadow-[0_18px_50px_-18px_rgba(0,0,0,0.9)] backdrop-blur-md",
                meta.borderClass,
              )}
            >
              <Icon className={cn("mt-0.5 h-4 w-4 shrink-0", meta.iconClass)} />
              <div className="min-w-0 flex-1">
                <p className="text-[12px] font-medium leading-snug text-fg">
                  {toast.title}
                </p>
                {toast.description ? (
                  <p className="mt-0.5 text-[11px] leading-snug text-muted">
                    {toast.description}
                  </p>
                ) : null}
              </div>
              <button
                type="button"
                onClick={() => onDismiss(toast.id)}
                aria-label="Descartar notificación"
                className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-[6px] text-dim transition-colors duration-150 hover:bg-white/[0.06] hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 max-lg:h-8 max-lg:w-8"
              >
                <X className="h-3 w-3 max-lg:h-3.5 max-lg:w-3.5" />
              </button>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
