import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  env: { ALLOWED_USER_ID: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", ALLOWED_USER_EMAIL: undefined as string | undefined },
  claims: vi.fn(), cookies: vi.fn(), resolve: vi.fn(),
}));
vi.mock("@/lib/env", () => ({ env: m.env }));
vi.mock("@/lib/supabase/server", () => ({ createServerSupabaseClient: async () => ({ auth: { getClaims: m.claims } }) }));
vi.mock("next/headers", () => ({ cookies: m.cookies }));
vi.mock("next/navigation", () => ({ redirect: (path: string) => { throw new Error(`redirect:${path}`); } }));
vi.mock("@/lib/workspaces", () => ({
  ACTIVE_WORKSPACE_COOKIE: "contentos_active_workspace",
  workspaceIdPattern: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
  resolveWorkspace: m.resolve,
}));
import { requireAllowedPageUser, requireAllowedUser } from "./server-auth";

const owner = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const legacy = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const other = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("ALLOWED_USER_ID", owner);
  vi.stubEnv("CONTENTOS_LEGACY_WORKSPACE_ID", legacy);
  m.claims.mockResolvedValue({ data: { claims: { sub: owner } }, error: null });
  m.cookies.mockResolvedValue({ get: () => undefined });
  m.resolve.mockResolvedValue({ id: other });
});
afterEach(() => vi.unstubAllEnvs());

describe("legacy page workspace guard", () => {
  it("rejects delegated MCP credentials even for the owner", async () => {
    m.claims.mockResolvedValue({ data: { claims: { sub: owner, client_id: "agent" } }, error: null });
    await expect(requireAllowedPageUser()).rejects.toThrow("redirect:/login");
    await expect(requireAllowedUser()).rejects.toMatchObject({ status: 401 });
  });
  it.each([undefined, legacy, legacy.toUpperCase(), "invalid"])("does not query workspace for cookie %s", async (value) => {
    m.cookies.mockResolvedValue({ get: () => value ? { value } : undefined });
    await expect(requireAllowedPageUser()).resolves.toMatchObject({ id: owner });
    expect(m.resolve).not.toHaveBeenCalled();
  });
  it("does not read cookies or query when binding is not configured", async () => {
    vi.stubEnv("CONTENTOS_LEGACY_WORKSPACE_ID", "");
    await requireAllowedPageUser();
    expect(m.cookies).not.toHaveBeenCalled();
    expect(m.resolve).not.toHaveBeenCalled();
  });
  it("redirects only after resolving a workspace owned by the user", async () => {
    m.cookies.mockResolvedValue({ get: () => ({ value: other }) });
    await expect(requireAllowedPageUser()).rejects.toThrow("redirect:/workspaces");
    expect(m.resolve).toHaveBeenCalledWith(other);
  });
  it("does not redirect for another owner's workspace", async () => {
    m.cookies.mockResolvedValue({ get: () => ({ value: other }) });
    m.resolve.mockResolvedValue(null);
    await expect(requireAllowedPageUser()).resolves.toMatchObject({ id: owner });
  });
  it("fails closed if the ownership lookup fails", async () => {
    m.cookies.mockResolvedValue({ get: () => ({ value: other }) });
    m.resolve.mockRejectedValue(new Error("database unavailable"));
    await expect(requireAllowedPageUser()).rejects.toMatchObject({ status: 503 });
  });
  it("does not affect the API guard", async () => {
    await requireAllowedUser();
    expect(m.cookies).not.toHaveBeenCalled();
    expect(m.resolve).not.toHaveBeenCalled();
  });
  it("retains login redirect for unauthenticated users", async () => {
    m.claims.mockResolvedValue({ data: { claims: null }, error: null });
    await expect(requireAllowedPageUser()).rejects.toThrow("redirect:/login");
  });
});
