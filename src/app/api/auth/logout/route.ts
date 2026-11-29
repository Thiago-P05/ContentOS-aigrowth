import { NextRequest, NextResponse } from "next/server";
import {
  enforceWorkspaceRouteSecurity,
  getErrorStatus,
  getPublicErrorMessage,
  logRouteError,
} from "@/lib/request-security";
import { createRouteHandlerSupabaseClient } from "@/lib/supabase/server";
import { ACTIVE_WORKSPACE_COOKIE } from "@/lib/workspaces";
import { canonicalUrl } from "@/lib/app-origin";

export async function POST(request: NextRequest) {
  try {
    await enforceWorkspaceRouteSecurity(request, {
      bucket: "auth-logout",
      rateLimit: { limit: 20, windowSeconds: 300 },
    });

    const response = NextResponse.redirect(canonicalUrl(request, "/login"), 303);
    response.headers.set("Cache-Control", "private, no-store");
    const supabase = createRouteHandlerSupabaseClient(request, response);
    const { error } = await supabase.auth.signOut();
    if (error) {
      logRouteError("api-auth-logout", error);
      return NextResponse.json({ error: "No se pudo cerrar sesion." }, {
        status: 500, headers: { "Cache-Control": "private, no-store" },
      });
    }
    response.cookies.set(ACTIVE_WORKSPACE_COOKIE, "", {
      path: "/", httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 0,
    });
    return response;
  } catch (error) {
    logRouteError("api-auth-logout", error);
    return NextResponse.json(
      { error: getPublicErrorMessage(error, "No se pudo cerrar sesion.") },
      { status: getErrorStatus(error), headers: { "Cache-Control": "private, no-store" } },
    );
  }
}
