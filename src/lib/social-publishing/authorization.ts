import "server-only";

import { cookies } from "next/headers";
import { resolveLegacyWorkspaceId } from "@/lib/legacy-workspace-binding";
import { hasPublishingScope, refreshPlatformConnectionTokens } from "@/lib/oauth";
import { decryptSecret } from "@/lib/secure";
import { SecurityError } from "@/lib/security-error";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { ConnectionRow } from "@/lib/supabase/types";
import { updatePlatformConnectionTokens } from "@/lib/supabase/write-repository";
import { ACTIVE_WORKSPACE_COOKIE, workspaceIdPattern } from "@/lib/workspaces";

/** Verify the historical admin and authorize against the current server-side workspace binding. */
export async function assertLegacyPublishingScope(userId: string): Promise<void> {
  const forbidden = () => new SecurityError(403, "La publicación no está disponible en este espacio.");
  const unavailable = () => new SecurityError(503, "No se pudo verificar el acceso para publicar.");
  try {
    const ownerId = process.env.ALLOWED_USER_ID;
    if (!ownerId || ownerId.length !== 36 || !workspaceIdPattern.test(ownerId) ||
        ownerId !== ownerId.toLowerCase() || ownerId !== userId) throw forbidden();
    const supabase = await createServerSupabaseClient();
    const { data: { user }, error } = await supabase.auth.getUser();
    if (error || !user || user.is_anonymous || user.id !== ownerId) {
      throw forbidden();
    }

    const boundId = process.env.CONTENTOS_LEGACY_WORKSPACE_ID;
    const selected = (await cookies()).get(ACTIVE_WORKSPACE_COOKIE)?.value;
    if (boundId) {
      // The cookie can veto access but cannot establish the binding or ownership.
      if (!workspaceIdPattern.test(boundId) || (selected !== undefined && selected !== boundId)) throw forbidden();
      const { data, error } = await supabase.from("workspaces").select("id")
        .eq("owner_id", user.id).eq("id", boundId).maybeSingle();
      if (error) throw unavailable();
      if (!data || resolveLegacyWorkspaceId(user.id, [data], ownerId, boundId) !== boundId) {
        throw forbidden();
      }
    } else if (selected && workspaceIdPattern.test(selected)) {
      // In single-install mode, a stale/foreign cookie is not an active owned workspace.
      const { data, error } = await supabase.from("workspaces").select("id")
        .eq("owner_id", user.id).eq("id", selected).maybeSingle();
      if (error) throw unavailable();
      if (data) throw forbidden();
    }
  } catch (error) {
    if (error instanceof SecurityError) throw error;
    throw unavailable();
  }
}

export type PublishingConnection = {
  id: string;
  platform: "instagram" | "tiktok";
  accountExternalId: string;
  accessToken: string;
};

const reconnect = () => new SecurityError(409, "Reconecta la cuenta desde Mi cuenta para volver a publicar.");

function isUnexpired(expiresAt: string | null) {
  return expiresAt !== null && Date.parse(expiresAt) > Date.now();
}

/** Server-only credential lookup. Request handlers must authorize via assertLegacyPublishingScope first. */
export async function getPublishingConnection(connectionId: string): Promise<PublishingConnection> {
  if (!workspaceIdPattern.test(connectionId)) throw reconnect();
  try {
    const db = getSupabaseAdmin();
    const { data, error } = await db.from("platform_connections")
      .select("id, platform, account_external_id, status, scopes, access_token_encrypted, refresh_token_encrypted, token_expires_at, refresh_token_expires_at, updated_at")
      .eq("id", connectionId).maybeSingle();
    if (error) throw new SecurityError(503, "No se pudo verificar la conexión para publicar.");
    const row = data as Pick<ConnectionRow, "id" | "platform" | "account_external_id" | "status" | "scopes" |
      "access_token_encrypted" | "refresh_token_encrypted" | "token_expires_at" | "refresh_token_expires_at" | "updated_at"> | null;
    if (!row || row.id !== connectionId || row.status !== "active" || !row.account_external_id ||
        (row.platform !== "instagram" && row.platform !== "tiktok") || !row.access_token_encrypted ||
        !Array.isArray(row.scopes) || !hasPublishingScope(row.platform, row.scopes)) throw reconnect();

    const connection: PublishingConnection = {
      id: row.id,
      platform: row.platform,
      accountExternalId: row.account_external_id,
      accessToken: decryptSecret(row.access_token_encrypted),
    };
    const accessValid = isUnexpired(row.token_expires_at);
    // Instagram can only renew before expiry; TikTok can wait until access expires.
    const canRefresh = row.platform === "instagram" ? accessValid : !accessValid && row.refresh_token_encrypted &&
      (row.refresh_token_expires_at === null || isUnexpired(row.refresh_token_expires_at));
    if (canRefresh) {
      // The shared provider helper decides when a refresh is due and uses the historical app.
      const tokens = await refreshPlatformConnectionTokens({
        ...connection,
        scopes: row.scopes,
        refreshToken: row.platform === "tiktok" && row.refresh_token_encrypted ? decryptSecret(row.refresh_token_encrypted) : null,
        tokenExpiresAt: row.token_expires_at,
        refreshTokenExpiresAt: row.refresh_token_expires_at,
      });
      if (tokens) {
        if (!isUnexpired(tokens.tokenExpiresAt)) throw reconnect();
        const saved = await updatePlatformConnectionTokens({ id: row.id, updatedAt: row.updated_at }, tokens)
          .catch(() => { throw new SecurityError(503, "No se pudo actualizar la conexión para publicar."); });
        if (!saved) throw new SecurityError(409, "La conexión cambió. Intenta nuevamente.");
        return { ...connection, accessToken: tokens.accessToken };
      }
    }
    if (!accessValid) throw reconnect();
    return connection;
  } catch (error) {
    if (error instanceof SecurityError) throw error;
    throw reconnect();
  }
}
