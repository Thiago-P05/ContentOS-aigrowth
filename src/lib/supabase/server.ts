import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";

function getConfig() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) throw new Error("Supabase Auth no esta configurado.");
  return { url, anonKey };
}

function applyAuthCacheHeaders(response: NextResponse, headers: Record<string, string>) {
  const supplied = new Headers(headers);
  const cacheControl = supplied.get("cache-control");
  // Only forward the SSR cache headers, never arbitrary response headers.
  // Reject a contradictory or incomplete cache policy.
  const directives = cacheControl?.toLowerCase().split(",").map((value) => value.trim()) ?? [];
  response.headers.set("Cache-Control",
    directives.includes("private") && directives.includes("no-store") &&
      !directives.some((value) => value === "public" || value.startsWith("s-maxage"))
      ? cacheControl!
      : "private, no-store");
  response.headers.set("Pragma", supplied.get("pragma")?.toLowerCase() === "no-cache" ? supplied.get("pragma")! : "no-cache");
  response.headers.set("Expires", "0");
}

export async function createServerSupabaseClient() {
  const cookieStore = await cookies();
  const { url, anonKey } = getConfig();

  return createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      // The RSC cookie store cannot set HTTP response headers (or cookies during
      // rendering). Authenticated responses must remain private/non-cacheable;
      // Proxy and Route Handlers own refresh cookies and their cache headers.
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => {
            cookieStore.set(name, value, options);
          });
        } catch {}
      },
    },
  });
}

export function createRouteHandlerSupabaseClient(request: NextRequest, response: NextResponse) {
  const { url, anonKey } = getConfig();

  return createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        cookiesToSet.forEach(({ name, value, options }) => {
          response.cookies.set(name, value, options);
        });
        applyAuthCacheHeaders(response, headers);
      },
    },
  });
}

export function createProxySupabaseClient(request: NextRequest, responseRef: { current: NextResponse }) {
  const { url, anonKey } = getConfig();

  return createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        cookiesToSet.forEach(({ name, value }) => {
          request.cookies.set(name, value);
        });

        const previous = responseRef.current;
        responseRef.current = NextResponse.next({ request });
        previous.cookies.getAll().forEach((cookie) => responseRef.current.cookies.set(cookie));

        cookiesToSet.forEach(({ name, value, options }) => {
          responseRef.current.cookies.set(name, value, options);
        });
        applyAuthCacheHeaders(responseRef.current, headers);
      },
    },
  });
}
