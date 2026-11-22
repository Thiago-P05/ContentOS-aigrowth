import { describe, expect, it } from "vitest";
import {
  LEGACY_ACCOUNTS_HREF,
  LEGACY_DESTINATIONS,
  LEGACY_HEADING_ID,
  LEGACY_SECONDARY_DESTINATIONS,
  isLegacyWorkspaceActive,
} from "./legacy-history-model";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
// Has letters, so changing its case really produces a different string.
const C = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

describe("isLegacyWorkspaceActive", () => {
  it("is true only when the active id is exactly the linked one", () => {
    expect(isLegacyWorkspaceActive(A, A)).toBe(true);
    expect(isLegacyWorkspaceActive(C, C)).toBe(true);
  });

  it.each([
    ["another workspace is active", B, A],
    ["nothing is active", null, A],
    ["nothing is active (undefined)", undefined, A],
    ["no link", A, null],
    ["no link (undefined)", A, undefined],
    ["neither", null, null],
    ["neither (undefined)", undefined, undefined],
    ["both empty", "", ""],
    ["a different case", C, C.toUpperCase()],
    ["a different case (reversed)", C.toUpperCase(), C],
    ["surrounding whitespace", A, ` ${A}`],
    ["a prefix", A, A.slice(0, 8)],
  ])("is false when %s", (_label, active, legacy) => {
    expect(isLegacyWorkspaceActive(active, legacy)).toBe(false);
  });
});

describe("legacy destinations", () => {
  const all = [...LEGACY_DESTINATIONS.map((destination) => destination.href), ...LEGACY_SECONDARY_DESTINATIONS.map((destination) => destination.href)];

  it("offers the history in a fixed order, with «Cuentas anteriores» pointing at /account", () => {
    expect(LEGACY_DESTINATIONS.map((destination) => [destination.label, destination.href])).toEqual([
      ["Dashboard", "/dashboard"],
      ["Biblioteca", "/content"],
      ["Guiones", "/scripts"],
      ["Calendario", "/calendar"],
      ["Cuentas anteriores", "/account"],
    ]);
    expect(LEGACY_ACCOUNTS_HREF).toBe("/account");
  });

  it("keeps Público and Agentes as secondary destinations", () => {
    expect(LEGACY_SECONDARY_DESTINATIONS.map((destination) => [destination.label, destination.href])).toEqual([
      ["Público", "/audience"],
      ["Agentes", "/agents"],
    ]);
  });

  it("only has same-origin, query-free paths that never point back into the workspace flow", () => {
    expect(new Set(all).size).toBe(all.length);
    for (const href of all) {
      expect(href).toMatch(/^\/[a-z]+$/);
      expect(href.startsWith("/workspaces")).toBe(false);
    }
  });

  it("has a unique id per destination and a stable heading id", () => {
    const ids = LEGACY_DESTINATIONS.map((destination) => destination.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(LEGACY_HEADING_ID).toBe("workspace-legacy-heading");
  });
});
