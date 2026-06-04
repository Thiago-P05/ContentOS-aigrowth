"use client";

import { Fragment } from "react";

function renderInline(text: string, key: string) {
  const parts = text.split(/(\*\*[^*\n]+\*\*|\*[^*\n]+\*|`[^`\n]+`)/g);
  return (
    <Fragment key={key}>
      {parts.map((part, i) => {
        if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
          return <strong key={i} className="font-semibold text-foreground">{part.slice(2, -2)}</strong>;
        }
        if (part.startsWith("*") && part.endsWith("*") && part.length > 2 && !part.startsWith("**")) {
          return <em key={i}>{part.slice(1, -1)}</em>;
        }
        if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
          return (
            <code key={i} className="rounded bg-surface-elevated px-1 py-0.5 font-mono text-[0.85em] text-foreground">
              {part.slice(1, -1)}
            </code>
          );
        }
        return <Fragment key={i}>{part}</Fragment>;
      })}
    </Fragment>
  );
}

type Block =
  | { type: "h2"; text: string }
  | { type: "h3"; text: string }
  | { type: "h4"; text: string }
  | { type: "hr" }
  | { type: "code"; lang: string; text: string }
  | { type: "ul"; items: string[] }
  | { type: "ol"; items: string[] }
  | { type: "p"; text: string }
  | { type: "spacer" };

function parseBlocks(content: string): Block[] {
  const lines = content.split("\n");
  const blocks: Block[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i]!;
    const trimmed = line.trim();

    if (!trimmed) {
      if (blocks.length > 0 && blocks[blocks.length - 1]!.type !== "spacer") {
        blocks.push({ type: "spacer" });
      }
      i++;
      continue;
    }

    if (trimmed.startsWith("```")) {
      const lang = trimmed.slice(3).trim();
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i]!.trim().startsWith("```")) {
        codeLines.push(lines[i]!);
        i++;
      }
      i++;
      blocks.push({ type: "code", lang, text: codeLines.join("\n") });
      continue;
    }

    if (trimmed.startsWith("#### ")) {
      blocks.push({ type: "h4", text: trimmed.slice(5) });
      i++;
      continue;
    }

    if (trimmed.startsWith("### ")) {
      blocks.push({ type: "h3", text: trimmed.slice(4) });
      i++;
      continue;
    }

    if (trimmed.startsWith("## ")) {
      blocks.push({ type: "h2", text: trimmed.slice(3) });
      i++;
      continue;
    }

    if (trimmed === "---" || trimmed === "***" || trimmed === "___") {
      blocks.push({ type: "hr" });
      i++;
      continue;
    }

    if (/^[-*•] /.test(trimmed)) {
      const items: string[] = [trimmed.replace(/^[-*•] /, "")];
      i++;
      while (i < lines.length && /^[-*•] /.test((lines[i] ?? "").trim())) {
        items.push((lines[i]!).trim().replace(/^[-*•] /, ""));
        i++;
      }
      blocks.push({ type: "ul", items });
      continue;
    }

    if (/^\d+\. /.test(trimmed)) {
      const items: string[] = [trimmed.replace(/^\d+\. /, "")];
      i++;
      while (i < lines.length && /^\d+\. /.test((lines[i] ?? "").trim())) {
        items.push((lines[i]!).trim().replace(/^\d+\. /, ""));
        i++;
      }
      blocks.push({ type: "ol", items });
      continue;
    }

    blocks.push({ type: "p", text: trimmed });
    i++;
  }

  return blocks;
}

export function MarkdownMessage({ content }: { content: string }) {
  const blocks = parseBlocks(content);

  return (
    <div className="space-y-2 text-[15px] leading-[1.75] text-foreground">
      {blocks.map((block, i) => {
        const key = String(i);
        switch (block.type) {
          case "h2":
            return (
              <h2 key={key} className="mt-4 text-[0.95rem] font-semibold text-foreground first:mt-0">
                {renderInline(block.text, key)}
              </h2>
            );
          case "h3":
            return (
              <h3 key={key} className="mt-3 text-[0.875rem] font-semibold text-foreground first:mt-0">
                {renderInline(block.text, key)}
              </h3>
            );
          case "h4":
            return (
              <h4 key={key} className="text-[0.875rem] font-medium text-foreground">
                {renderInline(block.text, key)}
              </h4>
            );
          case "hr":
            return <hr key={key} className="my-3 border-line" />;
          case "code":
            return (
              <pre key={key} className="overflow-x-auto rounded-xl border border-white/[0.06] bg-white/[0.04] px-4 py-3 text-[13px] leading-relaxed">
                <code className="font-mono text-neutral-200">{block.text}</code>
              </pre>
            );
          case "spacer":
            return <div key={key} className="h-1" />;
          case "ul":
            return (
              <ul key={key} className="space-y-1.5 pl-1">
                {block.items.map((item, j) => (
                  <li key={j} className="flex gap-2.5">
                    <span className="mt-[0.6em] size-1.5 shrink-0 rounded-full bg-muted" />
                    <span>{renderInline(item, key + "-" + j)}</span>
                  </li>
                ))}
              </ul>
            );
          case "ol":
            return (
              <ol key={key} className="space-y-1.5 pl-1">
                {block.items.map((item, j) => (
                  <li key={j} className="flex gap-2.5">
                    <span className="shrink-0 tabular-nums text-muted">{j + 1}.</span>
                    <span>{renderInline(item, key + "-" + j)}</span>
                  </li>
                ))}
              </ol>
            );
          case "p":
            return <p key={key}>{renderInline(block.text, key)}</p>;
        }
      })}
    </div>
  );
}
