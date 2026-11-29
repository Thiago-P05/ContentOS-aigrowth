import "server-only";

import { cookies } from "next/headers";
import { requireWorkspaceUser } from "@/lib/workspace-auth";

export const ACTIVE_WORKSPACE_COOKIE = "contentos_active_workspace";
export const workspaceIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function listWorkspacesForUser() {
  const { id, supabase } = await requireWorkspaceUser();
  const { data, error } = await supabase.from("workspaces")
    .select("id, name, logo_path, created_at, updated_at")
    .eq("owner_id", id).order("created_at");
  if (error) throw new Error("Workspace query failed");
  return { ownerId: id, workspaces: data };
}

export async function listWorkspaces() {
  return (await listWorkspacesForUser()).workspaces;
}

export async function createWorkspace(name: string) {
  const { id, supabase } = await requireWorkspaceUser();
  const { data, error } = await supabase.from("workspaces")
    .insert({ owner_id: id, name }).select("id, name, logo_path, created_at, updated_at").single();
  if (error) throw new Error("Workspace creation failed");
  return data;
}

export async function resolveWorkspace(workspaceId: string) {
  const { id, supabase } = await requireWorkspaceUser();
  if (!workspaceIdPattern.test(workspaceId)) return null;
  const { data, error } = await supabase.from("workspaces")
    .select("id, name, logo_path, created_at, updated_at")
    .eq("owner_id", id).eq("id", workspaceId).maybeSingle();
  if (error) throw new Error("Workspace query failed");
  return data;
}

export async function resolveActiveWorkspace() {
  const workspaceId = (await cookies()).get(ACTIVE_WORKSPACE_COOKIE)?.value;
  if (!workspaceId) {
    await requireWorkspaceUser();
    return null;
  }
  return resolveWorkspace(workspaceId);
}
