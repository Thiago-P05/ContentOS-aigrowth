import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DashboardOverview } from "@/lib/types";

const mocks = vi.hoisted(() => ({
  requireAllowedPageUser: vi.fn(async () => ({ id: "user-1" })),
  getDashboardOverview: vi.fn(),
}));

vi.mock("@/lib/server-auth", () => ({
  requireAllowedPageUser: mocks.requireAllowedPageUser,
}));

vi.mock("@/lib/supabase/repository", () => ({
  getDashboardOverview: mocks.getDashboardOverview,
}));

import { loadDashboardView } from "./actions";

function makeOverview(): DashboardOverview {
  return {
    configured: true,
    missingEnv: [],
    setupIssues: [],
    generatedAt: "2026-12-13T10:00:00.000Z",
    selectedRange: "last30",
    selectedPlatform: "instagram",
    selectedConnectionId: null,
    selectedAnchor: null,
    latestDataAnchor: null,
    availableConnections: [],
    allTimePublishedItems: 1,
    totals: {
      publishedItems: 1,
      analyzedItems: 0,
      totalViews: 10,
      totalComments: 0,
      avgEngagementRate: null,
      avgWatchTimeMs: null,
    },
    performanceTotals: {},
    monthPerformanceTotals: {},
    previousPeriodTotals: {},
    previousMonthTotals: {},
    performanceAvailability: { status: "ok", message: "" },
    platformBreakdown: [],
    performanceSeries: [],
    contentFormatPerformance: { views: [], comments: [], reach: [] },
    topContent: [
      {
        id: "item-1",
        platform: "instagram",
        connectionId: null,
        externalId: "ext-1",
        publishedAt: "2026-12-01T12:00:00.000Z",
        title: "Post",
        description: null,
        caption: "Caption",
        durationSeconds: 10,
        permalink: null,
        thumbnailUrl: null,
        mediaUrl: null,
        contentFormat: "Reel",
        status: "published",
        analysisStatus: "ready",
        analysisInputText: null,
        transcriptionStatus: "ready",
        transcriptionModel: null,
        transcriptionError: null,
        transcriptionUpdatedAt: null,
        rawPayload: { media_product_type: "REELS", blob: "x".repeat(500) },
        createdAt: "2026-12-01T12:00:00.000Z",
        updatedAt: "2026-12-01T12:00:00.000Z",
        latestMetrics: { views: 10 },
        latestInsight: null,
      },
    ],
    recentComments: [],
    lastSyncRuns: [],
    followersLost: null,
    connectionViewTotals: [],
  } as unknown as DashboardOverview;
}

describe("dashboard server action", () => {
  beforeEach(() => {
    mocks.requireAllowedPageUser.mockClear();
    mocks.getDashboardOverview.mockReset();
    mocks.getDashboardOverview.mockResolvedValue(makeOverview());
  });

  it("never reads legacy metrics if the page guard rejects the active workspace", async () => {
    mocks.requireAllowedPageUser.mockRejectedValueOnce(new Error("workspace redirect"));
    await expect(loadDashboardView({ platform: "tiktok" })).rejects.toThrow("workspace redirect");
    expect(mocks.getDashboardOverview).not.toHaveBeenCalled();
  });

  it("authenticates before reading data", async () => {
    await loadDashboardView({ range: "last30", platform: "instagram" });

    expect(mocks.requireAllowedPageUser).toHaveBeenCalledTimes(1);
    expect(mocks.getDashboardOverview).toHaveBeenCalledTimes(1);
  });

  it("normalizes every untrusted filter and caps the connection id", async () => {
    await loadDashboardView({
      range: "not-a-range",
      platform: "twitter",
      connectionId: "x".repeat(201),
      anchor: "not-a-date",
    });

    expect(mocks.getDashboardOverview).toHaveBeenCalledWith(
      "last30",
      "instagram",
      null,
      null,
    );
  });

  it("passes valid filters and returns the slim dashboard view", async () => {
    const view = await loadDashboardView({
      range: "last90",
      platform: "youtube",
      connectionId: "connection-1",
      anchor: "2026-12-11",
    });

    expect(mocks.getDashboardOverview).toHaveBeenCalledWith(
      "last90",
      "youtube",
      "connection-1",
      "2026-12-11",
    );
    expect(view.topContent).toHaveLength(1);
    expect(view.topContent[0]).toMatchObject({
      id: "item-1",
      kind: "Reel",
      latestMetrics: { views: 10 },
    });
    expect(view.topContent[0]).not.toHaveProperty("rawPayload");
    expect(view.topContent[0]).not.toHaveProperty("latestInsight");
  });
});
