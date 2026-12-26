import { resolveAutomaticAgentSettings } from "@/lib/agent-settings";
import {
  createLegacyOpenRouterConfigResolver,
  type OpenRouterConfigResolver,
} from "@/lib/ai/legacy-openrouter-config";
import { isAutomaticTranscriptionEligible } from "@/lib/content-media";
import { hasInstagramLegacyConfig } from "@/lib/env";
import { YOUTUBE_CAPTIONS_SCOPE } from "@/lib/oauth";
import {
  createReelTranscriptionStats,
  getAutomaticTranscriptionAttempts,
  isTranscriptionProcessingStale,
  maybeTranscribeReel,
  shouldSkipFailedTranscription,
  TRANSCRIPTION_MAX_AUTOMATIC_ATTEMPTS,
  updateReelTranscriptionStats,
  type ReelTranscriptionResult,
} from "@/lib/reel-transcription";
import { toContentItem } from "@/lib/supabase/mappers";
import {
  countYouTubeTranscriptionsSince,
  fetchContentLibraryTranscriptIds,
  fetchContentRowById,
  fetchTranscriptionCandidateRows,
  type TranscriptionCandidateRow,
} from "@/lib/supabase/queries";
import { listPlatformConnections, setTranscriptionState } from "@/lib/supabase/repository";
import type { ContentItem } from "@/lib/types";

/** Upper bound per run so a run stays far below the 25,000 events limit. */
export const MAX_VIDEOS_PER_RUN = 500;
/**
 * Official captions cost 250 quota units per video (list 50 + download 200) out
 * of the 10,000 daily units that the YouTube sync also uses.
 */
export const YOUTUBE_CAPTION_VIDEOS_PER_DAY = 20;

const TRANSCRIPT_LOOKUP_CHUNK = 200;

async function getEnabledAccounts() {
  const connections = await listPlatformConnections({
    includeDisconnected: true,
    includeBriefs: false,
  });

  return {
    enabled: connections.filter(
      (connection) =>
        connection.status === "active" &&
        resolveAutomaticAgentSettings(connection).autoTranscriptionEnabled,
    ),
    includeLegacy: hasInstagramLegacyConfig(),
  };
}

export async function hasTranscriptionEnabledAccount() {
  const { enabled, includeLegacy } = await getEnabledAccounts();
  return enabled.length > 0 || includeLegacy;
}

/** Eligible by content rules and not blocked by the cooldown, a live lease or the attempt limit. */
function isWaitingForTranscription(row: TranscriptionCandidateRow) {
  const state = {
    transcriptionStatus: row.transcription_status,
    transcriptionUpdatedAt: row.transcription_updated_at,
  };

  if (row.transcription_status === "ready" || shouldSkipFailedTranscription(state)) return false;
  if (row.transcription_status === "processing" && !isTranscriptionProcessingStale(state)) return false;
  // A capped video still in `processing` is listed once more, only to close it.
  if (
    row.transcription_status !== "processing" &&
    getAutomaticTranscriptionAttempts(row.raw_payload) >= TRANSCRIPTION_MAX_AUTOMATIC_ATTEMPTS
  ) return false;

  return isAutomaticTranscriptionEligible({
    platform: row.platform,
    status: row.status,
    mediaUrl: row.media_url,
    permalink: row.permalink,
    externalId: row.external_id,
    durationSeconds: row.duration_seconds,
    rawPayload: row.raw_payload ?? {},
  });
}

/**
 * Ids waiting for transcription: newest never-failed videos first, then failed
 * ones whose cooldown expired, so permanent failures cannot starve the rest.
 */
