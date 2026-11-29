import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ detail: vi.fn(), config: vi.fn(), generate: vi.fn(), claim: vi.fn(), state: vi.fn() }));
vi.mock("@/lib/supabase/repository", () => ({
  getContentDetail: mocks.detail, claimContentAnalysisProcessing: mocks.claim,
  setAnalysisState: mocks.state, getPlatformConnectionBrief: vi.fn(),
  upsertInsight: vi.fn(), upsertTextAsset: vi.fn(),
}));
vi.mock("@/lib/ai/analysis", () => ({ generateInsight: mocks.generate, chooseAnalysisInput: vi.fn() }));
vi.mock("@/lib/ai/legacy-openrouter-config", () => ({ resolveLegacyOpenRouterConfig: mocks.config }));
vi.mock("@/lib/observability/langfuse", () => ({ withLangfuseSpan: (_: unknown, run: () => unknown) => run() }));
import { maybeAnalyzeContentItem } from "@/lib/content-analysis-agent";

const item = { id: "x", externalId: "y", rawPayload: {} };
describe("lazy analysis configuration", () => {
  beforeEach(() => vi.resetAllMocks());
  it("does not read configuration for an existing insight or cooled-down failure", async () => {
    mocks.detail.mockResolvedValueOnce({ item: { ...item, analysisStatus: "ready" }, insight: {} });
    expect((await maybeAnalyzeContentItem(item)).outcome).toBe("reused");
    mocks.detail.mockResolvedValueOnce({ item: { ...item, analysisStatus: "failed", rawPayload: { analysisError: { at: new Date().toISOString() } } }, insight: null });
    expect((await maybeAnalyzeContentItem(item)).outcome).toBe("skipped");
    mocks.detail.mockResolvedValueOnce({ item: { ...item, analysisStatus: "processing", analysisProcessingStartedAt: new Date().toISOString() }, insight: null });
    expect((await maybeAnalyzeContentItem(item)).outcome).toBe("skipped");
    expect(mocks.config).not.toHaveBeenCalled();
    expect(mocks.generate).not.toHaveBeenCalled();
    expect(mocks.claim).not.toHaveBeenCalled();
  });
  it("does not claim or record a failed attempt on configuration failure", async () => {
    mocks.detail.mockResolvedValue({ item: { ...item, analysisStatus: "pending" }, insight: null });
    mocks.config.mockRejectedValue(new Error("Workspace configuration unavailable"));
    await expect(maybeAnalyzeContentItem(item)).rejects.toThrow("Workspace configuration unavailable");
    expect(mocks.claim).not.toHaveBeenCalled();
    expect(mocks.state).not.toHaveBeenCalled();
  });
});
