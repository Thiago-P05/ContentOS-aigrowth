import { describe, expect, it, vi } from "vitest";
import { PublicationAbortError, PublicationRequestError, type PublicationApi } from "./script-publication-client";
import {
  PUBLICATION_AUTO_REFRESH_MS,
  PUBLICATION_MAX_AUTO_REFRESHES,
  PUBLICATION_MAX_VIDEO_BYTES,
  type PublicationJob,
} from "./script-publication-model";
import { createPublicationSession, type PendingPublicationAttempts, type SubmitRequest } from "./script-publication-session";

const UPLOAD_ID = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
const T0 = Date.parse("2026-11-23T10:00:00.000Z");
const SCRIPT_ID = "11111111-1111-4111-8111-111111111111";

const job = (overrides: Partial<PublicationJob> = {}): PublicationJob => ({
  id: "job-1", connectionId: "ig-pub", platform: "instagram", caption: "Hola", status: "processing", remotePostId: null,
  errorCode: null, updatedAt: new Date(T0).toISOString(), createdAt: new Date(T0).toISOString(), version: 2, ...overrides,
});

const mp4 = (size = 16) => new File([new Uint8Array(size)], "clip.mp4", { type: "video/mp4" });
const request = (overrides: Partial<SubmitRequest> = {}): SubmitRequest =>
  ({ file: mp4(), connectionId: "ig-pub", platform: "instagram", caption: "Hola", confirmed: true, ...overrides });

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

/** Reloj, timers y visibilidad manuales: nada espera tiempo real. */
function harness(options: { jobs?: PublicationJob[]; tiktokTransferEnabled?: boolean; visible?: boolean; scriptId?: string | null } = {}) {
  let clock = T0;
  let visible = options.visible ?? true;
  const timers = new Map<number, { at: number; callback: () => void }>();
  let nextTimer = 1;
  const visibilityListeners = new Set<() => void>();
  const signals: AbortSignal[] = [];

  const api = {
    list: vi.fn(async (signal: AbortSignal) => { signals.push(signal); return { jobs: options.jobs ?? [], tiktokTransferEnabled: options.tiktokTransferEnabled ?? true }; }),
    requestUpload: vi.fn(async (_size: number, signal: AbortSignal) => { signals.push(signal); return { uploadId: UPLOAD_ID, signedUrl: "https://storage.example/upload?token=x" }; }),
    putVideo: vi.fn(async (_url: string, _file: Blob, signal: AbortSignal) => { signals.push(signal); }),
    start: vi.fn(async (_input: { connectionId: string; uploadId: string; caption: string }, signal: AbortSignal) => { signals.push(signal); return { job: job({ status: "starting" }), created: true }; }),
    refresh: vi.fn(async (_id: string, signal: AbortSignal): Promise<PublicationJob> => { signals.push(signal); return job(); }),
  } satisfies PublicationApi;

  const session = createPublicationSession({
    api,
    scriptId: options.scriptId === undefined ? SCRIPT_ID : options.scriptId,
    now: () => clock,
    setTimer: (callback, ms) => { const id = nextTimer++; timers.set(id, { at: clock + ms, callback }); return id; },
    clearTimer: (handle) => { timers.delete(handle as number); },
    isVisible: () => visible,
    onVisibilityChange: (listener) => { visibilityListeners.add(listener); return () => { visibilityListeners.delete(listener); }; },
  });

  return {
    api, session, signals, timers,
    pendingDelays: () => [...timers.values()].map((timer) => timer.at - clock),
    /** Avanza el reloj y dispara los timers vencidos, esperando a que terminen las promesas. */
    async advance(ms: number) {
      clock += ms;
      for (const [id, timer] of [...timers]) {
        if (timer.at <= clock) { timers.delete(id); timer.callback(); }
      }
      await flush();
    },
    setVisible(value: boolean) { visible = value; visibilityListeners.forEach((listener) => listener()); },
    visibilityListeners,
    setClock(value: number) { clock = value; },
  };
}

