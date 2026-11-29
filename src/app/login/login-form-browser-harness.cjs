/* Standalone local fixture: node src/app/login/login-form-browser-harness.cjs (from the repo root). */
/* Renders the REAL LoginForm (real login.module.css compiled by esbuild + the app's Tailwind) with the real LoginMedia   */
/* in Chromium and drives sign-up: field layout (input Y coordinates compared at 375 px and at desktop widths), hint and */
/* error states under the fields, focus, keyboard order and the JSON the form sends. Isolated: no application server,    */
/* backend, database or real credentials; every request goes to an in-process Playwright route on a fake origin.         */
/* Only `next/navigation`, `next/image` and the Supabase browser client are replaced (they need the Next runtime / keys). */
/* Set LOGIN_HARNESS_SCREENSHOTS=<dir> to also write screenshots. */
/* eslint-disable @typescript-eslint/no-require-imports */
const { build } = require("esbuild");
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ORIGIN = "http://login.test";
const src = path.resolve(__dirname, "../../");
const root = path.resolve(src, "..");
const shots = process.env.LOGIN_HARNESS_SCREENSHOTS;

const ENTRY = `
import { createRoot } from "react-dom/client";
import { LoginForm } from "@/app/login/login-form";
window.__marker = "same-page";
createRoot(document.getElementById("app")).render(<LoginForm next="/" initialError={null} setupMissing={[]} signupEnabled />);
`;

const shims = {
  name: "shims",
  setup(b) {
    b.onResolve({ filter: /^next\/(navigation|image)$/ }, (args) => ({ path: args.path, namespace: "shim" }));
    b.onResolve({ filter: /^@\/lib\/supabase\/browser$/ }, (args) => ({ path: args.path, namespace: "shim" }));
    b.onLoad({ filter: /.*/, namespace: "shim" }, (args) => ({
      loader: "js",
      resolveDir: root,
      contents:
        args.path === "next/navigation"
          ? `export const useRouter = () => ({ replace(path) { window.__replaced = path; }, refresh() { window.__refreshed = true; }, push() {}, prefetch() {} });`
          : args.path === "next/image"
            ? `import React from "react";
               export default function Image({ unoptimized, priority, fill, ...rest }) { return React.createElement("img", rest); }`
            : `export const createSupabaseBrowserClient = () => ({ auth: { signInWithPassword: async () => ({ error: { message: "Invalid login credentials" } }) } });`,
    }));
  },
};

/** Server markup of the real LoginForm, exactly what a browser receives before (or without) hydration. */
const SERVER_ENTRY = `
import { renderToString } from "react-dom/server";
import { LoginForm } from "@/app/login/login-form";
export const renderHtml = (mode) => renderToString(<LoginForm next="/dashboard" initialError={null} setupMissing={[]} signupEnabled initialMode={mode} />);
`;

