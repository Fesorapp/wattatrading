import { getCurrentWindow } from "@tauri-apps/api/window";
import { Check, Minus, Search, Square, X } from "lucide-react";
import { formatTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { WattMark } from "@/components/WattMark";

export interface FeedStatus {
  label: string;
  tone: "up" | "warn" | "down" | "muted";
  detail?: string;
}

const DOT: Record<FeedStatus["tone"], string> = {
  up: "bg-up",
  warn: "bg-warn",
  down: "bg-down",
  muted: "bg-dim",
};

const LABEL: Record<FeedStatus["tone"], string> = {
  up: "text-fg/90",
  warn: "text-warn",
  down: "text-down",
  muted: "text-muted",
};

export function TitleBar({
  feed,
  savedAt,
  onOpenPalette,
  desktop,
}: {
  feed: FeedStatus;
  savedAt: number | null;
  onOpenPalette: () => void;
  desktop: boolean;
}) {
  const win = desktop ? getCurrentWindow() : null;
  const isMac =
    typeof navigator !== "undefined" && /Mac/i.test(navigator.platform);

  const minimize = () => {
    if (win) void win.minimize();
  };
  const toggleMaximize = () => {
    if (win) void win.toggleMaximize();
  };
  const close = () => {
    if (win) void win.close();
  };

  return (
    <header
      data-tauri-drag-region
      className="relative z-20 flex h-[38px] shrink-0 select-none items-center justify-between border-b border-line/70 bg-[#0B0D12]/55 pl-3"
    >
      <div
        data-tauri-drag-region
        className="pointer-events-none flex items-center gap-2"
      >
        <WattMark className="h-[25px] w-[25px] rounded-[6px] shadow-[0_0_22px_-3px_rgba(34,211,238,0.65)]" />
        <span className="brand-wordmark text-[16.5px] leading-none">WATATRADING</span>
        <span className="ml-1 rounded-[6px] border border-[#22D3EE]/25 bg-[#22D3EE]/[0.06] px-1.5 py-[2px] text-[9px] font-medium uppercase tracking-[0.16em] text-[#8BE9FD]/80">
          Terminal
        </span>
      </div>

      <button
        type="button"
        onClick={onOpenPalette}
        className="group absolute left-1/2 top-1/2 hidden h-[26px] w-[320px] -translate-x-1/2 -translate-y-1/2 items-center gap-2 rounded-[9px] border border-line bg-white/[0.03] px-2.5 text-[11.5px] text-muted transition-colors duration-150 hover:border-line-strong hover:bg-white/[0.06] hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/15 md:flex"
        aria-label="Abrir búsqueda y comandos"
      >
        <Search className="h-3.5 w-3.5 text-dim transition-colors group-hover:text-muted" />
        <span>Buscar activo o comando…</span>
        <span className="kbd ml-auto">{isMac ? "⌘K" : "Ctrl K"}</span>
      </button>

      <div className="flex h-full items-center">
        <div
          className="mr-2 flex items-center gap-1.5"
          title={feed.detail}
        >
          {savedAt ? (
            <span className="mr-1 hidden items-center gap-1 text-[10px] text-dim sm:inline-flex">
              <Check className="h-3 w-3 text-up/70" />
              <span className="num">{formatTime(savedAt)}</span>
            </span>
          ) : null}
          <span
            className="inline-flex items-center gap-1.5 rounded-full border border-line bg-white/[0.03] px-2 py-[3px]"
            role="status"
            aria-live="polite"
          >
            <span className="relative flex h-1.5 w-1.5">
              {feed.tone === "up" ? (
                <span
                  className={cn(
                    "absolute inline-flex h-full w-full rounded-full opacity-60",
                    DOT[feed.tone],
                    "animate-pulse-soft",
                  )}
                />
              ) : null}
              <span
                className={cn(
                  "relative inline-flex h-1.5 w-1.5 rounded-full",
                  DOT[feed.tone],
                )}
              />
            </span>
            <span
              className={cn(
                "text-[9.5px] font-semibold uppercase tracking-[0.12em]",
                LABEL[feed.tone],
              )}
            >
              {feed.label}
            </span>
          </span>
        </div>

        <div className="flex h-full items-stretch">
          <button
            type="button"
            onClick={minimize}
            aria-label="Minimizar"
            className="inline-flex h-full w-[42px] items-center justify-center text-muted transition-colors duration-150 hover:bg-white/[0.06] hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white/20"
            tabIndex={desktop ? 0 : -1}
          >
            <Minus className="h-3.5 w-3.5" strokeWidth={1.6} />
          </button>
          <button
            type="button"
            onClick={toggleMaximize}
            aria-label="Maximizar o restaurar"
            className="inline-flex h-full w-[42px] items-center justify-center text-muted transition-colors duration-150 hover:bg-white/[0.06] hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white/20"
            tabIndex={desktop ? 0 : -1}
          >
            <Square className="h-3 w-3" strokeWidth={1.6} />
          </button>
          <button
            type="button"
            onClick={close}
            aria-label="Cerrar"
            className="inline-flex h-full w-[42px] items-center justify-center text-muted transition-colors duration-150 hover:bg-[#E81123] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white/20"
            tabIndex={desktop ? 0 : -1}
          >
            <X className="h-3.5 w-3.5" strokeWidth={1.6} />
          </button>
        </div>
      </div>
    </header>
  );
}
