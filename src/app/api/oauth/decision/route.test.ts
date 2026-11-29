import { NextRequest, type NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  origin: vi.fn(),
  allowed: vi.fn(),
  getUser: vi.fn(),
  approve: vi.fn(),
  deny: vi.fn(),
  refresh: true,
}));

vi.mock("@/lib/request-security", () => ({ assertAllowedOrigin: mocks.origin }));
vi.mock("@/lib/server-auth", () => ({ isAllowedSupabaseUser: mocks.allowed }));
vi.mock("@/lib/supabase/server", () => ({
  createRouteHandlerSupabaseClient: (_request: NextRequest, response: NextResponse) => {
    if (mocks.refresh) {
      response.cookies.set("session", "refreshed", { httpOnly: true, path: "/" });
      response.headers.set("cache-control", "private, no-store, max-age=0");
      response.headers.set("pragma", "no-cache");
      response.headers.set("expires", "0");
      response.headers.set("x-private-internal", "must-not-copy");
    }
    return { auth: { getUser: mocks.getUser, oauth: { approveAuthorization: mocks.approve, denyAuthorization: mocks.deny } } };
  },
}));

import { POST } from "./route";

function request(decision = "approve", id = "auth-id") {
  return new NextRequest("https://app.test/api/oauth/decision", {
    method: "POST", body: new URLSearchParams({ authorization_id: id, decision }),
  });
}

describe("OAuth decision", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.refresh = true;
    mocks.allowed.mockReturnValue(true);
    mocks.getUser.mockResolvedValue({ data: { user: { id: "user" } }, error: null });
    mocks.approve.mockResolvedValue({ data: { redirect_url: "https://client.test/callback?code=secret" }, error: null });
    mocks.deny.mockResolvedValue({ data: { redirect_url: "https://client.test/callback?error=denied" }, error: null });
  });

  it.each(["approve", "deny"])("preserves refreshed cookies and permitted anti-cache headers on %s redirect", async (decision) => {
    const response = await POST(request(decision));
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toContain("https://client.test/callback?");
    expect(response.cookies.get("session")?.value).toBe("refreshed");
    expect(response.headers.get("set-cookie")).toContain("HttpOnly");
    expect(response.headers.get("cache-control")).toBe("private, no-store, max-age=0");
    expect(response.headers.get("pragma")).toBe("no-cache");
    expect(response.headers.get("expires")).toBe("0");
    expect(response.headers.get("x-private-internal")).toBeNull();
    expect(decision === "approve" ? mocks.approve : mocks.deny).toHaveBeenCalledWith("auth-id");
  });

  it("sets no-store even without a refresh", async () => {
    mocks.refresh = false;
    expect((await POST(request())).headers.get("cache-control")).toBe("private, no-store");
  });

  it("returns generic non-cacheable errors for invalid, unauthorized, provider and thrown errors", async () => {
    const invalid = await POST(request("wrong"));
    mocks.allowed.mockReturnValueOnce(false);
    const unauthorized = await POST(request());
    mocks.approve.mockResolvedValueOnce({ data: null, error: { message: "sensitive provider detail" } });
    const provider = await POST(request());
    mocks.origin.mockImplementationOnce(() => { throw new Error("sensitive exception"); });
    const thrown = await POST(request());
    expect([invalid.status, unauthorized.status, provider.status, thrown.status]).toEqual([400, 401, 400, 500]);
    for (const response of [invalid, unauthorized, provider, thrown]) {
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      expect(JSON.stringify(await response.json())).not.toContain("sensitive");
      expect(response.cookies.get("session")).toBeUndefined();
    }
  });
});
