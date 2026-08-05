"use client";

import { List, ListOrdered, MessageSquareQuote, Plus, Type } from "lucide-react";
import type { KeyboardEvent } from "react";
import type { ScriptBlock, ScriptBlockType, ScriptDocument } from "@/lib/scripts";

const BLOCK_TYPES: Array<{ type: ScriptBlockType; label: string; icon: typeof Type }> = [
  { type: "paragraph", label: "Texto", icon: Type },
  { type: "heading", label: "Título", icon: Type },
  { type: "bullet", label: "Lista", icon: List },
  { type: "numbered", label: "Numerada", icon: ListOrdered },
  { type: "quote", label: "Cita", icon: MessageSquareQuote },
];

function makeBlock(): ScriptBlock {
  return { id: `block-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, type: "paragraph", content: "" };
}

export function ScriptBlockEditor({
  value,
  onChange,
}: {
  value: ScriptDocument;
  onChange: (document: ScriptDocument) => void;
}) {
  const updateBlock = (blockId: string, patch: Partial<ScriptBlock>) => {
    onChange({ blocks: value.blocks.map((block) => (block.id === blockId ? { ...block, ...patch } : block)) });
  };

  const addBlock = (afterIndex: number) => {
    const next = [...value.blocks];
    next.splice(afterIndex + 1, 0, makeBlock());
    onChange({ blocks: next });
  };

  const removeBlock = (blockId: string) => {
    const next = value.blocks.filter((block) => block.id !== blockId);
    onChange({ blocks: next.length ? next : [makeBlock()] });
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>, index: number, block: ScriptBlock) => {
    if (event.key === "Backspace" && !block.content && value.blocks.length > 1) {
      event.preventDefault();
      removeBlock(block.id);
    }
    if (event.key === "Enter" && !event.shiftKey && !block.content.trim()) {
      event.preventDefault();
      addBlock(index);
    }
  };

  return (
    <div className="space-y-1">
      {value.blocks.map((block, index) => {
        const type = BLOCK_TYPES.find((option) => option.type === block.type) ?? BLOCK_TYPES[0];
        const showSlashMenu = block.content === "/";

        return (
          <div key={block.id} className="group relative flex gap-2 rounded-lg px-1 py-1 hover:bg-surface-elevated/40">
            <div className="mt-1.5 flex w-6 shrink-0 flex-col items-center opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
              <button
                type="button"
                onClick={() => addBlock(index)}
                className="flex size-5 items-center justify-center rounded text-muted hover:bg-surface hover:text-foreground"
                aria-label="Agregar bloque"
              >
                <Plus className="size-3.5" />
              </button>
              <select
                value={block.type}
                onChange={(event) => updateBlock(block.id, { type: event.target.value as ScriptBlockType })}
                className="mt-1 h-5 w-5 cursor-pointer appearance-none rounded bg-transparent text-transparent outline-none"
                aria-label={`Tipo de bloque: ${type.label}`}
              >
                {BLOCK_TYPES.map((option) => <option key={option.type} value={option.type}>{option.label}</option>)}
              </select>
            </div>
            <div className="min-w-0 flex-1">
              <div className="relative">
                {block.type === "bullet" ? <span className="pointer-events-none absolute left-2 top-2 text-sm text-muted">-</span> : null}
                <textarea
                  value={block.content}
                  onChange={(event) => updateBlock(block.id, { content: event.target.value })}
                  onKeyDown={(event) => handleKeyDown(event, index, block)}
                  placeholder={index === 0 ? "Escribí / para transformar este bloque" : "Escribí algo..."}
                  rows={block.type === "heading" ? 1 : 2}
                  className={[
                    "w-full resize-none border-0 bg-transparent px-1 py-1.5 text-foreground outline-none placeholder:text-muted focus:ring-0",
                    block.type === "heading" ? "text-xl font-semibold tracking-[-0.03em]" : "text-sm leading-6",
                    block.type === "bullet" ? "pl-6" : "",
                    block.type === "numbered" ? "pl-7" : "",
                    block.type === "quote" ? "border-l-2 border-line-strong pl-3 text-secondary italic" : "",
                  ].join(" ")}
                />
                {block.type === "numbered" ? <span className="pointer-events-none absolute left-2 top-2 text-xs text-muted">{index + 1}.</span> : null}
              </div>
              {showSlashMenu ? (
                <div className="absolute z-20 mt-1 w-52 rounded-lg border border-line bg-surface p-1 shadow-xl">
                  <p className="px-2 py-1.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-muted">Convertir en</p>
                  {BLOCK_TYPES.map((option) => {
                    const OptionIcon = option.icon;
                    return (
                      <button
                        key={option.type}
                        type="button"
                        onClick={() => updateBlock(block.id, { type: option.type, content: "" })}
                        className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm text-secondary hover:bg-surface-elevated hover:text-foreground"
                      >
                        <OptionIcon className="size-3.5" />
                        {option.label}
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </div>
          </div>
        );
      })}
      <button
        type="button"
        onClick={() => addBlock(value.blocks.length - 1)}
        className="ml-7 flex items-center gap-1.5 px-2 py-2 text-xs text-muted transition hover:text-foreground"
      >
        <Plus className="size-3.5" />
        Agregar bloque
      </button>
    </div>
  );
}
