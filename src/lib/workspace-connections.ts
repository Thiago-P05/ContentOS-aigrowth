import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { getWorkspaceOAuthApp, type WorkspaceOAuthApp } from "@/lib/workspace-oauth";
import { encryptSecret } from "@/lib/secure";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { requireWorkspaceUser } from "@/lib/workspace-auth";
import { resolveWorkspace, workspaceIdPattern } from "@/lib/workspaces";
import { SecurityError } from "@/lib/security-error";
import type { Platform } from "@/lib/types";

type Connection = {
  platform: Platform; accountExternalId: string; accountUsername: string | null; displayName: string | null;
  accessToken: string; refreshToken: string | null; tokenExpiresAt: string | null;
  refreshTokenExpiresAt: string | null; scopes: string[];
};

async function ownedWorkspace(workspaceId: string, expectedUserId?: string) {
  const user = await requireWorkspaceUser();
  if (expectedUserId && user.id !== expectedUserId) throw new SecurityError(403, "Forbidden");
  const workspace = workspaceIdPattern.test(workspaceId) ? await resolveWorkspace(workspaceId) : null;
  if (!workspace) throw new SecurityError(404, "Not found");
  return { workspaceId: workspace.id as string, ownerId: user.id };
}

export async function verifyWorkspaceConnectionOwner(workspaceId: string, expectedUserId?: string) {
  return ownedWorkspace(workspaceId, expectedUserId);
}

export async function listWorkspaceConnections(workspaceId: string) {
  const scope = await ownedWorkspace(workspaceId);
  const admin = getSupabaseAdmin() as unknown as SupabaseClient;
  const { data, error } = await admin.from("workspace_connections")
    .select("id,platform,account_username,display_name,status")
    .eq("workspace_id", scope.workspaceId).order("created_at");
  if (error) throw new Error("Unable to list connections");
  const [instagram, tiktok, youtube] = await Promise.all(
    (["instagram", "tiktok", "youtube"] as const).map((platform) => getWorkspaceOAuthApp(scope.workspaceId, platform)),
  );
  return {
    connections: (data ?? []).map((row) => ({
      id: row.id, platform: row.platform, accountUsername: row.account_username,
      displayName: row.display_name, status: row.status,
    })),
    providers: {
      instagram: Boolean(instagram),
      tiktok: Boolean(tiktok),
      youtube: Boolean(youtube),
    },
  };
}

/**
 * Persists a workspace OAuth grant by (workspace, platform, external account id).
 * Reconnecting an existing account updates that row in place through the upsert
 * RPC, preserving its historical id and related data; it never disconnects or
 * deletes the previous connection first.
 */
export async function saveWorkspaceConnection(workspaceId: string, expectedUserId: string, connection: Connection, app: Pick<WorkspaceOAuthApp, "source" | "fingerprint">) {
  const scope = await ownedWorkspace(workspaceId, expectedUserId);
  const admin = getSupabaseAdmin() as unknown as SupabaseClient;
  const { data, error } = await admin.rpc("upsert_workspace_connection_v2", {
    p_workspace_id: scope.workspaceId, p_owner_id: scope.ownerId,
    p_platform: connection.platform, p_external_id: connection.accountExternalId,
    p_username: connection.accountUsername, p_display_name: connection.displayName,
    p_access_token: encryptSecret(connection.accessToken),
    p_refresh_token: connection.refreshToken ? encryptSecret(connection.refreshToken) : null,
    p_token_expires_at: connection.tokenExpiresAt, p_refresh_expires_at: connection.refreshTokenExpiresAt,
    p_scopes: connection.scopes,
    p_app_source: app.source, p_app_fingerprint: app.fingerprint,
  });
  if (error || !data) throw new Error("Unable to save connection");
}

export async function disconnectWorkspaceConnection(workspaceId: string, connectionId: string) {
  const scope = await ownedWorkspace(workspaceId);
  if (!workspaceIdPattern.test(connectionId)) throw new SecurityError(404, "Not found");
  const admin = getSupabaseAdmin() as unknown as SupabaseClient;
  const { data, error } = await admin.from("workspace_connections").update({
    status: "disconnected", access_token_encrypted: null, refresh_token_encrypted: null,
    token_expires_at: null, refresh_token_expires_at: null, updated_at: new Date().toISOString(),
  }).eq("workspace_id", scope.workspaceId).eq("id", connectionId).select("id").maybeSingle();
  if (error) throw new Error("Unable to disconnect connection");
  if (!data) throw new SecurityError(404, "Not found");
}

// A signed provider revocation applies to every workspace using this TikTok
// identity. Before the migration, PostgREST reports this particular table absent.
export async function revokeTikTokWorkspaceConnections(externalId: string) {
  const admin = getSupabaseAdmin() as unknown as SupabaseClient;
  const { error } = await admin.from("workspace_connections").update({
    status: "disconnected", access_token_encrypted: null, refresh_token_encrypted: null,
    token_expires_at: null, refresh_token_expires_at: null, updated_at: new Date().toISOString(),
  }).eq("platform", "tiktok").eq("account_external_id", externalId).eq("app_source", "legacy");
  if (error && !(
    (error.code === "42P01" || error.code === "PGRST205") &&
    /(?:public\.)?workspace_connections\b/i.test(error.message)
  )) throw new Error("Unable to revoke workspace connections");
}
