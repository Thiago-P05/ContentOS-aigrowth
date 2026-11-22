"use client";

import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { CallbackNotice as CallbackNoticeData } from "./connections-model";

export type CallbackNoticeProps = {
  notice: CallbackNoticeData;
  /** Blocks the explicit «Activar» action while another request is running. */
  busy: boolean;
  onDismiss: () => void;
  onActivate: (workspaceId: string) => void;
};

/**
 * Banner for the return from a provider. Informational by design: it reports
 * that the user came back, or that it failed, and may offer an EXPLICIT button
 * to activate the workspace the URL names. It never activates anything itself
 * and never states that an account exists (the list does).
 */
export function CallbackNotice({ notice, busy, onDismiss, onActivate }: CallbackNoticeProps) {
  const isError = notice.tone === "error";
  return (
    <div
      role={isError ? "alert" : "status"}
      data-slot="callback-notice"
      className={`mx-auto mb-6 flex w-full max-w-2xl items-start gap-3 rounded-md px-3 py-2 text-sm ${
        isError ? "bg-danger-bg text-destructive" : "bg-muted text-foreground"
      }`}
    >
      <div className="flex min-w-0 flex-1 flex-col items-start gap-2">
        <p>{notice.message}</p>
        {notice.activate ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => onActivate(notice.activate!.id)}
          >
            Activar «{notice.activate.name}»
          </Button>
        ) : null}
      </div>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Cerrar aviso"
        className="-m-1.5 flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition hover:text-foreground"
      >
        <X className="size-4" aria-hidden="true" />
      </button>
    </div>
  );
}
