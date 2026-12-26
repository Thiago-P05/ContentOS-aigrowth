import { publicYouTubeId, transcribeYouTubeUrl, YouTubeUrlFailure, YOUTUBE_URL_MODEL } from "./ai/youtube-url";
import { transcribeTabAudio } from "./ai/whisper";
import { isWhisperModel } from "./ai/openrouter-catalog";
import type { CaptionDiagnostic } from "./clients/youtube-captions";
import { PlatformMediaUnavailable, resolvePlatformTranscriptSource } from "./platform-transcript-source";
import { transcribeRemoteMedia } from "@/lib/ai/analysis";
import {
  getContentKind,
  getTranscriptTextAsset,
  isAutomaticTranscriptionEligible,
  isVideoEligibleForTranscript,
} from "@/lib/content-media";
import { resolveLegacyOpenRouterConfig, type OpenRouterAgentConfig, type OpenRouterConfigResolver } from "@/lib/ai/legacy-openrouter-config";
import { withLangfuseSpan } from "@/lib/observability/langfuse";
import {
  claimContentTranscriptionProcessing,
  getContentTextAssets,
  setTranscriptionState,
  upsertTextAsset,
} from "@/lib/supabase/repository";
import type { ContentItem, TextAsset } from "@/lib/types";

export type ReelTranscriptionResult = {
  eligible: boolean;
  attempted: boolean;
  durationMs: number;
  outcome: "not_applicable" | "reused" | "ready" | "failed" | "skipped";
  error?: string | null;
  sourceUnavailable?: boolean;
  youtubeUrlFailure?: { status?: number };
  captionDiagnostic?: CaptionDiagnostic;
};

export type ReelTranscriptionStats = {
  eligibleItems: number;
  attempted: number;
  disabled: number;
  reused: number;
  ready: number;
  failed: number;
  skipped: number;
  notApplicable: number;
  totalDurationMs: number;
  errors: Array<{
    contentItemId: string;
    externalId: string;
    error: string;
  }>;
};

export function createReelTranscriptionStats(): ReelTranscriptionStats {
  return {
    eligibleItems: 0,
    attempted: 0,
    disabled: 0,
    reused: 0,
    ready: 0,
    failed: 0,
    skipped: 0,
    notApplicable: 0,
    totalDurationMs: 0,
    errors: [],
  };
}

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Unknown error";
}

export const TRANSCRIPTION_RETRY_COOLDOWN_MS = 24 * 60 * 60 * 1000; // 24h
export const TRANSCRIPTION_PROCESSING_LEASE_MS = 15 * 60 * 1000;
export const TRANSCRIPTION_MAX_AUTOMATIC_ATTEMPTS = 5;

/**
 * Automatic attempts claimed without a success. Counted at claim time, so an
 * attempt cut off mid-way (stale `processing`) is already included.
 */
export function getAutomaticTranscriptionAttempts(rawPayload: Record<string, unknown> | null | undefined) {
  const attempts = rawPayload?.transcriptionAttempts;
  return typeof attempts === "number" && Number.isFinite(attempts) && attempts > 0 ? attempts : 0;
}

export function isTranscriptionProcessingStale(
  persisted: Pick<ContentItem, "transcriptionStatus" | "transcriptionUpdatedAt">,
  now: number = Date.now(),
) {
  if (persisted.transcriptionStatus !== "processing") return false;
  const startedAt = persisted.transcriptionUpdatedAt
    ? Date.parse(persisted.transcriptionUpdatedAt)
    : NaN;
  return !Number.isFinite(startedAt) || now - startedAt >= TRANSCRIPTION_PROCESSING_LEASE_MS;
}

/**
 * Devuelve true si un reel con transcripción fallida debe omitirse en este sync
 * (el último intento fue hace menos de 24h).
 */
export function shouldSkipFailedTranscription(
  persisted: Pick<ContentItem, "transcriptionStatus" | "transcriptionUpdatedAt">,
  now: number = Date.now(),
): boolean {
  if (persisted.transcriptionStatus !== "failed") return false;
  const at = persisted.transcriptionUpdatedAt
    ? Date.parse(persisted.transcriptionUpdatedAt)
    : NaN;
  return Number.isFinite(at) && now - at < TRANSCRIPTION_RETRY_COOLDOWN_MS;
}

