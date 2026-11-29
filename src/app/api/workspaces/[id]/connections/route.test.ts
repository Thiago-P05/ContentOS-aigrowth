import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";
import { POST } from "./[connectionId]/disconnect/route";
import { SecurityError } from "@/lib/security-error";

const mocks = vi.hoisted(() => ({ list: vi.fn(), disconnect: vi.fn() }));
vi.mock("@/lib/workspace-connections", () => ({ listWorkspaceConnections: mocks.list, disconnectWorkspaceConnection: mocks.disconnect }));
const a = "11111111-1111-4111-8111-111111111111";
const b = "22222222-2222-4222-8222-222222222222";
describe("workspace connections API", () => {
  beforeEach(() => vi.resetAllMocks());
  it("returns no-store JSON and delegates scope to service", async () => {
    mocks.list.mockResolvedValue({ connections: [], providers: { instagram: true, tiktok: false, youtube: true } });
    const response = await GET(new Request("https://app.test/"), { params: Promise.resolve({ id: a }) });
    expect(mocks.list).toHaveBeenCalledWith(a);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ connections: [], providers: { instagram: true, tiktok: false, youtube: true } });
  });
  it("rejects unauthorized access", async () => {
    mocks.list.mockRejectedValue(new SecurityError(401, "Unauthorized"));
    expect((await GET(new Request("https://app.test/"), { params: Promise.resolve({ id: a }) })).status).toBe(401);
  });
  it("rejects CSRF and passes both ids to disconnect", async () => {
    const params = Promise.resolve({ id: a, connectionId: b });
    expect((await POST(new Request("https://app.test/", { method: "POST", headers: { origin: "https://evil.test" } }), { params })).status).toBe(403);
    expect(mocks.disconnect).not.toHaveBeenCalled();
    mocks.disconnect.mockResolvedValue(undefined);
    expect((await POST(new Request("https://app.test/", { method: "POST", headers: { origin: "https://app.test" } }), { params })).status).toBe(200);
    expect(mocks.disconnect).toHaveBeenCalledWith(a, b);
  });
  it("returns 404 for a connection outside the workspace", async () => {
    mocks.disconnect.mockRejectedValue(new SecurityError(404, "Not found"));
    const response = await POST(new Request("https://app.test/", { method: "POST", headers: { origin: "https://app.test" } }), { params: Promise.resolve({ id: a, connectionId: b }) });
    expect(response.status).toBe(404);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });
});
