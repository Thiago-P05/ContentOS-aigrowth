"use client";

import { Info, LoaderCircle, TriangleAlert } from "lucide-react";
import { useId, type FormEvent } from "react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { WorkspaceOpenRouterModelPicker } from "./workspace-openrouter-model-picker";
import {
  APPLIES_TO_NEW_MESSAGE,
  NOT_EXECUTED_HERE_MESSAGE,
  changedOps,
  countOps,
  type ModelPatch,
  type ModelSelection,
  type ModelTask,
  type ModelsPayload,
  type ModelsPhase,
} from "./workspace-openrouter-models-model";

export const MODELS_SECTION_ID = "workspace-openrouter-models";
export const MODELS_HEADING_ID = "workspace-openrouter-models-heading";

/** What the last save left to say. Always one of our fixed messages, never server text. */
export type ModelsFeedback = { kind: "success" | "error" | "mismatch"; message: string };

export type ModelsViewProps = {
  phase: ModelsPhase;
  /** What the API returned for THIS workspace. Null until it has loaded. */
  data: ModelsPayload | null;
  /** What the pickers show. Null until `data` has loaded. */
  draft: ModelSelection | null;
  /** Why the load failed. Always one of our fixed messages. */
  error: string | null;
  feedback: ModelsFeedback | null;
  saving: boolean;
  /** A re-read is in flight (retrying the catalog) while the form stays on screen. */
  refreshing: boolean;
  /** Whether this workspace is the one that actually runs analysis and transcription. */
  executesHere: boolean;
  onChange: (task: ModelTask, value: string | null) => void;
  onSave: (patch: ModelPatch) => void;
  onRetry: () => void;
};

const PICKERS: readonly { task: ModelTask; label: string; description: string }[] = [
  {
    task: "analysis",
    label: "Modelo para análisis de contenido",
    description: "Analiza las publicaciones y reels de este espacio de trabajo. Solo se listan modelos compatibles con este uso.",
  },
  {
    task: "transcription",
    label: "Modelo para transcripción de reels",
    description: "Transcribe el audio de los reels. Solo se listan modelos compatibles con este uso.",
  },
];

/**
 * Stateless view of the models of a workspace. It renders exactly what it is given; the container
 * owns fetching, stale-response protection and the save flow. The form only exists once the
 * settings were read, so a failed or pending load can never show a made-up «Predeterminado».
 */
