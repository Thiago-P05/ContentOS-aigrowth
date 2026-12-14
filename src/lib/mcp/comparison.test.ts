import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getContentDetail: vi.fn(),
  listContentCatalog: vi.fn(),
  listPlatformConnections: vi.fn(),
}));

vi.mock("@/lib/supabase/repository", () => ({
  getContentDetail: mocks.getContentDetail,
  listContentCatalog: mocks.listContentCatalog,
  listPlatformConnections: mocks.listPlatformConnections,
  getContentTextAssetsByItemIds: vi.fn(),
  getDashboardOverview: vi.fn(),
  getPlatformConnectionBrief: vi.fn(),
}));

vi.mock("@/lib/supabase/queries", () => ({
  fetchContentLibraryTranscriptIds: vi.fn(),
}));

import { findRelatedContent, getContentComparison } from "@/lib/mcp/comparison";
import type { AIInsight, ContentDetail, ContentListItem, Platform, PlatformConnection } from "@/lib/types";

function insight(contentItemId: string): AIInsight {
  return {
    id: "insight-" + contentItemId,
    contentItemId,
    summary: "Resumen analizado",
    strengths: ["Gancho claro"],
    weaknesses: [],
    improvements: [],
    topics: ["tema"],
    hooks: ["primer segundo"],
    hookType: "pregunta",
    hookAssessment: "Directo",
    evidenceMode: "text_plus_cover",
    confidence: 0.8,
    model: "model",
    videoPotential: null,
    rawPayload: { privateInsightPayload: true },
    createdAt: "2026-07-01T00:00:00.000Z",
    updatedAt: "2026-07-01T00:00:00.000Z",
  };
}

function contentItem(
  id: string,
  platform: Platform,
  overrides: Partial<ContentListItem> = {},
): ContentListItem {
  return {
    id,
    platform,
    connectionId: "connection-" + platform,
    externalId: "external-" + id,
    publishedAt: "2026-07-01T12:00:00.000Z",
    title: "Titulo " + id,
    description: "Descripcion privada " + id,
    caption: "Caption " + id,
    durationSeconds: 30,
    permalink: "https://www." + platform + ".com/p/" + id,
    thumbnailUrl: "https://scontent.cdninstagram.com/private-thumb-" + id + ".jpg",
    mediaUrl: "https://scontent.cdninstagram.com/private-video-" + id + ".mp4",
    status: "published",
    analysisStatus: "ready",
    analysisInputText: "Entrada privada del analisis",
    transcriptionStatus: "ready",
    transcriptionModel: "model",
    transcriptionError: null,
    transcriptionUpdatedAt: "2026-07-01T00:00:00.000Z",
    rawPayload: {
      access_token: "raw-secret-" + id,
      media_type: platform === "tiktok" ? 1 : "VIDEO",
      media_url: "https://scontent.cdninstagram.com/raw-media-" + id + ".mp4",
    },
    createdAt: "2026-07-01T00:00:00.000Z",
    updatedAt: "2026-07-01T00:00:00.000Z",
    latestMetrics: { views: 1200, likes: 40, comments: 7 },
    latestInsight: insight(id),
    ...overrides,
  };
}

function detail(item: ContentListItem): ContentDetail {
  return {
    item,
    snapshots: [{ id: "snapshot", contentItemId: item.id, sourcePlatform: item.platform, capturedAt: item.publishedAt, metrics: item.latestMetrics, rawPayload: {}, createdAt: item.createdAt }],
    textAssets: [],
    insight: item.latestInsight,
  };
}

function connection(platform: Platform): PlatformConnection {
  return {
    id: "connection-" + platform,
    platform,
    accountExternalId: "account-" + platform,
    accountUsername: "user-" + platform,
    displayName: "Cuenta " + platform,
    tokenExpiresAt: null,
    refreshTokenExpiresAt: null,
    scopes: [],
    status: "active",
    rawProfile: {},
    createdAt: "2026-07-01T00:00:00.000Z",
    updatedAt: "2026-07-01T00:00:00.000Z",
  };
}

