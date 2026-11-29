import type { SupabaseClient } from "@supabase/supabase-js";
import { env, hasSupabaseConfig } from "@/lib/env";
import { decryptSecret } from "@/lib/secure";
import { getSupabaseAdmin } from "@/lib/supabase/admin";

export type OpenRouterAgent = "analysis" | "transcription";
export type OpenRouterAgentConfig = { model: string; apiKey?: string; explicitModel?: boolean };
export type OpenRouterConfigResolver = (agent: OpenRouterAgent) => Promise<OpenRouterAgentConfig>;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function missingSchema(error: { code?: string; message?: string }, expected: string) {
  return ["42P01", "42703", "PGRST204", "PGRST205"].includes(error.code ?? "") &&
    (error.message ?? "").includes(expected);
}

/**
 * The dataset is legacy-global. Its only permitted workspace is the canonical,
 * DB-verified installation binding; no request identity or selected workspace is used.
 * Safe to import from the Node CLI (no Next headers or server-only package).
 */
export async function resolveLegacyOpenRouterConfig(agent: OpenRouterAgent): Promise<OpenRouterAgentConfig> {
  const model = agent === "analysis" ? env.OPENROUTER_ANALYSIS_MODEL : env.OPENROUTER_TRANSCRIPTION_MODEL;
  const legacy: OpenRouterAgentConfig = { model };
  const owner = process.env.ALLOWED_USER_ID;
  const workspace = process.env.CONTENTOS_LEGACY_WORKSPACE_ID;
  if (!owner || !workspace || !uuid.test(owner) || !uuid.test(workspace) || !hasSupabaseConfig()) return legacy;
  const admin = getSupabaseAdmin() as unknown as SupabaseClient;
  const column = agent === "analysis" ? "openrouter_analysis_model" : "openrouter_transcription_model";
  const settings = await admin.from("workspaces").select(`id,${column}`)
    .eq("id", workspace).eq("owner_id", owner).maybeSingle();
  if (settings.error) {
    if (missingSchema(settings.error, column) || missingSchema(settings.error, "workspaces")) return legacy;
    throw new Error("Workspace configuration unavailable");
  }
  if (!settings.data) return legacy;
  const selected = (settings.data as unknown as Record<string, unknown>)[column];
  if (selected !== null && typeof selected !== "string") throw new Error("Workspace configuration unavailable");
  const key = agent === "analysis" ? "OPENROUTER_API_KEY_ANALYSIS" : "OPENROUTER_API_KEY_TRANSCRIPTION";
  const credential = await admin.from("workspace_credentials").select("ciphertext")
    .eq("workspace_id", workspace).eq("key", key).maybeSingle();
  if (credential.error) {
    if (missingSchema(credential.error, "workspace_credentials")) return legacy;
    throw new Error("Workspace configuration unavailable");
  }
  const configured = selected === null ? legacy : { model: selected, explicitModel: true };
  if (!credential.data) return configured;
  try {
    const envelope: unknown = JSON.parse(decryptSecret(credential.data.ciphertext));
    if (!envelope || typeof envelope !== "object") throw new Error();
    const entry = envelope as Record<string, unknown>;
    if (entry.version !== 1 || entry.workspaceId !== workspace || entry.key !== key ||
        typeof entry.value !== "string" || !entry.value.trim()) throw new Error();
    return { ...configured, apiKey: entry.value };
  } catch {
    throw new Error("Workspace configuration unavailable");
  }
}

/** One lazy, independent promise per agent and invocation; never a global cache. */
export function createLegacyOpenRouterConfigResolver(): OpenRouterConfigResolver {
  const cache = new Map<OpenRouterAgent, Promise<OpenRouterAgentConfig>>();
  return (agent) => {
    let value = cache.get(agent);
    if (!value) {
      value = resolveLegacyOpenRouterConfig(agent);
      cache.set(agent, value);
    }
    return value;
  };
}
