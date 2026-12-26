import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  formatAllConnectionsFailedMessage,
  formatSyncWarning,
  runDashboardSync,
  runFullSync,
  runScheduledDashboardSync,
} from "@/lib/sync/run-full-sync";
import type { PlatformConnectionCredentials } from "@/lib/types";

vi.mock("server-only", () => ({}));

const m = vi.hoisted(() => ({
  list: vi.fn(), lookup: vi.fn(), write: vi.fn(), refresh: vi.fn(),
  fetchContent: vi.fn(), fetchDaily: vi.fn(), finish: vi.fn(), legacy: vi.fn(),
  lock: vi.fn(), release: vi.fn(), eligible: vi.fn(), claim: vi.fn(),
  fetchYouTube: vi.fn(), fetchYouTubeDaily: vi.fn(),
  upsertContent: vi.fn(), upsertSnapshot: vi.fn(), upsertAsset: vi.fn(),
  setTranscription: vi.fn(), excludeContent: vi.fn(), deleteContent: vi.fn(),
  transcribe: vi.fn(), analyze: vi.fn(),
  start: vi.fn(), hasEnabled: vi.fn(), inline: vi.fn(),
}));
vi.mock("workflow/api", () => ({ start: m.start }));
vi.mock("@/lib/sync/run-pending-transcriptions", () => ({
  hasTranscriptionEnabledAccount: m.hasEnabled,
  transcribePendingInline: m.inline,
  listPendingTranscriptionIds: vi.fn(),
  transcribePendingVideo: vi.fn(),
}));
vi.mock("@/lib/sync/dashboard-schedule", () => ({
  isDashboardScheduleEligible: m.eligible, claimDashboardSchedule: m.claim,
}));
vi.mock("@/lib/supabase/repository", () => ({
  getActivePlatformConnections: m.list,
  getPlatformConnectionCredentials: m.lookup,
  updatePlatformConnectionTokens: m.write,
  acquireSyncExecutionLock: m.lock,
  releaseSyncExecutionLock: m.release,
  createSyncRun: () => ({ id: "sync-run" }),
  finishSyncRun: m.finish,
  upsertContentItem: m.upsertContent,
  upsertMetricSnapshot: m.upsertSnapshot,
  upsertTextAsset: m.upsertAsset,
  setTranscriptionState: m.setTranscription,
  excludeContentItemsByExternalIds: m.excludeContent,
  deleteContentItemsByExternalIds: m.deleteContent,
  upsertPlatformComments: vi.fn(),
}));
vi.mock("@/lib/clients/instagram", () => ({ fetchInstagramContent: m.fetchContent }));
vi.mock("@/lib/clients/instagram-daily", () => ({ fetchInstagramDailyInsights: m.fetchDaily }));
vi.mock("@/lib/clients/youtube", () => ({ fetchYouTubeVideos: m.fetchYouTube }));
vi.mock("@/lib/clients/youtube-daily", () => ({ fetchYouTubeDailyInsights: m.fetchYouTubeDaily }));
vi.mock("@/lib/clients/tiktok", () => ({ fetchTikTokVideos: vi.fn() }));
vi.mock("@/lib/clients/tiktok-daily", () => ({ fetchTikTokDailyInsights: vi.fn() }));
vi.mock("@/lib/reel-transcription", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/reel-transcription")>(),
  maybeTranscribeReel: m.transcribe,
}));
vi.mock("@/lib/content-analysis-agent", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/content-analysis-agent")>(),
  maybeAnalyzeContentItem: m.analyze,
}));
vi.mock("@/lib/supabase/platform-daily-insights", () => ({
  getLatestPlatformDailyInsightDate: () => null,
  getPreviousPlatformDailyInsight: async () => null,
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
    m.lock.mockResolvedValue(true);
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

describe("scheduled dashboard lock and claim", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    m.eligible.mockResolvedValue(true);
    m.claim.mockResolvedValue(true);
    m.lock.mockResolvedValue(true);
    m.release.mockResolvedValue(undefined);
    m.legacy.mockReturnValue(false);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });
  afterEach(() => vi.restoreAllMocks());

  it("does not acquire lock when paused, outside the window or already claimed", async () => {
    m.eligible.mockResolvedValue(false);
    await expect(runScheduledDashboardSync()).resolves.toEqual({ status: "skipped" });
    expect(m.lock).not.toHaveBeenCalled();
    expect(m.claim).not.toHaveBeenCalled();
  });

  it("leaves claim untouched when manual sync owns the lock, then retries next tick", async () => {
    m.lock.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    await expect(runScheduledDashboardSync()).resolves.toEqual({ status: "skipped" });
    expect(m.claim).not.toHaveBeenCalled();
    expect(m.release).not.toHaveBeenCalled();
    m.list.mockRejectedValueOnce(new Error("SENSITIVE-provider-token"));
    await expect(runScheduledDashboardSync()).rejects.toThrow();
    expect(m.claim).toHaveBeenCalledTimes(1);
    expect(m.lock.mock.invocationCallOrder[1]).toBeLessThan(m.claim.mock.invocationCallOrder[0]);
    expect(m.claim.mock.invocationCallOrder[0]).toBeLessThan(m.list.mock.invocationCallOrder[0]);
    expect(m.release).toHaveBeenCalledExactlyOnceWith(m.lock.mock.calls[1][0]);
  });

  it("rechecks claim after locking and releases without calling providers if changed or claimed", async () => {
    m.claim.mockResolvedValue(false);
    await expect(runScheduledDashboardSync()).resolves.toEqual({ status: "skipped" });
    expect(m.list).not.toHaveBeenCalled();
    expect(m.release).toHaveBeenCalledExactlyOnceWith(m.lock.mock.calls[0][0]);
  });

  it("releases lock even if claim fails, without reaching provider", async () => {
    m.claim.mockRejectedValue(new Error("claim error"));
    await expect(runScheduledDashboardSync()).rejects.toThrow();
    expect(m.release).toHaveBeenCalledTimes(1);
    expect(m.list).not.toHaveBeenCalled();
  });

  it("runs only dashboard after claim, reports count and sanitizes its own provider failure logs", async () => {
    m.list.mockResolvedValue([{ id: "secret-id", platform: "instagram", accountExternalId: "secret-id" }]);
    m.lookup.mockRejectedValue(new Error("SENSITIVE-provider-token"));
    await expect(runScheduledDashboardSync()).rejects.toMatchObject({ status: 502 });
    expect(JSON.stringify(vi.mocked(console.warn).mock.calls)).not.toContain("SENSITIVE");
    expect(JSON.stringify(vi.mocked(console.warn).mock.calls)).not.toContain("secret-id");
    expect(m.release).toHaveBeenCalledTimes(1);
  });

  it("runs the existing dashboard path only after claim and never retries a consumed claim", async () => {
    vi.stubEnv("INSTAGRAM_USER_ID", "manual-account");
    vi.stubEnv("INSTAGRAM_ACCESS_TOKEN", "manual-token");
    try {
      m.eligible.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
      m.legacy.mockReturnValue(true);
      m.list.mockResolvedValue([]);
      m.fetchContent.mockResolvedValue([]);
      await expect(runScheduledDashboardSync()).resolves.toEqual({ status: "completed", warningCount: 0 });
      await expect(runScheduledDashboardSync()).resolves.toEqual({ status: "skipped" });
      expect(m.list).toHaveBeenCalledExactlyOnceWith({ platform: "all", connectionId: null });
      expect(m.claim.mock.invocationCallOrder[0]).toBeLessThan(m.fetchContent.mock.invocationCallOrder[0]);
      expect(m.claim).toHaveBeenCalledTimes(1);
      expect(m.lock).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe("transcription after a sync", () => {
  const connection = {
    id: "conn-1", platform: "instagram" as const, accountExternalId: "account-1", accountUsername: "user",
    displayName: "User", accessToken: "token", refreshToken: null, tokenExpiresAt: null, refreshTokenExpiresAt: null,
    scopes: [], status: "active" as const, rawProfile: {}, autoAnalysisEnabled: false, autoTranscriptionEnabled: true,
    createdAt: "2026-03-01T00:00:00.000Z", updatedAt: "2026-03-01T00:00:00.000Z",
  };
  const reel = {
    platform: "instagram", connectionId: "conn-1", externalId: "new-reel", publishedAt: "2026-03-10T12:00:00.000Z",
    title: "Nuevo reel", description: null, caption: null, durationSeconds: 30, permalink: null, thumbnailUrl: null,
    mediaUrl: "https://cdn.test/reel.mp4", metrics: { views: 10 }, rawPayload: { media_product_type: "REELS" }, textAssets: [],
  };

  beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    m.lock.mockResolvedValue(true);
    m.release.mockResolvedValue(undefined);
    m.refresh.mockResolvedValue(null);
    m.fetchDaily.mockResolvedValue([]);
    m.list.mockResolvedValue([connection]);
    m.lookup.mockResolvedValue(connection);
    m.fetchContent.mockResolvedValue([reel]);
    m.upsertContent.mockImplementation(async (item: typeof reel) => ({ ...item, id: "db-new-reel" }));
    m.hasEnabled.mockResolvedValue(true);
    m.start.mockResolvedValue({ runId: "run-1" });
    m.eligible.mockResolvedValue(true);
    m.claim.mockResolvedValue(true);
  });

  afterEach(() => vi.restoreAllMocks());

  const expectQueued = () => expect(m.start).toHaveBeenCalledExactlyOnceWith(
    expect.any(Function), [], { hook: { token: "contentos:transcribe-pending" } },
  );

  it.each([
    ["full sync", () => runFullSync({ platform: "instagram" })],
    ["sync de dashboard manual", () => runDashboardSync({ platform: "instagram" })],
    ["sync de dashboard programado", () => runScheduledDashboardSync()],
  ])("%s guarda los videos nuevos, encola el workflow una vez y no transcribe en el loop", async (_label, run) => {
    await run();

    expect(m.upsertContent).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ externalId: "new-reel" }));
    expectQueued();
    expect(m.transcribe).not.toHaveBeenCalled();
    expect(m.inline).not.toHaveBeenCalled();
    expect(m.release.mock.invocationCallOrder[0]).toBeLessThan(m.start.mock.invocationCallOrder[0]);
  });

  it.each([
    ["no elegible", () => m.eligible.mockResolvedValue(false)],
    ["sin claim", () => m.claim.mockResolvedValue(false)],
    ["con el lock ocupado", () => m.lock.mockResolvedValue(false)],
  ])("no encola si el sync programado se omite (%s)", async (_label, arrange) => {
    arrange();

    await expect(runScheduledDashboardSync()).resolves.toEqual({ status: "skipped" });
    expect(m.start).not.toHaveBeenCalled();
  });

  it("no encola si el sync falla", async () => {
    m.fetchContent.mockRejectedValue(new Error("provider down"));

    await expect(runFullSync({ platform: "instagram" })).rejects.toThrow("No se pudo actualizar ninguna cuenta");
    await expect(runScheduledDashboardSync()).rejects.toThrow("No se pudo actualizar ninguna cuenta");
    expect(m.start).not.toHaveBeenCalled();
  });

  it("no encola sin cuentas con Transcripcion activada", async () => {
    m.hasEnabled.mockResolvedValue(false);

    await runFullSync({ platform: "instagram" });

    expect(m.start).not.toHaveBeenCalled();
  });

  it.each([
    ["start()", () => m.start.mockRejectedValue(new Error("queue down"))],
    ["la consulta de cuentas", () => m.hasEnabled.mockRejectedValue(new Error("db down"))],
  ])("un fallo de %s no hace fallar el sync", async (_label, arrange) => {
    arrange();

    await expect(runFullSync({ platform: "instagram" })).resolves.toMatchObject({ results: [expect.anything()] });
    await expect(runScheduledDashboardSync()).resolves.toMatchObject({ status: "completed" });
  });

  it("en modo inline (CLI) transcribe en el proceso y no usa el workflow", async () => {
    m.inline.mockResolvedValue({ attempted: 1 });

    const result = await runFullSync({ platform: "instagram" }, { transcription: "inline" });

    expect(result).toMatchObject({ transcription: { attempted: 1 } });
    expect(m.start).not.toHaveBeenCalled();
  });

  it("oculta excluidos de YouTube sin borrar historial", async () => {
    const youtube = { ...connection, id: "yt-conn", platform: "youtube" as const, accountExternalId: "UC123" };
    m.list.mockResolvedValue([youtube]);
    m.lookup.mockResolvedValue(youtube);
    m.fetchYouTubeDaily.mockResolvedValue([]);
    m.excludeContent.mockResolvedValue(2);
    m.fetchYouTube.mockResolvedValue({
      items: [],
      excludedVideoIds: ["private-1", "unlisted-1"],
      analytics: { requestedVideoCount: 0, reportedVideoCount: 0, warning: null },
    });

    await runDashboardSync({ platform: "youtube" });

    expect(m.excludeContent).toHaveBeenCalledExactlyOnceWith("youtube", "yt-conn", ["private-1", "unlisted-1"]);
    expect(m.deleteContent).not.toHaveBeenCalled();
  });
});
