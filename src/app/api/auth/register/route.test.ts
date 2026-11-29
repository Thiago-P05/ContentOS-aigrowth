import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";

const mocks = vi.hoisted(() => ({ signUp: vi.fn(), create: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createRouteHandlerSupabaseClient: mocks.create }));

function request(body: unknown, origin = "http://localhost:3000") {
  return new NextRequest("http://localhost:3000/api/auth/register", {
    method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify({ username: "  Ana María  ", ...body as object }),
  });
}
describe("registration", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv("APP_URL", "http://localhost:3000");
    vi.stubEnv("ALLOWED_USER_ID", "");
    vi.stubEnv("ALLOWED_USER_EMAIL", "");
    vi.stubEnv("CONTENTOS_ENABLE_SIGNUP", "");
    mocks.create.mockImplementation((_request, response) => ({
      auth: { signUp: async (args: unknown) => {
        const result = await mocks.signUp(args);
        if (result.data?.session) response.cookies.set("sb-test-auth-token", "session", { httpOnly: true });
        return result;
      } },
    }));
  });
  afterEach(() => vi.unstubAllEnvs());
  it("requires same origin and opt-in for legacy installations", async () => {
    const crossOrigin = await POST(request({ email: "a@b.com", password: "12345678" }, "https://evil.test"));
    expect(crossOrigin.status).toBe(403);
    expect(crossOrigin.headers.get("cache-control")).toBe("no-store");
    vi.stubEnv("ALLOWED_USER_EMAIL", "owner@example.com");
    for (const flag of ["", "false", "TRUE", "true"]) {
      vi.stubEnv("CONTENTOS_ENABLE_SIGNUP", flag);
      const response = await POST(request({ email: "a@b.com", password: "12345678" }));
      expect(response.status).toBe(403);
      expect(response.headers.get("cache-control")).toBe("no-store");
    }
    vi.stubEnv("ALLOWED_USER_ID", "invalid");
    expect((await POST(request({ email: "a@b.com", password: "12345678" }))).status).toBe(403);
    expect(mocks.signUp).not.toHaveBeenCalled();
  });
  it("returns confirmation required and a canonical callback", async () => {
    vi.stubEnv("ALLOWED_USER_EMAIL", "owner@example.com");
    vi.stubEnv("ALLOWED_USER_ID", "12345678-1234-4234-8234-123456789abc");
    vi.stubEnv("CONTENTOS_ENABLE_SIGNUP", "true");
    mocks.signUp.mockResolvedValue({ data: { session: null }, error: null });
    const response = await POST(request({ email: "a@b.com", password: "12345678", next: "//evil.test" }));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ status: "confirmation_required", next: "/workspaces" });
    expect(mocks.signUp.mock.calls[0][0].options.emailRedirectTo).toBe("http://localhost:3000/auth/callback?next=%2Fworkspaces");
    expect(mocks.signUp.mock.calls[0][0].options.data).toEqual({ full_name: "Ana María" });
  });
  it("accepts canonical Host and Origin with an internal request URL", async () => {
    vi.stubEnv("APP_URL", "https://app.example.com");
    mocks.signUp.mockResolvedValue({ data: { session: null }, error: null });
    const call = (host: string, origin: string) => POST(new NextRequest("http://0.0.0.0:3000/api/auth/register", {
      method: "POST", headers: { host, origin, "x-forwarded-host": "evil.test", "content-type": "application/json" },
      body: JSON.stringify({ username: "Ana", email: "a@b.com", password: "12345678" }),
    }));
    expect((await call("app.example.com", "https://app.example.com")).status).toBe(200);
    expect(mocks.signUp.mock.calls[0][0].options.emailRedirectTo).toBe("https://app.example.com/auth/callback?next=%2Fworkspaces");
    expect((await call("evil.test", "https://app.example.com")).status).toBe(403);
    expect((await call("app.example.com", "https://evil.test")).status).toBe(403);
    expect(mocks.signUp).toHaveBeenCalledTimes(1);
  });
  it("preserves the session cookie when signed in immediately", async () => {
    mocks.signUp.mockResolvedValue({ data: { session: { access_token: "secret" } }, error: null });
    const response = await POST(request({ email: "a@b.com", password: "12345678" }));
    expect(await response.json()).toEqual({ status: "signed_in", next: "/workspaces" });
    expect(response.headers.get("set-cookie")).toContain("sb-test-auth-token=session");
  });
  it("rejects invalid and oversized payloads without invoking Supabase", async () => {
    const inputs = [
      request({ email: "a@b.com", password: "short" }),
      request({ email: "bad", password: "12345678" }),
      request({ email: "a@b.com", password: "x".repeat(1025) }),
      request({ email: "a@b.com", password: "12345678", extra: "é".repeat(3000) }),
      ...[undefined, "", "a", "x".repeat(61), "Ana\nMaría"].map((username) => request({ email: "a@b.com", password: "12345678", username })),
      new NextRequest("http://localhost:3000/api/auth/register", {
        method: "POST", headers: { origin: "http://localhost:3000", "content-length": "2" },
        body: "x".repeat(5000),
      }),
      new NextRequest("http://localhost:3000/api/auth/register", {
        method: "POST", headers: { origin: "http://localhost:3000" }, body: "{",
      }),
    ];
    for (const input of inputs) {
      const response = await POST(input);
      expect(response.status).toBe(400);
      expect(response.headers.get("cache-control")).toBe("no-store");
    }
    expect(mocks.signUp).not.toHaveBeenCalled();
  });
  it("does not cache Supabase failures or configuration failures", async () => {
    mocks.signUp.mockResolvedValue({ data: null, error: new Error("failure") });
    let response = await POST(request({ email: "a@b.com", password: "12345678" }));
    expect(response.status).toBe(400);
    expect(response.headers.get("cache-control")).toBe("no-store");
    vi.stubEnv("APP_URL", "not a url");
    response = await POST(request({ email: "a@b.com", password: "12345678" }));
    expect(response.status).toBe(503);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });
});
