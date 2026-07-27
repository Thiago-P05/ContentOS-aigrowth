"use client";

import { Check, LoaderCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { cn } from "@/lib/utils";

function AgentSwitch({
  checked,
  disabled,
  label,
  onChange,
}: {
  checked: boolean;
  disabled?: boolean;
  label: string;
  onChange: (checked: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        "relative h-6 w-11 shrink-0 border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
        checked ? "border-success/40 bg-success/25" : "border-line-strong bg-surface",
      )}
    >
      <span
        className={cn(
          "absolute top-0.5 flex size-4.5 items-center justify-center bg-foreground text-background transition-transform",
          checked ? "translate-x-5" : "translate-x-0.5",
        )}
      >
        {checked ? <Check aria-hidden="true" /> : null}
      </span>
    </button>
  );
}

export function AgentSettingsForm({
  connectionId,
  initialAnalysisEnabled,
  initialTranscriptionEnabled,
}: {
  connectionId: string;
  initialAnalysisEnabled: boolean;
  initialTranscriptionEnabled: boolean;
}) {
  const router = useRouter();
  const [analysisEnabled, setAnalysisEnabled] = useState(initialAnalysisEnabled);
  const [transcriptionEnabled, setTranscriptionEnabled] = useState(
    initialTranscriptionEnabled,
  );
  const [savedSettings, setSavedSettings] = useState({
    analysisEnabled: initialAnalysisEnabled,
    transcriptionEnabled: initialTranscriptionEnabled,
  });
  const [message, setMessage] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const hasChanges =
    analysisEnabled !== savedSettings.analysisEnabled ||
    transcriptionEnabled !== savedSettings.transcriptionEnabled;

  function saveSettings() {
    setMessage(null);

    startTransition(async () => {
      try {
        const response = await fetch(`/api/agents/settings/${connectionId}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            autoAnalysisEnabled: analysisEnabled,
            autoTranscriptionEnabled: transcriptionEnabled,
          }),
        });
        const payload = (await response.json()) as { error?: string };

        if (!response.ok) {
          throw new Error(payload.error ?? "No se pudo guardar la configuracion.");
        }

        setSavedSettings({ analysisEnabled, transcriptionEnabled });
        setMessage("Configuracion guardada.");
        router.refresh();
      } catch (error) {
        setMessage(error instanceof Error ? error.message : "No se pudo guardar.");
      }
    });
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-px overflow-hidden rounded-lg border border-line bg-line lg:grid-cols-2">
        <div className="flex items-start justify-between gap-4 bg-card p-4">
          <div>
            <p className="text-body font-medium text-foreground">Analisis de contenido</p>
            <p className="mt-1 text-caption leading-5 text-muted-foreground">
              Genera insights en cada full sync para esta cuenta.
            </p>
          </div>
          <AgentSwitch
            checked={analysisEnabled}
            disabled={isPending}
            label="Analisis automatico"
            onChange={setAnalysisEnabled}
          />
        </div>

        <div className="flex items-start justify-between gap-4 bg-card p-4">
          <div>
            <p className="text-body font-medium text-foreground">Transcripcion</p>
            <p className="mt-1 text-caption leading-5 text-muted-foreground">
              Se ejecuta solo cuando la plataforma entrega un video descargable.
            </p>
          </div>
          <AgentSwitch
            checked={transcriptionEnabled}
            disabled={isPending}
            label="Transcripcion automatica"
            onChange={setTranscriptionEnabled}
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className={cn("text-caption", message?.includes("guardada") ? "text-success" : "text-danger")}>
          {message}
        </p>
        <button
          type="button"
          disabled={!hasChanges || isPending}
          onClick={saveSettings}
          className="secondary-button inline-flex items-center gap-2 px-3.5 py-2 text-body-sm font-medium disabled:cursor-not-allowed disabled:opacity-35"
        >
          {isPending ? <LoaderCircle data-icon="inline-start" className="animate-spin" /> : null}
          Guardar cambios
        </button>
      </div>
    </div>
  );
}
