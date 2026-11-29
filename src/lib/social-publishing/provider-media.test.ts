import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSignedPayload } from "@/lib/secure";
import { GET, HEAD } from "@/app/api/publish-media/[capability]/route";
import { createTikTokMediaUrl, isTikTokTransferEnabled } from "./provider-media";
import type { PublishJob } from "./types";

const m = vi.hoisted(() => ({ job: vi.fn(), url: vi.fn(), fetch: vi.fn<typeof fetch>() }));
vi.mock("./store", () => ({ getPublishJob: m.job }));
vi.mock("./media", async (load) => ({ ...await load<typeof import("./media")>(), getPublicationMediaUrl: m.url }));

const app = "https://publishing.example.com";
const storage = "https://storage.example.com";
const ownerId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const scriptId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const uploadId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const id = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const objectUrl = `${storage}/storage/v1/object/sign/publication-videos/${scriptId}/${uploadId}.mp4?token=private`;
const standaloneObjectUrl = objectUrl.replace(`/${scriptId}/`, `/standalone/${ownerId}/`);
const job: PublishJob = { ownerId, scriptId, uploadId, id, connectionId: id, platform: "tiktok",
  status: "starting", caption: "Private", version: 1, errorCode: null, providerId: null, remotePostId: null,
  createdAt: "2026-11-23T00:00:00Z", updatedAt: "2026-11-23T00:00:00Z" };
