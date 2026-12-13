import { createClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fetchScriptVersions, fetchContentScriptRows, fetchContentScriptSummaryRows } from "@/lib/supabase/queries";

const { admin } = vi.hoisted(() => ({ admin: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ getSupabaseAdmin: admin }));

const rows = Array.from({ length: 5 }, (_, index) => ({
  id: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
  title: `Guion ${index}`,
  document: { blocks: [], images: [] },
  status: "idea",
  workflow_column_id: null,
  format: null,
  scheduled_at: null,
  source_content_item_id: null,
  target_platforms: [],
  target_connection_ids: [],
  creator_kind: "manual",
  creator_name: null,
  creator_agent_id: null,
  created_at: new Date(Date.UTC(2026, 0, 1, 0, index)).toISOString(),
  updated_at: new Date(Date.UTC(2026, 0, 1, 0, index)).toISOString(),
})).reverse();

function pageRows(url: URL, allRows: unknown[]) {
  const offset = Number(url.searchParams.get("offset") ?? 0);
  return allRows.slice(offset, offset + 2);
}

describe("content script list pagination", () => {
  const requests: URL[] = [];

  beforeEach(() => {
    requests.length = 0;
    admin.mockReturnValue(createClient("http://localhost:54321", "test-key", {
      global: {
        fetch: async (input) => {
          const url = new URL(String(input));
          requests.push(url);
          const data = url.pathname.endsWith("/content_item_scripts")
            ? []
            : pageRows(url, rows);
          return new Response(JSON.stringify(data), {
            headers: { "Content-Type": "application/json" },
          });
        },
      },
    }));
  });

  it("checks all versions without downloading documents or publication links", async () => {
    expect(await fetchScriptVersions()).toEqual(rows.map(row => ({ id: row.id, updatedAt: row.updated_at })));
    expect(requests.every(url => url.searchParams.get("select") === "id,updated_at")).toBe(true);
  });

  it("returns every full script when the server cap is below the requested page", async () => {
    const result = await fetchContentScriptRows();

    expect(result.map((row) => row.id)).toEqual(rows.map((row) => row.id));
    const scriptRequests = requests.filter((url) => url.pathname.endsWith("/content_scripts"));
    expect(scriptRequests.map((url) => url.searchParams.get("offset"))).toEqual(["0", "2", "4", "5"]);
    expect(scriptRequests[0].searchParams.get("order")).toBe("updated_at.desc,id.desc");
  });

  it("returns every summary when the server cap is below the requested page", async () => {
    const result = await fetchContentScriptSummaryRows();

    expect(result.map((row) => row.id)).toEqual(rows.map((row) => row.id));
    const scriptRequests = requests.filter((url) => url.pathname.endsWith("/content_scripts"));
    expect(scriptRequests.map((url) => url.searchParams.get("offset"))).toEqual(["0", "2", "4", "5"]);
    expect(scriptRequests[0].searchParams.get("select")).not.toContain("document");
  });
});
