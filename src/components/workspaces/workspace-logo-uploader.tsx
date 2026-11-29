"use client";

import { useEffect, useId, useRef, useState, type ChangeEvent } from "react";
import { LoaderCircle } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { WorkspaceLogo } from "./workspace-logo";
import {
  WORKSPACE_LOGO_ACCEPT,
  isSafeLogoUrl,
  validateWorkspaceLogoFile,
} from "./workspace-model";

export type WorkspaceLogoUploaderProps = {
  /** Used for the initials shown when there is no logo. */
  workspaceName: string;
  /** Current saved logo. When this prop changes, the local preview is dropped. */
  logoUrl?: string | null;
  /**
   * Called with a file that already passed the client-side checks (PNG/JPEG/WebP, ≤ 2 MB, not SVG).
   * Authenticated upload and server-side validation are the caller's job. If it returns a promise,
   * the uploader shows its uploading state until it settles; a rejection reverts the preview.
   */
  onUpload: (file: File) => void | Promise<void>;
  /** When provided, «Quitar» is shown while there is a logo. */
  onRemove?: () => void | Promise<void>;
  /** Controlled uploading state, for callers that track the request themselves. */
  isUploading?: boolean;
  /** Server/request error to show. */
  errorMessage?: string | null;
  disabled?: boolean;
  className?: string;
};

const UPLOAD_FAILED_MESSAGE = "No pudimos subir el logo. Probá de nuevo.";
const REMOVE_FAILED_MESSAGE = "No pudimos quitar el logo. Probá de nuevo.";

function isPromiseLike(value: unknown): value is PromiseLike<unknown> {
  return typeof value === "object" && value !== null && typeof (value as { then?: unknown }).then === "function";
}

export function WorkspaceLogoUploader({
  workspaceName,
  logoUrl,
  onUpload,
  onRemove,
  isUploading = false,
  errorMessage = null,
  disabled = false,
  className,
}: WorkspaceLogoUploaderProps) {
  const uid = useId();
  const hintId = `${uid}-hint`;
  const inputRef = useRef<HTMLInputElement>(null);

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [pendingLocal, setPendingLocal] = useState(false);
  const [uploaded, setUploaded] = useState(false);

  // The saved logo changed (upload finished, removed, switched workspace): the preview is stale.
  const [lastLogoUrl, setLastLogoUrl] = useState(logoUrl);
  if (lastLogoUrl !== logoUrl) {
    setLastLogoUrl(logoUrl);
    setPreviewUrl(null);
  }

  // Object URLs are created in the change handler (never during render) and released here.
  useEffect(() => {
    if (!previewUrl) return;
    return () => URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  const pending = isUploading || pendingLocal;
  const hasLogo = previewUrl !== null || isSafeLogoUrl(logoUrl);
  const error = localError ?? errorMessage;

  async function handleChange(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    // Reset so choosing the same file again still fires `change`.
    input.value = "";
    if (!file || pending) return;

    setUploaded(false);
    const check = validateWorkspaceLogoFile(file);
    if (!check.ok) {
      setLocalError(check.message);
      return;
    }

    setLocalError(null);
    setPreviewUrl(URL.createObjectURL(file));
    try {
      const outcome = onUpload(file);
      if (isPromiseLike(outcome)) {
        setPendingLocal(true);
        await outcome;
        setUploaded(true);
      }
    } catch {
      setPreviewUrl(null);
      setLocalError(UPLOAD_FAILED_MESSAGE);
    } finally {
      setPendingLocal(false);
    }
  }

  async function handleRemove() {
    if (!onRemove || pending) return;
    setLocalError(null);
    setUploaded(false);
    setPreviewUrl(null);
    try {
      const outcome = onRemove();
      if (isPromiseLike(outcome)) {
        setPendingLocal(true);
        await outcome;
      }
    } catch {
      setLocalError(REMOVE_FAILED_MESSAGE);
    } finally {
      setPendingLocal(false);
    }
  }

  return (
    <div data-slot="workspace-logo-uploader" className={cn("flex items-center gap-4", className)}>
      <WorkspaceLogo name={workspaceName} logoUrl={previewUrl ?? logoUrl} allowBlobUrl size="lg" />

      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={disabled}
            aria-disabled={pending || undefined}
            aria-describedby={hintId}
            className={cn(pending && "pointer-events-none opacity-60")}
            onClick={() => {
              if (!pending) inputRef.current?.click();
            }}
          >
            {pending ? <LoaderCircle data-icon="inline-start" className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : null}
            {pending ? "Subiendo…" : hasLogo ? "Cambiar logo" : "Subir logo"}
          </Button>
          {onRemove && hasLogo ? (
            <Button type="button" variant="ghost" size="sm" disabled={disabled || pending} onClick={handleRemove}>
              Quitar
            </Button>
          ) : null}
        </div>

        <p id={hintId} className="text-xs text-muted-foreground">
          PNG, JPG o WebP. Máximo 2 MB.
        </p>

        {/* Always mounted so screen readers announce changes to it. */}
        <div role="status" className="min-h-4 text-xs text-muted-foreground">
          {pending ? "Subiendo logo…" : uploaded && !error ? "Logo actualizado." : null}
        </div>
        {error ? (
          <p role="alert" data-slot="workspace-logo-uploader-error" className="text-xs text-destructive">
            {error}
          </p>
        ) : null}
      </div>

      <input
        ref={inputRef}
        type="file"
        accept={WORKSPACE_LOGO_ACCEPT}
        hidden
        tabIndex={-1}
        aria-label={`Elegir logo de ${workspaceName}`}
        disabled={disabled}
        onChange={handleChange}
      />
    </div>
  );
}
