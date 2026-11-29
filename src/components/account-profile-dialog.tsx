"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Camera, Check, LoaderCircle } from "lucide-react";
import { Dialog as DialogPrimitive } from "radix-ui";
import { Button } from "@/components/ui/button";
import { AccountAvatar } from "./account-avatar";
import { parseAccountProfile, useAccountProfile, type AccountProfile, type AccountProfileState } from "./account-profile";

export const PROFILE_LOAD_ERROR = "No pudimos cargar tu perfil. Probá de nuevo.";
export const PROFILE_NO_EMAIL = "Esta cuenta no tiene un correo asociado.";

/** Same limits as `POST /api/auth/profile/avatar`; the server validates again (size, declared type and file signature). */
export const MAX_AVATAR_BYTES = 2 * 1024 * 1024;
export const AVATAR_MIME_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;
export type AvatarMime = (typeof AVATAR_MIME_TYPES)[number];
const AVATAR_ACCEPT = AVATAR_MIME_TYPES.join(",");

export const AVATAR_TYPE_ERROR = "Elegí una imagen PNG, JPG o WebP.";
export const AVATAR_EMPTY_ERROR = "El archivo está vacío. Elegí otra imagen.";
export const AVATAR_SIZE_ERROR = "La imagen pesa más de 2 MB. Elegí una más liviana.";
const AVATAR_GENERIC_ERROR = "No pudimos guardar tu foto por ahora. Probá de nuevo en unos minutos.";
const AVATAR_CONNECTION_ERROR = "No pudimos subir tu foto. Revisá tu conexión e intentá de nuevo.";
const AVATAR_STATUS_MESSAGES: Record<number, string> = {
  400: "No pudimos leer esa imagen. Usá un PNG, JPG o WebP.",
  401: "Tu sesión venció. Volvé a iniciar sesión para cambiar la foto.",
  403: "No pudimos verificar la solicitud. Recargá la página e intentá de nuevo.",
  413: AVATAR_SIZE_ERROR,
};

