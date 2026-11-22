import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  listWorkspacesForUser: vi.fn(),
  cookieValue: undefined as string | undefined,
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (name === "contentos_active_workspace" && mocks.cookieValue ? { value: mocks.cookieValue } : undefined),
  }),
}));

vi.mock("@/lib/workspaces", () => ({
  ACTIVE_WORKSPACE_COOKIE: "contentos_active_workspace",
  workspaceIdPattern: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
  listWorkspacesForUser: mocks.listWorkspacesForUser,
  // The loader must not call this: it would re-read the session and the row.
  resolveActiveWorkspace: vi.fn(() => {
    throw new Error("loader must not call resolveActiveWorkspace");
  }),
}));

import { SecurityError } from "@/lib/security-error";
import { loadWorkspacesPage, pickActiveWorkspaceId, toWorkspaceSummaries } from "./workspaces-data";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const C = "abcdefab-abcd-4abc-8abc-abcdefabcdef";
const UPDATED = "2026-11-21T23:10:00.123456+00:00";

const row = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  name: `Espacio ${id.slice(0, 1)}`,
  logo_path: null,
  created_at: UPDATED,
  updated_at: UPDATED,
  ...extra,
});

beforeEach(() => {
  mocks.listWorkspacesForUser.mockReset();
  mocks.cookieValue = undefined;
  vi.stubEnv("ALLOWED_USER_ID", "");
  vi.stubEnv("CONTENTOS_LEGACY_WORKSPACE_ID", "");
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("toWorkspaceSummaries", () => {
  it("maps rows to the UI shape and never leaks storage details", () => {
    const summaries = toWorkspaceSummaries([row(A, { logo_path: `${A}/logo` }), row(B)]);

    expect(summaries).toEqual([
      { id: A, name: "Espacio 1", logoUrl: `/api/workspaces/${A}/logo?v=${encodeURIComponent(UPDATED)}` },
      { id: B, name: "Espacio 2", logoUrl: null },
    ]);
    const serialized = JSON.stringify(summaries);
    expect(serialized).not.toContain("logo_path");
    expect(serialized).not.toContain("workspace-logos");
    expect(serialized).not.toContain("created_at");
  });

  it("builds a logo URL only when the stored path is exactly <id>/logo", () => {
    const urls = toWorkspaceSummaries([
      row(A, { logo_path: `${B}/logo` }),
      row(A, { logo_path: `${A}/logo.png` }),
      row(A, { logo_path: `../${A}/logo` }),
      row(A, { logo_path: `${A}/logo/` }),
      row(A, { logo_path: `/${A}/logo` }),
      // Needs hex letters: an all-digit id is identical in upper case.
      row(C, { logo_path: `${C.toUpperCase()}/logo` }),
      row(A, { logo_path: 42 }),
    ]).map((summary) => summary.logoUrl);

    expect(urls).toEqual([null, null, null, null, null, null, null]);
  });

  it("keeps the canonical URL stable and changes only the revision", () => {
    const first = toWorkspaceSummaries([row(A, { logo_path: `${A}/logo`, updated_at: "2026-11-21T23:10:00.000Z" })])[0].logoUrl;
    const second = toWorkspaceSummaries([row(A, { logo_path: `${A}/logo`, updated_at: "2026-11-21T23:11:00.000Z" })])[0].logoUrl;

    expect(first?.split("?")[0]).toBe(`/api/workspaces/${A}/logo`);
    expect(second?.split("?")[0]).toBe(first?.split("?")[0]);
    expect(second).not.toBe(first);
  });

  it("encodes the revision and omits it when updated_at is unusable", () => {
    expect(toWorkspaceSummaries([row(A, { logo_path: `${A}/logo`, updated_at: "a&b=c d" })])[0].logoUrl).toBe(`/api/workspaces/${A}/logo?v=a%26b%3Dc%20d`);
    for (const updated_at of [null, undefined, "", "x".repeat(65), 5]) {
      expect(toWorkspaceSummaries([row(A, { logo_path: `${A}/logo`, updated_at })])[0].logoUrl).toBe(`/api/workspaces/${A}/logo`);
    }
  });

  it("drops malformed rows instead of passing them on", () => {
    expect(
      toWorkspaceSummaries([null, "x", 7, {}, { id: "nope", name: "x" }, { id: A }, { id: A, name: 5 }, row(B)]).map((summary) => summary.id),
    ).toEqual([B]);
  });
});

describe("pickActiveWorkspaceId", () => {
  const list = toWorkspaceSummaries([row(A), row(B)]);

  it("accepts only an id that belongs to the loaded list", () => {
    expect(pickActiveWorkspaceId(list, B)).toBe(B);
    expect(pickActiveWorkspaceId(list, B.toUpperCase())).toBe(B);
    expect(pickActiveWorkspaceId(list, "33333333-3333-4333-8333-333333333333")).toBeNull();
    expect(pickActiveWorkspaceId(list, "not-a-uuid")).toBeNull();
    expect(pickActiveWorkspaceId(list, "")).toBeNull();
    expect(pickActiveWorkspaceId(list, undefined)).toBeNull();
    expect(pickActiveWorkspaceId([], A)).toBeNull();
  });
});

describe("loadWorkspacesPage", () => {
  it("returns the user's workspaces and the active one with a single read", async () => {
    mocks.listWorkspacesForUser.mockResolvedValue({ ownerId: C, workspaces: [row(A), row(B, { logo_path: `${B}/logo` })] });
    mocks.cookieValue = B;

    const data = await loadWorkspacesPage();

    expect(data).toEqual({
      status: "ready",
      workspaces: [
        { id: A, name: "Espacio 1", logoUrl: null },
        { id: B, name: "Espacio 2", logoUrl: `/api/workspaces/${B}/logo?v=${encodeURIComponent(UPDATED)}` },
      ],
      activeWorkspaceId: B,
    });
    expect(mocks.listWorkspacesForUser).toHaveBeenCalledTimes(1);
  });

  it("has no active workspace without a cookie, or with a cookie for someone else's workspace", async () => {
    mocks.listWorkspacesForUser.mockResolvedValue({ ownerId: C, workspaces: [row(A)] });

    expect(await loadWorkspacesPage()).toMatchObject({ status: "ready", activeWorkspaceId: null });
    mocks.cookieValue = B;
    expect(await loadWorkspacesPage()).toMatchObject({ status: "ready", activeWorkspaceId: null });
  });

  it("is ready and empty for a user with no workspaces (first-workspace onboarding)", async () => {
    mocks.listWorkspacesForUser.mockResolvedValue({ ownerId: C, workspaces: [] });
    expect(await loadWorkspacesPage()).toEqual({ status: "ready", workspaces: [], activeWorkspaceId: null });
  });

  it("reports a missing session as unauthenticated (shared SecurityError, status 401)", async () => {
    mocks.listWorkspacesForUser.mockRejectedValue(new SecurityError(401, "Unauthorized"));
    expect(await loadWorkspacesPage()).toEqual({ status: "unauthenticated" });
  });

  it.each([
    ["SecurityError 503", new SecurityError(503, "Authentication unavailable")],
    ["query failure", new Error("Workspace query failed")],
    ["non-Error throw", "boom"],
  ])("reports %s as unavailable, not as a crash", async (_label, error) => {
    mocks.listWorkspacesForUser.mockRejectedValue(error);
    expect(await loadWorkspacesPage()).toEqual({ status: "unavailable" });
  });

  it("does not log secrets or messages from the failure", async () => {
    mocks.listWorkspacesForUser.mockRejectedValue(new Error("token=abc123 secret"));
    await loadWorkspacesPage();
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain("abc123");
  });

  it("prefers an authorized binding when the cookie is absent or unowned; a valid own cookie wins", async () => {
    vi.stubEnv("ALLOWED_USER_ID", C);
    vi.stubEnv("CONTENTOS_LEGACY_WORKSPACE_ID", A);
    mocks.listWorkspacesForUser.mockResolvedValue({
      ownerId: C,
      workspaces: [row(A, { access_token: "secret-token", extra: "private-data" }), row(B)],
    });
    expect(await loadWorkspacesPage()).toEqual({
      status: "ready",
      workspaces: [{ id: A, name: "Espacio 1", logoUrl: null }, { id: B, name: "Espacio 2", logoUrl: null }],
      activeWorkspaceId: A,
      legacyWorkspaceId: A,
    });
    mocks.cookieValue = "33333333-3333-4333-8333-333333333333";
    expect(await loadWorkspacesPage()).toMatchObject({ activeWorkspaceId: A, legacyWorkspaceId: A });
    mocks.cookieValue = B;
    const data = await loadWorkspacesPage();
    expect(data).toMatchObject({ activeWorkspaceId: B, legacyWorkspaceId: A });
    expect(JSON.stringify(data)).not.toMatch(/secret-token|private-data|ownerId|access_token/);
  });

  it("does not expose the binding for another identity or an absent workspace", async () => {
    vi.stubEnv("ALLOWED_USER_ID", C);
    vi.stubEnv("CONTENTOS_LEGACY_WORKSPACE_ID", A);
    mocks.listWorkspacesForUser.mockResolvedValue({ ownerId: B, workspaces: [row(A)] });
    expect(await loadWorkspacesPage()).toEqual({ status: "ready", workspaces: [{ id: A, name: "Espacio 1", logoUrl: null }], activeWorkspaceId: null });
    mocks.listWorkspacesForUser.mockResolvedValue({ ownerId: C, workspaces: [row(B)] });
    expect(await loadWorkspacesPage()).toEqual({ status: "ready", workspaces: [{ id: B, name: "Espacio 2", logoUrl: null }], activeWorkspaceId: null });
  });
});