const flush = async () => { for (let index = 0; index < 20; index += 1) await Promise.resolve(); };

async function ready(options?: Parameters<typeof harness>[0]) {
  const h = harness(options);
  h.session.start();
  await flush();
  expect(h.session.getState().history.status).toBe("ready");
  return h;
}

describe("publication session — nothing happens without an explicit confirmation", () => {
  it("only loads the history when it opens: no upload, start or refresh", async () => {
    const h = await ready({ jobs: [job({ status: "failed" })] });
    expect(h.api.list).toHaveBeenCalledTimes(1);
    expect(h.api.requestUpload).not.toHaveBeenCalled();
    expect(h.api.putVideo).not.toHaveBeenCalled();
    expect(h.api.start).not.toHaveBeenCalled();
    expect(h.api.refresh).not.toHaveBeenCalled();
    expect(h.session.getState().submit).toEqual({ phase: "idle" });
  });

  it("ignores a submit that was not confirmed", async () => {
    const h = await ready();
    await h.session.submit({ ...request(), confirmed: false } as unknown as SubmitRequest);
    expect(h.api.requestUpload).not.toHaveBeenCalled();
    expect(h.session.getState().submit).toEqual({ phase: "idle" });
  });
});

describe("publication session — upload then start", () => {
  it("runs sign → upload → start in order, exactly once, and keeps the new job", async () => {
    const h = await ready();
    const order: string[] = [];
    h.api.requestUpload.mockImplementationOnce(async () => { order.push("sign"); return { uploadId: UPLOAD_ID, signedUrl: "https://storage.example/u?token=x" }; });
    h.api.putVideo.mockImplementationOnce(async () => { order.push("upload"); });
    h.api.start.mockImplementationOnce(async () => { order.push("start"); return { job: job({ status: "starting" }), created: true }; });

    await h.session.submit(request());

    expect(order).toEqual(["sign", "upload", "start"]);
    expect(h.api.requestUpload).toHaveBeenCalledWith(16, expect.any(AbortSignal));
    expect(h.api.start).toHaveBeenCalledWith({ connectionId: "ig-pub", uploadId: UPLOAD_ID, caption: "Hola" }, expect.any(AbortSignal));
    expect(h.session.getState().submit).toEqual({ phase: "accepted", jobId: "job-1" });
    expect(h.session.getState().jobs.map((item) => item.id)).toEqual(["job-1"]);
  });

  it("starts at most one publication when submit is triggered twice at once", async () => {
    const h = await ready();
    const first = h.session.submit(request());
    const second = h.session.submit(request());
    await Promise.all([first, second]);
    expect(h.api.requestUpload).toHaveBeenCalledTimes(1);
    expect(h.api.start).toHaveBeenCalledTimes(1);
  });

  it("refuses a second publication while one is waiting for a retry", async () => {
    const h = await ready();
    h.api.start.mockRejectedValueOnce(new PublicationRequestError("ambiguous", "Sin respuesta"));
    await h.session.submit(request());
    expect(h.session.getState().submit.phase).toBe("needs_retry");
    await h.session.submit(request({ caption: "Otro texto" }));
    expect(h.api.requestUpload).toHaveBeenCalledTimes(1);
    expect(h.api.start).toHaveBeenCalledTimes(1);
  });

  it("fails closed before any request when the video, text, history, account or TikTok setting is not valid", async () => {
    const tooBig = new File([new Uint8Array(8)], "big.mp4", { type: "video/mp4" });
    Object.defineProperty(tooBig, "size", { value: PUBLICATION_MAX_VIDEO_BYTES + 1 });
    const cases: Array<[string, SubmitRequest, Parameters<typeof harness>[0]?]> = [
      ["video grande", request({ file: tooBig }), undefined],
      ["no mp4", request({ file: new File(["x"], "clip.mov", { type: "video/quicktime" }) }), undefined],
      ["texto largo", request({ caption: "a".repeat(2201) }), undefined],
      ["cuenta ocupada", request(), { jobs: [job({ status: "processing" })] }],
      ["resultado incierto", request(), { jobs: [job({ status: "uncertain" })] }],
      ["tiktok deshabilitado", request({ connectionId: "tt-up", platform: "tiktok" }), { tiktokTransferEnabled: false }],
    ];
    for (const [label, submitted, options] of cases) {
      const h = await ready(options);
      await h.session.submit(submitted);
      expect(h.session.getState().submit.phase, label).toBe("failed");
      expect(h.api.requestUpload, label).not.toHaveBeenCalled();
    }
    const unloaded = harness();
    await unloaded.session.submit(request());
    expect(unloaded.api.requestUpload).not.toHaveBeenCalled();
  });

  it("does not block a finished or already delivered account", async () => {
    const h = await ready({ jobs: [job({ status: "published" }), job({ id: "job-2", status: "failed" })] });
    await h.session.submit(request());
    expect(h.api.start).toHaveBeenCalledTimes(1);
  });

  it("after a failed upload there is nothing to retry: no start, and the next attempt asks for a fresh upload", async () => {
    const h = await ready();
    h.api.putVideo.mockRejectedValueOnce(new PublicationRequestError("definitive", "No se pudo subir el video."));
    await h.session.submit(request());
    expect(h.session.getState().submit).toEqual({ phase: "failed", message: "No se pudo subir el video." });
    expect(h.api.start).not.toHaveBeenCalled();

    h.session.resetSubmit();
    await h.session.submit(request());
    expect(h.api.requestUpload).toHaveBeenCalledTimes(2);
    expect(h.api.start).toHaveBeenCalledTimes(1);
  });
});

