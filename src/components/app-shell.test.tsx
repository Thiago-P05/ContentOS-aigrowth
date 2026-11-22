import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const nav = vi.hoisted(() => ({ pathname: "/dashboard", prefetch: undefined as unknown as (href: string) => void }));

vi.mock("next/navigation", () => ({
  usePathname: () => nav.pathname,
  useRouter: () => ({ prefetch: (href: string) => nav.prefetch(href) }),
}));

vi.mock("@/lib/theme", () => ({
  useTheme: () => ({ theme: "light", toggle: () => {} }),
}));

// Server rendering skips effects. Running them inline lets the tests observe what AppShell prefetches.
vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  useEffect: (effect: () => void) => {
    effect();
  },
}));

import { CREDENTIALS_HREF } from "@/app/workspaces/credentials-model";
import { AppShell, CREDENTIALS_LINK_HREF, isWorkspaceFlowPath } from "./app-shell";

const LEGACY_HREFS = ["/dashboard", "/content", "/calendar", "/scripts", "/audience", "/agents", "/account"];

beforeEach(() => {
  nav.pathname = "/dashboard";
  nav.prefetch = vi.fn();
  // The inline-effect mock above also runs the profile load; keep it off the network and pending.
  vi.stubGlobal("fetch", vi.fn(() => new Promise(() => {})));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function sidebarMarkup() {
  const html = renderToStaticMarkup(
    <AppShell>
      <p>contenido</p>
    </AppShell>,
  );
  const start = html.indexOf("<aside");
  const end = html.indexOf("</aside>");
  expect(start).toBeGreaterThanOrEqual(0);
  return html.slice(start, end + "</aside>".length);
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
    const html = renderToStaticMarkup(
      <AppShell>
        <p>contenido</p>
      </AppShell>,
    );
    const header = html.slice(html.indexOf("<header"), html.indexOf("</header>"));

    expect(header).toContain('data-compact="true"');
    expect(header).toContain("lg:hidden");
    expect(html.split('data-slot="account-menu-trigger"').length - 1).toBe(2);
  });

  it("keeps the sidebar open/close control", () => {
    const html = renderToStaticMarkup(
      <AppShell>
        <p>contenido</p>
      </AppShell>,
    );

    expect(html).toContain('aria-label="Ocultar navegación"');
  });

  it("keeps prefetching the legacy sections", () => {
    renderToStaticMarkup(
      <AppShell>
        <p>contenido</p>
      </AppShell>,
    );

    expect(nav.prefetch).toHaveBeenCalledTimes(LEGACY_HREFS.length);
    for (const href of LEGACY_HREFS) expect(nav.prefetch).toHaveBeenCalledWith(href);
  });
});

