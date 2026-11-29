import { describe, expect, it, vi } from "vitest";
import {
  MODELS_CATALOG_DOWN_MESSAGE,
  MODELS_GONE_MESSAGE,
  MODELS_INVALID_MESSAGE,
  MODELS_LOAD_MESSAGE,
  MODELS_SAVE_MESSAGE,
  MODELS_UNREADABLE_MESSAGE,
  fetchWorkspaceOpenRouterModels,
  saveWorkspaceOpenRouterModelsRequest,
} from "./workspace-openrouter-models-api";
import { FORBIDDEN_MESSAGE, NETWORK_MESSAGE, SESSION_MESSAGE, THROTTLED_MESSAGE } from "./workspaces-api";

const A = "11111111-1111-4111-8111-111111111111";
const RAW = "SECRET-RAW-SERVER-TEXT";

const goodBody = (overrides: Record<string, unknown> = {}) => ({
  settings: { analysis: "vendor/otro", transcription: null },
  defaults: { analysis: "vendor/d-a", transcription: "vendor/d-t" },
  catalog: { analysis: [{ id: "vendor/otro", name: "Otro" }], transcription: [{ id: "vendor/d-t", name: "D T" }] },
  ...overrides,
});
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const empty = (status: number) => new Response(null, { status });
const fetchReturning = (...responses: Array<Response | Error>) => {
  const queue = [...responses];
  return vi.fn(async () => {
    const next = queue.shift();
    if (next instanceof Error) throw next;
    if (!next) throw new Error("unexpected extra fetch");
    return next;
  }) as unknown as typeof fetch & ReturnType<typeof vi.fn>;
};
const call = (fetchImpl: ReturnType<typeof fetchReturning>, index = 0) => {
  const [url, init] = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls[index] as [string, RequestInit];
  return { url, init };
};

