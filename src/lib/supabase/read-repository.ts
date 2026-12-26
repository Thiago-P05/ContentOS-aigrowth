import { cache } from "react";
import { after } from "next/server";
import {
  buildContentCatalogCacheKey,
  buildContentLibraryCacheKey,
  buildDashboardOverviewCacheKey,
  CONTENT_CATALOG_TTL_SECONDS,
  DASHBOARD_OVERVIEW_TTL_SECONDS,
  getCachedJson,
  getDashboardCacheGeneration,
  setCachedJson,
} from "@/lib/cache/read-cache";
import { getDefaultPlatformConnectionBriefFields } from "@/lib/connection-briefs";
import {
  buildCompetitionWindowAggregate,
  getTopCompetitorPostsByComments,
  getTopCompetitorPostsByViews,
} from "@/lib/competition/metrics";
import { buildDashboardPerformanceFromDailyInsights, type DailyPerformanceInput } from "@/lib/daily-dashboard-performance";
import {
  getDashboardPreviousAnchor,
  getDashboardRangeBounds,
  toDashboardDateKey,
  toDashboardDateOnly,
} from "@/lib/dashboard-range";
import { isContentItemHiddenFromCatalog } from "@/lib/content-media";
import {
  CONTENT_LIBRARY_PAGE_SIZE,
  CONTENT_LIBRARY_SCAN_CHUNK_SIZE,
  CONTENT_LIBRARY_SCAN_MAX_CHUNKS,
  encodeContentLibraryCursor,
  matchesContentLibrarySection,
  scanContentLibraryCandidates,
  type ContentLibraryCursor,
  type ContentLibraryCursorCandidate,
  type ContentLibrarySection,
} from "@/lib/content-library-pagination";
import {
  computeDerivedMetrics,
  sumObservedInteractions,
  createDashboardMetricRecord,
  createNullableDashboardMetricRecord,
  DASHBOARD_METRIC_KEYS,
  DASHBOARD_METRIC_REGISTRY,
} from "@/lib/dashboard-metrics";
import { getMissingEnvKeys, hasInstagramLegacyConfig, hasSupabaseConfig } from "@/lib/env";
import { buildContentFormatPerformance } from "@/lib/content-format-performance";
import { createServerTimer } from "@/lib/perf/server-timing";
import { resolvePreferredConnectionId } from "@/lib/preferred-connection";
import {
  getLatestMetrics,
  toAIInsight,
  normalizeSourceContentItemIds,
  toContentItem,
  toContentScript,
  toContentScriptSummary,
  toScriptWorkflowColumn,
  toMetricSnapshot,
  toPlatformComment,
  toPlatformConnection,
  toPlatformConnectionBrief,
  toPlatformConnectionCredentials,
  toAutomationOutput,
  toAutomationRun,
  toAutomationRunItem,
  toCompetitorAnalysisHistoryItem,
  toCompetitorAnalysisReport,
  toCompetitorAnalysisRun,
  toCompetitorContentSnapshot,
  toCompetitorProfile,
  toSyncRun,
  toTextAsset,
} from "@/lib/supabase/mappers";
import {
  fetchConnectionBriefRow,
  fetchConnectionBriefRows,
  fetchConnectionById,
  fetchConnectionRows,
  fetchContentRowById,
  fetchContentLibraryInsightIds,
  fetchContentLibraryTranscriptIds,
  fetchContentLibraryRows,
  fetchContentItemCount,
  fetchContentItemOptionRows,
  fetchContentRows,
  fetchContentScriptRow,
  fetchContentScriptAssociationRows,
  fetchContentScriptSummaryRows,
  fetchContentScriptFormatRows,
  fetchContentScriptRows,
  fetchScriptWorkflowColumnRows,
  fetchInsightRowByContentItem,
  fetchInsightRows,
  fetchLatestContentPublishedAt,
  fetchLatestDailyInsightDate,
  fetchLatestSnapshotRows,
  fetchLatestContentLibrarySnapshotRows,
  fetchSnapshotRows,
  fetchPlatformCommentRows,
  fetchPlatformDailyInsightRows,
  fetchSnapshotRowsByContentItem,
  fetchLatestSnapshotRowByContentItem,
  fetchTranscriptTextAssetRowByContentItem,
  fetchAutomationOutputRows,
  fetchAutomationRunItemRows,
  fetchAutomationRunRow,
  fetchAutomationRunRows,
  fetchSyncRunRows,
  fetchTextAssetRowsByContentItem,
  fetchTextAssetRowsByContentItems,
  fetchCompetitorAnalysisRunRow,
  fetchCompetitorAnalysisRunRows,
  fetchCompetitorContentSnapshotRows,
  fetchCompetitorProfileById,
  fetchCompetitorProfileRows,
  type ContentLibraryRow,
  type ContentItemOptionRow,
} from "@/lib/supabase/queries";
import {
  DATABASE_SETUP_ISSUE,
  SUPABASE_UNAVAILABLE_ISSUE,
  isRecoverableSetupError,
  isTransientSupabaseError,
} from "@/lib/supabase/errors";
import { metricValue } from "@/lib/utils";
import type {
  AutomationRunDetail,
  AutomationType,
  ContentDetail,
  ContentScript,
  ContentScriptAssociationOption,
  ContentScriptSummary,
  ContentLibraryItem,
  ContentListItem,
  DashboardOverview,
  DashboardRange,
  Platform,
  PlatformConnection,
  PlatformConnectionBrief,
  PlatformFilter,
  SyncRun,
  TextAsset,
} from "@/lib/types";
import { SCRIPT_FORMATS, type ScriptStatus } from "@/lib/scripts";
import type { SnapshotRow } from "@/lib/supabase/types";
import type {
  CompetitionAnalysisDetail,
  CompetitorAnalysisHistoryItem,
} from "@/lib/competition/types";

function attachConnectionBriefs(
  connections: PlatformConnection[],
  briefRows: Awaited<ReturnType<typeof fetchConnectionBriefRows>>,
) {
  const briefMap = new Map(
    briefRows.map((row) => {
      const brief = toPlatformConnectionBrief(row);
      return [brief.connectionId, brief] as const;
    }),
  );

  return connections.map((connection) => ({
    ...connection,
    brief:
      briefMap.get(connection.id) ?? {
        id: `default-${connection.id}`,
        connectionId: connection.id,
        ...getDefaultPlatformConnectionBriefFields(),
        createdAt: connection.createdAt,
        updatedAt: connection.updatedAt,
      },
  }));
}
function normalizeConnectionSelection(
  availableConnections: PlatformConnection[],
  connectionId?: string | null,
) {
  return resolvePreferredConnectionId(availableConnections, connectionId);
}

function filterCatalogByPlatformAndConnection(
  items: ContentListItem[],
  platform: PlatformFilter,
  connectionId?: string | null,
) {
  let nextItems = items;

  if (platform !== "all") {
    nextItems = nextItems.filter((item) => item.platform === platform);
  }

  if (connectionId && connectionId !== "all") {
    nextItems = nextItems.filter((item) => item.connectionId === connectionId);
  }

  return nextItems;
}

function filterCatalogByRange(
  items: ContentListItem[],
  range: DashboardRange,
  anchor?: string | null,
) {
  if (range === "all") {
    return items;
  }

  const bounds = getDashboardRangeBounds(range, anchor);

  if (!bounds.start || !bounds.end) {
    return items;
  }

  const start = bounds.start.getTime();
  const end = bounds.end.getTime();

  return items.filter((item) => {
    const publishedAt = toDashboardDateOnly(item.publishedAt).getTime();
    return publishedAt >= start && publishedAt <= end;
  });
}

function toAnchorDate(value: string | null | undefined) {
  if (!value) {
    return null;
  }

  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return value;
  }

  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }

  return toDashboardDateKey(parsed);
}

function hasMetricRecordValue(metrics: Record<string, number | null>) {
  return Object.values(metrics).some(
    (value) => typeof value === "number" && Number.isFinite(value) && value > 0,
  );
}

function hasDailyInsightMetricValue(
  row: Awaited<ReturnType<typeof fetchPlatformDailyInsightRows>>[number],
) {
  return [
    row.views,
    row.impressions,
    row.reach,
    row.likes,
    row.comments,
    row.shares,
    row.saves,
    row.content_interactions,
    row.profile_visits,
    row.link_clicks,
    row.follows,
    row.follower_count,
    row.watch_time_minutes,
    row.average_view_duration_seconds,
    row.subscribers_gained,
    row.subscribers_lost,
  ].some((value) => typeof value === "number" && Number.isFinite(value) && value > 0);
}

function getLatestCatalogAnchor(items: ContentListItem[]) {
  return items.reduce<string | null>((latest, item) => {
    if (!hasMetricRecordValue(item.latestMetrics)) {
      return latest;
    }

    const anchorDate = toAnchorDate(item.publishedAt);
    if (!anchorDate) {
      return latest;
    }

    return !latest || anchorDate > latest ? anchorDate : latest;
  }, null);
}

function getLatestDailyInsightAnchor(
  rows: Awaited<ReturnType<typeof fetchPlatformDailyInsightRows>>,
) {
  return rows.reduce<string | null>((latest, row) => {
    if (!hasDailyInsightMetricValue(row)) {
      return latest;
    }

    const anchorDate = toAnchorDate(row.insight_date);
    if (!anchorDate) {
      return latest;
    }

    return !latest || anchorDate > latest ? anchorDate : latest;
  }, null);
}

function getLatestDashboardAnchor(
  catalog: ContentListItem[],
  dailyInsightRows: Awaited<ReturnType<typeof fetchPlatformDailyInsightRows>>,
) {
  const latestCatalogAnchor = getLatestCatalogAnchor(catalog);
  const latestInsightAnchor = getLatestDailyInsightAnchor(dailyInsightRows);

  if (latestCatalogAnchor && latestInsightAnchor) {
    return latestCatalogAnchor > latestInsightAnchor ? latestCatalogAnchor : latestInsightAnchor;
  }

  return latestCatalogAnchor ?? latestInsightAnchor;
}

function resolveSelectedDashboardAnchor(
  requestedAnchor: string | null | undefined,
  latestDataAnchor: string | null,
) {
  const normalizedRequestedAnchor = toAnchorDate(requestedAnchor);

  if (normalizedRequestedAnchor && latestDataAnchor && normalizedRequestedAnchor > latestDataAnchor) {
    return latestDataAnchor;
  }

  return normalizedRequestedAnchor ?? latestDataAnchor;
}

function toIsoDateBound(value: Date) {
  return value.toISOString().slice(0, 10);
}

