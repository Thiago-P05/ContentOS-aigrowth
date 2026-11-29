import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: vi.fn(), adminFrom: vi.fn() }));
vi.mock("@/lib/workspace-auth", () => ({ requireWorkspaceUser: mocks.user }));
vi.mock("@/lib/supabase/admin", () => ({ getSupabaseAdmin: () => ({ from: mocks.adminFrom }) }));
import { getWorkspaceOpenRouterModels, updateWorkspaceOpenRouterModels } from "./workspace-openrouter-models";

const id = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
const owner = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
function query(result: unknown) {
  const q = { select: vi.fn(), update: vi.fn(), eq: vi.fn(), maybeSingle: vi.fn() };
  q.select.mockReturnValue(q); q.update.mockReturnValue(q); q.eq.mockReturnValue(q);
  q.maybeSingle.mockResolvedValue(result);
  return q;
}
describe("owner-scoped model store", () => {
  beforeEach(() => vi.resetAllMocks());
  it("never accesses service role when workspace is not owned", async () => {
    const owned = query({ data: null, error: null });
    mocks.user.mockResolvedValue({ id: owner, supabase: { from: () => owned } });
    await expect(getWorkspaceOpenRouterModels(id)).rejects.toMatchObject({ status: 404 });
    expect(owned.eq).toHaveBeenCalledWith("owner_id", owner);
    expect(owned.eq).toHaveBeenCalledWith("id", id);
    expect(mocks.adminFrom).not.toHaveBeenCalled();
  });
  it("limits partial service-role update by both workspace and owner", async () => {
    const owned = query({ data: { id }, error: null });
    const admin = query({ data: { id }, error: null });
    mocks.user.mockResolvedValue({ id: owner, supabase: { from: () => owned } });
    mocks.adminFrom.mockReturnValue(admin);
    await updateWorkspaceOpenRouterModels(id, { analysis: null });
    expect(admin.update).toHaveBeenCalledWith({ openrouter_analysis_model: null });
    expect(admin.eq).toHaveBeenCalledWith("id", id);
    expect(admin.eq).toHaveBeenCalledWith("owner_id", owner);
  });
});
