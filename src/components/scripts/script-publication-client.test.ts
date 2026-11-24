import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  PUBLICATION_TIMEOUTS_MS,
  PublicationAbortError,
  PublicationRequestError,
  createPublicationApi,
  type PublicationFetch,
} from "./script-publication-client";

const SCRIPT = "11111111-1111-4111-8111-111111111111";
const UPLOAD_ID = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
const SIGNED = "https://project.supabase.co/storage/v1/object/upload/sign/private/path.mp4?token=SECRET-TOKEN";
const stamp = "2026-11-23T10:00:00.000Z";
const jobBody = { id: "job-1", connectionId: "c1", platform: "instagram", caption: "Hola", status: "processing", remotePostId: null, errorCode: null, updatedAt: stamp, createdAt: stamp, version: 2 };

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function setup(handler: (url: string, init: RequestInit) => Response | Promise<Response>, scriptId: string | null = SCRIPT) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const fetcher: PublicationFetch = async (url, init) => { calls.push({ url, init }); return handler(url, init); };
  return { api: createPublicationApi(scriptId, fetcher), calls, signal: new AbortController().signal };
}

async function rejection(promise: Promise<unknown>) {
  return promise.then(() => { throw new Error("expected a rejection"); }, (error: unknown) => error);
}

describe("publication API client", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it.each([
    [SCRIPT, `/api/scripts/${SCRIPT}/publications`],
    [null, "/api/publications"],
  ] as const)("routes all requests for scope %s without adding scope fields to the payload", async (scriptId, base) => {
    const { api, calls, signal } = setup((url, init) => {
      if (init.method === "GET") return json({ jobs: [jobBody], tiktokTransferEnabled: true });
      if (url.endsWith("/upload")) return json({ uploadId: UPLOAD_ID, signedUrl: SIGNED });
      return json({ job: jobBody });
    }, scriptId);
    await api.list(signal);
    await api.requestUpload(12, signal);
    await api.start({ connectionId: "c1", uploadId: UPLOAD_ID, caption: "Hola" }, signal);
    await api.refresh(jobBody.id, signal);

    expect(calls.map(({ url, init }) => [init.method, url, init.body && JSON.parse(String(init.body))])).toEqual([
      ["GET", base, undefined],
      ["POST", `${base}/upload`, { size: 12, mime: "video/mp4" }],
      ["POST", base, { connectionId: "c1", uploadId: UPLOAD_ID, caption: "Hola", confirmed: true }],
      ["POST", `${base}/${jobBody.id}/refresh`, undefined],
    ]);
  });

  it("lists jobs with a same-origin GET and no body", async () => {
    const { api, calls, signal } = setup(() => json({ jobs: [jobBody], tiktokTransferEnabled: true }));
    const result = await api.list(signal);
    expect(result.tiktokTransferEnabled).toBe(true);
    expect(result.jobs.map((job) => job.id)).toEqual(["job-1"]);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(`/api/scripts/${SCRIPT}/publications`);
    expect(calls[0].init).toMatchObject({ method: "GET", credentials: "same-origin", cache: "no-store" });
    expect(calls[0].init.body).toBeUndefined();
  });

  it("asks for a signed upload with exactly the size and the MP4 type", async () => {
    const { api, calls, signal } = setup(() => json({ uploadId: UPLOAD_ID, signedUrl: SIGNED }));
    expect(await api.requestUpload(1234, signal)).toEqual({ uploadId: UPLOAD_ID, signedUrl: SIGNED });
    expect(calls[0].url).toBe(`/api/scripts/${SCRIPT}/publications/upload`);
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ size: 1234, mime: "video/mp4" });
    expect(calls[0].init.headers).toEqual({ "Content-Type": "application/json" });
  });

  it("uploads straight to Storage without cookies, referrer or redirects, with only the MP4 content type", async () => {
    const { api, calls, signal } = setup(() => new Response(null, { status: 200 }));
    const file = new Blob([new Uint8Array(8)], { type: "video/mp4" });
    await api.putVideo(SIGNED, file, signal);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(SIGNED);
    expect(calls[0].init).toMatchObject({
      method: "PUT", body: file, headers: { "Content-Type": "video/mp4" },
      credentials: "omit", redirect: "error", referrerPolicy: "no-referrer", mode: "cors", cache: "no-store",
    });
    expect(Object.keys(calls[0].init.headers as Record<string, string>)).toEqual(["Content-Type"]);
  });

  it("never leaks the signed URL into an error, whether the upload is refused or the network fails", async () => {
    for (const handler of [
      () => new Response("denied " + SIGNED, { status: 403 }),
      () => { throw new TypeError(`Failed to fetch ${SIGNED}`); },
    ]) {
      const { api, signal } = setup(handler);
      const error = await rejection(api.putVideo(SIGNED, new Blob(["x"]), signal));
      expect(error).toBeInstanceOf(PublicationRequestError);
      expect((error as PublicationRequestError).kind).toBe("definitive");
      expect(JSON.stringify([(error as Error).message, (error as Error).stack?.includes("SECRET-TOKEN")])).not.toContain("SECRET-TOKEN");
      expect((error as Error).message).not.toContain("supabase");
    }
  });

  it("starts with the confirmed flag and exactly the contract fields; 202 means created, 200 means it already existed", async () => {
    for (const [status, created] of [[202, true], [200, false]] as const) {
      const { api, calls, signal } = setup(() => json({ job: jobBody }, status));
      const result = await api.start({ connectionId: "c1", uploadId: UPLOAD_ID, caption: "Hola" }, signal);
      expect(result.created).toBe(created);
      expect(result.job.id).toBe("job-1");
      expect(JSON.parse(String(calls[0].init.body))).toEqual({ connectionId: "c1", uploadId: UPLOAD_ID, caption: "Hola", confirmed: true });
      expect(calls[0].init).toMatchObject({ method: "POST", credentials: "same-origin" });
    }
  });

  it("treats a definitive 4xx as a failure that did nothing, and shows the server's public message", async () => {
    for (const status of [400, 403, 404, 409, 429]) {
      const { api, signal } = setup(() => json({ error: "Reconecta la cuenta para publicar o consultar el estado." }, status));
      const error = await rejection(api.start({ connectionId: "c1", uploadId: UPLOAD_ID, caption: "" }, signal)) as PublicationRequestError;
      expect(error.kind, String(status)).toBe("definitive");
      expect(error.status).toBe(status);
      expect(error.message).toBe("Reconecta la cuenta para publicar o consultar el estado.");
    }
  });

  it("treats every ambiguous outcome of the start request as ambiguous: 5xx, network error, timeout and an unreadable 2xx", async () => {
    const start = (handler: Parameters<typeof setup>[0]) => {
      const { api, signal } = setup(handler);
      return rejection(api.start({ connectionId: "c1", uploadId: UPLOAD_ID, caption: "" }, signal)) as Promise<PublicationRequestError>;
    };
    expect((await start(() => json({ error: "La publicación no está disponible en este momento." }, 503))).kind).toBe("ambiguous");
    expect((await start(() => { throw new TypeError("Failed to fetch"); })).kind).toBe("ambiguous");
    expect((await start(() => json({ nope: true }, 202))).kind).toBe("ambiguous");
    expect((await start(() => new Response("<html>", { status: 200 }))).kind).toBe("ambiguous");

    const hanging = setup((_url, init) => new Promise<Response>((_resolve, reject) => {
      init.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
    }));
    const pending = rejection(hanging.api.start({ connectionId: "c1", uploadId: UPLOAD_ID, caption: "" }, hanging.signal));
    await vi.advanceTimersByTimeAsync(PUBLICATION_TIMEOUTS_MS.start + 1);
    const timeout = await pending as PublicationRequestError;
    expect(timeout.kind).toBe("ambiguous");
    expect(timeout.message).toMatch(/tardó demasiado/);
  });

  it("reports a cancellation from the caller as an abort, not as an error to show", async () => {
    const controller = new AbortController();
    const { api } = setup((_url, init) => new Promise<Response>((_resolve, reject) => {
      init.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
    }));
    const pending = rejection(api.refresh("job-1", controller.signal));
    controller.abort();
    expect(await pending).toBeInstanceOf(PublicationAbortError);
  });

  it("refreshes with a body-less POST and rejects a response for another job", async () => {
    const ok = setup(() => json({ job: { ...jobBody, status: "published", version: 5 } }));
    expect((await ok.api.refresh("job-1", ok.signal)).status).toBe("published");
    expect(ok.calls[0].url).toBe(`/api/scripts/${SCRIPT}/publications/job-1/refresh`);
    expect(ok.calls[0].init).toMatchObject({ method: "POST" });
    expect(ok.calls[0].init.body).toBeUndefined();
    expect(ok.calls[0].init.headers).toBeUndefined();

    const other = setup(() => json({ job: { ...jobBody, id: "job-2" } }));
    expect(((await rejection(other.api.refresh("job-1", other.signal))) as PublicationRequestError).kind).toBe("ambiguous");
  });

  it("rejects a malformed history or upload response instead of trusting it", async () => {
    const history = setup(() => json({ jobs: "no", tiktokTransferEnabled: true }));
    expect(await rejection(history.api.list(history.signal))).toBeInstanceOf(PublicationRequestError);
    const upload = setup(() => json({ uploadId: "x", signedUrl: "http://evil.example/x" }));
    expect(await rejection(upload.api.requestUpload(1, upload.signal))).toBeInstanceOf(PublicationRequestError);
  });
});
