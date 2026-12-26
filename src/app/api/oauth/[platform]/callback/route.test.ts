import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSignedPayload } from "@/lib/secure";
import { getOAuthStateCookieName } from "@/lib/oauth";
import { GET } from "@/app/api/oauth/[platform]/callback/route";
import type { Platform } from "@/lib/types";

const oauthMocks = vi.hoisted(() => ({
  exchangeOAuthCode: vi.fn(),
  isOAuthConfiguredForPlatform: vi.fn(),
  upsertPlatformConnection: vi.fn(),
  enforceApiRouteSecurity: vi.fn(),
  logRouteError: vi.fn(),
  enforceWorkspaceRouteSecurity: vi.fn(),
  verifyOwner: vi.fn(),
  saveWorkspace: vi.fn(),
  disconnectWorkspace: vi.fn(),
  disconnectLegacy: vi.fn(),
  deleteLegacy: vi.fn(),
  getApp: vi.fn(),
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
    exchangeOAuthCode: oauthMocks.exchangeOAuthCode,
    isOAuthConfiguredForPlatform: oauthMocks.isOAuthConfiguredForPlatform,
  };
});

vi.mock("@/lib/supabase/repository", () => ({
  upsertPlatformConnection: oauthMocks.upsertPlatformConnection,
  disconnectPlatformConnection: oauthMocks.disconnectLegacy,
  deletePlatformConnectionAndData: oauthMocks.deleteLegacy,
}));

vi.mock("@/lib/request-security", () => ({
  enforceApiRouteSecurity: oauthMocks.enforceApiRouteSecurity,
  enforceWorkspaceRouteSecurity: oauthMocks.enforceWorkspaceRouteSecurity,
  logRouteError: oauthMocks.logRouteError,
}));

const connection = {
  platform: "instagram" as const,
  accessToken: "access-token",
  refreshToken: null,
  tokenExpiresAt: null,
  refreshTokenExpiresAt: null,
  scopes: ["instagram_business_basic"],
  accountExternalId: "account-1",
  accountUsername: "creator",
  displayName: "Creator",
  rawProfile: {},
};

function callbackRequest(
  platform: Platform,
  query: Record<string, string>,
  cookies: Record<string, string> = {},
) {
  const url = new URL(`http://localhost:3000/api/oauth/${platform}/callback`);
  for (const [name, value] of Object.entries(query)) {
    url.searchParams.set(name, value);
  }

  const cookie = Object.entries(cookies)
    .map(([name, value]) => `${name}=${value}`)
    .join("; ");

  return new NextRequest(url, cookie ? { headers: { cookie } } : undefined);
}

function createState(platform: Platform) {
  return createSignedPayload({ platform, createdAt: new Date().toISOString() });
}

function callCallback(request: NextRequest, platform: Platform) {
  return GET(request, { params: Promise.resolve({ platform }) });
}

function expectRedirect(response: Response, expectedQuery: string) {
  expect(response.status).toBe(307);
  expect(response.headers.get("location")).toBe(
    `http://localhost:3000/account?${expectedQuery}`,
  );
}

function expectOAuthCookiesExpired(response: Awaited<ReturnType<typeof GET>>, platform: Platform) {
  expect(response.cookies.get(getOAuthStateCookieName(platform))).toMatchObject({
    value: "",
    maxAge: 0,
  });
  if (platform === "tiktok") {
    expect(response.cookies.get("oauth_pkce_tiktok")).toMatchObject({ value: "", maxAge: 0 });
  } else {
    expect(response.cookies.get("oauth_pkce_tiktok")).toBeUndefined();
  }
}

