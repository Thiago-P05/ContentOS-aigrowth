import { getDefaultPlatformConnectionBriefFields } from "@/lib/connection-briefs";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { assertNoError } from "@/lib/supabase/errors";
import { toContentItem, toPlatformConnection, toPlatformConnectionBrief, toSparkMessage, toSparkThread, toSyncRun } from "@/lib/supabase/mappers";
import type {
  ConnectionBriefRow,
  ConnectionRow,
  ContentRow,
  SyncRunRow,
} from "@/lib/supabase/types";
import { encryptSecret } from "@/lib/secure";
import { serializeVector } from "@/lib/utils";
import type {
  AnalysisEvidenceMode,
  AnalysisStatus,
  MetricMap,
  PlatformConnectionBriefFields,
  NormalizedContentInput,
  Platform,
  TextSourceType,
} from "@/lib/types";

function toConnectionBriefPayload(connectionId: string, brief: PlatformConnectionBriefFields) {
  return {
    connection_id: connectionId,
    offer: brief.offer,
    ideal_customer_profile: brief.idealCustomerProfile,
    core_pain: brief.corePain,
    desired_outcome: brief.desiredOutcome,
    differentiator: brief.differentiator,
    tone_guidelines: brief.toneGuidelines,
    avoid_guidelines: brief.avoidGuidelines,
    primary_cta: brief.primaryCta,
    notes: brief.notes,
  } as never;
}

export async function upsertPlatformConnection(input: {
  platform: Platform;
  accountExternalId: string;
  accountUsername: string | null;
  displayName: string | null;
  accessToken: string;
  refreshToken: string | null;
  tokenExpiresAt: string | null;
  refreshTokenExpiresAt: string | null;
  scopes: string[];
  rawProfile: Record<string, unknown>;
}) {
  const supabase = getSupabaseAdmin();
  const payload = {
    platform: input.platform,
    account_external_id: input.accountExternalId,
    account_username: input.accountUsername,
    display_name: input.displayName,
    access_token_encrypted: encryptSecret(input.accessToken),
    refresh_token_encrypted: input.refreshToken ? encryptSecret(input.refreshToken) : null,
    token_expires_at: input.tokenExpiresAt,
    refresh_token_expires_at: input.refreshTokenExpiresAt,
    scopes: input.scopes,
    status: "active",
    raw_profile: input.rawProfile,
  } as never;
  const { data, error } = await supabase
    .from("platform_connections")
    .upsert(payload, {
      onConflict: "platform,account_external_id",
    })
    .select("*")
    .single();

  assertNoError(error);

  const connection = data as unknown as ConnectionRow;

  await ensurePlatformConnectionBrief(connection.id);

  return toPlatformConnection(connection);
}

export async function ensurePlatformConnectionBrief(
  connectionId: string,
  brief: PlatformConnectionBriefFields = getDefaultPlatformConnectionBriefFields(),
) {
  const supabase = getSupabaseAdmin();
  const { error } = await supabase
    .from("platform_connection_briefs")
    .upsert(toConnectionBriefPayload(connectionId, brief), {
      onConflict: "connection_id",
      ignoreDuplicates: true,
    });

  assertNoError(error);
}

export async function upsertPlatformConnectionBrief(
  connectionId: string,
  brief: PlatformConnectionBriefFields,
) {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from("platform_connection_briefs")
    .upsert(toConnectionBriefPayload(connectionId, brief), {
      onConflict: "connection_id",
    })
    .select("*")
    .single();

  assertNoError(error);
  return toPlatformConnectionBrief(data as unknown as ConnectionBriefRow);
}

export async function updatePlatformConnectionTokens(
  connectionId: string,
  payload: {
    accessToken: string;
    refreshToken: string | null;
    tokenExpiresAt: string | null;
    refreshTokenExpiresAt: string | null;
  },
) {
  const supabase = getSupabaseAdmin();
  const updatePayload = {
    access_token_encrypted: encryptSecret(payload.accessToken),
    refresh_token_encrypted: payload.refreshToken ? encryptSecret(payload.refreshToken) : null,
    token_expires_at: payload.tokenExpiresAt,
    refresh_token_expires_at: payload.refreshTokenExpiresAt,
    status: "active",
  } as never;
  const { error } = await supabase
    .from("platform_connections")
    .update(updatePayload)
    .eq("id", connectionId);

  assertNoError(error);
}

