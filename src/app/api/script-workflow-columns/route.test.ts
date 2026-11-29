import { beforeEach, describe, expect, it, vi } from "vitest";
const { security, create, rename, remove } = vi.hoisted(() => ({
  security: vi.fn(), create: vi.fn(), rename: vi.fn(), remove: vi.fn(),
}));
vi.mock("@/lib/request-security", async () => ({
  ...await vi.importActual<typeof import("@/lib/request-security")>("@/lib/request-security"),
  enforceApiRouteSecurity: security, logRouteError: vi.fn(),
}));
vi.mock("@/lib/supabase/repository", () => ({
  createScriptWorkflowColumn: create, renameScriptWorkflowColumn: rename,
  deleteScriptWorkflowColumn: remove, listScriptWorkflowColumns: vi.fn(),
}));
import { POST } from "@/app/api/script-workflow-columns/route";
import { DELETE, PATCH } from "@/app/api/script-workflow-columns/[id]/route";
import { SecurityError } from "@/lib/security-error";
const id = "11111111-1111-4111-8111-111111111111";
const props = (value = id) => ({ params: Promise.resolve({ id: value }) });
const request = (method: string, body?: unknown) => new Request("https://example.test/api/script-workflow-columns", {
  method, headers: { origin: "https://example.test", "content-type": "application/json" },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});

describe("workflow column routes", () => {
  beforeEach(() => { vi.resetAllMocks(); security.mockResolvedValue({}); remove.mockResolvedValue(true); });
  it("uses PATCH security and returns an empty 204", async () => {
    const response = await DELETE(request("DELETE"), props());
    expect(response.status).toBe(204);
    expect(await response.text()).toBe("");
    expect(security).toHaveBeenCalledWith(expect.any(Request), { bucket: "script-workflow-columns-write", rateLimit: { limit: 40, windowSeconds: 60 } });
    expect(remove).toHaveBeenCalledWith(id);
  });
  it("rejects invalid IDs, missing columns and unauthorized requests", async () => {
    expect((await DELETE(request("DELETE"), props("invalid"))).status).toBe(400);
    expect(remove).not.toHaveBeenCalled();
    remove.mockResolvedValue(false);
    expect((await DELETE(request("DELETE"), props())).status).toBe(404);
    security.mockRejectedValue(new SecurityError(403, "Forbidden"));
    expect((await DELETE(request("DELETE"), props())).status).toBe(403);
    expect(remove).toHaveBeenCalledTimes(1);
  });
  it("refuses the reserved label on creation and rename", async () => {
    expect((await POST(request("POST", { name: " SIN   ESTADO " }) as import("next/server").NextRequest)).status).toBe(400);
    expect((await PATCH(request("PATCH", { name: "Sin estado" }), props())).status).toBe(400);
    expect(create).not.toHaveBeenCalled();
    expect(rename).not.toHaveBeenCalled();
  });
});
