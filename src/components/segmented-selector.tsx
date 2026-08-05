import Link from "next/link";
import { cn } from "@/lib/utils";

type SegmentedOption = {
  label: string;
  value: string;
  disabled?: boolean;
};

type Props = {
  options: SegmentedOption[];
  active: string;
  buildHref: (value: string) => string;
  className?: string;
  variant?: "default" | "platform";
};

/** Link-based segmented control used by the dashboard and audience filters. */
export function SegmentedSelector({ options, active, buildHref, className, variant = "default" }: Props) {
  return (
    <div
      className={cn(
        "flex items-center rounded-lg border border-border bg-secondary p-1 shadow-float",
        className,
      )}
    >
      {options.map((option) => {
        const isActive = option.value === active;
        const platformClass = option.value === "instagram"
          ? isActive
            ? "bg-[linear-gradient(135deg,#f58529,#dd2a7b_46%,#8134af)] text-white shadow-[0_6px_16px_-9px_rgba(221,42,123,.9)]"
            : "border border-fuchsia-500/35 bg-fuchsia-500/5 text-fuchsia-700 hover:bg-fuchsia-500/10 dark:text-fuchsia-300"
          : option.value === "tiktok"
            ? isActive
              ? "bg-[linear-gradient(135deg,#111827,#020617)] text-white shadow-[0_6px_16px_-9px_rgba(15,23,42,.9)]"
              : "border border-slate-500/35 bg-slate-500/5 text-slate-700 hover:bg-slate-500/10 dark:text-slate-300"
            : option.value === "youtube"
              ? isActive
                ? "bg-[linear-gradient(135deg,#ff3131,#d60000)] text-white shadow-[0_6px_16px_-9px_rgba(220,0,0,.85)]"
                : "border border-red-500/35 bg-red-500/5 text-red-700 hover:bg-red-500/10 dark:text-red-300"
              : option.value === "linkedin"
                ? "border border-blue-500/35 bg-blue-500/10 text-blue-700 dark:text-blue-300"
                : "";
        const itemClass = cn(
          "inline-flex h-7 items-center rounded-md px-3 text-xs transition-colors",
          variant === "platform"
            ? platformClass
            : isActive
              ? "bg-surface-hover text-foreground shadow-sm"
              : "text-muted-foreground hover:text-foreground",
          option.disabled && "cursor-not-allowed opacity-70",
        );

        return option.disabled ? (
          <span key={option.value} aria-disabled="true" className={itemClass}>{option.label}</span>
        ) : (
          <Link
            key={option.value}
            href={buildHref(option.value)}
            aria-current={isActive ? "page" : undefined}
            className={itemClass}
          >
            {option.label}
          </Link>
        );
      })}
    </div>
  );
}
