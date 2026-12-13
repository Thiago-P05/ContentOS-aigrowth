import { readFile } from "node:fs/promises";
import { afterEach, expect, it, vi } from "vitest";
import type { ContentItem } from "@/lib/types";
import { maybeTranscribeReel } from "@/lib/reel-transcription";

const mocks = vi.hoisted(() => ({ captions: vi.fn(), save: vi.fn(), claim: vi.fn() }));
vi.mock("@/lib/clients/youtube-captions", () => ({ getYouTubeCaptions: mocks.captions }));
vi.mock("@/lib/observability/langfuse", () => ({ withLangfuseSpan: (_: unknown, fn: () => unknown) => fn() }));
vi.mock("@/lib/supabase/repository", () => ({
  getContentTextAssets: async () => [],
  claimContentTranscriptionProcessing: mocks.claim,
  upsertTextAsset: mocks.save,
  setTranscriptionState: async () => {},
}));

afterEach(() => vi.unstubAllGlobals());

it("uses the MP4 audio track once when neither official nor public captions are available", async () => {
  const externalId = "cE1WIO-R5RY";
  const item = { id: "item", externalId, connectionId: "channel", platform: "youtube",
    permalink: "https://www.youtube.com/watch?v=" + externalId, mediaUrl: null, rawPayload: {},
    transcriptionStatus: "not_applicable" } as unknown as ContentItem;
  const url = "https://video.googlevideo.com/videoplayback?sig=private";
  const player = { playabilityStatus: { status: "OK" }, videoDetails: { videoId: externalId },
    streamingData: { formats: [{ mimeType: "video/mp4", audioQuality: "AUDIO_QUALITY_MEDIUM", url }] } };
  const clip = await readFile("src/lib/ai/fixtures/tone.mp4");
  const http = vi.fn()
    .mockResolvedValueOnce(new Response("<script>var ytInitialPlayerResponse = " + JSON.stringify(player) + ";</script>"))
    .mockResolvedValueOnce(new Response(new Uint8Array(clip), { headers: { "content-type": "video/mp4" } }))
    .mockResolvedValueOnce(Response.json({ text: "Transcripción de prueba" }));
  vi.stubGlobal("fetch", http);
  mocks.captions.mockResolvedValue(null);
  mocks.claim.mockResolvedValue("lease");
  const config = { model: "openai/whisper-large-v3-turbo", apiKey: "speech" };
  const result = await maybeTranscribeReel(item, { retryFailed: true, config });
  expect(result.outcome).toBe("ready");
  expect(mocks.captions.mock.invocationCallOrder[0]).toBeLessThan(http.mock.invocationCallOrder[0]);
  expect(http.mock.calls.map(([target]) => String(target))).toEqual([
    item.permalink, url, "https://openrouter.ai/api/v1/audio/transcriptions",
  ]);
  expect(mocks.claim.mock.invocationCallOrder[0]).toBeLessThan(http.mock.invocationCallOrder[2]);
  const body = JSON.parse(http.mock.calls[2][1].body);
  expect(body.input_audio.format).toBe("m4a");
  expect(body.input_audio.data).not.toBe(clip.toString("base64"));
  expect(mocks.save).toHaveBeenCalledWith("item", "transcript", "Transcripción de prueba", "es",
    expect.objectContaining({ model: config.model, provider: "openrouter" }));
  expect(JSON.stringify(mocks.save.mock.calls)).not.toContain("sig=private");
});
