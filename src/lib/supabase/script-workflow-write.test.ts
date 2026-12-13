import { beforeEach, describe, expect, it, vi } from "vitest";

const { admin, bump } = vi.hoisted(() => ({ admin: vi.fn(), bump: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ getSupabaseAdmin: admin }));
vi.mock("@/lib/cache/read-cache", () => ({ bumpDashboardCacheGeneration: bump }));

import { createContentScript, updateContentScript, deleteScriptWorkflowColumn, createScriptWorkflowColumn, renameScriptWorkflowColumn } from "@/lib/supabase/write-repository";

const column = "11111111-1111-4111-8111-111111111111";
const row = {
  id: "22222222-2222-4222-8222-222222222222", title: "Test", status: "idea",
  workflow_column_id: column, document: { blocks: [], images: [] }, format: null,
  scheduled_at: null, source_content_item_id: null, target_platforms: [], target_connection_ids: [],
  creator_kind: "manual", creator_name: null, creator_agent_id: null, created_at: "", updated_at: "",
};

function setup(resolvedColumn: string | null = column, deleted = true) {
  const insert = vi.fn();
  const update = vi.fn();
  const eq = vi.fn();
  const select = vi.fn();
  const query = {
    eq, select, insert, update,
    delete: vi.fn(),
    single: vi.fn().mockResolvedValue({ data: row, error: null }),
    maybeSingle: vi.fn().mockResolvedValue({ data: row, error: null }),
  };
  eq.mockReturnValue(query);
  select.mockImplementation(() => query);
  insert.mockReturnValue(query);
  update.mockReturnValue(query);
  query.delete.mockReturnValue(query);
  const lookup = { select: vi.fn(), eq: vi.fn(), maybeSingle: vi.fn().mockResolvedValue({ data: resolvedColumn ? { id: resolvedColumn } : null, error: null }) };
  lookup.select.mockReturnValue(lookup);
  lookup.eq.mockReturnValue(lookup);
  const deletedQuery = { delete: vi.fn(), eq: vi.fn(), select: vi.fn().mockResolvedValue({ data: deleted ? [{ id: column }] : [], error: null }) };
  deletedQuery.delete.mockReturnValue(deletedQuery);
  deletedQuery.eq.mockReturnValue(deletedQuery);
  const linkQuery = { select: vi.fn(), in: vi.fn(), order: vi.fn(), range: vi.fn() };
  linkQuery.select.mockReturnValue(linkQuery);
  linkQuery.in.mockReturnValue(linkQuery);
  linkQuery.order.mockReturnValue(linkQuery);
  linkQuery.range.mockResolvedValue({ data: [], error: null });
  const rpc = vi.fn().mockResolvedValue({ data: [], error: null });
  admin.mockReturnValue({
    from: (table: string) => table === "content_scripts" ? query : table === "content_item_scripts" ? linkQuery : lookup,
    rpc,
  });
  return { query, lookup, deletedQuery, linkQuery, rpc };
}

describe("script workflow writes", () => {
  beforeEach(() => { vi.resetAllMocks(); bump.mockResolvedValue(undefined); });

  it("conditions editor writes on the saved revision and never persists the condition", async () => {
    const { query } = setup();
    query.maybeSingle.mockResolvedValueOnce({ data: null, error: null });
    expect(await updateContentScript(row.id, { title: "New", expectedUpdatedAt: "v1" })).toBeNull();
    expect(query.eq).toHaveBeenCalledWith("updated_at", "v1");
    expect(query.update).toHaveBeenCalledWith({ title: "New" });
    expect(bump).not.toHaveBeenCalled();
  });

  it("preserves omitted assignment and writes explicit null even with a legacy status", async () => {
    const { query, lookup, linkQuery } = setup();
    await updateContentScript(row.id, { title: "New" });
    expect(query.update).toHaveBeenLastCalledWith({ title: "New" });
    await updateContentScript(row.id, { workflowColumnId: null, status: "ready" });
    expect(query.update).toHaveBeenLastCalledWith({ workflow_column_id: null, status: "ready" });
    expect(lookup.select).not.toHaveBeenCalled();
    expect(linkQuery.in).toHaveBeenCalledWith("script_id", [row.id]);
    expect(linkQuery.range).toHaveBeenCalledWith(0, 999);
  });

  it("never writes the legacy singular column and returns the bridge ids", async () => {
    const { query, linkQuery } = setup();
    linkQuery.range.mockImplementation((from: number) => Promise.resolve({
      data: from === 0
        ? [{ script_id: row.id, content_item_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" }]
        : [],
      error: null,
    }));
    const updated = await updateContentScript(row.id, { title: "New" });
    expect(query.update).toHaveBeenLastCalledWith({ title: "New" });
    expect(updated?.sourceContentItemIds).toEqual(["aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"]);
    expect(updated?.sourceContentItemId).toBe("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
  });

  it("creates with null explicitly or when no default exists, and otherwise uses the default", async () => {
    const { query, lookup } = setup(null);
    await createContentScript({ workflowColumnId: null });
    expect(lookup.select).not.toHaveBeenCalled();
    expect(query.insert).toHaveBeenLastCalledWith(expect.objectContaining({ workflow_column_id: null }));
    await createContentScript({});
    expect(query.insert).toHaveBeenLastCalledWith(expect.objectContaining({ workflow_column_id: null }));
    setup();
    const active = admin().from("content_scripts");
    await createContentScript({});
    expect(active.insert).toHaveBeenCalledWith(expect.objectContaining({ workflow_column_id: column }));
  });

  it("rejects unavailable explicit IDs and missing legacy status mapping", async () => {
    const { query } = setup(null);
    await expect(updateContentScript(row.id, { workflowColumnId: column })).rejects.toMatchObject({ status: 400 });
    await expect(createContentScript({ status: "ready" })).rejects.toMatchObject({ status: 400 });
    expect(query.update).not.toHaveBeenCalled();
    expect(query.insert).not.toHaveBeenCalled();
  });

  it("deletes only active columns and invalidates cached related reads on success", async () => {
    const { deletedQuery } = setup();
    admin.mockReturnValue({ from: () => deletedQuery });
    expect(await deleteScriptWorkflowColumn(column)).toBe(true);
    expect(deletedQuery.eq).toHaveBeenCalledWith("id", column);
    expect(deletedQuery.eq).toHaveBeenCalledWith("lifecycle", "active");
    expect(bump).toHaveBeenCalledOnce();
    deletedQuery.select.mockResolvedValue({ data: [], error: null });
    expect(await deleteScriptWorkflowColumn(column)).toBe(false);
    expect(bump).toHaveBeenCalledOnce();
  });

  it("rejects reserved names even when called outside routes", async () => {
    setup();
    await expect(createScriptWorkflowColumn(" SIN  ESTADO ")).rejects.toMatchObject({ status: 400 });
    await expect(renameScriptWorkflowColumn(column, "Sin estado")).rejects.toMatchObject({ status: 400 });
  });
});
