import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildDashboardQueryEnvelope,
  getDashboardOverview,
  getDashboardOverviewFresh,
} from "@/lib/supabase/read-repository";
import type { ContentRow, PlatformCommentRow, PlatformDailyInsightRow, SnapshotRow } from "@/lib/supabase/types";
import type { ConnectionRow } from "@/lib/supabase/types";
import type { DashboardOverview, DashboardRange, Platform } from "@/lib/types";

const { getSupabaseAdminMock, cacheMocks } = vi.hoisted(() => ({
  getSupabaseAdminMock: vi.fn(),
  cacheMocks: {
    getCachedJson: vi.fn(async () => null),
    getDashboardCacheGeneration: vi.fn(async () => 0),
    setCachedJson: vi.fn(async () => {}),
  },
}));

vi.mock("@/lib/env", async () => {
  const actual = await vi.importActual<typeof import("@/lib/env")>("@/lib/env");
  return {
    ...actual,
    hasSupabaseConfig: () => true,
    getMissingEnvKeys: () => [],
    hasInstagramLegacyConfig: () => false,
  };
});

vi.mock("@/lib/supabase/admin", () => ({
  getSupabaseAdmin: getSupabaseAdminMock,
}));

vi.mock("@/lib/cache/read-cache", async () => {
  const actual = await vi.importActual<typeof import("@/lib/cache/read-cache")>(
    "@/lib/cache/read-cache",
  );
  return {
    ...actual,
    getCachedJson: cacheMocks.getCachedJson,
    getDashboardCacheGeneration: cacheMocks.getDashboardCacheGeneration,
    setCachedJson: cacheMocks.setCachedJson,
  };
});

vi.mock("react", async () => {
  const actual = await vi.importActual<typeof import("react")>("react");
  return {
    ...actual,
    cache: <T extends (...args: never[]) => unknown>(fn: T) => fn,
  };
});

vi.mock("next/server", () => ({
  after: () => {},
}));

type MockCall = {
  table: string;
  head: boolean;
  maybeSingle: boolean;
  eq: Record<string, unknown>;
  in: Record<string, unknown[]>;
  gte: Record<string, unknown>;
  lte: Record<string, unknown>;
};

type FixtureState = {
  connections: ConnectionRow[];
  content: ContentRow[];
  snapshots: SnapshotRow[];
  daily: PlatformDailyInsightRow[];
  comments: PlatformCommentRow[];
  calls: MockCall[];
};

const state: FixtureState = {
  connections: [],
  content: [],
  snapshots: [],
  daily: [],
  comments: [],
  calls: [],
};

const NOW = new Date("2026-03-26T15:00:00.000Z");

function rowsForTable(table: string): Array<Record<string, unknown>> {
  switch (table) {
    case "platform_connections":
      return state.connections;
    case "content_items":
      return state.content;
    case "latest_content_metric_snapshots":
    case "content_metric_snapshots":
      return state.snapshots;
    case "platform_daily_insights":
      return state.daily;
    case "platform_comments":
      return state.comments;
    case "ai_insights":
    case "content_scripts":
      return [];
    default:
      return [];
  }
}

function compareValues(left: unknown, right: unknown) {
  return String(left ?? "").localeCompare(String(right ?? ""));
}

function execute(call: MockCall & { orders: Array<{ column: string; ascending: boolean }>; limit: number | null; offset: number }) {
  let rows = rowsForTable(call.table).filter((row) => {
    for (const [column, value] of Object.entries(call.eq)) {
      if (row[column] !== value) {
        return false;
      }
    }
    for (const [column, values] of Object.entries(call.in)) {
      if (!values.includes(row[column])) {
        return false;
      }
    }
    for (const [column, value] of Object.entries(call.gte)) {
      if (compareValues(row[column], value) < 0) {
        return false;
      }
    }
    for (const [column, value] of Object.entries(call.lte)) {
      if (compareValues(row[column], value) > 0) {
        return false;
      }
    }
    return true;
  });

  for (const order of [...call.orders].reverse()) {
    rows = [...rows].sort((left, right) => {
      const compared = compareValues(left[order.column], right[order.column]);
      return order.ascending ? compared : -compared;
    });
  }

  if (typeof call.limit === "number") {
    rows = rows.slice(call.offset, call.offset + call.limit);
  }

  if (call.head) {
    return { data: null, count: rows.length, error: null };
  }

  if (call.maybeSingle) {
    return { data: rows[0] ?? null, error: null };
  }

  return { data: rows, error: null };
}

function createQuery(table: string) {
  const call: MockCall & {
    orders: Array<{ column: string; ascending: boolean }>;
    limit: number | null;
    offset: number;
  } = {
    table,
    head: false,
    maybeSingle: false,
    eq: {},
    in: {},
    gte: {},
    lte: {},
    orders: [],
    limit: null,
    offset: 0,
  };
  state.calls.push(call);

  const query = {
    select(_columns?: string, options?: { count?: string; head?: boolean }) {
      call.head = Boolean(options?.head);
      return query;
    },
    eq(column: string, value: unknown) {
      call.eq[column] = value;
      return query;
    },
    in(column: string, values: unknown[]) {
      call.in[column] = values;
      return query;
    },
    gte(column: string, value: unknown) {
      call.gte[column] = value;
      return query;
    },
    lte(column: string, value: unknown) {
      call.lte[column] = value;
      return query;
    },
    order(column: string, options?: { ascending?: boolean }) {
      call.orders.push({ column, ascending: options?.ascending !== false });
      return query;
    },
    limit(value: number) {
      call.limit = value;
      return query;
    },
    range(from: number, to: number) {
      call.offset = from;
      call.limit = to - from + 1;
      return query;
    },
    maybeSingle() {
      call.maybeSingle = true;
      return Promise.resolve(execute(call));
    },
    then(resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) {
      try {
        return Promise.resolve(execute(call)).then(resolve, reject);
      } catch (error) {
        return Promise.reject(error).then(resolve, reject);
      }
    },
  };

  return query;
}

