import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  CONTENT_LIBRARY_PAGE_SIZE,
  CONTENT_LIBRARY_SCAN_CHUNK_SIZE,
  CONTENT_LIBRARY_SCAN_MAX_CHUNKS,
  decodeContentLibraryCursor,
  type ContentLibraryCursor,
} from "@/lib/content-library-pagination";
import { listContentLibraryPage } from "@/lib/supabase/read-repository";
import type { ContentLibraryRow } from "@/lib/supabase/queries";

const { getSupabaseAdminMock } = vi.hoisted(() => ({
  getSupabaseAdminMock: vi.fn(),
}));

vi.mock("@/lib/env", async () => {
  const actual = await vi.importActual<typeof import("@/lib/env")>("@/lib/env");
  return { ...actual, hasSupabaseConfig: () => true };
});

vi.mock("@/lib/supabase/admin", () => ({
  getSupabaseAdmin: getSupabaseAdminMock,
}));

type MockOrder = {
  column: string;
  ascending: boolean;
};

type MockContentItemsCall = {
  table: "content_items";
  orders: MockOrder[];
  orConditions: string[];
  range: { from: number; to: number } | null;
};

type MockQueryCall = MockContentItemsCall | { table: string };
type MockResponse = { data: unknown[]; error: null };
type MockQuery = {
  select: (columns: string) => MockQuery;
  eq: (column: string, value: unknown) => MockQuery;
  in: (column: string, values: unknown[]) => MockQuery;
  or: (condition: string) => MockQuery;
  gte: (column: string, value: unknown) => MockQuery;
  order: (column: string, options?: { ascending?: boolean }) => MockQuery;
  range: (from: number, to: number) => MockQuery;
  then: PromiseLike<MockResponse>["then"];
};

const state: {
  contentRows: ContentLibraryRow[];
  calls: MockQueryCall[];
} = {
  contentRows: [],
  calls: [],
};

function isContentItemsCall(call: MockQueryCall): call is MockContentItemsCall {
  return call.table === "content_items";
}

function matchesCursorCondition(row: ContentLibraryRow, condition: string) {
  const match = /^published_at\.lt\.(.+),and\(published_at\.eq\.(.+),id\.(lt|gt)\.(.+)\)$/.exec(condition);
  if (!match) {
    throw new Error(`Unexpected content cursor condition: ${condition}`);
  }

  const [, publishedBefore, publishedAt, idOperator, id] = match;
  if (row.published_at < publishedBefore) {
    return true;
  }
  if (row.published_at !== publishedAt) {
    return false;
  }

  return idOperator === "lt" ? row.id < id : row.id > id;
}

function compareRows(left: ContentLibraryRow, right: ContentLibraryRow, order: MockOrder) {
  const leftValue = order.column === "published_at" ? left.published_at : order.column === "id" ? left.id : "";
  const rightValue = order.column === "published_at" ? right.published_at : order.column === "id" ? right.id : "";
  const comparison = leftValue.localeCompare(rightValue);
  return order.ascending ? comparison : -comparison;
}

function resolveQuery(call: MockQueryCall): MockResponse {
  if (call.table === "effective_content_text_assets") return { data: [{ content_item_id: "saved", linked_from_platform: "instagram" }], error: null };
  if (!isContentItemsCall(call)) {
    return { data: [], error: null };
  }

  let rows = [...state.contentRows];
  for (const condition of call.orConditions) {
    rows = rows.filter((row) => matchesCursorCondition(row, condition));
  }
  rows.sort((left, right) => {
    for (const order of call.orders) {
      const comparison = compareRows(left, right, order);
      if (comparison !== 0) {
        return comparison;
      }
    }
    return 0;
  });

  if (call.range) {
    rows = rows.slice(call.range.from, call.range.to + 1);
  }

  return { data: rows, error: null };
}

function createMockQuery(table: string): MockQuery {
  const call: MockQueryCall =
    table === "content_items"
      ? { table: "content_items", orders: [], orConditions: [], range: null }
      : { table };
  state.calls.push(call);

  const then: PromiseLike<MockResponse>["then"] = (onfulfilled, onrejected) =>
    Promise.resolve(resolveQuery(call)).then(onfulfilled, onrejected);

  const query: MockQuery = {
    select: () => query,
    eq: () => query,
    in: () => query,
    or: (condition) => {
      if (isContentItemsCall(call)) {
        call.orConditions.push(condition);
      }
      return query;
    },
    gte: () => query,
    order: (column, options) => {
      if (isContentItemsCall(call)) {
        call.orders.push({ column, ascending: options?.ascending ?? true });
      }
      return query;
    },
    range: (from, to) => {
      if (isContentItemsCall(call)) {
        call.range = { from, to };
      }
      return query;
    },
    then,
  };
  return query;
}

