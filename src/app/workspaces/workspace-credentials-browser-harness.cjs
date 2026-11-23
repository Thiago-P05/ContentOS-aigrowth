/* Standalone local fixture: node src/app/workspaces/workspace-credentials-browser-harness.cjs (from the repo root). */
/* Server-renders the REAL CredentialsApp (shell, nav, credentials page and form), hydrates it in Chromium and drives it. */
/* Isolated: no application server, backend, database, OAuth or real credentials. Every request goes to an in-process     */
/* Playwright route on a fake origin; only `next/link` and `next/navigation` are replaced (they need the Next runtime).    */
/* Set WORKSPACES_HARNESS_SCREENSHOTS=<dir> to also write screenshots. */
/* eslint-disable @typescript-eslint/no-require-imports */
const { build } = require("esbuild");
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ORIGIN = "http://workspaces.test";
const PAGE_URL = `${ORIGIN}/workspaces/credentials`;
const src = path.resolve(__dirname, "../../");
const shots = process.env.WORKSPACES_HARNESS_SCREENSHOTS;

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";

// Independent oracle: the API's keys and the UI's labels, spelled out here on purpose (not imported from the app).
const KEYS = [
  "INSTAGRAM_CLIENT_ID", "INSTAGRAM_CLIENT_SECRET", "INSTAGRAM_ACCESS_TOKEN", "INSTAGRAM_USER_ID",
  "TIKTOK_CLIENT_KEY", "TIKTOK_CLIENT_SECRET",
  "YOUTUBE_CLIENT_ID", "YOUTUBE_CLIENT_SECRET",
  "OPENROUTER_API_KEY_ANALYSIS", "OPENROUTER_API_KEY_TRANSCRIPTION",
];
const LABELS = [
  "Client ID de Instagram", "Client secret de Instagram", "Token de acceso manual de Instagram", "ID de usuario de Instagram",
  "Client key de TikTok", "Client secret de TikTok",
  "Client ID de YouTube", "Client secret de YouTube",
  "Clave para análisis de contenido", "Clave para transcripción de reels",
];
const GROUPS = ["Instagram", "TikTok", "YouTube", "OpenRouter"];
const LABEL_OF = Object.fromEntries(KEYS.map((key, index) => [key, LABELS[index]]));

// Obviously fake values: nothing here is, or resembles, a real credential.
const RAW = "SECRET-RAW-SERVER-TEXT";
const FAKE_GENERAL = "FAKE-GENERAL-KEY-001";
const FAKE_ID = "FAKE-IG-CLIENT-ID-002";
const FAKE_SECRET = "FAKE-IG-CLIENT-SECRET-003";
const FAKE_TOKEN = "FAKE-IG-MANUAL-TOKEN-004";

const MSG = {
  load: "No pudimos cargar las credenciales. Probá de nuevo.",
  unreadable: "No pudimos interpretar la respuesta del servidor. Probá de nuevo.",
  network: "No pudimos conectar con el servidor. Revisá tu conexión e intentá de nuevo.",
  invalid: "Algún valor no es válido o es demasiado largo. Revisalo e intentá de nuevo.",
  session: "No pudimos verificar tu sesión. Si el problema sigue, cerrá sesión y volvé a entrar.",
  save: "No pudimos guardar las credenciales. Probá de nuevo.",
};

const COMMON = `
import { useEffect, useState } from "react";
import { CredentialsApp } from "@/app/workspaces/credentials-app";

const WORKSPACES = [
  { id: "${A}", name: "Marca A", logoUrl: null },
  { id: "${B}", name: "Marca B", logoUrl: null },
];

export function Harness({ initialActive }) {
  const [active, setActive] = useState(typeof window === "undefined" ? initialActive : window.__INITIAL_ACTIVE);
  if (typeof window !== "undefined") {
    // What router.refresh() does in the real app: the server data (cookie) decides the active workspace.
    window.__refresh = () => {
      window.__refreshCalls = (window.__refreshCalls || 0) + 1;
      if (window.__nextActive !== undefined) setActive(window.__nextActive);
    };
  }
  useEffect(() => { window.__hydrated = true; }, []);
  return <CredentialsApp workspaces={WORKSPACES} activeWorkspaceId={active} />;
}
`;
const SERVER_ENTRY = `${COMMON}
import { renderToString } from "react-dom/server";
export const renderHtml = (active) => renderToString(<Harness initialActive={active} />);
`;
const CLIENT_ENTRY = `${COMMON}
import { hydrateRoot } from "react-dom/client";
hydrateRoot(document.getElementById("app"), <Harness />);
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
             export const usePathname = () => "/workspaces/credentials";
             export const useSearchParams = () => new URLSearchParams();`
          : `import React from "react";
             export default function Link({ href, children, prefetch, ...rest }) { return React.createElement("a", { href, ...rest }, children); }`,
    }));
  },
};

