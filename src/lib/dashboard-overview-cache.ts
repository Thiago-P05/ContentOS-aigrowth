import { isDashboardView, type DashboardView } from "@/lib/dashboard-view";
import type { DashboardRange, Platform } from "@/lib/types";

export type DashboardOverviewRequest = {
  range: DashboardRange;
  platform: Platform;
  connectionId?: string | null;
  anchor?: string | null;
};

export type DashboardOverviewLoader = (
  request: DashboardOverviewRequest,
) => Promise<DashboardView>;

/** Same freshness window as the server-side Redis snapshot. */
export const DASHBOARD_OVERVIEW_CLIENT_TTL_MS = 120_000;

const DEFAULT_MAX_ENTRIES = 6;

function encode(value: string) {
  return encodeURIComponent(value);
}

export function buildDashboardOverviewRequestKey(
  request: DashboardOverviewRequest,
): string {
  const connection = request.connectionId?.trim() || "all";
  const anchor = request.anchor?.trim() || "latest";
  return [
    request.range,
    request.platform,
    encode(connection),
    encode(anchor),
  ].join(":");
}

type CacheEntry = {
  view: DashboardView;
  storedAt: number;
};

export type DashboardOverviewCache = {
  /** Returns a fresh cached view without starting a request. */
  peek(request: DashboardOverviewRequest): DashboardView | null;
  /** Seeds one scoped key (server payload, tests). */
  prime(request: DashboardOverviewRequest, view: DashboardView, storedAt?: number): void;
  /** Returns the cached view or loads it once, deduping concurrent callers. */
  load(request: DashboardOverviewRequest): Promise<DashboardView>;
  /** Drops every entry and makes any in-flight response non-cacheable. */
  clear(): void;
  entryCount(): number;
  pendingCount(): number;
};

type CacheOptions = {
  ttlMs?: number;
  maxEntries?: number;
  now?: () => number;
};

/**
 * Client-side cache for dashboard platform switches.
 *
 * - Keys are scoped by range + platform + connection + anchor, so a platform
 *   can never read another platform's numbers.
 * - Concurrent loads for the same key share one request (hover + click).
 * - clear() advances a generation: responses started before a sync refresh
 *   may still reach their caller but can no longer re-seed stale data.
 */
export function createDashboardOverviewCache(
  loader: DashboardOverviewLoader,
  options: CacheOptions = {},
): DashboardOverviewCache {
  const ttlMs = options.ttlMs ?? DASHBOARD_OVERVIEW_CLIENT_TTL_MS;
  const maxEntries = options.maxEntries ?? DEFAULT_MAX_ENTRIES;
  const now = options.now ?? Date.now;
  const entries = new Map<string, CacheEntry>();
  const inFlight = new Map<string, Promise<DashboardView>>();
  let generation = 0;

  function trim() {
    while (entries.size > maxEntries) {
      const oldestKey = entries.keys().next().value;
      if (oldestKey === undefined) {
        return;
      }
      entries.delete(oldestKey);
    }
  }

  function peek(request: DashboardOverviewRequest): DashboardView | null {
    const key = buildDashboardOverviewRequestKey(request);
    const entry = entries.get(key);

    if (!entry) {
      return null;
    }

    if (now() - entry.storedAt > ttlMs) {
      entries.delete(key);
      return null;
    }

    return entry.view;
  }

  function prime(
    request: DashboardOverviewRequest,
    view: DashboardView,
    storedAt = now(),
  ) {
    const key = buildDashboardOverviewRequestKey(request);
    entries.delete(key);
    entries.set(key, { view, storedAt });
    trim();
  }

  function load(request: DashboardOverviewRequest): Promise<DashboardView> {
    const cached = peek(request);
    if (cached) {
      return Promise.resolve(cached);
    }

    const key = buildDashboardOverviewRequestKey(request);
    const pending = inFlight.get(key);
    if (pending) {
      return pending;
    }

    const requestGeneration = generation;
    const promise = (async () => {
      const view = await loader(request);
      if (!isDashboardView(view)) {
        throw new Error("Respuesta de dashboard invalida.");
      }
      if (view.selectedPlatform !== request.platform) {
        throw new Error("Respuesta de dashboard para otra plataforma.");
      }
      if (view.selectedRange !== request.range) {
        throw new Error("Respuesta de dashboard para otro rango.");
      }
      if (requestGeneration === generation) {
        prime(request, view);
      }
      return view;
    })().finally(() => {
      if (inFlight.get(key) === promise) {
        inFlight.delete(key);
      }
    });

    inFlight.set(key, promise);
    return promise;
  }

  function clear() {
    generation += 1;
    entries.clear();
    inFlight.clear();
  }

  return {
    peek,
    prime,
    load,
    clear,
    entryCount: () => entries.size,
    pendingCount: () => inFlight.size,
  };
}
