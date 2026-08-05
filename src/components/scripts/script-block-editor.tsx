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
    <div className="rounded-xl bg-background">
      <textarea
        value={block.content}
        onChange={(event) => onChange({ blocks: [{ ...block, content: event.target.value }] })}
        placeholder="Escribí el guion, los hooks, el desarrollo y el cierre..."
        className="min-h-[420px] w-full resize-y border-0 bg-transparent px-0 py-3 text-[15px] leading-7 text-foreground outline-none placeholder:text-muted-foreground focus-visible:!outline-none focus-visible:!shadow-none"
        aria-label="Contenido del guion"
      />
    </div>
  );
}
