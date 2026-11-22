import { isValidElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const loader = vi.hoisted(() => ({ loadWorkspacesPage: vi.fn() }));

vi.mock("next/navigation", () => ({
  usePathname: () => "/workspaces",
  useRouter: () => ({ refresh: () => {}, replace: () => {}, push: () => {}, prefetch: () => {} }),
}));
vi.mock("@/lib/theme", () => ({
  useTheme: () => ({ theme: "light", toggle: () => {} }),
}));
vi.mock("./workspaces-data", () => loader);

import WorkspacesPage from "./page";
import { WorkspacesApp } from "./workspaces-app";
import { WorkspacesOverview } from "./workspaces-overview";
import { WorkspacesView } from "./workspaces-view";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const LOGO_A = `/api/workspaces/${A}/logo?v=2026-11-21T23%3A10%3A00.000Z`;
const LEGACY_HREFS = ["/dashboard", "/content", "/calendar", "/scripts", "/audience", "/agents", "/account"];

const WORKSPACES = [
  { id: A, name: "Marca A", logoUrl: LOGO_A },
  { id: B, name: "Marca B", logoUrl: null },
];

const count = (html: string, needle: string) => html.split(needle).length - 1;
const render = (props: Partial<React.ComponentProps<typeof WorkspacesApp>> = {}) =>
  renderToStaticMarkup(<WorkspacesApp workspaces={WORKSPACES} activeWorkspaceId={A} {...props} />);

function expectNoLegacyLinks(html: string) {
  for (const href of LEGACY_HREFS) expect(html).not.toContain(`href="${href}"`);
  expect(html).not.toContain("AI Growth");
}

describe("WorkspacesApp: first workspace", () => {
  const html = render({ workspaces: [], activeWorkspaceId: null });

  it("shows only the name field, and the way out", () => {
    expect(html).toContain("Creá tu espacio de trabajo");
    expect(count(html, "<input")).toBe(1);
    expect(html).toContain('action="/api/auth/logout"');
    expect(html).toContain('aria-label="Salir"');
  });

  it("has no sidebar, no navigation and no logo field", () => {
    expect(html).not.toContain("<aside");
    expect(html).not.toContain("<nav");
    expect(html).not.toContain('type="file"');
    expectNoLegacyLinks(html);
  });

  it("has a single main landmark and a single h1", () => {
    expect(count(html, "<main")).toBe(1);
    expect(count(html, "<h1")).toBe(1);
  });
});

describe("WorkspacesApp: active workspace", () => {
  const html = render();

  it("puts the switcher in the sidebar branding, plus the compact one in the mobile header", () => {
    const sidebar = html.slice(html.indexOf("<aside"), html.indexOf("</aside>"));
    expect(sidebar).toContain('data-slot="workspace-switcher"');
    expect(sidebar).toContain('aria-label="Espacio de trabajo: Marca A"');
    expect(sidebar).not.toContain("data-compact");

    const header = html.slice(html.indexOf("<header"), html.indexOf("</header>"));
    expect(header).toContain('data-compact="true"');
    expect(count(html, 'data-slot="workspace-switcher"')).toBe(2);
  });

  it("adds one arrow per switcher and no other chevron", () => {
    expect(count(html, 'data-slot="workspace-switcher-arrow"')).toBe(2);
    expect(count(html, "lucide-chevron")).toBe(2);
  });

  it("offers a scoped navigation only (the page and its in-page Credenciales anchor), never the legacy sections or /account", () => {
    const nav = html.slice(html.indexOf("<nav"), html.indexOf("</nav>"));
    expect(count(nav, "<a ")).toBe(2);
    expect(nav).toContain('href="/workspaces"');
    expect(nav).toContain('aria-current="page"');
    expect(count(nav, "aria-current")).toBe(1);
    expect(nav).toContain('href="#workspace-credentials-heading"');
    expectNoLegacyLinks(html);
    expect(html).not.toContain("/account");
  });

  it("keeps one shell: one aside, one main, one h1", () => {
    expect(count(html, "<aside")).toBe(1);
    expect(count(html, "<main")).toBe(1);
    expect(count(html, "<h1")).toBe(1);
  });

  it("replaces «Salir» with the account menu: desktop footer plus the compact mobile header trigger", () => {
    const sidebar = html.slice(html.indexOf("<aside"), html.indexOf("</aside>"));
    expect(sidebar).toContain('data-slot="account-menu-trigger"');
    expect(sidebar).not.toContain(">Salir<");

    const header = html.slice(html.indexOf("<header"), html.indexOf("</header>"));
    expect(header).toContain('data-slot="account-menu-trigger"');
    expect(header).not.toContain('aria-label="Salir"');
    // The logout form now lives inside the (closed) menus; onboarding and fallback screens keep their own.
    expect(html).not.toContain('action="/api/auth/logout"');
    expect(count(html, 'data-slot="account-menu-trigger"')).toBe(2);
  });

  it("names the active workspace and announces it", () => {
    expect(html).toMatch(/<h1[^>]*>Marca A<\/h1>/);
    expect(html).toContain("Espacio de trabajo activo: Marca A");
    expect(html).toContain("Este es tu espacio de trabajo activo.");
  });

  it("lists every workspace, marks the active one and offers to activate the others", () => {
    expect(html).toContain("Tus espacios de trabajo");
    expect(count(html, ">Activo</span>")).toBe(1);
    expect(html).toContain('aria-label="Activar Marca B"');
    expect(html).not.toContain('aria-label="Activar Marca A"');
    expect(html).toContain("Nuevo espacio de trabajo");
  });

  it("renders the logo uploader for the active workspace, without a remove action", () => {
    expect(html).toContain('type="file"');
    expect(html).toContain('accept="image/png,image/jpeg,image/webp"');
    expect(html).toContain("Cambiar logo");
    expect(html).not.toContain("Quitar");
    expect(html).not.toContain('role="alert"');
  });

  it("uses the same logo URL, revision included, in the sidebar, the list and the settings", () => {
    const sources = [...html.matchAll(/<img[^>]*src="([^"]+)"/g)].map((match) => match[1].replaceAll("&amp;", "&"));
    expect(sources.length).toBeGreaterThanOrEqual(3);
    expect(new Set(sources)).toEqual(new Set([LOGO_A]));
  });

  it("does not render the dialog until it is opened", () => {
    expect(html).not.toContain('role="dialog"');
  });
});

describe("WorkspacesApp: workspaces but none active", () => {
  const html = render({ activeWorkspaceId: null });

  it("asks to pick one and offers «Entrar» on each", () => {
    expect(html).toMatch(/<h1[^>]*>Elegí un espacio de trabajo<\/h1>/);
    expect(html).toContain('aria-label="Entrar a Marca A"');
    expect(html).toContain('aria-label="Entrar a Marca B"');
    expect(html).not.toContain(">Activo</span>");
  });

  it("does not offer the logo upload without an active workspace", () => {
    expect(html).not.toContain('type="file"');
    expect(html).toContain('aria-label="Elegí un espacio de trabajo"');
  });
});

describe("WorkspacesView and page", () => {
  it("shows a bounded retry state when the data could not load", () => {
    const html = renderToStaticMarkup(<WorkspacesView data={{ status: "unavailable" }} />);
    expect(html).toContain("No pudimos cargar tus espacios de trabajo");
    expect(html).toContain("Reintentar");
    expect(html).toContain('action="/api/auth/logout"');
    expect(count(html, "<main")).toBe(1);
  });

  it("shows the session state, with the way out, instead of redirecting", () => {
    const html = renderToStaticMarkup(<WorkspacesView data={{ status: "unauthenticated" }} />);
    expect(html).toContain("No pudimos verificar tu sesión");
    expect(html).toContain("Reintentar");
    expect(html).toContain('action="/api/auth/logout"');
  });

  it("renders the page from whatever the loader returns", async () => {
    loader.loadWorkspacesPage.mockResolvedValue({ status: "ready", workspaces: WORKSPACES, activeWorkspaceId: B });
    const html = renderToStaticMarkup(await WorkspacesPage({ searchParams: Promise.resolve({}) }));
    expect(html).toMatch(/<h1[^>]*>Marca B<\/h1>/);
    expect(loader.loadWorkspacesPage).toHaveBeenCalledTimes(1);
  });
});

describe("WorkspacesApp: social accounts section", () => {
  it("shows the section under the active workspace only, in its loading state (the list is fetched, never server-guessed)", () => {
    const html = render();
    expect(html).toContain("Cuentas conectadas");
    expect(html).toContain("Cargando cuentas conectadas…");
    expect(html).not.toContain(">Conectada<");
    expect(html).not.toContain("/api/oauth/");
    expect(count(html, 'data-slot="workspace-connections"')).toBe(1);
  });

  it("keeps the logo uploader and the switcher exactly where they were", () => {
    const html = render();
    expect(html).toContain('type="file"');
    expect(html).toContain("Cambiar logo");
    expect(count(html, 'data-slot="workspace-switcher"')).toBe(2);
    expect(html.indexOf("Logo")).toBeLessThan(html.indexOf("Cuentas conectadas"));
    expect(html.indexOf("Cuentas conectadas")).toBeLessThan(html.indexOf("Tus espacios de trabajo"));
  });

  it("does not show it without an active workspace", () => {
    const html = render({ activeWorkspaceId: null });
    expect(html).not.toContain("Cuentas conectadas");
    expect(html).not.toContain('data-slot="workspace-connections"');
  });

  it("does not show it on the first-workspace screen", () => {
    expect(render({ workspaces: [], activeWorkspaceId: null })).not.toContain("Cuentas conectadas");
  });

  it("adds no legacy link and no sync wording", () => {
    const html = render();
    expectNoLegacyLinks(html);
    expect(html).not.toMatch(/sincroniz/i);
  });
});

describe("WorkspacesApp: credentials section and its navigation", () => {
  const html = render();
  const sidebar = html.slice(html.indexOf("<aside"), html.indexOf("</aside>"));
  const main = html.slice(html.indexOf("<main"));

  it("renders the section for the active workspace, in its loading state, with an h2 that can take focus", () => {
    expect(count(html, 'data-slot="workspace-credentials"')).toBe(1);
    expect(html).toMatch(/<h2 id="workspace-credentials-heading"[^>]*tabindex="-1"[^>]*>Credenciales<\/h2>/i);
    expect(html).toContain('id="workspace-credentials"');
    expect(html).toContain("Cargando credenciales…");
    expect(html).not.toContain('role="alert"');
    expect(count(html, "<h1")).toBe(1);
  });

  it("never guesses a status before the API answered: no form, no field, no Guardada / No guardada", () => {
    expect(html).not.toContain('type="password"');
    expect(html).not.toContain("Guardada");
    expect(html).not.toContain("No guardada");
    expect(html).not.toContain(">Reemplazar<");
    expect(html).not.toContain("Reintentar");
  });

  it("places it after the social accounts and before the workspace list", () => {
    const connections = html.indexOf("Cuentas conectadas");
    const credentials = html.indexOf('data-slot="workspace-credentials"');
    const list = html.indexOf("Tus espacios de trabajo");
    expect(connections).toBeGreaterThan(-1);
    expect(connections).toBeLessThan(credentials);
    expect(credentials).toBeLessThan(list);
  });

  it("adds a «Credenciales» link to the desktop navigation, pointing at the section heading that exists exactly once", () => {
    const nav = sidebar.slice(sidebar.indexOf("<nav"), sidebar.indexOf("</nav>"));
    expect(nav).toMatch(/<a [^>]*href="#workspace-credentials-heading"[^>]*>.*Credenciales<\/span><\/a>/);
    expect(count(html, 'id="workspace-credentials-heading"')).toBe(1);
    // A plain anchor: same page, no router navigation, no prefetch.
    expect(nav.match(/<a [^>]*href="#workspace-credentials-heading"[^>]*>/)?.[0]).toContain('data-slot="credentials-nav-link"');
  });

  it("gives small screens a visible shortcut in the page itself (the sidebar is hidden below lg)", () => {
    expect(sidebar).toContain("hidden w-[200px]");
    expect(sidebar).toContain("lg:flex");
    const shortcut = main.match(/<a [^>]*data-slot="credentials-shortcut"[^>]*>/)?.[0] ?? "";
    expect(shortcut).toContain('href="#workspace-credentials-heading"');
    const wrapper = main.slice(0, main.indexOf('data-slot="credentials-shortcut"'));
    expect(wrapper.slice(wrapper.lastIndexOf("<div"))).toContain("lg:hidden");
    // It sits in the page header, before the first section, so it is reachable without scrolling.
    expect(main.indexOf('data-slot="credentials-shortcut"')).toBeLessThan(main.indexOf("workspace-logo-heading"));
    expect(main.slice(main.indexOf('data-slot="credentials-shortcut"'))).toContain(">Credenciales</a>");
  });

  it("keeps the account menu, the switchers and the sidebar structure untouched", () => {
    expect(count(html, 'data-slot="account-menu-trigger"')).toBe(2);
    expect(count(html, 'data-slot="workspace-switcher"')).toBe(2);
    expect(count(html, "<aside")).toBe(1);
    expect(count(html, "<main")).toBe(1);
  });

  it("offers neither the section, the link nor the shortcut without an active workspace, but explains how to get to it", () => {
    const none = render({ activeWorkspaceId: null });
    expect(none).not.toContain(">Credenciales<");
    expect(none).not.toContain("workspace-credentials");
    expect(none).not.toContain("credentials-shortcut");
    expect(none).not.toContain("credentials-nav-link");
    expect(none).not.toContain("Cargando credenciales");
    expect(count(none, 'data-slot="credentials-hint"')).toBe(1);
    expect(none).toContain("Las credenciales se cargan dentro de cada espacio de trabajo. Entrá a uno de la lista");
    // Explains only: nothing is selected, nothing is created.
    expect(none).toMatch(/<h1[^>]*>Elegí un espacio de trabajo<\/h1>/);
    expect(none).not.toContain(">Activo</span>");
  });

  it("offers nothing of the section on the first-workspace screen, only the explanation, and still creates nothing by itself", () => {
    const first = render({ workspaces: [], activeWorkspaceId: null });
    expect(first).not.toContain(">Credenciales<");
    expect(first).not.toContain("workspace-credentials");
    expect(count(first, 'data-slot="credentials-hint"')).toBe(1);
    expect(first).toContain("Cuando crees el primero, la sección va a aparecer en esta página.");
    // The only way to create is still the form the user submits.
    expect(count(first, "<input")).toBe(1);
    expect(count(first, "<form")).toBe(2);
    expect(count(first, "<h1")).toBe(1);
  });

  it("does not show the explanation once a workspace is active", () => {
    expect(count(render(), 'data-slot="credentials-hint"')).toBe(0);
  });

  it("adds no legacy link, no sync wording and no raw credential key names", () => {
    expectNoLegacyLinks(html);
    expect(html).not.toMatch(/sincroniz/i);
    expect(html).not.toMatch(/[A-Z]{3,}_[A-Z_]{3,}/);
  });

  it("keeps the keys of the overview's direct children unique (two sections keyed by the same workspace id make React warn and may duplicate or drop one)", () => {
    const overview = WorkspacesOverview({
      workspaces: WORKSPACES,
      activeWorkspaceId: A,
      busy: false,
      pendingId: null,
      onSelect: () => {},
      onCreate: () => {},
      onUploadLogo: async () => {},
      onConnectionsStale: () => {},
      connectionsRevision: 0,
      onCredentialsStale: () => {},
      onCredentialsSaved: () => {},
    }) as React.ReactElement<{ children: unknown }>;
    const children = [overview.props.children].flat(Infinity).filter(isValidElement);
    const keys = children.map((child) => child.key).filter((key): key is string => key !== null);
    expect(keys.length).toBeGreaterThanOrEqual(2);
    expect(new Set(keys).size).toBe(keys.length);
    // Both keyed sections remount per workspace: their keys carry the id.
    expect(keys.every((key) => key.includes(A))).toBe(true);
  });

  it("renders without React warnings on the server", () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const warnings = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      render();
      render({ activeWorkspaceId: B });
      expect(errors.mock.calls.map((args) => String(args[0]))).toEqual([]);
      expect(warnings.mock.calls.map((args) => String(args[0]))).toEqual([]);
    } finally {
      errors.mockRestore();
      warnings.mockRestore();
    }
  });
});

describe("WorkspacesApp: return from OAuth", () => {
  const connected = (workspaceId: string | null) => ({ kind: "connected" as const, platform: "instagram" as const, workspaceId });
  const failed = (workspaceId: string | null) => ({ kind: "error" as const, workspaceId });
  const STRANGER = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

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

describe("WorkspacesPage: the URL is untrusted", () => {
  const page = async (searchParams: Record<string, string | string[] | undefined>, active: string | null = A) => {
    loader.loadWorkspacesPage.mockResolvedValue({ status: "ready", workspaces: WORKSPACES, activeWorkspaceId: active });
    return renderToStaticMarkup(await WorkspacesPage({ searchParams: Promise.resolve(searchParams) }));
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
});
