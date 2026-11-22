import { NextRequest, NextResponse } from "next/server";
import { normalizeRedirectPath } from "@/lib/auth";
import { createRouteHandlerSupabaseClient } from "@/lib/supabase/server";
import { isAllowedSupabaseUser } from "@/lib/server-auth";

export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const next = normalizeRedirectPath(url.searchParams.get("next"));

  if (!code) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("error", "callback");
    return NextResponse.redirect(loginUrl);
  }

  const response = NextResponse.redirect(new URL(next, request.url));
  const supabase = createRouteHandlerSupabaseClient(request, response);
  const { error } = await supabase.auth.exchangeCodeForSession(code);

  if (error) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("error", "callback");
    return NextResponse.redirect(loginUrl);
  }

  const { data, error: claimsError } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (claimsError || typeof claims?.sub !== "string" || !claims.sub || claims.is_anonymous === true) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("error", "callback");
    return NextResponse.redirect(loginUrl);
  }
  const user = { id: claims.sub, email: typeof claims.email === "string" ? claims.email : undefined };
  if (!isAllowedSupabaseUser(user)) {
    response.headers.set("Location", new URL("/workspaces", request.url).toString());
  }
  response.headers.set("Cache-Control", "no-store");
  return response;
}
