import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { SecurityError } from "@/lib/security-error";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { requireWorkspaceUser } from "@/lib/workspace-auth";
import { workspaceIdPattern } from "@/lib/workspaces";

export type WorkspaceOpenRouterModels = { analysis: string | null; transcription: string | null };
export type WorkspaceOpenRouterModelsPatch = Partial<WorkspaceOpenRouterModels>;

async function ownedWorkspace(workspaceId: string) {
  const { id: ownerId, supabase } = await requireWorkspaceUser();
  if (!workspaceIdPattern.test(workspaceId)) throw new SecurityError(404, "Not found");
  const { data, error } = await supabase.from("workspaces").select("id")
    .eq("owner_id", ownerId).eq("id", workspaceId).maybeSingle();
  if (error) throw new Error("Workspace query failed");
  if (!data) throw new SecurityError(404, "Not found");
  return { ownerId, workspaceId: data.id as string };
}

export async function getWorkspaceOpenRouterModels(workspaceId: string): Promise<WorkspaceOpenRouterModels> {
  const owned = await ownedWorkspace(workspaceId);
  const admin = getSupabaseAdmin() as unknown as SupabaseClient;
  const { data, error } = await admin.from("workspaces")
    .select("openrouter_analysis_model,openrouter_transcription_model")
    .eq("id", owned.workspaceId).eq("owner_id", owned.ownerId).maybeSingle();
  if (error) throw new Error("Model settings unavailable");
  if (!data) throw new SecurityError(404, "Not found");
  return { analysis: data.openrouter_analysis_model, transcription: data.openrouter_transcription_model };
}

export async function updateWorkspaceOpenRouterModels(workspaceId: string, patch: WorkspaceOpenRouterModelsPatch): Promise<void> {
  const owned = await ownedWorkspace(workspaceId);
  const values: Record<string, string | null> = {};
  if ("analysis" in patch) values.openrouter_analysis_model = patch.analysis ?? null;
  if ("transcription" in patch) values.openrouter_transcription_model = patch.transcription ?? null;
  const admin = getSupabaseAdmin() as unknown as SupabaseClient;
  const { data, error } = await admin.from("workspaces").update(values)
    .eq("id", owned.workspaceId).eq("owner_id", owned.ownerId).select("id").maybeSingle();
  if (error) throw new Error("Model settings unavailable");
  if (!data) throw new SecurityError(404, "Not found");
}
