import { getSupabaseAdmin } from "@/lib/supabase/admin";
import {
  CONTENT_ITEM_SCRIPT_LINKS_MIGRATION_ISSUE,
  assertNoError,
  isMissingContentItemScriptsTableError,
  isSchemaSetupError,
} from "@/lib/supabase/errors";
import { fetchAllRows } from "@/lib/supabase/pagination";
import { SecurityError } from "@/lib/security-error";
import type {
  AIInsightRow,
  ConnectionBriefRow,
  ConnectionRow,
  ContentRow,
  ContentScriptRow,
  ContentScriptSummaryRow,
  ContentScriptAssociationRow,
  ContentScriptFormatRow,
  ContentItemScriptLinkRow,
  ScriptWorkflowColumnRow,
  PlatformCommentRow,
  PlatformDailyInsightRow,
  SnapshotRow,
  AutomationOutputRow,
  AutomationRunRow,
  AutomationRunItemRow,
  SyncRunRow,
  TextAssetRow,
  CompetitorAnalysisRunRow,
  CompetitorContentSnapshotRow,
  CompetitorProfileRow,
} from "@/lib/supabase/types";
import type { AutomationType, PlatformFilter } from "@/lib/types";
import type { ScriptStatus } from "@/lib/scripts";

const SUPPORTED_PLATFORMS = ["instagram", "tiktok", "youtube"] as const;
// Ids travel in the URL, so long `in` filters are split across requests.
const ID_FILTER_CHUNK = 200;

/** Every row of an id-filtered read: ids are chunked and each chunk paginated. */
async function fetchAllRowsByIds<T>(
  ids: string[] | undefined,
  fetchPage: Parameters<typeof fetchAllRows<T>>[0] extends (from: number, to: number) => infer R
    ? (ids: string[] | undefined, from: number, to: number) => R
    : never,
  mapError?: Parameters<typeof fetchAllRows<T>>[2],
) {
  if (!ids) {
    return fetchAllRows<T>((from, to) => fetchPage(undefined, from, to), undefined, mapError);
  }

  const rows: T[] = [];
  for (let start = 0; start < ids.length; start += ID_FILTER_CHUNK) {
    const chunk = ids.slice(start, start + ID_FILTER_CHUNK);
    rows.push(...await fetchAllRows<T>((from, to) => fetchPage(chunk, from, to), undefined, mapError));
  }
  return rows;
}

/** The first `limit` rows after `offset`, even when `limit` exceeds the server's page cap. */
function fetchRowWindow<T>(
  offset: number,
  limit: number,
  fetchPage: Parameters<typeof fetchAllRows<T>>[0],
) {
  return fetchAllRows<T>((from, to) =>
    from >= limit
      ? Promise.resolve({ data: [], error: null })
      : fetchPage(offset + from, offset + Math.min(to, limit - 1)),
  );
}

export type ContentRowsFilters = {
  platform?: PlatformFilter;
  connectionId?: string | null;
  query?: string;
  contentItemIds?: string[];
  limit?: number;
  offset?: number;
  publishedAfter?: string;
  publishedBefore?: string;
};

export type ContentLibraryRowsFilters = Omit<ContentRowsFilters, "contentItemIds"> & {
  after?: {
    publishedAt: string;
    id: string;
  } | null;
};

export type ContentScriptRowsFilters = {
  status?: ScriptStatus;
  scheduledAfter?: string;
  scheduledBefore?: string;
};

const CONTENT_SCRIPT_SUMMARY_COLUMNS =
  "id,title,status,workflow_column_id,format,scheduled_at,target_platforms,target_connection_ids,creator_kind,creator_name,creator_agent_id,created_at,updated_at";

async function fetchContentItemScriptLinks(options?: { scriptId?: string }) {
  return fetchAllRows<ContentItemScriptLinkRow>((from, to) => {
    let query = getSupabaseAdmin()
      .from("content_item_scripts")
      .select("script_id,content_item_id");

    if (options?.scriptId) {
      query = query.eq("script_id", options.scriptId);
    }

    return query
      .order("script_id", { ascending: true })
      .order("content_item_id", { ascending: true })
      .range(from, to);
  }, undefined, (error) => isMissingContentItemScriptsTableError(error)
    ? new SecurityError(503, CONTENT_ITEM_SCRIPT_LINKS_MIGRATION_ISSUE)
    : null);
}

function groupContentItemScriptLinks(links: ContentItemScriptLinkRow[]) {
  const grouped = new Map<string, ContentItemScriptLinkRow[]>();

  for (const link of links) {
    const current = grouped.get(link.script_id);
    if (current) {
      current.push(link);
    } else {
      grouped.set(link.script_id, [link]);
    }
  }

  return grouped;
}

