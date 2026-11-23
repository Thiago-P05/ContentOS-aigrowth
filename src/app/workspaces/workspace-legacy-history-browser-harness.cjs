/* Standalone local fixture: node src/app/workspaces/workspace-legacy-history-browser-harness.cjs (from the repo root). */
/* Server-renders the REAL WorkspacesApp (shell, overview, history access), hydrates it in Chromium and drives it.     */
/* Isolated: no application server, backend, database, OAuth or real credentials. Every request goes to an in-process */
/* Playwright route on a fake origin; only `next/link` and `next/navigation` are replaced (they need the Next runtime). */
/* Set WORKSPACES_HARNESS_SCREENSHOTS=<dir> to also write screenshots. */
/* eslint-disable @typescript-eslint/no-require-imports */
const { build } = require("esbuild");
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ORIGIN = "http://workspaces.test";
const PAGE_URL = `${ORIGIN}/workspaces`;
const src = path.resolve(__dirname, "../../");
const shots = process.env.WORKSPACES_HARNESS_SCREENSHOTS;

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const NAMES = { [A]: "AI Growth", [B]: "Marca B" };
const workspaces = (nameA = NAMES[A]) => [
  { id: A, name: nameA, logoUrl: null },
  { id: B, name: NAMES[B], logoUrl: null },
];

// Independent oracle, spelled out on purpose (not imported from the app).
const HISTORY = [
  ["dashboard", "/dashboard", "Dashboard"],
  ["content", "/content", "Biblioteca"],
  ["scripts", "/scripts", "Guiones"],
  ["calendar", "/calendar", "Calendario"],
  ["accounts", "/account", "Settings"],
];
const SECONDARY = [["/audience", "Público"], ["/agents", "Agentes"]];
const LEGACY_PATHS = [...HISTORY.map(([, href]) => href), ...SECONDARY.map(([href]) => href)];

