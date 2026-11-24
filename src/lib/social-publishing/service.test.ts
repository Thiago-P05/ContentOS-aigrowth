import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SecurityError } from "@/lib/security-error";
import { PublicationProviderError } from "./providers";
import { PUBLICATION_REFRESH_INTERVAL_MS, refreshPublication, startPublication } from "./service";
import type { MutationReceipt } from "./store";
import type { PublishJob, PublishJobPatch, ReservePublishJobInput } from "./types";

const m = vi.hoisted(() => ({
  active: vi.fn(), connection: vi.fn(), media: vi.fn(), find: vi.fn(),
  get: vi.fn(), reserve: vi.fn(), update: vi.fn(), complete: vi.fn(),
  igStart: vi.fn(), igStatus: vi.fn(), igPublish: vi.fn(), ttStart: vi.fn(), ttStatus: vi.fn(),
}));
vi.mock("@/lib/oauth", () => ({ hasPublishingScope: (_: string, scopes: string[]) => scopes.includes("publish") }));
vi.mock("@/lib/supabase/repository", () => ({ getActivePlatformConnections: m.active }));
vi.mock("./authorization", () => ({ getPublishingConnection: m.connection }));
vi.mock("./media", async (load) => ({ ...await load<typeof import("./media")>(), getPublicationMediaUrl: m.media }));
vi.mock("./store", () => ({
  findPublishJobForUpload: m.find, getPublishJob: m.get, reservePublishJob: m.reserve, updatePublishJob: m.update,
  completePublishReceipt: m.complete,
}));
vi.mock("./providers", async (load) => ({
  ...await load<typeof import("./providers")>(),
  startInstagram: m.igStart, getInstagramStatus: m.igStatus, publishInstagram: m.igPublish,
  startTikTokInbox: m.ttStart, getTikTokInboxStatus: m.ttStatus,
}));

const ownerId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const scriptId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const connectionId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const uploadId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const id = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const request = { ownerId, scriptId, connectionId, uploadId, caption: "Descripción", confirmed: true as const };
const storage = `https://file.example.com/storage/v1/object/sign/publication-videos/${scriptId}/${uploadId}.mp4?token=private`;
const now = () => new Date().toISOString();
let row: PublishJob | null;

function compareAndSwap(job: PublishJob, patch: PublishJobPatch) {
  if (!row || job.version !== row.version || job.id !== row.id ||
      job.ownerId !== row.ownerId || job.scriptId !== row.scriptId) return null;
  row = { ...row, ...patch, version: job.version + 1, updatedAt: now() };
  return row;
}

// Mock the atomic database boundary; it sees the row at execution, not at dispatch.
function completeAgainstCurrent(job: PublishJob, receipt: MutationReceipt) {
  const current = row;
  if (!current || current.id !== job.id || current.ownerId !== job.ownerId || current.scriptId !== job.scriptId ||
      current.connectionId !== job.connectionId || current.uploadId !== job.uploadId || current.platform !== job.platform ||
      current.remotePostId !== null) return null;
  if (receipt.kind === "init") {
    if (current.providerId !== null || !(current.status === "starting" ||
        (current.status === "uncertain" && current.errorCode === "provider_result_unknown"))) return null;
    return compareAndSwap(current, { status: "processing", providerId: receipt.providerId, errorCode: null });
  }
  if (current.platform !== "instagram" || current.providerId !== receipt.containerId ||
      !["publishing", "uncertain", "published"].includes(current.status)) return null;
  return compareAndSwap(current, { status: "published", remotePostId: receipt.remotePostId, errorCode: null });
}

function pause() {
  let reached!: () => void;
  let resume!: () => void;
  const entered = new Promise<void>((resolve) => { reached = resolve; });
  const wait = new Promise<void>((resolve) => { resume = resolve; });
  return { entered, resume, hold: () => { reached(); return wait; } };
}

function account(platform: PublishJob["platform"], scopes = ["publish"]) {
  m.active.mockResolvedValue([{ id: connectionId, accountExternalId: "1234", platform, status: "active", scopes }]);
  m.connection.mockResolvedValue({ id: connectionId, accountExternalId: "1234", platform, accessToken: "private" });
}

function passCooldown() {
  vi.setSystemTime(Date.now() + PUBLICATION_REFRESH_INTERVAL_MS + 1);
}

