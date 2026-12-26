import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PlatformConnection } from "@/lib/types";

const mocks = vi.hoisted(() => ({
  requireAllowedPageUser: vi.fn(),
  listPlatformConnections: vi.fn(),
  getRecentSyncRuns: vi.fn(),
}));

vi.mock("@/lib/server-auth", () => ({ requireAllowedPageUser: mocks.requireAllowedPageUser }));
vi.mock("@/lib/supabase/repository", () => ({
  listPlatformConnections: mocks.listPlatformConnections,
  getRecentSyncRuns: mocks.getRecentSyncRuns,
}));

import { hasPublishingScope } from "@/lib/oauth";
import AccountPage from "./page";
import {
  getAccountErrorMessage,
  PublishingPermissionAction,
  PublishingPermissionStatus,
} from "./publishing-permissions";

// Scopes reales del contrato OAuth (ver `hasPublishingScope` en src/lib/oauth.ts).
const IG_READ = ["instagram_business_basic", "instagram_business_manage_insights"];
const IG_PUBLISH = [...IG_READ, "instagram_business_content_publish"];
const TT_READ = ["user.info.basic", "user.info.profile", "user.info.stats", "video.list"];
const TT_UPLOAD = [...TT_READ, "video.upload"];

const OAUTH_ENV = [
  "INSTAGRAM_CLIENT_ID",
  "INSTAGRAM_CLIENT_SECRET",
  "TIKTOK_CLIENT_KEY",
  "TIKTOK_CLIENT_SECRET",
  "YOUTUBE_CLIENT_ID",
  "YOUTUBE_CLIENT_SECRET",
] as const;

/** Valores falsos y herméticos: nunca dependen del .env de la máquina. */
function stubOAuthEnv(configured: ReadonlyArray<"instagram" | "tiktok" | "youtube">) {
  const prefix = { instagram: "INSTAGRAM", tiktok: "TIKTOK", youtube: "YOUTUBE" } as const;
  const idKey = { instagram: "CLIENT_ID", tiktok: "CLIENT_KEY", youtube: "CLIENT_ID" } as const;

  for (const key of OAUTH_ENV) vi.stubEnv(key, "");
  for (const platform of configured) {
    vi.stubEnv(`${prefix[platform]}_${idKey[platform]}`, "fake-id");
    vi.stubEnv(`${prefix[platform]}_CLIENT_SECRET`, "fake-secret");
  }
}

function connection(
  platform: PlatformConnection["platform"],
  scopes: string[],
  extra: Partial<PlatformConnection> = {},
): PlatformConnection {
  const id = `${platform}-conn`;
  return {
    id,
    platform,
    accountExternalId: `${platform}-ext`,
    accountUsername: `${platform}_user`,
    displayName: `Cuenta ${platform}`,
    tokenExpiresAt: null,
    refreshTokenExpiresAt: null,
    scopes,
    status: "active",
    rawProfile: {},
    createdAt: "2026-11-01T00:00:00.000Z",
    updatedAt: "2026-11-01T00:00:00.000Z",
    ...extra,
  };
}

async function renderPage(
  connections: PlatformConnection[] = [],
  searchParams: Record<string, string> = {},
) {
  mocks.listPlatformConnections.mockResolvedValue(connections);
  return renderToStaticMarkup(await AccountPage({ searchParams: Promise.resolve(searchParams) }));
}

const hrefs = (html: string) => [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1]!.replaceAll("&amp;", "&"));
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

