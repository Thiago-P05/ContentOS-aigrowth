import { describe, expect, it, vi } from "vitest";
import { toContentScript, toContentScriptSummary } from "@/lib/supabase/mappers";
import type { ContentScriptRow, ContentScriptSummaryRow } from "@/lib/supabase/types";

const { getSupabaseAdminMock } = vi.hoisted(() => ({
  getSupabaseAdminMock: vi.fn(),
}));

vi.mock("@/lib/supabase/admin", () => ({
  getSupabaseAdmin: getSupabaseAdminMock,
}));

const summaryRow: ContentScriptSummaryRow = {
  id: "11111111-1111-4111-8111-111111111111",
  title: "Hook",
  status: "drafting",
  workflow_column_id: "22222222-2222-4222-8222-222222222222",
  format: "Reel",
  scheduled_at: "2026-03-10T12:00:00.000Z",
  source_content_item_id: null,
  content_item_ids: [],
  target_platforms: ["instagram"],
  target_connection_ids: ["33333333-3333-4333-8333-333333333333"],
  creator_kind: "manual",
  creator_name: "Ana",
  creator_agent_id: null,
  created_at: "2026-03-01T00:00:00.000Z",
  updated_at: "2026-03-02T00:00:00.000Z",
};

describe("content script summaries", () => {
  it("maps every visible metadata field and excludes document", () => {
    const summary = toContentScriptSummary(summaryRow);
    expect(summary).toEqual({
      id: summaryRow.id,
      title: summaryRow.title,
      status: summaryRow.status,
      workflowColumnId: summaryRow.workflow_column_id,
      format: summaryRow.format,
      scheduledAt: summaryRow.scheduled_at,
      sourceContentItemId: null,
      sourceContentItemIds: [],
      targetPlatforms: summaryRow.target_platforms,
      targetConnectionIds: summaryRow.target_connection_ids,
      creatorKind: summaryRow.creator_kind,
      creatorName: summaryRow.creator_name,
      creatorAgentId: summaryRow.creator_agent_id,
      createdAt: summaryRow.created_at,
      updatedAt: summaryRow.updated_at,
    });
    expect(summary).not.toHaveProperty("document");
  });

  it("keeps full documents on the complete mapper", () => {
    const row: ContentScriptRow = {
      ...summaryRow,
      document: { blocks: [{ id: "b1", type: "paragraph", content: "hola" }], images: [] },
    };
    const script = toContentScript(row);
    expect(script.document.blocks[0]?.content).toBe("hola");
    expect(script.title).toBe("Hook");
  });

  it("selects summary columns without document", async () => {
    const select = vi.fn();
    const query = {
      eq: vi.fn(),
      gte: vi.fn(),
      lte: vi.fn(),
      order: vi.fn(),
      range: vi.fn(),
    };
    query.eq.mockReturnValue(query);
    query.gte.mockReturnValue(query);
    query.lte.mockReturnValue(query);
    query.order.mockReturnValue(query);
    query.range.mockImplementation((from: number) => Promise.resolve({
      data: from === 0 ? [summaryRow] : [],
      error: null,
    }));
    select.mockReturnValue(query);
    const linkQuery = { order: vi.fn(), range: vi.fn() };
    linkQuery.order.mockReturnValue(linkQuery);
    linkQuery.range.mockResolvedValue({ data: [], error: null });
    const linkSelect = vi.fn().mockReturnValue(linkQuery);
    getSupabaseAdminMock.mockReturnValue({
      from: (table: string) => table === "content_item_scripts"
        ? { select: linkSelect }
        : { select },
    });

    const { fetchContentScriptSummaryRows } = await import("@/lib/supabase/queries");
    const rows = await fetchContentScriptSummaryRows();
    expect(select).toHaveBeenCalledWith(
      "id,title,status,workflow_column_id,format,scheduled_at,target_platforms,target_connection_ids,creator_kind,creator_name,creator_agent_id,created_at,updated_at",
    );
    expect(select.mock.calls[0][0]).not.toContain("document");
    expect(query.order.mock.calls.slice(0, 2).map(([column]) => column)).toEqual(["updated_at", "id"]);
    expect(rows).toEqual([{ ...summaryRow, content_item_ids: [] }]);
  });

  it("derives a sorted, deduplicated array and only keeps the singular alias for one link", () => {
    const multi = toContentScriptSummary({
      ...summaryRow,
      content_item_ids: [
        "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      ],
    });
    expect(multi.sourceContentItemIds).toEqual([
      "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    ]);
    expect(multi.sourceContentItemId).toBeNull();

    const single = toContentScriptSummary({
      ...summaryRow,
      content_item_ids: ["aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"],
    });
    expect(single.sourceContentItemIds).toEqual(["aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"]);
    expect(single.sourceContentItemId).toBe("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
  });
});