async function bundle(entry = ENTRY, platform = "browser", format = "iife") {
  const result = await build({
    stdin: { contents: entry, resolveDir: __dirname, loader: "tsx", sourcefile: "login-form-harness.tsx" },
    bundle: true,
    write: false,
    jsx: "automatic",
    platform,
    format,
    plugins: [shims],
    loader: { ".module.css": "local-css" },
    alias: { "@": src },
    define: { "process.env.NODE_ENV": '"development"' },
    outdir: path.join(__dirname, "__login-harness-out"),
  });
  const text = (extension) => result.outputFiles.filter((file) => file.path.endsWith(extension)).map((file) => file.text).join("\n");
  return { js: text(".js"), moduleCss: text(".css") };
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
    const { js, moduleCss } = await bundle();
    const server = await bundle(SERVER_ENTRY, "node", "cjs");
    const serverModule = { exports: {} };
    new Function("module", "exports", "require", server.js)(serverModule, serverModule.exports, require);
    const appCss = await compileCss();
    const documentHtml = `<!doctype html><html lang="es" data-theme="dark"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${appCss}</style><style>${moduleCss}</style></head><body class="bg-background text-foreground"><div id="app"></div><script src="/bundle.js"></script></body></html>`;
    /** The server-rendered page WITHOUT any script: the browser can only submit the form natively. */
    const preHydrationHtml = (mode, mutate = (markup) => markup) =>
      `<!doctype html><html lang="es" data-theme="dark"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${appCss}</style><style>${server.moduleCss}</style></head><body class="bg-background text-foreground"><div id="app">${mutate(serverModule.exports.renderHtml(mode))}</div></body></html>`;
    /** What the markup looked like BEFORE this fix: a form without `method` and named inputs. Only used as a negative control. */
    const legacyMarkup = (markup) =>
      markup
        .replace(' method="post"', "")
        .replace(/(<input[^>]*type="email")/, '$1 name="email"')
        .replace(/(<input[^>]*type="password")/, '$1 name="password"');
    const poster = fs.readFileSync(path.join(root, "public", "login", "youtube-ascii.webp"));
    const animation = fs.readFileSync(path.join(root, "public", "login", "youtube-ascii.webm"));

    console.log("[phase:launch]");
    browser = await chromium.launch({ headless: true, ...(process.env.LOGIN_HARNESS_CHROMIUM ? { executablePath: process.env.LOGIN_HARNESS_CHROMIUM } : {}) });
    if (shots) fs.mkdirSync(shots, { recursive: true });

    async function env({ viewport = { width: 1280, height: 800 }, reducedMotion = "no-preference" } = {}) {
      const context = await browser.newContext({ viewport, reducedMotion });
      const page = await context.newPage();
      // `pre`: requests made to the script-less /pre/* pages. `external`: anything that tried to leave the fake origin (must stay empty).
      const api = { register: "signed_in", requests: [], pre: [], all: [], external: [] };
      const problems = [];
      await context.route((url) => url.origin !== ORIGIN, (route) => {
        api.external.push(route.request().url());
        return route.abort();
      });
      await context.route(`${ORIGIN}/**`, async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        api.all.push({ method: request.method(), path: url.pathname });
        if (url.pathname.startsWith("/pre/")) {
          // Pages with NO script. The first request loads the page; any later one is the browser submitting the form itself.
          const kind = url.pathname.slice("/pre/".length);
          api.pre.push({ method: request.method(), url: request.url(), body: request.postData(), headers: request.headers(), navigation: request.isNavigationRequest() });
          if (api.pre.length === 1) {
            const mode = kind.startsWith("signup") ? "signup" : "signin";
            return route.fulfill({ status: 200, contentType: "text/html", body: preHydrationHtml(mode, kind.endsWith("legacy") ? legacyMarkup : undefined) });
          }
          return route.fulfill({ status: 200, contentType: "text/html", body: '<!doctype html><title>native</title><p id="landed">native submit landed</p>' });
        }
        if (url.pathname === "/bundle.js") return route.fulfill({ status: 200, contentType: "text/javascript", body: js });
        if (url.pathname === "/login/youtube-ascii.webp") return route.fulfill({ status: 200, contentType: "image/webp", body: poster });
        if (url.pathname === "/login/youtube-ascii.webm") return route.fulfill({ status: 200, contentType: "video/webm", body: animation });
        if (url.pathname === "/favicon.ico") return route.fulfill({ status: 204 });
        if (url.pathname === "/") return route.fulfill({ status: 200, contentType: "text/html", body: documentHtml });
        if (url.pathname === "/api/auth/register" && request.method() === "POST") {
          api.requests.push({ headers: request.headers(), body: request.postData() });
          if (api.register === "400") return route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ error: "Invalid request" }) });
          return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ status: api.register, next: "/workspaces" }) });
        }
        return route.fulfill({ status: 404, body: "not found" });
      });
      page.on("pageerror", (error) => problems.push(`pageerror: ${error.message}`));
      page.on("console", (message) => {
        if ((message.type() === "log" || message.type() === "info") && !/Download the React DevTools/.test(message.text())) {
          problems.push(`console.${message.type()}: ${message.text()}`);
        }
        if ((message.type() === "error" || message.type() === "warning") && !/Failed to load resource/.test(message.text())) {
          problems.push(`console.${message.type()}: ${message.text()}`);
        }
      });
      return { context, page, api, problems };
    }

    // The inputs carry no `name` (so a native submit can never serialize them): find them the way a user does, by label.
    const LABELS = { username: "Nombre de usuario", email: "Email", password: "Contraseña" };
    const field = (page, key) => page.getByLabel(LABELS[key], { exact: true });
    const open = async (ctx) => {
      await ctx.page.goto(`${ORIGIN}/`);
      await field(ctx.page, "email").waitFor();
    };
    const shot = (ctx, name) => (shots ? ctx.page.screenshot({ path: path.join(shots, `login-${name}.png`), fullPage: true }) : Promise.resolve());
    const box = async (locator) => locator.boundingBox();
    const goSignup = async (ctx) => {
      await ctx.page.getByRole("button", { name: "Crear cuenta" }).click();
      await field(ctx.page, "username").waitFor({ state: "visible" });
    };
    const fillAll = async (page, { username = "Ana Pérez", email = "ana.perez@example.com", password = "una-clave-larga-1" } = {}) => {
      await field(page, "username").fill(username);
      await field(page, "email").fill(email);
      await field(page, "password").fill(password);
    };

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
    const noProblems = (ctx) => check("no page errors or console output", () => assert.deepEqual(ctx.problems, []));
    const near = (a, b, label, tolerance = 0.5) => assert.ok(Math.abs(a - b) <= tolerance, `${label}: ${a} vs ${b}`);

    /** What the user sees: where each input sits, relative to the others. */
    async function layout(page) {
      const [username, email, password, emailLabel, passwordLabel] = await Promise.all([
        box(field(page, "username")),
        box(field(page, "email")),
        box(field(page, "password")),
        box(page.locator("label", { hasText: /^Email$/ })),
        box(page.locator("label", { hasText: /^Contraseña$/ })),
      ]);
      return { username, email, password, emailLabel, passwordLabel };
    }
    const insideViewport = (rect, width) => rect.x >= 0 && rect.x + rect.width <= width + 0.5;

    // ---------------------------------------------------------------- media: no animation request until the user asks for it
    console.log("[phase:media]");
    for (const [width, reducedMotion] of [[390, "no-preference"], [1360, "no-preference"], [390, "reduce"], [1360, "reduce"]]) {
      await check(`${width}px ${reducedMotion}: static poster first; animation is explicit and can be stopped`, async () => {
        const ctx = await env({ viewport: { width, height: 900 }, reducedMotion });
        try {
          await open(ctx);
          const { page, api } = ctx;
          const image = page.getByRole("img", { name: "Logo de YouTube en arte ASCII" });
          await image.waitFor({ state: "visible" });
          await eventually(() => api.all.some((entry) => entry.path === "/login/youtube-ascii.webp"), "poster request");
          assert.ok(poster.length < 100 * 1024, `poster is ${poster.length} bytes`);
          assert.equal(await image.evaluate((el) => el.naturalWidth), 900);
          assert.equal(await image.evaluate((el) => el.naturalHeight), 570);
          assert.equal(await page.locator("video").count(), 0);
          assert.deepEqual(api.all.filter((entry) => /\.(gif|webm)$/.test(entry.path)), []);
          const imageBox = await image.boundingBox();
          assert.ok(insideViewport(imageBox, width));
          const loadButton = page.getByRole("button", { name: "Cargar animación" });
          await loadButton.focus();
          await page.keyboard.press("Enter");
          const video = page.locator("video");
          await video.waitFor({ state: "visible" });
          assert.equal(await page.getByRole("button", { name: "Volver a imagen fija" }).evaluate((el) => el === document.activeElement), true, "focus stays on the toggle");
          assert.equal(await video.evaluate((el) => el.paused && !el.autoplay), true, "never starts automatically");
          assert.equal(await video.getAttribute("preload"), "none");
          const videoBox = await video.boundingBox();
          near(videoBox.width, imageBox.width, "media width", 1);
          near(videoBox.height, imageBox.height, "media height", 1);
          await video.evaluate((el) => el.play());
          await eventually(() => api.all.some((entry) => entry.path === "/login/youtube-ascii.webm"), "animation request after interaction");
          await eventually(() => video.evaluate((el) => el.currentTime > 0), "animation playing");
          await page.getByRole("button", { name: "Volver a imagen fija" }).click();
          assert.equal(await video.count(), 0);
          assert.ok(await image.isVisible());
          assert.deepEqual(api.external, []);
          assert.deepEqual(ctx.problems, []);
        } finally {
          await ctx.context.close();
        }
      });
    }
    await check("without hydration: poster is visible and no animation is requested", async () => {
      const ctx = await env({ viewport: { width: 390, height: 900 }, reducedMotion: "reduce" });
      try {
        await ctx.page.goto(`${ORIGIN}/pre/signin`);
        const image = ctx.page.getByRole("img", { name: "Logo de YouTube en arte ASCII" });
        await image.waitFor({ state: "visible" });
        await eventually(() => ctx.api.all.some((entry) => entry.path === "/login/youtube-ascii.webp"), "server poster request");
        assert.equal(await ctx.page.locator("video").count(), 0);
        assert.deepEqual(ctx.api.all.filter((entry) => /\.(gif|webm)$/.test(entry.path)), []);
      } finally {
        await ctx.context.close();
      }
    });

    // ---------------------------------------------------------------- desktop 1280
    console.log("[phase:desktop 1280]");
    {
      const ctx = await env();
      await open(ctx);
      const { page, api } = ctx;

      await check("sign-in is unchanged: no username, email and password on one row", async () => {
        assert.equal(await field(page, "username").count(), 0);
        const [email, password] = [await box(field(page, "email")), await box(field(page, "password"))];
        near(email.y, password.y, "sign-in input tops");
        await shot(ctx, "01-desktop-signin");
      });

      await check("«Crear cuenta»: «Nombre de usuario» gets its own full-width row above email and password, with a clear hint", async () => {
        await goSignup(ctx);
        const l = await layout(page);
        assert.ok(l.username.y + l.username.height < l.email.y, `username row sits above (${l.username.y + l.username.height} < ${l.email.y})`);
        assert.ok(l.username.width >= l.email.width + l.password.width, `username spans the whole row (${l.username.width} vs ${l.email.width}+${l.password.width})`);
        assert.equal(await field(page, "username").getAttribute("autocomplete"), "name");
        assert.equal(await field(page, "username").getAttribute("name"), null, "unnamed: never part of a native submit");
        const hint = page.getByText("Es el nombre que se muestra en tu cuenta, entre 2 y 60 caracteres. Podés usar espacios y acentos.");
        assert.ok(await hint.isVisible());
        const hintBox = await box(hint);
        assert.ok(hintBox.y >= l.username.y + l.username.height - 1 && hintBox.y + hintBox.height <= l.email.y, "the hint sits between the name and the email row");
        await shot(ctx, "02-desktop-signup");
      });

      await check("DESKTOP: email and password inputs (and labels) share the same Y with the password hint below, and sit side by side", async () => {
        const l = await layout(page);
        near(l.email.y, l.password.y, "input tops");
        near(l.email.height, l.password.height, "input heights");
        near(l.emailLabel.y, l.passwordLabel.y, "label tops");
        assert.ok(l.email.x + l.email.width < l.password.x, "email ends before password starts (no overlap)");
        assert.ok(insideViewport(l.email, 1280) && insideViewport(l.password, 1280), "both inside the viewport");
        assert.ok(l.email.width >= 250 && l.password.width >= 200, `both usable (${l.email.width} / ${l.password.width})`);
        assert.ok(await page.getByText("Mínimo 8 caracteres.").isVisible(), "the password hint is there");
      });

      await check("a typical email and password fit their inputs (nothing is clipped or overflows the form)", async () => {
        await fillAll(page);
        for (const name of ["email", "password"]) {
          assert.equal(await field(page, name).evaluate((el) => el.scrollWidth <= el.clientWidth), true, `${name} text fits`);
        }
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, "no horizontal scroll");
      });

      await check("invalid name: the error appears under «Nombre de usuario», focus goes there, nothing is sent, email/password stay level", async () => {
        await field(page, "username").fill("a");
        await page.locator('button[type="submit"]').click();
        const alert = page.getByRole("alert");
        await alert.waitFor({ state: "visible" });
        assert.equal((await alert.innerText()).trim(), "El nombre de usuario debe tener al menos 2 caracteres.");
        assert.equal(await field(page, "username").getAttribute("aria-invalid"), "true");
        assert.equal(await field(page, "username").evaluate((el) => el === document.activeElement), true, "focus is on the name field");
        const l = await layout(page);
        const alertBox = await box(alert);
        assert.ok(alertBox.y >= l.username.y + l.username.height, "the error is below the name input");
        assert.ok(alertBox.y + alertBox.height <= l.email.y, "and above the email row");
        near(l.email.y, l.password.y, "input tops with a name error");
        assert.equal(api.requests.length, 0, "no request was made");
        assert.match(await field(page, "username").getAttribute("aria-describedby"), /username-hint.*username-error|username-error.*username-hint/);
        await shot(ctx, "03-desktop-username-error");
      });

      await check("typing in the name clears its error; a short password then shows its error UNDER the password, still level with the email", async () => {
        await field(page, "username").fill("Ana Pérez");
        await page.getByRole("alert").waitFor({ state: "hidden" });
        assert.equal(await field(page, "username").getAttribute("aria-invalid"), null);
        await field(page, "password").fill("1234567");
        await page.locator('button[type="submit"]').click();
        const alert = page.getByRole("alert");
        await alert.waitFor({ state: "visible" });
        assert.equal((await alert.innerText()).trim(), "La contraseña debe tener al menos 8 caracteres.");
        assert.equal(await field(page, "password").evaluate((el) => el === document.activeElement), true, "focus is on the password field");
        assert.equal(await field(page, "password").getAttribute("aria-invalid"), "true");
        const l = await layout(page);
        const alertBox = await box(alert);
        const hintBox = await box(page.getByText("Mínimo 8 caracteres."));
        assert.ok(alertBox.y >= hintBox.y + hintBox.height - 1, "the error comes after the hint");
        assert.ok(alertBox.x >= l.password.x - 1 && alertBox.x + alertBox.width <= l.password.x + l.password.width + 1, "and stays inside the password column");
        near(l.email.y, l.password.y, "input tops with hint AND error under the password");
        near(l.email.height, l.password.height, "input heights");
        assert.equal(api.requests.length, 0);
        assert.match(await field(page, "password").getAttribute("aria-describedby"), /-hint .*-password-error/);
        await shot(ctx, "04-desktop-password-error");
      });

      await check("keyboard order: name → email → password → show-password → submit", async () => {
        await field(page, "username").focus();
        const order = [];
        for (let i = 0; i < 4; i += 1) {
          await page.keyboard.press("Tab");
          order.push(await page.evaluate(() => document.activeElement?.getAttribute("autocomplete") ?? document.activeElement?.getAttribute("aria-label") ?? document.activeElement?.getAttribute("type")));
        }
        assert.deepEqual(order, ["email", "new-password", "Mostrar contraseña", "submit"]);
      });

      await check("a valid sign-up posts {username, email, password} as same-origin JSON and goes to /workspaces", async () => {
        await fillAll(page, { username: "  María José Núñez  ", email: " ana.perez@example.com ", password: "una-clave-larga-1" });
        await page.locator('button[type="submit"]').click();
        await eventually(async () => (await page.evaluate(() => window.__replaced)) === "/workspaces", "redirect to /workspaces");
        assert.equal(api.requests.length, 1);
        const [request] = api.requests;
        assert.equal(request.headers["content-type"], "application/json");
        assert.deepEqual(JSON.parse(request.body), { username: "María José Núñez", email: "ana.perez@example.com", password: "una-clave-larga-1" });
        assert.equal(await page.evaluate(() => window.__refreshed), true);
      });

      await check("hydrated, React owns the submit: the form is a POST with no named control, and submitting never navigates natively or touches the URL", async () => {
        assert.equal(await page.evaluate(() => window.__marker), "same-page", "same document: no native navigation happened");
        assert.equal(page.url(), `${ORIGIN}/`, "the URL never gained a query");
        const dom = await page.evaluate(() => ({
          method: document.querySelector("form")?.getAttribute("method"),
          named: [...document.querySelectorAll("input, select, textarea, button")].filter((el) => el.hasAttribute("name")).length,
          action: document.querySelector("form")?.getAttribute("action"),
        }));
        assert.deepEqual(dom, { method: "post", named: 0, action: null });
        assert.deepEqual(api.all.filter((entry) => entry.path !== "/" && !entry.path.startsWith("/api/auth/register") && !/\.(js|webp|ico)$/.test(entry.path)), [], "no other request");
      });
      await noProblems(ctx);
      await ctx.context.close();
    }

    // ---------------------------------------------------------------- native submit before hydration
    console.log("[phase:native submit before hydration]");
    {
      const DUMMY = { username: "Dummy Nombre", email: "dummy.user@invalid.test", password: "Dummy-Pass-123!" };
      const encodings = (value) => [value, encodeURIComponent(value), encodeURIComponent(value).replace(/%20/g, "+"), encodeURI(value), escape(value)];
      /** Everything the browser sent for the native submission, flattened so nothing can hide in a header or the body. */
      const wire = (entry) => JSON.stringify({ url: entry.url, body: entry.body, headers: entry.headers });
      const leaks = (text) => Object.entries(DUMMY).flatMap(([key, value]) => encodings(value).filter((variant) => text.includes(variant)).map(() => key));

      /** Loads a script-less page, fills it with DUMMY data, and lets the browser submit it by itself. */
      async function nativeSubmit(kind, how) {
        const ctx = await env({ viewport: { width: 1280, height: 800 } });
        await ctx.page.goto(`${ORIGIN}/pre/${kind}?next=%2Fdashboard`);
        await field(ctx.page, "email").waitFor();
        assert.equal(await ctx.page.evaluate(() => window.__marker), undefined, "no script ran: this is the pre-hydration page");
        assert.equal(await ctx.page.evaluate(() => document.scripts.length), 0, "the page has no <script>");
        if (kind.startsWith("signup")) await field(ctx.page, "username").fill(DUMMY.username);
        await field(ctx.page, "email").fill(DUMMY.email);
        await field(ctx.page, "password").fill(DUMMY.password);
        if (how === "enter") await field(ctx.page, "password").press("Enter");
        else await ctx.page.locator('button[type="submit"]').click();
        await ctx.page.locator("#landed").waitFor({ state: "visible" });
        assert.equal(ctx.api.pre.length, 2, "page load + exactly one native submission");
        return { ...ctx, submitted: ctx.api.pre[1], pageUrl: ctx.page.url() };
      }

      for (const [kind, how] of [["signin", "enter"], ["signin", "click"], ["signup", "click"], ["signup", "enter"]]) {
        await check(`${kind}, submitted natively before hydration (${how === "enter" ? "Enter in the password field" : "click on the submit button"}): DUMMY password, email and name appear nowhere in the URL, body or headers`, async () => {
          const ctx = await nativeSubmit(kind, how);
          const { submitted } = ctx;
          console.log(`       wire: ${submitted.method} ${submitted.url}  body=${JSON.stringify(submitted.body)}  content-type=${submitted.headers["content-type"]}`);
          assert.equal(submitted.navigation, true);
          assert.equal(submitted.method, "POST", "never a GET");
          assert.equal(new URL(submitted.url).pathname, `/pre/${kind}`);
          assert.equal(new URL(submitted.url).search, "?next=%2Fdashboard", "the query is exactly what the page had: nothing was appended");
          assert.equal(ctx.pageUrl, submitted.url);
          assert.ok(!/password|username|email/i.test(`${new URL(submitted.url).search}${submitted.body ?? ""}`), "no key of any control, not even without a value");
          assert.deepEqual(leaks(wire(submitted)), [], "no dummy value in the request");
          assert.deepEqual(leaks(ctx.pageUrl), [], "nor in the address bar");
          assert.ok(submitted.body === null || submitted.body === "", `empty body (${JSON.stringify(submitted.body)})`);
          assert.deepEqual(ctx.api.all.filter((entry) => entry.path.startsWith("/api/")), [], "no API request at all");
          assert.deepEqual(ctx.api.external, [], "nothing left the fake origin");
          await ctx.context.close();
        });
      }

      await check("negative control: the SAME page with the old markup (no method, named inputs) DOES leak, so this check can fail", async () => {
        const ctx = await nativeSubmit("signin-legacy", "click");
        const { submitted } = ctx;
        console.log(`       wire (old markup): ${submitted.method} ${submitted.url}`);
        assert.equal(submitted.method, "GET", "an unanchored form falls back to GET");
        assert.ok(new URL(submitted.url).searchParams.get("password") === DUMMY.password, "the password is in the query string");
        assert.ok(leaks(ctx.pageUrl).includes("password"), "and in the address bar");
        assert.deepEqual(ctx.api.external, []);
        await ctx.context.close();
      });
    }

    // ---------------------------------------------------------------- server outcomes
    console.log("[phase:server outcomes]");
    {
      const ctx = await env();
      await open(ctx);
      const { page, api } = ctx;
      await goSignup(ctx);
      await check("HTTP 400 from the server: a single clear alert that mentions the name; the form stays filled and aligned", async () => {
        api.register = "400";
        await fillAll(page);
        await page.locator('button[type="submit"]').click();
        const alert = page.getByRole("alert");
        await alert.waitFor({ state: "visible" });
        assert.match(await alert.innerText(), /nombre de usuario/);
        assert.equal(await field(page, "username").inputValue(), "Ana Pérez");
        const l = await layout(page);
        near(l.email.y, l.password.y, "input tops after a server error");
        assert.equal(await field(page, "username").getAttribute("aria-invalid"), null);
        await shot(ctx, "05-desktop-server-error");
      });
      await check("confirmation_required: the form is replaced by the notice, focus moves to its heading, the password is not kept", async () => {
        api.register = "confirmation_required";
        await page.locator('button[type="submit"]').click();
        await page.getByRole("heading", { name: "Revisá tu email" }).waitFor();
        assert.equal(await page.getByRole("heading", { name: "Revisá tu email" }).evaluate((el) => el === document.activeElement), true);
        await page.getByRole("button", { name: "Volver a iniciar sesión" }).click();
        await field(page, "email").waitFor();
        assert.equal(await field(page, "username").count(), 0, "back in sign-in mode");
        assert.equal(await field(page, "password").inputValue(), "");
      });
      await check("switching modes clears errors: back to sign-in has no stale field error", async () => {
        await goSignup(ctx);
        await field(page, "username").fill("a");
        await field(page, "email").fill("ana@example.com");
        await field(page, "password").fill("12345678");
        await page.locator('button[type="submit"]').click();
        await page.getByRole("alert").waitFor();
        await page.getByRole("button", { name: "Iniciar sesión", exact: true }).click();
        await field(page, "email").waitFor();
        assert.equal(await page.getByRole("alert").count(), 0);
        assert.equal(await field(page, "password").getAttribute("aria-invalid"), null);
      });
      await noProblems(ctx);
      await ctx.context.close();
    }

    // ---------------------------------------------------------------- widths
    console.log("[phase:desktop widths]");
    for (const width of [1920, 1440, 1280, 1152, 1100, 1024]) {
      const ctx = await env({ viewport: { width, height: 900 } });
      await open(ctx);
      await goSignup(ctx);
      // Everything filled (native `required` would stop an empty form) with a short password: hint AND error under the password.
      await fillAll(ctx.page, { password: "123" });
      await ctx.page.locator('button[type="submit"]').click();
      await ctx.page.getByRole("alert").waitFor();
      const l = await layout(ctx.page);
      const sideBySide = Math.abs(l.email.y - l.password.y) <= 0.5;
      console.log(`       ${width}px: ${sideBySide ? "email and password side by side, same Y" : "stacked (panel narrower than two usable columns)"} · email ${Math.round(l.email.width)}px, password ${Math.round(l.password.width)}px`);
      await check(`${width}px: the inputs never overlap and stay inside the viewport; when side by side they share one Y (hint + error under password)`, async () => {
        assert.ok(insideViewport(l.email, width) && insideViewport(l.password, width) && insideViewport(l.username, width));
        if (sideBySide) {
          near(l.email.y, l.password.y, "input tops");
          assert.ok(l.email.x + l.email.width < l.password.x);
        } else {
          assert.ok(l.email.y + l.email.height < l.password.y, "stacked in DOM order");
          near(l.email.x, l.password.x, "same left edge when stacked");
        }
        assert.equal(await ctx.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, "no horizontal scroll");
      });
      if (width >= 1280) {
        await check(`${width}px: side by side at desktop widths`, () => assert.equal(sideBySide, true));
      }
      await ctx.context.close();
    }

    // ---------------------------------------------------------------- mobile 375
    console.log("[phase:mobile 375]");
    {
      const ctx = await env({ viewport: { width: 375, height: 740 } });
      await open(ctx);
      const { page, api } = ctx;
      await goSignup(ctx);
      await check("375px: name, email and password stack in order, same left edge, inside the screen, no horizontal scroll", async () => {
        const l = await layout(page);
        assert.ok(l.username.y < l.email.y && l.email.y < l.password.y, "stacked in order");
        near(l.username.x, l.email.x, "left edges");
        near(l.email.x, l.password.x, "left edges");
        near(l.username.width, l.email.width, "same width");
        near(l.email.width, l.password.width, "same width");
        for (const rect of [l.username, l.email, l.password]) assert.ok(insideViewport(rect, 375), JSON.stringify(rect));
        assert.ok(l.email.width >= 280, `fields are wide enough (${l.email.width})`);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
        await shot(ctx, "06-mobile-signup");
      });
      await check("375px: invalid name and short password show their errors under their own field, fully readable", async () => {
        await field(page, "username").fill("x");
        await field(page, "email").fill("ana.perez@example.com");
        await field(page, "password").fill("123");
        await page.locator('button[type="submit"]').click();
        const usernameAlert = page.getByRole("alert");
        await usernameAlert.waitFor({ state: "visible" });
        assert.match(await usernameAlert.innerText(), /nombre de usuario/);
        await field(page, "username").fill("Ana");
        await page.locator('button[type="submit"]').click();
        await page.getByRole("alert").filter({ hasText: "contraseña" }).waitFor({ state: "visible" });
        const [alertBox, passwordBox] = [await box(page.getByRole("alert").filter({ hasText: "contraseña" })), await box(field(page, "password"))];
        assert.ok(alertBox.y >= passwordBox.y + passwordBox.height, "error under the password");
        assert.ok(insideViewport(alertBox, 375));
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
        await shot(ctx, "07-mobile-password-error");
      });
      await check("375px: the submit button is reachable and registers with the name", async () => {
        await fillAll(page, { username: "Ana Pérez" });
        const submit = page.locator('button[type="submit"]');
        await submit.scrollIntoViewIfNeeded();
        const submitBox = await box(submit);
        assert.ok(insideViewport(submitBox, 375) && submitBox.y + submitBox.height <= 740 + 400, "reachable");
        await submit.click();
        await eventually(() => api.requests.length === 1, "request sent");
        assert.equal(JSON.parse(api.requests[0].body).username, "Ana Pérez");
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
