import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { decryptSecret, encryptSecret } from "@/lib/secure";
import { assertLegacyPublishingScope, getPublishingConnection } from "./authorization";

const m = vi.hoisted(() => ({
  getUser: vi.fn(), workspace: vi.fn(), from: vi.fn(), cookies: vi.fn(),
  fetch: vi.fn<typeof fetch>(),
}));
vi.mock("next/headers", () => ({ cookies: m.cookies }));
vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: () => ({ auth: { getUser: m.getUser }, from: m.workspace }),
}));
vi.mock("@/lib/supabase/admin", () => ({ getSupabaseAdmin: () => ({ from: m.from }) }));

const admin = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const legacy = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const other = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const id = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const ttScopes = ["user.info.basic", "user.info.profile", "user.info.stats", "video.list", "video.upload"];
const afterHours = (hours: number) => new Date(Date.now() + hours * 3600_000).toISOString();

function query(data: unknown) {
  return { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), maybeSingle: vi.fn().mockResolvedValue({ data, error: null }) };
}

function activeWorkspace(value: string) {
  m.cookies.mockResolvedValue({ get: () => ({ value }) });
}

function connection(overrides: Record<string, unknown> = {}) {
  return {
    id, platform: "tiktok", status: "active", account_external_id: "provider-id",
    scopes: ttScopes, access_token_encrypted: encryptSecret("current-access"), refresh_token_encrypted: encryptSecret("current-refresh"),
    token_expires_at: afterHours(20), refresh_token_expires_at: afterHours(150), updated_at: "2026-11-23T00:00:00+00:00",
    ...overrides,
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("ALLOWED_USER_ID", admin);
  vi.stubEnv("ALLOWED_USER_EMAIL", "");
  vi.stubEnv("CONTENTOS_ENABLE_SIGNUP", "false");
  vi.stubEnv("CONTENTOS_LEGACY_WORKSPACE_ID", legacy);
  vi.stubEnv("CONNECTION_ENCRYPTION_SECRET", "oauth-publishing-test-key");
  vi.stubEnv("TIKTOK_CLIENT_KEY", "legacy-app-id");
  vi.stubEnv("TIKTOK_CLIENT_SECRET", "legacy-app-secret");
  vi.stubGlobal("fetch", m.fetch);
  m.getUser.mockResolvedValue({ data: { user: { id: admin, is_anonymous: false } }, error: null });
  m.cookies.mockResolvedValue({ get: () => undefined });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("assertLegacyPublishingScope", () => {
  it("uses the configured historical workspace (including the default) only when the verified owner owns that exact row", async () => {
    const lookup = query({ id: legacy });
    m.workspace.mockReturnValue(lookup);
    await expect(assertLegacyPublishingScope(admin)).resolves.toBeUndefined();
    activeWorkspace(legacy);
    await expect(assertLegacyPublishingScope(admin)).resolves.toBeUndefined();
    expect(m.workspace).toHaveBeenCalledWith("workspaces");
    expect(lookup.eq.mock.calls).toEqual([["owner_id", admin], ["id", legacy], ["owner_id", admin], ["id", legacy]]);
    m.workspace.mockReturnValue(query(null));
    await expect(assertLegacyPublishingScope(admin)).rejects.toMatchObject({ status: 403 });
  });

  it("rejects another active workspace and non-canonical cookie matches", async () => {
    for (const selected of [other, legacy.toUpperCase()]) {
      activeWorkspace(selected);
      await expect(assertLegacyPublishingScope(admin)).rejects.toMatchObject({ status: 403 });
    }
    expect(m.workspace).not.toHaveBeenCalled();
  });

  it("rejects anonymous, missing, mismatched, and non-allowlisted identities", async () => {
    for (const user of [null, { id: admin, is_anonymous: true }, { id: other }]) {
      m.getUser.mockResolvedValue({ data: { user }, error: null });
      await expect(assertLegacyPublishingScope(admin)).rejects.toMatchObject({ status: 403 });
    }
    await expect(assertLegacyPublishingScope(other)).rejects.toMatchObject({ status: 403 });
    expect(m.workspace).not.toHaveBeenCalled();
  });

  it("allows the explicitly configured owner in single-install mode, but not in a selected native workspace", async () => {
    vi.stubEnv("CONTENTOS_LEGACY_WORKSPACE_ID", "");
    await expect(assertLegacyPublishingScope(admin)).resolves.toBeUndefined();
    activeWorkspace(other);
    m.workspace.mockReturnValue(query({ id: other }));
    await expect(assertLegacyPublishingScope(admin)).rejects.toMatchObject({ status: 403 });
    m.workspace.mockReturnValue(query(null));
    await expect(assertLegacyPublishingScope(admin)).resolves.toBeUndefined();

    for (const config of ["bad-id", " ", legacy.toUpperCase()]) {
      vi.stubEnv("CONTENTOS_LEGACY_WORKSPACE_ID", config);
      await expect(assertLegacyPublishingScope(admin)).rejects.toMatchObject({ status: 403 });
    }
  });

  it.each(["", "bad-id", admin.toUpperCase(), `${admin}\n`, `${admin},${other}`, other])(
    "rejects an email-allowlisted user without their exact canonical configured ID (%j)",
    async (configuredId) => {
      vi.stubEnv("CONTENTOS_LEGACY_WORKSPACE_ID", "");
      vi.stubEnv("ALLOWED_USER_ID", configuredId);
      vi.stubEnv("ALLOWED_USER_EMAIL", "legacy@example.test");
      m.getUser.mockResolvedValue({ data: { user: { id: admin, email: "legacy@example.test" } }, error: null });
      await expect(assertLegacyPublishingScope(admin)).rejects.toMatchObject({ status: 403 });
      expect(m.workspace).not.toHaveBeenCalled();
    },
  );

  it.each(["owner@example.test", "someone-else@example.test"])(
    "authorizes by ID regardless of the additional email setting (%s), but rejects a binding owned by someone else",
    async (allowedEmail) => {
      vi.stubEnv("ALLOWED_USER_EMAIL", allowedEmail);
      m.getUser.mockResolvedValue({ data: { user: { id: admin, email: "owner@example.test" } }, error: null });
      m.workspace.mockReturnValueOnce(query({ id: legacy })).mockReturnValueOnce(query(null));
      await expect(assertLegacyPublishingScope(admin)).resolves.toBeUndefined();
      await expect(assertLegacyPublishingScope(admin)).rejects.toMatchObject({ status: 403 });
      m.getUser.mockResolvedValue({ data: { user: { id: other, email: allowedEmail } }, error: null });
      await expect(assertLegacyPublishingScope(other)).rejects.toMatchObject({ status: 403 });
    },
  );
});

describe("getPublishingConnection", () => {
  it("looks up only the specific historical connection and does not refresh a fresh token", async () => {
    const read = query(connection({ token_expires_at: afterHours(1) }));
    m.from.mockReturnValue(read);
    await expect(getPublishingConnection(id)).resolves.toEqual({ id, platform: "tiktok", accountExternalId: "provider-id", accessToken: "current-access" });
    expect(m.from.mock.calls).toEqual([["platform_connections"]]);
    expect(read.eq.mock.calls).toEqual([["id", id]]);
    expect(m.fetch).not.toHaveBeenCalled();
  });

  it("rejects missing, disconnected, wrong-platform, wrong-id and read-only credentials", async () => {
    for (const row of [
      null, connection({ status: "disconnected" }), connection({ platform: "youtube" }),
      connection({ id: other }), connection({ scopes: ["video.publish"] }), connection({ scopes: "video.upload" }),
    ]) {
      m.from.mockReturnValue(query(row));
      await expect(getPublishingConnection(id)).rejects.toThrow("Reconecta la cuenta");
    }
    expect(m.fetch).not.toHaveBeenCalled();
  });

  it("refreshes expired TikTok access via the historical app and commits encrypted rotation conditionally", async () => {
    const row = connection({ token_expires_at: afterHours(-1) });
    const write = query({ id });
    const update = vi.fn().mockReturnValue(write);
    m.from.mockReturnValueOnce(query(row)).mockReturnValueOnce({ update });
    m.fetch.mockResolvedValueOnce(Response.json({ access_token: "new-access", refresh_token: "new-refresh", expires_in: 3600 }));
    await expect(getPublishingConnection(id)).resolves.toMatchObject({ accessToken: "new-access" });
    const refreshBody = m.fetch.mock.calls[0][1]?.body as URLSearchParams;
    expect(refreshBody.get("client_key")).toBe("legacy-app-id");
    expect(refreshBody.get("refresh_token")).toBe("current-refresh");
    const [saved] = update.mock.lastCall!;
    expect(decryptSecret(saved.access_token_encrypted)).toBe("new-access");
    expect(decryptSecret(saved.refresh_token_encrypted)).toBe("new-refresh");
    expect(saved).not.toHaveProperty("status");
    expect(saved).not.toHaveProperty("disconnected_at");
    expect(saved).not.toHaveProperty("scopes");
    expect(write.eq.mock.calls).toEqual([["id", id], ["status", "active"], ["updated_at", row.updated_at]]);
    expect(write.select).toHaveBeenCalledExactlyOnceWith("id");
  });

  it("does not return or save narrowed/revoked credentials or accept an expired unrefreshable token", async () => {
    m.from.mockReturnValueOnce(query(connection({ token_expires_at: afterHours(-1), refresh_token_expires_at: afterHours(-2) })));
    await expect(getPublishingConnection(id)).rejects.toThrow("Reconecta la cuenta");
    expect(m.fetch).not.toHaveBeenCalled();

    for (const result of [
      Response.json({ access_token: "must-not-persist", scope: "video.list", expires_in: 3600 }),
      Response.json({ error: "invalid_grant", error_description: "provider-secret" }, { status: 400 }),
    ]) {
      m.from.mockReturnValueOnce(query(connection({ token_expires_at: afterHours(-1) })));
      m.fetch.mockResolvedValueOnce(result);
      await expect(getPublishingConnection(id)).rejects.toThrow(/^Reconecta la cuenta desde Mi cuenta para volver a publicar\.$/);
    }
    expect(m.from).toHaveBeenCalledTimes(3);
  });

  it.each(["disconnect", "reconnect"])("discards the rotated token after an interleaved %s", async (change) => {
    const snapshot = connection({ token_expires_at: afterHours(-1) });
    let live = snapshot;
    const write = query(null);
    write.maybeSingle.mockImplementation(async () => ({
      data: write.eq.mock.calls.every(([key, value]) => live[key as keyof typeof live] === value) ? { id } : null,
      error: null,
    }));
    m.from.mockReturnValueOnce(query(snapshot)).mockReturnValueOnce({ update: vi.fn().mockReturnValue(write) });
    m.fetch.mockImplementationOnce(async () => {
      live = change === "disconnect" ? { ...live, status: "disconnected" }
        : { ...live, updated_at: "2026-11-23T00:00:00.000001+00:00" };
      return Response.json({ access_token: "discarded", expires_in: 3600 });
    });
    await expect(getPublishingConnection(id)).rejects.toMatchObject({ status: 409 });
    expect(m.fetch).toHaveBeenCalledTimes(1);
    expect(m.from).toHaveBeenCalledTimes(2);
  });

  it("does not classify a real write error as a CAS miss or leak database details", async () => {
    const write = query(null);
    write.maybeSingle.mockResolvedValue({ data: null, error: { message: "internal write detail" } });
    m.from.mockReturnValueOnce(query(connection({ token_expires_at: afterHours(-1) })))
      .mockReturnValueOnce({ update: vi.fn().mockReturnValue(write) });
    m.fetch.mockResolvedValueOnce(Response.json({ access_token: "discarded", expires_in: 3600 }));
    await expect(getPublishingConnection(id)).rejects.toMatchObject({
      status: 503, message: "No se pudo actualizar la conexión para publicar.",
    });
  });

  it("refreshes Instagram only before expiry, keeping the same account and publishing grant", async () => {
    const row = connection({
      platform: "instagram", token_expires_at: afterHours(4),
      refresh_token_encrypted: null, refresh_token_expires_at: null,
      scopes: ["instagram_business_basic", "instagram_business_manage_insights", "instagram_business_content_publish"],
    });
    const update = vi.fn().mockReturnValue(query({ id }));
    m.from.mockReturnValueOnce(query(row)).mockReturnValueOnce({ update });
    m.fetch.mockResolvedValueOnce(Response.json({ access_token: "ig-rotated", expires_in: 3600 }));
    await expect(getPublishingConnection(id)).resolves.toMatchObject({ platform: "instagram", accountExternalId: "provider-id", accessToken: "ig-rotated" });
    const url = new URL(String(m.fetch.mock.calls[0][0]));
    expect(url.origin + url.pathname).toBe("https://graph.instagram.com/refresh_access_token");
    expect(url.searchParams.get("grant_type")).toBe("ig_refresh_token");
    m.from.mockReturnValueOnce(query({ ...row, token_expires_at: afterHours(-1) }));
    await expect(getPublishingConnection(id)).rejects.toThrow("Reconecta la cuenta");
    expect(m.fetch).toHaveBeenCalledTimes(1);
  });
});
