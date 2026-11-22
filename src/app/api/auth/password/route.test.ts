import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SecurityError } from "@/lib/security-error";
import { POST } from "./route";

const mocks = vi.hoisted(() => ({ secure: vi.fn(), client: vi.fn(), getUser: vi.fn(), updateUser: vi.fn() }));
vi.mock("@/lib/request-security", () => ({ enforceWorkspaceRouteSecurity: mocks.secure }));
vi.mock("@/lib/supabase/server", () => ({ createRouteHandlerSupabaseClient: mocks.client }));
const body = { currentPassword: "old-password", newPassword: "new-password" };
const request = (payload: unknown = body) => new NextRequest("http://localhost/api/auth/password", {
  method: "POST", headers: { origin: "http://localhost", "content-type": "application/json" }, body: JSON.stringify(payload),
});
describe("POST password", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.secure.mockResolvedValue(undefined);
    mocks.getUser.mockResolvedValue({ data: { user: { id: "own-user" } }, error: null });
    mocks.updateUser.mockResolvedValue({ error: null });
    mocks.client.mockImplementation((_request, response) => ({ auth: {
      getUser: async () => { response.cookies.set("refreshed", "yes"); return mocks.getUser(); },
      updateUser: mocks.updateUser,
    } }));
  });
  it("updates only via the authenticated client and preserves cookies", async () => {
    const response = await POST(request());
    expect(await response.json()).toEqual({ status: "updated" });
    expect(mocks.secure).toHaveBeenCalledWith(expect.anything(), { bucket: "auth-password", rateLimit: { limit: 20, windowSeconds: 300 } });
    expect(mocks.getUser).toHaveBeenCalledOnce();
    expect(mocks.updateUser).toHaveBeenCalledWith({ current_password: body.currentPassword, password: body.newPassword });
    expect(response.cookies.get("refreshed")?.value).toBe("yes");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });
  it.each([401, 403, 429, 503])("rejects security error %s before SDK", async (status) => {
    mocks.secure.mockRejectedValue(new SecurityError(status, "Denied"));
    const response = await POST(request());
    expect(response.status).toBe(status);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(mocks.client).not.toHaveBeenCalled();
  });
  it.each([{}, { ...body, email: "other" }, { ...body, newPassword: "short" }, { ...body, currentPassword: "" }, [], null])("rejects invalid JSON shape", async (input) => {
    expect((await POST(request(input))).status).toBe(400);
    expect(mocks.client).not.toHaveBeenCalled();
  });
  it("rejects malformed JSON", async () => {
    const response = await POST(new NextRequest("http://localhost/api/auth/password", { method: "POST", body: "{" }));
    expect(response.status).toBe(400);
    expect(mocks.client).not.toHaveBeenCalled();
  });
  it("rejects anonymous identity", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: { is_anonymous: true } }, error: null });
    expect((await POST(request())).status).toBe(401);
    expect(mocks.updateUser).not.toHaveBeenCalled();
  });
  it("returns actionable reauthentication guidance without exposing provider detail", async () => {
    mocks.updateUser.mockResolvedValue({ error: { status: 400, code: "reauthentication_needed", message: "secret" } });
    const response = await POST(request());
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "Volvé a iniciar sesión para cambiar tu contraseña." });
  });
  it.each([[400, 400], [401, 401], [429, 429], [500, 503]])("sanitizes provider failure %s", async (providerStatus, expected) => {
    mocks.updateUser.mockResolvedValue({ error: { status: providerStatus, message: "secret" } });
    const response = await POST(request());
    expect(response.status).toBe(expected);
    expect(await response.text()).not.toContain("secret");
    expect(response.cookies.get("refreshed")?.value).toBe("yes");
  });
});
