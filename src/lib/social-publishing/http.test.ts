import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "@/app/api/scripts/[id]/publications/route";
import { POST as UPLOAD } from "@/app/api/scripts/[id]/publications/upload/route";
import { POST as REFRESH } from "@/app/api/scripts/[id]/publications/[jobId]/refresh/route";
import { SecurityError } from "@/lib/security-error";
import type { PublishJob } from "./types";

const m = vi.hoisted(() => ({
  user: vi.fn(), scope: vi.fn(), script: vi.fn(), list: vi.fn(), upload: vi.fn(), start: vi.fn(), refresh: vi.fn(),
  fetch: vi.fn<typeof fetch>(),
}));
vi.mock("@/lib/server-auth", () => ({ requireAllowedUser: m.user }));
vi.mock("@/lib/workspace-auth", () => ({ requireWorkspaceUser: vi.fn() }));
vi.mock("@/lib/supabase/repository", () => ({ getContentScript: m.script }));
vi.mock("./authorization", () => ({ assertLegacyPublishingScope: m.scope }));
vi.mock("./store", () => ({ listPublishJobs: m.list }));
vi.mock("./service", async (load) => ({
  ...await load<typeof import("./service")>(), startPublication: m.start, refreshPublication: m.refresh,
}));
vi.mock("./media", async (load) => ({ ...await load<typeof import("./media")>(), createPublicationUpload: m.upload }));

const app = "https://pub.example.com";
const storage = "https://storage.example.com";
const ownerId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const scriptId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const uploadId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const connectionId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const id = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const basePath = `/api/scripts/${scriptId}/publications`;
const context = { params: Promise.resolve({ id: scriptId }) };
const refreshContext = { params: Promise.resolve({ id: scriptId, jobId: id }) };
const job: PublishJob = { id, ownerId, scriptId, uploadId, connectionId, platform: "instagram", caption: "Hola 🎬",
  status: "processing", providerId: "hidden-container", version: 2, remotePostId: null, errorCode: null,
  createdAt: "2026-11-23T00:00:00Z", updatedAt: "2026-11-23T00:00:01Z" };
const dto = { id, connectionId, platform: job.platform, caption: job.caption, status: job.status,
  remotePostId: null, errorCode: null, updatedAt: job.updatedAt, createdAt: job.createdAt, version: 2 };
const input = { uploadId, connectionId, caption: job.caption, confirmed: true };

