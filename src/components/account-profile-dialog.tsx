"use client";

import { LoaderCircle } from "lucide-react";
import { Dialog as DialogPrimitive } from "radix-ui";
import { Button } from "@/components/ui/button";
import { AccountAvatar } from "./account-avatar";
import { useAccountProfile, type AccountProfileState } from "./account-profile";

export const PROFILE_LOAD_ERROR = "No pudimos cargar tu perfil. Probá de nuevo.";
export const PROFILE_NO_EMAIL = "Esta cuenta no tiene un correo asociado.";

/**
 * What the profile dialog shows for each state of the profile request. Presentational on purpose
 * (no hooks, no portal): the dialog below feeds it, and server rendering can check every state.
 * Read-only: there is nothing to edit here and no photo upload.
 */
export function AccountProfileDetails({ state, onRetry }: { state: AccountProfileState; onRetry: () => void }) {
  if (state.status === "loading") {
    return (
      <p role="status" aria-busy="true" className="flex items-center gap-2 text-sm text-muted-foreground">
        <LoaderCircle aria-hidden="true" className="size-4 animate-spin motion-reduce:animate-none" />
        Cargando tu perfil…
      </p>
    );
  }

  if (state.status === "error") {
    return (
      <div role="alert" data-slot="account-profile-error" className="flex flex-col items-start gap-3 rounded-md bg-danger-bg px-3 py-3 text-sm text-destructive">
        <p>{PROFILE_LOAD_ERROR}</p>
        <Button type="button" variant="outline" size="lg" onClick={onRetry}>
          Reintentar
        </Button>
      </div>
    );
  }

  const { name, email, avatarUrl } = state.profile;
  return (
    <div data-slot="account-profile-details" className="flex items-start gap-4">
      <AccountAvatar name={name} avatarUrl={avatarUrl} className="size-14 text-lg" />
      <dl className="flex min-w-0 flex-1 flex-col gap-3 text-sm">
        <div className="flex flex-col gap-0.5">
          <dt className="text-xs text-muted-foreground">Nombre</dt>
          <dd className="break-words font-medium text-foreground">{name}</dd>
        </div>
        <div className="flex flex-col gap-0.5">
          <dt className="text-xs text-muted-foreground">Correo electrónico</dt>
          <dd className={email ? "break-all text-foreground" : "text-muted-foreground"}>{email ?? PROFILE_NO_EMAIL}</dd>
        </div>
      </dl>
    </div>
  );
}

export type AccountProfileDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Radix calls this when focus would go back to the opener; the menu uses it to return to its trigger. */
  onCloseAutoFocus?: (event: Event) => void;
};

/**
 * Read-only view of the signed-in user's profile (photo or initials, name, email), opened from
 * «Ver perfil». It reads the profile the shell already loaded, so it never fetches on its own;
 * «Reintentar» asks the provider to load it again. Radix supplies the focus trap, Escape and aria-modal.
 */
export function AccountProfileDialog({ open, onOpenChange, onCloseAutoFocus }: AccountProfileDialogProps) {
  const state = useAccountProfile();

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="modal-scrim fixed inset-0 z-50 duration-100 data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0" />
        <DialogPrimitive.Content
          onCloseAutoFocus={onCloseAutoFocus}
          className="fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 flex-col gap-4 overflow-y-auto rounded-2xl bg-popover p-5 text-popover-foreground shadow-sm ring-1 ring-foreground/10 outline-hidden duration-100 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95"
        >
          <div className="flex flex-col gap-1.5">
            <DialogPrimitive.Title className="text-lg font-semibold">Tu perfil</DialogPrimitive.Title>
            <DialogPrimitive.Description className="text-sm text-muted-foreground">
              Los datos de la cuenta con la que iniciaste sesión.
            </DialogPrimitive.Description>
          </div>
          <AccountProfileDetails state={state} onRetry={state.reload} />
          <div className="flex justify-end">
            <DialogPrimitive.Close asChild>
              <Button type="button" variant="ghost" size="lg">
                Cerrar
              </Button>
            </DialogPrimitive.Close>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
