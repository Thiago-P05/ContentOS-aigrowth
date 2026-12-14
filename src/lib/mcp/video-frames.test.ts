import { readFile } from "node:fs/promises";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getContentDetail: vi.fn(),
  listMcpConnections: vi.fn(),
}));

vi.mock("@/lib/supabase/repository", () => ({
  getContentDetail: mocks.getContentDetail,
}));

vi.mock("@/lib/mcp/content", () => ({
  listMcpConnections: mocks.listMcpConnections,
}));

import { getVideoFrames, isAllowedMediaUrl, parseAvcConfig } from "@/lib/mcp/video-frames";
import type { ContentDetail, ContentItem } from "@/lib/types";

function item(overrides: Partial<ContentItem> = {}): ContentItem {
  return {
    id: "content-1",
    platform: "instagram",
    connectionId: "connection-1",
    externalId: "external-1",
    publishedAt: "2026-07-01T12:00:00.000Z",
    title: null,
    description: null,
    caption: "Caption",
    durationSeconds: 20,
    permalink: "https://www.instagram.com/reel/example/",
    thumbnailUrl: "https://scontent.cdninstagram.com/thumb.jpg",
    mediaUrl: "https://scontent.cdninstagram.com/video.mp4",
    status: "published",
    analysisStatus: "ready",
    analysisInputText: null,
    transcriptionStatus: "ready",
    transcriptionModel: null,
    transcriptionError: null,
    transcriptionUpdatedAt: null,
    rawPayload: { media_type: "VIDEO" },
    createdAt: "2026-07-01T00:00:00.000Z",
    updatedAt: "2026-07-01T00:00:00.000Z",
    ...overrides,
  };
}

function detail(overrides: Partial<ContentItem> = {}): ContentDetail {
  return {
    item: item(overrides),
    snapshots: [],
    textAssets: [],
    insight: null,
  };
}

function frame(seed = 0) {
  return {
    width: 2,
    height: 2,
    stride: 2,
    yPlane: new Uint8Array(4).fill(80 + seed),
    uPlane: new Uint8Array(1).fill(128),
    vPlane: new Uint8Array(1).fill(128),
  };
}

