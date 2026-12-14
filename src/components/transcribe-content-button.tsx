"use client";

import { Captions, LoaderCircle, RotateCcw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore, useTransition } from "react";
import type { TranscriptionStatus } from "@/lib/types";
import { YouTubeTabCapture } from "./youtube-tab-capture";
import { Button } from "@/components/ui/button";

const TRANSCRIPTION_ERROR_STORAGE_PREFIX = "contentos:transcription-error:";
const TRANSCRIPTION_ERROR_STORAGE_EVENT = "contentos:transcription-error-change";
const SAFE_TRANSCRIPTION_ERROR =
  "No se pudo transcribir el contenido. Intenta nuevamente.";
const MAX_PUBLIC_ERROR_LENGTH = 200;

type TranscriptionErrorStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

type TranscriptionResponse = {
  error?: unknown;
  transcription?: {
    outcome?: unknown;
  };
};

class PublicTranscriptionError extends Error {}

export function sanitizePublicMessage(value: unknown) {
  if (typeof value !== "string") return null;

  const message = value.replace(/\s+/g, " ").trim();
  if (!message || message.length > MAX_PUBLIC_ERROR_LENGTH) return null;
  if (message.includes("<") || message.includes(">")) return null;

  return message;
}

export function getTranscriptionErrorMessage(
  payload: TranscriptionResponse | null,
  responseStatus: number,
) {
  const publicMessage = sanitizePublicMessage(payload?.error);
  if (publicMessage) {
    return publicMessage;
  }

  const outcome = payload?.transcription?.outcome;
  if (responseStatus === 409) {
    if (outcome === "not_applicable") {
      return "Este contenido no se puede transcribir.";
    }
    if (outcome === "skipped") {
      return "La transcripción ya está en proceso. Espera unos minutos.";
    }
  }
  if (responseStatus === 429) {
    return "Demasiadas solicitudes. Intenta nuevamente en unos minutos.";
  }

  return SAFE_TRANSCRIPTION_ERROR;
}

