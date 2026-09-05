import { describe, expect, it } from "vitest";
import { buildContentFormatPerformance } from "@/lib/content-format-performance";
import { SCRIPT_FORMATS } from "@/lib/scripts";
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
  it("groups metrics by the associated script format", () => {
    const performance = buildContentFormatPerformance([
      item({ contentFormat: "Entrevista", latestMetrics: { views: 120 } }),
      item({ id: "item-2", latestMetrics: { views: 80 } }),
    ], [
      { contentItemId: "item-1", format: "Talking head" },
      { contentItemId: "item-2", format: "Carrusel" },
    ]);

    expect(performance.views).toEqual([
      { format: "Talking head", value: 120, itemCount: 1, observedItemCount: 1 },
      { format: "Carrusel", value: 80, itemCount: 1, observedItemCount: 1 },
    ]);
  });

  it("excludes unlinked and unformatted scripts", () => {
    const performance = buildContentFormatPerformance([
      item({ id: "linked", latestMetrics: { views: 120, comments: 5 } }),
      item({ id: "unlinked", latestMetrics: { views: 1000 } }),
      item({ id: "blank-format", latestMetrics: { views: 900 } }),
    ], [
      { contentItemId: "linked", format: "Reel" },
      { contentItemId: "blank-format", format: "  " },
    ]);

    expect(performance.views).toEqual([
      { format: "Reel", value: 120, itemCount: 1, observedItemCount: 1 },
    ]);
  });

  it("keeps reach unavailable instead of substituting views", () => {
    const performance = buildContentFormatPerformance([
      item({ latestMetrics: { views: 120, comments: 5 } }),
    ], [{ contentItemId: "item-1", format: "Reel" }]);

    expect(performance.reach).toEqual([
      { format: "Reel", value: null, itemCount: 1, observedItemCount: 0 },
    ]);
  });

  it("keeps every canonical script format visible when it has no published metrics", () => {
    const performance = buildContentFormatPerformance([], [], [...SCRIPT_FORMATS]);

    expect(performance.views).toEqual(
      SCRIPT_FORMATS.map((format) => ({
        format,
        value: null,
        itemCount: 0,
        observedItemCount: 0,
      })),
    );
  });
});