describe("OAuth callback", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv("CONNECTION_ENCRYPTION_SECRET", "");
    vi.stubEnv("AUTH_SECRET", "oauth-test-secret");
    vi.stubEnv("APP_URL", "http://localhost:3000");
    oauthMocks.isOAuthConfiguredForPlatform.mockReturnValue(true);
    oauthMocks.enforceApiRouteSecurity.mockResolvedValue({ id: "admin-1" });
    oauthMocks.enforceWorkspaceRouteSecurity.mockResolvedValue(undefined);
    oauthMocks.verifyOwner.mockResolvedValue({ ownerId: "user-1", workspaceId: "11111111-1111-4111-8111-111111111111" });
    oauthMocks.saveWorkspace.mockResolvedValue(undefined);
    oauthMocks.getApp.mockResolvedValue({ source: "workspace", fingerprint: "fingerprint", clientId: "client", clientSecret: "secret" });
    oauthMocks.exchangeOAuthCode.mockResolvedValue(connection);
    oauthMocks.upsertPlatformConnection.mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("canjea solo con Host canónico aunque la URL sea interna", async () => {
    vi.stubEnv("APP_URL", "https://app.example.com");
    const state = createState("instagram");
    const make = (host: string) => new NextRequest(`http://0.0.0.0:3000/api/oauth/instagram/callback?code=auth-code&state=${encodeURIComponent(state)}`, {
      headers: { host, cookie: `${getOAuthStateCookieName("instagram")}=${state}`, "x-forwarded-host": "app.example.com" },
    });
    const denied = await callCallback(make("preview.example.com"), "instagram");
    expect(denied.headers.get("location")).toBe("https://app.example.com/account?error=oauth");
    expect(denied.headers.get("cache-control")).toBe("no-store");
    expect(oauthMocks.exchangeOAuthCode).not.toHaveBeenCalled();
    const good = await callCallback(make("app.example.com"), "instagram");
    expect(good.headers.get("location")).toBe("https://app.example.com/account?connected=instagram");
    expect(oauthMocks.exchangeOAuthCode).toHaveBeenCalledTimes(1);
  });

  it("rechaza un state distinto al guardado en la cookie", async () => {
    const state = createState("instagram");
    const response = await callCallback(
      callbackRequest(
        "instagram",
        { code: "auth-code", state },
        { [getOAuthStateCookieName("instagram")]: `${state}-different` },
      ),
      "instagram",
    );

    expectRedirect(response, "error=oauth");
    expectOAuthCookiesExpired(response, "instagram");
    expect(oauthMocks.exchangeOAuthCode).not.toHaveBeenCalled();
  });

  it("rechaza un state copiado con firma invalida", async () => {
    const state = "payload.invalid-signature";
    const response = await callCallback(
      callbackRequest(
        "instagram",
        { code: "auth-code", state },
        { [getOAuthStateCookieName("instagram")]: state },
      ),
      "instagram",
    );

    expectRedirect(response, "error=oauth");
    expectOAuthCookiesExpired(response, "instagram");
    expect(oauthMocks.exchangeOAuthCode).not.toHaveBeenCalled();
  });

  it("rechaza un state firmado para otra plataforma", async () => {
    const state = createState("tiktok");
    const response = await callCallback(
      callbackRequest(
        "instagram",
        { code: "auth-code", state },
        { [getOAuthStateCookieName("instagram")]: state },
      ),
      "instagram",
    );

    expectRedirect(response, "error=oauth");
    expectOAuthCookiesExpired(response, "instagram");
    expect(oauthMocks.exchangeOAuthCode).not.toHaveBeenCalled();
  });

  it("rechaza un state firmado vencido", async () => {
    const state = createSignedPayload({
      platform: "youtube",
      createdAt: "2020-01-01T00:00:00.000Z",
    });
    const response = await callCallback(
      callbackRequest(
        "youtube",
        { code: "auth-code", state },
        { [getOAuthStateCookieName("youtube")]: state },
      ),
      "youtube",
    );

    expectRedirect(response, "error=oauth");
    expectOAuthCookiesExpired(response, "youtube");
    expect(oauthMocks.exchangeOAuthCode).not.toHaveBeenCalled();
  });

  it("intercambia y persiste una conexion de YouTube sin PKCE de TikTok", async () => {
    const state = createState("youtube");
    const youtubeConnection = { ...connection, platform: "youtube" as const };
    oauthMocks.exchangeOAuthCode.mockResolvedValue(youtubeConnection);
    const response = await callCallback(
      callbackRequest(
        "youtube",
        { code: "auth-code", state },
        { [getOAuthStateCookieName("youtube")]: state },
      ),
      "youtube",
    );

    expect(oauthMocks.exchangeOAuthCode).toHaveBeenCalledWith(
      "youtube",
      "auth-code",
      undefined,
      { codeVerifier: null },
    );
    expect(oauthMocks.upsertPlatformConnection).toHaveBeenCalledWith(youtubeConnection);
    expectRedirect(response, "connected=youtube");
    expectOAuthCookiesExpired(response, "youtube");
  });

  it("propaga el error del provider y expira las cookies OAuth", async () => {
    const response = await callCallback(
      callbackRequest(
        "instagram",
        { error: "access_denied" },
        {
          [getOAuthStateCookieName("instagram")]: "state",
          oauth_pkce_tiktok: "verifier",
        },
      ),
      "instagram",
    );

    expectRedirect(response, "error=oauth");
    expectOAuthCookiesExpired(response, "instagram");
    expect(oauthMocks.exchangeOAuthCode).not.toHaveBeenCalled();
    expect(oauthMocks.upsertPlatformConnection).not.toHaveBeenCalled();
    expect(oauthMocks.disconnectLegacy).not.toHaveBeenCalled();
    expect(oauthMocks.deleteLegacy).not.toHaveBeenCalled();
  });

  it("rechaza TikTok cuando falta la cookie PKCE", async () => {
    const state = createState("tiktok");
    const response = await callCallback(
      callbackRequest(
        "tiktok",
        { code: "auth-code", state },
        { [getOAuthStateCookieName("tiktok")]: state },
      ),
      "tiktok",
    );

    expectRedirect(response, "error=oauth");
    expectOAuthCookiesExpired(response, "tiktok");
    expect(oauthMocks.exchangeOAuthCode).not.toHaveBeenCalled();
  });

  it("intercambia TikTok con su verifier PKCE y persiste la conexion", async () => {
    const state = createState("tiktok");
    const tiktokConnection = { ...connection, platform: "tiktok" as const };
    oauthMocks.exchangeOAuthCode.mockResolvedValue(tiktokConnection);
    const response = await callCallback(
      callbackRequest(
        "tiktok",
        { code: "auth-code", state },
        {
          [getOAuthStateCookieName("tiktok")]: state,
          oauth_pkce_tiktok: "pkce-verifier",
        },
      ),
      "tiktok",
    );

    expect(oauthMocks.exchangeOAuthCode).toHaveBeenCalledWith(
      "tiktok",
      "auth-code",
      undefined,
      { codeVerifier: "pkce-verifier" },
    );
    expect(oauthMocks.upsertPlatformConnection).toHaveBeenCalledWith(tiktokConnection);
    expectRedirect(response, "connected=tiktok");
  });

  it("intercambia el code, persiste la conexion y expira cookies para Instagram", async () => {
    const state = createState("instagram");
    const response = await callCallback(
      callbackRequest(
        "instagram",
        { code: "auth-code", state },
        { [getOAuthStateCookieName("instagram")]: state },
      ),
      "instagram",
    );

    expect(oauthMocks.exchangeOAuthCode).toHaveBeenCalledWith(
      "instagram",
      "auth-code",
      undefined,
      { codeVerifier: null },
    );
    expect(oauthMocks.upsertPlatformConnection).toHaveBeenCalledWith(connection);
    expect(oauthMocks.disconnectLegacy).not.toHaveBeenCalled();
    expect(oauthMocks.deleteLegacy).not.toHaveBeenCalled();
    expect(oauthMocks.disconnectWorkspace).not.toHaveBeenCalled();
    expectRedirect(response, "connected=instagram");
    expectOAuthCookiesExpired(response, "instagram");
  });

  it("redirige a error y no persiste cuando falla el intercambio", async () => {
    const state = createState("instagram");
    oauthMocks.exchangeOAuthCode.mockRejectedValue(new Error("exchange failed"));

    const response = await callCallback(
      callbackRequest(
        "instagram",
        { code: "auth-code", state },
        { [getOAuthStateCookieName("instagram")]: state },
      ),
      "instagram",
    );

    expectRedirect(response, "error=oauth");
    expectOAuthCookiesExpired(response, "instagram");
    expect(oauthMocks.upsertPlatformConnection).not.toHaveBeenCalled();
    expect(oauthMocks.disconnectLegacy).not.toHaveBeenCalled();
    expect(oauthMocks.deleteLegacy).not.toHaveBeenCalled();
  });

  function publishingCallback(query: Record<string, string>, stateOverrides: Record<string, string> = {}) {
    const state = createSignedPayload({
      platform: "instagram", createdAt: new Date().toISOString(), nonce: "n",
      purpose: "publishing", userId: "admin-1", ...stateOverrides,
    });
    return callCallback(callbackRequest("instagram", { ...query, state }, { oauth_state_instagram: state }), "instagram");
  }

  it.each([
    [["instagram_business_basic", "instagram_business_manage_insights"]],
    [["instagram_business_content_publish"]],
  ])("does not replace existing credentials on a partial reauthorization grant (%j)", async (scopes) => {
    oauthMocks.exchangeOAuthCode.mockResolvedValue({ ...connection, scopes });
    const response = await publishingCallback({ code: "code" });
    expectRedirect(response, "error=publish_permission");
    expectOAuthCookiesExpired(response, "instagram");
    expect(oauthMocks.upsertPlatformConnection).not.toHaveBeenCalled();
    expect(oauthMocks.logRouteError).not.toHaveBeenCalled();
    expect(JSON.stringify([...response.headers])).not.toContain(connection.accessToken);
  });

  it("persists a complete reauthorization and rechecks the same signed user", async () => {
    const upgraded = { ...connection, scopes: [...connection.scopes, "instagram_business_manage_insights", "instagram_business_content_publish"] };
    oauthMocks.exchangeOAuthCode.mockResolvedValue(upgraded);
    const response = await publishingCallback({ code: "code" });
    expect(oauthMocks.assertLegacyPublishingScope).toHaveBeenCalledWith("admin-1");
    expect(oauthMocks.exchangeOAuthCode).toHaveBeenCalledWith("instagram", "code", undefined, { codeVerifier: null, purpose: "publishing" });
    expect(oauthMocks.upsertPlatformConnection).toHaveBeenCalledWith(upgraded);
    expectRedirect(response, "connected=instagram");
  });

  it("does not exchange or persist for another user or when the historical workspace is no longer active", async () => {
    expectRedirect(await publishingCallback({ code: "code" }, { userId: "other-user" }), "error=oauth");
    expect(oauthMocks.assertLegacyPublishingScope).not.toHaveBeenCalled();
    oauthMocks.assertLegacyPublishingScope.mockRejectedValue(new Error("no longer active"));
    expectRedirect(await publishingCallback({ code: "code" }), "error=oauth");
    expect(oauthMocks.exchangeOAuthCode).not.toHaveBeenCalled();
    expect(oauthMocks.upsertPlatformConnection).not.toHaveBeenCalled();
  });

  it("reports consent denial without logging or forwarding provider details", async () => {
    expectRedirect(await publishingCallback({ error: "access_denied", error_description: "secret-details" }), "error=publish_permission");
    expect(oauthMocks.exchangeOAuthCode).not.toHaveBeenCalled();
    expect(oauthMocks.logRouteError).not.toHaveBeenCalled();
  });

  it("usa workspace firmado aunque cambie la cookie activa en otra pestaña", async () => {
    const workspaceId = "11111111-1111-4111-8111-111111111111";
    const state = createSignedPayload({ channel: "workspace", platform: "instagram", userId: "user-1", workspaceId, nonce: "nonce", appFingerprint: "fingerprint", createdAt: new Date().toISOString() });
    const response = await callCallback(callbackRequest("instagram", { code: "auth-code", state }, {
      [getOAuthStateCookieName("instagram")]: state,
      contentos_active_workspace: "22222222-2222-4222-8222-222222222222",
    }), "instagram");
    expect(oauthMocks.verifyOwner).toHaveBeenCalledWith(workspaceId, "user-1");
    expect(oauthMocks.saveWorkspace).toHaveBeenCalledWith(workspaceId, "user-1", connection, expect.objectContaining({ source: "workspace", fingerprint: "fingerprint" }));
    expect(oauthMocks.upsertPlatformConnection).not.toHaveBeenCalled();
    // Upserting the same workspace/platform/external identity keeps the existing row id; nothing is disconnected or deleted.
    expect(oauthMocks.saveWorkspace.mock.calls[0][2]).toMatchObject({ platform: connection.platform, accountExternalId: connection.accountExternalId });
    expect(oauthMocks.disconnectWorkspace).not.toHaveBeenCalled();
    expect(oauthMocks.disconnectLegacy).not.toHaveBeenCalled();
    expect(oauthMocks.deleteLegacy).not.toHaveBeenCalled();
    expect(new URL(response.headers.get("location")!).pathname).toBe("/workspaces/settings");
    expect(new URL(response.headers.get("location")!).searchParams.get("workspaceId")).toBe(workspaceId);
    expect(response.cookies.get("contentos_active_workspace")).toBeUndefined();
  });

  it("cancelar la reconexión de una cuenta workspace no la desconecta ni la elimina", async () => {
    const workspaceId = "11111111-1111-4111-8111-111111111111";
    const state = createSignedPayload({ channel: "workspace", platform: "instagram", userId: "user-1", workspaceId, nonce: "nonce", appFingerprint: "fingerprint", createdAt: new Date().toISOString() });
    const response = await callCallback(
      callbackRequest("instagram", { error: "access_denied", state }, { [getOAuthStateCookieName("instagram")]: state }),
      "instagram",
    );
    expect(response.headers.get("location")).toBe("http://localhost:3000/workspaces/settings?error=oauth");
    expect(oauthMocks.exchangeOAuthCode).not.toHaveBeenCalled();
    expect(oauthMocks.saveWorkspace).not.toHaveBeenCalled();
    expect(oauthMocks.disconnectWorkspace).not.toHaveBeenCalled();
    expect(oauthMocks.disconnectLegacy).not.toHaveBeenCalled();
    expect(oauthMocks.deleteLegacy).not.toHaveBeenCalled();
    expectOAuthCookiesExpired(response, "instagram");
  });

  it("si falla el canje de una reconexión workspace, conserva la conexión anterior sin guardar ni borrar", async () => {
    const workspaceId = "11111111-1111-4111-8111-111111111111";
    const state = createSignedPayload({ channel: "workspace", platform: "instagram", userId: "user-1", workspaceId, nonce: "nonce", appFingerprint: "fingerprint", createdAt: new Date().toISOString() });
    oauthMocks.exchangeOAuthCode.mockRejectedValue(new Error("exchange failed"));
    const response = await callCallback(
      callbackRequest("instagram", { code: "auth-code", state }, { [getOAuthStateCookieName("instagram")]: state }),
      "instagram",
    );
    expect(new URL(response.headers.get("location")!).pathname).toBe("/workspaces/settings");
    expect(new URL(response.headers.get("location")!).searchParams.get("error")).toBe("oauth");
    expect(oauthMocks.verifyOwner).toHaveBeenCalledWith(workspaceId, "user-1");
    expect(oauthMocks.saveWorkspace).not.toHaveBeenCalled();
    expect(oauthMocks.disconnectWorkspace).not.toHaveBeenCalled();
    expect(oauthMocks.disconnectLegacy).not.toHaveBeenCalled();
    expect(oauthMocks.deleteLegacy).not.toHaveBeenCalled();
    expectOAuthCookiesExpired(response, "instagram");
  });

  it("no intercambia tokens si cambia la sesión o se pierde propiedad", async () => {
    const state = createSignedPayload({ channel: "workspace", platform: "instagram", userId: "user-1", workspaceId: "11111111-1111-4111-8111-111111111111", nonce: "n", appFingerprint: "fingerprint", createdAt: new Date().toISOString() });
    oauthMocks.verifyOwner.mockRejectedValue(new Error("different user"));
    const response = await callCallback(callbackRequest("instagram", { code: "auth-code", state }, { [getOAuthStateCookieName("instagram")]: state }), "instagram");
    expect(new URL(response.headers.get("location")!).pathname).toBe("/workspaces/settings");
    expect(oauthMocks.exchangeOAuthCode).not.toHaveBeenCalled();
    expect(oauthMocks.getApp).not.toHaveBeenCalled();
    expect(oauthMocks.upsertPlatformConnection).not.toHaveBeenCalled();
    expect(oauthMocks.saveWorkspace).not.toHaveBeenCalled();
    expect(oauthMocks.disconnectWorkspace).not.toHaveBeenCalled();
    expect(oauthMocks.disconnectLegacy).not.toHaveBeenCalled();
    expect(oauthMocks.deleteLegacy).not.toHaveBeenCalled();
  });

  it("rechaza cambios de app antes y después del intercambio, sin registrar errores o valores", async () => {
    const workspaceId = "11111111-1111-4111-8111-111111111111";
    const state = createSignedPayload({ channel: "workspace", platform: "instagram", userId: "user-1", workspaceId, nonce: "n", appFingerprint: "fingerprint", createdAt: new Date().toISOString() });
    const request = () => callbackRequest("instagram", { code: "auth-code", state }, { [getOAuthStateCookieName("instagram")]: state });
    oauthMocks.getApp.mockResolvedValueOnce({ fingerprint: "changed" });
    const first = await callCallback(request(), "instagram");
    expect(first.headers.get("location")).toContain("error=oauth");
    expect(oauthMocks.exchangeOAuthCode).not.toHaveBeenCalled();
    oauthMocks.getApp.mockResolvedValueOnce({ fingerprint: "fingerprint", clientId: "id", clientSecret: "secret" })
      .mockResolvedValueOnce({ fingerprint: "changed" });
    const second = await callCallback(request(), "instagram");
    expect(second.headers.get("location")).toContain("error=oauth");
    expect(oauthMocks.saveWorkspace).not.toHaveBeenCalled();
    expect(oauthMocks.logRouteError).not.toHaveBeenCalled();
    expect(second.headers.get("location")).not.toContain("secret");
  });

  it("no anuncia éxito ni expone tokens si YouTube no puede guardar un refresh", async () => {
    const workspaceId = "11111111-1111-4111-8111-111111111111";
    const state = createSignedPayload({ channel: "workspace", platform: "youtube", userId: "user-1", workspaceId, nonce: "n", appFingerprint: "fingerprint", createdAt: new Date().toISOString() });
    oauthMocks.exchangeOAuthCode.mockResolvedValue({ ...connection, platform: "youtube", refreshToken: null });
    oauthMocks.saveWorkspace.mockRejectedValue(new Error("Unable to save connection"));
    const response = await callCallback(callbackRequest("youtube", { code: "auth-code", state }, { [getOAuthStateCookieName("youtube")]: state, oauth_pkce_tiktok: "independent-verifier" }), "youtube");
    expect(response.headers.get("location")).toContain("error=oauth");
    expect(response.headers.get("location")).not.toContain("connected=");
    expect(JSON.stringify([...response.headers])).not.toContain("access-token");
    expectOAuthCookiesExpired(response, "youtube");
    expect(oauthMocks.upsertPlatformConnection).not.toHaveBeenCalled();
  });

  it("rechaza state workspace adulterado o expirado sin caer en legacy", async () => {
    const good = createSignedPayload({ channel: "workspace", platform: "instagram", userId: "user-1", workspaceId: "11111111-1111-4111-8111-111111111111", nonce: "n", createdAt: new Date().toISOString() });
    const expired = createSignedPayload({ channel: "workspace", platform: "instagram", userId: "user-1", workspaceId: "11111111-1111-4111-8111-111111111111", nonce: "n", createdAt: "2020-01-01T00:00:00.000Z" });
    for (const [state, cookie] of [[`${good}x`, good], [expired, expired]]) {
      const response = await callCallback(callbackRequest("instagram", { code: "auth-code", state }, { [getOAuthStateCookieName("instagram")]: cookie }), "instagram");
      expect(new URL(response.headers.get("location")!).pathname).toBe("/workspaces/settings");
    }
    expect(oauthMocks.exchangeOAuthCode).not.toHaveBeenCalled();
    expect(oauthMocks.upsertPlatformConnection).not.toHaveBeenCalled();
  });

  it("envía error del proveedor a settings sin filtrar parámetros ni workspace no verificado", async () => {
    const state = createSignedPayload({ channel: "workspace", platform: "instagram", userId: "user-1", workspaceId: "11111111-1111-4111-8111-111111111111", nonce: "n", appFingerprint: "fingerprint", createdAt: new Date().toISOString() });
    const response = await callCallback(callbackRequest("instagram", { error: "sensitive-provider-error", workspaceId: "untrusted" }, { [getOAuthStateCookieName("instagram")]: state }), "instagram");
    expect(response.headers.get("location")).toBe("http://localhost:3000/workspaces/settings?error=oauth");
    expectOAuthCookiesExpired(response, "instagram");
    expect(oauthMocks.exchangeOAuthCode).not.toHaveBeenCalled();
  });
});
