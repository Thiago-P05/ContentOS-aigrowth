import { describe, expect, it, vi } from "vitest";
import {
  CREDENTIALS_PAGE_HREF,
  LEGACY_SETTINGS_HREF,
  NATIVE_SETTINGS_HREF,
  NAVIGATION_ENDPOINT,
  OLD_CREDENTIALS_HASH,
  OLD_CREDENTIALS_PAGE_HREF,
  WORKSPACES_HREF,
  fetchWorkspaceNavigation,
  isCurrentPath,
  isOldCredentialsHash,
  isWorkspaceFlowPath,
  offersLegacyNavigation,
  parseWorkspaceNavigation,
  settingsHref,
  switchDestination,
  workspaceNavLinks,
} from "./workspace-navigation";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";

describe("destinations", () => {
  it("keeps the three destinations apart, in the order both navigations show them", () => {
    expect(workspaceNavLinks("/x").map(({ id, href, label }) => [id, href, label])).toEqual([
      ["workspaces", "/workspaces", "Espacios de trabajo"],
      ["credentials", "/credentials", "Credenciales"],
      ["settings", "/x", "Settings"],
    ]);
    expect(WORKSPACES_HREF).toBe("/workspaces");
    expect(CREDENTIALS_PAGE_HREF).toBe("/credentials");
    expect(OLD_CREDENTIALS_PAGE_HREF).toBe("/workspaces/credentials");
    expect(NATIVE_SETTINGS_HREF).toBe("/workspaces/settings");
    expect(LEGACY_SETTINGS_HREF).toBe("/account");
  });

  it("points Settings at /account only for the workspace that is exactly the history one", () => {
    expect(settingsHref(A, A)).toBe("/account");
    expect(settingsHref(B, A)).toBe("/workspaces/settings");
    expect(settingsHref(null, A)).toBe("/workspaces/settings");
    expect(settingsHref(A, null)).toBe("/workspaces/settings");
    expect(settingsHref(A, undefined)).toBe("/workspaces/settings");
    expect(settingsHref("", "")).toBe("/workspaces/settings");
    // Another spelling is another workspace (ids with letters, in either direction).
    const LETTERS = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    expect(settingsHref(LETTERS, LETTERS)).toBe("/account");
    expect(settingsHref(LETTERS, LETTERS.toUpperCase())).toBe("/workspaces/settings");
    expect(settingsHref(LETTERS.toUpperCase(), LETTERS)).toBe("/workspaces/settings");
  });

  it("marks a link as current only on the exact path: never a prefix, a query or a hash", () => {
    expect(isCurrentPath("/workspaces", "/workspaces")).toBe(true);
    expect(isCurrentPath("/credentials", "/workspaces")).toBe(false);
    expect(isCurrentPath("/workspaces", "/credentials")).toBe(false);
    expect(isCurrentPath(OLD_CREDENTIALS_PAGE_HREF, CREDENTIALS_PAGE_HREF)).toBe(false);
    expect(isCurrentPath("/account/anything", "/account")).toBe(false);
    expect(isCurrentPath("/workspaces?x=1", "/workspaces")).toBe(false);
    expect(isCurrentPath("/workspaces#a", "/workspaces")).toBe(false);
  });

  it("matches workspaces and its children, plus exactly /credentials, like the proxy", () => {
    expect(isWorkspaceFlowPath("/workspaces")).toBe(true);
    expect(isWorkspaceFlowPath("/workspaces/credentials")).toBe(true);
    expect(isWorkspaceFlowPath("/workspaces/settings")).toBe(true);
    expect(isWorkspaceFlowPath("/credentials")).toBe(true);
    for (const path of ["/", "/login", "/account", "/workspaces-old", "/workspacesx/y", "/api/workspaces", "/credentials-old", "/credentials/child"]) {
      expect(isWorkspaceFlowPath(path)).toBe(false);
    }
  });

  it("only offers historical navigation for an exact and present active workspace with a server binding", () => {
    const workspaces = [{ id: A }, { id: B }];
    expect(offersLegacyNavigation(workspaces, A, A)).toBe(true);
    expect(offersLegacyNavigation(workspaces, B, A)).toBe(false);
    expect(offersLegacyNavigation(workspaces, A, null)).toBe(false);
    expect(offersLegacyNavigation(workspaces, null, null)).toBe(false);
    expect(offersLegacyNavigation([], A, A)).toBe(false);
  });
});

