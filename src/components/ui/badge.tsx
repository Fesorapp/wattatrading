import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-medium leading-none whitespace-nowrap",
  {
    variants: {
      variant: {
        neutral: "border-line bg-white/[0.04] text-muted",
        outline: "border-line-strong bg-transparent text-fg",
        up: "border-up/25 bg-up/10 text-up",
        down: "border-down/25 bg-down/10 text-down",
        warn: "border-warn/25 bg-warn/10 text-warn",
      },
    },
    defaultVariants: {
      variant: "neutral",
    },
  },
);

function Badge({
  className,
  variant,
  ...props
}: React.ComponentProps<"span"> & VariantProps<typeof badgeVariants>) {
  return (
    <span
      data-slot="badge"
      className={cn(badgeVariants({ variant }), className)}
      {...props}
    />
  );
}

export { Badge, badgeVariants };
