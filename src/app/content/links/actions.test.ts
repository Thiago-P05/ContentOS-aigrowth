import { beforeEach, expect, it, vi } from "vitest";
import { reviewTranscriptLink } from "./actions";

const m = vi.hoisted(() => ({ guard: vi.fn(), rpc: vi.fn(), revalidate: vi.fn() }));
vi.mock("@/lib/server-auth", () => ({ requireAllowedPageUser: m.guard }));
vi.mock("@/lib/supabase/admin", () => ({ getSupabaseAdmin: () => ({ rpc: m.rpc }) }));
vi.mock("next/navigation", () => ({ redirect: (path: string) => { throw new Error(path); } }));
vi.mock("next/cache", () => ({ revalidatePath: m.revalidate }));

const requestId = "33333333-3333-4333-8333-333333333333";
function submit(decision: string) {
  const fields = new FormData();
  fields.set("requestId", requestId);
  fields.set("decision", decision);
  fields.set("userId", "spoofed");
  return reviewTranscriptLink(fields);
}

beforeEach(() => {
  vi.resetAllMocks();
  m.guard.mockResolvedValue({ id: "owner" });
  m.rpc.mockResolvedValue({ error: null });
});
it.each(["approve", "reject"])("uses only the logged-in owner for %s", async decision => {
  await expect(submit(decision)).rejects.toThrow(decision === "approve" ? "approved" : "rejected");
  expect(m.rpc).toHaveBeenCalledWith("decide_transcript_link", {
    p_owner_id: "owner", p_request_id: requestId, p_approve: decision === "approve",
  });
  expect(m.revalidate).toHaveBeenCalledWith("/content", "layout");
});
it("rejects unknown decisions and unauthenticated requests before the RPC", async () => {
  await expect(submit("yes")).rejects.toThrow("invalid");
  m.guard.mockRejectedValueOnce(new Error("blocked"));
  await expect(submit("approve")).rejects.toThrow("blocked");
  expect(m.rpc).not.toHaveBeenCalled();
});
it("never announces success on stale approval or exposes a database error", async () => {
  m.rpc.mockRejectedValueOnce(new Error("private"));
  await expect(submit("approve")).rejects.toThrow("conflict");
  expect(m.revalidate).not.toHaveBeenCalled();
});
