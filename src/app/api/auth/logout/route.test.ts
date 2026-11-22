import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";
import { SecurityError } from "@/lib/security-error";

const mocks = vi.hoisted(() => ({ secure: vi.fn(), client: vi.fn(), signOut: vi.fn() }));
vi.mock("@/lib/request-security", () => ({
  enforceWorkspaceRouteSecurity: mocks.secure,
  getErrorStatus: (error: unknown) => error instanceof SecurityError ? error.status : 500,
  getPublicErrorMessage: (error: unknown) => error instanceof SecurityError ? error.publicMessage : "Error",
  logRouteError: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({ createRouteHandlerSupabaseClient: mocks.client }));

describe("workspace logout", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.secure.mockResolvedValue(undefined);
    mocks.signOut.mockResolvedValue({ error: null });
    mocks.client.mockImplementation((_request, response) => ({
      auth: { signOut: async () => {
        response.cookies.set("sb-auth", "", { maxAge: 0 });
        return mocks.signOut();
      } },
    }));
  });
  it("logs out a verified workspace user and clears both cookies with 303", async () => {
    const response = await POST(new NextRequest("http://localhost/api/auth/logout", { method: "POST", headers: { origin: "http://localhost" } }));
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("http://localhost/login");
    expect(response.headers.get("set-cookie")).toContain("sb-auth=");
    expect(response.headers.get("set-cookie")).toContain("contentos_active_workspace=");
    expect(mocks.signOut).toHaveBeenCalledOnce();
  });
  it("does not sign out after CSRF validation rejects a cross-origin request", async () => {
    mocks.secure.mockRejectedValue(new SecurityError(403, "Forbidden"));
    const response = await POST(new NextRequest("http://localhost/api/auth/logout", { method: "POST", headers: { origin: "https://evil.test" } }));
    expect(response.status).toBe(403);
    expect(mocks.signOut).not.toHaveBeenCalled();
  });
});
