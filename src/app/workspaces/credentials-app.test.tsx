import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const loader = vi.hoisted(() => ({ loadWorkspacesPage: vi.fn() }));

vi.mock("next/navigation", () => ({
  usePathname: () => "/credentials",
  useRouter: () => ({ refresh: () => {}, replace: () => {}, push: () => {}, prefetch: () => {} }),
}));
vi.mock("@/lib/theme", () => ({
  useTheme: () => ({ theme: "light", toggle: () => {} }),
}));
vi.mock("./workspaces-data", () => loader);

import WorkspaceCredentialsPage from "../credentials/page";
import { CredentialsApp } from "./credentials-app";
import { WorkspacesView } from "./workspaces-view";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const LEGACY_HREFS = ["/dashboard", "/content", "/calendar", "/scripts", "/audience", "/agents"];

const WORKSPACES = [
  { id: A, name: "Marca A", logoUrl: null },
  { id: B, name: "Marca B", logoUrl: null },
];

const count = (html: string, needle: string) => html.split(needle).length - 1;
const render = (props: Partial<React.ComponentProps<typeof CredentialsApp>> = {}) =>
  renderToStaticMarkup(<CredentialsApp workspaces={WORKSPACES} activeWorkspaceId={A} {...props} />);

describe("CredentialsApp: the form of the active workspace", () => {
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
    expect(html).toMatch(/<h1[^>]*>Marca A<\/h1>/);
  });

  it("adds «Modelos de OpenRouter» as its own section right after the credentials, loading on its own, with nothing to submit", () => {
    expect(count(html, 'data-slot="workspace-openrouter-models"')).toBe(1);
    expect(html.indexOf('data-slot="workspace-credentials"')).toBeGreaterThan(-1);
    expect(html.indexOf('data-slot="workspace-openrouter-models"')).toBeGreaterThan(html.indexOf('data-slot="workspace-credentials"'));
    expect(html).toMatch(/<h2 id="workspace-openrouter-models-heading"[^>]*>Modelos de OpenRouter<\/h2>/);
    // Not nested: its failure or its loading can never hide or block the credentials.
    const credentialsSection = html.slice(html.indexOf('<section id="workspace-credentials"'), html.indexOf('<section id="workspace-openrouter-models"'));
    expect(credentialsSection).not.toContain("Modelos de OpenRouter");
    expect(credentialsSection).toContain("Cargando credenciales…");
    expect(html).toContain("Cargando modelos…");
    expect(html).not.toContain("<select");
    expect(html).not.toContain('type="search"');
    expect(count(html, "<h1")).toBe(1);
  });

  it("never guesses a status before the API answered: no form, no field, no Guardada / No guardada", () => {
    expect(html).not.toContain('type="password"');
    expect(html).not.toContain("Guardada");
    expect(html).not.toContain("No guardada");
    expect(html).not.toContain(">Reemplazar<");
    expect(html).not.toContain("Reintentar");
  });

  it("is only the credentials: no logo, no accounts, no history, no list of workspaces", () => {
    expect(html).not.toContain('type="file"');
    expect(html).not.toContain("workspace-logo-heading");
    expect(html).not.toContain('data-slot="workspace-connections"');
    expect(html).not.toContain("Cuentas conectadas");
    expect(html).not.toContain("/api/oauth/");
    expect(html).not.toContain("legacy-history");
    expect(html).not.toContain("workspace-list-heading");
    expect(html).not.toContain("Tus espacios de trabajo");
    expect(html).not.toContain("credentials-hint");
  });

  it("marks only Credenciales as the current page, and keeps the other two destinations separate", () => {
    const nav = sidebar.slice(sidebar.indexOf("<nav"), sidebar.indexOf("</nav>"));
    const links = [...nav.matchAll(/<a [^>]*href="([^"]+)"[^>]*>/g)];
    expect(links.map((match) => match[1])).toEqual(["/workspaces", "/credentials", "/workspaces/settings"]);
    expect(count(nav, "aria-current")).toBe(1);
    expect(links[1][0]).toContain('aria-current="page"');
  });

  it("points to Settings from the intro, to connect accounts, with the native page for a native workspace", () => {
    const intro = main.slice(main.indexOf('data-slot="credentials-intro"'));
    expect(intro.slice(0, intro.indexOf("</p>"))).toMatch(/Para conectar cuentas con ellas, andá a <a [^>]*href="\/workspaces\/settings"[^>]*>Settings<\/a>\./);
  });

  it("points that same link at /account when the active workspace is the one that owns the history", () => {
    const linked = render({ legacyWorkspaceId: A });
    const intro = linked.slice(linked.indexOf('data-slot="credentials-intro"'));
    expect(intro.slice(0, intro.indexOf("</p>"))).toMatch(/<a [^>]*href="\/account"[^>]*>Settings<\/a>/);
    // Credentials of that workspace are still its own: the form is there.
    expect(count(linked, 'data-slot="workspace-credentials"')).toBe(1);
    // …and none of the history access is, which belongs to the overview.
    expect(linked).not.toContain("legacy-history");
  });

  it("keeps the account menu, the switchers and the sidebar structure", () => {
    expect(count(html, 'data-slot="account-menu-trigger"')).toBe(2);
    expect(count(html, 'data-slot="workspace-switcher"')).toBe(2);
    expect(count(html, "<aside")).toBe(1);
    expect(count(html, "<main")).toBe(1);
  });

  it("adds no legacy link, no sync wording and no raw credential key names", () => {
    for (const href of LEGACY_HREFS) expect(html).not.toContain(`href="${href}"`);
    expect(html).not.toContain('href="/account"');
    expect(html).not.toMatch(/sincroniz/i);
    expect(html).not.toMatch(/[A-Z]{3,}_[A-Z_]{3,}/);
  });

  it("renders without React warnings on the server, for either workspace", () => {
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

describe("CredentialsApp: no active workspace", () => {
  const none = render({ activeWorkspaceId: null });

  it("asks to choose or create one instead of showing a form, and explains why", () => {
    expect(none).toMatch(/<h1[^>]*>Elegí un espacio de trabajo<\/h1>/);
    expect(count(none, 'data-slot="credentials-hint"')).toBe(1);
    expect(none).toContain("Las credenciales se cargan dentro de cada espacio de trabajo. Entrá a uno de la lista, o creá uno nuevo");
    expect(none).not.toContain("workspace-credentials");
    expect(none).not.toContain("Cargando credenciales");
    expect(none).not.toContain('type="password"');
    // The models belong to a workspace too: no section, no form, no request without one.
    expect(none).not.toContain("workspace-openrouter-models");
    expect(none).not.toContain("Modelos de OpenRouter");
    expect(none).not.toContain("Cargando modelos");
    expect(none).not.toContain("<select");
  });

  it("offers the same picker as the other pages: «Entrar» on each, and the way to create one", () => {
    expect(none).toContain('aria-label="Entrar a Marca A"');
    expect(none).toContain('aria-label="Entrar a Marca B"');
    expect(none).toContain("Nuevo espacio de trabajo");
    expect(none).not.toContain(">Activo</span>");
    expect(count(none, 'data-slot="workspace-switcher"')).toBe(2);
  });

  it("selects nothing by itself: nothing is active and nothing is created", () => {
    expect(none).toContain('aria-label="Elegí un espacio de trabajo"');
    expect(none).not.toContain('role="dialog"');
  });
});

describe("CredentialsApp: first workspace", () => {
  const first = render({ workspaces: [], activeWorkspaceId: null });

  it("shows the onboarding with the explanation, no navigation, no form", () => {
    expect(first).toContain("Creá tu espacio de trabajo");
    expect(count(first, 'data-slot="credentials-hint"')).toBe(1);
    expect(first).toContain("«Credenciales» y en «Settings»");
    expect(first).not.toContain("workspace-credentials");
    expect(first).not.toContain("workspace-openrouter-models");
    expect(first).not.toContain("<aside");
    expect(first).not.toContain("<nav");
    expect(count(first, "<input")).toBe(1);
    expect(count(first, "<h1")).toBe(1);
  });
});

describe("the credentials page", () => {
  it("renders from the loader, and mounts the screen only for the credentials route", async () => {
    loader.loadWorkspacesPage.mockResolvedValue({ status: "ready", workspaces: WORKSPACES, activeWorkspaceId: B });
    const html = renderToStaticMarkup(await WorkspaceCredentialsPage());
    expect(html).toMatch(/<h1[^>]*>Marca B<\/h1>/);
    expect(count(html, 'data-slot="workspace-credentials"')).toBe(1);
    expect(count(html, 'data-slot="workspace-openrouter-models"')).toBe(1);
    expect(loader.loadWorkspacesPage).toHaveBeenCalled();
    expect(WorkspaceCredentialsPage.length).toBe(0);
  });

  it("is the screen that WorkspacesView picks for `credentials`, and nothing else", () => {
    const data = { status: "ready" as const, workspaces: WORKSPACES, activeWorkspaceId: A };
    const credentials = renderToStaticMarkup(<WorkspacesView data={data} screen="credentials" />);
    const overview = renderToStaticMarkup(<WorkspacesView data={data} />);
    expect(credentials).toContain('data-slot="workspace-credentials"');
    expect(credentials).toContain('data-slot="workspace-openrouter-models"');
    expect(overview).not.toContain('data-slot="workspace-credentials"');
    expect(overview).not.toContain('data-slot="workspace-openrouter-models"');
  });

  it("keeps the bounded error states", async () => {
    loader.loadWorkspacesPage.mockResolvedValue({ status: "unavailable" });
    expect(renderToStaticMarkup(await WorkspaceCredentialsPage())).toContain("No pudimos cargar tus espacios de trabajo");
    loader.loadWorkspacesPage.mockResolvedValue({ status: "unauthenticated" });
    expect(renderToStaticMarkup(await WorkspaceCredentialsPage())).toContain("No pudimos verificar tu sesión");
  });
});
