import * as React from "react";
import {
  BarChart3,
  Bell,
  Bitcoin,
  ChevronRight,
  DatabaseBackup,
  Download,
  FlaskConical,
  Keyboard,
  LayoutGrid,
  Palette,
  Search,
  ShoppingCart,
  UserRound,
  Wallet,
} from "lucide-react";
import { AppearanceMenu } from "@/components/AppearanceMenu";
import type { RightPanelTab } from "@/components/RightPanel";
import type { AccountStatus } from "@/lib/accounts";
import type { AppearanceSettings } from "@/lib/types";

export type MobileMenuProps = {
  account: AccountStatus | null;
  onOpenAccount: () => void;
  appVersion: string | null;
  updateVersion: string | null;
  onOpenUpdate: () => void;
  onOpenPalette: () => void;
  alertCount: number;
  onOpenPanel: (tab: RightPanelTab) => void;
  onOpenLab?: () => void;
  /** Abre la sección Crypto Burbujas. */
  onOpenCrypto?: () => void;
  onOpenResearch?: () => void;
  onOpenMultiChart?: () => void;
  onOpenBackup?: () => void;
  onOpenShortcuts?: () => void;
  appearance?: AppearanceSettings;
  onAppearanceChange?: (next: AppearanceSettings) => void;
};

const ROW =
  "flex w-full items-center gap-3 px-3 py-3 text-left transition-colors duration-150 active:bg-white/[0.07] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white/20";

function MenuSection({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section>
      <h2 className="px-1 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-dim">
        {title}
      </h2>
      <div className="divide-y divide-line/60 overflow-hidden rounded-[14px] border border-line bg-panel/80">
        {children}
      </div>
    </section>
  );
}

function MenuRow({
  icon,
  label,
  description,
  badge,
  trailing,
  onClick,
}: {
  icon?: React.ReactNode;
  label: string;
  description?: string;
  badge?: number;
  trailing?: React.ReactNode;
  onClick?: () => void;
}) {
  const content = (
    <>
      {icon ? (
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] border border-line bg-panel-2 text-muted">
          {icon}
        </span>
      ) : null}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] font-medium text-fg">{label}</span>
        {description ? (
          <span className="mt-0.5 block truncate text-[11px] text-muted">{description}</span>
        ) : null}
      </span>
      {badge && badge > 0 ? (
        <span className="num shrink-0 rounded-full bg-brand/15 px-2 py-0.5 text-[10.5px] font-semibold leading-4 text-brand">
          {badge > 99 ? "99+" : badge}
        </span>
      ) : null}
      {trailing ??
        (onClick ? <ChevronRight className="h-4 w-4 shrink-0 text-dim" /> : null)}
    </>
  );

  if (!onClick) {
    return <div className={ROW}>{content}</div>;
  }
  return (
    <button type="button" onClick={onClick} className={ROW}>
      {content}
    </button>
  );
}

