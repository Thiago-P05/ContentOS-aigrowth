import { createClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { listContentScriptAssociationOptions } from "@/lib/supabase/read-repository";

const { admin } = vi.hoisted(() => ({ admin: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ getSupabaseAdmin: admin }));
vi.mock("@/lib/env", async () => ({
  ...await vi.importActual<typeof import("@/lib/env")>("@/lib/env"),
  hasSupabaseConfig: () => true,
}));

const contentId = "12345678-1234-4234-8234-123456789abc";
const otherId = "87654321-1234-4234-8234-123456789abc";
const fixture = Array.from({ length: 240 }, (_, i) => ({
  id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
  title: `Guion ${i}`,
  source_content_item_id: i % 3 === 0 ? contentId : i % 3 === 1 ? null : otherId,
  updated_at: new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString(),
  document: { blocks: [{ id: "block", type: "paragraph", content: `DOCUMENT_SENTINEL_${i} ${"texto ".repeat(700)}` }], images: [] },
}));

describe("content script association projection", () => {
  const requests: URL[] = [];
  beforeEach(() => {
    requests.length = 0;
    admin.mockReturnValue(createClient("http://localhost:54321", "test-key", {
      global: {
        fetch: async (input) => {
          const url = new URL(String(input));
          requests.push(url);
          const select = url.searchParams.get("select");
          const filter = url.searchParams.get("or");
          const rows = fixture
            .filter((row) => !filter || row.source_content_item_id === null || row.source_content_item_id === contentId)
            .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
            .map((row) => select === "*" ? row : {
              id: row.id, title: row.title, source_content_item_id: row.source_content_item_id,
            });
          return new Response(JSON.stringify(rows), { headers: { "Content-Type": "application/json" } });
        },
      },
    }));
  });

  it("sends only three columns, filters at the database and preserves descending order without a new limit", async () => {
    const options = await listContentScriptAssociationOptions(contentId);
    expect(requests).toHaveLength(1);
    expect(requests[0].searchParams.get("select")).toBe("id,title,source_content_item_id");
    expect(requests[0].searchParams.get("or")).toBe(`(source_content_item_id.is.null,source_content_item_id.eq.${contentId})`);
    expect(requests[0].searchParams.get("order")).toBe("updated_at.desc");
    expect(requests[0].searchParams.has("limit")).toBe(false);
    const expected = [...fixture].reverse().filter((row) => row.source_content_item_id === null || row.source_content_item_id === contentId);
    expect(options).toEqual(expected.map(({ id, title, source_content_item_id }) => ({
      id, title, sourceContentItemId: source_content_item_id,
    })));
    expect(JSON.stringify(options)).not.toContain("DOCUMENT_SENTINEL");

    const oldBytes = Buffer.byteLength(JSON.stringify([...fixture].reverse()));
    const newBytes = Buffer.byteLength(JSON.stringify(options));
    console.info(`Synthetic 240 scripts: old selector props ${oldBytes} bytes; projected props ${newBytes} bytes`);
    expect(newBytes).toBeLessThan(oldBytes / 50);
  });

  it.each(["invalid", `${contentId},id.not.is.null`, `${contentId})`, "", `${contentId}\n`])(
    "does not issue a raw filter for invalid UUID %j", async (id) => {
      expect(await listContentScriptAssociationOptions(id)).toEqual([]);
      expect(requests).toHaveLength(0);
    },
  );

  it("propagates non-recoverable query errors", async () => {
    admin.mockReturnValue(createClient("http://localhost:54321", "test-key", {
      global: { fetch: async () => new Response(JSON.stringify({ message: "boom", code: "XX000" }), {
        status: 400, headers: { "Content-Type": "application/json" },
      }) },
    }));
    await expect(listContentScriptAssociationOptions(contentId)).rejects.toBeTruthy();
  });
});
