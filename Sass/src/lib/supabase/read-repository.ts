import { getDefaultPlatformConnectionBriefFields } from "@/lib/connection-briefs";
import { buildDashboardPerformanceFromDailyInsights, type DailyPerformanceInput } from "@/lib/daily-dashboard-performance";
import { getDashboardRangeBounds } from "@/lib/dashboard-range";
import { computeDerivedMetrics, createNullableDashboardMetricRecord } from "@/lib/dashboard-metrics";
import { getMissingEnvKeys, hasInstagramLegacyConfig, hasSupabaseConfig } from "@/lib/env";
import { resolvePreferredConnectionId } from "@/lib/preferred-connection";
import {
  getLatestMetrics,
  toContentItem,
  toMetricSnapshot,
  toPlatformComment,
  toPlatformConnection,
  toPlatformConnectionBrief,
  toPlatformConnectionCredentials,
  toSparkMessage,
  toSparkThread,
  toSyncRun,
  toTextAsset,
} from "@/lib/supabase/mappers";
import {
  fetchConnectionBriefRow,
  fetchConnectionBriefRows,
  fetchConnectionById,
  fetchConnectionRows,
  fetchContentRowById,
  fetchContentRows,
  fetchLatestSnapshotRows,
  fetchPlatformCommentRows,
  fetchPlatformDailyInsightRows,
  fetchSnapshotRowsByContentItem,
  fetchSparkMessageRows,
  fetchSparkThreadRows,
  fetchSyncRunRows,
  fetchTextAssetRowsByContentItem,
} from "@/lib/supabase/queries";
import { DATABASE_SETUP_ISSUE, isRecoverableSetupError } from "@/lib/supabase/errors";
import { metricValue } from "@/lib/utils";
import type {
  ContentDetail,
  ContentListItem,
  DashboardOverview,
  DashboardRange,
  Platform,
  PlatformConnection,
  PlatformConnectionBrief,
  PlatformFilter,
  SyncRun,
} from "@/lib/types";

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

  if (connectionId) {
    nextItems = nextItems.filter((item) => item.connectionId === connectionId);
  }

  return nextItems;
}

