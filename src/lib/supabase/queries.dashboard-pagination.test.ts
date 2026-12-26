import { createClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  fetchContentRows,
  fetchInsightRows,
  fetchLatestSnapshotRows,
  fetchPlatformCommentRows,
  fetchPlatformDailyInsightRows,
  fetchSnapshotRows,
} from "@/lib/supabase/queries";

const { admin } = vi.hoisted(() => ({ admin: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ getSupabaseAdmin: admin }));

type Row = Record<string, string>;

/** PostgREST returns at most this many rows, whatever the request asks for. */
const MAX_ROWS = 1000;
const TOTAL = 1005;
const id = (index: number) => `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`;
const ids = Array.from({ length: TOTAL }, (_, index) => id(index));
// Many rows share the sort date, so only the id tiebreak keeps pages stable.
const date = (index: number) => `2026-01-${String(1 + (index % 5)).padStart(2, "0")}`;
const make = (extra: (index: number) => Row) =>
  Array.from({ length: TOTAL }, (_, index) => ({ id: id(index), ...extra(index) }));

let tables: Record<string, Row[] | undefined>;
let requests: URL[];

function answer(url: URL) {
  const table = url.pathname.split("/").pop()!;
  let rows = tables[table];
  if (!rows) {
    return new Response(JSON.stringify({ code: "PGRST205", message: "Could not find the table" }), { status: 404 });
  }
  for (const [column, value] of url.searchParams) {
    const list = /^in\.\((.*)\)$/.exec(value)?.[1].split(",");
    if (list && column !== "platform") rows = rows.filter((row) => list.includes(row[column]));
  }
  const order = (url.searchParams.get("order") ?? "").split(",").filter(Boolean)
    .map((part) => part.split(".") as [string, string]);
  rows = [...rows].sort((left, right) => {
    for (const [column, direction] of order) {
      const compared = left[column].localeCompare(right[column]);
      if (compared !== 0) return direction === "desc" ? -compared : compared;
    }
    return 0;
  });
  const offset = Number(url.searchParams.get("offset") ?? 0);
  const limit = Math.min(Number(url.searchParams.get("limit") ?? MAX_ROWS), MAX_ROWS);
  return new Response(JSON.stringify(rows.slice(offset, offset + limit)), {
    headers: { "Content-Type": "application/json" },
  });
}

const orderColumns = (url: URL) => url.searchParams.get("order")!.split(",").map((part) => part.split(".")[0]);
const longestIdList = () => Math.max(0, ...requests.flatMap((url) =>
  ["id", "content_item_id"].map((column) => url.searchParams.get(column)?.split(",").length ?? 0)));

describe("dashboard reads with more than 1000 rows", () => {
  beforeEach(() => {
    requests = [];
    tables = {
      content_items: make((i) => ({ published_at: date(i) })),
      content_metric_snapshots: make((i) => ({ content_item_id: id(i), captured_at: date(i) })),
      latest_content_metric_snapshots: make((i) => ({ content_item_id: id(i), captured_at: date(i) })),
      ai_insights: make((i) => ({ content_item_id: id(i) })),
      platform_daily_insights: make((i) => ({ insight_date: date(i) })),
      platform_comments: make((i) => ({ commented_at: date(i) })),
    };
    admin.mockReturnValue(createClient("http://localhost:54321", "test-key", {
      global: {
        fetch: async (input) => {
          const url = new URL(String(input));
          requests.push(url);
          return answer(url);
        },
      },
    }));
  });

  it.each([
    ["contenido", () => fetchContentRows(), "published_at"],
    ["contenido por ids", () => fetchContentRows({ contentItemIds: ids }), "published_at"],
    ["snapshots", () => fetchSnapshotRows(), "captured_at"],
    ["snapshots por ids", () => fetchSnapshotRows({ contentItemIds: ids }), "captured_at"],
    ["ultimos snapshots", () => fetchLatestSnapshotRows(ids), "captured_at"],
    ["insights de IA", () => fetchInsightRows(ids), "id"],
    ["insights diarios", () => fetchPlatformDailyInsightRows(), "insight_date"],
    ["comentarios", () => fetchPlatformCommentRows(), "commented_at"],
  ] as const)("trae todas las filas de %s, sin repetir y con desempate por id", async (_label, read, column) => {
    const rows = await read() as unknown as Row[];

    expect(rows).toHaveLength(TOTAL);
    expect(new Set(rows.map((row) => row.id)).size).toBe(TOTAL);
    for (const url of requests) expect(orderColumns(url)).toEqual([...new Set([column, "id"])]);
    expect(longestIdList()).toBeLessThanOrEqual(200);
  });

  it("devuelve el contenido por ids ordenado aunque se pida en tandas", async () => {
    const rows = await fetchContentRows({ contentItemIds: ids });
    const all = await fetchContentRows();

    expect(rows.map((row) => row.id)).toEqual(all.map((row) => row.id));
  });

  it("respeta un limite mayor que el corte del servidor", async () => {
    const all = await fetchContentRows();

    const rows = await fetchContentRows({ offset: 2, limit: 1002 });

    expect(rows.map((row) => row.id)).toEqual(all.slice(2, 1004).map((row) => row.id));
    await expect(fetchPlatformCommentRows({ limit: 8 })).resolves.toHaveLength(8);
  });

  it("sin la vista de ultimos snapshots usa el fallback completo", async () => {
    delete tables.latest_content_metric_snapshots;

    await expect(fetchLatestSnapshotRows(ids)).resolves.toHaveLength(TOTAL);
  });
});
