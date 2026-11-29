/* Standalone local fixture: node src/components/workspace-navigation-browser-harness.cjs (from the repo root).           */
/* Server-renders the REAL legacy AppShell and the REAL workspace screens (overview, credentials, settings), hydrates them */
/* in Chromium and drives them: switching from the dashboard, the three separate destinations, and which screen alone     */
/* offers connect actions. Desktop and 375px.                                                                             */
/* Isolated: no application server, backend, database, OAuth, ACL or real credentials. Every request goes to an in-process */
/* Playwright route on a fake origin that plays the server (the active workspace is a cookie-like value it keeps and      */
/* serves back, so a navigation after a switch really renders the new workspace). Only `next/link` and `next/navigation`   */
/* are replaced (they need the Next runtime); `router.refresh()` re-reads the mock server data without remounting, as the */
/* real one re-renders server props without losing client state.                                                          */
/* Set WORKSPACES_HARNESS_SCREENSHOTS=<dir> to also write screenshots.                                                    */
/* eslint-disable @typescript-eslint/no-require-imports */
const { build } = require("esbuild");
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ORIGIN = "http://workspaces.test";
const src = path.resolve(__dirname, "../");
const shots = process.env.WORKSPACES_HARNESS_SCREENSHOTS;

const A = "11111111-1111-4111-8111-111111111111"; // the workspace that owns the existing history
const B = "22222222-2222-4222-8222-222222222222";
const C = "33333333-3333-4333-8333-333333333333";
const NAMES = { [A]: "AI Growth", [B]: "Marca B", [C]: "Marca C" };
const WORKSPACES = [A, B, C].map((id) => ({ id, name: NAMES[id], logoUrl: null }));

// Independent oracle, spelled out on purpose (not imported from the app).
const LEGACY_PAGES = ["/dashboard", "/content", "/scripts", "/calendar", "/audience", "/agents", "/account"];
const SCREENS = { "/workspaces": "overview", "/credentials": "credentials", "/workspaces/settings": "settings" };
const LEGACY_NAV = [["/dashboard", "Dashboard"], ["/content", "Biblioteca"], ["/calendar", "Calendario"], ["/scripts", "Guiones"], ["/audience", "Público"], ["/agents", "Agentes"], ["/workspaces", "Espacios de trabajo"], ["/credentials", "Credenciales"], ["/account", "Settings"]];
const KEYS = [
  "INSTAGRAM_CLIENT_ID", "INSTAGRAM_CLIENT_SECRET", "INSTAGRAM_ACCESS_TOKEN", "INSTAGRAM_USER_ID",
  "TIKTOK_CLIENT_KEY", "TIKTOK_CLIENT_SECRET", "YOUTUBE_CLIENT_ID", "YOUTUBE_CLIENT_SECRET",
  "OPENROUTER_API_KEY_ANALYSIS", "OPENROUTER_API_KEY_TRANSCRIPTION",
];
const FAKE_TYPED = "FAKE-TYPED-VALUE-001";
// The API only, not the page documents.
const API_CREDENTIALS = /^\/api\/workspaces\/[^/]+\/credentials$/;
const API_CONNECTIONS = /^\/api\/workspaces\/[^/]+\/connections$/;

const COMMON = `
import { useEffect, useState } from "react";
import { AppShell } from "@/components/app-shell";
import { WorkspacesApp } from "@/app/workspaces/workspaces-app";
import { CredentialsApp } from "@/app/workspaces/credentials-app";
import { SettingsApp } from "@/app/workspaces/settings-app";

export function Harness({ config }) {
  const [data, setData] = useState(config.data);
  if (typeof window !== "undefined") {
    // What router.refresh() does in the real app: the server data (cookie) is read again, client state is kept.
    window.__refresh = () => {
      window.__refreshCalls = (window.__refreshCalls || 0) + 1;
      fetch("/__server-data").then((response) => response.json()).then(setData);
    };
  }
  useEffect(() => { window.__hydrated = true; }, []);
  const common = { workspaces: data.workspaces, activeWorkspaceId: data.active, legacyWorkspaceId: data.legacy };
  const body = config.screen === "overview" ? <WorkspacesApp {...common} />
    : config.screen === "credentials" ? <CredentialsApp {...common} />
    : config.screen === "settings" ? <SettingsApp {...common} callback={config.callback} />
    : <p data-slot="legacy-content">{config.legacyText}</p>;
  return <AppShell>{body}</AppShell>;
}
`;
const SERVER_ENTRY = `${COMMON}
import { renderToString } from "react-dom/server";
export const renderHtml = (config) => { globalThis.__PATHNAME = config.pathname; return renderToString(<Harness config={config} />); };
`;
const CLIENT_ENTRY = `${COMMON}
import { hydrateRoot } from "react-dom/client";
hydrateRoot(document.getElementById("app"), <Harness config={window.__CONFIG} />);
`;

// Virtual stand-ins for the two Next modules that need the framework runtime. Nothing else is replaced.
const nextShims = {
  name: "next-shims",
  setup(b) {
    b.onResolve({ filter: /^next\/(navigation|link)$/ }, (args) => ({ path: args.path, namespace: "next-shim" }));
    b.onLoad({ filter: /.*/, namespace: "next-shim" }, (args) => ({
      loader: "js",
      resolveDir: path.resolve(src, ".."),
      contents:
        args.path === "next/navigation"
          ? `const record = (name, href) => { window[name] = (window[name] || []).concat(href); };
             const router = {
               refresh: () => window.__refresh && window.__refresh(),
               push: (href) => { record("__pushed", href); window.location.assign(href); },
               replace: (href) => { record("__replaced", href); window.location.replace(href); },
               prefetch: (href) => record("__prefetched", href),
             };
             export const useRouter = () => router;
             export const usePathname = () => (typeof window !== "undefined" ? window.location.pathname : globalThis.__PATHNAME);
             export const useSearchParams = () => new URLSearchParams();`
           : `import React from "react";
             export const useLinkStatus = () => ({ pending: false });
             export default function Link({ href, children, prefetch, ...rest }) { return React.createElement("a", { href, "data-fixture-prefetch": String(prefetch), ...rest }, children); }`,
    }));
  },
};

