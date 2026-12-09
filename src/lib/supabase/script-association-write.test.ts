import { beforeEach, describe, expect, it, vi } from "vitest";

const { admin, bump } = vi.hoisted(() => ({ admin: vi.fn(), bump: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ getSupabaseAdmin: admin }));
vi.mock("@/lib/cache/read-cache", () => ({ bumpDashboardCacheGeneration: bump }));

import {
  createContentScript,
  replaceContentItemScriptAssociation,
  updateContentScript,
} from "@/lib/supabase/write-repository";
import { CONTENT_ITEM_SCRIPT_LINKS_MIGRATION_ISSUE } from "@/lib/supabase/errors";

const item1 = "11111111-1111-4111-8111-111111111111";
const item2 = "22222222-2222-4222-8222-222222222222";
const item3 = "33333333-3333-4333-8333-333333333333";
const script1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const script2 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const script3 = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

type ScriptRow = {
  id: string;
  title: string;
  document: { blocks: Array<{ id: string; type: string; content: string }>; images: unknown[] };
  status: string;
  workflow_column_id: string | null;
  format: string | null;
  scheduled_at: string | null;
  source_content_item_id: string | null;
  target_platforms: string[];
  target_connection_ids: string[];
  creator_kind: string;
  creator_name: string | null;
  creator_agent_id: string | null;
  created_at: string;
  updated_at: string;
};

function scriptRow(id: string, title = "Guion"): ScriptRow {
  return {
    id, title, document: { blocks: [], images: [] }, status: "idea",
    workflow_column_id: null, format: null, scheduled_at: null, source_content_item_id: null,
    target_platforms: [], target_connection_ids: [], creator_kind: "manual",
    creator_name: null, creator_agent_id: null, created_at: "", updated_at: "",
  };
}