const refresh = () => refreshPublication(ownerId, scriptId, id);

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-23T00:00:00Z"));
  vi.stubEnv("APP_URL", "https://publisher.example.com");
  vi.stubEnv("CONTENTOS_TIKTOK_PUBLISHING_MEDIA_VERIFIED", "false");
  vi.stubEnv("CONNECTION_ENCRYPTION_SECRET", "publishing-test-secret");
  vi.stubEnv("SUPABASE_URL", "https://file.example.com");
  row = null;
  m.media.mockResolvedValue(storage);
  m.find.mockImplementation(async (owner, script, connection, upload) =>
    row?.ownerId === owner && row?.scriptId === script && row?.connectionId === connection && row?.uploadId === upload ? row : null);
  m.get.mockImplementation(async (owner, script, jobId) =>
    row?.ownerId === owner && row?.scriptId === script && row?.id === jobId ? row : null);
  m.reserve.mockImplementation(async (input: ReservePublishJobInput) => {
    if (row) return { job: row, created: false };
    row = { ...input, id, version: 0, createdAt: now(), updatedAt: now(), status: "starting",
      errorCode: null, remotePostId: null, providerId: null };
    return { job: row, created: true };
  });
  m.update.mockImplementation(async (job: PublishJob, patch: PublishJobPatch) => compareAndSwap(job, patch));
  m.complete.mockImplementation(async (job: PublishJob, receipt: MutationReceipt) => completeAgainstCurrent(job, receipt));
  m.igStart.mockResolvedValue("3456");
  m.igPublish.mockResolvedValue("7890");
  m.ttStart.mockResolvedValue("v_inbox_url~v2.123");
  account("instagram");
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("publication state machine", () => {
  it("only reserves/starts once and never overwrites the winner's caption", async () => {
    const [a, b] = await Promise.all([
      startPublication(request), startPublication({ ...request, caption: "replay" }),
    ]);
    expect([a.created, b.created]).toEqual([true, false]);
    expect(b.job.caption).toBe(request.caption);
    expect(m.reserve).toHaveBeenCalledTimes(2);
    expect(m.find).toHaveBeenNthCalledWith(1, ownerId, scriptId, connectionId, uploadId);
    expect(m.connection).toHaveBeenCalledTimes(1);
    expect(m.igStart).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: connectionId }), storage, request.caption);
    expect(a.job.status).toBe("processing");
    expect((await startPublication(request)).created).toBe(false);
    expect(m.reserve).toHaveBeenCalledTimes(2);
  });

  it("runs the same confirmed Instagram start/replay and refresh CAS for a standalone reservation", async () => {
    const standalone = { ...request, scriptId: null };
    const standaloneStorage = storage.replace(`/${scriptId}/`, `/standalone/${ownerId}/`);
    m.media.mockResolvedValue(standaloneStorage);
    const [a, b] = await Promise.all([
      startPublication(standalone), startPublication({ ...standalone, caption: "changed on replay" }),
    ]);
    expect([a.created, b.created]).toEqual([true, false]);
    expect(b.job).toMatchObject({ id, scriptId: null, ownerId, caption: request.caption });
    expect(a.job).toMatchObject({ scriptId: null, status: "processing", version: 2 });
    expect(m.find).toHaveBeenNthCalledWith(1, ownerId, null, connectionId, uploadId);
    expect(m.media).toHaveBeenCalledWith({ ownerId, scriptId: null }, uploadId);
    expect(m.igStart).toHaveBeenCalledExactlyOnceWith(expect.anything(), standaloneStorage, request.caption);

    passCooldown();
    await expect(refreshPublication(ownerId, scriptId, id)).rejects.toMatchObject({ status: 404 });
    await expect(refreshPublication(connectionId, null, id)).rejects.toMatchObject({ status: 404 });
    expect(m.igStatus).not.toHaveBeenCalled();
    expect(m.igPublish).not.toHaveBeenCalled();
    m.igStatus.mockResolvedValue("FINISHED");
    const refreshStandalone = () => refreshPublication(ownerId, null, id);
    await Promise.all([refreshStandalone(), refreshStandalone()]);
    await expect(refreshStandalone()).resolves.toMatchObject({
      id, ownerId, scriptId: null, status: "published", remotePostId: "7890", version: 5,
    });
    expect(m.igPublish).toHaveBeenCalledExactlyOnceWith(expect.anything(), "3456");
    expect(m.complete).toHaveBeenLastCalledWith(expect.objectContaining({ ownerId, scriptId: null }),
      { kind: "publish", containerId: "3456", remotePostId: "7890" });
  });

  it("validates the grant and TikTok opt-in before reserving", async () => {
    account("instagram", []);
    await expect(startPublication(request)).rejects.toMatchObject({ status: 409 });
    account("tiktok");
    await expect(startPublication(request)).rejects.toMatchObject({ status: 503 });
    expect(m.reserve).not.toHaveBeenCalled();
    expect(m.connection).not.toHaveBeenCalled();
    expect(m.igStart).not.toHaveBeenCalled();
    expect(m.ttStart).not.toHaveBeenCalled();
  });

  it("does not send when the winning reservation's actual credentials are unavailable", async () => {
    m.connection.mockRejectedValue(new SecurityError(409, "Reconnect"));
    await expect(startPublication(request)).rejects.toMatchObject({ status: 409 });
    expect(row).toMatchObject({ status: "failed", errorCode: "connection_unavailable" });
    expect(m.igStart).not.toHaveBeenCalled();
  });

  it("gates provider requests and publishes a FINISHED Instagram container exactly once after the CAS", async () => {
    await startPublication(request);
    expect((await refresh()).status).toBe("processing");
    expect(m.igStatus).not.toHaveBeenCalled();
    passCooldown();
    m.igStatus.mockResolvedValueOnce("IN_PROGRESS").mockResolvedValueOnce("FINISHED");
    expect((await refresh()).status).toBe("processing");
    expect(m.igPublish).not.toHaveBeenCalled();
    passCooldown();
    m.igPublish.mockImplementationOnce(async () => {
      expect(row?.status).toBe("publishing");
      return "7890";
    });
    await Promise.all([refresh(), refresh()]);
    expect(m.igStatus).toHaveBeenCalledTimes(2);
    expect(m.igPublish).toHaveBeenCalledExactlyOnceWith(expect.anything(), "3456");
    expect(await refresh()).toMatchObject({ status: "published", remotePostId: "7890" });
  });

  it("never restarts a stale reservation without a known provider id", async () => {
    const { confirmed: _, ...input } = request;
    expect(_).toBe(true);
    await m.reserve({ ...input, platform: "instagram" });
    passCooldown();
    expect(await refresh()).toMatchObject({ status: "uncertain", errorCode: "provider_result_unknown" });
    await startPublication(request);
    await refresh();
    expect(m.igStart).not.toHaveBeenCalled();
    expect(m.igPublish).not.toHaveBeenCalled();
  });

  it("leaves a failed network start uncertain, without issuing another init on refresh or replay", async () => {
    m.igStart.mockRejectedValueOnce(new PublicationProviderError("provider_unavailable", true));
    const { job } = await startPublication(request);
    expect(job).toMatchObject({ status: "uncertain", errorCode: "provider_unavailable", providerId: null });
    passCooldown();
    expect((await refresh()).status).toBe("uncertain");
    expect((await startPublication(request)).created).toBe(false);
    expect(m.igStart).toHaveBeenCalledTimes(1);
    expect(m.igStatus).not.toHaveBeenCalled();
  });

  it("revalidates IG credentials after FINISHED and stops if the account was disconnected", async () => {
    await startPublication(request);
    passCooldown();
    m.igStatus.mockImplementationOnce(async () => {
      m.connection.mockRejectedValueOnce(new SecurityError(409, "Reconnect"));
      return "FINISHED";
    });
    await expect(refresh()).rejects.toMatchObject({ status: 409 });
    expect(row).toMatchObject({ status: "processing" });
    expect(m.igPublish).not.toHaveBeenCalled();
  });

  it("reconciles a lost Instagram publish receipt only from PUBLISHED, not FINISHED", async () => {
    await startPublication(request);
    passCooldown();
    m.igStatus.mockResolvedValue("FINISHED");
    m.igPublish.mockRejectedValueOnce(new PublicationProviderError("provider_timeout", true));
    expect(await refresh()).toMatchObject({ status: "uncertain", providerId: "3456", errorCode: "provider_timeout" });
    passCooldown();
    expect((await refresh()).status).toBe("uncertain");
    expect(m.igPublish).toHaveBeenCalledTimes(1);
    passCooldown();
    m.igStatus.mockResolvedValue("PUBLISHED");
    expect(await refresh()).toMatchObject({ status: "published", remotePostId: null, errorCode: null });
    expect(m.igPublish).toHaveBeenCalledTimes(1);
  });

  it("distinguishes TikTok inbox delivery from a post, with no caption in transfer", async () => {
    vi.stubEnv("CONTENTOS_TIKTOK_PUBLISHING_MEDIA_VERIFIED", "true");
    account("tiktok");
    await startPublication(request);
    expect(m.ttStart).toHaveBeenCalledExactlyOnceWith(expect.anything(), expect.stringMatching(/^https:\/\/publisher\.example\.com\/api\/publish-media\//));
    passCooldown();
    m.ttStatus.mockResolvedValueOnce({ status: "sent_to_tiktok" }).mockResolvedValueOnce({ status: "processing" })
      .mockResolvedValueOnce({ status: "published", remotePostId: null });
    expect(await refresh()).toMatchObject({ status: "sent_to_tiktok", remotePostId: null });
    passCooldown();
    expect((await refresh()).status).toBe("sent_to_tiktok");
    passCooldown();
    expect((await refresh()).status).toBe("published");
    expect(m.igPublish).not.toHaveBeenCalled();
  });

  it("does not refresh a linked job from another owner, script or standalone scope", async () => {
    await startPublication(request);
    passCooldown();
    await expect(refreshPublication(id, scriptId, id)).rejects.toMatchObject({ status: 404 });
    await expect(refreshPublication(ownerId, id, id)).rejects.toMatchObject({ status: 404 });
    await expect(refreshPublication(ownerId, null, id)).rejects.toMatchObject({ status: 404 });
    expect(m.igStatus).not.toHaveBeenCalled();
  });
});

