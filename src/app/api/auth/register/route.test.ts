import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";

const mocks = vi.hoisted(() => ({ signUp: vi.fn(), create: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createRouteHandlerSupabaseClient: mocks.create }));

function request(body: unknown, origin = "http://localhost:3000") {
  return new NextRequest("http://localhost:3000/api/auth/register", {
    method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify(body),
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
    expect((await POST(request({ email: "a@b.com", password: "12345678" }, "https://evil.test"))).status).toBe(403);
    vi.stubEnv("ALLOWED_USER_EMAIL", "owner@example.com");
    expect((await POST(request({ email: "a@b.com", password: "12345678" }))).status).toBe(403);
    expect(mocks.signUp).not.toHaveBeenCalled();
  });
  it("returns confirmation required and a canonical callback", async () => {
    vi.stubEnv("ALLOWED_USER_ID", "legacy");
    vi.stubEnv("CONTENTOS_ENABLE_SIGNUP", "true");
    mocks.signUp.mockResolvedValue({ data: { session: null }, error: null });
    const response = await POST(request({ email: "a@b.com", password: "12345678", next: "//evil.test" }));
    expect(await response.json()).toEqual({ status: "confirmation_required", next: "/workspaces" });
    expect(mocks.signUp.mock.calls[0][0].options.emailRedirectTo).toBe("http://localhost:3000/auth/callback?next=%2Fworkspaces");
  });
  it("preserves the session cookie when signed in immediately", async () => {
    mocks.signUp.mockResolvedValue({ data: { session: { access_token: "secret" } }, error: null });
    const response = await POST(request({ email: "a@b.com", password: "12345678" }));
    expect(await response.json()).toEqual({ status: "signed_in", next: "/workspaces" });
    expect(response.headers.get("set-cookie")).toContain("sb-test-auth-token=session");
  });
  it("rejects short passwords", async () => {
    expect((await POST(request({ email: "a@b.com", password: "short" }))).status).toBe(400);
  });
});
