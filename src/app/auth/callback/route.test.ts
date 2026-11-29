import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";
const mocks = vi.hoisted(() => ({ create: vi.fn(), exchange: vi.fn(), claims: vi.fn(), allowed: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createRouteHandlerSupabaseClient: mocks.create }));
vi.mock("@/lib/server-auth", () => ({ isAllowedSupabaseUser: mocks.allowed }));

describe("auth callback", () => {
  afterEach(() => vi.unstubAllEnvs());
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
  it("preserves refresh cache headers on a successful callback", async () => {
    mocks.allowed.mockReturnValue(true);
    mocks.create.mockImplementation((_req, response) => ({ auth: {
      exchangeCodeForSession: async () => {
        response.cookies.set("sb-auth", "session");
        response.headers.set("cache-control", "private, no-cache, no-store, must-revalidate, max-age=0");
        response.headers.set("pragma", "no-cache");
        response.headers.set("expires", "0");
        return { error: null };
      },
      getClaims: mocks.claims,
    } }));
    const response = await GET(new NextRequest("http://localhost/auth/callback?code=x"));
    expect(response.headers.get("cache-control")).toBe("private, no-cache, no-store, must-revalidate, max-age=0");
    expect(response.headers.get("pragma")).toBe("no-cache");
    expect(response.headers.get("expires")).toBe("0");
    expect(response.cookies.get("sb-auth")?.value).toBe("session");
  });
  it("uses canonical origin behind a proxy and never exchanges on a wrong host", async () => {
    vi.stubEnv("APP_URL", "https://app.example.com");
    mocks.allowed.mockReturnValue(true);
    const request = (host: string) => new NextRequest("http://0.0.0.0:3000/auth/callback?code=x&next=/dashboard", {
      headers: { host, "x-forwarded-host": "evil.test", "x-forwarded-proto": "http" },
    });
    const good = await GET(request("app.example.com"));
    expect(good.headers.get("location")).toBe("https://app.example.com/dashboard");
    expect(good.headers.get("set-cookie")).toContain("sb-auth=session");
    expect(good.headers.get("cache-control")).toBe("private, no-store");
    mocks.exchange.mockClear();
    const denied = await GET(request("preview.example.com"));
    expect(denied.headers.get("location")).toBe("https://app.example.com/login?error=callback");
    expect(mocks.exchange).not.toHaveBeenCalled();
  });
  it.each([
    ["exchange error", { exchangeError: true }],
    ["exchange exception", { exchangeException: true }],
    ["claims error", { claimsError: true }],
    ["claims exception", { claimsException: true }],
    ["missing subject", { claims: {} }],
    ["anonymous", { claims: { sub: "anon", is_anonymous: true } }],
  ])("discards issued cookies on %s", async (_name, scenario) => {
    vi.stubEnv("APP_URL", "https://app.example.com");
    if ("exchangeError" in scenario) mocks.exchange.mockResolvedValue({ error: new Error("exchange") });
    if ("exchangeException" in scenario) mocks.exchange.mockRejectedValue(new Error("exchange"));
    if ("claimsError" in scenario) mocks.claims.mockResolvedValue({ data: null, error: new Error("claims") });
    if ("claimsException" in scenario) mocks.claims.mockRejectedValue(new Error("claims"));
    if ("claims" in scenario) mocks.claims.mockResolvedValue({ data: { claims: scenario.claims }, error: null });
    const response = await GET(new NextRequest("https://app.example.com/auth/callback?code=x"));
    expect(response.headers.get("location")).toBe("https://app.example.com/login?error=callback");
    expect(response.headers.get("set-cookie")).toBeNull();
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });
});
