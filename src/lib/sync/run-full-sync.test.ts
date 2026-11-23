import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  formatAllConnectionsFailedMessage,
  formatSyncWarning,
  runDashboardSync,
} from "@/lib/sync/run-full-sync";
import type { PlatformConnectionCredentials } from "@/lib/types";

vi.mock("server-only", () => ({}));

const m = vi.hoisted(() => ({
  list: vi.fn(), lookup: vi.fn(), write: vi.fn(), refresh: vi.fn(),
  fetchContent: vi.fn(), fetchDaily: vi.fn(), finish: vi.fn(), legacy: vi.fn(),
}));
vi.mock("@/lib/supabase/repository", () => ({
  getActivePlatformConnections: m.list,
  getPlatformConnectionCredentials: m.lookup,
  updatePlatformConnectionTokens: m.write,
  acquireSyncExecutionLock: () => true,
  releaseSyncExecutionLock: vi.fn(),
  createSyncRun: () => ({ id: "sync-run" }),
  finishSyncRun: m.finish,
}));
vi.mock("@/lib/clients/instagram", () => ({ fetchInstagramContent: m.fetchContent }));
vi.mock("@/lib/clients/instagram-daily", () => ({ fetchInstagramDailyInsights: m.fetchDaily }));
vi.mock("@/lib/supabase/platform-daily-insights", () => ({
  getLatestPlatformDailyInsightDate: () => null,
  upsertPlatformDailyInsights: vi.fn(),
}));
vi.mock("@/lib/oauth", () => ({ refreshPlatformConnectionTokens: m.refresh }));
vi.mock("@/lib/observability/langfuse", () => ({
  withLangfuseTrace: (_: unknown, run: () => unknown) => run(),
}));
vi.mock("@/lib/env", async (load) => ({
  ...await load<typeof import("@/lib/env")>(),
  hasSupabaseConfig: () => true,
  hasInstagramLegacyConfig: m.legacy,
}));

describe("sync warning formatter", () => {
  it("formats an invalid credentials warning", () => {
    expect(formatSyncWarning("instagram", "account-123", "invalid-credentials")).toBe(
      "instagram:account-123: credenciales invalidas o vencidas \u2014 reconecta la cuenta",
    );
  });

  it("formats a daily insights warning", () => {
    expect(formatSyncWarning("tiktok", "account-456", "daily-insights")).toBe(
      "tiktok:account-456: datos diarios no actualizados",
    );
  });

  it("formats a content sync warning for YouTube", () => {
    expect(formatSyncWarning("youtube", "UC123", "content")).toBe(
      "youtube:UC123: contenido no actualizado",
    );
  });

  it("never includes raw external errors", () => {
    const externalError = "OAuth failed: https://provider.test?access_token=secret";
    const warning = Reflect.apply(formatSyncWarning, null, [
      "instagram",
      "account-123",
      "invalid-credentials",
      externalError,
    ]);

    expect(warning).not.toContain(externalError);
    expect(warning).not.toContain("access_token");
  });

  it("returns safe per-connection context when every sync fails", () => {
    const message = formatAllConnectionsFailedMessage([
      formatSyncWarning("youtube", "UC123", "content"),
    ]);

    expect(message).toBe(
      "No se pudo actualizar ninguna cuenta. youtube:UC123: contenido no actualizado",
    );
  });
});

describe("sync credential snapshot", () => {
  const original: PlatformConnectionCredentials = {
    id: "connection", platform: "instagram", accountExternalId: "account",
    accountUsername: null, displayName: null, status: "active", scopes: [], rawProfile: {},
    accessToken: "from-lookup", refreshToken: null, tokenExpiresAt: null, refreshTokenExpiresAt: null,
    createdAt: "2026-11-22T00:00:00Z", updatedAt: "2026-11-23T00:00:00.000001+00:00",
  };
  const rotated = {
    accessToken: "rotated", refreshToken: null,
    tokenExpiresAt: "2026-11-24T00:00:00Z", refreshTokenExpiresAt: null,
  };

  beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    m.list.mockResolvedValue([{ ...original, updatedAt: original.createdAt }]);
    m.lookup.mockResolvedValue(original);
    m.refresh.mockResolvedValue(rotated);
    m.write.mockResolvedValue(true);
    m.fetchContent.mockResolvedValue([]);
    m.fetchDaily.mockResolvedValue([]);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it("uses the hydrated snapshot version, and consumes new access only after persistence", async () => {
    await expect(runDashboardSync()).resolves.toMatchObject({ warnings: [] });
    expect(m.write).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      id: original.id, updatedAt: original.updatedAt,
    }), rotated);
    expect(m.fetchContent).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ accessToken: "rotated" }));
  });

  it.each(["disconnect", "reconnect"])("does not use either token after CAS loses to a %s", async (change) => {
    let live = original;
    m.refresh.mockImplementationOnce(async () => {
      live = change === "disconnect" ? { ...original, status: "disconnected" }
        : { ...original, updatedAt: "2026-11-23T00:00:00.000002+00:00" };
      return rotated;
    });
    m.write.mockImplementationOnce(async (snapshot: typeof original) =>
      snapshot.id === live.id && live.status === "active" && live.updatedAt === snapshot.updatedAt);
    await expect(runDashboardSync()).rejects.toMatchObject({ status: 502, message: expect.stringContaining("credenciales invalidas") });
    expect(m.lookup).toHaveBeenCalledTimes(1);
    expect(m.refresh).toHaveBeenCalledTimes(1);
    expect(m.write).toHaveBeenCalledTimes(1);
    expect(m.fetchContent).not.toHaveBeenCalled();
    expect(m.fetchDaily).not.toHaveBeenCalled();
  });

  it("rejects a row that became disconnected before hydration without attempting refresh", async () => {
    m.lookup.mockResolvedValueOnce({ ...original, status: "disconnected" });
    await expect(runDashboardSync()).rejects.toMatchObject({ status: 502 });
    expect(m.refresh).not.toHaveBeenCalled();
    expect(m.write).not.toHaveBeenCalled();
    expect(m.fetchContent).not.toHaveBeenCalled();
  });

  it("keeps the manual Instagram environment fallback outside the persisted CAS", async () => {
    vi.stubEnv("INSTAGRAM_USER_ID", "manual-account");
    vi.stubEnv("INSTAGRAM_ACCESS_TOKEN", "manual-token");
    m.legacy.mockReturnValue(true);
    m.list.mockResolvedValue([]);
    await expect(runDashboardSync()).resolves.toMatchObject({ warnings: [] });
    expect(m.fetchContent).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: "legacy-instagram-env" }));
    expect(m.lookup).not.toHaveBeenCalled();
    expect(m.refresh).not.toHaveBeenCalled();
    expect(m.write).not.toHaveBeenCalled();
  });
});