export async function listPendingTranscriptionIds(excludeIds: string[] = []): Promise<string[]> {
  const room = MAX_VIDEOS_PER_RUN - excludeIds.length;
  if (room <= 0) return [];

  const { enabled, includeLegacy } = await getEnabledAccounts();
  const rows = await fetchTranscriptionCandidateRows({
    connectionIds: enabled.map((connection) => connection.id),
    includeLegacy,
  });
  const excluded = new Set(excludeIds);
  const waiting = rows.filter((row) => !excluded.has(row.id) && isWaitingForTranscription(row));

  // Own transcripts and approved transcript links both count as transcribed.
  const transcribed = new Set<string>();
  for (let start = 0; start < waiting.length; start += TRANSCRIPT_LOOKUP_CHUNK) {
    const chunk = waiting.slice(start, start + TRANSCRIPT_LOOKUP_CHUNK).map((row) => row.id);
    for (const asset of await fetchContentLibraryTranscriptIds(chunk)) {
      transcribed.add(asset.content_item_id);
    }
  }

  const missing = waiting.filter((row) => !transcribed.has(row.id));
  const ordered = [
    ...missing.filter((row) => row.transcription_status !== "failed"),
    ...missing.filter((row) => row.transcription_status === "failed"),
  ];

  const captionAccounts = new Set(
    enabled
      .filter((connection) => connection.platform === "youtube" && connection.scopes.includes(YOUTUBE_CAPTIONS_SCOPE))
      .map((connection) => connection.id),
  );
  const usesCaptionQuota = (row: TranscriptionCandidateRow) =>
    row.platform === "youtube" && row.connection_id !== null && captionAccounts.has(row.connection_id);
  let captionRoom = ordered.some(usesCaptionQuota)
    ? YOUTUBE_CAPTION_VIDEOS_PER_DAY -
      await countYouTubeTranscriptionsSince(
        [...captionAccounts],
        new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString(),
      )
    : 0;

  return ordered
    .filter((row) => !usesCaptionQuota(row) || captionRoom-- > 0)
    .slice(0, room)
    .map((row) => row.id);
}

const NOT_APPLICABLE: ReelTranscriptionResult = {
  eligible: false,
  attempted: false,
  durationMs: 0,
  outcome: "not_applicable",
};

/**
 * One video. Re-reads the account flag and the row right before spending; the
 * existing reuse, cooldown, lease and claim guards prevent paying twice.
 */
export async function transcribePendingVideo(
  contentItemId: string,
  options: { resolveConfig?: OpenRouterConfigResolver } = {},
): Promise<ReelTranscriptionResult> {
  const row = await fetchContentRowById(contentItemId);
  if (!row) return NOT_APPLICABLE;

  const item: ContentItem = toContentItem(row);
  const { enabled, includeLegacy } = await getEnabledAccounts();
  const allowed = item.connectionId
    ? enabled.some((connection) => connection.id === item.connectionId)
    : includeLegacy && item.platform === "instagram";

  if (!allowed || !isAutomaticTranscriptionEligible(item)) return NOT_APPLICABLE;

  try {
    return await maybeTranscribeReel(item, {
      automatic: true,
      resolveConfig: options.resolveConfig ?? createLegacyOpenRouterConfigResolver(),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    // Failed before or around the claim: keep the 24h cooldown without
    // overwriting a state another worker may have written meanwhile.
    await setTranscriptionState(item.id, {
      transcriptionStatus: "failed",
      transcriptionModel: item.transcriptionModel,
      transcriptionError: message,
      transcriptionUpdatedAt: new Date().toISOString(),
      expected: { status: item.transcriptionStatus, updatedAt: item.transcriptionUpdatedAt },
    });
    console.warn(`No se pudo transcribir ${item.platform}:${item.externalId}: ${message}`);
    return { eligible: true, attempted: false, durationMs: 0, outcome: "failed", error: message };
  }
}

/** Same selection and guards as the workflow, for CLI scripts that run outside Next. */
export async function transcribePendingInline() {
  const stats = createReelTranscriptionStats();
  const resolveConfig = createLegacyOpenRouterConfigResolver();
  const seen: string[] = [];

  for (;;) {
    const ids = await listPendingTranscriptionIds(seen);
    if (ids.length === 0) return stats;

    for (const id of ids) {
      seen.push(id);
      try {
        const result = await transcribePendingVideo(id, { resolveConfig });
        updateReelTranscriptionStats(stats, { id, externalId: id }, result);
      } catch (error) {
        stats.failed += 1;
        console.warn(`No se pudo procesar la transcripcion de ${id}:`, error instanceof Error ? error.message : error);
      }
    }
  }
}