/** Pantalla completa de la pestaña Menú en Android: cuenta, búsqueda y todos los accesos ordenados. */
export function MobileMenu({
  account,
  onOpenAccount,
  appVersion,
  updateVersion,
  onOpenUpdate,
  onOpenPalette,
  alertCount,
  onOpenPanel,
  onOpenLab,
  onOpenCrypto,
  onOpenResearch,
  onOpenMultiChart,
  onOpenBackup,
  onOpenShortcuts,
  appearance,
  onAppearanceChange,
}: MobileMenuProps) {
  const userName = account?.signedIn
    ? account.user?.username ?? account.user?.email ?? "Cuenta conectada"
    : null;

  return (
    <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-5 pt-3">
      <div className="mx-auto flex w-full max-w-[560px] flex-col gap-3.5">
        <button
          type="button"
          onClick={onOpenAccount}
          className="flex w-full items-center gap-3 rounded-[14px] border border-line bg-panel/85 px-3 py-3 text-left transition-colors duration-150 active:bg-white/[0.05] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20"
        >
          <span className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-line bg-panel-2 text-muted">
            <UserRound className="h-5 w-5" />
            {account?.signedIn ? (
              <span
                aria-hidden="true"
                className="absolute right-0 top-0 h-2.5 w-2.5 rounded-full border border-panel bg-brand shadow-[0_0_6px_rgba(34,197,94,0.9)]"
              />
            ) : null}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13.5px] font-semibold text-fg">
              {userName ?? "Iniciar sesión"}
            </span>
            <span className="mt-0.5 block truncate text-[11px] text-muted">
              {account?.signedIn
                ? "Cuenta y sincronización"
                : "Sincroniza tu cartera en la nube"}
            </span>
          </span>
          <ChevronRight className="h-4 w-4 shrink-0 text-dim" />
        </button>

        <button
          type="button"
          onClick={onOpenPalette}
          className="flex h-10 w-full items-center gap-2 rounded-[12px] border border-line bg-white/[0.03] px-3 text-[12px] text-muted transition-colors duration-150 active:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20"
        >
          <Search className="h-4 w-4 shrink-0 text-dim" />
          <span>Buscar activo o comando…</span>
        </button>

        {updateVersion ? (
          <button
            type="button"
            onClick={onOpenUpdate}
            className="flex w-full items-center gap-2.5 rounded-[12px] border border-[#22D3EE]/35 bg-[#22D3EE]/10 px-3 py-2.5 text-left text-[12.5px] font-semibold text-[#8BE9FD] transition-colors duration-150 active:bg-[#22D3EE]/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20"
          >
            <Download className="h-4 w-4 shrink-0" />
            <span className="flex-1">Actualizar a {updateVersion}</span>
            <ChevronRight className="h-4 w-4 shrink-0 opacity-80" />
          </button>
        ) : null}

        <MenuSection title="Panel">
          <MenuRow
            icon={<ShoppingCart className="h-4 w-4" />}
            label="Órdenes"
            description="Compras, ventas y resumen de práctica"
            onClick={() => onOpenPanel("orders")}
          />
          <MenuRow
            icon={<Bell className="h-4 w-4" />}
            label="Alertas"
            description="Avisos de precio"
            badge={alertCount}
            onClick={() => onOpenPanel("alerts")}
          />
          <MenuRow
            icon={<Wallet className="h-4 w-4" />}
            label="Cartera contable"
            description="Registro contable separado de las órdenes"
            onClick={() => onOpenPanel("ledger")}
          />
        </MenuSection>

        <MenuSection title="Herramientas">
          {onOpenLab ? (
            <MenuRow
              icon={<FlaskConical className="h-4 w-4" />}
              label="Laboratorio"
              description="Simulación y backtesting"
              onClick={onOpenLab}
            />
          ) : null}
          {onOpenCrypto ? (
            <MenuRow
              icon={<Bitcoin className="h-4 w-4" />}
              label="Crypto Burbujas"
              description="Burbujas, lista y mapa de calor"
              onClick={onOpenCrypto}
            />
          ) : null}
          {onOpenResearch ? (
            <MenuRow
              icon={<BarChart3 className="h-4 w-4" />}
              label="Centro de análisis"
              description="Detalles, rendimiento, noticias y notas"
              onClick={onOpenResearch}
            />
          ) : null}
          {onOpenMultiChart ? (
            <MenuRow
              icon={<LayoutGrid className="h-4 w-4" />}
              label="Multi-gráfico"
              description="Varios gráficos a la vez"
              onClick={onOpenMultiChart}
            />
          ) : null}
          {onOpenBackup ? (
            <MenuRow
              icon={<DatabaseBackup className="h-4 w-4" />}
              label="Respaldo y datos"
              description="Exportar e importar tu estado"
              onClick={onOpenBackup}
            />
          ) : null}
          {onOpenShortcuts ? (
            <MenuRow
              icon={<Keyboard className="h-4 w-4" />}
              label="Atajos de teclado"
              description="Teclas rápidas"
              onClick={onOpenShortcuts}
            />
          ) : null}
        </MenuSection>

        {appearance && onAppearanceChange ? (
          <MenuSection title="Apariencia">
            <MenuRow
              icon={<Palette className="h-4 w-4" />}
              label="Tema y apariencia"
              description="Colores, contraste y escala"
              trailing={<AppearanceMenu appearance={appearance} onChange={onAppearanceChange} />}
            />
          </MenuSection>
        ) : null}

        <p className="pt-1 text-center text-[10.5px] text-dim">
          WATATRADING{appVersion ? ` ${appVersion}` : ""} · Terminal
        </p>
      </div>
    </div>
  );
}
