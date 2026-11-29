import { z } from "zod";
import { NextRequest, NextResponse } from "next/server";
import {
  enforceApiRouteSecurity,
  getErrorStatus,
  getPublicErrorMessage,
  logRouteError,
} from "@/lib/request-security";
import { SecurityError } from "@/lib/security-error";
import { createRouteHandlerSupabaseClient } from "@/lib/supabase/server";
import { canonicalUrl } from "@/lib/app-origin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteProps = {
  params: Promise<{
    clientId: string;
  }>;
};

export async function POST(request: NextRequest, { params }: RouteProps) {
  try {
    await enforceApiRouteSecurity(request, {
      bucket: "mcp-grant-disconnect",
      rateLimit: { limit: 10, windowSeconds: 300 },
    });

    const { clientId } = await params;
    if (!z.uuid().safeParse(clientId).success) {
      throw new SecurityError(400, "Cliente OAuth invalido.");
    }

    const response = NextResponse.redirect(canonicalUrl(request, "/agents"), 303);
    const supabase = createRouteHandlerSupabaseClient(request, response);
    const { error } = await supabase.auth.oauth.revokeGrant({ clientId });

    if (error) {
      throw new SecurityError(502, "No se pudo desconectar el cliente OAuth.");
    }

    return response;
  } catch (error) {
    logRouteError("api-mcp-grant-disconnect", error);
    return NextResponse.json(
      { error: getPublicErrorMessage(error, "No se pudo desconectar el cliente OAuth.") },
      { status: getErrorStatus(error) },
    );
  }
}
