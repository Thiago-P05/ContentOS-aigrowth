import { isValidElement, type ReactNode } from "react";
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

/** Every key of a React element tree (not expanding components), to check what remounts per workspace. */
function collectKeys(node: ReactNode): string[] {
  if (Array.isArray(node)) return node.flatMap(collectKeys);
  if (!isValidElement<{ children?: ReactNode }>(node)) return [];
  return [...(node.key === null ? [] : [node.key]), ...collectKeys(node.props.children)];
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

  it("explains where credentials and accounts will be, without offering either or creating anything by itself", () => {
    expect(count(html, 'data-slot="credentials-hint"')).toBe(1);
    expect(html).toContain("Las credenciales y las cuentas conectadas se cargan dentro de cada espacio de trabajo.");
    expect(html).toContain("«Credenciales» y en «Settings»");
    expect(html).not.toContain("workspace-credentials");
    expect(html).not.toContain("Cuentas conectadas");
    // The only way to create is still the form the user submits.
    expect(count(html, "<form")).toBe(2);
  });
});

describe("WorkspacesApp: active workspace", () => {
  const html = render();
  const sidebar = html.slice(html.indexOf("<aside"), html.indexOf("</aside>"));
  const header = html.slice(html.indexOf("<header"), html.indexOf("</header>"));

  it("puts the switcher in the sidebar branding, plus the compact one in the mobile header", () => {
    expect(sidebar).toContain('data-slot="workspace-switcher"');
    expect(sidebar).toContain('aria-label="Espacio de trabajo: Marca A"');
    expect(sidebar).not.toContain("data-compact");

    expect(header).toContain('data-compact="true"');
    expect(count(html, 'data-slot="workspace-switcher"')).toBe(2);
  });

  it("adds one arrow per switcher and no other chevron", () => {
    expect(count(html, 'data-slot="workspace-switcher-arrow"')).toBe(2);
    expect(count(html, "lucide-chevron")).toBe(2);
  });

  it("offers three separate destinations in the navigation, only the current page marked, and never a legacy section", () => {
    const nav = sidebar.slice(sidebar.indexOf("<nav"), sidebar.indexOf("</nav>"));
    const links = [...nav.matchAll(/<a [^>]*href="([^"]+)"[^>]*>/g)];
    expect(links.map((match) => match[1])).toEqual(["/workspaces", "/workspaces/credentials", "/workspaces/settings"]);
    expect([...nav.matchAll(/<span>([^<]+)<\/span>/g)].map((match) => match[1])).toEqual(["Espacios de trabajo", "Credenciales", "Settings"]);
    // Exact current page: only «Espacios de trabajo», and no in-page anchor is current.
    expect(count(nav, "aria-current")).toBe(1);
    expect(links[0][0]).toContain('aria-current="page"');
    expect(nav).not.toContain("#");
    expectNoLegacyLinks(html);
  });

  it("uses plain anchors for them: no router link, so nothing is prefetched", () => {
    const nav = sidebar.slice(sidebar.indexOf("<nav"), sidebar.indexOf("</nav>"));
    for (const [tag] of nav.matchAll(/<a [^>]*>/g)) {
      expect(tag).toContain('data-slot="workspace-nav-link"');
      expect(tag).not.toContain("data-prefetch");
    }
  });

  it("gives small screens the same three destinations as labelled icon shortcuts in the header, not a page button", () => {
    const shortcuts = header.slice(header.indexOf('data-slot="workspace-shortcuts"'));
    const tags = [...shortcuts.matchAll(/<a [^>]*>/g)].map((match) => match[0]);
    expect(tags.map((tag) => tag.match(/href="([^"]+)"/)?.[1])).toEqual(["/workspaces", "/workspaces/credentials", "/workspaces/settings"]);
    expect(tags.map((tag) => tag.match(/aria-label="([^"]+)"/)?.[1])).toEqual(["Espacios de trabajo", "Credenciales", "Settings"]);
    expect(count(shortcuts.slice(0, shortcuts.indexOf("</nav>")), "aria-current")).toBe(1);
    expect(header.slice(0, header.indexOf('data-slot="workspace-shortcuts"'))).toContain("lg:hidden");
    expect(header.slice(header.indexOf("<nav"), header.indexOf("</nav>"))).toContain("lg:hidden");
    expect(html).not.toContain("credentials-shortcut");
  });

  it("keeps one shell: one aside, one main, one h1", () => {
    expect(count(html, "<aside")).toBe(1);
    expect(count(html, "<main")).toBe(1);
    expect(count(html, "<h1")).toBe(1);
  });

  it("replaces «Salir» with the account menu: desktop footer plus the compact mobile header trigger", () => {
    expect(sidebar).toContain('data-slot="account-menu-trigger"');
    expect(sidebar).not.toContain(">Salir<");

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

describe("WorkspacesApp: overview only manages the workspace", () => {
  const html = render();

  it.each([
    ["the social accounts section", 'data-slot="workspace-connections"'],
    ["its heading and loading state", "Cuentas conectadas"],
    ["the loading state of accounts", "Cargando cuentas conectadas"],
    ["the credentials section", 'data-slot="workspace-credentials"'],
    ["the credentials heading", "workspace-credentials-heading"],
    ["the credentials loading state", "Cargando credenciales"],
    ["a password field", 'type="password"'],
    ["a connect link", "/api/oauth/"],
    ["the old in-page credentials shortcut", "credentials-shortcut"],
    ["the old note about duplicated accounts", "legacy-accounts-note"],
  ])("does not mount %s", (_label, needle) => {
    expect(html).not.toContain(needle);
  });

  it("keeps the page to the title, the logo and the list", () => {
    const headings = [...html.matchAll(/<h[12][^>]*>([^<]*)<\/h[12]>/g)].map((match) => match[1]);
    expect(headings).toEqual(["Marca A", "Logo", "Tus espacios de trabajo"]);
  });

  it("neither fetches nor renders anything of the other two pages when there is no active workspace", () => {
    const none = render({ activeWorkspaceId: null });
    expect(none).not.toContain("workspace-credentials");
    expect(none).not.toContain("workspace-connections");
    expect(none).not.toContain("credentials-hint");
    expect(none).not.toContain("no hay cuentas");
    expect(none).not.toMatch(/no hay cuentas|sin cuentas/i);
  });

  it("adds no sync wording, no raw credential key names and no legacy link", () => {
    expectNoLegacyLinks(html);
    expect(html).not.toMatch(/sincroniz/i);
    expect(html).not.toMatch(/[A-Z]{3,}_[A-Z_]{3,}/);
  });

  it("remounts the logo uploader per workspace, and nothing else needs a key", () => {
    const overview = WorkspacesOverview({
      workspaces: WORKSPACES,
      activeWorkspaceId: A,
      busy: false,
      pendingId: null,
      onSelect: () => {},
      onCreate: () => {},
      onUploadLogo: async () => {},
    });
    const keys = collectKeys(overview);
    expect(keys).toEqual([A]);
  });

  it("renders without React warnings on the server", () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const warnings = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      render();
      render({ activeWorkspaceId: B });
      render({ activeWorkspaceId: null });
      expect(errors.mock.calls.map((args) => String(args[0]))).toEqual([]);
      expect(warnings.mock.calls.map((args) => String(args[0]))).toEqual([]);
    } finally {
      errors.mockRestore();
      warnings.mockRestore();
    }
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

  it("keeps the navigation to the other pages, and only the current one is marked", () => {
    const nav = html.slice(html.indexOf("<nav"), html.indexOf("</nav>"));
    expect(count(nav, "<a ")).toBe(3);
    expect(count(nav, 'aria-current="page"')).toBe(1);
    expect(nav).toMatch(/aria-current="page"[^>]*>(?:(?!<\/a>).)*Espacios de trabajo/);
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

  it.each(["credentials", "settings"] as const)("keeps the same bounded states for the %s screen", (screen) => {
    expect(renderToStaticMarkup(<WorkspacesView screen={screen} data={{ status: "unavailable" }} />)).toContain("Reintentar");
    expect(renderToStaticMarkup(<WorkspacesView screen={screen} data={{ status: "unauthenticated" }} />)).toContain('action="/api/auth/logout"');
  });

  it("renders the page from whatever the loader returns", async () => {
    loader.loadWorkspacesPage.mockResolvedValue({ status: "ready", workspaces: WORKSPACES, activeWorkspaceId: B });
    const html = renderToStaticMarkup(await WorkspacesPage());
    expect(html).toMatch(/<h1[^>]*>Marca B<\/h1>/);
    expect(loader.loadWorkspacesPage).toHaveBeenCalledTimes(1);
  });

  it("does not read the URL at all: an OAuth return here is not a notice (it lands on Settings)", async () => {
    loader.loadWorkspacesPage.mockResolvedValue({ status: "ready", workspaces: WORKSPACES, activeWorkspaceId: A });
    expect(WorkspacesPage.length).toBe(0);
    const html = renderToStaticMarkup(await WorkspacesPage());
    expect(html).not.toContain("callback-notice");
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

    it("links Dashboard, Biblioteca, Guiones, Calendario and Settings, in that order, as plain same-tab anchors", () => {
      const links = [...history.matchAll(/<a [^>]*data-slot="legacy-link"[^>]*>(.*?)<\/a>/g)];
      expect(links.map((match) => match[0].match(/href="([^"]+)"/)?.[1])).toEqual(HISTORY_HREFS);
      expect(links.map((match) => match[1].replace(/<[^>]+>/g, ""))).toEqual([
        "Dashboard",
        "Biblioteca",
        "Guiones",
        "Calendario",
        "Settings",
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

    it("sits at the top (after the page header, before the logo and the list) and does not replace any section", () => {
      const order = [
        html.indexOf("Este es tu espacio de trabajo activo."),
        html.indexOf('data-slot="legacy-history"'),
        html.indexOf("workspace-logo-heading"),
        html.indexOf("Tus espacios de trabajo"),
      ];
      expect(order.every((index) => index > -1)).toBe(true);
      expect([...order].sort((a, b) => a - b)).toEqual(order);
      expect(html).toContain("Subir logo");
      expect(html).toContain('type="file"');
      expect(html).toContain('aria-label="Activar Marca B"');
    });

    it("no longer repeats the accounts here: no note, no native list, no credentials, only Settings as an entry", () => {
      expect(html).not.toContain('data-slot="legacy-accounts-note"');
      expect(html).not.toContain("Las cuentas que conectaste antes");
      expect(html).not.toContain("Cuentas anteriores");
      expect(html).not.toContain('data-slot="workspace-connections"');
      expect(html).not.toContain("Cuentas conectadas");
      expect(html).not.toContain('data-slot="workspace-credentials"');
      expect(html).not.toContain("no se copiaron cuentas");
    });

    it("points Settings at /account in the navigation and the shortcuts (not at the native page), the other two stay separate", () => {
      const nav = html.slice(html.indexOf("<nav"), html.indexOf("</nav>"));
      expect([...nav.matchAll(/<a [^>]*href="([^"]+)"/g)].map((match) => match[1])).toEqual(["/workspaces", "/workspaces/credentials", "/account"]);
      const header = html.slice(html.indexOf("<header"), html.indexOf("</header>"));
      expect([...header.matchAll(/<a [^>]*href="([^"]+)"/g)].map((match) => match[1])).toEqual(["/workspaces", "/workspaces/credentials", "/account"]);
      expect(html).not.toContain('href="/workspaces/settings"');
      // Still only one page is the current one.
      expect(count(nav, "aria-current")).toBe(1);
    });

    it("keeps the sidebar, the header and the account menu workspace-scoped: no history link outside the page body but Settings", () => {
      const sidebar = html.slice(html.indexOf("<aside"), html.indexOf("</aside>"));
      const header = html.slice(html.indexOf("<header"), html.indexOf("</header>"));
      for (const href of legacyHrefs.filter((candidate) => candidate !== "/account")) {
        expect(sidebar).not.toContain(`href="${href}"`);
        expect(header).not.toContain(`href="${href}"`);
      }
      const nav = sidebar.slice(sidebar.indexOf("<nav"), sidebar.indexOf("</nav>"));
      expect(count(nav, "<a ")).toBe(3);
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
    });

    it("points Settings at the native page", () => {
      const nav = html.slice(html.indexOf("<nav"), html.indexOf("</nav>"));
      expect(nav).toContain('href="/workspaces/settings"');
      expect(nav).not.toContain('href="/account"');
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
      expect(html).toContain('href="/workspaces/settings"');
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
      // Nothing is active, so Settings is the native page, never /account.
      expect(html).toContain('href="/workspaces/settings"');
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

    const page = async (data: Record<string, unknown>) => {
      loader.loadWorkspacesPage.mockResolvedValue({ status: "ready", workspaces: LINKED, ...data });
      return renderToStaticMarkup(await WorkspacesPage());
    };

    it("renders the access when the loader says the active workspace is the linked one", async () => {
      expect(await page({ activeWorkspaceId: A, legacyWorkspaceId: A })).toContain("Historial de AI Growth");
    });

    it("shows nothing when the loader says another workspace is active", async () => {
      expectNoHistory(await page({ activeWorkspaceId: B }));
      expectNoHistory(await page({ activeWorkspaceId: B, legacyWorkspaceId: A }));
    });
  });
});