function connection(id: string, platform: Platform, username: string): ConnectionRow {
  return {
    id,
    platform,
    account_external_id: id,
    account_username: username,
    display_name: username,
    access_token_encrypted: "token",
    refresh_token_encrypted: null,
    token_expires_at: null,
    refresh_token_expires_at: null,
    scopes: [],
    status: "active",
    raw_profile: {},
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:00:00.000Z",
  };
}

function content(partial: {
  id: string;
  platform: Platform;
  connectionId: string;
  publishedAt: string;
  status?: string;
  rawPayload?: Record<string, unknown>;
  durationSeconds?: number | null;
}): ContentRow {
  return {
    id: partial.id,
    platform: partial.platform,
    connection_id: partial.connectionId,
    external_id: partial.id,
    published_at: partial.publishedAt,
    title: partial.id,
    description: null,
    caption: null,
    duration_seconds: partial.durationSeconds ?? null,
    permalink: null,
    thumbnail_url: null,
    media_url: null,
    content_format: null,
    status: partial.status ?? "published",
    analysis_status: "pending",
    analysis_input_text: null,
    transcription_status: "not_applicable",
    transcription_model: null,
    transcription_error: null,
    transcription_updated_at: null,
    raw_payload: partial.rawPayload ?? {},
    created_at: partial.publishedAt,
    updated_at: partial.publishedAt,
  };
}

function snapshot(partial: {
  id: string;
  contentItemId: string;
  platform: Platform;
  capturedAt: string;
  views: number;
  metrics?: Record<string, number | null>;
}): SnapshotRow {
  return {
    id: partial.id,
    content_item_id: partial.contentItemId,
    source_platform: partial.platform,
    captured_at: partial.capturedAt,
    metrics: partial.metrics ?? { views: partial.views, likes: Math.round(partial.views / 10) },
    raw_payload: {},
    created_at: partial.capturedAt,
  };
}

function daily(partial: {
  id: string;
  platform: Platform;
  connectionId: string;
  insightDate: string;
  views: number;
  likes?: number;
  comments?: number;
  reach?: number;
  followerCount?: number;
  averageViewDurationSeconds?: number | null;
  rawPayload?: Record<string, unknown>;
}): PlatformDailyInsightRow {
  return {
    id: partial.id,
    platform: partial.platform,
    connection_id: partial.connectionId,
    insight_date: partial.insightDate,
    period: "day",
    views: partial.views,
    impressions: partial.views,
    reach: partial.reach ?? partial.views,
    content_interactions: partial.likes ?? 0,
    likes: partial.likes ?? 0,
    comments: partial.comments ?? 0,
    shares: 0,
    saves: 0,
    profile_visits: 0,
    link_clicks: 0,
    follows: 0,
    follower_count: partial.followerCount ?? 100,
    watch_time_minutes: null,
    average_view_duration_seconds: partial.averageViewDurationSeconds ?? null,
    raw_payload: partial.rawPayload ?? {},
    subscribers_gained: null,
    subscribers_lost: null,
    created_at: `${partial.insightDate}T00:00:00.000Z`,
    updated_at: `${partial.insightDate}T00:00:00.000Z`,
  };
}

function comment(partial: {
  id: string;
  platform: Platform;
  connectionId: string;
  contentItemId: string;
  commentedAt: string;
}): PlatformCommentRow {
  return {
    id: partial.id,
    platform: partial.platform,
    connection_id: partial.connectionId,
    content_item_id: partial.contentItemId,
    external_comment_id: partial.id,
    author_username: "viewer",
    author_display_name: "Viewer",
    text: "nice",
    commented_at: partial.commentedAt,
    like_count: 0,
    is_reply: false,
    parent_comment_external_id: null,
    raw_payload: {},
    created_at: partial.commentedAt,
    updated_at: partial.commentedAt,
  };
}

