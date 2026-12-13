"use client";

import { Captions, LoaderCircle, RotateCcw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { TranscriptionStatus } from "@/lib/types";
import { Button } from "@/components/ui/button";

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
  compact = false,
  canRetryProcessing = false,
}: {
  contentId: string;
  status: TranscriptionStatus;
  eligible: boolean;
  compact?: boolean;
  canRetryProcessing?: boolean;
}) {
  const router = useRouter();
  const [message, setMessage] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const isProcessing = status === "processing" && !canRetryProcessing;

  if (!eligible || status === "ready") {
    return null;
  }

  function transcribe() {
    setMessage(null);
    startTransition(async () => {
      try {
        const response = await fetch(`/api/content/${contentId}/transcribe`, { method: "POST" });
        const payload = (await response.json()) as {
          error?: string;
          transcription?: { outcome?: string };
        };

        if (!response.ok) {
          throw new Error(payload.error ?? "No se pudo transcribir el contenido.");
        }

        setMessage(getOutcomeMessage(payload.transcription?.outcome));
        router.refresh();
      } catch (error) {
        setMessage(error instanceof Error ? error.message : "No se pudo transcribir el contenido.");
        router.refresh();
      }
    });
  }

  const TranscribeIcon = status === "failed" || status === "processing" ? RotateCcw : Captions;

  return (
    <div className={compact ? "flex flex-col gap-1.5" : "flex flex-wrap items-center gap-3"}>
      <Button
        type="button"
        variant="secondary"
        size={compact ? "sm" : "default"}
        disabled={isPending || isProcessing}
        onClick={transcribe}
        className={compact ? "w-full" : undefined}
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
      {message ? (
        <p className={compact ? "text-label leading-4 text-muted-foreground" : "text-caption text-muted-foreground"}>
          {message}
        </p>
      ) : null}
    </div>
  );
}
