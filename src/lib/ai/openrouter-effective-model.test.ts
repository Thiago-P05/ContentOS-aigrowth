import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ContentItem } from "@/lib/types";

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
