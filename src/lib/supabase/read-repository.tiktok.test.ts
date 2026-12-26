import { describe, expect, it } from "vitest";
import { buildTikTokSnapshotPerformanceInputs } from "@/lib/supabase/read-repository";
import type { ContentListItem } from "@/lib/types";
import type { SnapshotRow } from "@/lib/supabase/types";

const catalog: ContentListItem[] = [
  {
    id: "content-1",
    platform: "tiktok",
    connectionId: "connection-1",
    externalId: "video-1",
    publishedAt: "2026-01-01T12:00:00.000Z",
    title: null,
    description: null,
    caption: null,
    durationSeconds: null,
    permalink: null,
    thumbnailUrl: null,
    mediaUrl: null,
    status: "published",
    analysisStatus: "pending",
    analysisInputText: null,
    transcriptionStatus: "not_applicable",
    transcriptionModel: null,
    transcriptionError: null,
    transcriptionUpdatedAt: null,
    rawPayload: {},
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    latestMetrics: {},
    latestInsight: null,
  },
];

function snapshot(capturedAt: string, metrics: Record<string, number | null>): SnapshotRow {
  return {
    id: capturedAt,
    content_item_id: "content-1",
    source_platform: "tiktok",
    captured_at: capturedAt,
    metrics,
    raw_payload: {},
    created_at: capturedAt,
  };
}

describe("TikTok dashboard snapshots", () => {
  it("cuenta el primer snapshot como baseline cero si el contenido se publico dentro de la ventana", () => {
    const inputs = buildTikTokSnapshotPerformanceInputs(
      [
        snapshot("2026-01-02T10:00:00.000Z", { views: 100, likes: 10, saves: 3 }),
        snapshot("2026-01-04T10:00:00.000Z", { views: 145, likes: 16, saves: 8 }),
      ],
      catalog,
      { windowStart: "2026-01-01", windowEnd: "2026-01-31" },
    );

    expect(inputs).toEqual([
      {
        insightDate: "2026-01-02",
        platform: "tiktok",
        connectionId: "connection-1",
        metrics: { views: 100, likes: 10, saves: 3 },
      },
      {
        insightDate: "2026-01-04",
        platform: "tiktok",
        connectionId: "connection-1",
        metrics: { views: 45, likes: 6, saves: 5 },
      },
    ]);
  });

  it("usa el snapshot anterior fuera de ventana como baseline real y aporta solo el delta", () => {
    const inputs = buildTikTokSnapshotPerformanceInputs(
      [
        snapshot("2026-01-02T10:00:00.000Z", { views: 100, likes: 10 }),
        snapshot("2026-01-04T10:00:00.000Z", { views: 145, likes: 16 }),
      ],
      catalog,
      { windowStart: "2026-01-03", windowEnd: "2026-01-31" },
    );

    expect(inputs).toEqual([
      {
        insightDate: "2026-01-04",
        platform: "tiktok",
        connectionId: "connection-1",
        metrics: { views: 45, likes: 6 },
      },
    ]);
  });

  it("marca incertidumbre null si el contenido es anterior a la ventana y no hay snapshot previo", () => {
    const inputs = buildTikTokSnapshotPerformanceInputs(
      [snapshot("2026-01-04T10:00:00.000Z", { views: 100, likes: 10 })],
      catalog,
      { windowStart: "2026-01-03", windowEnd: "2026-01-31" },
    );

    expect(inputs).toEqual([
      {
        insightDate: "2026-01-04",
        platform: "tiktok",
        connectionId: "connection-1",
        metrics: { views: null, likes: null },
      },
    ]);
  });

  it("atribuye por fecha calendario ART y no por dia UTC", () => {
    const inputs = buildTikTokSnapshotPerformanceInputs(
      [
        snapshot("2026-01-02T10:00:00.000Z", { views: 100, likes: 10 }),
        snapshot("2026-01-04T02:00:00.000Z", { views: 145, likes: 16 }),
      ],
      catalog,
      { windowStart: "2026-01-01", windowEnd: "2026-01-31" },
    );

    expect(inputs.map((entry) => entry.insightDate)).toEqual(["2026-01-02", "2026-01-03"]);
  });
});
