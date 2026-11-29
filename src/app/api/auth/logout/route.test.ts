import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
  afterEach(() => vi.unstubAllEnvs());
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
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(mocks.signOut).toHaveBeenCalledOnce();
  });
  it("does not sign out after CSRF validation rejects a cross-origin request", async () => {
    mocks.secure.mockRejectedValue(new SecurityError(403, "Forbidden"));
    const response = await POST(new NextRequest("http://localhost/api/auth/logout", { method: "POST", headers: { origin: "https://evil.test" } }));
    expect(response.status).toBe(403);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(mocks.signOut).not.toHaveBeenCalled();
  });
  it("keeps cookies and redirects to the configured public host behind Docker", async () => {
    vi.stubEnv("APP_URL", "https://app.example.com");
    const response = await POST(new NextRequest("http://0.0.0.0:3000/api/auth/logout", {
      method: "POST", headers: { host: "app.example.com", origin: "https://app.example.com", "x-forwarded-host": "evil.test" },
    }));
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("https://app.example.com/login");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("set-cookie")).toContain("sb-auth=");
  });
  it("does not claim success or emit staged cookies when signOut returns an error", async () => {
    mocks.signOut.mockResolvedValue({ error: new Error("upstream unavailable") });
    const response = await POST(new NextRequest("http://localhost/api/auth/logout", { method: "POST" }));
    expect(response.status).toBe(500);
    expect(response.headers.get("location")).toBeNull();
    expect(response.headers.get("set-cookie")).toBeNull();
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    await expect(response.json()).resolves.toEqual({ error: "No se pudo cerrar sesion." });
  });
});
