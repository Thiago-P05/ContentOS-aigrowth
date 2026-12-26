import { beforeEach, describe, expect, it, vi } from "vitest";
import { runAIBackfill } from "@/lib/sync/run-ai-backfill";
import type { ContentItem } from "@/lib/types";

const mocks = vi.hoisted(() => ({
  fetchContentRows: vi.fn(),
  listPlatformConnections: vi.fn(),
  maybeTranscribeReel: vi.fn(),
  maybeAnalyzeContentItem: vi.fn(),
  resolveConfig: vi.fn(() => ({ model: "vendor/model", apiKey: "key", explicitModel: true })),
}));

vi.mock("@/lib/supabase/queries", () => ({
  fetchContentRows: mocks.fetchContentRows,
}));
vi.mock("@/lib/supabase/repository", () => ({
  listPlatformConnections: mocks.listPlatformConnections,
}));
vi.mock("@/lib/supabase/mappers", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/supabase/mappers")>(),
  toContentItem: (row: ContentItem) => row,
}));
vi.mock("@/lib/ai/legacy-openrouter-config", () => ({
  createLegacyOpenRouterConfigResolver: () => mocks.resolveConfig,
}));
vi.mock("@/lib/observability/langfuse", () => ({
  withLangfuseTrace: (_: unknown, run: () => unknown) => run(),
}));
vi.mock("@/lib/reel-transcription", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/reel-transcription")>(),
  maybeTranscribeReel: mocks.maybeTranscribeReel,
}));
vi.mock("@/lib/content-analysis-agent", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/content-analysis-agent")>(),
  maybeAnalyzeContentItem: mocks.maybeAnalyzeContentItem,
}));

function item(id: string, overrides: Partial<ContentItem> = {}): ContentItem {
  return {
    id,
    platform: "instagram",
    connectionId: "c1",
    externalId: id,
    publishedAt: "2026-01-10T12:00:00.000Z",
    title: id,
    description: null,
    caption: null,
    durationSeconds: 30,
    permalink: null,
    thumbnailUrl: null,
    mediaUrl: "https://cdn.test/reel.mp4",
    status: "published",
    analysisStatus: "pending",
    analysisInputText: null,
    analysisProcessingStartedAt: null,
    transcriptionStatus: "not_applicable",
    transcriptionModel: null,
    transcriptionError: null,
    transcriptionUpdatedAt: null,
    rawPayload: { media_product_type: "REELS" },
    createdAt: "2026-01-10T12:00:00.000Z",
    updatedAt: "2026-01-10T12:00:00.000Z",
    ...overrides,
  };
}

describe("runAIBackfill transcription consent", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.listPlatformConnections.mockResolvedValue([
      {
        id: "c1",
        platform: "instagram",
        status: "active",
        autoAnalysisEnabled: false,
        autoTranscriptionEnabled: true,
      },
    ]);
    mocks.fetchContentRows.mockResolvedValue([
      item("historic-not-applicable"),
      item("pending", { transcriptionStatus: "pending" }),
    ]);
    mocks.maybeTranscribeReel.mockResolvedValue({
      eligible: true,
      attempted: true,
      durationMs: 3,
      outcome: "ready",
    });
  });

  it("transcribe tambien el historico sin transcript por la ruta automatica", async () => {
    const result = await runAIBackfill({ limit: 10 });

    expect(mocks.maybeTranscribeReel.mock.calls.map(([entry, options]) => [entry.id, options.automatic])).toEqual([
      ["historic-not-applicable", true],
      ["pending", true],
    ]);
    expect(mocks.maybeAnalyzeContentItem).not.toHaveBeenCalled();
    expect(result.transcription.attempted).toBe(2);
    expect(result.transcription.ready).toBe(2);
  });

  it("no transcribe nada si la bandera de la cuenta esta apagada", async () => {
    mocks.listPlatformConnections.mockResolvedValue([
      {
        id: "c1",
        platform: "instagram",
        status: "active",
        autoAnalysisEnabled: false,
        autoTranscriptionEnabled: false,
      },
    ]);

    const result = await runAIBackfill({ limit: 10 });

    expect(mocks.maybeTranscribeReel).not.toHaveBeenCalled();
    expect(result.transcription.attempted).toBe(0);
    expect(result.transcription.disabled).toBe(2);
  });
});
