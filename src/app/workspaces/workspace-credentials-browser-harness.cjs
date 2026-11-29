/* Standalone local fixture: node src/app/workspaces/workspace-credentials-browser-harness.cjs (from the repo root). */
/* Server-renders the REAL CredentialsApp (shell, nav, credentials page and form, and the «Modelos de OpenRouter» section), hydrates it in Chromium and drives it. */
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
const PAGE_URL = `${ORIGIN}/credentials`;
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

// «Modelos de OpenRouter»: the endpoint's answer, spelled out here on purpose (not imported from the app).
const DEFAULT_IDS = { analysis: "vendor/default-analysis", transcription: "vendor/default-transcription" };
const LONG_ID = "vendor/a-very-long-model-identifier-with-many-segments-and-variants-2026-11-23-preview:thinking-extended";
const CATALOG = {
  analysis: [
    { id: "google/gemini-flash", name: "Gemini Flash" },
    { id: "google/gemini-flash:free", name: "Gemini Flash" },
    { id: "vendor/default-analysis", name: "Default Analysis" },
    { id: "vendor/otro-analisis", name: "Modelo Único de Análisis" },
    { id: LONG_ID, name: "Modelo con ID larguísimo" },
  ],
  transcription: [
    { id: "vendor/default-transcription", name: "Default Transcription" },
    { id: "vendor/audio-pro", name: "Audio Pro" },
    { id: "vendor/audio-lite", name: "Audio Lite" },
  ],
};
const MODELS_MSG = {
  load: "No pudimos cargar los modelos de OpenRouter. Probá de nuevo.",
  save: "No pudimos guardar los modelos. Probá de nuevo.",
  invalid: "Alguno de los modelos ya no está disponible. Elegí otro e intentá de nuevo.",
  catalogDown: "La lista de modelos no está disponible ahora y no pudimos validar tu elección. Probá de nuevo en un rato.",
  mismatch: "El servidor tiene guardados otros modelos que los que elegiste. Mostramos los que tiene guardados ahora.",
  applies: "Los cambios se aplican a nuevos análisis y transcripciones; no reprocesan lo guardado.",
  notExecuted: "Los modelos quedan guardados; este espacio todavía no ejecuta análisis ni transcripción.",
};
const ANALYSIS_LABEL = "Modelo para análisis de contenido";
const TRANSCRIPTION_LABEL = "Modelo para transcripción de reels";

