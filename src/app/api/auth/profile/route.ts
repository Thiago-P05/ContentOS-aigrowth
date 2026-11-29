import { NextRequest, NextResponse } from "next/server";
import { toAuthProfile } from "@/lib/auth-profile";
import { createRouteHandlerSupabaseClient } from "@/lib/supabase/server";

export async function GET(request: NextRequest) {
  const cookies = NextResponse.next();
  const reply = (body: object, status: number) => {
    const response = NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
    cookies.cookies.getAll().forEach((cookie) => response.cookies.set(cookie));
    return response;
  };
  try {
    const supabase = createRouteHandlerSupabaseClient(request, cookies);
    const { data, error } = await supabase.auth.getUser();
    if (error) {
      const status = error.name === "AuthSessionMissingError" || error.status === 401 || error.status === 403 ? 401 : 503;
      return reply({ error: status === 401 ? "Unauthorized" : "Authentication unavailable" }, status);
    }
    if (!data.user || data.user.is_anonymous) return reply({ error: "Unauthorized" }, 401);
    return reply({ profile: toAuthProfile(data.user) }, 200);
  } catch {
    return reply({ error: "Authentication unavailable" }, 503);
  }
}
