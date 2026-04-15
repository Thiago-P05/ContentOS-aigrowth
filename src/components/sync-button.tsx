"use client";

import { LoaderCircle, RefreshCw } from "lucide-react";
import { useState, useTransition } from "react";
import type { PlatformFilter } from "@/lib/types";

export function SyncButton({
  enabled,
  platform = "all",
  connectionId = null,
  mode = "full",
  label,
}: {
  enabled: boolean;
  platform?: PlatformFilter;
  connectionId?: string | null;
  mode?: "dashboard" | "full";
  label?: string;
}) {
  const [status, setStatus] = useState<"idle" | "done" | "error">("idle");
  const [message, setMessage] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleSync() {
    if (!enabled) {
      return;
    }

    setMessage(null);
    setStatus("idle");

    startTransition(async () => {
      try {
        const response = await fetch("/api/sync/run", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            platform,
            connectionId,
            mode,
          }),
        });
        const payload = (await response.json()) as { message?: string; error?: string };

        if (!response.ok) {
          throw new Error(payload.error ?? "No se pudo correr la sincronizacion.");
        }

        setStatus("done");
        setMessage(payload.message ?? "Sincronizacion completada.");
      } catch (error) {
        setStatus("error");
        setMessage(error instanceof Error ? error.message : "No se pudo sincronizar.");
      }
    });
  }

  return (
    <div className="flex items-center gap-4">
      <button
        type="button"
        onClick={handleSync}
        disabled={!enabled || isPending}
        className="inline-flex items-center gap-2 rounded-[var(--r-sm)] border border-line px-3.5 py-2 text-[13px] font-medium text-muted transition hover:border-line-strong hover:text-foreground disabled:cursor-not-allowed disabled:opacity-35"
      >
        {isPending ? (
          <LoaderCircle className="size-3.5 animate-spin" />
        ) : (
          <RefreshCw className="size-3.5" />
        )}
        {label ?? (mode === "full" ? "Sincronizar" : "Refresh dashboard")}
      </button>
      {message ? (
        <p className={status === "error" ? "text-[12px] text-danger" : "text-[12px] text-muted"}>
          {message}
        </p>
      ) : null}
    </div>
  );
}
