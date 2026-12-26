import type { ContentItem, Platform, TextAsset } from "@/lib/types";

type RawInstagramChild = {
  id?: unknown;
  media_type?: unknown;
  media_url?: unknown;
  thumbnail_url?: unknown;
  permalink?: unknown;
};

type RawInstagramPayload = {
  id?: unknown;
  media_type?: unknown;
  media_product_type?: unknown;
  media_url?: unknown;
  thumbnail_url?: unknown;
  permalink?: unknown;
  children?: {
    data?: unknown;
  };
};

export type ContentPreviewAsset = {
  id: string;
  mediaType: string | null;
  mediaUrl: string | null;
  thumbnailUrl: string | null;
  permalink: string | null;
};

function isVideoPreviewAsset(asset: ContentPreviewAsset) {
  const mediaType = asset.mediaType?.toUpperCase() ?? "";
  const mediaUrl = asset.mediaUrl?.toLowerCase() ?? "";

  return (
    mediaType.includes("VIDEO") ||
    /\.(mp4|mov|webm)(?:\?|$)/.test(mediaUrl)
  );
}

function isVideoUrl(url: string) {
  return /\.(mp4|mov|webm)(?:[?#]|$)/i.test(url);
}

function asRecord(value: unknown) {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : null;
}

function asString(value: unknown) {
  return typeof value === "string" ? value : null;
}

function toPreviewAsset(rawChild: RawInstagramChild, fallbackId: string) {
  return {
    id: asString(rawChild.id) ?? fallbackId,
    mediaType: asString(rawChild.media_type),
    mediaUrl: asString(rawChild.media_url),
    thumbnailUrl: asString(rawChild.thumbnail_url),
    permalink: asString(rawChild.permalink),
  } satisfies ContentPreviewAsset;
}

function getInstagramContentKind(rawPayload: Record<string, unknown>) {
  const payload = rawPayload as RawInstagramPayload;

  if (asString(payload.media_product_type) === "REELS") {
    return "Reel";
  }

  if (asString(payload.media_type) === "CAROUSEL_ALBUM") {
    return "Carrusel";
  }

  if (asString(payload.media_type) === "VIDEO") {
    return "Video";
  }

  return "Publicacion";
}

export function getContentKind(
  platform: Platform,
  rawPayload: Record<string, unknown>,
) {
  switch (platform) {
    case "instagram":
      return getInstagramContentKind(rawPayload);
    case "tiktok":
      return rawPayload.media_type === 2 || rawPayload.media_type === "IMAGE_POST"
        ? "Carrusel"
        : "Video";
    case "youtube":
      return "Video";
    default:
      return "Contenido";
  }
}

export const YOUTUBE_OPERATIONAL_SHORT_MAX_SECONDS = 300;
export const YOUTUBE_DURATION_CRITERION =
  "Criterio operativo por duración: hasta 5 min se muestra como Short y más de 5 min como Video. No es la clasificación oficial de YouTube.";
export const YOUTUBE_UNKNOWN_DURATION_CRITERION = `Falta la duración de este video, así que se muestra como Video. ${YOUTUBE_DURATION_CRITERION}`;
export const YOUTUBE_CHANNEL_TOTALS_NOTE =
  "En YouTube, los totales diarios son solo de videos públicos (sin privados ni no listados); los suscriptores, incluidos los ganados y perdidos, son de todo el canal. Los días guardados antes se corrigen en la siguiente sincronización correcta.";
export type YouTubeDurationCategory = "short" | "video" | "unknown";

function parseIsoDurationSeconds(value: unknown): number | null {
  if (typeof value !== "string" || !value) {
    return null;
  }

  const match = value.match(
    /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/,
  );
  if (!match) {
    return null;
  }

  const [, days, hours, minutes, seconds] = match;
  const total =
    Number(days ?? 0) * 86400 +
    Number(hours ?? 0) * 3600 +
    Number(minutes ?? 0) * 60 +
    Math.round(Number(seconds ?? 0));

  return Number.isFinite(total) ? total : null;
}

export function getContentDurationSeconds(item: {
  durationSeconds?: number | null;
  rawPayload: Record<string, unknown>;
}) {
  if (typeof item.durationSeconds === "number" && Number.isFinite(item.durationSeconds)) {
    return item.durationSeconds;
  }

  const contentDetails = asRecord(item.rawPayload.contentDetails);
  return parseIsoDurationSeconds(contentDetails?.duration);
}

export function getYouTubePrivacyStatus(rawPayload: Record<string, unknown>) {
  const status = asRecord(rawPayload.status);
  const privacy =
    asString(status?.privacyStatus) ?? asString(rawPayload.privacyStatus);
  const normalized = privacy?.trim().toLowerCase();
  return normalized || null;
}

export function isYouTubeVideoPublic(rawPayload: Record<string, unknown>) {
  return getYouTubePrivacyStatus(rawPayload) === "public";
}

/** YouTube private/unlisted videos (or rows hidden by sync) stay in storage but not in dashboards/catalogs. */
export function isContentItemHiddenFromCatalog(item: {
  platform: Platform;
  rawPayload: Record<string, unknown>;
  status?: string | null;
}) {
  if (item.platform !== "youtube") {
    return false;
  }

  if (item.status === "excluded") {
    return true;
  }

  // Fail closed: only explicitly public YouTube videos are surfaced.
  // Private, unlisted and unknown/missing privacy stay out of dashboard/catalog.
  return getYouTubePrivacyStatus(item.rawPayload) !== "public";
}

/** Operational duration bucket. Never claims YouTube's official Shorts classification. */
export function getYouTubeDurationCategory(
  durationSeconds: number | null | undefined,
): YouTubeDurationCategory {
  if (
    typeof durationSeconds !== "number" ||
    !Number.isFinite(durationSeconds) ||
    durationSeconds <= 0
  ) {
    return "unknown";
  }

  return durationSeconds <= YOUTUBE_OPERATIONAL_SHORT_MAX_SECONDS ? "short" : "video";
}

export function getContentDurationCategory(item: {
  durationSeconds?: number | null;
  rawPayload: Record<string, unknown>;
}) {
  return getYouTubeDurationCategory(getContentDurationSeconds(item));
}

export function getYouTubeDurationCategoryLabel(category: YouTubeDurationCategory) {
  switch (category) {
    case "short":
      return "Short";
    // Without a duration it reads as "Video"; the criterion says why.
    default:
      return "Video";
  }
}

export function getContentKindLabel(item: {
  platform: Platform;
  rawPayload: Record<string, unknown>;
  durationSeconds?: number | null;
}) {
  if (item.platform === "youtube") {
    return getYouTubeDurationCategoryLabel(getContentDurationCategory(item));
  }

  return getContentKind(item.platform, item.rawPayload);
}

export function getContentKindCriterion(item: {
  platform: Platform;
  rawPayload: Record<string, unknown>;
  durationSeconds?: number | null;
}) {
  if (item.platform !== "youtube") return null;

  return getContentDurationCategory(item) === "unknown"
    ? YOUTUBE_UNKNOWN_DURATION_CRITERION
    : YOUTUBE_DURATION_CRITERION;
}

type TranscriptEligibilityItem = Pick<
  ContentItem,
  "platform" | "mediaUrl" | "rawPayload"
> &
  Partial<Pick<ContentItem, "status" | "durationSeconds" | "permalink" | "externalId">>;

export function getTranscriptionMediaUrl(item: {
  mediaUrl?: string | null;
}) {
  // Only direct media URLs supplied by an authorized integration are usable.
  // A YouTube watch/permalink URL is an HTML page, not a media file.
  return item.mediaUrl || null;
}

export function isInstagramReelEligibleForTranscript(
  item: Pick<ContentItem, "platform" | "mediaUrl" | "rawPayload">,
) {
  if (item.platform !== "instagram" || !item.mediaUrl) {
    return false;
  }

  if (asString(item.rawPayload.media_product_type) === "REELS") {
    return true;
  }

  return getContentKind(item.platform, item.rawPayload) === "Reel";
}

export function isVideoEligibleForTranscript(item: TranscriptEligibilityItem) {
  if (item.status === "excluded") return false;
  const kind = getContentKind(item.platform, item.rawPayload);
  if (kind !== "Reel" && kind !== "Video") return false;
  if (item.mediaUrl) return true;
  if (item.platform === "instagram") return false;
  return Boolean(item.permalink || item.rawPayload.id || item.rawPayload.share_url || item.rawPayload.embed_link);
}

/**
 * Automatic transcription only pays for visible YouTube videos (explicitly
 * public, not excluded) known to last 5 minutes or less. Longer videos and
 * unknown durations are manual only.
 */
export function isAutomaticTranscriptionEligible(item: TranscriptEligibilityItem) {
  if (!isVideoEligibleForTranscript(item)) {
    return false;
  }

  if (item.platform !== "youtube") {
    return true;
  }

  if (
    isContentItemHiddenFromCatalog({
      platform: item.platform,
      rawPayload: item.rawPayload,
      status: item.status,
    })
  ) {
    return false;
  }

  return (
    getContentDurationCategory({
      durationSeconds: item.durationSeconds,
      rawPayload: item.rawPayload,
    }) === "short"
  );
}

export function isContentEligibleForAIBackfill(
  item: Pick<ContentItem, "platform" | "rawPayload"> & Partial<Pick<ContentItem, "status">>,
) {
  if (
    isContentItemHiddenFromCatalog({
      platform: item.platform,
      rawPayload: item.rawPayload,
      status: item.status,
    })
  ) {
    return false;
  }

  const kind = getContentKind(item.platform, item.rawPayload);
  return kind === "Reel" || kind === "Video" || kind === "Carrusel";
}

export function getTranscriptTextAsset(
  textAssets: Array<Pick<TextAsset, "sourceType" | "content"> & Partial<TextAsset>>,
) {
  return (
    textAssets.find(
      (textAsset) =>
        textAsset.sourceType === "transcript" &&
        typeof textAsset.content === "string" &&
        textAsset.content.trim().length > 0,
    ) ?? null
  );
}
export function getContentPreviewAssets(
  item: Pick<
    ContentItem,
    "id" | "platform" | "mediaUrl" | "thumbnailUrl" | "permalink" | "rawPayload"
  >,
) {
  if (item.platform === "instagram") {
    const payload = item.rawPayload as RawInstagramPayload;
    const children = asRecord(payload.children);
    const childData = Array.isArray(children?.data) ? children.data : [];
    const childAssets = childData
      .map((child, index) => {
        const rawChild = asRecord(child);

        if (!rawChild) {
          return null;
        }

        return toPreviewAsset(rawChild, `${item.id}-child-${index}`);
      })
      .filter((asset): asset is ContentPreviewAsset => asset !== null);

    if (childAssets.length > 0) {
      return childAssets;
    }

    return [
      {
        id: asString(payload.id) ?? item.id,
        mediaType: asString(payload.media_type),
        mediaUrl: item.mediaUrl ?? asString(payload.media_url),
        thumbnailUrl: item.thumbnailUrl ?? asString(payload.thumbnail_url),
        permalink: item.permalink ?? asString(payload.permalink),
      },
    ].filter((asset) => asset.mediaUrl || asset.thumbnailUrl);
  }

  return [
    {
      id: item.id,
      mediaType: "VIDEO",
      mediaUrl: item.mediaUrl,
      thumbnailUrl: item.thumbnailUrl,
      permalink: item.permalink,
    },
  ].filter((asset) => asset.mediaUrl || asset.thumbnailUrl || asset.permalink);
}

export function getContentPreviewImageUrls(
  item: Pick<
    ContentItem,
    "id" | "platform" | "mediaUrl" | "thumbnailUrl" | "permalink" | "rawPayload"
  >,
) {
  const payload = item.rawPayload;
  const candidates: Array<string | null> = [item.thumbnailUrl];
  const videoUrls = new Set<string>();

  if (item.platform === "instagram") {
    const parent = toPreviewAsset(payload, item.id);
    candidates.push(parent.thumbnailUrl);
    if (!parent.mediaType?.toUpperCase().includes("VIDEO")) {
      candidates.push(item.mediaUrl, parent.mediaUrl);
    } else {
      if (item.mediaUrl) videoUrls.add(item.mediaUrl);
      if (parent.mediaUrl) videoUrls.add(parent.mediaUrl);
    }
    const children = asRecord(payload.children);
    const childData = Array.isArray(children?.data) ? children.data : [];
    for (const [index, child] of childData.entries()) {
      const rawChild = asRecord(child);
      if (!rawChild) continue;
      const asset = toPreviewAsset(rawChild, `${item.id}-child-${index}`);
      if (asset.mediaType?.toUpperCase().includes("VIDEO") && asset.mediaUrl) {
        videoUrls.add(asset.mediaUrl);
      }
      candidates.push(asset.thumbnailUrl, isVideoPreviewAsset(asset) ? null : asset.mediaUrl);
    }
  } else if (item.platform === "tiktok") {
    candidates.push(asString(payload.cover_image_url));
  } else if (item.platform === "youtube") {
    const thumbnails = asRecord(asRecord(payload.snippet)?.thumbnails);
    for (const size of ["maxres", "standard", "high", "medium", "default"]) {
      candidates.push(asString(asRecord(thumbnails?.[size])?.url));
    }
  }

  return [...new Set(candidates.filter(
    (url): url is string => Boolean(url && url.trim() && !isVideoUrl(url) && !videoUrls.has(url)),
  ))];
}