describe("publication session — ambiguous start", () => {
  it("does not block a new unlinked video on an unrelated uncertain history row", async () => {
    const h = await ready({ scriptId: null, jobs: [job({ id: "older", status: "uncertain" })] });
    await h.session.submit(request());
    expect(h.session.getState().submit.phase).toBe("accepted");
    expect(h.session.getState().jobs.map(({ id }) => id)).toContain("older");
  });

  it("keeps an ambiguous unlinked attempt in its own scope and retries it without signing again", async () => {
    const h = harness();
    const pendingAttempts: PendingPublicationAttempts = new Map();
    const makeSession = (scriptId: string | null) => createPublicationSession({ api: h.api, scriptId, pendingAttempts });
    const first = makeSession(null);
    first.start();
    await flush();
    h.api.start.mockRejectedValueOnce(new PublicationRequestError("ambiguous", "Sin respuesta"));
    await first.submit(request());
    first.dispose();
    expect(makeSession(SCRIPT_ID).getState().submit.phase).toBe("idle");
    const reopened = makeSession(null);
    reopened.start();
    await flush();
    expect(reopened.getState().submit).toMatchObject({ phase: "needs_retry", attempt: { uploadId: UPLOAD_ID } });
    expect(h.api.start).toHaveBeenCalledTimes(1);
    await reopened.submit(request({ caption: "Otro video" }));
    expect(h.api.requestUpload).toHaveBeenCalledTimes(1);
    await reopened.retryStart();
    expect(h.api.start.mock.calls[1][0]).toEqual(h.api.start.mock.calls[0][0]);
    expect(h.api.requestUpload).toHaveBeenCalledTimes(1);
    expect(pendingAttempts.size).toBe(0);
    reopened.dispose();
  });

  it("keeps the same uploadId, retries with it, and never uploads again", async () => {
    const h = await ready();
    h.api.start.mockRejectedValueOnce(new PublicationRequestError("ambiguous", "No pudimos confirmar si se inició la publicación."));

    await h.session.submit(request());
    const waiting = h.session.getState().submit;
    expect(waiting).toMatchObject({ phase: "needs_retry", attempt: { uploadId: UPLOAD_ID } });
    expect((waiting as { message: string }).message).toMatch(/reintentá solo este mismo pedido/);
    expect((waiting as { message: string }).message).not.toMatch(/cargá otro|subí otro/i);

    await h.session.retryStart();
    expect(h.api.start).toHaveBeenCalledTimes(2);
    expect(h.api.start.mock.calls[1][0]).toEqual(h.api.start.mock.calls[0][0]);
    expect(h.api.requestUpload).toHaveBeenCalledTimes(1);
    expect(h.api.putVideo).toHaveBeenCalledTimes(1);
    expect(h.session.getState().submit.phase).toBe("accepted");
  });

  it("reloads history but never adopts a new job by account, even with the same caption", async () => {
    const h = await ready({ jobs: [] });
    h.api.start.mockRejectedValueOnce(new PublicationRequestError("ambiguous", "Se cortó la conexión."));
    h.api.list.mockResolvedValueOnce({ jobs: [job({ id: "born", status: "processing", connectionId: "ig-pub" })], tiktokTransferEnabled: true });

    await h.session.submit(request());
    await flush();

    expect(h.api.list).toHaveBeenCalledTimes(2);
    expect(h.session.getState().jobs.map((item) => item.id)).toEqual(["born"]);
    expect(h.session.getState().submit.phase).toBe("needs_retry");
    expect(h.api.start).toHaveBeenCalledTimes(1);
  });

  it("does not adopt a job that already existed before the attempt", async () => {
    const h = await ready({ jobs: [job({ id: "before", status: "published" })] });
    h.api.start.mockRejectedValueOnce(new PublicationRequestError("ambiguous", "Se cortó la conexión."));
    await h.session.submit(request());
    await flush();
    expect(h.session.getState().submit.phase).toBe("needs_retry");
  });

  it("releases a first pre-reservation rejection, but keeps the lock after 409 or a replay rejection", async () => {
    const denied = await ready();
    denied.api.start.mockRejectedValueOnce(new PublicationRequestError("definitive", "Sin acceso.", 403));
    await denied.session.submit(request());
    expect(denied.session.getState().submit).toMatchObject({ phase: "failed" });
    expect(denied.api.list).toHaveBeenCalledTimes(1);

    const h = await ready();
    h.api.start.mockRejectedValueOnce(new PublicationRequestError("definitive", "Reconecta la cuenta para publicar o consultar el estado.", 409));
    await h.session.submit(request());
    expect(h.session.getState().submit).toMatchObject({ phase: "needs_retry", attempt: { uploadId: UPLOAD_ID } });
    h.api.start.mockRejectedValueOnce(new PublicationRequestError("definitive", "Sin acceso.", 403));
    await h.session.retryStart();
    expect(h.session.getState().submit).toMatchObject({ phase: "needs_retry", attempt: { uploadId: UPLOAD_ID } });
  });

  it("treats an unexpected exception from start as ambiguous", async () => {
    const h = await ready();
    h.api.start.mockRejectedValueOnce(new Error("boom"));
    await h.session.submit(request());
    expect(h.session.getState().submit.phase).toBe("needs_retry");
  });

  it("retains confirmation before POST, across close and a different script, and only clears on exact replay", async () => {
    const h = harness();
    const pendingAttempts: PendingPublicationAttempts = new Map();
    const first = createPublicationSession({ api: h.api, scriptId: "first", pendingAttempts });
    const response = deferred<Awaited<ReturnType<PublicationApi["start"]>>>();
    h.api.start.mockReturnValueOnce(response.promise);
    first.start();
    await flush();
    const done = first.submit(request({ caption: " Exacto \n😀 " }));
    await flush();
    expect(pendingAttempts.get("first")).toMatchObject({ uploadId: UPLOAD_ID, caption: " Exacto \n😀 " });
    first.dispose();
    const other = createPublicationSession({ api: h.api, scriptId: "other", pendingAttempts });
    expect(other.getState().submit.phase).toBe("idle");
    const reopened = createPublicationSession({ api: h.api, scriptId: "first", pendingAttempts });
    reopened.start();
    await flush();
    await reopened.submit(request());
    expect(h.api.start).toHaveBeenCalledTimes(1);
    response.resolve({ job: job({ caption: " Exacto \n😀 " }), created: true });
    await done;
    expect(reopened.getState().submit.phase).toBe("needs_retry");
    h.api.start.mockResolvedValueOnce({ job: job({ caption: " Exacto \n😀 " }), created: false });
    await reopened.retryStart();
    expect(h.api.start.mock.calls[1][0]).toEqual(h.api.start.mock.calls[0][0]);
    expect(h.api.putVideo).toHaveBeenCalledTimes(1);
    expect(pendingAttempts.size).toBe(0);
    reopened.dispose();
  });
});

