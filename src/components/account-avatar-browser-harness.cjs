/* Standalone local fixture: node src/components/account-avatar-browser-harness.cjs (from the repo root). */
/* Renders the REAL AccountProfileProvider with BOTH real account menus (sidebar + compact, like the app shell), opens   */
/* «Ver perfil» and drives the photo upload in Chromium: invalid files, valid PNG / JPEG, replace, spinner, errors,      */
/* redirects, keyboard, 375 px and desktop. Isolated: no application server, backend, database or real credentials.      */
/* Every request goes to an in-process Playwright route on a fake origin; uploaded files are generated in a temp dir.   */
/* Set ACCOUNT_HARNESS_SCREENSHOTS=<dir> to also write screenshots. */
/* eslint-disable @typescript-eslint/no-require-imports */
const { build } = require("esbuild");
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const zlib = require("node:zlib");

const ORIGIN = "http://avatar.test";
const src = path.resolve(__dirname, "../");
const shots = process.env.ACCOUNT_HARNESS_SCREENSHOTS;
const AVATAR_PATH = "/api/auth/profile/avatar";

const ENTRY = `
import { createRoot } from "react-dom/client";
import { AccountProfileProvider } from "@/components/account-profile";
import { AccountMenu } from "@/components/account-menu";

function Page() {
  return (
    <AccountProfileProvider>
      <header className="flex items-center justify-between border-b px-3 py-1"><span>Cabecera</span><AccountMenu variant="compact" /></header>
      <aside className="w-60 p-2"><AccountMenu variant="sidebar" /></aside>
    </AccountProfileProvider>
  );
}
window.__marker = "same-page";
createRoot(document.getElementById("app")).render(<Page />);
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
          ? `export const useRouter = () => ({ refresh() {}, push() {}, replace() {}, prefetch() {} });
             export const usePathname = () => window.location.pathname;
             export const useSearchParams = () => new URLSearchParams();`
          : `import React from "react";
             export default function Link({ href, children, prefetch, ...rest }) { return React.createElement("a", { href, ...rest }, children); }`,
    }));
  },
};

async function bundle() {
  const result = await build({
    stdin: { contents: ENTRY, resolveDir: __dirname, loader: "tsx", sourcefile: "account-avatar-harness.tsx" },
    bundle: true,
    write: false,
    jsx: "automatic",
    platform: "browser",
    format: "iife",
    plugins: [nextShims],
    alias: { "@": src },
    define: { "process.env.NODE_ENV": '"development"' },
    outfile: path.join(__dirname, "__account-avatar-harness.js"),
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

/** A real, decodable PNG (so the browser fires `load` on the <img>) in a solid colour. */
function makePng(r, g, b) {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc32 = (buffer) => {
    let c = 0xffffffff;
    for (const byte of buffer) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, crc]);
  };
  const size = 8;
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8; // bit depth
  header[9] = 2; // RGB
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: size }, () => [r, g, b]).flat())]);
  const raw = Buffer.concat(Array.from({ length: size }, () => row));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", zlib.deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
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
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "avatar-harness-"));
  const deadline = setTimeout(() => { console.error("[phase:timeout]"); process.exit(1); }, 170000);
  const results = [];
  try {
    console.log("[phase:bundle]");
    const clientJs = await bundle();
    const css = await compileCss();
    const documentHtml = `<!doctype html><html lang="es" data-theme="light"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style></head><body class="bg-background text-foreground"><div id="app"></div><script src="/bundle.js"></script></body></html>`;

    // Files the user could pick. Contents only matter for the signature the client sniffs; the mock server accepts anything.
    const files = {
      png: path.join(tmp, "avatar.png"),
      jpeg: path.join(tmp, "avatar.jpg"),
      webp: path.join(tmp, "avatar.webp"),
      svg: path.join(tmp, "logo.svg"),
      gif: path.join(tmp, "anim.gif"),
      fake: path.join(tmp, "not-an-image.png"),
      big: path.join(tmp, "big.png"),
      empty: path.join(tmp, "empty.png"),
      jpegNamedPng: path.join(tmp, "really-a-jpeg.png"),
    };
    const jpegBytes = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(2048, 1)]);
    fs.writeFileSync(files.png, makePng(200, 40, 40));
    fs.writeFileSync(files.jpeg, jpegBytes);
    fs.writeFileSync(files.jpegNamedPng, jpegBytes);
    fs.writeFileSync(files.webp, Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WEBP"), Buffer.alloc(2048, 2)]));
    fs.writeFileSync(files.svg, '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><script>alert(1)</script></svg>');
    fs.writeFileSync(files.gif, Buffer.concat([Buffer.from("GIF89a"), Buffer.alloc(64)]));
    fs.writeFileSync(files.fake, "this is just text pretending to be a png");
    fs.writeFileSync(files.big, Buffer.concat([makePng(1, 2, 3), Buffer.alloc(2 * 1024 * 1024)]));
    fs.writeFileSync(files.empty, Buffer.alloc(0));
    const COLORS = [[40, 120, 220], [30, 160, 90], [230, 150, 20], [150, 60, 200], [20, 180, 180], [200, 40, 120]];

    console.log("[phase:launch]");
    browser = await chromium.launch({ headless: true });
    if (shots) fs.mkdirSync(shots, { recursive: true });

    /** One isolated page: its own mock API, request log and console log. */
    async function env({ viewport = { width: 1280, height: 760 }, startWithPhoto = false } = {}) {
      const context = await browser.newContext({ viewport });
      const page = await context.newPage();
      // mode: ok | slow | status:<n> | abort | redirect. `revision` counts the photos saved so far.
      const api = { mode: "ok", revision: startWithPhoto ? 1 : 0, uploads: [], log: [], loginHits: 0 };
      const problems = [];
      const uuid = (n) => `aaaaaaaa-bbbb-4ccc-8ddd-${String(n).padStart(12, "0")}`;
      api.url = () => (api.revision ? `${AVATAR_PATH}?v=${uuid(api.revision)}` : null);
      const json = (route, status, body) => route.fulfill({ status, contentType: "application/json", headers: { "cache-control": "private, no-store" }, body: JSON.stringify(body) });
      await page.addInitScript(() => {
        window.__objectUrls = 0;
        const original = URL.createObjectURL.bind(URL);
        URL.createObjectURL = (...args) => { window.__objectUrls += 1; return original(...args); };
      });
      await context.route(`${ORIGIN}/**`, async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        const method = request.method();
        api.log.push({ method, path: url.pathname });
        if (url.pathname === "/bundle.js") return route.fulfill({ status: 200, contentType: "text/javascript", body: clientJs });
        if (url.pathname === "/favicon.ico") return route.fulfill({ status: 204 });
        if (url.pathname === "/login") { api.loginHits += 1; return route.fulfill({ status: 200, contentType: "text/html", body: "<h1>login</h1>" }); }
        if (url.pathname === "/") return route.fulfill({ status: 200, contentType: "text/html", body: documentHtml });
        if (url.pathname === "/api/auth/profile") {
          return json(route, 200, { profile: { name: "Ana Pérez", email: "ana.perez@example.com", avatarUrl: api.url() } });
        }
        if (url.pathname === AVATAR_PATH && method === "GET") {
          return route.fulfill({ status: 200, contentType: "image/png", headers: { "cache-control": "private, no-store" }, body: makePng(...COLORS[api.revision % COLORS.length]) });
        }
        if (url.pathname === AVATAR_PATH && method === "POST") {
          const body = request.postDataBuffer();
          const headers = request.headers();
          api.uploads.push({ contentType: headers["content-type"], bytes: body ? body.length : 0, cacheControl: headers["cache-control"], origin: headers.origin });
          if (api.mode === "abort") return route.abort("connectionreset");
          if (api.mode === "redirect") return route.fulfill({ status: 302, headers: { location: "/login" } });
          if (api.mode.startsWith("status:")) return json(route, Number(api.mode.slice(7)), { error: "nope" });
          if (api.mode === "slow") await new Promise((resolve) => setTimeout(resolve, 900));
          api.revision += 1;
          return json(route, 200, { profile: { name: "Ana Pérez", email: "ana.perez@example.com", avatarUrl: api.url() } });
        }
        return route.fulfill({ status: 404, body: "not found" });
      });
      page.on("pageerror", (error) => problems.push(`pageerror: ${error.message}`));
      page.on("console", (message) => {
        // Anything the app prints is a leak risk (file names, tokens): only React's dev-tools banner is allowed.
        if ((message.type() === "log" || message.type() === "info") && !/Download the React DevTools/.test(message.text())) {
          problems.push(`console.${message.type()}: ${message.text()}`);
        }
        if ((message.type() === "error" || message.type() === "warning") && !/Failed to load resource/.test(message.text())) {
          problems.push(`console.${message.type()}: ${message.text()}`);
        }
      });
      return { context, page, api, problems };
    }

    const open = async (ctx) => {
      await ctx.page.goto(`${ORIGIN}/`);
      await ctx.page.getByRole("button", { name: "Cuenta: Ana Pérez" }).first().waitFor();
    };
    const shot = (ctx, name) => (shots ? ctx.page.screenshot({ path: path.join(shots, `avatar-${name}.png`) }) : Promise.resolve());
    const sidebarTrigger = (page) => page.locator('[data-slot="account-menu-trigger"]:not([data-compact])');
    const compactTrigger = (page) => page.locator('[data-slot="account-menu-trigger"][data-compact="true"]');
    const photoButton = (dialog) => dialog.locator('[data-slot="account-photo-button"]');
    const fileInput = (dialog) => dialog.locator('[data-slot="account-photo-input"]');
    const dialogOf = (page) => page.getByRole("dialog", { name: "Tu perfil" });

    async function openProfile(ctx, trigger) {
      await trigger.click();
      await ctx.page.getByRole("menuitem", { name: "Ver perfil" }).click();
      const dialog = dialogOf(ctx.page);
      await dialog.waitFor({ state: "visible" });
      await photoButton(dialog).waitFor({ state: "visible" });
      return dialog;
    }
    async function closeProfile(ctx, dialog) {
      await dialog.getByRole("button", { name: "Cerrar" }).click();
      await dialog.waitFor({ state: "hidden" });
    }
    const imgSrc = (locator) => locator.locator("img").first().getAttribute("src");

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
    const noProblems = (ctx) =>
      check("no page errors, hydration warnings, console output or blob: object URLs", async () => {
        assert.deepEqual(ctx.problems, []);
        assert.equal(await ctx.page.evaluate(() => window.__objectUrls), 0, "no object URL was ever created (no preview)");
      });

    // ---------------------------------------------------------------- desktop: validation, upload, replace
    console.log("[phase:desktop]");
    {
      const ctx = await env();
      await open(ctx);
      const { page, api } = ctx;
      let dialog;

      await check("starts with initials in both triggers; the dialog offers «Subir foto» with its accepted types and limit", async () => {
        assert.match(await sidebarTrigger(page).innerText(), /Ana Pérez/);
        assert.equal(await sidebarTrigger(page).locator("img").count(), 0);
        assert.equal(await compactTrigger(page).locator("img").count(), 0);
        dialog = await openProfile(ctx, sidebarTrigger(page));
        assert.equal((await photoButton(dialog).innerText()).trim(), "Subir foto");
        assert.equal(await fileInput(dialog).getAttribute("accept"), "image/png,image/jpeg,image/webp");
        assert.equal(await fileInput(dialog).isVisible(), false, "the raw input is hidden: the button is the control");
        assert.match(await dialog.innerText(), /PNG, JPG o WebP\. Hasta 2 MB\./);
        assert.match(await dialog.innerText(), /Nombre\s+Ana Pérez/);
        await shot(ctx, "01-desktop-dialog-no-photo");
      });

      await check("the button opens the native file picker (mouse) and with Enter (keyboard)", async () => {
        const [chooser] = await Promise.all([page.waitForEvent("filechooser"), photoButton(dialog).click()]);
        assert.equal(chooser.isMultiple(), false);
        await chooser.setFiles([]);
        await photoButton(dialog).focus();
        const [second] = await Promise.all([page.waitForEvent("filechooser"), page.keyboard.press("Enter")]);
        assert.equal(second.isMultiple(), false);
        await second.setFiles([]);
        assert.equal(api.uploads.length, 0, "cancelling the picker uploads nothing");
      });

      for (const [label, file, message] of [
        ["SVG", files.svg, /Elegí una imagen PNG, JPG o WebP\./],
        ["GIF", files.gif, /Elegí una imagen PNG, JPG o WebP\./],
        ["a text file renamed .png", files.fake, /Elegí una imagen PNG, JPG o WebP\./],
        ["a file bigger than 2 MB", files.big, /pesa más de 2 MB/],
        ["an empty file", files.empty, /está vacío/],
      ]) {
        await check(`invalid file (${label}): accessible error, nothing is sent, the dialog and the photo stay as they were`, async () => {
          const before = api.uploads.length;
          await fileInput(dialog).setInputFiles(file);
          const alert = dialog.getByRole("alert");
          await alert.waitFor({ state: "visible" });
          assert.match(await alert.innerText(), message);
          assert.equal(api.uploads.length, before, "no POST was made");
          assert.equal(await dialog.locator("img").count(), 0, "still initials");
          assert.equal(await photoButton(dialog).getAttribute("aria-disabled"), null);
          assert.ok(await dialog.isVisible());
        });
      }
      await check("the error is wired to the button and is cleared by the next valid attempt", async () => {
        await fileInput(dialog).setInputFiles(files.svg);
        const alertId = await dialog.getByRole("alert").getAttribute("id");
        assert.match(await photoButton(dialog).getAttribute("aria-describedby"), new RegExp(alertId));
        await shot(ctx, "02-desktop-invalid-file");
      });

      await check("valid PNG, slow server: spinner + «Subiendo tu foto…», button aria-disabled but focused, the dialog cannot be dismissed", async () => {
        api.mode = "slow";
        await photoButton(dialog).focus();
        await fileInput(dialog).setInputFiles(files.png);
        await dialog.getByRole("status").filter({ hasText: "Subiendo tu foto…" }).waitFor({ state: "visible" });
        assert.equal(await dialog.getByRole("alert").count(), 0, "the old error is gone");
        assert.equal(await photoButton(dialog).getAttribute("aria-disabled"), "true");
        // Playwright's isDisabled() also counts aria-disabled, so read the native property.
        assert.equal(await photoButton(dialog).evaluate((el) => el.disabled), false, "aria-disabled, not natively disabled: focus is not lost");
        assert.equal(await photoButton(dialog).evaluate((el) => el === document.activeElement), true, "focus stays on the button");
        assert.ok(await photoButton(dialog).locator("svg.animate-spin").count());
        assert.equal(await dialog.getByRole("button", { name: "Cerrar" }).isDisabled(), true);
        await shot(ctx, "03-desktop-uploading");
        await page.keyboard.press("Escape");
        assert.ok(await dialog.isVisible(), "Escape is held while uploading");
        await page.mouse.click(5, 5);
        assert.ok(await dialog.isVisible(), "an outside click is held too");
        let opened = false;
        page.once("filechooser", () => { opened = true; });
        await photoButton(dialog).click({ force: true });
        await page.waitForTimeout(150);
        assert.equal(opened, false, "pressing the button during the upload does not open another picker");
        assert.equal(api.uploads.length, 1, "exactly one upload in flight");
      });

      let firstSrc;
      await check("after the upload: success is announced, and the dialog and BOTH triggers show the new photo with no reload", async () => {
        await dialog.getByRole("status").filter({ hasText: "Tu foto se actualizó." }).waitFor({ state: "visible" });
        firstSrc = `${AVATAR_PATH}?v=${new URL(ORIGIN + api.url()).searchParams.get("v")}`;
        assert.match(firstSrc, /^\/api\/auth\/profile\/avatar\?v=[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
        await eventually(async () => (await dialog.locator("img").count()) === 1, "photo in the dialog");
        assert.equal(await imgSrc(dialog), firstSrc);
        await eventually(async () => (await sidebarTrigger(page).locator("img").count()) === 1, "photo in the sidebar trigger");
        await eventually(async () => (await compactTrigger(page).locator("img").count()) === 1, "photo in the compact trigger");
        assert.equal(await imgSrc(sidebarTrigger(page)), firstSrc);
        assert.equal(await imgSrc(compactTrigger(page)), firstSrc);
        assert.equal(await page.evaluate(() => window.__marker), "same-page", "the page was not reloaded");
        assert.equal(await page.evaluate(() => performance.getEntriesByType("navigation").length), 1);
        assert.equal((await photoButton(dialog).innerText()).trim(), "Cambiar foto");
        assert.equal(await photoButton(dialog).getAttribute("aria-disabled"), null);
        assert.equal(await dialog.getByRole("button", { name: "Cerrar" }).isDisabled(), false);
        assert.equal(await photoButton(dialog).evaluate((el) => el === document.activeElement), true, "focus is still on the button");
        await shot(ctx, "04-desktop-uploaded");
      });

      // `cache: "no-store"` and `redirect: "error"` are fetch options, not headers: the unit tests assert them on the call,
      // and the redirect case further down proves `redirect: "error"` in a real browser.
      await check("the request: POST of the raw file (not multipart) with Content-Type image/png, from the page's own origin", async () => {
        const upload = api.uploads[0];
        assert.equal(upload.contentType, "image/png");
        assert.equal(upload.bytes, fs.statSync(files.png).size);
        assert.ok(!/multipart/.test(upload.contentType));
        assert.equal(upload.origin, ORIGIN);
      });

      await check("replace: a JPEG goes out as image/jpeg, and everything switches to the new photo", async () => {
        api.mode = "ok";
        await fileInput(dialog).setInputFiles(files.jpeg);
        await eventually(async () => (await imgSrc(dialog)) !== firstSrc && (await imgSrc(dialog)) === `${AVATAR_PATH}?v=${new URL(ORIGIN + api.url()).searchParams.get("v")}`, "new photo in the dialog");
        const secondSrc = await imgSrc(dialog);
        await eventually(async () => (await imgSrc(sidebarTrigger(page))) === secondSrc, "new photo in sidebar trigger");
        await eventually(async () => (await imgSrc(compactTrigger(page))) === secondSrc, "new photo in compact trigger");
        assert.equal(api.uploads[1].contentType, "image/jpeg");
        assert.equal(api.uploads.length, 2);
      });

      await check("a JPEG saved with a .png name is sent as image/jpeg (the real type, not the extension); a WebP as image/webp", async () => {
        await fileInput(dialog).setInputFiles(files.jpegNamedPng);
        await eventually(() => api.uploads.length === 3, "third upload");
        assert.equal(api.uploads[2].contentType, "image/jpeg");
        await dialog.getByRole("status").filter({ hasText: "Tu foto se actualizó." }).waitFor();
        await fileInput(dialog).setInputFiles(files.webp);
        await eventually(() => api.uploads.length === 4, "fourth upload");
        assert.equal(api.uploads[3].contentType, "image/webp");
      });

      await check("server failures keep the current photo and show a clear alert; picking the same file again works", async () => {
        const before = await imgSrc(dialog);
        for (const [mode, message] of [
          ["status:503", /No pudimos guardar tu foto por ahora/],
          ["status:413", /pesa más de 2 MB/],
          ["status:400", /No pudimos leer esa imagen/],
          ["status:401", /sesión venció/],
          ["status:403", /Recargá la página/],
          ["abort", /Revisá tu conexión/],
        ]) {
          api.mode = mode;
          const count = api.uploads.length;
          await fileInput(dialog).setInputFiles(files.png);
          const alert = dialog.getByRole("alert");
          await alert.waitFor({ state: "visible" });
          assert.match(await alert.innerText(), message, mode);
          assert.equal(api.uploads.length, count + 1);
          assert.equal(await imgSrc(dialog), before, `${mode}: photo unchanged`);
          assert.equal(await photoButton(dialog).getAttribute("aria-disabled"), null, `${mode}: can retry`);
        }
        api.mode = "ok";
        await fileInput(dialog).setInputFiles(files.png);
        await dialog.getByRole("alert").waitFor({ state: "hidden" });
        await dialog.getByRole("status").filter({ hasText: "Tu foto se actualizó." }).waitFor();
        await shot(ctx, "05-desktop-recovered");
      });

      await check("a redirect (e.g. an expired session sent to /login) is never followed: an error, and /login is not even requested", async () => {
        api.mode = "redirect";
        const hits = api.loginHits;
        await fileInput(dialog).setInputFiles(files.png);
        await dialog.getByRole("alert").waitFor({ state: "visible" });
        assert.match(await dialog.getByRole("alert").innerText(), /Revisá tu conexión/);
        assert.equal(api.loginHits, hits);
        api.mode = "ok";
      });

      await check("closing and reopening: the photo persists in the triggers and in the dialog (from the other trigger too)", async () => {
        await closeProfile(ctx, dialog);
        const current = `${AVATAR_PATH}?v=${new URL(ORIGIN + api.url()).searchParams.get("v")}`;
        assert.equal(await imgSrc(sidebarTrigger(page)), current);
        assert.equal(await imgSrc(compactTrigger(page)), current);
        const again = await openProfile(ctx, compactTrigger(page));
        assert.equal(await imgSrc(again), current);
        assert.equal((await photoButton(again).innerText()).trim(), "Cambiar foto");
        assert.equal(await again.getByRole("alert").count(), 0, "stale messages do not come back");
        await closeProfile(ctx, again);
      });
      await noProblems(ctx);
      await ctx.context.close();
    }

    // ---------------------------------------------------------------- already has a photo
    console.log("[phase:existing photo]");
    {
      const ctx = await env({ startWithPhoto: true });
      await open(ctx);
      await check("a profile that already has a photo shows it in both triggers and offers «Cambiar foto»", async () => {
        await eventually(async () => (await sidebarTrigger(ctx.page).locator("img").count()) === 1, "photo in the sidebar trigger");
        await eventually(async () => (await compactTrigger(ctx.page).locator("img").count()) === 1, "photo in the compact trigger");
        const dialog = await openProfile(ctx, sidebarTrigger(ctx.page));
        assert.equal((await photoButton(dialog).innerText()).trim(), "Cambiar foto");
        assert.equal(await dialog.locator("img").count(), 1);
      });
      await noProblems(ctx);
      await ctx.context.close();
    }

    // ---------------------------------------------------------------- mobile 375
    console.log("[phase:mobile 375]");
    {
      const ctx = await env({ viewport: { width: 375, height: 700 } });
      await open(ctx);
      const { page, api } = ctx;
      let dialog;
      await check("mobile: the profile dialog fits 375 px, with the photo button inside it and nothing overflowing", async () => {
        dialog = await openProfile(ctx, compactTrigger(page));
        const box = await dialog.boundingBox();
        assert.ok(box.x >= 0 && box.x + box.width <= 375 && box.y >= 0 && box.y + box.height <= 700, `dialog box ${JSON.stringify(box)}`);
        const button = await photoButton(dialog).boundingBox();
        assert.ok(button.x >= box.x && button.x + button.width <= box.x + box.width, "button inside the dialog");
        assert.ok(button.height >= 42, `touch target ${button.height}`);
        assert.equal(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth), true, "no horizontal overflow in the dialog");
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
        await shot(ctx, "06-mobile-dialog");
      });
      await check("mobile: invalid then valid upload; the new photo reaches the compact trigger and the dialog without a reload", async () => {
        await fileInput(dialog).setInputFiles(files.svg);
        await dialog.getByRole("alert").waitFor({ state: "visible" });
        const alertBox = await dialog.getByRole("alert").boundingBox();
        const box = await dialog.boundingBox();
        assert.ok(alertBox.x >= box.x && alertBox.x + alertBox.width <= box.x + box.width, "the error wraps inside the dialog");
        await shot(ctx, "07-mobile-error");
        await fileInput(dialog).setInputFiles(files.png);
        await dialog.getByRole("status").filter({ hasText: "Tu foto se actualizó." }).waitFor();
        const src = `${AVATAR_PATH}?v=${new URL(ORIGIN + api.url()).searchParams.get("v")}`;
        await eventually(async () => (await imgSrc(compactTrigger(page))) === src, "photo in the compact trigger");
        await eventually(async () => (await imgSrc(dialog)) === src, "photo in the dialog");
        assert.equal(await page.evaluate(() => window.__marker), "same-page");
        await shot(ctx, "08-mobile-uploaded");
        assert.equal(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth), true);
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
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  const failed = results.filter((result) => !result.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  process.exit(failed.length ? 1 : 0);
})();
