"use client";

import { useId } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

/**
 * Content type with its criterion on demand: hover shows it, keyboard and touch
 * open it, and screen readers get it as the button's description.
 */
export function ContentKindLabel({ kind, criterion }: { kind: string; criterion?: string | null }) {
  const descriptionId = useId();

  if (!criterion) return <>{kind}</>;

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          title={criterion}
          aria-describedby={descriptionId}
          className="cursor-help underline decoration-dotted underline-offset-2 [text-transform:inherit]"
        >
          {kind}
        </button>
      </PopoverTrigger>
      <span id={descriptionId} className="sr-only">
        {criterion}
      </span>
      <PopoverContent className="w-64 text-caption normal-case tracking-normal">{criterion}</PopoverContent>
    </Popover>
  );
}
