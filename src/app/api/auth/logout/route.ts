import { NextRequest, NextResponse } from "next/server";
import { createRouteHandlerSupabaseClient } from "@/lib/supabase/server";

export async function POST(request: NextRequest) {
  const response = NextResponse.redirect(new URL("/login", request.url));

  try {
    const supabase = createRouteHandlerSupabaseClient(request, response);
    await supabase.auth.signOut();
  } catch {}

  return response;
}