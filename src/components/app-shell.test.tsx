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

import { AppShell, isWorkspaceFlowPath } from "./app-shell";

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