const COMMON = `
import { useEffect, useState } from "react";
import { CredentialsApp } from "@/app/workspaces/credentials-app";

const WORKSPACES = [
  { id: "${A}", name: "Marca A", logoUrl: null },
  { id: "${B}", name: "Marca B", logoUrl: null },
];

export function Harness({ initialActive, initialLegacy }) {
  const [active, setActive] = useState(typeof window === "undefined" ? initialActive : window.__INITIAL_ACTIVE);
  const legacy = typeof window === "undefined" ? initialLegacy : window.__LEGACY;
  if (typeof window !== "undefined") {
    // What router.refresh() does in the real app: the server data (cookie) decides the active workspace.
    window.__refresh = () => {
      window.__refreshCalls = (window.__refreshCalls || 0) + 1;
      if (window.__nextActive !== undefined) setActive(window.__nextActive);
    };
  }
  useEffect(() => { window.__hydrated = true; }, []);
  return <CredentialsApp workspaces={WORKSPACES} activeWorkspaceId={active} legacyWorkspaceId={legacy ?? null} />;
}
`;
const SERVER_ENTRY = `${COMMON}
import { renderToString } from "react-dom/server";
export const renderHtml = (active, legacy) => renderToString(<Harness initialActive={active} initialLegacy={legacy} />);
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
             export const usePathname = () => "/credentials";
             export const useSearchParams = () => new URLSearchParams();`
           : `import React from "react";
             export const useLinkStatus = () => ({ pending: false });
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
    const documentHtml = (active, legacy = null) =>
      `<!doctype html><html lang="es" data-theme="light"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style></head><body class="bg-background text-foreground"><div id="app">${serverModule.exports.renderHtml(active, legacy)}</div><script>window.__INITIAL_ACTIVE = ${JSON.stringify(active)}; window.__LEGACY = ${JSON.stringify(legacy)};</script><script src="/bundle.js"></script></body></html>`;

    console.log("[phase:launch]");
    browser = await chromium.launch({ headless: true });
    if (shots) fs.mkdirSync(shots, { recursive: true });

    /** One isolated page with its own mock API, request log and console log. */
    async function env({
      viewport = { width: 1280, height: 700 }, active = A, configured = {}, providers, getMode = {}, holdGet = [],
      legacy = null, models = {}, modelsGetMode = {}, holdModels = [], catalog = CATALOG,
    } = {}) {
      const context = await browser.newContext({ viewport });
      const page = await context.newPage();
      const api = {
        configured: { [A]: new Set(configured[A] ?? []), [B]: new Set(configured[B] ?? ["TIKTOK_CLIENT_KEY"]) },
        getMode: { [A]: getMode[A] ?? "ok", [B]: getMode[B] ?? "ok" },
        patchMode: "ok",
        // «Modelos de OpenRouter»: what the server has saved per workspace, how its GET/PATCH answer, and the catalog it lists.
        models: {
          [A]: { analysis: null, transcription: null, ...(models[A] ?? {}) },
          [B]: { analysis: null, transcription: null, ...(models[B] ?? {}) },
        },
        modelsGetMode: { [A]: modelsGetMode[A] ?? "ok", [B]: modelsGetMode[B] ?? "ok" },
        modelsPatchMode: "ok",
        catalog,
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
      for (const id of holdModels) api.hold(`MGET:${id}`);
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

          const modelsMatch = /^\/api\/workspaces\/([^/]+)\/openrouter-models$/.exec(url.pathname);
          if (modelsMatch) {
            const id = modelsMatch[1];
            if (method === "GET") {
              const hold = api.holds[`MGET:${id}`];
              if (hold) await hold.promise;
              const mode = api.modelsGetMode[id];
              if (mode === "fail500") return json(500, { error: RAW });
              if (mode === "unreadable") return json(200, { settings: {} });
              if (mode === "network") return route.abort("failed");
              return json(200, { settings: api.models[id], defaults: DEFAULT_IDS, catalog: mode === "nocatalog" ? null : api.catalog });
            }
            if (method === "PATCH") {
              const hold = api.holds.MPATCH;
              if (hold) await hold.promise;
              const mode = api.modelsPatchMode;
              if (mode === "network") return route.abort("failed");
              if (mode === "redirect") return route.fulfill({ status: 307, headers: { location: "http://other.test/collect" } });
              if (mode === "200") return json(200, {});
              if (mode === "400") return json(400, { error: RAW });
              if (mode === "401") return json(401, { error: RAW });
              if (mode === "500") return json(500, { error: RAW });
              if (mode === "503") return json(503, { error: RAW });
              // «ignored»: a clean 204 that persists nothing, so the confirming re-read disagrees with it.
              if (mode !== "ignored") Object.assign(api.models[id], JSON.parse(entry.body));
              return route.fulfill({ status: 204, headers: { "cache-control": "private, no-store" } });
            }
          }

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
          return route.fulfill({ status: 200, contentType: "text/html", body: documentHtml(active, legacy) });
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
      // API calls only, not the page request.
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

      // «Modelos de OpenRouter»: its own section, form and status, never mixed with the credentials locators above.
      e.models = page.locator('[data-slot="workspace-openrouter-models"]');
      e.modelsForm = () => e.models.locator("form").waitFor();
      e.picker = (task) => e.models.locator(`[data-slot="openrouter-model-picker"][data-task="${task}"]`);
      e.select = (task) => e.picker(task).locator("select");
      e.search = (task) => e.picker(task).locator('input[type="search"]');
      e.modelsSave = e.models.locator('button[type="submit"]');
      e.modelsStatus = e.models.locator('[data-slot="workspace-openrouter-models-status"]');
      e.modelsAlert = e.models.getByRole("alert");
      e.modelOptions = (task) => e.select(task).locator("option").evaluateAll((nodes) => nodes.map((node) => [node.value, node.textContent.trim()]));
      e.modelValue = (task) => e.select(task).inputValue();
      e.badges = (task) => e.picker(task).locator('[data-slot="badge"]').allInnerTexts();
      e.modelRequests = (method) => e.requests(method, /openrouter-models$/);
      e.patchBodies = () => e.modelRequests("PATCH").map((entry) => JSON.parse(entry.body));
      e.modelsText = () => e.models.innerText();
      return e;
    }

    /** Nothing about the models is kept anywhere: no storage, no cookie, nothing in the URL or in a query. */
    const nothingPersisted = async (e) => {
      const state = await e.page.evaluate(() => ({
        local: Object.keys(localStorage).length,
        session: Object.keys(sessionStorage).length,
        cookie: document.cookie,
        search: location.search,
        hash: location.hash,
      }));
      assert.deepEqual(state, { local: 0, session: 0, cookie: "", search: "", hash: "" }, "nothing persisted, nothing in the URL");
      for (const entry of e.api.log.filter((request) => request.path.startsWith("/api/"))) assert.equal(entry.search, "", `${entry.method} ${entry.path} must have no query`);
      assert.equal(e.api.log.some((request) => request.path.includes("openrouter-models") && request.method !== "GET" && request.method !== "PATCH"), false);
    };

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
        [["/workspaces", "Espacios de trabajo", null], ["/credentials", "Credenciales", "page"], ["/workspaces/settings", "Settings", null]],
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
        [["/workspaces", "Espacios de trabajo", null], ["/credentials", "Credenciales", "page"], ["/workspaces/settings", "Settings", null]],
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

    // -----------------------------------------------------------------------------------------------------------------
    // «Modelos de OpenRouter»: its own section under the credentials. Same mock origin, same real components.
    // -----------------------------------------------------------------------------------------------------------------
    const DEFAULT_ANALYSIS = ["", "Predeterminado (vendor/default-analysis)"];
    const DEFAULT_TRANSCRIPTION = ["", "Predeterminado (vendor/default-transcription)"];
    const ANALYSIS_ALL = [
      DEFAULT_ANALYSIS,
      ["google/gemini-flash", "Gemini Flash (google/gemini-flash)"],
      ["google/gemini-flash:free", "Gemini Flash (google/gemini-flash:free)"],
      ["vendor/default-analysis", "Default Analysis"],
      ["vendor/otro-analisis", "Modelo Único de Análisis"],
      [LONG_ID, "Modelo con ID larguísimo"],
    ];
    const TRANSCRIPTION_ALL = [
      DEFAULT_TRANSCRIPTION,
      ["vendor/default-transcription", "Default Transcription"],
      ["vendor/audio-pro", "Audio Pro"],
      ["vendor/audio-lite", "Audio Lite"],
    ];
    const countText = (e, task) => e.picker(task).locator('[data-slot="openrouter-model-count"]').innerText().then((text) => text.trim());
    const idLine = (e, task) => e.picker(task).locator('[data-slot="openrouter-model-id"]').innerText().then((text) => text.trim());
    /** A screenshot of the models section itself (the page's scroll area keeps the credentials on top otherwise). */
    const shotModels = async (e, name) => {
      if (!shots) return;
      await e.models.evaluate((node) => node.scrollIntoView({ block: "start" }));
      await shot(e, name);
    };
    const switchTo = async (e, id, name) => {
      await e.activate(id, name);
      await eventually(async () => (await e.page.locator("h1").innerText()).trim() === name, `${name} is active`);
    };

    await test("models: «Modelos de OpenRouter» is its own section after the credentials, with two labelled and searchable pickers; the ten secrets are untouched", async () => {
      const e = await env();
      await e.form();
      await e.modelsForm();
      assert.equal((await e.models.locator("h2").innerText()).trim(), "Modelos de OpenRouter");
      const [credentialsBox, modelsBox] = [await e.section.boundingBox(), await e.models.boundingBox()];
      assert.equal(modelsBox.y >= credentialsBox.y + credentialsBox.height - 1, true, "after the credentials, not inside them");
      assert.equal(await e.section.locator('[data-slot="workspace-openrouter-models"]').count(), 0);

      // The secrets: same ten labels, same ten unnamed password inputs, nothing from the models mixed in.
      assert.deepEqual(await e.section.locator("label").evaluateAll((nodes) => nodes.map((node) => node.textContent.trim())), LABELS);
      assert.equal(await e.section.locator('input[type="password"]').count(), 10);
      assert.equal(await e.section.locator("select, input[type=search]").count(), 0);
      assert.equal(await e.models.locator('input[type="password"]').count(), 0, "a model is not a credential: no secret input here");
      assert.equal(await e.unsaved(), 10);

      for (const [task, label] of [["analysis", ANALYSIS_LABEL], ["transcription", TRANSCRIPTION_LABEL]]) {
        const select = e.page.getByRole("combobox", { name: label, exact: true });
        assert.equal(await select.count(), 1, `${label}: one select named by its label`);
        assert.equal(await select.evaluate((node) => node.tagName), "SELECT");
        assert.equal(await e.page.getByRole("searchbox", { name: `Buscar: ${label}`, exact: true }).count(), 1, `${label}: its own search`);
        assert.equal(await e.page.getByRole("group", { name: label, exact: true }).count(), 1);
        assert.equal(await e.select(task).evaluate((node) => node.labels[0]?.textContent.trim()), label, "the visible label points at the select");
        assert.equal(await e.select(task).getAttribute("name"), null, "unnamed: nothing could be part of a native submission");
      }
      assert.deepEqual(await e.modelOptions("analysis"), ANALYSIS_ALL);
      assert.deepEqual(await e.modelOptions("transcription"), TRANSCRIPTION_ALL);
      assert.equal(await e.modelValue("analysis"), "");
      assert.equal(await e.modelValue("transcription"), "");
      assert.deepEqual(await e.badges("analysis"), ["Predeterminado"]);
      assert.deepEqual(await e.badges("transcription"), ["Predeterminado"]);
      assert.equal(await idLine(e, "analysis"), "ID: vendor/default-analysis (predeterminado)");
      assert.equal(await idLine(e, "transcription"), "ID: vendor/default-transcription (predeterminado)");
      assert.equal(await countText(e, "analysis"), "5 modelos compatibles.");
      assert.equal(await countText(e, "transcription"), "3 modelos compatibles.");

      const text = (await e.modelsText()).replace(/\s+/g, " ");
      assert.equal(text.includes(MODELS_MSG.applies), true, "new runs only, nothing is reprocessed");
      assert.equal(text.includes(MODELS_MSG.notExecuted), true, "no linked workspace: stored, not executed");
      assert.match(text, /Elegir un modelo no carga ninguna clave y guardar una clave no elige un modelo/);
      for (const key of KEYS) assert.equal(text.includes(key), false, `${key} must not be shown`);
      assert.equal(await e.modelsSave.getAttribute("aria-disabled"), "true");
      assert.equal((await e.modelsSave.innerText()).trim(), "Guardar modelos");
      assert.equal(e.modelRequests("GET").length, 1);
      assert.equal(e.modelRequests("PATCH").length, 0, "nothing is sent until the user saves");
      assert.equal(e.requests("PATCH", /credentials$/).length, 0);
      // The native select looks like the rest of the form: it inherits the same font as the inputs around it.
      const fonts = await e.page.evaluate(() => {
        const family = (node) => getComputedStyle(node).fontFamily;
        const models = document.querySelector('[data-slot="workspace-openrouter-models"]');
        return { select: family(models.querySelector("select")), search: family(models.querySelector("input[type=search]")), credential: family(document.querySelector('[data-slot="workspace-credentials"] input')) };
      });
      assert.equal(fonts.select === fonts.search && fonts.search === fonts.credential, true, `the select must inherit the form's font: ${JSON.stringify(fonts)}`);
      await nothingPersisted(e);
      await shotModels(e, "desktop-models");
      assert.deepEqual(e.problems, []);
      await e.close();
    });

    await test("models: the search narrows by name or id (accent- and case-insensitive), keeps «Predeterminado» and the current choice, counts what is left, and Enter never saves", async () => {
      const e = await env({ models: { [A]: { analysis: "google/gemini-flash" } } });
      await e.modelsForm();
      const search = e.search("analysis");
      await search.fill("UNICO");
      assert.deepEqual(await e.modelOptions("analysis"), [
        DEFAULT_ANALYSIS,
        ["google/gemini-flash", "Gemini Flash (google/gemini-flash)"],
        ["vendor/otro-analisis", "Modelo Único de Análisis"],
      ]);
      assert.equal(await e.modelValue("analysis"), "google/gemini-flash", "searching never changes the selection");
      assert.equal(await countText(e, "analysis"), "1 modelo coincide con la búsqueda.");
      assert.equal(await e.modelsSave.getAttribute("aria-disabled"), "true", "searching is not a change");

      await search.fill("flash free");
      assert.deepEqual((await e.modelOptions("analysis")).map((option) => option[0]), ["", "google/gemini-flash", "google/gemini-flash:free"]);
      await search.fill("default-");
      assert.deepEqual((await e.modelOptions("analysis")).map((option) => option[0]), ["", "google/gemini-flash", "vendor/default-analysis"], "by id");
      await search.fill("zzzz");
      assert.equal(await countText(e, "analysis"), "Ningún modelo coincide con la búsqueda.");
      assert.deepEqual((await e.modelOptions("analysis")).map((option) => option[0]), ["", "google/gemini-flash"], "still can reset or keep");

      // The other picker has its own list and its own search.
      assert.deepEqual(await e.modelOptions("transcription"), TRANSCRIPTION_ALL);
      assert.equal(await e.search("transcription").inputValue(), "");
      assert.equal(await countText(e, "transcription"), "3 modelos compatibles.");

      await search.fill("");
      assert.deepEqual(await e.modelOptions("analysis"), [ANALYSIS_ALL[0], ["google/gemini-flash", "Gemini Flash (google/gemini-flash)"], ...ANALYSIS_ALL.slice(2)]);
      assert.equal(await countText(e, "analysis"), "5 modelos compatibles.");

      // A pending pick survives a search that hides it, and Enter in the search box does not submit it.
      await e.select("analysis").selectOption("vendor/otro-analisis");
      await search.fill("audio");
      assert.equal(await e.modelValue("analysis"), "vendor/otro-analisis");
      assert.equal((await e.modelOptions("analysis")).some((option) => option[0] === "vendor/otro-analisis"), true);
      await search.press("Enter");
      await e.page.waitForTimeout(300);
      assert.equal(e.modelRequests("PATCH").length, 0, "Enter in the search must not save");
      assert.equal((await e.modelsSave.innerText()).trim(), "Guardar modelos (1)");
      assert.equal(e.page.url(), PAGE_URL, "no native submission");
      assert.equal(e.api.log.some((entry) => entry.search !== "" && entry.path.startsWith("/api/")), false);
      await shotModels(e, "desktop-models-search");
      assert.deepEqual(e.problems, []);
      await e.close();
    });

    await test("models: independent picks — each task saves only its own change (exact PATCH body), the other keeps its value; both together send both", async () => {
      const e = await env();
      await e.form();
      await e.modelsForm();
      await e.select("analysis").selectOption("vendor/otro-analisis");
      assert.deepEqual(await e.badges("analysis"), ["Predeterminado", "Sin guardar"]);
      assert.deepEqual(await e.badges("transcription"), ["Predeterminado"], "the other picker is untouched");
      assert.equal(await idLine(e, "analysis"), "ID: vendor/otro-analisis");
      assert.equal(await e.modelValue("transcription"), "");
      assert.equal((await e.modelsSave.innerText()).trim(), "Guardar modelos (1)");
      assert.equal(await e.modelsSave.getAttribute("aria-disabled"), null);
      await e.modelsSave.click();
      await eventually(async () => /Guardamos el modelo de análisis\./.test(await e.modelsStatus.innerText()), "analysis saved");
      assert.deepEqual(e.patchBodies(), [{ analysis: "vendor/otro-analisis" }], "only the changed task, no key, nothing else");
      assert.equal(e.modelRequests("PATCH")[0].path, `/api/workspaces/${A}/openrouter-models`);
      assert.match(e.modelRequests("PATCH")[0].contentType, /^application\/json/);
      assert.deepEqual(await e.badges("analysis"), ["Personalizado"]);
      assert.deepEqual(await e.badges("transcription"), ["Predeterminado"]);
      assert.equal(await e.modelValue("transcription"), "");
      assert.equal(e.modelRequests("GET").length, 2, "the initial read + the confirming re-read");
      assert.equal(await e.modelsAlert.count(), 0);
      assert.equal(await e.modelsSave.getAttribute("aria-disabled"), "true", "nothing left to save");
      assert.equal(await e.unsaved(), 10, "the credentials did not move");
      assert.equal(e.requests("PATCH", /credentials$/).length, 0, "choosing a model never saves a key");

      await e.select("transcription").selectOption("vendor/audio-pro");
      await e.modelsSave.click();
      await eventually(async () => /Guardamos el modelo de transcripción\./.test(await e.modelsStatus.innerText()), "transcription saved");
      assert.deepEqual(e.patchBodies()[1], { transcription: "vendor/audio-pro" });
      assert.equal(await e.modelValue("analysis"), "vendor/otro-analisis");

      await e.select("analysis").selectOption("google/gemini-flash");
      await e.select("transcription").selectOption("vendor/audio-lite");
      assert.equal((await e.modelsSave.innerText()).trim(), "Guardar modelos (2)");
      await e.modelsSave.click();
      await eventually(async () => /Guardamos los modelos de análisis y transcripción\./.test(await e.modelsStatus.innerText()), "both saved");
      assert.deepEqual(e.patchBodies()[2], { analysis: "google/gemini-flash", transcription: "vendor/audio-lite" });
      assert.deepEqual(e.api.models[A], { analysis: "google/gemini-flash", transcription: "vendor/audio-lite" });
      assert.equal(e.requests("PATCH", /credentials$/).length, 0);
      await nothingPersisted(e);
      assert.deepEqual(e.problems, []);
      await e.close();
    });

    await test("models: «Predeterminado» resets one task with an explicit null; the other task keeps its model", async () => {
      const e = await env({ models: { [A]: { analysis: "vendor/otro-analisis", transcription: "vendor/audio-pro" } } });
      await e.modelsForm();
      assert.equal(await e.modelValue("analysis"), "vendor/otro-analisis");
      assert.deepEqual(await e.badges("analysis"), ["Personalizado"]);
      await e.select("analysis").selectOption({ value: "" });
      assert.deepEqual(await e.badges("analysis"), ["Personalizado", "Sin guardar"]);
      assert.equal(await idLine(e, "analysis"), "ID: vendor/default-analysis (predeterminado)");
      await e.modelsSave.click();
      await eventually(async () => (await e.badges("analysis")).join() === "Predeterminado", "reset saved");
      assert.deepEqual(e.patchBodies(), [{ analysis: null }]);
      assert.equal(e.modelRequests("PATCH")[0].body, '{"analysis":null}');
      assert.equal(await e.modelValue("transcription"), "vendor/audio-pro");
      assert.deepEqual(await e.badges("transcription"), ["Personalizado"]);
      assert.deepEqual(e.api.models[A], { analysis: null, transcription: "vendor/audio-pro" });
      assert.match(await e.modelsStatus.innerText(), /Guardamos el modelo de análisis\./);
      assert.deepEqual(e.problems, []);
      await e.close();
    });

    await test("models: a save only counts as an exact 204 — a 200, 400, 401, 500, 503 or a network failure shows a fixed message, keeps the pick and marks nothing as saved", async () => {
      const e = await env();
      await e.modelsForm();
      await e.select("analysis").selectOption("vendor/otro-analisis");
      const alertText = async () => ((await e.modelsAlert.count()) === 1 ? (await e.modelsAlert.innerText()).trim() : null);
      let sent = 0;
      for (const [mode, message] of [["200", MODELS_MSG.save], ["network", MSG.network], ["500", MODELS_MSG.save], ["503", MODELS_MSG.catalogDown], ["400", MODELS_MSG.invalid]]) {
        e.api.modelsPatchMode = mode;
        await e.modelsSave.click();
        sent += 1;
        await eventually(async () => e.modelRequests("PATCH").length === sent && (await alertText()) === message, `message for ${mode}`);
        assert.equal(await e.modelValue("analysis"), "vendor/otro-analisis", `${mode}: the pick is kept for a retry`);
        assert.deepEqual(await e.badges("analysis"), ["Predeterminado", "Sin guardar"], `${mode}: nothing is marked as saved`);
        assert.doesNotMatch(await e.modelsStatus.innerText(), /Guardamos/);
        assert.equal(await e.main.evaluate((node) => node.innerText.includes("SECRET")), false, "the server's text is never shown");
        assert.equal((await e.modelsSave.innerText()).trim(), "Guardar modelos (1)");
      }
      assert.deepEqual(e.api.models[A], { analysis: null, transcription: null }, "the server saved nothing");
      // A 400/503 asks the server for the lists again (they may have changed), and keeps the pick.
      assert.equal(e.modelRequests("GET").length >= 3, true, "400 and 503 re-read the lists");
      assert.equal(await e.modelValue("analysis"), "vendor/otro-analisis");

      const refreshesBefore = await e.page.evaluate(() => window.__refreshCalls || 0);
      e.api.modelsPatchMode = "401";
      await e.modelsSave.click();
      await eventually(async () => (await alertText())?.includes("No pudimos verificar tu sesión"), "session message");
      assert.equal(await e.page.evaluate(() => window.__refreshCalls || 0), refreshesBefore + 1, "a dead session re-reads the server data");

      e.api.modelsPatchMode = "redirect";
      const before = e.modelRequests("PATCH").length;
      await e.modelsSave.click();
      await eventually(async () => e.modelRequests("PATCH").length === before + 1 && (await alertText()) === MSG.network, "redirect refused like a network failure");
      await e.page.waitForTimeout(300);
      assert.deepEqual(e.api.elsewhere, [], "the redirect target must receive nothing");

      e.api.modelsPatchMode = "ok";
      await e.modelsSave.click();
      await eventually(async () => /Guardamos el modelo de análisis\./.test(await e.modelsStatus.innerText()), "saved after fixing the cause");
      assert.equal(await e.modelsAlert.count(), 0);
      assert.deepEqual(await e.badges("analysis"), ["Personalizado"]);
      assert.deepEqual(e.api.models[A], { analysis: "vendor/otro-analisis", transcription: null });
      await shotModels(e, "desktop-models-saved");
      await e.close();
    });

    await test("models: if the re-read after a 204 disagrees it is NOT reported as saved — a warning shows and the pickers follow the server", async () => {
      const e = await env();
      await e.modelsForm();
      e.api.modelsPatchMode = "ignored";
      await e.select("analysis").selectOption("vendor/otro-analisis");
      await e.modelsSave.click();
      await eventually(async () => (await e.modelsAlert.count()) === 1 && (await e.modelsAlert.innerText()).trim() === MODELS_MSG.mismatch, "mismatch warning");
      assert.doesNotMatch(await e.modelsStatus.innerText(), /Guardamos/);
      assert.equal(await e.modelValue("analysis"), "", "shows what the server really has");
      assert.deepEqual(await e.badges("analysis"), ["Predeterminado"]);
      assert.equal(e.modelRequests("GET").length, 2);
      await shotModels(e, "desktop-models-mismatch");
      assert.deepEqual(e.problems, []);
      await e.close();
    });

    await test("models: if the confirming re-read cannot be read, only the confirmed operation is applied — the other picker and the lists stay as they were", async () => {
      const e = await env({ models: { [A]: { transcription: "vendor/audio-pro" } } });
      await e.modelsForm();
      e.api.modelsGetMode[A] = "network";
      await e.select("analysis").selectOption("vendor/otro-analisis");
      await e.modelsSave.click();
      await eventually(async () => /Guardamos el modelo de análisis\./.test(await e.modelsStatus.innerText()), "saved from the 204 alone");
      assert.deepEqual(e.patchBodies(), [{ analysis: "vendor/otro-analisis" }]);
      assert.deepEqual(await e.badges("analysis"), ["Personalizado"]);
      assert.deepEqual(await e.badges("transcription"), ["Personalizado"]);
      assert.equal(await e.modelValue("transcription"), "vendor/audio-pro");
      assert.deepEqual(await e.modelOptions("analysis"), ANALYSIS_ALL, "the lists were not blanked by the failed re-read");
      assert.equal(await e.modelsAlert.count(), 0);
      assert.equal(await e.models.locator("form").count(), 1);
      await e.close();
    });

    await test("models: a failing or slow read only affects its own section — the credentials load, can be filled and saved meanwhile; Reintentar recovers", async () => {
      const e = await env({ modelsGetMode: { [A]: "fail500" } });
      await e.form();
      await e.modelsAlert.waitFor();
      assert.equal((await e.modelsAlert.innerText()).replace(/\s+/g, " ").trim(), `${MODELS_MSG.load} Reintentar`);
      assert.equal(await e.models.locator("form").count(), 0);
      assert.equal(await e.models.locator("select").count(), 0);
      assert.equal(/Predeterminado/.test(await e.modelsText()), false, "a failed read must not show a made-up default");
      assert.equal(await e.main.evaluate((node) => node.innerText.includes("SECRET")), false, "the server's text is never shown");
      assert.equal(await e.section.getByRole("alert").count(), 0, "the credentials are not in error");
      assert.equal(await e.unsaved(), 10);
      await shotModels(e, "desktop-models-load-error");

      // The secrets keep working while the models are down.
      await e.field("Clave para análisis de contenido").fill(FAKE_GENERAL);
      await e.field("Client key de TikTok").fill(FAKE_ID);
      await e.save.click();
      await eventually(async () => (await e.saved()) === 2, "credentials saved while the models failed");
      assert.equal(e.requests("PATCH", /credentials$/).length, 1);
      assert.equal(e.modelRequests("PATCH").length, 0);
      await e.field("Client secret de TikTok").fill("FAKE-TYPED-BEFORE-RETRY");

      e.api.modelsGetMode[A] = "ok";
      await e.models.getByRole("button", { name: "Reintentar", exact: true }).click();
      await e.modelsForm();
      assert.equal(await e.modelsAlert.count(), 0);
      assert.equal(e.modelRequests("GET").length, 2, "initial + retry");
      assert.equal(await e.field("Client secret de TikTok").inputValue(), "FAKE-TYPED-BEFORE-RETRY", "retrying the models does not touch what is typed in the credentials");
      assert.equal(e.requests("GET", /\/credentials$/).length, 1, "and does not re-read them");
      await noSecretsLeft(e, [FAKE_GENERAL, FAKE_ID]); // the third value is still typed on purpose, so it is checked above, not here

      // Slow read: the section waits on its own, the credentials form is there and usable.
      const slow = await env({ holdModels: [A] });
      await slow.form();
      await eventually(async () => /Cargando modelos…/.test(await slow.modelsText()), "models loading");
      assert.equal(await slow.models.locator("form").count(), 0);
      assert.equal(await slow.models.locator("select").count(), 0);
      await slow.field("Clave para análisis de contenido").fill(FAKE_GENERAL);
      await slow.save.click();
      await eventually(async () => (await slow.saved()) === 1, "credential saved while the models load");
      slow.api.holds[`MGET:${A}`].release();
      await slow.modelsForm();
      assert.equal(await slow.modelValue("analysis"), "");
      assert.deepEqual(slow.problems, []);
      await slow.close();
      await e.close();
    });

    await test("models: an unreadable 200 and a network failure are errors too (fixed messages, retry offered), never a made-up state", async () => {
      const e = await env({ modelsGetMode: { [A]: "unreadable" } });
      await e.modelsAlert.waitFor();
      assert.equal((await e.modelsAlert.innerText()).replace(/\s+/g, " ").trim(), `${MSG.unreadable} Reintentar`);
      assert.equal(await e.models.locator("select").count(), 0);
      e.api.modelsGetMode[A] = "network";
      await e.models.getByRole("button", { name: "Reintentar", exact: true }).click();
      await eventually(async () => (await e.modelsAlert.count()) === 1 && (await e.modelsAlert.innerText()).includes("No pudimos conectar con el servidor"), "network message");
      assert.equal((await e.modelsAlert.innerText()).replace(/\s+/g, " ").trim(), `${MSG.network} Reintentar`);
      assert.equal(await e.models.locator("form").count(), 0);
      await e.close();
    });

    await test("models: with the catalog down the saved settings still show; only «Predeterminado» and the saved model can be chosen; Reintentar loads the lists and keeps the pending pick", async () => {
      const e = await env({ models: { [A]: { analysis: "vendor/otro-analisis" } }, modelsGetMode: { [A]: "nocatalog" } });
      await e.modelsForm();
      const down = e.models.locator('[data-slot="openrouter-models-catalog-down"]');
      assert.equal(await down.count(), 1);
      assert.match(await down.innerText(), /No pudimos cargar la lista de modelos\./);
      assert.equal(await e.search("analysis").count(), 0, "nothing to search");
      assert.deepEqual(await e.modelOptions("analysis"), [DEFAULT_ANALYSIS, ["vendor/otro-analisis", "vendor/otro-analisis (guardado)"]]);
      assert.deepEqual(await e.modelOptions("transcription"), [DEFAULT_TRANSCRIPTION]);
      assert.equal(await e.modelValue("analysis"), "vendor/otro-analisis", "the saved model is preserved");
      assert.deepEqual(await e.badges("analysis"), ["Personalizado"]);
      assert.equal(await idLine(e, "analysis"), "ID: vendor/otro-analisis");
      assert.equal(await e.models.locator('[data-slot="openrouter-model-unlisted"]').count(), 0, "we never saw a catalog, so nothing is «missing» from it");
      await shotModels(e, "desktop-models-catalog-down");

      await e.select("analysis").selectOption({ value: "" });
      e.api.modelsGetMode[A] = "ok";
      await down.getByRole("button", { name: "Reintentar", exact: true }).click();
      await eventually(async () => (await e.search("analysis").count()) === 1, "lists loaded");
      assert.equal(await down.count(), 0);
      assert.equal(await e.modelValue("analysis"), "", "the pending reset survived the retry");
      assert.deepEqual(await e.badges("analysis"), ["Personalizado", "Sin guardar"]);
      assert.deepEqual(await e.modelOptions("analysis"), ANALYSIS_ALL, "the full list, with the saved model among the catalog entries");
      assert.equal(e.modelRequests("GET").length, 2);
      await e.modelsSave.click();
      await eventually(async () => (await e.badges("analysis")).join() === "Predeterminado", "reset saved");
      assert.deepEqual(e.patchBodies(), [{ analysis: null }]);

      // The reset needs no catalog at all: it also saves while the lists are down.
      const down2 = await env({ models: { [A]: { transcription: "vendor/audio-pro" } }, modelsGetMode: { [A]: "nocatalog" } });
      await down2.modelsForm();
      await down2.select("transcription").selectOption({ value: "" });
      await down2.modelsSave.click();
      await eventually(async () => /Guardamos el modelo de transcripción\./.test(await down2.modelsStatus.innerText()), "reset saved with the catalog down");
      assert.deepEqual(down2.patchBodies(), [{ transcription: null }]);
      assert.deepEqual(await down2.modelOptions("transcription"), [DEFAULT_TRANSCRIPTION], "no stale saved option once it is the default");
      assert.deepEqual(down2.problems, []);
      await down2.close();
      await e.close();
    });

    await test("models: a saved model the catalog no longer lists is kept, flagged and explained; it can be kept, replaced, restored or reset — never silently swapped", async () => {
      const e = await env({ models: { [A]: { analysis: "vendor/retirado" } } });
      await e.modelsForm();
      assert.equal(await e.modelValue("analysis"), "vendor/retirado");
      assert.deepEqual((await e.modelOptions("analysis"))[1], ["vendor/retirado", "vendor/retirado (no figura en el catálogo)"]);
      assert.equal(await e.models.locator('[data-slot="openrouter-model-unlisted"]').count(), 1);
      assert.match(await e.modelsText(), /Este modelo no figura en la lista de compatibles\. Podés conservarlo o volver al predeterminado/);
      assert.deepEqual(await e.badges("analysis"), ["Personalizado"]);
      assert.equal(await e.modelsSave.getAttribute("aria-disabled"), "true", "keeping it is not a change");
      await shotModels(e, "desktop-models-unlisted");

      await e.select("analysis").selectOption("vendor/otro-analisis");
      assert.equal(await e.models.locator('[data-slot="openrouter-model-unlisted"]').count(), 0);
      assert.equal((await e.modelOptions("analysis")).some((option) => option[0] === "vendor/retirado"), true, "it stays reachable to go back");
      await e.select("analysis").selectOption("vendor/retirado");
      assert.equal(await e.models.locator('[data-slot="openrouter-model-unlisted"]').count(), 1);
      assert.equal(await e.modelsSave.getAttribute("aria-disabled"), "true");
      assert.equal(e.modelRequests("PATCH").length, 0);

      await e.select("analysis").selectOption({ value: "" });
      await e.modelsSave.click();
      await eventually(async () => (await e.badges("analysis")).join() === "Predeterminado", "reset saved");
      assert.deepEqual(e.patchBodies(), [{ analysis: null }]);
      assert.equal((await e.modelOptions("analysis")).some((option) => option[0] === "vendor/retirado"), false, "gone once it is no longer saved");
      assert.deepEqual(e.problems, []);
      await e.close();
    });

    await test("models: the «todavía no ejecuta» notice shows for any workspace that is not the one linked to the history — and only there; the form works either way", async () => {
      const e = await env({ legacy: A });
      await e.modelsForm();
      const notice = e.models.locator('[data-slot="openrouter-models-not-executed"]');
      assert.equal(await notice.count(), 0, "the linked workspace runs analysis: no notice");
      assert.equal((await e.modelsText()).replace(/\s+/g, " ").includes(MODELS_MSG.applies), true);

      await switchTo(e, B, "Marca B");
      await e.modelsForm();
      assert.equal(await notice.count(), 1);
      assert.equal((await notice.innerText()).trim(), MODELS_MSG.notExecuted);
      assert.equal(await e.select("analysis").isEnabled(), true, "still editable: the models are stored");
      assert.equal((await e.modelsText()).replace(/\s+/g, " ").includes(MODELS_MSG.applies), true);
      await e.select("analysis").selectOption("vendor/otro-analisis");
      await e.modelsSave.click();
      await eventually(async () => /Guardamos el modelo de análisis\./.test(await e.modelsStatus.innerText()), "saved in B");
      assert.equal(e.modelRequests("PATCH")[0].path, `/api/workspaces/${B}/openrouter-models`);

      await switchTo(e, A, "Marca A");
      await e.modelsForm();
      assert.equal(await notice.count(), 0, "back in the linked workspace the notice is gone");
      assert.equal(await e.modelValue("analysis"), "", "B's choice did not travel to A");
      await e.close();
    });

    await test("models: switching workspace cancels the old read and ignores its late answer; nothing picked, searched or reported in A shows in B", async () => {
      // 1) A's read is held open (a slow network); B has its own saved models.
      const e = await env({ models: { [A]: { analysis: "vendor/otro-analisis" }, [B]: { transcription: "vendor/audio-lite" } }, holdModels: [A] });
      await eventually(async () => /Cargando modelos…/.test(await e.modelsText()), "A is loading");
      await switchTo(e, B, "Marca B");
      await e.modelsForm();
      assert.equal(await e.modelValue("analysis"), "", "B's own state");
      assert.equal(await e.modelValue("transcription"), "vendor/audio-lite");
      e.api.holds[`MGET:${A}`].release();
      await e.page.waitForTimeout(400);
      assert.equal(await e.modelValue("analysis"), "", "the late answer for A was ignored");
      assert.equal(await e.modelValue("transcription"), "vendor/audio-lite");
      assert.deepEqual(await e.badges("analysis"), ["Predeterminado"]);
      assert.equal(e.api.failed.some((request) => request.method === "GET" && request.path === `/api/workspaces/${A}/openrouter-models`), true, "A's read was cancelled by the browser");
      assert.deepEqual(e.modelRequests("GET").map((entry) => entry.path), [`/api/workspaces/${A}/openrouter-models`, `/api/workspaces/${B}/openrouter-models`]);
      assert.deepEqual(e.problems, []);
      await e.close();

      // 2) A pick, a search, an error and a save in flight in A: none of it reaches B, and the save lands in A.
      const f = await env({ models: { [B]: { analysis: "google/gemini-flash" } } });
      await f.modelsForm();
      await f.search("analysis").fill("otro");
      await f.select("analysis").selectOption("vendor/otro-analisis");
      f.api.modelsPatchMode = "500";
      await f.modelsSave.click();
      await eventually(async () => (await f.modelsAlert.count()) === 1, "an error in A");
      f.api.modelsPatchMode = "ok";
      f.api.hold("MPATCH");
      await f.modelsSave.click();
      await eventually(async () => f.modelRequests("PATCH").length === 2, "second PATCH sent");
      assert.equal((await f.modelsSave.innerText()).trim(), "Guardando…");

      await switchTo(f, B, "Marca B");
      await f.modelsForm();
      assert.equal(await f.modelValue("analysis"), "google/gemini-flash", "B shows only its own model");
      assert.deepEqual(await f.badges("analysis"), ["Personalizado"]);
      assert.equal(await f.search("analysis").inputValue(), "", "the search text did not travel");
      assert.equal(await f.modelsAlert.count(), 0, "A's error is not B's");
      assert.equal((await f.modelsSave.innerText()).trim(), "Guardar modelos", "B's form is idle, not «Guardando…»");
      assert.equal(await f.modelsSave.getAttribute("aria-disabled"), "true");

      f.api.holds.MPATCH.release();
      await f.page.waitForTimeout(500);
      const patches = f.modelRequests("PATCH");
      assert.equal(patches.length, 2);
      assert.equal(patches.every((entry) => entry.path === `/api/workspaces/${A}/openrouter-models`), true, "both went to A, the workspace they were chosen in");
      assert.deepEqual(patches.map((entry) => JSON.parse(entry.body)), [{ analysis: "vendor/otro-analisis" }, { analysis: "vendor/otro-analisis" }]);
      assert.equal(f.api.log.some((entry) => entry.method === "PATCH" && entry.path.includes(B)), false);
      assert.doesNotMatch(await f.modelsStatus.innerText(), /Guardamos/, "A's success is not shown in B");
      assert.equal(await f.modelValue("analysis"), "google/gemini-flash");
      assert.deepEqual(await f.badges("analysis"), ["Personalizado"]);
      assert.equal(await f.modelsAlert.count(), 0);
      assert.deepEqual(f.modelRequests("GET").map((entry) => entry.path), [`/api/workspaces/${A}/openrouter-models`, `/api/workspaces/${B}/openrouter-models`], "no read-back for a workspace that is no longer on screen");

      await switchTo(f, A, "Marca A");
      await f.modelsForm();
      assert.equal(await f.modelValue("analysis"), "vendor/otro-analisis", "A, read fresh, shows what was really saved there");
      assert.deepEqual(await f.badges("analysis"), ["Personalizado"]);
      await nothingPersisted(f);
      assert.deepEqual(f.problems, []);
      await f.close();
    });

    await test("models mobile 375px: stacked pickers, no horizontal overflow even with a very long id, controls at least 36px tall, Guardar full width", async () => {
      const e = await env({ viewport: { width: 375, height: 667 }, models: { [A]: { analysis: LONG_ID } } });
      await e.form();
      await e.modelsForm();
      await e.select("transcription").selectOption("vendor/audio-pro");
      await e.models.scrollIntoViewIfNeeded();
      const metrics = await e.page.evaluate(() => {
        const main = document.querySelector("main");
        const models = document.querySelector('[data-slot="workspace-openrouter-models"]');
        const rect = (node) => { const r = node.getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom), right: Math.round(r.right), width: Math.round(r.width), height: Math.round(r.height) }; };
        const pickers = [...models.querySelectorAll('[data-slot="openrouter-model-picker"]')].map(rect);
        return {
          documentOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          mainOverflow: main.scrollWidth - main.clientWidth,
          controls: [...models.querySelectorAll("select, input[type=search], button[type=submit]")].map((node) => ({ tag: node.tagName, ...rect(node) })),
          form: rect(models.querySelector("form")),
          save: rect(models.querySelector("button[type=submit]")),
          idOverflow: [...models.querySelectorAll('[data-slot="openrouter-model-id"]')].map((node) => node.scrollWidth - node.clientWidth),
          pickers,
        };
      });
      assert.equal(metrics.documentOverflow <= 0 && metrics.mainOverflow <= 0, true, `no horizontal overflow: ${JSON.stringify(metrics)}`);
      assert.equal(metrics.controls.length, 5, "two searches, two selects, one save");
      for (const control of metrics.controls) assert.equal(control.height >= 36 && control.right <= 375, true, `touch-sized and inside the screen: ${JSON.stringify(control)}`);
      assert.equal(Math.abs(metrics.save.width - metrics.form.width) <= 1, true, `Guardar must be full width: ${JSON.stringify([metrics.save, metrics.form])}`);
      assert.deepEqual(metrics.idOverflow.filter((overflow) => overflow > 0), [], "the long id wraps instead of overflowing");
      assert.equal(metrics.pickers[1].top >= metrics.pickers[0].bottom, true, "one under the other");
      assert.equal(await idLine(e, "analysis"), `ID: ${LONG_ID}`);
      await shotModels(e, "mobile-models");
      assert.deepEqual(e.problems, []);
      await e.close();
    });

    await test("models keyboard: Tab reaches the search then the select, the arrow keys change the choice, the focus is visible, and the labels name every control", async () => {
      const e = await env();
      await e.modelsForm();
      await e.search("analysis").focus();
      await e.page.keyboard.press("Tab");
      assert.equal(await e.select("analysis").evaluate((node) => node === document.activeElement), true, "Tab goes from the search to its select");
      await e.page.waitForTimeout(350); // the ring fades in (200ms): read it once it is there
      const ring = await e.select("analysis").evaluate((node) => getComputedStyle(node).boxShadow);
      assert.notEqual(ring, "none", "a visible focus ring on the select");
      await e.page.keyboard.press("ArrowDown");
      assert.notEqual(await e.modelValue("analysis"), "", "the arrow keys pick a model");
      assert.deepEqual(await e.badges("analysis"), ["Predeterminado", "Sin guardar"]);
      await e.page.keyboard.press("Tab");
      assert.equal(await e.search("transcription").evaluate((node) => node === document.activeElement), true, "then the next picker");
      await e.page.waitForTimeout(350);
      assert.notEqual(await e.search("transcription").evaluate((node) => getComputedStyle(node).boxShadow), "none", "a visible focus ring on the search");
      // Every control is reachable by its accessible name alone.
      for (const label of [ANALYSIS_LABEL, TRANSCRIPTION_LABEL]) {
        assert.equal(await e.page.getByRole("combobox", { name: label, exact: true }).count(), 1);
        assert.equal(await e.page.getByRole("searchbox", { name: `Buscar: ${label}`, exact: true }).count(), 1);
      }
      assert.equal(await e.models.locator("select, input").evaluateAll((nodes) => nodes.filter((node) => !node.labels?.length && !node.getAttribute("aria-label")).length), 0, "no control without a name");
      assert.deepEqual(e.problems, []);
      await e.close();
    });

    await test("models: without an active workspace there is no models section and no models request", async () => {
      const e = await env({ active: null });
      assert.equal(await e.models.count(), 0);
      assert.equal(await e.page.locator("select").count(), 0);
      await e.page.waitForTimeout(300);
      assert.equal(e.modelRequests("GET").length, 0);
      await e.activate(A, "Marca A", "Entrar a");
      await e.modelsForm();
      assert.equal(e.modelRequests("GET").length, 1);
      assert.deepEqual(e.problems, []);
      await e.close();
    });

    await test("models: the server-rendered page (before hydration) has the section in its loading state: no form, no select, no input, nothing to submit", async () => {
      const context = await browser.newContext({ viewport: { width: 1280, height: 700 } });
      const page = await context.newPage();
      const seen = [];
      await context.route(`${ORIGIN}/**`, (route) => {
        seen.push(route.request().method());
        return route.fulfill({ status: 200, contentType: "text/html", body: documentHtml(A).replace('<script src="/bundle.js"></script>', "") });
      });
      await page.goto(PAGE_URL);
      const models = page.locator('[data-slot="workspace-openrouter-models"]');
      assert.equal(await models.count(), 1);
      assert.match(await models.innerText(), /Cargando modelos…/);
      assert.equal(await models.locator("form, select, input, button").count(), 0);
      assert.equal(seen.every((method) => method === "GET"), true);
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
