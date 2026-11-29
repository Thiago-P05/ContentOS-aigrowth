import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ load: vi.fn() }));
vi.mock("@/app/workspaces/workspaces-data", () => ({ loadWorkspacesPage: m.load }));
import { GET } from "./route";

beforeEach(() => m.load.mockReset());
describe("workspace navigation", () => {
  it("returns only the navigation DTO and no loader or row extras", async () => {
    m.load.mockResolvedValue({ status: "ready", workspaces: [{ id: "id", name: "Name", logoUrl: null, token: "secret" }], activeWorkspaceId: "id", legacyWorkspaceId: "id", session: "secret" });
    const response = await GET();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ workspaces: [{ id: "id", name: "Name", logoUrl: null }], activeWorkspaceId: "id", legacyWorkspaceId: "id" });
    expect(m.load).toHaveBeenCalledTimes(1);
  });
  it("omits absent legacy binding", async () => {
    m.load.mockResolvedValue({ status: "ready", workspaces: [], activeWorkspaceId: null, legacyWorkspaceId: null });
    expect(await (await GET()).json()).toEqual({ workspaces: [], activeWorkspaceId: null });
  });
  it.each([["unauthenticated", 401], ["unavailable", 503]])("maps %s safely to %s", async (status, code) => {
    m.load.mockResolvedValue({ status });
    const response = await GET();
    expect(response.status).toBe(code);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ error: code === 401 ? "Unauthorized" : "Unavailable" });
  });
});