function getTranscriptModel(textAsset: (Partial<TextAsset> & Pick<TextAsset, "sourceType" | "content">) | null) {
  const model = textAsset?.rawPayload?.model;
  return typeof model === "string" && model.trim() ? model : null;
}

export function getReusableTranscriptState(
  persisted: Pick<
    ContentItem,
    "transcriptionStatus" | "transcriptionModel" | "transcriptionError" | "transcriptionUpdatedAt"
  >,
  transcriptAsset: (Partial<TextAsset> & Pick<TextAsset, "sourceType" | "content">) | null,
) {
  if (!transcriptAsset) {
    return null;
  }

  return {
    transcriptionStatus: "ready" as const,
    transcriptionModel: getTranscriptModel(transcriptAsset) ?? persisted.transcriptionModel ?? null,
    transcriptionError: null,
    transcriptionUpdatedAt:
      transcriptAsset.updatedAt ?? persisted.transcriptionUpdatedAt ?? new Date().toISOString(),
    shouldUpdate:
      persisted.transcriptionStatus !== "ready" ||
      persisted.transcriptionError !== null ||
      persisted.transcriptionModel !== (getTranscriptModel(transcriptAsset) ?? persisted.transcriptionModel ?? null),
  };
}

export function updateReelTranscriptionStats(
  stats: ReelTranscriptionStats,
  item: Pick<ContentItem, "id" | "externalId">,
  result: ReelTranscriptionResult,
) {
  stats.totalDurationMs += result.durationMs;
  if (!result.eligible) {
    stats.notApplicable += 1;
    return;
  }
  stats.eligibleItems += 1;
  if (result.attempted) {
    stats.attempted += 1;
  }
  if (result.outcome === "reused") {
    stats.reused += 1;
    return;
  }
  if (result.outcome === "skipped") {
    stats.skipped += 1;
    return;
  }
  if (result.outcome === "ready") {
    stats.ready += 1;
    return;
  }
  if (result.outcome === "failed") {
    stats.failed += 1;
    if (result.error && stats.errors.length < 5) {
      stats.errors.push({ contentItemId: item.id, externalId: item.externalId, error: result.error });
    }
  }
}

export type TranscribeReelOptions = {
  retryFailed?: boolean;
  /** Worker automático: habilita las fuentes de la cuenta sin saltar cooldown ni claim. */
  automatic?: boolean;
  tabAudio?: Buffer;
  config?: OpenRouterAgentConfig;
  resolveConfig?: OpenRouterConfigResolver;
};

export async function maybeTranscribeReel(
  persisted: ContentItem,
  options: TranscribeReelOptions = {},
): Promise<ReelTranscriptionResult> {
  return withLangfuseSpan(
    {
      name: "content.transcription.item",
      input: {
        contentItemId: persisted.id,
        externalId: persisted.externalId,
        platform: persisted.platform,
        mediaType: getContentKind(persisted.platform, persisted.rawPayload),
        mediaUrl: persisted.platform === "instagram" ? persisted.mediaUrl : null,
      },
      metadata: {
        agentType: "content_transcription",
        contentItemId: persisted.id,
        externalId: persisted.externalId,
        platform: persisted.platform,
      },
      output: (result) => ({
        eligible: result.eligible,
        attempted: result.attempted,
        outcome: result.outcome,
        durationMs: result.durationMs,
      }),
    },
    () => runReelTranscription(persisted, options),
  );
}

