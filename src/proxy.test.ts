import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { config, proxy } from "@/proxy";

const supabaseMocks = vi.hoisted(() => ({
  getClaims: vi.fn(),
  signOut: vi.fn(),
  createProxySupabaseClient: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createProxySupabaseClient: supabaseMocks.createProxySupabaseClient,
}));

function request(pathname: string, method = "GET") {
  return new NextRequest(`http://localhost:3000${pathname}`, { method });
}

const publicationId = "11111111-1111-4111-8111-111111111111";
const standalonePublicationPaths = [
  ["/api/publications", "GET"],
  ["/api/publications", "POST"],
  ["/api/publications/upload", "POST"],
  [`/api/publications/${publicationId}/refresh`, "POST"],
] as const;

function expectPassThrough(response: Response) {
  expect(response.status).toBe(200);
  expect(response.headers.get("location")).toBeNull();
}

function expectRedirect(response: Response, pathname: string) {
  expect(response.status).toBe(307);
  const location = response.headers.get("location");
  expect(location).not.toBeNull();
  const redirectUrl = new URL(location!);
  expect(redirectUrl.pathname).toBe(pathname);
  return redirectUrl;
}

describe("auth proxy", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.supabase.co");
    vi.stubEnv("SUPABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-key");
    vi.stubEnv("ALLOWED_USER_ID", "");
    vi.stubEnv("ALLOWED_USER_EMAIL", "");
    vi.stubEnv("CONTENTOS_ENABLE_SIGNUP", "");
    supabaseMocks.getClaims.mockResolvedValue({ data: { claims: null }, error: null });
    supabaseMocks.signOut.mockResolvedValue(undefined);
    supabaseMocks.createProxySupabaseClient.mockReturnValue({
      auth: {
        getClaims: supabaseMocks.getClaims,
        signOut: supabaseMocks.signOut,
      },
    });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("excluye solo las rutas internas de Workflow del matcher", () => {
    const matches = (pathname: string) => new RegExp(`^${config.matcher[0]}$`).test(pathname);

    expect(matches("/.well-known/workflow/v1/flow")).toBe(false);
    expect(matches("/.well-known/workflow/v1/webhook/token")).toBe(false);
    for (const pathname of ["/.well-known/oauth-protected-resource/mcp", "/.well-known/other", "/api/sync/cron", "/api/sync/run", "/mcp", "/dashboard"]) {
      expect(matches(pathname)).toBe(true);
    }
  });

  it("deja pasar assets sin consultar la autenticacion", async () => {
    for (const pathname of ["/_next/static/x.js", "/favicon.ico", "/logo.png"]) {
      expectPassThrough(await proxy(request(pathname)));
    }

    expect(supabaseMocks.createProxySupabaseClient).not.toHaveBeenCalled();
  });

  it("expone solo GET/HEAD exacto de about y mantiene privadas las demás páginas", async () => {
    expectPassThrough(await proxy(request("/about")));
    expectPassThrough(await proxy(request("/about", "HEAD")));
    expectRedirect(await proxy(request("/about", "POST")), "/login");
    expectRedirect(await proxy(request("/about/private")), "/login");
    expectRedirect(await proxy(request("/")), "/login");
  });

  it("redirige a APP_URL y no al host interno ni forwarded", async () => {
    vi.stubEnv("APP_URL", "https://app.example.com");
    const response = await proxy(new NextRequest("http://0.0.0.0:3000/dashboard?x=1", { headers: {
      host: "app.example.com", "x-forwarded-host": "evil.test", "x-forwarded-proto": "http",
    } }));
    expect(response.headers.get("location")).toBe("https://app.example.com/login?next=%2Fdashboard%3Fx%3D1");
    expect((await proxy(new NextRequest("http://0.0.0.0:3000/api/private", { headers: { host: "app.example.com" } }))).status).toBe(401);
  });

  it("aplica el fallback de setup cuando Supabase no esta configurado", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("SUPABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "");

    const pageUrl = expectRedirect(await proxy(request("/dashboard")), "/login");
    expect(pageUrl.searchParams.get("error")).toBe("setup");

    const apiResponse = await proxy(request("/api/x"));
    expect(apiResponse.status).toBe(503);
    await expect(apiResponse.json()).resolves.toEqual({ error: "Supabase Auth no configurado" });

    expectPassThrough(await proxy(request("/login")));
    expect(supabaseMocks.createProxySupabaseClient).not.toHaveBeenCalled();
  });

  it("deja pasar el webhook firmado de TikTok sin una sesion de navegador", async () => {
    expectPassThrough(await proxy(request("/api/webhooks/tiktok")));
    expect(supabaseMocks.createProxySupabaseClient).not.toHaveBeenCalled();
  });

  it("deja pasar MCP para que valide su propio bearer token", async () => {
    expectPassThrough(await proxy(request("/mcp")));
    expectPassThrough(await proxy(request("/.well-known/oauth-protected-resource/mcp")));
    expect(supabaseMocks.createProxySupabaseClient).not.toHaveBeenCalled();
  });

  it("permite solo GET exacto de cron sin sesión, incluso sin configuración Auth", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "");
    expectPassThrough(await proxy(request("/api/sync/cron")));
    for (const [path, method] of [["/api/sync/cron", "POST"], ["/api/sync/cron", "HEAD"], ["/api/sync/cron/extra", "GET"], ["/api/sync/cron/file.txt", "GET"], ["/api/sync/cron/", "GET"]] as const) {
      expect((await proxy(request(path, method))).status).toBe(503);
    }
    expect((await proxy(request("/api/sync/schedule"))).headers.get("cache-control")).toBe("private, no-store");
  });

  it("deja que la ruta de crear guiones valide su propia sesion", async () => {
    expectPassThrough(await proxy(new NextRequest("http://localhost:3000/api/scripts", { method: "POST" })));
    expect(supabaseMocks.createProxySupabaseClient).not.toHaveBeenCalled();
  });

  it("deja que la lectura de un guion valide su propia sesion", async () => {
    expectPassThrough(await proxy(request("/api/scripts/11111111-1111-4111-8111-111111111111")));
    expect(supabaseMocks.createProxySupabaseClient).not.toHaveBeenCalled();
  });

  it("redirige paginas y rechaza APIs cuando no hay usuario autenticado", async () => {
    const pageUrl = expectRedirect(await proxy(request("/dashboard")), "/login");
    expect(pageUrl.searchParams.get("next")).toBe("/dashboard");

    const apiResponse = await proxy(request("/api/x"));
    expect(apiResponse.status).toBe(401);
    await expect(apiResponse.json()).resolves.toEqual({ error: "Unauthorized" });
  });

  it("permite un usuario por email sin distinguir mayusculas ni espacios", async () => {
    vi.stubEnv("ALLOWED_USER_EMAIL", "  Allowed@Example.COM  ");
    supabaseMocks.getClaims.mockResolvedValue({
      data: { claims: { sub: "user-1", email: " allowed@example.com " } },
      error: null,
    });

    expectPassThrough(await proxy(request("/dashboard")));
    expect(supabaseMocks.signOut).not.toHaveBeenCalled();
  });

  it("permite un usuario por id", async () => {
    vi.stubEnv("ALLOWED_USER_ID", "user-1");
    supabaseMocks.getClaims.mockResolvedValue({
      data: { claims: { sub: "user-1", email: "other@example.com" } },
      error: null,
    });

    expectPassThrough(await proxy(request("/dashboard")));
    expect(supabaseMocks.signOut).not.toHaveBeenCalled();
  });

  it("redirige usuario no permitido a workspaces sin cerrar su sesión", async () => {
    vi.stubEnv("ALLOWED_USER_EMAIL", "allowed@example.com");
    supabaseMocks.getClaims.mockResolvedValue({
      data: { claims: { sub: "user-2", email: "blocked@example.com" } },
      error: null,
    });

    expectRedirect(await proxy(request("/dashboard")), "/workspaces");
    expect(supabaseMocks.signOut).not.toHaveBeenCalled();
    expect((await proxy(request("/api/accounts"))).status).toBe(401);
  });

  it("redirige al inicio a un usuario permitido que visita login", async () => {
    vi.stubEnv("ALLOWED_USER_ID", "user-1");
    supabaseMocks.getClaims.mockResolvedValue({
      data: { claims: { sub: "user-1", email: null } },
      error: null,
    });

    expectRedirect(await proxy(request("/login")), "/");
  });

  it("solo omite la sesión para GET/HEAD de la forma exacta de capacidad de publicación", async () => {
    const path = `/api/publish-media/${"A".repeat(350)}~${"B".repeat(43)}`;
    expectPassThrough(await proxy(request(path)));
    expectPassThrough(await proxy(new NextRequest(`http://localhost:3000${path}`, { method: "HEAD" })));
    expect(supabaseMocks.createProxySupabaseClient).not.toHaveBeenCalled();

    for (const denied of [
      new NextRequest(`http://localhost:3000${path}`, { method: "POST" }),
      request(`${path}/extra`),
      request(`${path}.mp4`),
      request("/api/publish-media/looks-like.static"),
      request("/api/scripts/11111111-1111-4111-8111-111111111111/publications"),
    ]) {
      const response = await proxy(denied);
      expect(response.status).toBe(401);
      expect(response.headers.get("cache-control")).toBe("private, no-store");
    }
  });

  it.each([401, 503])("marca con no-store solo las rutas de publicación exactas ante un %i temprano", async (status) => {
    if (status === 503) {
      vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
      vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "");
    }
    for (const [path, method] of standalonePublicationPaths) {
      for (const suffix of ["", "/"]) {
        for (const publicationPath of [path, path.replace("/api/", `/api/scripts/${publicationId}/`)]) {
          const response = await proxy(request(`${publicationPath}${suffix}`, method));
          expect(response.status).toBe(status);
          expect(response.headers.get("cache-control")).toBe("private, no-store");
        }
      }
    }
    for (const path of ["/api/publications-other", "/api/publications/upload/extra", "/api/publications/refresh",
      `/api/publications/${publicationId}/refresh/extra`, `/api/publications/nested/${publicationId}/refresh`]) {
      const response = await proxy(request(path, "POST"));
      expect(response.status).toBe(status);
      expect(response.headers.get("cache-control")).toBeNull();
    }
    if (status === 503) expect(supabaseMocks.getClaims).not.toHaveBeenCalled();
  });

  it("deja pasar al titular de la allowlist en las rutas de publicación sin guion", async () => {
    vi.stubEnv("ALLOWED_USER_ID", publicationId);
    supabaseMocks.getClaims.mockResolvedValue({ data: { claims: { sub: publicationId } }, error: null });
    for (const [path, method] of standalonePublicationPaths) {
      const response = await proxy(request(path, method));
      expectPassThrough(response);
      expect(response.headers.get("x-middleware-next")).toBe("1");
    }
    expect(supabaseMocks.getClaims).toHaveBeenCalledTimes(standalonePublicationPaths.length);
  });

  it("delega solamente los métodos exactos de perfil y contraseña a sus handlers", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "");
    expectPassThrough(await proxy(request("/api/auth/profile")));
    expectPassThrough(await proxy(request("/api/auth/profile/avatar")));
    expectPassThrough(await proxy(new NextRequest("http://localhost:3000/api/auth/profile/avatar", { method: "POST" })));
    expect((await proxy(new NextRequest("http://localhost:3000/api/auth/profile/avatar", { method: "DELETE" }))).status).toBe(503);
    expect((await proxy(request("/api/auth/profile/avatar/extra"))).status).toBe(503);
    expectPassThrough(await proxy(new NextRequest("http://localhost:3000/api/auth/password", { method: "POST" })));
    expect((await proxy(request("/api/auth/password"))).status).toBe(503);
    expect((await proxy(request("/api/auth/profile/extra"))).status).toBe(503);
  });

  it("permite solamente rutas workspace al usuario autenticado fuera de allowlist", async () => {
    supabaseMocks.getClaims.mockResolvedValue({ data: { claims: { sub: "new-user" } }, error: null });
    expectPassThrough(await proxy(request("/workspaces")));
    expectPassThrough(await proxy(request("/api/workspaces/active")));
    expect(supabaseMocks.signOut).not.toHaveBeenCalled();
    expectRedirect(await proxy(request("/login")), "/workspaces");
    expect((await proxy(request("/api/workspaces-other"))).status).toBe(401);
  });

  it("requiere sesion para workspaces y permite registro sin sesion", async () => {
    expect((await proxy(request("/api/workspaces"))).status).toBe(401);
    expect((await proxy(request("/api/workspaces/secret.json"))).status).toBe(401);
    expectRedirect(await proxy(request("/workspaces")), "/login");
    expectPassThrough(await proxy(new NextRequest("http://localhost:3000/api/auth/register", { method: "POST" })));
  });

  it("protege la página exacta de credenciales sin ampliar rutas adyacentes", async () => {
    const login = expectRedirect(await proxy(request("/credentials?tab=keys")), "/login");
    expect(login.searchParams.get("next")).toBe("/credentials?tab=keys");
    const sanitized = expectRedirect(await proxy(request("/credentials?next=\\evil")), "/login");
    expect(sanitized.searchParams.get("next")).toBe("/");

    supabaseMocks.getClaims.mockResolvedValue({ data: { claims: { sub: "workspace-user" } }, error: null });
    expectPassThrough(await proxy(request("/credentials")));
    for (const path of ["/credentials/extra", "/credentials-other", "/settings", "/api/credentials"]) {
      const response = await proxy(request(path));
      if (path.startsWith("/api/")) expect(response.status).toBe(401);
      else expectRedirect(response, "/workspaces");
    }

    supabaseMocks.getClaims.mockResolvedValue({ data: { claims: { sub: "anonymous", is_anonymous: true } }, error: null });
    expectRedirect(await proxy(request("/credentials")), "/login");
    supabaseMocks.getClaims.mockResolvedValue({ data: { claims: { sub: "workspace-user" } }, error: new Error("invalid session") });
    expectRedirect(await proxy(request("/credentials")), "/login");
  });

  it("aplica no-store solo a errores tempranos de credenciales y conserva cookies refrescadas", async () => {
    const path = "/api/workspaces/11111111-1111-4111-8111-111111111111/credentials";
    supabaseMocks.createProxySupabaseClient.mockImplementation((_request, ref) => {
      ref.current.cookies.set("refreshed", "session");
      ref.current.headers.set("cache-control", "public, max-age=60");
      return { auth: { getClaims: supabaseMocks.getClaims } };
    });
    const unauthorized = await proxy(request(path));
    expect(unauthorized.status).toBe(401);
    expect(unauthorized.headers.get("cache-control")).toBe("private, no-store");
    expect(unauthorized.cookies.get("refreshed")?.value).toBe("session");
    const other = await proxy(request(`${path}/extra`));
    expect(other.status).toBe(401);
    expect(other.headers.get("cache-control")).toBe("public, max-age=60");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "");
    const unavailable = await proxy(request(path));
    expect(unavailable.status).toBe(503);
    expect(unavailable.headers.get("cache-control")).toBe("private, no-store");
    expect((await proxy(request("/api/x"))).headers.get("cache-control")).toBeNull();
  });

  it("con signup activo no autoriza email legacy con otro UUID", async () => {
    vi.stubEnv("CONTENTOS_ENABLE_SIGNUP", "true");
    vi.stubEnv("ALLOWED_USER_ID", "owner");
    vi.stubEnv("ALLOWED_USER_EMAIL", "owner@example.com");
    supabaseMocks.getClaims.mockResolvedValue({ data: { claims: { sub: "other", email: "owner@example.com" } }, error: null });
    expectPassThrough(await proxy(request("/workspaces")));
    expectPassThrough(await proxy(request("/api/auth/logout")));
    expect((await proxy(request("/api/accounts"))).status).toBe(401);
    expectRedirect(await proxy(request("/login")), "/workspaces");
    expectPassThrough(await proxy(request("/api/oauth/instagram/start?workspaceId=abc")));
    expectPassThrough(await proxy(request("/api/oauth/tiktok/callback")));
    expect((await proxy(request("/api/oauth/decision"))).status).toBe(401);
    expect((await proxy(request("/api/oauth/instagram/callback/extra"))).status).toBe(401);
    expect(supabaseMocks.signOut).not.toHaveBeenCalled();
  });
});
