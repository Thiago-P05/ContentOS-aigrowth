import { afterEach, describe, expect, it, vi } from "vitest";
import { getOpenRouterCatalog, normalizeOpenRouterCatalog } from "./openrouter-catalog";

const model = (id: string, inputs: string[], parameters = ["response_format"]) => ({
  id, name: id,
  architecture: { input_modalities: inputs, output_modalities: ["text"] },
  endpoints: ["/api/v1/chat/completions"],
  supported_parameters: parameters,
});

describe("OpenRouter catalog", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("filters by actual media, response format and endpoint, preserving real variants and deduplicating", () => {
    const good = model("vendor/model:free", ["text", "video", "audio", "image"]);
    const transcription = model("vendor/transcriber", ["text", "video", "audio"], []);
    const batch = { ...good, id: "vendor/model:batch", endpoints: ["/api/v1/batches"] };
    expect(normalizeOpenRouterCatalog({ data: [good, good, transcription, batch, model("no-audio", ["text", "image", "video"])] })).toEqual({
      analysis: [{ id: good.id, name: good.name }],
      transcription: [{ id: good.id, name: good.name }, { id: transcription.id, name: transcription.name }],
    });
  });
  it("adds supported speech-only models exclusively to transcription", async () => {
    const whisper = { id: "openai/whisper-large-v3-turbo", name: "Whisper Large V3 Turbo" };
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(Response.json({ data: [] }))
      .mockResolvedValueOnce(Response.json({ data: [whisper, { id: "unknown", name: "Unknown" }] })));
    expect(await getOpenRouterCatalog()).toEqual({ analysis: [], transcription: [whisper] });
  });
  it("fetches the fixed public endpoint without credentials and rejects invalid responses", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ data: [] })));
    vi.stubGlobal("fetch", fetchMock);
    await expect(getOpenRouterCatalog()).resolves.toEqual({ analysis: [], transcription: [] });
    expect(fetchMock).toHaveBeenCalledWith("https://openrouter.ai/api/v1/models", expect.objectContaining({ method: "GET", cache: "no-store", signal: expect.any(AbortSignal) }));
    fetchMock.mockResolvedValue(new Response("{}", { status: 503 }));
    await expect(getOpenRouterCatalog()).rejects.toThrow();
  });
});
