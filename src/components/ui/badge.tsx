import * as React from "react";
import { cn } from "@/lib/utils";

type BadgeVariant = "default" | "secondary" | "destructive" | "outline" | "success";

const variantClassName: Record<BadgeVariant, string> = {
  default: "bg-foreground text-background",
  secondary: "bg-surface-elevated text-secondary shadow-[var(--shadow-ring-light)]",
  destructive: "bg-danger-bg text-danger",
  outline: "bg-surface text-secondary shadow-[var(--shadow-ring-light)]",
  success: "bg-success-bg text-success",
};

function Badge({
  className,
  variant = "default",
  ...props
}: React.ComponentProps<"span"> & {
  variant?: BadgeVariant;
}) {
  return (
    <span
      data-slot="badge"
      className={cn(
        "inline-flex items-center justify-center rounded-[var(--r-pill)] px-2 py-0.5 text-[11px] font-medium leading-5 whitespace-nowrap",
        variantClassName[variant],
        className,
      )}
      {...props}
    />
  );
}

export { Badge };
