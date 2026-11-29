import { describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/workspaces/[id]/logo/route";

const mocks = vi.hoisted(() => ({ admin: vi.fn() }));
vi.mock("@/lib/workspace-auth", () => ({ requireWorkspaceUser: async () => ({ id: "owner" }) }));
vi.mock("@/lib/workspaces", () => ({
  workspaceIdPattern: /^[0-9a-f-]{36}$/,
  resolveWorkspace: async (id: string) => ({ id, logo_path: `account-avatars/${id}/22222222-2222-4222-8222-222222222222` }),
}));
vi.mock("@/lib/supabase/admin", () => ({ getSupabaseAdmin: mocks.admin }));
vi.mock("server-only", () => ({}));

describe("avatar and workspace logo isolation", () => {
  it("logo endpoint rejects an avatar path even in tampered workspace metadata", async () => {
    const id = "11111111-1111-4111-8111-111111111111";
    const response = await GET(new Request("http://localhost/api/workspaces/test/logo"), { params: Promise.resolve({ id }) });
    expect(response.status).toBe(404);
    expect(mocks.admin).not.toHaveBeenCalled();
  });
});
