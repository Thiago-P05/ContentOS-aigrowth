import { describe, expect, it } from "vitest";
import {
  DEFAULT_SCRIPTS_VIEW,
  SCRIPTS_VIEW_STORAGE_KEY,
  parseScriptsView,
  readStoredScriptsView,
  writeStoredScriptsView,
} from "./scripts-view-preference";

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  };
}

const blockedStorage = {
  getItem: () => { throw new DOMException("blocked", "SecurityError"); },
  setItem: () => { throw new DOMException("blocked", "SecurityError"); },
};

describe("scripts view preference storage", () => {
  it("defaults to the table view", () => {
    expect(DEFAULT_SCRIPTS_VIEW).toBe("table");
  });

  it("only accepts the two known views", () => {
    expect(parseScriptsView("table")).toBe("table");
    expect(parseScriptsView("kanban")).toBe("kanban");
    expect(parseScriptsView("grid")).toBeNull();
    expect(parseScriptsView(null)).toBeNull();
  });

  it("round-trips the saved view and ignores corrupt values", () => {
    const storage = memoryStorage();
    expect(readStoredScriptsView(storage)).toBeNull();
    expect(writeStoredScriptsView("kanban", storage)).toBe(true);
    expect(storage.data.get(SCRIPTS_VIEW_STORAGE_KEY)).toBe("kanban");
    expect(readStoredScriptsView(storage)).toBe("kanban");
    storage.data.set(SCRIPTS_VIEW_STORAGE_KEY, "{broken");
    expect(readStoredScriptsView(storage)).toBeNull();
  });

  it("tolerates missing or blocked storage", () => {
    expect(readStoredScriptsView(null)).toBeNull();
    expect(writeStoredScriptsView("kanban", null)).toBe(false);
    expect(readStoredScriptsView(blockedStorage)).toBeNull();
    expect(writeStoredScriptsView("kanban", blockedStorage)).toBe(false);
  });
});