function createFake(options?: { failLinkTable?: boolean }) {
  const scripts = new Map<string, ScriptRow>([
    [script1, scriptRow(script1)],
    [script2, scriptRow(script2)],
  ]);
  const links = new Map<string, string>(); // content_item_id -> script_id
  const calls = {
    inserts: [] as Record<string, unknown>[],
    updates: [] as Record<string, unknown>[],
    rpc: [] as Array<{ name: string; params: Record<string, unknown> }>,
    insertsCount: 0,
  };

  function rpc(name: string, params: Record<string, unknown>) {
    calls.rpc.push({ name, params });

    if (name === "replace_content_script_association") {
      const contentItemId = params.p_content_item_id as string;
      const nextScriptId = params.p_script_id as string | null;
      const expected = params.p_expected_current_script_id as string | null;
      const current = links.get(contentItemId) ?? null;
      if (current !== expected) {
        return Promise.resolve({ data: null, error: { code: "P0001", message: "content script association conflict" } });
      }
      if (nextScriptId && !scripts.has(nextScriptId)) {
        return Promise.resolve({ data: null, error: { code: "23503", message: "content script not found" } });
      }
      if (nextScriptId === null) {
        links.delete(contentItemId);
      } else {
        links.set(contentItemId, nextScriptId);
      }
      return Promise.resolve({ data: [{ previous_script_id: current, script_id: nextScriptId }], error: null });
    }

    if (name === "create_content_script_with_association") {
      const contentItemId = params.p_source_content_item_id as string;
      if (links.get(contentItemId)) {
        return Promise.resolve({ data: null, error: { code: "P0001", message: "content item already has another script" } });
      }
      const row = scriptRow(script3, (params.p_title as string) ?? "Guion");
      row.document = params.p_document as ScriptRow["document"];
      row.status = (params.p_status as string) ?? "idea";
      row.workflow_column_id = (params.p_workflow_column_id as string | null) ?? null;
      row.format = (params.p_format as string | null) ?? null;
      row.target_platforms = (params.p_target_platforms as string[]) ?? [];
      row.target_connection_ids = (params.p_target_connection_ids as string[]) ?? [];
      scripts.set(row.id, row);
      links.set(contentItemId, row.id);
      return Promise.resolve({ data: row, error: null });
    }

    if (name === "update_content_script_with_association") {
      const scriptId = params.p_script_id as string;
      const current = scripts.get(scriptId);
      if (!current) {
        return Promise.resolve({ data: null, error: { code: "23503", message: "content script not found" } });
      }
      const mode = params.p_source_mode as "set" | "clear";
      const contentItemId = params.p_source_content_item_id as string | null;
      const scriptContentItems = [...links.entries()]
        .filter(([, linkedScriptId]) => linkedScriptId === scriptId)
        .map(([linkedContentItemId]) => linkedContentItemId);

      if (mode === "set") {
        const occupant = links.get(contentItemId!);
        if (occupant && occupant !== scriptId) {
          return Promise.resolve({ data: null, error: { code: "P0001", message: "content item already has another script" } });
        }
      } else if (scriptContentItems.length > 1) {
        return Promise.resolve({ data: null, error: { code: "P0001", message: "content script has multiple associations" } });
      }

      const row = { ...current, ...(params.p_patch as Partial<ScriptRow>) };
      scripts.set(scriptId, row);
      if (mode === "set") {
        links.set(contentItemId!, scriptId);
      } else if (scriptContentItems.length === 1) {
        links.delete(scriptContentItems[0]);
      }
      return Promise.resolve({ data: row, error: null });
    }

    return Promise.resolve({ data: null, error: { code: "PGRST202", message: "unknown" } });
  }

  class Query {
    table: string;
    operation: "select" | "insert" | "update" | "delete" = "select";
    payload: Record<string, unknown> | null = null;
    eqs: Array<[string, unknown]> = [];
    ins: Array<[string, unknown[]]> = [];
    from = 0;
    to: number | null = null;

    constructor(table: string) { this.table = table; }
    select() { return this; }
    insert(payload: Record<string, unknown>) { this.operation = "insert"; this.payload = payload; return this; }
    update(payload: Record<string, unknown>) { this.operation = "update"; this.payload = payload; return this; }
    delete() { this.operation = "delete"; return this; }
    eq(column: string, value: unknown) { this.eqs.push([column, value]); return this; }
    in(column: string, values: unknown[]) { this.ins.push([column, values]); return this; }
    order() { return this; }
    range(from: number, to: number) { this.from = from; this.to = to; return this; }

    async maybeSingle() { return this.exec(true); }
    async single() { return this.exec(true); }
    then(resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) {
      return Promise.resolve(this.exec(false)).then(resolve, reject);
    }

    private async exec(single: boolean) {
      if (this.table === "script_workflow_columns") {
        return { data: null, error: null };
      }

      if (this.table === "content_item_scripts") {
        if (options?.failLinkTable && this.operation === "select") {
          return {
            data: null,
            error: {
              code: "PGRST205",
              message: "Could not find the table 'public.content_item_scripts' in the schema cache",
            },
          };
        }
        if (this.operation === "select") {
          const contentItemId = this.eqs.find(([column]) => column === "content_item_id")?.[1] as string | undefined;
          if (contentItemId) {
            const linked = links.get(contentItemId);
            return { data: linked ? { script_id: linked } : null, error: null };
          }
          const requested = (this.ins.find(([column]) => column === "script_id")?.[1] ?? []) as string[];
          const allLinks = [...links.entries()]
            .filter(([, linkedScriptId]) => requested.includes(linkedScriptId))
            .map(([linkedContentItemId, linkedScriptId]) => ({
              content_item_id: linkedContentItemId,
              script_id: linkedScriptId,
            }))
            .sort((left, right) => left.script_id.localeCompare(right.script_id)
              || left.content_item_id.localeCompare(right.content_item_id));
          return {
            data: allLinks.slice(this.from, this.to === null ? undefined : this.to + 1),
            error: null,
          };
        }
        return { data: null, error: null };
      }

      if (this.table !== "content_scripts") {
        return { data: null, error: null };
      }

      if (this.operation === "insert") {
        calls.inserts.push(this.payload!);
        calls.insertsCount += 1;
        const row = {
          ...scriptRow(script3),
          ...(this.payload as Partial<ScriptRow>),
          id: script3,
        } as ScriptRow;
        scripts.set(row.id, row);
        return { data: single ? row : [row], error: null };
      }

      const id = this.eqs.find(([column]) => column === "id")?.[1] as string | undefined;

      if (this.operation === "update" && id) {
        calls.updates.push(this.payload!);
        const current = scripts.get(id);
        if (!current) return { data: null, error: null };
        const row = { ...current, ...(this.payload as Partial<ScriptRow>) };
        scripts.set(id, row);
        return { data: single ? row : [row], error: null };
      }

      if (this.operation === "delete" && id) {
        scripts.delete(id);
        return { data: null, error: null };
      }

      if (id) {
        return { data: single ? scripts.get(id) ?? null : [scripts.get(id)].filter(Boolean), error: null };
      }

      const ids = this.ins.find(([column]) => column === "id")?.[1] as string[] | undefined;
      if (ids) {
        return { data: ids.flatMap((scriptId) => scripts.get(scriptId) ? [scripts.get(scriptId)!] : []), error: null };
      }

      return { data: [], error: null };
    }
  }

  admin.mockReturnValue({ from: (table: string) => new Query(table), rpc });

  return {
    scripts, links, calls,
    seedLink(contentItemId: string, scriptId: string) { links.set(contentItemId, scriptId); },
  };
}

