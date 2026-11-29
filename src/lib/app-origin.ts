import { normalizeRedirectPath } from "@/lib/auth";

/** Public origin comes only from configuration, never forwarded headers. */
export function configuredAppOrigin(configured = process.env.APP_URL): string | null {
  const value = configured?.trim();
  if (!value) return null;
  try {
    const url = new URL(value);
    if (value.includes("\\") || !/^https?:$/.test(url.protocol) || url.username || url.password ||
        url.pathname !== "/" || url.search || url.hash || !url.hostname ||
        !/^https?:\/\/[^/?#]+\/?$/i.test(value)) return null;
    return url.origin;
  } catch {
    return null;
  }
}

export function appOrigin(request: Request): string | null {
  const configured = configuredAppOrigin();
  if (configured) return configured;
  if (process.env.APP_URL?.trim() || process.env.NODE_ENV === "production") return null;
  try { return new URL(request.url).origin; } catch { return null; }
}

export function canonicalUrl(request: Request, path: string): URL {
  const origin = appOrigin(request);
  if (!origin) throw new Error("APP_URL unavailable");
  return new URL(normalizeRedirectPath(path), origin);
}

export function hasCanonicalHost(request: Request, origin = appOrigin(request)): boolean {
  if (!origin) return false;
  const expected = new URL(origin).host;
  const host = request.headers.get("host");
  // Synthetic requests in local tests/dev may omit Host.
  if (host === null && process.env.NODE_ENV !== "production") {
    return new URL(request.url).host === expected;
  }
  return host === expected;
}

export function hasCanonicalOrigin(request: Request): boolean {
  const origin = appOrigin(request);
  return Boolean(origin && request.headers.get("origin") === origin && hasCanonicalHost(request, origin));
}
