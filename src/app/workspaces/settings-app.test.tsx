import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const loader = vi.hoisted(() => ({ loadWorkspacesPage: vi.fn() }));

vi.mock("next/navigation", () => ({
  usePathname: () => "/workspaces/settings",
  useRouter: () => ({ refresh: () => {}, replace: () => {}, push: () => {}, prefetch: () => {} }),
  redirect: (path: string) => {
    throw new Error(`redirect:${path}`);
  },
}));
vi.mock("@/lib/theme", () => ({
  useTheme: () => ({ theme: "light", toggle: () => {} }),
}));
vi.mock("./workspaces-data", () => loader);

import WorkspaceSettingsPage from "./settings/page";
import { SettingsApp } from "./settings-app";
import { WorkspacesView } from "./workspaces-view";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const STRANGER = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const LEGACY_HREFS = ["/dashboard", "/content", "/calendar", "/scripts", "/audience", "/agents"];

const WORKSPACES = [
  { id: A, name: "Marca A", logoUrl: null },
  { id: B, name: "Marca B", logoUrl: null },
];
const LINKED = [
  { id: A, name: "AI Growth", logoUrl: null },
  { id: B, name: "Marca B", logoUrl: null },
];

const count = (html: string, needle: string) => html.split(needle).length - 1;
const render = (props: Partial<React.ComponentProps<typeof SettingsApp>> = {}) =>
  renderToStaticMarkup(<SettingsApp workspaces={WORKSPACES} activeWorkspaceId={A} {...props} />);

function expectNoLegacyLinks(html: string) {
  for (const href of LEGACY_HREFS) expect(html).not.toContain(`href="${href}"`);
  expect(html).not.toContain("AI Growth");
}

describe("SettingsApp: social accounts of the active workspace", () => {
  it("shows the section under the active workspace only, in its loading state (the list is fetched, never server-guessed)", () => {
    const html = render();
    expect(html).toContain("Cuentas conectadas");
    expect(html).toContain("Cargando cuentas conectadas…");
    expect(html).not.toContain(">Conectada<");
    expect(html).not.toContain("/api/oauth/");
    expect(count(html, 'data-slot="workspace-connections"')).toBe(1);
    expect(html).toMatch(/<h1[^>]*>Marca A<\/h1>/);
  });

  it("is the only page with it, and it has no credentials, no logo and no workspace list", () => {
    const html = render();
    expect(html).not.toContain('data-slot="workspace-credentials"');
    expect(html).not.toContain("Cargando credenciales");
    expect(html).not.toContain('type="file"');
    expect(html).not.toContain("workspace-logo-heading");
    expect(html).not.toContain("workspace-list-heading");
    expect(html).not.toContain("legacy-history");
  });

  it("marks only Settings as the current page, with the native destination, next to the two separate ones", () => {
    const html = render();
    const sidebar = html.slice(html.indexOf("<aside"), html.indexOf("</aside>"));
    const nav = sidebar.slice(sidebar.indexOf("<nav"), sidebar.indexOf("</nav>"));
    const links = [...nav.matchAll(/<a [^>]*href="([^"]+)"[^>]*>/g)];
    expect(links.map((match) => match[1])).toEqual(["/workspaces", "/credentials", "/workspaces/settings"]);
    expect(count(nav, "aria-current")).toBe(1);
    expect(links[2][0]).toContain('aria-current="page"');
  });

  it("keeps the switcher, the account menu and one shell", () => {
    const html = render();
    expect(count(html, 'data-slot="workspace-switcher"')).toBe(2);
    expect(count(html, 'data-slot="account-menu-trigger"')).toBe(2);
    expect(count(html, "<aside")).toBe(1);
    expect(count(html, "<main")).toBe(1);
    expect(count(html, "<h1")).toBe(1);
  });

  it("does not show it without an active workspace: it asks to choose, with the same picker", () => {
    const html = render({ activeWorkspaceId: null });
    expect(html).not.toContain("Cuentas conectadas");
    expect(html).not.toContain('data-slot="workspace-connections"');
    expect(html).toMatch(/<h1[^>]*>Elegí un espacio de trabajo<\/h1>/);
    expect(html).toContain('aria-label="Entrar a Marca A"');
    expect(html).toContain("Nuevo espacio de trabajo");
    expect(html).not.toMatch(/no hay cuentas|sin cuentas/i);
  });

  it("does not show it on the first-workspace screen", () => {
    const html = render({ workspaces: [], activeWorkspaceId: null });
    expect(html).not.toContain("Cuentas conectadas");
    expect(html).toContain("Creá tu espacio de trabajo");
  });

  it("adds no legacy link and no sync wording", () => {
    const html = render();
    expectNoLegacyLinks(html);
    expect(html).not.toContain('href="/account"');
    expect(html).not.toMatch(/sincroniz/i);
  });

  it("renders without React warnings on the server", () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const warnings = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      render();
      render({ activeWorkspaceId: B });
      render({ workspaces: LINKED, legacyWorkspaceId: A });
      expect(errors.mock.calls.map((args) => String(args[0]))).toEqual([]);
      expect(warnings.mock.calls.map((args) => String(args[0]))).toEqual([]);
    } finally {
      errors.mockRestore();
      warnings.mockRestore();
    }
  });
});

