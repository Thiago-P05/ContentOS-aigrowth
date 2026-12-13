import { describe, expect, it } from "vitest";
import { buildDashboardHref } from "@/lib/dashboard-links";

describe("dashboard links", () => {
  it("keeps the range and drops the account when switching platform", () => {
    expect(
      buildDashboardHref({
        range: "last60",
        platform: "tiktok",
        connectionId: null,
      }),
    ).toBe("/dashboard?range=last60&platform=tiktok");
  });

  it("omits the default range and keeps an account for filter navigation", () => {
    expect(
      buildDashboardHref({
        range: "all",
        platform: "youtube",
        connectionId: "connection-1",
      }),
    ).toBe("/dashboard?platform=youtube&connection=connection-1");
  });

  it("does not attach an account to the aggregate platform filter", () => {
    expect(
      buildDashboardHref({
        range: "last30",
        platform: "all",
        connectionId: "connection-1",
      }),
    ).toBe("/dashboard?range=last30&platform=all");
  });
});