describe("mutation receipts after an expired lease", () => {
  it.each([
    ["instagram", "refresh"], ["instagram", "receipt"], ["tiktok", "refresh"], ["tiktok", "receipt"],
  ] as const)("preserves the %s init receipt when %s wins the first CAS", async (platform, winner) => {
    vi.stubEnv("CONTENTOS_TIKTOK_PUBLISHING_MEDIA_VERIFIED", "true");
    account(platform);
    const provider = platform === "instagram" ? m.igStart : m.ttStart;
    const providerId = platform === "instagram" ? "3456" : "v_inbox_url~v2.123";
    const barrier = pause();
    const providerResponse = pause();
    if (winner === "receipt") provider.mockImplementationOnce(async () => {
      await providerResponse.hold();
      return providerId;
    });
    if (winner === "refresh") m.complete.mockImplementationOnce(async (job: PublishJob, receipt: MutationReceipt) => {
      await barrier.hold();
      return completeAgainstCurrent(job, receipt);
    });
    m.update.mockImplementation(async (job: PublishJob, patch: PublishJobPatch) => {
      if (winner === "receipt" && patch.status === "uncertain") await barrier.hold();
      return compareAndSwap(job, patch);
    });

    const starting = startPublication(request);
    if (winner === "refresh") {
      await barrier.entered;
      passCooldown();
      expect(await refresh()).toMatchObject({ status: "uncertain", version: 2, providerId: null });
      barrier.resume();
      expect((await starting).job).toMatchObject({ status: "processing", version: 3, providerId, errorCode: null });
    } else {
      await providerResponse.entered;
      passCooldown();
      const checking = refresh();
      await barrier.entered;
      providerResponse.resume();
      expect((await starting).job).toMatchObject({ status: "processing", version: 2, providerId });
      barrier.resume();
      expect(await checking).toMatchObject({ status: "processing", version: 2, providerId });
    }
    expect((await startPublication(request)).created).toBe(false);
    expect(m.complete).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ version: 1 }), { kind: "init", providerId });
    expect(provider).toHaveBeenCalledTimes(1);
  });

  it.each(["status", "receipt"])("preserves the media_publish ID when %s confirms publication first", async (winner) => {
    await startPublication(request);
    passCooldown();
    const firstReceipt = pause();
    const statusRead = pause();
    m.complete.mockImplementationOnce(async (job: PublishJob, receipt: MutationReceipt) => {
      await firstReceipt.hold();
      return completeAgainstCurrent(job, receipt);
    });
    m.igStatus.mockResolvedValueOnce("FINISHED").mockImplementationOnce(async () => {
      await statusRead.hold();
      return "PUBLISHED";
    });

    const publishing = refresh();
    await firstReceipt.entered;
    passCooldown();
    const checking = refresh();
    await statusRead.entered;
    expect(row).toMatchObject({ status: "uncertain", version: 5 });

    if (winner === "status") {
      statusRead.resume();
      expect(await checking).toMatchObject({ status: "published", remotePostId: null, version: 6 });
      firstReceipt.resume();
      expect(await publishing).toMatchObject({ status: "published", remotePostId: "7890", version: 7 });
    } else {
      firstReceipt.resume();
      expect(await publishing).toMatchObject({ status: "published", remotePostId: "7890", version: 6 });
      statusRead.resume();
      expect(await checking).toMatchObject({ status: "published", remotePostId: "7890", version: 6 });
    }
    expect(m.igPublish).toHaveBeenCalledExactlyOnceWith(expect.anything(), "3456");
    expect(await refresh()).toMatchObject({ status: "published", remotePostId: "7890", errorCode: null });
  });

  it("keeps the original receipt after uncertain, status read error, and later PUBLISHED all win writes", async () => {
    await startPublication(request);
    m.complete.mockClear();
    passCooldown();
    const receiptWrite = pause();
    const failedRead = pause();
    m.complete.mockImplementationOnce(async (job: PublishJob, receipt: MutationReceipt) => {
      await receiptWrite.hold();
      return completeAgainstCurrent(job, receipt);
    });
    m.igStatus.mockResolvedValueOnce("FINISHED").mockImplementationOnce(async () => {
      await failedRead.hold();
      throw new PublicationProviderError("provider_unavailable", true);
    }).mockResolvedValueOnce("PUBLISHED");

    const publishing = refresh();
    await receiptWrite.entered; // Provider already returned ID; delay receipt commit.
    passCooldown();
    const checking = refresh();
    await failedRead.entered;
    expect(row).toMatchObject({ status: "uncertain", version: 5 });
    failedRead.resume();
    expect(await checking).toMatchObject({ status: "uncertain", errorCode: "provider_unavailable", version: 6 });
    passCooldown();
    expect(await refresh()).toMatchObject({ status: "published", remotePostId: null, version: 8 });

    receiptWrite.resume();
    expect(await publishing).toMatchObject({ status: "published", remotePostId: "7890", errorCode: null, version: 9 });
    expect(m.complete).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ version: 4 }), {
      kind: "publish", containerId: "3456", remotePostId: "7890",
    });
    expect(m.igPublish).toHaveBeenCalledExactlyOnceWith(expect.anything(), "3456");
  });

  it("surfaces a receipt-store failure without replaying the provider mutation", async () => {
    m.complete.mockRejectedValueOnce(new Error("Unable to complete publication receipt"));
    await expect(startPublication(request)).rejects.toThrow("Unable to complete publication receipt");
    passCooldown();
    expect(await refresh()).toMatchObject({ status: "uncertain", providerId: null });
    expect((await startPublication(request)).created).toBe(false);
    expect(m.complete).toHaveBeenCalledTimes(1);
    expect(m.igStart).toHaveBeenCalledTimes(1);
  });

  it.each<Partial<PublishJob>>([
    { status: "failed", errorCode: "provider_rejected" },
    { status: "published", remotePostId: "9999" },
    { providerId: "9999" },
    { connectionId: uploadId },
    { platform: "tiktok" },
    { uploadId: connectionId },
  ])("does not overwrite an incompatible current publish job (%j)", async (changed) => {
    await startPublication(request);
    passCooldown();
    m.igStatus.mockResolvedValue("FINISHED");
    m.igPublish.mockImplementationOnce(async () => {
      row = { ...row!, ...changed, version: 5 };
      return "7890";
    });
    expect(await refresh()).toMatchObject({ ...changed, version: 5 });
    expect(m.igPublish).toHaveBeenCalledTimes(1);
  });

  it.each<Partial<PublishJob>>([
    { status: "failed", errorCode: "provider_rejected" },
    { status: "processing", providerId: "9999" },
    { status: "uncertain", errorCode: "provider_timeout" },
    { connectionId: uploadId },
    { platform: "tiktok" },
    { uploadId: connectionId },
  ])("does not attach an init receipt to an incompatible current job (%j)", async (changed) => {
    m.igStart.mockImplementationOnce(async () => {
      row = { ...row!, ...changed, version: 2 };
      return "3456";
    });
    expect((await startPublication(request)).job).toMatchObject({ ...changed, version: 2 });
    expect(m.igStart).toHaveBeenCalledTimes(1);
  });
});
