"use client";

import { AlertDialog as AlertDialogPrimitive } from "radix-ui";
import { LoaderCircle } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { ScriptWorkflowColumn } from "@/lib/scripts";
import { WORKFLOW_COLUMN_DELETE_KEEPS_SCRIPTS, workflowColumnDeleteImpact } from "./workflow-states";

export type WorkflowColumnDeleteDialogProps = {
  /** Estado a eliminar; null = cerrado. */
  column: ScriptWorkflowColumn | null;
  /** Guiones que hoy están en ese estado (solo informativo: ninguno se borra). */
  scriptCount: number;
  /** La petición está en curso: el diálogo no se puede cerrar. */
  isDeleting: boolean;
  /** Algo más está guardando (movimientos, acciones masivas…): no se puede confirmar todavía. */
  isBlocked: boolean;
  errorMessage: string | null;
  onConfirm: () => void;
  onCancel: () => void;
  /** Radix devuelve el foco a un Trigger que este diálogo no tiene: hay que enviarlo a un destino explícito. */
  onCloseAutoFocus: (event: Event) => void;
};

/**
 * Confirmación antes de eliminar un estado. Es un `alertdialog`: Radix enfoca «Cancelar» (la acción segura) al abrir,
 * atrapa el foco y cierra con Escape. «Eliminar estado» no cierra por sí solo: cierra únicamente cuando el servidor confirma.
 */
export function WorkflowColumnDeleteDialog({
  column,
  scriptCount,
  isDeleting,
  isBlocked,
  errorMessage,
  onConfirm,
  onCancel,
  onCloseAutoFocus,
}: WorkflowColumnDeleteDialogProps) {
  // Conserva el último estado mientras corre la animación de salida para que el contenido no se vacíe.
  const [shown, setShown] = useState(column);
  if (column && column !== shown) setShown(column);

  const keepOpenWhileBusy = (event: Event) => {
    if (isDeleting) event.preventDefault();
  };

  return (
    <AlertDialogPrimitive.Root open={column !== null} onOpenChange={(next) => { if (!next && !isDeleting) onCancel(); }}>
      <AlertDialogPrimitive.Portal>
        <AlertDialogPrimitive.Overlay className="modal-scrim fixed inset-0 z-[80] duration-100 data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0" />
        <AlertDialogPrimitive.Content
          onEscapeKeyDown={keepOpenWhileBusy}
          onCloseAutoFocus={onCloseAutoFocus}
          aria-busy={isDeleting}
          className="fixed top-1/2 left-1/2 z-[80] flex max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 flex-col gap-4 overflow-y-auto rounded-2xl bg-popover p-5 text-popover-foreground shadow-sm ring-1 ring-foreground/10 outline-hidden duration-100 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95"
        >
          {shown ? (
            <>
              <div className="flex flex-col gap-1.5">
                <AlertDialogPrimitive.Title className="text-lg font-semibold">¿Eliminar el estado «{shown.name}»?</AlertDialogPrimitive.Title>
                <AlertDialogPrimitive.Description className="text-sm text-muted-foreground">
                  {WORKFLOW_COLUMN_DELETE_KEEPS_SCRIPTS}{" "}
                  {workflowColumnDeleteImpact(shown.name, scriptCount)}{" "}
                  El estado se elimina de forma permanente y deja de estar disponible en todas las vistas.
                </AlertDialogPrimitive.Description>
              </div>
              {errorMessage ? (
                <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-sm text-destructive">{errorMessage}</p>
              ) : null}
              <div className="flex justify-end gap-2">
                <AlertDialogPrimitive.Cancel asChild>
                  <Button type="button" variant="ghost" size="lg" disabled={isDeleting}>Cancelar</Button>
                </AlertDialogPrimitive.Cancel>
                <Button
                  type="button"
                  variant="destructive"
                  size="lg"
                  aria-disabled={isDeleting || isBlocked || undefined}
                  className={isDeleting || isBlocked ? "pointer-events-none opacity-60" : undefined}
                  onClick={() => {
                    if (!isDeleting && !isBlocked) onConfirm();
                  }}
                >
                  {isDeleting ? <LoaderCircle data-icon="inline-start" className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : null}
                  {isDeleting ? "Eliminando…" : errorMessage ? "Reintentar" : "Eliminar estado"}
                </Button>
              </div>
            </>
          ) : null}
        </AlertDialogPrimitive.Content>
      </AlertDialogPrimitive.Portal>
    </AlertDialogPrimitive.Root>
  );
}
