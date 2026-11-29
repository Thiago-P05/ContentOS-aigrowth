import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { enforceSecurityMock, revokeGrantMock } = vi.hoisted(() => ({
  enforceSecurityMock: vi.fn(),
  revokeGrantMock: vi.fn(),
}));

vi.mock("@/lib/request-security", async () => {
  const actual = await vi.importActual<typeof import("@/lib/request-security")>(
    "@/lib/request-security",
  );
  return {
    ...actual,
    enforceApiRouteSecurity: enforceSecurityMock,
    logRouteError: vi.fn(),
  };
});

vi.mock("@/lib/supabase/server", () => ({
  createRouteHandlerSupabaseClient: vi.fn(() => ({
    auth: { oauth: { revokeGrant: revokeGrantMock } },
  })),
}));

import { POST } from "@/app/api/agents/mcp/grants/[clientId]/disconnect/route";

const clientId = "11111111-1111-4111-8111-111111111111";

function request() {
  return new NextRequest("https://content.test/api/agents/mcp/grants/client/disconnect", {
    method: "POST",
    headers: { Origin: "https://content.test" },
  });
}

describe("POST /api/agents/mcp/grants/[clientId]/disconnect", () => {
  afterEach(() => vi.unstubAllEnvs());
  beforeEach(() => {
    vi.clearAllMocks();
    enforceSecurityMock.mockResolvedValue({ id: "user-1" });
    revokeGrantMock.mockResolvedValue({ data: {}, error: null });
  });

  it("revoca la autorizacion OAuth del cliente", async () => {
    const response = await POST(request(), { params: Promise.resolve({ clientId }) });

    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("https://content.test/agents");
    expect(enforceSecurityMock).toHaveBeenCalledWith(expect.any(NextRequest), {
      bucket: "mcp-grant-disconnect",
      rateLimit: { limit: 10, windowSeconds: 300 },
    });
    expect(revokeGrantMock).toHaveBeenCalledWith({ clientId });
  });
  it("redirige al origen configurado con request URL interno", async () => {
    vi.stubEnv("APP_URL", "https://app.example.com");
    const response = await POST(new NextRequest("http://0.0.0.0:3000/api/agents/mcp/grants/client/disconnect", {
      method: "POST", headers: { host: "app.example.com", "x-forwarded-host": "evil.test" },
    }), { params: Promise.resolve({ clientId }) });
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("https://app.example.com/agents");
  });

  it("rechaza IDs de cliente invalidos", async () => {
    const response = await POST(request(), { params: Promise.resolve({ clientId: "invalido" }) });

    expect(response.status).toBe(400);
    expect(revokeGrantMock).not.toHaveBeenCalled();
  });

  it("informa cuando Supabase no puede revocar el acceso", async () => {
    revokeGrantMock.mockResolvedValue({ data: {}, error: new Error("fallo") });

    const response = await POST(request(), { params: Promise.resolve({ clientId }) });

    expect(response.status).toBe(502);
  });
});
