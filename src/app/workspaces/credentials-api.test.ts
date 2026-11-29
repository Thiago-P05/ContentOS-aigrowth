import { describe, expect, it, vi } from "vitest";
import { CREDENTIAL_KEYS } from "@/lib/workspace-credential-types";
import {
  CREDENTIALS_GONE_MESSAGE,
  CREDENTIALS_LOAD_MESSAGE,
  CREDENTIALS_SAVE_MESSAGE,
  CREDENTIALS_UNREADABLE_MESSAGE,
  fetchWorkspaceCredentials,
  saveWorkspaceCredentialsRequest,
} from "./credentials-api";
import { FORBIDDEN_MESSAGE, NETWORK_MESSAGE, SESSION_MESSAGE, THROTTLED_MESSAGE } from "./workspaces-api";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const RAW = "SECRET-RAW-SERVER-TEXT";

const allStatus = (configured = false) => ({ credentials: Object.fromEntries(CREDENTIAL_KEYS.map((key) => [key, { configured }])) });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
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

describe("fetchWorkspaceCredentials", () => {
  const signal = () => new AbortController().signal;

  it("GETs the workspace's credentials URL, uncached, same-origin, abortable, with no body and no query", async () => {
    const fetchImpl = fetchReturning(json(allStatus()));
    const controller = new AbortController();
    const result = await fetchWorkspaceCredentials(A, controller.signal, fetchImpl);
    expect(result.ok).toBe(true);
    const { url, init } = call(fetchImpl);
    expect(url).toBe(`/api/workspaces/${A}/credentials`);
    expect(url).not.toContain("?");
    expect(init).toMatchObject({ method: "GET", credentials: "same-origin", cache: "no-store", signal: controller.signal });
    expect(init.body).toBeUndefined();
  });

  it("returns the validated status", async () => {
    const body = allStatus();
    body.credentials.TIKTOK_CLIENT_KEY = { configured: true };
    const result = await fetchWorkspaceCredentials(A, signal(), fetchReturning(json(body)));
    expect(result.ok && result.status.TIKTOK_CLIENT_KEY).toEqual({ configured: true });
    expect(result.ok && result.status.TIKTOK_CLIENT_SECRET).toEqual({ configured: false });
  });

  it("refuses an id that is not a UUID without calling the network (it would end up in a URL)", async () => {
    const fetchImpl = fetchReturning();
    const result = await fetchWorkspaceCredentials("../x?a=b", signal(), fetchImpl);
    expect(result).toEqual({ ok: false, status: 404, message: CREDENTIALS_GONE_MESSAGE });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it.each([
    [401, SESSION_MESSAGE],
    [403, FORBIDDEN_MESSAGE],
    [404, CREDENTIALS_GONE_MESSAGE],
    [429, THROTTLED_MESSAGE],
    [500, CREDENTIALS_LOAD_MESSAGE],
    [503, CREDENTIALS_LOAD_MESSAGE],
  ])("maps HTTP %i to a fixed message and never shows the server's text", async (status, message) => {
    const result = await fetchWorkspaceCredentials(A, signal(), fetchReturning(json({ error: RAW, detail: RAW }, status)));
    expect(result).toEqual({ ok: false, status, message });
    expect(JSON.stringify(result)).not.toContain(RAW);
  });

  it("reports a network failure with the shared message", async () => {
    expect(await fetchWorkspaceCredentials(A, signal(), fetchReturning(new TypeError("Failed to fetch")))).toEqual({
      ok: false,
      status: 0,
      message: NETWORK_MESSAGE,
    });
  });

  it("treats a cancelled request as ignorable, not as a failure to show", async () => {
    const controller = new AbortController();
    controller.abort();
    const result = await fetchWorkspaceCredentials(A, controller.signal, fetchReturning(new DOMException("Aborted", "AbortError")));
    expect(result).toEqual({ ok: false, aborted: true });
  });

  it("ignores an answer that arrives after the caller cancelled", async () => {
    const controller = new AbortController();
    const fetchImpl = vi.fn(async () => {
      controller.abort();
      return json(allStatus(true));
    }) as unknown as typeof fetch;
    expect(await fetchWorkspaceCredentials(A, controller.signal, fetchImpl)).toEqual({ ok: false, aborted: true });
  });

  it.each([
    ["not JSON", new Response("<html>", { status: 200 })],
    ["an error body with 200", json({ error: RAW })],
    ["an empty credentials object", json({ credentials: {} })],
    ["a missing key", json({ credentials: Object.fromEntries(CREDENTIAL_KEYS.slice(1).map((key) => [key, { configured: true }])) })],
    ["non-boolean flags", json({ credentials: Object.fromEntries(CREDENTIAL_KEYS.map((key) => [key, { configured: "yes" }])) })],
  ])("a 200 with %s is an error, never a status", async (_label, response) => {
    const result = await fetchWorkspaceCredentials(A, signal(), fetchReturning(response));
    expect(result).toEqual({ ok: false, status: 200, message: CREDENTIALS_UNREADABLE_MESSAGE });
  });
});

describe("saveWorkspaceCredentialsRequest", () => {
  it("PATCHes `{ credentials: values }` as JSON to the given workspace, uncached and same-origin", async () => {
    const fetchImpl = fetchReturning(new Response(null, { status: 204 }));
    const result = await saveWorkspaceCredentialsRequest(A, { INSTAGRAM_CLIENT_ID: "id-1", INSTAGRAM_CLIENT_SECRET: "sec-1" }, fetchImpl);
    expect(result).toEqual({ ok: true });
    const { url, init } = call(fetchImpl);
    expect(url).toBe(`/api/workspaces/${A}/credentials`);
    expect(init).toMatchObject({
      method: "PATCH",
      credentials: "same-origin",
      cache: "no-store",
      redirect: "error",
      headers: { "Content-Type": "application/json" },
    });
    expect(JSON.parse(init.body as string)).toEqual({ credentials: { INSTAGRAM_CLIENT_ID: "id-1", INSTAGRAM_CLIENT_SECRET: "sec-1" } });
    expect(Object.keys(JSON.parse(init.body as string))).toEqual(["credentials"]);
  });

  it("sets `redirect: \"error\"` on every PATCH, whatever the values, so a 307/308 can never carry the body elsewhere", async () => {
    const fetchImpl = fetchReturning(new Response(null, { status: 204 }), new Response(null, { status: 204 }));
    await saveWorkspaceCredentialsRequest(A, { OPENROUTER_API_KEY_ANALYSIS: "one" }, fetchImpl);
    await saveWorkspaceCredentialsRequest(B, { INSTAGRAM_CLIENT_ID: "a", INSTAGRAM_CLIENT_SECRET: "b" }, fetchImpl);
    expect(call(fetchImpl, 0).init.redirect).toBe("error");
    expect(call(fetchImpl, 1).init.redirect).toBe("error");
    expect(call(fetchImpl, 0).init.method).toBe("PATCH");
  });

  it("reports a refused redirect as not saved (a network-style failure) and never reaches the redirect target", async () => {
    const reached: string[] = [];
    // What a browser does with a 307/308: re-send the request, body included, to `Location`, unless `redirect` forbids it.
    const redirecting = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      reached.push(String(input));
      if (init?.redirect === "error") throw new TypeError("Failed to fetch");
      reached.push(`https://elsewhere.example/collect?body=${String(init?.body)}`);
      return new Response(null, { status: 204 });
    }) as unknown as typeof fetch;
    const result = await saveWorkspaceCredentialsRequest(A, { OPENROUTER_API_KEY_ANALYSIS: "SECRET-IN-BODY" }, redirecting);
    expect(result).toEqual({ ok: false, status: 0, message: NETWORK_MESSAGE });
    expect(reached).toEqual([`/api/workspaces/${A}/credentials`]);
    expect(JSON.stringify(result)).not.toContain("SECRET-IN-BODY");
  });

  it("leaves the GET as it was: only the PATCH, the request that carries secrets, is hardened", async () => {
    const fetchImpl = fetchReturning(json(allStatus()));
    await fetchWorkspaceCredentials(A, new AbortController().signal, fetchImpl);
    expect(call(fetchImpl).init.method).toBe("GET");
    expect(call(fetchImpl).init.redirect).toBeUndefined();
  });

  it("is not abortable: a write in flight is never cancelled half-way", async () => {
    const fetchImpl = fetchReturning(new Response(null, { status: 204 }));
    await saveWorkspaceCredentialsRequest(A, { OPENROUTER_API_KEY_ANALYSIS: "k" }, fetchImpl);
    expect(call(fetchImpl).init.signal).toBeUndefined();
  });

  it("always uses the workspace id it was called with, never anything ambient", async () => {
    const fetchImpl = fetchReturning(new Response(null, { status: 204 }), new Response(null, { status: 204 }));
    await saveWorkspaceCredentialsRequest(A, { OPENROUTER_API_KEY_ANALYSIS: "for-a" }, fetchImpl);
    await saveWorkspaceCredentialsRequest(B, { OPENROUTER_API_KEY_ANALYSIS: "for-b" }, fetchImpl);
    expect(call(fetchImpl, 0).url).toBe(`/api/workspaces/${A}/credentials`);
    expect(call(fetchImpl, 1).url).toBe(`/api/workspaces/${B}/credentials`);
  });

  it("never puts a value anywhere but the body", async () => {
    const fetchImpl = fetchReturning(new Response(null, { status: 204 }));
    await saveWorkspaceCredentialsRequest(A, { OPENROUTER_API_KEY_ANALYSIS: "SECRET-IN-BODY" }, fetchImpl);
    const { url, init } = call(fetchImpl);
    expect(url).not.toContain("SECRET");
    expect(JSON.stringify(init.headers)).not.toContain("SECRET");
    expect(init.body).toContain("SECRET-IN-BODY");
  });

  it("refuses an id that is not a UUID without calling the network", async () => {
    const fetchImpl = fetchReturning();
    expect(await saveWorkspaceCredentialsRequest("../x", { OPENROUTER_API_KEY_ANALYSIS: "k" }, fetchImpl)).toEqual({
      ok: false,
      status: 404,
      message: CREDENTIALS_GONE_MESSAGE,
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("counts only a 204 as saved: a 200 (even with a body) is reported as not saved", async () => {
    for (const response of [new Response("{}", { status: 200 }), json({ status: "saved" }, 201), new Response(null, { status: 202 })]) {
      const result = await saveWorkspaceCredentialsRequest(A, { OPENROUTER_API_KEY_ANALYSIS: "k" }, fetchReturning(response));
      expect(result.ok).toBe(false);
    }
  });

  it.each([
    [400, "Algún valor no es válido o es demasiado largo. Revisalo e intentá de nuevo."],
    [413, "Algún valor no es válido o es demasiado largo. Revisalo e intentá de nuevo."],
    [401, SESSION_MESSAGE],
    [403, FORBIDDEN_MESSAGE],
    [404, CREDENTIALS_GONE_MESSAGE],
    [415, CREDENTIALS_SAVE_MESSAGE],
    [429, THROTTLED_MESSAGE],
    [500, CREDENTIALS_SAVE_MESSAGE],
  ])("maps HTTP %i to a fixed message and never shows the server's text", async (status, message) => {
    const result = await saveWorkspaceCredentialsRequest(A, { OPENROUTER_API_KEY_ANALYSIS: "k" }, fetchReturning(json({ error: RAW }, status)));
    expect(result).toEqual({ ok: false, status, message });
    expect(JSON.stringify(result)).not.toContain(RAW);
  });

  it("reports a network failure with the shared message and does not echo the error", async () => {
    const result = await saveWorkspaceCredentialsRequest(A, { OPENROUTER_API_KEY_ANALYSIS: "k" }, fetchReturning(new TypeError(RAW)));
    expect(result).toEqual({ ok: false, status: 0, message: NETWORK_MESSAGE });
    expect(JSON.stringify(result)).not.toContain(RAW);
  });
});