function post(suffix = "", body?: unknown, origin: string | null = app) {
  return new Request(`${app}${basePath}${suffix}`, {
    method: "POST",
    headers: { ...(origin ? { Origin: origin } : {}), ...(body !== undefined ? { "Content-Type": "application/json" } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("APP_URL", app);
  vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://redis.example.com");
  vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "fake-server-token");
  vi.stubEnv("CONTENTOS_TIKTOK_PUBLISHING_MEDIA_VERIFIED", "false");
  vi.stubEnv("SUPABASE_URL", storage);
  vi.stubGlobal("fetch", m.fetch);
  m.user.mockResolvedValue({ id: ownerId, email: "user@example.com" });
  m.fetch.mockImplementation(async () => Response.json([{ result: 1 }, { result: 1 }]));
  m.script.mockResolvedValue({ id: scriptId, body: "Unrelated editorial data" });
  m.list.mockResolvedValue([job]);
  m.upload.mockImplementation(async (script: string, upload: string) => ({
    signedUrl: `${storage}/storage/v1/object/upload/sign/publication-videos/${script}/${upload}.mp4?token=signed`,
    token: "not echoed separately",
  }));
  m.start.mockResolvedValue({ job, created: true });
  m.refresh.mockResolvedValue(job);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("private script publication routes", () => {
  it("GET returns only persisted public fields, without requiring an Origin on a browser GET", async () => {
    const response = await GET(new Request(`${app}${basePath}`), context);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ jobs: [dto], tiktokTransferEnabled: false });
    expect(m.scope).toHaveBeenCalledWith(ownerId);
    expect(m.script).toHaveBeenCalledWith(scriptId);
    expect(m.list).toHaveBeenCalledExactlyOnceWith(ownerId, scriptId);
    expect(m.start).not.toHaveBeenCalled();
    expect(m.refresh).not.toHaveBeenCalled();
    expect(m.upload).not.toHaveBeenCalled();
    expect(m.fetch).toHaveBeenCalledExactlyOnceWith("https://redis.example.com/pipeline", expect.anything());
    const foreign = await GET(new Request(`${app}${basePath}`, { headers: { Origin: "https://foreign.example.com" } }), context);
    expect(foreign.status).toBe(403);
    expect(m.list).toHaveBeenCalledTimes(1);
  });

  it("refuses no-origin and foreign-origin mutations, including refresh and upload", async () => {
    for (const origin of [null, "https://foreign.example.com"]) {
      for (const response of [
        await POST(post("", input, origin), context),
        await UPLOAD(post("/upload", undefined, origin), context),
        await REFRESH(post(`/${id}/refresh`, undefined, origin), refreshContext),
      ]) {
        expect(response.status).toBe(403);
        expect(response.headers.get("cache-control")).toBe("private, no-store");
      }
    }
    expect(m.scope).not.toHaveBeenCalled();
    expect(m.upload).not.toHaveBeenCalled();
    expect(m.start).not.toHaveBeenCalled();
    expect(m.refresh).not.toHaveBeenCalled();
  });

  it("checks allowlisted scope, current script and lookup for refresh", async () => {
    m.scope.mockRejectedValueOnce(new SecurityError(403, "No disponible en este espacio"));
    expect((await GET(new Request(`${app}${basePath}`), context)).status).toBe(403);
    expect(m.script).not.toHaveBeenCalled();
    m.script.mockResolvedValueOnce(null);
    expect((await UPLOAD(post("/upload"), context)).status).toBe(404);
    expect(m.upload).not.toHaveBeenCalled();
    m.refresh.mockRejectedValueOnce(new SecurityError(404, "Publicación no encontrada"));
    expect((await REFRESH(post(`/${id}/refresh`), refreshContext)).status).toBe(404);
    expect(m.refresh).toHaveBeenLastCalledWith(ownerId, scriptId, id);
    m.refresh.mockResolvedValueOnce({ ...job, status: "published", remotePostId: "12345", version: 7 });
    const refreshed = await REFRESH(post(`/${id}/refresh`), refreshContext);
    expect(refreshed.status).toBe(200);
    expect(await refreshed.json()).toEqual({ job: { ...dto, status: "published", remotePostId: "12345", version: 7 } });
  });

  it("signs a server-generated UUID without uploading binary to the app", async () => {
    const response = await UPLOAD(post("/upload", { size: 32, mime: "video/mp4" }), context);
    expect(response.status).toBe(200);
    const data = await response.json();
    expect(data).toEqual({ uploadId: expect.stringMatching(/^[a-f0-9-]{36}$/),
      signedUrl: `${storage}/storage/v1/object/upload/sign/publication-videos/${scriptId}/${data.uploadId}.mp4?token=signed` });
    expect(m.upload).toHaveBeenLastCalledWith(scriptId, data.uploadId);
    expect((await UPLOAD(post("/upload"), context)).status).toBe(200);
    expect((await UPLOAD(post("/upload", { size: 32, mime: "text/html" }), context)).status).toBe(400);
    expect((await UPLOAD(new Request(`${app}${basePath}/upload`, {
      method: "POST", headers: { Origin: app, "Content-Type": "video/mp4" }, body: "not JSON",
    }), context)).status).toBe(400);
    expect(m.upload).toHaveBeenCalledTimes(2);
  });

  it("strictly bounds publish input and distinguishes accepted creation from replay", async () => {
    for (const bad of [{ ...input, confirmed: false }, { ...input, platform: "instagram" }, { ...input, uploadId: "not-uuid" },
      { ...input, caption: "a".repeat(2201) }, { ...input, caption: "x\u0000" }, { ...input, caption: "x\uD800" },
      { ...input, extra: "a".repeat(13 * 1024) }]) {
      expect((await POST(post("", bad), context)).status).toBe(400);
    }
    expect(m.start).not.toHaveBeenCalled();
    const accepted = await POST(post("", input), context);
    expect(accepted.status).toBe(202);
    expect(await accepted.json()).toEqual({ job: dto });
    expect(m.start).toHaveBeenCalledExactlyOnceWith({ ...input, ownerId, scriptId });
    m.start.mockResolvedValueOnce({ job: { ...job, version: 5 }, created: false });
    const replay = await POST(post("", input), context);
    expect(replay.status).toBe(200);
    expect(await replay.json()).toEqual({ job: { ...dto, version: 5 } });
    expect((await POST(post("", { ...input, caption: "🎬".repeat(2200) }), context)).status).toBe(202);
    expect((await POST(post("", { ...input, caption: "🎬".repeat(2201) }), context)).status).toBe(400);
  });

  it("sanitizes unexpected failures and preserves no-store", async () => {
    m.start.mockRejectedValueOnce(new Error("secret token at https://vendor.example.com"));
    const response = await POST(post("", input), context);
    expect(response.status).toBe(503);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ error: "La publicación no está disponible en este momento." });
  });
});
