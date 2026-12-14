import { afterEach, expect, it, vi } from "vitest";
import { isVideoEligibleForTranscript } from "./content-media";
import { platformMediaUrl, resolvePlatformTranscriptSource } from "./platform-transcript-source";

const externalId = "M7lc1UVf-VE";
const youtube = { platform: "youtube" as const, externalId, rawPayload: {}, permalink: "https://www.youtube.com/watch?v=" + externalId };
const tiktok = { platform: "tiktok" as const, externalId: "6718335390845095173", rawPayload: {},
  permalink: "https://www.tiktok.com/@creator/video/6718335390845095173?tracking=private" };
function watch(player: Record<string, unknown>) {
  return new Response("<script>var ytInitialPlayerResponse = " + JSON.stringify({
    playabilityStatus: { status: "OK" }, videoDetails: { videoId: externalId }, ...player,
  }) + ";var extra = 1;</script>");
}

afterEach(() => vi.unstubAllGlobals());

it("accepts both public links, never a photo carousel", () => {
  for (const item of [youtube, tiktok]) expect(isVideoEligibleForTranscript({ ...item, mediaUrl: null })).toBe(true);
  expect(isVideoEligibleForTranscript({ ...tiktok, mediaUrl: null, rawPayload: { media_type: 2 } })).toBe(false);
});

it("reads a public timed text track for the correct video, never the description", async () => {
  const baseUrl = "https://www.youtube.com/api/timedtext?v=" + externalId;
  const http = vi.fn().mockResolvedValueOnce(watch({
    captions: { playerCaptionsTracklistRenderer: { captionTracks: [{ languageCode: "es", baseUrl }] } },
  })).mockResolvedValueOnce(Response.json({ events: [{ segs: [{ utf8: "Texto" }, { utf8: " real" }] }] }));
  vi.stubGlobal("fetch", http);
  expect(await resolvePlatformTranscriptSource(youtube)).toEqual({ text: "Texto real", language: "es" });
  expect(http.mock.calls[1][0].searchParams.get("fmt")).toBe("json3");
});

it("can use a public audio track, but never a silent video or a mismatched player", async () => {
  const url = "https://media.googlevideo.com/videoplayback?token=x";
  const streamingData = { adaptiveFormats: [{ mimeType: "video/mp4", url: url + "wrong" }, { mimeType: "audio/mp4", contentLength: "30000000", url: url + "large" }, { mimeType: "audio/mp4", url }] };
  const http = vi.fn().mockResolvedValueOnce(watch({ streamingData }))
    .mockResolvedValueOnce(watch({ streamingData, videoDetails: { videoId: "another" } }));
  vi.stubGlobal("fetch", http);
  expect(await resolvePlatformTranscriptSource(youtube)).toEqual({ mediaUrl: url });
  expect(await resolvePlatformTranscriptSource(youtube)).toBeNull();
});

it("resolves only the requested TikTok video and does not follow redirects", async () => {
  const playAddr = "https://v16-webapp-prime.tiktok.com/video/a.mp4";
  const data = { __DEFAULT_SCOPE__: { "webapp.video-detail": { itemInfo: { itemStruct: {
    id: tiktok.externalId, video: { playAddr },
  } } } } };
  const http = vi.fn().mockResolvedValueOnce(new Response('<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application/json">' + JSON.stringify(data) + "</script>"));
  vi.stubGlobal("fetch", http);
  expect(await resolvePlatformTranscriptSource(tiktok)).toEqual({ mediaUrl: playAddr });
  expect(http.mock.calls[0][0].href).toBe(tiktok.permalink.split("?")[0]);
  expect(http.mock.calls[0][1]).toMatchObject({ redirect: "error", credentials: "omit" });
});

function tiktokPlayer(video: Record<string, unknown>, post: Record<string, unknown> = {}) {
  const data = { __DEFAULT_SCOPE__: { "webapp.video-detail": { itemInfo: { itemStruct: { ...post, id: tiktok.externalId, video } } } } };
  return new Response('<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__">' + JSON.stringify(data) + "</script>");
}

it("reads the alternate TikTok caption list before downloading video", async () => {
  const http = vi.fn().mockResolvedValueOnce(tiktokPlayer({ claInfo: { captionInfos: [
    { captionUrl: "https://video.tiktokcdn.com/track.vtt", language: "spa-ES" },
  ] } })).mockResolvedValueOnce(new Response("WEBVTT\n\n00:00:00.000 --> 00:00:01.000\nContenido hablado"));
  vi.stubGlobal("fetch", http);
  expect(await resolvePlatformTranscriptSource(tiktok)).toEqual({ text: "Contenido hablado", language: "es-ES" });
});

it("deduplicates TikTok variants and skips oversized or untrusted files", async () => {
  const mediaUrl = "https://v16-webapp-prime.tiktok.com/video/a";
  const other = "https://v19-webapp-prime.tiktok.com/video/b";
  const http = vi.fn().mockResolvedValueOnce(tiktokPlayer({ playAddr: mediaUrl,
    PlayAddrStruct: { UrlList: [mediaUrl, "https://untrusted.example/video", other] },
    bitrateInfo: [{ PlayAddr: { DataSize: 90000000, UrlList: ["https://video.tiktokcdn.com/big.mp4"] } }],
  }));
  vi.stubGlobal("fetch", http);
  expect(await resolvePlatformTranscriptSource(tiktok)).toEqual({ mediaUrl, alternatives: [other] });
});

it("rejects untrusted destinations, redirects, login pages and malformed responses", async () => {
  expect(platformMediaUrl("tiktok", "https://tiktokcdn.com.other.test/video.mp4")).toBeNull();
  expect(platformMediaUrl("youtube", "https://www.youtube.com/watch?v=abc")).toBeNull();
  const http = vi.fn().mockResolvedValueOnce(new Response(null, { status: 302 }))
    .mockResolvedValueOnce(new Response("login"));
  vi.stubGlobal("fetch", http);
  expect(await resolvePlatformTranscriptSource(youtube)).toBeNull();
  expect(await resolvePlatformTranscriptSource(tiktok)).toBeNull();
});

it("uses full original TikTok audio before blocked video URLs, never a different soundtrack", async () => {
  const playAddr = "https://v16-webapp-prime.tiktok.com/video/a";
  const playUrl = "https://v77.tiktokcdn.com/audio.mp3";
  const author = { uniqueId: "creator" };
  const music = { playUrl, original: true, private: false, authorName: "creator", duration: 137 };
  const http = vi.fn();
  vi.stubGlobal("fetch", http);
  const video = { duration: 137, playAddr };
  http.mockResolvedValueOnce(tiktokPlayer(video, { author, music }));
  expect(await resolvePlatformTranscriptSource(tiktok)).toEqual({ mediaUrl: playUrl, alternatives: [playAddr] });
  for (const invalid of [{ original: false }, { private: true }, { isCopyrighted: true },
    { authorName: "other" }, { duration: 60 }, { playUrl: "https://evil.example/audio.mp3" }]) {
    http.mockResolvedValueOnce(tiktokPlayer(video, { author, music: { ...music, ...invalid } }));
    expect(await resolvePlatformTranscriptSource(tiktok)).toEqual({ mediaUrl: playAddr });
  }
});
