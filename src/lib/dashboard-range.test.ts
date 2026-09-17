import { describe, expect, it } from "vitest";
import {
  buildDashboardPerformanceSeries,
  filterItemsByDashboardRange,
  getDashboardPreviousAnchor,
  getDashboardRangeBounds,
  normalizeDashboardRange,
} from "@/lib/dashboard-range";

describe("dashboard range helpers", () => {
  it("normaliza valores invalidos a last30", () => {
    expect(normalizeDashboardRange("month")).toBe("month");
    expect(normalizeDashboardRange("cualquier-cosa")).toBe("last30");
    expect(normalizeDashboardRange(undefined)).toBe("last30");
  });

  it("filtra por mes actual en America/Buenos_Aires", () => {
    const items = [
      { publishedAt: "2026-03-02T14:00:00.000Z" },
      { publishedAt: "2026-02-27T23:30:00.000Z" },
    ];

    const filtered = filterItemsByDashboardRange(
      items,
      "month",
      null,
      new Date("2026-03-26T12:00:00.000Z"),
    );

    expect(filtered).toHaveLength(1);
    expect(filtered[0]?.publishedAt).toBe("2026-03-02T14:00:00.000Z");
  });

  it("construye la serie completa del mes con huecos en cero", () => {
    const series = buildDashboardPerformanceSeries(
      [
        { publishedAt: "2026-03-02T14:00:00.000Z", views: 120 },
        { publishedAt: "2026-03-05T15:00:00.000Z", views: 80 },
      ],
      "month",
      new Date("2026-03-05T18:00:00.000Z"),
    );

    expect(series).toHaveLength(5);
    expect(series[0]).toMatchObject({ label: "01/03", views: 0 });
    expect(series[1]).toMatchObject({ label: "02/03", views: 120 });
    expect(series[2]).toMatchObject({ label: "03/03", views: 0 });
    expect(series[3]).toMatchObject({ label: "04/03", views: 0 });
    expect(series[4]).toMatchObject({ label: "05/03", views: 80 });
  });

  it("range=all keeps unbounded start and end", () => {
    const bounds = getDashboardRangeBounds("all", null, new Date("2026-03-26T15:00:00.000Z"));
    expect(bounds.start).toBeNull();
    expect(bounds.end).toBeNull();
  });

  it("rolling 30/60/90 windows and previous periods stay date-only", () => {
    const now = new Date("2026-03-26T15:00:00.000Z");

    const last30 = getDashboardRangeBounds("last30", null, now);
    expect(last30.start?.toISOString().slice(0, 10)).toBe("2026-02-23");
    expect(last30.end?.toISOString().slice(0, 10)).toBe("2026-03-24");
    expect(getDashboardPreviousAnchor("last30", last30.anchor, now)).toBe("2026-02-22");

    const last60 = getDashboardRangeBounds("last60", null, now);
    expect(last60.start?.toISOString().slice(0, 10)).toBe("2026-01-24");
    expect(last60.end?.toISOString().slice(0, 10)).toBe("2026-03-24");

    const last90 = getDashboardRangeBounds("last90", null, now);
    expect(last90.start?.toISOString().slice(0, 10)).toBe("2025-12-25");
    expect(last90.end?.toISOString().slice(0, 10)).toBe("2026-03-24");
  });
});
