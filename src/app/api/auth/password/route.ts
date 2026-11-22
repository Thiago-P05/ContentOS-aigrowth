import { NextRequest, NextResponse } from "next/server";
import { enforceWorkspaceRouteSecurity } from "@/lib/request-security";
import { SecurityError } from "@/lib/security-error";
import { createRouteHandlerSupabaseClient } from "@/lib/supabase/server";

export async function POST(request: NextRequest) {
  const cookies = NextResponse.next();
  const reply = (body: object, status: number) => {
    const response = NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
    cookies.cookies.getAll().forEach((cookie) => response.cookies.set(cookie));
    return response;
  };
  try {
    await enforceWorkspaceRouteSecurity(request, {
      bucket: "auth-password",
      rateLimit: { limit: 20, windowSeconds: 300 },
    });
    const body: unknown = await request.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body) ||
        Object.keys(body).length !== 2 || !("currentPassword" in body) || !("newPassword" in body) ||
        typeof body.currentPassword !== "string" || body.currentPassword.length < 1 || body.currentPassword.length > 1024 ||
        typeof body.newPassword !== "string" || body.newPassword.length < 8 || body.newPassword.length > 1024) {
      return reply({ error: "Solicitud inválida." }, 400);
    }
    const supabase = createRouteHandlerSupabaseClient(request, cookies);
    const { data, error: userError } = await supabase.auth.getUser();
    if (userError) {
      const status = userError.name === "AuthSessionMissingError" || userError.status === 401 || userError.status === 403 ? 401 : 503;
      return reply({ error: status === 401 ? "Unauthorized" : "Authentication unavailable" }, status);
    }
    if (!data.user || data.user.is_anonymous) return reply({ error: "Unauthorized" }, 401);
    const { error } = await supabase.auth.updateUser({
      password: body.newPassword,
      current_password: body.currentPassword,
    });
    if (error) {
      if (error.code === "reauthentication_needed") return reply({ error: "Volvé a iniciar sesión para cambiar tu contraseña." }, 403);
      if (error.status === 429) return reply({ error: "Demasiadas solicitudes. Intenta nuevamente más tarde." }, 429);
      if (error.status === 401 || error.status === 403) return reply({ error: "No se pudo verificar la sesión o la contraseña actual." }, 401);
      if (error.status === 400 || error.status === 422) return reply({ error: "No se pudo actualizar la contraseña. Verifica la contraseña actual y la nueva." }, 400);
      return reply({ error: "No se pudo actualizar la contraseña." }, 503);
    }
    return reply({ status: "updated" }, 200);
  } catch (error) {
    if (error instanceof SecurityError && [401, 403, 429, 503].includes(error.status)) {
      return reply({ error: error.publicMessage }, error.status);
    }
    return reply({ error: "No se pudo actualizar la contraseña." }, 503);
  }
}
