/* Standalone local fixture: node src/components/workspaces/workspace-credentials-form-browser-harness.cjs (from the repo root). */
/* Renders the real WorkspaceCredentialsForm on the server (SSR), hydrates it in Chromium and drives the real UI. */
/* No application server, network, database or credentials: pages are served in-process through Playwright routes. */
/* Set CREDENTIALS_HARNESS_SCREENSHOTS=<dir> to also write screenshots. */
/* eslint-disable @typescript-eslint/no-require-imports */
const { build } = require("esbuild");
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ORIGIN = "http://credentials.test";
const PAGE_URL = `${ORIGIN}/settings/credentials?tab=keys`;
const src = path.resolve(__dirname, "../../");
const shots = process.env.CREDENTIALS_HARNESS_SCREENSHOTS;

const SECRET_ID = "SECRET-IG-ID-1234567890";
const SECRET_OR = "SECRET-OR-TOKEN-abcdef";
const SECRET_ERR = "SECRET-IN-THROWN-ERROR";

const COMMON = `
import { useEffect, useState } from "react";
import { WorkspaceCredentialsForm } from "@/components/workspaces/workspace-credentials-form";

const FIELDS = {
  w1: [
    { key: "instagram", label: "Instagram", description: "Cuenta profesional conectada a una página de Facebook.", instructions: ["Abrí Meta for Developers.", "Generá un token de larga duración."], fields: [
      { key: "instagram.accessToken", label: "Access token", configured: true },
      { key: "instagram.businessId", label: "ID de la cuenta", configured: false, description: "Es un número de 15 a 17 dígitos." } ] },
    { key: "tiktok", label: "TikTok", instructions: "Creá una app en TikTok for Developers.", fields: [
      { key: "tiktok.clientKey", label: "Client key", configured: false },
      { key: "tiktok.clientSecret", label: "Client secret", configured: true } ] },
    { key: "youtube", label: "YouTube", fields: [{ key: "youtube.apiKey", label: "API key", configured: false }] },
    { key: "openrouter", label: "OpenRouter", fields: [{ key: "openrouter.apiKey", label: "API key", configured: true }] },
  ],
  w2: [
    { key: "instagram", label: "Instagram", fields: [
      { key: "instagram.accessToken", label: "Access token", configured: true },
      { key: "instagram.businessId", label: "ID de la cuenta", configured: false } ] },
  ],
};
const NAMES = { w1: "AI Growth", w2: "Un espacio de trabajo con un nombre extremadamente largo que no entra en la pantalla de un teléfono" };

export function Harness() {
  const [state, setState] = useState({ workspaceId: "w1", errorMessage: null, isLoading: false });
  if (typeof window !== "undefined") window.__set = (patch) => setState((current) => ({ ...current, ...patch }));
  useEffect(() => { window.__hydrated = true; }, []);
  return (
    <WorkspaceCredentialsForm
      key={state.workspaceId}
      workspaceName={NAMES[state.workspaceId]}
      sections={FIELDS[state.workspaceId]}
      onSave={(values) => window.__onSave(values)}
      isLoading={state.isLoading}
      errorMessage={state.errorMessage}
    />
  );
}
`;

const SERVER_ENTRY = `${COMMON}
import { renderToString } from "react-dom/server";
export const renderHtml = () => renderToString(<Harness />);
`;
const CLIENT_ENTRY = `${COMMON}
import { hydrateRoot } from "react-dom/client";
hydrateRoot(document.getElementById("app"), <Harness />);
`;

