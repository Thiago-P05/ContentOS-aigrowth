import { decryptSecret } from "@/lib/secure";
import type {
  AIInsight,
  ContentItem,
  MetricSnapshot,
  PlatformComment,
  PlatformConnection,
  PlatformConnectionBrief,
  PlatformConnectionCredentials,
  SparkMessage,
  SparkThread,
  SyncRun,
  TextAsset,
} from "@/lib/types";
import type {
  AIInsightRow,
  ConnectionBriefRow,
  ConnectionRow,
  ContentRow,
  PlatformCommentRow,
  SnapshotRow,
  SparkMessageRow,
  SparkThreadRow,
  SyncRunRow,
  TextAssetRow,
} from "@/lib/supabase/types";

export function toContentItem(row: ContentRow): ContentItem {
  return {
    id: row.id,
    platform: row.platform,
    connectionId: row.connection_id,
    externalId: row.external_id,
    publishedAt: row.published_at,
    title: row.title,
    description: row.description,
    caption: row.caption,
    durationSeconds: row.duration_seconds,
    permalink: row.permalink,
    thumbnailUrl: row.thumbnail_url,
    mediaUrl: row.media_url,
    status: row.status,
    analysisStatus: row.analysis_status,
    analysisInputText: row.analysis_input_text,
    rawPayload: row.raw_payload ?? {},
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function toMetricSnapshot(row: SnapshotRow): MetricSnapshot {
  return {
    id: row.id,
    contentItemId: row.content_item_id,
    sourcePlatform: row.source_platform,
    capturedAt: row.captured_at,
    metrics: row.metrics ?? {},
    rawPayload: row.raw_payload ?? {},
    createdAt: row.created_at,
  };
}

export function toTextAsset(row: TextAssetRow): TextAsset {
  return {
    id: row.id,
    contentItemId: row.content_item_id,
    sourceType: row.source_type,
    content: row.content,
    language: row.language,
    rawPayload: row.raw_payload ?? {},
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function toAIInsight(row: AIInsightRow): AIInsight {
  return {
    id: row.id,
    contentItemId: row.content_item_id,
    summary: row.summary,
    strengths: row.strengths ?? [],
    weaknesses: row.weaknesses ?? [],
    improvements: row.improvements ?? [],
    topics: row.topics ?? [],
    hooks: row.hooks ?? [],
    hookType: row.hook_type ?? null,
    hookAssessment: row.hook_assessment ?? null,
    evidenceMode: row.evidence_mode ?? "text_only",
    confidence: Number(row.confidence ?? 0),
    model: row.model,
    rawPayload: row.raw_payload ?? {},
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function toSyncRun(row: SyncRunRow): SyncRun {
  return {
    id: row.id,
    platform: row.platform,
    connectionId: row.connection_id,
    status: row.status,
    startedAt: row.started_at,
    completedAt: row.completed_at,
    itemsProcessed: row.items_processed,
    itemsSucceeded: row.items_succeeded,
    errorMessage: row.error_message,
    metadata: row.metadata ?? {},
  };
}

export function toPlatformConnectionBrief(row: ConnectionBriefRow): PlatformConnectionBrief {
  return {
    id: row.id,
    connectionId: row.connection_id,
    offer: row.offer,
    idealCustomerProfile: row.ideal_customer_profile,
    corePain: row.core_pain,
    desiredOutcome: row.desired_outcome,
    differentiator: row.differentiator,
    toneGuidelines: row.tone_guidelines,
    avoidGuidelines: row.avoid_guidelines,
    primaryCta: row.primary_cta,
    notes: row.notes ?? "",
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function toPlatformConnection(row: ConnectionRow): PlatformConnection {
  return {
    id: row.id,
    platform: row.platform,
    accountExternalId: row.account_external_id,
    accountUsername: row.account_username,
    displayName: row.display_name,
    tokenExpiresAt: row.token_expires_at,
    refreshTokenExpiresAt: row.refresh_token_expires_at,
    scopes: row.scopes ?? [],
    status: row.status,
    rawProfile: row.raw_profile ?? {},
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function toPlatformConnectionCredentials(
  row: ConnectionRow,
): PlatformConnectionCredentials {
  return {
    ...toPlatformConnection(row),
    accessToken: decryptSecret(row.access_token_encrypted),
    refreshToken: row.refresh_token_encrypted
      ? decryptSecret(row.refresh_token_encrypted)
      : null,
  };
}

export function getLatestMetrics(snapshots: MetricSnapshot[]) {
  const latestByItem = new Map<string, MetricSnapshot>();
  const ordered = [...snapshots].sort(
    (left, right) =>
      new Date(right.capturedAt).getTime() - new Date(left.capturedAt).getTime(),
  );

  for (const snapshot of ordered) {
    if (!latestByItem.has(snapshot.contentItemId)) {
      latestByItem.set(snapshot.contentItemId, snapshot);
    }
  }

  return latestByItem;
}

export function toPlatformComment(row: PlatformCommentRow): PlatformComment {
  return {
    id: row.id,
    platform: row.platform,
    connectionId: row.connection_id,
    contentItemId: row.content_item_id,
    externalCommentId: row.external_comment_id,
    authorUsername: row.author_username,
    authorDisplayName: row.author_display_name,
    text: row.text,
    commentedAt: row.commented_at,
    likeCount: Number(row.like_count ?? 0),
    isReply: row.is_reply,
    parentCommentExternalId: row.parent_comment_external_id,
    rawPayload: row.raw_payload ?? {},
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function toSparkThread(row: SparkThreadRow): SparkThread {
  return {
    id: row.id,
    title: row.title,
    agentType: row.agent_type ?? "copywriting",
    platform: row.platform,
    connectionId: row.connection_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function toSparkMessage(row: SparkMessageRow): SparkMessage {
  return {
    id: row.id,
    threadId: row.thread_id,
    role: row.role,
    content: row.content,
    model: row.model,
    metadata: row.metadata ?? {},
    createdAt: row.created_at,
  };
}