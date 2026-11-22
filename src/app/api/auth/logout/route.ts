import { NextRequest, NextResponse } from "next/server";
import {
  enforceWorkspaceRouteSecurity,
  getErrorStatus,
  getPublicErrorMessage,
  logRouteError,
} from "@/lib/request-security";
import { createRouteHandlerSupabaseClient } from "@/lib/supabase/server";
import { ACTIVE_WORKSPACE_COOKIE } from "@/lib/workspaces";

export async function POST(request: NextRequest) {
  try {
    await enforceWorkspaceRouteSecurity(request, {
      bucket: "auth-logout",
      rateLimit: { limit: 20, windowSeconds: 300 },
    });

    const response = NextResponse.redirect(new URL("/login", request.url), 303);
    const supabase = createRouteHandlerSupabaseClient(request, response);
    await supabase.auth.signOut();
    response.cookies.set(ACTIVE_WORKSPACE_COOKIE, "", {
      path: "/", httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 0,
    });
    response.headers.set("Cache-Control", "no-store");
    return response;
  } catch (error) {
    logRouteError("api-auth-logout", error);
    return NextResponse.json(
      { error: getPublicErrorMessage(error, "No se pudo cerrar sesion.") },
      { status: getErrorStatus(error) },
    );
  }
}
