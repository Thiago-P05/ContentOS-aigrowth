import { NextRequest, NextResponse } from "next/server";
import { assertAllowedOrigin } from "@/lib/request-security";
import { isAllowedSupabaseUser } from "@/lib/server-auth";
import { createRouteHandlerSupabaseClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "private, no-store" };

export async function POST(request: NextRequest) {
  try {
    assertAllowedOrigin(request);
    const formData = await request.formData();
    const authorizationId = formData.get("authorization_id");
    const decision = formData.get("decision");

    if (typeof authorizationId !== "string" || !authorizationId || (decision !== "approve" && decision !== "deny")) {
      return NextResponse.json({ error: "Invalid authorization decision." }, { status: 400, headers: noStore });
    }

    const response = NextResponse.next();
    const supabase = createRouteHandlerSupabaseClient(request, response);
    const { data: userData, error: userError } = await supabase.auth.getUser();

    if (userError || !isAllowedSupabaseUser(userData.user)) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: noStore });
    }

    const { data, error } = decision === "approve"
      ? await supabase.auth.oauth.approveAuthorization(authorizationId)
      : await supabase.auth.oauth.denyAuthorization(authorizationId);

    if (error || !data?.redirect_url) {
      return NextResponse.json({ error: "Unable to process authorization." }, { status: 400, headers: noStore });
    }

    // 303 y no el 307 por defecto: el navegador llega aca por un form POST y el
    // callback OAuth del cliente solo acepta GET. Con 307 se reenvia el POST y
    // claude.ai responde "Method Not Allowed".
    const redirectResponse = NextResponse.redirect(data.redirect_url, 303);
    response.cookies.getAll().forEach((cookie) => redirectResponse.cookies.set(cookie));
    for (const name of ["cache-control", "pragma", "expires"]) {
      const value = response.headers.get(name);
      if (value) redirectResponse.headers.set(name, value);
    }
    // The SSR adapter validates these headers; always protect the redirect even
    // when no cookie refresh took place.
    if (!response.headers.has("cache-control")) redirectResponse.headers.set("Cache-Control", noStore["Cache-Control"]);
    return redirectResponse;
  } catch (error) {
    console.error("[oauth-decision]", error);
    return NextResponse.json({ error: "Unable to process authorization." }, { status: 500, headers: noStore });
  }
}
