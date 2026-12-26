import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { parseConnectionsPayload, type ConnectionsPayload } from "./connections-model";
import { ConnectionsView, type ConnectionsViewProps } from "./connections-view";

const WS_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const WS_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const id = (n: number) => `${String(n).repeat(8)}-${String(n).repeat(4)}-4${String(n).repeat(3)}-8${String(n).repeat(3)}-${String(n).repeat(12)}`;

const noop = () => {};
const payload = (connections: unknown[], providers = { instagram: true, tiktok: true, youtube: true }): ConnectionsPayload =>
  parseConnectionsPayload({ connections, providers })!;
const account = (n: number, extra: Record<string, unknown> = {}) => ({
  id: id(n),
  platform: "instagram",
  accountUsername: `cuenta${n}`,
  displayName: `Cuenta ${n}`,
  status: "active",
  ...extra,
});

function render(props: Partial<ConnectionsViewProps> = {}) {
  return renderToStaticMarkup(
    <ConnectionsView
      workspaceId={WS_A}
      phase="ready"
      payload={payload([])}
      error={null}
      notice={null}
      announcement=""
      onRetry={noop}
      onDisconnect={noop}
      {...props}
    />,
  );
}

const count = (html: string, needle: string) => html.split(needle).length - 1;
const hrefs = (html: string) => [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1].replaceAll("&amp;", "&"));

describe("ConnectionsView: loading and error", () => {
  it("shows a loading state and no controls at all while the list is unknown", () => {
    const html = render({ phase: "loading", payload: null });
    expect(html).toContain("Cargando cuentas conectadas…");
    expect(html).toContain('aria-busy="true"');
    expect(html).not.toContain("/api/oauth/");
    expect(html).not.toMatch(/Conectar cuenta|Añadir otra|Desconectar|Reconectar/);
  });

  it("never renders accounts when the payload is missing, whatever the phase says", () => {
    expect(render({ phase: "ready", payload: null })).toContain("Cargando cuentas conectadas…");
  });

  it("shows the error accessibly with a retry, and nothing that looks like an account or a connect button", () => {
    const html = render({ phase: "error", payload: payload([account(1)]), error: "No pudimos cargar las cuentas conectadas. Probá de nuevo." });
    expect(html).toContain('role="alert"');
    expect(html).toContain("No pudimos cargar las cuentas conectadas");
    expect(html).toContain("Reintentar");
    expect(html).not.toContain("Cuenta 1");
    expect(html).not.toContain("/api/oauth/");
  });

  it("falls back to a generic message if the error text is missing", () => {
    expect(render({ phase: "error", payload: null, error: null })).toContain("No pudimos cargar las cuentas conectadas");
  });
});

describe("ConnectionsView: empty", () => {
  const html = render({ payload: payload([], { instagram: true, tiktok: true, youtube: false }) });

  it("says there are no accounts and offers connect only for configured providers", () => {
    expect(html).toContain("Todavía no conectaste ninguna cuenta a este espacio de trabajo.");
    expect(html).toContain('aria-label="Conectar una cuenta de Instagram"');
    expect(html).toContain('aria-label="Conectar una cuenta de TikTok"');
    expect(html).not.toContain("YouTube</h3>");
    expect(html).not.toContain("oauth/youtube");
  });

  it("explains, without a button, which providers are unavailable", () => {
    expect(html).toContain("No disponible por ahora: YouTube.");
  });

  it("with no provider configured at all, offers nothing", () => {
    const none = render({ payload: payload([], { instagram: false, tiktok: false, youtube: false }) });
    expect(none).toContain("Por ahora no hay proveedores disponibles para conectar cuentas.");
    expect(none).not.toContain("/api/oauth/");
    expect(none).not.toContain("<button");
  });
});

