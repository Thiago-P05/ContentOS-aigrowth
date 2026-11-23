import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AnalysisInput, ContentItem, PlatformConnectionBriefFields } from "@/lib/types";

const mocks = vi.hoisted(() => ({ options: [] as Record<string, unknown>[], create: vi.fn() }));
vi.mock("openai", () => ({
  default: class {
    chat = { completions: { create: mocks.create } };
    constructor(options: Record<string, unknown>) { mocks.options.push(options); }
  },
}));
vi.mock("@/lib/observability/langfuse", () => ({
  withLangfuseSpan: (_: unknown, run: () => unknown) => run(),
  withLangfuseGeneration: (_: unknown, run: () => unknown) => run(),
}));
vi.mock("@/lib/ai/analysis-strategy", () => ({
  buildAnalysisPlan: () => ({ prompt: "prompt", remoteAssets: [], evidenceMode: "text_only", promptProfile: "general" }),
  buildMetadataFallbackText: vi.fn(), chooseAnalysisInput: vi.fn(), getInsightPromptProfile: vi.fn(),
}));
import { generateInsight, transcribeRemoteMedia } from "./analysis";

describe("OpenRouter workspace transport", () => {
  beforeEach(() => {
    mocks.options.length = 0;
    mocks.create.mockReset().mockResolvedValue({ choices: [{ message: { content: "{}" } }] });
    vi.stubEnv("OPENROUTER_BASE_URL", "https://custom.example/v1");
    vi.stubEnv("OPENROUTER_API_KEY_TRANSCRIPTION", "installation");
    vi.stubEnv("OPENROUTER_API_KEY_ANALYSIS", "installation");
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
  it("sends explicit-model video once as base64 to official endpoint with workspace key", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response(null, { headers: { "content-type": "video/mp4" } }))
      .mockResolvedValueOnce(new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": "video/mp4" } }));
    vi.stubGlobal("fetch", fetchMock);
    await transcribeRemoteMedia("https://media.example/a.mp4", { model: "vendor/video", explicitModel: true, apiKey: "private" });
    expect(mocks.options[0]).toMatchObject({ apiKey: "private", baseURL: "https://openrouter.ai/api/v1", maxRetries: 0 });
    expect(mocks.create).toHaveBeenCalledOnce();
    const parts = mocks.create.mock.calls[0][0].messages[0].content;
    expect(parts.filter((part: { type: string }) => part.type === "video_url")).toEqual([
      { type: "video_url", video_url: { url: "data:video/mp4;base64,AQID" } },
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  it("keeps the legacy URL transport and custom installation endpoint for default models", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { headers: { "content-type": "video/mp4" } })));
    await transcribeRemoteMedia("https://media.example/a.mp4");
    expect(mocks.options[0].baseURL).toBe("https://custom.example/v1");
    expect(mocks.create.mock.calls[0][0].messages[0].content[1].video_url.url).toBe("https://media.example/a.mp4");
  });
  it("uses official endpoint for selected catalog models even with installation credentials and requests strict JSON routing", async () => {
    const result = await generateInsight({ id: "x", externalId: "y" } as ContentItem,
      { sourceType: "metadata_fallback", content: "x" } as AnalysisInput,
      {} as PlatformConnectionBriefFields, { model: "vendor/model", explicitModel: true });
    expect(mocks.options[0]).toMatchObject({ apiKey: "installation", baseURL: "https://openrouter.ai/api/v1" });
    expect(mocks.create.mock.calls[0][0]).toMatchObject({ model: "vendor/model", provider: { require_parameters: true } });
    expect(result.rawPayload.model).toBe("vendor/model");
  });
  it("rejects oversize or unsupported video before calling OpenRouter", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(new Response(null, { headers: { "content-type": "video/mp4" } }))
      .mockResolvedValueOnce(new Response(null, { headers: { "content-type": "video/mp4", "content-length": "20971521" } })));
    await expect(transcribeRemoteMedia("https://media.example/a.mp4", { model: "x", explicitModel: true })).rejects.toThrow("20 MiB");
    expect(mocks.create).not.toHaveBeenCalled();
  });
  it("rejects unsupported MIME and bounds streams without content-length", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(null, { headers: { "content-type": "video/mp4" } }))
      .mockResolvedValueOnce(new Response(new Uint8Array([1]), { headers: { "content-type": "video/unknown" } }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(transcribeRemoteMedia("https://media.example/a.mp4", { model: "x", explicitModel: true })).rejects.toThrow("Formato");
    fetchMock.mockResolvedValueOnce(new Response(null, { headers: { "content-type": "video/mp4" } }))
      .mockResolvedValueOnce(new Response(new ReadableStream({
        start(controller) { controller.enqueue(new Uint8Array(20 * 1024 * 1024 + 1)); controller.close(); },
      }), { headers: { "content-type": "video/mp4" } }));
    await expect(transcribeRemoteMedia("https://media.example/a.mp4", { model: "x", explicitModel: true })).rejects.toThrow("20 MiB");
    expect(mocks.create).not.toHaveBeenCalled();
  });
  it("sanitizes provider errors before they escape the generation callback", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { headers: { "content-type": "video/mp4" } })));
    mocks.create.mockRejectedValue(new Error("key private"));
    await expect(transcribeRemoteMedia("https://media.example/a.mp4", { model: "x", apiKey: "private" }))
      .rejects.toThrow("La solicitud de transcripcion a OpenRouter fallo.");
    try { await transcribeRemoteMedia("https://media.example/a.mp4", { model: "x", apiKey: "private" }); }
    catch (error) { expect(String(error)).not.toContain("private"); }
  });
});
