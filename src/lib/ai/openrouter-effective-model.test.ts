import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PlatformMediaUnavailable } from "../platform-transcript-source";
import type { ContentItem } from "@/lib/types";

const captions = vi.hoisted(() => vi.fn());
vi.mock("@/lib/clients/youtube-captions", () => ({ getYouTubeCaptions: captions }));
const mocks = vi.hoisted(() => ({ claim: vi.fn(), assets: vi.fn(), state: vi.fn(), upsert: vi.fn(), transcribe: vi.fn(), config: vi.fn() }));
vi.mock("@/lib/supabase/repository", () => ({
  claimContentTranscriptionProcessing: mocks.claim,
  getContentTextAssets: mocks.assets,
  setTranscriptionState: mocks.state,
  upsertTextAsset: mocks.upsert,
}));
vi.mock("@/lib/ai/analysis", () => ({ transcribeRemoteMedia: mocks.transcribe }));
vi.mock("@/lib/ai/legacy-openrouter-config", () => ({ resolveLegacyOpenRouterConfig: mocks.config }));
vi.mock("@/lib/observability/langfuse", () => ({ withLangfuseSpan: (_: unknown, fn: () => unknown) => fn() }));
import { maybeTranscribeReel } from "@/lib/reel-transcription";

const item = {
  id: "item", externalId: "external", platform: "instagram",
  mediaUrl: "https://example.test/video.mp4",
  rawPayload: { media_product_type: "REELS", media_type: "VIDEO" },
  transcriptionStatus: "pending", transcriptionUpdatedAt: null,
  transcriptionModel: null, transcriptionError: null,
} as unknown as ContentItem;