/** Identifies the image container from its first bytes (the extension and `File.type` are only hints). */
export function sniffAvatarMime(bytes: Uint8Array): AvatarMime | null {
  const startsWith = (signature: number[], offset = 0) => signature.every((value, index) => bytes[index + offset] === value);
  if (bytes.length >= 8 && startsWith([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (bytes.length >= 3 && startsWith([0xff, 0xd8, 0xff])) return "image/jpeg";
  if (bytes.length >= 12 && startsWith([0x52, 0x49, 0x46, 0x46]) && startsWith([0x57, 0x45, 0x42, 0x50], 8)) return "image/webp";
  return null;
}

/** Cheap pre-check before anything is read or sent: allowed type (never SVG or GIF), not empty, at most 2 MB. */
export function validateAvatarFile(file: { size: number; type: string }): string | null {
  if (!(AVATAR_MIME_TYPES as readonly string[]).includes(file.type)) return AVATAR_TYPE_ERROR;
  if (file.size <= 0) return AVATAR_EMPTY_ERROR;
  if (file.size > MAX_AVATAR_BYTES) return AVATAR_SIZE_ERROR;
  return null;
}

export type AvatarUploadResult = { ok: true; profile: AccountProfile } | { ok: false; message: string };

/**
 * POSTs the file itself (no FormData) to the same-origin avatar route with the image's real type as
 * `Content-Type`. Success only for a 2xx whose body carries a valid profile with a photo. No preview
 * and no object URL: the new photo is shown from the URL the server returns. Nothing is logged.
 */
export async function uploadAccountAvatar(
  file: File,
  signal?: AbortSignal,
  fetchImpl: typeof fetch = fetch,
): Promise<AvatarUploadResult> {
  const problem = validateAvatarFile(file);
  if (problem) return { ok: false, message: problem };

  let mime: AvatarMime | null;
  try {
    mime = sniffAvatarMime(new Uint8Array(await file.slice(0, 12).arrayBuffer()));
  } catch {
    return { ok: false, message: AVATAR_TYPE_ERROR };
  }
  if (!mime) return { ok: false, message: AVATAR_TYPE_ERROR };

  let response: Response;
  try {
    response = await fetchImpl("/api/auth/profile/avatar", {
      method: "POST",
      headers: { "Content-Type": mime },
      body: file,
      cache: "no-store",
      credentials: "same-origin",
      redirect: "error",
      signal,
    });
  } catch {
    return { ok: false, message: AVATAR_CONNECTION_ERROR };
  }

  if (!response.ok) {
    // Release the connection cleanly; the body is not needed.
    await response.arrayBuffer().catch(() => undefined);
    return { ok: false, message: AVATAR_STATUS_MESSAGES[response.status] ?? AVATAR_GENERIC_ERROR };
  }
  const profile = parseAccountProfile(await response.json().catch(() => null));
  // A 2xx that does not hand back a usable photo is not a success we can show.
  if (!profile?.avatarUrl) return { ok: false, message: AVATAR_GENERIC_ERROR };
  return { ok: true, profile };
}

export type AvatarUploadStatus =
  | { kind: "idle" }
  | { kind: "uploading" }
  | { kind: "success" }
  | { kind: "error"; message: string };

/**
 * «Cambiar foto» control: a real button that opens a native file picker (the input is hidden and the
 * button is the focusable control). Presentational: it only reports the chosen file. While uploading
 * the button stays focusable (aria-disabled) so keyboard focus is never lost, and a polite live
 * region announces progress and the result; a failure is an alert.
 */
export function AccountPhotoField({
  status,
  hasPhoto,
  onFile,
}: {
  status: AvatarUploadStatus;
  hasPhoto: boolean;
  onFile: (file: File) => void;
}) {
  const ids = { help: useId(), error: useId() };
  const inputRef = useRef<HTMLInputElement>(null);
  const uploading = status.kind === "uploading";
  const error = status.kind === "error" ? status.message : null;

  return (
    <div data-slot="account-photo" className="flex flex-col items-start gap-2">
      <input
        ref={inputRef}
        type="file"
        hidden
        accept={AVATAR_ACCEPT}
        data-slot="account-photo-input"
        onChange={(event) => {
          const input = event.currentTarget;
          const file = input.files?.[0];
          // Reset so choosing the same file again (after an error) still fires `change`.
          input.value = "";
          if (file) onFile(file);
        }}
      />
      <Button
        type="button"
        variant="outline"
        size="lg"
        data-slot="account-photo-button"
        aria-disabled={uploading || undefined}
        aria-describedby={error ? `${ids.help} ${ids.error}` : ids.help}
        // No pointer-events-none: a click while uploading must land on the button (and be ignored), not fall through and steal focus.
        className="max-sm:h-11 aria-disabled:cursor-not-allowed aria-disabled:opacity-50 aria-disabled:hover:bg-background dark:aria-disabled:hover:bg-transparent"
        onClick={() => {
          if (!uploading) inputRef.current?.click();
        }}
      >
        {uploading ? (
          <LoaderCircle aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
        ) : (
          <Camera aria-hidden="true" />
        )}
        {hasPhoto ? "Cambiar foto" : "Subir foto"}
      </Button>
      <p id={ids.help} role="status" className="flex items-center gap-1.5 text-xs text-muted-foreground">
        {uploading ? (
          "Subiendo tu foto…"
        ) : status.kind === "success" ? (
          <>
            <Check aria-hidden="true" className="size-3.5 shrink-0" />
            <span className="text-foreground">Tu foto se actualizó.</span>
          </>
        ) : (
          "PNG, JPG o WebP. Hasta 2 MB."
        )}
      </p>
      {error ? (
        <p id={ids.error} role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/**
 * Owns the upload: validates, sends, and on success publishes the returned profile through the
 * provider so the dialog and every account trigger switch to the new photo at once, without a reload.
 */
function AccountPhotoEditor({ hasPhoto, onBusyChange }: { hasPhoto: boolean; onBusyChange: (busy: boolean) => void }) {
  const { replaceProfile } = useAccountProfile();
  const [status, setStatus] = useState<AvatarUploadStatus>({ kind: "idle" });
  const controller = useRef<AbortController | null>(null);
  const inFlight = useRef(false);

  // Leaving the page (or unmounting the shell) abandons the request; the dialog itself cannot close while busy.
  useEffect(
    () => () => {
      controller.current?.abort();
      onBusyChange(false);
    },
    [onBusyChange],
  );

  async function onFile(file: File) {
    if (inFlight.current) return;
    const problem = validateAvatarFile(file);
    if (problem) {
      setStatus({ kind: "error", message: problem });
      return;
    }
    inFlight.current = true;
    setStatus({ kind: "uploading" });
    onBusyChange(true);
    const abort = new AbortController();
    controller.current = abort;
    const result = await uploadAccountAvatar(file, abort.signal);
    if (abort.signal.aborted) return;
    inFlight.current = false;
    onBusyChange(false);
    if (result.ok) {
      replaceProfile(result.profile);
      setStatus({ kind: "success" });
    } else {
      setStatus({ kind: "error", message: result.message });
    }
  }

  return <AccountPhotoField status={status} hasPhoto={hasPhoto} onFile={onFile} />;
}

/**
 * What the profile dialog shows for each state of the profile request. Presentational on purpose
 * (no portal, no profile hooks): the dialog below feeds it, and server rendering can check every
 * state. The profile data is read-only; `photo` (the dialog passes the photo control) is rendered
 * only once the profile is ready, so without it there is nothing to edit.
 */
export function AccountProfileDetails({
  state,
  onRetry,
  photo,
}: {
  state: AccountProfileState;
  onRetry: () => void;
  photo?: ReactNode;
}) {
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
    <>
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
      {photo}
    </>
  );
}

export type AccountProfileDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Radix calls this when focus would go back to the opener; the menu uses it to return to its trigger. */
  onCloseAutoFocus?: (event: Event) => void;
};

/**
 * View of the signed-in user's profile (photo or initials, name, email), opened from «Ver perfil»,
 * with «Cambiar foto». It reads the profile the shell already loaded, so it never fetches on its own;
 * «Reintentar» asks the provider to load it again. While a photo is uploading the dialog cannot be
 * dismissed (Escape, outside click and «Cerrar» are held) so the result is never lost. Radix supplies
 * the focus trap, Escape and aria-modal.
 */
export function AccountProfileDialog({ open, onOpenChange, onCloseAutoFocus }: AccountProfileDialogProps) {
  const state = useAccountProfile();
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
            <DialogPrimitive.Title className="text-lg font-semibold">Tu perfil</DialogPrimitive.Title>
            <DialogPrimitive.Description className="text-sm text-muted-foreground">
              Los datos de la cuenta con la que iniciaste sesión.
            </DialogPrimitive.Description>
          </div>
          <AccountProfileDetails
            state={state}
            onRetry={state.reload}
            photo={
              state.status === "ready" ? (
                <AccountPhotoEditor hasPhoto={Boolean(state.profile.avatarUrl)} onBusyChange={setBusy} />
              ) : null
            }
          />
          <div className="flex justify-end">
            <DialogPrimitive.Close asChild>
              <Button type="button" variant="ghost" size="lg" disabled={busy}>
                Cerrar
              </Button>
            </DialogPrimitive.Close>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
