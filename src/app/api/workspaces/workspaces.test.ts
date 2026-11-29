import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "./route";
import { POST as activate } from "./active/route";
import { SecurityError } from "@/lib/security-error";

const mocks = vi.hoisted(() => ({ list: vi.fn(), create: vi.fn(), resolve: vi.fn() }));
vi.mock("@/lib/workspaces", () => ({
  listWorkspaces: mocks.list, createWorkspace: mocks.create, resolveWorkspace: mocks.resolve,
  ACTIVE_WORKSPACE_COOKIE: "contentos_active_workspace",
  workspaceIdPattern: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
}));

const id = "11111111-1111-4111-8111-111111111111";
function post(body: unknown) {
  return new Request("http://localhost:3000/api/workspaces", {
    method: "POST", headers: { origin: "http://localhost:3000", "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}
describe("workspace endpoints", () => {
  beforeEach(() => vi.resetAllMocks());
  it("returns 401 without a session", async () => {
    mocks.list.mockRejectedValue(new SecurityError(401, "Unauthorized"));
    expect((await GET()).status).toBe(401);
  });
  it("rejects owner and logo tampering", async () => {
    expect((await POST(post({ name: "x", owner_id: "attacker" }))).status).toBe(400);
    expect((await POST(post({ name: "x", logo_path: "x" }))).status).toBe(400);
    expect(mocks.create).not.toHaveBeenCalled();
  });
  it("trims name for creation", async () => {
    mocks.create.mockResolvedValue({ id, name: "Name" });
    expect((await POST(post({ name: " Name " }))).status).toBe(201);
    expect(mocks.create).toHaveBeenCalledWith("Name");
  });
  it("does not set active cookie for another owner's workspace", async () => {
    mocks.resolve.mockResolvedValue(null);
    const response = await activate(post({ workspaceId: id }));
    expect(response.status).toBe(404);
    expect(response.headers.get("set-cookie")).toBeNull();
  });
  it("sets an httpOnly lax cookie only after resolving ownership", async () => {
    mocks.resolve.mockResolvedValue({ id });
    const response = await activate(post({ workspaceId: id }));
    expect(mocks.resolve).toHaveBeenCalledWith(id);
    expect(response.headers.get("set-cookie")).toMatch(/HttpOnly/i);
    expect(response.headers.get("set-cookie")).toMatch(/SameSite=lax/i);
  });
});