function row(id: string, isReel = false): ContentLibraryRow {
  return {
    id,
    platform: "instagram",
    connection_id: "connection-1",
    published_at: "2026-03-01T12:00:00.000Z",
    external_id: id,
    title: id,
    caption: null,
    permalink: null,
    media_url: null,
    thumbnail_url: null,
    analysis_status: "pending",
    analysis_processing_started_at: null,
    transcription_status: "pending",
    transcription_updated_at: null,
    raw_payload: isReel ? { media_product_type: "REELS" } : { media_type: "IMAGE" },
  };
}

function rows(count: number, reelCount = 0) {
  return Array.from({ length: count }, (_, index) => {
    const position = index + 1;
    return row(`content-${String(position).padStart(3, "0")}`, position > count - reelCount);
  });
}

function contentItemsCalls() {
  return state.calls.filter(isContentItemsCall);
}

const fingerprint = "test-content-library-fingerprint";

function getCursor(value: string | null): ContentLibraryCursor {
  expect(value).not.toBeNull();
  const cursor = decodeContentLibraryCursor(value!, fingerprint);
  expect(cursor).not.toBeNull();
  return cursor!;
}

function listPage(options?: { offset?: number; section?: "all" | "reels"; cursor?: ContentLibraryCursor | null }) {
  return listContentLibraryPage({
    platform: "instagram",
    connectionId: "all",
    query: "",
    publishedAfter: undefined,
    section: options?.section ?? "all",
    offset: options?.offset,
    cursor: options?.cursor ?? null,
    cursorFingerprint: fingerprint,
  });
}

