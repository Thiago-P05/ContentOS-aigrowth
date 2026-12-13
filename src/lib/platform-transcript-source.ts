import type { ContentItem } from "./types";

type Video = Pick<ContentItem, "platform" | "permalink" | "externalId" | "rawPayload">;
export class PlatformMediaUnavailable extends Error {
  constructor() {
    super("La plataforma no permitió descargar el audio o el video. No se envió nada a OpenRouter.");
  }
}

type Source = { mediaUrl: string } | { text: string; language: string | null };
type Data = Record<string, unknown>;

function object(value: unknown): Data {
  return value && typeof value === "object" ? value as Data : {};
}

function trustedUrl(value: unknown, hosts: string[]) {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.port || url.username || url.password) return null;
    return hosts.some(host => url.hostname === host || url.hostname.endsWith("." + host)) ? url : null;
  } catch {
    return null;
  }
}

const tiktokHosts = ["tiktokcdn.com", "tiktokcdn-us.com", "tiktokcdn-eu.com", "tiktokv.com", "tiktokv.us"];

export function platformMediaUrl(platform: "tiktok" | "youtube", value: unknown) {
  if (platform === "tiktok") {
    const publicVideo = trustedUrl(value, ["tiktok.com"]);
    if (publicVideo && /^v\d+-webapp(?:-prime)?\.tiktok\.com$/.test(publicVideo.hostname)
      && publicVideo.pathname.startsWith("/video/")) return publicVideo.href;
  }
  const url = trustedUrl(value, platform === "youtube" ? ["googlevideo.com"] : tiktokHosts);
  if (!url || (platform === "youtube" && url.pathname !== "/videoplayback")) return null;
  return url.href;
}

// Only read public player metadata, never execute scripts or forward account credentials.
async function readPublic(url: URL, signal: AbortSignal, limit: number) {
  const response = await fetch(url, { signal, redirect: "error", cache: "no-store", credentials: "omit" });
  if (!response.ok || !response.body) throw new Error("Unavailable");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > limit) {
        await reader.cancel();
        throw new Error("Too large");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, size).toString("utf8");
}

function readPlayer(html: string, marker: RegExp) {
  const match = marker.exec(html);
  if (!match) return {};
  const start = match.index + match[0].length;
  const end = html.indexOf("</script>", start);
  if (end < start) return {};
  // Ignore any additional JS after the JSON object without evaluating it.
  if (html[start] !== "{") return object(JSON.parse(html.slice(start, end)));
  let depth = 0;
  let quoted = false;
  for (let i = start; i < end; i++) {
    const char = html[i];
    if (quoted && char === "\\") { i++; continue; }
    if (char === '"') quoted = !quoted;
    if (quoted) continue;
    if (char === "{") depth++;
    if (char === "}" && --depth === 0) return object(JSON.parse(html.slice(start, i + 1)));
  }
  return {};
}

async function youtube(id: string, signal: AbortSignal): Promise<Source | null> {
  if (!/^[\w-]{11}$/.test(id)) return null;
  const page = await readPublic(new URL("https://www.youtube.com/watch?v=" + id), signal, 5_000_000);
  const player = readPlayer(page, /(?:var\s+)?ytInitialPlayerResponse\s*=\s*/);
  if (object(player.videoDetails).videoId !== id || object(player.playabilityStatus).status !== "OK") return null;
  const captions = object(object(player.captions).playerCaptionsTracklistRenderer).captionTracks;
  if (Array.isArray(captions)) {
    const track = captions.find(t => t?.languageCode?.startsWith("es")) ?? captions[0];
    const url = trustedUrl(track?.baseUrl, ["youtube.com"]);
    if (url && url.pathname === "/api/timedtext" && url.searchParams.get("v") === id) {
      url.searchParams.set("fmt", "json3");
      try {
        const events = JSON.parse(await readPublic(url, signal, 2_000_000)).events;
        if (Array.isArray(events)) {
          const text = events.map(event => Array.isArray(event?.segs)
            ? event.segs.map((part: Data) => typeof part?.utf8 === "string" ? part.utf8 : "").join("") : "")
            .join(" ").replace(/\s+/g, " ").trim();
          if (text) return { text, language: typeof track.languageCode === "string" ? track.languageCode : null };
        }
      } catch {
        // A public caption track can expire while the media stream remains available.
      }
    }
  }
  const streams = object(player.streamingData);
  const formats = [streams.adaptiveFormats, streams.formats].flatMap(list => Array.isArray(list) ? list : []);
  for (const format of formats) {
    if (!/^audio\/(mp4|webm)\b/.test(format?.mimeType) && !(format?.audioQuality && /^video\/mp4\b/.test(format.mimeType))) continue;
    const mediaUrl = platformMediaUrl("youtube", format.url);
    if (mediaUrl) return { mediaUrl };
  }
  return null;
}

