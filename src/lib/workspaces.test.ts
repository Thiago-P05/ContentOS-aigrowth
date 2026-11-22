import { beforeEach, describe, expect, it, vi } from "vitest";
import { createWorkspace, listWorkspaces, listWorkspacesForUser, resolveWorkspace } from "./workspaces";
import { requireWorkspaceUser } from "./workspace-auth";

const mocks = vi.hoisted(() => ({ client: vi.fn(), getClaims: vi.fn(), from: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createServerSupabaseClient: mocks.client }));

describe("workspace authorization and owner filters", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.client.mockResolvedValue({ auth: { getClaims: mocks.getClaims }, from: mocks.from });
  });
  it("requires validated non-anonymous claims, independent of metadata", async () => {
    for (const claims of [null, { sub: "user", is_anonymous: true }, { user_metadata: { sub: "user" } }]) {
      mocks.getClaims.mockResolvedValue({ data: { claims }, error: null });
      await expect(requireWorkspaceUser()).rejects.toMatchObject({ status: 401 });
    }
    mocks.getClaims.mockResolvedValue({ data: { claims: { sub: "ordinary-user" } }, error: null });
    await expect(requireWorkspaceUser()).resolves.toMatchObject({ id: "ordinary-user" });
  });
  it("uses claim owner on list, create and lookup, and filters lookup by id", async () => {
    mocks.getClaims.mockResolvedValue({ data: { claims: { sub: "owner-a" } }, error: null });
    const order = vi.fn().mockResolvedValue({ data: [], error: null });
    const maybeSingle = vi.fn().mockResolvedValue({ data: null, error: null });
    const single = vi.fn().mockResolvedValue({ data: { id: "new" }, error: null });
    const eq = vi.fn().mockReturnValue({ eq: vi.fn().mockReturnValue({ maybeSingle }), order });
    const select = vi.fn().mockReturnValue({ eq, single });
    const insert = vi.fn().mockReturnValue({ select });
    mocks.from.mockReturnValue({ select, insert });
    await listWorkspaces();
    await createWorkspace("Name");
    await resolveWorkspace("11111111-1111-4111-8111-111111111111");
    expect(insert).toHaveBeenCalledWith({ owner_id: "owner-a", name: "Name" });
    expect(eq).toHaveBeenCalledWith("owner_id", "owner-a");
    expect(eq.mock.results[1].value.eq).toHaveBeenCalledWith("id", "11111111-1111-4111-8111-111111111111");
  });
  it("returns the verified owner and the same owner-filtered query with one session lookup", async () => {
    mocks.getClaims.mockResolvedValue({ data: { claims: { sub: "owner-a" } }, error: null });
    const rows = [{ id: "row" }];
    const order = vi.fn().mockResolvedValue({ data: rows, error: null });
    const eq = vi.fn().mockReturnValue({ order });
    const select = vi.fn().mockReturnValue({ eq });
    mocks.from.mockReturnValue({ select });
    expect(await listWorkspacesForUser()).toEqual({ ownerId: "owner-a", workspaces: rows });
    expect(mocks.getClaims).toHaveBeenCalledTimes(1);
    expect(mocks.from).toHaveBeenCalledWith("workspaces");
    expect(select).toHaveBeenCalledWith("id, name, logo_path, created_at, updated_at");
    expect(eq).toHaveBeenCalledWith("owner_id", "owner-a");
    expect(order).toHaveBeenCalledWith("created_at");
  });
});
