import { beforeEach, describe, expect, it, vi } from "vitest";
import { PlatformMediaUnavailable } from "@/lib/platform-transcript-source";
import { maybeTranscribeReel } from "@/lib/reel-transcription";
import type { ContentItem } from "@/lib/types";

const mocks = vi.hoisted(() => ({
  getContentTextAssets: vi.fn(),
  claimContentTranscriptionProcessing: vi.fn(),
  setTranscriptionState: vi.fn(),
  upsertTextAsset: vi.fn(),
  transcribeRemoteMedia: vi.fn(),
  getYouTubeCaptions: vi.fn(),
  resolvePlatformTranscriptSource: vi.fn(),
  transcribeYouTubeUrl: vi.fn(),
  transcribeTabAudio: vi.fn(),
}));

vi.mock("@/lib/clients/youtube-captions", () => ({ getYouTubeCaptions: mocks.getYouTubeCaptions }));
vi.mock("@/lib/platform-transcript-source", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/platform-transcript-source")>(),
  resolvePlatformTranscriptSource: mocks.resolvePlatformTranscriptSource,
}));
vi.mock("@/lib/ai/youtube-url", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/ai/youtube-url")>(),
  transcribeYouTubeUrl: mocks.transcribeYouTubeUrl,
}));
vi.mock("@/lib/ai/whisper", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/ai/whisper")>(),
  transcribeTabAudio: mocks.transcribeTabAudio,
}));
vi.mock("@/lib/ai/analysis", () => ({
  transcribeRemoteMedia: mocks.transcribeRemoteMedia,
}));
vi.mock("@/lib/observability/langfuse", () => ({
  withLangfuseSpan: (_: unknown, run: () => unknown) => run(),
}));
vi.mock("@/lib/supabase/repository", () => ({
  claimContentTranscriptionProcessing: mocks.claimContentTranscriptionProcessing,
  getContentTextAssets: mocks.getContentTextAssets,
  setTranscriptionState: mocks.setTranscriptionState,
  upsertTextAsset: mocks.upsertTextAsset,
}));

const config = { model: "vendor/transcription", apiKey: "transcription-key", explicitModel: true };

function item(overrides: Partial<ContentItem> = {}): ContentItem {
  return {
    id: "content-1",
    platform: "youtube",
    connectionId: "yt-1",
    externalId: "abcdefghijk",
    publishedAt: "2026-03-10T12:00:00.000Z",
    title: "Title",
    description: null,
    caption: null,
    durationSeconds: 120,
    permalink: "https://www.youtube.com/watch?v=video-1",
    thumbnailUrl: null,
    mediaUrl: "https://media.example/video-1.mp4",
    status: "published",
    analysisStatus: "pending",
    analysisInputText: null,
    analysisProcessingStartedAt: null,
    transcriptionStatus: "pending",
    transcriptionModel: null,
    transcriptionError: null,
    transcriptionUpdatedAt: null,
    rawPayload: { status: { privacyStatus: "public" } },
    createdAt: "2026-03-10T12:00:00.000Z",
    updatedAt: "2026-03-10T12:00:00.000Z",
    ...overrides,
  };
}

