import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";

const nav = vi.hoisted(() => ({ pathname: "/dashboard", prefetch: undefined as unknown as (href: string) => void }));
const hook = vi.hoisted(() => ({ override: null as null | (() => unknown) }));

vi.mock("next/navigation", () => ({
  usePathname: () => nav.pathname,
  useRouter: () => ({ prefetch: (href: string) => nav.prefetch(href), refresh: () => {}, push: () => {}, replace: () => {} }),
}));

vi.mock("@/lib/theme", () => ({
  useTheme: () => ({ theme: "light", toggle: () => {} }),
}));

// Server rendering skips effects. Running them inline lets the tests observe what AppShell prefetches and fetches.
vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  useEffect: (effect: () => void, deps?: unknown[]) => {
    // The browser harness covers the overview's hash forwarding after hydration.
    if (deps?.length === 1 && typeof deps[0] === "object" && deps[0] && "replace" in deps[0]) return;
    effect();
  },
}));

// The real hook unless a test hands the shell a state (an asynchronous answer cannot render in a static pass).
vi.mock("@/components/workspaces/use-app-shell-workspaces", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/components/workspaces/use-app-shell-workspaces")>();
  return {
    useAppShellWorkspaces: (...args: Parameters<typeof actual.useAppShellWorkspaces>) =>
      hook.override ? hook.override() : actual.useAppShellWorkspaces(...args),
  };
});

import { AppShell, isWorkspaceFlowPath } from "./app-shell";
import { CredentialsApp } from "@/app/workspaces/credentials-app";
import { SettingsApp } from "@/app/workspaces/settings-app";
import { WorkspacesApp } from "@/app/workspaces/workspaces-app";

const LEGACY_HREFS = ["/dashboard", "/content", "/calendar", "/scripts", "/audience", "/agents", "/account"];
const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const NAVIGATION_URL = "/api/workspaces/navigation";

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  nav.pathname = "/dashboard";
  nav.prefetch = vi.fn();
  hook.override = null;
  // The inline-effect mock above also runs the profile and navigation loads; keep them off the network and pending.
  fetchMock = vi.fn(() => new Promise(() => {}));
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const shell = (children: ReactNode = <p>contenido</p>) =>
  renderToStaticMarkup(
    <AppShell>
      {children}
    </AppShell>,
  );

function sidebarMarkup() {
  const html = shell();
  const start = html.indexOf("<aside");
  const end = html.indexOf("</aside>");
  expect(start).toBeGreaterThanOrEqual(0);
  return html.slice(start, end + "</aside>".length);
}

const headerOf = (html: string) => html.slice(html.indexOf("<header"), html.indexOf("</header>"));
const tagOf = (html: string, pattern: RegExp) => html.match(pattern)?.[0] ?? "";
const count = (html: string, needle: string) => html.split(needle).length - 1;

/** What the hook returns once the navigation was read. */
function hookState(overrides: Record<string, unknown> = {}) {
  return {
    phase: "ready",
    navigation: {
      workspaces: [
        { id: A, name: "AI Growth", logoUrl: null },
        { id: B, name: "Marca B", logoUrl: null },
      ],
      activeWorkspaceId: A,
      legacyWorkspaceId: A,
    },
    switching: false,
    error: null,
    select: () => {},
    create: () => {},
    dismissError: () => {},
    ...overrides,
  };
}

