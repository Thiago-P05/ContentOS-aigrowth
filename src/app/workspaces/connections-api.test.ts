import { describe, expect, it, vi } from "vitest";
import { disconnectWorkspaceConnectionRequest, fetchWorkspaceConnections } from "./connections-api";

const WS = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const CONN = "11111111-1111-4111-8111-111111111111";
const PROVIDERS = { instagram: true, tiktok: false, youtube: true };
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const valid = () => ({
  connections: [{ id: CONN, platform: "instagram", accountUsername: "marca", displayName: "Marca", status: "active" }],
  providers: PROVIDERS,
});
const signal = () => new AbortController().signal;

describe("fetchWorkspaceConnections", () => {
  it("GETs the workspace's connections, same-origin, uncached, with the abort signal", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(json(valid()));
    const controller = new AbortController();
    const result = await fetchWorkspaceConnections(WS, controller.signal, fetchImpl);

    expect(result).toMatchObject({ ok: true, payload: { providers: PROVIDERS } });
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe(`/api/workspaces/${WS}/connections`);
    expect(init).toMatchObject({ method: "GET", credentials: "same-origin", cache: "no-store" });
    expect(init.signal).toBe(controller.signal);
    expect(init.body).toBeUndefined();
  });

  it("does not even send a request for an id that is not a uuid", async () => {
    const fetchImpl = vi.fn();
    for (const id of ["", "../x", `${WS}/../${WS}`, `${WS}?x=1`, "not-a-uuid"]) {
      expect(await fetchWorkspaceConnections(id, signal(), fetchImpl)).toMatchObject({ ok: false, status: 404 });
    }
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it.each([
    [401, /sesión/],
    [403, /validar la solicitud/],
    [404, /ya no está disponible/],
    [429, /demasiados intentos/],
    [500, /No pudimos cargar las cuentas conectadas/],
    [503, /No pudimos cargar las cuentas conectadas/],
  ])("maps HTTP %i to a Spanish message and keeps the status", async (status, message) => {
    const result = await fetchWorkspaceConnections(WS, signal(), async () => json({ error: "x" }, status));
    expect(result).toMatchObject({ ok: false, status, message: expect.stringMatching(message) });
  });

  it("reports a network failure with status 0", async () => {
    const result = await fetchWorkspaceConnections(WS, signal(), async () => {
      throw new TypeError("Failed to fetch");
    });
    expect(result).toMatchObject({ ok: false, status: 0, message: expect.stringMatching(/conectar/) });
  });

  it("marks an aborted request as aborted, never as an error to show", async () => {
    const controller = new AbortController();
    const fetchImpl = vi.fn().mockImplementation((_url: string, init: RequestInit) =>
      new Promise((_resolve, reject) => {
        init.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
      }),
    );
    const pending = fetchWorkspaceConnections(WS, controller.signal, fetchImpl);
    controller.abort();
    expect(await pending).toEqual({ ok: false, aborted: true });
  });

  it("ignores a body that arrives after the request was aborted", async () => {
    const controller = new AbortController();
    const result = await fetchWorkspaceConnections(WS, controller.signal, async () => {
      controller.abort(); // the user moved to another workspace while the body was downloading
      return json(valid());
    });
    expect(result).toEqual({ ok: false, aborted: true });
  });

  it.each([
    ["a status the contract does not have", { ...valid(), connections: [{ ...valid().connections[0], status: "connected" }] }],
    ["an unknown platform", { ...valid(), connections: [{ ...valid().connections[0], platform: "facebook" }] }],
    ["provider flags as strings", { ...valid(), providers: { instagram: "true", tiktok: "false", youtube: "true" } }],
    ["no providers", { connections: [] }],
    ["an array", []],
    ["null", null],
  ])("refuses a 200 with %s instead of rendering it", async (_label, body) => {
    expect(await fetchWorkspaceConnections(WS, signal(), async () => json(body))).toMatchObject({
      ok: false,
      message: expect.stringMatching(/interpretar la respuesta/),
    });
  });

  it("refuses a 200 that is not JSON", async () => {
    expect(await fetchWorkspaceConnections(WS, signal(), async () => new Response("<html>", { status: 200 }))).toMatchObject({ ok: false });
  });
});

describe("disconnectWorkspaceConnectionRequest", () => {
  it("POSTs to the workspace-scoped disconnect URL, same-origin, with no body", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(json({ status: "disconnected" }));
    expect(await disconnectWorkspaceConnectionRequest(WS, CONN, fetchImpl)).toEqual({ ok: true });

    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe(`/api/workspaces/${WS}/connections/${CONN}/disconnect`);
    expect(init).toEqual({ method: "POST", credentials: "same-origin" });
  });

  it("does not send a request for ids that are not uuids", async () => {
    const fetchImpl = vi.fn();
    expect(await disconnectWorkspaceConnectionRequest(WS, "../x", fetchImpl)).toMatchObject({ ok: false, status: 404 });
    expect(await disconnectWorkspaceConnectionRequest("x", CONN, fetchImpl)).toMatchObject({ ok: false, status: 404 });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("does not claim success unless the server says `disconnected`", async () => {
    for (const body of [{}, { status: "ok" }, { status: "connected" }, { status: 5 }, null]) {
      expect(await disconnectWorkspaceConnectionRequest(WS, CONN, async () => json(body))).toMatchObject({ ok: false });
    }
    expect(await disconnectWorkspaceConnectionRequest(WS, CONN, async () => new Response("ok"))).toMatchObject({ ok: false });
  });

  it.each([
    [401, /sesión/],
    [403, /validar la solicitud/],
    [404, /ya no está en este espacio de trabajo/],
    [429, /demasiados intentos/],
    [500, /No pudimos desconectar/],
  ])("maps HTTP %i", async (status, message) => {
    expect(await disconnectWorkspaceConnectionRequest(WS, CONN, async () => json({ error: "x" }, status))).toMatchObject({
      ok: false,
      status,
      message: expect.stringMatching(message),
    });
  });

  it("returns status 0 on network failure", async () => {
    expect(
      await disconnectWorkspaceConnectionRequest(WS, CONN, async () => {
        throw new TypeError("Failed to fetch");
      }),
    ).toMatchObject({ ok: false, status: 0 });
  });
});