function pngData(frameContent: { data: string }) {
  return Buffer.from(frameContent.data, "base64");
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  mocks.listMcpConnections.mockResolvedValue([
    { id: "connection-1", platform: "instagram", displayName: "Cuenta", username: "user", status: "active" },
  ]);
  mocks.getContentDetail.mockResolvedValue(detail());
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("isAllowedMediaUrl", () => {
  it("acepta solo HTTPS de CDNs de medios conocidos", () => {
    expect(isAllowedMediaUrl("https://scontent.cdninstagram.com/v/video.mp4")).toBe(true);
    expect(isAllowedMediaUrl("https://video.xx.fbcdn.net/v/video.mp4")).toBe(true);
    expect(isAllowedMediaUrl("https://v16-webapp.tiktokcdn.com/video.mp4")).toBe(true);
    expect(isAllowedMediaUrl("https://rr1---sn.googlevideo.com/videoplayback?expire=1")).toBe(true);
  });

  it("rechaza HTTP, IPs, credenciales, puertos, fragmentos y hosts ajenos", () => {
    expect(isAllowedMediaUrl("http://scontent.cdninstagram.com/video.mp4")).toBe(false);
    expect(isAllowedMediaUrl("https://127.0.0.1/video.mp4")).toBe(false);
    expect(isAllowedMediaUrl("https://[::1]/video.mp4")).toBe(false);
    expect(isAllowedMediaUrl("https://evil.example/video.mp4")).toBe(false);
    expect(isAllowedMediaUrl("https://scontent.cdninstagram.com.evil.example/video.mp4")).toBe(false);
    expect(isAllowedMediaUrl("https://user:pass@scontent.cdninstagram.com/video.mp4")).toBe(false);
    expect(isAllowedMediaUrl("https://scontent.cdninstagram.com:8443/video.mp4")).toBe(false);
    expect(isAllowedMediaUrl("https://scontent.cdninstagram.com/video.mp4#fragment")).toBe(false);
    expect(isAllowedMediaUrl("https://rr1---sn.googlevideo.com/other?expire=1")).toBe(false);
    expect(isAllowedMediaUrl("https://localhost/video.mp4")).toBe(false);
    expect(isAllowedMediaUrl("https://printer.local/video.mp4")).toBe(false);
  });
});

describe("parseAvcConfig", () => {
  it("extrae lengthSize, SPS y PPS", () => {
    const config = Uint8Array.from([
      1, 0x64, 0x00, 0x1f, 0xff, 0xe1,
      0x00, 0x02, 0x67, 0x64,
      0x01, 0x00, 0x02, 0x68, 0xee,
    ]);
    const parsed = parseAvcConfig(config);

    expect(parsed).not.toBeNull();
    expect(parsed?.lengthSize).toBe(4);
    expect(parsed?.sps).toHaveLength(1);
    expect([...parsed!.sps[0]!]).toEqual([0x67, 0x64]);
    expect(parsed?.pps).toHaveLength(1);
    expect([...parsed!.pps[0]!]).toEqual([0x68, 0xee]);
  });

  it("rechaza configuraciones truncadas o sin parametros", () => {
    expect(parseAvcConfig(Uint8Array.from([1, 0x64, 0x00]))).toBeNull();
    expect(parseAvcConfig(Uint8Array.from([1, 0x64, 0x00, 0x1f, 0xff, 0xe0]))).toBeNull();
  });
});

describe("getVideoFrames", () => {
  it("no hace fetch si el contenido no tiene un video directo permitido", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    mocks.getContentDetail.mockResolvedValue(detail({ mediaUrl: null, rawPayload: { media_type: "IMAGE" } }));

    await expect(getVideoFrames("content-1")).rejects.toThrow(
      "El contenido no tiene un archivo de video directo accesible en un CDN permitido.",
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rechaza URLs fuera de la allowlist antes de pedir bytes", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    mocks.getContentDetail.mockResolvedValue(detail({ mediaUrl: "https://evil.example/video.mp4" }));

    await expect(getVideoFrames("content-1")).rejects.toThrow(
      "El contenido no tiene un archivo de video directo accesible en un CDN permitido.",
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("descarga con redirects deshabilitados, sin credenciales y devuelve tres imagenes PNG", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(new Uint8Array([1, 2, 3]), {
        headers: { "Content-Type": "video/mp4; charset=binary", "Content-Length": "3" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const frames = await getVideoFrames("content-1", {
      decodeFrames: async () => [frame(0), frame(1), frame(2)],
    });

    expect(fetchMock).toHaveBeenCalledWith(
      "https://scontent.cdninstagram.com/video.mp4",
      expect.objectContaining({
        redirect: "error",
        credentials: "omit",
        signal: expect.any(AbortSignal),
      }),
    );
    expect(frames).toHaveLength(3);
    for (const frameContent of frames) {
      expect(frameContent.type).toBe("image");
      expect(frameContent.mimeType).toBe("image/png");
      expect(pngData(frameContent).subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
    }
  });

  it("corta por Content-Length antes de leer el cuerpo", async () => {
    const cancel = vi.fn();
    const body = new ReadableStream<Uint8Array>({
      start(controller) { controller.enqueue(new Uint8Array(1)); },
      cancel,
    });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(
      new Response(body, {
        headers: { "Content-Type": "video/mp4", "Content-Length": String(20 * 1024 * 1024 + 1) },
      }),
    ));

    await expect(getVideoFrames("content-1")).rejects.toThrow("El video supera el limite de 20 MiB.");
    expect(cancel).toHaveBeenCalled();
  });

  it("corta el stream si supera el limite aunque no haya Content-Length", async () => {
    const cancel = vi.fn();
    const body = new ReadableStream<Uint8Array>({
      pull(controller) { controller.enqueue(new Uint8Array(1024 * 1024)); },
      cancel,
    });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(
      new Response(body, { headers: { "Content-Type": "video/mp4" } }),
    ));

    await expect(getVideoFrames("content-1")).rejects.toThrow("El video supera el limite de 20 MiB.");
    expect(cancel).toHaveBeenCalled();
  });

  it("rechaza respuestas que no son video y errores de red", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(
      new Response("<html></html>", { headers: { "Content-Type": "text/html" } }),
    ));
    await expect(getVideoFrames("content-1")).rejects.toThrow("La respuesta del CDN no es un video compatible.");

    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("redirect blocked")));
    await expect(getVideoFrames("content-1")).rejects.toThrow(
      "No se pudo descargar el video para obtener fotogramas.",
    );
  });

  it("aplica la rotacion de metadatos antes de codificar el PNG", async () => {
    const wide = {
      width: 4,
      height: 2,
      stride: 4,
      yPlane: new Uint8Array(8).fill(128),
      uPlane: new Uint8Array(2).fill(128),
      vPlane: new Uint8Array(2).fill(128),
      rotation: 90,
    };

    const frames = await getVideoFrames("content-1", {
      fetchVideo: async () => Buffer.from([1]),
      decodeFrames: async () => [wide, wide, wide],
    });
    const png = pngData(frames[0]);

    expect(png.readUInt32BE(16)).toBe(2);
    expect(png.readUInt32BE(20)).toBe(4);
  });

  it("falla si la conexion no esta activa o si no hay tres fotogramas reales", async () => {
    mocks.listMcpConnections.mockResolvedValue([]);
    await expect(getVideoFrames("content-1")).rejects.toThrow(
      "La cuenta solicitada no existe o no esta activa.",
    );

    mocks.listMcpConnections.mockResolvedValue([
      { id: "connection-1", platform: "instagram", displayName: "Cuenta", username: "user", status: "active" },
    ]);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(
      new Response(new Uint8Array([1]), { headers: { "Content-Type": "video/mp4" } }),
    ));

    await expect(
      getVideoFrames("content-1", { decodeFrames: async () => [frame(0), frame(1)] }),
    ).rejects.toThrow("No se pudieron extraer los tres fotogramas reales.");
  });

  const fixture = process.env.CONTENTOS_VIDEO_FIXTURE;

  it.skipIf(!fixture)("decodifica inicio, medio y final de un MP4 H.264 real", async () => {
    const frames = await getVideoFrames("content-1", {
      fetchVideo: async () => readFile(fixture!),
    });

    expect(frames).toHaveLength(3);
    for (const frameContent of frames) {
      expect(frameContent.mimeType).toBe("image/png");
      expect(pngData(frameContent).subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
      expect(pngData(frameContent).length).toBeLessThanOrEqual(240_000);
    }
  }, 60_000);
});
