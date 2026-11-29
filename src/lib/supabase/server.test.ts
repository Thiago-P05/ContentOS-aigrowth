import { NextRequest, NextResponse } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createProxySupabaseClient, createRouteHandlerSupabaseClient } from "./server";
import { proxy } from "@/proxy";

const mocks = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock("@supabase/ssr", () => ({ createServerClient: mocks.create }));

const cacheHeaders = {
  "Cache-Control": "private, no-cache, no-store, must-revalidate, max-age=0",
  Expires: "0",
  Pragma: "no-cache",
  "X-Unrelated": "must-not-propagate",
};

describe("Supabase SSR response adapter", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon");
    vi.stubEnv("ALLOWED_USER_ID", "");
    vi.stubEnv("ALLOWED_USER_EMAIL", "");
    vi.stubEnv("CONTENTOS_ENABLE_SIGNUP", "");
    vi.stubEnv("APP_URL", "");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("writes refresh cookies and only safe cache headers to a route response", () => {
    const response = NextResponse.redirect("http://localhost/login");
    createRouteHandlerSupabaseClient(new NextRequest("http://localhost/"), response);
    const adapter = mocks.create.mock.calls[0][2].cookies;
    adapter.setAll([{ name: "sb-auth", value: "refreshed", options: { path: "/", httpOnly: true } }], cacheHeaders);
    expect(response.cookies.get("sb-auth")?.value).toBe("refreshed");
    expect(response.headers.get("cache-control")).toBe(cacheHeaders["Cache-Control"]);
    expect(response.headers.get("pragma")).toBe("no-cache");
    expect(response.headers.get("expires")).toBe("0");
    expect(response.headers.get("x-unrelated")).toBeNull();
  });

  it("keeps all refresh cookies across proxy writes and rejects unsafe cache policies", () => {
    const request = new NextRequest("http://localhost/dashboard");
    const ref = { current: NextResponse.next({ request }) };
    createProxySupabaseClient(request, ref);
    const adapter = mocks.create.mock.calls[0][2].cookies;
    adapter.setAll([{ name: "one", value: "1", options: { path: "/" } }], cacheHeaders);
    adapter.setAll([{ name: "two", value: "2", options: { path: "/" } }], { "Cache-Control": "public, max-age=60" });
    expect(request.cookies.get("one")?.value).toBe("1");
    expect(request.cookies.get("two")?.value).toBe("2");
    expect(ref.current.cookies.get("one")?.value).toBe("1");
    expect(ref.current.cookies.get("two")?.value).toBe("2");
    expect(ref.current.headers.get("cache-control")).toBe("private, no-store");
    expect(ref.current.headers.get("pragma")).toBe("no-cache");
    expect(ref.current.headers.get("expires")).toBe("0");
  });

  it("carries actual adapter refresh headers and cookies through a Proxy redirect", async () => {
    mocks.create.mockImplementation((_url, _key, { cookies }) => ({
      auth: { getClaims: async () => {
        cookies.setAll([{ name: "sb-auth", value: "refreshed", options: { path: "/" } }], cacheHeaders);
        return { data: { claims: null }, error: null };
      } },
    }));
    const response = await proxy(new NextRequest("http://localhost/dashboard"));
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("http://localhost/login?next=%2Fdashboard");
    expect(response.cookies.get("sb-auth")?.value).toBe("refreshed");
    expect(response.headers.get("cache-control")).toBe(cacheHeaders["Cache-Control"]);
    expect(response.headers.get("pragma")).toBe("no-cache");
    expect(response.headers.get("expires")).toBe("0");
    expect(response.headers.get("x-unrelated")).toBeNull();
  });
});
