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
const uploadId = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
const clip = Buffer.from("0000ftypisom", "ascii");
const unlinkedJob = {
  id: "prior-unlinked", platform: "instagram", connectionId: "ig-pub", caption: "Otro video",
  status: "uncertain", remotePostId: null, errorCode: null, createdAt: stamp, updatedAt: stamp, version: 1,
};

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
    const unlinkedJobs = [unlinkedJob];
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

      const method = request.method();
      requests.push({ method, path: url.pathname, body: method === "PUT" ? request.postDataBuffer() : request.postDataJSON() });
      if (url.origin === origin && request.method() === "GET" && url.pathname.endsWith("/publications")) {
        const jobs = url.pathname === "/api/publications" ? unlinkedJobs : url.pathname.includes("/tt-solo/") ? [{
          id: "prior-tiktok", platform: "tiktok", connectionId: "tt-up", caption: "", status: "sent_to_tiktok",
          remotePostId: null, errorCode: null, createdAt: stamp, updatedAt: stamp, version: 1,
        }] : [];
        return route.fulfill({ json: { jobs, tiktokTransferEnabled: true } });
      }
      if (url.origin === origin && method === "POST" && url.pathname === "/api/publications/upload") {
        return route.fulfill({ json: { uploadId, signedUrl: `https://storage.test/${uploadId}.mp4` } });
      }
      if (url.origin === "https://storage.test" && url.pathname === `/${uploadId}.mp4` && method === "PUT") {
        return route.fulfill({ headers: { "access-control-allow-origin": origin }, json: {} });
      }
      if (url.origin === origin && method === "POST" && url.pathname === "/api/publications") {
        const job = { ...unlinkedJob, id: "new-unlinked", caption: request.postDataJSON().caption, status: "published" };
        unlinkedJobs.unshift(job);
        return route.fulfill({ status: 202, json: { job } });
      }
      if (url.origin === origin && method === "POST" && url.pathname === "/api/publications/prior-unlinked/refresh") {
        return route.fulfill({ json: { job: unlinkedJob } });
      }
      if (url.origin === origin && request.method() === "PATCH" && url.pathname === "/api/scripts/multi") {
        return route.fulfill({ json: { ...request.postDataJSON(), id: "multi", status: "idea", sourceContentItemId: null, createdAt: stamp, updatedAt: stamp } });
      }
      return route.abort();
    });

    await page.goto(`${origin}/calendar`);
    const cta = page.getByRole("button", { name: "Publicar", exact: true });
    const heading = page.getByRole("heading", { name: "Calendario", exact: true });
    const selector = page.getByRole("dialog", { name: "Publicar video", exact: true });
    const select = selector.getByRole("combobox", { name: "Guion (opcional)" });
    const listbox = page.getByRole("listbox");
    const option = (name) => listbox.getByRole("option", { name });
    const next = selector.getByRole("button", { name: "Continuar" });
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
    const checkDropdown = async () => {
      const trigger = await select.boundingBox();
      await select.press("ArrowDown");
      await listbox.waitFor();
      await listbox.evaluate(async (element) => { await Promise.all(element.getAnimations().map((animation) => animation.finished)); });
      const box = await listbox.boundingBox();
      const { width, height } = page.viewportSize();
      assert.equal(await listbox.getAttribute("data-side"), "bottom");
      assert.ok(box.y >= trigger.y + trigger.height && box.y <= trigger.y + trigger.height + 8, JSON.stringify({ box, trigger }));
      assert.ok(Math.abs(box.width - trigger.width) <= 1 && box.x >= 0 && box.x + box.width <= width, JSON.stringify({ box, trigger }));
      assert.ok(box.height >= 56 && box.height <= 240 && box.y + box.height <= height, JSON.stringify({ box, height }));
      assert.ok(await listbox.evaluate((element) => {
        const viewport = element.querySelector("[data-radix-select-viewport]");
        const bounds = element.getBoundingClientRect();
        return getComputedStyle(element).colorScheme === "dark"
          && viewport.clientHeight < viewport.scrollHeight && viewport.scrollWidth <= viewport.clientWidth
          && element.contains(document.elementFromPoint(bounds.left + 12, bounds.top + 12));
      }), "lista desplazable y por encima del diálogo");
      assert.equal(await listbox.getByRole("option").count(), 187);
    };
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
    assert.match(await select.innerText(), /Sin guion/);
    assert.equal(await next.isEnabled(), true);
    await checkDropdown();
    assert.equal(await option("Sin guion").getAttribute("aria-selected"), "true");
    assert.match(await listbox.getByRole("option").nth(1).innerText(), /Idea multired.*15\/11\/2026/s);
    assert.equal(await option(/Baile corto.*Sin fecha/).count(), 1);
    await page.keyboard.press("End");
    await waitForFocus(option(/^Extra 180 /));
    assert.ok(await listbox.locator("[data-radix-select-viewport]").evaluate((element) => element.scrollTop > 0));
    await page.keyboard.press("Escape");
    await listbox.waitFor({ state: "hidden" });
    await waitForFocus(select);
    await select.press("Enter");
    await option(/Idea multired.*15\/11\/2026/).click();
    await selector.getByRole("button", { name: "Cancelar" }).click();
    await waitForFocus(cta);
    assert.deepEqual(requests, []);

    await chip.click();
    const editor = page.getByRole("dialog", { name: "Editor de guion" });
    await editor.getByRole("button", { name: "Cerrar editor" }).click();
    await editor.waitFor({ state: "hidden" });
    assert.deepEqual(requests, []);

    await cta.click();
    assert.match(await select.innerText(), /Sin guion/);
    await select.click();
    await option(/Baile corto.*Sin fecha/).click();
    await next.click();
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
    await file.setInputFiles({ name: "demo.mp4", mimeType: "video/mp4", buffer: clip });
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
    await select.click();
    await option(/Idea multired.*16\/11\/2026/).waitFor();
    assert.equal(requests.at(-1).method, "PATCH");
    assert.equal(requests.at(-1).path, "/api/scripts/multi");
    assert.equal(requests.at(-1).body.scheduledAt, "2026-11-16T12:00:00.000Z");
    assert.equal(requests.at(-1).body.title, "Idea multired");
    await page.keyboard.press("Escape");
    await waitForFocus(select);
    await page.keyboard.press("Escape");
    await waitForFocus(cta);

    await page.setViewportSize({ width: 1280, height: 900 });
    const desktopCta = await cta.boundingBox();
    const desktopHeader = await heading.boundingBox();
    assert.ok(desktopCta.x >= desktopHeader.x + desktopHeader.width && desktopCta.x + desktopCta.width <= 1280);
    await cta.click();
    await checkDropdown();
    await option(/Idea multired.*16\/11\/2026/).click();
    await next.click();
    const datedPanel = page.getByRole("dialog", { name: "Publicar «Idea multired»" });
    await datedPanel.getByText("Este guion todavía no se publicó ni se envió a ninguna red.").waitFor();
    assert.equal(await datedPanel.getByRole("radio", { name: /marca_ig.*Destino del guion/ }).isEnabled(), true);
    assert.equal(await datedPanel.getByLabel("Vista previa del video").count(), 0);
    await datedPanel.getByRole("button", { name: "Cerrar", exact: true }).click();
    await waitForFocus(cta);

    await page.setViewportSize({ width: 390, height: 300 });
    await cta.click();
    await checkDropdown();
    await option(/Idea multired.*16\/11\/2026/).click();
    assert.match(await select.innerText(), /Idea multired/);
    await select.press("Enter");
    await option("Sin guion").click();
    assert.match(await select.innerText(), /Sin guion/);
    await next.click();
    const unlinked = page.getByRole("dialog", { name: "Publicar sin guion" });
    await unlinked.getByRole("heading", { name: "Historial de publicaciones sin guion" }).waitFor();
    await unlinked.getByText("Resultado incierto").waitFor();
    assert.equal(await unlinked.getByText("Destino del guion").count(), 0);
    assert.equal(await unlinked.locator('[data-job-id="prior-tiktok"]').count(), 0);
    await page.setViewportSize({ width: 390, height: 844 });
    await unlinked.getByLabel("Video MP4").setInputFiles({ name: "sin-guion.mp4", mimeType: "video/mp4", buffer: clip });
    await unlinked.getByLabel("Vista previa del video").waitFor();
    await unlinked.getByRole("radio", { name: /marca_ig/ }).check();
    await unlinked.getByRole("textbox", { name: "Texto de la publicación" }).fill("Nuevo video sin guion");
    await unlinked.getByRole("button", { name: "Publicar Reel" }).click();
    await unlinked.getByText("Todavía no se subió ni se publicó nada.").waitFor();
    assert.equal(requests.at(-1).path, "/api/publications");
    assert.equal(requests.at(-1).method, "GET");
    await unlinked.getByRole("button", { name: "Confirmar y publicar en Instagram" }).click();
    await unlinked.locator('[data-job-id="new-unlinked"]').waitFor();
    assert.deepEqual(requests.at(-3).body, { size: clip.length, mime: "video/mp4" });
    assert.deepEqual(requests.at(-2).body, clip);
    assert.deepEqual(requests.at(-1).body, { connectionId: "ig-pub", uploadId, caption: "Nuevo video sin guion", confirmed: true });
    await unlinked.getByRole("button", { name: /Actualizar estado de la publicación/ }).click();
    await unlinked.getByText(/Sin novedades/).waitFor();
    await unlinked.getByRole("button", { name: "Cerrar", exact: true }).click();
    await waitForFocus(cta);

    await page.goto(`${origin}/calendar?empty`);
    await cta.click();
    assert.match(await select.innerText(), /Sin guion/);
    await select.press("Enter");
    assert.equal(await listbox.getByRole("option").count(), 1);
    await page.keyboard.press("Escape");
    await waitForFocus(select);
    await next.click();
    await unlinked.locator('[data-job-id="new-unlinked"]').waitFor();
    assert.equal(await unlinked.locator("[data-job-id]").count(), 2);
    await unlinked.getByRole("button", { name: "Cerrar", exact: true }).click();
    await waitForFocus(cta);
    assert.deepEqual(requests.map(({ method, path }) => [method, path]), [
      ["GET", "/api/scripts/tt-solo/publications"],
      ["PATCH", "/api/scripts/multi"],
      ["GET", "/api/scripts/multi/publications"],
      ["GET", "/api/publications"],
      ["POST", "/api/publications/upload"],
      ["PUT", `/${uploadId}.mp4`],
      ["POST", "/api/publications"],
      ["POST", "/api/publications/prior-unlinked/refresh"],
      ["GET", "/api/publications"],
    ]);
    assert.deepEqual(errors, []);
    console.log("PASS: Calendar CTA, 187 options below trigger at 390×844 / 1280×900 / 390×300, keyboard/focus, linked and empty choices, simulated unlinked confirm/history, and chip/drag.");
  } finally {
    await browser.close();
  }
}

run().catch((error) => { console.error(error); process.exitCode = 1; });