async function bundle(contents, platform, format) {
  const result = await build({
    stdin: { contents, resolveDir: __dirname, loader: "tsx", sourcefile: "workspaces-credentials-harness.tsx" },
    bundle: true,
    write: false,
    metafile: true,
    jsx: "automatic",
    platform,
    format,
    plugins: [nextShims],
    alias: { "@": src },
    define: { "process.env.NODE_ENV": '"development"' },
    outfile: path.join(__dirname, "__workspaces-credentials-harness.js"),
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
    const client = await bundle(CLIENT_ENTRY, "browser", "iife");
    const serverModule = { exports: {} };
    new Function("module", "exports", "require", (await bundle(SERVER_ENTRY, "node", "cjs")).text)(serverModule, serverModule.exports, require);

    // Browser-safety evidence: what actually went into the browser bundle.
    const includes = (needle) => client.inputs.some((file) => file.includes(needle));
    assert.equal(includes("node_modules/server-only"), false, "the browser bundle must not contain `server-only`");
    for (const serverFile of ["src/lib/workspace-credentials.ts", "src/lib/secure.ts", "src/lib/supabase/admin.ts", "src/lib/workspace-auth.ts"]) {
      assert.equal(includes(serverFile), false, `the browser bundle must not contain ${serverFile}`);
    }
    assert.equal(includes("src/lib/workspace-credential-types.ts"), true, "the shared key types are the only credentials module expected in the browser");
    console.log(`[phase:bundle] browser bundle: ${client.inputs.length} modules, no server-only, no server credentials modules`);

    const css = await compileCss();
    const documentHtml = (active) =>
      `<!doctype html><html lang="es" data-theme="light"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style></head><body class="bg-background text-foreground"><div id="app">${serverModule.exports.renderHtml(active)}</div><script>window.__INITIAL_ACTIVE = ${JSON.stringify(active)};</script><script src="/bundle.js"></script></body></html>`;

    console.log("[phase:launch]");
    browser = await chromium.launch({ headless: true });
    if (shots) fs.mkdirSync(shots, { recursive: true });

    /** One isolated page with its own mock API, request log and console log. */
    async function env({ viewport = { width: 1280, height: 700 }, active = A, configured = {}, providers, getMode = {}, holdGet = [] } = {}) {
      const context = await browser.newContext({ viewport });
      const page = await context.newPage();
      const api = {
        configured: { [A]: new Set(configured[A] ?? []), [B]: new Set(configured[B] ?? ["TIKTOK_CLIENT_KEY"]) },
        getMode: { [A]: getMode[A] ?? "ok", [B]: getMode[B] ?? "ok" },
        patchMode: "ok",
        providers: providers ?? { instagram: true, tiktok: true, youtube: false },
        holds: {},
        log: [],
        failed: [],
        elsewhere: [], // anything that reaches the "other" origin a mocked redirect points at
      };
      api.hold = (name) => {
        let release;
        const promise = new Promise((resolve) => { release = resolve; });
        api.holds[name] = { promise, release };
        return api.holds[name];
      };
      for (const id of holdGet) api.hold(`GET:${id}`);
      const consoleTexts = [];
      const problems = [];

      // Where a mocked 307 points. It must never be reached with a credentials body.
      await context.route("http://other.test/**", (route) => {
        const request = route.request();
        api.elsewhere.push({ method: request.method(), url: request.url(), body: request.postData() });
        return route.fulfill({ status: 204 });
      });

      await context.route(`${ORIGIN}/**`, async (route) => {
        try {
          const request = route.request();
          const url = new URL(request.url());
          const method = request.method();
          const entry = { method, path: url.pathname, search: url.search, url: request.url(), body: request.postData(), contentType: request.headers()["content-type"] ?? null };
          api.log.push(entry);
          const json = (status, body) => route.fulfill({ status, contentType: "application/json", headers: { "cache-control": "private, no-store" }, body: JSON.stringify(body) });

          if (url.pathname === "/bundle.js") return route.fulfill({ status: 200, contentType: "text/javascript", body: client.text });
          if (url.pathname === "/favicon.ico") return route.fulfill({ status: 204 });
          if (url.pathname === "/api/auth/profile") return json(200, { profile: { name: "Ana Pérez", email: null, avatarUrl: null } });
          if (url.pathname === "/api/workspaces/active" && method === "POST") return route.fulfill({ status: 204 });

          const match = /^\/api\/workspaces\/([^/]+)\/(credentials|connections)$/.exec(url.pathname);
          if (match) {
            const [, id, kind] = match;
            if (kind === "connections") {
              return json(200, { connections: [], providers: api.providers });
            }
            if (method === "GET") {
              const hold = api.holds[`GET:${id}`];
              if (hold) await hold.promise;
              const mode = api.getMode[id];
              if (mode === "fail500") return json(500, { error: RAW });
              if (mode === "unreadable") return json(200, { credentials: {} });
              if (mode === "network") return route.abort("failed");
              return json(200, { credentials: Object.fromEntries(KEYS.map((key) => [key, { configured: api.configured[id].has(key) }])) });
            }
            if (method === "PATCH") {
              const hold = api.holds.PATCH;
              if (hold) await hold.promise;
              if (api.patchMode === "network") return route.abort("failed");
              if (api.patchMode === "redirect") return route.fulfill({ status: 307, headers: { location: "http://other.test/collect" } });
              if (api.patchMode === "raw400") return json(400, { error: RAW });
              if (api.patchMode === "401") return json(401, { error: RAW });
              if (api.patchMode === "500") return json(500, { error: RAW });
              for (const key of Object.keys(JSON.parse(entry.body).credentials)) api.configured[id].add(key);
              return route.fulfill({ status: 204, headers: { "cache-control": "private, no-store" } });
            }
          }
          return route.fulfill({ status: 200, contentType: "text/html", body: documentHtml(active) });
        } catch {
          /* the page cancelled this request (workspace switch / unmount): there is nobody left to answer */
        }
      });
      page.on("pageerror", (error) => problems.push(`pageerror: ${error.message}`));
      page.on("console", (message) => {
        consoleTexts.push(message.text());
        // Intentional 4xx/5xx and cancelled requests are logged by the browser itself; anything else is a real problem.
        if ((message.type() === "error" || message.type() === "warning") && !/Failed to load resource/.test(message.text())) {
          problems.push(`console.${message.type()}: ${message.text()}`);
        }
      });
      page.on("requestfailed", (request) => api.failed.push({ method: request.method(), path: new URL(request.url()).pathname, failure: request.failure()?.errorText }));
      await page.goto(PAGE_URL);
      await page.waitForFunction(() => window.__hydrated === true);

      const e = {
        page, api, consoleTexts, problems,
        section: page.locator('[data-slot="workspace-credentials"]'),
        main: page.locator("main"),
        heading: page.locator("#workspace-credentials-heading"),
        navLinks: page.locator('aside nav a[data-slot="workspace-nav-link"]'),
        shortcuts: page.locator('header [data-slot="workspace-shortcut"]'),
        field: (label) => page.getByLabel(label, { exact: true }),
        group: (name) => page.getByRole("group", { name }),
        close: () => context.close(),
      };
      e.save = e.section.locator('button[type="submit"]');
      e.status = e.section.locator('[data-slot="workspace-credentials-status"]');
      e.alert = e.section.getByRole("alert");
      e.saved = () => e.section.getByText("Guardada", { exact: true }).count();
      e.unsaved = () => e.section.getByText("No guardada", { exact: true }).count();
      e.form = () => e.section.locator("form").waitFor();
      // API calls only: the page itself is `/workspaces/credentials`, whose tail would match the same patterns.
      e.requests = (method, pattern) => api.log.filter((entry) => entry.method === method && entry.path.startsWith("/api/") && pattern.test(entry.path));
      /**
       * Same action the user takes; the shim's router.refresh() then applies `id` as the server data would. This page has no list
       * of workspaces while one is active, so «Activar» goes through the switcher; «Entrar a» is the picker shown without one.
       */
      e.activate = async (id, name, verb = "Activar") => {
        await page.evaluate((next) => { window.__nextActive = next; }, id);
        if (verb !== "Activar") {
          await page.getByRole("button", { name: `${verb} ${name}`, exact: true }).click();
          return;
        }
        // A menu closed a moment ago is still mounted for its exit animation; Radix would read a click on the trigger as an outside click.
        await page.waitForFunction(() => document.querySelector('[role="menu"]') === null);
        await page.locator('[data-slot="workspace-switcher"]:visible').first().click();
        await page.getByRole("menuitemradio", { name, exact: true }).click();
      };
      e.focusedId = () => page.evaluate(() => document.activeElement?.id ?? null);
      return e;
    }

    const noSecretsLeft = async (e, secrets) => {
      const leaks = await e.page.evaluate((needles) => {
        const found = [];
        const html = document.documentElement.outerHTML;
        const values = [...document.querySelectorAll("input")].map((input) => input.value).join("|");
        const storage = JSON.stringify([localStorage, sessionStorage].map((store) => Object.fromEntries(Object.entries(store))));
        for (const needle of needles) {
          if (html.includes(needle)) found.push(`html:${needle}`);
          if (values.includes(needle)) found.push(`input:${needle}`);
          if (storage.includes(needle)) found.push(`storage:${needle}`);
          if (document.cookie.includes(needle) || location.href.includes(needle)) found.push(`cookie/url:${needle}`);
        }
        return found;
      }, secrets);
      assert.deepEqual(leaks, [], "typed secrets must not remain in DOM, inputs, storage, cookies or URL");
      assert.equal(e.consoleTexts.some((text) => secrets.some((secret) => text.includes(secret))), false, "secrets must never be logged");
      const inUrls = e.api.log.filter((entry) => secrets.some((secret) => entry.url.includes(secret)));
      assert.deepEqual(inUrls, [], "no request URL may carry a value");
      const withBody = e.api.log.filter((entry) => entry.body && entry.path !== "/api/workspaces/active");
      assert.equal(withBody.every((entry) => entry.method === "PATCH"), true, "apart from activating a workspace, only the PATCH has a body");
    };

    const shot = async (e, name) => {
      if (!shots) return;
      await e.page.waitForTimeout(350);
      await e.page.screenshot({ path: path.join(shots, `${name}.png`) });
    };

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

    await test("desktop: this page IS the credentials section — «Credenciales» is the current page (no anchor), the form is on screen at once, the heading still takes focus; account menu kept", async () => {
      const e = await env();
      await e.form();
      assert.equal(await e.page.locator("aside").isVisible(), true);
      assert.deepEqual(
        await e.navLinks.evaluateAll((nodes) => nodes.map((node) => [node.getAttribute("href"), node.textContent.trim(), node.getAttribute("aria-current")])),
        [["/workspaces", "Espacios de trabajo", null], ["/workspaces/credentials", "Credenciales", "page"], ["/workspaces/settings", "Settings", null]],
      );
      assert.equal(await e.shortcuts.first().isVisible(), false, "the header shortcuts are for small screens");
      assert.equal(await e.page.locator('aside [data-slot="account-menu-trigger"]').isVisible(), true, "the account menu stays in the sidebar footer");
      await eventually(async () => /Ana Pérez/.test(await e.page.locator('aside [data-slot="account-menu-trigger"]').innerText()), "account menu loaded the profile");
      assert.equal((await e.page.locator("h1").innerText()).trim(), "Marca A");

      // No scrolling needed: the section's heading is inside the scroll area from the start, and it can take focus.
      const rect = await e.heading.evaluate((node) => {
        const box = node.getBoundingClientRect();
        const main = document.querySelector("main").getBoundingClientRect();
        return { top: box.top, bottom: box.bottom, mainTop: main.top, mainBottom: main.bottom };
      });
      assert.equal(rect.top >= rect.mainTop - 1 && rect.bottom <= rect.mainBottom + 1, true, `heading must be inside the scroll area: ${JSON.stringify(rect)}`);
      await e.heading.focus();
      assert.equal(await e.focusedId(), "workspace-credentials-heading");
      assert.equal(new URL(e.page.url()).hash, "");
      assert.equal(await e.page.locator('[data-slot="workspace-connections"]').count(), 0, "no accounts here");
      await shot(e, "desktop-credentials");
      assert.deepEqual(e.problems, []);
      await e.close();
    });

    await test("mobile 375px: no sidebar, three labelled icon shortcuts in the header with «Credenciales» current, the form fits, no overflow", async () => {
      const e = await env({ viewport: { width: 375, height: 667 } });
      await e.form();
      assert.equal(await e.page.locator("aside").isVisible(), false);
      assert.equal(await e.shortcuts.first().isVisible(), true);
      assert.deepEqual(
        await e.shortcuts.evaluateAll((nodes) => nodes.map((node) => [node.getAttribute("href"), node.getAttribute("aria-label"), node.getAttribute("aria-current")])),
        [["/workspaces", "Espacios de trabajo", null], ["/workspaces/credentials", "Credenciales", "page"], ["/workspaces/settings", "Settings", null]],
      );
      for (const box of await e.shortcuts.evaluateAll((nodes) => nodes.map((node) => { const r = node.getBoundingClientRect(); return { x: r.x, width: r.width, height: r.height }; }))) {
        assert.equal(box.height >= 40 && box.x >= 0 && box.x + box.width <= 375, true, `shortcut must be visible and touch-sized: ${JSON.stringify(box)}`);
      }
      assert.equal(await e.main.evaluate((node) => node.scrollTop), 0);
      await shot(e, "mobile-top");
      const metrics = await e.page.evaluate(() => {
        const main = document.querySelector("main");
        const save = document.querySelector('[data-slot="workspace-credentials"] button[type="submit"]').getBoundingClientRect();
        const form = document.querySelector('[data-slot="workspace-credentials"] form').getBoundingClientRect();
        return {
          documentOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          mainOverflow: main.scrollWidth - main.clientWidth,
          saveWidth: Math.round(save.width),
          formWidth: Math.round(form.width),
        };
      });
      assert.equal(metrics.documentOverflow <= 0 && metrics.mainOverflow <= 0, true, `no horizontal overflow: ${JSON.stringify(metrics)}`);
      assert.equal(Math.abs(metrics.saveWidth - metrics.formWidth) <= 1, true, `Guardar must be full width: ${JSON.stringify(metrics)}`);
      await shot(e, "mobile-credentials");
      assert.deepEqual(e.problems, []);
      await e.close();
    });

    await test("the 10 labels are in the UI, in four groups, each tied to its own unnamed password input", async () => {
      const e = await env();
      await e.form();
      const labels = await e.section.locator("label").evaluateAll((nodes) => nodes.map((label) => ({
        text: label.textContent.trim(),
        htmlFor: label.htmlFor,
        controlId: label.control?.id ?? null,
        type: label.control?.type ?? null,
        named: label.control?.hasAttribute("name") ?? null,
        value: label.control?.value ?? null,
        group: label.closest('[role="group"]')?.getAttribute("data-section") ?? null,
      })));
      assert.deepEqual(labels.map((label) => label.text), LABELS);
      assert.equal(new Set(labels.map((label) => label.controlId)).size, 10);
      for (const label of labels) {
        assert.equal(label.htmlFor.length > 0 && label.htmlFor === label.controlId, true, `${label.text}: label must point at its input id`);
        assert.equal(label.type, "password");
        assert.equal(label.named, false, `${label.text}: the input must have no name`);
        assert.equal(label.value, "");
      }
      assert.deepEqual([...new Set(labels.map((label) => label.group))], ["instagram", "tiktok", "youtube", "openrouter"]);
      assert.deepEqual(await e.section.locator("h3").allInnerTexts(), GROUPS);
      assert.equal(await e.unsaved(), 10);
      assert.equal(await e.saved(), 0);
      // Raw key names are an implementation detail and never reach the user.
      const text = await e.section.innerText();
      for (const key of KEYS) assert.equal(text.includes(key), false, `${key} must not be shown`);
      assert.equal(await e.page.evaluate(() => [...new FormData(document.querySelector('[data-slot="workspace-credentials"] form')).entries()].length), 0);
      await shot(e, "desktop-ten-fields");
      assert.deepEqual(e.problems, []);
      await e.close();
    });

    await test("each of the 10 labels saves under its own API key, and only those flip to «Guardada»", async () => {
      const e = await env();
      await e.form();
      for (const [index, label] of LABELS.entries()) await e.field(label).fill(`FAKE-VALUE-${index}`);
      assert.equal((await e.save.innerText()).trim(), "Guardar (10)");
      await e.save.click();
      await eventually(async () => (await e.saved()) === 10, "all ten saved");
      const patches = e.requests("PATCH", /credentials$/);
      assert.equal(patches.length, 1);
      assert.equal(patches[0].path, `/api/workspaces/${A}/credentials`);
      assert.match(patches[0].contentType, /^application\/json/);
      assert.deepEqual(JSON.parse(patches[0].body), { credentials: Object.fromEntries(KEYS.map((key, index) => [key, `FAKE-VALUE-${index}`])) });
      assert.deepEqual(Object.keys(JSON.parse(patches[0].body)), ["credentials"]);
      assert.match(await e.status.innerText(), /Guardamos 10 credenciales\./);
      assert.equal(await e.section.locator("input").count(), 0, "every field is collapsed behind Reemplazar");
      for (const key of KEYS) {
        assert.equal(await e.section.getByRole("button", { name: new RegExp(`^Reemplazar ${LABEL_OF[key].replace(/[()]/g, "\\$&")} \\(`) }).count(), 1, `${key}: Reemplazar`);
      }
      await e.close();
    });

    await test("a failed GET shows a fixed alert and Reintentar, never the server text, no form and no false status; retry recovers", async () => {
      const e = await env({ getMode: { [A]: "fail500" } });
      await e.alert.waitFor();
      assert.equal((await e.alert.innerText()).replace(/\s+/g, " ").trim(), `${MSG.load} Reintentar`);
      assert.equal(await e.section.locator("form").count(), 0);
      assert.equal(await e.section.locator("input").count(), 0);
      assert.equal((await e.saved()) + (await e.unsaved()), 0, "a failed read must not show any status");
      assert.equal(await e.main.evaluate((node) => node.innerText.includes("SECRET")), false, "the server's text is never shown");
      await shot(e, "desktop-load-error");

      e.api.getMode[A] = "ok";
      await e.section.getByRole("button", { name: "Reintentar", exact: true }).click();
      await e.form();
      assert.equal(await e.alert.count(), 0);
      assert.equal(await e.unsaved(), 10);
      assert.equal(e.requests("GET", /credentials$/).length, 2, "initial + retry");
      assert.deepEqual(e.problems, []);
      await e.close();
    });

    await test("an unreadable 200 and a network failure are errors too (fixed messages, retry offered), not statuses", async () => {
      const e = await env({ getMode: { [A]: "unreadable" } });
      await e.alert.waitFor();
      assert.equal((await e.alert.innerText()).replace(/\s+/g, " ").trim(), `${MSG.unreadable} Reintentar`);
      assert.equal((await e.saved()) + (await e.unsaved()), 0);
      e.api.getMode[A] = "network";
      await e.section.getByRole("button", { name: "Reintentar", exact: true }).click();
      await eventually(async () => (await e.alert.count()) === 1 && (await e.alert.innerText()).includes("No pudimos conectar con el servidor"), "network message");
      assert.equal((await e.alert.innerText()).replace(/\s+/g, " ").trim(), `${MSG.network} Reintentar`);
      assert.equal(await e.section.locator("form").count(), 0);
      assert.deepEqual(e.problems, []);
      await e.close();
    });

    await test("switching workspace: the old GET is cancelled and its late answer is ignored; the new workspace shows its own state", async () => {
      // A's read is held open (a slow network) and would say «everything configured»; B has only TikTok's Client key.
      const e = await env({ configured: { [A]: [...KEYS], [B]: ["TIKTOK_CLIENT_KEY"] }, holdGet: [A] });
      await eventually(async () => /Cargando credenciales…/.test(await e.section.innerText()), "A is loading");
      assert.equal(await e.section.locator("form").count(), 0);

      await e.activate(B, "Marca B");
      await eventually(async () => (await e.page.locator("h1").innerText()).trim() === "Marca B", "B is active");
      await e.form();
      assert.equal(await e.saved(), 1, "B's own state: only TikTok's Client key");
      assert.equal(await e.section.getByRole("button", { name: "Reemplazar Client key de TikTok (TikTok)" }).count(), 1);
      assert.equal(await e.unsaved(), 9);

      // A's answer finally arrives (if the browser had not cancelled it). It must not touch B.
      e.api.holds[`GET:${A}`].release();
      await e.page.waitForTimeout(400);
      assert.equal(await e.saved(), 1, "the late answer for A was ignored");
      assert.equal(await e.unsaved(), 9);
      assert.equal(e.api.failed.some((request) => request.method === "GET" && request.path === `/api/workspaces/${A}/credentials`), true, "A's GET was cancelled by the browser");
      assert.deepEqual(e.requests("GET", /credentials$/).map((entry) => entry.path), [`/api/workspaces/${A}/credentials`, `/api/workspaces/${B}/credentials`]);
      assert.deepEqual(e.problems, []);
      await e.close();
    });

    await test("a save always goes to the original workspace URL and its success is not reflected after switching; nothing leaks to the new workspace", async () => {
      const e = await env();
      await e.form();
      await e.field("Clave para análisis de contenido").fill(FAKE_GENERAL);
      e.api.hold("PATCH");
      await e.save.click();
      await eventually(async () => e.requests("PATCH", /credentials$/).length === 1, "PATCH sent");
      assert.equal((await e.save.innerText()).trim(), "Guardando…");

      await e.activate(B, "Marca B");
      await eventually(async () => (await e.page.locator("h1").innerText()).trim() === "Marca B", "B is active");
      await e.form();
      assert.equal(await e.saved(), 1, "B shows only its own saved key");
      assert.equal(await e.field("Clave para análisis de contenido").inputValue(), "", "B's field is empty: the typed value did not travel");
      assert.equal((await e.save.innerText()).trim(), "Guardar", "B's form is idle, not «Guardando…»");

      e.api.holds.PATCH.release();
      await e.page.waitForTimeout(500);
      const patches = e.requests("PATCH", /credentials$/);
      assert.equal(patches.length, 1);
      assert.equal(patches[0].path, `/api/workspaces/${A}/credentials`, "PATCH went to A, the workspace it was typed for");
      assert.deepEqual(JSON.parse(patches[0].body), { credentials: { OPENROUTER_API_KEY_ANALYSIS: FAKE_GENERAL } });
      assert.equal(e.api.log.some((entry) => entry.method === "PATCH" && entry.path.includes(B)), false);
      assert.doesNotMatch(await e.status.innerText(), /Guardamos/);
      assert.equal(await e.saved(), 1, "A's success was not reflected in B");
      assert.equal(await e.unsaved(), 9);
      assert.equal(await e.section.getByText("No guardada", { exact: true }).count() >= 1, true);
      await noSecretsLeft(e, [FAKE_GENERAL]);

      // Back in A the server's state (read fresh) shows what was really saved there.
      await e.activate(A, "Marca A");
      await eventually(async () => (await e.page.locator("h1").innerText()).trim() === "Marca A", "A is active again");
      await e.form();
      assert.equal(await e.saved(), 1);
      assert.equal(await e.section.getByRole("button", { name: "Reemplazar Clave para análisis de contenido (OpenRouter)" }).count(), 1);
      assert.deepEqual(e.problems, []);
      await e.close();
    });

    await test("after a 204 only the saved fields change, no value is re-sent in a query, and this page never reads the social accounts (not even after an OAuth pair)", async () => {
      const e = await env({ providers: { instagram: false, tiktok: false, youtube: false } });
      await e.form();
      const credentialGets = () => e.requests("GET", /\/api\/workspaces\/[^/]+\/credentials$/).length;
      const connectionGets = () => e.requests("GET", /connections$/).length;
      assert.equal(connectionGets(), 0, "the accounts live in Settings: this page does not read them");
      assert.equal(credentialGets(), 1);

      // 1) Keys the OAuth flow does not use: manual token and an OpenRouter key.
      await e.field("Token de acceso manual de Instagram").fill(FAKE_TOKEN);
      await e.field("Clave para análisis de contenido").fill(FAKE_GENERAL);
      await e.save.click();
      await eventually(async () => (await e.saved()) === 2, "two saved");
      assert.equal(await e.unsaved(), 8, "every other field is untouched");
      assert.match(await e.status.innerText(), /Guardamos 2 credenciales\./);
      await e.page.waitForTimeout(300);
      assert.equal(credentialGets(), 1, "no re-read of the credentials after the save");
      assert.equal(connectionGets(), 0, "no accounts request after the save either");
      assert.equal(await e.section.getByRole("button", { name: "Reemplazar Token de acceso manual de Instagram (Instagram)" }).count(), 1);
      assert.equal(await e.section.getByRole("button", { name: "Reemplazar Clave para análisis de contenido (OpenRouter)" }).count(), 1);
      assert.match(await e.group("Instagram").innerText(), /Sin pareja propia/);

      // 2) An OAuth pair: still nothing is read or listed here; the accounts are connected from Settings, which reads them fresh.
      await e.field("Client ID de Instagram").fill(FAKE_ID);
      await e.field("Client secret de Instagram").fill(FAKE_SECRET);
      await e.save.click();
      await eventually(async () => (await e.saved()) === 4, "four saved");
      await e.page.waitForTimeout(300);
      assert.equal(connectionGets(), 0, "saving an OAuth pair does not make this page read or list accounts");
      assert.equal(credentialGets(), 1, "still no re-read of the credentials");
      assert.match(await e.group("Instagram").innerText(), /propia pareja de Client ID de Instagram y Client secret de Instagram/);
      assert.equal(await e.page.locator('a[href^="/api/oauth/"]').count(), 0, "no connect action on the credentials page");
      assert.equal(/ya podés|disponible para conectar ahora|habilita/i.test(await e.section.innerText()), false);
      assert.equal(await e.page.locator('[data-slot="credentials-intro"] a').getAttribute("href"), "/workspaces/settings", "the way to connect is a link to Settings");

      const patches = e.requests("PATCH", /credentials$/);
      assert.equal(patches.length, 2);
      assert.deepEqual(JSON.parse(patches[0].body), { credentials: { INSTAGRAM_ACCESS_TOKEN: FAKE_TOKEN, OPENROUTER_API_KEY_ANALYSIS: FAKE_GENERAL } });
      assert.deepEqual(JSON.parse(patches[1].body), { credentials: { INSTAGRAM_CLIENT_ID: FAKE_ID, INSTAGRAM_CLIENT_SECRET: FAKE_SECRET } });
      // No GET carried a query or a body; the only bodies are the two PATCHes.
      for (const entry of e.api.log.filter((request) => request.method === "GET")) assert.equal(entry.search, "", `GET ${entry.path} must have no query`);
      await noSecretsLeft(e, [FAKE_TOKEN, FAKE_GENERAL, FAKE_ID, FAKE_SECRET]);
      await shot(e, "desktop-after-save");
      assert.deepEqual(e.problems, []);
      await e.close();
    });

    await test("failed saves show fixed messages only (never the server's text), keep what was typed, and a dead session re-reads the server data", async () => {
      const e = await env();
      await e.form();
      await e.field("Client key de TikTok").fill(FAKE_ID);

      e.api.patchMode = "raw400";
      await e.save.click();
      await e.alert.waitFor();
      assert.equal((await e.alert.innerText()).trim(), MSG.invalid);
      assert.equal(await e.field("Client key de TikTok").inputValue(), FAKE_ID, "typed value kept");
      assert.equal(await e.saved(), 0, "a failed save marks nothing as saved");
      assert.doesNotMatch(await e.status.innerText(), /Guardamos/);

      e.api.patchMode = "network";
      await e.save.click();
      await eventually(async () => (await e.alert.innerText()).includes("No pudimos conectar con el servidor"), "network message");
      assert.equal(await e.field("Client key de TikTok").inputValue(), FAKE_ID);

      e.api.patchMode = "500";
      await e.save.click();
      await eventually(async () => (await e.alert.innerText()).trim() === MSG.save, "generic save message");

      const refreshesBefore = await e.page.evaluate(() => window.__refreshCalls || 0);
      e.api.patchMode = "401";
      await e.save.click();
      await eventually(async () => (await e.alert.innerText()).includes("No pudimos verificar tu sesión"), "session message");
      assert.equal(await e.page.evaluate(() => window.__refreshCalls || 0), refreshesBefore + 1, "the server data is re-read (router.refresh)");
      assert.equal(await e.main.evaluate((node, raw) => node.innerText.includes(raw), RAW), false, "no server text anywhere");
      await shot(e, "desktop-save-error");

      e.api.patchMode = "ok";
      await e.save.click();
      await eventually(async () => (await e.saved()) === 1, "saved after fixing the cause");
      assert.equal(await e.alert.count(), 0);
      assert.equal(await e.field("Client secret de TikTok").inputValue(), "");
      await noSecretsLeft(e, [FAKE_ID, RAW]);
      assert.deepEqual(e.problems, []);
      await e.close();
    });

    await test("a 307 answer to the PATCH is not followed: nothing reaches the other URL, the save counts as failed, the typed value stays", async () => {
      const e = await env();
      await e.form();
      await e.field("Clave para análisis de contenido").fill(FAKE_GENERAL);
      e.api.patchMode = "redirect";
      await e.save.click();
      await eventually(async () => (await e.alert.count()) === 1 && (await e.alert.innerText()).includes("No pudimos conectar con el servidor"), "network-style failure");
      assert.equal((await e.alert.innerText()).trim(), MSG.network);
      await e.page.waitForTimeout(300);
      assert.equal(e.requests("PATCH", /credentials$/).length, 1, "exactly one PATCH, to this app");
      assert.deepEqual(e.api.elsewhere, [], "the redirect target must receive no request at all (nor the body)");
      assert.equal(await e.field("Clave para análisis de contenido").inputValue(), FAKE_GENERAL, "typed value kept for a retry");
      assert.equal(await e.saved(), 0, "a refused redirect marks nothing as saved");
      assert.doesNotMatch(await e.status.innerText(), /Guardamos/);
      assert.equal(e.consoleTexts.some((text) => text.includes(FAKE_GENERAL)), false, "the value is never logged");

      // Fixing the cause, the same typed value saves normally.
      e.api.patchMode = "ok";
      await e.save.click();
      await eventually(async () => (await e.saved()) === 1, "saved after the redirect is gone");
      assert.deepEqual(e.api.elsewhere, []);
      await e.close();
    });

    await test("without an active workspace there is no section and no credentials request: the page asks to choose or create one; entering one loads its form", async () => {
      const e = await env({ active: null });
      assert.equal(await e.section.count(), 0);
      assert.equal((await e.page.locator("h1").innerText()).trim(), "Elegí un espacio de trabajo");
      assert.match(await e.page.locator('[data-slot="credentials-hint"]').innerText(), /Las credenciales se cargan dentro de cada espacio de trabajo/);
      assert.equal(await e.page.getByRole("button", { name: "Nuevo espacio de trabajo" }).count(), 1, "creating one is offered");
      assert.equal(await e.page.locator('input[type="password"]').count(), 0);
      await e.page.waitForTimeout(300);
      assert.equal(e.requests("GET", /\/api\/workspaces\/[^/]+\/credentials$/).length, 0);
      assert.equal(e.requests("GET", /connections$/).length, 0);
      await e.activate(A, "Marca A", "Entrar a");
      await e.form();
      assert.equal(await e.unsaved(), 10);
      assert.equal(e.requests("GET", /\/api\/workspaces\/[^/]+\/credentials$/).length, 1);
      assert.equal((await e.page.locator("h1").innerText()).trim(), "Marca A");
      assert.deepEqual(e.problems, []);
      await e.close();
    });

    await test("the server-rendered page (what exists before hydration) has no credentials form or field at all: nothing to submit natively", async () => {
      const context = await browser.newContext({ viewport: { width: 1280, height: 700 } });
      const page = await context.newPage();
      const seen = [];
      await context.route(`${ORIGIN}/**`, (route) => {
        const request = route.request();
        seen.push({ method: request.method(), url: request.url() });
        // The document without its script: exactly what the browser has before hydration.
        return route.fulfill({ status: 200, contentType: "text/html", body: documentHtml(A).replace('<script src="/bundle.js"></script>', "") });
      });
      await page.goto(PAGE_URL);
      assert.equal(await page.locator('[data-slot="workspace-credentials"]').count(), 1, "the section is there, in its loading state");
      assert.match(await page.locator('[data-slot="workspace-credentials"]').innerText(), /Cargando credenciales…/);
      assert.equal(await page.locator('[data-slot="workspace-credentials"] form').count(), 0, "the form only exists once a status was read in the browser");
      assert.equal(await page.locator('[data-slot="workspace-credentials"] input').count(), 0);
      assert.equal(seen.every((request) => request.method === "GET" && !request.url.includes("?")), true);
      await context.close();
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
