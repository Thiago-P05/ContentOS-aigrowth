import "server-only";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { assertNoError } from "@/lib/supabase/errors";

type Actor = { userId: string; clientId: string };
export type Proposal = { sourceId: string; targetId: string; action: "link" | "unlink"; reason: string };

export async function proposeTranscriptLink(actor: Actor, input: Proposal) {
  if (input.sourceId === input.targetId) throw new Error("Las publicaciones deben ser distintas.");
  const { data, error } = await getSupabaseAdmin().rpc("propose_transcript_link", {
    p_owner_id: actor.userId, p_client_id: actor.clientId,
    p_source_id: input.sourceId, p_target_id: input.targetId,
    p_action: input.action, p_reason: input.reason,
  } as never);
  assertNoError(error);
  if (!data) throw new Error("No se pudo crear la propuesta.");
  return { requestId: data as string, status: "pending", reviewPath: "/content/links",
    message: "Pendiente de aprobación en ContentOS. No se modificó la transcripción." };
}

export type PendingLink = { id: string; source_id: string; target_id: string; action: Proposal["action"];
  client_id: string; reason: string; created_at: string };
export type ActiveLink = { source_id: string; target_id: string; created_at: string };

export async function listTranscriptLinks(userId: string, limit = 25, offset = 0) {
  const db = getSupabaseAdmin();
  const [pending, active] = await Promise.all([
    db.from("transcript_link_requests").select("id,source_id,target_id,action,client_id,reason,created_at")
      .eq("owner_id", userId).eq("status", "pending").order("created_at", { ascending: true })
      .order("id").range(offset, offset + limit - 1),
    db.from("transcript_links").select("source_id,target_id,created_at")
      .eq("owner_id", userId).order("created_at", { ascending: false })
      .order("target_id").range(offset, offset + limit - 1),
  ]);
  assertNoError(pending.error);
  assertNoError(active.error);
  return { pending: (pending.data ?? []) as PendingLink[], active: (active.data ?? []) as ActiveLink[] };
}

// Not a server action: the authenticated UI is the only caller of this RPC.
export async function decideTranscriptLink(userId: string, requestId: string, approve: boolean) {
  const { error } = await getSupabaseAdmin().rpc("decide_transcript_link", {
    p_owner_id: userId, p_request_id: requestId, p_approve: approve,
  } as never);
  assertNoError(error);
}
