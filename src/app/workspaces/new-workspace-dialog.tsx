"use client";

import { Dialog as DialogPrimitive } from "radix-ui";
import { WorkspaceOnboarding, type WorkspaceOnboardingValues } from "@/components/workspaces/workspace-onboarding";

export type NewWorkspaceDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** While true the dialog cannot be dismissed: the request is already in flight. */
  isSubmitting: boolean;
  errorMessage: string | null;
  onSubmit: (values: WorkspaceOnboardingValues) => void | Promise<void>;
  /** Radix calls this when focus would return to the opener. `preventDefault()` to choose another target. */
  onCloseAutoFocus?: (event: Event) => void;
};

/**
 * Modal around the reusable «next» onboarding form. Radix supplies the focus
 * trap, Escape, scroll lock and `aria-modal`; the title and description are
 * required for the dialog to have an accessible name and description.
 */
export function NewWorkspaceDialog({ open, onOpenChange, isSubmitting, errorMessage, onSubmit, onCloseAutoFocus }: NewWorkspaceDialogProps) {
  const keepOpenWhileBusy = (event: Event) => {
    if (isSubmitting) event.preventDefault();
  };

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="modal-scrim fixed inset-0 z-50 duration-100 data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0" />
        <DialogPrimitive.Content
          onEscapeKeyDown={keepOpenWhileBusy}
          onInteractOutside={keepOpenWhileBusy}
          onCloseAutoFocus={onCloseAutoFocus}
          className="fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 flex-col gap-4 overflow-y-auto rounded-2xl bg-popover p-5 text-popover-foreground shadow-sm ring-1 ring-foreground/10 outline-hidden duration-100 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95"
        >
          <div className="flex flex-col gap-1.5">
            <DialogPrimitive.Title className="text-lg font-semibold">Nuevo espacio de trabajo</DialogPrimitive.Title>
            <DialogPrimitive.Description className="text-sm text-muted-foreground">
              Elegí un nombre para el nuevo espacio. Después podés cambiar entre tus espacios desde el selector.
            </DialogPrimitive.Description>
          </div>
          {/* No `autoFocus` on the field: Radix focuses the first tabbable element itself. Focusing it earlier,
              when React inserts the input, happens before the focus trap is listening, so the trap would not
              know where to return focus to if something else (e.g. the closing menu) took it. */}
          <WorkspaceOnboarding
            mode="next"
            hideHeader
            isSubmitting={isSubmitting}
            errorMessage={errorMessage}
            onSubmit={onSubmit}
            onCancel={() => onOpenChange(false)}
          />
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
