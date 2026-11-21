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

function getInstagramChildPreviewAssets(id: string, payload: RawInstagramPayload) {
  const children = asRecord(payload.children);
  const childData = Array.isArray(children?.data) ? children.data : [];

  return childData.flatMap((child, index) => {
    const rawChild = asRecord(child);
    return rawChild ? [toPreviewAsset(rawChild, `${id}-child-${index}`)] : [];
  });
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

export function isVideoEligibleForTranscript(
  item: Pick<ContentItem, "platform" | "mediaUrl" | "rawPayload">,
) {
  if (!item.mediaUrl) {
    return false;
  }

  if (item.platform === "tiktok") {
    return true;
  }

  if (item.platform !== "instagram") {
    return false;
  }

  const kind = getContentKind(item.platform, item.rawPayload);
  return kind === "Reel" || kind === "Video";
}

export function isContentEligibleForAIBackfill(
  item: Pick<ContentItem, "platform" | "rawPayload">,
) {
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
    const childAssets = getInstagramChildPreviewAssets(item.id, payload);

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
    "id" | "platform" | "mediaUrl" | "thumbnailUrl" | "rawPayload"
  >,
) {
  if (item.platform !== "instagram") {
    return item.thumbnailUrl ? [item.thumbnailUrl] : [];
  }

  // Unlike the detail view, a card can use the parent's cover as well as a child's.
  const payload = item.rawPayload as RawInstagramPayload;
  const children = getInstagramChildPreviewAssets(item.id, payload);
  const parentMediaUrls = [item.mediaUrl, asString(payload.media_url)];
  const parentIsVideo =
    payload.media_product_type === "REELS" || isVideoMediaType(asString(payload.media_type));
  const videoMediaUrls = new Set([
    ...(parentIsVideo ? parentMediaUrls : []),
    ...children.filter((child) => isVideoMediaType(child.mediaType)).map((child) => child.mediaUrl),
  ].map((url) => url?.trim()));
  const candidates = [
    item.thumbnailUrl,
    asString(payload.thumbnail_url),
    ...parentMediaUrls,
    ...children.flatMap((child) => [child.thumbnailUrl, child.mediaUrl]),
  ];
  const imageUrls = new Set<string>();

  for (const candidate of candidates) {
    const url = candidate?.trim();
    if (!url || videoMediaUrls.has(url)) continue;

    if (!URL.canParse(url)) continue;
    const parsed = new URL(url);
    if (
      parsed.protocol !== "https:" || parsed.username || parsed.password ||
      /\.(mp4|mov|webm|m4v|m3u8)$/i.test(parsed.pathname)
    ) continue;

    // Keep the original query string: the provider may have signed it.
    imageUrls.add(url);
  }

  return [...imageUrls];
}

function isVideoMediaType(mediaType: string | null) {
  return mediaType?.toUpperCase().includes("VIDEO") ?? false;
}
