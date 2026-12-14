"use client";

import { useState } from "react";
import { ExternalLink, Copy } from "lucide-react";

export function PublicationLink({ url, label }: { url: string; label: string }) {
  const [status, setStatus] = useState<"idle" | "copied" | "manual">("idle");
  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setStatus("copied");
    } catch {
      setStatus("manual");
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 pb-3 text-xs">
      <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 hover:underline">
        Ver en {label} <ExternalLink aria-hidden className="size-3" />
      </a>
      <button type="button" onClick={copy} className="inline-flex items-center gap-1 text-sky-600 hover:underline dark:text-sky-300">
        <Copy aria-hidden className="size-3" />
        <span aria-live="polite">{status === "copied" ? "Copiado" : "Copiar enlace"}</span>
      </button>
      {status === "manual" ? (
        <input aria-label={`Enlace de ${label}`} className="w-full min-w-0 rounded border p-1" readOnly value={url}
          onFocus={event => event.currentTarget.select()} onClick={event => event.currentTarget.select()} />
      ) : null}
    </div>
  );
}
