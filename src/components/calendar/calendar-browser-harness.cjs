/* Offline Chromium fixture for the real CalendarPage. All HTTP is intercepted; no server is started. */
/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { build } = require("esbuild");
const { chromium } = require("playwright");

const src = path.resolve(__dirname, "../../");
const origin = "http://calendar.test";
const stamp = "2026-11-15T12:00:00.000Z";

async function run() {
  const tailwindEntry = require.resolve("@tailwindcss/postcss");
  const postcss = require(require.resolve("postcss", { paths: [path.dirname(tailwindEntry)] }));
  const cssPath = path.join(src, "app", "globals.css");
  const { css } = await postcss([require(tailwindEntry)()]).process(fs.readFileSync(cssPath, "utf8"), { from: cssPath });
  const bundle = await build({
    stdin: {
      contents: `
        import { createRoot } from "react-dom/client";
        import CalendarPage from "@/app/calendar/page";
        CalendarPage().then((page) => createRoot(document.getElementById("root")).render(page));
      `,
      resolveDir: src,
    },
    bundle: true,
    write: false,
    outdir: "offline-calendar", // esbuild needs an output path for CSS modules even with write: false.
    jsx: "automatic",
    define: { "process.env.NODE_ENV": '"development"' },
    alias: { "@": src },
    plugins: [{
      name: "offline-calendar-data",
      setup(plugin) {
        plugin.onResolve({ filter: /^@\/lib\/supabase\/repository$/ }, () => ({
          path: path.join(__dirname, "calendar-browser-fixture.ts"),
        }));
        plugin.onResolve({ filter: /^@\/lib\/server-auth$/ }, () => ({ path: "auth", namespace: "fixture" }));
        plugin.onLoad({ filter: /^auth$/, namespace: "fixture" }, () => ({
          contents: "export const requireAllowedPageUser = async () => {};",
        }));
      },
    }],
  });
  const appJs = bundle.outputFiles.find((file) => file.path.endsWith(".js")).text;
  const editorCss = bundle.outputFiles.find((file) => file.path.endsWith(".css")).text;

  const browser = await chromium.launch({ timeout: 8000 });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, timezoneId: "UTC", serviceWorkers: "block" });
    page.setDefaultTimeout(4000);
    await page.clock.setFixedTime(new Date(stamp));
    const requests = [];
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.route("**/*", async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin === origin && url.pathname === "/calendar") return route.fulfill({
        contentType: "text/html",
        body: '<!doctype html><html lang="es" data-theme="dark"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/styles.css"><div id="root" class="p-4"></div><script defer src="/app.js"></script></html>',
      });
      if (url.origin === origin && url.pathname === "/styles.css") return route.fulfill({ contentType: "text/css", body: `${css}\n${editorCss}` });
      if (url.origin === origin && url.pathname === "/app.js") return route.fulfill({ contentType: "text/javascript", body: appJs });

      requests.push({ method: request.method(), path: url.pathname, body: request.postDataJSON() });
      if (url.origin === origin && request.method() === "GET" && url.pathname.endsWith("/publications")) {
        const jobs = url.pathname.includes("/tt-solo/") ? [{
          id: "prior-tiktok", platform: "tiktok", connectionId: "tt-up", caption: "", status: "sent_to_tiktok",
          remotePostId: null, errorCode: null, createdAt: stamp, updatedAt: stamp, version: 1,
        }] : [];
        return route.fulfill({ json: { jobs, tiktokTransferEnabled: true } });
      }
      if (url.origin === origin && request.method() === "PATCH" && url.pathname === "/api/scripts/multi") {
        return route.fulfill({ json: { ...request.postDataJSON(), id: "multi", status: "idea", sourceContentItemId: null, createdAt: stamp, updatedAt: stamp } });
      }
      return route.abort();
    });

    await page.goto(`${origin}/calendar`);
    const cta = page.getByRole("button", { name: "Publicar", exact: true });
    const heading = page.getByRole("heading", { name: "Calendario", exact: true });
    const selector = page.getByRole("dialog", { name: "Elegí un guion" });
    const select = selector.getByLabel("Guion");
    const chip = page.getByRole("button", { name: /^Guion: Idea multired/ });
    const waitForFocus = (locator) => locator.evaluate((element) => new Promise((resolve, reject) => {
      const deadline = performance.now() + 2000;
      function check() {
        if (document.activeElement === element) resolve();
        else if (performance.now() > deadline) reject(new Error(`Focus not restored to ${element.outerHTML}`));
        else requestAnimationFrame(check);
      }
      check();
    }));
    await cta.waitFor();
    assert.equal(await page.getByRole("button", { name: /^Publicar/ }).count(), 1);
    assert.equal(await chip.getAttribute("draggable"), "true");
    assert.equal(await page.getByRole("link", { name: "Publicación sincronizada" }).getAttribute("href"), "https://example.invalid/synced");
    const headerBox = await heading.boundingBox();
    const ctaBox = await cta.boundingBox();
    assert.ok(ctaBox.x >= headerBox.x + headerBox.width && ctaBox.x + ctaBox.width <= 390 && ctaBox.height >= 40);
    assert.equal(await cta.evaluate((element) => getComputedStyle(element).colorScheme), "dark");

    await cta.focus();
    await cta.press("Enter");
    await waitForFocus(select);
    assert.equal(await select.inputValue(), "");
    assert.equal(await selector.getByRole("button", { name: "Continuar" }).isDisabled(), true);
    const options = (await select.locator("option").allTextContents()).map((text) => text.trim());
    assert.equal(options.length, 7);
    assert.equal(options[1], "Idea multired · 15/11/2026");
    assert.ok(options.includes("Baile corto · Sin fecha"));
    await select.selectOption("multi");
    await selector.getByRole("button", { name: "Cancelar" }).click();
    await waitForFocus(cta);
    assert.deepEqual(requests, []);

    await chip.click();
    const editor = page.getByRole("dialog", { name: "Editor de guion" });
    await editor.getByRole("button", { name: "Cerrar editor" }).click();
    await editor.waitFor({ state: "hidden" });
    assert.deepEqual(requests, []);

    const unscheduled = "tt-solo";
    await cta.click();
    assert.equal(await select.inputValue(), "");
    await select.selectOption(unscheduled);
    await selector.getByRole("button", { name: "Continuar" }).click();
    const publication = page.getByRole("dialog", { name: "Publicar «Baile corto»" });
    const file = publication.getByLabel("Video MP4");
    await waitForFocus(file);
    assert.equal(await page.locator('[role="dialog"]').count(), 1);
    const modalBox = await publication.boundingBox();
    assert.ok(modalBox.x >= 0 && modalBox.x + modalBox.width <= 390);
    const account = publication.getByRole("radio", { name: /marca_tt.*Destino del guion/ });
    assert.equal(await account.isChecked(), false);
    assert.equal(await publication.getByRole("radio", { name: /solo_lectura_ig/ }).isDisabled(), true);
    await publication.locator('[data-job-id="prior-tiktok"]').waitFor();
    await account.check();
    await publication.getByRole("heading", { name: "Subida manual a TikTok" }).waitFor();
    await file.setInputFiles({ name: "demo.mp4", mimeType: "video/mp4", buffer: Buffer.from("0000ftypisom", "ascii") });
    await publication.getByLabel("Vista previa del video").waitFor();
    await publication.getByRole("button", { name: "Enviar a TikTok" }).click();
    await publication.getByText("Todavía no se subió ni se publicó nada.").waitFor();
    assert.deepEqual(requests.map(({ method, path }) => [method, path]), [["GET", "/api/scripts/tt-solo/publications"]]);
    await page.keyboard.press("Escape"); // cancels review, not the panel
    await publication.getByRole("button", { name: "Cerrar", exact: true }).click();
    await waitForFocus(cta);

    const destination = chip.locator("xpath=../..").locator("xpath=following-sibling::div[1]").locator("span", { hasText: /^16$/ });
    await chip.dragTo(destination);
    await cta.click();
    await select.locator('option[value="multi"]').filter({ hasText: "16/11/2026" }).waitFor({ state: "attached" });
    assert.equal(requests.at(-1).method, "PATCH");
    assert.equal(requests.at(-1).path, "/api/scripts/multi");
    assert.equal(requests.at(-1).body.scheduledAt, "2026-11-16T12:00:00.000Z");
    assert.equal(requests.at(-1).body.title, "Idea multired");
    await page.keyboard.press("Escape");
    await waitForFocus(cta);

    await page.setViewportSize({ width: 1280, height: 900 });
    const desktopCta = await cta.boundingBox();
    const desktopHeader = await heading.boundingBox();
    assert.ok(desktopCta.x >= desktopHeader.x + desktopHeader.width && desktopCta.x + desktopCta.width <= 1280);
    await cta.click();
    await select.selectOption("multi");
    await selector.getByRole("button", { name: "Continuar" }).click();
    const datedPanel = page.getByRole("dialog", { name: "Publicar «Idea multired»" });
    await datedPanel.getByText("Este guion todavía no se publicó ni se envió a ninguna red.").waitFor();
    assert.equal(await datedPanel.getByRole("radio", { name: /marca_ig.*Destino del guion/ }).isEnabled(), true);
    assert.equal(await datedPanel.getByLabel("Vista previa del video").count(), 0);
    await datedPanel.getByRole("button", { name: "Cerrar", exact: true }).click();
    await waitForFocus(cta);

    await page.goto(`${origin}/calendar?empty`);
    await cta.click();
    assert.equal(await selector.getByRole("link", { name: "Ir a Guiones" }).getAttribute("href"), "/scripts");
    assert.equal(await selector.getByLabel("Guion").count(), 0);
    await selector.getByRole("button", { name: "Cerrar", exact: true }).click();
    await waitForFocus(cta);
    assert.deepEqual(requests.map(({ method, path }) => [method, path]), [
      ["GET", "/api/scripts/tt-solo/publications"],
      ["PATCH", "/api/scripts/multi"],
      ["GET", "/api/scripts/multi/publications"],
    ]);
    assert.deepEqual(errors, []);
    console.log("PASS: Calendar CTA, selector/empty, focus handoff/restore, account scopes, history, preview/review without writes, chip/drag, and 390px dark layout.");
  } finally {
    await browser.close();
  }
}

run().catch((error) => { console.error(error); process.exitCode = 1; });
