import { describe, expect, it } from "vitest";
import {
  buildOAuthStartHref,
  connectionHandle,
  connectionLabel,
  describeCallback,
  groupByPlatform,
  parseConnectionsPayload,
  parseOAuthCallback,
} from "./connections-model";

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const STRANGER = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const C1 = "11111111-1111-4111-8111-111111111111";
const C2 = "22222222-2222-4222-8222-222222222222";
const C3 = "33333333-3333-4333-8333-333333333333";

const PROVIDERS = { instagram: true, tiktok: true, youtube: false };
const row = (id: unknown, extra: Record<string, unknown> = {}) => ({
  id,
  platform: "instagram",
  accountUsername: "marca",
  displayName: "Marca",
  status: "active",
  ...extra,
});
const payload = (connections: unknown[], providers: unknown = PROVIDERS) => ({ connections, providers });

describe("parseConnectionsPayload", () => {
  it("accepts several accounts on the same platform and keeps the API order", () => {
    const parsed = parseConnectionsPayload(
      payload([row(C1), row(C2, { accountUsername: "otra", displayName: "Otra" }), row(C3, { platform: "youtube", status: "disconnected" })]),
    );
    expect(parsed?.connections.map((c) => [c.id, c.platform, c.status])).toEqual([
      [C1, "instagram", "active"],
      [C2, "instagram", "active"],
      [C3, "youtube", "disconnected"],
    ]);
    expect(parsed?.providers).toEqual(PROVIDERS);
  });

  it("accepts an empty list and null names", () => {
    expect(parseConnectionsPayload(payload([]))?.connections).toEqual([]);
    expect(parseConnectionsPayload(payload([row(C1, { accountUsername: null, displayName: null })]))?.connections[0]).toMatchObject({
      accountUsername: null,
      displayName: null,
    });
  });

  it.each([
    ["a status the contract does not have", row(C1, { status: "connected" })],
    ["a status in another case", row(C1, { status: "ACTIVE" })],
    ["a made-up status", row(C1, { status: "synced" })],
    ["a missing status", row(C1, { status: undefined })],
    ["an unknown platform", row(C1, { platform: "facebook" })],
    ["a platform that tries a path", row(C1, { platform: "../x" })],
    ["a non-uuid id", row("not-a-uuid")],
    ["a non-string id", row(5)],
    ["a non-string name", row(C1, { displayName: 5 })],
    ["a non-string username", row(C1, { accountUsername: {} })],
    ["a row that is not an object", "x"],
    ["a row that is null", null],
  ])("rejects the whole payload for %s", (_label, bad) => {
    expect(parseConnectionsPayload(payload([row(C2), bad]))).toBeNull();
  });

  it("rejects duplicate ids, even in a different case", () => {
    expect(parseConnectionsPayload(payload([row(C1), row(C1)]))).toBeNull();
    expect(parseConnectionsPayload(payload([row("AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA"), row(A)]))).toBeNull();
  });

  it.each([
    ["not an object", "x"],
    ["null", null],
    ["an array", []],
    ["connections missing", { providers: PROVIDERS }],
    ["connections not an array", { connections: {}, providers: PROVIDERS }],
    ["providers missing", { connections: [] }],
    ["a provider flag missing", payload([], { instagram: true, tiktok: true })],
    ["a provider flag as a string", payload([], { instagram: "true", tiktok: true, youtube: true })],
    ["a provider flag as a number", payload([], { instagram: 1, tiktok: true, youtube: true })],
  ])("rejects %s", (_label, bad) => {
    expect(parseConnectionsPayload(bad)).toBeNull();
  });

  it("trims names, turns blanks into null and caps the length", () => {
    const parsed = parseConnectionsPayload(payload([row(C1, { displayName: "  Marca  ", accountUsername: "   " }), row(C2, { displayName: "x".repeat(500) })]));
    expect(parsed?.connections[0]).toMatchObject({ displayName: "Marca", accountUsername: null });
    expect(parsed?.connections[1].displayName).toHaveLength(200);
  });

  it("ignores extra fields instead of passing them on", () => {
    const parsed = parseConnectionsPayload(payload([row(C1, { accessToken: "secret", account_external_id: "x" })]));
    expect(JSON.stringify(parsed)).not.toMatch(/secret|account_external_id|accessToken/);
  });
});

describe("account labels", () => {
  it("prefers the display name and shows the handle only when it adds something", () => {
    expect(connectionLabel({ displayName: "Marca", accountUsername: "marca_ok" })).toBe("Marca");
    expect(connectionHandle({ displayName: "Marca", accountUsername: "marca_ok" })).toBe("@marca_ok");
    expect(connectionHandle({ displayName: "Marca", accountUsername: "@marca_ok" })).toBe("@marca_ok");
    expect(connectionHandle({ displayName: "@marca_ok", accountUsername: "marca_ok" })).toBeNull();
  });

  it("falls back to the handle, then to a neutral label", () => {
    expect(connectionLabel({ displayName: null, accountUsername: "marca_ok" })).toBe("@marca_ok");
    expect(connectionHandle({ displayName: null, accountUsername: "marca_ok" })).toBeNull();
    expect(connectionLabel({ displayName: null, accountUsername: null })).toBe("Cuenta sin nombre");
  });
});

describe("groupByPlatform", () => {
  it("keeps several accounts per platform together", () => {
    const parsed = parseConnectionsPayload(payload([row(C1), row(C2, { platform: "tiktok" }), row(C3)]))!;
    const groups = groupByPlatform(parsed.connections);
    expect(groups.instagram.map((c) => c.id)).toEqual([C1, C3]);
    expect(groups.tiktok.map((c) => c.id)).toEqual([C2]);
    expect(groups.youtube).toEqual([]);
  });
});

