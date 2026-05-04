import {
  chooseAnalysisInput,
  generateInsight,
} from "@/lib/ai/analysis";
import { getDefaultPlatformConnectionBriefFields } from "@/lib/connection-briefs";
import { env } from "@/lib/env";
import { withLangfuseSpan } from "@/lib/observability/langfuse";
import {
  getContentDetail,
  getPlatformConnectionBrief,
  setAnalysisState,
  upsertInsight,
  upsertTextAsset,
} from "@/lib/supabase/repository";
import type { ContentItem } from "@/lib/types";

export type ContentAnalysisResult = {
  attempted: boolean;
  durationMs: number;
  outcome: "reused" | "ready" | "fallback" | "failed";
  error?: string | null;
};

export type ContentAnalysisStats = {
  attempted: number;
  reused: number;
  ready: number;
  fallback: number;
  failed: number;
  totalDurationMs: number;
  errors: Array<{
    contentItemId: string;
    externalId: string;
    error: string;
  }>;
};

export function createContentAnalysisStats(): ContentAnalysisStats {
  return {
    attempted: 0,
    reused: 0,
    ready: 0,
    fallback: 0,
    failed: 0,
    totalDurationMs: 0,
    errors: [],
  };
}

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Unknown error";
}

export function updateContentAnalysisStats(
  stats: ContentAnalysisStats,
  item: Pick<ContentItem, "id" | "externalId">,
  result: ContentAnalysisResult,
) {
  stats.totalDurationMs += result.durationMs;

  if (result.attempted) {
    stats.attempted += 1;
  }

  if (result.outcome === "reused") {
    stats.reused += 1;
    return;
  }

  if (result.outcome === "ready") {
    stats.ready += 1;
    return;
  }

  if (result.outcome === "fallback") {
    stats.fallback += 1;
    return;
  }

  stats.failed += 1;
  if (result.error && stats.errors.length < 5) {
    stats.errors.push({ contentItemId: item.id, externalId: item.externalId, error: result.error });
  }
}

export async function maybeAnalyzeContentItem(
  persisted: Pick<ContentItem, "id" | "externalId" | "rawPayload">,
): Promise<ContentAnalysisResult> {
  return withLangfuseSpan(
    {
      name: "content.analysis.item",
      input: { contentItemId: persisted.id, externalId: persisted.externalId },
      metadata: {
        agentType: "content_analysis",
        contentItemId: persisted.id,
        externalId: persisted.externalId,
      },
      output: (result) => ({
        attempted: result.attempted,
        outcome: result.outcome,
        durationMs: result.durationMs,
      }),
    },
    () => runContentItemAnalysis(persisted),
  );
}

async function runContentItemAnalysis(
  persisted: Pick<ContentItem, "id" | "externalId" | "rawPayload">,
): Promise<ContentAnalysisResult> {
  const startedAt = Date.now();
  const detail = await getContentDetail(persisted.id);

  if (!detail) {
    return {
      attempted: false,
      durationMs: Date.now() - startedAt,
      outcome: "failed",
      error: "No se encontro el contenido para analizar.",
    };
  }

  const existingInsightIsComplete = Boolean(
    detail.insight?.videoPotential &&
      (detail.item.analysisStatus === "ready" || detail.item.analysisStatus === "fallback"),
  );

  if (existingInsightIsComplete) {
    return {
      attempted: false,
      durationMs: Date.now() - startedAt,
      outcome: "reused",
    };
  }

  try {
    const brief = detail.item.connectionId
      ? await getPlatformConnectionBrief(detail.item.connectionId)
      : {
          id: "default",
          connectionId: "default",
          ...getDefaultPlatformConnectionBriefFields(),
          createdAt: "",
          updatedAt: "",
        };
    const analysisInput = chooseAnalysisInput(detail.item, detail.textAssets);

    if (analysisInput.sourceType === "metadata_fallback" && analysisInput.content.trim()) {
      await upsertTextAsset(detail.item.id, "metadata_fallback", analysisInput.content, "es", {
        provider: "internal",
        generatedAt: new Date().toISOString(),
      });
    }

    const insight = await generateInsight(detail.item, analysisInput, brief);

    await upsertInsight(detail.item.id, {
      ...insight,
      model: env.OPENROUTER_ANALYSIS_MODEL,
    });

    const finalStatus =
      analysisInput.sourceType === "metadata_fallback" || insight.evidenceMode === "text_only"
        ? "fallback"
        : "ready";

    await setAnalysisState(detail.item.id, {
      analysisStatus: finalStatus,
      analysisInputText: analysisInput.content,
      rawPayload: {
        ...detail.item.rawPayload,
        analysisError: null,
      },
    });

    return {
      attempted: true,
      durationMs: Date.now() - startedAt,
      outcome: finalStatus,
    };
  } catch (error) {
    const message = getErrorMessage(error);
    await setAnalysisState(detail.item.id, {
      analysisStatus: "failed",
      rawPayload: {
        ...detail.item.rawPayload,
        analysisError: {
          message,
          at: new Date().toISOString(),
          provider: "openrouter",
          agent: "analysis_agent",
        },
      },
    }).catch(() => undefined);

    return {
      attempted: true,
      durationMs: Date.now() - startedAt,
      outcome: "failed",
      error: message,
    };
  }
}