describe("fetchWorkspaceOpenRouterModels", () => {
  const signal = () => new AbortController().signal;

  it("GETs the workspace's models URL, uncached, same-origin, abortable, with no body and no query", async () => {
    const fetchImpl = fetchReturning(json(goodBody()));
    const controller = new AbortController();
    const result = await fetchWorkspaceOpenRouterModels(A, controller.signal, fetchImpl);
    expect(result.ok).toBe(true);
    const { url, init } = call(fetchImpl);
    expect(url).toBe(`/api/workspaces/${A}/openrouter-models`);
    expect(url).not.toContain("?");
    expect(init).toMatchObject({ method: "GET", credentials: "same-origin", cache: "no-store", signal: controller.signal });
    expect(init.body).toBeUndefined();
    expect(init.headers).toBeUndefined();
  });

  it("returns the validated payload", async () => {
    const result = await fetchWorkspaceOpenRouterModels(A, signal(), fetchReturning(json(goodBody())));
    expect(result.ok && result.data.settings).toEqual({ analysis: "vendor/otro", transcription: null });
    expect(result.ok && result.data.defaults).toEqual({ analysis: "vendor/d-a", transcription: "vendor/d-t" });
    expect(result.ok && result.data.catalog?.analysis).toEqual([{ id: "vendor/otro", name: "Otro" }]);
  });

  it("a null catalog is a valid answer, not a failure", async () => {
    const result = await fetchWorkspaceOpenRouterModels(A, signal(), fetchReturning(json(goodBody({ catalog: null }))));
    expect(result.ok && result.data.catalog).toBeNull();
  });

  it("refuses an id that is not a UUID without calling the network (it would end up in a URL)", async () => {
    const fetchImpl = fetchReturning();
    expect(await fetchWorkspaceOpenRouterModels("../x?a=b", signal(), fetchImpl)).toEqual({ ok: false, status: 404, message: MODELS_GONE_MESSAGE });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it.each([
    [401, SESSION_MESSAGE],
    [403, FORBIDDEN_MESSAGE],
    [404, MODELS_GONE_MESSAGE],
    [429, THROTTLED_MESSAGE],
    [500, MODELS_LOAD_MESSAGE],
    [503, MODELS_LOAD_MESSAGE],
  ])("maps HTTP %i to a fixed message and never shows the server's text", async (status, message) => {
    const result = await fetchWorkspaceOpenRouterModels(A, signal(), fetchReturning(json({ error: RAW, detail: RAW }, status)));
    expect(result).toEqual({ ok: false, status, message });
    expect(JSON.stringify(result)).not.toContain(RAW);
  });

  it("reports a network failure with the shared message", async () => {
    expect(await fetchWorkspaceOpenRouterModels(A, signal(), fetchReturning(new TypeError("Failed to fetch")))).toEqual({ ok: false, status: 0, message: NETWORK_MESSAGE });
  });

  it("an unreadable body, or one that is not the documented shape, is a failure and never a state", async () => {
    const notJson = new Response("<html>" + RAW + "</html>", { status: 200, headers: { "Content-Type": "text/html" } });
    expect(await fetchWorkspaceOpenRouterModels(A, signal(), fetchReturning(notJson))).toEqual({ ok: false, status: 200, message: MODELS_UNREADABLE_MESSAGE });
    const wrong = await fetchWorkspaceOpenRouterModels(A, signal(), fetchReturning(json({ settings: {}, defaults: {}, catalog: null })));
    expect(wrong).toEqual({ ok: false, status: 200, message: MODELS_UNREADABLE_MESSAGE });
    expect(JSON.stringify(wrong)).not.toContain(RAW);
  });

  it("an aborted request is flagged as such and is never an error to show", async () => {
    const controller = new AbortController();
    controller.abort();
    const aborting = vi.fn(async () => {
      throw new DOMException("aborted", "AbortError");
    }) as unknown as typeof fetch;
    expect(await fetchWorkspaceOpenRouterModels(A, controller.signal, aborting)).toEqual({ ok: false, aborted: true });
  });

  it("ignores an answer that arrives after the caller moved on", async () => {
    const controller = new AbortController();
    const late = vi.fn(async () => {
      controller.abort();
      return json(goodBody());
    }) as unknown as typeof fetch;
    expect(await fetchWorkspaceOpenRouterModels(A, controller.signal, late)).toEqual({ ok: false, aborted: true });
  });
});

describe("saveWorkspaceOpenRouterModelsRequest", () => {
  it("PATCHes JSON with exactly the operations it was given, never following a redirect, and no key anywhere", async () => {
    const fetchImpl = fetchReturning(empty(204));
    expect(await saveWorkspaceOpenRouterModelsRequest(A, { transcription: "vendor/d-t" }, fetchImpl)).toEqual({ ok: true });
    const { url, init } = call(fetchImpl);
    expect(url).toBe(`/api/workspaces/${A}/openrouter-models`);
    expect(init).toMatchObject({ method: "PATCH", credentials: "same-origin", cache: "no-store", redirect: "error", headers: { "Content-Type": "application/json" } });
    expect(JSON.parse(String(init.body))).toEqual({ transcription: "vendor/d-t" });
    expect(init.signal).toBeUndefined();
    expect(String(init.body)).not.toMatch(/credentials|apiKey|api_key|OPENROUTER/i);
  });

  it("a reset is an explicit null and an untouched task is absent", async () => {
    const fetchImpl = fetchReturning(empty(204), empty(204));
    await saveWorkspaceOpenRouterModelsRequest(A, { analysis: null }, fetchImpl);
    await saveWorkspaceOpenRouterModelsRequest(A, { analysis: "vendor/otro", transcription: null }, fetchImpl);
    expect(String(call(fetchImpl, 0).init.body)).toBe('{"analysis":null}');
    expect(JSON.parse(String(call(fetchImpl, 1).init.body))).toEqual({ analysis: "vendor/otro", transcription: null });
  });

  it("only an exact 204 is a save: a 200, a 201 or a 202 are not", async () => {
    for (const status of [200, 201, 202, 205]) {
      const result = await saveWorkspaceOpenRouterModelsRequest(A, { analysis: null }, fetchReturning(new Response(status === 205 ? null : "{}", { status })));
      expect(result.ok).toBe(false);
    }
  });

  it.each([
    [400, MODELS_INVALID_MESSAGE],
    [413, MODELS_INVALID_MESSAGE],
    [415, MODELS_INVALID_MESSAGE],
    [401, SESSION_MESSAGE],
    [403, FORBIDDEN_MESSAGE],
    [404, MODELS_GONE_MESSAGE],
    [429, THROTTLED_MESSAGE],
    [503, MODELS_CATALOG_DOWN_MESSAGE],
    [500, MODELS_SAVE_MESSAGE],
  ])("maps HTTP %i to a fixed message and never shows the server's text", async (status, message) => {
    const result = await saveWorkspaceOpenRouterModelsRequest(A, { analysis: null }, fetchReturning(json({ error: RAW }, status)));
    expect(result).toEqual({ ok: false, status, message });
    expect(JSON.stringify(result)).not.toContain(RAW);
  });

  it("reports a network failure (a refused redirect included) as not saved", async () => {
    expect(await saveWorkspaceOpenRouterModelsRequest(A, { analysis: null }, fetchReturning(new TypeError("redirect")))).toEqual({ ok: false, status: 0, message: NETWORK_MESSAGE });
  });

  it("refuses to send an empty patch, a blank id or a non-id, without calling the network", async () => {
    const fetchImpl = fetchReturning();
    for (const patch of [{}, { analysis: "" }, { analysis: " a" }, { analysis: "x".repeat(257) }, { analysis: undefined }, { analysis: 3 as unknown as string }]) {
      expect(await saveWorkspaceOpenRouterModelsRequest(A, patch, fetchImpl)).toEqual({ ok: false, status: 400, message: MODELS_INVALID_MESSAGE });
    }
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("drops anything that is not one of the two tasks, and refuses a non-UUID workspace", async () => {
    const fetchImpl = fetchReturning(empty(204));
    await saveWorkspaceOpenRouterModelsRequest(A, { analysis: null, extra: "SECRET" } as never, fetchImpl);
    expect(String(call(fetchImpl).init.body)).toBe('{"analysis":null}');
    const none = fetchReturning();
    expect(await saveWorkspaceOpenRouterModelsRequest("../x", { analysis: null }, none)).toEqual({ ok: false, status: 404, message: MODELS_GONE_MESSAGE });
    expect(none).not.toHaveBeenCalled();
  });
});
