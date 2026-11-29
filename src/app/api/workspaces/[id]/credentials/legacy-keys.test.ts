import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET, PATCH } from "./route";

const mocks = vi.hoisted(() => ({ upsert: vi.fn() }));
const id = "11111111-1111-4111-8111-111111111111";
const context = { params: Promise.resolve({ id }) };
const legacyKeys = ["OPENROUTER_API_KEY_ANALYSIS_COMPETENCIA", "OPENROUTER_API_KEY"];

vi.mock("@/lib/workspace-auth", () => ({
  requireWorkspaceUser: async () => ({
    id: "owner",
    supabase: { from: () => ({
      select: () => ({ eq: () => ({ eq: () => ({
        maybeSingle: async () => ({ data: { id }, error: null }),
      }) }) }),
    }) },
  }),
}));

vi.mock("@/lib/supabase/admin", () => ({
  getSupabaseAdmin: () => ({
    from: () => ({
      select: () => ({ eq: async () => ({
        data: [
          { key: "OPENROUTER_API_KEY_ANALYSIS" },
          ...legacyKeys.map((key) => ({ key })),
        ],
        error: null,
      }) }),
      upsert: mocks.upsert,
    }),
  }),
}));

describe("retired workspace credential keys", () => {
  beforeEach(() => mocks.upsert.mockReset());

  it("GET excludes legacy rows and returns exactly the ten supported statuses", async () => {
    const response = await GET(new Request("https://app.test"), context);
    const { credentials } = await response.json();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(Object.keys(credentials)).toEqual([
      "INSTAGRAM_CLIENT_ID", "INSTAGRAM_CLIENT_SECRET", "INSTAGRAM_ACCESS_TOKEN", "INSTAGRAM_USER_ID",
      "TIKTOK_CLIENT_KEY", "TIKTOK_CLIENT_SECRET", "YOUTUBE_CLIENT_ID", "YOUTUBE_CLIENT_SECRET",
      "OPENROUTER_API_KEY_ANALYSIS", "OPENROUTER_API_KEY_TRANSCRIPTION",
    ]);
    expect(credentials.OPENROUTER_API_KEY_ANALYSIS).toEqual({ configured: true });
    expect(credentials.OPENROUTER_API_KEY_TRANSCRIPTION).toEqual({ configured: false });
    for (const key of legacyKeys) expect(credentials).not.toHaveProperty(key);
  });

  it.each(legacyKeys)("rejects mixed valid and retired %s without saving", async (key) => {
    for (const credentials of [
      { INSTAGRAM_CLIENT_ID: "valid", [key]: "retired" },
      { [key]: "retired", INSTAGRAM_CLIENT_ID: "valid" },
      { INSTAGRAM_CLIENT_ID: "valid", [key]: "", UNKNOWN: "invalid" },
    ]) {
      const response = await PATCH(new Request("https://app.test", {
        method: "PATCH",
        headers: { origin: "https://app.test", "content-type": "application/json" },
        body: JSON.stringify({ credentials }),
      }), context);
      expect(response.status).toBe(400);
      expect(response.headers.get("cache-control")).toContain("no-store");
      expect(mocks.upsert).not.toHaveBeenCalled();
    }
  });
});
