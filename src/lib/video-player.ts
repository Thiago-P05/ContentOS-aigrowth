import { getYouTubeEmbedUrl } from "./youtube-embed";
import { getContentKind } from "./content-media";
import type { ContentLibraryItem } from "./types";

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
