import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildOAuthAuthorizationUrl,
  exchangeOAuthCode,
  PublishingPermissionError,
  refreshPlatformConnectionTokens,
  YOUTUBE_CAPTIONS_SCOPE,
} from "./oauth";

const igBase = ["instagram_business_basic", "instagram_business_manage_insights"];
const ttBase = ["user.info.basic", "user.info.profile", "user.info.stats", "video.list"];
const app = "https://app.example.test";
const request = vi.fn<typeof fetch>();

function reply(json: unknown) {
  request.mockResolvedValueOnce(Response.json(json));
}

describe("provider OAuth grants", () => {
  beforeEach(() => {
    request.mockReset();
    vi.stubGlobal("fetch", request);
    for (const name of [
      "INSTAGRAM_CLIENT_ID",
      "INSTAGRAM_CLIENT_SECRET",
      "TIKTOK_CLIENT_KEY",
      "TIKTOK_CLIENT_SECRET",
      "YOUTUBE_CLIENT_ID",
      "YOUTUBE_CLIENT_SECRET",
    ]) {
      vi.stubEnv(name, "app-credential");
    }
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("requests only base read scopes unless publishing is explicitly chosen", () => {
    const igRead = new URL(buildOAuthAuthorizationUrl("instagram", "state", app));
    const igWrite = new URL(buildOAuthAuthorizationUrl("instagram", "state", app, { purpose: "publishing" }));
    expect(igRead.searchParams.get("scope")?.split(",")).toEqual(igBase);
    expect(igRead.searchParams.has("force_reauth")).toBe(false);
    expect(igWrite.searchParams.get("scope")?.split(",")).toEqual([...igBase, "instagram_business_content_publish"]);
    expect(igWrite.searchParams.get("force_reauth")).toBe("true");
    const codeChallenge = "challenge";
    const ttRead = new URL(buildOAuthAuthorizationUrl("tiktok", "state", app, { codeChallenge }));
    const ttWrite = new URL(buildOAuthAuthorizationUrl("tiktok", "state", app, { codeChallenge, purpose: "publishing" }));
    expect(ttRead.searchParams.get("scope")?.split(",")).toEqual(ttBase);
    expect(ttRead.searchParams.has("disable_auto_auth")).toBe(false);
    expect(ttWrite.searchParams.get("scope")?.split(",")).toEqual([...ttBase, "video.upload"]);
    expect(ttWrite.searchParams.get("disable_auto_auth")).toBe("1");
    expect(ttWrite.searchParams.get("code_challenge")).toBe(codeChallenge);
  });

  it.each([true, false])("uses actual Meta token grants (wrapped: %s)", async (wrapped) => {
    const scopes = [...igBase, "instagram_business_content_publish"];
    const token = { access_token: "short", user_id: wrapped ? 123 : "123", permissions: wrapped ? scopes : scopes.join(",") };
    reply(wrapped ? { data: [token] } : token);
    reply({ access_token: "long", expires_in: 3600 });
    reply({ username: "creator" });
    const result = await exchangeOAuthCode("instagram", "code", app, { purpose: "publishing" });
    expect(result).toMatchObject({ scopes, accountExternalId: "123", accessToken: "long" });
    expect(result.rawProfile).toEqual({ profile: { username: "creator" } });
  });

  it("retains the read fallback, but never infers permission to publish", async () => {
    reply({ access_token: "short", user_id: "123" });
    reply({ access_token: "long", expires_in: 3600 });
    reply({ username: "creator" });
    expect((await exchangeOAuthCode("instagram", "code", app)).scopes).toEqual(igBase);

    for (const permissions of [undefined, [], ["instagram_business_content_publish"]]) {
      reply({ data: [{ access_token: "short", user_id: "123", permissions }] });
      await expect(exchangeOAuthCode("instagram", "code", app, { purpose: "publishing" }))
        .rejects.toBeInstanceOf(PublishingPermissionError);
    }
    expect(request).toHaveBeenCalledTimes(6);
  });

  it("does not approve an Instagram upgrade if long-lived token exchange fails", async () => {
    reply({ access_token: "short", permissions: [...igBase, "instagram_business_content_publish"] });
    request.mockResolvedValueOnce(new Response(null, { status: 400 }));
    await expect(exchangeOAuthCode("instagram", "code", app, { purpose: "publishing" })).rejects.toThrow("OAuth unavailable");
    expect(request).toHaveBeenCalledTimes(2);
  });

  it("accepts TikTok video.upload, not video.publish or write-only consent", async () => {
    const token = { access_token: "tiktok-access", refresh_token: "tiktok-refresh", expires_in: 3600 };
    const options = { purpose: "publishing", codeVerifier: "verifier" } as const;
    for (const scope of [undefined, "video.upload", [...ttBase, "video.publish"].join(",")]) {
      reply({ ...token, scope });
      await expect(exchangeOAuthCode("tiktok", "code", app, options)).rejects.toBeInstanceOf(PublishingPermissionError);
    }
    const scopes = [...ttBase, "video.upload"];
    reply({ ...token, scope: scopes.join(", ") });
    reply({ data: { user: { open_id: "creator-123" } } });
    await expect(exchangeOAuthCode("tiktok", "code", app, options)).resolves.toMatchObject({ scopes, accountExternalId: "creator-123" });
    reply(token);
    reply({ data: { user: { open_id: "creator-123" } } });
    await expect(exchangeOAuthCode("tiktok", "code", app, { codeVerifier: "verifier" })).resolves.toMatchObject({ scopes: ttBase });
  });

  it("requests youtube.force-ssl only for the legacy /account reconnect", () => {
    const readScopes = [
      "https://www.googleapis.com/auth/youtube.readonly",
      "https://www.googleapis.com/auth/yt-analytics.readonly",
    ];
    const legacy = new URL(buildOAuthAuthorizationUrl("youtube", "state", app));
    const workspace = new URL(buildOAuthAuthorizationUrl("youtube", "state", app, {
      credentials: { clientId: "workspace-client", clientSecret: "workspace-secret" },
    }));

    expect(legacy.searchParams.get("scope")?.split(" ")).toEqual([
      ...readScopes,
      YOUTUBE_CAPTIONS_SCOPE,
    ]);
    expect(legacy.searchParams.get("access_type")).toBe("offline");
    expect(legacy.searchParams.get("include_granted_scopes")).toBe("true");
    expect(legacy.searchParams.get("prompt")).toBe("select_account consent");
    expect(workspace.searchParams.get("scope")?.split(" ")).toEqual(readScopes);
    expect(workspace.searchParams.get("client_id")).toBe("workspace-client");
  });

  it("never assumes youtube.force-ssl when Google omits the exchanged scope", async () => {
    const readScopes = [
      "https://www.googleapis.com/auth/youtube.readonly",
      "https://www.googleapis.com/auth/yt-analytics.readonly",
    ];
    reply({ access_token: "youtube-access", refresh_token: "youtube-refresh", expires_in: 3600 });
    reply({ items: [{ id: "UC123", snippet: { title: "Canal" } }] });

    await expect(exchangeOAuthCode("youtube", "code", app)).resolves.toMatchObject({
      scopes: readScopes,
      accountExternalId: "UC123",
    });
  });

  it("keeps workspace YouTube exchanges read-only even if Google omits scope", async () => {
    const readScopes = [
      "https://www.googleapis.com/auth/youtube.readonly",
      "https://www.googleapis.com/auth/yt-analytics.readonly",
    ];
    reply({ access_token: "youtube-access", refresh_token: "youtube-refresh", expires_in: 3600 });
    reply({ items: [{ id: "UC123", snippet: { title: "Canal" } }] });

    await expect(exchangeOAuthCode("youtube", "code", app, {
      credentials: { clientId: "workspace-client", clientSecret: "workspace-secret" },
    })).resolves.toMatchObject({ scopes: readScopes, accountExternalId: "UC123" });
  });

  it("keeps youtube.force-ssl only when Google reports it as granted", async () => {
    const readScopes = [
      "https://www.googleapis.com/auth/youtube.readonly",
      "https://www.googleapis.com/auth/yt-analytics.readonly",
    ];
    const scopes = [...readScopes, YOUTUBE_CAPTIONS_SCOPE];
    reply({
      access_token: "youtube-access",
      refresh_token: "youtube-refresh",
      expires_in: 3600,
      scope: scopes.join(" "),
    });
    reply({ items: [{ id: "UC123", snippet: { title: "Canal" } }] });

    await expect(exchangeOAuthCode("youtube", "code", app)).resolves.toMatchObject({ scopes });
  });

  it("refreshes YouTube tokens without changing or assuming the stored scopes", async () => {
    reply({ access_token: "fresh-access", expires_in: 3600 });

    const signal = AbortSignal.timeout(15_000);
    await expect(refreshPlatformConnectionTokens({
      platform: "youtube",
      scopes: [
        "https://www.googleapis.com/auth/youtube.readonly",
        "https://www.googleapis.com/auth/yt-analytics.readonly",
        YOUTUBE_CAPTIONS_SCOPE,
      ],
      accessToken: "old-access",
      refreshToken: "refresh-token",
      tokenExpiresAt: new Date(0).toISOString(),
      refreshTokenExpiresAt: null,
    }, signal)).resolves.toMatchObject({
      accessToken: "fresh-access",
      refreshToken: "refresh-token",
    });
    const [url, init] = request.mock.calls[0]!;
    expect(String(url)).toBe("https://oauth2.googleapis.com/token");
    expect(init?.signal).toBe(signal);
    expect(String(init?.body)).toContain("grant_type=refresh_token");
  });
});
