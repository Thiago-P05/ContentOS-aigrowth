import { describe, expect, it } from "vitest";
import {
  buildDashboardCards,
  DASHBOARD_PLATFORM_CARDS,
} from "@/lib/dashboard-cards";
import { createNullableDashboardMetricRecord } from "@/lib/dashboard-metrics";
import type { DashboardTrendMetricKey } from "@/lib/types";

function source({
  current = {},
  previous = {},
  previousMonth = {},
}: {
  current?: Partial<Record<DashboardTrendMetricKey, number | null>>;
  previous?: Partial<Record<DashboardTrendMetricKey, number | null>>;
  previousMonth?: Partial<Record<DashboardTrendMetricKey, number | null>>;
} = {}) {
  return {
    performanceTotals: { ...createNullableDashboardMetricRecord(), ...current },
    previousPeriodTotals: { ...createNullableDashboardMetricRecord(), ...previous },
    previousMonthTotals: { ...createNullableDashboardMetricRecord(), ...previousMonth },
  };
}

describe("dashboard platform cards", () => {
  it("uses the metric set of each platform and never mixes platforms", () => {
    const instagram = buildDashboardCards(source(), "instagram");
    const tiktok = buildDashboardCards(source(), "tiktok");
    const youtube = buildDashboardCards(source(), "youtube");

    expect(instagram.map((card) => card.key)).toEqual(
      DASHBOARD_PLATFORM_CARDS.instagram.map((card) => card.key),
    );
    expect(tiktok.map((card) => card.key)).toEqual(
      DASHBOARD_PLATFORM_CARDS.tiktok.map((card) => card.key),
    );
    expect(youtube.map((card) => card.key)).toEqual(
      DASHBOARD_PLATFORM_CARDS.youtube.map((card) => card.key),
    );

    expect(instagram.some((card) => card.key === "shareRate")).toBe(false);
    expect(tiktok.some((card) => card.key === "profileVisits")).toBe(false);
    expect(youtube.some((card) => card.key === "likeRate")).toBe(false);
  });

  it("compares summed metrics against the previous period", () => {
    const cards = buildDashboardCards(
      source({ current: { views: 1200 }, previous: { views: 1000 } }),
      "instagram",
    );
    const views = cards.find((card) => card.key === "views");

    expect(views?.value.replace(/\u00a0/g, " ")).toBe("1,2 K");
    expect(views?.comparison).toEqual({ value: 20, label: "vs. periodo ant." });
  });

  it.each([
    ["instagram", "engagementRate"],
    ["instagram", "profileCtr"],
    ["tiktok", "likeRate"],
    ["tiktok", "shareRate"],
  ] as const)("compares %s %s against the previous period, not the previous month", (platform, key) => {
    const card = (previous: number | null) => buildDashboardCards(
      source({ current: { [key]: 5 }, previous: { [key]: previous }, previousMonth: { [key]: 4 } }),
      platform,
    ).find((entry) => entry.key === key);

    expect(card(10)?.comparison).toEqual({ value: -50, label: "vs. periodo ant." });
    // No coverage for the previous window: no comparison borrowed from the month.
    expect(card(null)?.comparison).toBeNull();
  });

  it("avoids dividing by zero and hides comparisons for empty values", () => {
    const cards = buildDashboardCards(
      source({
        current: { views: 0, likes: 10 },
        previous: { views: 100, likes: 0 },
      }),
      "tiktok",
    );

    expect(cards.find((card) => card.key === "views")?.comparison).toBeNull();
    expect(cards.find((card) => card.key === "likes")?.comparison).toEqual({
      value: 100,
      label: "vs. periodo ant.",
    });
  });
});