describe("SettingsApp: the workspace that owns the existing history", () => {
  const renderLinked = (props: Partial<React.ComponentProps<typeof SettingsApp>> = {}) =>
    render({ workspaces: LINKED, activeWorkspaceId: A, legacyWorkspaceId: A, ...props });

  it("links to the Settings of always instead of listing accounts: no native list, no loading state, no connect link", () => {
    const html = renderLinked();
    expect(html).toMatch(/<h1[^>]*>AI Growth<\/h1>/);
    expect(count(html, 'data-slot="legacy-settings"')).toBe(1);
    const link = html.match(/<a [^>]*data-slot="legacy-settings-link"[^>]*>/)?.[0] ?? "";
    expect(link).toContain('href="/account"');
    expect(html).toMatch(/data-slot="legacy-settings-link"[^>]*>.*Abrir Settings<\/a>/);
    expect(html).not.toContain('data-slot="workspace-connections"');
    expect(html).not.toContain("Cuentas conectadas");
    expect(html).not.toContain("Cargando cuentas conectadas");
    expect(html).not.toContain("/api/oauth/");
    expect(html).not.toMatch(/no hay cuentas|sin cuentas/i);
  });

  it("does not move or copy anything: it says so, and shows no account or token", () => {
    const html = renderLinked();
    expect(html).toContain("No se copian ni se repiten acá.");
    expect(html).not.toMatch(/token/i);
    expect(html).not.toMatch(/sincroniz|migr/i);
  });

  it("points Settings in the sidebar and mobile tabs at /account, with no page marked as current", () => {
    const html = renderLinked();
    const sidebar = html.slice(html.indexOf("<aside"), html.indexOf("</aside>"));
    const nav = sidebar.slice(sidebar.indexOf("<nav"), sidebar.indexOf("</nav>"));
    expect([...nav.matchAll(/<a [^>]*href="([^"]+)"/g)].map((match) => match[1]).slice(-3)).toEqual(["/workspaces", "/credentials", "/account"]);
    expect(html.slice(html.lastIndexOf('<nav class="fixed'))).toContain('href="/account"');
    expect(count(nav, "aria-current")).toBe(0);
    expect(html).not.toContain('href="/workspaces/settings"');
  });

  it("keeps the explicit activation when an OAuth return names another of the user's workspaces", () => {
    const html = renderLinked({ callback: { kind: "connected", platform: "instagram", workspaceId: B } });
    expect(html).toContain('data-slot="callback-notice"');
    expect(html).toContain("«Marca B»");
    expect(html).toContain("Activar «Marca B»");
    // Nothing was selected for the user: the history workspace is still the active one.
    expect(html).toMatch(/<h1[^>]*>AI Growth<\/h1>/);
    expect(html).toContain('aria-label="Espacio de trabajo: AI Growth"');
    expect(html).not.toContain('data-slot="workspace-connections"');
  });
});

describe("SettingsApp: return from OAuth", () => {
  const connected = (workspaceId: string | null) => ({ kind: "connected" as const, platform: "instagram" as const, workspaceId });
  const failed = (workspaceId: string | null) => ({ kind: "error" as const, workspaceId });

  it("reports the return for the active workspace without claiming an account exists", () => {
    const html = render({ callback: connected(A) });
    expect(html).toContain('data-slot="callback-notice"');
    expect(html).toContain("Volviste de Instagram.");
    expect(html).not.toContain("Activar «");
    // The notice cannot create a connection: the list is still the API's (loading here).
    expect(html).not.toContain(">Conectada<");
    expect(html).toContain("Cargando cuentas conectadas…");
  });

  it("does not attribute the result to the active workspace when the URL names another of the user's", () => {
    const html = render({ callback: connected(B) });
    expect(html).toContain("«Marca B»");
    expect(html).toContain("no es el espacio de trabajo activo");
    expect(html).toContain("Activar «Marca B»");
    // Nothing was selected for the user: A is still active, with A's data and section.
    expect(html).toMatch(/<h1[^>]*>Marca A<\/h1>/);
    expect(html).toContain('aria-label="Espacio de trabajo: Marca A"');
    expect(html).toContain("Espacio de trabajo activo: Marca A");
  });

  it("does not select a workspace from the URL when none is active", () => {
    const html = render({ activeWorkspaceId: null, callback: connected(B) });
    expect(html).toMatch(/<h1[^>]*>Elegí un espacio de trabajo<\/h1>/);
    expect(html).toContain("Activar «Marca B»");
    expect(html).not.toContain("Cuentas conectadas");
  });

  it.each([
    ["names a workspace that is not the user's", connected(STRANGER)],
    ["names no workspace", connected(null)],
  ])("shows nothing when a success %s", (_label, callback) => {
    const html = render({ callback });
    expect(html).not.toContain('data-slot="callback-notice"');
    expect(html).not.toContain("Volviste de");
  });

  it("shows a failure as an alert, generic or for the named workspace", () => {
    const generic = render({ callback: failed(null) });
    expect(generic).toMatch(/role="alert"[^>]*data-slot="callback-notice"|data-slot="callback-notice"[^>]*role="alert"/);
    expect(generic).toContain("No pudimos conectar la cuenta. Probá de nuevo.");
    const other = render({ callback: failed(B) });
    expect(other).toContain("No pudimos completar la conexión para «Marca B»");
    expect(other).toContain("Activar «Marca B»");
  });

  it("is dismissable and says nothing on the first-workspace screen", () => {
    expect(render({ callback: connected(A) })).toContain('aria-label="Cerrar aviso"');
    expect(render({ workspaces: [], activeWorkspaceId: null, callback: connected(A) })).not.toContain("callback-notice");
  });
});

describe("WorkspaceSettingsPage: the URL is untrusted, and the server decides", () => {
  const page = async (
    searchParams: Record<string, string | string[] | undefined>,
    active: string | null = A,
    extra: Record<string, unknown> = {},
  ) => {
    loader.loadWorkspacesPage.mockResolvedValue({ status: "ready", workspaces: WORKSPACES, activeWorkspaceId: active, ...extra });
    return renderToStaticMarkup(await WorkspaceSettingsPage({ searchParams: Promise.resolve(searchParams) }));
  };

  it("renders the notice for a return that names the active workspace", async () => {
    expect(await page({ connected: "instagram", workspaceId: A })).toContain("Volviste de Instagram.");
  });

  it("never lets the URL choose the active workspace", async () => {
    const html = await page({ connected: "instagram", workspaceId: B });
    expect(html).toMatch(/<h1[^>]*>Marca A<\/h1>/);
    expect(html).toContain("Activar «Marca B»");
  });

  it.each([
    [{ connected: "facebook", workspaceId: A }],
    [{ connected: ["instagram", "tiktok"], workspaceId: A }],
    [{ connected: "instagram", workspaceId: "../x" }],
    [{ connected: "instagram" }],
    [{ workspaceId: A }],
    [{}],
  ])("ignores %j", async (params) => {
    const html = await page(params as Record<string, string | string[] | undefined>);
    expect(html).not.toContain('data-slot="callback-notice"');
    expect(html).toMatch(/<h1[^>]*>Marca A<\/h1>/);
  });

  it("reads the error parameter, and the error wins over a success", async () => {
    const html = await page({ connected: "instagram", error: "oauth", workspaceId: A });
    expect(html).toContain("No pudimos conectar la cuenta.");
    expect(html).not.toContain("Volviste de");
  });

  describe("history workspace active", () => {
    const linked = { workspaces: LINKED, legacyWorkspaceId: A };
    const run = (searchParams: Record<string, string | string[] | undefined>, active: string | null = A) =>
      page(searchParams, active, linked);

    it("redirects to /account on the server when there is no relevant return", async () => {
      await expect(run({})).rejects.toThrow("redirect:/account");
    });

    it("never lets the URL change that: a legacy id, a workspace id or any other query is ignored", async () => {
      await expect(run({ legacyWorkspaceId: A, legacy: A, workspaceId: A })).rejects.toThrow("redirect:/account");
      await expect(run({ connected: "instagram", workspaceId: A })).rejects.toThrow("redirect:/account");
      await expect(run({ connected: "instagram", workspaceId: STRANGER })).rejects.toThrow("redirect:/account");
    });

    it("keeps a generic failure visible as the `?error=oauth` of /account", async () => {
      await expect(run({ error: "oauth" })).rejects.toThrow("redirect:/account?error=oauth");
    });

    it("renders, instead, the notice with the explicit activation when the return names another of the user's workspaces", async () => {
      const html = await run({ connected: "instagram", workspaceId: B });
      expect(html).toContain("Activar «Marca B»");
      expect(html).toMatch(/<h1[^>]*>AI Growth<\/h1>/);
      expect(html).not.toContain('data-slot="workspace-connections"');
      const failure = await run({ error: "oauth", workspaceId: B });
      expect(failure).toContain("No pudimos completar la conexión para «Marca B»");
      expect(failure).toContain("Activar «Marca B»");
    });

    it("does not redirect when another workspace is active, or none", async () => {
      expect(await run({}, B)).toMatch(/<h1[^>]*>Marca B<\/h1>/);
      expect(await run({}, null)).toMatch(/<h1[^>]*>Elegí un espacio de trabajo<\/h1>/);
    });
  });

  it("does not redirect when the installation has no history link", async () => {
    expect(await page({}, A, { legacyWorkspaceId: null })).toMatch(/<h1[^>]*>Marca A<\/h1>/);
  });

  it("keeps the bounded error states, without redirecting", async () => {
    loader.loadWorkspacesPage.mockResolvedValue({ status: "unavailable" });
    expect(renderToStaticMarkup(await WorkspaceSettingsPage({ searchParams: Promise.resolve({}) }))).toContain("No pudimos cargar tus espacios de trabajo");
    loader.loadWorkspacesPage.mockResolvedValue({ status: "unauthenticated" });
    expect(renderToStaticMarkup(await WorkspaceSettingsPage({ searchParams: Promise.resolve({ error: "oauth" }) }))).toContain("No pudimos verificar tu sesión");
  });

  it("is the screen that WorkspacesView picks for `settings`, and the overview never shows its sections", () => {
    const data = { status: "ready" as const, workspaces: WORKSPACES, activeWorkspaceId: A };
    expect(renderToStaticMarkup(<WorkspacesView data={data} screen="settings" />)).toContain('data-slot="workspace-connections"');
    expect(renderToStaticMarkup(<WorkspacesView data={data} />)).not.toContain('data-slot="workspace-connections"');
  });
});