const params = (url: string) => ({ params: Promise.resolve({ capability: url.split("/").at(-1)! }) });
function call(url: string, init?: RequestInit) {
  return (init?.method === "HEAD" ? HEAD : GET)(new Request(url, init), params(url));
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-23T00:00:00Z"));
  vi.stubEnv("APP_URL", app);
  vi.stubEnv("SUPABASE_URL", storage);
  vi.stubEnv("CONNECTION_ENCRYPTION_SECRET", "publication-capability-test");
  vi.stubEnv("CONTENTOS_TIKTOK_PUBLISHING_MEDIA_VERIFIED", "true");
  vi.stubGlobal("fetch", m.fetch);
  m.job.mockResolvedValue(job);
  m.url.mockResolvedValue(objectUrl);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("TikTok job-bound media", () => {
  it("accepts internal URL only with the exact canonical Host", async () => {
    const valid = createTikTokMediaUrl(job);
    const internal = valid.replace(app, "http://0.0.0.0:3000");
    m.fetch.mockResolvedValue(new Response(null, { headers: { "Content-Type": "video/mp4", "Content-Length": "1" } }));
    expect((await call(internal, { method: "HEAD", headers: { host: "publishing.example.com", "x-forwarded-host": "evil.test" } })).status).toBe(200);
    m.job.mockClear();
    expect((await call(internal, { method: "HEAD", headers: { host: "evil.test", "x-forwarded-host": "publishing.example.com" } })).status).toBe(404);
    expect(m.job).not.toHaveBeenCalled();
    expect((await call(`${internal}?x=1`, { method: "HEAD", headers: { host: "publishing.example.com" } })).status).toBe(404);
  });
  it.each(["http://public.example.com", "https://127.0.0.1", "https://localhost", "https://x.internal",
    "https://public.example.com/other", "https://x:y@public.example.com", "https://public.example.com:8443"])(
    "does not enable transfer with noncanonical origin %s", (origin) => {
      vi.stubEnv("APP_URL", origin);
      expect(isTikTokTransferEnabled()).toBe(false);
      expect(() => createTikTokMediaUrl(job)).toThrow();
    },
  );

  function signed(fields: object = {}) {
    const iat = Math.floor(Date.now() / 1000);
    return `${app}/api/publish-media/${createSignedPayload({
      aud: "contentos.tiktok-inbox.media", v: 1, iat, exp: iat + 3600,
      owner: ownerId, script: scriptId, upload: uploadId, origin: app, job: id, ...fields,
    }).replace(".", "~")}`;
  }

  it("rejects disabled, tampered, expired, wrong-origin and wrong-audience capabilities before the DB", async () => {
    const valid = createTikTokMediaUrl(job);
    expect((await call(valid.replace(/~./, "~!"))).status).toBe(404);
    expect((await call(valid.replace(/~[A-Za-z]/, (letter) => letter === "~A" ? "~B" : "~A"))).status).toBe(404);
    expect((await call(valid.replace(app, "https://foreign.example.com"))).status).toBe(404);
    const iat = Math.floor(Date.now() / 1000);
    for (const fields of [{ aud: "oauth-media" }, { extra: true }, { v: 0 }, { iat: iat + 1 }, { exp: iat + 5401 }, { script: undefined }]) {
      expect((await call(signed(fields))).status).toBe(404);
    }
    vi.stubEnv("CONTENTOS_TIKTOK_PUBLISHING_MEDIA_VERIFIED", "false");
    expect((await call(valid)).status).toBe(404);
    vi.stubEnv("CONTENTOS_TIKTOK_PUBLISHING_MEDIA_VERIFIED", "true");
    vi.setSystemTime(Date.now() + 90 * 60 * 1000);
    expect((await call(valid)).status).toBe(404);
    expect(m.job).not.toHaveBeenCalled();
    expect(m.url).not.toHaveBeenCalled();
    expect(m.fetch).not.toHaveBeenCalled();
  });

  it("accepts a preexisting V1 UUID claim and a newly signed null claim only for their own scopes", async () => {
    const standaloneJob = { ...job, scriptId: null };
    const legacyUrl = signed();
    const standaloneUrl = createTikTokMediaUrl(standaloneJob);
    const head = { method: "HEAD" };
    m.fetch.mockImplementation(async () => new Response(null, { headers: { "Content-Type": "video/mp4", "Content-Length": "1" } }));

    expect((await call(legacyUrl, head)).status).toBe(200);
    expect(m.job).toHaveBeenLastCalledWith(ownerId, scriptId, id);
    expect((await call(standaloneUrl, head)).status).toBe(404); // linked job cannot satisfy null
    expect(m.job).toHaveBeenLastCalledWith(ownerId, null, id);
    m.job.mockResolvedValue(standaloneJob);
    expect((await call(legacyUrl, head)).status).toBe(404); // null job cannot satisfy linked UUID
    expect((await call(signed({ script: null, owner: id }), head)).status).toBe(404);
    expect((await call(signed({ script: null, upload: id }), head)).status).toBe(404);
    expect((await call(signed({ script: null, job: ownerId }), head)).status).toBe(404);
    expect(m.fetch).toHaveBeenCalledTimes(1);
    expect((await call(standaloneUrl, head)).status).toBe(503); // linked upstream path rejected
    m.url.mockResolvedValue(standaloneObjectUrl);
    const response = await call(standaloneUrl, head);
    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
    expect(JSON.stringify(Object.fromEntries(response.headers))).not.toMatch(/token=|storage\.example\.com/);
    expect(m.url).toHaveBeenLastCalledWith({ ownerId, scriptId: null }, uploadId);
    expect(m.fetch).toHaveBeenCalledTimes(2);
    expect(m.fetch).toHaveBeenLastCalledWith(standaloneObjectUrl, expect.anything());
  });

  it("checks all bindings and only serves a job still eligible for transfer", async () => {
    const valid = createTikTokMediaUrl(job);
    for (const row of [null, { ...job, ownerId: id }, { ...job, scriptId: id }, { ...job, uploadId: id },
      { ...job, id: ownerId }, { ...job, platform: "instagram" }, { ...job, status: "sent_to_tiktok" }]) {
      m.job.mockResolvedValueOnce(row);
      expect((await call(valid)).status).toBe(404);
    }
    expect(m.job).toHaveBeenCalledWith(ownerId, scriptId, id);
    expect(m.url).not.toHaveBeenCalled();
    expect(m.fetch).not.toHaveBeenCalled();
  });

  it("streams MP4 bytes for a valid single range without forwarding credentials or headers", async () => {
    m.job.mockResolvedValue({ ...job, status: "processing" });
    m.fetch.mockResolvedValueOnce(new Response(new Uint8Array([9, 42]), { status: 206, headers: {
      "Content-Type": "video/mp4", "Content-Length": "2", "Content-Range": "bytes 2-3/10",
      "Accept-Ranges": "bytes", "Set-Cookie": "hidden=1", "X-Vendor": "private",
    } }));
    const response = await call(createTikTokMediaUrl(job), { headers: {
      Range: "bytes=2-3", Cookie: "hidden=2", Authorization: "Bearer hidden", Referer: "https://other.example.com",
    } });
    expect(response.status).toBe(206);
    expect(Object.fromEntries(response.headers)).toEqual({
      "accept-ranges": "bytes", "content-length": "2", "content-range": "bytes 2-3/10", "content-type": "video/mp4",
      "cache-control": "private, no-store", "referrer-policy": "no-referrer", "x-content-type-options": "nosniff",
    });
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(new Uint8Array([9, 42]));
    expect(m.fetch).toHaveBeenCalledExactlyOnceWith(objectUrl, {
      method: "GET", headers: { "Accept-Encoding": "identity", Range: "bytes=2-3" }, redirect: "error", cache: "no-store",
      signal: expect.any(AbortSignal),
    });
  });

  it("serves HEAD without body and rejects invalid ranges, unsafe upstreams and mismatched response metadata", async () => {
    const valid = createTikTokMediaUrl(job);
    expect((await call(valid, { headers: { Range: "bytes=1-2,3-4" } })).status).toBe(416);
    for (const unsafe of ["https://other.example.com", objectUrl.replace(uploadId, id), `${objectUrl}&extra=bad`,
      objectUrl.replace(`/${scriptId}/`, `/standalone/../${scriptId}/`), standaloneObjectUrl]) {
      m.url.mockResolvedValueOnce(unsafe);
      expect((await call(valid)).status).toBe(503);
    }
    expect(m.fetch).not.toHaveBeenCalled();

    m.fetch.mockResolvedValueOnce(new Response(null, { headers: { "Content-Type": "video/mp4", "Content-Length": "50" } }));
    const response = await call(valid, { method: "HEAD" });
    expect(response.status).toBe(200);
    expect(response.body).toBeNull();
    expect(m.fetch.mock.calls[0][1]?.method).toBe("HEAD");

    for (const headers of [
      { "Content-Type": "text/html", "Content-Length": "2" },
      { "Content-Type": "video/mp4", "Content-Length": "52428801" },
      { "Content-Type": "video/mp4", "Content-Length": "2", "Content-Range": "bytes 3-4/10" },
    ]) {
      m.fetch.mockResolvedValueOnce(new Response("x", { status: headers["Content-Range"] ? 206 : 200,
        headers: headers as Record<string, string> }));
      expect((await call(valid, { headers: { Range: "bytes=2-3" } })).status).toBe(503);
    }
    m.fetch.mockResolvedValueOnce(Response.redirect("https://other.example.com"));
    const redirect = await call(valid);
    expect(redirect.status).toBe(503);
    expect(redirect.headers.get("location")).toBeNull();
  });

  it("cuts off streams that violate the declared object length", async () => {
    m.fetch.mockResolvedValueOnce(new Response(new Uint8Array([1, 2, 3]), {
      headers: { "Content-Type": "video/mp4", "Content-Length": "2" },
    }));
    const response = await call(createTikTokMediaUrl(job));
    await expect(response.arrayBuffer()).rejects.toThrow("Invalid video length");
  });
});
