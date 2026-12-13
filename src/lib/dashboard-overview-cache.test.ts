import { describe, expect, it, vi } from "vitest";
import {
  buildDashboardOverviewRequestKey,
  createDashboardOverviewCache,
  type DashboardOverviewRequest,
} from "@/lib/dashboard-overview-cache";
import type { DashboardView } from "@/lib/dashboard-view";
import type { DashboardRange, Platform } from "@/lib/types";

function makeView(platform: Platform, range: DashboardRange = "last30"): DashboardView {
  return {
    selectedPlatform: platform,
    generatedAt: "2026-12-13T10:00:00.000Z",
    performanceTotals: {},
    performanceSeries: [],
    topContent: [],
    availableConnections: [],
    selectedRange: range,
  } as unknown as DashboardView;
}

function request(
  platform: Platform,
  overrides: Partial<DashboardOverviewRequest> = {},
): DashboardOverviewRequest {
  return {
    range: "last30" as DashboardRange,
    platform,
    connectionId: null,
    anchor: null,
    ...overrides,
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("dashboard overview client cache", () => {
  it("serves a repeated platform switch without another request", async () => {
    const loader = vi.fn(async (input: DashboardOverviewRequest) =>
      makeView(input.platform),
    );
    const cache = createDashboardOverviewCache(loader);

    await cache.load(request("instagram"));
    const second = await cache.load(request("instagram"));

    expect(loader).toHaveBeenCalledTimes(1);
    expect(second.selectedPlatform).toBe("instagram");
  });

  it("dedupes a hover prefetch and a click for the same platform", async () => {
    const pending = deferred<DashboardView>();
    const loader = vi.fn(() => pending.promise);
    const cache = createDashboardOverviewCache(loader);

    const hover = cache.load(request("tiktok"));
    const click = cache.load(request("tiktok"));

    expect(loader).toHaveBeenCalledTimes(1);
    expect(cache.pendingCount()).toBe(1);

    const view = makeView("tiktok");
    pending.resolve(view);

    await expect(hover).resolves.toBe(view);
    await expect(click).resolves.toBe(view);
    expect(cache.pendingCount()).toBe(0);
  });

  it("keeps each platform in its own key and never reuses another platform", async () => {
    const loader = vi.fn(async (input: DashboardOverviewRequest) =>
      makeView(input.platform),
    );
    const cache = createDashboardOverviewCache(loader);

    const instagram = await cache.load(request("instagram"));
    const tiktok = await cache.load(request("tiktok"));
    const repeated = await cache.load(request("instagram"));

    expect(loader).toHaveBeenCalledTimes(2);
    expect(instagram.selectedPlatform).toBe("instagram");
    expect(tiktok.selectedPlatform).toBe("tiktok");
    expect(repeated).toBe(instagram);
  });

  it("scopes the key by range, connection and anchor", async () => {
    const loader = vi.fn(async (input: DashboardOverviewRequest) =>
      makeView(input.platform, input.range),
    );
    const cache = createDashboardOverviewCache(loader);

    await cache.load(request("instagram"));
    await cache.load(request("instagram", { connectionId: "connection-1" }));
    await cache.load(request("instagram", { anchor: "2026-12-01" }));
    await cache.load(request("instagram", { range: "last60" }));

    expect(loader).toHaveBeenCalledTimes(4);
    expect(
      new Set([
        buildDashboardOverviewRequestKey(request("instagram")),
        buildDashboardOverviewRequestKey(
          request("instagram", { connectionId: "connection-1" }),
        ),
        buildDashboardOverviewRequestKey(
          request("instagram", { anchor: "2026-12-01" }),
        ),
        buildDashboardOverviewRequestKey(
          request("instagram", { range: "last60" }),
        ),
      ]).size,
    ).toBe(4);
  });

  it("expires entries after the TTL", async () => {
    let now = 0;
    const loader = vi.fn(async (input: DashboardOverviewRequest) =>
      makeView(input.platform),
    );
    const cache = createDashboardOverviewCache(loader, {
      ttlMs: 100,
      now: () => now,
    });

    await cache.load(request("instagram"));
    now = 100;
    expect(cache.peek(request("instagram"))).not.toBeNull();

    now = 101;
    expect(cache.peek(request("instagram"))).toBeNull();
    await cache.load(request("instagram"));

    expect(loader).toHaveBeenCalledTimes(2);
  });

  it("rejects malformed responses and does not cache the error", async () => {
    const loader = vi
      .fn()
      .mockResolvedValueOnce({ error: "Unauthorized" } as unknown as DashboardView)
      .mockResolvedValueOnce(makeView("instagram"));
    const cache = createDashboardOverviewCache(loader);

    await expect(cache.load(request("instagram"))).rejects.toThrow(
      "Respuesta de dashboard invalida.",
    );
    expect(cache.entryCount()).toBe(0);

    await expect(cache.load(request("instagram"))).resolves.toMatchObject({
      selectedPlatform: "instagram",
    });
    expect(loader).toHaveBeenCalledTimes(2);
  });

  it("refuses a response for a different platform instead of showing cross metrics", async () => {
    const loader = vi.fn(async () => makeView("tiktok"));
    const cache = createDashboardOverviewCache(loader);

    await expect(cache.load(request("instagram"))).rejects.toThrow(
      "Respuesta de dashboard para otra plataforma.",
    );
    expect(cache.entryCount()).toBe(0);
  });

  it("refuses a response for a different range instead of showing cross-period metrics", async () => {
    const loader = vi.fn(async () => makeView("instagram"));
    const cache = createDashboardOverviewCache(loader);

    await expect(
      cache.load(request("instagram", { range: "last60" })),
    ).rejects.toThrow("Respuesta de dashboard para otro rango.");
    expect(cache.entryCount()).toBe(0);
  });

  it("cannot re-seed data from a request that started before a sync refresh", async () => {
    const pending = deferred<DashboardView>();
    const loader = vi.fn(() => pending.promise);
    const cache = createDashboardOverviewCache(loader);

    const stale = cache.load(request("tiktok"));
    cache.clear();
    pending.resolve(makeView("tiktok"));

    await stale;
    expect(cache.entryCount()).toBe(0);

    const fresh = await cache.load(request("tiktok"));
    expect(fresh.selectedPlatform).toBe("tiktok");
    expect(loader).toHaveBeenCalledTimes(2);
  });
});