beforeEach(() => {
  vi.clearAllMocks();
  mocks.requireAllowedPageUser.mockResolvedValue({ id: "user" });
  mocks.getRecentSyncRuns.mockResolvedValue([]);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("account page dashboard schedule section", () => {
  it("adds the section after the connections, loading on the client without blocking them", async () => {
    stubOAuthEnv(["instagram"]);
    const html = await renderPage([connection("instagram", IG_READ)]);

    expect(html.indexOf("Sincronización del Dashboard")).toBeGreaterThan(html.lastIndexOf("</article>"));
    expect(html).toContain("Cargando programación…");
    expect(html).toContain("instagram_user");
  });
});

describe("account page publishing permission actions", () => {
  it("offers a secondary publishing action only for Instagram and TikTok, next to the untouched connect links", async () => {
    stubOAuthEnv(["instagram", "tiktok", "youtube"]);
    const html = await renderPage();
    const links = hrefs(html);

    expect(links).toEqual([
      "/api/oauth/instagram/start",
      "/api/oauth/instagram/start?purpose=publishing",
      "/api/oauth/tiktok/start",
      "/api/oauth/tiktok/start?purpose=publishing",
      "/api/oauth/youtube/start",
    ]);
    expect(html).toContain("Autorizar publicación");
    expect(html).toContain("Autorizar envío a TikTok");
    expect(html.match(/Conectar otra cuenta/g)).toHaveLength(3);
  });

  it("explains that TikTok ends in its own app and is not Direct Post, and that read connections stay", async () => {
    stubOAuthEnv(["instagram", "tiktok"]);
    const html = text(await renderPage());

    expect(html).toContain("se termina de publicar desde su app; no es Direct Post");
    expect(html).toContain("las conexiones de lectura actuales no se desactivan");
  });

  it("links each action to its explanation for assistive technology", async () => {
    stubOAuthEnv(["instagram", "tiktok"]);
    const html = await renderPage();

    for (const platform of ["instagram", "tiktok"]) {
      expect(html).toContain(`aria-describedby="publishing-note-${platform}"`);
      expect(html).toContain(`id="publishing-note-${platform}"`);
    }
  });

  it("hides the action when the provider OAuth is not configured, keeping the existing disabled state", async () => {
    stubOAuthEnv(["tiktok"]);
    const html = await renderPage();
    const links = hrefs(html);

    expect(links).not.toContain("/api/oauth/instagram/start?purpose=publishing");
    expect(links).toContain("/api/oauth/tiktok/start?purpose=publishing");
    expect(html).not.toContain("publishing-note-instagram");
    expect(html).toContain("Configurar OAuth");
  });

  it("never exposes a publishing action for YouTube", () => {
    expect(renderToStaticMarkup(<PublishingPermissionAction platform="youtube" oauthReady />)).toBe("");
  });
});

describe("account page per-account publishing status", () => {
  it("marks the Instagram account as granted only with the real content_publish scope", async () => {
    stubOAuthEnv(["instagram", "tiktok"]);
    const granted = text(await renderPage([connection("instagram", IG_PUBLISH)]));
    const missing = text(await renderPage([connection("instagram", IG_READ)]));

    expect(granted).toContain("Permiso de publicación Concedido");
    expect(granted).toContain("instagram_business_content_publish");
    expect(granted).toContain("no confirma que tu app esté aprobada en Meta");
    expect(missing).toContain("Falta el permiso");
    expect(missing).toContain("Usa «Autorizar publicación» para concederlo");
    expect(missing).toContain("La conexión actual se conserva");
    expect(missing).not.toContain("Concedido");
  });

  it("marks the TikTok account as granted only with video.upload, not read scopes or video.publish", async () => {
    stubOAuthEnv(["instagram", "tiktok"]);
    const granted = text(await renderPage([connection("tiktok", TT_UPLOAD)]));
    const readOnly = text(await renderPage([connection("tiktok", TT_READ)]));
    const directPostOnly = text(await renderPage([connection("tiktok", [...TT_READ, "video.publish"])]));

    expect(granted).toContain("Envío a TikTok Concedido");
    expect(granted).toContain("video.upload");
    expect(granted).toContain("no es Direct Post");
    expect(granted).toContain("ni que el envío de videos esté configurado");
    expect(readOnly).toContain("Falta el permiso");
    expect(readOnly).toContain("Usa «Autorizar envío a TikTok» para concederlo");
    expect(directPostOnly).toContain("Falta el permiso");
  });

  it("treats a connection without recorded scopes as missing instead of granted", async () => {
    stubOAuthEnv(["instagram"]);
    const html = text(await renderPage([connection("instagram", [])]));

    expect(html).toContain("Falta el permiso");
  });

  it("does not show the status for disconnected accounts or YouTube", async () => {
    stubOAuthEnv(["instagram", "tiktok", "youtube"]);
    const html = await renderPage([
      connection("instagram", IG_PUBLISH, { status: "disconnected" }),
      connection("tiktok", TT_UPLOAD, { status: "disconnected" }),
      connection("youtube", ["https://www.googleapis.com/auth/youtube.readonly"]),
    ]);

    expect(html).not.toContain("Permiso de publicación");
    expect(html).not.toContain("Envío a TikTok</p>");
    expect(html).not.toContain("Concedido");
  });

  it("points to OAuth configuration instead of an unavailable action when the provider is not configured", async () => {
    stubOAuthEnv([]);
    const html = text(await renderPage([connection("instagram", IG_READ)]));

    expect(html).toContain("Configura OAuth de Instagram para poder autorizarlo");
    expect(html).not.toContain("Usa «Autorizar publicación»");
  });

  it("keeps the status inside the account details alongside the existing fields", async () => {
    stubOAuthEnv(["instagram"]);
    const html = await renderPage([connection("instagram", IG_READ)]);
    const details = html.slice(html.indexOf("<details"), html.indexOf("</details>"));

    expect(details).toContain("Ultimo sync");
    expect(details).toContain("Permiso de publicación");
    expect(details).toContain("Desconectar");
  });
});

it("offers caption reconnection only for active channels missing the grant", async () => {
  stubOAuthEnv(["youtube"]);
  const hint = "Reconectar este canal para acceder a los subtítulos";
  const old = await renderPage([connection("youtube", ["https://www.googleapis.com/auth/youtube.readonly"])]);
  expect(text(old)).toContain(hint);
  const current = await renderPage([connection("youtube", ["https://www.googleapis.com/auth/youtube.force-ssl"])]);
  expect(text(current)).not.toContain(hint);
});

describe("account page reconnect action", () => {
  it("offers Reconectar cuenta for active and disconnected accounts, and hides Desconectar on disconnected ones", async () => {
    stubOAuthEnv(["instagram", "youtube"]);
    const html = await renderPage([
      connection("instagram", IG_READ, { id: "ig-active", accountUsername: "activa" }),
      connection("instagram", IG_READ, { id: "ig-off", status: "disconnected", accountUsername: "vieja" }),
      connection("youtube", ["https://www.googleapis.com/auth/youtube.readonly"], { id: "yt-active", accountUsername: "canal" }),
    ]);

    expect(text(html).match(/Reconectar cuenta/g)).toHaveLength(3);
    expect(html).toContain('aria-label="Reconectar cuenta activa de Instagram"');
    expect(html).toContain('aria-label="Reconectar cuenta vieja de Instagram"');
    expect(html).toContain('aria-label="Reconectar cuenta canal de YouTube"');
    expect(html).toContain('href="/api/oauth/instagram/start"');
    expect(html).toContain('href="/api/oauth/youtube/start"');
    expect(html.match(/href="\/api\/oauth\/instagram\/start"/g)).toHaveLength(3);
    // The third YouTube link is the existing captions reconnect notice of the active account.
    expect(html.match(/href="\/api\/oauth\/youtube\/start"/g)).toHaveLength(3);

    // Reconnecting only navigates to OAuth; disconnecting stays a separate form action only for active accounts.
    for (const account of ["ig-active", "yt-active"]) {
      expect(html).toContain(`action="/api/account/connections/${account}/disconnect"`);
    }
    expect(html).not.toContain('action="/api/account/connections/ig-off/disconnect"');
    expect(html).not.toContain("data-prefetch");
  });

  it("uses purpose=publishing on reconnect only for Instagram/TikTok accounts that already have the publishing scope", async () => {
    stubOAuthEnv(["instagram", "tiktok", "youtube"]);
    const html = await renderPage([
      connection("instagram", IG_PUBLISH, { id: "ig-pub", accountUsername: "igpub" }),
      connection("instagram", IG_READ, { id: "ig-read", accountUsername: "igread" }),
      connection("tiktok", TT_UPLOAD, { id: "tt-pub", accountUsername: "ttpub" }),
      connection("tiktok", TT_READ, { id: "tt-read", accountUsername: "ttread" }),
      connection("youtube", ["https://www.googleapis.com/auth/youtube.readonly"], { id: "yt-read", accountUsername: "ytread" }),
    ]);
    const blocks = html.split("<details").slice(1).map((block) => block.slice(0, block.indexOf("</details>")));

    expect(blocks).toHaveLength(5);
    expect(blocks[0]).toContain('href="/api/oauth/instagram/start?purpose=publishing"');
    expect(blocks[0]).not.toContain('href="/api/oauth/instagram/start"');
    expect(blocks[1]).toContain('href="/api/oauth/instagram/start"');
    expect(blocks[1]).not.toContain("purpose=publishing");
    expect(blocks[2]).toContain('href="/api/oauth/tiktok/start?purpose=publishing"');
    expect(blocks[2]).not.toContain('href="/api/oauth/tiktok/start"');
    expect(blocks[3]).toContain('href="/api/oauth/tiktok/start"');
    expect(blocks[3]).not.toContain("purpose=publishing");
    expect(blocks[4]).toContain('href="/api/oauth/youtube/start"');
    expect(blocks[4]).not.toContain("purpose=publishing");
  });

  it("keeps purpose=publishing when reconnecting a disconnected account that retained its publishing scope", async () => {
    stubOAuthEnv(["tiktok"]);
    const html = await renderPage([
      connection("tiktok", TT_UPLOAD, { id: "tt-off", status: "disconnected", accountUsername: "vieja" }),
    ]);
    const block = html.slice(html.indexOf("<details"), html.indexOf("</details>"));

    expect(block).toContain('href="/api/oauth/tiktok/start?purpose=publishing"');
    expect(block).not.toContain('href="/api/oauth/tiktok/start"');
    expect(block).toContain("Reconectar cuenta");
    expect(block).not.toContain("Desconectar");
    expect(html).not.toContain('action="/api/account/connections/tt-off/disconnect"');
  });

  it("hides reconnect when the provider is not configured, keeping the separate disconnect action for active accounts", async () => {
    stubOAuthEnv([]);
    const html = await renderPage([
      connection("instagram", IG_READ, { id: "ig-active" }),
      connection("instagram", IG_READ, { id: "ig-off", status: "disconnected" }),
    ]);

    expect(html).not.toContain("/api/oauth/instagram/start");
    expect(html).not.toContain("Reconectar cuenta");
    expect(html).toContain('action="/api/account/connections/ig-active/disconnect"');
    expect(html).not.toContain('action="/api/account/connections/ig-off/disconnect"');
  });
});

describe("account page publish_permission error", () => {
  it("explains how to enable the permission in the provider app and that the previous connection is kept", async () => {
    stubOAuthEnv(["instagram", "tiktok"]);
    const html = await renderPage([], { error: "publish_permission" });

    expect(html).toContain('role="alert"');
    expect(text(html)).toContain("Habilítalo en tu app de Instagram o TikTok y vuelve a autorizar");
    expect(text(html)).toContain("La conexión anterior no se modificó");
  });

  it("keeps the existing messages and the generic fallback", () => {
    expect(getAccountErrorMessage("oauth")).toBe("No se pudo completar la conexion OAuth.");
    expect(getAccountErrorMessage("brief")).toBe("No se pudo guardar el brief de la cuenta.");
    expect(getAccountErrorMessage("disconnect")).toBe("No se pudo desconectar la cuenta.");
    expect(getAccountErrorMessage("unknown")).toBe("No se pudo completar la operacion.");
    // Claves heredadas de Object.prototype no deben resolver a funciones.
    expect(getAccountErrorMessage("constructor")).toBe("No se pudo completar la operacion.");
  });
});

describe("publishing scope contract", () => {
  it("shows the same scopes that the backend helper treats as the publishing grant", () => {
    expect(hasPublishingScope("instagram", ["instagram_business_content_publish"])).toBe(true);
    expect(hasPublishingScope("tiktok", ["video.upload"])).toBe(true);

    for (const [platform, scopes, label] of [
      ["instagram", IG_PUBLISH, "instagram_business_content_publish"],
      ["tiktok", TT_UPLOAD, "video.upload"],
    ] as const) {
      const html = renderToStaticMarkup(
        <PublishingPermissionStatus connection={connection(platform, [...scopes])} oauthReady />,
      );
      expect(html).toContain(`>${label}<`);
      expect(html).toContain("Concedido");
    }
  });
});