async function runReelTranscription(
  persisted: ContentItem,
  options: TranscribeReelOptions,
): Promise<ReelTranscriptionResult> {
  if (!isVideoEligibleForTranscript(persisted)) {
    if (persisted.transcriptionStatus !== "not_applicable") {
      await setTranscriptionState(persisted.id, {
        transcriptionStatus: "not_applicable",
        transcriptionModel: null,
        transcriptionError: null,
      });
    }
    return { eligible: false, attempted: false, durationMs: 0, outcome: "not_applicable" };
  }

  // Duración desconocida de YouTube no se transcribe automáticamente (sí manual).
  if (options.automatic && !isAutomaticTranscriptionEligible(persisted)) {
    return { eligible: false, attempted: false, durationMs: 0, outcome: "not_applicable" };
  }

  // El sync legacy sin opción explícita no agrega trabajo pago para links sin archivo.
  if (!options.retryFailed && !options.automatic && (!persisted.mediaUrl || persisted.platform === "youtube")) {
    return { eligible: false, attempted: false, durationMs: 0, outcome: "not_applicable" };
  }
  const textAssets = await getContentTextAssets(persisted.id);
  const transcriptAsset = getTranscriptTextAsset(textAssets);
  const reusableTranscript = getReusableTranscriptState(persisted, transcriptAsset);

  if (reusableTranscript) {
    // Shared transcripts are resolved dynamically; persisting "ready" would
    // incorrectly suppress transcription after the owner unlinks the item.
    if (reusableTranscript.shouldUpdate && !transcriptAsset?.rawPayload?.linkedFromId) {
      await setTranscriptionState(persisted.id, {
        transcriptionStatus: reusableTranscript.transcriptionStatus,
        transcriptionModel: reusableTranscript.transcriptionModel,
        transcriptionError: reusableTranscript.transcriptionError,
        transcriptionUpdatedAt: reusableTranscript.transcriptionUpdatedAt,
      });
    }
    return { eligible: true, attempted: false, durationMs: 0, outcome: "reused" };
  }

  if (!options.retryFailed && shouldSkipFailedTranscription(persisted)) {
    return { eligible: true, attempted: false, durationMs: 0, outcome: "skipped" };
  }

  if (persisted.transcriptionStatus === "processing" && !isTranscriptionProcessingStale(persisted)) {
    return { eligible: true, attempted: false, durationMs: 0, outcome: "skipped" };
  }

  const automaticAttempts = getAutomaticTranscriptionAttempts(persisted.rawPayload);
  if (options.automatic && automaticAttempts >= TRANSCRIPTION_MAX_AUTOMATIC_ATTEMPTS) {
    // Close a cut-off attempt so it does not look in progress forever.
    if (persisted.transcriptionStatus === "processing") {
      await setTranscriptionState(persisted.id, {
        transcriptionStatus: "failed",
        transcriptionModel: persisted.transcriptionModel,
        transcriptionError: `La transcripcion automatica fallo ${TRANSCRIPTION_MAX_AUTOMATIC_ATTEMPTS} veces. Podes reintentarla manualmente.`,
        transcriptionUpdatedAt: new Date().toISOString(),
        expected: { status: persisted.transcriptionStatus, updatedAt: persisted.transcriptionUpdatedAt },
      });
    }
    return { eligible: true, attempted: false, durationMs: 0, outcome: "skipped" };
  }

  // An existing transcript and active claims take priority over Google quota.
  // Never request channel credentials from automatic sync or for another platform.
  const allowPlatformSources = Boolean(options.retryFailed || options.automatic);
  const captionDiagnostic: CaptionDiagnostic = { stage: "connection" };
  // La captura de audio de pestaña es solo manual/consentida, nunca automática.
  const tabAudio =
    persisted.platform === "youtube" && options.retryFailed && !options.automatic
      ? options.tabAudio
      : undefined;
  const official = !tabAudio && persisted.platform === "youtube" && allowPlatformSources && persisted.connectionId
    ? await (await import("./clients/youtube-captions")).getYouTubeCaptions(persisted, captionDiagnostic)
    : null;
  const publicId = allowPlatformSources && !tabAudio ? publicYouTubeId(persisted) : null;
  const resolved = tabAudio ? { tabAudio } : official?.text.trim() ? official
    : persisted.mediaUrl ? { mediaUrl: persisted.mediaUrl }
    : await resolvePlatformTranscriptSource(persisted);
  const source = resolved ?? (publicId ? { youtubeId: publicId } : null);
  if (!source) {
    // En automático, registrar el fallo con cooldown 24h para no repetir el
    // ítem en cada corrida ni bloquear la cola. Manual conserva su contrato.
    if (options.automatic) {
      await setTranscriptionState(persisted.id, {
        transcriptionStatus: "failed",
        transcriptionModel: null,
        transcriptionError: "No hay fuente de transcripcion disponible para este video.",
        transcriptionUpdatedAt: new Date().toISOString(),
        expected: { status: persisted.transcriptionStatus, updatedAt: persisted.transcriptionUpdatedAt },
      });
    }
    return { eligible: true, attempted: false, durationMs: 0, outcome: "failed", sourceUnavailable: true, ...(persisted.platform === "youtube" ? { captionDiagnostic } : {}) };
  }
  const selected = "text" in source
    ? { model: persisted.platform === "youtube" ? "Subtítulos de YouTube" : "Subtítulos de TikTok" }
    : options.config ?? await (options.resolveConfig ?? resolveLegacyOpenRouterConfig)("transcription");
  const config = "youtubeId" in source ? { ...selected, model: YOUTUBE_URL_MODEL }
    : "tabAudio" in source && !isWhisperModel(selected.model)
    ? { ...selected, model: "openai/whisper-large-v3-turbo" }
    : selected;
  const claimToken = await claimContentTranscriptionProcessing(persisted.id, {
    status: persisted.transcriptionStatus,
    updatedAt: persisted.transcriptionUpdatedAt,
    model: config.model,
    ...(options.automatic ? { countAttempt: true } : {}),
  });
  if (!claimToken) {
    return { eligible: true, attempted: false, durationMs: 0, outcome: "skipped" };
  }

  const startedAt = Date.now();
  let model = config.model;

  try {
    const getTranscript = async () => "youtubeId" in source
      ? transcribeYouTubeUrl(source.youtubeId, config)
      : "text" in source
      ? source.text
      : "tabAudio" in source ? await transcribeTabAudio(source.tabAudio, config)
      : persisted.platform === "instagram"
        ? await transcribeRemoteMedia(source.mediaUrl, config)
        : source.alternatives?.length
          ? await transcribeRemoteMedia(source.mediaUrl, config, true, source.alternatives)
          : await transcribeRemoteMedia(source.mediaUrl, config, true);
    const transcript = await getTranscript().catch(error => {
      // PlatformMediaUnavailable is raised only before contacting the paid provider.
      if (!publicId || !(error instanceof PlatformMediaUnavailable)) throw error;
      model = YOUTUBE_URL_MODEL;
      return transcribeYouTubeUrl(publicId, config);
    });
    const normalizedTranscript = transcript.trim();

    if (!normalizedTranscript) {
      throw new Error("OpenRouter devolvio una transcripcion vacia.");
    }

    const completedAt = new Date().toISOString();
    const saveTranscript = () => upsertTextAsset(persisted.id, "transcript", normalizedTranscript, "text" in source ? source.language : "es", {
      provider: "text" in source ? persisted.platform : "openrouter",
      agent: "transcription_agent",
      model,
      mediaUrl: persisted.platform === "instagram" ? persisted.mediaUrl : null,
      generatedAt: completedAt,
    });
    // The unique (content_item_id, source_type) makes the write idempotent.
    // Retry storage only, never the paid generation.
    try {
      await saveTranscript();
    } catch {
      try {
        await saveTranscript();
      } catch {
        throw new Error("Se recibió la transcripción pero no se pudo guardar. Reintentar podría consumir créditos.");
      }
    }
    try {
      await setTranscriptionState(persisted.id, {
        transcriptionStatus: "ready",
        transcriptionModel: model,
        transcriptionError: null,
        transcriptionUpdatedAt: completedAt,
        expectedProcessingUpdatedAt: claimToken,
        automaticAttempts: 0,
      });
    } catch {
      throw new Error("La transcripción se guardó pero no se pudo actualizar su estado.");
    }

    return {
      eligible: true,
      attempted: true,
      durationMs: Date.now() - startedAt,
      outcome: "ready",
    };
  } catch (error) {
    const message = getErrorMessage(error);
    const failedAt = new Date().toISOString();
    await setTranscriptionState(persisted.id, {
      transcriptionStatus: "failed",
      transcriptionModel: model,
      transcriptionError: message,
      transcriptionUpdatedAt: failedAt,
      expectedProcessingUpdatedAt: claimToken,
      // Raised before contacting the paid provider: give the attempt back.
      ...(options.automatic && error instanceof PlatformMediaUnavailable
        ? { automaticAttempts }
        : {}),
    });
    console.warn(`No se pudo transcribir video ${persisted.platform}:${persisted.externalId}: ${message}`);

    return {
      eligible: true,
      attempted: true,
      durationMs: Date.now() - startedAt,
      outcome: "failed",
      error: message,
      ...(error instanceof YouTubeUrlFailure ? { youtubeUrlFailure: { status: error.status } } : {}),
      ...(error instanceof PlatformMediaUnavailable ? { sourceUnavailable: true, ...(persisted.platform === "youtube" ? { captionDiagnostic } : {}) } : {}),
    };
  }
}
