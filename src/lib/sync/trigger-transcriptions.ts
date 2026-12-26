import { start } from "workflow/api";
import { HookConflictError } from "workflow/errors";
import { hasTranscriptionEnabledAccount } from "@/lib/sync/run-pending-transcriptions";
import { transcribePendingWorkflow } from "@/workflows/transcribe-pending";

/** At most one active run: it lists again until nothing is pending. */
export const TRANSCRIPTION_RUN_TOKEN = "contentos:transcribe-pending";

/**
 * Enqueues the transcription run without waiting for it. Never throws: a sync or
 * a settings change must not fail because transcription could not be queued.
 */
export async function triggerPendingTranscriptions() {
  try {
    if (!await hasTranscriptionEnabledAccount()) return;
    await start(transcribePendingWorkflow, [], { hook: { token: TRANSCRIPTION_RUN_TOKEN } });
  } catch (error) {
    if (HookConflictError.is(error)) return;
    console.error(
      "No se pudo iniciar la transcripcion automatica:",
      error instanceof Error ? error.message : "Unknown error",
    );
  }
}
