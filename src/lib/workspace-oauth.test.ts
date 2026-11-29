import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildOAuthAuthorizationUrl, exchangeOAuthCode } from "@/lib/oauth";
import { getWorkspaceOAuthApp } from "@/lib/workspace-oauth";
import type { Platform } from "@/lib/types";

const mocks = vi.hoisted(() => ({ values: vi.fn() }));
vi.mock("@/lib/workspace-credentials", () => ({ getWorkspaceCredentialValues: mocks.values }));
const workspace = "11111111-1111-4111-8111-111111111111";
const cases = [
  ["instagram", "INSTAGRAM_CLIENT_ID", "INSTAGRAM_CLIENT_SECRET"],
  ["tiktok", "TIKTOK_CLIENT_KEY", "TIKTOK_CLIENT_SECRET"],
  ["youtube", "YOUTUBE_CLIENT_ID", "YOUTUBE_CLIENT_SECRET"],
] as const;

describe("workspace OAuth app credentials", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv("APP_URL", "https://app.test");
    vi.stubEnv("CONNECTION_ENCRYPTION_SECRET", "test-encryption-key-for-oauth");
    for (const [, id, secret] of cases) { vi.stubEnv(id, "env-id"); vi.stubEnv(secret, "env-secret"); }
  });
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

  it.each(cases)("uses the stored %s pair in authorization and exchange, preserving TikTok PKCE", async (platform, id, secret) => {
    mocks.values.mockResolvedValue({ [id]: "stored-id", [secret]: "stored-secret" });
    const app = (await getWorkspaceOAuthApp(workspace, platform))!;
    expect(mocks.values).toHaveBeenCalledWith(workspace, [id, secret]);
    expect(app.source).toBe("workspace");
    const authorization = new URL(buildOAuthAuthorizationUrl(platform, "state", undefined, { codeChallenge: "challenge", credentials: app }));
    expect(authorization.searchParams.get(platform === "tiktok" ? "client_key" : "client_id")).toBe("stored-id");
    expect(authorization.toString()).not.toContain("stored-secret");
    if (platform === "tiktok") expect(authorization.searchParams.get("code_challenge")).toBe("challenge");
    const fetchMock = vi.fn(async (url: string | URL, init?: RequestInit) => {
      const target = String(url);
      if (init?.method === "POST") {
        const body = init.body as URLSearchParams;
        expect(body.get(platform === "tiktok" ? "client_key" : "client_id")).toBe("stored-id");
        expect(body.get("client_secret")).toBe("stored-secret");
        if (platform === "tiktok") expect(body.get("code_verifier")).toBe("verifier");
        return Response.json({ access_token: "access", refresh_token: "refresh", user_id: "ig" });
      }
      if (target.includes("graph.instagram.com/access_token")) return Response.json({ access_token: "long" });
      if (target.includes("graph.instagram.com/me")) return Response.json({ user_id: "ig" });
      if (target.includes("tiktokapis.com")) return Response.json({ data: { user: { open_id: "tt" } } });
      return Response.json({ items: [{ id: "yt" }] });
    });
    vi.stubGlobal("fetch", fetchMock);
    const result = await exchangeOAuthCode(platform, "code", undefined, { codeVerifier: "verifier", credentials: app });
    expect(result.platform).toBe(platform);
  });

  it.each(cases)("uses full legacy %s pair only when no workspace pair exists", async (platform, id, secret) => {
    mocks.values.mockResolvedValue({});
    const app = await getWorkspaceOAuthApp(workspace, platform);
    expect(app).toMatchObject({ source: "legacy", clientId: "env-id", clientSecret: "env-secret" });
    mocks.values.mockResolvedValue({ [id]: "stored-id" });
    expect(await getWorkspaceOAuthApp(workspace, platform)).toBeNull();
    mocks.values.mockResolvedValue({ [secret]: "stored-secret" });
    expect(await getWorkspaceOAuthApp(workspace, platform)).toBeNull();
  });
  it("changes fingerprints for client, secret, and source changes", async () => {
    const platform: Platform = "youtube";
    mocks.values.mockResolvedValue({});
    const legacy = await getWorkspaceOAuthApp(workspace, platform);
    mocks.values.mockResolvedValue({ YOUTUBE_CLIENT_ID: "env-id", YOUTUBE_CLIENT_SECRET: "env-secret" });
    const custom = await getWorkspaceOAuthApp(workspace, platform);
    mocks.values.mockResolvedValue({ YOUTUBE_CLIENT_ID: "env-id", YOUTUBE_CLIENT_SECRET: "other-secret" });
    const changed = await getWorkspaceOAuthApp(workspace, platform);
    expect(new Set([legacy?.fingerprint, custom?.fingerprint, changed?.fingerprint]).size).toBe(3);
  });
  it("keeps unscoped legacy authorization and exchange using env", async () => {
    const url = new URL(buildOAuthAuthorizationUrl("youtube", "legacy-state"));
    expect(url.searchParams.get("client_id")).toBe("env-id");
    vi.stubGlobal("fetch", vi.fn(async (_url: string | URL, init?: RequestInit) => {
      if (init?.method === "POST") {
        expect((init.body as URLSearchParams).get("client_id")).toBe("env-id");
        expect((init.body as URLSearchParams).get("client_secret")).toBe("env-secret");
        return Response.json({ access_token: "access", refresh_token: "refresh" });
      }
      return Response.json({ items: [{ id: "channel" }] });
    }));
    expect((await exchangeOAuthCode("youtube", "code")).accountExternalId).toBe("channel");
  });
});
