/* Standalone local fixture: node src/app/account/dashboard-sync-schedule-browser-harness.cjs (from the repo root). */
/* Renders the REAL DashboardSyncSchedule with the app's Tailwind in Chromium and drives load, edit, save, pause, errors, */
/* retry and the keyboard. Isolated: no application server, backend or database; `/api/sync/schedule` is an in-process   */
/* Playwright mock on a fake origin.                                                                                      */
/* Optional: CHROMIUM_PATH=<binary>, SCHEDULE_HARNESS_SCREENSHOTS=<dir>. */
/* eslint-disable @typescript-eslint/no-require-imports */
const { build } = require("esbuild");
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ORIGIN = "http://schedule.test";
const src = path.resolve(__dirname, "../../");
const shots = process.env.SCHEDULE_HARNESS_SCREENSHOTS;
const DEFAULT = { enabled: true, time: "06:00", timeZone: "America/Argentina/Buenos_Aires" };
const MIGRATION_ERROR = "Programación no disponible. Verifica la instalación de la migración.";

const ENTRY = `
import { createRoot } from "react-dom/client";
import { DashboardSyncSchedule } from "@/app/account/dashboard-sync-schedule";
createRoot(document.getElementById("app")).render(<main className="mx-auto max-w-5xl p-4 sm:p-6"><DashboardSyncSchedule /></main>);
`;

async function bundle() {
  const result = await build({
    stdin: { contents: ENTRY, resolveDir: __dirname, loader: "tsx", sourcefile: "schedule-harness.tsx" },
    bundle: true,
    write: false,
    jsx: "automatic",
    format: "iife",
    alias: { "@": src },
    define: { "process.env.NODE_ENV": '"development"' },
  });
  return result.outputFiles[0].text;
}

async function compileCss() {
  const entry = require.resolve("@tailwindcss/postcss");
  const postcss = require(require.resolve("postcss", { paths: [path.dirname(entry)] }));
  const plugin = require(entry);
  const cssPath = path.join(src, "app", "globals.css");
  const result = await postcss([(plugin.default ?? plugin)()]).process(fs.readFileSync(cssPath, "utf8"), { from: cssPath });
  return result.css;
}