function attachContentItemIds<T extends { id: string }>(rows: T[], links: ContentItemScriptLinkRow[]) {
  const grouped = groupContentItemScriptLinks(links);
  return rows.map((row) => ({
    ...row,
    content_item_ids: (grouped.get(row.id) ?? []).map((link) => link.content_item_id),
  }));
}

export async function fetchScriptVersions() {
  const db = getSupabaseAdmin();
  const rows = await fetchAllRows<Pick<ContentScriptRow, "id" | "updated_at">>((from, to) =>
    db.from("content_scripts").select("id,updated_at").order("id", { ascending: true }).range(from, to),
  );
  return rows.map(({ id, updated_at }) => ({ id, updatedAt: updated_at }));
}

export async function fetchContentScriptRows(filters?: ContentScriptRowsFilters) {
  const supabase = getSupabaseAdmin();
  const [rows, links] = await Promise.all([
    fetchAllRows<ContentScriptRow>((from, to) => {
      let query = supabase.from("content_scripts").select("*");

      if (filters?.status) {
        query = query.eq("status", filters.status);
      }
      if (filters?.scheduledAfter) {
        query = query.gte("scheduled_at", filters.scheduledAfter);
      }
      if (filters?.scheduledBefore) {
        query = query.lte("scheduled_at", filters.scheduledBefore);
      }

      return query
        .order("updated_at", { ascending: false })
        .order("id", { ascending: false })
        .range(from, to);
    }),
    fetchContentItemScriptLinks(),
  ]);
  return attachContentItemIds(rows, links);
}

export async function fetchContentScriptAssociationRows(contentItemId: string): Promise<ContentScriptAssociationRow[]> {
  // Keep a canonical UUID guard even though the query no longer interpolates it.
  if (contentItemId.length !== 36 || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(contentItemId)) {
    return [];
  }

  const [scripts, links] = await Promise.all([
    fetchAllRows<Pick<ContentScriptRow, "id" | "title" | "format">>((from, to) =>
      getSupabaseAdmin()
        .from("content_scripts")
        .select("id,title,format")
        .order("updated_at", { ascending: false })
        .order("id", { ascending: false })
        .range(from, to),
    ),
    fetchContentItemScriptLinks(),
  ]);

  const grouped = groupContentItemScriptLinks(links);
  return scripts.map((script) => ({
    id: script.id,
    title: script.title,
    format: script.format,
    content_item_ids: (grouped.get(script.id) ?? []).map((link) => link.content_item_id),
  }));
}

export async function fetchContentScriptSummaryRows(filters?: ContentScriptRowsFilters) {
  const supabase = getSupabaseAdmin();
  const [rows, links] = await Promise.all([
    fetchAllRows<ContentScriptSummaryRow>((from, to) => {
      let query = supabase.from("content_scripts").select(CONTENT_SCRIPT_SUMMARY_COLUMNS);

      if (filters?.status) {
        query = query.eq("status", filters.status);
      }
      if (filters?.scheduledAfter) {
        query = query.gte("scheduled_at", filters.scheduledAfter);
      }
      if (filters?.scheduledBefore) {
        query = query.lte("scheduled_at", filters.scheduledBefore);
      }

      return query
        .order("updated_at", { ascending: false })
        .order("id", { ascending: false })
        .range(from, to);
    }),
    fetchContentItemScriptLinks(),
  ]);
  return attachContentItemIds(rows, links);
}

export async function fetchContentScriptRow(scriptId: string) {
  const supabase = getSupabaseAdmin();
  const [{ data, error }, links] = await Promise.all([
    supabase
      .from("content_scripts")
      .select("*")
      .eq("id", scriptId)
      .maybeSingle(),
    fetchContentItemScriptLinks({ scriptId }),
  ]);

  assertNoError(error);
  if (!data) {
    return null;
  }

  return attachContentItemIds([data as ContentScriptRow], links)[0] ?? null;
}

