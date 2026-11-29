import { describe, expect, it } from "vitest";
import {
  SCRIPT_PLATFORM_FILTER_OPTIONS,
  filterScripts,
  scriptMatchesPlatformFilter,
  type ScriptListFilters,
} from "./scripts-list-filters";
import type { ScriptTargetPlatform } from "@/lib/scripts";

function script(
  id: string,
  overrides: Partial<{
    title: string;
    creatorName: string | null;
    workflowColumnId: string;
    format: string | null;
    targetPlatforms: ScriptTargetPlatform[];
    targetConnectionIds: string[];
  }> = {},
) {
  return {
    id,
    title: id,
    creatorName: null,
    workflowColumnId: "draft",
    format: null,
    targetPlatforms: [] as ScriptTargetPlatform[],
    targetConnectionIds: [] as string[],
    ...overrides,
  };
}

const noFilters: ScriptListFilters = { query: "", workflowColumnId: "all", format: "all", platform: "all", connectionId: "all" };
const ids = (scripts: Array<{ id: string }>) => scripts.map((item) => item.id);

describe("scripts platform filter options", () => {
  it("offers canonical labels for every script platform plus all and none", () => {
    expect(SCRIPT_PLATFORM_FILTER_OPTIONS.map(({ value, label }) => [value, label])).toEqual([
      ["all", "Todas"],
      ["instagram", "Instagram"],
      ["tiktok", "TikTok"],
      ["youtube", "YouTube"],
      ["linkedin", "LinkedIn"],
      ["none", "Sin red"],
    ]);
  });
});

describe("scriptMatchesPlatformFilter", () => {
  it("matches a multi-network script when any of its networks is chosen", () => {
    const multi = script("multi", { targetPlatforms: ["instagram", "linkedin"] });
    expect(scriptMatchesPlatformFilter(multi, "instagram")).toBe(true);
    expect(scriptMatchesPlatformFilter(multi, "linkedin")).toBe(true);
    expect(scriptMatchesPlatformFilter(multi, "tiktok")).toBe(false);
    expect(scriptMatchesPlatformFilter(multi, "none")).toBe(false);
    expect(scriptMatchesPlatformFilter(multi, "all")).toBe(true);
  });

  it("uses explicit script networks, not the platform of assigned accounts", () => {
    const accountOnly = script("account-only", { targetPlatforms: [], targetConnectionIds: ["ig-account"] });
    expect(scriptMatchesPlatformFilter(accountOnly, "instagram")).toBe(false);
    expect(scriptMatchesPlatformFilter(accountOnly, "none")).toBe(true);
  });

  it("does not match unknown platform values", () => {
    expect(scriptMatchesPlatformFilter(script("a", { targetPlatforms: ["youtube"] }), "facebook")).toBe(false);
  });
});

describe("filterScripts", () => {
  const scripts = [
    script("ig-reel", { title: "Reel de lanzamiento", workflowColumnId: "ready", format: "Reel", targetPlatforms: ["instagram"], targetConnectionIds: ["ig-1"] }),
    script("multi", { title: "Idea multired", workflowColumnId: "ready", format: "Reel", targetPlatforms: ["instagram", "tiktok", "linkedin"], targetConnectionIds: ["ig-1", "tt-1"], creatorName: "Ana" }),
    script("yt", { title: "Tutorial largo", workflowColumnId: "draft", format: "Entrevista", targetPlatforms: ["youtube"], targetConnectionIds: ["yt-1"] }),
    script("loose", { title: "Sin destino", workflowColumnId: "draft", format: "Reel" }),
  ];

  it("returns everything with neutral filters", () => {
    expect(ids(filterScripts(scripts, noFilters))).toEqual(["ig-reel", "multi", "yt", "loose"]);
  });

  it("filters by network including multi-network scripts", () => {
    expect(ids(filterScripts(scripts, { ...noFilters, platform: "instagram" }))).toEqual(["ig-reel", "multi"]);
    expect(ids(filterScripts(scripts, { ...noFilters, platform: "tiktok" }))).toEqual(["multi"]);
    expect(ids(filterScripts(scripts, { ...noFilters, platform: "linkedin" }))).toEqual(["multi"]);
    expect(ids(filterScripts(scripts, { ...noFilters, platform: "youtube" }))).toEqual(["yt"]);
    expect(ids(filterScripts(scripts, { ...noFilters, platform: "none" }))).toEqual(["loose"]);
  });

  it("combines network with search, state, format and account", () => {
    expect(ids(filterScripts(scripts, { ...noFilters, platform: "instagram", query: "ana" }))).toEqual(["multi"]);
    expect(ids(filterScripts(scripts, { ...noFilters, platform: "instagram", workflowColumnId: "ready", format: "Reel" }))).toEqual(["ig-reel", "multi"]);
    expect(ids(filterScripts(scripts, { ...noFilters, platform: "instagram", connectionId: "tt-1" }))).toEqual(["multi"]);
    expect(ids(filterScripts(scripts, { ...noFilters, platform: "youtube", format: "Reel" }))).toEqual([]);
    expect(ids(filterScripts(scripts, { ...noFilters, platform: "none", workflowColumnId: "draft", format: "Reel" }))).toEqual(["loose"]);
  });
});
