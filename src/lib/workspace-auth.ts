import "server-only";

import { SecurityError } from "@/lib/security-error";
import { createServerSupabaseClient } from "@/lib/supabase/server";

/** A verified Supabase identity, independent from the legacy allowlist. */
export async function requireWorkspaceUser() {
  try {
    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase.auth.getClaims();
    const claims = data?.claims;
    if (error || typeof claims?.sub !== "string" || !claims.sub || claims.is_anonymous === true) {
      throw new SecurityError(401, "Unauthorized");
    }
    return { id: claims.sub, supabase };
  } catch (error) {
    if (error instanceof SecurityError) throw error;
    throw new SecurityError(503, "Authentication unavailable");
  }
}
