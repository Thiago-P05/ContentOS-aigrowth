import { getYouTubeEmbedUrl } from "./youtube-embed";
import { getContentKind } from "./content-media";
import type { ContentLibraryItem } from "./types";

export function getTikTokLink(item: Pick<ContentLibraryItem, "platform" | "externalId" | "permalink" | "rawPayload">) {
  if (item.platform !== "tiktok") return null;
  const id = item.externalId ?? (typeof item.rawPayload.id === "string" ? item.rawPayload.id : "");
  for (const candidate of [item.permalink, item.rawPayload.share_url]) {
    if (typeof candidate !== "string") continue;
    try {
      const url = new URL(candidate);
      if (url.protocol !== "https:" || url.username || url.password || url.port ||
        !["www.tiktok.com", "tiktok.com", "m.tiktok.com"].includes(url.hostname)) continue;
      const match = url.pathname.match(/^\/@[\w.-]+\/(?:video|photo)\/(\d{10,24})\/?$/);
      if (match && (!id || match[1] === id)) return "https://www.tiktok.com" + url.pathname;
    } catch {
      // A missing share link can still have a valid public player ID.
    }
  }
  return /^\d{10,24}$/.test(id) ? "https://www.tiktok.com/player/v1/" + id : null;
}

export function getPublicationLink(item: Parameters<typeof getTikTokLink>[0]) {
  if (item.platform === "tiktok") {
    const url = getTikTokLink(item);
    return url ? { label: "TikTok", url } : null;
  }
  if (item.platform === "youtube") {
    const id = (item.externalId || (typeof item.rawPayload.id === "string" ? item.rawPayload.id : "")).trim();
    return getYouTubeEmbedUrl(id) ? { label: "YouTube", url: "https://www.youtube.com/watch?v=" + id } : null;
  }
  if (item.platform !== "instagram") return null;
  for (const candidate of [item.permalink, item.rawPayload.permalink]) {
    if (typeof candidate !== "string") continue;
    try {
      const url = new URL(candidate);
      if (url.protocol !== "https:" || url.username || url.password || url.port ||
          !["instagram.com", "www.instagram.com"].includes(url.hostname)) continue;
      const match = url.pathname.match(/^\/(?:[\w.]+\/)?(reel|p|tv)\/([\w-]+)\/?$/);
      if (match) return { label: "Instagram", url: `https://www.instagram.com/${match[1]}/${match[2]}/` };
    } catch {
      continue;
    }
  }
  return null;
}

export type Playback = { kind: "embed" | "video"; url: string };

export function getPlayback(item: Pick<ContentLibraryItem, "platform" | "externalId" | "mediaUrl" | "rawPayload">, autoplay = false): Playback | null {
  const kind = getContentKind(item.platform, item.rawPayload);
  if (kind !== "Reel" && kind !== "Video") return null;
  const id = item.externalId ?? (typeof item.rawPayload.id === "string" ? item.rawPayload.id : "");
  if (item.platform === "tiktok" && /^\d{10,24}$/.test(id)) {
    return { kind: "embed", url: "https://www.tiktok.com/player/v1/" + id + "?controls=1&autoplay=" + Number(autoplay) };
  }
  if (item.platform === "youtube") {
    const url = getYouTubeEmbedUrl(id);
    if (url) return { kind: "embed", url: autoplay ? url : url.replace("autoplay=1", "autoplay=0") };
  }
  return item.mediaUrl?.startsWith("https://") ? { kind: "video", url: item.mediaUrl } : null;
}
