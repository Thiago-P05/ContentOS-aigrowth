import { readFile } from "node:fs/promises";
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
  it("recognizes TikTok ID3 audio mislabeled as video/mp4", async () => {
    const bytes = new Uint8Array([73, 68, 51, 4, 0, 0, 0, 0, 1, 4, ...Array(132).fill(0), 255, 251, 144, 100]);
    const http = vi.fn().mockResolvedValueOnce(new Response(bytes, { headers: { "content-type": "video/mp4" } }))
      .mockResolvedValueOnce(Response.json({ text: "voz" }));
    vi.stubGlobal("fetch", http);
    await expect(transcribeRemoteMedia("https://v16m.tiktokcdn.com/audio",
      { model: "openai/whisper-large-v3-turbo", apiKey: "speech" }, true)).resolves.toBe("voz");
    expect(JSON.parse(http.mock.calls[1][1].body).input_audio).toEqual({
      format: "mp3", data: Buffer.from(bytes).toString("base64"),
    });
  });
  it("tries the second CDN before Whisper, never a third after a provider failure", async () => {
    const http = vi.fn().mockResolvedValueOnce(new Response(null, { status: 403 }))
      .mockResolvedValueOnce(new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": "audio/mpeg" } }))
      .mockResolvedValueOnce(new Response(null, { status: 402 }));
    vi.stubGlobal("fetch", http);
    await expect(transcribeRemoteMedia("https://a.tiktokcdn.com/video", { model: "openai/whisper-large-v3-turbo", apiKey: "speech" },
      true, ["https://b.tiktokcdn.com/video", "https://c.tiktokcdn.com/video"])).rejects.toThrow("402");
    expect(http.mock.calls.map(([url]) => url)).toEqual(["https://a.tiktokcdn.com/video", "https://b.tiktokcdn.com/video",
      "https://openrouter.ai/api/v1/audio/transcriptions"]);
  });
  it("never submits blocked public media or HTML to the model", async () => {
    const http = vi.fn().mockResolvedValueOnce(new Response(null, { status: 403 }))
      .mockResolvedValueOnce(new Response("<html>login</html>", { headers: { "content-type": "text/html" } }));
    vi.stubGlobal("fetch", http);
    for (const model of ["openai/whisper-large-v3-turbo", "chat"]) {
      await expect(transcribeRemoteMedia("https://example.com/file", { model, apiKey: "speech" }, true))
        .rejects.toThrow("No se envió nada");
    }
    expect(http).toHaveBeenCalledTimes(2);
    expect(http.mock.calls[0][1].redirect).toBe("error");
    expect(mocks.create).not.toHaveBeenCalled();
  });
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
  it("sends only extracted M4A to Whisper and does not retry a billing failure", async () => {
    const source = new Uint8Array(await readFile("src/lib/ai/fixtures/tone.mp4"));
    const http = vi.fn().mockResolvedValueOnce(new Response(source, { headers: { "content-type": "video/mp4" } }))
      .mockResolvedValueOnce(Response.json({ error: "private" }, { status: 402 }));
    vi.stubGlobal("fetch", http);
    await expect(transcribeRemoteMedia("https://media.example/reel.mp4", {
      model: "openai/whisper-large-v3-turbo", explicitModel: true,
    })).rejects.toThrow("OpenRouter (HTTP 402): Créditos insuficientes.");
    expect(http).toHaveBeenCalledTimes(2);
    expect(http.mock.calls[1][1].headers.Authorization).toBe("Bearer installation");
    const audio = JSON.parse(http.mock.calls[1][1].body).input_audio;
    expect(audio.format).toBe("m4a");
    expect(audio.data).not.toBe(Buffer.from(source).toString("base64"));
    expect(mocks.create).not.toHaveBeenCalled();
  });
  it("uses the speech endpoint directly for Whisper, never chat or the analysis credential", async () => {
    const model = "openai/whisper-large-v3-turbo";
    const http = vi.fn().mockResolvedValueOnce(new Response(new Uint8Array([1, 2, 3]), {
      headers: { "content-type": "audio/mpeg" },
    })).mockResolvedValueOnce(Response.json({ text: "Hola" }));
    vi.stubGlobal("fetch", http);
    await expect(transcribeRemoteMedia("https://media.example/a.mp3", { model, apiKey: "speech" })).resolves.toBe("Hola");
    expect(http).toHaveBeenCalledTimes(2);
    const [url, options] = http.mock.calls[1];
    expect(url).toBe("https://openrouter.ai/api/v1/audio/transcriptions");
    expect(options.headers.Authorization).toBe("Bearer speech");
    expect(JSON.parse(options.body)).toEqual({ model, input_audio: { format: "mp3", data: "AQID" } });
    expect(mocks.create).not.toHaveBeenCalled();
  });
  it("only retries a rejected remote video once using inline bytes", async () => {
    const http = vi.fn().mockResolvedValueOnce(new Response(null, { headers: { "content-type": "video/mp4" } }))
      .mockResolvedValueOnce(new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": "video/mp4" } }));
    vi.stubGlobal("fetch", http);
    mocks.create.mockRejectedValueOnce({ status: 400, message: "Unable to fetch video URL" });
    await transcribeRemoteMedia("https://media.example/video.mp4", { model: "chat", apiKey: "key" });
    expect(mocks.create).toHaveBeenCalledTimes(2);
    expect(mocks.create.mock.calls[1][0].messages[0].content[1]).toEqual({
      type: "video_url", video_url: { url: "data:video/mp4;base64,AQID" },
    });
  });
  it("will not start a paid fallback after the shared time budget expires", async () => {
    const clock = vi.spyOn(Date, "now").mockReturnValue(0);
    try {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { headers: { "content-type": "video/mp4" } })));
      mocks.create.mockImplementationOnce(async () => {
        clock.mockReturnValue(261_000);
        throw Object.assign(new Error("video URL rejected"), { status: 400 });
      });
      await expect(transcribeRemoteMedia("https://media.example/video.mp4", { model: "chat", apiKey: "key" }))
        .rejects.toThrow("tiempo disponible");
      expect(mocks.create).toHaveBeenCalledOnce();
    } finally {
      clock.mockRestore();
    }
  });
  it.each([401, 402, 429, 500, 504])("does not retry HTTP %s or leak the provider message", async status => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { headers: { "content-type": "video/mp4" } })));
    mocks.create.mockRejectedValueOnce({ status, message: "video URL sensitive" });
    const result = transcribeRemoteMedia("https://media.example/video.mp4", { model: "chat", apiKey: "key" });
    await expect(result).rejects.toThrow("HTTP " + status);
    await expect(result).rejects.not.toThrow("sensitive");
    expect(mocks.create).toHaveBeenCalledOnce();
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
