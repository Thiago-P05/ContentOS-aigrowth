import { describe, expect, it } from "vitest";
import { settingsRedirect } from "./settings-model";
import type { WorkspacesPageData } from "./workspaces-types";

// Letters on purpose: the case-sensitivity cases below need an id that changes when upper-cased.
const LEGACY = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OTHER = "22222222-2222-4222-8222-222222222222";
const STRANGER = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

const workspaces = [
  { id: LEGACY, name: "AI Growth", logoUrl: null },
  { id: OTHER, name: "Marca B", logoUrl: null },
];

const ready = (data: Partial<Extract<WorkspacesPageData, { status: "ready" }>> = {}): WorkspacesPageData => ({
  status: "ready",
  workspaces,
  activeWorkspaceId: LEGACY,
  legacyWorkspaceId: LEGACY,
  ...data,
});

const connected = (workspaceId: string | null) => ({ kind: "connected" as const, platform: "instagram" as const, workspaceId });
const failed = (workspaceId: string | null) => ({ kind: "error" as const, workspaceId });

describe("settingsRedirect: the workspace that owns the history is managed in /account", () => {
  it("redirects there when it is active and nothing relevant came back from a provider", () => {
    expect(settingsRedirect(ready(), null)).toBe("/account");
  });

  it.each([
    ["a success for the same workspace", connected(LEGACY)],
    ["a success without a workspace", connected(null)],
    ["a success for a workspace that is not the user's", connected(STRANGER)],
  ])("redirects there for %s (nothing relevant to say)", (_label, callback) => {
    expect(settingsRedirect(ready(), callback)).toBe("/account");
  });

  it("keeps a generic failure as the `?error=oauth` that /account understands", () => {
    expect(settingsRedirect(ready(), failed(null))).toBe("/account?error=oauth");
    expect(settingsRedirect(ready(), failed(STRANGER))).toBe("/account?error=oauth");
    expect(settingsRedirect(ready(), failed(LEGACY))).toBe("/account?error=oauth");
  });

  it.each([
    ["a success", connected(OTHER)],
    ["a failure", failed(OTHER)],
  ])("renders instead, for the notice with its explicit activation, when %s names another of the user's workspaces", (_label, callback) => {
    expect(settingsRedirect(ready(), callback)).toBeNull();
  });

  it("only returns fixed paths: nothing of the URL, the ids or the names ends up in the destination", () => {
    for (const callback of [null, connected(OTHER), connected(STRANGER), failed(null), failed(OTHER)]) {
      const destination = settingsRedirect(ready(), callback);
      if (destination !== null) expect(["/account", "/account?error=oauth"]).toContain(destination);
    }
  });
});

describe("settingsRedirect: everything else renders", () => {
  it("renders for a native active workspace, with or without a return", () => {
    expect(settingsRedirect(ready({ activeWorkspaceId: OTHER }), null)).toBeNull();
    expect(settingsRedirect(ready({ activeWorkspaceId: OTHER }), connected(OTHER))).toBeNull();
    expect(settingsRedirect(ready({ activeWorkspaceId: OTHER }), failed(null))).toBeNull();
  });

  it("renders when no workspace is active, so the user can choose or create one", () => {
    expect(settingsRedirect(ready({ activeWorkspaceId: null }), null)).toBeNull();
  });

  it("renders when the installation has no history link", () => {
    expect(settingsRedirect(ready({ legacyWorkspaceId: null }), null)).toBeNull();
    expect(settingsRedirect(ready({ legacyWorkspaceId: undefined }), null)).toBeNull();
  });

  it("needs the exact id: another spelling or a legacy id outside the user's list is not the history workspace", () => {
    expect(settingsRedirect(ready({ legacyWorkspaceId: LEGACY.toUpperCase() }), null)).toBeNull();
    expect(settingsRedirect(ready({ legacyWorkspaceId: STRANGER }), null)).toBeNull();
    expect(settingsRedirect(ready({ activeWorkspaceId: STRANGER, legacyWorkspaceId: STRANGER }), null)).toBeNull();
  });

  it("lets the bounded error states render: there is nothing to decide without data", () => {
    expect(settingsRedirect({ status: "unavailable" }, null)).toBeNull();
    expect(settingsRedirect({ status: "unauthenticated" }, failed(null))).toBeNull();
  });
});
