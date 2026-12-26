import { sleep } from "workflow";
import { listPendingTranscriptionIds, transcribePendingVideo } from "@/lib/sync/run-pending-transcriptions";

// Only ids and outcomes cross step boundaries: never credentials or transcripts.
async function listPendingStep(excludeIds: string[]) {
  "use step";
  return listPendingTranscriptionIds(excludeIds);
}

export async function transcribeVideoStep(contentItemId: string) {
  "use step";
  const { outcome, attempted } = await transcribePendingVideo(contentItemId);
  return { outcome, attempted };
}
// An automatic retry could repeat a paid generation.
transcribeVideoStep.maxRetries = 0;

export async function transcribePendingWorkflow() {
  "use workflow";

  const seen: string[] = [];
  // List again after each batch: videos synced or accounts enabled while this
  // run was active are picked up (a second run is refused while this one lives).
  for (;;) {
    const ids = await listPendingStep(seen);
    if (ids.length === 0) return { processed: seen.length };

    for (const id of ids) {
      // Ends the current invocation so each video gets the full function
      // duration instead of running inline after the previous one.
      if (seen.length > 0) await sleep("10s");
      seen.push(id);
      try {
        await transcribeVideoStep(id);
      } catch {
        // The claim lease keeps a killed attempt from being paid again at once.
        console.warn("No se pudo completar la transcripcion de un video.");
      }
    }
  }
}