function toUtcDateOnly(value: string) {
  return new Date(`${value.slice(0, 10)}T00:00:00.000Z`);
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
    const publishedAt = toUtcDateOnly(item.publishedAt).getTime();
    return publishedAt >= start && publishedAt <= end;
  });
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
    const commentedAt = toUtcDateOnly(row.commented_at).getTime();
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
) {
  const latestMetrics = getLatestMetrics(latestSnapshotRows.map(toMetricSnapshot));

  return itemRows.map(toContentItem).map((item) => ({
    ...item,
    latestMetrics: latestMetrics.get(item.id)?.metrics ?? {},
    latestInsight: null,
  }));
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
  const views = metricValue(item.latestMetrics, "views", "viewCount", "reach") ?? 0;
  const reach = metricValue(item.latestMetrics, "reach", "views", "viewCount") ?? 0;
  const likes = metricValue(item.latestMetrics, "likes") ?? 0;
  const comments = metricValue(item.latestMetrics, "comments") ?? 0;
  const shares = metricValue(item.latestMetrics, "shares") ?? 0;
  const saves = metricValue(item.latestMetrics, "saves") ?? 0;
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
    metricValue(item.latestMetrics, "contentInteractions", "total_interactions") ??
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

function toDailyPerformanceInput(
  rows: Awaited<ReturnType<typeof fetchPlatformDailyInsightRows>>,
) {
  return rows.map((row) => ({
    insightDate: row.insight_date,
    platform: row.platform,
    connectionId: row.connection_id,
    metrics: (() => {
      const rawPayload = row.raw_payload ?? {};
      const followerCount = row.follower_count;
      const followsFromApi = row.follows ?? rawPayloadFollowsValue(rawPayload);

      return {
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
        follows: followerCount ?? followsFromApi,
        followerCount: followerCount,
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
      };
    })(),
  }));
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

function remapFollowerCountToEndDate(
  inputs: DailyPerformanceInput[],
  rows: Awaited<ReturnType<typeof fetchPlatformDailyInsightRows>>,
) {
  const keyedInputs = new Map<string, DailyPerformanceInput>(
    inputs.map((input) => [`${input.platform}:${input.connectionId}:${input.insightDate}`, input] as const),
  );

  for (const input of inputs) {
    input.metrics.followerCount = null;
  }

  for (const row of rows) {
    const followerCount = row.follower_count;
    if (typeof followerCount !== "number" || !Number.isFinite(followerCount)) {
      continue;
    }

    const rawPayload = row.raw_payload ?? {};
    const candidateEndTime =
      ((rawPayload.follower_count as { end_time?: unknown } | undefined)?.end_time) ?? null;
    const metricDate = normalizeMetricDateFromEndTime(candidateEndTime) ?? row.insight_date;

    const targetKey = `${row.platform}:${row.connection_id}:${metricDate}`;
    const targetInput =
      keyedInputs.get(targetKey) ??
      (() => {
        const created: DailyPerformanceInput = {
          insightDate: metricDate,
          platform: row.platform,
          connectionId: row.connection_id,
          metrics: {},
        };
        inputs.push(created);
        keyedInputs.set(targetKey, created);
        return created;
      })();

    targetInput.metrics.followerCount = followerCount;
  }
}

function buildDerivedFollowerGainsByDate(
  rows: Awaited<ReturnType<typeof fetchPlatformDailyInsightRows>>,
  suspiciousFollowerCountKeys: Set<string>,
) {
  const rowsByConnection = new Map<
    string,
    Array<{ platform: Platform; connectionId: string; insightDate: string; followerCount: number }>
  >();

  for (const row of rows) {
    const followerCount = row.follower_count;
    if (typeof followerCount !== "number" || !Number.isFinite(followerCount)) {
      continue;
    }

    const rawPayload = row.raw_payload ?? {};
    const candidateEndTime =
      ((rawPayload.follower_count as { end_time?: unknown } | undefined)?.end_time) ?? null;
    const insightDate = normalizeMetricDateFromEndTime(candidateEndTime) ?? row.insight_date;
    const rowKey = `${row.platform}:${row.connection_id}:${insightDate}`;

    if (suspiciousFollowerCountKeys.has(rowKey)) {
      continue;
    }

    const connectionKey = `${row.platform}:${row.connection_id}`;
    const connectionRows = rowsByConnection.get(connectionKey) ?? [];
    connectionRows.push({
      platform: row.platform,
      connectionId: row.connection_id,
      insightDate,
      followerCount,
    });
    rowsByConnection.set(connectionKey, connectionRows);
  }

  const gainsByDate = new Map<string, number>();

  for (const connectionRows of rowsByConnection.values()) {
    const orderedRows = [...connectionRows].sort((left, right) =>
      left.insightDate.localeCompare(right.insightDate),
    );
    let previousFollowerCount: number | null = null;

    for (const row of orderedRows) {
      if (previousFollowerCount !== null) {
        gainsByDate.set(
          `${row.platform}:${row.connectionId}:${row.insightDate}`,
          row.followerCount - previousFollowerCount,
        );
      }

      previousFollowerCount = row.followerCount;
    }
  }

  return gainsByDate;
}

function applyDerivedFollowerGains(
  inputs: DailyPerformanceInput[],
  gainsByDate: Map<string, number>,
) {
  const keyedInputs = new Map<string, DailyPerformanceInput>(
    inputs.map((input) => [`${input.platform}:${input.connectionId}:${input.insightDate}`, input] as const),
  );

  for (const [key, follows] of gainsByDate.entries()) {
    const [platform, connectionId, insightDate] = key.split(":");
    const existingInput = keyedInputs.get(key);

    if (existingInput) {
      existingInput.metrics.follows = follows;
      continue;
    }

    const created: DailyPerformanceInput = {
      insightDate,
      platform: platform as Platform,
      connectionId,
      metrics: {
        follows,
      },
    };

    inputs.push(created);
    keyedInputs.set(key, created);
  }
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
    performanceAvailability: {
      status: "empty",
      message: "Sin datos observados para este periodo.",
    },
    platformBreakdown: [],
    performanceSeries: [],
    topContent: [],
    recentComments: [],
    lastSyncRuns: [],
  };
}

export async function listPlatformConnections(filters?: {
  platform?: PlatformFilter;
  includeDisconnected?: boolean;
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

export async function listContentCatalog(filters?: {
  platform?: PlatformFilter;
  query?: string;
  connectionId?: string | null;
  limit?: number;
  offset?: number;
  publishedAfter?: string;
}) {
  if (!hasSupabaseConfig()) {
    return [];
  }

  try {
    const itemRows = await fetchContentRows({
      platform: filters?.platform,
      query: filters?.query,
      connectionId: filters?.connectionId,
      limit: filters?.limit,
      offset: filters?.offset,
      publishedAfter: filters?.publishedAfter,
    });

    if (itemRows.length === 0) {
      return [];
    }

    const contentItemIds = itemRows.map((row) => row.id);
    const latestSnapshotRows = await fetchLatestSnapshotRows(contentItemIds);

    return buildCatalog(itemRows, latestSnapshotRows);
  } catch (error) {
    if (isRecoverableSetupError(error)) {
      return [];
    }

    throw error;
  }
}

export async function getContentDetail(contentItemId: string): Promise<ContentDetail | null> {
  if (!hasSupabaseConfig()) {
    return null;
  }

  try {
    const [itemRow, snapshotRows, textRows] = await Promise.all([
      fetchContentRowById(contentItemId),
      fetchSnapshotRowsByContentItem(contentItemId),
      fetchTextAssetRowsByContentItem(contentItemId),
    ]);

    if (!itemRow) {
      return null;
    }

    return {
      item: toContentItem(itemRow),
      snapshots: snapshotRows.map(toMetricSnapshot),
      textAssets: textRows.map(toTextAsset),
      insight: null,
    };
  } catch (error) {
    if (isRecoverableSetupError(error)) {
      return null;
    }

    throw error;
  }
}

export async function getDashboardOverview(
  range: DashboardRange = "all",
  platform: PlatformFilter = "all",
  connectionId?: string | null,
  anchor?: string | null,
): Promise<DashboardOverview> {
  const missingEnv = getMissingEnvKeys();

  if (!hasSupabaseConfig()) {
    return emptyOverview(missingEnv, range, platform);
  }

  const setupIssues: string[] = [];
  let activeConnections: PlatformConnection[] = [];
  let availableConnections: PlatformConnection[] = [];
  let selectedConnectionId: string | null = null;

  try {
    const connectionRows = await fetchConnectionRows({
      includeDisconnected: false,
    });

    activeConnections = connectionRows.map(toPlatformConnection);
    availableConnections =
      platform !== "all"
        ? activeConnections.filter((entry) => entry.platform === platform)
        : [];
    selectedConnectionId = normalizeConnectionSelection(availableConnections, connectionId);
  } catch (error) {
    if (isRecoverableSetupError(error)) {
      appendSetupIssue(setupIssues, DATABASE_SETUP_ISSUE);
    } else {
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

  let syncRuns: SyncRun[] = [];
  let catalog: ContentListItem[] = [];

  try {
    const [itemRows, syncRunRows] = await Promise.all([
      fetchContentRows({
        platform,
        connectionId: selectedConnectionId,
      }),
      fetchSyncRunRows(10, {
        platform,
        connectionId: selectedConnectionId,
      }),
    ]);

    syncRuns = syncRunRows.map(toSyncRun);

    if (itemRows.length > 0) {
      const contentItemIds = itemRows.map((row) => row.id);
      const latestSnapshotRows = await fetchLatestSnapshotRows(contentItemIds);

      catalog = buildCatalog(itemRows, latestSnapshotRows);
    }
  } catch (error) {
    if (isRecoverableSetupError(error)) {
      appendSetupIssue(setupIssues, DATABASE_SETUP_ISSUE);
    } else {
      throw error;
    }
  }

  const allCatalog = filterCatalogByPlatformAndConnection(
    catalog,
    platform,
    selectedConnectionId,
  );
  const filteredCatalog = filterCatalogByRange(allCatalog, range, anchor);

  const totalViews = filteredCatalog.reduce((sum, item) => {
    return sum + (metricValue(item.latestMetrics, "views", "viewCount", "reach") ?? 0);
  }, 0);
  const totalComments = filteredCatalog.reduce((sum, item) => {
    return sum + (metricValue(item.latestMetrics, "comments") ?? 0);
  }, 0);

  const engagementRates = filteredCatalog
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
  const rangeBounds = getDashboardRangeBounds(range, anchor);
  const rangeStartIso = rangeBounds.start ? rangeBounds.start.toISOString().slice(0, 10) : null;
  const rangeEndIso = rangeBounds.end ? rangeBounds.end.toISOString().slice(0, 10) : null;

  let dailyInsightRows = [] as Awaited<ReturnType<typeof fetchPlatformDailyInsightRows>>;
  let commentRows = [] as Awaited<ReturnType<typeof fetchPlatformCommentRows>>;

  try {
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
  } catch (error) {
    if (isRecoverableSetupError(error)) {
      appendSetupIssue(setupIssues, DATABASE_SETUP_ISSUE);
    } else {
      throw error;
    }
  }

  const performanceInputs: DailyPerformanceInput[] =
    platform === "tiktok"
      ? filteredCatalog
          .filter((item) => item.platform === "tiktok")
          .map((item) => ({
            insightDate: item.publishedAt.slice(0, 10),
            platform: "tiktok" as const,
            connectionId: item.connectionId ?? "unknown",
            metrics: {
              views: metricValue(item.latestMetrics, "views", "viewCount") ?? null,
              likes: metricValue(item.latestMetrics, "likes") ?? null,
              comments: metricValue(item.latestMetrics, "comments") ?? null,
              shares: metricValue(item.latestMetrics, "shares") ?? null,
            },
          }))
      : toDailyPerformanceInput(dailyInsightRows);
  const suspiciousFollowerCountKeys = buildSuspiciousFollowerCountKeySet(dailyInsightRows);
  if (platform !== "tiktok") {
    performanceInputs.sort((left, right) => left.insightDate.localeCompare(right.insightDate));
  }

  const rangedCommentRows = filterCommentRowsByRange(commentRows, range, anchor);

  if (rangedCommentRows.length > 0) {
    const commentCounts = new Map<string, number>();
    for (const row of rangedCommentRows) {
      const insightDate = row.commented_at.slice(0, 10);
      const key = `${row.platform}:${row.connection_id ?? "unknown"}:${insightDate}`;
      commentCounts.set(key, (commentCounts.get(key) ?? 0) + 1);
    }

    const existingKeys = new Set<string>();

    for (const input of performanceInputs) {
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
      performanceInputs.push({
        insightDate,
        platform: metricPlatform as Platform,
        connectionId: metricConnectionId,
        metrics: {
          comments,
        },
      });
    }

    performanceInputs.sort((left, right) => left.insightDate.localeCompare(right.insightDate));
  }

  const rawPerformance = buildDashboardPerformanceFromDailyInsights(performanceInputs, range, anchor);
  const recentComments = rangedCommentRows.slice(0, 8).map(toPlatformComment);

  const catalogTotals = getCatalogMetricTotals(filteredCatalog);






  const platformBreakdown =
    platform === "all"
      ? (["instagram", "tiktok"] as Platform[]).map((currentPlatform) => ({
          platform: currentPlatform,
          count: filteredCatalog.filter((item) => item.platform === currentPlatform).length,
        }))
      : [
          {
            platform,
            count: filteredCatalog.length,
          },
        ];

  const performanceTotals = (() => {
    const next = createNullableDashboardMetricRecord(null);

    for (const [metricKey, value] of Object.entries(rawPerformance.totals)) {
      next[metricKey as keyof typeof next] = typeof value === "number" ? value : null;
    }

    const fallbackTotals = {
      views: totalViews,
      reach: catalogTotals.reach,
      likes: catalogTotals.likes,
      comments: totalComments,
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
      if (next[key] === null || next[key] === 0) {
        next[key] = value;
      }
    }

    // --- Sobrescribir con totales directos de platform_daily_insights (fuente de verdad) ---
    // Sumar columnas del periodo ya filtrado por rango y conexión
    const insightSums = dailyInsightRows.reduce(
      (acc, row) => ({
        saves:               acc.saves               + (row.saves                ?? 0),
        likes:               acc.likes               + (row.likes                ?? 0),
        comments:            acc.comments            + (row.comments             ?? 0),
        shares:              acc.shares              + (row.shares               ?? 0),
        follows:             acc.follows             + (row.follows              ?? 0),
        contentInteractions: acc.contentInteractions + (row.content_interactions ?? 0),
      }),
      { saves: 0, likes: 0, comments: 0, shares: 0, follows: 0, contentInteractions: 0 },
    );

    if (insightSums.saves               > 0) next.saves               = insightSums.saves;
    if (insightSums.likes               > 0) next.likes               = insightSums.likes;
    if (insightSums.comments            > 0) next.comments            = insightSums.comments;
    if (insightSums.shares              > 0) next.shares              = insightSums.shares;
    if (insightSums.follows             > 0) next.follows             = insightSums.follows;
    if (insightSums.contentInteractions > 0) next.contentInteractions = insightSums.contentInteractions;

    // Nuevos seguidores: diferencia entre el último y primer follower_count del rango
    const followerRows = dailyInsightRows
      .filter((r) => r.follower_count !== null)
      .sort((a, b) => a.insight_date.localeCompare(b.insight_date));
    if (followerRows.length >= 2) {
      const firstCount = followerRows[0]!.follower_count!;
      const lastCount  = followerRows[followerRows.length - 1]!.follower_count!;
      const diff = lastCount - firstCount;
      next.follows = diff > 0 ? diff : (insightSums.follows > 0 ? insightSums.follows : next.follows);
    }

    const derived = computeDerivedMetrics(next, { publishedItems: filteredCatalog.length });
    for (const [metricKey, value] of Object.entries(derived)) {
      next[metricKey as keyof typeof next] = typeof value === "number" ? value : null;
    }

    return next;
  })();
  const performanceSeries = rawPerformance.series.map((point) => {
    const bucketStartMs = new Date(point.bucketStart).getTime();
    const bucketEndMs = new Date(point.bucketEnd).getTime();

    const bucketInputs = performanceInputs.filter((input) => {
      const insightTime = new Date(`${input.insightDate}T00:00:00.000Z`).getTime();
      return insightTime >= bucketStartMs && insightTime <= bucketEndMs;
    });
    const publishedItems = bucketInputs.length;

    const bucketCatalogItems = filteredCatalog.filter((item) => {
      const publishedAtMs = new Date(item.publishedAt).getTime();
      return publishedAtMs >= bucketStartMs && publishedAtMs <= bucketEndMs;
    });
    const bucketCatalogTotals = getCatalogMetricTotals(bucketCatalogItems);

    const metrics = { ...point.metrics };
    const observedMetrics = new Set(point.observedMetrics);

    const catalogFallbackMetrics: Partial<CatalogMetricTotals> = {
      views: bucketCatalogTotals.views,
      reach: bucketCatalogTotals.reach,
      likes: bucketCatalogTotals.likes,
      comments: bucketCatalogTotals.comments,
      shares: bucketCatalogTotals.shares,
      saves: bucketCatalogTotals.saves,
      profileVisits: bucketCatalogTotals.profileVisits,
      linkClicks: bucketCatalogTotals.linkClicks,
      follows: bucketCatalogTotals.follows,
      contentInteractions: bucketCatalogTotals.contentInteractions,
    };

    for (const [metricKey, value] of Object.entries(catalogFallbackMetrics)) {
      if (typeof value !== "number" || value <= 0) {
        continue;
      }

      const mKey = metricKey as keyof typeof metrics;
      if (!observedMetrics.has(mKey)) {
        metrics[mKey] = value as never;
        observedMetrics.add(mKey);
      } else {
        const existing = metrics[mKey] as number;
        if (value > existing) {
          metrics[mKey] = value as never;
        }
      }
    }

    // Para evitar cortes visuales en la serie, los dias no pendientes
    // sin observacion explicita de una metrica se representan como 0 observado.
    if (!point.isPending) {
      const metricsToZeroFill: (keyof typeof metrics)[] = [
        "views", "reach", "likes", "comments", "shares", "saves", "contentInteractions", "profileVisits", "linkClicks", "follows"
      ];
      for (const key of metricsToZeroFill) {
        if (!observedMetrics.has(key)) {
          metrics[key] = 0 as never;
          observedMetrics.add(key);
        }
      }
    }

    const latestFollowerCountByConnection = new Map<
      string,
      { insightDate: string; value: number }
    >();
    for (const input of bucketInputs) {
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
  const observedCommentPoints = performanceSeries.filter((point) =>
    point.observedMetrics.includes("comments"),
  );
  if (observedCommentPoints.length > 0) {
    performanceTotals.comments = observedCommentPoints.reduce(
      (sum, point) => sum + point.metrics.comments,
      0,
    );
  }
  const observedFollowsPoints = performanceSeries.filter((point) =>
    point.observedMetrics.includes("follows"),
  );
  if (observedFollowsPoints.length > 0) {
    performanceTotals.follows = observedFollowsPoints.reduce(
      (sum, point) => sum + point.metrics.follows,
      0,
    );
  }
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
    availableConnections,
    allTimePublishedItems: allCatalog.length,
    totals: {
      publishedItems: filteredCatalog.length,
      analyzedItems: 0,
      totalViews,
      totalComments,
      avgEngagementRate,
      avgWatchTimeMs,
    },
    performanceTotals,
    performanceAvailability: rawPerformance.availability,
    platformBreakdown,
    performanceSeries,
    topContent: [...filteredCatalog]
      .sort((left, right) => {
        const leftMetric = metricValue(left.latestMetrics, "views", "viewCount", "reach") ?? 0;
        const rightMetric = metricValue(right.latestMetrics, "views", "viewCount", "reach") ?? 0;
        return rightMetric - leftMetric;
      })
      .slice(0, 5),
    recentComments,
    lastSyncRuns: syncRuns,
  };
}

export async function listSparkThreads(limit = 50, filters?: { agentType?: import("@/lib/types").AgentType | null }) {
  if (!hasSupabaseConfig()) {
    return [];
  }

  try {
    const rows = await fetchSparkThreadRows(limit, filters);
    return rows.map(toSparkThread);
  } catch (error) {
    if (isRecoverableSetupError(error)) {
      return [];
    }
    throw error;
  }
}

export async function listSparkMessages(threadId: string) {
  if (!hasSupabaseConfig()) {
    return [];
  }

  try {
    const rows = await fetchSparkMessageRows(threadId);
    return rows.map(toSparkMessage);
  } catch (error) {
    if (isRecoverableSetupError(error)) {
      return [];
    }
    throw error;
  }
}
