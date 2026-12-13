import { describe, expect, it, vi } from "vitest";
import {
  buildDashboardSyncRefreshHref,
  DASHBOARD_SYNC_REFRESH_PARAM,
  refreshDashboardAfterSync,
  stripDashboardSyncRefreshParam,
} from "@/lib/dashboard-refresh";

describe("dashboard sync refresh", () => {
  it("adds a unique marker while preserving range, platform and account filters", () => {
    const href = buildDashboardSyncRefreshHref(
      "/dashboard?range=last60&platform=instagram&connection=cuenta-a",
      123,
    );

    expect(href).toBe(
      `/dashboard?range=last60&platform=instagram&connection=cuenta-a&${DASHBOARD_SYNC_REFRESH_PARAM}=123`,
    );
  });

  it("works from an absolute URL with no query or filters", () => {
    expect(buildDashboardSyncRefreshHref("http://localhost:3000/dashboard", 42)).toBe(
      "/dashboard?_sync=42",
    );
  });

  it("replaces an existing marker instead of stacking it", () => {
    const href = buildDashboardSyncRefreshHref("/dashboard?_sync=old#posts", 456);

    expect(href).toBe("/dashboard?_sync=456#posts");
    expect(new URL(href, "http://local").searchParams.getAll("_sync")).toEqual(["456"]);
  });

  it("returns all parameters but the internal marker when cleaning", () => {
    expect(
      stripDashboardSyncRefreshParam(
        "/dashboard?range=last30&platform=tiktok&_sync=123#posts",
      ),
    ).toBe("/dashboard?range=last30&platform=tiktok#posts");
  });

  it("leaves a URL without the marker untouched", () => {
    const href = "/dashboard?range=last30&platform=tiktok";
    expect(stripDashboardSyncRefreshParam(href)).toBe(href);
  });

  it("navigates instead of calling the refresh that Next 16 can drop", () => {
    const router = { refresh: vi.fn(), replace: vi.fn() };
    refreshDashboardAfterSync(router, "http://localhost/dashboard?range=last30", 789);

    expect(router.replace).toHaveBeenCalledWith(
      "/dashboard?range=last30&_sync=789",
      { scroll: false },
    );
    expect(router.refresh).not.toHaveBeenCalled();
  });

  it("falls back to refresh outside the browser", () => {
    const router = { refresh: vi.fn(), replace: vi.fn() };
    refreshDashboardAfterSync(router, null, 789);

    expect(router.refresh).toHaveBeenCalledTimes(1);
    expect(router.replace).not.toHaveBeenCalled();
  });
});