describe("maybeTranscribeReel runtime rules", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getContentTextAssets.mockResolvedValue([]);
    mocks.claimContentTranscriptionProcessing.mockResolvedValue("claim-token");
    mocks.transcribeRemoteMedia.mockResolvedValue("Transcripcion lista");
    mocks.setTranscriptionState.mockResolvedValue(true);
    mocks.upsertTextAsset.mockResolvedValue(undefined);
    mocks.getYouTubeCaptions.mockResolvedValue(null);
    mocks.resolvePlatformTranscriptSource.mockResolvedValue(null);
    mocks.transcribeYouTubeUrl.mockResolvedValue("Texto de Gemini");
  });

  const paid = () => [mocks.transcribeRemoteMedia, mocks.transcribeYouTubeUrl, mocks.transcribeTabAudio]
    .reduce((total, mock) => total + mock.mock.calls.length, 0);

  it("usa los subtitulos oficiales en automatico sin llamar a ningun proveedor pago", async () => {
    mocks.getYouTubeCaptions.mockResolvedValue({ text: "Subtitulos oficiales", language: "es" });

    const result = await maybeTranscribeReel(item({ mediaUrl: null }), { automatic: true, config });

    expect(result).toMatchObject({ eligible: true, attempted: true, outcome: "ready" });
    expect(paid()).toBe(0);
    expect(mocks.upsertTextAsset).toHaveBeenCalledWith("content-1", "transcript", "Subtitulos oficiales", "es", expect.anything());
  });

  it("en automatico llega a Gemini por URL publica para un video de hasta 5 minutos", async () => {
    const result = await maybeTranscribeReel(item({ mediaUrl: null, durationSeconds: 300 }), { automatic: true, config });

    expect(result).toMatchObject({ eligible: true, attempted: true, outcome: "ready" });
    expect(mocks.transcribeYouTubeUrl).toHaveBeenCalledExactlyOnceWith("abcdefghijk", expect.anything());
    expect(paid()).toBe(1);
    expect(mocks.setTranscriptionState).toHaveBeenLastCalledWith("content-1", expect.objectContaining({
      transcriptionStatus: "ready",
      expectedProcessingUpdatedAt: "claim-token",
    }));
  });

  it("la transcripcion manual de un video largo sigue disponible", async () => {
    const result = await maybeTranscribeReel(item({ mediaUrl: null, durationSeconds: 3600 }), { retryFailed: true, config });

    expect(result).toMatchObject({ attempted: true, outcome: "ready" });
    expect(mocks.transcribeYouTubeUrl).toHaveBeenCalledTimes(1);
  });

  const capped = { status: { privacyStatus: "public" }, transcriptionAttempts: 5 };

  it("tras 5 intentos fallidos no vuelve a gastar en automatico", async () => {
    const result = await maybeTranscribeReel(item({
      rawPayload: capped,
      transcriptionStatus: "failed",
      transcriptionUpdatedAt: "2026-01-01T00:00:00.000Z",
    }), { automatic: true, config });

    expect(result).toMatchObject({ attempted: false, outcome: "skipped" });
    expect(mocks.claimContentTranscriptionProcessing).not.toHaveBeenCalled();
    expect(mocks.setTranscriptionState).not.toHaveBeenCalled();
    expect(paid()).toBe(0);
  });

  it("un video que siempre se corta se cierra como fallido sin volver a pagar", async () => {
    const result = await maybeTranscribeReel(item({
      rawPayload: capped,
      transcriptionStatus: "processing",
      transcriptionUpdatedAt: "2026-01-01T00:00:00.000Z",
    }), { automatic: true, config });

    expect(result).toMatchObject({ attempted: false, outcome: "skipped" });
    expect(paid()).toBe(0);
    expect(mocks.setTranscriptionState).toHaveBeenCalledExactlyOnceWith("content-1", expect.objectContaining({
      transcriptionStatus: "failed",
      expected: { status: "processing", updatedAt: "2026-01-01T00:00:00.000Z" },
    }));
  });

  it("el boton manual sigue disponible con el tope alcanzado, no suma intentos y el exito limpia el contador", async () => {
    const result = await maybeTranscribeReel(item({
      mediaUrl: null,
      rawPayload: capped,
      transcriptionStatus: "failed",
    }), { retryFailed: true, config });

    expect(result).toMatchObject({ attempted: true, outcome: "ready" });
    expect(mocks.claimContentTranscriptionProcessing.mock.calls[0][1]).not.toHaveProperty("countAttempt");
    expect(mocks.setTranscriptionState).toHaveBeenLastCalledWith("content-1", expect.objectContaining({
      transcriptionStatus: "ready",
      automaticAttempts: 0,
    }));
  });

  it("devuelve el intento cuando no se llego a contactar al proveedor pago", async () => {
    mocks.transcribeRemoteMedia.mockRejectedValue(new PlatformMediaUnavailable());

    await maybeTranscribeReel(item({
      platform: "tiktok",
      mediaUrl: "https://media.example/v.mp4",
      rawPayload: { transcriptionAttempts: 2 },
    }), { automatic: true, config });

    expect(mocks.setTranscriptionState).toHaveBeenLastCalledWith("content-1", expect.objectContaining({
      transcriptionStatus: "failed",
      automaticAttempts: 2,
    }));
  });

  it("sin la opcion explicita no gasta en YouTube", async () => {
    const result = await maybeTranscribeReel(item(), { config });

    expect(result).toMatchObject({ attempted: false, outcome: "not_applicable" });
    expect(mocks.claimContentTranscriptionProcessing).not.toHaveBeenCalled();
    expect(paid()).toBe(0);
  });

  it.each([
    ["privado", item({ rawPayload: { status: { privacyStatus: "private" } } })],
    ["no listado", item({ rawPayload: { status: { privacyStatus: "unlisted" } } })],
    ["privacidad desconocida", item({ rawPayload: {} })],
    ["duracion desconocida", item({ durationSeconds: null })],
    ["mas de 5 minutos", item({ durationSeconds: 301 })],
  ])("no intenta ni escribe nada en automatico para YouTube %s", async (_label, candidate) => {
    const result = await maybeTranscribeReel(candidate, { automatic: true, config });

    expect(result).toMatchObject({ eligible: false, attempted: false, outcome: "not_applicable" });
    expect(mocks.claimContentTranscriptionProcessing).not.toHaveBeenCalled();
    expect(mocks.setTranscriptionState).not.toHaveBeenCalled();
    expect(paid()).toBe(0);
  });

  it("nunca usa audio de pestana en automatico", async () => {
    await maybeTranscribeReel(item({ mediaUrl: null }), {
      automatic: true, retryFailed: true, tabAudio: Buffer.from("audio"), config,
    });

    expect(mocks.transcribeTabAudio).not.toHaveBeenCalled();
  });

  it("registra la falta de fuente con cooldown y solo sobre el estado leido", async () => {
    const tiktok = item({ platform: "tiktok", mediaUrl: null, rawPayload: {}, permalink: "https://www.tiktok.com/@a/video/1" });

    const result = await maybeTranscribeReel(tiktok, { automatic: true, config });

    expect(result).toMatchObject({ outcome: "failed", sourceUnavailable: true });
    expect(paid()).toBe(0);
    expect(mocks.setTranscriptionState).toHaveBeenCalledExactlyOnceWith("content-1", expect.objectContaining({
      transcriptionStatus: "failed",
      expected: { status: "pending", updatedAt: null },
    }));
  });

  it.each([
    ["fallido hace mas de 24h", "failed" as const, 25 * 60],
    ["processing con lease vencido", "processing" as const, 16],
  ])("reintenta automaticamente un %s", async (_label, transcriptionStatus, minutesAgo) => {
    const transcriptionUpdatedAt = new Date(Date.now() - minutesAgo * 60 * 1000).toISOString();

    const result = await maybeTranscribeReel(item({ transcriptionStatus, transcriptionUpdatedAt }), { automatic: true, config });

    expect(result).toMatchObject({ attempted: true, outcome: "ready" });
    expect(mocks.claimContentTranscriptionProcessing).toHaveBeenCalledWith("content-1", {
      status: transcriptionStatus,
      updatedAt: transcriptionUpdatedAt,
      model: expect.any(String),
      countAttempt: true,
    });
  });

  it("reutiliza un transcript existente sin reclamar ni llamar al proveedor", async () => {
    mocks.getContentTextAssets.mockResolvedValue([
      { sourceType: "transcript", content: "texto previo", rawPayload: { model: "previous" }, updatedAt: "2026-03-11T00:00:00.000Z" },
    ]);

    const result = await maybeTranscribeReel(item({ transcriptionStatus: "failed", transcriptionError: "old" }), { automatic: true, config });

    expect(result).toMatchObject({ eligible: true, attempted: false, outcome: "reused" });
    expect(mocks.claimContentTranscriptionProcessing).not.toHaveBeenCalled();
    expect(mocks.transcribeRemoteMedia).not.toHaveBeenCalled();
  });

  it("respeta el cooldown de 24h para fallidos recientes", async () => {
    const recent = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const result = await maybeTranscribeReel(
      item({ transcriptionStatus: "failed", transcriptionUpdatedAt: recent }),
      { automatic: true, config },
    );

    expect(result).toMatchObject({ eligible: true, attempted: false, outcome: "skipped" });
    expect(mocks.claimContentTranscriptionProcessing).not.toHaveBeenCalled();
    expect(mocks.transcribeRemoteMedia).not.toHaveBeenCalled();
  });

  it("no duplica trabajo si otro worker gano el claim", async () => {
    mocks.claimContentTranscriptionProcessing.mockResolvedValueOnce(null);

    const result = await maybeTranscribeReel(item(), { automatic: true, config });

    expect(result).toMatchObject({ eligible: true, attempted: false, outcome: "skipped" });
    expect(mocks.transcribeRemoteMedia).not.toHaveBeenCalled();
    expect(mocks.upsertTextAsset).not.toHaveBeenCalled();
  });

  it("resuelve la configuracion con el dominio transcription, no analysis", async () => {
    const resolveConfig = vi.fn().mockResolvedValue(config);
    const instagram = item({
      platform: "instagram",
      mediaUrl: "https://cdn.test/reel.mp4",
      permalink: null,
      rawPayload: { media_product_type: "REELS" },
      durationSeconds: 30,
    });

    const result = await maybeTranscribeReel(instagram, { resolveConfig });

    expect(result.outcome).toBe("ready");
    expect(resolveConfig).toHaveBeenCalledExactlyOnceWith("transcription");
  });
});