describe("buildOAuthStartHref", () => {
  it("builds the same-origin start URL for a valid platform and workspace", () => {
    expect(buildOAuthStartHref("instagram", A)).toBe(`/api/oauth/instagram/start?workspaceId=${A}`);
    expect(buildOAuthStartHref("youtube", B)).toBe(`/api/oauth/youtube/start?workspaceId=${B}`);
  });

  it.each(["", "Instagram", "facebook", "../x", "instagram/start", "instagram?x=1", "instagram#", "//evil.com", "javascript:alert(1)", undefined, null, 5])(
    "refuses the platform %j",
    (platform) => {
      expect(buildOAuthStartHref(platform, A)).toBeNull();
    },
  );

  it.each(["", "not-a-uuid", `${A}&x=1`, `${A}/..`, `${A}\n`, "../etc", undefined, null, 5])("refuses the workspace id %j", (id) => {
    expect(buildOAuthStartHref("instagram", id)).toBeNull();
  });
});

describe("parseOAuthCallback", () => {
  it("reads a verified success and the workspace it names", () => {
    expect(parseOAuthCallback({ connected: "instagram", workspaceId: A })).toEqual({ kind: "connected", platform: "instagram", workspaceId: A });
    expect(parseOAuthCallback({ connected: "tiktok" })).toEqual({ kind: "connected", platform: "tiktok", workspaceId: null });
  });

  it("reads the error", () => {
    expect(parseOAuthCallback({ error: "oauth" })).toEqual({ kind: "error", workspaceId: null });
    expect(parseOAuthCallback({ error: "oauth", workspaceId: A })).toEqual({ kind: "error", workspaceId: A });
  });

  it("lets the error win over a success", () => {
    expect(parseOAuthCallback({ connected: "instagram", error: "oauth", workspaceId: A })).toMatchObject({ kind: "error" });
  });

  it.each([
    [{}],
    [{ connected: "" }],
    [{ connected: "facebook" }],
    [{ connected: "INSTAGRAM" }],
    [{ connected: ["instagram", "tiktok"] }],
    [{ connected: "instagram,tiktok" }],
    [{ error: "other" }],
    [{ error: ["oauth", "oauth"] }],
    [{ workspaceId: A }],
  ])("ignores %j", (params) => {
    expect(parseOAuthCallback(params as Record<string, string | string[] | undefined>)).toBeNull();
  });

  it("drops a malformed workspace id instead of keeping it", () => {
    expect(parseOAuthCallback({ connected: "instagram", workspaceId: "../x" })).toEqual({ kind: "connected", platform: "instagram", workspaceId: null });
    expect(parseOAuthCallback({ connected: "instagram", workspaceId: [A, B] })).toEqual({ kind: "connected", platform: "instagram", workspaceId: null });
  });
});

describe("describeCallback", () => {
  const workspaces = [
    { id: A, name: "Marca A" },
    { id: B, name: "Marca B" },
  ];
  const connected = (workspaceId: string | null) => ({ kind: "connected" as const, platform: "instagram" as const, workspaceId });
  const failed = (workspaceId: string | null) => ({ kind: "error" as const, workspaceId });

  it("says nothing without a callback", () => {
    expect(describeCallback(null, workspaces, A)).toBeNull();
  });

  it("reports the return for the active workspace, without claiming an account exists", () => {
    const notice = describeCallback(connected(A), workspaces, A);
    expect(notice).toMatchObject({ tone: "info" });
    expect(notice?.message).toMatch(/Volviste de Instagram/);
    expect(notice?.message).not.toMatch(/conectada|conectaste|éxito|sincroniz/i);
    expect(notice?.activate).toBeUndefined();
  });

  it("does not attribute a success to the active workspace when the URL names another one", () => {
    const notice = describeCallback(connected(B), workspaces, A);
    expect(notice?.message).toMatch(/«Marca B»/);
    expect(notice?.message).toMatch(/no es el espacio de trabajo activo/);
    expect(notice?.message).not.toMatch(/Marca A/);
    // An explicit action, never an automatic selection.
    expect(notice?.activate).toEqual({ id: B, name: "Marca B" });
  });

  it("treats 'no active workspace' like another workspace", () => {
    expect(describeCallback(connected(B), workspaces, null)?.activate).toEqual({ id: B, name: "Marca B" });
  });

  it.each([
    ["a workspace that is not the user's", STRANGER],
    ["no workspace at all", null],
  ])("drops a success naming %s", (_label, id) => {
    expect(describeCallback(connected(id), workspaces, A)).toBeNull();
  });

  it("reports an error generically, or for the named workspace if it is another of the user's", () => {
    expect(describeCallback(failed(A), workspaces, A)).toEqual({ tone: "error", message: "No pudimos conectar la cuenta. Probá de nuevo." });
    expect(describeCallback(failed(null), workspaces, A)).toMatchObject({ tone: "error", message: "No pudimos conectar la cuenta. Probá de nuevo." });
    expect(describeCallback(failed(STRANGER), workspaces, A)?.activate).toBeUndefined();
    const other = describeCallback(failed(B), workspaces, A);
    expect(other?.message).toMatch(/«Marca B»/);
    expect(other?.activate).toEqual({ id: B, name: "Marca B" });
  });

  it("matches the workspace id case-insensitively but never invents one", () => {
    expect(describeCallback(connected(A.toUpperCase()), workspaces, A)?.activate).toBeUndefined();
    expect(describeCallback(connected(A.toUpperCase()), workspaces, A)).not.toBeNull();
  });
});