async function tiktok(item: Video, signal: AbortSignal): Promise<Source | null> {
  const id = item.externalId;
  if (!/^\d{10,24}$/.test(id)) return null;
  const link = trustedUrl(item.permalink || item.rawPayload.share_url, ["tiktok.com"]);
  const owner = link?.pathname.match(/^\/@([a-zA-Z0-9._]+)\/video\/(\d+)\/?$/);
  const path = owner && owner[2] === id ? "/@" + owner[1] + "/video/" + id : "/embed/v2/" + id;
  const html = await readPublic(new URL("https://www.tiktok.com" + path), signal, 4_000_000);
  const data = readPlayer(html, /<script\b[^>]*\bid=["']__UNIVERSAL_DATA_FOR_REHYDRATION__["'][^>]*>/i);
  const detail = object(object(data.__DEFAULT_SCOPE__)["webapp.video-detail"]);
  const post = object(object(detail.itemInfo).itemStruct);
  if (post.id !== id || post.privateItem || post.imagePost) return null;
  const video = object(post.video);
  const tracks = video.subtitleInfos;
  if (Array.isArray(tracks)) {
    const originals = tracks.filter(t => !t?.IsTranslation && !/translat/i.test(String(t?.Source)));
    const track = originals.find(t => /^asr$|^original$/i.test(String(t?.Source)))
      ?? originals.find(t => /^(es|spa)(-|$)/i.test(String(t?.LanguageCodeName))) ?? originals[0];
    const url = trustedUrl(track?.Url, tiktokHosts);
    if (url) {
      try {
        const vtt = await readPublic(url, signal, 2_000_000);
        const text = vtt.replace(/\r/g, "").split(/\n{2,}/).map(block => {
          const lines = block.split("\n");
          const cue = lines.findIndex(line => /^\s*(?:\d+:)?\d{2}:\d{2}[.,]\d{3}\s+-->/.test(line));
          return cue < 0 ? "" : lines.slice(cue + 1).join(" ").replace(/<[^>]*>/g, "");
        }).join(" ").replace(/\s+/g, " ").trim();
        if (text) return { text, language: typeof track.LanguageCodeName === "string" ? track.LanguageCodeName.replace(/^spa\b/i, "es").replace(/^eng\b/i, "en") : null };
      } catch {
        // Try the public video when the track expired.
      }
    }
  }
  const mediaUrl = platformMediaUrl("tiktok", video.playAddr) ?? platformMediaUrl("tiktok", video.downloadAddr);
  return mediaUrl ? { mediaUrl } : null;
}

export async function resolvePlatformTranscriptSource(item: Video): Promise<Source | null> {
  const signal = AbortSignal.timeout(15_000);
  try {
    if (item.platform === "youtube") return await youtube(item.externalId, signal);
    if (item.platform === "tiktok") return await tiktok(item, signal);
  } catch {
    // No raw responses, signed URLs or private player errors in the UI or logs.
  }
  return null;
}