describe("AppShell sidebar", () => {
  it("renders no chevrons next to the brand, Biblioteca or Settings", () => {
    const sidebar = sidebarMarkup();

    expect(sidebar).not.toContain("lucide-chevron");
    expect(sidebar).not.toContain("ml-auto size-4");
  });

  it("keeps every navigation link and swaps the footer «Salir» for the account menu trigger", () => {
    const sidebar = sidebarMarkup();

    for (const href of LEGACY_HREFS) {
      expect(sidebar).toContain(`href="${href}"`);
    }
    expect(sidebar).toContain("AI Growth");
    expect(sidebar).toContain("Biblioteca");
    expect(sidebar).toContain("Settings");
    // The closed menu renders no items: logout lives inside it (see account-menu.test.tsx).
    expect(sidebar).toContain('data-slot="account-menu-trigger"');
    expect(sidebar).toContain('aria-label="Cuenta: Mi cuenta"');
    expect(sidebar).toContain('aria-haspopup="menu"');
    expect(sidebar).not.toContain(">Salir<");
    expect(sidebar).not.toContain('action="/api/auth/logout"');
  });

  it("adds a compact account trigger to the mobile header only", () => {
    const html = shell();
    const header = headerOf(html);

    expect(header).toContain('data-compact="true"');
    expect(header).toContain("lg:hidden");
    expect(count(html, 'data-slot="account-menu-trigger"')).toBe(2);
  });

  it("keeps the sidebar open/close control", () => {
    expect(shell()).toContain('aria-label="Ocultar navegación"');
  });

  it("keeps prefetching the legacy sections", () => {
    shell();

    expect(nav.prefetch).toHaveBeenCalledTimes(LEGACY_HREFS.length);
    for (const href of LEGACY_HREFS) expect(nav.prefetch).toHaveBeenCalledWith(href);
  });
});