describe("application-level script association writes", () => {
  beforeEach(() => { vi.resetAllMocks(); bump.mockResolvedValue(undefined); });

  it("adds only the requested piece and preserves sibling links", async () => {
    const fake = createFake();
    fake.seedLink(item1, script1);
    fake.seedLink(item2, script1);

    const updated = await updateContentScript(script1, { sourceContentItemId: item3 });

    expect(fake.links.get(item1)).toBe(script1);
    expect(fake.links.get(item2)).toBe(script1);
    expect(fake.links.get(item3)).toBe(script1);
    expect(updated?.sourceContentItemIds).toEqual([item1, item2, item3]);
    expect(updated?.sourceContentItemId).toBeNull();
    expect(fake.calls.updates).toHaveLength(0);
  });

  it("rejects a piece already owned by another script without touching metadata", async () => {
    const fake = createFake();
    fake.seedLink(item2, script2);

    await expect(updateContentScript(script1, { title: "Nuevo", sourceContentItemId: item2 }))
      .rejects.toMatchObject({ status: 409 });
    expect(fake.links.get(item2)).toBe(script2);
    expect(fake.scripts.get(script1)?.title).toBe("Guion");
    expect(fake.calls.updates).toHaveLength(0);
  });

  it("rejects ambiguous singular unlinks and only removes an unambiguous one", async () => {
    const fake = createFake();
    fake.seedLink(item1, script1);
    fake.seedLink(item2, script1);

    await expect(updateContentScript(script1, { title: "No debe cambiar", sourceContentItemId: null }))
      .rejects.toMatchObject({ status: 409 });
    expect(fake.links.size).toBe(2);
    expect(fake.scripts.get(script1)?.title).toBe("Guion");

    fake.links.delete(item2);
    fake.seedLink(item2, script2);
    const updated = await updateContentScript(script1, { sourceContentItemId: null });
    expect(fake.links.has(item1)).toBe(false);
    expect(fake.links.get(item2)).toBe(script2);
    expect(updated?.sourceContentItemIds).toEqual([]);
  });

  it("rolls back a create whose requested piece is already linked", async () => {
    const fake = createFake();
    fake.seedLink(item1, script2);
    const before = fake.scripts.size;

    await expect(createContentScript({ sourceContentItemId: item1 }))
      .rejects.toMatchObject({ status: 409 });
    expect(fake.scripts.size).toBe(before);
    expect(fake.links.get(item1)).toBe(script2);
  });

  it("creates with association in one RPC and returns the link", async () => {
    const fake = createFake();

    const created = await createContentScript({ sourceContentItemId: item3 });

    expect(created.sourceContentItemIds).toEqual([item3]);
    expect(fake.links.get(item3)).toBe(created.id);
    expect(fake.scripts.has(created.id)).toBe(true);
    expect(fake.calls.rpc.at(-1)?.name).toBe("create_content_script_with_association");
  });

  it("maps a missing bridge table to the migration 503 on write reads", async () => {
    createFake({ failLinkTable: true });

    await expect(updateContentScript(script1, { title: "Sin tabla puente" })).rejects.toMatchObject({
      status: 503,
      message: CONTENT_ITEM_SCRIPT_LINKS_MIGRATION_ISSUE,
    });
  });

  it("reads every bridge page when a script has more than one API page of links", async () => {
    const fake = createFake();
    for (let index = 0; index < 1001; index += 1) {
      fake.links.set(`content-${String(index).padStart(4, "0")}`, script1);
    }

    const updated = await updateContentScript(script1, { title: "Con muchos vínculos" });

    expect(updated?.sourceContentItemIds).toHaveLength(1001);
    expect(fake.calls.updates.at(-1)).toEqual({ title: "Con muchos vínculos" });
  });

  it("returns both changed scripts with their full link arrays after a replace", async () => {
    const fake = createFake();
    fake.seedLink(item1, script1);
    fake.seedLink(item2, script1);

    const changed = await replaceContentItemScriptAssociation({
      contentItemId: item1,
      scriptId: script2,
      expectedCurrentScriptId: script1,
    });

    expect(fake.links.get(item1)).toBe(script2);
    expect(fake.links.get(item2)).toBe(script1);
    const byId = new Map(changed.map((script) => [script.id, script.sourceContentItemIds]));
    expect(byId.get(script1)).toEqual([item2]);
    expect(byId.get(script2)).toEqual([item1]);
  });
});