describe("AppShell credentials entry (legacy owner)", () => {
  const shell = () =>
    renderToStaticMarkup(
      <AppShell>
        <p>contenido</p>
      </AppShell>,
    );
  const tagOf = (html: string, slot: string) => html.match(new RegExp(`<a [^>]*data-slot="${slot}"[^>]*>`))?.[0] ?? "";

  it("points at the credentials heading of /workspaces, the same anchor the workspace page exposes", () => {
    expect(CREDENTIALS_LINK_HREF).toBe(`/workspaces${CREDENTIALS_HREF}`);
    expect(CREDENTIALS_LINK_HREF).toBe("/workspaces#workspace-credentials-heading");
  });

  it("adds a visible «Credenciales» item to the desktop sidebar, ahead of Settings, as a plain anchor", () => {
    const sidebar = sidebarMarkup();
    const tag = tagOf(sidebar, "legacy-credentials-link");
    expect(tag).toContain(`href="${CREDENTIALS_LINK_HREF}"`);
    expect(sidebar).toMatch(/data-slot="legacy-credentials-link"[^>]*>.*?<span>Credenciales<\/span><\/a>/);
    expect(sidebar.indexOf("legacy-credentials-link")).toBeLessThan(sidebar.indexOf('href="/account"'));
    expect(sidebar.indexOf("System")).toBeLessThan(sidebar.indexOf("legacy-credentials-link"));
    // The icon is decoration: the visible label is the accessible name.
    expect(sidebar.slice(sidebar.indexOf("legacy-credentials-link"))).toMatch(/^[^]*?<svg[^>]*aria-hidden="true"/);
  });

  it("gives small screens a labelled link in the header, which only exists below lg", () => {
    const html = shell();
    const header = html.slice(html.indexOf("<header"), html.indexOf("</header>"));
    const tag = tagOf(header, "legacy-credentials-mobile-link");
    expect(tag).toContain(`href="${CREDENTIALS_LINK_HREF}"`);
    expect(header).toMatch(/data-slot="legacy-credentials-mobile-link"[^>]*>.*?Credenciales<\/a>/);
    // Button asChild puts its classes on the anchor itself.
    expect(tag).toContain("lg:hidden");
    expect(tag).toContain("h-10");
    // Before the theme toggle and the account menu, so it is the first thing in the header.
    expect(header.indexOf("legacy-credentials-mobile-link")).toBeLessThan(header.indexOf('aria-label="Cambiar a modo'));
    expect(header.indexOf("legacy-credentials-mobile-link")).toBeLessThan(header.indexOf('data-slot="account-menu-trigger"'));
  });

  it("does not turn the mobile bottom bar into eight tabs", () => {
    const html = shell();
    const bottom = html.slice(html.lastIndexOf('<nav class="fixed'));
    expect(bottom).toContain("grid-cols-7");
    expect(bottom).not.toContain("Credenciales");
    expect(bottom).not.toContain("/workspaces");
    expect(bottom.split("<a ").length - 1).toBe(LEGACY_HREFS.length);
  });

  it("never prefetches the workspace flow from the legacy dashboard", () => {
    shell();
    expect(nav.prefetch).not.toHaveBeenCalledWith(CREDENTIALS_LINK_HREF);
    expect(nav.prefetch).not.toHaveBeenCalledWith("/workspaces");
  });

  it("is not active on any legacy page and not offered inside the workspace flow", () => {
    expect(sidebarMarkup()).not.toMatch(/data-slot="legacy-credentials-link"[^>]*aria-current/);
    nav.pathname = "/workspaces";
    const html = shell();
    expect(html).not.toContain("legacy-credentials");
    expect(html).toBe("<p>contenido</p>");
  });

  it("keeps the account menu entry points next to it", () => {
    const html = shell();
    expect(html.split('data-slot="account-menu-trigger"').length - 1).toBe(2);
    expect(html).toContain('aria-label="Cambiar a modo oscuro"');
  });
});

describe("AppShell login", () => {
  it("keeps wrapping /login in its bare main", () => {
    nav.pathname = "/login";
    const html = renderToStaticMarkup(
      <AppShell>
        <p>contenido</p>
      </AppShell>,
    );

    expect(html).toBe('<main class="min-h-screen bg-background"><p>contenido</p></main>');
  });
});

describe("AppShell in the workspace flow", () => {
  it.each(["/workspaces", "/workspaces/anything"])("renders only the page for %s: no second shell", (pathname) => {
    nav.pathname = pathname;
    const html = renderToStaticMarkup(
      <AppShell>
        <p>contenido</p>
      </AppShell>,
    );

    expect(html).toBe("<p>contenido</p>");
  });

  it("exposes no legacy link, brand or control there", () => {
    nav.pathname = "/workspaces";
    const html = renderToStaticMarkup(
      <AppShell>
        <p>contenido</p>
      </AppShell>,
    );

    for (const href of LEGACY_HREFS) expect(html).not.toContain(`href="${href}"`);
    expect(html).not.toContain("<aside");
    expect(html).not.toContain("AI Growth");
  });

  it("does not prefetch legacy pages for a workspace session", () => {
    nav.pathname = "/workspaces";
    renderToStaticMarkup(
      <AppShell>
        <p>contenido</p>
      </AppShell>,
    );

    expect(nav.prefetch).not.toHaveBeenCalled();
  });

  it.each(["/workspaces-old", "/workspacesx/y", "/api/workspaces"])("treats %s as legacy chrome", (pathname) => {
    nav.pathname = pathname;
    const html = renderToStaticMarkup(
      <AppShell>
        <p>contenido</p>
      </AppShell>,
    );

    expect(html).toContain("<aside");
    expect(isWorkspaceFlowPath(pathname)).toBe(false);
  });

  it("matches /workspaces and its children only", () => {
    expect(isWorkspaceFlowPath("/workspaces")).toBe(true);
    expect(isWorkspaceFlowPath("/workspaces/abc")).toBe(true);
    expect(isWorkspaceFlowPath("/")).toBe(false);
    expect(isWorkspaceFlowPath("/login")).toBe(false);
  });
});
