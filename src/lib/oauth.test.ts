import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildOAuthAuthorizationUrl, exchangeOAuthCode, PublishingPermissionError } from "./oauth";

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
    for (const name of ["INSTAGRAM_CLIENT_ID", "INSTAGRAM_CLIENT_SECRET", "TIKTOK_CLIENT_KEY", "TIKTOK_CLIENT_SECRET"]) {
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
});
