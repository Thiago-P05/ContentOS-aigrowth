import "server-only";

import { cache } from "react";
import { redirect } from "next/navigation";
import type { User } from "@supabase/supabase-js";
import { env } from "@/lib/env";
import { SecurityError } from "@/lib/security-error";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { isLegacyUserAllowed } from "@/lib/legacy-allowlist";
import { cookies } from "next/headers";
import { ACTIVE_WORKSPACE_COOKIE, resolveWorkspace, workspaceIdPattern } from "@/lib/workspaces";

export function isAllowedSupabaseUser(user: Pick<User, "id" | "email"> | null | undefined) {
  return isLegacyUserAllowed(user, {
    allowedId: env.ALLOWED_USER_ID, allowedEmail: env.ALLOWED_USER_EMAIL,
    signupEnabled: process.env.CONTENTOS_ENABLE_SIGNUP === "true",
  });
}

const getAllowedUser = cache(async () => {
  try {
    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase.auth.getClaims();
    const claims = data?.claims as { sub?: unknown; email?: unknown } | null;
    // Delegated OAuth clients may propose changes, never act as a browser session.
    if (claims && "client_id" in claims) return null;
    const user =
      typeof claims?.sub === "string"
        ? {
            id: claims.sub,
            ...(typeof claims.email === "string" ? { email: claims.email } : {}),
          }
        : null;

    if (error || !isAllowedSupabaseUser(user)) {
      return null;
    }

    return user;
  } catch (err) {
    console.error("[server-auth] Error al obtener el usuario:", err);
    throw new SecurityError(503, "Error de autenticacion. Intenta nuevamente.");
  }
});

export async function requireAllowedUser() {
  if (!(env.ALLOWED_USER_ID || (process.env.CONTENTOS_ENABLE_SIGNUP !== "true" && env.ALLOWED_USER_EMAIL))) {
    throw new SecurityError(503, "Configuracion de seguridad incompleta.");
  }

  const user = await getAllowedUser();

  if (!user) {
    throw new SecurityError(401, "Unauthorized");
  }

  return user;
}

export async function requireAllowedPageUser() {
  let user;
  try {
    user = await requireAllowedUser();
  } catch (err) {
    if (err instanceof SecurityError && err.status === 503) throw err;
    redirect("/login");
  }

  const ownerId = process.env.ALLOWED_USER_ID;
  const legacyId = process.env.CONTENTOS_LEGACY_WORKSPACE_ID;
  const canonicalUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  if (ownerId && legacyId && canonicalUuid.test(ownerId) && canonicalUuid.test(legacyId) && user.id === ownerId) {
    const selected = (await cookies()).get(ACTIVE_WORKSPACE_COOKIE)?.value;
    if (selected && workspaceIdPattern.test(selected) && selected.toLowerCase() !== legacyId) {
      let workspace;
      try {
        workspace = await resolveWorkspace(selected);
      } catch {
        throw new SecurityError(503, "Workspace unavailable");
      }
      if (workspace) redirect("/workspaces");
    }
  }
  return user;
}
