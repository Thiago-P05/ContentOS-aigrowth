import {
  exchangeOAuthCode,
  getExpiredOAuthStateCookieConfig,
  getOAuthStateCookieName,
  isOAuthConfiguredForPlatform,
} from "@/lib/oauth";
import { normalizePlatform } from "@/lib/platforms";
import { verifySignedPayload } from "@/lib/secure";
import { upsertPlatformConnection } from "@/lib/supabase/repository";
import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";

const TIKTOK_PKCE_COOKIE_NAME = "oauth_pkce_tiktok";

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
  const { platform: rawPlatform } = await params;
  const platform = normalizePlatform(rawPlatform);

  if (!platform) {
    return NextResponse.redirect(new URL("/account?error=platform", request.url));
  }

  if (!isOAuthConfiguredForPlatform(platform)) {
    return NextResponse.redirect(new URL(`/account?error=${platform}-config`, request.url));
  }

  const url = new URL(request.url);
  const providerError = url.searchParams.get("error");
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const cookieState = request.cookies.get(getOAuthStateCookieName(platform))?.value;
  const codeVerifier =
    platform === "tiktok" ? request.cookies.get(TIKTOK_PKCE_COOKIE_NAME)?.value ?? null : null;
  const accountUrl = new URL("/account", request.url);

  if (providerError) {
    accountUrl.searchParams.set("error", providerError);
    const response = NextResponse.redirect(accountUrl);
    response.cookies.set(getExpiredOAuthStateCookieConfig(platform));
    response.cookies.set(getExpiredTikTokPkceCookieConfig());
    return response;
  }

  if (!code || !state || !cookieState || state !== cookieState) {
    accountUrl.searchParams.set("error", "state");
    const response = NextResponse.redirect(accountUrl);
    response.cookies.set(getExpiredOAuthStateCookieConfig(platform));
    response.cookies.set(getExpiredTikTokPkceCookieConfig());
    return response;
  }

  if (platform === "tiktok" && !codeVerifier) {
    accountUrl.searchParams.set("error", "pkce");
    const response = NextResponse.redirect(accountUrl);
    response.cookies.set(getExpiredOAuthStateCookieConfig(platform));
    response.cookies.set(getExpiredTikTokPkceCookieConfig());
    return response;
  }

  const parsedState = verifySignedPayload<{ platform: string }>(state);

  if (!parsedState || parsedState.platform !== platform) {
    accountUrl.searchParams.set("error", "state");
    const response = NextResponse.redirect(accountUrl);
    response.cookies.set(getExpiredOAuthStateCookieConfig(platform));
    response.cookies.set(getExpiredTikTokPkceCookieConfig());
    return response;
  }

  try {
    const connection = await exchangeOAuthCode(platform, code, request.nextUrl.origin, {
      codeVerifier,
    });
    await upsertPlatformConnection(connection);

    accountUrl.searchParams.set("connected", platform);
    const response = NextResponse.redirect(accountUrl);
    response.cookies.set(getExpiredOAuthStateCookieConfig(platform));
    response.cookies.set(getExpiredTikTokPkceCookieConfig());
    return response;
  } catch (error) {
    accountUrl.searchParams.set("error", error instanceof Error ? error.message : "oauth");
    const response = NextResponse.redirect(accountUrl);
    response.cookies.set(getExpiredOAuthStateCookieConfig(platform));
    response.cookies.set(getExpiredTikTokPkceCookieConfig());
    return response;
  }
}
