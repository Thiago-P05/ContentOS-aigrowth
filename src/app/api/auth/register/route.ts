import { NextRequest, NextResponse } from "next/server";
import { createRouteHandlerSupabaseClient } from "@/lib/supabase/server";
import { isSameOrigin } from "@/lib/workspace-http";

export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if ((process.env.ALLOWED_USER_ID?.trim() || process.env.ALLOWED_USER_EMAIL?.trim()) &&
      process.env.CONTENTOS_ENABLE_SIGNUP !== "true") {
    return NextResponse.json({ error: "Registration unavailable" }, { status: 403 });
  }
  const body = await request.json().catch(() => null);
  if (!body || typeof body.email !== "string" || body.email.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email.trim()) ||
      typeof body.password !== "string" || body.password.length < 8) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }
  try {
    const configuredOrigin = process.env.APP_URL?.trim();
    const requestOrigin = request.nextUrl.origin;
    if (!configuredOrigin && !(process.env.NODE_ENV !== "production" &&
        ["localhost", "127.0.0.1", "[::1]"].includes(request.nextUrl.hostname))) {
      return NextResponse.json({ error: "Registration unavailable" }, { status: 503 });
    }
    const callbackOrigin = configuredOrigin ? new URL(configuredOrigin).origin : requestOrigin;
    if (requestOrigin !== callbackOrigin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    const response = NextResponse.json({ status: "confirmation_required", next: "/workspaces" }, { headers: { "Cache-Control": "no-store" } });
    const supabase = createRouteHandlerSupabaseClient(request, response);
    const callback = new URL("/auth/callback?next=%2Fworkspaces", callbackOrigin);
    const { data, error } = await supabase.auth.signUp({
      email: body.email.trim(), password: body.password, options: { emailRedirectTo: callback.toString() },
    });
    if (error) return NextResponse.json({ error: "Registration failed" }, { status: 400 });
    if (data.session) {
      const signedIn = NextResponse.json({ status: "signed_in", next: "/workspaces" }, { headers: { "Cache-Control": "no-store" } });
      response.cookies.getAll().forEach((cookie) => signedIn.cookies.set(cookie));
      return signedIn;
    }
    return response;
  } catch {
    return NextResponse.json({ error: "Registration unavailable" }, { status: 503 });
  }
}