export async function disconnectPlatformConnection(connectionId: string) {
  const supabase = getSupabaseAdmin();
  const { error } = await supabase
    .from("platform_connections")
    .update({ status: "disconnected" } as never)
    .eq("id", connectionId);

  assertNoError(error);
}

export async function createSyncRun(
  platform: Platform,
  connectionId: string | null,
  metadata: Record<string, unknown> = {},
) {
  const supabase = getSupabaseAdmin();
  const staleSyncPayload = {
    status: "failed",
    completed_at: new Date().toISOString(),
    error_message: "Sync anterior interrumpida antes de completar.",
  } as never;

  let staleQuery = supabase
    .from("sync_runs")
    .update(staleSyncPayload)
    .eq("platform", platform)
    .eq("status", "running");

  staleQuery = connectionId
    ? staleQuery.eq("connection_id", connectionId)
    : staleQuery.is("connection_id", null);

  const { error: staleError } = await staleQuery;

  assertNoError(staleError);

  const syncRunPayload = {
    platform,
    connection_id: connectionId,
    status: "running",
    metadata,
  } as never;
  const { data, error } = await supabase
    .from("sync_runs")
    .insert(syncRunPayload)
    .select("*")
    .single();

  assertNoError(error);
  return toSyncRun(data as unknown as SyncRunRow);
}

export async function finishSyncRun(
  syncRunId: string,
  payload: {
    status: "completed" | "failed";
    itemsProcessed: number;
    itemsSucceeded: number;
    errorMessage?: string | null;
    metadata?: Record<string, unknown>;
  },
) {
  const supabase = getSupabaseAdmin();
  const syncRunUpdate = {
    status: payload.status,
    completed_at: new Date().toISOString(),
    items_processed: payload.itemsProcessed,
    items_succeeded: payload.itemsSucceeded,
    error_message: payload.errorMessage ?? null,
    metadata: payload.metadata ?? {},
  } as never;
  const { error } = await supabase
    .from("sync_runs")
    .update(syncRunUpdate)
    .eq("id", syncRunId);

  assertNoError(error);
}

export async function upsertContentItem(item: NormalizedContentInput) {
  const supabase = getSupabaseAdmin();
  const contentItemPayload = {
    platform: item.platform,
    connection_id: item.connectionId,
    external_id: item.externalId,
    published_at: item.publishedAt,
    title: item.title,
    description: item.description,
    caption: item.caption,
    duration_seconds: item.durationSeconds,
    permalink: item.permalink,
    thumbnail_url: item.thumbnailUrl,
    media_url: item.mediaUrl,
    status: "published",
    raw_payload: item.rawPayload,
  } as never;
  const { data, error } = await supabase
    .from("content_items")
    .upsert(contentItemPayload, {
      onConflict: "platform,external_id",
    })
    .select("*")
    .single();

  assertNoError(error);
  return toContentItem(data as unknown as ContentRow);
}

export async function setAnalysisState(
  contentItemId: string,
  payload: {
    analysisStatus: AnalysisStatus;
    analysisInputText?: string | null;
    rawPayload?: Record<string, unknown>;
  },
) {
  const supabase = getSupabaseAdmin();
  const analysisPayload = {
    analysis_status: payload.analysisStatus,
    ...(payload.rawPayload ? { raw_payload: payload.rawPayload } : {}),
    analysis_input_text: payload.analysisInputText ?? null,
  } as never;
  const { error } = await supabase
    .from("content_items")
    .update(analysisPayload)
    .eq("id", contentItemId);

  assertNoError(error);
}

export async function upsertMetricSnapshot(
  contentItemId: string,
  platform: Platform,
  capturedAt: string,
  metrics: MetricMap,
  rawPayload: Record<string, unknown>,
) {
  const supabase = getSupabaseAdmin();
  const snapshotPayload = {
    content_item_id: contentItemId,
    source_platform: platform,
    captured_at: capturedAt,
    metrics,
    raw_payload: rawPayload,
  } as never;
  const { error } = await supabase
    .from("content_metric_snapshots")
    .upsert(snapshotPayload, {
      onConflict: "content_item_id,source_platform,captured_at",
    });

  assertNoError(error);
}

export async function upsertTextAsset(
  contentItemId: string,
  sourceType: TextSourceType,
  content: string,
  language: string | null = null,
  rawPayload: Record<string, unknown> = {},
) {
  const supabase = getSupabaseAdmin();
  const textAssetPayload = {
    content_item_id: contentItemId,
    source_type: sourceType,
    content,
    language,
    raw_payload: rawPayload,
  } as never;
  const { error } = await supabase
    .from("content_text_assets")
    .upsert(textAssetPayload, {
      onConflict: "content_item_id,source_type",
    });

  assertNoError(error);
}

