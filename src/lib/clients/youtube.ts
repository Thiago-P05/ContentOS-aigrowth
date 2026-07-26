import { BACKFILL_START_ISO } from "@/lib/constants";
import type { MetricMap, NormalizedContentInput, PlatformConnectionCredentials } from "@/lib/types";

type YouTubeThumbnail = { url?: string };

type YouTubeVideo = {
  id?: string;
  snippet?: {
    title?: string;
    description?: string;
    publishedAt?: string;
    defaultLanguage?: string;
    thumbnails?: Record<string, YouTubeThumbnail | undefined>;
  };
  contentDetails?: { duration?: string };
  statistics?: {
    viewCount?: string;
    likeCount?: string;
    commentCount?: string;
  };
  status?: { privacyStatus?: string };
};

type YouTubeChannelResponse = {
  items?: Array<{
    contentDetails?: { relatedPlaylists?: { uploads?: string } };
  }>;
};

type YouTubePlaylistItemsResponse = {
  nextPageToken?: string;
  items?: Array<{ contentDetails?: { videoId?: string } }>;
};

type YouTubeVideosResponse = { items?: YouTubeVideo[] };

export type YouTubeVideosResult = {
  items: NormalizedContentInput[];
  unlistedVideoIds: string[];
};

async function fetchYouTubeJson<T>(url: URL, accessToken: string): Promise<T> {
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: "no-store",
  });

  if (!response.ok) {
    const rawBody = await response.text();
    throw new Error(
      `YouTube Data API error: ${response.status} ${response.statusText}${rawBody ? ` - ${rawBody}` : ""}`,
    );
  }

  return response.json() as Promise<T>;
}

function asNumber(value: string | undefined) {
  if (value === undefined) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function parseIsoDuration(value: string | undefined) {
  if (!value) return null;
  const match = value.match(/^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/);

  if (!match) return null;

  const [, days, hours, minutes, seconds] = match;
  return (
    (Number(days ?? 0) * 86400) +
    (Number(hours ?? 0) * 3600) +
    (Number(minutes ?? 0) * 60) +
    Math.round(Number(seconds ?? 0))
  );
}

function getThumbnailUrl(thumbnails: NonNullable<YouTubeVideo["snippet"]>["thumbnails"]) {
  return (
    thumbnails?.maxres?.url ??
    thumbnails?.standard?.url ??
    thumbnails?.high?.url ??
    thumbnails?.medium?.url ??
    thumbnails?.default?.url ??
    null
  );
}

async function getUploadsPlaylistId(connection: PlatformConnectionCredentials) {
  const url = new URL("https://www.googleapis.com/youtube/v3/channels");
  url.searchParams.set("part", "contentDetails");
  url.searchParams.set("id", connection.accountExternalId);
  const payload = await fetchYouTubeJson<YouTubeChannelResponse>(url, connection.accessToken);
  const uploadsPlaylistId = payload.items?.[0]?.contentDetails?.relatedPlaylists?.uploads;

  if (!uploadsPlaylistId) {
    throw new Error("YouTube no devolvio la playlist de uploads del canal.");
  }

  return uploadsPlaylistId;
}

async function getUploadedVideoIds(uploadsPlaylistId: string, accessToken: string) {
  const videoIds: string[] = [];
  let pageToken: string | null = null;

  do {
    const url = new URL("https://www.googleapis.com/youtube/v3/playlistItems");
    url.searchParams.set("part", "contentDetails");
    url.searchParams.set("playlistId", uploadsPlaylistId);
    url.searchParams.set("maxResults", "50");
    if (pageToken) url.searchParams.set("pageToken", pageToken);

    const payload = await fetchYouTubeJson<YouTubePlaylistItemsResponse>(url, accessToken);
    videoIds.push(
      ...(payload.items ?? [])
        .map((item) => item.contentDetails?.videoId)
        .filter((videoId): videoId is string => Boolean(videoId)),
    );
    pageToken = payload.nextPageToken ?? null;
  } while (pageToken);

  return videoIds;
}

function normalizeYouTubeVideo(
  video: YouTubeVideo,
  connection: PlatformConnectionCredentials,
): NormalizedContentInput | null {
  const videoId = video.id;
  const publishedAt = video.snippet?.publishedAt;

  if (!videoId || !publishedAt || Number.isNaN(new Date(publishedAt).getTime())) {
    return null;
  }

  if (new Date(publishedAt).getTime() < new Date(BACKFILL_START_ISO).getTime()) {
    return null;
  }

  const description = video.snippet?.description?.trim() || null;
  const metrics: MetricMap = {
    views: asNumber(video.statistics?.viewCount),
    likes: asNumber(video.statistics?.likeCount),
    comments: asNumber(video.statistics?.commentCount),
  };

  return {
    platform: "youtube",
    connectionId: connection.id,
    externalId: videoId,
    publishedAt: new Date(publishedAt).toISOString(),
    title: video.snippet?.title ?? null,
    description,
    caption: description,
    durationSeconds: parseIsoDuration(video.contentDetails?.duration),
    permalink: `https://www.youtube.com/watch?v=${videoId}`,
    thumbnailUrl: getThumbnailUrl(video.snippet?.thumbnails),
    mediaUrl: null,
    metrics,
    rawPayload: video as Record<string, unknown>,
    textAssets: description
      ? [
          {
            sourceType: "official_caption",
            content: description,
            language: video.snippet?.defaultLanguage ?? null,
            rawPayload: { from: "youtube-description" },
          },
        ]
      : [],
  };
}

export async function fetchYouTubeVideos(
  connection: PlatformConnectionCredentials,
): Promise<YouTubeVideosResult> {
  const uploadsPlaylistId = await getUploadsPlaylistId(connection);
  const videoIds = await getUploadedVideoIds(uploadsPlaylistId, connection.accessToken);
  const results: NormalizedContentInput[] = [];
  const unlistedVideoIds: string[] = [];

  for (let index = 0; index < videoIds.length; index += 50) {
    const url = new URL("https://www.googleapis.com/youtube/v3/videos");
    url.searchParams.set("part", "snippet,contentDetails,statistics,status");
    url.searchParams.set("id", videoIds.slice(index, index + 50).join(","));
    const payload = await fetchYouTubeJson<YouTubeVideosResponse>(url, connection.accessToken);

    for (const video of payload.items ?? []) {
      if (video.status?.privacyStatus === "unlisted" && video.id) {
        unlistedVideoIds.push(video.id);
        continue;
      }

      const normalized = normalizeYouTubeVideo(video, connection);
      if (normalized) results.push(normalized);
    }
  }

  return { items: results, unlistedVideoIds };
}