describe("publication session — concurrent history and mutation responses", () => {
  it("keeps an exact start result when an older list arrives without it", async () => {
    const h = await ready();
    const result = deferred<Awaited<ReturnType<PublicationApi["start"]>>>();
    h.api.start.mockReturnValueOnce(result.promise);
    const submit = h.session.submit(request());
    await flush();
    const snapshot = deferred<Awaited<ReturnType<PublicationApi["list"]>>>();
    h.api.list.mockReturnValueOnce(snapshot.promise);
    const list = h.session.loadHistory();
    result.resolve({ job: job(), created: true });
    await submit;
    snapshot.resolve({ jobs: [], tiktokTransferEnabled: true });
    await list;
    expect(h.session.getState().jobs).toEqual([job()]);
  });

  it.each([true, false])("keeps the higher-version refresh despite a stale GET (GET requested first: %s)", async (getFirst) => {
    const h = await ready({ jobs: [job()] });
    const snapshot = deferred<Awaited<ReturnType<PublicationApi["list"]>>>();
    const result = deferred<PublicationJob>();
    h.api.list.mockReturnValueOnce(snapshot.promise);
    h.api.refresh.mockReturnValueOnce(result.promise);
    const a = getFirst ? h.session.loadHistory() : h.session.refreshJob("job-1");
    const b = getFirst ? h.session.refreshJob("job-1") : h.session.loadHistory();
    result.resolve(job({ status: "publishing", remotePostId: "remote", version: 3 }));
    await flush();
    snapshot.resolve({ jobs: [job()], tiktokTransferEnabled: true });
    await Promise.all([a, b]);
    expect(h.session.getState().jobs[0]).toMatchObject({ status: "publishing", remotePostId: "remote" });
  });

  it("accepts the exact POST receipt without replacing a fresher job already shown by GET", async () => {
    const h = await ready();
    const result = deferred<Awaited<ReturnType<PublicationApi["start"]>>>();
    h.api.start.mockReturnValueOnce(result.promise);
    const submit = h.session.submit(request());
    await flush();
    const published = job({ status: "published", remotePostId: "remote", updatedAt: new Date(T0 + 1).toISOString(), version: 9 });
    h.api.list.mockResolvedValueOnce({ jobs: [published], tiktokTransferEnabled: true });
    await h.session.loadHistory();
    result.resolve({ job: job(), created: true });
    await submit;
    expect(h.session.getState().jobs).toEqual([published]);
    expect(h.session.getState().submit).toEqual({ phase: "accepted", jobId: published.id });
  });

  it("accepts a higher version even when TikTok reports failure after delivery", async () => {
    const sent = job({ platform: "tiktok", connectionId: "tt-up", status: "sent_to_tiktok", version: 5 });
    const failed = { ...sent, status: "failed", errorCode: "provider_rejected", version: 6 } as const;
    const h = await ready({ jobs: [sent] });
    h.api.refresh.mockResolvedValueOnce(failed);
    await h.session.refreshJob(sent.id);
    expect(h.session.getState().jobs).toEqual([failed]);
    expect(h.session.getState().notes[sent.id]).toBeUndefined();
  });

  it("recovers uncertain init to processing within the same millisecond", async () => {
    const uncertain = job({ status: "uncertain", updatedAt: "2026-11-23T10:00:00.000001Z", version: 3 });
    const processing = job({ status: "processing", updatedAt: "2026-11-23T10:00:00.000002Z", version: 4 });
    const h = await ready({ jobs: [uncertain] });
    h.api.refresh.mockResolvedValueOnce(processing);
    await h.session.refreshJob(uncertain.id);
    expect(h.session.getState().jobs).toEqual([processing]);
  });

  it.each([
    { version: 4 }, { version: 5 }, { version: 6, connectionId: "other" }, { version: 6, platform: "tiktok" as const },
  ])("keeps the known snapshot against a newer timestamp but incompatible or non-increasing version (%j)", async (changed) => {
    const known = job({ version: 5 });
    const h = await ready({ jobs: [known] });
    h.api.list.mockResolvedValueOnce({
      jobs: [job({ status: "published", remotePostId: "other", updatedAt: new Date(T0 + 1).toISOString(), ...changed })],
      tiktokTransferEnabled: true,
    });
    await h.session.loadHistory();
    expect(h.session.getState().jobs).toEqual([known]);
  });
});