function catalogs(anchor: ContentListItem) {
  const instagram = [
    anchor,
    contentItem("instagram-video", "instagram", { analysisStatus: "pending", latestInsight: null }),
    contentItem("instagram-image", "instagram", { durationSeconds: null, rawPayload: { media_type: "IMAGE" } }),
  ];
  const tiktok = [
    contentItem("tiktok-video", "tiktok", { analysisStatus: "failed", latestInsight: null, title: null }),
    contentItem("tiktok-carousel", "tiktok", { durationSeconds: null, rawPayload: { media_type: 2 } }),
  ];
  const youtube = [
    contentItem("youtube-video", "youtube", { title: "Video de YouTube", thumbnailUrl: "https://i.ytimg.com/vi/x/hqdefault.jpg" }),
  ];

  return { instagram, tiktok, youtube };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.listPlatformConnections.mockResolvedValue([
    connection("instagram"),
    connection("tiktok"),
    connection("youtube"),
  ]);
});

describe("findRelatedContent", () => {
  it("devuelve candidatos de otras plataformas, incluidos videos sin analisis, sin rankear por fecha ni duracion", async () => {
    const anchor = contentItem("anchor", "instagram", { caption: "Gancho del ancla" });
    const byPlatform = catalogs(anchor);
    mocks.getContentDetail.mockResolvedValue(detail(anchor));
    mocks.listContentCatalog.mockImplementation(async ({ platform }: { platform: Platform }) => byPlatform[platform] ?? []);

    const result = await findRelatedContent({ contentId: "anchor", limit: 3 });
    const serialized = JSON.stringify(result);

    expect(result.anchor).toMatchObject({
      id: "anchor",
      platform: "instagram",
      publishedAt: "2026-07-01T12:00:00.000Z",
      publishedDate: "2026-07-01",
      publishedTimeUtc: "12:00",
      durationSeconds: 30,
      hasThumbnail: true,
      hasAnalysis: true,
      metrics: { views: 1200, likes: 40, comments: 7 },
    });
    expect(result.candidates.map((candidate) => candidate.id)).toEqual([
      "tiktok-video",
      "youtube-video",
      "instagram-video",
    ]);
    expect(result.candidates[0]).toMatchObject({
      hasAnalysis: false,
      analysisStatus: "failed",
      transcriptionStatus: "ready",
      hasThumbnail: true,
    });
    expect(result.candidates[2]).toMatchObject({ hasAnalysis: false, analysisStatus: "pending" });
    expect(result.returned).toBe(3);
    expect(result.requestedLimit).toBe(3);
    expect(result.ordering).toContain("Sin ranking");
    expect(result.comparedVariables.map((variable) => variable.key)).toEqual([
      "publishedAt",
      "durationSeconds",
      "text",
      "visual",
    ]);
    expect(result.instructions).toContain("get_content_thumbnail");
    expect(result.instructions).toContain("get_video_frames");
    expect(result.instructions).toContain("get_content_transcript");
    expect(serialized).not.toContain("raw-secret");
    expect(serialized).not.toContain("access_token");
    expect(serialized).not.toContain("private-thumb");
    expect(serialized).not.toContain("private-video");
    expect(serialized).not.toContain("raw-media");
    expect(serialized).not.toContain("Entrada privada");
    expect(serialized).not.toContain("Descripcion privada");
    expect(serialized).not.toContain("privateInsightPayload");
    expect(byPlatform.instagram).toHaveLength(3);
    expect(byPlatform.tiktok).toHaveLength(2);
    expect(byPlatform.youtube).toHaveLength(1);
  });

  it("excluye imagenes y carruseles y respeta el limite", async () => {
    const anchor = contentItem("anchor", "instagram");
    const byPlatform = catalogs(anchor);
    mocks.getContentDetail.mockResolvedValue(detail(anchor));
    mocks.listContentCatalog.mockImplementation(async ({ platform }: { platform: Platform }) => byPlatform[platform] ?? []);

    const result = await findRelatedContent({ contentId: "anchor", limit: 1 });

    expect(result.candidates.map((candidate) => candidate.id)).toEqual(["tiktok-video"]);
    expect(result.candidates.some((candidate) => candidate.id.includes("carousel"))).toBe(false);
    expect(result.candidates.some((candidate) => candidate.id.includes("image"))).toBe(false);
  });

  it("falla si el contenido ancla no existe", async () => {
    mocks.getContentDetail.mockResolvedValue(null);

    await expect(findRelatedContent({ contentId: "missing", limit: 3 })).rejects.toThrow(
      "No se encontro el contenido solicitado.",
    );
  });

  it("falla si la conexion del ancla no esta activa", async () => {
    const anchor = contentItem("anchor", "instagram");
    mocks.getContentDetail.mockResolvedValue(detail(anchor));
    mocks.listPlatformConnections.mockResolvedValue([connection("tiktok")]);

    await expect(findRelatedContent({ contentId: "anchor", limit: 3 })).rejects.toThrow(
      "La cuenta solicitada no existe o no esta activa.",
    );
  });
});

