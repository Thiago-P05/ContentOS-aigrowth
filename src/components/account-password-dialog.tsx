"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Dialog as DialogPrimitive } from "radix-ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export const MIN_PASSWORD_LENGTH = 8;
const GENERIC_ERROR = "No se pudo actualizar la contraseña. Intentá de nuevo.";

export type PasswordValues = { currentPassword: string; newPassword: string; confirmPassword: string };
export type PasswordResult = { ok: true } | { ok: false; message: string; reauth: boolean };

/** Client-side checks only; the server validates again. Returns a message or null. */
export function validatePasswordValues(values: PasswordValues): string | null {
  if (!values.currentPassword) return "Ingresá tu contraseña actual.";
  if (values.newPassword.length < MIN_PASSWORD_LENGTH) return `La nueva contraseña debe tener al menos ${MIN_PASSWORD_LENGTH} caracteres.`;
  if (values.confirmPassword && values.confirmPassword !== values.newPassword) return "La confirmación no coincide con la nueva contraseña.";
  return null;
}

/** POSTs the exact `{currentPassword,newPassword}` body. Success only for a 2xx with `{status:'updated'}`. */
export async function submitPasswordChange(
  values: Pick<PasswordValues, "currentPassword" | "newPassword">,
  signal?: AbortSignal,
  fetchImpl: typeof fetch = fetch,
): Promise<PasswordResult> {
  try {
    const response = await fetchImpl("/api/auth/password", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      cache: "no-store",
      credentials: "same-origin",
      signal,
      body: JSON.stringify({ currentPassword: values.currentPassword, newPassword: values.newPassword }),
    });
    const body: unknown = await response.json().catch(() => null);
    if (response.ok && body && typeof body === "object" && (body as { status?: unknown }).status === "updated") return { ok: true };
    const error = body && typeof body === "object" ? (body as { error?: unknown }).error : null;
    const message = typeof error === "string" && error.trim() && error.length <= 300 ? error.trim() : GENERIC_ERROR;
    return { ok: false, message, reauth: response.status === 403 };
  } catch {
    return { ok: false, message: GENERIC_ERROR, reauth: false };
  }
}

function PasswordForm({ onClose, onBusyChange }: { onClose: () => void; onBusyChange: (busy: boolean) => void }) {
  const ids = { current: useId(), next: useId(), confirm: useId(), error: useId(), hint: useId() };
  const [values, setValues] = useState<PasswordValues>({ currentPassword: "", newPassword: "", confirmPassword: "" });
  const [error, setError] = useState<{ message: string; reauth: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const controller = useRef<AbortController | null>(null);

  // Fields live only while the dialog is mounted; closing it discards them. Abort anything in flight too.
  useEffect(
    () => () => {
      controller.current?.abort();
      onBusyChange(false);
    },
    [onBusyChange],
  );

  const change = (key: keyof PasswordValues) => (event: React.ChangeEvent<HTMLInputElement>) => {
    setValues((current) => ({ ...current, [key]: event.target.value }));
  };

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const problem = validatePasswordValues(values);
    if (problem) {
      setError({ message: problem, reauth: false });
      return;
    }
    setError(null);
    setBusy(true);
    onBusyChange(true);
    controller.current = new AbortController();
    const result = await submitPasswordChange(values, controller.current.signal);
    if (controller.current.signal.aborted) return;
    setBusy(false);
    onBusyChange(false);
    if (result.ok) {
      setValues({ currentPassword: "", newPassword: "", confirmPassword: "" });
      setDone(true);
    } else {
      if (result.reauth) setValues({ currentPassword: "", newPassword: "", confirmPassword: "" });
      setError({ message: result.message, reauth: result.reauth });
    }
  }

  if (done) {
    return (
      <div className="flex flex-col gap-4">
        <p role="status" className="text-sm text-foreground">
          Tu contraseña se actualizó correctamente.
        </p>
        <div className="flex justify-end">
          <Button type="button" size="lg" onClick={onClose}>
            Cerrar
          </Button>
        </div>
      </div>
    );
  }

  const invalid = error && !error.reauth ? true : undefined;
  const formElement = (
    <form onSubmit={onSubmit} noValidate aria-busy={busy || undefined} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={ids.current}>Contraseña actual</Label>
        <Input
          id={ids.current}
          type="password"
          name="currentPassword"
          autoComplete="current-password"
          required
          value={values.currentPassword}
          onChange={change("currentPassword")}
          disabled={busy}
          aria-invalid={invalid}
          aria-describedby={error ? ids.error : undefined}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={ids.next}>Nueva contraseña</Label>
        <Input
          id={ids.next}
          type="password"
          name="newPassword"
          autoComplete="new-password"
          required
          minLength={MIN_PASSWORD_LENGTH}
          value={values.newPassword}
          onChange={change("newPassword")}
          disabled={busy}
          aria-invalid={invalid}
          aria-describedby={ids.hint}
        />
        <p id={ids.hint} className="text-xs text-muted-foreground">
          Mínimo {MIN_PASSWORD_LENGTH} caracteres.
        </p>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={ids.confirm}>Confirmar nueva contraseña (opcional)</Label>
        <Input
          id={ids.confirm}
          type="password"
          name="confirmPassword"
          autoComplete="new-password"
          value={values.confirmPassword}
          onChange={change("confirmPassword")}
          disabled={busy}
          aria-invalid={invalid}
        />
      </div>

      {error ? (
        <div id={ids.error} role="alert" className="flex flex-col gap-2 text-sm text-destructive">
          <p>{error.message}</p>
        </div>
      ) : null}

      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" size="lg" onClick={onClose} disabled={busy}>
          Cancelar
        </Button>
        <Button type="submit" size="lg" disabled={busy}>
          {busy ? "Guardando…" : "Cambiar contraseña"}
        </Button>
      </div>
    </form>
  );

  return (
    <div className="flex flex-col gap-4">
      {formElement}
      {error?.reauth ? (
        // Sibling of the password form (no nested forms): the session needs a fresh sign-in, so offer the way out.
        <form action="/api/auth/logout" method="post" className="flex justify-end">
          <Button type="submit" variant="outline" size="lg">
            Volver a iniciar sesión
          </Button>
        </form>
      ) : null}
    </div>
  );
}

export type ChangePasswordDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Radix calls this when focus would go back to the opener; the menu uses it to return to its trigger. */
  onCloseAutoFocus?: (event: Event) => void;
};

/** Modal to change the current user's password. Radix supplies focus trap, Escape and aria-modal. */
export function ChangePasswordDialog({ open, onOpenChange, onCloseAutoFocus }: ChangePasswordDialogProps) {
  const [busy, setBusy] = useState(false);
  const keepOpenWhileBusy = (event: Event) => {
    if (busy) event.preventDefault();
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
            <DialogPrimitive.Title className="text-lg font-semibold">Cambiar contraseña</DialogPrimitive.Title>
            <DialogPrimitive.Description className="text-sm text-muted-foreground">
              Ingresá tu contraseña actual y elegí una nueva.
            </DialogPrimitive.Description>
          </div>
          <PasswordForm onClose={() => onOpenChange(false)} onBusyChange={setBusy} />
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
