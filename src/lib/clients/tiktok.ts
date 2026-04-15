import { BACKFILL_START_ISO } from "@/lib/constants";
import type { MetricMap, NormalizedContentInput, PlatformConnectionCredentials } from "@/lib/types";

type TikTokVideo = {
  id?: string;
  title?: string;
  video_description?: string;
  duration?: number;
  cover_image_url?: string;
  share_url?: string;
  embed_link?: string;
  view_count?: number;
  like_count?: number;
  comment_count?: number;
  share_count?: number;
  create_time?: number | string;
  // media_type: 1 = video, 2 = photo carousel (IMAGE_POST)
  media_type?: number;
};

type TikTokVideoResponse = {
  data?: {
    videos?: TikTokVideo[];
    cursor?: number | string;
    has_more?: boolean;
  };
};

async function fetchTikTokJson<T>(url: URL, accessToken: string, init?: { method?: "GET" | "POST"; body?: Record<string, unknown> }) {
  const response = await fetch(url, {
    method: init?.method ?? "GET",
    headers: {
      Authorization: "Bearer " + accessToken,
      ...(init?.body ? { "Content-Type": "application/json; charset=UTF-8" } : {}),
    },
    body: init?.body ? JSON.stringify(init.body) : undefined,
    cache: "no-store",
  });
  if (!response.ok) { const rawBody = await response.text(); throw new Error("TikTok API error: " + response.status + " " + response.statusText + " - " + rawBody); }

  return (await response.json()) as T;
}


function normalizeTikTokTimestamp(value: number | string | undefined) {
  if (typeof value === "number") {
    return new Date(value * 1000).toISOString();
  }

  if (typeof value === "string") {
    const numeric = Number(value);

    if (Number.isFinite(numeric)) {
      return new Date(numeric * 1000).toISOString();
    }

    return new Date(value).toISOString();
  }

  return null;
}

export async function fetchTikTokVideos(connection: PlatformConnectionCredentials) {
  const results: NormalizedContentInput[] = [];
  let cursor: string | null = null;
  let hasMore = true;

  while (hasMore) {
    const url = new URL("https://open.tiktokapis.com/v2/video/list/");

    url.searchParams.set(
      "fields",
      [
        "id",
        "title",
        "video_description",
        "duration",
        "cover_image_url",
        "share_url",
        "embed_link",
        "view_count",
        "like_count",
        "comment_count",
        "share_count",
        "create_time",
        "media_type",
      ].join(","),
    );
    const payload: TikTokVideoResponse = await fetchTikTokJson<TikTokVideoResponse>(url, connection.accessToken, {
      method: "POST",
      body: {
        max_count: 20,
        ...(cursor ? { cursor } : {}),
      },
    });
    const videos = payload.data?.videos ?? [];

    for (const video of videos) {
      const publishedAt = normalizeTikTokTimestamp(video.create_time);

      if (!video.id || !publishedAt) {
        continue;
      }

      if (new Date(publishedAt).getTime() < new Date(BACKFILL_START_ISO).getTime()) {
        continue;
      }

      const metrics: MetricMap = {
        views: typeof video.view_count === "number" ? video.view_count : 0,
        likes: typeof video.like_count === "number" ? video.like_count : 0,
        comments: typeof video.comment_count === "number" ? video.comment_count : 0,
        shares: typeof video.share_count === "number" ? video.share_count : 0,
      };

      results.push({
        platform: "tiktok",
        connectionId: connection.id,
        externalId: video.id,
        publishedAt,
        title: video.title ?? null,
        description: video.video_description ?? null,
        caption: video.video_description ?? null,
        durationSeconds: typeof video.duration === "number" ? Math.round(video.duration) : null,
        permalink: video.share_url ?? video.embed_link ?? null,
        thumbnailUrl: video.cover_image_url ?? null,
        mediaUrl: null,
        metrics,
        rawPayload: video as unknown as Record<string, unknown>,
        textAssets: video.video_description
          ? [
              {
                sourceType: "platform_caption",
                content: video.video_description,
                language: "es",
                rawPayload: {
                  from: "tiktok-description",
                },
              },
            ]
          : [],
      });
    }

    const nextCursor: number | string | undefined = payload.data?.cursor;

    cursor =
      typeof nextCursor === "number"
        ? String(nextCursor)
        : typeof nextCursor === "string"
          ? nextCursor
          : null;
    hasMore = payload.data?.has_more === true && Boolean(cursor);
  }

  return results;
}
