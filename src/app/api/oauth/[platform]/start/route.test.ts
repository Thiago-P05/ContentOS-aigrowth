import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/oauth/[platform]/start/route";

const oauthMocks = vi.hoisted(() => ({
  buildOAuthAuthorizationUrl: vi.fn(),
  isOAuthConfiguredForPlatform: vi.fn(),
  enforceApiRouteSecurity: vi.fn(),
  enforceWorkspaceRouteSecurity: vi.fn(),
  verifyOwner: vi.fn(),
  getApp: vi.fn(),
}));
vi.mock("@/lib/workspace-connections", () => ({ verifyWorkspaceConnectionOwner: oauthMocks.verifyOwner }));
vi.mock("@/lib/workspace-oauth", () => ({ getWorkspaceOAuthApp: oauthMocks.getApp }));

vi.mock("@/lib/oauth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/oauth")>();
  return {
    ...actual,
    buildOAuthAuthorizationUrl: oauthMocks.buildOAuthAuthorizationUrl,
    isOAuthConfiguredForPlatform: oauthMocks.isOAuthConfiguredForPlatform,
  };
});

vi.mock("@/lib/request-security", () => ({
  enforceApiRouteSecurity: oauthMocks.enforceApiRouteSecurity,
  enforceWorkspaceRouteSecurity: oauthMocks.enforceWorkspaceRouteSecurity,
  logRouteError: vi.fn(),
}));

function callStart(request: NextRequest, platform = "youtube") {
  return GET(request, { params: Promise.resolve({ platform }) });
}

describe("OAuth start", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv("APP_URL", "https://contentos.example.com");
    vi.stubEnv("CONNECTION_ENCRYPTION_SECRET", "oauth-start-test-secret");
    oauthMocks.isOAuthConfiguredForPlatform.mockReturnValue(true);
    oauthMocks.enforceApiRouteSecurity.mockResolvedValue(undefined);
    oauthMocks.enforceWorkspaceRouteSecurity.mockResolvedValue(undefined);
    oauthMocks.verifyOwner.mockResolvedValue({ ownerId: "user-1", workspaceId: "11111111-1111-4111-8111-111111111111" });
    oauthMocks.getApp.mockResolvedValue({ source: "workspace", fingerprint: "fingerprint", clientId: "client", clientSecret: "secret" });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("redirecciona previews al dominio del callback antes de crear state", async () => {
    const response = await callStart(
      new NextRequest("https://contentos-git-feature-owner.vercel.app/api/oauth/youtube/start"),
    );

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(
      "https://contentos.example.com/api/oauth/youtube/start",
    );
    expect(response.cookies.get("oauth_state_youtube")).toBeUndefined();
    expect(oauthMocks.buildOAuthAuthorizationUrl).not.toHaveBeenCalled();
  });

  it("inicia OAuth en el dominio configurado", async () => {
    oauthMocks.buildOAuthAuthorizationUrl.mockReturnValue("https://accounts.google.com/o/oauth2/v2/auth");
    const response = await callStart(
      new NextRequest("https://contentos.example.com/api/oauth/youtube/start"),
    );

    expect(response.headers.get("location")).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(response.cookies.get("oauth_state_youtube")?.value).toBeTruthy();
    expect(response.cookies.get("oauth_pkce_tiktok")).toBeUndefined();
  });

  it("firma workspace, usuario y nonce solo después de comprobar propiedad", async () => {
    oauthMocks.buildOAuthAuthorizationUrl.mockReturnValue("https://accounts.google.com/o/oauth2/v2/auth");
    const response = await callStart(new NextRequest("https://contentos.example.com/api/oauth/youtube/start?workspaceId=11111111-1111-4111-8111-111111111111"));
    const state = response.cookies.get("oauth_state_youtube")!.value;
    const payload = JSON.parse(Buffer.from(state.split(".")[0], "base64url").toString());
    expect(payload).toMatchObject({ channel: "workspace", userId: "user-1", workspaceId: "11111111-1111-4111-8111-111111111111", platform: "youtube" });
    expect(payload.nonce).toBeTruthy();
    expect(payload.appFingerprint).toBe("fingerprint");
    expect(JSON.stringify(payload)).not.toContain("secret");
    expect(oauthMocks.enforceApiRouteSecurity).not.toHaveBeenCalled();
  });

  it("no inicia autorización para workspace ajeno", async () => {
    oauthMocks.verifyOwner.mockRejectedValue(new Error("forbidden"));
    const response = await callStart(new NextRequest("https://contentos.example.com/api/oauth/youtube/start?workspaceId=other"));
    expect(new URL(response.headers.get("location")!).pathname).toBe("/workspaces/settings");
    expect(oauthMocks.buildOAuthAuthorizationUrl).not.toHaveBeenCalled();
  });

  it("envía errores de configuración workspace a settings y mantiene legacy en account", async () => {
    oauthMocks.getApp.mockResolvedValue(null);
    oauthMocks.isOAuthConfiguredForPlatform.mockReturnValue(false);
    const workspace = await callStart(new NextRequest("https://contentos.example.com/api/oauth/youtube/start?workspaceId=11111111-1111-4111-8111-111111111111"));
    const legacy = await callStart(new NextRequest("https://contentos.example.com/api/oauth/youtube/start"));
    expect(workspace.headers.get("location")).toBe("https://contentos.example.com/workspaces/settings?error=oauth");
    expect(legacy.headers.get("location")).toBe("https://contentos.example.com/account?error=oauth");
  });
});
