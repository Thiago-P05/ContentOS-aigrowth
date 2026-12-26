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
  saveWorkspace: vi.fn(),
  disconnectWorkspace: vi.fn(),
  assertLegacyPublishingScope: vi.fn(),
}));
vi.mock("@/lib/social-publishing/authorization", () => ({ assertLegacyPublishingScope: oauthMocks.assertLegacyPublishingScope }));
vi.mock("@/lib/workspace-connections", () => ({
  verifyWorkspaceConnectionOwner: oauthMocks.verifyOwner,
  saveWorkspaceConnection: oauthMocks.saveWorkspace,
  disconnectWorkspaceConnection: oauthMocks.disconnectWorkspace,
}));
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
    oauthMocks.enforceApiRouteSecurity.mockResolvedValue({ id: "admin-1" });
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
    expect(oauthMocks.assertLegacyPublishingScope).not.toHaveBeenCalled();
  });

  it("uses canonical Host behind an internal URL and does not trust forwarded headers", async () => {
    oauthMocks.buildOAuthAuthorizationUrl.mockReturnValue("https://accounts.google.com/o/oauth2/v2/auth");
    const good = await callStart(new NextRequest("http://0.0.0.0:3000/api/oauth/youtube/start", {
      headers: { host: "contentos.example.com", "x-forwarded-host": "evil.test" },
    }));
    expect(good.headers.get("location")).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(good.cookies.get("oauth_state_youtube")?.value).toBeTruthy();
    const preview = await callStart(new NextRequest("http://0.0.0.0:3000/api/oauth/youtube/start?source=test", {
      headers: { host: "preview.example.com", "x-forwarded-host": "contentos.example.com" },
    }));
    expect(preview.headers.get("location")).toBe("https://contentos.example.com/api/oauth/youtube/start?source=test");
    expect(preview.cookies.getAll()).toEqual([]);
  });

  it("preserves the opt-in query across hosts, then signs the real user and purpose with TikTok PKCE", async () => {
    const query = "purpose=publishing&source=account";
    const preview = await callStart(new NextRequest(`https://preview.example.com/api/oauth/tiktok/start?${query}`), "tiktok");
    expect(preview.headers.get("location")).toBe(`https://contentos.example.com/api/oauth/tiktok/start?${query}`);
    expect(preview.cookies.get("oauth_state_tiktok")).toBeUndefined();

    oauthMocks.buildOAuthAuthorizationUrl.mockReturnValue("https://www.tiktok.com/v2/auth/authorize/");
    const response = await callStart(new NextRequest(preview.headers.get("location")!), "tiktok");
    const state = response.cookies.get("oauth_state_tiktok")!.value;
    expect(JSON.parse(Buffer.from(state.split(".")[0], "base64url").toString())).toMatchObject({
      platform: "tiktok", purpose: "publishing", userId: "admin-1", nonce: expect.any(String),
    });
    expect(oauthMocks.assertLegacyPublishingScope).toHaveBeenCalledWith("admin-1");
    expect(oauthMocks.buildOAuthAuthorizationUrl).toHaveBeenCalledWith("tiktok", state, undefined, {
      purpose: "publishing", codeChallenge: expect.any(String),
    });
    expect(response.cookies.get("oauth_pkce_tiktok")?.value).toBeTruthy();
  });

  it.each([
    ["instagram", "purpose="],
    ["instagram", "purpose=other"],
    ["instagram", "purpose=publishing&purpose=publishing"],
    ["instagram", "purpose=publishing&workspaceId="],
    ["youtube", "purpose=publishing"],
  ])("rejects %s ?%s without falling through to read OAuth", async (platform, query) => {
    const response = await callStart(new NextRequest(`https://contentos.example.com/api/oauth/${platform}/start?${query}`), platform);
    expect(new URL(response.headers.get("location")!).search).toBe("?error=oauth");
    expect(oauthMocks.buildOAuthAuthorizationUrl).not.toHaveBeenCalled();
    expect(response.cookies.getAll()).toEqual([]);
  });

  it("does not initiate publishing for an ineligible session or active workspace", async () => {
    oauthMocks.assertLegacyPublishingScope.mockRejectedValue(new Error("forbidden"));
    const response = await callStart(new NextRequest("https://contentos.example.com/api/oauth/instagram/start?purpose=publishing"), "instagram");
    expect(response.headers.get("location")).toBe("https://contentos.example.com/account?error=oauth");
    expect(oauthMocks.buildOAuthAuthorizationUrl).not.toHaveBeenCalled();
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

  it("reconnect starts OAuth for the owned workspace without disconnecting, deleting or saving beforehand", async () => {
    oauthMocks.buildOAuthAuthorizationUrl.mockReturnValue("https://accounts.google.com/o/oauth2/v2/auth");
    const workspaceId = "11111111-1111-4111-8111-111111111111";
    const response = await callStart(new NextRequest(`https://contentos.example.com/api/oauth/instagram/start?workspaceId=${workspaceId}`), "instagram");
    expect(oauthMocks.verifyOwner).toHaveBeenCalledWith(workspaceId);
    expect(oauthMocks.getApp).toHaveBeenCalledWith(workspaceId, "instagram");
    expect(response.headers.get("location")).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(response.cookies.get("oauth_state_instagram")?.value).toBeTruthy();
    expect(oauthMocks.saveWorkspace).not.toHaveBeenCalled();
    expect(oauthMocks.disconnectWorkspace).not.toHaveBeenCalled();
  });

  it("no inicia autorización para workspace ajeno", async () => {
    oauthMocks.verifyOwner.mockRejectedValue(new Error("forbidden"));
    const response = await callStart(new NextRequest("https://contentos.example.com/api/oauth/youtube/start?workspaceId=other"));
    expect(new URL(response.headers.get("location")!).pathname).toBe("/workspaces/settings");
    expect(oauthMocks.buildOAuthAuthorizationUrl).not.toHaveBeenCalled();
    expect(oauthMocks.getApp).not.toHaveBeenCalled();
    expect(response.cookies.getAll()).toEqual([]);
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
