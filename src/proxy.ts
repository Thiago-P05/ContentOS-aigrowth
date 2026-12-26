import { NextResponse, type NextRequest } from "next/server";
import { normalizeRedirectPath } from "@/lib/auth";
import { createProxySupabaseClient } from "@/lib/supabase/server";
import { isLegacyUserAllowed } from "@/lib/legacy-allowlist";
import { publicationCapabilityPattern, publicationMediaPrefix } from "@/lib/social-publishing/provider-media-path";
import { appOrigin, canonicalUrl } from "@/lib/app-origin";

const PUBLIC_FILE_PATTERN = /\.[^/]+$/;

function hasSupabaseAuthConfig() {
  return Boolean((process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL) && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
}

function isAllowedSupabaseUser(user: { id: string; email?: string | null } | null | undefined) {
  return isLegacyUserAllowed(user, {
    allowedId: process.env.ALLOWED_USER_ID, allowedEmail: process.env.ALLOWED_USER_EMAIL,
    signupEnabled: process.env.CONTENTOS_ENABLE_SIGNUP === "true",
  });
}

export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const isWorkspaceRoute = pathname === "/workspaces" || pathname.startsWith("/workspaces/") ||
    pathname === "/api/workspaces" || pathname.startsWith("/api/workspaces/");
  const isPublicationMediaRoute = pathname.startsWith(publicationMediaPrefix);
  // Next redirects trailing slashes by default; classify either form if it reaches Proxy.
  const isPrivatePublicationRoute = /^\/api\/(?:scripts\/[^/]+\/)?publications(?:\/upload|\/[^/]+\/refresh)?\/?$/.test(pathname);
  const isScheduleRoute = pathname === "/api/sync/schedule" || pathname === "/api/sync/schedule/";
  const isCronPath = pathname === "/api/sync/cron" || pathname.startsWith("/api/sync/cron/");

  if (pathname === "/about" && (request.method === "GET" || request.method === "HEAD")) {
    return NextResponse.next();
  }

  // Machine-to-machine endpoint authenticates its bearer token in the handler.
  if (pathname === "/api/sync/cron" && request.method === "GET") {
    return NextResponse.next();
  }

  // This route owns verification of its time-limited, job-bound credential.
  if (isPublicationMediaRoute && (request.method === "GET" || request.method === "HEAD") &&
      publicationCapabilityPattern.test(pathname.slice(publicationMediaPrefix.length))) {
    return NextResponse.next();
  }
  if (pathname.startsWith("/_next") || pathname === "/favicon.ico" ||
      (PUBLIC_FILE_PATTERN.test(pathname) && !isWorkspaceRoute && !isPublicationMediaRoute && !isPrivatePublicationRoute && !isCronPath)) {
    return NextResponse.next();
  }

  if (!appOrigin(request)) {
    return NextResponse.json({ error: "Configuracion de seguridad incompleta." }, {
      status: 503, headers: { "Cache-Control": "private, no-store" },
    });
  }

  const isLoginRoute = pathname === "/login";
  const isAuthCallbackRoute = pathname.startsWith("/auth/callback");
  const isRegisterRoute = pathname === "/api/auth/register";
  const isLogoutRoute = pathname === "/api/auth/logout";
  const isSocialOAuthRoute = request.method === "GET" && /^\/api\/oauth\/(instagram|tiktok|youtube)\/(start|callback)$/.test(pathname);
  const isTikTokWebhookRoute = pathname === "/api/webhooks/tiktok";
  const isMcpRoute = pathname === "/mcp" || pathname === "/.well-known/oauth-protected-resource/mcp";
  const isScriptCreateRoute = pathname === "/api/scripts" && request.method === "POST";
  const isScriptDetailGet = request.method === "GET" && /^\/api\/scripts\/[^/]+$/.test(pathname);
  const isApiRoute = pathname.startsWith("/api/");
  const isCredentialRoute = /^\/api\/workspaces\/[^/]+\/credentials$/.test(pathname);

  // These exact handlers verify their own user and must own their no-store
  // errors and refreshed session cookies, including when auth is unavailable.
  if ((pathname === "/api/auth/profile" && request.method === "GET") ||
      (pathname === "/api/auth/profile/avatar" && (request.method === "GET" || request.method === "POST")) ||
      (pathname === "/api/auth/password" && request.method === "POST")) {
    return NextResponse.next();
  }

  if (!hasSupabaseAuthConfig()) {
    if (isLoginRoute || isAuthCallbackRoute || isTikTokWebhookRoute || isMcpRoute) {
      return NextResponse.next();
    }

    if (isApiRoute) {
      const response = NextResponse.json({ error: "Supabase Auth no configurado" }, { status: 503 });
      if (isCredentialRoute || isPrivatePublicationRoute || isPublicationMediaRoute || isScheduleRoute || isCronPath) {
        response.headers.set("Cache-Control", "private, no-store");
      }
      return response;
    }

    const loginUrl = canonicalUrl(request, "/login");
    loginUrl.searchParams.set("error", "setup");
    return NextResponse.redirect(loginUrl);
  }

  // TikTok signs this request itself; it cannot carry a browser session.
  if (isTikTokWebhookRoute) {
    return NextResponse.next();
  }

  // MCP uses OAuth bearer tokens rather than the browser's Supabase cookies.
  if (isMcpRoute) {
    return NextResponse.next();
  }

  if (isRegisterRoute) {
    return NextResponse.next();
  }

  // These routes validate the same browser session themselves.
  // Skip the duplicate proxy claims lookup so opening a script is not network-bound twice.
  if (isScriptCreateRoute || isScriptDetailGet) {
    return NextResponse.next();
  }

  const responseRef = { current: NextResponse.next({ request }) };
  const supabase = createProxySupabaseClient(request, responseRef);
  const withRefreshedCookies = (response: NextResponse) => {
    responseRef.current.cookies.getAll().forEach((cookie) => response.cookies.set(cookie));
    for (const header of ["cache-control", "expires", "pragma"]) {
      const value = responseRef.current.headers.get(header);
      if (value) response.headers.set(header, value);
    }
    return response;
  };
  const { data, error } = await supabase.auth.getClaims();
  const claims = data?.claims as { sub?: unknown; email?: unknown; is_anonymous?: unknown } | null;
  const user =
    typeof claims?.sub === "string"
      ? {
          id: claims.sub,
          ...(typeof claims.email === "string" ? { email: claims.email } : {}),
        }
      : null;
  const isAuthenticated = !error && isAllowedSupabaseUser(user);
  const isWorkspaceAuthenticated = Boolean(!error && user && claims?.is_anonymous !== true);

  if (isLoginRoute) {
    if (isAuthenticated) {
      return withRefreshedCookies(NextResponse.redirect(canonicalUrl(request, "/")));
    }

    if (isWorkspaceAuthenticated) {
      return withRefreshedCookies(NextResponse.redirect(canonicalUrl(request, "/workspaces")));
    }

    return responseRef.current;
  }

  if (isAuthCallbackRoute) {
    return responseRef.current;
  }

  if ((isWorkspaceRoute || pathname === "/credentials" || isLogoutRoute || isSocialOAuthRoute) && isWorkspaceAuthenticated) {
    return responseRef.current;
  }

  if (isAuthenticated) {
    return responseRef.current;
  }

  if (isApiRoute) {
    const response = withRefreshedCookies(NextResponse.json({ error: "Unauthorized" }, { status: 401 }));
    if (isCredentialRoute || isPrivatePublicationRoute || isPublicationMediaRoute || isScheduleRoute || isCronPath) {
      response.headers.set("Cache-Control", "private, no-store");
    }
    return response;
  }

  if (isWorkspaceAuthenticated) {
    return withRefreshedCookies(NextResponse.redirect(canonicalUrl(request, "/workspaces")));
  }

  const loginUrl = canonicalUrl(request, "/login");
  if (user && !error && !isAllowedSupabaseUser(user)) {
    loginUrl.searchParams.set("error", "unauthorized");
  }
  loginUrl.searchParams.set("next", normalizeRedirectPath(`${pathname}${search}`));
  return withRefreshedCookies(NextResponse.redirect(loginUrl));
}

export const config = {
  // Workflow's internal routes are delivered by its queue, not by a browser session.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.well-known/workflow/).*)"],
};
