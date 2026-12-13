import { beforeEach, describe, expect, it, vi } from "vitest";

const { enforceSecurity, getScript, updateScript, getConnections, createScript } = vi.hoisted(() => ({
  enforceSecurity: vi.fn(),
  getScript: vi.fn(),
  updateScript: vi.fn(),
  getConnections: vi.fn(),
  createScript: vi.fn(),
}));

vi.mock("@/lib/request-security", async () => ({
  ...await vi.importActual<typeof import("@/lib/request-security")>("@/lib/request-security"),
  enforceApiRouteSecurity: enforceSecurity,
  logRouteError: vi.fn(),
}));
vi.mock("@/lib/supabase/repository", () => ({
  getContentScript: getScript,
  updateContentScript: updateScript,
  getActivePlatformConnections: getConnections,
  createContentScript: createScript,
  listContentScripts: vi.fn(),
  deleteContentScript: vi.fn(),
}));
vi.mock("@/lib/supabase/admin", () => ({ getSupabaseAdmin: vi.fn() }));

import { GET, PATCH } from "@/app/api/scripts/[id]/route";
import { POST as create } from "@/app/api/scripts/route";
import { POST as bulk } from "@/app/api/scripts/bulk/route";
import { SecurityError } from "@/lib/security-error";

const id = "11111111-1111-4111-8111-111111111111";
const historical = "22222222-2222-4222-8222-222222222222";
const active = "33333333-3333-4333-8333-333333333333";
const unavailable = "44444444-4444-4444-8444-444444444444";
const column = "55555555-5555-4555-8555-555555555555";

describe("script routes bypassing session proxy", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    enforceSecurity.mockResolvedValue({ id: "user-1" });
    getScript.mockResolvedValue({ id });
    createScript.mockResolvedValue({ id });
  });

  it("rejects stale drafts both before and during an editor write", async () => {
    const patch = () => PATCH(new Request("https://content.test/api/scripts/" + id, {
      method: "PATCH", headers: { "X-Script-Version": "v1" }, body: JSON.stringify({ title: "New" }),
    }), { params: Promise.resolve({ id }) });
    getScript.mockResolvedValueOnce({ id, updatedAt: "v2" });
    expect((await patch()).status).toBe(409);
    expect(updateScript).not.toHaveBeenCalled();
    getScript.mockResolvedValueOnce({ id, updatedAt: "v1" });
    updateScript.mockResolvedValueOnce(null);
    expect((await patch()).status).toBe(409);
    expect(updateScript).toHaveBeenCalledWith(id, { title: "New", expectedUpdatedAt: "v1" });
  });

  it("marks detail success, missing record, and security failure private and no-store", async () => {
    const get = () => GET(new Request(`https://content.test/api/scripts/${id}`), { params: Promise.resolve({ id }) });
    const success = await get();
    getScript.mockResolvedValueOnce(null);
    const missing = await get();
    enforceSecurity.mockRejectedValueOnce(new SecurityError(401, "Unauthorized"));
    const unauthorized = await get();
    expect([success.status, missing.status, unauthorized.status]).toEqual([200, 404, 401]);
    for (const response of [success, missing, unauthorized]) {
      expect(response.headers.get("cache-control")).toBe("private, no-store");
    }
  });

  it("marks create success, invalid input, and security failure private and no-store", async () => {
    const post = (body: unknown) => create(request(body, "/api/scripts", "POST") as import("next/server").NextRequest);
    const success = await post({ title: "Video" });
    const invalid = await post({ targetConnectionIds: ["invalid"] });
    enforceSecurity.mockRejectedValueOnce(new SecurityError(401, "Unauthorized"));
    const unauthorized = await post({ title: "Video" });
    expect([success.status, invalid.status, unauthorized.status]).toEqual([201, 400, 401]);
    for (const response of [success, invalid, unauthorized]) {
      expect(response.headers.get("cache-control")).toBe("private, no-store");
    }
  });
});

function script() {
  return {
    id, title: "Video", status: "ready", workflowColumnId: column, format: "Video",
    document: { blocks: [{ id: "b1", type: "paragraph", content: "Texto" }], images: [] },
    scheduledAt: null, sourceContentItemId: null, targetPlatforms: ["youtube"],
    targetConnectionIds: [historical], creatorKind: "manual", creatorName: null,
    creatorAgentId: null, createdAt: "2026-03-01T00:00:00.000Z", updatedAt: "2026-03-01T00:00:00.000Z",
  };
}

