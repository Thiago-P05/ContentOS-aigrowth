/* Standalone local fixture: node src/components/account-access-browser-harness.cjs (from the repo root). */
/* Server-renders the REAL legacy AppShell and the REAL CredentialsApp, hydrates them in Chromium and drives the UI:    */
/* «Ver perfil» (both account menus), the «Credenciales» entry of the legacy shell and where it lands                    */
/* (/workspaces/credentials: a page of its own, not an anchor of /workspaces).                                           */
/* Isolated: no application server, backend, database or real credentials. Every request goes to an in-process          */
/* Playwright route on a fake origin; only `next/link` and `next/navigation` are replaced (they need the Next runtime). */
/* Set ACCOUNT_HARNESS_SCREENSHOTS=<dir> to also write screenshots. */
/* eslint-disable @typescript-eslint/no-require-imports */
const { build } = require("esbuild");
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ORIGIN = "http://account.test";
const src = path.resolve(__dirname, "../");
const shots = process.env.ACCOUNT_HARNESS_SCREENSHOTS;

const A = "11111111-1111-4111-8111-111111111111";
const CREDENTIALS_PATH = "/workspaces/credentials";
const KEYS = [
  "INSTAGRAM_CLIENT_ID", "INSTAGRAM_CLIENT_SECRET", "INSTAGRAM_ACCESS_TOKEN", "INSTAGRAM_USER_ID",
  "TIKTOK_CLIENT_KEY", "TIKTOK_CLIENT_SECRET", "YOUTUBE_CLIENT_ID", "YOUTUBE_CLIENT_SECRET",
  "OPENROUTER_API_KEY_ANALYSIS", "OPENROUTER_API_KEY_TRANSCRIPTION", "OPENROUTER_API_KEY_ANALYSIS_COMPETENCIA", "OPENROUTER_API_KEY",
];

const COMMON = `
import { useEffect, useState } from "react";
import { AppShell } from "@/components/app-shell";
import { CredentialsApp } from "@/app/workspaces/credentials-app";

const WS = (name) => ({ id: "${A}", name, logoUrl: null });
export const SCENARIOS = {
  legacy: null,
  first: { workspaces: [], activeWorkspaceId: null },
  none: { workspaces: [WS("Marca A")], activeWorkspaceId: null },
  active: { workspaces: [WS("Marca A")], activeWorkspaceId: "${A}" },
};

export function Harness({ scenario }) {
  const [data, setData] = useState(SCENARIOS[scenario]);
  if (typeof window !== "undefined") {
    // What router.refresh() does in the real app: the server data (list + cookie) decides what the page shows.
    window.__refresh = () => { if (window.__next) setData(window.__next); };
  }
  useEffect(() => { window.__hydrated = true; }, []);
  if (scenario === "legacy") return <AppShell><p>contenido del dashboard</p></AppShell>;
  return <CredentialsApp workspaces={data.workspaces} activeWorkspaceId={data.activeWorkspaceId} />;
}
`;
const SERVER_ENTRY = `${COMMON}
import { renderToString } from "react-dom/server";
export const renderHtml = (scenario) => { globalThis.__pathname = scenario === "legacy" ? "/dashboard" : "${CREDENTIALS_PATH}"; return renderToString(<Harness scenario={scenario} />); };
`;
const CLIENT_ENTRY = `${COMMON}
import { hydrateRoot } from "react-dom/client";
hydrateRoot(document.getElementById("app"), <Harness scenario={window.__SCENARIO} />);
`;

const nextShims = {
  name: "next-shims",
  setup(b) {
    b.onResolve({ filter: /^next\/(navigation|link)$/ }, (args) => ({ path: args.path, namespace: "next-shim" }));
    b.onLoad({ filter: /.*/, namespace: "next-shim" }, (args) => ({
      loader: "js",
      resolveDir: path.resolve(src, ".."),
      contents:
        args.path === "next/navigation"
          ? `const router = { refresh: () => window.__refresh && window.__refresh(), push() {}, replace() {}, prefetch() {} };
             export const useRouter = () => router;
             export const usePathname = () => (typeof window === "undefined" ? globalThis.__pathname : window.location.pathname);
             export const useSearchParams = () => new URLSearchParams();`
          : `import React from "react";
             export default function Link({ href, children, prefetch, ...rest }) { return React.createElement("a", { href, ...rest }, children); }`,
    }));
  },
};

