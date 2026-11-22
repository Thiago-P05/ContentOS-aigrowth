import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "./route";
import { SecurityError } from "@/lib/security-error";

const mocks = vi.hoisted(() => ({ getUser: vi.fn(), updateUser: vi.fn(), upload: vi.fn(), download: vi.fn(), remove: vi.fn(), admin: vi.fn(), limit: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({
  createRouteHandlerSupabaseClient: (_request: unknown, response: import("next/server").NextResponse) => ({
    auth: { getUser: async () => { response.cookies.set("refreshed", "yes"); return mocks.getUser(); }, updateUser: mocks.updateUser },
  }),
}));
vi.mock("@/lib/supabase/admin", () => ({ getSupabaseAdmin: mocks.admin }));
vi.mock("@/lib/request-security", () => ({ enforceVerifiedAvatarUploadLimit: mocks.limit }));
vi.mock("server-only", () => ({}));

const id = "11111111-1111-4111-8111-111111111111";
const old = "22222222-2222-4222-8222-222222222222";
const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
const user = () => ({ id, user_metadata: { full_name: "Ana", other: "keep", contentos_avatar_revision: old } });
function req(method = "GET", body?: Uint8Array, type = "image/png", origin = "http://localhost") {
  return new NextRequest("http://localhost/api/auth/profile/avatar?v=ignored", {
    method, headers: { origin, "content-type": type }, ...(body ? { body: new Uint8Array(body).buffer } : {}),
  });
}
describe("private avatar", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.getUser.mockResolvedValue({ data: { user: user() }, error: null });
    mocks.admin.mockReturnValue({ storage: { from: () => ({ upload: mocks.upload, download: mocks.download, remove: mocks.remove }) } });
    mocks.upload.mockResolvedValue({ error: null });
    mocks.remove.mockResolvedValue({ error: null });
    mocks.download.mockResolvedValue({ data: new Blob([png], { type: "image/png" }), error: null });
    mocks.updateUser.mockImplementation(async ({ data }) => ({ data: { user: { ...user(), user_metadata: { ...user().user_metadata, ...data } } }, error: null }));
  });
  it("reads only authenticated user's validated revision, ignoring input", async () => {
    const response = await GET(req());
    expect(response.status).toBe(200);
    expect(mocks.download.mock.calls[0][0]).toBe(`account-avatars/${id}/${old}`);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.cookies.get("refreshed")?.value).toBe("yes");
    mocks.getUser.mockResolvedValue({ data: { user: { ...user(), user_metadata: { contentos_avatar_revision: "../another/logo" } } }, error: null });
    expect((await GET(req())).status).toBe(404);
    expect(mocks.download).toHaveBeenCalledOnce();
  });
  it("cannot resolve another user's object even with their revision", async () => {
    const intruder = "33333333-3333-4333-8333-333333333333";
    mocks.getUser.mockResolvedValue({ data: { user: { ...user(), id: intruder } }, error: null });
    await GET(req());
    expect(mocks.download.mock.calls[0][0]).toBe(`account-avatars/${intruder}/${old}`);
  });
  it("blocks anonymous, malformed user, and cross-origin without storage access", async () => {
    expect((await POST(req("POST", png, "image/png", "https://evil.test"))).status).toBe(403);
    for (const bad of [null, { ...user(), is_anonymous: true }, { ...user(), id: "../bad" }]) {
      mocks.getUser.mockResolvedValue({ data: { user: bad }, error: null });
      expect((await GET(req())).status).toBe(401);
      expect((await POST(req("POST", png))).status).toBe(401);
    }
    expect(mocks.admin).not.toHaveBeenCalled();
    expect(mocks.limit).not.toHaveBeenCalled();
  });
  it.each([[429, "Too many requests"], [503, "Service unavailable"]])("fails closed with %i before reading the body", async (status, message) => {
    mocks.limit.mockRejectedValueOnce(new SecurityError(status, "secret"));
    const request = req("POST", png);
    const response = await POST(request);
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ error: message });
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.cookies.get("refreshed")?.value).toBe("yes");
    expect(request.bodyUsed).toBe(false);
    expect(mocks.limit).toHaveBeenCalledWith({ id });
    expect(mocks.admin).not.toHaveBeenCalled();
  });
  it("rejects wrong MIME, signatures and oversized streams", async () => {
    expect((await POST(req("POST", png, "image/jpeg"))).status).toBe(400);
    expect((await POST(req("POST", png, "image/svg+xml"))).status).toBe(400);
    expect((await POST(req("POST", new Uint8Array(2 * 1024 * 1024 + 1)))).status).toBe(413);
    expect(mocks.admin).not.toHaveBeenCalled();
  });
  it("writes a fresh path before updating metadata and returns versioned profile", async () => {
    const response = await POST(req("POST", png));
    expect(response.status).toBe(200);
    const body = await response.json();
    const revision = mocks.updateUser.mock.calls[0][0].data.contentos_avatar_revision;
    expect(revision).not.toBe(old);
    expect(mocks.upload.mock.calls[0][0]).toBe(`account-avatars/${id}/${revision}`);
    expect(body.profile).toEqual({ name: "Ana", email: null, avatarUrl: `/api/auth/profile/avatar?v=${revision}` });
    expect(response.cookies.get("refreshed")?.value).toBe("yes");
    expect(mocks.upload.mock.invocationCallOrder[0]).toBeLessThan(mocks.updateUser.mock.invocationCallOrder[0]);
    expect(mocks.limit.mock.invocationCallOrder[0]).toBeLessThan(mocks.upload.mock.invocationCallOrder[0]);
    expect(mocks.remove).toHaveBeenCalledWith([`account-avatars/${id}/${old}`]);
    expect(mocks.updateUser.mock.invocationCallOrder[0]).toBeLessThan(mocks.remove.mock.invocationCallOrder[0]);
  });
  it.each([
    ["image/jpeg", new Uint8Array([255, 216, 255, 0])],
    ["image/webp", new Uint8Array([82, 73, 70, 70, 0, 0, 0, 0, 87, 69, 66, 80])],
  ])("accepts verified %s", async (mime, bytes) => {
    expect((await POST(req("POST", bytes, mime))).status).toBe(200);
  });
  it("does not update metadata on upload failure or expose errors on metadata failure", async () => {
    mocks.upload.mockResolvedValueOnce({ error: { message: "secret" } });
    expect((await POST(req("POST", png))).status).toBe(503);
    expect(mocks.updateUser).not.toHaveBeenCalled();
    mocks.updateUser.mockResolvedValueOnce({ data: { user: null }, error: { message: "secret" } });
    const response = await POST(req("POST", png));
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain("secret");
    expect(mocks.remove).not.toHaveBeenCalled();
  });
  it("does not delete on ambiguous or mismatched metadata confirmation", async () => {
    mocks.updateUser.mockResolvedValueOnce({ data: { user: user() }, error: null });
    expect((await POST(req("POST", png))).status).toBe(503);
    mocks.updateUser.mockRejectedValueOnce(new Error("secret"));
    expect((await POST(req("POST", png))).status).toBe(503);
    expect(mocks.remove).not.toHaveBeenCalled();
  });
  it("ignores malformed previous metadata and never deletes newly written object", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: { ...user(), user_metadata: { contentos_avatar_revision: "../other" } } }, error: null });
    expect((await POST(req("POST", png))).status).toBe(200);
    expect(mocks.remove).not.toHaveBeenCalled();
  });
  it("returns success even if cleanup throws or returns an error", async () => {
    mocks.remove.mockRejectedValueOnce(new Error("secret")).mockResolvedValueOnce({ error: { message: "secret" } });
    expect((await POST(req("POST", png))).status).toBe(200);
    expect((await POST(req("POST", png))).status).toBe(200);
  });
});