function loadStandardFixture() {
  state.connections = [
    connection("ig-1", "instagram", "cuenta-a"),
    connection("ig-2", "instagram", "other.account"),
    connection("tt-1", "tiktok", "tiktoker"),
  ];
  state.content = [
    content({ id: "ig-old", platform: "instagram", connectionId: "ig-1", publishedAt: "2025-06-15T12:00:00.000Z" }),
    content({ id: "ig-prev-month", platform: "instagram", connectionId: "ig-1", publishedAt: "2026-02-10T12:00:00.000Z" }),
    content({ id: "ig-current", platform: "instagram", connectionId: "ig-1", publishedAt: "2026-03-10T12:00:00.000Z" }),
    content({ id: "ig2-current", platform: "instagram", connectionId: "ig-2", publishedAt: "2026-03-11T12:00:00.000Z" }),
    content({ id: "tt-current", platform: "tiktok", connectionId: "tt-1", publishedAt: "2026-03-12T12:00:00.000Z" }),
  ];
  state.snapshots = [
    snapshot({ id: "ig-old-snap", contentItemId: "ig-old", platform: "instagram", capturedAt: "2025-06-16T00:00:00.000Z", views: 5000 }),
    snapshot({ id: "ig-prev-snap", contentItemId: "ig-prev-month", platform: "instagram", capturedAt: "2026-02-11T00:00:00.000Z", views: 40 }),
    snapshot({ id: "ig-current-snap", contentItemId: "ig-current", platform: "instagram", capturedAt: "2026-03-11T00:00:00.000Z", views: 70 }),
    snapshot({ id: "ig2-current-snap", contentItemId: "ig2-current", platform: "instagram", capturedAt: "2026-03-12T00:00:00.000Z", views: 15 }),
    snapshot({ id: "tt-baseline-snap", contentItemId: "tt-current", platform: "tiktok", capturedAt: "2026-01-20T00:00:00.000Z", views: 100 }),
    snapshot({ id: "tt-current-snap", contentItemId: "tt-current", platform: "tiktok", capturedAt: "2026-03-15T00:00:00.000Z", views: 145 }),
  ];
  state.daily = [
    daily({ id: "ig-old-day", platform: "instagram", connectionId: "ig-1", insightDate: "2025-06-15", views: 9999, likes: 99, followerCount: 50 }),
    daily({ id: "ig-prev-day", platform: "instagram", connectionId: "ig-1", insightDate: "2026-02-10", views: 100, likes: 10, followerCount: 80 }),
    daily({ id: "ig-current-day", platform: "instagram", connectionId: "ig-1", insightDate: "2026-03-10", views: 200, likes: 20, followerCount: 90 }),
    daily({ id: "ig-latest-day", platform: "instagram", connectionId: "ig-1", insightDate: "2026-03-20", views: 50, likes: 5, followerCount: 95 }),
    daily({ id: "ig2-current-day", platform: "instagram", connectionId: "ig-2", insightDate: "2026-03-10", views: 80, likes: 8, followerCount: 40 }),
    daily({ id: "tt-current-day", platform: "tiktok", connectionId: "tt-1", insightDate: "2026-03-12", views: 30, likes: 3, followerCount: 20 }),
  ];
  state.comments = [
    comment({
      id: "c-old",
      platform: "instagram",
      connectionId: "ig-1",
      contentItemId: "ig-old",
      commentedAt: "2025-06-15T18:00:00.000Z",
    }),
    comment({
      id: "c-current",
      platform: "instagram",
      connectionId: "ig-1",
      contentItemId: "ig-current",
      commentedAt: "2026-03-10T18:00:00.000Z",
    }),
  ];
}

function pickOverview(overview: DashboardOverview) {
  return {
    selectedRange: overview.selectedRange,
    selectedPlatform: overview.selectedPlatform,
    selectedConnectionId: overview.selectedConnectionId,
    selectedAnchor: overview.selectedAnchor,
    latestDataAnchor: overview.latestDataAnchor,
    allTimePublishedItems: overview.allTimePublishedItems,
    totals: overview.totals,
    performanceTotals: {
      views: overview.performanceTotals.views,
      likes: overview.performanceTotals.likes,
      comments: overview.performanceTotals.comments,
      follows: overview.performanceTotals.follows,
    },
    previousPeriodTotals: {
      views: overview.previousPeriodTotals.views,
      likes: overview.previousPeriodTotals.likes,
    },
    previousMonthTotals: {
      views: overview.previousMonthTotals.views,
      likes: overview.previousMonthTotals.likes,
    },
    monthPerformanceTotals: {
      views: overview.monthPerformanceTotals.views,
      follows: overview.monthPerformanceTotals.follows,
    },
    topContentIds: overview.topContent.map((item) => item.id),
    connectionViewTotals: overview.connectionViewTotals,
    recentCommentIds: overview.recentComments.map((item) => item.id),
    availability: overview.performanceAvailability.status,
    series: overview.performanceSeries.map((point) => ({
      label: point.label,
      views: point.metrics.views,
      hasObservedData: point.hasObservedData,
    })),
  };
}

function catalogCalls() {
  return state.calls.filter((call) => call.table === "content_items" && !call.head && !call.maybeSingle);
}

function dailyDataCalls() {
  return state.calls.filter((call) => call.table === "platform_daily_insights" && !call.maybeSingle);
}

function snapshotCalls() {
  return state.calls.filter((call) => call.table === "content_metric_snapshots");
}

function commentCalls() {
  return state.calls.filter((call) => call.table === "platform_comments");
}

function loadOverview(
  range: DashboardRange,
  platform: DashboardOverview["selectedPlatform"] = "instagram",
  connectionId?: string | null,
) {
  return getDashboardOverview(range, platform, connectionId ?? null, null);
}