async function bundle(contents, platform, format) {
  const result = await build({
    stdin: { contents, resolveDir: __dirname, loader: "tsx", sourcefile: "credentials-harness.tsx" },
    bundle: true,
    write: false,
    jsx: "automatic",
    platform,
    format,
    alias: { "@": src },
    define: { "process.env.NODE_ENV": '"development"' },
    outfile: path.join(__dirname, "__credentials-harness.js"),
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

async function eventually(check, label, timeout = 3000) {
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
  const deadline = setTimeout(() => { console.error("[phase:timeout]"); process.exit(1); }, 150000);
  const results = [];
  try {
    console.log("[phase:bundle]");
    const clientJs = await bundle(CLIENT_ENTRY, "browser", "iife");
    const serverModule = { exports: {} };
    new Function("module", "exports", "require", await bundle(SERVER_ENTRY, "node", "cjs"))(serverModule, serverModule.exports, require);
    const ssrHtml = serverModule.exports.renderHtml();
    const css = await compileCss();
    const documentHtml = (withScript) => `<!doctype html><html lang="es" data-theme="light"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style></head><body class="bg-background text-foreground"><main class="p-4 sm:p-8"><div id="app">${ssrHtml}</div></main>${withScript ? '<script src="/bundle.js"></script>' : ""}</body></html>`;

    console.log("[phase:launch]");
    browser = await chromium.launch({ headless: true });
    if (shots) fs.mkdirSync(shots, { recursive: true });

    /** One isolated page: its own save controller, request log and console log. */
    async function env({ viewport = { width: 1024, height: 900 }, ssrOnly = false } = {}) {
      const context = await browser.newContext({ viewport });
      const page = await context.newPage();
      const calls = [];
      const requests = [];
      const consoleTexts = [];
      const problems = [];
      const state = { mode: "ok", delay: 350 };
      await context.exposeFunction("__onSave", async (values) => {
        calls.push(values);
        if (state.mode === "slow") await new Promise((resolve) => setTimeout(resolve, state.delay));
        if (state.mode === "reject") throw new Error(SECRET_ERR);
        if (state.mode === "false") return false;
        return undefined;
      });
      await context.route(`${ORIGIN}/**`, (route) => {
        const request = route.request();
        requests.push({ method: request.method(), url: request.url(), body: request.postData() });
        if (request.url().endsWith("/bundle.js")) return route.fulfill({ status: 200, contentType: "text/javascript", body: clientJs });
        return route.fulfill({ status: 200, contentType: "text/html", body: documentHtml(!ssrOnly) });
      });
      page.on("pageerror", (error) => problems.push(`pageerror: ${error.message}`));
      page.on("console", (message) => {
        consoleTexts.push(message.text());
        if (message.type() === "error" || message.type() === "warning") problems.push(`console.${message.type()}: ${message.text()}`);
      });
      let navigations = 0;
      page.on("framenavigated", (frame) => { if (frame === page.mainFrame()) navigations += 1; });
      await page.goto(PAGE_URL);
      if (!ssrOnly) await page.waitForFunction(() => window.__hydrated === true);
      navigations = 0;
      const harness = {
        page,
        calls,
        requests,
        consoleTexts,
        problems,
        state,
        navigations: () => navigations,
        close: () => context.close(),
        input: (label) => page.getByLabel(label, { exact: true }),
        group: (name) => page.getByRole("group", { name }),
        button: (name) => page.getByRole("button", { name, exact: true }),
        save: page.locator('button[type="submit"]'),
        status: page.locator('[data-slot="workspace-credentials-status"]'),
        alert: page.getByRole("alert"),
        inputs: page.locator('input[type="password"]'),
        isFocused: (locator) => locator.evaluate((element) => element === document.activeElement),
      };
      harness.saveText = () => harness.save.innerText();
      return harness;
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
    };

    async function test(name, fn) {
      const started = Date.now();
      try {
        await fn();
        results.push({ name, ok: true });
        console.log(`  PASS ${name} (${Date.now() - started}ms)`);
      } catch (error) {
        results.push({ name, ok: false });
        console.error(`  FAIL ${name}\n       ${String(error.stack ?? error).split("\n").slice(0, 6).join("\n       ")}`);
      }
    }

    console.log("[phase:tests]");

    await test("hydrates cleanly: no console warnings/errors, nothing prefilled, Guardar inert", async () => {
      const e = await env();
      assert.equal(await e.inputs.count(), 3);
      assert.deepEqual(await e.inputs.evaluateAll((nodes) => nodes.map((node) => node.value)), ["", "", ""]);
      assert.equal(await e.save.getAttribute("aria-disabled"), "true");
      assert.equal(await e.saveText(), "Guardar");
      assert.equal(await e.page.getByRole("alert").count(), 0);
      if (shots) await e.page.screenshot({ path: path.join(shots, "desktop-initial.png"), fullPage: true });
      assert.deepEqual(e.problems, []);
      await e.close();
    });

    await test("Reemplazar reveals an empty focused input; Cancelar keeps focus on the same button and discards the draft", async () => {
      const e = await env();
      const replace = e.button("Reemplazar Access token (Instagram)");
      await replace.click();
      const input = e.input("Access token");
      await eventually(() => e.isFocused(input), "revealed input focused");
      assert.equal(await input.inputValue(), "");
      assert.equal(await input.getAttribute("type"), "password");
      assert.equal(await input.getAttribute("placeholder"), "Pegá el valor nuevo");
      await input.fill("temporary-draft");
      const cancel = e.button("Cancelar Access token (Instagram)");
      assert.equal(await cancel.innerText(), "Cancelar");
      await cancel.focus();
      await e.page.keyboard.press("Enter");
      await eventually(async () => (await e.page.getByLabel("Access token", { exact: true }).count()) === 0, "input removed");
      assert.equal(await e.isFocused(e.button("Reemplazar Access token (Instagram)")), true, "focus must stay on the toggle");
      await e.button("Reemplazar Access token (Instagram)").click();
      assert.equal(await e.input("Access token").inputValue(), "", "cancelled draft must not come back");
      assert.deepEqual(e.problems, []);
      await e.close();
    });

    await test("Guardar sends only filled, trimmed values; shows progress; clears everything; announces; keeps focus", async () => {
      const e = await env();
      e.state.mode = "slow";
      await e.input("ID de la cuenta").fill(`  ${SECRET_ID}  `);
      await e.input("Client key").fill("   ");
      await e.button("Reemplazar API key (OpenRouter)").click();
      await e.group("OpenRouter").getByLabel("API key", { exact: true }).fill(SECRET_OR);
      assert.equal(await e.saveText(), "Guardar (2)");
      assert.equal(await e.save.getAttribute("aria-disabled"), null);
      if (shots) await e.page.screenshot({ path: path.join(shots, "desktop-filled.png"), fullPage: true });

      await e.save.focus();
      await e.page.keyboard.press("Enter");
      await eventually(async () => (await e.saveText()) === "Guardando…", "saving label");
      assert.equal(await e.page.locator("form").getAttribute("aria-busy"), "true");
      assert.equal(await e.save.getAttribute("aria-disabled"), "true");
      assert.deepEqual(await e.inputs.evaluateAll((nodes) => nodes.map((node) => node.readOnly)), [true, true, true, true]);
      assert.match(await e.status.innerText(), /Guardando credenciales/);
      assert.equal(e.calls.length, 1);
      assert.deepEqual(e.calls[0], { "instagram.businessId": SECRET_ID, "openrouter.apiKey": SECRET_OR });

      await eventually(async () => /Guardamos 2 credenciales\./.test(await e.status.innerText()), "success message");
      assert.equal(await e.inputs.count(), 3, "the replaced field collapses again");
      assert.deepEqual(await e.inputs.evaluateAll((nodes) => nodes.map((node) => node.value)), ["", "", ""]);
      assert.equal(await e.page.locator("form").getAttribute("aria-busy"), null);
      assert.equal(await e.saveText(), "Guardar");
      assert.equal(await e.isFocused(e.save), true, "focus must survive the save");
      assert.equal(e.navigations(), 0, "no document navigation while saving");
      assert.equal(e.requests.filter((r) => r.method !== "GET").length, 0);
      await noSecretsLeft(e, [SECRET_ID, SECRET_OR]);
      assert.deepEqual(e.problems, []);
      await e.close();
    });

    await test("a rejected save keeps the typed values, shows a generic alert (never the thrown text) and recovers on retry", async () => {
      const e = await env();
      e.state.mode = "reject";
      await e.input("Client key").fill("tt-client-key-1");
      await e.input("Client key").press("Enter");
      await eventually(async () => (await e.alert.count()) === 1, "alert");
      const text = await e.alert.innerText();
      assert.match(text, /No pudimos guardar las credenciales\./);
      assert.equal(text.includes(SECRET_ERR), false, "thrown error text must not be rendered");
      assert.equal(await e.input("Client key").inputValue(), "tt-client-key-1", "typed value kept for retry");
      assert.doesNotMatch(await e.status.innerText(), /Guardamos/);
      await e.input("Client key").fill("tt-client-key-2");
      await eventually(async () => (await e.alert.count()) === 0, "alert cleared on edit");
      e.state.mode = "ok";
      await e.input("Client key").press("Enter");
      await eventually(async () => /Guardamos 1 credencial\./.test(await e.status.innerText()), "success after retry");
      assert.equal(await e.input("Client key").inputValue(), "");
      assert.deepEqual(e.calls.at(-1), { "tiktok.clientKey": "tt-client-key-2" });
      assert.equal(e.problems.filter((p) => !p.includes("Failed to load resource")).length, 0, e.problems.join("\n"));
      await e.close();
    });

    await test("resolving false counts as failure: values kept, generic alert", async () => {
      const e = await env();
      e.state.mode = "false";
      await e.input("ID de la cuenta").fill("12345");
      await e.input("ID de la cuenta").press("Enter");
      await eventually(async () => (await e.alert.count()) === 1, "alert");
      assert.match(await e.alert.innerText(), /No pudimos guardar/);
      assert.equal(await e.input("ID de la cuenta").inputValue(), "12345");
      await e.close();
    });

    await test("controlled errorMessage wins over the generic one; controlled isLoading locks the form and blocks submits", async () => {
      const e = await env();
      await e.input("ID de la cuenta").fill("12345");
      await e.page.evaluate(() => window.__set({ errorMessage: "El proveedor rechazó el token." }));
      await eventually(async () => (await e.alert.count()) === 1, "controlled error");
      assert.equal((await e.alert.innerText()).trim(), "El proveedor rechazó el token.");
      if (shots) await e.page.screenshot({ path: path.join(shots, "desktop-error.png"), fullPage: true });
      await e.page.evaluate(() => window.__set({ errorMessage: null, isLoading: true }));
      await eventually(async () => (await e.saveText()) === "Guardando…", "controlled loading");
      assert.equal(await e.input("ID de la cuenta").evaluate((node) => node.readOnly), true);
      await e.input("ID de la cuenta").press("Enter");
      assert.equal(e.calls.length, 0, "no submit while loading");
      await e.close();
    });

    await test("blank or whitespace never overwrites: Guardar stays inert and Enter does not call onSave", async () => {
      const e = await env();
      await e.input("ID de la cuenta").fill("   \t ");
      assert.equal(await e.save.getAttribute("aria-disabled"), "true");
      await e.input("ID de la cuenta").press("Enter");
      await e.button("Reemplazar Client secret (TikTok)").click();
      assert.equal(await e.save.getAttribute("aria-disabled"), "true", "replacing but leaving blank sends nothing");
      await e.input("Client secret").press("Enter");
      assert.equal(e.calls.length, 0);
      await e.close();
    });

    await test("double Enter while saving submits once", async () => {
      const e = await env();
      e.state.mode = "slow";
      await e.input("ID de la cuenta").fill("12345");
      await e.input("ID de la cuenta").press("Enter");
      await e.input("ID de la cuenta").press("Enter");
      await eventually(async () => /Guardamos/.test(await e.status.innerText()), "success");
      assert.equal(e.calls.length, 1);
      await e.close();
    });

    await test("switching workspace (new key) discards every typed value and replace state", async () => {
      const e = await env();
      await e.input("ID de la cuenta").fill(SECRET_ID);
      await e.button("Reemplazar API key (OpenRouter)").click();
      await e.group("OpenRouter").getByLabel("API key", { exact: true }).fill(SECRET_OR);
      await e.page.evaluate(() => window.__set({ workspaceId: "w2" }));
      await eventually(async () => (await e.group("Instagram").count()) === 1 && (await e.group("OpenRouter").count()) === 0, "w2 rendered");
      assert.deepEqual(await e.inputs.evaluateAll((nodes) => nodes.map((node) => node.value)), [""]);
      assert.equal(await e.page.getByRole("button", { name: /^Cancelar/ }).count(), 0);
      assert.equal(await e.saveText(), "Guardar");
      await noSecretsLeft(e, [SECRET_ID, SECRET_OR]);
      assert.equal(e.calls.length, 0);
      if (shots) await e.page.screenshot({ path: path.join(shots, "desktop-long-name.png"), fullPage: true });
      await e.close();
    });

    await test("keyboard: every control is reachable in reading order and the instructions disclosure opens with Enter", async () => {
      const e = await env();
      const order = [];
      for (let step = 0; step < 9; step += 1) {
        await e.page.keyboard.press("Tab");
        order.push(await e.page.evaluate(() => {
          const el = document.activeElement;
          const name = el.getAttribute("aria-label") ?? el.labels?.[0]?.textContent ?? el.textContent.trim();
          return `${el.tagName.toLowerCase()}${el.type ? `:${el.type}` : ""}|${name}`;
        }));
      }
      assert.deepEqual(order, [
        "summary|Instrucciones",
        "button:button|Reemplazar Access token (Instagram)",
        "input:password|ID de la cuenta",
        "summary|Instrucciones",
        "input:password|Client key",
        "button:button|Reemplazar Client secret (TikTok)",
        "input:password|API key",
        "button:button|Reemplazar API key (OpenRouter)",
        "button:submit|Guardar",
      ]);
      const summary = e.page.locator("summary").first();
      await summary.focus();
      await e.page.keyboard.press("Enter");
      assert.equal(await e.page.locator("details").first().evaluate((node) => node.open), true);
      assert.match(await e.page.locator("details").first().innerText(), /Generá un token de larga duración\./);
      if (shots) await e.page.screenshot({ path: path.join(shots, "desktop-instructions.png"), fullPage: true });
      await e.close();
    });

    await test("mobile 375px: no horizontal overflow, full-width Guardar, touch-sized controls, long workspace name wraps", async () => {
      const e = await env({ viewport: { width: 375, height: 800 } });
      await e.page.evaluate(() => window.__set({ workspaceId: "w2" }));
      await eventually(async () => (await e.group("OpenRouter").count()) === 0, "w2 rendered");
      await e.button("Reemplazar Access token (Instagram)").click();
      await e.input("Access token").fill("x".repeat(180));
      const metrics = await e.page.evaluate(() => {
        const save = document.querySelector('button[type="submit"]').getBoundingClientRect();
        const form = document.querySelector("form").getBoundingClientRect();
        const toggle = document.querySelector('button[aria-label^="Cancelar"]').getBoundingClientRect();
        const input = document.querySelector('input[type="password"]').getBoundingClientRect();
        return {
          overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          saveWidth: Math.round(save.width), formWidth: Math.round(form.width),
          toggleHeight: Math.round(toggle.height), inputHeight: Math.round(input.height),
          inputFontSize: parseFloat(getComputedStyle(document.querySelector('input[type="password"]')).fontSize),
        };
      });
      assert.equal(metrics.overflow <= 0, true, `horizontal overflow: ${JSON.stringify(metrics)}`);
      assert.equal(Math.abs(metrics.saveWidth - metrics.formWidth) <= 1, true, `Guardar not full width: ${JSON.stringify(metrics)}`);
      assert.equal(metrics.toggleHeight >= 36 && metrics.inputHeight >= 36, true, `small touch targets: ${JSON.stringify(metrics)}`);
      assert.equal(metrics.inputFontSize >= 16, true, `iOS would zoom on focus: ${JSON.stringify(metrics)}`);
      // A typed value enables Guardar. Wait out the 150ms colour/opacity transition before measuring it.
      assert.equal(await e.save.getAttribute("aria-disabled"), null);
      await e.page.waitForTimeout(300);
      assert.equal(await e.save.evaluate((node) => getComputedStyle(node).opacity), "1", "Guardar must look enabled when there is something to save");
      if (shots) await e.page.screenshot({ path: path.join(shots, "mobile-replacing.png"), fullPage: true });
      await e.close();
    });

    await test("before hydration / without JS a native submit carries no value: POST to the same URL, empty body, nothing in the URL", async () => {
      const e = await env({ ssrOnly: true });
      assert.equal(await e.page.evaluate(() => window.__hydrated === true), false, "this page must not be hydrated");
      await e.input("ID de la cuenta").fill(SECRET_ID);
      await e.input("Client key").fill(SECRET_OR);
      assert.equal(await e.page.evaluate(() => [...new FormData(document.querySelector("form")).entries()].length), 0, "FormData must be empty");
      const before = e.requests.length;
      await Promise.all([e.page.waitForNavigation(), e.input("ID de la cuenta").press("Enter")]);
      await Promise.all([e.page.waitForNavigation(), e.page.evaluate(() => document.querySelector('button[type="submit"]').click())]);
      const submitted = e.requests.slice(before).filter((request) => request.method === "POST");
      assert.equal(submitted.length, 2);
      for (const request of submitted) {
        assert.equal(request.method, "POST");
        assert.equal(request.url, PAGE_URL, "same URL as before: no query string was added");
        assert.equal(request.body ?? "", "", "empty body");
      }
      assert.equal(e.page.url(), PAGE_URL);
      const everything = JSON.stringify(e.requests) + e.page.url();
      assert.equal(everything.includes(SECRET_ID) || everything.includes(SECRET_OR), false, "secrets must not appear in any request");
      await e.close();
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