export async function fetchContentScriptFormatRows() {
  const [scripts, links] = await Promise.all([
    fetchAllRows<Pick<ContentScriptRow, "id" | "format">>((from, to) =>
      getSupabaseAdmin()
        .from("content_scripts")
        .select("id,format")
        .order("id", { ascending: true })
        .range(from, to),
    ),
    fetchContentItemScriptLinks(),
  ]);

  const grouped = groupContentItemScriptLinks(links);
  const rows: ContentScriptFormatRow[] = [];
  for (const script of scripts) {
    const scriptLinks = grouped.get(script.id) ?? [];

    if (scriptLinks.length === 0) {
      // Unassociated scripts still contribute their format to the known list;
      // only actual bridge rows produce content-item associations.
      rows.push({ content_item_id: null, format: script.format });
      continue;
    }

    for (const link of scriptLinks) {
      rows.push({ content_item_id: link.content_item_id, format: script.format });
    }
  }
  return rows;
}

export async function fetchScriptWorkflowColumnRows(options?: { includeArchived?: boolean }) {
  const supabase = getSupabaseAdmin();
  let query = supabase.from("script_workflow_columns").select("*");

  if (!options?.includeArchived) {
    query = query.eq("lifecycle", "active");
  }

  const { data, error } = await query.order("position", { ascending: true });
  assertNoError(error);
  return (data ?? []) as ScriptWorkflowColumnRow[];
}

export type ContentLibraryRow = Pick<
  ContentRow,
  | "id"
  | "external_id"
  | "platform"
  | "connection_id"
  | "published_at"
  | "title"
  | "caption"
  | "permalink"
  | "media_url"
  | "thumbnail_url"
  | "analysis_status"
  | "analysis_processing_started_at"
  | "transcription_status"
  | "transcription_updated_at"
  | "raw_payload"
> & { status?: string | null };

type ContentLibrarySnapshotRow = Pick<SnapshotRow, "content_item_id" | "captured_at" | "metrics">;

export type ContentItemOptionRow = Pick<
  ContentRow,
  "id" | "title" | "caption" | "platform" | "published_at"
>;

export async function fetchContentItemOptionRows() {
  return fetchAllRows<ContentItemOptionRow>((from, to) =>
    getSupabaseAdmin()
      .from("content_items")
      .select("id,title,caption,platform,published_at")
      .in("platform", [...SUPPORTED_PLATFORMS])
      .order("published_at", { ascending: false })
      .order("id", { ascending: false })
      .range(from, to),
  );
}