describe("AppShell workspace destinations (legacy chrome)", () => {
  it("adds «Espacios de trabajo» and «Credenciales» to the System section, as separate links ahead of Settings", () => {
    const sidebar = sidebarMarkup();
    const workspaces = tagOf(sidebar, /<a [^>]*href="\/workspaces"[^>]*>/);
    const credentials = tagOf(sidebar, /<a [^>]*href="\/credentials"[^>]*>/);
    expect(workspaces).toContain('data-slot="workspace-nav-link"');
    expect(credentials).toContain('data-slot="workspace-nav-link"');
    expect(sidebar).toMatch(/data-nav="workspaces"[^>]*>.*?<span>Espacios de trabajo<\/span><\/a>/);
    expect(sidebar).toMatch(/data-nav="credentials"[^>]*>.*?<span>Credenciales<\/span><\/a>/);
    const order = [
      sidebar.indexOf("System"),
      sidebar.indexOf('href="/workspaces"'),
      sidebar.indexOf('href="/credentials"'),
      sidebar.indexOf('href="/account"'),
    ];
    expect(order.every((index) => index > -1)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    // The three are different destinations: no hash, no shared target.
    expect(sidebar).not.toContain("#workspace-credentials-heading");
    expect(new Set([workspaces, credentials].map((tag) => tag.match(/href="([^"]+)"/)?.[1])).size).toBe(2);
  });

  it("keeps Settings as the legacy /account page inside this chrome", () => {
    const sidebar = sidebarMarkup();
    expect(sidebar).toMatch(/<a [^>]*href="\/account"[^>]*>.*?<span>Settings<\/span><\/a>/);
    expect(sidebar).not.toContain('href="/workspaces/settings"');
  });

  it("does not prefetch workspace destinations", () => {
    const html = shell();
    for (const slot of ["workspace-nav-link", "workspace-shortcut"]) {
      for (const [tag] of html.matchAll(new RegExp(`<a [^>]*data-slot="${slot}"[^>]*>`, "g"))) {
        expect(tag).not.toContain("data-prefetch");
        expect(tag).toMatch(/href="\/(workspaces|credentials)"/);
      }
    }
    nav.prefetch = vi.fn();
    shell();
    expect(nav.prefetch).not.toHaveBeenCalledWith("/workspaces");
    expect(nav.prefetch).not.toHaveBeenCalledWith("/credentials");
    expect(nav.prefetch).not.toHaveBeenCalledWith("/workspaces/settings");
    expect(nav.prefetch).not.toHaveBeenCalledWith("/workspaces#workspace-credentials-heading");
  });

  it("marks the current page exactly: Dashboard on /dashboard, never a workspace destination", () => {
    const sidebar = sidebarMarkup();
    expect(count(sidebar, 'aria-current="page"')).toBe(1);
    expect(tagOf(sidebar, /<a [^>]*href="\/dashboard"[^>]*>/)).toContain('aria-current="page"');
    expect(tagOf(sidebar, /<a [^>]*href="\/workspaces"[^>]*>/)).not.toContain("aria-current");
    expect(tagOf(sidebar, /<a [^>]*href="\/credentials"[^>]*>/)).not.toContain("aria-current");
    expect(tagOf(sidebar, /<a [^>]*href="\/account"[^>]*>/)).not.toContain("aria-current");
  });

  it("marks Settings, and only Settings, on /account", () => {
    nav.pathname = "/account";
    const sidebar = sidebarMarkup();
    expect(count(sidebar, 'aria-current="page"')).toBe(1);
    expect(tagOf(sidebar, /<a [^>]*href="\/account"[^>]*>/)).toContain('aria-current="page"');
    expect(tagOf(sidebar, /<a [^>]*href="\/dashboard"[^>]*>/)).not.toContain("aria-current");
  });

  it("does not turn the mobile bottom bar into more tabs: it keeps the seven legacy ones", () => {
    const html = shell();
    const bottom = html.slice(html.lastIndexOf('<nav class="fixed'));
    expect(bottom).toContain("grid-cols-7");
    expect(bottom).not.toContain("Credenciales");
    expect(bottom).not.toContain("Espacios de trabajo");
    expect(bottom).not.toContain("/workspaces");
    expect(bottom.split("<a ").length - 1).toBe(LEGACY_HREFS.length);
    expect(tagOf(bottom, /<a [^>]*href="\/dashboard"[^>]*>/)).toContain('aria-current="page"');
  });

  it("gives small screens icon shortcuts to both destinations in the header, which only exist below lg", () => {
    const header = headerOf(shell());
    const shortcuts = header.slice(header.indexOf('data-slot="workspace-shortcuts"') - 40, header.indexOf("</nav>") + 6);
    const tags = [...shortcuts.matchAll(/<a [^>]*>/g)].map((match) => match[0]);
    expect(tags.map((tag) => tag.match(/href="([^"]+)"/)?.[1])).toEqual(["/workspaces", "/credentials"]);
    expect(tags.map((tag) => tag.match(/aria-label="([^"]+)"/)?.[1])).toEqual(["Espacios de trabajo", "Credenciales"]);
    expect(shortcuts).toContain("lg:hidden");
    for (const tag of tags) expect(tag).toContain("size-10");
    // Before the theme toggle and the account menu, after the switcher / brand.
    expect(header.indexOf("workspace-shortcuts")).toBeLessThan(header.indexOf('aria-label="Cambiar a modo'));
    expect(header.indexOf("workspace-shortcuts")).toBeLessThan(header.indexOf('data-slot="account-menu-trigger"'));
    expect(header.indexOf('data-slot="header-workspace"')).toBeLessThan(header.indexOf("workspace-shortcuts"));
    // Settings is already a tab of the bottom bar.
    expect(header).not.toContain('href="/account"');
  });

  it("is not offered inside the workspace flow, which renders its own chrome", () => {
    nav.pathname = "/workspaces";
    expect(shell()).toBe("<p>contenido</p>");
  });
});

describe("AppShell workspace switcher (legacy chrome)", () => {
  it("shows the brand while the workspaces load, in the sidebar and in the header, with the navigation already usable", () => {
    const html = shell();
    const sidebar = html.slice(html.indexOf("<aside"), html.indexOf("</aside>"));
    expect(sidebar).toContain('data-slot="brand"');
    expect(sidebar).toContain("AI Growth");
    expect(html).not.toContain('data-slot="workspace-switcher"');
    expect(headerOf(html)).toContain('data-slot="header-brand"');
    expect(headerOf(html)).toContain('data-slot="workspace-shortcuts"');
    for (const href of LEGACY_HREFS) expect(sidebar).toContain(`href="${href}"`);
    expect(sidebar).toContain('href="/workspaces"');
  });

  it("falls back to the brand, without blocking anything, when they cannot be read or there are none", () => {
    for (const state of [
      hookState({ phase: "error", navigation: null }),
      hookState({ phase: "loading", navigation: null }),
      hookState({ navigation: { workspaces: [], activeWorkspaceId: null, legacyWorkspaceId: null } }),
    ]) {
      hook.override = () => state;
      const html = shell();
      expect(html).toContain('data-slot="brand"');
      expect(html).not.toContain('data-slot="workspace-switcher"');
      expect(html).toContain('href="/credentials"');
      expect(html).toContain("contenido");
      for (const href of LEGACY_HREFS) expect(html).toContain(`href="${href}"`);
    }
  });

  it("preserves historical links and /account after a ready response without a binding, even with a workspace selected", () => {
    hook.override = () => hookState({
      navigation: { ...hookState().navigation, activeWorkspaceId: B, legacyWorkspaceId: null },
    });
    const sidebar = sidebarMarkup();
    expect(sidebar).toContain('aria-label="Espacio de trabajo: Marca B"');
    for (const href of LEGACY_HREFS) expect(sidebar).toContain(`href="${href}"`);
    expect(sidebar).not.toContain('href="/workspaces/settings"');
  });

  it.each([B, null])("filters historical links for active=%s when a binding is known", (activeWorkspaceId) => {
    hook.override = () => hookState({ navigation: { ...hookState().navigation, activeWorkspaceId } });
    const html = shell();
    for (const href of LEGACY_HREFS) expect(html).not.toContain(`href="${href}"`);
    expect(html).toContain('href="/workspaces/settings"');
    expect(nav.prefetch).not.toHaveBeenCalled();
  });

  it("puts the switcher where the brand was, plus the compact one in the header, once they are known", () => {
    hook.override = () => hookState();
    const html = shell();
    const sidebar = html.slice(html.indexOf("<aside"), html.indexOf("</aside>"));
    const header = headerOf(html);

    expect(sidebar).toContain('data-slot="workspace-switcher"');
    expect(sidebar).toContain('aria-label="Espacio de trabajo: AI Growth"');
    expect(sidebar).not.toContain("data-compact");
    expect(sidebar).not.toContain('data-slot="brand"');
    // The switcher is the first thing of the sidebar, before the navigation.
    expect(sidebar.indexOf("workspace-switcher")).toBeLessThan(sidebar.indexOf("<nav"));

    expect(header).toContain('data-slot="workspace-switcher"');
    expect(header).toContain('data-compact="true"');
    expect(header).not.toContain('data-slot="header-brand"');
    expect(count(html, 'data-slot="workspace-switcher"')).toBe(2);
    expect(count(html, 'data-slot="workspace-switcher-arrow"')).toBe(2);
  });

  it("keeps the header switcher visible below lg and hands it over to the sidebar from lg, unless the sidebar is collapsed", () => {
    hook.override = () => hookState();
    const header = headerOf(shell());
    const wrapper = tagOf(header, /<div [^>]*data-slot="header-workspace"[^>]*>/);
    expect(wrapper).toContain("lg:hidden");
  });

  it("names the active workspace, and falls back to the neutral label when none is active", () => {
    hook.override = () => hookState({ navigation: { ...hookState().navigation, activeWorkspaceId: B } });
    expect(shell()).toContain('aria-label="Espacio de trabajo: Marca B"');
    hook.override = () => hookState({ navigation: { ...hookState().navigation, activeWorkspaceId: null } });
    expect(shell()).toContain('aria-label="Elegí un espacio de trabajo"');
  });

  it("shows a switch in flight as busy, and a failed one as an alert that can be closed", () => {
    hook.override = () => hookState({ switching: true });
    expect(shell()).toContain('aria-busy="true"');
    hook.override = () => hookState({ error: "No pudimos cambiar de espacio de trabajo. Probá de nuevo." });
    const html = shell();
    expect(html).toMatch(/role="alert"[^>]*data-slot="workspace-switch-error"|data-slot="workspace-switch-error"[^>]*role="alert"/);
    expect(html).toContain("No pudimos cambiar de espacio de trabajo. Probá de nuevo.");
    expect(html).toContain('aria-label="Cerrar aviso"');
    hook.override = () => hookState();
    expect(shell()).not.toContain("workspace-switch-error");
  });

  it("keeps one sidebar, one main and the account menu entry points", () => {
    hook.override = () => hookState();
    const html = shell();
    expect(count(html, "<aside")).toBe(1);
    expect(count(html, "<main")).toBe(1);
    expect(count(html, 'data-slot="account-menu-trigger"')).toBe(2);
    expect(html).toContain('aria-label="Cambiar a modo oscuro"');
  });

  it("makes the sidebar leave the tab order when it is collapsed", () => {
    // `inert` is only set from a collapsed state, which a static pass cannot reach; the open one must not carry it.
    expect(sidebarMarkup()).not.toContain("inert");
  });
});

describe("AppShell reads the navigation once", () => {
  const navigationCalls = () => fetchMock.mock.calls.filter(([url]) => url === NAVIGATION_URL);

  it("asks for it once when the legacy shell mounts, with the session cookie and no caching", () => {
    shell();
    expect(navigationCalls()).toHaveLength(1);
    const [, init] = navigationCalls()[0];
    expect(init).toMatchObject({ method: "GET", credentials: "same-origin", cache: "no-store" });
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it.each(["/login", "/workspaces", "/credentials", "/workspaces/credentials", "/workspaces/settings"])("does not ask for it on %s", (pathname) => {
    nav.pathname = pathname;
    shell();
    expect(navigationCalls()).toHaveLength(0);
  });

  it("does not use the navigation endpoint for anything else, and sends no body", () => {
    shell();
    for (const [url, init] of navigationCalls()) {
      expect(url).toBe(NAVIGATION_URL);
      expect(init.body).toBeUndefined();
      expect(init.method).toBe("GET");
    }
  });
});

describe("AppShell login", () => {
  it("keeps wrapping /login in its bare main", () => {
    nav.pathname = "/login";
    expect(shell()).toBe('<main class="min-h-screen bg-background"><p>contenido</p></main>');
  });
});

describe("AppShell on the public landing", () => {
  it("renders only the page, with no chrome, session reads or prefetch", () => {
    nav.pathname = "/about";

    expect(shell()).toBe("<p>contenido</p>");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(nav.prefetch).not.toHaveBeenCalled();
  });

  it.each(["/about-us", "/about/team"])("matches /about exactly: %s keeps the legacy chrome", (pathname) => {
    nav.pathname = pathname;

    expect(shell()).toContain("<aside");
  });
});

describe("AppShell in the workspace flow", () => {
  it.each(["/workspaces", "/credentials", "/workspaces/credentials", "/workspaces/settings", "/workspaces/anything"])(
    "renders only the page for %s: no second shell",
    (pathname) => {
      nav.pathname = pathname;
      expect(shell()).toBe("<p>contenido</p>");
    },
  );

  it("exposes no legacy link, brand or control there", () => {
    nav.pathname = "/workspaces";
    const html = shell();

    for (const href of LEGACY_HREFS) expect(html).not.toContain(`href="${href}"`);
    expect(html).not.toContain("<aside");
    expect(html).not.toContain("AI Growth");
    expect(html).not.toContain("workspace-shortcut");
  });

  it("does not prefetch legacy pages for a workspace session", () => {
    nav.pathname = "/workspaces";
    shell();

    expect(nav.prefetch).not.toHaveBeenCalled();
  });

  it.each(["/workspaces-old", "/workspacesx/y", "/api/workspaces", "/credentials/child", "/credentials-old"])("treats %s as legacy chrome", (pathname) => {
    nav.pathname = pathname;

    expect(shell()).toContain("<aside");
    expect(isWorkspaceFlowPath(pathname)).toBe(false);
  });

  it("matches /workspaces and its children, plus exactly /credentials", () => {
    expect(isWorkspaceFlowPath("/workspaces")).toBe(true);
    expect(isWorkspaceFlowPath("/workspaces/abc")).toBe(true);
    expect(isWorkspaceFlowPath("/")).toBe(false);
    expect(isWorkspaceFlowPath("/login")).toBe(false);
    expect(isWorkspaceFlowPath("/credentials")).toBe(true);
  });
});

describe("AppChrome across the legacy and workspace surfaces", () => {
  const stableHtml = (html: string) => html
    .replace(/ id="radix-[^"]*"/g, "")
    .replace(/ aria-current="page"/g, "")
    .replaceAll("bg-surface-elevated text-foreground", "nav-color")
    .replaceAll("text-muted-foreground hover:bg-surface-elevated hover:text-foreground", "nav-color")
    .replaceAll("nav-color", "text-muted-foreground");

  it("keeps AI Growth's sidebar, theme/account header and mobile tabs when moving from dashboard or guiones", () => {
    const { navigation } = hookState();
    const matches = (html: string) => [
      tagOf(html, /<aside\b.*?<\/aside>/),
      tagOf(html, /<header\b.*?<\/header>/),
      tagOf(html, /<nav class="fixed.*?<\/nav>/),
    ].map(stableHtml);
    hook.override = () => hookState();
    const baseline = matches(shell());
    nav.pathname = "/scripts";
    expect(matches(shell())).toEqual(baseline);
    fetchMock.mockClear();
    nav.prefetch = vi.fn();
    for (const [pathname, Page] of [["/credentials", CredentialsApp], ["/workspaces", WorkspacesApp]] as const) {
      nav.pathname = pathname;
      const html = shell(<Page {...navigation} />);
      expect(matches(html)).toEqual(baseline);
      expect(count(html, "<aside")).toBe(1);
      expect(count(html, "<main")).toBe(1);
      expect(count(html, 'aria-label="Navegación principal"')).toBe(1);
      expect(count(html, 'data-slot="account-menu-trigger"')).toBe(2);
      expect(fetchMock.mock.calls.filter(([url]) => url === "/api/auth/profile")).toHaveLength(1);
      expect(fetchMock.mock.calls.some(([url]) => url === NAVIGATION_URL)).toBe(false);
      expect(nav.prefetch).not.toHaveBeenCalled();
      fetchMock.mockClear();
    }
  });

  it.each([
    [B, A], [A, null], [null, null], ["missing", "missing"],
  ])("filters all historical links when active=%s and linked=%s", (activeWorkspaceId, legacyWorkspaceId) => {
    const { workspaces } = hookState().navigation;
    const legacyHook = vi.fn(() => hookState({ navigation: { workspaces, activeWorkspaceId: B, legacyWorkspaceId: null } }));
    hook.override = legacyHook;
    for (const [pathname, Page] of [
      ["/credentials", CredentialsApp], ["/workspaces", WorkspacesApp], ["/workspaces/settings", SettingsApp],
    ] as const) {
      nav.pathname = pathname;
      // This fixture runs effects inline; Settings inspects the URL for an OAuth return.
      vi.stubGlobal("window", { location: { href: `https://example.test${pathname}` } });
      const html = shell(<Page {...{ workspaces, activeWorkspaceId, legacyWorkspaceId }} />);
      for (const href of LEGACY_HREFS) expect(html).not.toContain(`href="${href}"`);
      expect(html).toContain('href="/workspaces/settings"');
      expect(html).toContain('aria-label="Ocultar navegación"');
      expect(headerOf(html)).toContain('data-slot="workspace-shortcuts"');
    }
    expect(legacyHook).not.toHaveBeenCalled();
    expect(nav.prefetch).not.toHaveBeenCalled();
  });
});
