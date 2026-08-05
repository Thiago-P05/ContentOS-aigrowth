"use client";

import type { ScriptDocument } from "@/lib/scripts";

export function ScriptBlockEditor({
  value,
  onChange,
}: {
  value: ScriptDocument;
  onChange: (document: ScriptDocument) => void;
}) {
  const block = value.blocks[0];

  return (
    <div className="rounded-xl border border-line bg-background p-1 shadow-[var(--shadow-ring-light)] transition focus-within:border-line-strong focus-within:shadow-[var(--shadow-focus)]">
      <textarea
        value={block.content}
        onChange={(event) => onChange({ blocks: [{ ...block, content: event.target.value }] })}
        placeholder="Escribí el guion, los hooks, el desarrollo y el cierre..."
        className="min-h-[420px] w-full resize-y border-0 bg-transparent px-4 py-3 text-[15px] leading-7 text-foreground outline-none placeholder:text-muted-foreground"
        aria-label="Contenido del guion"
      />
    </div>
  );
}
