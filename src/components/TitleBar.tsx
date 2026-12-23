import * as React from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Popover as PopoverPrimitive } from "radix-ui";
import {
  BarChart3,
  Bell,
  Bitcoin,
  CandlestickChart,
  Check,
  DatabaseBackup,
  Download,
  FlaskConical,
  Keyboard,
  LayoutGrid,
  Minus,
  MoreHorizontal,
  Search,
  Square,
  UserRound,
  X,
} from "lucide-react";
import { AppearanceMenu } from "@/components/AppearanceMenu";
import type { AccountStatus } from "@/lib/accounts";
import type { AppearanceSettings } from "@/lib/types";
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

/** Botón de las acciones secundarias del menú "Más" en móvil. */
const MORE_ITEM =
  "flex w-full items-center gap-2.5 rounded-[9px] px-2.5 py-2.5 text-left text-[12.5px] font-medium text-fg/90 transition-colors duration-150 hover:bg-white/[0.06] active:bg-white/[0.09] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20";

/** Controles de ventana para la barra de título y la cabecera del visor. */
export function WindowControls({
  desktop,
  variant = "bar",
  className,
}: {
  desktop: boolean;
  variant?: "bar" | "inline";
  className?: string;
}) {
  if (!desktop) return null;
  const withWindow = (action: (win: ReturnType<typeof getCurrentWindow>) => void) => {
    try {
      action(getCurrentWindow());
    } catch {
      // Fuera del runtime de Tauri (navegador de desarrollo).
    }
  };
  const base =
    variant === "bar"
      ? "inline-flex h-full w-[42px] items-center justify-center text-muted transition-colors duration-150 hover:bg-white/[0.06] hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white/20"
      : "inline-flex h-8 w-8 items-center justify-center rounded-[8px] text-muted transition-colors duration-150 hover:bg-white/[0.06] hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20";
  return (
    <div
      className={cn(
        "flex",
        variant === "bar" ? "h-full items-stretch" : "items-center gap-0.5",
        className,
      )}
    >
      <button
        type="button"
        onClick={() => withWindow((win) => void win.minimize())}
        aria-label="Minimizar"
        title="Minimizar"
        className={base}
      >
        <Minus className="h-3.5 w-3.5" strokeWidth={1.6} />
      </button>
      <button
        type="button"
        onClick={() => withWindow((win) => void win.toggleMaximize())}
        aria-label="Maximizar o restaurar"
        title="Maximizar o restaurar"
        className={base}
      >
        <Square className="h-3 w-3" strokeWidth={1.6} />
      </button>
      <button
        type="button"
        onClick={() => withWindow((win) => void win.close())}
        aria-label="Cerrar"
        title="Cerrar"
        className={cn(
          base,
          variant === "bar"
            ? "hover:bg-[#E81123] hover:text-white"
            : "hover:bg-[#E81123] hover:text-white",
        )}
      >
        <X className="h-3.5 w-3.5" strokeWidth={1.6} />
      </button>
    </div>
  );
}

