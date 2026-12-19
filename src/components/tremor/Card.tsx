// Tremor Card [v1.0.0] adaptado a los tokens de Wattatrading — https://tremor.so
import * as React from "react";
import { cn } from "@/lib/utils";

function Card({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="tremor-card"
      tremor-id="tremor-raw"
      className={cn(
        "relative w-full rounded-[12px] border border-line bg-panel p-4 text-left shadow-[var(--shadow-panel)]",
        className,
      )}
      {...props}
    />
  );
}

export { Card };
