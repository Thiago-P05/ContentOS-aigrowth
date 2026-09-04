import { describe, expect, it } from "vitest";
import { buildContentFormatPerformance } from "@/lib/content-format-performance";
import type { ContentListItem } from "@/lib/types";

function item(overrides: Partial<ContentListItem>): ContentListItem {
  return {
    id: "item-1",
    platform: "instagram",
    connectionId: "connection-1",
    externalId: "external-1",
    publishedAt: "2026-09-01T00:00:00.000Z",
    title: null,
    description: null,
    caption: null,
    durationSeconds: null,
    permalink: null,
    thumbnailUrl: null,
    mediaUrl: null,
    contentFormat: null,
    status: "published",
    analysisStatus: "pending",
    analysisInputText: null,
    transcriptionStatus: "not_applicable",
    transcriptionModel: null,
    transcriptionError: null,
    transcriptionUpdatedAt: null,
    rawPayload: { media_product_type: "REELS" },
    createdAt: "2026-09-01T00:00:00.000Z",
    updatedAt: "2026-09-01T00:00:00.000Z",
    latestMetrics: {},
    latestInsight: null,
    ...overrides,
  };
}

describe("buildContentFormatPerformance", () => {
  it("uses an explicit format before the inferred media kind", () => {
    const performance = buildContentFormatPerformance([
      item({ contentFormat: "Entrevista", latestMetrics: { views: 120 } }),
      item({ id: "item-2", latestMetrics: { views: 80 } }),
    ]);

    expect(performance.views).toEqual([
      { format: "Entrevista", value: 120, itemCount: 1, observedItemCount: 1 },
      { format: "Reel", value: 80, itemCount: 1, observedItemCount: 1 },
    ]);
  });

  it("keeps reach unavailable instead of substituting views", () => {
    const performance = buildContentFormatPerformance([
      item({ latestMetrics: { views: 120, comments: 5 } }),
    ]);

    expect(performance.reach).toEqual([
      { format: "Reel", value: null, itemCount: 1, observedItemCount: 0 },
    ]);
  });
});