export function TitleBar({
  feed,
  savedAt,
  onOpenPalette,
  desktop,
  appearance,
  onAppearanceChange,
  onOpenShortcuts,
  alertCount = 0,
  onOpenAlerts,
  onOpenResearch,
  onOpenCharts,
  onOpenCrypto,
  onOpenMultiChart,
  onOpenLab,
  onOpenBackup,
  account,
  onOpenAccount,
  updateVersion,
  onOpenUpdate,
}: {
  feed: FeedStatus;
  savedAt: number | null;
  onOpenPalette: () => void;
  desktop: boolean;
  appearance?: AppearanceSettings;
  onAppearanceChange?: (next: AppearanceSettings) => void;
  onOpenShortcuts?: () => void;
  alertCount?: number;
  onOpenAlerts?: () => void;
  onOpenResearch?: () => void;
  onOpenCharts?: () => void;
  onOpenCrypto?: () => void;
  onOpenMultiChart?: () => void;
  onOpenLab?: () => void;
  onOpenBackup?: () => void;
  account?: AccountStatus | null;
  onOpenAccount?: () => void;
  /** Última versión publicada cuando hay una actualización disponible. */
  updateVersion?: string | null;
  onOpenUpdate?: () => void;
}) {
  const isMac =
    typeof navigator !== "undefined" && /Mac/i.test(navigator.platform);
  const [moreOpen, setMoreOpen] = React.useState(false);

  const hasMoreTools = Boolean(
    onOpenMultiChart ||
      onOpenResearch ||
      onOpenCrypto ||
      onOpenLab ||
      onOpenBackup ||
      onOpenShortcuts ||
      (updateVersion && onOpenUpdate),
  );

  return (
    <header
      data-tauri-drag-region
      className="relative z-20 flex h-[38px] shrink-0 select-none items-center justify-between border-b border-line/70 bg-[#0B0D12]/55 pl-3"
    >
      <div
        data-tauri-drag-region
        className="flex min-w-0 items-center gap-2 max-sm:gap-1.5"
      >
        <div
          data-tauri-drag-region
          className="pointer-events-none flex min-w-0 items-center gap-2 max-sm:gap-1.5"
        >
          <WattMark className="h-[25px] w-[25px] shrink-0 rounded-[6px] shadow-[0_0_22px_-3px_rgba(34,211,238,0.65)] max-sm:h-[22px] max-sm:w-[22px]" />
          <span className="brand-wordmark whitespace-nowrap text-[16.5px] leading-none max-sm:text-[13px]">
            WATATRADING
          </span>
        </div>
        {onOpenCharts ? (
          <button
            type="button"
            onClick={onOpenCharts}
            title="Ir a los gráficos"
            aria-label="Ir a los gráficos"
            className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-[8px] border border-brand/35 bg-brand/10 px-2.5 text-[11.5px] font-semibold text-brand transition-colors duration-150 hover:bg-brand/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20"
          >
            <CandlestickChart className="h-3.5 w-3.5" />
            Gráficos
          </button>
        ) : null}
        {onOpenLab ? (
          <button
            type="button"
            onClick={onOpenLab}
            title="Abrir laboratorio"
            aria-label="Abrir laboratorio"
            className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-[8px] border border-[#22D3EE]/30 bg-[#22D3EE]/[0.08] px-2.5 text-[11.5px] font-semibold text-[#8BE9FD] transition-colors duration-150 hover:bg-[#22D3EE]/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20"
          >
            <FlaskConical className="h-3.5 w-3.5" />
            Laboratorio
          </button>
        ) : null}
        {onOpenCrypto ? (
          <button
            type="button"
            onClick={onOpenCrypto}
            title="Abrir Crypto Burbujas"
            aria-label="Abrir Crypto Burbujas"
            className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-[8px] border border-amber-400/30 bg-amber-400/[0.08] px-2.5 text-[11.5px] font-semibold text-amber-300 transition-colors duration-150 hover:bg-amber-400/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 max-sm:hidden xl:px-2"
          >
            <Bitcoin className="h-3.5 w-3.5" />
            <span className="max-[1439px]:hidden">Crypto Burbujas</span>
          </button>
        ) : null}
      </div>

      <button
        type="button"
        onClick={onOpenPalette}
        className="group absolute left-1/2 top-1/2 hidden h-[26px] w-[320px] -translate-x-1/2 -translate-y-1/2 items-center gap-2 rounded-[9px] border border-line bg-white/[0.03] px-2.5 text-[11.5px] text-muted transition-colors duration-150 hover:border-line-strong hover:bg-white/[0.06] hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/15 xl:flex"
        aria-label="Abrir búsqueda y comandos"
      >
        <Search className="h-3.5 w-3.5 text-dim transition-colors group-hover:text-muted" />
        <span>Buscar activo o comando…</span>
        <span className="kbd ml-auto">{isMac ? "⌘K" : "Ctrl K"}</span>
      </button>

      <div className="flex h-full min-w-0 items-center">
        <div className="mr-1.5 flex items-center gap-1 max-sm:mr-1 max-sm:gap-0.5">
          {/* En móvil/tablet no hay barra central: búsqueda compacta siempre visible. */}
          <button
            type="button"
            onClick={onOpenPalette}
            title="Buscar activo o comando"
            aria-label="Abrir búsqueda y comandos"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] text-muted transition-colors duration-150 hover:bg-white/[0.06] hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 lg:hidden"
          >
            <Search className="h-4 w-4" />
          </button>
          {appearance && onAppearanceChange ? (
            <AppearanceMenu appearance={appearance} onChange={onAppearanceChange} />
          ) : null}
          {onOpenMultiChart ? (
            <button
              type="button"
              onClick={onOpenMultiChart}
              title="Multi-gráfico"
              aria-label="Abrir multi-gráfico"
              className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-[8px] text-muted transition-colors duration-150 hover:bg-white/[0.06] hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 sm:inline-flex lg:h-7 lg:w-7"
            >
              <LayoutGrid className="h-3.5 w-3.5" />
            </button>
          ) : null}
          {onOpenResearch ? (
            <button
              type="button"
              onClick={onOpenResearch}
              title="Centro de análisis: detalles, rendimiento, noticias, opciones, notas…"
              aria-label="Abrir centro de análisis"
              className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-[8px] text-muted transition-colors duration-150 hover:bg-white/[0.06] hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 sm:inline-flex lg:h-7 lg:w-7"
            >
              <BarChart3 className="h-3.5 w-3.5" />
            </button>
          ) : null}
          {updateVersion && onOpenUpdate ? (
            <button
              type="button"
              onClick={onOpenUpdate}
              title={`Nueva versión ${updateVersion} disponible`}
              aria-label={`Nueva versión ${updateVersion} disponible: actualizar`}
              className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-[8px] border border-[#22D3EE]/35 bg-[#22D3EE]/10 px-2 text-[10.5px] font-semibold text-[#8BE9FD] transition-colors duration-150 hover:bg-[#22D3EE]/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 lg:h-7"
            >
              <Download className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Actualizar</span>
            </button>
          ) : null}
          {onOpenAccount ? (
            <button
              type="button"
              onClick={onOpenAccount}
              title={
                account?.signedIn && account.user
                  ? `Cuenta: ${account.user.username ?? account.user.email}`
                  : "Cuenta y sincronización"
              }
              aria-label={
                account?.signedIn && account.user
                  ? `Abrir cuenta de ${account.user.username ?? account.user.email}`
                  : "Abrir cuenta y sincronización"
              }
              className="relative inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] text-muted transition-colors duration-150 hover:bg-white/[0.06] hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 lg:h-7 lg:w-7"
            >
              <UserRound className="h-3.5 w-3.5" />
              {account?.signedIn ? (
                <span
                  aria-hidden="true"
                  className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-brand shadow-[0_0_6px_rgba(34,197,94,0.9)] lg:right-0.5 lg:top-0.5"
                />
              ) : null}
            </button>
          ) : null}
          {onOpenAlerts ? (
            <button
              type="button"
              onClick={onOpenAlerts}
              title={alertCount > 0 ? `${alertCount} alertas activas` : "Alertas"}
              aria-label={alertCount > 0 ? `Abrir alertas, ${alertCount} activas` : "Abrir alertas"}
              className="relative inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] text-muted transition-colors duration-150 hover:bg-white/[0.06] hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 lg:h-7 lg:w-7"
            >
              <Bell className="h-3.5 w-3.5" />
              {alertCount > 0 ? (
                <span className="num absolute right-0 top-0 min-w-[14px] rounded-full bg-brand/90 px-1 text-[9px] font-semibold leading-[14px] text-[#061016] lg:-right-0.5 lg:-top-0.5">
                  {alertCount > 99 ? "99+" : alertCount}
                </span>
              ) : null}
            </button>
          ) : null}
          {onOpenBackup ? (
            <button
              type="button"
              onClick={onOpenBackup}
              title="Respaldo y datos"
              aria-label="Abrir respaldo y datos"
              className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-[8px] text-muted transition-colors duration-150 hover:bg-white/[0.06] hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 sm:inline-flex lg:h-7 lg:w-7"
            >
              <DatabaseBackup className="h-3.5 w-3.5" />
            </button>
          ) : null}
          {onOpenShortcuts ? (
            <button
              type="button"
              onClick={onOpenShortcuts}
              title="Atajos de teclado (?)"
              aria-label="Ver atajos de teclado"
              className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-[8px] text-muted transition-colors duration-150 hover:bg-white/[0.06] hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 sm:inline-flex lg:h-7 lg:w-7"
            >
              <Keyboard className="h-3.5 w-3.5" />
            </button>
          ) : null}

          {/* Teléfono: las acciones secundarias viven en un menú "Más" para que la cabecera respire. */}
          {hasMoreTools ? (
            <PopoverPrimitive.Root open={moreOpen} onOpenChange={setMoreOpen}>
              <PopoverPrimitive.Trigger asChild>
                <button
                  type="button"
                  title="Más herramientas"
                  aria-label="Más herramientas"
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] text-muted transition-colors duration-150 hover:bg-white/[0.06] hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 sm:hidden"
                >
                  <MoreHorizontal className="h-4 w-4" />
                </button>
              </PopoverPrimitive.Trigger>
              <PopoverPrimitive.Portal>
                <PopoverPrimitive.Content
                  side="bottom"
                  align="end"
                  sideOffset={8}
                  collisionPadding={12}
                  aria-label="Más herramientas"
                  className="panel z-[70] flex w-[232px] max-w-[calc(100vw-1.5rem)] origin-[var(--radix-popover-content-transform-origin)] flex-col gap-0.5 p-1.5 outline-none data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 data-[state=closed]:duration-100 data-[state=open]:duration-150"
                >
                  {updateVersion && onOpenUpdate ? (
                    <button
                      type="button"
                      onClick={() => {
                        setMoreOpen(false);
                        onOpenUpdate();
                      }}
                      className={MORE_ITEM}
                    >
                      <Download className="h-4 w-4 shrink-0 text-[#8BE9FD]" />
                      Actualizar a {updateVersion}
                    </button>
                  ) : null}
                  {onOpenMultiChart ? (
                    <button
                      type="button"
                      onClick={() => {
                        setMoreOpen(false);
                        onOpenMultiChart();
                      }}
                      className={MORE_ITEM}
                    >
                      <LayoutGrid className="h-4 w-4 shrink-0 text-muted" />
                      Multi-gráfico
                    </button>
                  ) : null}
                  {onOpenResearch ? (
                    <button
                      type="button"
                      onClick={() => {
                        setMoreOpen(false);
                        onOpenResearch();
                      }}
                      className={MORE_ITEM}
                    >
                      <BarChart3 className="h-4 w-4 shrink-0 text-muted" />
                      Centro de análisis
                    </button>
                  ) : null}
                  {onOpenLab ? (
                    <button
                      type="button"
                      onClick={() => {
                        setMoreOpen(false);
                        onOpenLab();
                      }}
                      className={MORE_ITEM}
                    >
                      <FlaskConical className="h-4 w-4 shrink-0 text-muted" />
                      Laboratorio
                    </button>
                  ) : null}
                  {onOpenCrypto ? (
                    <button
                      type="button"
                      onClick={() => {
                        setMoreOpen(false);
                        onOpenCrypto();
                      }}
                      className={MORE_ITEM}
                    >
                      <Bitcoin className="h-4 w-4 shrink-0 text-muted" />
                      Crypto Burbujas
                    </button>
                  ) : null}
                  {onOpenBackup ? (
                    <button
                      type="button"
                      onClick={() => {
                        setMoreOpen(false);
                        onOpenBackup();
                      }}
                      className={MORE_ITEM}
                    >
                      <DatabaseBackup className="h-4 w-4 shrink-0 text-muted" />
                      Respaldo y datos
                    </button>
                  ) : null}
                  {onOpenShortcuts ? (
                    <button
                      type="button"
                      onClick={() => {
                        setMoreOpen(false);
                        onOpenShortcuts();
                      }}
                      className={MORE_ITEM}
                    >
                      <Keyboard className="h-4 w-4 shrink-0 text-muted" />
                      Atajos de teclado
                    </button>
                  ) : null}
                </PopoverPrimitive.Content>
              </PopoverPrimitive.Portal>
            </PopoverPrimitive.Root>
          ) : null}
        </div>
        <div
          className="mr-2 flex items-center gap-1.5 max-sm:mr-1.5"
          title={feed.detail}
        >
          {savedAt ? (
            <span className="mr-1 hidden items-center gap-1 text-[10px] text-dim lg:inline-flex">
              <Check className="h-3 w-3 text-up/70" />
              <span className="num">{formatTime(savedAt)}</span>
            </span>
          ) : null}
          <span
            className="inline-flex items-center gap-1.5 rounded-full border border-line bg-white/[0.03] px-2 py-[3px] max-sm:px-1.5 max-sm:py-1"
            role="status"
            aria-live="polite"
            aria-label={feed.label}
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
                "text-[9.5px] font-semibold uppercase tracking-[0.12em] max-sm:hidden",
                LABEL[feed.tone],
              )}
            >
              {feed.label}
            </span>
          </span>
        </div>

        <WindowControls desktop={desktop} />
      </div>
    </header>
  );
}