describe("content library pagination repository", () => {
  beforeEach(() => {
    state.contentRows = [];
    state.calls = [];
    getSupabaseAdminMock.mockReset();
    getSupabaseAdminMock.mockReturnValue({ from: createMockQuery });
  });

  it("shows a saved transcript when the last status update was missed", async () => {
    state.contentRows = [row("saved"), row("other")];
    const result = await listPage();
    expect(result.items.find(item => item.id === "saved")?.transcriptionStatus).toBe("ready");
    expect(result.items.find(item => item.id === "saved")?.linkedFromPlatform).toBe("instagram");
    expect(result.items.find(item => item.id === "other")?.transcriptionStatus).toBe("pending");
  });

  it("resumes with a numeric offset across timestamp ties", async () => {
    state.contentRows = rows(CONTENT_LIBRARY_PAGE_SIZE + 2);
    const first = await listPage();
    expect(first.nextOffset).toBe(CONTENT_LIBRARY_PAGE_SIZE);
    const second = await listPage({ offset: first.nextOffset });
    expect(second.items).toHaveLength(2);
    expect(new Set([...first.items, ...second.items].map(item => item.id)).size).toBe(state.contentRows.length);
    expect(second.nextOffset).toBeUndefined();
  });

  it("uses the real tuple query to return the 49th-row cursor without duplicate or skipped ties", async () => {
    state.contentRows = rows(CONTENT_LIBRARY_PAGE_SIZE + 2);

    const firstPage = await listPage();
    const cursor = getCursor(firstPage.nextCursor);
    const secondPage = await listPage({ cursor });
    const expectedIds = rows(CONTENT_LIBRARY_PAGE_SIZE + 2)
      .map((item) => item.id)
      .reverse();

    expect(firstPage.items.map((item) => item.id)).toEqual(expectedIds.slice(0, CONTENT_LIBRARY_PAGE_SIZE));
    expect(cursor).toMatchObject({
      publishedAt: "2026-03-01T12:00:00.000Z",
      id: expectedIds[CONTENT_LIBRARY_PAGE_SIZE - 1],
    });
    expect(secondPage.items.map((item) => item.id)).toEqual(expectedIds.slice(CONTENT_LIBRARY_PAGE_SIZE));
    expect(secondPage.nextCursor).toBeNull();
    expect([...firstPage.items, ...secondPage.items].map((item) => item.id)).toEqual(expectedIds);
    expect(new Set([...firstPage.items, ...secondPage.items].map((item) => item.id))).toHaveLength(
      expectedIds.length,
    );

    const [initialQuery, continuationQuery] = contentItemsCalls();
    expect(initialQuery).toMatchObject({
      orders: [
        { column: "published_at", ascending: false },
        { column: "id", ascending: false },
      ],
      orConditions: [],
      range: { from: 0, to: CONTENT_LIBRARY_PAGE_SIZE },
    });
    expect(continuationQuery).toMatchObject({
      orders: initialQuery!.orders,
      orConditions: [
        `published_at.lt.${cursor.publishedAt},and(published_at.eq.${cursor.publishedAt},id.lt.${cursor.id})`,
      ],
      range: { from: 0, to: CONTENT_LIBRARY_PAGE_SIZE },
    });
  });

  it("advances raw-payload scanning from the last examined row after the five-chunk budget", async () => {
    const candidateCount = CONTENT_LIBRARY_SCAN_CHUNK_SIZE * CONTENT_LIBRARY_SCAN_MAX_CHUNKS;
    state.contentRows = rows(candidateCount, CONTENT_LIBRARY_PAGE_SIZE);

    const page = await listPage({ section: "reels" });
    const cursor = getCursor(page.nextCursor);
    const queries = contentItemsCalls();

    expect(page.items.map((item) => item.id)).toEqual(
      rows(candidateCount, CONTENT_LIBRARY_PAGE_SIZE)
        .map((item) => item.id)
        .reverse()
        .slice(0, CONTENT_LIBRARY_PAGE_SIZE),
    );
    expect(cursor.id).toBe("content-001");
    expect(queries).toHaveLength(CONTENT_LIBRARY_SCAN_MAX_CHUNKS);
    expect(queries.map((query) => query.range)).toEqual(
      Array.from({ length: CONTENT_LIBRARY_SCAN_MAX_CHUNKS }, () => ({
        from: 0,
        to: CONTENT_LIBRARY_SCAN_CHUNK_SIZE - 1,
      })),
    );
    expect(queries.slice(1).map((query) => query.orConditions)).toEqual([
      ["published_at.lt.2026-03-01T12:00:00.000Z,and(published_at.eq.2026-03-01T12:00:00.000Z,id.lt.content-385)"],
      ["published_at.lt.2026-03-01T12:00:00.000Z,and(published_at.eq.2026-03-01T12:00:00.000Z,id.lt.content-289)"],
      ["published_at.lt.2026-03-01T12:00:00.000Z,and(published_at.eq.2026-03-01T12:00:00.000Z,id.lt.content-193)"],
      ["published_at.lt.2026-03-01T12:00:00.000Z,and(published_at.eq.2026-03-01T12:00:00.000Z,id.lt.content-097)"],
    ]);
  });

  it("returns a continuation cursor for a zero-match section segment at the scan budget", async () => {
    const candidateCount = CONTENT_LIBRARY_SCAN_CHUNK_SIZE * CONTENT_LIBRARY_SCAN_MAX_CHUNKS;
    state.contentRows = rows(candidateCount);

    const page = await listPage({ section: "reels" });
    const cursor = getCursor(page.nextCursor);

    expect(page.items).toEqual([]);
    expect(page.nextOffset).toBe(candidateCount);
    expect(cursor.id).toBe("content-001");
    expect(contentItemsCalls()).toHaveLength(CONTENT_LIBRARY_SCAN_MAX_CHUNKS);
  });

  it("oculta YouTube privados, no listados y excluidos en todas las secciones sin borrar filas", async () => {
    const base = row("base");
    const youtubeRow = (id: string, rawPayload: Record<string, unknown>, status?: string): ContentLibraryRow => ({
      ...base,
      id,
      platform: "youtube",
      raw_payload: rawPayload,
      ...(status ? { status } : {}),
    });
    state.contentRows = [
      youtubeRow("z-yt-public", { status: { privacyStatus: "public" } }),
      youtubeRow("y-yt-unlisted", { status: { privacyStatus: "unlisted" } }),
      youtubeRow("x-yt-private", { status: { privacyStatus: "private" } }),
      youtubeRow("v-yt-unknown", {}),
      youtubeRow("u-yt-excluded", { status: { privacyStatus: "public" } }, "excluded"),
      { ...base, id: "w-ig-visible", raw_payload: { media_type: "VIDEO" } },
    ];

    const list = (section: "all" | "videos") =>
      listContentLibraryPage({
        platform: "all",
        connectionId: "all",
        query: "",
        publishedAfter: undefined,
        section,
        cursor: null,
        cursorFingerprint: fingerprint,
      });

    await expect(list("all").then((page) => page.items.map((item) => item.id))).resolves.toEqual([
      "z-yt-public",
      "w-ig-visible",
    ]);
    await expect(list("videos").then((page) => page.items.map((item) => item.id))).resolves.toEqual([
      "z-yt-public",
      "w-ig-visible",
    ]);
    expect(state.contentRows).toHaveLength(6);
  });
});