export async function upsertInsight(
  contentItemId: string,
  insight: {
    summary: string;
    strengths: string[];
    weaknesses: string[];
    improvements: string[];
    topics: string[];
    hooks: string[];
    hookType: string | null;
    hookAssessment: string | null;
    evidenceMode: AnalysisEvidenceMode;
    confidence: number;
    model: string;
    rawPayload: Record<string, unknown>;
  },
) {
  const supabase = getSupabaseAdmin();
  const insightPayload = {
    content_item_id: contentItemId,
    summary: insight.summary,
    strengths: insight.strengths,
    weaknesses: insight.weaknesses,
    improvements: insight.improvements,
    topics: insight.topics,
    hooks: insight.hooks,
    hook_type: insight.hookType,
    hook_assessment: insight.hookAssessment,
    evidence_mode: insight.evidenceMode,
    confidence: insight.confidence,
    model: insight.model,
    raw_payload: insight.rawPayload,
  } as never;
  const { error } = await supabase.from("ai_insights").upsert(insightPayload, {
    onConflict: "content_item_id",
  });

  assertNoError(error);
}

export async function upsertEmbedding(
  contentItemId: string,
  embedding: number[],
  model: string,
  sourceText: string,
) {
  const supabase = getSupabaseAdmin();
  const embeddingPayload = {
    content_item_id: contentItemId,
    embedding: serializeVector(embedding),
    model,
    source_text: sourceText,
  } as never;
  const { error } = await supabase.from("embeddings").upsert(embeddingPayload, {
    onConflict: "content_item_id",
  });

  assertNoError(error);
}

export async function upsertPlatformComments(
  comments: Array<{
    platform: Platform;
    connectionId: string;
    contentItemId: string;
    externalCommentId: string;
    authorUsername: string | null;
    authorDisplayName: string | null;
    text: string;
    commentedAt: string;
    likeCount: number;
    isReply: boolean;
    parentCommentExternalId: string | null;
    rawPayload: Record<string, unknown>;
  }>,
) {
  if (comments.length === 0) {
    return;
  }

  const supabase = getSupabaseAdmin();
  const payload = comments.map((comment) => ({
    platform: comment.platform,
    connection_id: comment.connectionId,
    content_item_id: comment.contentItemId,
    external_comment_id: comment.externalCommentId,
    author_username: comment.authorUsername,
    author_display_name: comment.authorDisplayName,
    text: comment.text,
    commented_at: comment.commentedAt,
    like_count: comment.likeCount,
    is_reply: comment.isReply,
    parent_comment_external_id: comment.parentCommentExternalId,
    raw_payload: comment.rawPayload,
  })) as never;

  const { error } = await supabase.from("platform_comments").upsert(payload, {
    onConflict: "platform,external_comment_id",
  });

  assertNoError(error);
}

export async function createSparkThread(input: {
  title: string;
  agentType?: import("@/lib/types").AgentType;
  platform: Platform;
  connectionId?: string | null;
}) {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from("spark_threads")
    .insert({
      title: input.title,
      agent_type: input.agentType ?? "copywriting",
      platform: input.platform,
      connection_id: input.connectionId ?? null,
    } as never)
    .select("*")
    .single();

  assertNoError(error);
  return toSparkThread(data as never);
}

export async function renameSparkThread(threadId: string, title: string) {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from("spark_threads")
    .update({ title } as never)
    .eq("id", threadId)
    .select("*")
    .single();

  assertNoError(error);
  return toSparkThread(data as never);
}

export async function deleteSparkThread(threadId: string) {
  const supabase = getSupabaseAdmin();
  const { error } = await supabase.from("spark_threads").delete().eq("id", threadId);
  assertNoError(error);
}

export async function createSparkMessage(input: {
  threadId: string;
  role: "system" | "user" | "assistant";
  content: string;
  model?: string | null;
  metadata?: Record<string, unknown>;
}) {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from("spark_messages")
    .insert({
      thread_id: input.threadId,
      role: input.role,
      content: input.content,
      model: input.model ?? null,
      metadata: input.metadata ?? {},
    } as never)
    .select("*")
    .single();

  assertNoError(error);

  const { error: touchError } = await supabase
    .from("spark_threads")
    .update({ updated_at: new Date().toISOString() } as never)
    .eq("id", input.threadId);

  assertNoError(touchError);
  return toSparkMessage(data as never);
}