function addIsoUtcDays(dateIso: string, days: number) {
  const date = new Date(`${dateIso}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return toIsoDateBound(date);
}

function toTimestampQueryStart(dateIso: string) {
  return `${dateIso}T00:00:00.000Z`;
}

function toTimestampQueryEnd(dateIso: string) {
  // Fetch through the next UTC day so a late-evening ART timestamp on `dateIso`
  // (stored as the following UTC morning) is not dropped. In-memory range
  // filters remain the source of truth.
  return `${addIsoUtcDays(dateIso, 1)}T23:59:59.999Z`;
}

export function buildDashboardQueryEnvelope(
  range: DashboardRange,
  selectedAnchor: string | null | undefined,
  now = new Date(),
) {
  if (range === "all") {
    return { start: null, end: null };
  }

  const currentBounds = getDashboardRangeBounds(range, selectedAnchor, now);
  const currentAnchor = currentBounds.anchor;
  const windows = [
    currentBounds,
    getDashboardRangeBounds(range, getDashboardPreviousAnchor(range, currentAnchor, now), now),
    getDashboardRangeBounds("month", currentAnchor, now),
    getDashboardRangeBounds("month", getDashboardPreviousAnchor("month", currentAnchor, now), now),
  ];

  const starts = windows
    .map((bounds) => bounds.start)
    .filter((value): value is Date => value instanceof Date);
  const ends = windows
    .map((bounds) => bounds.end)
    .filter((value): value is Date => value instanceof Date);

  if (starts.length === 0 || ends.length === 0) {
    return { start: null, end: null };
  }

  return {
    start: toIsoDateBound(new Date(Math.min(...starts.map((value) => value.getTime())))),
    end: toIsoDateBound(new Date(Math.max(...ends.map((value) => value.getTime())))),
  };
}

function filterDailyInsightRowsByRange(
  rows: Awaited<ReturnType<typeof fetchPlatformDailyInsightRows>>,
  since: string | null,
  until: string | null,
) {
  return rows.filter((row) => {
    if (since && row.insight_date < since) {
      return false;
    }

    if (until && row.insight_date > until) {
      return false;
    }

    return true;
  });
}

function applyObservedCommentsToInputs(
  inputs: DailyPerformanceInput[],
  commentRows: Awaited<ReturnType<typeof fetchPlatformCommentRows>>,
  range: DashboardRange,
  anchor?: string | null,
) {
  const rangedCommentRows = filterCommentRowsByRange(commentRows, range, anchor);
  if (rangedCommentRows.length === 0) {
    return inputs;
  }

  const commentCounts = new Map<string, number>();
  for (const row of rangedCommentRows) {
    const insightDate = toDashboardDateKey(row.commented_at);
    const key = `${row.platform}:${row.connection_id ?? "unknown"}:${insightDate}`;
    commentCounts.set(key, (commentCounts.get(key) ?? 0) + 1);
  }

  const existingKeys = new Set<string>();
  for (const input of inputs) {
    const key = `${input.platform}:${input.connectionId}:${input.insightDate}`;
    existingKeys.add(key);
    const comments = commentCounts.get(key);
    if (typeof comments === "number") {
      input.metrics.comments = comments;
    }
  }

  for (const [key, comments] of commentCounts.entries()) {
    if (existingKeys.has(key)) {
      continue;
    }
    const [metricPlatform, metricConnectionId, insightDate] = key.split(":");
    inputs.push({
      insightDate,
      platform: metricPlatform as Platform,
      connectionId: metricConnectionId,
      metrics: { comments },
    });
  }

  inputs.sort((left, right) => left.insightDate.localeCompare(right.insightDate));
  return inputs;
}

function filterCommentRowsByRange(
  rows: Awaited<ReturnType<typeof fetchPlatformCommentRows>>,
  range: DashboardRange,
  anchor?: string | null,
) {
  if (range === "all") {
    return rows;
  }

  const bounds = getDashboardRangeBounds(range, anchor);

  if (!bounds.start || !bounds.end) {
    return rows;
  }

  const start = bounds.start.getTime();
  const end = bounds.end.getTime();

  return rows.filter((row) => {
    const commentedAt = toDashboardDateOnly(row.commented_at).getTime();
    return commentedAt >= start && commentedAt <= end;
  });
}

function appendSetupIssue(issues: string[], issue: string) {
  if (!issues.includes(issue)) {
    issues.push(issue);
  }
}

function buildCatalog(
  itemRows: Awaited<ReturnType<typeof fetchContentRows>>,
  latestSnapshotRows: Awaited<ReturnType<typeof fetchLatestSnapshotRows>>,
  insightRows: Awaited<ReturnType<typeof fetchInsightRows>> = [],
) {
  const latestMetrics = getLatestMetrics(latestSnapshotRows.map(toMetricSnapshot));
  const latestInsightByItem = new Map(
    insightRows.map((row) => {
      const insight = toAIInsight(row);
      return [insight.contentItemId, insight] as const;
    }),
  );

  return itemRows
    .filter(
      (row) =>
        !isContentItemHiddenFromCatalog({
          platform: row.platform,
          rawPayload: row.raw_payload ?? {},
          status: row.status,
        }),
    )
    .map(toContentItem)
    .map((item) => ({
      ...item,
      latestMetrics: latestMetrics.get(item.id)?.metrics ?? {},
      latestInsight: latestInsightByItem.get(item.id) ?? null,
    }));
}

async function fetchInsightRowsOrEmpty(contentItemIds: string[]) {
  try {
    return await fetchInsightRows(contentItemIds);
  } catch (error) {
    if (isRecoverableSetupError(error)) {
      return [];
    }

    throw error;
  }
}
async function fetchInsightRowOrNull(contentItemId: string) {
  try {
    return await fetchInsightRowByContentItem(contentItemId);
  } catch (error) {
    if (isRecoverableSetupError(error)) {
      return null;
    }

    throw error;
  }
}

function rawPayloadMetricValue(rawPayload: Record<string, unknown>, keys: string[]) {
  for (const key of keys) {
    const candidate = rawPayload[key];

    if (typeof candidate === "number") {
      return candidate;
    }

    if (candidate && typeof candidate === "object") {
      const value = (candidate as { value?: unknown }).value;

      if (typeof value === "number") {
        return value;
      }

      if (
        value &&
        typeof value === "object" &&
        "follows" in value &&
        typeof value.follows === "number"
      ) {
        return value.follows;
      }

      if ("follows" in candidate && typeof candidate.follows === "number") {
        return candidate.follows;
      }
    }
  }

  return null;
}

function rawPayloadFollowsValue(rawPayload: Record<string, unknown>) {
  return rawPayloadMetricValue(rawPayload, ["follows", "follows_and_unfollows"]);
}

type CatalogMetricTotals = {
  views: number;
  reach: number;
  likes: number;
  comments: number;
  shares: number;
  saves: number;
  profileVisits: number;
  linkClicks: number;
  follows: number;
  contentInteractions: number;
};

function createCatalogMetricTotals(): CatalogMetricTotals {
  return {
    views: 0,
    reach: 0,
    likes: 0,
    comments: 0,
    shares: 0,
    saves: 0,
    profileVisits: 0,
    linkClicks: 0,
    follows: 0,
    contentInteractions: 0,
  };
}

function addCatalogItemMetrics(totals: CatalogMetricTotals, item: ContentListItem) {
  const views =
    metricValue(
      item.latestMetrics,
      "views",
      "viewCount",
      "view_count",
      "video_views",
      "play_count",
      "plays",
      "content_views",
      "impressions",
      "reach",
    ) ?? 0;
  const reach =
    metricValue(
      item.latestMetrics,
      "reach",
      "views",
      "viewCount",
      "view_count",
      "video_views",
      "play_count",
    ) ?? 0;
  const likes = metricValue(item.latestMetrics, "likes", "likeCount", "like_count") ?? 0;
  const comments =
    metricValue(item.latestMetrics, "comments", "commentCount", "comment_count") ?? 0;
  const shares = metricValue(item.latestMetrics, "shares", "shareCount", "share_count") ?? 0;
  const saves = metricValue(item.latestMetrics, "saves", "saved", "save_count", "saved_count") ?? 0;
  const profileVisits = metricValue(item.latestMetrics, "profileVisits", "profile_views") ?? 0;
  const linkClicks =
    metricValue(
      item.latestMetrics,
      "linkClicks",
      "link_clicks",
      "website_clicks",
      "profile_links_taps",
    ) ?? 0;
  const follows = metricValue(item.latestMetrics, "follows") ?? 0;
  const contentInteractions =
    metricValue(
      item.latestMetrics,
      "contentInteractions",
      "content_interactions",
      "total_interactions",
    ) ??
    likes + comments + shares + saves;

  totals.views += views;
  totals.reach += reach;
  totals.likes += likes;
  totals.comments += comments;
  totals.shares += shares;
  totals.saves += saves;
  totals.profileVisits += profileVisits;
  totals.linkClicks += linkClicks;
  totals.follows += follows;
  totals.contentInteractions += contentInteractions;

  return totals;
}

function getCatalogMetricTotals(items: ContentListItem[]) {
  return items.reduce((totals, item) => addCatalogItemMetrics(totals, item), createCatalogMetricTotals());
}

function formatCatalogSeriesLabel(dateKey: string) {
  const [, month, day] = dateKey.split("-");
  return `${day ?? "00"}/${month ?? "00"}`;
}

function buildCatalogPerformanceSeries(items: ContentListItem[]): DashboardOverview["performanceSeries"] {
  const buckets = new Map<string, ContentListItem[]>();

  for (const item of items) {
    const dateKey = toDashboardDateKey(item.publishedAt);
    const bucketItems = buckets.get(dateKey) ?? [];
    bucketItems.push(item);
    buckets.set(dateKey, bucketItems);
  }

  return [...buckets.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .slice(-30)
    .map(([dateKey, bucketItems]) => {
      const totals = getCatalogMetricTotals(bucketItems);
      const metrics = createDashboardMetricRecord(0);
      const observedMetrics: DashboardOverview["performanceSeries"][number]["observedMetrics"] = [];

      for (const [metricKey, value] of Object.entries(totals)) {
        const key = metricKey as keyof typeof metrics;
        metrics[key] = value;

        if (value > 0) {
          observedMetrics.push(key);
        }
      }

      const derived = computeDerivedMetrics(metrics, { publishedItems: bucketItems.length });
      for (const [metricKey, value] of Object.entries(derived)) {
        if (typeof value !== "number" || !Number.isFinite(value)) {
          continue;
        }

        const key = metricKey as keyof typeof metrics;
        metrics[key] = value;

        if (value > 0 && !observedMetrics.includes(key)) {
          observedMetrics.push(key);
        }
      }

      return {
        bucketStart: `${dateKey}T00:00:00.000Z`,
        bucketEnd: `${dateKey}T23:59:59.999Z`,
        label: formatCatalogSeriesLabel(dateKey),
        publishedAt: `${dateKey}T00:00:00.000Z`,
        isPending: false,
        hasObservedData: observedMetrics.length > 0,
        observedMetrics,
        metrics,
      };
    })
    .filter((point) => point.hasObservedData);
}

const CATALOG_FALLBACK_METRIC_KEYS = [
  "views",
  "reach",
  "likes",
  "comments",
  "shares",
  "saves",
  "profileVisits",
  "linkClicks",
  "follows",
  "contentInteractions",
] as const;

/**
 * TikTok only exposes cumulative counters, so engagement has to come from the
 * deltas observed inside the period: never from catalog lifetime values, and
 * unknown stays null. `totals` may already carry catalog fallbacks.
 */
function applyObservedTikTokEngagement(
  totals: DashboardOverview["performanceTotals"],
  observed: ReturnType<typeof buildDashboardPerformanceFromDailyInsights>["totals"],
  platform: PlatformFilter,
  inputs: DailyPerformanceInput[],
) {
  if (platform !== "tiktok" && !inputs.some((input) => input.platform === "tiktok")) {
    return;
  }

  totals.engagementRate = computeDerivedMetrics(observed).engagementRate;
  if (platform === "tiktok") {
    totals.contentInteractions = sumObservedInteractions(observed);
  }
}

/**
 * Builds a period's metrics from the exact same sources for current, previous
 * and month windows: daily insights + TikTok snapshot deltas for that window,
 * with a catalog fallback only when a metric was not observed at all (null).
 * Observed zeroes are valid data and are never replaced by catalog lifetime values.
 */
function buildWindowPerformanceTotals(options: {
  dailyInsightRows: Awaited<ReturnType<typeof fetchPlatformDailyInsightRows>>;
  snapshotRows?: SnapshotRow[];
  snapshotCatalog?: ContentListItem[];
  commentRows?: Awaited<ReturnType<typeof fetchPlatformCommentRows>>;
  catalog: ContentListItem[];
  range: DashboardRange;
  anchor?: string | null;
  windowStart?: string | null;
  windowEnd?: string | null;
  platform: PlatformFilter;
  now?: Date;
  allowCatalogFallback?: boolean;
}): DashboardOverview["performanceTotals"] {
  const snapshotRows = options.snapshotRows ?? [];
  const baseInputs: DailyPerformanceInput[] = [
    ...toDailyPerformanceInput(options.dailyInsightRows),
    ...(options.platform === "tiktok" || options.platform === "all"
      ? buildTikTokSnapshotPerformanceInputs(
          snapshotRows,
          options.snapshotCatalog ?? options.catalog,
          { windowStart: options.windowStart, windowEnd: options.windowEnd },
        )
      : []),
  ];
  const inputs = options.commentRows
    ? applyObservedCommentsToInputs(baseInputs, options.commentRows, options.range, options.anchor)
    : baseInputs;
  const rawPerformance = buildDashboardPerformanceFromDailyInsights(
    inputs,
    options.range,
    options.anchor,
    options.now,
  );
  const totals = createNullableDashboardMetricRecord(null);

  for (const metricKey of DASHBOARD_METRIC_KEYS) {
    if (DASHBOARD_METRIC_REGISTRY[metricKey].aggregation === "derived") {
      continue;
    }
    const value = rawPerformance.totals[metricKey];
    totals[metricKey] =
      typeof value === "number" && Number.isFinite(value) ? value : null;
  }

  // followerCount is a gauge per connection: sum the latest observed value of
  // each connection (not an average across connections).
  const latestFollowerByConnection = new Map<string, { insightDate: string; value: number }>();
  for (const row of options.dailyInsightRows) {
    if (row.platform === "instagram") {
      continue;
    }
    if (typeof row.follower_count !== "number" || !Number.isFinite(row.follower_count)) {
      continue;
    }
    const connectionKey = `${row.platform}:${row.connection_id ?? "unknown"}`;
    const previous = latestFollowerByConnection.get(connectionKey);
    if (!previous || row.insight_date >= previous.insightDate) {
      latestFollowerByConnection.set(connectionKey, {
        insightDate: row.insight_date,
        value: row.follower_count,
      });
    }
  }
  totals.followerCount = latestFollowerByConnection.size > 0
    ? [...latestFollowerByConnection.values()].reduce((sum, entry) => sum + entry.value, 0)
    : null;

  if (options.allowCatalogFallback) {
    const catalogTotals = getCatalogMetricTotals(options.catalog);
    for (const metricKey of CATALOG_FALLBACK_METRIC_KEYS) {
      if (totals[metricKey] !== null) {
        continue;
      }
      const value = catalogTotals[metricKey];
      if (typeof value === "number" && Number.isFinite(value) && value > 0) {
        totals[metricKey] = value;
      }
    }
  }

  const derived = computeDerivedMetrics(totals, {
    publishedItems: options.catalog.length,
  });
  for (const [metricKey, value] of Object.entries(derived)) {
    totals[metricKey as keyof typeof totals] =
      typeof value === "number" && Number.isFinite(value) ? value : null;
  }

  if (typeof totals.follows === "number" && totals.follows < 0) {
    totals.follows = null;
  }

  applyObservedTikTokEngagement(totals, rawPerformance.totals, options.platform, inputs);

  return totals;
}

function toDailyPerformanceInput(
  rows: Awaited<ReturnType<typeof fetchPlatformDailyInsightRows>>,
) {
  return rows.map((row) => {
    const rawPayload = row.raw_payload ?? {};
    const followerCount = row.follower_count;
    const followsFromApi = row.follows ?? rawPayloadFollowsValue(rawPayload);

    return {
      insightDate: row.insight_date,
      platform: row.platform,
      connectionId: row.connection_id,
      metrics: {
        views:
          row.views ??
          row.impressions ??
          rawPayloadMetricValue(rawPayload, ["views", "content_views"]),
        reach: row.reach ?? rawPayloadMetricValue(rawPayload, ["reach"]),
        likes:
          (row as { likes?: number | null }).likes ??
          rawPayloadMetricValue(rawPayload, ["likes"]),
        comments:
          (row as { comments?: number | null }).comments ??
          rawPayloadMetricValue(rawPayload, ["comments"]),
        shares:
          (row as { shares?: number | null }).shares ??
          rawPayloadMetricValue(rawPayload, ["shares"]),
        saves:
          (row as { saves?: number | null }).saves ??
          rawPayloadMetricValue(rawPayload, ["saves"]),
        contentInteractions:
          row.content_interactions ??
          rawPayloadMetricValue(rawPayload, ["total_interactions"]),
        profileVisits:
          row.profile_visits ?? rawPayloadMetricValue(rawPayload, ["profile_views"]),
        linkClicks:
          row.link_clicks ??
          rawPayloadMetricValue(rawPayload, ["website_clicks", "profile_links_taps"]),
        follows:
          row.platform === "instagram"
            ? followerCount ?? followsFromApi
            : row.platform === "youtube"
              ? row.subscribers_gained ?? followsFromApi
              : row.follows ?? followsFromApi,
        // Instagram follower_count is a daily delta, not a stock gauge.
        followerCount: row.platform === "instagram" ? null : followerCount,
        watchTimeMinutes:
          (row as { watch_time_minutes?: number | null }).watch_time_minutes ??
          rawPayloadMetricValue(rawPayload, ["estimatedMinutesWatched", "watch_time_minutes"]),
        averageViewDurationSeconds:
          (row as { average_view_duration_seconds?: number | null }).average_view_duration_seconds ??
          rawPayloadMetricValue(rawPayload, ["averageViewDuration", "average_view_duration_seconds"]),
        subscribersGained:
          (row as { subscribers_gained?: number | null }).subscribers_gained ??
          rawPayloadMetricValue(rawPayload, ["subscribersGained", "subscribers_gained"]),
        subscribersLost:
          (row as { subscribers_lost?: number | null }).subscribers_lost ??
          rawPayloadMetricValue(rawPayload, ["subscribersLost", "subscribers_lost"]),
        avgWatchTimeMs: rawPayloadMetricValue(rawPayload, ["ig_reels_avg_watch_time", "avg_watch_time"]),
        skipRate: rawPayloadMetricValue(rawPayload, ["reels_skip_rate", "skip_rate"]),
      },
    };
  });
}

export type TikTokSnapshotPerformanceOptions = {
  /** Dashboard calendar date (YYYY-MM-DD) where the evaluated window starts. */
  windowStart?: string | null;
  /** Dashboard calendar date (YYYY-MM-DD) where the evaluated window ends. */
  windowEnd?: string | null;
};

export function buildTikTokSnapshotPerformanceInputs(
  snapshots: SnapshotRow[],
  catalog: ContentListItem[],
  options: TikTokSnapshotPerformanceOptions = {},
): DailyPerformanceInput[] {
  const contentMetaById = new Map(
    catalog.map((item) => [
      item.id,
      { connectionId: item.connectionId, publishedAt: item.publishedAt },
    ]),
  );
  const snapshotsByContentId = new Map<string, SnapshotRow[]>();

  for (const snapshot of snapshots) {
    if (snapshot.source_platform !== "tiktok" || !contentMetaById.has(snapshot.content_item_id)) {
      continue;
    }
    const entries = snapshotsByContentId.get(snapshot.content_item_id) ?? [];
    entries.push(snapshot);
    snapshotsByContentId.set(snapshot.content_item_id, entries);
  }

  const inputs: DailyPerformanceInput[] = [];
  const metricKeys = ["views", "likes", "comments", "shares", "saves"] as const;
  const windowStart = options.windowStart ?? null;
  const windowEnd = options.windowEnd ?? null;

  for (const [contentItemId, entries] of snapshotsByContentId) {
    entries.sort((left, right) => left.captured_at.localeCompare(right.captured_at));
    const meta = contentMetaById.get(contentItemId);
    if (!meta?.connectionId) continue;
    const contentPublishedMs = Date.parse(meta.publishedAt);
    const contentPublishedDate = toDashboardDateKey(meta.publishedAt);

    for (let index = 0; index < entries.length; index += 1) {
      const current = entries[index]!;
      const captureDate = toDashboardDateKey(current.captured_at);

      // Prior snapshots are always kept in the iteration as real baselines,
      // but only rows attributed inside the evaluated window are emitted.
      if (windowStart && captureDate < windowStart) continue;
      if (windowEnd && captureDate > windowEnd) continue;

      const metrics: DailyPerformanceInput["metrics"] = {};

      if (index === 0) {
        const capturedMs = Date.parse(current.captured_at);
        const publishedInsideWindow = Boolean(
          Number.isFinite(contentPublishedMs) &&
            Number.isFinite(capturedMs) &&
            capturedMs >= contentPublishedMs &&
            (!windowStart || contentPublishedDate >= windowStart),
        );

        if (!publishedInsideWindow) {
          // No prior snapshot and content existed before the window: lifetime
          // counters cannot be attributed to this period -> explicit unknown.
          for (const key of metricKeys) {
            const value = metricValue(current.metrics ?? {}, key);
            if (typeof value === "number" || key in (current.metrics ?? {})) {
              metrics[key] = null;
            }
          }
        } else {
          // Published inside the window: cumulative counters start at zero.
          for (const key of metricKeys) {
            const value = metricValue(current.metrics ?? {}, key);
            if (typeof value === "number") {
              metrics[key] = Math.max(0, value);
            } else if (key in (current.metrics ?? {})) {
              metrics[key] = null;
            }
          }
        }
      } else {
        const previous = entries[index - 1]!;
        const currentMetrics = current.metrics ?? {};
        const previousMetrics = previous.metrics ?? {};

        for (const key of metricKeys) {
          const currentValue = metricValue(currentMetrics, key);
          const previousValue = metricValue(previousMetrics, key);
          if (typeof currentValue === "number" && typeof previousValue === "number") {
            metrics[key] = Math.max(0, currentValue - previousValue);
          } else if (key in currentMetrics || key in previousMetrics) {
            metrics[key] = null;
          }
        }
      }

      if (Object.keys(metrics).length > 0) {
        inputs.push({
          insightDate: captureDate,
          platform: "tiktok",
          connectionId: meta.connectionId,
          metrics,
        });
      }
    }
  }

  return inputs;
}

function buildSuspiciousFollowerCountKeySet(
  rows: Awaited<ReturnType<typeof fetchPlatformDailyInsightRows>>,
) {
  const rowsByConnection = new Map<string, typeof rows>();

  for (const row of rows) {
    if (row.platform !== "instagram") {
      continue;
    }

    const connectionRows = rowsByConnection.get(row.connection_id) ?? [];
    connectionRows.push(row);
    rowsByConnection.set(row.connection_id, connectionRows);
  }

  const suspiciousKeys = new Set<string>();

  for (const [connectionId, connectionRows] of rowsByConnection.entries()) {
    const ordered = [...connectionRows].sort((left, right) =>
      left.insight_date.localeCompare(right.insight_date),
    );
    let hadPositiveFollowerCount = false;

    for (const row of ordered) {
      const followerCount = row.follower_count;
      if (typeof followerCount !== "number" || !Number.isFinite(followerCount)) {
        continue;
      }

      if (followerCount > 0) {
        hadPositiveFollowerCount = true;
        continue;
      }

      if (!hadPositiveFollowerCount) {
        continue;
      }

      const rawPayload = row.raw_payload ?? {};
      const candidateEndTime =
        ((rawPayload.follower_count as { end_time?: unknown } | undefined)?.end_time) ?? null;
      const metricDate = normalizeMetricDateFromEndTime(candidateEndTime) ?? row.insight_date;
      suspiciousKeys.add(`${row.platform}:${connectionId}:${metricDate}`);
    }
  }

  return suspiciousKeys;
}

function normalizeMetricDateFromEndTime(endTime: unknown) {
  if (typeof endTime !== "string" || endTime.length < 10) {
    return null;
  }

  const parsed = new Date(endTime);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString().slice(0, 10);
  }

  const fallback = endTime.slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(fallback) ? fallback : null;
}

function emptyOverview(
  missingEnv: string[],
  range: DashboardRange,
  platform: PlatformFilter,
): DashboardOverview {
  return {
    configured: false,
    missingEnv,
    setupIssues: [],
    generatedAt: new Date().toISOString(),
    selectedRange: range,
    selectedPlatform: platform,
    selectedConnectionId: null,
    selectedAnchor: null,
    latestDataAnchor: null,
    availableConnections: [],
    allTimePublishedItems: 0,
    totals: {
      publishedItems: 0,
      analyzedItems: 0,
      totalViews: 0,
      totalComments: 0,
      avgEngagementRate: null,
      avgWatchTimeMs: null,
    },
    performanceTotals: createNullableDashboardMetricRecord(null),
    monthPerformanceTotals: createNullableDashboardMetricRecord(null),
    previousPeriodTotals: createNullableDashboardMetricRecord(null),
    previousMonthTotals: createNullableDashboardMetricRecord(null),
    performanceAvailability: {
      status: "empty",
      message: "Sin datos observados para este periodo.",
    },
    platformBreakdown: [],
    performanceSeries: [],
    contentFormatPerformance: { views: [], comments: [], reach: [] },
    topContent: [],
    recentComments: [],
    lastSyncRuns: [],
    followersLost: null,
    connectionViewTotals: [],
  };
}

export async function listPlatformConnections(filters?: {
  platform?: PlatformFilter;
  includeDisconnected?: boolean;
  /** When false, skip loading connection briefs (cheaper list for pickers). Default true. */
  includeBriefs?: boolean;
}) {
  if (!hasSupabaseConfig()) {
    return [];
  }

  let rows: Awaited<ReturnType<typeof fetchConnectionRows>> = [];

  try {
    rows = await fetchConnectionRows({
      platform: filters?.platform,
      includeDisconnected: filters?.includeDisconnected,
    });
  } catch (error) {
    if (isRecoverableSetupError(error)) {
      return [];
    }

    throw error;
  }

  if (filters?.includeBriefs === false) {
    return attachConnectionBriefs(rows.map(toPlatformConnection), []);
  }

  try {
    const briefs = await fetchConnectionBriefRows(rows.map((row) => row.id));
    return attachConnectionBriefs(rows.map(toPlatformConnection), briefs);
  } catch (error) {
    if (isRecoverableSetupError(error)) {
      return attachConnectionBriefs(rows.map(toPlatformConnection), []);
    }

    throw error;
  }
}

export async function getPlatformConnectionBrief(connectionId: string): Promise<PlatformConnectionBrief> {
  try {
    const row = await fetchConnectionBriefRow(connectionId);

    if (row) {
      return toPlatformConnectionBrief(row);
    }
  } catch (error) {
    if (!isRecoverableSetupError(error)) {
      throw error;
    }
  }

  return {
    id: `default-${connectionId}`,
    connectionId,
    ...getDefaultPlatformConnectionBriefFields(),
    createdAt: new Date(0).toISOString(),
    updatedAt: new Date(0).toISOString(),
  };
}

export async function getPlatformConnectionCredentials(connectionId: string) {
  const row = await fetchConnectionById(connectionId);

  if (!row) {
    return null;
  }

  return toPlatformConnectionCredentials(row);
}

export async function getActivePlatformConnections(filters?: {
  platform?: PlatformFilter;
  connectionId?: string | null;
}) {
  if (!hasSupabaseConfig()) {
    return [];
  }

  try {
    const connections = await listPlatformConnections({
      platform: filters?.platform ?? "all",
      includeDisconnected: false,
    });

    if (filters?.connectionId) {
      return connections.filter((connection) => connection.id === filters.connectionId);
    }

    return connections;
  } catch (error) {
    if (isRecoverableSetupError(error)) {
      return [];
    }

    throw error;
  }
}

export async function listContentScripts(filters?: {
  status?: ScriptStatus;
  scheduledAfter?: string;
  scheduledBefore?: string;
}): Promise<ContentScript[]> {
  if (!hasSupabaseConfig()) {
    return [];
  }

  try {
    const rows = await fetchContentScriptRows(filters);
    return rows.map(toContentScript);
  } catch (error) {
    if (isRecoverableSetupError(error)) {
      return [];
    }
    throw error;
  }
}

export async function listContentScriptAssociationOptions(contentItemId: string): Promise<ContentScriptAssociationOption[]> {
  if (!hasSupabaseConfig()) {
    return [];
  }

  try {
    const rows = await fetchContentScriptAssociationRows(contentItemId);
    return rows.map((row) => {
      const sourceContentItemIds = normalizeSourceContentItemIds(row.content_item_ids);
      return {
        id: row.id,
        title: row.title,
        format: row.format,
        sourceContentItemId: sourceContentItemIds.length === 1 ? sourceContentItemIds[0] : null,
        sourceContentItemIds,
        linkedToCurrentContentItem: sourceContentItemIds.includes(contentItemId.toLowerCase()),
      };
    });
  } catch (error) {
    if (isRecoverableSetupError(error)) {
      return [];
    }
    throw error;
  }
}

export async function listContentScriptSummaries(filters?: {
  status?: ScriptStatus;
  scheduledAfter?: string;
  scheduledBefore?: string;
}): Promise<ContentScriptSummary[]> {
  if (!hasSupabaseConfig()) {
    return [];
  }

  try {
    const rows = await fetchContentScriptSummaryRows(filters);
    return rows.map(toContentScriptSummary);
  } catch (error) {
    if (isRecoverableSetupError(error)) {
      return [];
    }
    throw error;
  }
}

export async function listScriptWorkflowColumns(options?: { includeArchived?: boolean }) {
  if (!hasSupabaseConfig()) {
    return [];
  }

  try {
    const rows = await fetchScriptWorkflowColumnRows(options);
    return rows.map(toScriptWorkflowColumn);
  } catch (error) {
    if (isRecoverableSetupError(error)) {
      return [];
    }

    throw error;
  }
}

export async function getContentScript(scriptId: string): Promise<ContentScript | null> {
  if (!hasSupabaseConfig()) {
    return null;
  }

  try {
    const row = await fetchContentScriptRow(scriptId);
    return row ? toContentScript(row) : null;
  } catch (error) {
    if (isRecoverableSetupError(error)) {
      return null;
    }
    throw error;
  }
}

export async function getRecentSyncRuns(
  limit = 6,
  filters?: {
    platform?: PlatformFilter;
    connectionId?: string | null;
  },
): Promise<SyncRun[]> {
  if (!hasSupabaseConfig()) {
    return [];
  }

  try {
    const rows = await fetchSyncRunRows(limit, filters);
    return rows.map(toSyncRun);
  } catch (error) {
    if (isRecoverableSetupError(error)) {
      return [];
    }

    throw error;
  }
}

type ContentCatalogFilters = {
  platform?: PlatformFilter;
  query?: string;
  connectionId?: string | null;
  limit?: number;
  offset?: number;
  publishedAfter?: string;
};

type ContentLibraryPageFilters = Omit<ContentCatalogFilters, "limit"> & {
  section: ContentLibrarySection;
  cursor: ContentLibraryCursor | null;
  cursorFingerprint: string;
};

type ContentLibraryPage = {
  items: ContentLibraryItem[];
  nextCursor: string | null;
  nextOffset?: number;
};

type ContentLibraryCandidate = ContentLibraryCursorCandidate & {
  row: ContentLibraryRow;
};

async function listContentCatalogUncached(filters?: ContentCatalogFilters) {
  if (!hasSupabaseConfig()) {
    return [];
  }

  try {
    const buildRows = async (itemRows: Awaited<ReturnType<typeof fetchContentRows>>) => {
      if (itemRows.length === 0) {
        return [];
      }
      const contentItemIds = itemRows.map((row) => row.id);
      const [latestSnapshotRows, insightRows] = await Promise.all([
        fetchLatestSnapshotRows(contentItemIds),
        fetchInsightRowsOrEmpty(contentItemIds),
      ]);
      return buildCatalog(itemRows, latestSnapshotRows, insightRows);
    };

    const requestedLimit =
      typeof filters?.limit === "number" && Number.isFinite(filters.limit) && filters.limit > 0
        ? Math.trunc(filters.limit)
        : null;
    const requestedOffset =
      typeof filters?.offset === "number" && Number.isFinite(filters.offset)
        ? Math.max(0, Math.trunc(filters.offset))
        : 0;

    if (requestedLimit === null) {
      const itemRows = await fetchContentRows({
        platform: filters?.platform,
        query: filters?.query,
        connectionId: filters?.connectionId,
        offset: requestedOffset,
        publishedAfter: filters?.publishedAfter,
      });
      return buildRows(itemRows);
    }

    // Visibility filtering happens after fetch (hidden YouTube rows), so scan
    // until enough visible rows are collected before applying offset/limit.
    const target = requestedOffset + requestedLimit;
    const visibleItems: ContentListItem[] = [];
    let fetchOffset = 0;
    let chunkSize = Math.max(target, 30);

    while (visibleItems.length < target) {
      const rows = await fetchContentRows({
        platform: filters?.platform,
        query: filters?.query,
        connectionId: filters?.connectionId,
        limit: chunkSize,
        offset: fetchOffset,
        publishedAfter: filters?.publishedAfter,
      });
      if (rows.length === 0) {
        break;
      }
      visibleItems.push(...(await buildRows(rows)));
      fetchOffset += rows.length;
      if (rows.length < chunkSize) {
        break;
      }
      chunkSize = Math.min(chunkSize * 2, 200);
    }

    return visibleItems.slice(requestedOffset, requestedOffset + requestedLimit);
  } catch (error) {
    if (isRecoverableSetupError(error)) {
      return [];
    }

    throw error;
  }
}

export async function getContentTextAssets(contentItemId: string) {
  if (!hasSupabaseConfig()) {
    return [];
  }

  try {
    const rows = await fetchTextAssetRowsByContentItem(contentItemId);
    return rows.map(toTextAsset);
  } catch (error) {
    if (isRecoverableSetupError(error)) {
      return [];
    }

    throw error;
  }
}

/** Batch load text assets for multiple content items (avoids N+1 in agent context). */
export async function getContentTextAssetsByItemIds(
  contentItemIds: string[],
): Promise<Map<string, TextAsset[]>> {
  const byItemId = new Map<string, TextAsset[]>();

  if (contentItemIds.length === 0 || !hasSupabaseConfig()) {
    return byItemId;
  }

  try {
    const rows = await fetchTextAssetRowsByContentItems(contentItemIds);

    for (const row of rows) {
      const asset = toTextAsset(row);
      const existing = byItemId.get(asset.contentItemId);
      if (existing) {
        existing.push(asset);
      } else {
        byItemId.set(asset.contentItemId, [asset]);
      }
    }

    return byItemId;
  } catch (error) {
    if (isRecoverableSetupError(error)) {
      return byItemId;
    }

    throw error;
  }
}

export async function getContentDetail(contentItemId: string): Promise<ContentDetail | null> {
  if (!hasSupabaseConfig()) {
    return null;
  }

  try {
    const [itemRow, snapshotRows, textRows, insightRow] = await Promise.all([
      fetchContentRowById(contentItemId),
      fetchSnapshotRowsByContentItem(contentItemId),
      fetchTextAssetRowsByContentItem(contentItemId),
      fetchInsightRowOrNull(contentItemId),
    ]);

    if (!itemRow) {
      return null;
    }

    return {
      item: { ...toContentItem(itemRow), ...(textRows.some(row => row.source_type === "transcript" && row.content.trim()) ? { transcriptionStatus: "ready" as const } : {}) },
      snapshots: snapshotRows.map(toMetricSnapshot),
      textAssets: textRows.map(toTextAsset),
      insight: insightRow ? toAIInsight(insightRow) : null,
    };
  } catch (error) {
    if (isRecoverableSetupError(error)) {
      return null;
    }

    throw error;
  }
}

export async function getContentPageDetail(contentItemId: string): Promise<ContentDetail | null> {
  if (!hasSupabaseConfig()) {
    return null;
  }

  try {
    const [itemRow, latestSnapshotRow, transcriptRow, insightRow] = await Promise.all([
      fetchContentRowById(contentItemId),
      fetchLatestSnapshotRowByContentItem(contentItemId),
      fetchTranscriptTextAssetRowByContentItem(contentItemId),
      fetchInsightRowOrNull(contentItemId),
    ]);

    if (!itemRow) {
      return null;
    }

    return {
      item: { ...toContentItem(itemRow), ...(transcriptRow?.content.trim() ? { transcriptionStatus: "ready" as const } : {}) },
      snapshots: latestSnapshotRow ? [toMetricSnapshot(latestSnapshotRow)] : [],
      textAssets: transcriptRow ? [toTextAsset(transcriptRow)] : [],
      insight: insightRow ? toAIInsight(insightRow) : null,
    };
  } catch (error) {
    if (isRecoverableSetupError(error)) {
      return null;
    }

    throw error;
  }
}

async function getDashboardOverviewUncached(
  range: DashboardRange = "all",
  platform: PlatformFilter = "all",
  connectionId?: string | null,
  anchor?: string | null,
): Promise<DashboardOverview> {
  const timer = createServerTimer("dashboard-overview");
  const missingEnv = getMissingEnvKeys();

  if (!hasSupabaseConfig()) {
    timer.finish({ skipped: true, reason: "no-supabase" });
    return emptyOverview(missingEnv, range, platform);
  }

  const setupIssues: string[] = [];
  let activeConnections: PlatformConnection[] = [];
  let availableConnections: PlatformConnection[] = [];
  let selectedConnectionId: string | null = null;

  try {
    timer.start("connections");
    const connectionRows = await fetchConnectionRows({
      includeDisconnected: false,
    });

    activeConnections = connectionRows.map(toPlatformConnection);
    availableConnections =
      platform !== "all"
        ? activeConnections.filter((entry) => entry.platform === platform)
        : [];
    selectedConnectionId = normalizeConnectionSelection(availableConnections, connectionId);
    timer.end("connections", { count: activeConnections.length });
  } catch (error) {
    timer.end("connections", { error: true });
    if (isRecoverableSetupError(error)) {
      appendSetupIssue(setupIssues, DATABASE_SETUP_ISSUE);
    } else {
      timer.finish({ error: true });
      throw error;
    }
  }

  if (
    activeConnections.length === 0 &&
    !hasInstagramLegacyConfig() &&
    setupIssues.length === 0
  ) {
    setupIssues.push("Conecta al menos una cuenta desde Account para habilitar la sincronizacion.");
  }

  let catalog: ContentListItem[] = [];
  let tiktokSnapshotRows: SnapshotRow[] = [];
  let fetchedCatalogRows = 0;
  let allTimePublishedItems = 0;
  let latestDataAnchor: string | null = null;
  const isRollingRange = range === "last30" || range === "last60" || range === "last90";
  // For rolling ranges without an explicit URL anchor, always use today-2 as the end date.
  // Using latestDataAnchor would shift the period backwards when a newly-added account
  // has older data (e.g. a second account with posts from April would move 30-day window to March-April).
  let selectedAnchor: string | null = null;
  let queryEnvelope = buildDashboardQueryEnvelope("all", null);

  if (range !== "all") {
    try {
      timer.start("anchors");
      const [latestContentAnchor, latestInsightAnchor, publishedCount] = await Promise.all([
        fetchLatestContentPublishedAt({ platform, connectionId: selectedConnectionId }),
        fetchLatestDailyInsightDate({ platform, connectionId: selectedConnectionId }),
        fetchContentItemCount({ platform, connectionId: selectedConnectionId }),
      ]);
      latestDataAnchor = [latestContentAnchor, latestInsightAnchor]
        .map((value) => toAnchorDate(value))
        .reduce<string | null>((latest, current) => {
          if (!current) {
            return latest;
          }
          return !latest || current > latest ? current : latest;
        }, null);
      allTimePublishedItems = publishedCount;
      selectedAnchor =
        isRollingRange && !anchor ? null : resolveSelectedDashboardAnchor(anchor, latestDataAnchor);
      queryEnvelope = buildDashboardQueryEnvelope(range, selectedAnchor);
      timer.end("anchors", {
        latestDataAnchor,
        envelopeStart: queryEnvelope.start,
        envelopeEnd: queryEnvelope.end,
        allTimePublishedItems,
      });
    } catch (error) {
      timer.end("anchors", { error: true });
      if (isRecoverableSetupError(error)) {
        appendSetupIssue(setupIssues, DATABASE_SETUP_ISSUE);
      } else {
        timer.finish({ error: true });
        throw error;
      }
    }
  }

  try {
    timer.start("catalog");
    const itemRows = await fetchContentRows({
      platform,
      connectionId: selectedConnectionId,
      publishedAfter: queryEnvelope.start ? toTimestampQueryStart(queryEnvelope.start) : undefined,
      publishedBefore: queryEnvelope.end ? toTimestampQueryEnd(queryEnvelope.end) : undefined,
    });
    fetchedCatalogRows = itemRows.length;

    if (itemRows.length > 0) {
      const contentItemIds = itemRows.map((row) => row.id);
      const [latestSnapshotRows, insightRows, snapshots] = await Promise.all([
        fetchLatestSnapshotRows(contentItemIds),
        fetchInsightRowsOrEmpty(contentItemIds),
        platform === "tiktok" || platform === "all"
          ? fetchSnapshotRows({
              contentItemIds,
              capturedBefore: queryEnvelope.end ? toTimestampQueryEnd(queryEnvelope.end) : undefined,
            })
          : Promise.resolve([] as SnapshotRow[]),
      ]);

      catalog = buildCatalog(itemRows, latestSnapshotRows, insightRows);
      tiktokSnapshotRows = snapshots;
    }
    timer.end("catalog", {
      fetchedRows: fetchedCatalogRows,
      catalogRows: catalog.length,
    });
  } catch (error) {
    timer.end("catalog", { error: true });
    if (isRecoverableSetupError(error)) {
      appendSetupIssue(setupIssues, DATABASE_SETUP_ISSUE);
    } else {
      timer.finish({ error: true });
      throw error;
    }
  }

  const allCatalog = filterCatalogByPlatformAndConnection(
    catalog,
    platform,
    selectedConnectionId,
  );
  let allDailyInsightRows = [] as Awaited<ReturnType<typeof fetchPlatformDailyInsightRows>>;
  // Separate fetch without connection filter — always covers all accounts, used for per-account breakdowns.
  let allConnectionsDailyRows = [] as Awaited<ReturnType<typeof fetchPlatformDailyInsightRows>>;

  if (range !== "all") {
    try {
      timer.start("daily");
      const [filtered, allConns] = await Promise.all([
        fetchPlatformDailyInsightRows({
          platform,
          connectionId: selectedConnectionId,
          since: queryEnvelope.start,
          until: queryEnvelope.end,
        }),
        selectedConnectionId !== null && selectedConnectionId !== "all"
          ? fetchPlatformDailyInsightRows({
              platform,
              connectionId: null,
              since: queryEnvelope.start,
              until: queryEnvelope.end,
            })
          : Promise.resolve([] as Awaited<ReturnType<typeof fetchPlatformDailyInsightRows>>),
      ]);
      allDailyInsightRows = filtered;
      allConnectionsDailyRows =
        selectedConnectionId !== null && selectedConnectionId !== "all" ? allConns : filtered;
      timer.end("daily", {
        fetchedRows: allDailyInsightRows.length,
        displayedRows: allDailyInsightRows.length,
        allConnectionsRows: allConnectionsDailyRows.length,
      });
    } catch (error) {
      timer.end("daily", { error: true });
      if (isRecoverableSetupError(error)) {
        appendSetupIssue(setupIssues, DATABASE_SETUP_ISSUE);
      } else {
        timer.finish({ error: true });
        throw error;
      }
    }
  } else {
    // No bulk daily fetch for range=all; comments phase may load a windowed set.
    allTimePublishedItems = allCatalog.length;
    latestDataAnchor = getLatestDashboardAnchor(allCatalog, allDailyInsightRows);
    selectedAnchor = resolveSelectedDashboardAnchor(anchor, latestDataAnchor);
    timer.start("daily");
    timer.end("daily", { skipped: true, reason: "range-all" });
  }

  const filteredCatalog = filterCatalogByRange(allCatalog, range, selectedAnchor);
  let scriptFormatRows = [] as Awaited<ReturnType<typeof fetchContentScriptFormatRows>>;

  try {
    timer.start("script-formats");
    scriptFormatRows = await fetchContentScriptFormatRows();
    timer.end("script-formats", { rows: scriptFormatRows.length });
  } catch (error) {
    timer.end("script-formats", { error: true });
    if (!isRecoverableSetupError(error) && !isTransientSupabaseError(error)) {
      throw error;
    }
  }

  const totalViews = filteredCatalog.reduce((sum, item) => {
    return sum + (metricValue(item.latestMetrics, "views", "viewCount", "reach") ?? 0);
  }, 0);
  const totalComments = filteredCatalog.reduce((sum, item) => {
    return sum + (metricValue(item.latestMetrics, "comments") ?? 0);
  }, 0);

  const engagementRates = filteredCatalog
    // TikTok item counters are cumulative: no period engagement can come from them.
    .filter((item) => item.platform !== "tiktok")
    .map((item) => {
      const views = metricValue(item.latestMetrics, "views", "viewCount", "reach") ?? null;
      const interactions =
        metricValue(item.latestMetrics, "total_interactions") ??
        [
          metricValue(item.latestMetrics, "likes") ?? 0,
          metricValue(item.latestMetrics, "comments") ?? 0,
          metricValue(item.latestMetrics, "shares") ?? 0,
          metricValue(item.latestMetrics, "saves") ?? 0,
        ].reduce((sum, value) => sum + value, 0);

      if (!views || views <= 0) {
        return null;
      }

      return (interactions / views) * 100;
    })
    .filter((value): value is number => value !== null);

  const avgEngagementRate =
    engagementRates.length > 0
      ? engagementRates.reduce((sum, value) => sum + value, 0) / engagementRates.length
      : null;
  const watchTimes = filteredCatalog
    .map((item) => metricValue(item.latestMetrics, "ig_reels_avg_watch_time"))
    .filter((value): value is number => typeof value === "number" && value > 0);
  const avgWatchTimeMs =
    watchTimes.length > 0
      ? watchTimes.reduce((sum, value) => sum + value, 0) / watchTimes.length
      : null;

  // Calcular el rango de fechas del periodo seleccionado
  const rangeBounds = getDashboardRangeBounds(range, selectedAnchor);
  const effectiveAnchor = rangeBounds.anchor;
  const rangeStartIso = rangeBounds.start ? rangeBounds.start.toISOString().slice(0, 10) : null;
  const rangeEndIso = rangeBounds.end ? rangeBounds.end.toISOString().slice(0, 10) : null;

  let dailyInsightRows = [] as Awaited<ReturnType<typeof fetchPlatformDailyInsightRows>>;
  let commentRows = [] as Awaited<ReturnType<typeof fetchPlatformCommentRows>>;

  try {
    timer.start("comments");
    if (range !== "all") {
      dailyInsightRows = filterDailyInsightRowsByRange(
        allDailyInsightRows,
        rangeStartIso,
        rangeEndIso,
      );
      commentRows = await fetchPlatformCommentRows({
        platform,
        connectionId: selectedConnectionId,
        // Fetch the whole comparison envelope so current/previous/month windows
        // use the same comment source; per-window filters decide inclusion.
        since: queryEnvelope.start,
        until: queryEnvelope.end ? addIsoUtcDays(queryEnvelope.end, 1) : queryEnvelope.end,
      });
    } else {
      [dailyInsightRows, commentRows] = await Promise.all([
        fetchPlatformDailyInsightRows({
          platform,
          connectionId: selectedConnectionId,
          since: rangeStartIso,
          until: rangeEndIso,
        }),
        fetchPlatformCommentRows({
          platform,
          connectionId: selectedConnectionId,
        }),
      ]);
    }
    timer.end("comments", {
      commentRows: commentRows.length,
      dailyInsightRows: dailyInsightRows.length,
    });
  } catch (error) {
    timer.end("comments", { error: true });
    if (isRecoverableSetupError(error)) {
      appendSetupIssue(setupIssues, DATABASE_SETUP_ISSUE);
    } else {
      timer.finish({ error: true });
      throw error;
    }
  }

  // Ranged dashboards load full daily history above. For range=all, the comments
  // phase loads it. Reuse those rows for every comparison below.
  const comparableDailyInsightRows =
    allDailyInsightRows.length > 0 ? allDailyInsightRows : dailyInsightRows;

  timer.start("series");
  // YouTube daily rows already cover public videos only (see youtube-daily.ts);
  // only subscriber changes are channel-level.
  const dailyPerformanceInputs = toDailyPerformanceInput(dailyInsightRows);
  const tiktokSnapshotInputs = buildTikTokSnapshotPerformanceInputs(
    tiktokSnapshotRows,
    allCatalog,
    { windowStart: rangeStartIso, windowEnd: rangeEndIso },
  );
  const basePerformanceInputs: DailyPerformanceInput[] =
    platform === "tiktok"
      ? [...dailyPerformanceInputs, ...tiktokSnapshotInputs]
      : platform === "all"
        ? [...dailyPerformanceInputs, ...tiktokSnapshotInputs]
        : dailyPerformanceInputs;
  const suspiciousFollowerCountKeys = buildSuspiciousFollowerCountKeySet(dailyInsightRows);
  basePerformanceInputs.sort((left, right) => left.insightDate.localeCompare(right.insightDate));
  const performanceInputs = applyObservedCommentsToInputs(
    basePerformanceInputs,
    commentRows,
    range,
    effectiveAnchor,
  );
  const rangedCommentRows = filterCommentRowsByRange(commentRows, range, effectiveAnchor);

  const rawPerformance = buildDashboardPerformanceFromDailyInsights(
    performanceInputs,
    range,
    selectedAnchor,
  );
  const recentComments = rangedCommentRows.slice(0, 8).map(toPlatformComment);

  const catalogTotals = getCatalogMetricTotals(filteredCatalog);
  const hasObservedPerformance = rawPerformance.series.some((point) => point.hasObservedData);
  const displayTotalViews = totalViews > 0 ? totalViews : catalogTotals.views;
  const displayTotalComments = totalComments > 0 ? totalComments : catalogTotals.comments;

  const breakdownCatalog = filteredCatalog;
  const topContentCatalog = filteredCatalog;

  const platformBreakdown =
    platform === "all"
      ? (["instagram", "tiktok", "youtube"] as Platform[]).map((currentPlatform) => ({
          platform: currentPlatform,
          count: breakdownCatalog.filter((item) => item.platform === currentPlatform).length,
        }))
      : [
          {
            platform,
            count: breakdownCatalog.length,
          },
        ];

  let followersLostCount: number | null = null;
  const performanceTotals = (() => {
    const next = createNullableDashboardMetricRecord(null);

    for (const [metricKey, value] of Object.entries(rawPerformance.totals)) {
      next[metricKey as keyof typeof next] = typeof value === "number" ? value : null;
    }

    const fallbackTotals = {
      views: displayTotalViews,
      reach: catalogTotals.reach,
      likes: catalogTotals.likes,
      comments: displayTotalComments,
      shares: catalogTotals.shares,
      saves: catalogTotals.saves,
      profileVisits: catalogTotals.profileVisits,
      linkClicks: catalogTotals.linkClicks,
      follows: catalogTotals.follows,
      contentInteractions: catalogTotals.contentInteractions,
    };

    for (const [metricKey, value] of Object.entries(fallbackTotals)) {
      if (typeof value !== "number" || Number.isNaN(value)) {
        continue;
      }
      if (metricKey === "follows" && value <= 0) {
        continue;
      }
      const key = metricKey as keyof typeof next;
      if (next[key] === null) {
        next[key] = value;
      }
    }

    // rawPerformance.totals ya suma las fuentes del periodo (daily insights,
    // deltas de snapshots TikTok y comentarios observados). No se sobrescribe
    // con subconjuntos de filas para no mezclar fuentes entre metricas.

    // Seguidores perdidos: suma de deltas negativos de follower_count (para la card roja)
    let seriesLost = 0;
    for (const point of rawPerformance.series) {
      if (!point.observedMetrics.includes("follows")) continue;
      const val = point.metrics.follows ?? 0;
      if (val < 0) seriesLost += Math.abs(val);
    }
    followersLostCount = seriesLost > 0 ? seriesLost : null;

    // Seguidores ganados: rawPerformance.totals.follows ya tiene la suma de follower_count diario
    // (nuevos seguidores por día). follows_and_unfollows da cambio NETO (ganados - perdidos)
    // que es menor y no es lo que queremos mostrar. Solo aplicar guard contra negativos.
    if (typeof next.follows === "number" && next.follows < 0) {
      next.follows = null;
    }

    const derived = computeDerivedMetrics(next, { publishedItems: breakdownCatalog.length });
    for (const [metricKey, value] of Object.entries(derived)) {
      next[metricKey as keyof typeof next] = typeof value === "number" ? value : null;
    }

    // Guardia final: follows nunca puede ser negativo (es "seguidores ganados", no neto)
    if (typeof next.follows === "number" && next.follows < 0) {
      next.follows = null;
    }

    applyObservedTikTokEngagement(next, rawPerformance.totals, platform, performanceInputs);

    return next;
  })();
  const catalogPerformanceSeries = buildCatalogPerformanceSeries(topContentCatalog);
  const sourcePerformanceSeries =
    hasObservedPerformance || catalogPerformanceSeries.length === 0
      ? rawPerformance.series
      : catalogPerformanceSeries;
  const latestFollowerCountByConnection = new Map<
    string,
    { insightDate: string; value: number }
  >();
  const performanceSeries = sourcePerformanceSeries.map((point) => {
    const bucketStartMs = new Date(point.bucketStart).getTime();
    const bucketEndMs = new Date(point.bucketEnd).getTime();

    const bucketInputs = performanceInputs.filter((input) => {
      const insightTime = new Date(`${input.insightDate}T00:00:00.000Z`).getTime();
      return insightTime >= bucketStartMs && insightTime <= bucketEndMs;
    });
    const bucketCatalogItems = topContentCatalog.filter((item) => {
      const publishedAtMs = toDashboardDateOnly(item.publishedAt).getTime();
      return publishedAtMs >= bucketStartMs && publishedAtMs <= bucketEndMs;
    });
    const publishedItems = bucketCatalogItems.length;

    // Series points keep only observed daily/snapshot values for their bucket.
    // Catalog latest-metrics are lifetime values and must never overwrite a
    // day's observed values (or fill missing days) inside an observed series.
    const metrics = { ...point.metrics };
    const observedMetrics = new Set(point.observedMetrics);

    for (const input of bucketInputs) {
      if (input.platform === "instagram") {
        continue;
      }
      const followerCount = input.metrics.followerCount;
      if (typeof followerCount !== "number" || !Number.isFinite(followerCount)) {
        continue;
      }

      const rowKey = `${input.platform}:${input.connectionId}:${input.insightDate}`;
      if (suspiciousFollowerCountKeys.has(rowKey)) {
        continue;
      }

      const connectionKey = `${input.platform}:${input.connectionId}`;
      const previous = latestFollowerCountByConnection.get(connectionKey);
      if (!previous || input.insightDate > previous.insightDate) {
        latestFollowerCountByConnection.set(connectionKey, {
          insightDate: input.insightDate,
          value: followerCount,
        });
      }
    }
    // Carry the last gauge per asynchronous account forward across days so
    // the latest point sums every account's last known stock (never drops an
    // account that did not sync on the latest day).
    if (latestFollowerCountByConnection.size > 0) {
      metrics.followerCount = [...latestFollowerCountByConnection.values()].reduce(
        (sum, value) => sum + value.value,
        0,
      );
      observedMetrics.add("followerCount");
    } else {
      metrics.followerCount = 0;
      observedMetrics.delete("followerCount");
    }

    const derived = computeDerivedMetrics(metrics, { publishedItems });
    for (const [metricKey, value] of Object.entries(derived)) {
      if (typeof value !== "number" || Number.isNaN(value)) {
        continue;
      }
      metrics[metricKey as keyof typeof metrics] = value as never;
      observedMetrics.add(metricKey as keyof typeof metrics);
    }

    const fromCatalog = sourcePerformanceSeries === catalogPerformanceSeries;
    if (
      platform === "tiktok" ||
      bucketInputs.some((input) => input.platform === "tiktok") ||
      (fromCatalog && bucketCatalogItems.some((item) => item.platform === "tiktok"))
    ) {
      // Unobserved series values are 0 placeholders: keep only observed ones.
      const observed = Object.fromEntries(
        (fromCatalog ? [] : point.observedMetrics).map((key) => [key, point.metrics[key]]),
      );
      const tiktokValues = {
        engagementRate: computeDerivedMetrics(observed).engagementRate,
        ...(platform === "tiktok" ? { contentInteractions: sumObservedInteractions(observed) } : {}),
      };
      for (const [metricKey, value] of Object.entries(tiktokValues)) {
        const key = metricKey as keyof typeof metrics;
        metrics[key] = value ?? 0;
        if (value === null) observedMetrics.delete(key);
        else observedMetrics.add(key);
      }
    }

    return {
      ...point,
      hasObservedData: observedMetrics.size > 0,
      observedMetrics: [...observedMetrics],
      metrics,
    };
  });
  const lastStableFollowerPoint =
    [...performanceSeries]
      .reverse()
      .find(
        (point) => point.observedMetrics.includes("followerCount") && !point.isPending,
      ) ??
    [...performanceSeries]
      .reverse()
      .find((point) => point.observedMetrics.includes("followerCount")) ??
    null;
  performanceTotals.followerCount = lastStableFollowerPoint
    ? lastStableFollowerPoint.metrics.followerCount
    : null;
  // Totals come from rawPerformance.totals (same window/source as series);
  // do not recompute comments/follows by summing series points on top of them.
  const performanceAvailability =
    !hasObservedPerformance && catalogPerformanceSeries.length > 0
      ? {
          status: "partial" as const,
          message: "Mostrando metricas disponibles del contenido sincronizado.",
        }
      : rawPerformance.availability;

  let monthPerformanceTotals = performanceTotals;
  if (range !== "month") {
    const monthBounds = getDashboardRangeBounds("month", effectiveAnchor);
    const monthStartIso = monthBounds.start ? monthBounds.start.toISOString().slice(0, 10) : null;
    const monthEndIso = monthBounds.end ? monthBounds.end.toISOString().slice(0, 10) : null;
    const monthAnchor = monthBounds.anchor;
    const monthCatalog = filterCatalogByRange(allCatalog, "month", monthAnchor);

    const monthDailyInsightRows = filterDailyInsightRowsByRange(
      comparableDailyInsightRows,
      monthStartIso,
      monthEndIso,
    );
    monthPerformanceTotals = buildWindowPerformanceTotals({
      dailyInsightRows: monthDailyInsightRows,
      snapshotRows: tiktokSnapshotRows,
      snapshotCatalog: allCatalog,
      commentRows,
      catalog: monthCatalog,
      range: "month",
      anchor: monthAnchor,
      windowStart: monthStartIso,
      windowEnd: monthEndIso,
      platform,
      allowCatalogFallback: true,
    });
  }

  // Previous month totals for MoM comparison (same window/source rules as current period)
  let previousMonthTotals: DashboardOverview["previousMonthTotals"] = createNullableDashboardMetricRecord(null);
  const prevMonthAnchor = getDashboardPreviousAnchor("month", effectiveAnchor);
  const prevMonthBounds = getDashboardRangeBounds("month", prevMonthAnchor);
  const prevMonthStartIso = prevMonthBounds.start ? prevMonthBounds.start.toISOString().slice(0, 10) : null;
  const prevMonthEndIso = prevMonthBounds.end ? prevMonthBounds.end.toISOString().slice(0, 10) : null;
  const prevMonthCatalog = filterCatalogByRange(allCatalog, "month", prevMonthAnchor);

  try {
    const prevMonthDailyInsightRows = filterDailyInsightRowsByRange(
      comparableDailyInsightRows,
      prevMonthStartIso,
      prevMonthEndIso,
    );

    previousMonthTotals = buildWindowPerformanceTotals({
      dailyInsightRows: prevMonthDailyInsightRows,
      snapshotRows: tiktokSnapshotRows,
      snapshotCatalog: allCatalog,
      commentRows,
      catalog: prevMonthCatalog,
      range: "month",
      anchor: prevMonthAnchor,
      windowStart: prevMonthStartIso,
      windowEnd: prevMonthEndIso,
      platform,
      allowCatalogFallback: false,
    });
  } catch (error) {
    if (isRecoverableSetupError(error)) {
      appendSetupIssue(setupIssues, DATABASE_SETUP_ISSUE);
    }
    // Silently fail — MoM comparison won't show
  }

  // Previous period totals for comparison (effective anchor => non-overlapping, same-source window)
  let previousPeriodTotals: DashboardOverview["previousPeriodTotals"] = createNullableDashboardMetricRecord(null);
  if (range !== "all") {
    const previousAnchor = getDashboardPreviousAnchor(range, effectiveAnchor);
    const prevBounds = getDashboardRangeBounds(range, previousAnchor);
    const prevStartIso = prevBounds.start ? prevBounds.start.toISOString().slice(0, 10) : null;
    const prevEndIso = prevBounds.end ? prevBounds.end.toISOString().slice(0, 10) : null;
    const prevCatalog = filterCatalogByRange(allCatalog, range, previousAnchor);

    try {
      const prevDailyInsightRows = filterDailyInsightRowsByRange(
        comparableDailyInsightRows,
        prevStartIso,
        prevEndIso,
      );

      previousPeriodTotals = buildWindowPerformanceTotals({
        dailyInsightRows: prevDailyInsightRows,
        snapshotRows: tiktokSnapshotRows,
        snapshotCatalog: allCatalog,
        commentRows,
        catalog: prevCatalog,
        range,
        anchor: previousAnchor,
        windowStart: prevStartIso,
        windowEnd: prevEndIso,
        platform,
        allowCatalogFallback: false,
      });
    } catch (error) {
      if (isRecoverableSetupError(error)) {
        appendSetupIssue(setupIssues, DATABASE_SETUP_ISSUE);
      }
      // Silently fail — comparison arrows won't show
    }
  }

  timer.end("series", {
    seriesPoints: performanceSeries.length,
    filteredCatalogRows: filteredCatalog.length,
  });

  timer.finish({
    range,
    platform,
    connections: activeConnections.length,
    fetchedCatalogRows,
    displayedCatalogRows: filteredCatalog.length,
    fetchedDailyRows: allDailyInsightRows.length,
    displayedDailyRows: dailyInsightRows.length,
    commentRows: commentRows.length,
    seriesPoints: performanceSeries.length,
  });

  return {
    configured:
      missingEnv.length === 0 &&
      setupIssues.length === 0 &&
      (activeConnections.length > 0 || hasInstagramLegacyConfig()),
    missingEnv,
    setupIssues,
    generatedAt: new Date().toISOString(),
    selectedRange: range,
    selectedPlatform: platform,
    selectedConnectionId,
    selectedAnchor,
    latestDataAnchor,
    availableConnections,
    allTimePublishedItems,
    totals: {
      publishedItems: breakdownCatalog.length,
      analyzedItems: breakdownCatalog.filter(
        (item) => item.latestInsight || item.analysisStatus === "ready" || item.analysisStatus === "fallback",
      ).length,
      totalViews: displayTotalViews,
      totalComments: displayTotalComments,
      avgEngagementRate,
      avgWatchTimeMs,
    },
    performanceTotals,
    monthPerformanceTotals,
    previousPeriodTotals,
    previousMonthTotals,
    performanceAvailability,
    platformBreakdown,
    performanceSeries,
    contentFormatPerformance: buildContentFormatPerformance(
      filteredCatalog,
      scriptFormatRows.flatMap((row) => row.content_item_id
        ? [{ contentItemId: row.content_item_id, format: row.format }]
        : []),
      [...new Set([
        ...SCRIPT_FORMATS,
        ...scriptFormatRows.flatMap((row) => {
          const format = row.format?.trim();
          return format ? [format] : [];
        }),
      ])],
    ),
    topContent: topContentCatalog,
    recentComments,
    lastSyncRuns: [],
    followersLost: followersLostCount,
    connectionViewTotals: filterDailyInsightRowsByRange(allConnectionsDailyRows, rangeStartIso, rangeEndIso)
      .reduce<Array<{ connectionId: string; views: number }>>(
        (acc, row) => {
          const views = row.views ?? row.impressions ?? 0;
          if (!views) return acc;
          const entry = acc.find((e) => e.connectionId === row.connection_id);
          if (entry) { entry.views += views; } else { acc.push({ connectionId: row.connection_id, views }); }
          return acc;
        },
        [],
      ),
  };
}

/**
 * Redis short-TTL cache (fail-open) around the expensive overview load.
 * Key embeds `dashboard:gen` so a successful sync invalidates without SCAN/DEL.
 * React `cache()` still dedupes identical loads within a single RSC/request tree.
 */
async function getDashboardOverviewCached(
  range: DashboardRange = "all",
  platform: PlatformFilter = "all",
  connectionId?: string | null,
  anchor?: string | null,
  bypassCache = false,
): Promise<DashboardOverview> {
  const gen = await getDashboardCacheGeneration();
  const cacheKey = buildDashboardOverviewCacheKey({
    gen,
    range,
    platform,
    connectionId,
    anchor,
  });

  if (!bypassCache) {
    const hit = await getCachedJson<DashboardOverview>(cacheKey);
    if (hit) {
      return hit;
    }
  }

  const overview = await getDashboardOverviewUncached(
    range,
    platform,
    connectionId,
    anchor,
  );

  after(() => setCachedJson(cacheKey, overview, DASHBOARD_OVERVIEW_TTL_SECONDS));
  return overview;
}

export const getDashboardOverview = cache(getDashboardOverviewCached);

/**
 * Post-sync read: skips the Redis snapshot but still refreshes it. This keeps
 * the dashboard correct even when the generation bump could not reach Redis.
 */
export const getDashboardOverviewFresh = cache(
  (
    range: DashboardRange = "all",
    platform: PlatformFilter = "all",
    connectionId?: string | null,
    anchor?: string | null,
  ) => getDashboardOverviewCached(range, platform, connectionId, anchor, true),
);

function buildCompetitionAnalysisDetail(
  runId: string,
  runRows: Awaited<ReturnType<typeof fetchCompetitorAnalysisRunRows>>,
  profileRows: Awaited<ReturnType<typeof fetchCompetitorProfileRows>>,
  snapshotRows: Awaited<ReturnType<typeof fetchCompetitorContentSnapshotRows>>,
): CompetitionAnalysisDetail | null {
  const runRow = runRows.find((entry) => entry.id === runId);

  if (!runRow) {
    return null;
  }

  const profileRow = profileRows.find((entry) => entry.id === runRow.profile_id);

  if (!profileRow) {
    return null;
  }

  const profile = toCompetitorProfile(profileRow);
  const run = toCompetitorAnalysisRun(runRow);
  const posts = snapshotRows.map(toCompetitorContentSnapshot);

  return {
    run,
    profile,
    posts,
    aggregates30d: buildCompetitionWindowAggregate(posts),
    topByViews: getTopCompetitorPostsByViews(posts),
    topByComments: getTopCompetitorPostsByComments(posts),
    report: toCompetitorAnalysisReport(run.reportPayload),
  };
}

export async function getCompetitionSetupIssues() {
  if (!hasSupabaseConfig()) {
    return [];
  }

  try {
    await fetchCompetitorAnalysisRunRows(1);
    return [];
  } catch (error) {
    if (isRecoverableSetupError(error)) {
      return [DATABASE_SETUP_ISSUE];
    }

    if (isTransientSupabaseError(error)) {
      return [SUPABASE_UNAVAILABLE_ISSUE];
    }

    throw error;
  }
}

export async function getAutomationSetupIssues() {
  if (!hasSupabaseConfig()) {
    return [];
  }

  try {
    await fetchAutomationRunRows(1);
    await fetchAutomationRunItemRows("00000000-0000-0000-0000-000000000000");
    return [];
  } catch (error) {
    if (isRecoverableSetupError(error)) {
      return [DATABASE_SETUP_ISSUE];
    }

    if (isTransientSupabaseError(error)) {
      return [SUPABASE_UNAVAILABLE_ISSUE];
    }

    throw error;
  }
}

export async function listAutomationRuns(limit = 20, type?: AutomationType) {
  if (!hasSupabaseConfig()) {
    return [];
  }

  try {
    return (await fetchAutomationRunRows(limit, type ? { type } : undefined)).map(toAutomationRun);
  } catch (error) {
    if (isRecoverableSetupError(error) || isTransientSupabaseError(error)) {
      return [];
    }

    throw error;
  }
}

export async function getAutomationRunDetail(runId: string): Promise<AutomationRunDetail | null> {
  if (!hasSupabaseConfig()) {
    return null;
  }

  try {
    const runRow = await fetchAutomationRunRow(runId);

    if (!runRow) {
      return null;
    }

    const outputRows = await fetchAutomationOutputRows(runId);
    let itemRows: Awaited<ReturnType<typeof fetchAutomationRunItemRows>> = [];

    try {
      itemRows = await fetchAutomationRunItemRows(runId);
    } catch (error) {
      if (!isRecoverableSetupError(error) && !isTransientSupabaseError(error)) {
        throw error;
      }
    }

    return {
      run: toAutomationRun(runRow),
      outputs: outputRows.map(toAutomationOutput),
      items: itemRows.map(toAutomationRunItem),
    };
  } catch (error) {
    if (isRecoverableSetupError(error) || isTransientSupabaseError(error)) {
      return null;
    }

    throw error;
  }
}

export async function listCompetitorAnalysisRuns(limit = 10): Promise<CompetitorAnalysisHistoryItem[]> {
  if (!hasSupabaseConfig()) {
    return [];
  }

  try {
    const runRows = await fetchCompetitorAnalysisRunRows(limit);

    if (runRows.length === 0) {
      return [];
    }

    const profileRows = await fetchCompetitorProfileRows(runRows.map((row) => row.profile_id));
    const profileMap = new Map(profileRows.map((row) => [row.id, row] as const));

    return runRows.flatMap((runRow) => {
      const profileRow = profileMap.get(runRow.profile_id);
      return profileRow ? [toCompetitorAnalysisHistoryItem(runRow, profileRow)] : [];
    });
  } catch (error) {
    if (isRecoverableSetupError(error) || isTransientSupabaseError(error)) {
      return [];
    }

    throw error;
  }
}

export async function getCompetitorAnalysisDetail(runId: string): Promise<CompetitionAnalysisDetail | null> {
  if (!hasSupabaseConfig()) {
    return null;
  }

  try {
    const runRow = await fetchCompetitorAnalysisRunRow(runId);

    if (!runRow) {
      return null;
    }

    const [profileRow, snapshotRows] = await Promise.all([
      fetchCompetitorProfileById(runRow.profile_id),
      fetchCompetitorContentSnapshotRows(runId),
    ]);

    if (!profileRow) {
      return null;
    }

    return buildCompetitionAnalysisDetail(runId, [runRow], [profileRow], snapshotRows);
  } catch (error) {
    if (isRecoverableSetupError(error) || isTransientSupabaseError(error)) {
      return null;
    }

    throw error;
  }
}

export type ContentItemOption = ContentListItem & Pick<ContentLibraryItem, "hasInsight">;

export async function listContentItemOptions(): Promise<ContentItemOption[]> {
  if (!hasSupabaseConfig()) {
    return [];
  }

  try {
    const rows: ContentItemOptionRow[] = await fetchContentItemOptionRows();
    return rows.map((row) => ({
      id: row.id,
      platform: row.platform,
      connectionId: null,
      externalId: "",
      publishedAt: row.published_at,
      title: row.title,
      description: null,
      caption: row.caption,
      durationSeconds: null,
      permalink: null,
      thumbnailUrl: null,
      mediaUrl: null,
      contentFormat: null,
      status: "published",
      analysisStatus: "pending",
      analysisInputText: null,
      analysisProcessingStartedAt: null,
      transcriptionStatus: "not_applicable",
      transcriptionModel: null,
      transcriptionError: null,
      transcriptionUpdatedAt: null,
      rawPayload: {},
      createdAt: row.published_at,
      updatedAt: row.published_at,
      latestMetrics: {},
      latestInsight: null,
      hasInsight: false,
    }));
  } catch (error) {
    if (isRecoverableSetupError(error)) {
      return [];
    }
    throw error;
  }
}

function isVisibleLibraryRow(row: Pick<ContentLibraryRow, "platform" | "raw_payload" | "status">) {
  return !isContentItemHiddenFromCatalog({
    platform: row.platform,
    rawPayload: row.raw_payload ?? {},
    status: row.status,
  });
}

async function hydrateContentLibraryItems(itemRows: ContentLibraryRow[]): Promise<ContentLibraryItem[]> {
  const visibleRows = itemRows.filter(isVisibleLibraryRow);
  if (visibleRows.length === 0) {
    return [];
  }

  const contentItemIds = visibleRows.map((row) => row.id);
  const [snapshotRows, insightRows, transcriptRows] = await Promise.all([
    fetchLatestContentLibrarySnapshotRows(contentItemIds),
    fetchContentLibraryInsightIds(contentItemIds),
    fetchContentLibraryTranscriptIds(contentItemIds),
  ]);
  const metricsByContentId = new Map(
    snapshotRows.map((row) => [row.content_item_id, row.metrics ?? {}] as const),
  );
  const transcriptIds = new Map(transcriptRows.map(row => [row.content_item_id, row.linked_from_platform]));
  const insightIds = new Set(insightRows.map((row) => row.content_item_id));

  return visibleRows.map((row) => ({
    id: row.id,
    externalId: row.external_id,
    platform: row.platform,
    connectionId: row.connection_id,
    publishedAt: row.published_at,
    title: row.title,
    caption: row.caption,
    permalink: row.permalink,
    mediaUrl: row.media_url,
    thumbnailUrl: row.thumbnail_url,
    analysisStatus: row.analysis_status,
    analysisProcessingStartedAt: row.analysis_processing_started_at ?? null,
    linkedFromPlatform: transcriptIds.get(row.id) ?? null,
    transcriptionStatus: transcriptIds.has(row.id) ? "ready" : row.transcription_status,
    transcriptionUpdatedAt: row.transcription_updated_at ?? null,
    rawPayload: row.raw_payload ?? {},
    latestMetrics: metricsByContentId.get(row.id) ?? {},
    hasInsight: insightIds.has(row.id),
  }));
}

function toContentLibraryCandidate(row: ContentLibraryRow): ContentLibraryCandidate {
  return {
    row,
    id: row.id,
    publishedAt: row.published_at,
  };
}

function createContentLibraryPageCursor(
  candidate: ContentLibraryCursorCandidate | null,
  fingerprint: string,
) {
  return candidate
    ? encodeContentLibraryCursor({
        v: 1,
        fingerprint,
        publishedAt: candidate.publishedAt,
        id: candidate.id,
      })
    : null;
}

async function listContentLibraryUncached(filters?: ContentCatalogFilters): Promise<ContentLibraryItem[]> {
  if (!hasSupabaseConfig()) {
    return [];
  }

  try {
    return hydrateContentLibraryItems(await fetchContentLibraryRows(filters));
  } catch (error) {
    if (isRecoverableSetupError(error)) {
      return [];
    }
    throw error;
  }
}

async function listContentLibraryPageUncached(
  filters: ContentLibraryPageFilters,
): Promise<ContentLibraryPage> {
  if (!hasSupabaseConfig()) {
    return { items: [], nextCursor: null };
  }

  const after = filters.cursor
    ? { publishedAt: filters.cursor.publishedAt, id: filters.cursor.id }
    : null;
  const baseFilters = {
    platform: filters.platform,
    connectionId: filters.connectionId,
    query: filters.query,
    publishedAfter: filters.publishedAfter,
  };

  try {
    if (filters.section === "all") {
      const rows = await fetchContentLibraryRows({
        ...baseFilters,
        after,
        offset: filters.offset,
        limit: CONTENT_LIBRARY_PAGE_SIZE + 1,
      });
      const visibleRows = rows.filter(isVisibleLibraryRow);
      const pageRows = visibleRows.slice(0, CONTENT_LIBRARY_PAGE_SIZE);
      const hasMoreRows = rows.length > CONTENT_LIBRARY_PAGE_SIZE;
      const nextCandidate = hasMoreRows
        ? toContentLibraryCandidate(pageRows.at(-1) ?? rows.at(-1)!)
        : null;

      return {
        items: await hydrateContentLibraryItems(pageRows),
        nextOffset: nextCandidate ? (filters.offset ?? 0) + pageRows.length : undefined,
        nextCursor: createContentLibraryPageCursor(nextCandidate, filters.cursorFingerprint),
      };
    }

    const candidates: ContentLibraryCandidate[] = [];
    let chunkAfter = after;

    for (let chunk = 0; chunk < CONTENT_LIBRARY_SCAN_MAX_CHUNKS; chunk += 1) {
      const rows = await fetchContentLibraryRows({
        ...baseFilters,
        after: chunkAfter,
        offset: chunk === 0 ? filters.offset : undefined,
        limit: CONTENT_LIBRARY_SCAN_CHUNK_SIZE,
      });
      candidates.push(...rows.map(toContentLibraryCandidate));

      const page = scanContentLibraryCandidates(
        candidates,
        (candidate) =>
          matchesContentLibrarySection(filters.section, {
            platform: candidate.row.platform,
            rawPayload: candidate.row.raw_payload ?? {},
            status: candidate.row.status,
          }),
        {
          exhausted: rows.length < CONTENT_LIBRARY_SCAN_CHUNK_SIZE,
          scanBudgetReached: chunk === CONTENT_LIBRARY_SCAN_MAX_CHUNKS - 1,
        },
      );

      if (!page.shouldContinueScanning) {
        return {
          items: await hydrateContentLibraryItems(page.items.map((candidate) => candidate.row)),
          // Filtered pages consume non-matching rows as well, but not the lookahead.
          nextOffset: page.nextCandidate
            ? (filters.offset ?? 0) + candidates.indexOf(page.nextCandidate) + 1
            : undefined,
          nextCursor: createContentLibraryPageCursor(page.nextCandidate, filters.cursorFingerprint),
        };
      }

      chunkAfter = candidates.at(-1) ?? null;
    }

    throw new Error("Content library section scan ended without a continuation decision.");
  } catch (error) {
    if (isRecoverableSetupError(error)) {
      return { items: [], nextCursor: null };
    }
    throw error;
  }
}

async function listContentCatalogCached(filters?: ContentCatalogFilters) {
  const gen = await getDashboardCacheGeneration();
  const cacheKey = buildContentCatalogCacheKey({ gen, ...filters });
  const hit = await getCachedJson<ContentListItem[]>(cacheKey);
  if (hit) {
    return hit;
  }

  const catalog = await listContentCatalogUncached(filters);
  after(() => setCachedJson(cacheKey, catalog, CONTENT_CATALOG_TTL_SECONDS));
  return catalog;
}

export const listContentCatalog = cache(listContentCatalogCached);

async function listContentLibraryCached(filters?: ContentCatalogFilters) {
  const gen = await getDashboardCacheGeneration();
  const cacheKey = buildContentLibraryCacheKey({ gen, ...filters });
  const hit = await getCachedJson<ContentLibraryItem[]>(cacheKey);
  if (hit) {
    return hit;
  }

  const items = await listContentLibraryUncached(filters);
  after(() => setCachedJson(cacheKey, items, CONTENT_CATALOG_TTL_SECONDS));
  return items;
}

export const listContentLibrary = cache(listContentLibraryCached);
export const listContentLibraryPage = cache(listContentLibraryPageUncached);
