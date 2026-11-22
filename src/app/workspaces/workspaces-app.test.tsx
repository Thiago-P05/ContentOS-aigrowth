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

describe("WorkspacesApp: history of the workspace linked to the existing data", () => {
  const STRANGER = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
  const LINKED = [
    { id: A, name: "AI Growth", logoUrl: null },
    { id: B, name: "Marca B", logoUrl: null },
  ];
  /** Every destination of the access, in the order it is offered. */
  const HISTORY_HREFS = ["/dashboard", "/content", "/scripts", "/calendar", "/account"];
  const SECONDARY_HREFS = ["/audience", "/agents"];
  const renderLinked = (props: Partial<React.ComponentProps<typeof WorkspacesApp>> = {}) =>
    render({ workspaces: LINKED, activeWorkspaceId: A, legacyWorkspaceId: A, ...props });
  const section = (html: string) => {
    const start = html.indexOf('<section aria-labelledby="workspace-legacy-heading"');
    return start === -1 ? "" : html.slice(start, html.indexOf("</section>", start) + "</section>".length);
  };
  const legacyHrefs = [...HISTORY_HREFS, ...SECONDARY_HREFS];
  const expectNoHistory = (html: string) => {
    expect(html).not.toContain('data-slot="legacy-history"');
    expect(html).not.toContain('data-slot="legacy-accounts-note"');
    expect(html).not.toContain("workspace-legacy-heading");
    expect(html).not.toContain("Datos existentes");
    expect(html).not.toContain("Historial de");
    expect(html).not.toContain("Cuentas anteriores");
    for (const href of legacyHrefs) expect(html).not.toContain(`href="${href}"`);
  };

  describe("active workspace is the linked one", () => {
    const html = renderLinked();
    const history = section(html);

    it("shows the section once, named after the real workspace, with the «Datos existentes» badge", () => {
      expect(count(html, 'data-slot="legacy-history"')).toBe(1);
      expect(history).toMatch(/<h2 id="workspace-legacy-heading"[^>]*>Historial de AI Growth<\/h2>/);
      expect(history).toContain('aria-labelledby="workspace-legacy-heading"');
      expect(history).toMatch(/data-slot="badge"[^>]*>Datos existentes<\/span>/);
      expect(html).toMatch(/<h1[^>]*>AI Growth<\/h1>/);
    });

    it("says it is the same history, with nothing copied and nothing to reconnect", () => {
      expect(history).toContain("Este espacio de trabajo usa el mismo historial que ya tenías.");
      expect(history).toContain("No copiamos ni movimos datos");
      expect(history).toContain("no hace falta volver a conectar tus cuentas");
      expect(html).not.toMatch(/sincroniz|migr|import(ó|amos)/i);
    });

    it("links Dashboard, Biblioteca, Guiones, Calendario and Cuentas anteriores, in that order, as plain same-tab anchors", () => {
      const links = [...history.matchAll(/<a [^>]*data-slot="legacy-link"[^>]*>(.*?)<\/a>/g)];
      expect(links.map((match) => match[0].match(/href="([^"]+)"/)?.[1])).toEqual(HISTORY_HREFS);
      expect(links.map((match) => match[1].replace(/<[^>]+>/g, ""))).toEqual([
        "Dashboard",
        "Biblioteca",
        "Guiones",
        "Calendario",
        "Cuentas anteriores",
      ]);
      for (const [anchor] of links) {
        expect(anchor).not.toContain("target=");
        expect(anchor).not.toContain("download");
      }
      // Not next/link: the legacy pages are not prefetched from here.
      expect(history).not.toContain("data-prefetch");
    });

    it("keeps Público and Agentes as a compact secondary line, not as more buttons", () => {
      const secondary = history.slice(history.indexOf('data-slot="legacy-secondary"'));
      expect(secondary).toMatch(/También podés abrir[\s\S]*href="\/audience"[^>]*>Público<\/a>[\s\S]*y [\s\S]*href="\/agents"[^>]*>Agentes<\/a><\/span>\.<\/p>/);
      expect(count(history, 'data-slot="legacy-link"')).toBe(5);
    });

    it("sits at the top (after the page header, before the logo) and does not replace any existing section", () => {
      const order = [
        html.indexOf("Este es tu espacio de trabajo activo."),
        html.indexOf('data-slot="legacy-history"'),
        html.indexOf("workspace-logo-heading"),
        html.indexOf('data-slot="legacy-accounts-note"'),
        html.indexOf('data-slot="workspace-connections"'),
        html.indexOf('data-slot="workspace-credentials"'),
        html.indexOf("Tus espacios de trabajo"),
      ];
      expect(order.every((index) => index > -1)).toBe(true);
      expect([...order].sort((a, b) => a - b)).toEqual(order);
      expect(html).toContain("Subir logo");
      expect(html).toContain('type="file"');
      expect(html).toContain("Cargando cuentas conectadas…");
      expect(html).toContain("Cargando credenciales…");
      expect(html).toContain('aria-label="Activar Marca B"');
    });

    it("explains, right above the workspace's own accounts, that the earlier ones live in «Cuentas anteriores»", () => {
      const note = html.slice(html.indexOf('data-slot="legacy-accounts-note"'), html.indexOf('data-slot="workspace-connections"'));
      expect(note).toMatch(/Las cuentas que conectaste antes se siguen administrando en[\s\S]*<a href="\/account"[^>]*>Cuentas anteriores<\/a>/);
      expect(note).toContain("solo muestra las que conectes desde este espacio de trabajo");
      expect(note).toContain("puede aparecer vacía");
      expect(note).toContain("no se copiaron cuentas ni credenciales");
      // Same wrapper keeps the note and the section together, and the section is still the API's (loading here).
      expect(html).not.toContain(">Conectada<");
      expect(count(html, 'data-slot="workspace-connections"')).toBe(1);
    });

    it("keeps the sidebar, the header and the account menu workspace-scoped: no history link outside the page body", () => {
      const sidebar = html.slice(html.indexOf("<aside"), html.indexOf("</aside>"));
      const header = html.slice(html.indexOf("<header"), html.indexOf("</header>"));
      for (const href of legacyHrefs) {
        expect(sidebar).not.toContain(`href="${href}"`);
        expect(header).not.toContain(`href="${href}"`);
      }
      const nav = sidebar.slice(sidebar.indexOf("<nav"), sidebar.indexOf("</nav>"));
      expect(count(nav, "<a ")).toBe(2);
      expect(count(html, "<aside")).toBe(1);
      expect(count(html, "<main")).toBe(1);
      expect(count(html, 'data-slot="account-menu-trigger"')).toBe(2);
      expect(count(html, 'data-slot="workspace-switcher"')).toBe(2);
    });

    it("is accessible: one h1, a labelled region, named links, decorative icons hidden, unique ids, no extra landmark", () => {
      expect(count(html, "<h1")).toBe(1);
      const ids = [...html.matchAll(/ id="([^"]+)"/g)].map((match) => match[1]);
      expect(new Set(ids).size).toBe(ids.length);
      expect(count(html, 'id="workspace-legacy-heading"')).toBe(1);
      // The region is labelled by its own heading, which comes after the h1 and before the other h2s.
      expect(html.indexOf("<h1")).toBeLessThan(html.indexOf('id="workspace-legacy-heading"'));
      for (const [anchor, inner] of [...history.matchAll(/<a [^>]*data-slot="legacy-link"[^>]*>(.*?)<\/a>/g)].map((m) => [m[0], m[1]])) {
        expect(inner.replace(/<[^>]+>/g, "").trim().length).toBeGreaterThan(0);
        expect(inner).toContain('aria-hidden="true"');
        expect(anchor).not.toContain("aria-label");
      }
      expect(history).not.toContain("<nav");
      expect(history).not.toContain('role="alert"');
      expect(history).not.toContain("tabindex");
      // Keyboard: real anchors (focusable, Enter) styled through the shared Button (focus-visible ring) with a 44px mobile target.
      expect(history).toContain("focus-visible:ring-3");
      expect(history).toMatch(/class="[^"]*\bh-11\b[^"]*\bsm:h-9\b/);
      expect(history).not.toMatch(/<button/);
    });

    it("gives the layout room on 375px: one column that becomes two from `sm`, the last link full width, a wrapping title", () => {
      expect(history).toContain("grid-cols-1");
      expect(history).toContain("sm:grid-cols-2");
      expect(history).toMatch(/<li class="sm:col-span-2"><a [^>]*data-destination="accounts"|<li class="sm:col-span-2">[\s\S]*?data-destination="accounts"/);
      expect(history).toMatch(/<h2 [^>]*class="[^"]*break-words/);
      expect(history).toMatch(/class="[^"]*\bw-full\b[^"]*\bjustify-start\b/);
    });

    it("renders without React warnings, also when switching which workspace is active", () => {
      const errors = vi.spyOn(console, "error").mockImplementation(() => {});
      const warnings = vi.spyOn(console, "warn").mockImplementation(() => {});
      try {
        renderLinked();
        renderLinked({ activeWorkspaceId: B });
        renderLinked({ activeWorkspaceId: null });
        expect(errors.mock.calls.map((args) => String(args[0]))).toEqual([]);
        expect(warnings.mock.calls.map((args) => String(args[0]))).toEqual([]);
      } finally {
        errors.mockRestore();
        warnings.mockRestore();
      }
    });
  });

  describe("the name is untrusted text", () => {
    const hostile = `<img src=x onerror=alert(1)> & "AI" <script>1</script>`;
    const html = renderLinked({ workspaces: [{ id: A, name: hostile, logoUrl: null }, LINKED[1]] });
    const history = section(html);

    it("is escaped in the heading, never parsed as markup", () => {
      expect(history).toContain("Historial de &lt;img src=x onerror=alert(1)&gt; &amp; &quot;AI&quot; &lt;script&gt;1&lt;/script&gt;");
      expect(html).not.toContain("<img src=x");
      expect(html).not.toContain("<script>1");
      expect(html).not.toContain("onerror=alert(1)>");
    });

    it("is not used for any URL or attribute of the section", () => {
      const attributes = [...history.matchAll(/<[a-z0-9]+\s([^>]*)>/g)].map((match) => match[1]).join(" ");
      expect(attributes).not.toContain("alert(1)");
      for (const href of [...history.matchAll(/href="([^"]*)"/g)].map((match) => match[1])) {
        expect(legacyHrefs).toContain(href);
      }
    });

    it("lets a long name wrap instead of stretching the page", () => {
      const long = renderLinked({ workspaces: [{ id: A, name: "A".repeat(80), logoUrl: null }, LINKED[1]] });
      expect(section(long)).toContain(`Historial de ${"A".repeat(80)}`);
      expect(section(long)).toMatch(/<h2 [^>]*class="[^"]*\bmin-w-0\b[^"]*\bbreak-words\b/);
    });
  });

  describe("another workspace is active", () => {
    const html = renderLinked({ activeWorkspaceId: B });

    it("shows no link, no note and no indicator, and leaves the other workspace's page as it was", () => {
      expectNoHistory(html);
      expect(html).toMatch(/<h1[^>]*>Marca B<\/h1>/);
      expect(count(html, ">Activo</span>")).toBe(1);
      expect(html).toContain('aria-label="Activar AI Growth"');
      expect(html).toContain("Cargando cuentas conectadas…");
      expect(html).toContain("Cargando credenciales…");
    });

    it("does not mark the linked workspace in the list either", () => {
      const list = html.slice(html.indexOf("Tus espacios de trabajo"));
      expect(list).not.toContain("Datos existentes");
      expect(count(list, 'data-slot="badge"')).toBe(1);
    });

    it("renders exactly the same page as an installation with no link at all", () => {
      expect(html).toBe(renderLinked({ activeWorkspaceId: B, legacyWorkspaceId: null }));
    });
  });

  describe("there is no link", () => {
    it.each([
      ["undefined", undefined],
      ["null", null],
      ["an empty string", ""],
    ])("shows nothing when the linked id is %s, even for a workspace named after the history", (_label, legacyWorkspaceId) => {
      const html = renderLinked({ legacyWorkspaceId });
      expectNoHistory(html);
      expect(html).toMatch(/<h1[^>]*>AI Growth<\/h1>/);
      expect(html).toContain("Cargando cuentas conectadas…");
    });

    it("matches the page rendered before this prop existed", () => {
      expect(renderLinked({ legacyWorkspaceId: undefined })).toBe(renderLinked({ legacyWorkspaceId: null }));
      expect(render({ legacyWorkspaceId: null })).toBe(render());
    });
  });

  describe("no active workspace", () => {
    it("shows nothing even though a linked id came with the data, and still offers «Entrar»", () => {
      const html = renderLinked({ activeWorkspaceId: null });
      expectNoHistory(html);
      expect(html).toMatch(/<h1[^>]*>Elegí un espacio de trabajo<\/h1>/);
      expect(html).toContain('aria-label="Entrar a AI Growth"');
      expect(html).not.toContain(">Activo</span>");
      expect(html).not.toContain("Cuentas conectadas");
      expect(count(html, 'data-slot="credentials-hint"')).toBe(1);
    });

    it("shows nothing on the first-workspace screen", () => {
      const html = render({ workspaces: [], activeWorkspaceId: null, legacyWorkspaceId: A });
      expectNoHistory(html);
      expect(html).not.toContain("<aside");
      expect(count(html, "<input")).toBe(1);
    });
  });

  describe("the ids must match exactly and belong to the user's own list", () => {
    it.each([
      ["a linked id that is not in the list, with another workspace active", { activeWorkspaceId: B, legacyWorkspaceId: STRANGER }],
      ["a linked id that is not in the list, with nothing active", { activeWorkspaceId: null, legacyWorkspaceId: STRANGER }],
      ["an active id that is not in the list, even if it equals the linked one", { activeWorkspaceId: STRANGER, legacyWorkspaceId: STRANGER }],
      ["surrounding whitespace", { legacyWorkspaceId: ` ${A} ` }],
      ["a prefix of the id", { legacyWorkspaceId: A.slice(0, 8) }],
      ["the id with a suffix", { legacyWorkspaceId: `${A}0` }],
    ])("shows nothing for %s", (_label, props) => {
      expectNoHistory(renderLinked(props));
    });

    it("shows nothing when only the letter case differs (ids with letters), in either direction", () => {
      const LETTERS = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
      const workspaces = (id: string) => [{ id, name: "AI Growth", logoUrl: null }, LINKED[1]];
      // Sanity: the same spelling does link, so the two cases below fail only because of the case.
      expect(renderLinked({ workspaces: workspaces(LETTERS), activeWorkspaceId: LETTERS, legacyWorkspaceId: LETTERS })).toContain("Historial de AI Growth");
      expectNoHistory(renderLinked({ workspaces: workspaces(LETTERS), activeWorkspaceId: LETTERS, legacyWorkspaceId: LETTERS.toUpperCase() }));
      expectNoHistory(renderLinked({ workspaces: workspaces(LETTERS.toUpperCase()), activeWorkspaceId: LETTERS.toUpperCase(), legacyWorkspaceId: LETTERS }));
    });
  });

  describe("WorkspacesView and page hand the loader's value down, and only that", () => {
    it("shows the access from `legacyWorkspaceId` in ready data", () => {
      const html = renderToStaticMarkup(
        <WorkspacesView data={{ status: "ready", workspaces: LINKED, activeWorkspaceId: A, legacyWorkspaceId: A }} />,
      );
      expect(html).toMatch(/<h2 id="workspace-legacy-heading"[^>]*>Historial de AI Growth<\/h2>/);
    });

    it("treats a missing or null `legacyWorkspaceId` as no link", () => {
      expectNoHistory(renderToStaticMarkup(<WorkspacesView data={{ status: "ready", workspaces: LINKED, activeWorkspaceId: A }} />));
      expectNoHistory(
        renderToStaticMarkup(<WorkspacesView data={{ status: "ready", workspaces: LINKED, activeWorkspaceId: A, legacyWorkspaceId: null }} />),
      );
    });

    it("shows nothing in the fallback states", () => {
      expectNoHistory(renderToStaticMarkup(<WorkspacesView data={{ status: "unavailable" }} />));
      expectNoHistory(renderToStaticMarkup(<WorkspacesView data={{ status: "unauthenticated" }} />));
    });

    const page = async (data: Record<string, unknown>, searchParams: Record<string, string | string[] | undefined> = {}) => {
      loader.loadWorkspacesPage.mockResolvedValue({ status: "ready", workspaces: LINKED, ...data });
      return renderToStaticMarkup(await WorkspacesPage({ searchParams: Promise.resolve(searchParams) }));
    };

    it("renders the access when the loader says the active workspace is the linked one", async () => {
      expect(await page({ activeWorkspaceId: A, legacyWorkspaceId: A })).toContain("Historial de AI Growth");
    });

    it("never lets the URL link a workspace or choose which one is active", async () => {
      const params = { legacyWorkspaceId: A, legacy: A, workspaceId: A, connected: "instagram" };
      expectNoHistory(await page({ activeWorkspaceId: B }, params));
      expectNoHistory(await page({ activeWorkspaceId: A }, params));
      expectNoHistory(await page({ activeWorkspaceId: B, legacyWorkspaceId: A }, params));
    });
  });

  it("keeps the overview's keyed siblings unique, with the history wrapper keyed per workspace", () => {
    const overview = WorkspacesOverview({
      workspaces: LINKED,
      activeWorkspaceId: A,
      legacyWorkspaceId: A,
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
    expect(keys.every((key) => key.includes(A))).toBe(true);
    expect(keys.some((key) => key.startsWith("legacy-accounts:"))).toBe(true);
  });
});
