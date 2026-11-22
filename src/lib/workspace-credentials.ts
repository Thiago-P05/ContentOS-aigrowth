import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { decryptSecret, encryptSecret } from "@/lib/secure";
import { SecurityError } from "@/lib/security-error";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { requireWorkspaceUser } from "@/lib/workspace-auth";
import { workspaceIdPattern } from "@/lib/workspaces";
import { CREDENTIAL_KEYS, isCredentialKey, isValidCredentialValue, type CredentialKey, type CredentialStatus, type CredentialValues } from "@/lib/workspace-credential-types";

async function ownedWorkspace(workspaceId: string): Promise<string> {
  const { id, supabase } = await requireWorkspaceUser();
  if (!workspaceIdPattern.test(workspaceId)) throw new SecurityError(404, "Not found");
  const { data, error } = await supabase.from("workspaces").select("id")
    .eq("owner_id", id).eq("id", workspaceId).maybeSingle();
  if (error) throw new Error("Workspace query failed");
  if (!data) throw new SecurityError(404, "Not found");
  return data.id;
}

function adminClient() {
  return getSupabaseAdmin() as unknown as SupabaseClient;
}

export async function getWorkspaceCredentialStatus(workspaceId: string): Promise<CredentialStatus> {
  const id = await ownedWorkspace(workspaceId);
  const { data, error } = await adminClient().from("workspace_credentials").select("key").eq("workspace_id", id);
  if (error) throw new Error("Unable to read credentials");
  const configured = new Set((data ?? []).map((row) => row.key));
  return Object.fromEntries(CREDENTIAL_KEYS.map((key) => [key, { configured: configured.has(key) }])) as CredentialStatus;
}

export async function saveWorkspaceCredentials(workspaceId: string, values: CredentialValues): Promise<void> {
  const id = await ownedWorkspace(workspaceId);
  const rows = Object.entries(values).flatMap(([key, value]) => {
    if (!isCredentialKey(key) || typeof value !== "string") {
      throw new Error("Invalid credentials");
    }
    if (!value.trim()) return [];
    if (!isValidCredentialValue(value)) throw new Error("Invalid credentials");
    return [{
      workspace_id: id, key,
      ciphertext: encryptSecret(JSON.stringify({ version: 1, workspaceId: id, key, value })),
    }];
  });
  if (!rows.length) return;
  const { error } = await adminClient().from("workspace_credentials").upsert(rows, { onConflict: "workspace_id,key" });
  if (error) throw new Error("Unable to save credentials");
}

export async function getWorkspaceCredentialValues(workspaceId: string, keys: readonly CredentialKey[]): Promise<CredentialValues> {
  const id = await ownedWorkspace(workspaceId);
  if (!keys.every(isCredentialKey)) throw new Error("Invalid credential key");
  if (!keys.length) return {};
  const { data, error } = await adminClient().from("workspace_credentials")
    .select("key,ciphertext").eq("workspace_id", id).in("key", [...new Set(keys)]);
  if (error) throw new Error("Unable to read credentials");
  const result: CredentialValues = {};
  try {
    for (const row of data ?? []) {
      if (!isCredentialKey(row.key) || !keys.includes(row.key)) throw new Error();
      const envelope: unknown = JSON.parse(decryptSecret(row.ciphertext));
      if (!envelope || typeof envelope !== "object") throw new Error();
      const entry = envelope as Record<string, unknown>;
      if (entry.version !== 1 || entry.workspaceId !== id || entry.key !== row.key ||
          typeof entry.value !== "string" || !entry.value.trim()) throw new Error();
      result[row.key] = entry.value;
    }
  } catch {
    throw new Error("Unable to decrypt credentials");
  }
  return result;
}
