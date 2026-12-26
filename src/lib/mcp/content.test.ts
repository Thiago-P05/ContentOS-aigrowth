import { afterEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ getContentDetail: vi.fn(), catalog: vi.fn(), transcripts: vi.fn() }));
vi.mock("@/lib/supabase/queries", () => ({ fetchContentLibraryTranscriptIds: mocks.transcripts }));
vi.mock("@/lib/supabase/repository", () => ({ getContentDetail: mocks.getContentDetail, listContentCatalog: mocks.catalog }));
import { getMcpContentDetail, getMcpThumbnail, getMcpTranscript, toSafeContent, searchMcpContent } from "@/lib/mcp/content";
import type { ContentListItem } from "@/lib/types";

function content(): ContentListItem {
  return {
    id: "content-1",
    platform: "instagram",
    connectionId: "connection-1",
    externalId: "external-1",
    publishedAt: "2026-07-25T00:00:00.000Z",
    title: null,
    description: "Descripcion privada",
    caption: "Caption visible",
    durationSeconds: 42,
    permalink: "https://instagram.com/p/example",
    thumbnailUrl: "https://cdn.example.com/thumbnail.jpg",
    mediaUrl: "https://cdn.example.com/private-video.mp4",
    status: "published",
    analysisStatus: "ready",
    analysisInputText: "Entrada privada",
    transcriptionStatus: "ready",
    transcriptionModel: "model",
    transcriptionError: null,
    transcriptionUpdatedAt: "2026-07-25T00:00:00.000Z",
    rawPayload: { access_token: "must-not-leak" },
    createdAt: "2026-07-25T00:00:00.000Z",
    updatedAt: "2026-07-25T00:00:00.000Z",
    latestMetrics: { views: 1200, likes: 40 },
    latestInsight: null,
  };
}

describe("MCP safe content DTO", () => {
  it("reports active links without changing a cached catalog or returning transcript text", async () => {
    const item = { ...content(), transcriptionStatus: "pending" };
    mocks.catalog.mockResolvedValue([item]);
    mocks.transcripts.mockResolvedValueOnce([{ content_item_id: item.id, linked_from_platform: "youtube" }])
      .mockResolvedValueOnce([]);
    const input = { platform: "all", limit: 10, sort: "recent" } as const;
    expect(await searchMcpContent(input)).toMatchObject([{ transcriptionStatus: "ready", linkedFromPlatform: "youtube" }]);
    expect(await searchMcpContent(input)).toMatchObject([{ transcriptionStatus: "pending", linkedFromPlatform: null }]);
  });
  it("omite payloads, URLs privadas y texto de entrada del analisis", () => {
    const value = toSafeContent(content());
    const serialized = JSON.stringify(value);

    expect(value).toMatchObject({
      id: "content-1",
      metrics: { views: 1200, likes: 40 },
      transcriptionStatus: "ready",
    });
    expect(serialized).not.toContain("access_token");
    expect(serialized).not.toContain("private-video");
    expect(serialized).not.toContain("Entrada privada");
    expect(value.thumbnailUrl).toBeNull();
    expect(serialized).not.toContain("cdn.example.com/thumbnail");
  });

  it("expone la thumbnail publica y las metricas avanzadas de YouTube", () => {
    const value = toSafeContent({
      ...content(),
      platform: "youtube",
      latestMetrics: {
        views: 1200,
        averageViewDurationSeconds: 102,
        averageViewPercentage: 48.5,
        watchTimeMinutes: 2040,
        subscribersGained: 18,
      },
    });

    expect(value).toMatchObject({
      thumbnailUrl: "https://cdn.example.com/thumbnail.jpg",
      metrics: {
        averageViewDurationSeconds: 102,
        averageViewPercentage: 48.5,
        watchTimeMinutes: 2040,
        subscribersGained: 18,
      },
    });
  });
});

describe("MCP hidden YouTube detail", () => {
  it.each(["private", "unlisted", "unknown"])("oculta detalle y transcript cuando la privacidad es %s", async (privacy) => {
    const rawPayload = privacy === "unknown" ? {} : { status: { privacyStatus: privacy } };
    mocks.getContentDetail.mockResolvedValue({
      item: {
        platform: "youtube",
        status: "published",
        connectionId: null,
        rawPayload,
        snapshots: [],
        textAssets: [],
        insight: null,
      },
    });

    await expect(getMcpContentDetail("content-1")).rejects.toThrow("No se encontro el contenido solicitado.");
    await expect(getMcpTranscript({ contentId: "content-1", offset: 0, limit: 100 }))
      .rejects.toThrow("No se encontro el contenido solicitado.");
  });
});

describe("MCP thumbnail streaming", () => {
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  it.each(["image/jpeg", "image/png", "image/webp", "image/avif"])("preserves valid %s responses", async (mimeType) => {
    mocks.getContentDetail.mockResolvedValue({ item: { connectionId: null, thumbnailUrl: "https://cdn.example.com/a" } });
    const fetchMock = vi.fn().mockResolvedValue(new Response(new Uint8Array([1, 2, 3]), { headers: { "Content-Type": mimeType } }));
    vi.stubGlobal("fetch", fetchMock);
    expect(await getMcpThumbnail("id")).toMatchObject({ mimeType, data: "AQID" });
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ redirect: "error", signal: expect.any(AbortSignal) });
  });

  it("rejects an oversized streaming image with no Content-Length and cancels the reader", async () => {
    mocks.getContentDetail.mockResolvedValue({ item: { connectionId: null, thumbnailUrl: "https://cdn.example.com/a" } });
    const cancel = vi.fn();
    const body = new ReadableStream<Uint8Array>({
      pull(controller) { controller.enqueue(new Uint8Array(1_000_001)); },
      cancel,
    });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(body, { headers: { "Content-Type": "image/jpeg" } })));
    await expect(getMcpThumbnail("id")).rejects.toThrow("limite de 2 MB");
    expect(cancel).toHaveBeenCalled();
  });

  it("passes a deadline signal through fetch and aborts an unfinished download", async () => {
    mocks.getContentDetail.mockResolvedValue({ item: { connectionId: null, thumbnailUrl: "https://cdn.example.com/a" } });
    const controller = new AbortController();
    const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(controller.signal);
    vi.stubGlobal("fetch", vi.fn().mockImplementation((_url, options) => new Promise((_resolve, reject) => {
      options.signal.addEventListener("abort", () => reject(new Error("aborted")));
      controller.abort();
    })));
    await expect(getMcpThumbnail("id")).rejects.toThrow("aborted");
    expect(timeout).toHaveBeenCalledWith(10_000);
  });

  it("aborts a stalled image stream when the deadline signal fires", async () => {
    mocks.getContentDetail.mockResolvedValue({ item: { connectionId: null, thumbnailUrl: "https://cdn.example.com/a" } });
    const controller = new AbortController();
    vi.spyOn(AbortSignal, "timeout").mockReturnValue(controller.signal);
    vi.stubGlobal("fetch", vi.fn().mockImplementation(async (_url, options) => {
      const body = new ReadableStream<Uint8Array>({
        start(stream) { options.signal.addEventListener("abort", () => stream.error(new Error("aborted stream"))); },
        pull() { controller.abort(); },
      });
      return new Response(body, { headers: { "Content-Type": "image/png" } });
    }));
    await expect(getMcpThumbnail("id")).rejects.toThrow("aborted stream");
  });
});