function request(body: unknown, path = `/api/scripts/${id}`, method = "PATCH") {
  return new Request(`https://content.test${path}`, {
    method, headers: { Origin: "https://content.test", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

function patch(body: unknown, scriptId = id) {
  return PATCH(request(body), { params: Promise.resolve({ id: scriptId }) });
}

describe("script detail PATCH", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    enforceSecurity.mockResolvedValue({ id: "user-1" });
    getScript.mockResolvedValue(script());
    getConnections.mockResolvedValue([{ id: active, platform: "instagram" }]);
    updateScript.mockImplementation(async (_id: string, input: object) => ({ ...script(), ...input }));
  });

  it("accepts the full uploaded payload with an inactive historical account and preserves its platform", async () => {
    const { createdAt, updatedAt, id: scriptId, ...payload } = script();
    void createdAt; void updatedAt; void scriptId;
    const response = await patch({ ...payload, status: "uploaded", workflowColumnId: column });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ status: "uploaded", targetConnectionIds: [historical], targetPlatforms: ["youtube"] });
    expect(updateScript).toHaveBeenCalledWith(id, expect.objectContaining({ status: "uploaded", workflowColumnId: column, targetConnectionIds: [historical], targetPlatforms: ["youtube"] }));
    expect(enforceSecurity).toHaveBeenCalledWith(expect.any(Request), { bucket: "scripts-write", rateLimit: { limit: 80, windowSeconds: 60 } });
  });

  it("updates status, column and title without querying active connections when targets are omitted", async () => {
    const response = await patch({ status: "uploaded", workflowColumnId: column, title: "Nuevo" });
    expect(response.status).toBe(200);
    expect(getConnections).not.toHaveBeenCalled();
    expect(updateScript).toHaveBeenCalledWith(id, { status: "uploaded", workflowColumnId: column, title: "Nuevo" });
  });

  it("accepts explicit null in create, detail and bulk writes", async () => {
    createScript.mockResolvedValue({ ...script(), workflowColumnId: null });
    expect((await create(request({ workflowColumnId: null }, "/api/scripts", "POST") as import("next/server").NextRequest)).status).toBe(201);
    expect(createScript).toHaveBeenCalledWith({ workflowColumnId: null });
    expect((await patch({ workflowColumnId: null })).status).toBe(200);
    expect(updateScript).toHaveBeenLastCalledWith(id, { workflowColumnId: null });
    expect((await bulk(request({ action: "set_workflow_column", ids: [id], workflowColumnId: null }, "/api/scripts/bulk", "POST"))).status).toBe(200);
    expect(updateScript).toHaveBeenLastCalledWith(id, { workflowColumnId: null });
  });

  it("allows retaining an inactive account while adding an active one and merges platforms", async () => {
    const response = await patch({ targetConnectionIds: [historical, active], targetPlatforms: [] });
    expect(response.status).toBe(200);
    expect(updateScript).toHaveBeenCalledWith(id, { targetConnectionIds: [historical, active], targetPlatforms: ["youtube", "instagram"] });
  });

  it("derives platforms for active targets and permits removing historical accounts or clearing targets", async () => {
    expect((await patch({ targetConnectionIds: [active], targetPlatforms: [] })).status).toBe(200);
    expect(updateScript).toHaveBeenLastCalledWith(id, { targetConnectionIds: [active], targetPlatforms: ["instagram"] });
    expect((await patch({ targetConnectionIds: [] })).status).toBe(200);
    expect(updateScript).toHaveBeenLastCalledWith(id, { targetConnectionIds: [], targetPlatforms: [] });
  });

  it("rejects newly selected unavailable IDs even when mixed with historical IDs", async () => {
    for (const ids of [[unavailable], [historical, unavailable]]) {
      const response = await patch({ targetConnectionIds: ids, targetPlatforms: ["youtube"] });
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: "Una o mas cuentas seleccionadas no estan disponibles." });
    }
    expect(updateScript).not.toHaveBeenCalled();
  });

  it("rejects invalid IDs and payloads before reads or writes", async () => {
    expect((await patch({ targetConnectionIds: [active] }, "invalid")).status).toBe(400);
    expect((await patch({ targetConnectionIds: [historical, historical] })).status).toBe(400);
    expect((await patch({ targetConnectionIds: ["not-a-uuid"] })).status).toBe(400);
    const overLimit = Array.from({ length: 51 }, (_, index) => `66666666-6666-4666-8666-${String(index).padStart(12, "0")}`);
    expect((await patch({ targetConnectionIds: overLimit })).status).toBe(400);
    expect((await patch({})).status).toBe(400);
    expect(getScript).not.toHaveBeenCalled();
    expect(getConnections).not.toHaveBeenCalled();
    expect(updateScript).not.toHaveBeenCalled();
  });

  it("returns 404 for a missing script without updates or connection lookups", async () => {
    getScript.mockResolvedValue(null);
    expect((await patch({ targetConnectionIds: [active] })).status).toBe(404);
    expect(getConnections).not.toHaveBeenCalled();
    expect(updateScript).not.toHaveBeenCalled();
  });

  it("still returns 404 if the script disappears before update", async () => {
    updateScript.mockResolvedValue(null);
    expect((await patch({ title: "Nuevo" })).status).toBe(404);
  });

  it("honors security errors before any reads or writes", async () => {
    enforceSecurity.mockRejectedValue(new SecurityError(429, "Limite excedido."));
    const response = await patch({ title: "Nuevo" });
    expect(response.status).toBe(429);
    expect(getScript).not.toHaveBeenCalled();
    expect(getConnections).not.toHaveBeenCalled();
    expect(updateScript).not.toHaveBeenCalled();
  });

  it("keeps create and bulk append restricted to active accounts", async () => {
    const created = await create(request({ title: "Video", targetConnectionIds: [historical] }, "/api/scripts", "POST") as import("next/server").NextRequest);
    const appended = await bulk(request({ action: "append_target_connection", ids: [id], targetConnectionId: historical }, "/api/scripts/bulk", "POST"));
    expect(created.status).toBe(400);
    expect(appended.status).toBe(400);
    expect(createScript).not.toHaveBeenCalled();
    expect(updateScript).not.toHaveBeenCalled();
  });
});
