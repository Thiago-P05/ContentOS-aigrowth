import { describe, expect, it } from "vitest";
import { filterScripts, scriptMatchesWorkflowFilter, type ScriptListFilters } from "./scripts-list-filters";
import {
  NO_WORKFLOW_STATE_LABEL,
  WORKFLOW_COLUMN_DELETE_KEEPS_SCRIPTS,
  activeWorkflowColumns,
  clearWorkflowColumnFromScripts,
  countScriptsByWorkflowColumn,
  isReservedWorkflowStateName,
  pruneHiddenColumnIds,
  resolveWorkflowColumnId,
  safeWorkflowFilter,
  workflowColumnDeleteImpact,
  workflowColumnDeletedNotice,
  workflowStateOptions,
} from "./workflow-states";

function column(id: string, name: string, position: number, lifecycle: "active" | "archived" = "active") {
  return { id, name, position, lifecycle };
}

const noFilters: ScriptListFilters = { query: "", workflowColumnId: "all", format: "all", platform: "all", connectionId: "all" };

function script(id: string, workflowColumnId: string | null) {
  return { id, title: id, creatorName: null, workflowColumnId, format: null, targetPlatforms: [] as never[], targetConnectionIds: [] as string[] };
}

describe("workflow state options", () => {
  it("puts «Sin estado» first and keeps configured names, never a fixed enumeration", () => {
    expect(workflowStateOptions([column("a", "Mi bandeja", 0), column("b", "Revisión legal", 1)])).toEqual([
      { id: null, name: NO_WORKFLOW_STATE_LABEL },
      { id: "a", name: "Mi bandeja" },
      { id: "b", name: "Revisión legal" },
    ]);
    expect(workflowStateOptions([])).toEqual([{ id: null, name: "Sin estado" }]);
  });

  it("only uses active columns, in configured order", () => {
    const columns = [column("late", "Tarde", 20), column("old", "Vieja", 5, "archived"), column("early", "Temprano", 10)];
    expect(activeWorkflowColumns(columns).map((item) => item.id)).toEqual(["early", "late"]);
  });

  it("reserves «Sin estado» regardless of case and spacing", () => {
    expect(isReservedWorkflowStateName("Sin estado")).toBe(true);
    expect(isReservedWorkflowStateName("  SIN   ESTADO ")).toBe(true);
    expect(isReservedWorkflowStateName("Sin estados")).toBe(false);
    expect(isReservedWorkflowStateName("Estado")).toBe(false);
  });
});

describe("resolveWorkflowColumnId / safeWorkflowFilter", () => {
  const known = new Set(["a", "b"]);

  it("treats null and columns that are no longer active as «Sin estado»", () => {
    expect(resolveWorkflowColumnId("a", known)).toBe("a");
    expect(resolveWorkflowColumnId(null, known)).toBeNull();
    expect(resolveWorkflowColumnId("deleted", known)).toBeNull();
  });

  it("keeps all/none/known filters and falls back to all for a zombie id", () => {
    expect(safeWorkflowFilter("all", known)).toBe("all");
    expect(safeWorkflowFilter("none", known)).toBe("none");
    expect(safeWorkflowFilter("b", known)).toBe("b");
    expect(safeWorkflowFilter("deleted", known)).toBe("all");
  });
});

describe("workflow filter", () => {
  const scripts = [script("in-a", "a"), script("in-b", "b"), script("loose", null), script("orphan", "archived-col")];
  const known = new Set(["a", "b"]);
  const ids = (items: Array<{ id: string }>) => items.map((item) => item.id);

  it("«none» matches scripts without state; a column id matches only that column", () => {
    // Sin conocer las columnas activas, solo `null` es «Sin estado».
    expect(ids(filterScripts(scripts, { ...noFilters, workflowColumnId: "none" }))).toEqual(["loose"]);
    expect(ids(filterScripts(scripts, { ...noFilters, workflowColumnId: "a" }))).toEqual(["in-a"]);
    expect(ids(filterScripts(scripts, noFilters))).toEqual(["in-a", "in-b", "loose", "orphan"]);
  });

  it("counts scripts pointing to a column that is no longer active as «Sin estado» when columns are known", () => {
    expect(ids(filterScripts(scripts, { ...noFilters, workflowColumnId: "none", knownWorkflowColumnIds: known }))).toEqual(["loose", "orphan"]);
    expect(scriptMatchesWorkflowFilter(script("orphan", "archived-col"), "archived-col", known)).toBe(false);
  });
});

describe("column deletion bookkeeping", () => {
  it("only clears workflowColumnId of the scripts in the deleted column", () => {
    const original = [
      { id: "1", workflowColumnId: "gone" as string | null, title: "Texto", scheduledAt: "2026-11-30T12:00:00.000Z", sourceContentItemId: "post-1", updatedAt: "u1" },
      { id: "2", workflowColumnId: "stay" as string | null, title: "Otro", scheduledAt: null, sourceContentItemId: null, updatedAt: "u2" },
      { id: "3", workflowColumnId: null, title: "Libre", scheduledAt: null, sourceContentItemId: null, updatedAt: "u3" },
    ];
    const next = clearWorkflowColumnFromScripts(original, "gone");

    expect(next[0]).toEqual({ ...original[0], workflowColumnId: null });
    expect(next[1]).toBe(original[1]);
    expect(next[2]).toBe(original[2]);
    expect(original[0].workflowColumnId).toBe("gone");
  });

  it("counts scripts per column ignoring scripts without state", () => {
    const counts = countScriptsByWorkflowColumn([{ workflowColumnId: "a" }, { workflowColumnId: "a" }, { workflowColumnId: null }, { workflowColumnId: "b" }]);
    expect(counts.get("a")).toBe(2);
    expect(counts.get("b")).toBe(1);
    expect(counts.has("null")).toBe(false);
  });

  it("prunes hidden ids that no longer match a column", () => {
    expect([...pruneHiddenColumnIds(new Set(["a", "gone", "b"]), [{ id: "a" }, { id: "b" }])]).toEqual(["a", "b"]);
    expect(pruneHiddenColumnIds(new Set(), [{ id: "a" }]).size).toBe(0);
  });

  it("states that scripts are kept and move to «Sin estado»", () => {
    expect(WORKFLOW_COLUMN_DELETE_KEEPS_SCRIPTS).toBe("Los guiones de este estado no se eliminan: pasarán a «Sin estado».");
    expect(workflowColumnDeleteImpact("Ideas", 10)).toBe("Ahora hay 10 guiones en «Ideas»; conservan su texto, redes, cuentas y fechas.");
    expect(workflowColumnDeleteImpact("Ideas", 1)).toBe("Ahora hay 1 guion en «Ideas»; conservan su texto, redes, cuentas y fechas.");
    expect(workflowColumnDeleteImpact("Ideas", 0)).toBe("Ahora no hay guiones en «Ideas».");
    expect(workflowColumnDeletedNotice("Ideas", 10)).toBe("Estado «Ideas» eliminado. 10 guiones pasaron a «Sin estado».");
    expect(workflowColumnDeletedNotice("Ideas", 1)).toBe("Estado «Ideas» eliminado. 1 guion pasó a «Sin estado».");
    expect(workflowColumnDeletedNotice("Ideas", 0)).toBe("Estado «Ideas» eliminado.");
  });
});
