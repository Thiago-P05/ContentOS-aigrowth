import { disconnectPlatformConnection } from "@/lib/supabase/repository";
import { enforceApiRouteSecurity, logRouteError } from "@/lib/request-security";
import { NextResponse } from "next/server";

export const runtime = "nodejs";

type RouteProps = {
  params: Promise<{
    id: string;
  }>;
};

export async function POST(request: Request, { params }: RouteProps) {
  const { id } = await params;

  try {
    await enforceApiRouteSecurity(request, {
      bucket: "connection-disconnect",
      rateLimit: { limit: 10, windowSeconds: 300 },
    });

    await disconnectPlatformConnection(id);

    return NextResponse.redirect(new URL("/account?disconnected=1", request.url), 303);
  } catch (error) {
    logRouteError("api-connection-disconnect", error);
    return NextResponse.redirect(
      new URL("/account?error=disconnect", request.url),
      303,
    );
  }
}
