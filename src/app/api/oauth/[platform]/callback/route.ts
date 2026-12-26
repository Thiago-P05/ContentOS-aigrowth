import {
  assertPublishingGrant,
  exchangeOAuthCode,
  getExpiredOAuthStateCookieConfig,
  getOAuthStateCookieName,
  isOAuthConfiguredForPlatform,
  PublishingPermissionError,
} from "@/lib/oauth";
import { normalizePlatform } from "@/lib/platforms";
import { enforceApiRouteSecurity, enforceWorkspaceRouteSecurity, logRouteError } from "@/lib/request-security";
import { saveWorkspaceConnection, verifyWorkspaceConnectionOwner } from "@/lib/workspace-connections";
import { getWorkspaceOAuthApp } from "@/lib/workspace-oauth";
import { verifySignedPayload } from "@/lib/secure";
import { assertLegacyPublishingScope } from "@/lib/social-publishing/authorization";
import { upsertPlatformConnection } from "@/lib/supabase/repository";
import { NextRequest, NextResponse } from "next/server";
import { canonicalUrl, hasCanonicalHost } from "@/lib/app-origin";

export const runtime = "nodejs";

const TIKTOK_PKCE_COOKIE_NAME = "oauth_pkce_tiktok";
const OAUTH_STATE_TTL_MS = 1000 * 60 * 10;

type RouteProps = {
  params: Promise<{
    platform: string;
  }>;
};

function getExpiredTikTokPkceCookieConfig() {
  return {
    name: TIKTOK_PKCE_COOKIE_NAME,
    value: "",
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  };
}

export async function GET(request: NextRequest, { params }: RouteProps) {
  if (!hasCanonicalHost(request)) {
    const response = NextResponse.redirect(canonicalUrl(request, "/account?error=oauth"));
    response.headers.set("Cache-Control", "no-store");
    return response;
  }
  let workspaceMode = false;
  let publishingMode = false;
  try {
    const { platform: rawPlatform } = await params;
    const platform = normalizePlatform(rawPlatform);
    const url = new URL(request.url);
    const state = url.searchParams.get("state");
    const cookieState = platform ? request.cookies.get(getOAuthStateCookieName(platform))?.value : undefined;
    type State = { platform?: string; createdAt?: string; channel?: string; userId?: string; workspaceId?: string; nonce?: string; appFingerprint?: string; purpose?: string };
    const queryState = state ? verifySignedPayload<State>(state) : null;
    const savedState = cookieState ? verifySignedPayload<State>(cookieState) : null;
    workspaceMode = queryState?.channel === "workspace" || savedState?.channel === "workspace";
    publishingMode = queryState?.purpose === "publishing" || savedState?.purpose === "publishing";
    const securityOptions = {
      bucket: "oauth-callback",
      rateLimit: { limit: 10, windowSeconds: 300 },
      requireOrigin: false,
    };
    const legacyUser = workspaceMode ? null : await enforceApiRouteSecurity(request, securityOptions);
    if (workspaceMode) await enforceWorkspaceRouteSecurity(request, securityOptions);

    if (!platform) {
      return NextResponse.redirect(canonicalUrl(request, workspaceMode ? "/workspaces/settings?error=oauth" : "/account?error=oauth"));
    }

    if (!workspaceMode && !isOAuthConfiguredForPlatform(platform)) {
      return NextResponse.redirect(canonicalUrl(request, "/account?error=oauth"));
    }

    const providerError = url.searchParams.get("error");
    const code = url.searchParams.get("code");
    const codeVerifier =
      platform === "tiktok" ? request.cookies.get(TIKTOK_PKCE_COOKIE_NAME)?.value ?? null : null;
    const accountUrl = canonicalUrl(request, workspaceMode ? "/workspaces/settings" : "/account");
    const finish = (error?: "oauth" | "publish_permission") => {
      if (error) accountUrl.searchParams.set("error", error);
      const response = NextResponse.redirect(accountUrl);
      response.cookies.set(getExpiredOAuthStateCookieConfig(platform));
      if (platform === "tiktok") response.cookies.set(getExpiredTikTokPkceCookieConfig());
      return response;
    };
    if ((!publishingMode && providerError) || !state || state !== cookieState) return finish("oauth");

    const parsedState = queryState;
    const createdAt = parsedState?.createdAt ? new Date(parsedState.createdAt).getTime() : Number.NaN;
    const isFreshState =
      Number.isFinite(createdAt) && createdAt <= Date.now() && Date.now() - createdAt <= OAUTH_STATE_TTL_MS;

    if (!parsedState || parsedState.platform !== platform || !isFreshState ||
        (parsedState.channel !== undefined && parsedState.channel !== "workspace") ||
        (parsedState.purpose !== undefined && parsedState.purpose !== "publishing") ||
        (workspaceMode && (parsedState.channel !== "workspace" || !parsedState.userId || !parsedState.workspaceId || !parsedState.nonce || !parsedState.appFingerprint)) ||
        (publishingMode && (workspaceMode || platform === "youtube" || parsedState.workspaceId !== undefined ||
          !parsedState.nonce || !legacyUser || parsedState.userId !== legacyUser.id))) {
      return finish("oauth");
    }

    try {
      if (publishingMode) {
        await assertLegacyPublishingScope(parsedState.userId!);
        if (providerError) return finish(providerError === "access_denied" || providerError === "invalid_scope" ? "publish_permission" : "oauth");
      }
      if (!code || (platform === "tiktok" && !codeVerifier)) return finish("oauth");
      let app: Awaited<ReturnType<typeof getWorkspaceOAuthApp>> = null;
      if (workspaceMode) {
        await verifyWorkspaceConnectionOwner(parsedState.workspaceId!, parsedState.userId!);
        app = await getWorkspaceOAuthApp(parsedState.workspaceId!, platform);
        if (!app || app.fingerprint !== parsedState.appFingerprint) throw new Error("OAuth unavailable");
        accountUrl.searchParams.set("workspaceId", parsedState.workspaceId!);
      }
      const connection = await exchangeOAuthCode(platform, code, undefined, {
        codeVerifier,
        ...(publishingMode ? { purpose: "publishing" } : {}),
        ...(app ? { allowMissingRefreshToken: true, credentials: { clientId: app.clientId, clientSecret: app.clientSecret } } : {}),
      });
      if (publishingMode) assertPublishingGrant(platform, connection.scopes);
      if (workspaceMode && app) {
        const currentApp = await getWorkspaceOAuthApp(parsedState.workspaceId!, platform);
        if (!currentApp || currentApp.fingerprint !== app.fingerprint) throw new Error("OAuth unavailable");
        // Only persist after ownership, state, app provenance and token exchange all passed.
        // The workspace upsert keeps the existing row id for the same account; never disconnect/delete first.
        await saveWorkspaceConnection(parsedState.workspaceId!, parsedState.userId!, connection, app);
      } else await upsertPlatformConnection(connection);

      accountUrl.searchParams.set("connected", platform);
      return finish();
    } catch (error) {
      if (!workspaceMode && !publishingMode) logRouteError(`oauth-callback:${platform}`, error);
      return finish(publishingMode && error instanceof PublishingPermissionError ? "publish_permission" : "oauth");
    }
  } catch (error) {
    if (!workspaceMode && !publishingMode) logRouteError("oauth-callback", error);
    return NextResponse.redirect(canonicalUrl(request, workspaceMode ? "/workspaces/settings?error=oauth" : "/account?error=oauth"));
  }
}