(async () => {
  const deadline = setTimeout(() => { console.error("[timeout]"); process.exit(1); }, 150000);
  const [js, css] = await Promise.all([bundle(), compileCss()]);
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined });
  if (shots) fs.mkdirSync(shots, { recursive: true });
  let failures = 0;

  async function open({ viewport = { width: 1280, height: 900 }, theme = "dark", get = [], patch = [] } = {}) {
    const context = await browser.newContext({ viewport, locale: "es-AR" });
    const page = await context.newPage();
    // `get`/`patch` are queues of one-off replies; once empty the mock behaves like the real route.
    const api = { stored: { ...DEFAULT }, gets: 0, patches: [], get, patch, problems: [], release: null };
    page.on("pageerror", (error) => api.problems.push(error.message));
    page.on("console", (message) => {
      if (["error", "warning"].includes(message.type()) && !/Failed to load resource/.test(message.text())) api.problems.push(message.text());
    });
    const json = (route, status, body) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    await context.route("**/*", async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin !== ORIGIN) return route.abort();
      if (url.pathname === "/bundle.js") return route.fulfill({ contentType: "text/javascript", body: js });
      if (url.pathname === "/") {
        return route.fulfill({
          contentType: "text/html",
          body: `<!doctype html><html lang="es" data-theme="${theme}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style></head><body><div id="app"></div><script src="/bundle.js"></script></body></html>`,
        });
      }
      if (url.pathname !== "/api/sync/schedule") return route.fulfill({ status: 404 });
      if (request.method() === "GET") {
        api.gets += 1;
        const reply = api.get.shift();
        return reply ? json(route, reply.status, reply.body) : json(route, 200, api.stored);
      }
      const sent = JSON.parse(request.postData());
      api.patches.push(sent);
      const reply = api.patch.shift();
      if (reply?.abort) return route.abort();
      if (reply?.hold) await new Promise((resolve) => { api.release = resolve; });
      if (reply?.status) return json(route, reply.status, reply.body);
      api.stored = sent;
      return json(route, 200, sent);
    });
    await page.goto(`${ORIGIN}/`);
    const ui = {
      toggle: page.getByRole("switch", { name: "Sincronización automática" }),
      time: page.getByLabel("Hora local"),
      zone: page.getByLabel("Zona horaria"),
      save: page.getByRole("button", { name: /Guardar programación|Guardando/ }),
      discard: page.getByRole("button", { name: /Descartar cambios|Recargar lo guardado/ }),
      retry: page.getByRole("button", { name: "Reintentar" }),
      status: page.getByRole("status"),
      alert: page.getByRole("alert"),
    };
    return { context, page, api, ...ui };
  }

  const has = (locator, textOrPattern) => locator.filter({ hasText: textOrPattern }).waitFor({ timeout: 4000 });
  const focused = (locator) => locator.evaluate((node) => node === document.activeElement);
  const shot = (env, name) => (shots ? env.page.screenshot({ path: path.join(shots, `${name}.png`), fullPage: true, animations: "disabled" }) : null);

  async function check(name, options, fn) {
    const env = await open(options);
    try {
      await fn(env);
      assert.deepEqual(env.api.problems, []);
      console.log(`  ok   ${name}`);
    } catch (error) {
      failures += 1;
      console.log(`  FAIL ${name}: ${error.message}`);
    } finally {
      await env.context.close();
    }
  }

  await check("loads the default, nothing to save", {}, async (env) => {
    await env.toggle.waitFor();
    assert.equal(await env.toggle.getAttribute("aria-checked"), "true");
    assert.equal(await env.time.inputValue(), "06:00");
    assert.equal(await env.zone.inputValue(), DEFAULT.timeZone);
    await env.save.click({ force: true });
    await env.time.press("Enter");
    assert.equal(env.api.patches.length, 0);
    await shot(env, "desktop-dark-default");
  });

  await check("keyboard: pause, visible focus, held save keeps focus and blocks double submit", { patch: [{ hold: true }] }, async (env) => {
    await env.toggle.waitFor();
    const ring = () => env.page.evaluate(() => {
      const style = getComputedStyle(document.activeElement);
      return style.boxShadow !== "none" || (style.outlineStyle !== "none" && style.outlineWidth !== "0px");
    });
    await env.page.keyboard.press("Tab");
    assert.ok(await focused(env.toggle), "first tab stop is the switch");
    assert.ok(await ring(), "switch focus visible");
    await env.page.keyboard.press("Space");
    await has(env.status, "Cambios sin guardar");
    assert.equal(env.api.patches.length, 0, "toggling alone never saves");
    for (let i = 0; i < 8 && !(await focused(env.save)); i += 1) {
      await env.page.keyboard.press("Tab");
      assert.ok(await ring(), "every tab stop shows focus");
    }
    assert.ok(await focused(env.save), "save reachable by keyboard");
    await shot(env, "desktop-dark-dirty-focus");
    await env.page.keyboard.press("Enter");
    await has(env.status, "Guardando programación");
    await env.page.keyboard.press("Enter");
    await env.toggle.click({ force: true });
    assert.equal(await env.toggle.getAttribute("aria-checked"), "false", "edits ignored while saving");
    assert.equal(await env.page.getByText("Programación guardada").count(), 0, "no success before the server answers");
    env.api.release();
    await has(env.status, "quedó en pausa desde ahora");
    assert.deepEqual(env.api.patches, [{ ...DEFAULT, enabled: false }]);
    await env.save.focus();
    assert.ok(await focused(env.save));
    await shot(env, "desktop-dark-saved");
  });

  await check("saves time and zone, then discard restores the saved values", {}, async (env) => {
    await env.time.fill("07:45");
    await env.zone.selectOption("UTC");
    await env.save.click();
    await has(env.status, "siguiente día local: 07:45 (UTC)");
    assert.deepEqual(env.api.patches, [{ enabled: true, time: "07:45", timeZone: "UTC" }]);
    await env.time.fill("10:00");
    await has(env.status, "Cambios sin guardar");
    await env.discard.click();
    assert.equal(await env.time.inputValue(), "07:45");
    assert.equal(env.api.patches.length, 1);
  });

  await check("missing migration: alert, SQL hint, retry recovers and keeps focus", { get: [{ status: 503, body: { error: MIGRATION_ERROR } }] }, async (env) => {
    await has(env.alert, "20261129033334_dashboard_schedule.sql");
    assert.equal(await env.toggle.count(), 0);
    await shot(env, "desktop-dark-migration");
    await env.retry.focus();
    await env.page.keyboard.press("Enter");
    await env.toggle.waitFor();
    assert.equal(env.api.gets, 2);
    assert.ok(await focused(env.page.getByRole("heading", { name: "Sincronización del Dashboard" })));
  });

  await check("rejected save keeps the draft and never says it was saved", { patch: [{ status: 400, body: { error: "Configuración inválida." } }] }, async (env) => {
    await env.time.fill("08:00");
    await env.save.click();
    await has(env.alert, "No se guardó.");
    assert.equal(await env.time.inputValue(), "08:00");
    assert.equal(await env.page.getByText("Programación guardada").count(), 0);
    await env.save.click();
    await has(env.status, "Programación guardada");
  });

  await check("unconfirmed save (503) offers to reload what is stored", { patch: [{ status: 503, body: { error: MIGRATION_ERROR } }] }, async (env) => {
    await env.toggle.click();
    await env.save.click();
    await has(env.alert, "No se pudo confirmar el guardado.");
    await shot(env, "desktop-dark-unconfirmed");
    await env.discard.click();
    await env.toggle.waitFor();
    await env.page.waitForFunction(() => document.querySelector('[role="switch"]')?.getAttribute("aria-checked") === "true");
    assert.equal(env.api.gets, 2);
  });

  await check("network drop while saving is unconfirmed", { patch: [{ abort: true }] }, async (env) => {
    await env.toggle.click();
    await env.save.click();
    await has(env.alert, "Se perdió la conexión");
    assert.equal(await env.toggle.getAttribute("aria-checked"), "false");
  });

  for (const theme of ["dark", "light"]) {
    for (const width of [320, 375]) {
      await check(`mobile ${width}px ${theme}: no overflow, 44px targets`, { viewport: { width, height: 800 }, theme }, async (env) => {
        await env.toggle.click();
        for (const control of [env.time, env.zone, env.save, env.discard]) {
          assert.ok((await control.boundingBox()).height >= 43.5, "target height");
        }
        assert.ok(await env.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "horizontal overflow");
        await shot(env, `mobile-${width}-${theme}`);
      });
    }
  }
  await check("desktop light", { theme: "light" }, async (env) => {
    await env.toggle.waitFor();
    await shot(env, "desktop-light-default");
  });

  await browser.close();
  clearTimeout(deadline);
  console.log(failures ? `${failures} check(s) failed` : "all checks passed");
  process.exit(failures ? 1 : 0);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
