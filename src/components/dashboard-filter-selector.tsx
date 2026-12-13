"use client";

import type { MouseEvent } from "react";
import { cn } from "@/lib/utils";

type DashboardFilterOption = {
  label: string;
  value: string;
  disabled?: boolean;
};

type Props = {
  options: DashboardFilterOption[];
  active: string;
  buildHref: (value: string) => string;
  /** When set, primary clicks are handled in place instead of navigating. */
  onSelect?: (value: string) => void;
  /** Warms the next selection on hover/focus (bounded by the caller). */
  onIntent?: (value: string) => void;
  pendingValue?: string | null;
  className?: string;
};

/**
 * Dashboard filters that keep a real href (reload/new-tab friendly) but let the
 * dashboard swap an already-warmed platform without a server navigation.
 */
export function DashboardFilterSelector({
  options,
  active,
  buildHref,
  onSelect,
  onIntent,
  pendingValue = null,
  className,
}: Props) {
  function handleClick(event: MouseEvent<HTMLAnchorElement>, option: DashboardFilterOption) {
    if (option.disabled || !onSelect) {
      return;
    }

    // Modified clicks keep native behavior: new tab, save, etc.
    if (
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }

    event.preventDefault();
    onSelect(option.value);
  }

  return (
    <div
      className={cn(
        "flex items-center rounded-lg border border-border bg-secondary p-1 shadow-float",
        className,
      )}
    >
      {options.map((option) => {
        const isActive = option.value === active;
        const isPending = option.value === pendingValue;
        const itemClass = cn(
          "relative inline-flex h-7 items-center rounded-md px-3 text-xs transition-colors",
          isActive
            ? "bg-surface-hover text-foreground shadow-sm"
            : "text-muted-foreground hover:text-foreground",
          option.disabled && "cursor-not-allowed opacity-70",
          isPending &&
            "after:absolute after:inset-x-2 after:bottom-0.5 after:h-px after:animate-pulse after:bg-success",
        );

        if (option.disabled) {
          return (
            <span key={option.value} aria-disabled="true" className={itemClass}>
              {option.label}
            </span>
          );
        }

        return (
          <a
            key={option.value}
            href={buildHref(option.value)}
            aria-current={isActive ? "page" : undefined}
            aria-busy={isPending || undefined}
            data-pending={isPending || undefined}
            className={itemClass}
            onClick={(event) => handleClick(event, option)}
            onPointerEnter={() => {
              if (!isActive) {
                onIntent?.(option.value);
              }
            }}
            onFocus={() => {
              if (!isActive) {
                onIntent?.(option.value);
              }
            }}
          >
            {option.label}
            {isPending ? <span className="sr-only"> (cargando)</span> : null}
          </a>
        );
      })}
    </div>
  );
}
