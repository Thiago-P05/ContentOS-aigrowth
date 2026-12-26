import { fetchYouTubePublicVideoIds, YOUTUBE_REQUEST_TIMEOUT_MS } from "@/lib/clients/youtube";
import { BACKFILL_START_ISO } from "@/lib/constants";
import type { PlatformConnectionCredentials, PlatformDailyInsightInput } from "@/lib/types";

// Maximum number of IDs the API accepts in a `video==` filter.
const VIDEO_FILTER_BATCH_SIZE = 500;
// Activity metrics are requested for public videos only; subscriber changes are channel facts.
const PUBLIC_ACTIVITY_METRICS = [
  "views",
  "engagedViews",
  "likes",
  "comments",
  "shares",
  "estimatedMinutesWatched",
  "averageViewDuration",
];
const CHANNEL_METRICS = ["views", "subscribersGained", "subscribersLost"];

type YouTubeAnalyticsResponse = {
  columnHeaders?: Array<{ name?: string }>;
  rows?: Array<Array<string | number>>;
};

type ReportRow = Record<string, string | number | undefined> & { day: string };

type PublicActivity = {
  views: number;
  engagedViews: number;
  likes: number;
  comments: number;
  shares: number;
  estimatedMinutesWatched: number;
  viewDurationTotal: number;
};

function dateOnly(value: Date) {
  return value.toISOString().slice(0, 10);
}

function asNumber(value: string | number | undefined) {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

async function fetchDailyReport(
  connection: PlatformConnectionCredentials,
  range: { startDate: string; endDate: string },
  metrics: string[],
  videoIds?: string[],
): Promise<ReportRow[]> {
  const url = new URL("https://youtubeanalytics.googleapis.com/v2/reports");
  url.searchParams.set("ids", "channel==MINE");
  url.searchParams.set("startDate", range.startDate);
  url.searchParams.set("endDate", range.endDate);
  url.searchParams.set("dimensions", "day");
  url.searchParams.set("sort", "day");
  url.searchParams.set("metrics", metrics.join(","));
  if (videoIds) url.searchParams.set("filters", `video==${videoIds.join(",")}`);
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${connection.accessToken}` },
    cache: "no-store",
    signal: AbortSignal.timeout(YOUTUBE_REQUEST_TIMEOUT_MS),
  });

  if (!response.ok) {
    const rawBody = await response.text();
    throw new Error(
      `YouTube Analytics API error: ${response.status} ${response.statusText}${rawBody ? ` - ${rawBody}` : ""}`,
    );
  }

  const payload = (await response.json()) as YouTubeAnalyticsResponse;
  const names = (payload.columnHeaders ?? []).map((header) => header.name ?? "");

  return (payload.rows ?? []).flatMap((values) => {
    const row = Object.fromEntries(names.map((name, index) => [name, values[index]]));
    return typeof row.day === "string" ? [row as ReportRow] : [];
  });
}

async function fetchPublicActivity(
  connection: PlatformConnectionCredentials,
  range: { startDate: string; endDate: string },
) {
  const { videoIds, publicVideoCount } = await fetchYouTubePublicVideoIds(connection);
  // An empty 200 listing would overwrite the whole history with zeros. Trust it
  // only when the channel itself reports having no public videos.
  if (videoIds.length === 0 && publicVideoCount !== 0) {
    throw new Error("YouTube no listo videos publicos; se conservan las metricas diarias guardadas.");
  }
  const byDay = new Map<string, PublicActivity>();

  for (let index = 0; index < videoIds.length; index += VIDEO_FILTER_BATCH_SIZE) {
    const rows = await fetchDailyReport(
      connection,
      range,
      PUBLIC_ACTIVITY_METRICS,
      videoIds.slice(index, index + VIDEO_FILTER_BATCH_SIZE),
    );

    for (const row of rows) {
      const total = byDay.get(row.day) ?? emptyActivity();
      const views = asNumber(row.views) ?? 0;
      total.views += views;
      total.engagedViews += asNumber(row.engagedViews) ?? 0;
      total.likes += asNumber(row.likes) ?? 0;
      total.comments += asNumber(row.comments) ?? 0;
      total.shares += asNumber(row.shares) ?? 0;
      total.estimatedMinutesWatched += asNumber(row.estimatedMinutesWatched) ?? 0;
      // Batches hold different videos: their averages only combine weighted by views.
      total.viewDurationTotal += (asNumber(row.averageViewDuration) ?? 0) * views;
      byDay.set(row.day, total);
    }
  }

  return { byDay, videoCount: videoIds.length };
}

function emptyActivity(): PublicActivity {
  return {
    views: 0,
    engagedViews: 0,
    likes: 0,
    comments: 0,
    shares: 0,
    estimatedMinutesWatched: 0,
    viewDurationTotal: 0,
  };
}

/**
 * Daily rows built from public videos only. The whole stored history is requested
 * every time, so a video that stops being public also leaves the past days, and
 * rows saved earlier with channel-wide totals get overwritten.
 */
export async function fetchYouTubeDailyInsights(
  connection: PlatformConnectionCredentials,
): Promise<PlatformDailyInsightInput[]> {
  const range = {
    startDate: dateOnly(new Date(BACKFILL_START_ISO)),
    endDate: dateOnly(new Date(Date.now() - 24 * 60 * 60 * 1000)),
  };

  if (range.startDate > range.endDate) return [];

  const channelRows = await fetchDailyReport(connection, range, CHANNEL_METRICS);
  const publicActivity = await fetchPublicActivity(connection, range);
  const channelByDay = new Map(channelRows.map((row) => [row.day, row]));
  const days = [...new Set([...channelByDay.keys(), ...publicActivity.byDay.keys()])].sort();

  return days.map((insightDate) => {
    // No public row for a reported day means no public activity: store that zero.
    const activity = publicActivity.byDay.get(insightDate) ?? emptyActivity();
    const channel = channelByDay.get(insightDate);
    const subscribersGained = asNumber(channel?.subscribersGained);

    return {
      platform: "youtube",
      connectionId: connection.id,
      insightDate,
      period: "day",
      views: activity.views,
      impressions: null,
      reach: null,
      likes: activity.likes,
      comments: activity.comments,
      shares: activity.shares,
      saves: null,
      contentInteractions: null,
      profileVisits: null,
      linkClicks: null,
      follows: subscribersGained,
      followerCount: null,
      watchTimeMinutes: activity.estimatedMinutesWatched,
      averageViewDurationSeconds:
        activity.views > 0 ? activity.viewDurationTotal / activity.views : null,
      subscribersGained,
      subscribersLost: asNumber(channel?.subscribersLost),
      rawPayload: {
        source: "youtube-analytics-v2",
        scope: "public-videos",
        publicVideoCount: publicActivity.videoCount,
        engagedViews: activity.engagedViews,
      },
    };
  });
}
