import {
  claimContentAnalysisItem,
  maybeAnalyzeContentItem,
  type ContentAnalysisResult,
} from "@/lib/content-analysis-agent";
import {
  maybeTranscribeReel,
  type ReelTranscriptionResult,
} from "@/lib/reel-transcription";
import type { ContentItem } from "@/lib/types";
import { setAnalysisState } from "@/lib/supabase/repository";
import { createLegacyOpenRouterConfigResolver } from "@/lib/ai/legacy-openrouter-config";

/**
 * Manual analysis is analysis-only: it never invokes the transcription agent.
 * If a transcript already exists it is reused by the analysis input selection;
 * otherwise the analysis falls back to the available metadata.
 */
export async function runManualContentAnalysis(item: ContentItem): Promise<{
  claimed: true;
  analysis: ContentAnalysisResult;
} | {
  claimed: false;
}> {
  const resolveConfig = createLegacyOpenRouterConfigResolver();
  const claimToken = await claimContentAnalysisItem(item);
  if (!claimToken) {
    return { claimed: false };
  }

  try {
    const analysis = await maybeAnalyzeContentItem(item, {
      retryFailed: true,
      claimToken,
      resolveConfig,
    });
    return { claimed: true, analysis };
  } catch (error) {
    await setAnalysisState(item.id, {
      analysisStatus: item.analysisStatus === "failed" ? "failed" : "pending",
      expectedProcessingStartedAt: claimToken,
    });
    throw error;
  }
}

/**
 * Manual transcription is transcription-only: it never analyzes the content and
 * never reads the analysis model or analysis status. The existing
 * maybeTranscribeReel claim keeps concurrent requests from duplicating paid work.
 */
export async function runManualContentTranscription(
  item: ContentItem,
  tabAudio?: Buffer,
): Promise<ReelTranscriptionResult> {
  const resolveConfig = createLegacyOpenRouterConfigResolver();
  return maybeTranscribeReel(item, { retryFailed: true, resolveConfig, ...(tabAudio ? { tabAudio } : {}) });
}
