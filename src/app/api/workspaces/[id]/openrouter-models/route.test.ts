import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ security: vi.fn(), read: vi.fn(), write: vi.fn(), catalog: vi.fn() }));
vi.mock("@/lib/request-security", () => ({ enforceWorkspaceRouteSecurity: mocks.security }));
vi.mock("@/lib/workspace-openrouter-models", () => ({
  getWorkspaceOpenRouterModels: mocks.read, updateWorkspaceOpenRouterModels: mocks.write,
}));
vi.mock("@/lib/ai/openrouter-catalog", () => ({ getOpenRouterCatalog: mocks.catalog, MAX_OPENROUTER_MODEL_ID_LENGTH: 256 }));
import { GET, PATCH } from "./route";

const context = { params: Promise.resolve({ id: "workspace" }) };
const request = (method: string, body?: unknown) => new Request("http://localhost/api/workspaces/workspace/openrouter-models", {
  method, headers: { origin: "http://localhost", "content-type": "application/json" },
  body: body === undefined ? undefined : JSON.stringify(body),
});
describe("workspace model API", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.read.mockResolvedValue({ analysis: "old", transcription: null });
    mocks.catalog.mockResolvedValue({ analysis: [{ id: "test/a", name: "A" }], transcription: [{ id: "test/t", name: "T" }] });
  });
  it("retains settings and private caching on catalog outage", async () => {
    mocks.catalog.mockRejectedValue(new Error("private detail"));
    const response = await GET(request("GET"), context);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toMatchObject({ settings: { analysis: "old", transcription: null }, catalog: null });
  });
  it("validates live compatibility before partial writes and supports clearing", async () => {
    expect((await PATCH(request("PATCH", { analysis: "test/t" }), context)).status).toBe(400);
    expect(mocks.write).not.toHaveBeenCalled();
    expect((await PATCH(request("PATCH", { analysis: "test/a" }), context)).status).toBe(204);
    expect(mocks.write).toHaveBeenCalledWith("workspace", { analysis: "test/a" });
    mocks.catalog.mockRejectedValue(new Error());
    expect((await PATCH(request("PATCH", { transcription: null }), context)).status).toBe(204);
    expect((await PATCH(request("PATCH", { analysis: "test/a" }), context)).status).toBe(503);
    expect((await PATCH(request("PATCH", { analysis: "test/a", unknown: null }), context)).status).toBe(400);
  });
  it("does not fetch catalog or write when owner check fails", async () => {
    mocks.read.mockRejectedValue(new Error("private detail"));
    const response = await PATCH(request("PATCH", { analysis: "test/a" }), context);
    expect(response.status).toBe(503);
    expect(mocks.catalog).not.toHaveBeenCalled();
    expect(mocks.write).not.toHaveBeenCalled();
    expect(await response.text()).not.toContain("private detail");
  });
});
