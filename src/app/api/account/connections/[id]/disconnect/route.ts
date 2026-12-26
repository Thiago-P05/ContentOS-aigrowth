import { revokeTikTokToken, revokeYouTubeToken } from "@/lib/oauth";
import {
  disconnectPlatformConnection,
  getPlatformConnectionCredentials,
  listPlatformConnections,
} from "@/lib/supabase/repository";
import { enforceApiRouteSecurity, logRouteError } from "@/lib/request-security";
import { NextResponse } from "next/server";
import { canonicalUrl } from "@/lib/app-origin";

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

    // Read the row without credentials first: a disconnected row has no tokens and the
    // credentials mapper intentionally throws for it. Repeating disconnect stays idempotent.
    const connectionRow = (await listPlatformConnections({ includeDisconnected: true, includeBriefs: false }))
      .find((candidate) => candidate.id === id) ?? null;

    if (connectionRow?.status === "active") {
      const connection = await getPlatformConnectionCredentials(id);
      if (connection?.platform === "youtube") {
        try {
          await revokeYouTubeToken(connection.refreshToken ?? connection.accessToken);
        } catch (revokeError) {
          logRouteError("api-youtube-token-revoke", revokeError);
        }
      } else if (connection?.platform === "tiktok") {
        try {
          await revokeTikTokToken(connection.accessToken);
        } catch (revokeError) {
          logRouteError("api-tiktok-token-revoke", revokeError);
        }
      }
    }

    // Soft disconnect: keep the row id, content history and briefs; only credentials stop being usable.
    await disconnectPlatformConnection(id);

    return NextResponse.redirect(canonicalUrl(request, "/account?disconnected=1"), 303);
  } catch (error) {
    logRouteError("api-connection-disconnect", error);
    return NextResponse.redirect(
      canonicalUrl(request, "/account?error=disconnect"),
      303,
    );
  }
}
