import { beforeEach, describe, expect, it, vi } from "vitest";
import { disconnectWorkspaceConnection, listWorkspaceConnections, saveWorkspaceConnection, revokeTikTokWorkspaceConnections } from "./workspace-connections";

const mocks = vi.hoisted(() => ({ user: vi.fn(), resolve: vi.fn(), admin: vi.fn(), rpc: vi.fn(), from: vi.fn(), encrypt: vi.fn(), app: vi.fn() }));
vi.mock("@/lib/workspace-auth", () => ({ requireWorkspaceUser: mocks.user }));
vi.mock("@/lib/workspaces", () => ({ resolveWorkspace: mocks.resolve, workspaceIdPattern: /^[0-9a-f-]{36}$/i }));
vi.mock("@/lib/supabase/admin", () => ({ getSupabaseAdmin: mocks.admin }));
vi.mock("@/lib/secure", () => ({ encryptSecret: mocks.encrypt }));
vi.mock("@/lib/workspace-oauth", () => ({ getWorkspaceOAuthApp: mocks.app }));

const a = "11111111-1111-4111-8111-111111111111";
const b = "22222222-2222-4222-8222-222222222222";
const app = { source: "workspace" as const, fingerprint: "a".repeat(64) };
const connection = {
  platform: "youtube" as const, accountExternalId: "same-external-id", accountUsername: "name",
  displayName: "Name", accessToken: "private-access", refreshToken: "private-refresh",
  tokenExpiresAt: null, refreshTokenExpiresAt: null, scopes: ["read"],
};
describe("workspace connection service", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.user.mockResolvedValue({ id: "owner" });
    mocks.resolve.mockImplementation(async (id: string) => ({ id }));
    mocks.admin.mockReturnValue({ rpc: mocks.rpc, from: mocks.from });
    mocks.rpc.mockResolvedValue({ data: "new-id", error: null });
    mocks.encrypt.mockImplementation((value) => `encrypted:${value}`);
    mocks.app.mockImplementation(async (_id, platform) => platform === "youtube" ? app : null);
  });
  it("uses separate workspace keys for the same account and encrypts both tokens", async () => {
    await saveWorkspaceConnection(a, "owner", connection, app);
    await saveWorkspaceConnection(b, "owner", connection, app);
    expect(mocks.rpc.mock.calls[0][1]).toMatchObject({ p_workspace_id: a, p_owner_id: "owner", p_external_id: "same-external-id", p_access_token: "encrypted:private-access", p_refresh_token: "encrypted:private-refresh", p_app_source: "workspace", p_app_fingerprint: app.fingerprint });
    expect(mocks.rpc.mock.calls[1][1]).toMatchObject({ p_workspace_id: b, p_external_id: "same-external-id" });
  });
  it("reconnects through the scoped upsert RPC without disconnecting or deleting the existing row", async () => {
    await saveWorkspaceConnection(a, "owner", connection, app);
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
    expect(mocks.rpc.mock.calls[0][0]).toBe("upsert_workspace_connection_v2");
    expect(mocks.rpc.mock.calls[0][1]).toMatchObject({
      p_workspace_id: a, p_owner_id: "owner", p_platform: "youtube", p_external_id: "same-external-id",
    });
    expect(mocks.from).not.toHaveBeenCalled();
  });
  it("does not construct admin client for wrong user or workspace", async () => {
    await expect(saveWorkspaceConnection(a, "different", connection, app)).rejects.toMatchObject({ status: 403 });
    mocks.resolve.mockResolvedValue(null);
    await expect(listWorkspaceConnections(b)).rejects.toMatchObject({ status: 404 });
    expect(mocks.admin).not.toHaveBeenCalled();
  });
  it("returns only public fields even when a backend row contains tokens", async () => {
    const order = vi.fn().mockResolvedValue({ data: [{ id: a, platform: "youtube", account_username: "handle", display_name: "name", status: "active", access_token_encrypted: "secret" }], error: null });
    const eq = vi.fn().mockReturnValue({ order });
    const select = vi.fn().mockReturnValue({ eq });
    mocks.from.mockReturnValue({ select });
    const result = await listWorkspaceConnections(a);
    expect(eq).toHaveBeenCalledWith("workspace_id", a);
    expect(result).toEqual({ connections: [{ id: a, platform: "youtube", accountUsername: "handle", displayName: "name", status: "active" }], providers: { instagram: false, tiktok: false, youtube: true } });
    expect(JSON.stringify(result)).not.toContain("secret");
  });
  it("disconnects with workspace and connection filters and erases tokens", async () => {
    const maybeSingle = vi.fn().mockResolvedValue({ data: { id: b }, error: null });
    const select = vi.fn().mockReturnValue({ maybeSingle });
    const eqId = vi.fn().mockReturnValue({ select });
    const eqWorkspace = vi.fn().mockReturnValue({ eq: eqId });
    const update = vi.fn().mockReturnValue({ eq: eqWorkspace });
    mocks.from.mockReturnValue({ update });
    await disconnectWorkspaceConnection(a, b);
    expect(eqWorkspace).toHaveBeenCalledWith("workspace_id", a);
    expect(eqId).toHaveBeenCalledWith("id", b);
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ status: "disconnected", access_token_encrypted: null, refresh_token_encrypted: null }));
  });
  it("soft-disconnects in place without deleting the historical row", async () => {
    const deleteMock = vi.fn();
    const maybeSingle = vi.fn().mockResolvedValue({ data: { id: b }, error: null });
    const select = vi.fn().mockReturnValue({ maybeSingle });
    const eqId = vi.fn().mockReturnValue({ select });
    const eqWorkspace = vi.fn().mockReturnValue({ eq: eqId });
    const update = vi.fn().mockReturnValue({ eq: eqWorkspace });
    mocks.from.mockReturnValue({ update, delete: deleteMock });
    await disconnectWorkspaceConnection(a, b);
    expect(deleteMock).not.toHaveBeenCalled();
    expect(eqWorkspace).toHaveBeenCalledWith("workspace_id", a);
    expect(eqId).toHaveBeenCalledWith("id", b);
  });
  it("rejects a missing-token save when the database cannot reuse an active token", async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: null });
    await expect(saveWorkspaceConnection(a, "owner", { ...connection, refreshToken: null }, app)).rejects.toThrow("Unable to save connection");
    expect(mocks.rpc.mock.calls[0][1].p_refresh_token).toBeNull();
  });
  it("revokes only matching TikTok identities and ignores only a missing workspace table", async () => {
    const eqSource = vi.fn().mockResolvedValue({ error: null });
    const eqExternal = vi.fn().mockReturnValue({ eq: eqSource });
    const eqPlatform = vi.fn().mockReturnValue({ eq: eqExternal });
    const update = vi.fn().mockReturnValue({ eq: eqPlatform });
    mocks.from.mockReturnValue({ update });
    await revokeTikTokWorkspaceConnections("open-id");
    expect(mocks.from).toHaveBeenCalledWith("workspace_connections");
    expect(eqPlatform).toHaveBeenCalledWith("platform", "tiktok");
    expect(eqExternal).toHaveBeenCalledWith("account_external_id", "open-id");
    expect(eqSource).toHaveBeenCalledWith("app_source", "legacy");
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ status: "disconnected", access_token_encrypted: null, refresh_token_encrypted: null }));
    eqSource.mockResolvedValueOnce({ error: { code: "PGRST205", message: "Could not find the table 'public.workspace_connections' in the schema cache" } });
    await expect(revokeTikTokWorkspaceConnections("open-id")).resolves.toBeUndefined();
    eqSource.mockResolvedValueOnce({ error: { code: "42501", message: "permission denied for workspace_connections" } });
    await expect(revokeTikTokWorkspaceConnections("open-id")).rejects.toThrow();
    eqSource.mockResolvedValueOnce({ error: { code: "42P01", message: 'relation "public.other_table" does not exist' } });
    await expect(revokeTikTokWorkspaceConnections("open-id")).rejects.toThrow();
  });
});