describe("dashboard range query envelope", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
    state.connections = [];
    state.content = [];
    state.snapshots = [];
    state.daily = [];
    state.comments = [];
    state.calls = [];
    getSupabaseAdminMock.mockReturnValue({
      from: (table: string) => createQuery(table),
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("covers current, previous period, current month, and previous month", () => {
    expect(buildDashboardQueryEnvelope("last30", null, NOW)).toEqual({
      start: "2026-01-24",
      end: "2026-03-26",
    });
    expect(buildDashboardQueryEnvelope("last60", null, NOW)).toEqual({
      start: "2025-11-25",
      end: "2026-03-26",
    });
    expect(buildDashboardQueryEnvelope("last90", null, NOW)).toEqual({
      start: "2025-09-26",
      end: "2026-03-26",
    });
    expect(buildDashboardQueryEnvelope("month", "2026-03-20", NOW)).toEqual({
      start: "2026-02-01",
      end: "2026-03-26",
    });
    expect(buildDashboardQueryEnvelope("all", null, NOW)).toEqual({
      start: null,
      end: null,
    });
  });
});

describe("dashboard overview range queries", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
    state.calls = [];
    loadStandardFixture();
    getSupabaseAdminMock.mockReturnValue({
      from: (table: string) => createQuery(table),
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("bypasses the cached snapshot for the post-sync read", async () => {
    cacheMocks.getCachedJson.mockClear();
    cacheMocks.getCachedJson.mockResolvedValueOnce({
      performanceTotals: { views: -1 },
    } as never);

    const fresh = await getDashboardOverviewFresh("last30", "instagram", null, null);

    expect(fresh.performanceTotals.views).toBe(250);
    expect(cacheMocks.getCachedJson).not.toHaveBeenCalled();

    const cached = await getDashboardOverview("last30", "instagram", null, null);
    expect(cached.performanceTotals.views).toBe(-1);
  });

  it("keeps Instagram last30 output while sending envelope bounds", async () => {
    const overview = await loadOverview("last30", "instagram");
    const picked = pickOverview(overview);

    expect(picked.selectedConnectionId).toBe("ig-1");
    expect(picked.selectedAnchor).toBeNull();
    expect(picked.latestDataAnchor).toBe("2026-03-20");
    expect(picked.allTimePublishedItems).toBe(3);
    expect(picked.topContentIds).toEqual(["ig-current"]);
    expect(picked.recentCommentIds).toEqual(["c-current"]);
    expect(picked.totals.publishedItems).toBe(1);
    expect(picked.performanceTotals.views).toBe(250);
    expect(picked.previousMonthTotals.views).toBe(100);
    expect(picked.previousPeriodTotals.views).toBe(100);
    expect(picked.connectionViewTotals).toEqual([
      { connectionId: "ig-1", views: 250 },
      { connectionId: "ig-2", views: 80 },
    ]);

    const catalogCall = catalogCalls()[0];
    expect(catalogCall?.gte.published_at).toBe("2026-01-24T00:00:00.000Z");
    expect(catalogCall?.lte.published_at).toBe("2026-03-27T23:59:59.999Z");

    for (const call of dailyDataCalls()) {
      expect(call.gte.insight_date).toBe("2026-01-24");
      expect(call.lte.insight_date).toBe("2026-03-26");
    }

    const commentCall = commentCalls()[0];
    expect(commentCall?.gte.commented_at).toBe("2026-01-24T00:00:00.000Z");
    // Whole comparison envelope + next UTC day for late ART comments.
    expect(commentCall?.lte.commented_at).toBe("2026-03-27T23:59:59.999Z");
  });

  it("keeps TikTok snapshot fallback bounded and accurate", async () => {
    const overview = await loadOverview("last30", "tiktok");
    const picked = pickOverview(overview);

    expect(picked.selectedConnectionId).toBe("tt-1");
    expect(picked.allTimePublishedItems).toBe(1);
    expect(picked.topContentIds).toEqual(["tt-current"]);
    expect(picked.performanceTotals.views).toBe(75);
    // Same source for every metric: daily insights (3) + bounded snapshot delta (5).
    expect(picked.performanceTotals.likes).toBe(8);
    expect(picked.previousPeriodTotals.views).toBeNull();
    expect(picked.previousMonthTotals.views).toBeNull();
    expect(picked.series.filter((point) => point.views > 0)).toEqual([
      // Day bucket keeps only observed daily values (30); the lifetime catalog
      // snapshot (145) is no longer mixed into the series.
      { label: "12/03", views: 30, hasObservedData: true },
      { label: "14/03", views: 45, hasObservedData: true },
    ]);

    const catalogCall = catalogCalls()[0];
    expect(catalogCall?.gte.published_at).toBe("2026-01-24T00:00:00.000Z");
    expect(catalogCall?.lte.published_at).toBe("2026-03-27T23:59:59.999Z");

    const snapshotCall = snapshotCalls()[0];
    expect(snapshotCall?.in.content_item_id).toEqual(["tt-current"]);
    expect(snapshotCall?.gte.captured_at).toBeUndefined();
    expect(snapshotCall?.lte.captured_at).toBe("2026-03-27T23:59:59.999Z");
  });

  it("keeps selected-connection all-account breakdown inside the envelope", async () => {
    const overview = await loadOverview("last30", "instagram", "ig-2");
    expect(overview.selectedConnectionId).toBe("ig-2");
    expect(overview.allTimePublishedItems).toBe(1);
    expect(overview.topContent.map((item) => item.id)).toEqual(["ig2-current"]);
    expect(overview.connectionViewTotals).toEqual([
      { connectionId: "ig-1", views: 250 },
      { connectionId: "ig-2", views: 80 },
    ]);

    const unfilteredDaily = dailyDataCalls().find((call) => !call.eq.connection_id);
    expect(unfilteredDaily?.gte.insight_date).toBe("2026-01-24");
    expect(unfilteredDaily?.lte.insight_date).toBe("2026-03-26");
  });

  it("returns empty current-range fields when there is no data", async () => {
    state.content = [];
    state.snapshots = [];
    state.daily = [];
    state.comments = [];

    const overview = await loadOverview("last30", "instagram");
    expect(overview.allTimePublishedItems).toBe(0);
    expect(overview.totals.publishedItems).toBe(0);
    expect(overview.topContent).toEqual([]);
    expect(overview.recentComments).toEqual([]);
    expect(overview.connectionViewTotals).toEqual([]);
    expect(overview.latestDataAnchor).toBeNull();
  });

  it("keeps current month, rolling 60/90, and previous comparisons inside the envelope", async () => {
    const month = pickOverview(await loadOverview("month", "instagram"));
    expect(month.selectedAnchor).toBe("2026-03-20");
    expect(month.topContentIds).toEqual(["ig-current"]);
    expect(month.previousMonthTotals.views).toBe(100);
    expect(month.performanceTotals.views).toBe(250);
    expect(catalogCalls().at(-1)?.gte.published_at).toBe("2026-02-01T00:00:00.000Z");
    expect(catalogCalls().at(-1)?.lte.published_at).toBe("2026-03-27T23:59:59.999Z");

    state.calls = [];
    const last60 = pickOverview(await loadOverview("last60", "instagram"));
    expect(last60.topContentIds).toEqual(["ig-current", "ig-prev-month"]);
    expect(last60.performanceTotals.views).toBe(350);
    expect(last60.previousPeriodTotals.views).toBeNull();
    expect(last60.previousMonthTotals.views).toBe(100);
    expect(last60.series.filter((point) => point.views > 0)).toEqual([
      { label: "10/02", views: 100, hasObservedData: true },
      { label: "10/03", views: 200, hasObservedData: true },
      { label: "20/03", views: 50, hasObservedData: true },
    ]);
    expect(catalogCalls().at(-1)?.gte.published_at).toBe("2025-11-25T00:00:00.000Z");
    expect(catalogCalls().at(-1)?.lte.published_at).toBe("2026-03-27T23:59:59.999Z");

    state.calls = [];
    const last90 = pickOverview(await loadOverview("last90", "instagram"));
    expect(last90.topContentIds).toEqual(["ig-current", "ig-prev-month"]);
    expect(last90.performanceTotals.views).toBe(350);
    expect(last90.previousPeriodTotals.views).toBeNull();
    expect(last90.previousMonthTotals.views).toBe(100);
    expect(last90.series.filter((point) => point.views > 0)).toEqual([
      { label: "10/02", views: 100, hasObservedData: true },
      { label: "10/03", views: 200, hasObservedData: true },
      { label: "20/03", views: 50, hasObservedData: true },
    ]);
    expect(catalogCalls().at(-1)?.gte.published_at).toBe("2025-09-26T00:00:00.000Z");
    expect(catalogCalls().at(-1)?.lte.published_at).toBe("2026-03-27T23:59:59.999Z");
  });

  it("fetches late-evening ART published_at on the envelope end date", async () => {
    state.content.push(
      content({
        id: "ig-art-late",
        platform: "instagram",
        connectionId: "ig-1",
        publishedAt: "2026-03-27T02:00:00.000Z",
      }),
    );
    state.snapshots.push(
      snapshot({
        id: "ig-art-late-snap",
        contentItemId: "ig-art-late",
        platform: "instagram",
        capturedAt: "2026-03-27T02:30:00.000Z",
        views: 12,
      }),
    );

    const overview = await loadOverview("last30", "instagram");
    const catalogCall = catalogCalls()[0];
    expect(catalogCall?.lte.published_at).toBe("2026-03-27T23:59:59.999Z");

    const fetchedIds = state.content
      .filter((row) => {
        if (row.connection_id !== "ig-1") {
          return false;
        }
        const after = catalogCall?.gte.published_at;
        const before = catalogCall?.lte.published_at;
        if (after && row.published_at < String(after)) {
          return false;
        }
        if (before && row.published_at > String(before)) {
          return false;
        }
        return true;
      })
      .map((row) => row.id);

    expect(fetchedIds).toContain("ig-art-late");
    expect("2026-03-27T02:00:00.000Z" > "2026-03-26T23:59:59.999Z").toBe(true);
    expect(overview.topContent.map((item) => item.id)).toEqual(["ig-current"]);
    expect(overview.allTimePublishedItems).toBe(4);
  });

  it("range=all keeps intentional unbounded catalog and daily history", async () => {
    const overview = await loadOverview("all", "instagram");
    const picked = pickOverview(overview);

    expect(picked.allTimePublishedItems).toBe(3);
    expect(picked.topContentIds).toEqual(["ig-current", "ig-prev-month", "ig-old"]);
    expect(picked.latestDataAnchor).toBe("2026-03-10");

    const catalogCall = catalogCalls()[0];
    expect(catalogCall?.gte.published_at).toBeUndefined();
    expect(catalogCall?.lte.published_at).toBeUndefined();

    for (const call of dailyDataCalls()) {
      expect(call.gte.insight_date).toBeUndefined();
      expect(call.lte.insight_date).toBeUndefined();
    }

    expect(commentCalls()[0]?.gte.commented_at).toBeUndefined();
    expect(state.calls.some((call) => call.table === "content_items" && call.head)).toBe(false);
    expect(state.calls.some((call) => call.table === "content_items" && call.maybeSingle)).toBe(false);
  });

  it("promedia metricas average del periodo anterior en lugar de sumarlas", async () => {
    state.daily.push(
      daily({
        id: "prev-avg-1",
        platform: "instagram",
        connectionId: "ig-1",
        insightDate: "2026-01-30",
        views: 10,
        averageViewDurationSeconds: 100,
        rawPayload: { ig_reels_avg_watch_time: 1000 },
      }),
      daily({
        id: "prev-avg-2",
        platform: "instagram",
        connectionId: "ig-1",
        insightDate: "2026-02-15",
        views: 10,
        averageViewDurationSeconds: 300,
        rawPayload: { ig_reels_avg_watch_time: 3000 },
      }),
    );

    const overview = await loadOverview("last30", "instagram");

    expect(overview.previousPeriodTotals.views).toBe(120);
    expect(overview.previousPeriodTotals.averageViewDurationSeconds).toBe(200);
    expect(overview.previousPeriodTotals.avgWatchTimeMs).toBe(2000);
    expect(overview.performanceTotals.views).toBe(250);
  });

  it("usa el ancla efectiva para que el periodo anterior rolling no se solape", async () => {
    state.daily.push(
      daily({ id: "prev-outside", platform: "instagram", connectionId: "ig-1", insightDate: "2026-01-23", views: 999 }),
      daily({ id: "prev-boundary", platform: "instagram", connectionId: "ig-1", insightDate: "2026-02-22", views: 7 }),
      daily({ id: "current-boundary", platform: "instagram", connectionId: "ig-1", insightDate: "2026-02-23", views: 11 }),
    );

    const overview = await loadOverview("last30", "instagram");

    expect(overview.performanceTotals.views).toBe(261);
    expect(overview.previousPeriodTotals.views).toBe(107);
  });

  it("no reemplaza un cero observado por totales lifetime del catalogo", async () => {
    state.connections = [connection("ig-1", "instagram", "thiagoperez.ia")];
    state.content = [
      content({
        id: "ig-zero",
        platform: "instagram",
        connectionId: "ig-1",
        publishedAt: "2026-03-10T12:00:00.000Z",
      }),
    ];
    state.snapshots = [
      snapshot({
        id: "ig-zero-snap",
        contentItemId: "ig-zero",
        platform: "instagram",
        capturedAt: "2026-03-11T00:00:00.000Z",
        views: 50,
      }),
    ];
    state.daily = [
      daily({
        id: "ig-zero-day",
        platform: "instagram",
        connectionId: "ig-1",
        insightDate: "2026-03-10",
        views: 0,
        likes: 0,
      }),
    ];
    state.comments = [];

    const overview = await loadOverview("last30", "instagram");

    expect(overview.totals.publishedItems).toBe(1);
    expect(overview.topContent.map((item) => item.id)).toEqual(["ig-zero"]);
    expect(overview.performanceTotals.views).toBe(0);
  });

  it("incluye en el rango contenido publicado la noche ART del ultimo dia", async () => {
    state.content.push(
      content({
        id: "ig-art-end",
        platform: "instagram",
        connectionId: "ig-1",
        publishedAt: "2026-03-25T02:00:00.000Z",
      }),
    );
    state.snapshots.push(
      snapshot({
        id: "ig-art-end-snap",
        contentItemId: "ig-art-end",
        platform: "instagram",
        capturedAt: "2026-03-25T03:00:00.000Z",
        views: 20,
      }),
    );

    const overview = await loadOverview("last30", "instagram");

    expect(overview.topContent.map((item) => item.id)).toContain("ig-art-end");
  });

  it("incluye deltas de snapshots TikTok en el periodo anterior igual que en el actual", async () => {
    state.content.push(
      content({
        id: "tt-prev",
        platform: "tiktok",
        connectionId: "tt-1",
        publishedAt: "2026-02-01T12:00:00.000Z",
      }),
    );
    state.snapshots.push(
      snapshot({
        id: "tt-prev-1",
        contentItemId: "tt-prev",
        platform: "tiktok",
        capturedAt: "2026-02-01T13:00:00.000Z",
        views: 10,
      }),
      snapshot({
        id: "tt-prev-2",
        contentItemId: "tt-prev",
        platform: "tiktok",
        capturedAt: "2026-02-10T13:00:00.000Z",
        views: 40,
      }),
    );

    const overview = await loadOverview("last30", "tiktok");

    expect(overview.performanceTotals.views).toBe(75);
    // Previous window includes publication: first snapshot counts from zero (10)
    // and the next snapshot adds only its delta (30).
    expect(overview.previousPeriodTotals.views).toBe(40);
  });

  function tiktokEngagementFixture(current: Record<string, number>, previous?: Record<string, number>) {
    state.content = [
      content({ id: "tt-eng", platform: "tiktok", connectionId: "tt-1", publishedAt: "2026-02-01T12:00:00.000Z" }),
    ];
    state.daily = [];
    state.comments = [];
    const tiktokSnapshot = (id: string, capturedAt: string, metrics: Record<string, number>) => ({
      ...snapshot({ id, contentItemId: "tt-eng", platform: "tiktok", capturedAt, views: 0 }),
      metrics,
    });
    state.snapshots = [
      ...(previous ? [tiktokSnapshot("tt-eng-base", "2026-02-20T13:00:00.000Z", previous)] : []),
      tiktokSnapshot("tt-eng-now", "2026-03-15T13:00:00.000Z", current),
    ];
  }

  it("calcula el engagement de TikTok solo con los deltas del periodo", async () => {
    tiktokEngagementFixture(
      { views: 1100, likes: 530, comments: 12, shares: 3 },
      { views: 1000, likes: 500, comments: 10, shares: 3 },
    );

    const overview = await loadOverview("last30", "tiktok");

    // (30 likes + 2 comentarios + 0 shares) / 100 vistas del periodo.
    expect(overview.performanceTotals.engagementRate).toBeCloseTo(32);
    expect(overview.performanceTotals.contentInteractions).toBe(32);
    const observed = overview.performanceSeries.filter((point) => point.observedMetrics.includes("engagementRate"));
    expect(observed.map((point) => point.metrics.engagementRate)).toEqual([expect.closeTo(32)]);
  });

  it("deja el engagement de TikTok en null cuando no hay baseline, sin usar acumulados", async () => {
    tiktokEngagementFixture({ views: 1100, likes: 530, comments: 12, shares: 3 });

    const overview = await loadOverview("last30", "tiktok");

    expect(overview.performanceTotals.engagementRate).toBeNull();
    expect(overview.performanceTotals.contentInteractions).toBeNull();
    expect(overview.monthPerformanceTotals.engagementRate).toBeNull();
    expect(overview.previousPeriodTotals.engagementRate).toBeNull();
    expect(overview.totals.avgEngagementRate).toBeNull();
  });

  it("no convierte en 0 un engagement de TikTok sin interacciones conocidas", async () => {
    tiktokEngagementFixture({ views: 1100 }, { views: 1000 });

    const overview = await loadOverview("last30", "tiktok");

    expect(overview.performanceTotals.engagementRate).toBeNull();
    expect(overview.performanceTotals.contentInteractions).toBeNull();
  });

  it("excluye YouTube privados, no listados, desconocidos y excluidos del dashboard", async () => {
    state.connections = [connection("yt-1", "youtube", "creator")];
    const ytContent = [
      { id: "yt-public", rawPayload: { status: { privacyStatus: "public" } }, status: "published" },
      { id: "yt-private", rawPayload: { status: { privacyStatus: "private" } }, status: "published" },
      { id: "yt-unlisted", rawPayload: { status: { privacyStatus: "unlisted" } }, status: "published" },
      { id: "yt-unknown", rawPayload: {}, status: "published" },
      { id: "yt-excluded", rawPayload: { status: { privacyStatus: "public" } }, status: "excluded" },
    ];
    state.content = ytContent.map((item) =>
      content({
        id: item.id,
        platform: "youtube",
        connectionId: "yt-1",
        publishedAt: "2026-03-10T12:00:00.000Z",
        status: item.status,
        rawPayload: item.rawPayload,
      }),
    );
    state.snapshots = ytContent.map((item, index) =>
      snapshot({
        id: `${item.id}-snap`,
        contentItemId: item.id,
        platform: "youtube",
        capturedAt: "2026-03-11T00:00:00.000Z",
        views: 100 - index,
      }),
    );
    state.daily = [];
    state.comments = [];

    const overview = await loadOverview("last30", "youtube");

    expect(overview.topContent.map((item) => item.id)).toEqual(["yt-public"]);
    expect(overview.totals.publishedItems).toBe(1);
  });

  it("series y totales usan solo la fuente diaria observada, sin catálogo lifetime ni ceros pisados", async () => {
    state.connections = [connection("ig-1", "instagram", "thiagoperez.ia")];
    state.content = [
      content({
        id: "ig-current-item",
        platform: "instagram",
        connectionId: "ig-1",
        publishedAt: "2026-03-10T12:00:00.000Z",
      }),
      content({
        id: "ig-prev-item",
        platform: "instagram",
        connectionId: "ig-1",
        publishedAt: "2026-02-10T12:00:00.000Z",
      }),
    ];
    state.snapshots = [
      snapshot({
        id: "snap-current",
        contentItemId: "ig-current-item",
        platform: "instagram",
        capturedAt: "2026-03-11T00:00:00.000Z",
        views: 100,
        metrics: { views: 100, likes: 10, comments: 55 },
      }),
      snapshot({
        id: "snap-prev",
        contentItemId: "ig-prev-item",
        platform: "instagram",
        capturedAt: "2026-02-11T00:00:00.000Z",
        views: 100,
        metrics: { views: 100, likes: 10, comments: 55 },
      }),
    ];
    state.daily = [
      daily({ id: "cur-day1", platform: "instagram", connectionId: "ig-1", insightDate: "2026-03-10", views: 30, likes: 3, comments: 30 }),
      daily({ id: "cur-zero", platform: "instagram", connectionId: "ig-1", insightDate: "2026-03-11", views: 0, likes: 0, comments: 0 }),
      daily({ id: "prev-day1", platform: "instagram", connectionId: "ig-1", insightDate: "2026-02-10", views: 30, likes: 3, comments: 30 }),
    ];
    state.comments = [];

    const overview = await loadOverview("last30", "instagram");

    expect(overview.performanceTotals.views).toBe(30);
    expect(overview.performanceTotals.comments).toBe(30);
    expect(overview.previousPeriodTotals.views).toBe(30);
    expect(overview.previousPeriodTotals.comments).toBe(30);

    const march10 = overview.performanceSeries.find((point) => point.bucketStart.startsWith("2026-03-10"));
    const march11 = overview.performanceSeries.find((point) => point.bucketStart.startsWith("2026-03-11"));
    expect(march10?.metrics.views).toBe(30);
    expect(march10?.metrics.comments).toBe(30);
    expect(march11?.metrics.views).toBe(0);
    expect(march11?.metrics.comments).toBe(0);
    expect(march11?.observedMetrics).toEqual(expect.arrayContaining(["views", "comments"]));
    expect(Math.max(...overview.performanceSeries.map((point) => point.metrics.views))).toBe(30);
  });

  it("preserva reach 0 observado sin caer al fallback de raw_payload", async () => {
    state.connections = [connection("ig-1", "instagram", "thiagoperez.ia")];
    state.content = [];
    state.snapshots = [];
    state.comments = [];
    state.daily = [
      daily({
        id: "zero-reach",
        platform: "instagram",
        connectionId: "ig-1",
        insightDate: "2026-03-10",
        views: 10,
        reach: 0,
        rawPayload: { reach: 999 },
      }),
    ];

    const overview = await loadOverview("last30", "instagram");
    const point = overview.performanceSeries.find((entry) => entry.bucketStart.startsWith("2026-03-10"));

    expect(overview.performanceTotals.reach).toBe(0);
    expect(point?.metrics.reach).toBe(0);
  });

  it("suma el último gauge followerCount por conexión y retiene cuentas asincrónicas", async () => {
    state.connections = [
      connection("tt-1", "tiktok", "creator.one"),
      connection("tt-2", "tiktok", "creator.two"),
    ];
    state.content = [];
    state.snapshots = [];
    state.comments = [];
    state.daily = [
      daily({ id: "prev-tt1-old", platform: "tiktok", connectionId: "tt-1", insightDate: "2026-01-30", views: 0, followerCount: 80 }),
      daily({ id: "prev-tt1-new", platform: "tiktok", connectionId: "tt-1", insightDate: "2026-02-15", views: 0, followerCount: 90 }),
      daily({ id: "prev-tt2-old", platform: "tiktok", connectionId: "tt-2", insightDate: "2026-01-30", views: 0, followerCount: 60 }),
      daily({ id: "prev-tt2-new", platform: "tiktok", connectionId: "tt-2", insightDate: "2026-02-15", views: 0, followerCount: 70 }),
      daily({ id: "cur-tt1-old", platform: "tiktok", connectionId: "tt-1", insightDate: "2026-03-10", views: 0, followerCount: 100 }),
      daily({ id: "cur-tt2-only", platform: "tiktok", connectionId: "tt-2", insightDate: "2026-03-10", views: 0, followerCount: 80 }),
      // tt-2 did not sync on the latest day; its last gauge must still count.
      daily({ id: "cur-tt1-new", platform: "tiktok", connectionId: "tt-1", insightDate: "2026-03-20", views: 0, followerCount: 110 }),
    ];

    const overview = await loadOverview("last30", "tiktok", "all");

    expect(overview.performanceTotals.followerCount).toBe(190);
    expect(overview.previousPeriodTotals.followerCount).toBe(160);
  });

  it("no presenta el delta de followers de Instagram como stock followerCount", async () => {
    state.connections = [connection("ig-1", "instagram", "thiagoperez.ia")];
    state.content = [];
    state.snapshots = [];
    state.comments = [];
    state.daily = [
      daily({ id: "ig-day1", platform: "instagram", connectionId: "ig-1", insightDate: "2026-03-10", views: 10, followerCount: 25 }),
      daily({ id: "ig-day2", platform: "instagram", connectionId: "ig-1", insightDate: "2026-03-11", views: 10, followerCount: 5 }),
    ];

    const overview = await loadOverview("last30", "instagram");

    expect(overview.performanceTotals.followerCount).toBeNull();
    expect(overview.performanceTotals.follows).toBe(30);
    const day = overview.performanceSeries.find((point) => point.bucketStart.startsWith("2026-03-10"));
    expect(day?.observedMetrics).not.toContain("followerCount");
  });

  it("atribuye comentarios de la noche ART del ultimo dia al dia del dashboard", async () => {
    state.comments.push(
      comment({
        id: "c-late-art",
        platform: "instagram",
        connectionId: "ig-1",
        contentItemId: "ig-current",
        commentedAt: "2026-03-25T02:00:00.000Z",
      }),
    );

    const overview = await loadOverview("last30", "instagram");
    const lastDay = overview.performanceSeries.find((point) => point.bucketStart.startsWith("2026-03-24"));

    expect(overview.performanceTotals.comments).toBe(2);
    expect(overview.recentComments.map((item) => item.id)).toContain("c-late-art");
    expect(lastDay?.metrics.comments).toBe(1);
    expect(lastDay?.observedMetrics).toContain("comments");
  });

  it("usa la misma fuente de comentarios para periodo actual y anterior", async () => {
    state.daily = [];
    state.comments = [
      comment({
        id: "c-current-ig",
        platform: "instagram",
        connectionId: "ig-1",
        contentItemId: "ig-current",
        commentedAt: "2026-03-10T15:00:00.000Z",
      }),
      comment({
        id: "c-prev-ig",
        platform: "instagram",
        connectionId: "ig-1",
        contentItemId: "ig-prev-month",
        commentedAt: "2026-02-10T15:00:00.000Z",
      }),
    ];

    const overview = await loadOverview("last30", "instagram");

    expect(overview.performanceTotals.comments).toBe(1);
    expect(overview.previousPeriodTotals.comments).toBe(1);
    expect(overview.recentComments.map((item) => item.id)).toEqual(["c-current-ig"]);
  });

  it("no inventa comparacion con fallback lifetime si falta cobertura diaria del periodo anterior", async () => {
    state.connections = [connection("ig-1", "instagram", "thiagoperez.ia")];
    state.content = [
      content({
        id: "prev-only-catalog",
        platform: "instagram",
        connectionId: "ig-1",
        publishedAt: "2026-01-25T12:00:00.000Z",
      }),
    ];
    state.snapshots = [
      snapshot({
        id: "prev-only-catalog-snap",
        contentItemId: "prev-only-catalog",
        platform: "instagram",
        capturedAt: "2026-01-26T12:00:00.000Z",
        views: 999,
        metrics: { views: 999, likes: 99, comments: 88 },
      }),
    ];
    state.daily = [];
    state.comments = [];

    const overview = await loadOverview("last30", "instagram");

    expect(overview.previousPeriodTotals.views).toBeNull();
    expect(overview.previousPeriodTotals.comments).toBeNull();
    expect(overview.previousMonthTotals.views).toBeNull();
  });
});
