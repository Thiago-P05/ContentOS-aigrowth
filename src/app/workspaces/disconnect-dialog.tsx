"use client";

import { AlertDialog as AlertDialogPrimitive } from "radix-ui";
import { LoaderCircle } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { connectionLabel, platformName, type WorkspaceConnection } from "./connections-model";

export type DisconnectDialogProps = {
  /** The account to disconnect; null = closed. */
  connection: WorkspaceConnection | null;
  workspaceName: string;
  /** The request is in flight: the dialog cannot be dismissed. */
  isSubmitting: boolean;
  errorMessage: string | null;
  onConfirm: () => void;
  onCancel: () => void;
  /** Radix returns focus to a Trigger, which this dialog does not have. `preventDefault()` and focus a target. */
  onCloseAutoFocus: (event: Event) => void;
};

/**
 * Confirmation before disconnecting an account. An `alertdialog`: Radix
 * focuses «Cancelar» (the safe choice) on open, traps focus, and the dialog
 * has a title and a description. «Desconectar» does not close it by itself:
 * it closes only when the server confirms.
 */
export function DisconnectDialog({
  connection,
  workspaceName,
  isSubmitting,
  errorMessage,
  onConfirm,
  onCancel,
  onCloseAutoFocus,
}: DisconnectDialogProps) {
  // Keep the last account while the exit animation runs, so the content does not empty out.
  const [shown, setShown] = useState(connection);
  if (connection && connection !== shown) setShown(connection);

  const keepOpenWhileBusy = (event: Event) => {
    if (isSubmitting) event.preventDefault();
  };

  return (
    <AlertDialogPrimitive.Root open={connection !== null} onOpenChange={(next) => { if (!next && !isSubmitting) onCancel(); }}>
      <AlertDialogPrimitive.Portal>
        <AlertDialogPrimitive.Overlay className="modal-scrim fixed inset-0 z-50 duration-100 data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0" />
        <AlertDialogPrimitive.Content
          onEscapeKeyDown={keepOpenWhileBusy}
          onCloseAutoFocus={onCloseAutoFocus}
          className="fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 flex-col gap-4 overflow-y-auto rounded-2xl bg-popover p-5 text-popover-foreground shadow-sm ring-1 ring-foreground/10 outline-hidden duration-100 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95"
        >
          {shown ? (
            <>
              <div className="flex flex-col gap-1.5">
                <AlertDialogPrimitive.Title className="text-lg font-semibold">¿Desconectar esta cuenta?</AlertDialogPrimitive.Title>
                <AlertDialogPrimitive.Description className="text-sm text-muted-foreground">
                  {connectionLabel(shown)} ({platformName(shown.platform)}) dejará de estar conectada a «{workspaceName}». Podés volver a conectarla cuando quieras.
                </AlertDialogPrimitive.Description>
              </div>
              {errorMessage ? (
                <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-sm text-destructive">{errorMessage}</p>
              ) : null}
              <div className="flex justify-end gap-2">
                <AlertDialogPrimitive.Cancel asChild>
                  <Button type="button" variant="ghost" size="lg" disabled={isSubmitting}>Cancelar</Button>
                </AlertDialogPrimitive.Cancel>
                <Button
                  type="button"
                  variant="destructive"
                  size="lg"
                  aria-disabled={isSubmitting || undefined}
                  className={isSubmitting ? "pointer-events-none opacity-60" : undefined}
                  onClick={() => {
                    if (!isSubmitting) onConfirm();
                  }}
                >
                  {isSubmitting ? <LoaderCircle data-icon="inline-start" className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : null}
                  {isSubmitting ? "Desconectando…" : "Desconectar"}
                </Button>
              </div>
            </>
          ) : null}
        </AlertDialogPrimitive.Content>
      </AlertDialogPrimitive.Portal>
    </AlertDialogPrimitive.Root>
  );
}
