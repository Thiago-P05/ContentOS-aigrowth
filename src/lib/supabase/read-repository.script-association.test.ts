import { createClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  getContentScript,
  listContentScriptAssociationOptions,
  listContentScripts,
  listContentScriptSummaries,
} from "@/lib/supabase/read-repository";
import { CONTENT_ITEM_SCRIPT_LINKS_MIGRATION_ISSUE } from "@/lib/supabase/errors";

const { admin } = vi.hoisted(() => ({ admin: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ getSupabaseAdmin: admin }));
vi.mock("@/lib/env", async () => ({
  ...await vi.importActual<typeof import("@/lib/env")>("@/lib/env"),
  hasSupabaseConfig: () => true,
}));

const contentId = "12345678-1234-4234-8234-123456789abc";
const otherId = "87654321-1234-4234-8234-123456789abc";
const fixture = Array.from({ length: 1005 }, (_, i) => ({
  id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
  title: `Guion ${i}`,
  source_content_item_id: i === 1 ? null : i % 3 === 0 ? contentId : otherId,
  format: i === 1001 ? "Animación" : i % 4 === 0 ? "Reel" : null,
  updated_at: new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString(),
  document: { blocks: [{ id: "block", type: "paragraph", content: `DOCUMENT_SENTINEL_${i}` }], images: [] },
}));

function jsonResponse(value: unknown) {
  return new Response(JSON.stringify(value), { headers: { "Content-Type": "application/json" } });
}

function pageRows(rows: URLSearchParams, allRows: unknown[]) {
  const offset = Number(rows.get("offset") ?? 0);
  const limit = Number(rows.get("limit") ?? allRows.length);
  return allRows.slice(offset, offset + limit);
}

function sortedFixture() {
  return [...fixture].sort((a, b) =>
    b.updated_at.localeCompare(a.updated_at) || b.id.localeCompare(a.id));
}

function sortedLinks() {
  return fixture
    .flatMap((row) => row.source_content_item_id
      ? [{ script_id: row.id, content_item_id: row.source_content_item_id }]
      : [])
    .sort((left, right) =>
      left.script_id.localeCompare(right.script_id)
      || left.content_item_id.localeCompare(right.content_item_id));
}

