import { createClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fetchContentItemOptionRows } from "@/lib/supabase/queries";
import { listContentItemOptions } from "@/lib/supabase/read-repository";

const { admin } = vi.hoisted(() => ({ admin: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ getSupabaseAdmin: admin }));
vi.mock("@/lib/env", async () => ({
  ...await vi.importActual<typeof import("@/lib/env")>("@/lib/env"),
  hasSupabaseConfig: () => true,
}));

const platform = (index: number) => index % 3 === 0 ? "instagram" : index % 3 === 1 ? "tiktok" : "youtube";
const items = Array.from({ length: 1005 }, (_, index) => ({
  id: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
  title: `Contenido ${index}`,
  caption: index % 5 === 0 ? null : `Caption ${index}`,
  platform: platform(index),
  published_at: new Date(Date.UTC(2026, 0, 1, 0, index)).toISOString(),
}));

function pageRows(url: URL, allRows: unknown[]) {
  const offset = Number(url.searchParams.get("offset") ?? 0);
  const limit = Number(url.searchParams.get("limit") ?? allRows.length);
  return allRows.slice(offset, offset + limit);
}

describe("content item option rows", () => {
  const requests: URL[] = [];

  beforeEach(() => {
    requests.length = 0;
    admin.mockReturnValue(createClient("http://localhost:54321", "test-key", {
      global: {
        fetch: async (input) => {
          const url = new URL(String(input));
          requests.push(url);
          return new Response(JSON.stringify(pageRows(url, items)), {
            headers: { "Content-Type": "application/json" },
          });
        },
      },
    }));
  });

  it("paginates every content item without metrics or insights", async () => {
    const rows = await fetchContentItemOptionRows();

    expect(rows).toHaveLength(1005);
    expect(rows[0]).toEqual(items[0]);
    expect(requests.map((url) => url.searchParams.get("offset"))).toEqual(["0", "1000", "1005"]);
    expect(requests[0].searchParams.get("select")).toBe("id,title,caption,platform,published_at");
    expect(requests[0].searchParams.get("order")).toContain("published_at.desc");
    expect(requests[0].searchParams.get("order")).toContain("id.desc");
    expect(requests[0].searchParams.get("platform")).toBe("in.(instagram,tiktok,youtube)");
  });

  it("maps the lightweight rows to the shape consumed by the scripts drawer", async () => {
    const options = await listContentItemOptions();

    expect(options).toHaveLength(1005);
    expect(options[0]).toMatchObject({
      id: items[0].id,
      title: items[0].title,
      caption: items[0].caption,
      platform: items[0].platform,
      publishedAt: items[0].published_at,
      latestMetrics: {},
      latestInsight: null,
      hasInsight: false,
    });
    expect(requests.every((url) => url.pathname.endsWith("/content_items"))).toBe(true);
  });
});
