import { createClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fetchContentScriptFormatRows } from "@/lib/supabase/queries";

const { admin } = vi.hoisted(() => ({ admin: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ getSupabaseAdmin: admin }));

const scripts = Array.from({ length: 1005 }, (_, index) => ({
  id: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
  format: index === 1004 ? "Animación" : index % 2 === 0 ? "Reel" : "Carrusel",
}));
const links = scripts
  .slice(0, 1004)
  .map((script, index) => ({
    script_id: script.id,
    content_item_id: `11111111-1111-4111-8111-${String(index).padStart(12, "0")}`,
  }));

function pageRows(url: URL, allRows: unknown[]) {
  const offset = Number(url.searchParams.get("offset") ?? 0);
  const limit = Number(url.searchParams.get("limit") ?? allRows.length);
  return allRows.slice(offset, offset + limit);
}

describe("content script format rows", () => {
  const requests: URL[] = [];

  beforeEach(() => {
    requests.length = 0;
    admin.mockReturnValue(createClient("http://localhost:54321", "test-key", {
      global: {
        fetch: async (input) => {
          const url = new URL(String(input));
          requests.push(url);
          const rows = url.pathname.endsWith("/content_item_scripts")
            ? [...links].sort((left, right) =>
                left.script_id.localeCompare(right.script_id)
                || left.content_item_id.localeCompare(right.content_item_id))
            : [...scripts].sort((left, right) => left.id.localeCompare(right.id));
          return new Response(JSON.stringify(pageRows(url, rows)), {
            headers: { "Content-Type": "application/json" },
          });
        },
      },
    }));
  });

  it("keeps unassociated formats for known formats while paginating both tables", async () => {
    const rows = await fetchContentScriptFormatRows();

    expect(rows).toHaveLength(1005);
    expect(rows.filter((row) => row.content_item_id !== null)).toHaveLength(1004);
    expect(rows.find((row) => row.format === "Animación")).toEqual({
      content_item_id: null,
      format: "Animación",
    });

    const scriptRequests = requests.filter((url) => url.pathname.endsWith("/content_scripts"));
    const linkRequests = requests.filter((url) => url.pathname.endsWith("/content_item_scripts"));
    expect(scriptRequests.map((url) => url.searchParams.get("offset"))).toEqual(["0", "1000", "1005"]);
    expect(linkRequests.map((url) => url.searchParams.get("offset"))).toEqual(["0", "1000", "1004"]);
  });
});