describe("content script association projection", () => {
  const requests: URL[] = [];
  beforeEach(() => {
    requests.length = 0;
    admin.mockReturnValue(createClient("http://localhost:54321", "test-key", {
      global: {
        fetch: async (input) => {
          const url = new URL(String(input));
          requests.push(url);
          if (url.pathname.endsWith("/content_item_scripts")) {
            return jsonResponse(pageRows(url.searchParams, sortedLinks()));
          }
          return jsonResponse(pageRows(
            url.searchParams,
            sortedFixture().map((row) => ({ id: row.id, title: row.title, format: row.format })),
          ));
        },
      },
    }));
  });

  it("reads every script and link page beyond the Data API cap", async () => {
    const options = await listContentScriptAssociationOptions(contentId);

    const scriptRequests = requests.filter((url) => url.pathname.endsWith("/content_scripts"));
    const linkRequests = requests.filter((url) => url.pathname.endsWith("/content_item_scripts"));
    expect(scriptRequests.length).toBeGreaterThan(1);
    expect(linkRequests.length).toBeGreaterThan(1);
    expect(scriptRequests.map((url) => url.searchParams.get("offset"))).toEqual(["0", "1000", "1005"]);
    expect(linkRequests.map((url) => url.searchParams.get("offset"))).toEqual(["0", "1000", "1004"]);
    expect(scriptRequests.every((url) => url.searchParams.get("limit") === "1000")).toBe(true);
    expect(linkRequests.every((url) => url.searchParams.get("limit") === "1000")).toBe(true);

    const scriptsRequest = scriptRequests[0];
    expect(scriptsRequest.searchParams.get("select")).toBe("id,title,format");
    expect(scriptsRequest.searchParams.get("order")).toContain("updated_at.desc");
    expect(scriptsRequest.searchParams.get("order")).toContain("id.desc");
    expect(scriptsRequest.searchParams.has("or")).toBe(false);
    expect(linkRequests[0].searchParams.get("select")).toBe("script_id,content_item_id");
    expect(linkRequests[0].searchParams.get("order")).toBe("script_id.asc,content_item_id.asc");

    const expected = sortedFixture().map((row) => {
      const ids = row.source_content_item_id ? [row.source_content_item_id] : [];
      return {
        id: row.id,
        title: row.title,
        format: row.format,
        sourceContentItemId: ids.length === 1 ? ids[0] : null,
        sourceContentItemIds: ids,
        linkedToCurrentContentItem: ids.includes(contentId),
      };
    });
    expect(options).toEqual(expected);
    expect(options.find((option) => option.format === "Animación")).toMatchObject({
      id: fixture[1001].id,
      linkedToCurrentContentItem: false,
      sourceContentItemIds: [otherId],
    });
    expect(JSON.stringify(options)).not.toContain("DOCUMENT_SENTINEL");
  });

  it("exposes every link for a script linked to several pieces", async () => {
    admin.mockReturnValue(createClient("http://localhost:54321", "test-key", {
      global: {
        fetch: async (input) => {
          const url = new URL(String(input));
          if (url.pathname.endsWith("/content_item_scripts")) {
            return jsonResponse(pageRows(url.searchParams, [
              { script_id: fixture[0].id, content_item_id: otherId },
              { script_id: fixture[0].id, content_item_id: contentId },
            ]));
          }
          return jsonResponse(pageRows(url.searchParams, [
            { id: fixture[0].id, title: fixture[0].title, format: "Animación" },
          ]));
        },
      },
    }));

    const options = await listContentScriptAssociationOptions(contentId);
    expect(options).toEqual([{
      id: fixture[0].id,
      title: fixture[0].title,
      format: "Animación",
      sourceContentItemId: null,
      sourceContentItemIds: [contentId, otherId],
      linkedToCurrentContentItem: true,
    }]);
  });

  it.each(["invalid", `${contentId},id.not.is.null`, `${contentId})`, "", `${contentId}\n`])(
    "does not issue a raw filter for invalid UUID %j",
    async (id) => {
      expect(await listContentScriptAssociationOptions(id)).toEqual([]);
      expect(requests).toHaveLength(0);
    },
  );

  it("reports the missing bridge migration instead of returning an empty list", async () => {
    admin.mockReturnValue(createClient("http://localhost:54321", "test-key", {
      global: {
        fetch: async (input) => {
          const url = new URL(String(input));
          if (url.pathname.endsWith("/content_item_scripts")) {
            return new Response(JSON.stringify({
              message: "Could not find the table 'public.content_item_scripts' in the schema cache",
              code: "PGRST205",
            }), { status: 404, headers: { "Content-Type": "application/json" } });
          }
          return jsonResponse([]);
        },
      },
    }));

    await expect(listContentScriptAssociationOptions(contentId)).rejects.toMatchObject({
      status: 503,
      message: CONTENT_ITEM_SCRIPT_LINKS_MIGRATION_ISSUE,
    });
    await expect(listContentScripts()).rejects.toMatchObject({
      status: 503,
      message: CONTENT_ITEM_SCRIPT_LINKS_MIGRATION_ISSUE,
    });
    await expect(listContentScriptSummaries()).rejects.toMatchObject({
      status: 503,
      message: CONTENT_ITEM_SCRIPT_LINKS_MIGRATION_ISSUE,
    });
    await expect(getContentScript(fixture[0].id)).rejects.toMatchObject({
      status: 503,
      message: CONTENT_ITEM_SCRIPT_LINKS_MIGRATION_ISSUE,
    });
  });

  it("keeps returning an empty list for unrelated setup errors", async () => {
    admin.mockReturnValue(createClient("http://localhost:54321", "test-key", {
      global: {
        fetch: async () => new Response(JSON.stringify({
          message: "Could not find the table 'public.other_table' in the schema cache",
          code: "PGRST205",
        }), { status: 404, headers: { "Content-Type": "application/json" } }),
      },
    }));

    await expect(listContentScriptAssociationOptions(contentId)).resolves.toEqual([]);
  });

  it("propagates non-recoverable query errors", async () => {
    admin.mockReturnValue(createClient("http://localhost:54321", "test-key", {
      global: { fetch: async () => new Response(JSON.stringify({ message: "boom", code: "XX000" }), {
        status: 400, headers: { "Content-Type": "application/json" },
      }) },
    }));
    await expect(listContentScriptAssociationOptions(contentId)).rejects.toBeTruthy();
  });
});
