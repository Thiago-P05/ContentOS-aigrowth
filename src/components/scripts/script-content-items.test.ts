import { describe, expect, it } from "vitest";
import { contentItemIdsOwnedByOtherScripts, scriptContentItemIds } from "./script-content-items";

describe("script content-item links", () => {
  it("prefers the canonical array and removes duplicates", () => {
    expect(scriptContentItemIds({
      sourceContentItemId: "legacy",
      sourceContentItemIds: ["a", "b", "a"],
    })).toEqual(["a", "b"]);
  });

  it("falls back to the singular alias only for transitional fixtures", () => {
    expect(scriptContentItemIds({ sourceContentItemId: "only" })).toEqual(["only"]);
    expect(scriptContentItemIds({ sourceContentItemId: "stale", sourceContentItemIds: [] })).toEqual([]);
  });

  it("collects pieces owned by the other scripts, excluding the open script", () => {
    expect(contentItemIdsOwnedByOtherScripts([
      { id: "open", sourceContentItemId: "a", sourceContentItemIds: ["a", "missing"] },
      { id: "sibling", sourceContentItemId: "b", sourceContentItemIds: ["b"] },
      { id: "legacy", sourceContentItemId: "c" },
    ], "open")).toEqual(["b", "c"]);
  });
});
