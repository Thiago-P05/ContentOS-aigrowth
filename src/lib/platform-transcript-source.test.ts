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
  const streamingData = { adaptiveFormats: [{ mimeType: "video/mp4", url: url + "wrong" }, { mimeType: "audio/mp4", url }] };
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

it("rejects untrusted destinations, redirects, login pages and malformed responses", async () => {
  expect(platformMediaUrl("tiktok", "https://tiktokcdn.com.other.test/video.mp4")).toBeNull();
  expect(platformMediaUrl("youtube", "https://www.youtube.com/watch?v=abc")).toBeNull();
  const http = vi.fn().mockResolvedValueOnce(new Response(null, { status: 302 }))
    .mockResolvedValueOnce(new Response("login"));
  vi.stubGlobal("fetch", http);
  expect(await resolvePlatformTranscriptSource(youtube)).toBeNull();
  expect(await resolvePlatformTranscriptSource(tiktok)).toBeNull();
});