describe("effective transcription model", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.assets.mockResolvedValue([]);
    mocks.config.mockResolvedValue({ model: "vendor/chosen", apiKey: "secret" });
    mocks.claim.mockResolvedValue("claim");
    mocks.transcribe.mockResolvedValue("transcript");
  });
  afterEach(() => vi.unstubAllGlobals());
  const channelVideo = { ...item, platform: "youtube" as const, connectionId: "channel",
    externalId: "cE1WIO-R5RY", permalink: "https://www.youtube.com/watch?v=cE1WIO-R5RY" };
  it("sends tab audio only after claiming, never repeats Google or stores audio", async () => {
    const http = vi.fn().mockResolvedValue(Response.json({ text: "Texto de pestaña" }));
    vi.stubGlobal("fetch", http);
    const options = { retryFailed: true, tabAudio: Buffer.from("private-sample") };
    mocks.assets.mockResolvedValueOnce([{ sourceType: "transcript", content: "existing" }]);
    expect((await maybeTranscribeReel(channelVideo, options)).outcome).toBe("reused");
    mocks.claim.mockResolvedValueOnce(null);
    expect((await maybeTranscribeReel(channelVideo, options)).outcome).toBe("skipped");
    expect(http).not.toHaveBeenCalled();
    expect((await maybeTranscribeReel(channelVideo, options)).outcome).toBe("ready");
    expect(captions).not.toHaveBeenCalled();
    expect(mocks.transcribe).not.toHaveBeenCalled();
    expect(http).toHaveBeenCalledTimes(1);
    const { body, headers } = http.mock.calls[0][1];
    expect(headers.Authorization).toBe("Bearer secret");
    expect(JSON.parse(body)).toEqual({ model: "openai/whisper-large-v3-turbo",
      input_audio: { format: "webm", data: options.tabAudio.toString("base64") } });
    expect(mocks.upsert).toHaveBeenCalledWith("item", "transcript", "Texto de pestaña", "es", expect.anything());
    expect(JSON.stringify(mocks.upsert.mock.calls)).not.toContain(options.tabAudio.toString("base64"));
  });

  const publicVideo = { ...channelVideo, mediaUrl: null, rawPayload: { status: { privacyStatus: "public" } } };
  function geminiResponse(text: string, finish = "stop") {
    return Response.json({ choices: [{ finish_reason: finish, message: {
      content: JSON.stringify({ complete: true, transcript: text }),
    } }] });
  }

  it.each(["h-Dvg1kW17A", "cE1WIO-R5RY"])("sends only canonical public YouTube ID %s to AI Studio after a blocked player", async externalId => {
    const http = vi.fn().mockResolvedValueOnce(new Response("", { status: 429 }))
      .mockResolvedValueOnce(geminiResponse("Texto literal"));
    vi.stubGlobal("fetch", http);
    const video = { ...publicVideo, externalId, permalink: "https://evil.example/private" };
    expect((await maybeTranscribeReel(video, { retryFailed: true })).outcome).toBe("ready");
    expect(http).toHaveBeenCalledTimes(2);
    const [url, request] = http.mock.calls[1];
    expect(url).toBe("https://openrouter.ai/api/v1/chat/completions");
    expect(request.headers.Authorization).toBe("Bearer secret");
    const body = JSON.parse(request.body);
    expect(body.provider).toEqual({ only: ["google-ai-studio"], allow_fallbacks: false });
    expect(body.messages[1].content[1].video_url.url).toBe("https://www.youtube.com/watch?v=" + externalId);
    expect(mocks.upsert).toHaveBeenCalledWith("item", "transcript", "Texto literal", "es",
      expect.objectContaining({ model: "google/gemini-3.5-flash-lite" }));
  });

  it("does not submit private, unlisted or mismatched content, sync jobs or lost claims", async () => {
    const http = vi.fn().mockImplementation(async () => new Response("blocked"));
    vi.stubGlobal("fetch", http);
    for (const privacyStatus of ["private", "unlisted"]) {
      await maybeTranscribeReel({ ...publicVideo, rawPayload: { status: { privacyStatus } } }, { retryFailed: true });
    }
    await maybeTranscribeReel({ ...publicVideo, rawPayload: { ...publicVideo.rawPayload, id: "other" } }, { retryFailed: true });
    await maybeTranscribeReel(publicVideo);
    expect(mocks.claim).not.toHaveBeenCalled();
    mocks.claim.mockResolvedValueOnce(null);
    expect((await maybeTranscribeReel(publicVideo, { retryFailed: true })).outcome).toBe("skipped");
    expect(http.mock.calls.every(([url]) => String(url).startsWith("https://www.youtube.com/"))).toBe(true);
  });

  it("only switches to Gemini before a paid request, never on provider errors", async () => {
    const http = vi.fn().mockResolvedValueOnce(geminiResponse("Audio"));
    vi.stubGlobal("fetch", http);
    const video = { ...publicVideo, mediaUrl: "https://media.example/file" };
    mocks.transcribe.mockRejectedValueOnce(new PlatformMediaUnavailable()).mockRejectedValueOnce(new Error("402"));
    expect((await maybeTranscribeReel(video, { retryFailed: true })).outcome).toBe("ready");
    expect((await maybeTranscribeReel(video, { retryFailed: true })).outcome).toBe("failed");
    expect(http).toHaveBeenCalledOnce();
  });

  it("rejects empty or partial replies and suppresses provider bodies", async () => {
    for (const response of [geminiResponse(" "), geminiResponse("partial", "length"), new Response("private", { status: 403 })]) {
      const http = vi.fn().mockResolvedValueOnce(new Response("blocked")).mockResolvedValueOnce(response);
      vi.stubGlobal("fetch", http);
      const result = await maybeTranscribeReel(publicVideo, { retryFailed: true });
      expect(result.youtubeUrlFailure).toBeDefined();
      expect(result.error).not.toContain("private");
      expect(http).toHaveBeenCalledTimes(2);
    }
    expect(mocks.upsert).not.toHaveBeenCalled();
  });

  it("prefers official captions even when a playable file exists", async () => {
    captions.mockResolvedValue({ text: "Texto oficial", language: "es" });
    const http = vi.fn();
    vi.stubGlobal("fetch", http);
    expect((await maybeTranscribeReel(channelVideo, { retryFailed: true })).outcome).toBe("ready");
    expect(captions).toHaveBeenCalledWith(channelVideo, expect.any(Object));
    expect(mocks.upsert).toHaveBeenCalledWith("item", "transcript", "Texto oficial", "es", expect.objectContaining({ provider: "youtube" }));
    expect(mocks.config).not.toHaveBeenCalled();
    expect(http).not.toHaveBeenCalled();
    expect(mocks.transcribe).not.toHaveBeenCalled();
  });
  it("uses the configured speech model once if the API returns blank text", async () => {
    captions.mockResolvedValue({ text: "  ", language: "es" });
    expect((await maybeTranscribeReel(channelVideo, { retryFailed: true })).outcome).toBe("ready");
    expect(captions.mock.invocationCallOrder[0]).toBeLessThan(mocks.transcribe.mock.invocationCallOrder[0]);
    expect(mocks.transcribe).toHaveBeenCalledWith(channelVideo.mediaUrl, expect.anything(), true);
    expect(mocks.transcribe).toHaveBeenCalledOnce();
  });
  it("finds the audio stream when Google has no captions and no stored file", async () => {
    captions.mockResolvedValue(null);
    const url = "https://media.googlevideo.com/videoplayback?token=secret";
    const player = { playabilityStatus: { status: "OK" }, videoDetails: { videoId: channelVideo.externalId },
      streamingData: { adaptiveFormats: [{ mimeType: "audio/mp4", url }] } };
    const http = vi.fn().mockResolvedValue(new Response("<script>var ytInitialPlayerResponse = " + JSON.stringify(player) + ";</script>"));
    vi.stubGlobal("fetch", http);
    expect((await maybeTranscribeReel({ ...channelVideo, mediaUrl: null }, { retryFailed: true })).outcome).toBe("ready");
    expect(captions.mock.invocationCallOrder[0]).toBeLessThan(http.mock.invocationCallOrder[0]);
    expect(mocks.transcribe).toHaveBeenCalledWith(url, expect.anything(), true);
    expect(mocks.transcribe).toHaveBeenCalledOnce();
    expect(JSON.stringify(mocks.upsert.mock.calls)).not.toContain("token=secret");
  });
  it("avoids Google quota and speech charges for sync and existing text", async () => {
    await maybeTranscribeReel(channelVideo);
    mocks.assets.mockResolvedValue([{ sourceType: "transcript", content: "texto" }]);
    expect((await maybeTranscribeReel(channelVideo, { retryFailed: true })).outcome).toBe("reused");
    expect(captions).not.toHaveBeenCalled();
    expect(mocks.transcribe).not.toHaveBeenCalled();
  });
  it("does not add paid sync work and reuses saved text even without a direct media URL", async () => {
    const video = { ...item, platform: "youtube" as const, externalId: "M7lc1UVf-VE", permalink: "https://www.youtube.com/watch?v=M7lc1UVf-VE", mediaUrl: null };
    const http = vi.fn();
    vi.stubGlobal("fetch", http);
    expect((await maybeTranscribeReel(video)).attempted).toBe(false);
    mocks.assets.mockResolvedValueOnce([{ sourceType: "transcript", content: "guardado" }]);
    expect((await maybeTranscribeReel(video, { retryFailed: true })).outcome).toBe("reused");
    expect(http).not.toHaveBeenCalled();
    expect(mocks.config).not.toHaveBeenCalled();
    expect(mocks.transcribe).not.toHaveBeenCalled();
  });
  it("does not send a share page or description to the provider on a blocked public player", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("login")));
    const video = { ...item, platform: "youtube" as const, externalId: "M7lc1UVf-VE", permalink: "https://www.youtube.com/watch?v=M7lc1UVf-VE", mediaUrl: null };
    expect(await maybeTranscribeReel(video, { retryFailed: true })).toMatchObject({ attempted: false, sourceUnavailable: true });
    expect(mocks.claim).not.toHaveBeenCalled();
    expect(mocks.transcribe).not.toHaveBeenCalled();
  });
  it("imports real timed captions without using credentials or generating text", async () => {
    const id = "M7lc1UVf-VE";
    const baseUrl = "https://www.youtube.com/api/timedtext?v=" + id;
    const player = { playabilityStatus: { status: "OK" }, videoDetails: { videoId: id },
      captions: { playerCaptionsTracklistRenderer: { captionTracks: [{ languageCode: "es", baseUrl }] } } };
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(new Response("<script>var ytInitialPlayerResponse = " + JSON.stringify(player) + ";</script>"))
      .mockResolvedValueOnce(Response.json({ events: [{ segs: [{ utf8: "Solo audio" }] }] })));
    const video = { ...item, platform: "youtube" as const, externalId: id, permalink: "https://youtube.com/watch?v=" + id, mediaUrl: null };
    expect((await maybeTranscribeReel(video, { retryFailed: true })).outcome).toBe("ready");
    expect(mocks.upsert).toHaveBeenCalledWith(item.id, "transcript", "Solo audio", "es", expect.objectContaining({ provider: "youtube" }));
    expect(mocks.config).not.toHaveBeenCalled();
    expect(mocks.transcribe).not.toHaveBeenCalled();
  });
  it("resolves a TikTok player URL before calling the inline transport", async () => {
    const id = "6718335390845095173";
    const playAddr = "https://v16-webapp-prime.tiktok.com/video/a.mp4";
    const data = { __DEFAULT_SCOPE__: { "webapp.video-detail": { itemInfo: { itemStruct: { id, video: { playAddr } } } } } };
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response('<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__">' + JSON.stringify(data) + "</script>")));
    const video = { ...item, platform: "tiktok" as const, externalId: id, permalink: "https://www.tiktok.com/@owner/video/" + id, mediaUrl: null };
    expect((await maybeTranscribeReel(video, { retryFailed: true })).outcome).toBe("ready");
    expect(mocks.transcribe).toHaveBeenCalledWith(playAddr, expect.objectContaining({ model: "vendor/chosen" }), true);
    expect(JSON.stringify(mocks.upsert.mock.calls)).not.toContain(playAddr);
  });
  it("reuses an approved link without persisting ready or making a paid call", async () => {
    mocks.assets.mockResolvedValue([{ sourceType: "transcript", content: "Vinculada", rawPayload: { linkedFromId: "source" } }]);
    for (const retryFailed of [false, true]) {
      expect((await maybeTranscribeReel(item, { retryFailed })).outcome).toBe("reused");
    }
    expect(mocks.state).not.toHaveBeenCalled();
    expect(mocks.claim).not.toHaveBeenCalled();
    expect(mocks.transcribe).not.toHaveBeenCalled();
  });
  it("passes the selected model into the request, claim and both persisted records", async () => {
    expect((await maybeTranscribeReel(item)).outcome).toBe("ready");
    expect(mocks.claim).toHaveBeenCalledWith("item", expect.objectContaining({ model: "vendor/chosen" }));
    expect(mocks.transcribe).toHaveBeenCalledWith(item.mediaUrl, { model: "vendor/chosen", apiKey: "secret" });
    expect(mocks.upsert).toHaveBeenCalledWith("item", "transcript", "transcript", "es", expect.objectContaining({ model: "vendor/chosen" }));
    expect(mocks.state).toHaveBeenCalledWith("item", expect.objectContaining({ transcriptionModel: "vendor/chosen" }));
    expect(JSON.stringify(mocks.upsert.mock.calls)).not.toContain("secret");
  });
  it("retries an interrupted storage write without repeating the paid request", async () => {
    mocks.upsert.mockRejectedValueOnce(new Error("database private")).mockResolvedValueOnce(undefined);
    expect((await maybeTranscribeReel(item)).outcome).toBe("ready");
    expect(mocks.upsert).toHaveBeenCalledTimes(2);
    expect(mocks.transcribe).toHaveBeenCalledOnce();
  });
  it("sanitizes permanent write errors and warns about cost", async () => {
    mocks.upsert.mockRejectedValue(new Error("database private"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const result = await maybeTranscribeReel(item);
      expect(result.outcome).toBe("failed");
      expect(result.error).toContain("créditos");
      expect(JSON.stringify(mocks.state.mock.calls)).not.toContain("database private");
      expect(mocks.transcribe).toHaveBeenCalledOnce();
    } finally {
      warn.mockRestore();
    }
  });
  it("does not claim or persist a failed attempt if configuration fails", async () => {
    mocks.config.mockRejectedValue(new Error("Workspace configuration unavailable"));
    await expect(maybeTranscribeReel(item)).rejects.toThrow("Workspace configuration unavailable");
    expect(mocks.claim).not.toHaveBeenCalled();
    expect(mocks.state).not.toHaveBeenCalled();
  });
  it("does not load configuration or call OpenRouter for reused or cooling-down items", async () => {
    mocks.assets.mockResolvedValueOnce([{ sourceType: "transcript", content: "existing" }]);
    expect((await maybeTranscribeReel(item)).outcome).toBe("reused");
    mocks.assets.mockResolvedValueOnce([]);
    expect((await maybeTranscribeReel({ ...item, transcriptionStatus: "failed", transcriptionUpdatedAt: new Date().toISOString() })).outcome).toBe("skipped");
    expect(mocks.config).not.toHaveBeenCalled();
    expect(mocks.transcribe).not.toHaveBeenCalled();
  });
});
