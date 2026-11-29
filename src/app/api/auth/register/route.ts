import { NextRequest, NextResponse } from "next/server";
import { createRouteHandlerSupabaseClient } from "@/lib/supabase/server";
import { isSameOrigin } from "@/lib/workspace-http";
import { isSignupEnabled } from "@/app/login/signup-enabled";
import { validDisplayName } from "@/lib/auth-profile";
import { appOrigin, hasCanonicalHost } from "@/lib/app-origin";

const MAX_BODY_BYTES = 4096;
const MAX_PASSWORD_LENGTH = 1024;
const noStore = { "Cache-Control": "no-store" };

function failure(error: string, status: number) {
  return NextResponse.json({ error }, { status, headers: noStore });
}

async function readBody(request: NextRequest): Promise<unknown> {
  if (!request.body) return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let text = "";
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BODY_BYTES) {
        void reader.cancel().catch(() => {});
        return null;
      }
      text += decoder.decode(value, { stream: true });
    }
    return JSON.parse(text + decoder.decode()) as unknown;
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

export async function POST(request: NextRequest) {
  if (!appOrigin(request)) return failure("Registration unavailable", 503);
  if (!isSameOrigin(request)) return failure("Forbidden", 403);
  if (!isSignupEnabled()) {
    return failure("Registration unavailable", 403);
  }
  const body = await readBody(request);
  if (!body || typeof body !== "object" || !("email" in body) || !("password" in body) ||
      typeof body.email !== "string" || body.email.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email.trim()) ||
      typeof body.password !== "string" || body.password.length < 8 || body.password.length > MAX_PASSWORD_LENGTH ||
      !("username" in body) || !validDisplayName(body.username)) {
    return failure("Invalid request", 400);
  }
  try {
    const configuredOrigin = process.env.APP_URL?.trim();
    if (!configuredOrigin && !(process.env.NODE_ENV !== "production" &&
        ["localhost", "127.0.0.1", "[::1]"].includes(request.nextUrl.hostname))) {
      return failure("Registration unavailable", 503);
    }
    const callbackOrigin = appOrigin(request)!;
    if (!hasCanonicalHost(request, callbackOrigin)) return failure("Forbidden", 403);
    const response = NextResponse.json({ status: "confirmation_required", next: "/workspaces" }, { headers: noStore });
    const supabase = createRouteHandlerSupabaseClient(request, response);
    const callback = new URL("/auth/callback?next=%2Fworkspaces", callbackOrigin);
    const { data, error } = await supabase.auth.signUp({
      email: body.email.trim(), password: body.password, options: {
        emailRedirectTo: callback.toString(), data: { full_name: validDisplayName(body.username) },
      },
    });
    if (error) return failure("Registration failed", 400);
    if (data.session) {
      const signedIn = NextResponse.json({ status: "signed_in", next: "/workspaces" }, { headers: noStore });
      response.cookies.getAll().forEach((cookie) => signedIn.cookies.set(cookie));
      return signedIn;
    }
    return response;
  } catch {
    return failure("Registration unavailable", 503);
  }
}