describe("ConnectionsView: several accounts", () => {
  const html = render({
    payload: payload([
      account(1),
      account(2, { accountUsername: "otra", displayName: "Otra" }),
      account(3, { platform: "tiktok", accountUsername: "tt", displayName: "TT" }),
      account(4, { status: "disconnected", accountUsername: "vieja", displayName: "Vieja" }),
    ]),
  });

  it("lists every account of the same platform, grouped under it", () => {
    for (const name of ["Cuenta 1", "Otra", "TT", "Vieja"]) expect(html).toContain(name);
    const instagram = html.slice(html.indexOf('data-platform="instagram"'), html.indexOf('data-platform="tiktok"'));
    expect(count(instagram, "data-connection-id")).toBe(3);
  });

  it("offers to add another account even though the platform already has some", () => {
    expect(html).toContain('aria-label="Añadir otra cuenta de Instagram"');
    expect(html).toContain('aria-label="Añadir otra cuenta de TikTok"');
    expect(html).toContain('aria-label="Conectar una cuenta de YouTube"');
  });

  it("lets the user disconnect only the connected ones, naming the account", () => {
    expect(html).toContain('aria-label="Desconectar Cuenta 1 de Instagram"');
    expect(html).toContain('aria-label="Desconectar Otra de Instagram"');
    expect(html).toContain('aria-label="Desconectar TT de TikTok"');
    expect(html).not.toContain('aria-label="Desconectar Vieja');
  });

  it("offers to reconnect any existing account, active or disconnected, without disconnecting it first", () => {
    for (const name of ["Cuenta 1", "Otra", "TT", "Vieja"]) {
      expect(html).toContain(`aria-label="Reconectar cuenta ${name} de ${name === "TT" ? "TikTok" : "Instagram"}"`);
    }
    expect(html).toContain("Desconectada");
    expect(count(html, ">Conectada<")).toBe(3);

    const activeRow = html.slice(html.indexOf(`data-connection-id="${id(1)}"`), html.indexOf("</li>", html.indexOf(`data-connection-id="${id(1)}"`)));
    expect(activeRow).toContain(`href="/api/oauth/instagram/start?workspaceId=${WS_A}"`);
    expect(activeRow).toContain(">Reconectar cuenta</a>");
    expect(activeRow).toContain('aria-label="Desconectar Cuenta 1 de Instagram"');
    expect(activeRow).toContain(">Desconectar</button>");
    // Reconnecting is an OAuth navigation; the separate disconnect action is not a form or link here.
    expect(activeRow).not.toContain("<form");
    expect(activeRow.match(/<a /g)).toHaveLength(1);
  });

  it("starts OAuth with plain same-origin links, never buttons that fetch or Next links", () => {
    const links = hrefs(html);
    expect(links.length).toBeGreaterThan(0);
    for (const link of links) expect(link).toMatch(new RegExp(`^/api/oauth/(instagram|tiktok|youtube)/start\\?workspaceId=${WS_A}$`));
    expect(html).not.toContain("data-prefetch");
    // The link carries the label; it is an <a>, so the browser performs the navigation.
    expect(html).toMatch(/<a[^>]*href="\/api\/oauth\/instagram\/start[^"]*"[^>]*aria-label="Añadir otra cuenta de Instagram"/);
  });

  it("claims nothing beyond what the API said: no sync, no tokens, no legacy links", () => {
    expect(html).not.toMatch(/sincroniz|synced|token|secret/i);
    for (const legacy of ["/dashboard", "/content", "/calendar", "/scripts", "/audience", "/agents", "/account"]) {
      expect(html).not.toContain(`href="${legacy}"`);
    }
  });
});

describe("ConnectionsView: provider not configured", () => {
  const html = render({
    payload: payload(
      [account(1, { platform: "tiktok", accountUsername: "tt", displayName: "TT" }), account(2, { platform: "tiktok", status: "disconnected", accountUsername: "tt2", displayName: "TT2" })],
      { instagram: true, tiktok: false, youtube: false },
    ),
  });

  it("shows no connect, add or reconnect control for it", () => {
    expect(html).not.toContain("/api/oauth/tiktok/");
    expect(html).not.toContain('aria-label="Añadir otra cuenta de TikTok"');
    expect(html).not.toContain('aria-label="Reconectar cuenta');
    expect(html).toContain("Reconectar no disponible");
    expect(html).toContain("No disponible por ahora");
  });

  it("still lets the user disconnect an account that already exists on it", () => {
    expect(html).toContain('aria-label="Desconectar TT de TikTok"');
  });

  it("keeps the configured provider usable and lists the hidden one as unavailable", () => {
    expect(html).toContain('aria-label="Conectar una cuenta de Instagram"');
    expect(html).toContain("No disponible por ahora: YouTube.");
  });
});

describe("ConnectionsView: two workspaces never mix", () => {
  const forA = render({ workspaceId: WS_A, payload: payload([account(1, { displayName: "Solo de A", accountUsername: "a" })]) });
  const forB = render({ workspaceId: WS_B, payload: payload([account(2, { displayName: "Solo de B", accountUsername: "b" })]) });

  it("renders only what it was given and links only to its own workspace", () => {
    expect(forA).toContain("Solo de A");
    expect(forA).not.toContain("Solo de B");
    expect(forB).toContain("Solo de B");
    expect(forB).not.toContain("Solo de A");
    expect(forA).not.toContain(WS_B);
    expect(forB).not.toContain(WS_A);
    expect(hrefs(forB).every((link) => link.endsWith(`workspaceId=${WS_B}`))).toBe(true);
  });
});

describe("ConnectionsView: safety and states", () => {
  it("escapes provider-supplied names", () => {
    const html = render({ payload: payload([account(1, { displayName: '<img src=x onerror="alert(1)">', accountUsername: "<script>alert(1)</script>" })]) });
    expect(html).not.toContain("<img src=x");
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;img");
  });

  it("refuses to build a link for a workspace id that is not valid, for active and disconnected rows", () => {
    const html = render({ workspaceId: "../x", payload: payload([account(1), account(2, { status: "disconnected" })]) });
    expect(html).not.toContain("/api/oauth/");
    expect(html).not.toContain('aria-label="Reconectar cuenta');
    expect(html).not.toContain("<a ");
  });

  it("marks a refresh in progress while keeping the list on screen", () => {
    const html = render({ phase: "refreshing", payload: payload([account(1)]) });
    expect(html).toContain("Cuenta 1");
    expect(html).toContain('aria-busy="true"');
  });

  it("shows notices with the right live-region role, and an announcement for screen readers", () => {
    expect(render({ notice: { tone: "error", message: "Esa cuenta ya no está en este espacio de trabajo." } })).toMatch(/role="alert"[^>]*>Esa cuenta ya no está/);
    expect(render({ notice: { tone: "info", message: "Hola" } })).toMatch(/role="status"[^>]*>Hola/);
    expect(render({ announcement: "Cuenta desconectada: Cuenta 1." })).toMatch(/class="sr-only"[^>]*>Cuenta desconectada: Cuenta 1\./);
  });

  it("has an h2 for the section and one h3 per visible platform", () => {
    const html = render({ payload: payload([account(1)]) });
    expect(count(html, "<h2")).toBe(1);
    expect(count(html, "<h3")).toBe(3);
  });
});