describe("publication session — automatic refresh", () => {
  it("schedules one refresh ≥ 60 s after the last update, and then spaces them by at least that much", async () => {
    const h = await ready({ jobs: [job({ status: "processing" })] });
    expect(h.pendingDelays()).toEqual([PUBLICATION_AUTO_REFRESH_MS]);
    expect(PUBLICATION_AUTO_REFRESH_MS).toBeGreaterThanOrEqual(60_000);

    await h.advance(PUBLICATION_AUTO_REFRESH_MS - 1);
    expect(h.api.refresh).not.toHaveBeenCalled();
    await h.advance(1);
    expect(h.api.refresh).toHaveBeenCalledTimes(1);
    expect(h.api.refresh).toHaveBeenCalledWith("job-1", expect.any(AbortSignal));
    // Sin novedades: el trabajo conserva su `updatedAt`, pero la próxima consulta cuenta desde ESTE intento.
    expect(h.pendingDelays()).toEqual([PUBLICATION_AUTO_REFRESH_MS]);
    await h.advance(PUBLICATION_AUTO_REFRESH_MS - 1);
    expect(h.api.refresh).toHaveBeenCalledTimes(1);
    await h.advance(1);
    expect(h.api.refresh).toHaveBeenCalledTimes(2);
  });

  it("stops scheduling once the job reaches a state that no longer advances on its own", async () => {
    for (const status of ["published", "failed", "sent_to_tiktok", "uncertain"] as const) {
      const h = await ready({ jobs: [job({ status })] });
      expect(h.timers.size, status).toBe(0);
    }
    const h = await ready({ jobs: [job({ status: "publishing" })] });
    h.api.refresh.mockResolvedValueOnce(job({ status: "published", updatedAt: new Date(T0 + 70_000).toISOString(), version: 3 }));
    await h.advance(PUBLICATION_AUTO_REFRESH_MS);
    expect(h.session.getState().jobs[0].status).toBe("published");
    expect(h.timers.size).toBe(0);
  });

  it("never runs two refreshes at the same time, even with several jobs due", async () => {
    const h = await ready({ jobs: [job({ id: "a" }), job({ id: "b" })] });
    const first = deferred<PublicationJob>();
    h.api.refresh.mockImplementationOnce(() => first.promise);
    await h.advance(PUBLICATION_AUTO_REFRESH_MS);
    expect(h.api.refresh).toHaveBeenCalledTimes(1);
    expect(h.timers.size).toBe(0);
    first.resolve(job({ id: "a", updatedAt: new Date(T0 + 63_000).toISOString(), version: 3 }));
    await flush();
    expect(h.api.refresh).toHaveBeenCalledTimes(1);
    expect(h.timers.size).toBe(1);
  });

  it("does not poll while the page is hidden and resumes (once, then spaced) when it becomes visible", async () => {
    const h = await ready({ jobs: [job()], visible: false });
    expect(h.timers.size).toBe(0);
    await h.advance(10 * 60_000);
    expect(h.api.refresh).not.toHaveBeenCalled();

    h.setVisible(true);
    expect(h.timers.size).toBe(1);
    await h.advance(1_000);
    expect(h.api.refresh).toHaveBeenCalledTimes(1);

    h.setVisible(false);
    expect(h.timers.size).toBe(0);
    await h.advance(5 * 60_000);
    expect(h.api.refresh).toHaveBeenCalledTimes(1);
  });

  it("caps the automatic refreshes of a job, leaving only the manual button", async () => {
    const h = await ready({ jobs: [job()] });
    for (let index = 0; index < PUBLICATION_MAX_AUTO_REFRESHES + 5; index += 1) await h.advance(PUBLICATION_AUTO_REFRESH_MS);
    expect(h.api.refresh).toHaveBeenCalledTimes(PUBLICATION_MAX_AUTO_REFRESHES);
    expect(h.timers.size).toBe(0);
  });

  it("reports a failed refresh without changing the known status, and keeps going at the normal pace", async () => {
    const h = await ready({ jobs: [job({ status: "processing" })] });
    h.api.refresh.mockRejectedValueOnce(new PublicationRequestError("ambiguous", "No pudimos actualizar el estado."));
    await h.advance(PUBLICATION_AUTO_REFRESH_MS);
    expect(h.session.getState().jobs[0].status).toBe("processing");
    expect(h.session.getState().notes["job-1"]).toMatch(/No pudimos actualizar el estado\. El estado mostrado es el último conocido\./);
    expect(h.pendingDelays()).toEqual([PUBLICATION_AUTO_REFRESH_MS]);
  });
});