describe("getContentComparison", () => {
  it("devuelve las cuatro variables para 2 a 6 piezas y omite payloads y URLs privadas", async () => {
    const items = [
      contentItem("a", "instagram", { durationSeconds: 30 }),
      contentItem("b", "tiktok", { durationSeconds: 31, title: null }),
      contentItem("c", "youtube", { durationSeconds: 29, title: "Video C" }),
    ];
    mocks.getContentDetail.mockImplementation(async (id: string) => detail(items.find((item) => item.id === id)!));

    const result = await getContentComparison({ contentIds: ["c", "a", "b"] });
    const serialized = JSON.stringify(result);

    expect(result.items.map((item) => item.id)).toEqual(["c", "a", "b"]);
    expect(result.items[0]).toMatchObject({
      platform: "youtube",
      durationSeconds: 29,
      title: "Video C",
      hasThumbnail: true,
      visualEvidence: {
        thumbnailTool: "get_content_thumbnail",
        framesTool: "get_video_frames",
        contentId: "c",
        thumbnailAvailable: true,
      },
    });
    expect(result.comparedVariables).toHaveLength(4);
    expect(result.visualEvidence).toMatchObject({
      thumbnailTool: "get_content_thumbnail",
      framesTool: "get_video_frames",
      transcriptTool: "get_content_transcript",
    });
    expect(serialized).not.toContain("raw-secret");
    expect(serialized).not.toContain("private-thumb");
    expect(serialized).not.toContain("private-video");
    expect(serialized).not.toContain("Entrada privada");
  });

  it("rechaza menos de 2 piezas, mas de 6 y duplicados que queden en una sola", async () => {
    await expect(getContentComparison({ contentIds: ["a"] })).rejects.toThrow(
      "La comparacion requiere entre 2 y 6 piezas distintas.",
    );
    await expect(
      getContentComparison({ contentIds: ["a", "b", "c", "d", "e", "f", "g"] }),
    ).rejects.toThrow("La comparacion requiere entre 2 y 6 piezas distintas.");
    await expect(getContentComparison({ contentIds: ["a", "a"] })).rejects.toThrow(
      "La comparacion requiere entre 2 y 6 piezas distintas.",
    );
  });

  it("falla si falta una pieza o si una conexion no esta activa", async () => {
    mocks.getContentDetail.mockImplementation(async (id: string) =>
      id === "missing" ? null : detail(contentItem(id, "instagram")),
    );

    await expect(getContentComparison({ contentIds: ["a", "missing"] })).rejects.toThrow(
      "No se encontro el contenido solicitado.",
    );

    mocks.getContentDetail.mockImplementation(async (id: string) => detail(contentItem(id, "instagram")));
    mocks.listPlatformConnections.mockResolvedValue([connection("tiktok")]);

    await expect(getContentComparison({ contentIds: ["a", "b"] })).rejects.toThrow(
      "La cuenta solicitada no existe o no esta activa.",
    );
  });
});
