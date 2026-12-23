import * as React from "react";
import { PanelRightClose } from "lucide-react";
import { AlertsPanel } from "@/components/AlertsPanel";
import { LedgerPanel } from "@/components/LedgerPanel";
import { OrderPanel } from "@/components/OrderPanel";
import { OrdersList } from "@/components/OrdersList";
import { SummaryCard } from "@/components/SummaryCard";
import { cn } from "@/lib/utils";

export type RightPanelTab = "orders" | "alerts" | "ledger";

export interface RightPanelProps {
  tab: RightPanelTab;
  onTabChange: (tab: RightPanelTab) => void;
  orderPanel: React.ComponentProps<typeof OrderPanel>;
  summary: React.ComponentProps<typeof SummaryCard>;
  orders: React.ComponentProps<typeof OrdersList>["orders"];
  onCancelOrder: React.ComponentProps<typeof OrdersList>["onCancel"];
  alerts: React.ComponentProps<typeof AlertsPanel>;
  ledger: React.ComponentProps<typeof LedgerPanel>;
  /** Si se pasa, muestra el botón para plegar el panel derecho de escritorio. */
  onCollapse?: () => void;
}

/** Pestañas Órdenes / Alertas / Contable con su contenido; se usa en escritorio y en el Menú móvil. */
export function RightPanel({
  tab,
  onTabChange,
  orderPanel,
  summary,
  orders,
  onCancelOrder,
  alerts,
  ledger,
  onCollapse,
}: RightPanelProps) {
  const tabs: Array<{ id: RightPanelTab; label: string; badge?: number; title?: string }> = [
    { id: "orders", label: "Órdenes" },
    {
      id: "alerts",
      label: "Alertas",
      badge: alerts.alerts.filter((rule) => rule.enabled).length,
    },
    {
      id: "ledger",
      label: "Contable",
      title: "Cartera contable (separada de las órdenes de práctica)",
    },
  ];

  return (
    <>
      <div className="flex items-center gap-1.5">
        <div
          className="flex min-w-0 flex-1 items-center gap-1 rounded-[10px] border border-line bg-panel-2 p-0.5"
          role="tablist"
          aria-label="Panel derecho"
        >
          {tabs.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              onClick={() => onTabChange(item.id)}
              title={item.title}
              className={cn(
                "flex-1 rounded-[8px] px-2 py-1.5 text-[11.5px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 max-lg:py-2.5",
                tab === item.id
                  ? "bg-white/[0.09] text-fg shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]"
                  : "text-muted hover:text-fg",
              )}
            >
              {item.label}
              {item.badge && item.badge > 0 ? (
                <span className="num ml-1.5 rounded-full bg-brand/15 px-1.5 text-[10px] leading-4 text-brand">
                  {item.badge}
                </span>
              ) : null}
            </button>
          ))}
        </div>
        {onCollapse ? (
          <button
            type="button"
            onClick={onCollapse}
            title="Plegar panel derecho"
            aria-label="Plegar panel derecho"
            className="inline-flex h-[32px] w-[30px] shrink-0 items-center justify-center rounded-[9px] border border-line bg-panel-2 text-muted transition-colors duration-150 hover:border-line-strong hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20"
          >
            <PanelRightClose className="h-3.5 w-3.5" />
          </button>
        ) : null}
      </div>
      {tab === "orders" ? (
        <>
          <OrderPanel {...orderPanel} />
          <SummaryCard {...summary} />
          <OrdersList orders={orders} onCancel={onCancelOrder} />
        </>
      ) : tab === "alerts" ? (
        <AlertsPanel {...alerts} />
      ) : (
        <LedgerPanel {...ledger} />
      )}
    </>
  );
}
