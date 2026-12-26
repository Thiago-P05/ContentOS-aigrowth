import { describe, expect, it } from "vitest";
import {
  isDashboardView,
  toDashboardContentRow,
  toDashboardView,
} from "@/lib/dashboard-view";
import type { ContentListItem, DashboardOverview } from "@/lib/types";

function makeItem(
  overrides: Partial<ContentListItem> & {
    rawPayload?: Record<string, unknown>;
    insightText?: string;
  } = {},
): ContentListItem {
  const { rawPayload, insightText, ...rest } = overrides;

  return {
    id: "item-1",
    platform: "instagram",
    connectionId: "connection-1",
    externalId: "external-1",
    publishedAt: "2026-12-01T12:00:00.000Z",
    title: "Titulo",
    description: "Descripcion",
    caption: "Caption del post",
    durationSeconds: 30,
    permalink: null,
    thumbnailUrl: "https://img.test/1.jpg",
    mediaUrl: null,
    contentFormat: "Reel",
    status: "published",
    analysisStatus: "ready",
    analysisInputText: null,
    transcriptionStatus: "ready",
    transcriptionModel: null,
    transcriptionError: null,
    transcriptionUpdatedAt: null,
    rawPayload: rawPayload ?? { media_product_type: "REELS" },
    createdAt: "2026-12-01T12:00:00.000Z",
    updatedAt: "2026-12-01T12:00:00.000Z",
    latestMetrics: { views: 1000, likes: 50, comments: 3 },
    latestInsight: {
      id: "insight-1",
      contentItemId: "item-1",
      summary: insightText ?? "Resumen",
      strengths: ["a"],
      weaknesses: [],
      improvements: [],
      topics: ["tema"],
      hooks: [],
      hookType: null,
      hookAssessment: null,
      evidenceMode: "text_only",
      confidence: 0.9,
      model: "test",
      videoPotential: null,
      rawPayload: {},
      createdAt: "2026-12-01T12:00:00.000Z",
      updatedAt: "2026-12-01T12:00:00.000Z",
    },
    ...rest,
  };
}

function makeOverview(items: ContentListItem[]): DashboardOverview {
  return {
    configured: true,
    missingEnv: [],
    setupIssues: [],
    generatedAt: "2026-12-13T10:00:00.000Z",
    selectedRange: "last30",
    selectedPlatform: "instagram",
    selectedConnectionId: "connection-1",
    selectedAnchor: "2026-12-11",
    latestDataAnchor: "2026-12-11",
    availableConnections: [],
    allTimePublishedItems: items.length,
    totals: {
      publishedItems: items.length,
      analyzedItems: items.length,
      totalViews: 1000,
      totalComments: 3,
      avgEngagementRate: 5,
      avgWatchTimeMs: null,
    },
    performanceTotals: { views: 1000 },
    monthPerformanceTotals: { views: 1000 },
    previousPeriodTotals: { views: 900 },
    previousMonthTotals: { views: 800 },
    performanceAvailability: { status: "ok", message: "" },
    platformBreakdown: [{ platform: "instagram", count: items.length }],
    performanceSeries: [],
    contentFormatPerformance: { views: [], comments: [], reach: [] },
    topContent: items,
    recentComments: [],
    lastSyncRuns: [],
    followersLost: null,
    connectionViewTotals: [],
  } as unknown as DashboardOverview;
}

describe("dashboard view projection", () => {
  it("keeps the fields the table renders and derives the content kind", () => {
    const row = toDashboardContentRow(makeItem());

    expect(row).toEqual({
      id: "item-1",
      platform: "instagram",
      publishedAt: "2026-12-01T12:00:00.000Z",
      title: "Titulo",
      caption: "Caption del post",
      description: "Descripcion",
      thumbnailUrl: "https://img.test/1.jpg",
      latestMetrics: { views: 1000, likes: 50, comments: 3 },
      kind: "Reel",
      kindCriterion: null,
    });
    expect(row).not.toHaveProperty("rawPayload");
    expect(row).not.toHaveProperty("latestInsight");
  });

  it("derives the kind with the same rules as the content library", () => {
    expect(
      toDashboardContentRow(
        makeItem({ platform: "tiktok", rawPayload: { media_type: 2 } }),
      ).kind,
    ).toBe("Carrusel");
    expect(
      toDashboardContentRow(
        makeItem({ platform: "youtube", rawPayload: {} }),
      ).kind,
    ).toBe("Short operativo (≤5 min)");
    expect(
      toDashboardContentRow(
        makeItem({ platform: "youtube", durationSeconds: null, rawPayload: { status: { privacyStatus: "public" } } }),
      ).kind,
    ).toBe("Duración desconocida");
    expect(
      toDashboardContentRow(
        makeItem({ platform: "youtube", durationSeconds: 301, rawPayload: { status: { privacyStatus: "public" } } }),
      ).kind,
    ).toBe("Video (>5 min)");
  });

  it("removes the heavy per-item payloads from the serialized dashboard", () => {
    const items = Array.from({ length: 30 }, (_, index) =>
      makeItem({
        id: `item-${index}`,
        rawPayload: { media_product_type: "REELS", blob: "x".repeat(4000) },
        insightText: "y".repeat(2000),
      }),
    );
    const overview = makeOverview(items);
    const view = toDashboardView(overview);

    const before = JSON.stringify(overview).length;
    const after = JSON.stringify(view).length;

    expect(view.topContent).toHaveLength(items.length);
    expect(after).toBeLessThan(before * 0.15);
    // Non-catalog fields are passed through untouched.
    expect(view.performanceTotals).toBe(overview.performanceTotals);
    expect(view.selectedPlatform).toBe(overview.selectedPlatform);
  });

  it("rejects error payloads and malformed views", () => {
    expect(isDashboardView({ error: "Unauthorized" })).toBe(false);
    expect(isDashboardView(null)).toBe(false);
    expect(
      isDashboardView(toDashboardView(makeOverview([makeItem()]))),
    ).toBe(true);
  });
});