describe("publication session — manual refresh", () => {
  it("refreshes on demand, says so when nothing changed, and does not repeat inside the cool-down", async () => {
    const h = await ready({ jobs: [job({ status: "processing" })] });
    await h.session.refreshJob("job-1");
    expect(h.api.refresh).toHaveBeenCalledTimes(1);
    expect(h.session.getState().notes["job-1"]).toMatch(/Sin novedades/);

    await h.session.refreshJob("job-1");
    expect(h.api.refresh).toHaveBeenCalledTimes(1);

    await h.advance(5_000);
    await h.session.refreshJob("job-1");
    expect(h.api.refresh).toHaveBeenCalledTimes(2);
  });

  it("clears the note and shows the new state when the provider moved on", async () => {
    const tiktok = job({ status: "processing", platform: "tiktok", connectionId: "tt-up" });
    const h = await ready({ jobs: [tiktok] });
    h.api.refresh.mockResolvedValueOnce({ ...tiktok, status: "sent_to_tiktok", updatedAt: new Date(T0 + 1000).toISOString(), version: 3 });
    await h.session.refreshJob("job-1");
    expect(h.session.getState().jobs[0].status).toBe("sent_to_tiktok");
    expect(h.session.getState().notes["job-1"]).toBeUndefined();
    expect(h.session.getState().refreshing).toEqual([]);
  });

  it("does not say unchanged when a concurrent GET already showed a newer result", async () => {
    const initial = job();
    const published = job({ status: "published", remotePostId: "remote", version: 5 });
    const h = await ready({ jobs: [initial] });
    const pending = deferred<PublicationJob>();
    h.api.refresh.mockReturnValueOnce(pending.promise);
    const refreshing = h.session.refreshJob(initial.id);
    h.api.list.mockResolvedValueOnce({ jobs: [published], tiktokTransferEnabled: true });
    await h.session.loadHistory();
    pending.resolve(initial);
    await refreshing;
    expect(h.session.getState().jobs).toEqual([published]);
    expect(h.session.getState().notes[initial.id]).toBeUndefined();
  });

  it("reports no news for a newer lease with the same visible result", async () => {
    const h = await ready({ jobs: [job()] });
    h.api.refresh.mockResolvedValueOnce(job({ updatedAt: new Date(T0 + 1).toISOString(), version: 3 }));
    await h.session.refreshJob("job-1");
    expect(h.session.getState().jobs[0].version).toBe(3);
    expect(h.session.getState().notes["job-1"]).toMatch(/Sin novedades/);
  });

  it("does not refresh a job that is already final", async () => {
    const h = await ready({ jobs: [job({ status: "published" })] });
    await h.session.refreshJob("job-1");
    expect(h.api.refresh).not.toHaveBeenCalled();
  });

  it("marks the job as refreshing only while the request is in flight", async () => {
    const h = await ready({ jobs: [job()] });
    const pending = deferred<PublicationJob>();
    h.api.refresh.mockImplementationOnce(() => pending.promise);
    const running = h.session.refreshJob("job-1");
    expect(h.session.getState().refreshing).toEqual(["job-1"]);
    pending.resolve(job());
    await running;
    expect(h.session.getState().refreshing).toEqual([]);
  });
});

