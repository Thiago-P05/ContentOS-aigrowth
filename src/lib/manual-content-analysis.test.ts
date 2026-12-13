import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ContentItem } from "@/lib/types";

const { analyzeMock, claimMock, setAnalysisStateMock, transcribeMock, configMock } = vi.hoisted(() => ({
  analyzeMock: vi.fn(),
  claimMock: vi.fn(),
  setAnalysisStateMock: vi.fn(),
  transcribeMock: vi.fn(),
  configMock: vi.fn(),
}));
vi.mock("@/lib/ai/legacy-openrouter-config", () => ({ createLegacyOpenRouterConfigResolver: () => configMock }));

vi.mock("@/lib/content-analysis-agent", () => ({
  claimContentAnalysisItem: claimMock,
  maybeAnalyzeContentItem: analyzeMock,
}));

vi.mock("@/lib/reel-transcription", () => ({
  maybeTranscribeReel: transcribeMock,
}));

vi.mock("@/lib/supabase/repository", () => ({
  setAnalysisState: setAnalysisStateMock,
}));

import {
  runManualContentAnalysis,
  runManualContentTranscription,
} from "@/lib/manual-content-analysis";

const item = {
  id: "content-1",
  platform: "instagram",
  connectionId: "connection-1",
  externalId: "external-1",
  mediaUrl: "https://example.com/reel.mp4",
  analysisStatus: "pending",
  transcriptionStatus: "failed",
  rawPayload: { media_product_type: "REELS" },
} as unknown as ContentItem;

describe("runManualContentAnalysis", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    configMock.mockImplementation(async (agent: string) => ({ model: `model/${agent}` }));
    claimMock.mockResolvedValue("2026-07-25T00:00:00.000Z");
    setAnalysisStateMock.mockResolvedValue(true);
    transcribeMock.mockResolvedValue({
      eligible: true,
      attempted: true,
      durationMs: 10,
      outcome: "ready",
    });
    analyzeMock.mockResolvedValue({
      attempted: true,
      durationMs: 20,
      outcome: "ready",
    });
  });

  it("analiza sin invocar la transcripcion", async () => {
    const result = await runManualContentAnalysis(item);

    expect(result).toEqual({
      claimed: true,
      analysis: { attempted: true, durationMs: 20, outcome: "ready" },
    });
    expect(claimMock).toHaveBeenCalledWith(item);
    expect(analyzeMock).toHaveBeenCalledWith(item, {
      retryFailed: true,
      claimToken: "2026-07-25T00:00:00.000Z",
      resolveConfig: configMock,
    });
    expect(transcribeMock).not.toHaveBeenCalled();
  });

  it("no inicia trabajo pago cuando otro proceso obtuvo el claim", async () => {
    claimMock.mockResolvedValue(false);

    const result = await runManualContentAnalysis(item);

    expect(result).toEqual({ claimed: false });
    expect(analyzeMock).not.toHaveBeenCalled();
    expect(transcribeMock).not.toHaveBeenCalled();
  });

  it("libera el analisis y propaga el error cuando la ejecucion falla", async () => {
    analyzeMock.mockRejectedValue(new Error("Workspace configuration unavailable"));

    await expect(runManualContentAnalysis(item)).rejects.toThrow("Workspace configuration unavailable");
    expect(setAnalysisStateMock).toHaveBeenCalledWith(item.id, {
      analysisStatus: "pending",
      expectedProcessingStartedAt: "2026-07-25T00:00:00.000Z",
    });
  });
});

describe("runManualContentTranscription", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    configMock.mockImplementation(async (agent: string) => ({ model: `model/${agent}` }));
    transcribeMock.mockResolvedValue({
      eligible: true,
      attempted: true,
      durationMs: 10,
      outcome: "ready",
    });
  });

  it("transcribe sin analizar ni exigir estado de analisis", async () => {
    const alreadyAnalyzed = { ...item, analysisStatus: "ready" } as ContentItem;

    const result = await runManualContentTranscription(alreadyAnalyzed);

    expect(result).toEqual({ eligible: true, attempted: true, durationMs: 10, outcome: "ready" });
    expect(transcribeMock).toHaveBeenCalledWith(alreadyAnalyzed, {
      retryFailed: true,
      resolveConfig: configMock,
    });
    expect(claimMock).not.toHaveBeenCalled();
    expect(analyzeMock).not.toHaveBeenCalled();
  });

  it("propaga outcomes sin pagar dos veces", async () => {
    transcribeMock.mockResolvedValue({
      eligible: true,
      attempted: false,
      durationMs: 0,
      outcome: "reused",
    });

    const result = await runManualContentTranscription(item);

    expect(result.outcome).toBe("reused");
    expect(transcribeMock).toHaveBeenCalledOnce();
    expect(analyzeMock).not.toHaveBeenCalled();
  });
});
