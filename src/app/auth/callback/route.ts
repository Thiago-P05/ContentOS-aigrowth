import { NextRequest, NextResponse } from "next/server";
import { normalizeRedirectPath } from "@/lib/auth";
import { createRouteHandlerSupabaseClient } from "@/lib/supabase/server";
import { isAllowedSupabaseUser } from "@/lib/server-auth";
import { canonicalUrl, hasCanonicalHost } from "@/lib/app-origin";

export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const next = normalizeRedirectPath(url.searchParams.get("next"));

  const failure = () => {
    const loginUrl = canonicalUrl(request, "/login");
    loginUrl.searchParams.set("error", "callback");
    const response = NextResponse.redirect(loginUrl);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  };

  if (!code || !hasCanonicalHost(request)) {
    return failure();
  }

  const response = NextResponse.redirect(canonicalUrl(request, next));
  response.headers.set("Cache-Control", "private, no-store");
  try {
    const supabase = createRouteHandlerSupabaseClient(request, response);
    const { error } = await supabase.auth.exchangeCodeForSession(code);

    if (error) {
      return failure();
    }

    const { data, error: claimsError } = await supabase.auth.getClaims();
    const claims = data?.claims;
    if (claimsError || typeof claims?.sub !== "string" || !claims.sub || claims.is_anonymous === true) {
      return failure();
    }
    const user = { id: claims.sub, email: typeof claims.email === "string" ? claims.email : undefined };
    if (!isAllowedSupabaseUser(user)) {
      response.headers.set("Location", canonicalUrl(request, "/workspaces").toString());
    }
    return response;
  } catch {
    return failure();
  }
}
