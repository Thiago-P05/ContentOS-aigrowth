import { beforeEach, expect, it, vi } from "vitest";

const { listScripts, listColumns } = vi.hoisted(() => ({ listScripts: vi.fn(), listColumns: vi.fn() }));
vi.mock("@/lib/supabase/repository", () => ({
  listContentScripts: listScripts,
  listScriptWorkflowColumns: listColumns,
}));
import { listMcpScripts } from "@/lib/mcp/scripts";

const script = (id: string, workflowColumnId: string | null, status = "ready") => ({
  id, title: id, workflowColumnId, status, document: { blocks: [], images: [] },
  format: null, scheduledAt: null, targetPlatforms: [], targetConnectionIds: [],
  sourceContentItemId: null, creatorKind: "manual", creatorName: null, creatorAgentId: null,
  createdAt: "", updatedAt: "",
});

beforeEach(() => {
  vi.resetAllMocks();
  listScripts.mockResolvedValue([script("unassigned", null), script("moved", "other"), script("actual", "ready", "idea")]);
  listColumns.mockResolvedValue([{ id: "ready", legacyStatus: "ready" }]);
});

it("filters legacy status by the current active column, never the stale physical status", async () => {
  expect((await listMcpScripts({ status: "ready", limit: 10 })).map((item) => item.id)).toEqual(["actual"]);
  listColumns.mockResolvedValue([]);
  expect(await listMcpScripts({ status: "ready", limit: 10 })).toEqual([]);
});

it("keeps unassigned scripts visible when no status filter is supplied", async () => {
  expect((await listMcpScripts({ limit: 10 })).map((item) => item.id)).toEqual(["unassigned", "moved", "actual"]);
  expect(listColumns).not.toHaveBeenCalled();
});
