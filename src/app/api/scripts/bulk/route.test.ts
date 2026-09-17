import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const {
  enforceSecurityMock,
  getScriptMock,
  updateScriptMock,
  deleteScriptMock,
  getConnectionsMock,
  removeMock,
} = vi.hoisted(() => ({
  enforceSecurityMock: vi.fn(),
  getScriptMock: vi.fn(),
  updateScriptMock: vi.fn(),
  deleteScriptMock: vi.fn(),
  getConnectionsMock: vi.fn(),
  removeMock: vi.fn(),
}));

vi.mock("@/lib/request-security", async () => {
  const actual = await vi.importActual<typeof import("@/lib/request-security")>(
    "@/lib/request-security",
  );
  return {
    ...actual,
    enforceApiRouteSecurity: enforceSecurityMock,
    logRouteError: vi.fn(),
  };
});

vi.mock("@/lib/supabase/repository", () => ({
  getContentScript: getScriptMock,
  updateContentScript: updateScriptMock,
  deleteContentScript: deleteScriptMock,
  getActivePlatformConnections: getConnectionsMock,
}));

vi.mock("@/lib/supabase/admin", () => ({
  getSupabaseAdmin: () => ({
    storage: { from: () => ({ remove: removeMock }) },
  }),
}));

import { POST } from "@/app/api/scripts/bulk/route";

const ids = Array.from({ length: 3 }, (_, index) => `11111111-1111-4111-8111-11111111111${index}`);
const extraIds = Array.from({ length: 51 }, (_, index) => `22222222-2222-4222-8222-${String(index).padStart(12, "0")}`);
const connectionId = "33333333-3333-4333-8333-333333333333";
const columnId = "44444444-4444-4444-8444-444444444444";

function script(id: string) {
  return {
    id,
    title: "Hook",
    document: { blocks: [{ id: "b1", type: "paragraph", content: "hola" }], images: [] },
    status: "drafting",
    workflowColumnId: columnId,
    format: "Reel",
    scheduledAt: null,
    sourceContentItemId: null,
    targetPlatforms: ["instagram"],
    targetConnectionIds: [],
    creatorKind: "manual",
    creatorName: "Thiago",
    creatorAgentId: null,
    createdAt: "2026-03-01T00:00:00.000Z",
    updatedAt: "2026-03-02T00:00:00.000Z",
  };
}

function request(body: unknown) {
  return new NextRequest("https://content.test/api/scripts/bulk", {
    method: "POST",
    headers: { Origin: "https://content.test", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("script bulk route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    enforceSecurityMock.mockResolvedValue({ id: "user-1" });
    getConnectionsMock.mockResolvedValue([{ id: connectionId, platform: "instagram" }]);
    getScriptMock.mockImplementation(async (id: string) => script(id));
    updateScriptMock.mockImplementation(async (id: string, input: Record<string, unknown>) => ({
      ...script(id),
      ...input,
      document: { blocks: [{ id: "b1", type: "paragraph", content: "hola" }], images: [] },
    }));
    deleteScriptMock.mockResolvedValue(true);
    removeMock.mockResolvedValue({ error: null });
  });

  it("rejects empty, duplicate, malformed, and over-limit id sets before writes", async () => {
    const empty = await POST(request({ action: "delete", ids: [] }));
    const duplicate = await POST(request({ action: "delete", ids: [ids[0], ids[0]] }));
    const malformed = await POST(request({ action: "delete", ids: ["not-a-uuid"] }));
    const overLimit = await POST(request({ action: "delete", ids: extraIds }));

    expect(empty.status).toBe(400);
    expect(duplicate.status).toBe(400);
    expect(malformed.status).toBe(400);
    expect(overLimit.status).toBe(400);
    expect(deleteScriptMock).not.toHaveBeenCalled();
    expect(updateScriptMock).not.toHaveBeenCalled();
  });

  it("uses the bulk write rate-limit bucket", async () => {
    await POST(request({ action: "set_workflow_column", ids, workflowColumnId: columnId }));
    expect(enforceSecurityMock).toHaveBeenCalledWith(expect.any(Request), {
      bucket: "scripts-bulk-write",
      rateLimit: { limit: 10, windowSeconds: 60 },
    });
  });

  it("keeps confirmed results when one item fails and never exceeds four workers", async () => {
    let active = 0;
    let maxActive = 0;
    updateScriptMock.mockImplementation(async (id: string) => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await Promise.resolve();
      active -= 1;
      if (id === ids[1]) throw new Error("db down");
      return script(id);
    });

    const manyIds = Array.from({ length: 8 }, (_, index) => `55555555-5555-4555-8555-${String(index).padStart(12, "0")}`);
    manyIds[1] = ids[1];
    const response = await POST(request({ action: "set_workflow_column", ids: manyIds, workflowColumnId: columnId }));
    const payload = await response.json() as { results: Array<{ id: string; outcome: string }> };

    expect(response.status).toBe(200);
    expect(payload.results[1]).toMatchObject({ id: ids[1], outcome: "failed", code: "update_failed" });
    expect(payload.results.filter((result) => result.outcome === "updated")).toHaveLength(7);
    expect(maxActive).toBeLessThanOrEqual(4);
  });

  it("returns deleted with failed asset cleanup instead of rolling back", async () => {
    getScriptMock.mockResolvedValue({
      ...script(ids[0]),
      document: {
        blocks: [{ id: "b1", type: "paragraph", content: "hola" }],
        images: [{ id: "img", storagePath: `scripts/${ids[0]}/66666666-6666-4666-8666-666666666666.png`, alt: "ref" }],
      },
    });
    removeMock.mockResolvedValue({ error: { message: "storage" } });

    const response = await POST(request({ action: "delete", ids: [ids[0]] }));
    const payload = await response.json() as { results: Array<{ outcome: string; assetCleanup?: string }> };

    expect(response.status).toBe(200);
    expect(deleteScriptMock).toHaveBeenCalledWith(ids[0]);
    expect(payload.results[0]).toEqual({ id: ids[0], outcome: "deleted", assetCleanup: "failed" });
  });
});