function normalizeSearchQuery(value: string | undefined) {
  if (!value) {
    return null;
  }

  const normalized = value
    .trim()
    .replace(/[,%"']/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  return normalized || null;
}

export async function fetchContentRows(filters?: ContentRowsFilters) {
  const supabase = getSupabaseAdmin();

  if (filters?.contentItemIds && filters.contentItemIds.length === 0) {
    return [];
  }

  const normalizedQuery = normalizeSearchQuery(filters?.query);
  const buildQuery = (contentItemIds: string[] | undefined) => {
    let query = supabase.from("content_items").select("*").eq("status", "published");

    if (contentItemIds) {
      query = query.in("id", contentItemIds);
    }

    if (filters?.platform && filters.platform !== "all") {
      query = query.eq("platform", filters.platform);
    } else {
      query = query.in("platform", [...SUPPORTED_PLATFORMS]);
    }

    if (filters?.connectionId && filters.connectionId !== "all") {
      query = query.eq("connection_id", filters.connectionId);
    }

    if (normalizedQuery) {
      query = query.or(
        [
          `title.ilike.%${normalizedQuery}%`,
          `description.ilike.%${normalizedQuery}%`,
          `caption.ilike.%${normalizedQuery}%`,
        ].join(","),
      );
    }

    if (filters?.publishedAfter) {
      query = query.gte("published_at", filters.publishedAfter);
    }

    if (filters?.publishedBefore) {
      query = query.lte("published_at", filters.publishedBefore);
    }

    return query
      .order("published_at", { ascending: false })
      .order("id", { ascending: false });
  };

  const normalizedLimit =
    typeof filters?.limit === "number" && Number.isFinite(filters.limit)
      ? Math.trunc(filters.limit)
      : null;
  const normalizedOffset =
    typeof filters?.offset === "number" && Number.isFinite(filters.offset)
      ? Math.max(Math.trunc(filters.offset), 0)
      : 0;

  if (normalizedLimit && normalizedLimit > 0) {
    return fetchRowWindow<ContentRow>(normalizedOffset, normalizedLimit, (from, to) =>
      buildQuery(filters?.contentItemIds).range(from, to),
    );
  }

  const rows = await fetchAllRowsByIds<ContentRow>(filters?.contentItemIds, (ids, from, to) =>
    buildQuery(ids).range(from, to),
  );
  // Chunked ids come back ordered per chunk only.
  return (filters?.contentItemIds?.length ?? 0) > ID_FILTER_CHUNK
    ? rows.sort((left, right) =>
        right.published_at.localeCompare(left.published_at) || right.id.localeCompare(left.id))
    : rows;
}

export async function fetchContentItemCount(filters?: {
  platform?: PlatformFilter;
  connectionId?: string | null;
}) {
  const supabase = getSupabaseAdmin();
  let query = supabase.from("content_items").select("id", { count: "exact", head: true });

  if (filters?.platform && filters.platform !== "all") {
    query = query.eq("platform", filters.platform);
  } else {
    query = query.in("platform", [...SUPPORTED_PLATFORMS]);
  }

  if (filters?.connectionId && filters.connectionId !== "all") {
    query = query.eq("connection_id", filters.connectionId);
  }

  query = query.eq("status", "published");

  const { count, error } = await query;

  assertNoError(error);
  return count ?? 0;
}

export async function fetchLatestContentPublishedAt(filters?: {
  platform?: PlatformFilter;
  connectionId?: string | null;
}) {
  const supabase = getSupabaseAdmin();
  let query = supabase.from("content_items").select("published_at");

  if (filters?.platform && filters.platform !== "all") {
    query = query.eq("platform", filters.platform);
  } else {
    query = query.in("platform", [...SUPPORTED_PLATFORMS]);
  }

  if (filters?.connectionId && filters.connectionId !== "all") {
    query = query.eq("connection_id", filters.connectionId);
  }

  query = query.eq("status", "published");

  const { data, error } = await query.order("published_at", { ascending: false }).limit(1).maybeSingle();

  assertNoError(error);
  const publishedAt = (data as { published_at?: string } | null)?.published_at;
  return publishedAt ?? null;
}

export type TranscriptionCandidateRow = Pick<
  ContentRow,
  | "id"
  | "platform"
  | "connection_id"
  | "external_id"
  | "published_at"
  | "status"
  | "media_url"
  | "permalink"
  | "duration_seconds"
  | "raw_payload"
  | "transcription_status"
  | "transcription_updated_at"
>;

/**
 * Published, not yet transcribed rows of the enabled accounts, newest first.
 * The account filter is part of the query, so disabled accounts never take the
 * place of eligible rows in a batch.
 */
export async function fetchTranscriptionCandidateRows(options: {
  connectionIds: string[];
  /** Legacy Instagram rows use connection_id null when the env fallback is active. */
  includeLegacy?: boolean;
}) {
  const connectionIds = [...new Set(options.connectionIds.filter(Boolean))];

  if (connectionIds.length === 0 && !options.includeLegacy) {
    return [];
  }

  const legacy = "and(connection_id.is.null,platform.eq.instagram)";

  return fetchAllRows<TranscriptionCandidateRow>((from, to) => {
    let query = getSupabaseAdmin()
      .from("content_items")
      .select(
        "id,platform,connection_id,external_id,published_at,status,media_url,permalink,duration_seconds,raw_payload,transcription_status,transcription_updated_at",
      )
      .eq("status", "published")
      .neq("transcription_status", "ready");

    if (connectionIds.length > 0 && options.includeLegacy) {
      query = query.or(`connection_id.in.(${connectionIds.join(",")}),${legacy}`);
    } else if (connectionIds.length > 0) {
      query = query.in("connection_id", connectionIds);
    } else {
      query = query.is("connection_id", null).eq("platform", "instagram");
    }

    return query
      .order("published_at", { ascending: false })
      .order("id", { ascending: false })
      .range(from, to);
  });
}

/** YouTube videos of these accounts that used a transcription attempt since `since`. */
export async function countYouTubeTranscriptionsSince(connectionIds: string[], since: string) {
  if (connectionIds.length === 0) return 0;

  const { count, error } = await getSupabaseAdmin()
    .from("content_items")
    .select("id", { count: "exact", head: true })
    .eq("platform", "youtube")
    .in("connection_id", connectionIds)
    .in("transcription_status", ["ready", "failed", "processing"])
    .gte("transcription_updated_at", since);

  assertNoError(error);
  return count ?? 0;
}

export async function fetchLatestDailyInsightDate(filters?: {
  platform?: PlatformFilter;
  connectionId?: string | null;
}) {
  const supabase = getSupabaseAdmin();
  let query = supabase.from("platform_daily_insights").select("insight_date");

  if (filters?.platform && filters.platform !== "all") {
    query = query.eq("platform", filters.platform);
  } else {
    query = query.in("platform", [...SUPPORTED_PLATFORMS]);
  }

  if (filters?.connectionId && filters.connectionId !== "all") {
    query = query.eq("connection_id", filters.connectionId);
  }

  const { data, error } = await query.order("insight_date", { ascending: false }).limit(1).maybeSingle();

  assertNoError(error);
  return (data as { insight_date?: string } | null)?.insight_date ?? null;
}

export async function fetchContentLibraryRows(filters?: ContentLibraryRowsFilters) {
  const supabase = getSupabaseAdmin();
  let query = supabase
    .from("content_items")
    .select(
      "id,external_id,platform,connection_id,published_at,title,caption,permalink,media_url,thumbnail_url,status,analysis_status,analysis_processing_started_at,transcription_status,transcription_updated_at,raw_payload",
    )
    .eq("status", "published");

  if (filters?.platform && filters.platform !== "all") {
    query = query.eq("platform", filters.platform);
  } else {
    query = query.in("platform", [...SUPPORTED_PLATFORMS]);
  }

  if (filters?.connectionId && filters.connectionId !== "all") {
    query = query.eq("connection_id", filters.connectionId);
  }

  const normalizedQuery = normalizeSearchQuery(filters?.query);
  if (normalizedQuery) {
    query = query.or(
      [
        `title.ilike.%${normalizedQuery}%`,
        `description.ilike.%${normalizedQuery}%`,
        `caption.ilike.%${normalizedQuery}%`,
      ].join(","),
    );
  }

  if (filters?.publishedAfter) {
    query = query.gte("published_at", filters.publishedAfter);
  }

  if (filters?.publishedBefore) {
    query = query.lte("published_at", filters.publishedBefore);
  }

  if (filters?.after) {
    query = query.or(
      [
        `published_at.lt.${filters.after.publishedAt}`,
        `and(published_at.eq.${filters.after.publishedAt},id.lt.${filters.after.id})`,
      ].join(","),
    );
  }

  query = query.order("published_at", { ascending: false });
  query = query.order("id", { ascending: false });

  const normalizedLimit =
    typeof filters?.limit === "number" && Number.isFinite(filters.limit)
      ? Math.trunc(filters.limit)
      : null;
  const normalizedOffset =
    typeof filters?.offset === "number" && Number.isFinite(filters.offset)
      ? Math.max(Math.trunc(filters.offset), 0)
      : 0;
  if (normalizedLimit && normalizedLimit > 0) {
    query = query.range(normalizedOffset, normalizedOffset + normalizedLimit - 1);
  }

  const { data, error } = await query;
  assertNoError(error);
  return (data ?? []) as ContentLibraryRow[];
}

export async function fetchLatestContentLibrarySnapshotRows(contentItemIds: string[]) {
  const supabase = getSupabaseAdmin();
  if (contentItemIds.length === 0) {
    return [];
  }

  const { data, error } = await supabase
    .from("latest_content_metric_snapshots")
    .select("content_item_id,captured_at,metrics")
    .in("content_item_id", contentItemIds)
    .order("captured_at", { ascending: false });

  if (!error) {
    return (data ?? []) as ContentLibrarySnapshotRow[];
  }

  if (!isSchemaSetupError(error)) {
    assertNoError(error);
  }

  const { data: fallback, error: fallbackError } = await supabase
    .from("content_metric_snapshots")
    .select("content_item_id,captured_at,metrics")
    .in("content_item_id", contentItemIds)
    .order("captured_at", { ascending: false });
  assertNoError(fallbackError);

  const latest: ContentLibrarySnapshotRow[] = [];
  const seen = new Set<string>();
  for (const row of (fallback ?? []) as ContentLibrarySnapshotRow[]) {
    if (!seen.has(row.content_item_id)) {
      seen.add(row.content_item_id);
      latest.push(row);
    }
  }
  return latest;
}

// Rolling deployments: only fall back when the migration is absent. Never
// treat an authorization error or transient database failure as missing text.
async function readEffectiveAssets<T extends { error: { code?: string } | null }>(
  query: (table: "effective_content_text_assets" | "content_text_assets") => PromiseLike<T>,
) {
  const result = await query("effective_content_text_assets");
  if (result.error?.code === "PGRST205" || result.error?.code === "42P01") {
    return await query("content_text_assets");
  }
  return result;
}

export async function fetchContentLibraryTranscriptIds(contentItemIds: string[]) {
  if (!contentItemIds.length) return [];
  const { data, error } = await readEffectiveAssets(table => getSupabaseAdmin().from(table)
    .select("content_item_id,linked_from_platform:raw_payload->>linkedFromPlatform")
    .eq("source_type", "transcript")
    .in("content_item_id", contentItemIds));
  assertNoError(error);
  return (data ?? []) as Array<{ content_item_id: string; linked_from_platform?: string | null }>;
}

export async function fetchContentLibraryInsightIds(contentItemIds: string[]) {
  if (contentItemIds.length === 0) {
    return [];
  }

  const { data, error } = await getSupabaseAdmin()
    .from("ai_insights")
    .select("content_item_id")
    .in("content_item_id", contentItemIds);
  assertNoError(error);
  return (data ?? []) as Array<{ content_item_id: string }>;
}

export async function fetchSnapshotRows(filters?: {
  contentItemIds?: string[];
  capturedAfter?: string;
  capturedBefore?: string;
}) {
  const supabase = getSupabaseAdmin();

  if (filters?.contentItemIds && filters.contentItemIds.length === 0) {
    return [];
  }

  return fetchAllRowsByIds<SnapshotRow>(filters?.contentItemIds, (contentItemIds, from, to) => {
    let query = supabase.from("content_metric_snapshots").select("*");

    if (contentItemIds) {
      query = query.in("content_item_id", contentItemIds);
    }

    if (filters?.capturedAfter) {
      query = query.gte("captured_at", filters.capturedAfter);
    }

    if (filters?.capturedBefore) {
      query = query.lte("captured_at", filters.capturedBefore);
    }

    return query
      .order("captured_at", { ascending: false })
      .order("id", { ascending: false })
      .range(from, to);
  });
}

export async function fetchLatestSnapshotRows(contentItemIds: string[]) {
  const supabase = getSupabaseAdmin();

  if (contentItemIds.length === 0) {
    return [];
  }

  const missingView = new Error("latest_content_metric_snapshots is not available");
  try {
    return await fetchAllRowsByIds<SnapshotRow>(
      contentItemIds,
      (ids, from, to) =>
        supabase
          .from("latest_content_metric_snapshots")
          .select("*")
          .in("content_item_id", ids!)
          .order("captured_at", { ascending: false })
          .order("id", { ascending: false })
          .range(from, to),
      (error) => isSchemaSetupError(error) ? missingView : null,
    );
  } catch (error) {
    if (error !== missingView) {
      throw error;
    }
  }

  const fallback = await fetchSnapshotRows({
    contentItemIds,
  });
  const latest: SnapshotRow[] = [];
  const seen = new Set<string>();

  for (const row of fallback) {
    if (seen.has(row.content_item_id)) {
      continue;
    }

    seen.add(row.content_item_id);
    latest.push(row);
  }

  return latest;
}

export async function fetchInsightRows(contentItemIds?: string[]) {
  const supabase = getSupabaseAdmin();

  if (contentItemIds && contentItemIds.length === 0) {
    return [];
  }

  return fetchAllRowsByIds<AIInsightRow>(contentItemIds, (ids, from, to) => {
    let query = supabase.from("ai_insights").select("*");

    if (ids) {
      query = query.in("content_item_id", ids);
    }

    return query.order("id", { ascending: true }).range(from, to);
  });
}

export async function fetchConnectionRows(filters?: {
  platform?: PlatformFilter;
  includeDisconnected?: boolean;
  connectionId?: string | null;
}) {
  const supabase = getSupabaseAdmin();
  let query = supabase
    .from("platform_connections")
    .select("*")
    .order("created_at", { ascending: true });

  if (filters?.platform && filters.platform !== "all") {
    query = query.eq("platform", filters.platform);
  } else {
    query = query.in("platform", [...SUPPORTED_PLATFORMS]);
  }

  if (!filters?.includeDisconnected) {
    query = query.eq("status", "active");
  }

  if (filters?.connectionId) {
    query = query.eq("id", filters.connectionId);
  }

  const { data, error } = await query;

  assertNoError(error);
  return (data ?? []) as ConnectionRow[];
}

export async function fetchConnectionBriefRows(connectionIds?: string[]) {
  const supabase = getSupabaseAdmin();

  if (connectionIds && connectionIds.length === 0) {
    return [];
  }

  let query = supabase.from("platform_connection_briefs").select("*");

  if (connectionIds) {
    query = query.in("connection_id", connectionIds);
  }

  const { data, error } = await query.order("created_at", { ascending: true });

  assertNoError(error);
  return (data ?? []) as ConnectionBriefRow[];
}

export async function fetchConnectionBriefRow(connectionId: string) {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from("platform_connection_briefs")
    .select("*")
    .eq("connection_id", connectionId)
    .maybeSingle();

  assertNoError(error);
  return data ? (data as ConnectionBriefRow) : null;
}

export async function fetchPlatformDailyInsightRows(filters?: {
  platform?: PlatformFilter;
  connectionId?: string | null;
  since?: string | null;
  until?: string | null;
}) {
  const supabase = getSupabaseAdmin();
  const buildQuery = () => {
    let query = supabase
      .from("platform_daily_insights")
      .select("*")
      .order("insight_date", { ascending: true })
      .order("id", { ascending: true });

    if (filters?.platform && filters.platform !== "all") {
      query = query.eq("platform", filters.platform);
    } else {
      query = query.in("platform", [...SUPPORTED_PLATFORMS]);
    }

    if (filters?.connectionId && filters.connectionId !== "all") {
      query = query.eq("connection_id", filters.connectionId);
    }

    if (filters?.since) {
      query = query.gte("insight_date", filters.since);
    }

    if (filters?.until) {
      query = query.lte("insight_date", filters.until);
    }

    return query;
  };

  return fetchAllRows<PlatformDailyInsightRow>((from, to) => buildQuery().range(from, to));
}

export async function fetchConnectionById(connectionId: string) {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from("platform_connections")
    .select("*")
    .eq("id", connectionId)
    .in("platform", [...SUPPORTED_PLATFORMS])
    .maybeSingle();

  assertNoError(error);
  return data ? (data as ConnectionRow) : null;
}

export async function fetchSyncRunRows(
  limit: number,
  filters?: {
    platform?: PlatformFilter;
    connectionId?: string | null;
  },
) {
  const supabase = getSupabaseAdmin();
  let query = supabase
    .from("sync_runs")
    .select("*")
    .order("started_at", { ascending: false })
    .limit(limit);

  if (filters?.platform && filters.platform !== "all") {
    query = query.eq("platform", filters.platform);
  } else {
    query = query.in("platform", [...SUPPORTED_PLATFORMS]);
  }

  if (filters?.connectionId && filters.connectionId !== "all") {
    query = query.eq("connection_id", filters.connectionId);
  }

  const { data, error } = await query;

  assertNoError(error);
  return (data ?? []) as SyncRunRow[];
}

export async function fetchContentRowById(contentItemId: string) {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from("content_items")
    .select("*")
    .eq("id", contentItemId)
    .in("platform", [...SUPPORTED_PLATFORMS])
    .maybeSingle();

  assertNoError(error);
  return data ? (data as ContentRow) : null;
}

export async function fetchSnapshotRowsByContentItem(contentItemId: string) {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from("content_metric_snapshots")
    .select("*")
    .eq("content_item_id", contentItemId)
    .order("captured_at", { ascending: false });

  assertNoError(error);
  return (data ?? []) as SnapshotRow[];
}

export async function fetchLatestSnapshotRowByContentItem(contentItemId: string) {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from("content_metric_snapshots")
    .select("*")
    .eq("content_item_id", contentItemId)
    .order("captured_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  assertNoError(error);
  return data ? (data as SnapshotRow) : null;
}

export async function fetchTranscriptTextAssetRowByContentItem(contentItemId: string) {
  const supabase = getSupabaseAdmin();
  const { data, error } = await readEffectiveAssets(table => supabase.from(table)
    .select("*")
    .eq("content_item_id", contentItemId)
    .eq("source_type", "transcript")
    .maybeSingle());

  assertNoError(error);
  return data ? (data as TextAssetRow) : null;
}

export async function fetchTextAssetRowsByContentItem(contentItemId: string) {
  const supabase = getSupabaseAdmin();
  const { data, error } = await readEffectiveAssets(table => supabase.from(table)
    .select("*")
    .eq("content_item_id", contentItemId)
    .order("created_at", { ascending: true }));

  assertNoError(error);
  return (data ?? []) as TextAssetRow[];
}

export async function fetchTextAssetRowsByContentItems(contentItemIds: string[]) {
  if (contentItemIds.length === 0) {
    return [];
  }

  const supabase = getSupabaseAdmin();
  const { data, error } = await readEffectiveAssets(table => supabase.from(table)
    .select("*")
    .in("content_item_id", contentItemIds)
    .order("created_at", { ascending: true }));

  assertNoError(error);
  return (data ?? []) as TextAssetRow[];
}

export async function fetchInsightRowByContentItem(contentItemId: string) {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from("ai_insights")
    .select("*")
    .eq("content_item_id", contentItemId)
    .maybeSingle();

  assertNoError(error);
  return data ? (data as AIInsightRow) : null;
}


export async function fetchPlatformCommentRows(filters?: {
  platform?: PlatformFilter;
  connectionId?: string | null;
  limit?: number;
  since?: string | null;
  until?: string | null;
}) {
  const supabase = getSupabaseAdmin();
  const buildQuery = () => {
    let query = supabase
      .from("platform_comments")
      .select("*")
      .order("commented_at", { ascending: false })
      .order("id", { ascending: false });

    if (filters?.platform && filters.platform !== "all") {
      query = query.eq("platform", filters.platform);
    } else {
      query = query.in("platform", [...SUPPORTED_PLATFORMS]);
    }

    if (filters?.connectionId && filters.connectionId !== "all") {
      query = query.eq("connection_id", filters.connectionId);
    }

    if (filters?.since) {
      const sinceIso = filters.since.includes("T")
        ? filters.since
        : `${filters.since}T00:00:00.000Z`;
      query = query.gte("commented_at", sinceIso);
    }

    if (filters?.until) {
      const untilIso = filters.until.includes("T")
        ? filters.until
        : `${filters.until}T23:59:59.999Z`;
      query = query.lte("commented_at", untilIso);
    }

    return query;
  };

  if (typeof filters?.limit === "number") {
    return fetchRowWindow<PlatformCommentRow>(0, filters.limit, (from, to) => buildQuery().range(from, to));
  }

  return fetchAllRows<PlatformCommentRow>((from, to) => buildQuery().range(from, to));
}


export async function fetchCompetitorProfileByUsername(platform: "instagram", username: string) {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from("competitor_profiles")
    .select("*")
    .eq("platform", platform)
    .eq("username", username)
    .maybeSingle();

  assertNoError(error);
  return data ? (data as CompetitorProfileRow) : null;
}

export async function fetchCompetitorProfileById(profileId: string) {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from("competitor_profiles")
    .select("*")
    .eq("id", profileId)
    .maybeSingle();

  assertNoError(error);
  return data ? (data as CompetitorProfileRow) : null;
}

export async function fetchCompetitorProfileRows(profileIds?: string[]) {
  const supabase = getSupabaseAdmin();

  if (profileIds && profileIds.length === 0) {
    return [];
  }

  let query = supabase.from("competitor_profiles").select("*");

  if (profileIds) {
    query = query.in("id", profileIds);
  }

  const { data, error } = await query.order("updated_at", { ascending: false });

  assertNoError(error);
  return (data ?? []) as CompetitorProfileRow[];
}

export async function fetchCompetitorAnalysisRunRow(runId: string) {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from("competitor_analysis_runs")
    .select("*")
    .eq("id", runId)
    .maybeSingle();

  assertNoError(error);
  return data ? (data as CompetitorAnalysisRunRow) : null;
}

export async function fetchCompetitorAnalysisRunRows(limit = 10) {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from("competitor_analysis_runs")
    .select("*")
    .order("started_at", { ascending: false })
    .limit(limit);

  assertNoError(error);
  return (data ?? []) as CompetitorAnalysisRunRow[];
}

export async function fetchCompetitorContentSnapshotRows(analysisRunId: string) {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from("competitor_content_snapshots")
    .select("*")
    .eq("analysis_run_id", analysisRunId)
    .order("published_at", { ascending: false, nullsFirst: false });

  assertNoError(error);
  return (data ?? []) as CompetitorContentSnapshotRow[];
}

export async function fetchAutomationRunRows(limit = 20, filters?: { type?: AutomationType }) {
  const supabase = getSupabaseAdmin();
  let query = supabase
    .from("automation_runs")
    .select("*")
    .order("started_at", { ascending: false })
    .limit(limit);

  if (filters?.type) {
    query = query.eq("type", filters.type);
  }

  const { data, error } = await query;

  assertNoError(error);
  return (data ?? []) as AutomationRunRow[];
}

export async function fetchAutomationRunRow(runId: string) {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from("automation_runs")
    .select("*")
    .eq("id", runId)
    .maybeSingle();

  assertNoError(error);
  return data ? (data as AutomationRunRow) : null;
}

export async function fetchAutomationOutputRows(runId: string) {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from("automation_outputs")
    .select("*")
    .eq("run_id", runId)
    .order("created_at", { ascending: true });

  assertNoError(error);
  return (data ?? []) as AutomationOutputRow[];
}

export async function fetchAutomationRunItemRows(runId: string) {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from("automation_run_items")
    .select("*")
    .eq("run_id", runId)
    .order("position", { ascending: true });

  assertNoError(error);
  return (data ?? []) as AutomationRunItemRow[];
}
