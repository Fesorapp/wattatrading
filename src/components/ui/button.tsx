import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex select-none items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] text-[12.5px] font-medium transition-[background-color,border-color,color,box-shadow,opacity] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 focus-visible:ring-offset-0 disabled:pointer-events-none disabled:opacity-45 [&_svg]:pointer-events-none [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default:
          "border border-line bg-white/[0.05] text-fg hover:border-line-strong hover:bg-white/[0.09]",
        primary:
          "bg-[#22C55E] text-[#03130A] shadow-[0_10px_26px_-14px_rgba(34,197,94,0.9)] hover:bg-[#2FD56A] active:bg-[#1FB554]",
        danger:
          "bg-[#EF4444] text-[#1B0505] shadow-[0_10px_26px_-14px_rgba(239,68,68,0.9)] hover:bg-[#F45A5A] active:bg-[#DC3A3A]",
        secondary: "bg-panel-3 text-fg hover:bg-[#262B37]",
        outline:
          "border border-line-strong bg-transparent text-fg hover:bg-white/[0.05]",
        ghost: "text-muted hover:bg-white/[0.05] hover:text-fg",
        link: "text-brand underline-offset-4 hover:underline",
      },
      size: {
        default: "h-9 px-3.5",
        sm: "h-7 rounded-[8px] px-2.5 text-[11.5px]",
        lg: "h-10 px-4 text-[13px]",
        icon: "h-8 w-8",
        "icon-sm": "h-6 w-6 rounded-[7px]",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

function Button({
  className,
  variant,
  size,
  asChild = false,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : "button";
  return (
    <Comp
      data-slot="button"
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  );
}

export { Button, buttonVariants };