function getSessionStorage(): TranscriptionErrorStorage | null {
  if (typeof window === "undefined") return null;

  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

function notifyTranscriptionErrorChanged() {
  if (typeof window === "undefined") return;

  window.dispatchEvent(new Event(TRANSCRIPTION_ERROR_STORAGE_EVENT));
}

function subscribeToTranscriptionError(callback: () => void) {
  if (typeof window === "undefined") return () => {};

  window.addEventListener(TRANSCRIPTION_ERROR_STORAGE_EVENT, callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener(TRANSCRIPTION_ERROR_STORAGE_EVENT, callback);
    window.removeEventListener("storage", callback);
  };
}

export function getTranscriptionErrorStorageKey(contentId: string) {
  return `${TRANSCRIPTION_ERROR_STORAGE_PREFIX}${contentId}`;
}

export function readTranscriptionError(
  contentId: string,
  storage: TranscriptionErrorStorage | null = getSessionStorage(),
) {
  if (!storage) return null;

  try {
    return sanitizePublicMessage(storage.getItem(getTranscriptionErrorStorageKey(contentId)));
  } catch {
    return null;
  }
}

export function writeTranscriptionError(
  contentId: string,
  message: string,
  storage: TranscriptionErrorStorage | null = getSessionStorage(),
) {
  if (!storage) return;

  const safeMessage = sanitizePublicMessage(message);
  if (!safeMessage) return;

  const key = getTranscriptionErrorStorageKey(contentId);
  try {
    if (storage.getItem(key) === safeMessage) return;
    storage.setItem(key, safeMessage);
    notifyTranscriptionErrorChanged();
  } catch {
    // Storage can be unavailable (private mode or quota); the in-memory message still shows.
  }
}

export function clearTranscriptionError(
  contentId: string,
  storage: TranscriptionErrorStorage | null = getSessionStorage(),
) {
  if (!storage) return;

  const key = getTranscriptionErrorStorageKey(contentId);
  try {
    if (storage.getItem(key) === null) return;
    storage.removeItem(key);
    notifyTranscriptionErrorChanged();
  } catch {
    // Storage can be unavailable (private mode or quota); there is nothing to clear.
  }
}

async function readTranscriptionPayload(response: Response) {
  try {
    return (await response.json()) as TranscriptionResponse;
  } catch {
    return null;
  }
}

function getOutcomeMessage(outcome: string | undefined) {
  switch (outcome) {
    case "ready":
      return "Transcripción completada.";
    case "reused":
      return "La transcripción ya estaba disponible.";
    case "skipped":
      return "La transcripción ya está en proceso. Espera unos minutos.";
    case "failed":
      return "No se pudo transcribir el contenido.";
    case "not_applicable":
      return "Este contenido no se puede transcribir.";
    default:
      return "Transcripción actualizada.";
  }
}

export function TranscribeContentButton({
  contentId,
  status,
  eligible,
  youtubeId,
  compact = false,
  canRetryProcessing = false,
}: {
  contentId: string;
  status: TranscriptionStatus;
  eligible: boolean;
  youtubeId?: string;
  compact?: boolean;
  canRetryProcessing?: boolean;
}) {
  const router = useRouter();
  const [captureId, setCaptureId] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [localMessage, setLocalMessage] = useState<{ contentId: string; message: string } | null>(
    null,
  );
  const [isPending, startTransition] = useTransition();
  const isProcessing = status === "processing" && !canRetryProcessing;
  const isReady = status === "ready";
  // useSyncExternalStore restores the error after a manual refresh without a
  // setState-in-effect render loop, and returns null during SSR/hydration.
  const storedMessage = useSyncExternalStore(
    subscribeToTranscriptionError,
    () => (eligible && !isReady ? readTranscriptionError(contentId) : null),
    () => null,
  );
  const message =
    localMessage?.contentId === contentId ? localMessage.message : storedMessage;

  useEffect(() => {
    if (!eligible || isReady) {
      clearTranscriptionError(contentId);
    }
  }, [contentId, eligible, isReady]);

  if (!eligible || isReady) {
    return null;
  }

  async function submit(audio?: Blob) {
    if (audio) setUploading(true);
    try {
      const response = await fetch(`/api/content/${contentId}/transcribe`, audio
        ? { method: "POST", headers: { "Content-Type": "audio/webm" }, body: audio }
        : { method: "POST" });
      const payload = await readTranscriptionPayload(response);
      if (!response.ok) {
        if (!audio && response.status === 422 && youtubeId) setCaptureId(contentId);
        throw new PublicTranscriptionError(getTranscriptionErrorMessage(payload, response.status));
      }
      const outcome = payload?.transcription?.outcome;
      setLocalMessage({ contentId, message: getOutcomeMessage(typeof outcome === "string" ? outcome : undefined) });
      clearTranscriptionError(contentId);
      setCaptureId(null);
      router.refresh();
      return true;
    } catch (error) {
      const safeMessage = error instanceof PublicTranscriptionError ? error.message : SAFE_TRANSCRIPTION_ERROR;
      setLocalMessage({ contentId, message: safeMessage });
      writeTranscriptionError(contentId, safeMessage);
      if (!audio) router.refresh();
      return false;
    } finally {
      if (audio) setUploading(false);
    }
  }

  function transcribe() {
    setLocalMessage(null);
    clearTranscriptionError(contentId);
    startTransition(async () => { await submit(); });
  }

  const TranscribeIcon = status === "failed" || status === "processing" ? RotateCcw : Captions;

  return (
    <div className={compact ? "flex min-w-0 flex-1 flex-col gap-1.5" : "flex flex-wrap items-center gap-3"}>
      <Button
        type="button"
        variant="secondary"
        size={compact ? "sm" : "default"}
        disabled={isPending || isProcessing || uploading}
        onClick={transcribe}
        className={
          compact
            ? "h-auto min-h-7 w-full min-w-0 whitespace-normal px-2 py-1 text-center leading-tight"
            : undefined
        }
      >
        {isPending || isProcessing ? (
          <LoaderCircle data-icon="inline-start" className="animate-spin" />
        ) : (
          <TranscribeIcon data-icon="inline-start" />
        )}
        {isPending || isProcessing
          ? "Transcribiendo..."
          : status === "failed" || status === "processing"
            ? "Reintentar transcripción"
            : "Transcribir"}
      </Button>
      {youtubeId && !isProcessing && (captureId === contentId || storedMessage?.startsWith("YouTube")) ? (
        <YouTubeTabCapture key={contentId} videoId={youtubeId} onSubmit={submit} disabled={isPending || uploading} />
      ) : null}
      {message ? (
        <p
          className={
            compact
              ? "min-w-0 break-words text-label leading-4 text-muted-foreground"
              : "text-caption text-muted-foreground"
          }
        >
          {message}
        </p>
      ) : null}
    </div>
  );
}