describe("publication session — closing the panel", () => {
  it("cancels timers, aborts every in-flight request and ignores late answers", async () => {
    const h = await ready({ jobs: [job()] });
    const pending = deferred<PublicationJob>();
    h.api.refresh.mockImplementationOnce(() => pending.promise);
    await h.advance(PUBLICATION_AUTO_REFRESH_MS);
    const before = h.session.getState();
    expect(h.api.refresh).toHaveBeenCalledTimes(1);

    h.session.dispose();
    expect(h.signals.at(-1)?.aborted).toBe(true);
    expect(h.timers.size).toBe(0);
    expect(h.visibilityListeners.size).toBe(0);

    pending.resolve(job({ status: "published", updatedAt: new Date(T0 + 99_000).toISOString(), version: 3 }));
    await flush();
    expect(h.session.getState().jobs).toEqual(before.jobs);
    expect(h.timers.size).toBe(0);
    await h.advance(10 * 60_000);
    expect(h.api.refresh).toHaveBeenCalledTimes(1);
  });

  it("aborts an upload in progress without starting anything", async () => {
    const h = await ready();
    const upload = deferred<void>();
    h.api.putVideo.mockImplementationOnce(() => upload.promise);
    const running = h.session.submit(request());
    await flush();
    expect(h.session.getState().submit).toMatchObject({ phase: "uploading", step: "upload", reference: UPLOAD_ID });

    h.session.dispose();
    upload.reject(new PublicationAbortError());
    await running;
    expect(h.api.start).not.toHaveBeenCalled();
    expect(h.session.getState().submit.phase).toBe("uploading");
  });

  it("can be re-opened (React StrictMode) without leaving stuck state or duplicate timers", async () => {
    const h = harness({ jobs: [job()] });
    h.session.start();
    h.session.dispose();
    h.session.start();
    await flush();
    expect(h.session.getState().history.status).toBe("ready");
    expect(h.session.getState().refreshing).toEqual([]);
    expect(h.timers.size).toBe(1);
    expect(h.visibilityListeners.size).toBe(1);
    h.session.dispose();
    expect(h.visibilityListeners.size).toBe(0);
  });

  it("reports a history failure and keeps what it knew", async () => {
    const h = await ready({ jobs: [job({ status: "failed" })] });
    h.api.list.mockRejectedValueOnce(new PublicationRequestError("ambiguous", "No pudimos cargar el historial."));
    await h.session.loadHistory();
    expect(h.session.getState().history).toEqual({ status: "error", message: "No pudimos cargar el historial." });
    expect(h.session.getState().jobs).toHaveLength(1);
    await h.session.submit(request());
    expect(h.api.requestUpload).not.toHaveBeenCalled();
  });
});