describe("the old credentials hash", () => {
  it("is exactly the anchor links used to carry", () => {
    expect(OLD_CREDENTIALS_HASH).toBe("#workspace-credentials-heading");
    expect(isOldCredentialsHash("#workspace-credentials-heading")).toBe(true);
  });

  it("is never matched loosely", () => {
    for (const hash of ["", "#", "#workspace-credentials", "#workspace-credentials-heading2", "#WORKSPACE-CREDENTIALS-HEADING", "?x=1", " #workspace-credentials-heading", "#workspace-credentials-heading "]) {
      expect(isOldCredentialsHash(hash)).toBe(false);
    }
  });
});

describe("parseWorkspaceNavigation", () => {
  const valid = {
    workspaces: [
      { id: A, name: "AI Growth", logoUrl: `/api/workspaces/${A}/logo?v=1` },
      { id: B, name: "Marca B", logoUrl: null },
    ],
    activeWorkspaceId: A,
    legacyWorkspaceId: A,
  };

  it("keeps id, name and logo, the active id and the history id", () => {
    expect(parseWorkspaceNavigation(valid)).toEqual({
      workspaces: [
        { id: A, name: "AI Growth", logoUrl: `/api/workspaces/${A}/logo?v=1` },
        { id: B, name: "Marca B", logoUrl: null },
      ],
      activeWorkspaceId: A,
      legacyWorkspaceId: A,
    });
  });

  it("treats a missing active or history id as null, and an empty list as valid", () => {
    expect(parseWorkspaceNavigation({ workspaces: [] })).toEqual({ workspaces: [], activeWorkspaceId: null, legacyWorkspaceId: null });
    expect(parseWorkspaceNavigation({ ...valid, activeWorkspaceId: null, legacyWorkspaceId: undefined })).toMatchObject({
      activeWorkspaceId: null,
      legacyWorkspaceId: null,
    });
  });

  it("drops an active or history id that is not in the list: they must belong to the user's own workspaces", () => {
    const stranger = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
    expect(parseWorkspaceNavigation({ ...valid, activeWorkspaceId: stranger, legacyWorkspaceId: stranger })).toMatchObject({
      activeWorkspaceId: null,
      legacyWorkspaceId: null,
    });
  });

  it("drops every extra property of the answer and of each workspace", () => {
    const parsed = parseWorkspaceNavigation({
      ...valid,
      token: "secret",
      workspaces: [{ id: A, name: "AI Growth", logoUrl: null, logo_path: "x/logo", ownerId: "u", token: "secret" }],
    });
    expect(parsed).toEqual({ workspaces: [{ id: A, name: "AI Growth", logoUrl: null }], activeWorkspaceId: A, legacyWorkspaceId: A });
    expect(JSON.stringify(parsed)).not.toContain("secret");
  });

  it.each([
    ["not an object", "x"],
    ["an array", []],
    ["null", null],
    ["no list", {}],
    ["a list that is not an array", { workspaces: {} }],
    ["a row that is not an object", { workspaces: ["x"] }],
    ["an id that is not a uuid", { workspaces: [{ id: "../x", name: "n" }] }],
    ["a name that is not a string", { workspaces: [{ id: A, name: 1 }] }],
    ["a name that is far too long", { workspaces: [{ id: A, name: "n".repeat(201) }] }],
    ["a logo that is not a string or null", { workspaces: [{ id: A, name: "n", logoUrl: 1 }] }],
    ["a duplicated id", { workspaces: [{ id: A, name: "n" }, { id: A, name: "m" }] }],
    ["an active id that is not a string", { workspaces: [], activeWorkspaceId: 1 }],
    ["a history id that is not a string", { workspaces: [], legacyWorkspaceId: {} }],
  ])("rejects the whole answer for %s: a partial switcher would hide workspaces the user owns", (_label, body) => {
    expect(parseWorkspaceNavigation(body)).toBeNull();
  });
});

