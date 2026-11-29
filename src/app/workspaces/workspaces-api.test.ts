import { describe, expect, it, vi } from "vitest";
import { activateWorkspaceRequest, createWorkspaceRequest, uploadWorkspaceLogoRequest } from "./workspaces-api";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const down = async () => {
  throw new TypeError("Failed to fetch");
};
const ID = "11111111-1111-4111-8111-111111111111";

describe("createWorkspaceRequest", () => {
  it("posts only the name as same-origin JSON and returns the created workspace", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(json({ workspace: { id: ID, name: "Mi marca", logo_path: null } }, 201));
    const result = await createWorkspaceRequest("Mi marca", fetchImpl);

    expect(result).toEqual({ ok: true, workspace: { id: ID, name: "Mi marca" } });
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe("/api/workspaces");
    expect(init.method).toBe("POST");
    expect(init.credentials).toBe("same-origin");
    expect(JSON.parse(init.body)).toEqual({ name: "Mi marca" });
  });

  it.each([
    [400, /nombre no es válido/],
    [401, /sesión/],
    [403, /validar la solicitud/],
    [429, /demasiados intentos/],
    [503, /No pudimos crear/],
  ])("maps HTTP %i to a Spanish message and keeps the status", async (status, message) => {
    const result = await createWorkspaceRequest("x", async () => json({ error: "x" }, status));
    expect(result).toMatchObject({ ok: false, status, message: expect.stringMatching(message) });
  });

  it("does not report success for a 2xx without a usable workspace", async () => {
    expect(await createWorkspaceRequest("x", async () => json({}, 201))).toMatchObject({ ok: false });
    expect(await createWorkspaceRequest("x", async () => json({ workspace: { id: 5 } }, 201))).toMatchObject({ ok: false });
    expect(await createWorkspaceRequest("x", async () => new Response("<html>", { status: 201 }))).toMatchObject({ ok: false });
  });

  it("returns status 0 when the request never got an answer", async () => {
    expect(await createWorkspaceRequest("x", down)).toMatchObject({ ok: false, status: 0, message: expect.stringMatching(/conectar/) });
  });
});

describe("activateWorkspaceRequest", () => {
  it("posts only the workspace id", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(json({ workspace: { id: ID } }));
    expect(await activateWorkspaceRequest(ID, fetchImpl)).toEqual({ ok: true });

    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe("/api/workspaces/active");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual({ workspaceId: ID });
  });

  it.each([
    [404, /ya no está disponible/],
    [401, /sesión/],
    [403, /validar la solicitud/],
    [500, /cambiar de espacio/],
  ])("maps HTTP %i", async (status, message) => {
    expect(await activateWorkspaceRequest(ID, async () => json({}, status))).toMatchObject({
      ok: false,
      status,
      message: expect.stringMatching(message),
    });
  });

  it("returns status 0 on network failure", async () => {
    expect(await activateWorkspaceRequest(ID, down)).toMatchObject({ ok: false, status: 0 });
  });
});

describe("uploadWorkspaceLogoRequest", () => {
  const file = new File([new Uint8Array([1, 2, 3])], "logo.png", { type: "image/png" });

  it("posts multipart with the single field `logo` and no manual content type", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(json({ logoUrl: `/api/workspaces/${ID}/logo` }));
    expect(await uploadWorkspaceLogoRequest(ID, file, fetchImpl)).toEqual({ ok: true });

    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe(`/api/workspaces/${ID}/logo`);
    expect(init.method).toBe("POST");
    expect(init.credentials).toBe("same-origin");
    expect(init.headers).toBeUndefined();
    expect(init.body).toBeInstanceOf(FormData);
    expect([...init.body.keys()]).toEqual(["logo"]);
    expect((init.body.get("logo") as File).name).toBe("logo.png");
    expect((init.body.get("logo") as File).type).toBe("image/png");
  });

  it("encodes the id in the URL", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(json({ logoUrl: "/x" }));
    await uploadWorkspaceLogoRequest("a/b?c", file, fetchImpl);
    expect(fetchImpl.mock.calls[0][0]).toBe("/api/workspaces/a%2Fb%3Fc/logo");
  });

  it.each([400, 401, 403, 404, 413, 503])("fails for HTTP %i and keeps the status", async (status) => {
    expect(await uploadWorkspaceLogoRequest(ID, file, async () => json({ error: "x" }, status))).toMatchObject({ ok: false, status });
  });

  it("does not claim success when the server did not answer with a logoUrl", async () => {
    expect(await uploadWorkspaceLogoRequest(ID, file, async () => json({}))).toMatchObject({ ok: false });
    expect(await uploadWorkspaceLogoRequest(ID, file, async () => json({ logoUrl: 5 }))).toMatchObject({ ok: false });
    expect(await uploadWorkspaceLogoRequest(ID, file, async () => new Response("ok"))).toMatchObject({ ok: false });
  });

  it("returns status 0 on network failure", async () => {
    expect(await uploadWorkspaceLogoRequest(ID, file, down)).toMatchObject({ ok: false, status: 0 });
  });
});
