import { describe, expect, it } from "vitest";
import { buildDashboardPerformanceFromDailyInsights } from "@/lib/daily-dashboard-performance";

describe("daily dashboard performance", () => {
  it("marca como pendientes los ultimos dias de Instagram aunque falten filas", () => {
    const performance = buildDashboardPerformanceFromDailyInsights(
      [
        { insightDate: "2026-04-01", platform: "instagram", connectionId: "connection-1", metrics: { views: 438 } },
        { insightDate: "2026-04-02", platform: "instagram", connectionId: "connection-1", metrics: { views: 835 } },
        { insightDate: "2026-04-03", platform: "instagram", connectionId: "connection-1", metrics: { views: 58 } },
      ],
      "month",
      "2026-04-05",
      new Date("2026-04-05T15:00:00.000Z"),
    );

    expect(performance.series).toHaveLength(5);
    expect(performance.availability.status).toBe("partial");
    expect(performance.availability.message).toContain("48 h");

    const day03 = performance.series.find((point) => point.label === "03/04");
    const day04 = performance.series.find((point) => point.label === "04/04");
    const day05 = performance.series.find((point) => point.label === "05/04");

    expect(day03?.isPending).toBe(true);
    expect(day03?.hasObservedData).toBe(true);
    expect(day04?.isPending).toBe(true);
    expect(day04?.hasObservedData).toBe(false);
    expect(day05?.isPending).toBe(true);
    expect(day05?.hasObservedData).toBe(false);
  });

  it("pondera la duracion promedio por vistas de la misma poblacion, no por dia/conexion", () => {
    const now = new Date("2026-04-02T15:00:00.000Z");
    const performance = buildDashboardPerformanceFromDailyInsights(
      [
        {
          insightDate: "2026-04-01",
          platform: "youtube",
          connectionId: "connection-1",
          metrics: { views: 10, averageViewDurationSeconds: 100 },
        },
        {
          insightDate: "2026-04-01",
          platform: "youtube",
          connectionId: "connection-2",
          metrics: { views: 1000, averageViewDurationSeconds: 10 },
        },
      ],
      "month",
      "2026-04-01",
      now,
    );

    // (10*100 + 1000*10) / (10 + 1000) = 10.891089...
    expect(performance.totals.averageViewDurationSeconds).toBeCloseTo(10.8911, 3);
    const day = performance.series.find((point) => point.label === "01/04");
    expect(day?.metrics.averageViewDurationSeconds).toBeCloseTo(10.8911, 3);
  });

  it("no inventa peso para filas con cero vistas", () => {
    const now = new Date("2026-05-01T12:00:00.000Z");
    const rows = [
      ...Array.from({ length: 29 }, (_, index) => ({
        insightDate: `2026-04-${String(index + 1).padStart(2, "0")}`,
        platform: "youtube" as const,
        connectionId: "connection-1",
        metrics: { views: 0, averageViewDurationSeconds: 999 },
      })),
      {
        insightDate: "2026-04-30",
        platform: "youtube" as const,
        connectionId: "connection-1",
        metrics: { views: 10, averageViewDurationSeconds: 100 },
      },
    ];
    const performance = buildDashboardPerformanceFromDailyInsights(rows, "month", "2026-04-30", now);
    expect(performance.totals.averageViewDurationSeconds).toBeCloseTo(100, 5);

    const allZero = buildDashboardPerformanceFromDailyInsights(
      rows.slice(0, 29),
      "month",
      "2026-04-30",
      now,
    );
    expect(allZero.totals.averageViewDurationSeconds).toBeNull();
  });
});