async function bundle(contents, platform, format) {
  const result = await build({
    stdin: { contents, resolveDir: __dirname, loader: "tsx", sourcefile: "workspace-navigation-harness.tsx" },
    bundle: true,
    write: false,
    metafile: true,
    jsx: "automatic",
    platform,
    format,
    plugins: [nextShims],
    alias: { "@": src },
    define: { "process.env.NODE_ENV": '"development"' },
    outfile: path.join(__dirname, "__workspace-navigation-harness.js"),
  });
  return { text: result.outputFiles[0].text, inputs: Object.keys(result.metafile.inputs).map((file) => file.replaceAll("\\", "/")) };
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

async function eventually(check, label, timeout = 5000) {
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
  const deadline = setTimeout(() => { console.error("[phase:timeout]"); process.exit(1); }, 175000);
  const results = [];
  try {
    console.log("[phase:bundle]");
    const client = await bundle(CLIENT_ENTRY, "browser", "iife");
    const serverModule = { exports: {} };
    new Function("module", "exports", "require", (await bundle(SERVER_ENTRY, "node", "cjs")).text)(serverModule, serverModule.exports, require);

    // Browser-safety evidence: server-only pieces never reach the browser bundle.
    const includes = (needle) => client.inputs.some((file) => file.includes(needle));
    assert.equal(includes("node_modules/server-only"), false, "the browser bundle must not contain `server-only`");
    for (const serverFile of ["src/app/workspaces/workspaces-data.ts", "src/lib/workspaces.ts", "src/lib/legacy-workspace-binding.ts", "src/lib/supabase/admin.ts", "src/app/workspaces/settings/page.tsx"]) {
      assert.equal(includes(serverFile), false, `the browser bundle must not contain ${serverFile}`);
    }
    assert.equal(includes("src/components/workspaces/workspace-navigation.ts"), true, "the pure navigation model is what the browser needs");
    assert.equal(includes("src/app/workspaces/settings-model.ts"), false, "the redirect decision belongs to the server page only");
    console.log(`[phase:bundle] browser bundle: ${client.inputs.length} modules, no server-only, no workspace loader, no server page`);

    const css = await compileCss();
    const documentHtml = (config, { theme = "light", script = true } = {}) =>
      `<!doctype html><html lang="es" data-theme="${theme}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style></head><body class="bg-background text-foreground"><div id="app">${serverModule.exports.renderHtml(config)}</div>${script ? `<script>window.__CONFIG = ${JSON.stringify(config)};</script><script src="/bundle.js"></script>` : ""}</body></html>`;

    console.log("[phase:launch]");
    browser = await chromium.launch({ headless: true });
    if (shots) fs.mkdirSync(shots, { recursive: true });

    /** One isolated browser context with its own mock server, request log and console log. */
    async function env({
      viewport = { width: 1280, height: 800 },
      path: startPath = "/dashboard",
      active = B,
      legacy = A,
      theme = "light",
      navMode = "ok",
      activateMode = "ok",
      providers = { instagram: true, tiktok: true, youtube: false },
      configured = {},
      goto = true,
    } = {}) {
      const state = { active, legacy, navMode, activateMode, providers, holds: {} };
      const context = await browser.newContext({ viewport });
      const page = await context.newPage();
      const log = [];
      const problems = [];
      const hold = (name) => {
        let release;
        const promise = new Promise((resolve) => { release = resolve; });
        state.holds[name] = { promise, release };
        return state.holds[name];
      };
      if (navMode === "hang") hold("navigation");

      const serverData = () => ({ workspaces: WORKSPACES, active: state.active, legacy: state.legacy });
      const callbackOf = (url) => {
        // A harness-side reading of what an OAuth return leaves (kept independent of the app's own parser).
        const connected = url.searchParams.get("connected");
        const workspaceId = url.searchParams.get("workspaceId");
        const valid = WORKSPACES.some((workspace) => workspace.id === workspaceId) ? workspaceId : null;
        if (url.searchParams.get("error") === "oauth") return { kind: "error", workspaceId: valid };
        if (["instagram", "tiktok", "youtube"].includes(connected)) return { kind: "connected", platform: connected, workspaceId: valid };
        return null;
      };

      await context.route(`${ORIGIN}/**`, async (route) => {
        try {
          const request = route.request();
          const url = new URL(request.url());
          const method = request.method();
          log.push({ method, path: url.pathname, search: url.search, type: request.resourceType(), body: request.postData() });
          const json = (status, body) => route.fulfill({ status, contentType: "application/json", headers: { "cache-control": "private, no-store" }, body: JSON.stringify(body) });

          if (url.pathname === "/bundle.js") return route.fulfill({ status: 200, contentType: "text/javascript", body: client.text });
          if (url.pathname === "/favicon.ico") return route.fulfill({ status: 204 });
          if (url.pathname === "/api/auth/profile") return json(200, { profile: { name: "Ana Pérez", email: null, avatarUrl: null } });
          if (url.pathname === "/__server-data") return json(200, serverData());

          if (url.pathname === "/api/workspaces/navigation" && method === "GET") {
            if (state.holds.navigation) await state.holds.navigation.promise;
            if (state.navMode === "503") return json(503, { error: "Unavailable" });
            if (state.navMode === "401") return json(401, { error: "Unauthorized" });
            return json(200, {
              workspaces: WORKSPACES,
              activeWorkspaceId: state.active,
              ...(state.legacy ? { legacyWorkspaceId: state.legacy } : {}),
            });
          }
          if (url.pathname === "/api/workspaces/active" && method === "POST") {
            if (state.holds.activate) await state.holds.activate.promise;
            if (state.activateMode === "500") return json(500, { error: "SECRET-RAW-SERVER-TEXT" });
            const { workspaceId } = JSON.parse(request.postData() ?? "{}");
            if (!WORKSPACES.some((workspace) => workspace.id === workspaceId)) return json(404, { error: "Not found" });
            state.active = workspaceId; // the cookie
            return route.fulfill({ status: 204 });
          }

          const api = /^\/api\/workspaces\/([^/]+)\/(credentials|connections)$/.exec(url.pathname);
          if (api) {
            const [, id, kind] = api;
            if (kind === "connections") {
              return json(200, {
                connections: id === B ? [{ id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", platform: "instagram", accountUsername: "marca_b", displayName: "Marca B IG", status: "active" }] : [],
                providers: state.providers,
              });
            }
            return json(200, { credentials: Object.fromEntries(KEYS.map((key) => [key, { configured: (configured[id] ?? []).includes(key) }])) });
          }
          // The provider's start URL: a stub that proves nothing was started by merely showing the link.
          if (url.pathname.startsWith("/api/oauth/")) return route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>oauth start stub</title><p>oauth</p>" });

          const base = { data: serverData(), pathname: url.pathname };
          if (SCREENS[url.pathname]) {
            return route.fulfill({
              status: 200,
              contentType: "text/html",
              body: documentHtml({ ...base, screen: SCREENS[url.pathname], callback: SCREENS[url.pathname] === "settings" ? callbackOf(url) : null }, { theme }),
            });
          }
          if (LEGACY_PAGES.includes(url.pathname)) {
            return route.fulfill({ status: 200, contentType: "text/html", body: documentHtml({ ...base, screen: "legacy", legacyText: `legacy page ${url.pathname}` }, { theme }) });
          }
          return route.fulfill({ status: 404, contentType: "text/html", body: "<!doctype html><title>not found</title>" });
        } catch {
          /* the page cancelled this request (navigation): there is nobody left to answer */
        }
      });
      page.on("pageerror", (error) => problems.push(`pageerror: ${error.message}`));
      page.on("console", (message) => {
        if ((message.type() === "error" || message.type() === "warning") && !/Failed to load resource/.test(message.text())) {
          problems.push(`console.${message.type()}: ${message.text()}`);
        }
      });
      if (goto) {
        await page.goto(`${ORIGIN}${startPath}`);
        await page.waitForFunction(() => window.__hydrated === true);
      }

      const e = {
        page, state, log, problems, hold,
        main: page.locator("main"),
        aside: page.locator("aside"),
        // The shell's header (the page body has its own <header> too).
        header: page.locator("header").first(),
        h1: page.locator("h1"),
        requests: (method, pattern) => log.filter((entry) => entry.method === method && pattern.test(entry.path)),
        /** Only what the CURRENT page made: everything after its own document request. */
        pageRequests: (method, pattern) => {
          const start = log.map((entry) => entry.type).lastIndexOf("document");
          return log.slice(Math.max(start, 0)).filter((entry) => entry.method === method && pattern.test(entry.path));
        },
        paths: () => log.map((entry) => `${entry.method} ${entry.path}`),
        close: () => context.close(),
      };
      e.switcher = () => page.locator('[data-slot="workspace-switcher"]:visible').first();
      /** What the user does: open the visible switcher and choose a workspace by name. */
      e.switchTo = async (name) => {
        // A menu that was just closed stays mounted for its exit animation (~100ms); Radix treats a click on the trigger
        // in that window as an outside click and closes the new menu again. A person cannot click that fast: wait it out.
        await page.waitForFunction(() => document.querySelector('[role="menu"]') === null);
        await e.switcher().click();
        await page.getByRole("menuitemradio", { name, exact: true }).click();
      };
      e.pathname = () => new URL(page.url()).pathname;
      e.connectLinks = () => page.locator('a[href^="/api/oauth/"]').count();
      e.overflow = () => page.evaluate(() => ({
        documentOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        mainOverflow: (document.querySelector("main")?.scrollWidth ?? 0) - (document.querySelector("main")?.clientWidth ?? 0),
      }));
      e.ready = async () => { await page.waitForFunction(() => window.__hydrated === true); };
      return e;
    }

    const shot = async (e, name) => {
      if (!shots) return;
      await e.page.waitForTimeout(350);
      await e.page.screenshot({ path: path.join(shots, `${name}.png`) });
    };

    async function test(name, fn) {
      if (process.env.HARNESS_ONLY && !name.includes(process.env.HARNESS_ONLY)) return;
      const started = Date.now();
      try {
        await fn();
        results.push({ name, ok: true });
        console.log(`  PASS ${name} (${Date.now() - started}ms)`);
      } catch (error) {
        results.push({ name, ok: false });
        console.error(`  FAIL ${name}\n       ${String(error.stack ?? error).split("\n").slice(0, 8).join("\n       ")}`);
      }
    }

    const hrefsOf = (locator) => locator.evaluateAll((nodes) => nodes.map((node) => node.getAttribute("href")));
    const noLeakTo = (e, pattern) => assert.equal(e.log.some((entry) => pattern.test(entry.path)), false, `no request to ${pattern}`);

    /** What each screen is allowed to mount, checked against the DOM and the requests it really made. */
    async function expectScreen(e, screen) {
      const has = (selector) => e.page.locator(selector).count();
      const connections = await has('[data-slot="workspace-connections"]');
      const credentials = await has('[data-slot="workspace-credentials"]');
      assert.equal(connections, screen === "settings" ? 1 : 0, `${screen}: social accounts section`);
      assert.equal(credentials, screen === "credentials" ? 1 : 0, `${screen}: credentials section`);
      const text = await e.page.evaluate(() => document.body.innerText);
      assert.equal(/Cuentas conectadas|Conectar cuenta|Añadir otra cuenta/.test(text), screen === "settings", `${screen}: account wording`);
      assert.equal(/no hay cuentas|sin cuentas|Todavía no conectaste/i.test(text), false, `${screen}: no «no accounts» message of an empty list`);
      assert.equal(await e.connectLinks() > 0, screen === "settings", `${screen}: connect actions (${await e.connectLinks()})`);
      if (screen !== "settings") assert.equal(e.pageRequests("GET", API_CONNECTIONS).length, 0, `${screen}: no accounts request`);
      if (screen !== "credentials") assert.equal(e.pageRequests("GET", API_CREDENTIALS).length, 0, `${screen}: no credentials request`);
      assert.equal(await e.page.locator('input[type="password"]').count() > 0, screen === "credentials", `${screen}: credentials fields`);
      assert.equal(await e.page.locator('input[type="file"]').count(), screen === "overview" ? 1 : 0, `${screen}: logo uploader`);
    }

    console.log("[phase:tests]");

    // ───────────────────────────── legacy chrome: dashboard ─────────────────────────────

    await test("desktop dashboard: the switcher takes the brand's place once the navigation is read (one GET), and the three destinations are separate links", async () => {
      const e = await env({ path: "/dashboard", active: A });
      await eventually(async () => (await e.aside.locator('[data-slot="workspace-switcher"]').count()) === 1, "switcher in the sidebar");
      assert.equal(await e.aside.locator('[data-slot="brand"]').count(), 0, "the brand is gone once the switcher is there");
      assert.equal(await e.aside.locator('[data-slot="workspace-switcher"]').getAttribute("aria-label"), "Espacio de trabajo: AI Growth");
      assert.equal(e.requests("GET", /^\/api\/workspaces\/navigation$/).length, 1, "the navigation is read once");

      const nav = e.aside.locator("nav");
      assert.deepEqual(
        await nav.locator("a").evaluateAll((nodes) => nodes.map((node) => [node.getAttribute("href"), node.textContent.trim()])),
        LEGACY_NAV,
      );
      assert.equal(await nav.locator('[aria-current="page"]').count(), 1);
      assert.equal(await nav.locator('[aria-current="page"]').getAttribute("href"), "/dashboard");
      // The header switcher is for small screens: not visible next to the sidebar.
      assert.equal(await e.header.locator('[data-slot="header-workspace"]').isVisible(), false);
      assert.equal(await e.page.locator('[data-slot="workspace-shortcuts"]').isVisible(), false);

      // Nothing of the workspace flow was requested or prefetched just by being on the dashboard, and nothing can be connected here.
      assert.equal(e.log.some((entry) => /^\/workspaces/.test(entry.path)), false, "no document request to /workspaces*");
      noLeakTo(e, /^\/api\/workspaces\/[^/]+\/(connections|credentials)$/);
      assert.equal(await e.connectLinks(), 0, "no connect action on the dashboard");
      const prefetched = await e.page.evaluate(() => window.__prefetched || []);
      assert.equal(prefetched.some((href) => href.startsWith("/workspaces") || href === "/credentials"), false, `no workspace routes prefetched: ${JSON.stringify(prefetched)}`);
      await shot(e, "desktop-dashboard");
      assert.deepEqual(e.problems, []);
      await e.close();
    });

    await test("desktop dashboard: choosing another workspace posts it, then goes straight to /workspaces with that workspace (no dashboard refresh in between)", async () => {
      const e = await env({ path: "/dashboard", active: A });
      await eventually(async () => (await e.switcher().getAttribute("aria-label")) === "Espacio de trabajo: AI Growth", "AI Growth is shown as active");
      await Promise.all([e.page.waitForURL(`${ORIGIN}/workspaces`), e.switchTo("Marca B")]);
      await e.ready();
      const posts = e.requests("POST", /^\/api\/workspaces\/active$/);
      assert.equal(posts.length, 1);
      assert.deepEqual(JSON.parse(posts[0].body), { workspaceId: B });
      assert.equal(e.state.active, B, "the cookie was set by the POST");
      assert.equal(await e.h1.innerText(), "Marca B");
      assert.equal(await e.switcher().getAttribute("aria-label"), "Espacio de trabajo: Marca B");
      // Order of what the browser did after the click: the POST, then the new page. The dashboard was never re-read.
      const after = e.paths().slice(e.paths().indexOf("POST /api/workspaces/active"));
      assert.equal(after.includes("GET /dashboard"), false, `the dashboard was not requested again: ${JSON.stringify(after)}`);
      assert.equal(after.includes("GET /workspaces"), true);
      assert.equal(await e.page.evaluate(() => window.__refreshCalls || 0), 0, "a move, not a refresh of the old page");
      await shot(e, "desktop-after-switch");
      assert.deepEqual(e.problems, []);
      await e.close();
    });

    await test("dashboard: choosing the history workspace again changes nothing visible (it stays, re-reads this page)", async () => {
      const e = await env({ path: "/dashboard", active: A });
      await eventually(async () => (await e.switcher().getAttribute("aria-label")) === "Espacio de trabajo: AI Growth", "ready");
      await e.switcher().click();
      // The active one is already checked: choosing it is a no-op by design.
      await e.page.getByRole("menuitemradio", { name: "AI Growth", exact: true }).click();
      await e.page.waitForTimeout(300);
      assert.equal(e.pathname(), "/dashboard");
      assert.equal(e.requests("POST", /^\/api\/workspaces\/active$/).length, 0, "nothing to post for the workspace that is already active");
      assert.deepEqual(e.problems, []);
      await e.close();
    });

    await test("a switch that fails stays on the dashboard with a fixed alert, never the server text, and the switcher is usable again", async () => {
      const e = await env({ path: "/dashboard", active: A, activateMode: "500" });
      await eventually(async () => (await e.switcher().getAttribute("aria-label")) === "Espacio de trabajo: AI Growth", "ready");
      await e.switchTo("Marca B");
      const alert = e.page.locator('[data-slot="workspace-switch-error"]');
      await alert.waitFor();
      assert.equal((await alert.innerText()).trim(), "No pudimos cambiar de espacio de trabajo. Probá de nuevo.");
      assert.equal(await e.page.evaluate(() => document.body.innerText.includes("SECRET-RAW-SERVER-TEXT")), false);
      assert.equal(e.pathname(), "/dashboard");
      assert.equal(await e.switcher().getAttribute("aria-busy"), null, "not stuck busy");
      assert.equal(await e.switcher().isDisabled(), false);
      assert.equal(await e.switcher().getAttribute("aria-label"), "Espacio de trabajo: AI Growth", "the old one is still the active one");
      await alert.getByRole("button", { name: "Cerrar aviso" }).click();
      assert.equal(await alert.count(), 0);
      assert.deepEqual(e.problems, []);
      await e.close();
    });

    await test("while the navigation loads, and if it cannot be read, the brand stays and the links already work (no error, no retry storm)", async () => {
      const slow = await env({ path: "/dashboard", navMode: "hang" });
      assert.equal(await slow.aside.locator('[data-slot="brand"]').isVisible(), true);
      assert.equal(await slow.aside.locator('[data-slot="workspace-switcher"]').count(), 0);
      assert.equal(await slow.header.locator('[data-slot="header-brand"]').count(), 1);
      assert.equal(await slow.page.locator('[data-slot="workspace-switch-error"]').count(), 0);
      // Not blocked: a destination can be opened before the answer ever arrives.
      await Promise.all([slow.page.waitForURL(`${ORIGIN}/credentials`), slow.aside.getByRole("link", { name: "Credenciales" }).click()]);
      slow.state.holds.navigation.release();
      assert.deepEqual(slow.problems, []);
      await slow.close();

      const down = await env({ path: "/dashboard", navMode: "503" });
      await down.page.waitForTimeout(400);
      assert.equal(down.requests("GET", /^\/api\/workspaces\/navigation$/).length, 1, "one attempt, no retry loop");
      assert.equal(await down.aside.locator('[data-slot="brand"]').isVisible(), true);
      assert.equal(await down.aside.locator('[data-slot="workspace-switcher"]').count(), 0);
      assert.equal(await down.aside.getByText("AI Growth", { exact: true }).isVisible(), true);
      assert.equal(await down.page.locator('[data-slot="workspace-switch-error"]').count(), 0, "a failed read is silent: the fallback is the brand");
      await Promise.all([down.page.waitForURL(`${ORIGIN}/workspaces`), down.aside.getByRole("link", { name: "Espacios de trabajo" }).click()]);
      assert.deepEqual(down.problems, []);
      await down.close();
    });

    await test("with the sidebar collapsed the switcher moves to the header (a controlled fallback) and the sidebar leaves the tab order", async () => {
      const e = await env({ path: "/dashboard", active: A });
      await eventually(async () => (await e.switcher().getAttribute("aria-label")) === "Espacio de trabajo: AI Growth", "ready");
      assert.equal(await e.header.locator('[data-slot="header-workspace"]').isVisible(), false);
      await e.page.getByRole("button", { name: "Ocultar navegación" }).click();
      await eventually(async () => e.aside.evaluate((node) => node.inert === true), "the collapsed sidebar is inert");
      // Collapsed means zero width and transparent (Playwright still counts opacity:0 as «visible», so measure it).
      await eventually(async () => e.aside.evaluate((node) => node.getBoundingClientRect().width <= 1 && getComputedStyle(node).opacity === "0"), "the sidebar is collapsed (the 1px is its own border)");
      await e.aside.locator('[data-slot="workspace-switcher"]').focus({ timeout: 500 }).catch(() => undefined);
      assert.equal(await e.page.evaluate(() => document.activeElement?.closest("aside") === null), true, "an inert sidebar cannot hold focus");
      await e.page.keyboard.press("Tab");
      assert.equal(await e.page.evaluate(() => document.activeElement?.closest("aside") === null), true, "Tab never enters the collapsed sidebar");
      const headerSwitcher = e.header.locator('[data-slot="workspace-switcher"]');
      assert.equal(await headerSwitcher.isVisible(), true, "the header switcher takes over");
      assert.equal(await headerSwitcher.getAttribute("data-compact"), "true");
      await headerSwitcher.click();
      await e.page.getByRole("menuitemradio", { name: "Marca C", exact: true }).waitFor();
      await Promise.all([e.page.waitForURL(`${ORIGIN}/workspaces`), e.page.getByRole("menuitemradio", { name: "Marca C", exact: true }).click()]);
      await e.ready();
      assert.equal(e.state.active, C);
      assert.equal(await e.aside.evaluate((node) => node.inert), true);
      assert.equal(await headerSwitcher.isVisible(), true);
      await e.page.getByRole("button", { name: "Mostrar navegación" }).click();
      assert.equal(await e.aside.evaluate((node) => node.inert), false);
      assert.deepEqual(e.problems, []);
      await e.close();
    });

    await test("desktop keyboard: the switcher opens with Enter and an item is chosen with Enter; Tab then reaches the three destinations, each with a visible focus indicator", async () => {
      const e = await env({ path: "/dashboard", active: A });
      await eventually(async () => (await e.switcher().getAttribute("aria-label")) === "Espacio de trabajo: AI Growth", "ready");
      await e.switcher().focus();
      const seen = [];
      for (let i = 0; i < 12; i += 1) {
        await e.page.keyboard.press("Tab");
        seen.push(await e.page.evaluate(() => document.activeElement.getAttribute("href")));
      }
      for (const href of ["/workspaces", "/credentials", "/account"]) assert.equal(seen.includes(href), true, `Tab reaches ${href}: ${JSON.stringify(seen)}`);
      assert.equal(seen.indexOf("/workspaces") < seen.indexOf("/credentials") && seen.indexOf("/credentials") < seen.indexOf("/account"), true, "in visual order");
      await e.aside.getByRole("link", { name: "Credenciales" }).focus();
      await e.page.keyboard.press("Shift+Tab");
      await e.page.keyboard.press("Tab");
      const ring = await e.page.evaluate(() => {
        const style = getComputedStyle(document.activeElement);
        return { text: document.activeElement.textContent.trim(), visible: document.activeElement.matches(":focus-visible"), outline: style.outlineStyle, outlineWidth: style.outlineWidth, shadow: style.boxShadow };
      });
      assert.equal(ring.text, "Credenciales");
      assert.equal(ring.visible && (ring.outline !== "none" || ring.shadow !== "none"), true, `a focus indicator is painted: ${JSON.stringify(ring)}`);

      await e.switcher().focus();
      await e.page.keyboard.press("Enter");
      await e.page.getByRole("menuitemradio", { name: "Marca B", exact: true }).focus();
      await Promise.all([e.page.waitForURL(`${ORIGIN}/workspaces`), e.page.keyboard.press("Enter")]);
      assert.equal(e.state.active, B);
      assert.deepEqual(e.problems, []);
      await e.close();
    });

    // ───────────────────────────── workspace flow: three separate screens ─────────────────────────────

    await test("AI Growth: Dashboard and Guiones lead to the same chrome on /credentials and /workspaces, on desktop and mobile", async () => {
      for (const [start, viewport] of [["/dashboard", { width: 1280, height: 800 }], ["/scripts", { width: 375, height: 667 }]]) {
        const e = await env({ path: start, viewport, active: A });
        await eventually(async () => (await e.switcher().getAttribute("aria-label")) === "Espacio de trabajo: AI Growth", "AI Growth switcher");
        const sidebar = () => hrefsOf(e.aside.locator("nav a"));
        const bottom = () => hrefsOf(e.page.locator('nav[aria-label="Navegación móvil"] a'));
        const baselineSidebar = await sidebar();
        const baselineBottom = await bottom();
        assert.deepEqual(baselineSidebar, LEGACY_NAV.map(([href]) => href));
        assert.equal(baselineBottom.length, 7);
        const destinations = viewport.width > 1024 ? e.aside : e.header;
        for (const [label, href] of [["Credenciales", "/credentials"], ["Espacios de trabajo", "/workspaces"]]) {
          const link = destinations.getByRole("link", { name: label });
          assert.equal(await link.getAttribute("href"), href);
          assert.equal(await link.getAttribute("data-fixture-prefetch"), "false");
          await Promise.all([e.page.waitForURL(`${ORIGIN}${href}`), link.click()]);
          await e.ready();
          assert.deepEqual(await sidebar(), baselineSidebar);
          assert.deepEqual(await bottom(), baselineBottom);
          assert.equal(await e.aside.count(), 1);
          assert.equal(await e.main.count(), 1);
          assert.equal(e.pageRequests("GET", /^\/api\/workspaces\/navigation$/).length, 0);
          assert.equal(await e.switcher().getAttribute("aria-label"), "Espacio de trabajo: AI Growth");
        }
        assert.deepEqual(e.problems, []);
        await e.close();
      }
    });

    await test("desktop: Espacios de trabajo, Credenciales and Settings are three different pages; each mounts only its own sections and makes only its own requests", async () => {
      const e = await env({ path: "/workspaces", active: B });
      const sidebarLinks = async () => e.aside.locator("nav a").evaluateAll((nodes) => nodes.map((node) => [node.getAttribute("href"), node.textContent.trim(), node.getAttribute("aria-current")]));

      // 1) Overview: management only.
      assert.deepEqual(await sidebarLinks(), [["/workspaces", "Espacios de trabajo", "page"], ["/credentials", "Credenciales", null], ["/workspaces/settings", "Settings", null]]);
      assert.equal(await e.h1.innerText(), "Marca B");
      assert.equal(await e.page.locator("h2").evaluateAll((nodes) => nodes.map((node) => node.textContent.trim())).then((all) => all.join("|")), "Logo|Tus espacios de trabajo");
      await expectScreen(e, "overview");
      await e.page.waitForTimeout(250);
      await expectScreen(e, "overview");
      await shot(e, "desktop-overview");

      // 2) Credentials: only the form of the active workspace.
      await Promise.all([e.page.waitForURL(`${ORIGIN}/credentials`), e.aside.getByRole("link", { name: "Credenciales" }).click()]);
      await e.ready();
      await e.page.locator('[data-slot="workspace-credentials"] form').waitFor();
      assert.deepEqual(await sidebarLinks(), [["/workspaces", "Espacios de trabajo", null], ["/credentials", "Credenciales", "page"], ["/workspaces/settings", "Settings", null]]);
      assert.equal(await e.h1.innerText(), "Marca B");
      await expectScreen(e, "credentials");
      assert.deepEqual(e.pageRequests("GET", API_CREDENTIALS).map((entry) => entry.path), [`/api/workspaces/${B}/credentials`]);
      assert.match(await e.page.locator('[data-slot="credentials-intro"]').innerText(), /andá a Settings\./);
      assert.equal(await e.page.locator('[data-slot="credentials-intro"] a').getAttribute("href"), "/workspaces/settings");
      await shot(e, "desktop-credentials");

      // 3) Settings: the only screen with connect actions.
      await Promise.all([e.page.waitForURL(`${ORIGIN}/workspaces/settings`), e.aside.getByRole("link", { name: "Settings" }).click()]);
      await e.ready();
      await e.page.locator('[data-slot="workspace-connections"]').waitFor();
      await eventually(async () => (await e.connectLinks()) > 0, "connect actions are there");
      assert.deepEqual(await sidebarLinks(), [["/workspaces", "Espacios de trabajo", null], ["/credentials", "Credenciales", null], ["/workspaces/settings", "Settings", "page"]]);
      assert.equal(await e.h1.innerText(), "Marca B");
      await expectScreen(e, "settings");
      assert.deepEqual(
        await hrefsOf(e.page.locator('a[href^="/api/oauth/"]')),
        [`/api/oauth/instagram/start?workspaceId=${B}`, `/api/oauth/tiktok/start?workspaceId=${B}`],
        "«Añadir otra cuenta» for Instagram and «Conectar cuenta» for TikTok, each for THIS workspace only (YouTube is unavailable)",
      );
      assert.deepEqual(e.pageRequests("GET", API_CONNECTIONS).map((entry) => entry.path), [`/api/workspaces/${B}/connections`]);
      assert.equal(e.log.some((entry) => entry.path.startsWith("/api/oauth/")), false, "showing the links starts nothing");
      await shot(e, "desktop-settings");

      // 4) Back to the overview: still no accounts, no credentials.
      await Promise.all([e.page.waitForURL(`${ORIGIN}/workspaces`), e.aside.getByRole("link", { name: "Espacios de trabajo" }).click()]);
      await e.ready();
      await expectScreen(e, "overview");
      assert.deepEqual(e.problems, []);
      await e.close();
    });

    await test("the workspace flow does not prefetch its three destinations", async () => {
      const e = await env({ path: "/workspaces", active: B });
      await e.page.waitForTimeout(250);
      assert.equal((await e.page.evaluate(() => window.__prefetched || [])).length, 0, "no router prefetch");
      assert.equal(await e.page.evaluate(() => (window.__pushed || []).length), 0);
      await Promise.all([e.page.waitForURL(`${ORIGIN}/workspaces/settings`), e.aside.getByRole("link", { name: "Settings" }).click()]);
      assert.equal(e.requests("GET", /^\/credentials$/).length, 0, "the credentials page was never requested ahead of time");
      assert.deepEqual(e.problems, []);
      await e.close();
    });

    await test("credentials: switching workspace stays on the page, loads only the new workspace's state, and nothing typed travels", async () => {
      const e = await env({ path: "/credentials", active: B, configured: { [B]: ["TIKTOK_CLIENT_KEY"], [C]: [] } });
      const section = e.page.locator('[data-slot="workspace-credentials"]');
      await section.locator("form").waitFor();
      assert.equal(await section.getByText("Guardada", { exact: true }).count(), 1, "B has one saved key");
      await e.page.getByLabel("Client ID de Instagram", { exact: true }).fill(FAKE_TYPED);

      await e.switchTo("Marca C");
      await eventually(async () => (await e.h1.innerText()) === "Marca C", "C is active");
      await section.locator("form").waitFor();
      assert.equal(e.pathname(), "/credentials", "same page for any workspace");
      assert.equal(await section.getByText("Guardada", { exact: true }).count(), 0, "C's own state");
      assert.equal(await e.page.getByLabel("Client ID de Instagram", { exact: true }).inputValue(), "", "the typed value stayed behind");
      assert.deepEqual(e.requests("GET", API_CREDENTIALS).map((entry) => entry.path), [`/api/workspaces/${B}/credentials`, `/api/workspaces/${C}/credentials`]);
      assert.equal(e.requests("GET", API_CONNECTIONS).length, 0);
      assert.equal(await e.page.evaluate((needle) => document.documentElement.outerHTML.includes(needle), FAKE_TYPED), false, "the typed value is nowhere in the page");
      assert.equal(await e.connectLinks(), 0);
      assert.deepEqual(e.problems, []);
      await e.close();
    });

    await test("Settings keeps being Settings: native → native stays, native → history workspace goes to /account, and back from /account to the native page", async () => {
      const e = await env({ path: "/workspaces/settings", active: B });
      await e.page.locator('[data-slot="workspace-connections"]').waitFor();
      assert.equal(await e.page.locator('[data-slot="workspace-connections"]').count(), 1);

      await e.switchTo("Marca C");
      await eventually(async () => (await e.h1.innerText()) === "Marca C", "C is active");
      assert.equal(e.pathname(), "/workspaces/settings");
      await e.page.locator('[data-slot="workspace-connections"]').waitFor();
      assert.equal(e.requests("GET", API_CONNECTIONS).map((entry) => entry.path).at(-1), `/api/workspaces/${C}/connections`);

      await Promise.all([e.page.waitForURL(`${ORIGIN}/account`), e.switchTo("AI Growth")]);
      await e.ready();
      assert.equal(await e.page.locator('[data-slot="legacy-content"]').innerText(), "legacy page /account");
      assert.equal(e.state.active, A);
      assert.equal(await e.aside.locator('nav [aria-current="page"]').getAttribute("href"), "/account", "Settings is the current page of the legacy chrome");
      await eventually(async () => (await e.switcher().getAttribute("aria-label")) === "Espacio de trabajo: AI Growth", "the switcher reads the history workspace");
      assert.equal(await e.connectLinks(), 0, "the legacy panel is not this harness's concern: no native connect actions leak into it");

      await Promise.all([e.page.waitForURL(`${ORIGIN}/workspaces/settings`), e.switchTo("Marca B")]);
      await e.ready();
      await e.page.locator('[data-slot="workspace-connections"]').waitFor();
      assert.equal(await e.h1.innerText(), "Marca B");
      assert.deepEqual(e.problems, []);
      await e.close();
    });

    await test("with the history workspace active, Settings points at /account in both navigations and the overview/credentials pages do not mount any accounts", async () => {
      const e = await env({ path: "/workspaces", active: A });
      assert.deepEqual(
        await e.aside.locator("nav a").evaluateAll((nodes) => nodes.map((node) => node.getAttribute("href"))),
        LEGACY_NAV.map(([href]) => href),
      );
      assert.equal(await e.page.locator('[data-slot="legacy-history"]').count(), 1);
      const history = await e.page.locator('[data-slot="legacy-link"]').evaluateAll((nodes) => nodes.map((node) => [node.getAttribute("href"), node.textContent.trim()]));
      assert.deepEqual(history, [["/dashboard", "Dashboard"], ["/content", "Biblioteca"], ["/scripts", "Guiones"], ["/calendar", "Calendario"], ["/account", "Settings"]]);
      const text = await e.main.innerText();
      assert.equal(/Cuentas anteriores|Cuentas conectadas|cuentas que conectaste antes/.test(text), false, "no duplicated-accounts note, no native list");
      await expectScreen(e, "overview");
      await Promise.all([e.page.waitForURL(`${ORIGIN}/credentials`), e.aside.getByRole("link", { name: "Credenciales" }).click()]);
      await e.ready();
      await e.page.locator('[data-slot="workspace-credentials"] form').waitFor();
      assert.equal(await e.h1.innerText(), "AI Growth");
      assert.equal(await e.page.locator('[data-slot="credentials-intro"] a').getAttribute("href"), "/account");
      await expectScreen(e, "credentials");
      assert.deepEqual(e.problems, []);
      await e.close();
    });

    await test("an OAuth return on Settings naming another workspace while the history one is active: the notice and an explicit «Activar», nothing changes by itself, the URL is cleaned", async () => {
      const e = await env({ path: `/workspaces/settings?connected=instagram&workspaceId=${B}`, active: A });
      const notice = e.page.locator('[data-slot="callback-notice"]');
      await notice.waitFor();
      assert.match(await notice.innerText(), /Volviste de Instagram para «Marca B», que no es el espacio de trabajo activo/);
      assert.equal(await e.h1.innerText(), "AI Growth", "not switched by the URL");
      assert.equal(e.requests("POST", /^\/api\/workspaces\/active$/).length, 0, "nothing activated without a click");
      assert.equal(await e.page.locator('[data-slot="workspace-connections"]').count(), 0, "no native list for the history workspace");
      assert.equal(await e.connectLinks(), 0);
      assert.equal(await e.page.locator('[data-slot="legacy-settings-link"]').getAttribute("href"), "/account");
      assert.equal(e.requests("GET", API_CONNECTIONS).length, 0);
      await eventually(async () => new URL(e.page.url()).search === "", "the OAuth parameters were removed from the URL");

      await notice.getByRole("button", { name: "Activar «Marca B»" }).click();
      await eventually(async () => (await e.h1.innerText()) === "Marca B", "B active after the explicit click");
      assert.equal(e.requests("POST", /^\/api\/workspaces\/active$/).length, 1);
      assert.equal(e.state.active, B);
      assert.equal(await e.page.locator('[data-slot="callback-notice"]').count(), 0, "the notice described the old workspace: gone");
      await e.page.locator('[data-slot="workspace-connections"]').waitFor();
      assert.equal(await e.page.locator('[data-slot="legacy-settings"]').count(), 0);
      assert.equal(e.pathname(), "/workspaces/settings");
      assert.deepEqual(e.problems, []);
      await e.close();
    });

    await test("no active workspace: Credenciales and Settings ask to choose or create one, with the same picker, and request nothing", async () => {
      for (const screen of ["/credentials", "/workspaces/settings"]) {
        const e = await env({ path: screen, active: null, legacy: null });
        assert.equal(await e.h1.innerText(), "Elegí un espacio de trabajo");
        assert.equal(await e.page.locator('[data-slot="workspace-credentials"], [data-slot="workspace-connections"]').count(), 0);
        assert.equal(await e.connectLinks(), 0);
        await e.page.waitForTimeout(250);
        noLeakTo(e, /^\/api\/workspaces\/[^/]+\/(connections|credentials)$/);
        assert.equal(await e.page.getByRole("button", { name: "Nuevo espacio de trabajo" }).count(), 1);
        assert.equal(await e.page.getByRole("button", { name: "Entrar a Marca B", exact: true }).count(), 1);
        await e.page.getByRole("button", { name: "Entrar a Marca B", exact: true }).click();
        await eventually(async () => (await e.h1.innerText()) === "Marca B", "entered B");
        assert.equal(e.pathname(), screen);
        assert.equal(await e.page.locator(screen.endsWith("credentials") ? '[data-slot="workspace-credentials"]' : '[data-slot="workspace-connections"]').count(), 1);
        assert.deepEqual(e.problems, []);
        await e.close();
      }
    });

    await test("the old link /workspaces#workspace-credentials-heading is forwarded to the credentials page (replacing the entry); any other hash stays", async () => {
      const e = await env({ path: "/dashboard", goto: true });
      await eventually(async () => (await e.switcher().getAttribute("aria-label")) !== null, "dashboard ready");
      await e.page.goto(`${ORIGIN}/workspaces#workspace-credentials-heading`);
      await eventually(async () => e.pathname() === "/credentials", "forwarded to the credentials page");
      await e.ready();
      assert.equal(new URL(e.page.url()).hash, "", "the old anchor is gone");
      await e.page.locator('[data-slot="workspace-credentials"] form').waitFor();
      // The entry was replaced: back goes to where the user came from, not to a page that bounces forward again.
      await e.page.goBack();
      await e.page.waitForURL(`${ORIGIN}/dashboard`);
      assert.equal(e.pathname(), "/dashboard");

      await e.page.goto(`${ORIGIN}/workspaces#other`);
      await e.ready();
      await e.page.waitForTimeout(300);
      assert.equal(e.pathname(), "/workspaces", "only the exact old hash is forwarded");
      await e.page.goto(`${ORIGIN}/workspaces#workspace-credentials-heading2`);
      await e.ready();
      await e.page.waitForTimeout(300);
      assert.equal(e.pathname(), "/workspaces");
      assert.deepEqual(e.problems, []);
      await e.close();
    });

    // ───────────────────────────── 375px ─────────────────────────────

    await test("mobile 375px dashboard: the compact switcher and two labelled icon shortcuts live in the header, the bottom bar keeps its seven tabs, nothing overflows", async () => {
      const e = await env({ viewport: { width: 375, height: 667 }, path: "/dashboard", active: A });
      await eventually(async () => e.header.locator('[data-slot="workspace-switcher"]').count().then((count) => count === 1), "header switcher");
      assert.equal(await e.aside.isVisible(), false);
      const headerSwitcher = e.header.locator('[data-slot="workspace-switcher"]');
      assert.equal(await headerSwitcher.isVisible(), true);
      assert.equal(await headerSwitcher.getAttribute("data-compact"), "true");
      const shortcuts = e.header.locator('[data-slot="workspace-shortcut"]');
      assert.deepEqual(
        await shortcuts.evaluateAll((nodes) => nodes.map((node) => [node.getAttribute("href"), node.getAttribute("aria-label")])),
        [["/workspaces", "Espacios de trabajo"], ["/credentials", "Credenciales"]],
      );
      // Everything in the header is inside the viewport, and every target is at least 40px.
      const boxes = await e.header.locator("a, button").evaluateAll((nodes) => nodes.filter((node) => node.getClientRects().length > 0).map((node) => {
        const box = node.getBoundingClientRect();
        return { label: node.getAttribute("aria-label") || node.textContent.trim(), left: Math.round(box.left), right: Math.round(box.right), width: Math.round(box.width), height: Math.round(box.height) };
      }));
      assert.equal(boxes.length >= 5, true, `switcher, two shortcuts, theme and account: ${JSON.stringify(boxes)}`);
      for (const box of boxes) assert.equal(box.left >= 0 && box.right <= 375 && box.width >= 32 && box.height >= 32, true, `header control inside 375px: ${JSON.stringify(box)}`);
      for (const href of ["/workspaces", "/credentials"]) {
        const box = await e.header.locator(`a[href="${href}"]`).boundingBox();
        assert.equal(box.width >= 40 && box.height >= 40, true, `${href} is touch-sized: ${JSON.stringify(box)}`);
      }
      const bottom = e.page.locator("nav.fixed");
      assert.equal(await bottom.locator("a").count(), 7);
      assert.equal(await bottom.getByText(/Credenciales|Espacios/).count(), 0);
      const o = await e.overflow();
      assert.equal(o.documentOverflow <= 0 && o.mainOverflow <= 0, true, JSON.stringify(o));
      await shot(e, "mobile-dashboard");

      await Promise.all([e.page.waitForURL(`${ORIGIN}/workspaces`), e.switchTo("Marca B")]);
      await e.ready();
      assert.equal(await e.h1.innerText(), "Marca B");
      assert.deepEqual(e.problems, []);
      await e.close();
    });

    await test("mobile 375px workspace flow: header switcher plus three shortcuts fit; each destination mounts only its own sections; connect actions only on Settings", async () => {
      const e = await env({ viewport: { width: 375, height: 667 }, path: "/workspaces", active: B });
      assert.equal(await e.aside.isVisible(), false);
      const shortcuts = () => e.header.locator('[data-slot="workspace-shortcut"]').evaluateAll((nodes) => nodes.map((node) => [node.getAttribute("href"), node.getAttribute("aria-label"), node.getAttribute("aria-current")]));
      assert.deepEqual(await shortcuts(), [["/workspaces", "Espacios de trabajo", "page"], ["/credentials", "Credenciales", null], ["/workspaces/settings", "Settings", null]]);
      const boxes = await e.header.locator("a, button").evaluateAll((nodes) => nodes.filter((node) => node.getClientRects().length > 0).map((node) => {
        const box = node.getBoundingClientRect();
        return { label: node.getAttribute("aria-label") || node.textContent.trim(), left: Math.round(box.left), right: Math.round(box.right), height: Math.round(box.height) };
      }));
      assert.equal(boxes.length >= 6, true, JSON.stringify(boxes));
      for (const box of boxes) assert.equal(box.left >= 0 && box.right <= 375, true, `inside 375px: ${JSON.stringify(box)}`);
      const sorted = [...boxes].sort((x, y) => x.left - y.left);
      for (let i = 1; i < sorted.length; i += 1) assert.equal(sorted[i].left >= sorted[i - 1].right - 1, true, `no two header controls overlap: ${JSON.stringify([sorted[i - 1], sorted[i]])}`);
      await expectScreen(e, "overview");
      await shot(e, "mobile-overview");

      await Promise.all([e.page.waitForURL(`${ORIGIN}/credentials`), e.header.getByRole("link", { name: "Credenciales" }).click()]);
      await e.ready();
      await e.page.locator('[data-slot="workspace-credentials"] form').waitFor();
      assert.deepEqual(await shortcuts(), [["/workspaces", "Espacios de trabajo", null], ["/credentials", "Credenciales", "page"], ["/workspaces/settings", "Settings", null]]);
      await expectScreen(e, "credentials");
      const credentials = await e.page.evaluate(() => {
        const main = document.querySelector("main");
        const save = document.querySelector('[data-slot="workspace-credentials"] button[type="submit"]').getBoundingClientRect();
        const form = document.querySelector('[data-slot="workspace-credentials"] form').getBoundingClientRect();
        return { documentOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth, mainOverflow: main.scrollWidth - main.clientWidth, saveWidth: Math.round(save.width), formWidth: Math.round(form.width) };
      });
      assert.equal(credentials.documentOverflow <= 0 && credentials.mainOverflow <= 0, true, JSON.stringify(credentials));
      assert.equal(Math.abs(credentials.saveWidth - credentials.formWidth) <= 1, true, `Guardar is full width: ${JSON.stringify(credentials)}`);
      await shot(e, "mobile-credentials");

      await Promise.all([e.page.waitForURL(`${ORIGIN}/workspaces/settings`), e.header.getByRole("link", { name: "Settings" }).click()]);
      await e.ready();
      await e.page.locator('[data-slot="workspace-connections"]').waitFor();
      await eventually(async () => (await e.connectLinks()) > 0, "connect actions");
      await expectScreen(e, "settings");
      const settings = await e.overflow();
      assert.equal(settings.documentOverflow <= 0 && settings.mainOverflow <= 0, true, JSON.stringify(settings));
      const connect = await e.page.locator('a[href^="/api/oauth/"]').evaluateAll((nodes) => nodes.map((node) => { const box = node.getBoundingClientRect(); return { right: Math.round(box.right), height: Math.round(box.height) }; }));
      for (const box of connect) assert.equal(box.right <= 375, true, `connect action inside the viewport: ${JSON.stringify(box)}`);
      await shot(e, "mobile-settings");

      // Switching from the mobile header works the same, and keeps Settings.
      await e.switchTo("Marca C");
      await eventually(async () => (await e.h1.innerText()) === "Marca C", "C active on Settings");
      assert.equal(e.pathname(), "/workspaces/settings");
      assert.deepEqual(e.problems, []);
      await e.close();
    });

    await test("contrast in light and dark: sidebar links, the current link and the header shortcuts are at least 4.5:1", async () => {
      const contrast = (page, selector) => page.locator(selector).first().evaluate((element) => {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 1;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        const rgba = (css) => { ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = "#000"; ctx.fillStyle = css; ctx.fillRect(0, 0, 1, 1); const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data; return [r, g, b, a / 255]; };
        const over = (top, bottom) => { const a = top[3] + bottom[3] * (1 - top[3]); return a === 0 ? [0, 0, 0, 0] : [0, 1, 2].map((i) => (top[i] * top[3] + bottom[i] * bottom[3] * (1 - top[3])) / a).concat(a); };
        let background = [255, 255, 255, 0];
        const layers = [];
        for (let node = element; node; node = node.parentElement) layers.push(rgba(getComputedStyle(node).backgroundColor));
        for (const layer of layers.reverse()) background = over(layer, background);
        if (background[3] < 1) background = over(background, rgba(getComputedStyle(document.documentElement).colorScheme === "dark" ? "#000" : "#fff"));
        const luminance = ([r, g, b]) => { const lin = (v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }; return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b); };
        const text = over(rgba(getComputedStyle(element).color), background);
        const [hi, lo] = [luminance(text), luminance(background)].sort((x, y) => y - x);
        return Math.round(((hi + 0.05) / (lo + 0.05)) * 100) / 100;
      });
      for (const theme of ["light", "dark"]) {
        const desktop = await env({ path: "/workspaces", active: B, theme });
        const values = {
          link: await contrast(desktop.page, 'aside a[data-nav="credentials"]'),
          current: await contrast(desktop.page, 'aside a[aria-current="page"]'),
        };
        await desktop.close();
        const mobile = await env({ viewport: { width: 375, height: 667 }, path: "/workspaces", active: B, theme });
        values.shortcut = await contrast(mobile.page, 'header a[data-nav="credentials"]');
        values.shortcutCurrent = await contrast(mobile.page, 'header a[aria-current="page"]');
        await mobile.close();
        for (const [name, value] of Object.entries(values)) assert.equal(value >= 4.5, true, `${theme} ${name}: ${value}`);
      }
    });

    const failed = results.filter((result) => !result.ok);
    console.log(`[phase:done] ${results.length - failed.length}/${results.length} passed`);
    if (failed.length) process.exitCode = 1;
  } catch (error) {
    console.error("[phase:error]", error);
    process.exitCode = 1;
  } finally {
    clearTimeout(deadline);
    if (browser) await browser.close();
  }
})();