async function bundle(contents, platform, format) {
  const result = await build({
    stdin: { contents, resolveDir: __dirname, loader: "tsx", sourcefile: "account-access-harness.tsx" },
    bundle: true,
    write: false,
    jsx: "automatic",
    platform,
    format,
    plugins: [nextShims],
    alias: { "@": src },
    define: { "process.env.NODE_ENV": '"development"' },
    outfile: path.join(__dirname, "__account-access-harness.js"),
  });
  return result.outputFiles[0].text;
}

async function compileCss() {
  try {
    const entry = require.resolve("@tailwindcss/postcss");
    const postcss = require(require.resolve("postcss", { paths: [path.dirname(entry)] }));
    const plugin = require(entry);
    const cssPath = path.join(src, "app", "globals.css");
    const result = await postcss([(plugin.default ?? plugin)()]).process(fs.readFileSync(cssPath, "utf8"), { from: cssPath });
    console.log(`[phase:css] compiled ${result.css.length} bytes`);
    return result.css;
  } catch (error) {
    console.warn("[phase:css] unavailable, running without app styles:", error.message);
    return "";
  }
}

async function eventually(check, label, timeout = 4000) {
  const start = Date.now();
  let last;
  while (Date.now() - start < timeout) {
    try {
      const value = await check();
      if (value) return value;
    } catch (error) {
      last = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error(`Timed out waiting for: ${label}${last ? ` (${last.message})` : ""}`);
}

(async () => {
  let browser;
  const deadline = setTimeout(() => { console.error("[phase:timeout]"); process.exit(1); }, 170000);
  const results = [];
  try {
    console.log("[phase:bundle]");
    const clientJs = await bundle(CLIENT_ENTRY, "browser", "iife");
    const serverModule = { exports: {} };
    new Function("module", "exports", "require", await bundle(SERVER_ENTRY, "node", "cjs"))(serverModule, serverModule.exports, require);
    const css = await compileCss();
    const documentHtml = (scenario) =>
      `<!doctype html><html lang="es" data-theme="light"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style></head><body class="bg-background text-foreground"><div id="app">${serverModule.exports.renderHtml(scenario)}</div><script>window.__SCENARIO = ${JSON.stringify(scenario)};</script><script src="/bundle.js"></script></body></html>`;

    console.log("[phase:launch]");
    browser = await chromium.launch({ headless: true });
    if (shots) fs.mkdirSync(shots, { recursive: true });

    /** One isolated page: its own mock API, request log and console log. */
    async function env({ viewport = { width: 1280, height: 760 }, profile = "ok", profileDelay = 0, target = "first" } = {}) {
      const context = await browser.newContext({ viewport });
      const page = await context.newPage();
      const api = { profile, profileDelay, target, log: [] };
      const problems = [];
      await context.route(`${ORIGIN}/**`, async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        const method = request.method();
        api.log.push({ method, path: url.pathname, body: request.postData() });
        const json = (status, body) => route.fulfill({ status, contentType: "application/json", headers: { "cache-control": "private, no-store" }, body: JSON.stringify(body) });
        if (url.pathname === "/bundle.js") return route.fulfill({ status: 200, contentType: "text/javascript", body: clientJs });
        if (url.pathname === "/favicon.ico") return route.fulfill({ status: 204 });
        if (url.pathname === "/api/auth/profile") {
          if (api.profileDelay) await new Promise((resolve) => setTimeout(resolve, api.profileDelay));
          if (api.profile === "error") return json(503, { error: "Authentication unavailable" });
          return json(200, { profile: { name: "Ana Pérez", email: "ana.perez@example.com", avatarUrl: null } });
        }
        if (url.pathname === "/api/workspaces/navigation") return json(200, { workspaces: [{ id: A, name: "Marca A", logoUrl: null }], activeWorkspaceId: A, legacyWorkspaceId: A });
        if (url.pathname === "/api/workspaces" && method === "POST") return json(201, { workspace: { id: A, name: JSON.parse(request.postData()).name } });
        if (url.pathname === "/api/workspaces/active" && method === "POST") return route.fulfill({ status: 204 });
        const match = /^\/api\/workspaces\/([^/]+)\/(credentials|connections)$/.exec(url.pathname);
        if (match) {
          if (match[2] === "connections") return json(200, { connections: [], providers: { instagram: true, tiktok: true, youtube: true } });
          return json(200, { credentials: Object.fromEntries(KEYS.map((key) => [key, { configured: false }])) });
        }
        // Documents: the legacy dashboard, and the credentials page in whatever state `api.target` says.
        if (url.pathname === "/dashboard") return route.fulfill({ status: 200, contentType: "text/html", body: documentHtml("legacy") });
        if (url.pathname === CREDENTIALS_PATH) return route.fulfill({ status: 200, contentType: "text/html", body: documentHtml(api.target) });
        return route.fulfill({ status: 404, body: "not found" });
      });
      page.on("pageerror", (error) => problems.push(`pageerror: ${error.message}`));
      page.on("console", (message) => {
        if ((message.type() === "error" || message.type() === "warning") && !/Failed to load resource/.test(message.text())) {
          problems.push(`console.${message.type()}: ${message.text()}`);
        }
      });
      return { context, page, api, problems };
    }

    const open = async (ctx, pathAndHash) => {
      await ctx.page.goto(`${ORIGIN}${pathAndHash}`);
      await ctx.page.waitForFunction(() => window.__hydrated === true);
    };
    const shot = (ctx, name) => (shots ? ctx.page.screenshot({ path: path.join(shots, `${name}.png`) }) : Promise.resolve());
    const focusedSlot = (page) => page.evaluate(() => document.activeElement?.getAttribute("data-slot") ?? document.activeElement?.id ?? document.activeElement?.tagName);
    const insideDialog = (page) => page.evaluate(() => Boolean(document.activeElement?.closest('[role="dialog"]')));
    const profileTrigger = (page) => page.getByRole("button", { name: "Cuenta: Ana Pérez" });

    async function check(name, fn) {
      const started = Date.now();
      try {
        await fn();
        results.push({ name, ok: true });
        console.log(`  ok   ${name} (${Date.now() - started}ms)`);
      } catch (error) {
        results.push({ name, ok: false, error });
        console.log(`  FAIL ${name}\n       ${String(error.message).split("\n").join("\n       ")}`);
      }
    }
    const noProblems = (ctx) => check("no page errors, hydration warnings or console errors", () => assert.deepEqual(ctx.problems, []));

    // ---------------------------------------------------------------- desktop, legacy shell
    console.log("[phase:desktop legacy shell]");
    {
      const ctx = await env();
      await open(ctx, "/dashboard");
      const { page } = ctx;

      await check("sidebar: «Espacios de trabajo» and «Credenciales» are visible, labelled links to their own pages, above Settings (/account)", async () => {
        const workspaces = page.locator('aside a[data-nav="workspaces"]');
        const link = page.locator('aside a[data-nav="credentials"]');
        await link.waitFor({ state: "visible" });
        assert.equal((await workspaces.innerText()).trim(), "Espacios de trabajo");
        assert.equal(await workspaces.getAttribute("href"), "/workspaces");
        assert.equal((await link.innerText()).trim(), "Credenciales");
        assert.equal(await link.getAttribute("href"), CREDENTIALS_PATH);
        const settings = page.locator('aside a[href="/account"]');
        const [w, a, b] = [await workspaces.boundingBox(), await link.boundingBox(), await settings.boundingBox()];
        assert.ok(w.y < a.y && a.y < b.y, "Espacios, then Credenciales, then Settings");
        assert.ok(a.height >= 32, `target height ${a.height}`);
        assert.equal(await page.locator('[data-slot="workspace-shortcuts"]').isVisible(), false, "the mobile shortcuts are hidden at desktop width");
        await shot(ctx, "01-desktop-sidebar");
      });

      await check("keyboard: the sidebar links can take keyboard focus", async () => {
        await page.locator('aside a[data-nav="credentials"]').focus();
        assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("data-nav")), "credentials");
      });

      await check("account menu lists «Ver perfil», «Cambiar contraseña» and «Salir»", async () => {
        const trigger = profileTrigger(page);
        await trigger.waitFor();
        await trigger.click();
        for (const name of ["Ver perfil", "Cambiar contraseña", "Salir"]) await page.getByRole("menuitem", { name }).waitFor({ state: "visible" });
        const labels = await page.getByRole("menuitem").allInnerTexts();
        assert.deepEqual(labels.map((label) => label.trim()), ["Ver perfil", "Cambiar contraseña", "Salir"]);
        await shot(ctx, "02-desktop-menu");
        await page.keyboard.press("Escape");
        // Wait for the close to finish: a click during the exit animation would toggle the menu shut instead of open.
        await page.getByRole("menu").waitFor({ state: "hidden" });
      });

      await check("«Ver perfil» opens a named dialog with initials, name and email; Escape closes it and returns focus to the trigger", async () => {
        await profileTrigger(page).click();
        await page.getByRole("menuitem", { name: "Ver perfil" }).click();
        const dialog = page.getByRole("dialog", { name: "Tu perfil" });
        await dialog.waitFor({ state: "visible" });
        const text = await dialog.innerText();
        assert.match(text, /Nombre\s+Ana Pérez/);
        assert.match(text, /Correo electrónico\s+ana\.perez@example\.com/);
        assert.match(text, /AP/);
        assert.equal(await page.locator('[role="dialog"] input:not([type="file"]), [role="dialog"] textarea').count(), 0, "name and email stay read-only: no text fields");
        assert.equal(await page.locator('[role="dialog"] input[type="file"]').count(), 1, "the only editable thing is the photo, through one native picker");
        assert.ok(await dialog.getByRole("button", { name: "Subir foto" }).isVisible(), "a visible «Subir foto» button (the profile has no photo)");
        assert.ok(await insideDialog(page), "focus moved into the dialog");
        await shot(ctx, "03-desktop-profile");
        await page.keyboard.press("Escape");
        await dialog.waitFor({ state: "hidden" });
        assert.equal(await focusedSlot(page), "account-menu-trigger", "focus is restored to the account trigger");
      });

      await check("keyboard only: Enter opens the menu, Enter on «Ver perfil» opens the dialog, Tab stays inside, «Cerrar» restores focus", async () => {
        await profileTrigger(page).focus();
        await page.keyboard.press("Enter");
        await page.getByRole("menuitem", { name: "Ver perfil" }).waitFor();
        assert.equal(await page.evaluate(() => document.activeElement?.textContent?.trim()), "Ver perfil", "the first item is focused");
        await page.keyboard.press("Enter");
        const dialog = page.getByRole("dialog", { name: "Tu perfil" });
        await dialog.waitFor({ state: "visible" });
        for (let i = 0; i < 4; i += 1) {
          await page.keyboard.press("Tab");
          assert.ok(await insideDialog(page), `Tab ${i + 1} stays inside the dialog`);
        }
        await dialog.getByRole("button", { name: "Cerrar" }).click();
        await dialog.waitFor({ state: "hidden" });
        assert.equal(await focusedSlot(page), "account-menu-trigger");
      });

      await check("«Cambiar contraseña» still opens its dialog and restores focus; «Salir» is still a POST form", async () => {
        await profileTrigger(page).click();
        const logout = page.locator('form[action="/api/auth/logout"][method="post"]');
        assert.equal(await logout.count(), 1);
        await page.getByRole("menuitem", { name: "Cambiar contraseña" }).click();
        const dialog = page.getByRole("dialog", { name: "Cambiar contraseña" });
        await dialog.waitFor({ state: "visible" });
        await page.keyboard.press("Escape");
        await dialog.waitFor({ state: "hidden" });
        assert.equal(await focusedSlot(page), "account-menu-trigger");
      });

      await check("the theme toggle is still in the header", async () => {
        await page.getByRole("button", { name: /Cambiar a modo (claro|oscuro)/ }).waitFor({ state: "visible" });
      });

      await check("clicking «Credenciales» leaves the legacy shell for /workspaces/credentials (no workspace yet: onboarding with an explanation)", async () => {
        ctx.api.target = "first";
        ctx.api.log.length = 0;
        await page.locator('aside a[data-nav="credentials"]').click();
        await page.waitForURL(`${ORIGIN}${CREDENTIALS_PATH}`);
        await page.waitForFunction(() => window.__hydrated === true);
        assert.equal(new URL(page.url()).hash, "", "a page of its own, not an anchor");
        assert.ok(await page.getByRole("heading", { name: "Creá tu espacio de trabajo" }).isVisible());
        const hint = page.locator('[data-slot="credentials-hint"]');
        assert.match(await hint.innerText(), /Las credenciales y las cuentas conectadas se cargan dentro de cada espacio de trabajo\. Cuando crees el primero/);
        assert.equal(await page.locator("#workspace-credentials-heading").count(), 0, "no credentials section without a workspace");
        assert.equal(await page.locator("aside").count(), 0, "no legacy chrome there");
        await shot(ctx, "04-onboarding-from-legacy");
        const writes = ctx.api.log.filter((entry) => entry.method !== "GET");
        assert.deepEqual(writes, [], "arriving creates and selects nothing");
      });

      await check("submitting the form is the only way a workspace is created; afterwards focus lands on the page heading and the Credenciales section is there", async () => {
        ctx.api.log.length = 0;
        await page.evaluate((id) => { window.__next = { workspaces: [{ id, name: "Mi marca", logoUrl: null }], activeWorkspaceId: id }; }, A);
        await page.getByLabel("Nombre del espacio de trabajo").fill("Mi marca");
        await page.getByRole("button", { name: "Crear" }).click();
        await page.locator("#workspace-credentials-heading").waitFor({ state: "visible" });
        await eventually(async () => (await page.evaluate(() => document.activeElement?.tagName)) === "H1", "focus on the new page's heading");
        const posts = ctx.api.log.filter((entry) => entry.method === "POST").map((entry) => entry.path);
        assert.deepEqual(posts, ["/api/workspaces", "/api/workspaces/active"]);
        const box = await page.locator("#workspace-credentials-heading").boundingBox();
        assert.ok(box.y >= 0 && box.y < 760, `credentials heading is within the viewport (y=${box.y})`);
        assert.match(await page.locator("h1").innerText(), /Mi marca/);
        await shot(ctx, "05-after-first-workspace");
      });
      await noProblems(ctx);
      await ctx.context.close();
    }

    // ---------------------------------------------------------------- workspaces exist, none active
    console.log("[phase:/workspaces/credentials without an active workspace]");
    {
      const ctx = await env({ target: "none" });
      await open(ctx, CREDENTIALS_PATH);
      const { page } = ctx;
      await check("explains what to do instead of showing a dead anchor, and chooses nothing", async () => {
        assert.ok(await page.getByRole("heading", { name: "Elegí un espacio de trabajo" }).isVisible());
        assert.match(await page.locator('[data-slot="credentials-hint"]').innerText(), /Entrá a uno de la lista/);
        assert.equal(await page.locator("#workspace-credentials-heading").count(), 0);
        assert.deepEqual(ctx.api.log.filter((entry) => entry.method !== "GET"), [], "no automatic selection or creation");
        await shot(ctx, "06-none-active");
      });
      await check("entering a workspace shows its Credenciales section on the same page (no navigation, nothing created)", async () => {
        await page.evaluate((id) => { window.__next = { workspaces: [{ id, name: "Marca A", logoUrl: null }], activeWorkspaceId: id }; }, A);
        await page.getByRole("button", { name: "Entrar a Marca A" }).click();
        await page.locator("#workspace-credentials-heading").waitFor({ state: "visible" });
        assert.equal(new URL(page.url()).pathname, CREDENTIALS_PATH);
        assert.equal(await page.locator('[data-slot="credentials-hint"]').count(), 0, "the explanation is gone once there is a workspace");
        assert.deepEqual(ctx.api.log.filter((entry) => entry.method === "POST").map((entry) => entry.path), ["/api/workspaces/active"]);
      });
      await noProblems(ctx);
      await ctx.context.close();
    }

    // ---------------------------------------------------------------- already active: the page is the section
    console.log("[phase:/workspaces/credentials with an active workspace]");
    {
      const ctx = await env({ target: "active", viewport: { width: 1280, height: 500 } });
      await open(ctx, CREDENTIALS_PATH);
      await check("the section exists once and is on screen from the start (no anchor, no scrolling needed)", async () => {
        assert.equal(await ctx.page.locator("#workspace-credentials-heading").count(), 1);
        assert.equal(await ctx.page.locator('[data-slot="credentials-hint"]').count(), 0);
        const top = await ctx.page.locator("#workspace-credentials-heading").evaluate((el) => el.getBoundingClientRect().top);
        assert.ok(top >= 0 && top < 500, `heading within the first screen (top=${top})`);
      });
      await noProblems(ctx);
      await ctx.context.close();
    }

    // ---------------------------------------------------------------- profile states
    console.log("[phase:profile states]");
    {
      const ctx = await env({ profile: "error" });
      await open(ctx, "/dashboard");
      const { page } = ctx;
      await check("a failed profile load: the dialog says so, offers «Reintentar», and recovers when it works", async () => {
        const trigger = page.getByRole("button", { name: "Cuenta: Mi cuenta" });
        await trigger.waitFor();
        await trigger.click();
        await page.getByRole("menuitem", { name: "Ver perfil" }).click();
        const dialog = page.getByRole("dialog", { name: "Tu perfil" });
        await dialog.waitFor({ state: "visible" });
        const alert = dialog.getByRole("alert");
        await alert.waitFor({ state: "visible" });
        assert.match(await alert.innerText(), /No pudimos cargar tu perfil\. Probá de nuevo\./);
        assert.equal(await dialog.locator("dl").count(), 0, "no profile is invented");
        await shot(ctx, "07-profile-error");
        ctx.api.profile = "ok";
        await dialog.getByRole("button", { name: "Reintentar" }).click();
        await eventually(async () => /ana\.perez@example\.com/.test(await dialog.innerText()), "profile after retry");
        assert.match(await dialog.innerText(), /Nombre\s+Ana Pérez/);
        await page.keyboard.press("Escape");
        await dialog.waitFor({ state: "hidden" });
        assert.equal(await focusedSlot(page), "account-menu-trigger");
      });
      await noProblems(ctx);
      await ctx.context.close();
    }
    {
      const ctx = await env({ profileDelay: 1200 });
      await open(ctx, "/dashboard");
      const { page } = ctx;
      await check("a slow profile load: the dialog announces «Cargando tu perfil…» and then shows the data", async () => {
        await page.getByRole("button", { name: /^Cuenta: / }).click();
        await page.getByRole("menuitem", { name: "Ver perfil" }).click();
        const dialog = page.getByRole("dialog", { name: "Tu perfil" });
        await dialog.waitFor({ state: "visible" });
        assert.ok(await dialog.getByRole("status").filter({ hasText: "Cargando tu perfil…" }).isVisible());
        await shot(ctx, "08-profile-loading");
        await eventually(async () => /Nombre\s+Ana Pérez/.test(await dialog.innerText()), "profile after loading", 5000);
      });
      await noProblems(ctx);
      await ctx.context.close();
    }

    // ---------------------------------------------------------------- mobile, legacy shell
    console.log("[phase:mobile legacy shell]");
    {
      const ctx = await env({ viewport: { width: 375, height: 740 }, target: "none" });
      await open(ctx, "/dashboard");
      const { page } = ctx;

      await check("header: labelled icon shortcuts to «Espacios de trabajo» and «Credenciales» with touch-sized targets, nothing overflows, sidebar links hidden", async () => {
        const link = page.locator('header a[data-slot="workspace-shortcut"][data-nav="credentials"]');
        await link.waitFor({ state: "visible" });
        assert.equal(await link.getAttribute("aria-label"), "Credenciales");
        assert.equal(await link.getAttribute("href"), CREDENTIALS_PATH);
        assert.equal(await page.locator('header a[data-slot="workspace-shortcut"][data-nav="workspaces"]').getAttribute("href"), "/workspaces");
        const box = await link.boundingBox();
        assert.ok(box.height >= 40 && box.width >= 40, `target ${box.width}x${box.height}`);
        assert.ok(box.x >= 0 && box.x + box.width <= 375, "inside the viewport");
        assert.equal(await page.locator('aside a[data-nav="credentials"]').isVisible(), false);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, "no horizontal scroll");
        const trigger = page.getByRole("button", { name: "Cuenta: Ana Pérez" });
        const triggerBox = await trigger.boundingBox();
        assert.ok(box.x + box.width < triggerBox.x, "does not collide with the account trigger");
        await shot(ctx, "09-mobile-header");
      });

      await check("bottom bar keeps its 7 tabs: no «Credenciales» tab", async () => {
        const bottom = page.locator("nav.fixed");
        assert.equal(await bottom.locator("a").count(), 7);
        assert.equal(await bottom.getByText("Credenciales").count(), 0);
      });

      await check("compact account menu: «Ver perfil» opens a dialog that fits the screen and returns focus to the compact trigger", async () => {
        const trigger = page.getByRole("button", { name: "Cuenta: Ana Pérez" });
        await trigger.click();
        await page.getByRole("menuitem", { name: "Ver perfil" }).click();
        const dialog = page.getByRole("dialog", { name: "Tu perfil" });
        await dialog.waitFor({ state: "visible" });
        const box = await dialog.boundingBox();
        assert.ok(box.x >= 0 && box.x + box.width <= 375 && box.y >= 0 && box.y + box.height <= 740, `dialog box ${JSON.stringify(box)}`);
        assert.match(await dialog.innerText(), /ana\.perez@example\.com/);
        await shot(ctx, "10-mobile-profile");
        await dialog.getByRole("button", { name: "Cerrar" }).click();
        await dialog.waitFor({ state: "hidden" });
        assert.equal(await focusedSlot(page), "account-menu-trigger");
        assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("data-compact")), "true");
      });

      await check("tapping the shortcut lands on /workspaces/credentials with a clear explanation (workspaces exist, none chosen for the user)", async () => {
        await page.locator('header a[data-slot="workspace-shortcut"][data-nav="credentials"]').click();
        await page.waitForURL(`${ORIGIN}${CREDENTIALS_PATH}`);
        await page.waitForFunction(() => window.__hydrated === true);
        assert.match(await page.locator('[data-slot="credentials-hint"]').innerText(), /Entrá a uno de la lista/);
        await shot(ctx, "11-mobile-workspaces");
      });
      await noProblems(ctx);
      await ctx.context.close();
    }

    console.log("[phase:done]");
  } catch (error) {
    console.error("[phase:fatal]", error);
    results.push({ name: "harness", ok: false, error });
  } finally {
    clearTimeout(deadline);
    if (browser) await browser.close();
  }
  const failed = results.filter((result) => !result.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  process.exit(failed.length ? 1 : 0);
})();