describe("fetchWorkspaceNavigation", () => {
  const signal = () => new AbortController().signal;
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

  it("asks once for the navigation, with the session cookie and no caching", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(json({ workspaces: [{ id: A, name: "n", logoUrl: null }], activeWorkspaceId: A }));
    const result = await fetchWorkspaceNavigation(signal(), fetchImpl as unknown as typeof fetch);
    expect(result).toEqual({ ok: true, navigation: { workspaces: [{ id: A, name: "n", logoUrl: null }], activeWorkspaceId: A, legacyWorkspaceId: null } });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl.mock.calls[0][0]).toBe(NAVIGATION_ENDPOINT);
    expect(fetchImpl.mock.calls[0][1]).toMatchObject({ method: "GET", credentials: "same-origin", cache: "no-store" });
  });

  it.each([401, 403, 503])("reports %s as a failure value, never as a thrown error", async (status) => {
    const fetchImpl = vi.fn().mockResolvedValue(json({ error: "x" }, status));
    expect(await fetchWorkspaceNavigation(signal(), fetchImpl as unknown as typeof fetch)).toEqual({ ok: false, aborted: false, status });
  });

  it("reports a malformed answer as a failure", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(json({ workspaces: [{ id: "bad", name: "n" }] }));
    expect(await fetchWorkspaceNavigation(signal(), fetchImpl as unknown as typeof fetch)).toMatchObject({ ok: false });
    const html = vi.fn().mockResolvedValue(new Response("<html>", { status: 200 }));
    expect(await fetchWorkspaceNavigation(signal(), html as unknown as typeof fetch)).toMatchObject({ ok: false });
  });

  it("tells a cancelled request apart from a network failure, and never logs", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const controller = new AbortController();
      const aborting = vi.fn().mockImplementation(async () => {
        controller.abort();
        throw new DOMException("aborted", "AbortError");
      });
      expect(await fetchWorkspaceNavigation(controller.signal, aborting as unknown as typeof fetch)).toEqual({ ok: false, aborted: true, status: 0 });
      const offline = vi.fn().mockRejectedValue(new TypeError("fetch failed"));
      expect(await fetchWorkspaceNavigation(signal(), offline as unknown as typeof fetch)).toEqual({ ok: false, aborted: false, status: 0 });
      expect(log).not.toHaveBeenCalled();
      expect(warn).not.toHaveBeenCalled();
    } finally {
      log.mockRestore();
      warn.mockRestore();
    }
  });
});

describe("switchDestination", () => {
  const go = (pathname: string, targetId: string, legacyWorkspaceId: string | null = A) => switchDestination({ pathname, targetId, legacyWorkspaceId });

  describe("from the legacy panel", () => {
    it.each(["/dashboard", "/content", "/calendar", "/scripts", "/audience", "/agents", "/workbench/scripts", "/"])(
      "goes to the workspace flow for another workspace (from %s)",
      (pathname) => {
        expect(go(pathname, B)).toBe("/workspaces");
      },
    );

    it("stays when the history workspace itself is chosen: nothing changes there", () => {
      expect(go("/dashboard", A)).toBeNull();
      expect(go("/content", A)).toBeNull();
    });

    it("goes to the workspace flow when the installation has no history link at all", () => {
      expect(go("/dashboard", B, null)).toBe("/workspaces");
      expect(go("/dashboard", A, null)).toBe("/workspaces");
    });
  });

  describe("Settings keeps being Settings", () => {
    it("moves from /account to the native Settings for another workspace, and stays for the history one", () => {
      expect(go("/account", B)).toBe("/workspaces/settings");
      expect(go("/account", A)).toBeNull();
      expect(go("/account/x", B)).toBe("/workspaces/settings");
    });

    it("moves from the native Settings to /account for the history workspace, and stays for any other", () => {
      expect(go("/workspaces/settings", A)).toBe("/account");
      expect(go("/workspaces/settings", B)).toBeNull();
    });
  });

  describe("inside the workspace flow", () => {
    it("stays on the same page for any workspace", () => {
      for (const pathname of ["/workspaces", CREDENTIALS_PAGE_HREF, OLD_CREDENTIALS_PAGE_HREF]) {
        expect(go(pathname, A)).toBeNull();
        expect(go(pathname, B)).toBeNull();
      }
    });
  });

  it("only ever answers with a fixed path: nothing of the id or the URL is interpolated", () => {
    const all = new Set<string | null>();
    for (const pathname of ["/dashboard", "/account", "/workspaces", CREDENTIALS_PAGE_HREF, "/workspaces/settings"]) {
      for (const target of [A, B, "../../evil", "https://evil.test"]) all.add(go(pathname, target));
    }
    for (const destination of all) expect([null, "/workspaces", "/workspaces/settings", "/account"]).toContain(destination);
  });
});
