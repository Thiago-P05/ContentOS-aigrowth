import {
  buildOAuthAuthorizationUrl,
  getOAuthCallbackUrl,
  getOAuthStateCookieConfig,
  isOAuthConfiguredForPlatform,
} from "@/lib/oauth";
import { enforceApiRouteSecurity, enforceWorkspaceRouteSecurity, logRouteError } from "@/lib/request-security";
import { verifyWorkspaceConnectionOwner } from "@/lib/workspace-connections";
import { getWorkspaceOAuthApp } from "@/lib/workspace-oauth";
import { assertLegacyPublishingScope } from "@/lib/social-publishing/authorization";
import { normalizePlatform } from "@/lib/platforms";
import { createSignedPayload } from "@/lib/secure";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { canonicalUrl, hasCanonicalHost } from "@/lib/app-origin";

export const runtime = "nodejs";

const OAUTH_PKCE_TTL_SECONDS = 60 * 10;
const TIKTOK_PKCE_COOKIE_NAME = "oauth_pkce_tiktok";

type RouteProps = {
  params: Promise<{
    platform: string;
  }>;
};

function createTikTokPkcePair() {
  const codeVerifier = randomBytes(64).toString("hex");
  const codeChallenge = createHash("sha256").update(codeVerifier).digest("base64url");

  return { codeVerifier, codeChallenge };
}


function getTikTokPkceCookieConfig(value: string) {
  return {
    name: TIKTOK_PKCE_COOKIE_NAME,
    value,
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: OAUTH_PKCE_TTL_SECONDS,
  };
}

export async function GET(request: NextRequest, { params }: RouteProps) {
  const workspaceId = request.nextUrl.searchParams.get("workspaceId");
  const workspaceMode = request.nextUrl.searchParams.has("workspaceId");
  const purposes = request.nextUrl.searchParams.getAll("purpose");
  const purpose = purposes.length === 1 && purposes[0] === "publishing" ? "publishing" : undefined;
  try {
    const { platform: rawPlatform } = await params;
    const platform = normalizePlatform(rawPlatform);
    if (!platform || (purposes.length > 0 && (!purpose || workspaceMode || platform === "youtube"))) {
      return NextResponse.redirect(canonicalUrl(request, workspaceMode ? "/workspaces/settings?error=oauth" : "/account?error=oauth"));
    }

    const securityOptions = {
      bucket: "oauth-start",
      rateLimit: { limit: 10, windowSeconds: 300 },
      requireOrigin: false,
    };
    let publishingUserId: string | undefined;
    if (workspaceMode) await enforceWorkspaceRouteSecurity(request, securityOptions);
    else {
      const user = await enforceApiRouteSecurity(request, securityOptions);
      if (purpose) {
        await assertLegacyPublishingScope(user.id);
        publishingUserId = user.id;
      }
    }
    const workspaceScope = workspaceMode ? await verifyWorkspaceConnectionOwner(workspaceId ?? "") : null;

    const app = workspaceScope ? await getWorkspaceOAuthApp(workspaceScope.workspaceId, platform) : null;
    if (workspaceScope ? !app : !isOAuthConfiguredForPlatform(platform)) {
      return NextResponse.redirect(canonicalUrl(request, workspaceMode ? "/workspaces/settings?error=oauth" : "/account?error=oauth"));
    }

    const requestUrl = new URL(request.url);
    const callbackUrl = new URL(getOAuthCallbackUrl(platform));

    // Preview deployments cannot share the state cookie with the registered callback domain.
    if (!hasCanonicalHost(request, callbackUrl.origin)) {
      const target = new URL(`/api/oauth/${platform}/start`, callbackUrl.origin);
      target.search = requestUrl.search;
      if (workspaceScope) target.searchParams.set("workspaceId", workspaceScope.workspaceId);
      return NextResponse.redirect(target);
    }

    const state = createSignedPayload({
      platform,
      nonce: randomUUID(),
      createdAt: new Date().toISOString(),
      ...(workspaceScope && app ? { channel: "workspace", userId: workspaceScope.ownerId, workspaceId: workspaceScope.workspaceId, appFingerprint: app.fingerprint } : {}),
      ...(purpose ? { purpose, userId: publishingUserId } : {}),
    });
    const pkcePair = platform === "tiktok" ? createTikTokPkcePair() : null;
    const response = NextResponse.redirect(
      buildOAuthAuthorizationUrl(
        platform,
        state,
        undefined,
        workspaceScope && app
          ? { ...(pkcePair ? { codeChallenge: pkcePair.codeChallenge } : {}), credentials: { clientId: app.clientId, clientSecret: app.clientSecret } }
          : pkcePair || purpose
            ? { ...(pkcePair ? { codeChallenge: pkcePair.codeChallenge } : {}), ...(purpose ? { purpose } : {}) }
            : undefined,
      ),
    );

    response.cookies.set(getOAuthStateCookieConfig(platform, state));

    if (pkcePair) {
      response.cookies.set(getTikTokPkceCookieConfig(pkcePair.codeVerifier));
    }

    return response;
  } catch (error) {
    if (!workspaceMode && !purpose) logRouteError("oauth-start", error);
    return NextResponse.redirect(canonicalUrl(request, workspaceMode ? "/workspaces/settings?error=oauth" : "/account?error=oauth"));
  }
}
