import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  usePathname: () => "/dashboard",
  useRouter: () => ({ prefetch: () => {} }),
}));

vi.mock("@/lib/theme", () => ({
  useTheme: () => ({ theme: "light", toggle: () => {} }),
}));

import { AppShell } from "./app-shell";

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

  it("keeps every navigation link and the logout action", () => {
    const sidebar = sidebarMarkup();

    for (const href of ["/dashboard", "/content", "/calendar", "/scripts", "/audience", "/agents", "/account"]) {
      expect(sidebar).toContain(`href="${href}"`);
    }
    expect(sidebar).toContain("AI Growth");
    expect(sidebar).toContain("Biblioteca");
    expect(sidebar).toContain("Settings");
    expect(sidebar).toContain('action="/api/auth/logout"');
  });

  it("keeps the sidebar open/close control", () => {
    const html = renderToStaticMarkup(
      <AppShell>
        <p>contenido</p>
      </AppShell>,
    );

    expect(html).toContain('aria-label="Ocultar navegación"');
  });
});
