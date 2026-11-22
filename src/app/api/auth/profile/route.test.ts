import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";

const mocks = vi.hoisted(() => ({ client: vi.fn(), getUser: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createRouteHandlerSupabaseClient: mocks.client }));

describe("GET profile", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.client.mockImplementation((_request, response) => ({
      auth: { getUser: async () => {
        response.cookies.set("refreshed", "yes");
        return mocks.getUser();
      } },
    }));
    mocks.getUser.mockResolvedValue({ data: { user: { email: "ana@example.test", user_metadata: { full_name: " Ana ", avatar_url: "https://example.test/a.png", secret: "hidden" } } }, error: null });
  });
  const request = () => new NextRequest("http://localhost/api/auth/profile");
  it("returns only normalized verified user data and preserves cookies", async () => {
    const response = await GET(request());
    expect(await response.json()).toEqual({ profile: { name: "Ana", email: "ana@example.test", avatarUrl: "https://example.test/a.png" } });
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.cookies.get("refreshed")?.value).toBe("yes");
    expect(mocks.getUser).toHaveBeenCalledOnce();
  });
  it.each([
    { user: null }, { user: { is_anonymous: true } },
  ])("rejects missing or anonymous user", async ({ user }) => {
    mocks.getUser.mockResolvedValue({ data: { user }, error: null });
    const response = await GET(request());
    expect(response.status).toBe(401);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });
  it("uses safe fallbacks and rejects unsafe avatars", async () => {
    for (const avatar_url of ["http://example.test/a.png", "https://u:p@example.test/a.png", "https://example.test/a.SVG?x=1", "javascript:alert(1)"]) {
      mocks.getUser.mockResolvedValue({ data: { user: { email: "ana@example.test", user_metadata: { full_name: " ", avatar_url } } }, error: null });
      expect(await (await GET(request())).json()).toEqual({ profile: { name: "ana", email: "ana@example.test", avatarUrl: null } });
    }
    mocks.getUser.mockResolvedValue({ data: { user: { user_metadata: {} } }, error: null });
    expect(await (await GET(request())).json()).toEqual({ profile: { name: "Mi cuenta", email: null, avatarUrl: null } });
  });
  it("returns only a canonical local avatar URL for valid user and revision", async () => {
    const id = "11111111-1111-4111-8111-111111111111";
    const revision = "22222222-2222-4222-8222-222222222222";
    mocks.getUser.mockResolvedValue({ data: { user: { id, user_metadata: { full_name: "Ana", contentos_avatar_revision: revision } } }, error: null });
    expect((await (await GET(request())).json()).profile.avatarUrl).toBe(`/api/auth/profile/avatar?v=${revision}`);
    mocks.getUser.mockResolvedValue({ data: { user: { id, user_metadata: { contentos_avatar_revision: "../other", avatar_url: "https://example.test/a.png" } } }, error: null });
    expect((await (await GET(request())).json()).profile.avatarUrl).toBe("https://example.test/a.png");
  });
  it("does not expose provider errors and keeps refreshed cookies", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: { status: 500, message: "secret" } });
    const response = await GET(request());
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain("secret");
    expect(response.cookies.get("refreshed")?.value).toBe("yes");
  });
  it("treats a missing session as unauthorized", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: { name: "AuthSessionMissingError", status: 400 } });
    expect((await GET(request())).status).toBe(401);
  });
});