export function WorkspaceOpenRouterModelsView({
  phase,
  data,
  draft,
  error,
  feedback,
  saving,
  refreshing,
  executesHere,
  onChange,
  onSave,
  onRetry,
}: ModelsViewProps) {
  const uid = useId();
  const noticesId = `${uid}-notes`;
  const hintId = `${uid}-save-hint`;

  const patch = data && draft ? changedOps(data.settings, draft) : {};
  const changeCount = countOps(patch);
  const canSave = changeCount > 0 && !saving;

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (canSave) onSave(patch);
  }

  return (
    <section
      id={MODELS_SECTION_ID}
      aria-labelledby={MODELS_HEADING_ID}
      data-slot="workspace-openrouter-models"
      className="flex flex-col gap-4 border-t border-line pt-8"
    >
      <div className="flex flex-col gap-1">
        <h2 id={MODELS_HEADING_ID} tabIndex={-1} className="scroll-mt-5 text-base font-semibold outline-none">
          Modelos de OpenRouter
        </h2>
        <p className="text-sm text-muted-foreground">
          Elegí qué modelo usa este espacio de trabajo para analizar contenido y cuál para transcribir reels.
        </p>
      </div>

      {phase === "error" ? (
        <div
          role="alert"
          data-slot="workspace-openrouter-models-load-error"
          className="flex flex-col items-start gap-3 rounded-md bg-danger-bg px-3 py-3 text-sm text-destructive"
        >
          <p>{error ?? "No pudimos cargar los modelos de OpenRouter. Probá de nuevo."}</p>
          <Button type="button" variant="outline" size="sm" onClick={onRetry}>
            Reintentar
          </Button>
        </div>
      ) : phase === "ready" && data && draft ? (
        // Unnamed controls and `post` (no `action`): even a native submit could not put anything in the URL.
        <form
          method="post"
          noValidate
          autoComplete="off"
          onSubmit={handleSubmit}
          aria-busy={saving || undefined}
          aria-describedby={noticesId}
          aria-label="Modelos de OpenRouter"
          className="flex flex-col gap-5"
        >
          <div id={noticesId} className="flex flex-col gap-1 rounded-md bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
            <p data-slot="openrouter-models-applies">{APPLIES_TO_NEW_MESSAGE}</p>
            <p>Elegir un modelo no carga ninguna clave y guardar una clave no elige un modelo. Las claves se cargan en «Credenciales».</p>
          </div>

          {executesHere ? null : (
            <p data-slot="openrouter-models-not-executed" className="flex items-start gap-2 rounded-md bg-warning-bg px-3 py-2 text-sm text-foreground">
              <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warning" />
              <span>{NOT_EXECUTED_HERE_MESSAGE}</span>
            </p>
          )}

          {data.catalog ? null : (
            <div
              role="status"
              data-slot="openrouter-models-catalog-down"
              className="flex flex-col items-start gap-3 rounded-md bg-warning-bg px-3 py-3 text-sm text-foreground"
            >
              <p className="flex items-start gap-2">
                <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warning" />
                <span>
                  No pudimos cargar la lista de modelos. Por ahora podés conservar el modelo guardado o volver al predeterminado; para elegir otro, reintentá.
                </span>
              </p>
              <Button type="button" variant="outline" size="sm" disabled={refreshing || saving} onClick={onRetry}>
                {refreshing ? <LoaderCircle data-icon="inline-start" className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : null}
                {refreshing ? "Cargando…" : "Reintentar"}
              </Button>
            </div>
          )}

          <div className="flex flex-col gap-6">
            {PICKERS.map((picker) => (
              <WorkspaceOpenRouterModelPicker
                key={picker.task}
                task={picker.task}
                label={picker.label}
                description={picker.description}
                catalog={data.catalog ? data.catalog[picker.task] : null}
                saved={data.settings[picker.task]}
                value={draft[picker.task]}
                defaultId={data.defaults[picker.task]}
                busy={saving}
                onChange={(value) => onChange(picker.task, value)}
              />
            ))}
          </div>

          {feedback && feedback.kind !== "success" ? (
            <p
              role="alert"
              data-slot="workspace-openrouter-models-error"
              className={cn(
                "rounded-md px-3 py-2 text-sm",
                feedback.kind === "error" ? "bg-danger-bg text-destructive" : "bg-warning-bg text-foreground",
              )}
            >
              {feedback.message}
            </p>
          ) : null}

          <div className="flex flex-col gap-3 border-t border-line pt-4 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
            <div className="flex min-w-0 flex-col gap-1 sm:pt-2.5">
              <p id={hintId} className="text-xs text-muted-foreground">
                Las opciones que no cambiás se conservan.
              </p>
              {/* Always mounted so screen readers announce changes; the height is reserved to avoid layout shift. */}
              <div role="status" data-slot="workspace-openrouter-models-status" className="min-h-5 text-sm text-success">
                {saving ? <span className="sr-only">Guardando modelos…</span> : null}
                {!saving && feedback?.kind === "success" ? <span>{feedback.message}</span> : null}
              </div>
            </div>
            {/* aria-disabled (not disabled) keeps keyboard focus on the button while it saves and after it clears. */}
            <Button
              type="submit"
              size="lg"
              aria-disabled={!canSave || undefined}
              aria-describedby={hintId}
              className={cn("w-full sm:w-auto", !canSave && "pointer-events-none opacity-60")}
            >
              {saving ? <LoaderCircle data-icon="inline-start" className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : null}
              {saving ? "Guardando…" : changeCount > 0 ? `Guardar modelos (${changeCount})` : "Guardar modelos"}
            </Button>
          </div>
        </form>
      ) : (
        <p role="status" aria-busy="true" className="flex items-center gap-2 text-sm text-muted-foreground">
          <LoaderCircle aria-hidden="true" className="size-4 animate-spin motion-reduce:animate-none" />
          Cargando modelos…
        </p>
      )}
    </section>
  );
}
