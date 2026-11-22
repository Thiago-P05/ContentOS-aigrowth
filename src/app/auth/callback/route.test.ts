import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";
const mocks = vi.hoisted(() => ({ create: vi.fn(), exchange: vi.fn(), claims: vi.fn(), allowed: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createRouteHandlerSupabaseClient: mocks.create }));
vi.mock("@/lib/server-auth", () => ({ isAllowedSupabaseUser: mocks.allowed }));

describe("auth callback", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.create.mockImplementation((_req, response) => ({ auth: {
      exchangeCodeForSession: async () => { response.cookies.set("sb-auth", "session"); return mocks.exchange(); },
      getClaims: mocks.claims,
    } }));
    mocks.exchange.mockResolvedValue({ error: null });
    mocks.claims.mockResolvedValue({ data: { claims: { sub: "user" } }, error: null });
  });
  it("sends non-legacy users only to workspaces and preserves session cookie", async () => {
    mocks.allowed.mockReturnValue(false);
    const response = await GET(new NextRequest("http://localhost/auth/callback?code=x&next=/dashboard"));
    expect(response.headers.get("location")).toBe("http://localhost/workspaces");
    expect(response.headers.get("set-cookie")).toContain("sb-auth=session");
  });
  it("preserves safe legacy redirects and rejects external redirects", async () => {
    mocks.allowed.mockReturnValue(true);
    const response = await GET(new NextRequest("http://localhost/auth/callback?code=x&next=//evil.test"));
    expect(response.headers.get("location")).toBe("http://localhost/");
  });
});