const COMMON = `
import { useEffect, useState } from "react";
import { WorkspacesApp } from "@/app/workspaces/workspaces-app";

export function Harness({ config }) {
  const [active, setActive] = useState(config.active);
  if (typeof window !== "undefined") {
    // What router.refresh() does in the real app: the server data (cookie) decides the active workspace.
    window.__refresh = () => {
      window.__refreshCalls = (window.__refreshCalls || 0) + 1;
      if (window.__nextActive !== undefined) setActive(window.__nextActive);
    };
  }
  useEffect(() => { window.__hydrated = true; }, []);
  return <WorkspacesApp workspaces={config.workspaces} activeWorkspaceId={active} legacyWorkspaceId={config.legacy} />;
}
`;
const SERVER_ENTRY = `${COMMON}
import { renderToString } from "react-dom/server";
export const renderHtml = (config) => renderToString(<Harness config={config} />);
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
          ? `const router = { refresh: () => window.__refresh && window.__refresh(), push() {}, replace() {}, prefetch() {} };
             export const useRouter = () => router;
             export const usePathname = () => "/workspaces";
             export const useSearchParams = () => new URLSearchParams();`
          : `import React from "react";
             export default function Link({ href, children, prefetch, ...rest }) { return React.createElement("a", { href, ...rest }, children); }`,
    }));
  },
};

async function bundle(contents, platform, format) {
  const result = await build({
    stdin: { contents, resolveDir: __dirname, loader: "tsx", sourcefile: "workspace-legacy-history-harness.tsx" },
    bundle: true,
    write: false,
    metafile: true,
    jsx: "automatic",
    platform,
    format,
    plugins: [nextShims],
    alias: { "@": src },
    define: { "process.env.NODE_ENV": '"development"' },
    outfile: path.join(__dirname, "__workspace-legacy-history-harness.js"),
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

(async () => {
  let browser;
  const deadline = setTimeout(() => { console.error("[phase:timeout]"); process.exit(1); }, 170000);
  const results = [];
  try {
    console.log("[phase:bundle]");
    const client = await bundle(CLIENT_ENTRY, "browser", "iife");
    const serverModule = { exports: {} };
    new Function("module", "exports", "require", (await bundle(SERVER_ENTRY, "node", "cjs")).text)(serverModule, serverModule.exports, require);

    // Browser-safety evidence: the server-only pieces that resolve the link never reach the browser.
    const includes = (needle) => client.inputs.some((file) => file.includes(needle));
    assert.equal(includes("node_modules/server-only"), false, "the browser bundle must not contain `server-only`");
    for (const serverFile of ["src/lib/legacy-workspace-binding.ts", "src/app/workspaces/workspaces-data.ts", "src/lib/workspaces.ts", "src/lib/supabase/admin.ts"]) {
      assert.equal(includes(serverFile), false, `the browser bundle must not contain ${serverFile}`);
    }
    assert.equal(includes("src/app/workspaces/legacy-history-model.ts"), true, "the pure model is what the browser needs");
    console.log(`[phase:bundle] browser bundle: ${client.inputs.length} modules, no server-only, no binding resolver, no workspace loader`);

    const css = await compileCss();
    const documentHtml = (config, { theme = "light", script = true } = {}) =>
      `<!doctype html><html lang="es" data-theme="${theme}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style></head><body class="bg-background text-foreground"><div id="app">${serverModule.exports.renderHtml(config)}</div>${script ? `<script>window.__CONFIG = ${JSON.stringify(config)};</script><script src="/bundle.js"></script>` : ""}</body></html>`;

    console.log("[phase:launch]");
    browser = await chromium.launch({ headless: true });
    if (shots) fs.mkdirSync(shots, { recursive: true });

    /** One isolated page with its own mock API, request log and console log. */
    async function env({ viewport = { width: 1280, height: 800 }, active = A, legacy, nameA, theme = "light" } = {}) {
      const config = { active, legacy, workspaces: workspaces(nameA) };
      const context = await browser.newContext({ viewport });
      const page = await context.newPage();
      const log = [];
      const problems = [];
      await context.route(`${ORIGIN}/**`, async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        const method = request.method();
        log.push({ method, path: url.pathname, search: url.search, type: request.resourceType(), body: request.postData() });
        const json = (status, body) => route.fulfill({ status, contentType: "application/json", headers: { "cache-control": "private, no-store" }, body: JSON.stringify(body) });

        if (url.pathname === "/bundle.js") return route.fulfill({ status: 200, contentType: "text/javascript", body: client.text });
        if (url.pathname === "/favicon.ico") return route.fulfill({ status: 204 });
        if (url.pathname === "/api/auth/profile") return json(200, { profile: { name: "Ana Pérez", email: null, avatarUrl: null } });
        if (url.pathname === "/api/workspaces/active" && method === "POST") return route.fulfill({ status: 204 });
        const match = /^\/api\/workspaces\/([^/]+)\/(credentials|connections)$/.exec(url.pathname);
        if (match) {
          if (match[2] === "connections") return json(200, { connections: [], providers: { instagram: true, tiktok: true, youtube: false } });
          return json(200, { credentials: Object.fromEntries(
            ["INSTAGRAM_CLIENT_ID", "INSTAGRAM_CLIENT_SECRET", "INSTAGRAM_ACCESS_TOKEN", "INSTAGRAM_USER_ID", "TIKTOK_CLIENT_KEY", "TIKTOK_CLIENT_SECRET", "YOUTUBE_CLIENT_ID", "YOUTUBE_CLIENT_SECRET", "OPENROUTER_API_KEY_ANALYSIS", "OPENROUTER_API_KEY_TRANSCRIPTION", "OPENROUTER_API_KEY_ANALYSIS_COMPETENCIA", "OPENROUTER_API_KEY"].map((key) => [key, { configured: false }]),
          ) });
        }
        // A legacy page: a stub that proves the navigation happened, nothing else.
        if (LEGACY_PATHS.includes(url.pathname)) return route.fulfill({ status: 200, contentType: "text/html", body: `<!doctype html><title>legacy ${url.pathname}</title><p>legacy page</p>` });
        return route.fulfill({ status: 200, contentType: "text/html", body: documentHtml(config, { theme }) });
      });
      page.on("pageerror", (error) => problems.push(`pageerror: ${error.message}`));
      page.on("console", (message) => {
        if ((message.type() === "error" || message.type() === "warning") && !/Failed to load resource/.test(message.text())) {
          problems.push(`console.${message.type()}: ${message.text()}`);
        }
      });
      await page.goto(PAGE_URL);
      await page.waitForFunction(() => window.__hydrated === true);

      const e = {
        page, log, problems, config,
        section: page.locator('[data-slot="legacy-history"]'),
        note: page.locator('[data-slot="legacy-accounts-note"]'),
        links: page.locator('[data-slot="legacy-link"]'),
        main: page.locator("main"),
        requests: (pattern) => log.filter((entry) => pattern.test(entry.path)),
        close: () => context.close(),
      };
      /** The click the user makes on the row's button; the shim's router.refresh() then applies `id` as the server data would. */
      e.activate = async (id, verb = "Activar") => {
        await page.evaluate((next) => { window.__nextActive = next; }, id);
        await page.getByRole("button", { name: `${verb} ${NAMES[id]}`, exact: true }).click();
      };
      e.noHistoryAnywhere = async () => {
        assert.equal(await e.section.count(), 0, "no history section");
        assert.equal(await e.note.count(), 0, "no accounts note");
        assert.equal(await page.locator("#workspace-legacy-heading").count(), 0);
        for (const href of LEGACY_PATHS) assert.equal(await page.locator(`a[href="${href}"]`).count(), 0, `no link to ${href}`);
        const text = await page.evaluate(() => document.body.innerText);
        for (const phrase of ["Datos existentes", "Historial de", "Cuentas anteriores", "mismo historial"]) {
          assert.equal(text.includes(phrase), false, `"${phrase}" must not appear`);
        }
      };
      e.overflow = () => page.evaluate(() => {
        const main = document.querySelector("main");
        return {
          documentOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          mainOverflow: main.scrollWidth - main.clientWidth,
        };
      });
      return e;
    }

    const shot = async (e, name) => {
      if (!shots) return;
      await e.page.waitForTimeout(350);
      await e.page.screenshot({ path: path.join(shots, `${name}.png`) });
    };

    /** WCAG contrast of an element's text against what is really painted behind it (canvas resolves oklch/color-mix). */
    const contrast = (page, selector) => page.locator(selector).first().evaluate((element) => {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 1;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      const rgba = (css) => {
        ctx.clearRect(0, 0, 1, 1);
        ctx.fillStyle = "#000";
        ctx.fillStyle = css;
        ctx.fillRect(0, 0, 1, 1);
        const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
        return [r, g, b, a / 255];
      };
      const over = (top, bottom) => {
        const a = top[3] + bottom[3] * (1 - top[3]);
        return a === 0 ? [0, 0, 0, 0] : [0, 1, 2].map((i) => (top[i] * top[3] + bottom[i] * bottom[3] * (1 - top[3])) / a).concat(a);
      };
      let background = [255, 255, 255, 0];
      const layers = [];
      for (let node = element; node; node = node.parentElement) layers.push(rgba(getComputedStyle(node).backgroundColor));
      for (const layer of layers.reverse()) background = over(layer, background);
      if (background[3] < 1) background = over(background, rgba(getComputedStyle(document.documentElement).colorScheme === "dark" ? "#000" : "#fff"));
      const luminance = ([r, g, b]) => {
        const lin = (v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
        return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
      };
      const text = over(rgba(getComputedStyle(element).color), background);
      const [hi, lo] = [luminance(text), luminance(background)].sort((x, y) => y - x);
      return Math.round(((hi + 0.05) / (lo + 0.05)) * 100) / 100;
    });

    async function test(name, fn) {
      const started = Date.now();
      try {
        await fn();
        results.push({ name, ok: true });
        console.log(`  PASS ${name} (${Date.now() - started}ms)`);
      } catch (error) {
        results.push({ name, ok: false });
        console.error(`  FAIL ${name}\n       ${String(error.stack ?? error).split("\n").slice(0, 7).join("\n       ")}`);
      }
    }

    console.log("[phase:tests]");

    await test("desktop, linked workspace active: named section, badge, five links in order, same-history copy; no accounts, no credentials, no duplicated-accounts note", async () => {
      const e = await env({ legacy: A });
      await e.section.waitFor();
      assert.equal(await e.section.isVisible(), true);
      assert.equal((await e.page.locator("#workspace-legacy-heading").innerText()).trim(), "Historial de AI Growth");
      assert.equal((await e.section.locator('[data-slot="badge"]').innerText()).trim(), "Datos existentes");
      assert.equal(await e.section.getAttribute("aria-labelledby"), "workspace-legacy-heading");
      const links = await e.links.evaluateAll((nodes) => nodes.map((node) => ({ id: node.dataset.destination, href: node.getAttribute("href"), text: node.textContent.trim(), target: node.getAttribute("target"), visible: node.getClientRects().length > 0 })));
      assert.deepEqual(links.map((link) => [link.id, link.href, link.text]), HISTORY);
      assert.equal(links.every((link) => link.visible && link.target === null), true);
      assert.deepEqual(
        await e.section.locator('[data-slot="legacy-secondary"] a').evaluateAll((nodes) => nodes.map((node) => [node.getAttribute("href"), node.textContent.trim()])),
        SECONDARY,
      );
      const copy = await e.section.innerText();
      assert.match(copy, /mismo historial que ya tenías/);
      assert.match(copy, /No copiamos ni movimos datos/);
      assert.match(copy, /no hace falta volver a conectar tus cuentas/);

      // The overview only manages the workspace: the old note about duplicated accounts, the workspace's own accounts and the
      // credentials are gone from it (Settings and Credenciales are separate pages). «Settings» is the access to the history's accounts.
      assert.equal(await e.note.count(), 0, "no duplicated-accounts note");
      assert.equal(await e.page.locator('[data-slot="workspace-connections"]').count(), 0, "no accounts section");
      assert.equal(await e.page.locator('[data-slot="workspace-credentials"]').count(), 0, "no credentials section");
      assert.equal(await e.page.locator('a[href^="/api/oauth/"]').count(), 0, "no connect action");
      const order = await e.page.evaluate(() => {
        const top = (selector) => document.querySelector(selector).getBoundingClientRect().top;
        return [top('[data-slot="legacy-history"]'), top("#workspace-logo-heading"), top("#workspace-list-heading")];
      });
      assert.deepEqual([...order].sort((x, y) => x - y), order, `order on the page: ${JSON.stringify(order)}`);
      assert.equal(await e.page.evaluate(() => /Cuentas conectadas|Todavía no conectaste/.test(document.body.innerText)), false);
      await e.page.waitForTimeout(250);
      assert.equal(e.requests(/\/(connections|credentials)$/).length, 0, "the overview reads neither accounts nor credentials");

      // Sidebar and header stay workspace-scoped (the only legacy href in the chrome is Settings, with the history workspace active).
      for (const href of LEGACY_PATHS.filter((candidate) => candidate !== "/account")) {
        assert.equal(await e.page.locator(`aside a[href="${href}"], header a[href="${href}"]`).count(), 0, `${href} must not be in the chrome`);
      }
      assert.deepEqual(await e.page.locator("aside nav a").evaluateAll((nodes) => nodes.map((node) => node.getAttribute("href"))), ["/workspaces", "/workspaces/credentials", "/account"]);
      assert.equal(await e.page.locator("h1").count(), 1);
      assert.equal(await e.page.locator("main").count(), 1);
      const o = await e.overflow();
      assert.equal(o.documentOverflow <= 0 && o.mainOverflow <= 0, true, `no horizontal overflow: ${JSON.stringify(o)}`);
      // Nothing was prefetched or requested for the legacy pages just by showing the access.
      for (const href of LEGACY_PATHS) assert.equal(e.requests(new RegExp(`^${href}$`)).length, 0, `${href} must not be requested`);
      await shot(e, "desktop-linked");
      assert.deepEqual(e.problems, []);
      await e.close();
    });

    await test("desktop keyboard: from the page heading, Tab reaches the seven links in order, with a visible focus ring, and Enter navigates (same tab, no new window)", async () => {
      const e = await env({ legacy: A });
      await e.section.waitFor();
      await e.page.locator("h1").focus();
      const seen = [];
      for (let i = 0; i < 7; i += 1) {
        await e.page.keyboard.press("Tab");
        seen.push(await e.page.evaluate(() => document.activeElement.getAttribute("href")));
      }
      assert.deepEqual(seen, LEGACY_PATHS, "the header shortcuts are hidden at this width and sit before the page anyway: the first stop is the history");
      // The focus ring is real (box-shadow from the shared Button style), not just the default outline being removed.
      await e.page.locator('a[href="/dashboard"]').focus();
      await e.page.keyboard.press("Shift+Tab");
      await e.page.keyboard.press("Tab");
      const ring = await e.page.evaluate(() => {
        const style = getComputedStyle(document.activeElement);
        return { boxShadow: style.boxShadow, outlineStyle: style.outlineStyle, matches: document.activeElement.matches(":focus-visible") };
      });
      assert.equal(ring.matches, true);
      assert.notEqual(ring.boxShadow, "none", `a focus ring must be painted: ${JSON.stringify(ring)}`);
      await shot(e, "desktop-focus");

      await e.page.locator('a[href="/calendar"]').focus();
      await Promise.all([e.page.waitForURL(`${ORIGIN}/calendar`), e.page.keyboard.press("Enter")]);
      assert.equal(await e.page.title(), "legacy /calendar");
      assert.equal(e.page.context().pages().length, 1, "no new tab or window");
      assert.deepEqual(e.problems, []);
      await e.close();
    });

    await test("mobile 375px: one full-width column of 44px targets above the fold, no sidebar, no overflow; Tab goes straight to the history (the shortcuts live in the header)", async () => {
      const e = await env({ viewport: { width: 375, height: 667 }, legacy: A });
      await e.section.waitFor();
      assert.equal(await e.page.locator("aside").isVisible(), false);
      const boxes = await e.links.evaluateAll((nodes) => nodes.map((node) => { const box = node.getBoundingClientRect(); return { x: Math.round(box.x), width: Math.round(box.width), height: Math.round(box.height), bottom: Math.round(box.bottom) }; }));
      assert.equal(boxes.length, 5);
      assert.equal(new Set(boxes.map((box) => box.x)).size, 1, `one column: ${JSON.stringify(boxes)}`);
      assert.equal(new Set(boxes.map((box) => box.width)).size, 1, "equal widths");
      assert.equal(boxes.every((box) => box.height >= 44), true, `44px touch targets: ${JSON.stringify(boxes)}`);
      assert.equal(boxes[0].x >= 0 && boxes[0].x + boxes[0].width <= 375, true);
      assert.equal(boxes[0].bottom <= 667, true, `the first link is visible without scrolling: ${JSON.stringify(boxes[0])}`);
      const o = await e.overflow();
      assert.equal(o.documentOverflow <= 0 && o.mainOverflow <= 0, true, `no horizontal overflow: ${JSON.stringify(o)}`);

      await e.page.locator("h1").focus();
      const seen = [];
      for (let i = 0; i < 7; i += 1) {
        await e.page.keyboard.press("Tab");
        seen.push(await e.page.evaluate(() => document.activeElement.getAttribute("href")));
      }
      assert.deepEqual(seen, LEGACY_PATHS);
      // The header offers the three destinations as labelled icon shortcuts instead.
      assert.deepEqual(
        await e.page.locator('header [data-slot="workspace-shortcut"]').evaluateAll((nodes) => nodes.map((node) => [node.getAttribute("href"), node.getAttribute("aria-label")])),
        [["/workspaces", "Espacios de trabajo"], ["/workspaces/credentials", "Credenciales"], ["/account", "Settings"]],
      );
      await shot(e, "mobile-linked");
      assert.deepEqual(e.problems, []);
      await e.close();
    });

    await test("tablet 768px: two columns, «Settings» spans both, nothing overflows", async () => {
      const e = await env({ viewport: { width: 768, height: 900 }, legacy: A });
      await e.section.waitFor();
      const boxes = await e.links.evaluateAll((nodes) => nodes.map((node) => { const box = node.getBoundingClientRect(); return { x: Math.round(box.x), y: Math.round(box.y), width: Math.round(box.width), height: Math.round(box.height) }; }));
      assert.equal(boxes[0].y, boxes[1].y, "Dashboard and Biblioteca share a row");
      assert.equal(boxes[2].y, boxes[3].y, "Guiones and Calendario share a row");
      assert.equal(boxes[4].x, boxes[0].x);
      assert.equal(boxes[4].width >= boxes[0].width * 2, true, `the last link spans the row: ${JSON.stringify(boxes)}`);
      assert.equal(boxes.every((box) => box.height >= 36), true);
      const o = await e.overflow();
      assert.equal(o.documentOverflow <= 0 && o.mainOverflow <= 0, true, JSON.stringify(o));
      await shot(e, "tablet-linked");
      assert.deepEqual(e.problems, []);
      await e.close();
    });

    await test("contrast in light and dark: heading, description, badge and links are all at least 4.5:1", async () => {
      for (const theme of ["light", "dark"]) {
        const e = await env({ legacy: A, theme });
        await e.section.waitFor();
        const checks = {
          heading: "#workspace-legacy-heading",
          description: '[data-slot="legacy-history"] > div > p',
          badge: '[data-slot="legacy-history"] [data-slot="badge"]',
          link: '[data-slot="legacy-link"]',
          secondary: '[data-slot="legacy-secondary"]',
          secondaryLink: '[data-slot="legacy-secondary"] a',
        };
        for (const [label, selector] of Object.entries(checks)) {
          const ratio = await contrast(e.page, selector);
          assert.equal(ratio >= 4.5, true, `${theme} ${label}: ${ratio}:1`);
        }
        if (theme === "dark") await shot(e, "desktop-linked-dark");
        await e.close();
      }
    });

    await test("another workspace active: the whole access is gone (links, copy, badge); switching A → B → A removes and restores it, and the overview never reads accounts", async () => {
      const e = await env({ active: B, legacy: A });
      await e.page.locator("h1").filter({ hasText: "Marca B" }).waitFor();
      await e.noHistoryAnywhere();
      // The list marks only the active workspace; the linked one (not active) carries no indicator.
      assert.deepEqual(
        await e.page.locator('section[aria-labelledby="workspace-list-heading"] [data-slot="badge"]').allInnerTexts(),
        ["Activo"],
      );
      assert.equal(await e.page.getByText("Datos existentes").count(), 0);
      await shot(e, "desktop-other-active");

      await e.activate(A);
      await e.section.waitFor();
      assert.equal((await e.page.locator("h1").innerText()).trim(), "AI Growth");
      assert.equal(await e.links.count(), 5);
      assert.match(await e.page.locator('p[role="status"].sr-only').first().innerText(), /Espacio de trabajo activo: AI Growth/);

      await e.activate(B);
      await e.page.locator("h1").filter({ hasText: "Marca B" }).waitFor();
      await e.noHistoryAnywhere();

      await e.activate(A);
      await e.section.waitFor();
      assert.equal(await e.links.count(), 5);
      assert.equal(e.requests(/\/(connections|credentials)$/).length, 0, "no accounts or credentials request while switching: those are other pages");
      assert.deepEqual(e.problems, []);
      await e.close();
    });

    await test("no link (loader sent nothing, or null): the page for the very same workspace has no access at all", async () => {
      for (const legacy of [undefined, null]) {
        const e = await env({ active: A, legacy });
        await e.page.locator("h1").filter({ hasText: "AI Growth" }).waitFor();
        await e.noHistoryAnywhere();
        assert.equal(await e.page.locator('[data-slot="workspace-connections"]').count(), 0, "accounts are in Settings, not here");
        assert.equal(await e.page.locator('[data-slot="workspace-credentials"]').count(), 0, "credentials are in Credenciales, not here");
        assert.deepEqual(await e.page.locator("aside nav a").evaluateAll((nodes) => nodes.map((node) => node.getAttribute("href"))), ["/workspaces", "/workspaces/credentials", "/workspaces/settings"]);
        assert.deepEqual(e.problems, []);
        await e.close();
      }
    });

    await test("no active workspace: nothing even with a link; entering the linked workspace is what shows it", async () => {
      const e = await env({ active: null, legacy: A });
      assert.equal((await e.page.locator("h1").innerText()).trim(), "Elegí un espacio de trabajo");
      await e.noHistoryAnywhere();
      assert.equal(await e.requests(/connections$/).length, 0);
      await e.activate(A, "Entrar a");
      await e.section.waitFor();
      assert.equal((await e.page.locator("#workspace-legacy-heading").innerText()).trim(), "Historial de AI Growth");
      assert.equal(await e.links.count(), 5);
      assert.deepEqual(e.problems, []);
      await e.close();
    });

    await test("hostile workspace name: shown as text, never parsed as markup, nothing executes", async () => {
      const hostile = '<img src=x onerror="window.__pwned=1">';
      const e = await env({ legacy: A, nameA: hostile });
      await e.section.waitFor();
      assert.equal(await e.page.locator("#workspace-legacy-heading").textContent(), `Historial de ${hostile}`);
      assert.equal(await e.page.locator('img[src="x"]').count(), 0);
      assert.equal(await e.page.evaluate(() => window.__pwned), undefined);
      assert.deepEqual(
        await e.section.locator("a").evaluateAll((nodes) => nodes.map((node) => node.getAttribute("href"))),
        LEGACY_PATHS,
      );
      assert.deepEqual(e.problems, []);
      await e.close();
    });

    await test("an 80-character name with no spaces wraps on 375px instead of stretching the page", async () => {
      const e = await env({ viewport: { width: 375, height: 667 }, legacy: A, nameA: "W".repeat(80) });
      await e.section.waitFor();
      const metrics = await e.page.evaluate(() => {
        const heading = document.getElementById("workspace-legacy-heading").getBoundingClientRect();
        const section = document.querySelector('[data-slot="legacy-history"]').getBoundingClientRect();
        return { headingRight: Math.round(heading.right), sectionRight: Math.round(section.right), headingHeight: Math.round(heading.height) };
      });
      assert.equal(metrics.headingRight <= metrics.sectionRight, true, JSON.stringify(metrics));
      assert.equal(metrics.sectionRight <= 375, true, JSON.stringify(metrics));
      const o = await e.overflow();
      assert.equal(o.documentOverflow <= 0 && o.mainOverflow <= 0, true, JSON.stringify(o));
      await shot(e, "mobile-long-name");
      assert.deepEqual(e.problems, []);
      await e.close();
    });

    await test("the server-rendered page (before hydration) already has the history as plain links; with another workspace active it has none", async () => {
      for (const [active, expected] of [[A, 5], [B, 0]]) {
        const config = { active, legacy: A, workspaces: workspaces() };
        const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
        const page = await context.newPage();
        const seen = [];
        await context.route(`${ORIGIN}/**`, (route) => {
          seen.push({ method: route.request().method(), url: route.request().url() });
          return route.fulfill({ status: 200, contentType: "text/html", body: documentHtml(config, { script: false }) });
        });
        await page.goto(PAGE_URL);
        assert.equal(await page.locator('[data-slot="legacy-link"]').count(), expected);
        if (expected) {
          assert.deepEqual(
            await page.locator('[data-slot="legacy-link"]').evaluateAll((nodes) => nodes.map((node) => node.getAttribute("href"))),
            HISTORY.map(([, href]) => href),
          );
        }
        assert.equal(seen.every((request) => request.method === "GET" && !request.url.includes("?")), true);
        await context.close();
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
