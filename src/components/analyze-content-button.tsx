"use client";

import { BrainCircuit, LoaderCircle, RotateCcw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { AnalysisStatus } from "@/lib/types";
import { Button } from "@/components/ui/button";

function getOutcomeMessage(outcome: string | undefined) {
  switch (outcome) {
    case "ready":
      return "Análisis completado.";
    case "fallback":
      return "Análisis completado con datos limitados.";
    case "reused":
      return "El análisis ya estaba disponible.";
    case "skipped":
      return "El análisis ya está en proceso.";
    case "failed":
      return "El análisis volvió a fallar.";
    default:
      return "Análisis actualizado.";
  }
}

export function AnalyzeContentButton({
  contentId,
  status,
  compact = false,
  canRetryProcessing = false,
}: {
  contentId: string;
  status: AnalysisStatus;
  compact?: boolean;
  canRetryProcessing?: boolean;
}) {
  const router = useRouter();
  const [message, setMessage] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  if (
    (status === "processing" && !canRetryProcessing) ||
    status === "ready" ||
    status === "fallback"
  ) {
    return null;
  }

  function analyze() {
    setMessage(null);
    startTransition(async () => {
      try {
        const response = await fetch(`/api/content/${contentId}/analyze`, { method: "POST" });
        const payload = (await response.json()) as {
          error?: string;
          analysis?: { outcome?: string };
        };

        if (!response.ok) {
          throw new Error(payload.error ?? "No se pudo analizar el contenido.");
        }

        setMessage(getOutcomeMessage(payload.analysis?.outcome));
        router.refresh();
      } catch (error) {
        setMessage(error instanceof Error ? error.message : "No se pudo analizar.");
        router.refresh();
      }
    });
  }

  const RetryIcon = status === "failed" || status === "processing" ? RotateCcw : BrainCircuit;

  return (
    <div className={compact ? "flex min-w-0 flex-1 flex-col gap-1.5" : "flex flex-wrap items-center gap-3"}>
      <Button
        type="button"
        variant="secondary"
        size={compact ? "sm" : "default"}
        disabled={isPending}
        onClick={analyze}
        className={
          compact
            ? "h-auto min-h-7 w-full min-w-0 whitespace-normal px-2 py-1 text-center leading-tight"
            : undefined
        }
      >
        {isPending ? (
          <LoaderCircle data-icon="inline-start" className="animate-spin" />
        ) : (
          <RetryIcon data-icon="inline-start" />
        )}
        {isPending
          ? "Analizando..."
          : status === "failed" || status === "processing"
            ? "Reintentar análisis"
            : "Analizar"}
      </Button>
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
