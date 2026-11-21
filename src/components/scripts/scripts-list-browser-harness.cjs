/* Standalone local fixture: node scripts-list-browser-harness.cjs. No application server or credentials. */
/* Renders the real ScriptsLinearPreview on the server (SSR), hydrates it in Chromium and drives the real UI. */
/* Set SCRIPTS_HARNESS_SCREENSHOTS=<dir> to also write screenshots. */
/* eslint-disable @typescript-eslint/no-require-imports */
const { build } = require("esbuild");
const { chromium } = require("playwright");
const http = require("node:http");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const VIEW_KEY = "content-os:scripts-view:v1";
const src = path.resolve(__dirname, "../../");
const shared = { bundle: true, write: false, alias: { "@": src }, define: { "process.env.NODE_ENV": '"development"' } };
const ALL = ["Reel de lanzamiento", "Idea multired", "Baile corto", "Tutorial largo", "Post de LinkedIn", "Sin destino"];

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
  let browser, server;
  const deadline = setTimeout(() => { console.error("[phase:timeout]"); process.exit(1); }, 150000);
  try {
    console.log("[phase:bundle]");
    const client = await build({ ...shared, entryPoints: [path.join(__dirname, "scripts-list-browser-client.tsx")], platform: "browser", format: "iife", outfile: path.join(__dirname, "client.js") });
    const serverBundle = await build({ ...shared, entryPoints: [path.join(__dirname, "scripts-list-browser-server.tsx")], platform: "node", format: "cjs", outfile: path.join(__dirname, "server.js") });
    const clientJs = client.outputFiles.find((file) => file.path.endsWith(".js")).text;
    const serverModule = { exports: {} };
    new Function("module", "exports", "require", serverBundle.outputFiles[0].text)(serverModule, serverModule.exports, require);
    const ssrHtml = serverModule.exports.renderFixtureHtml();
    const css = await compileCss();
    const page_html = `<!doctype html><html lang="es" data-theme="light"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style></head><body class="bg-background text-foreground"><div id="app">${ssrHtml}</div><script src="/bundle.js"></script></body></html>`;
    server = http.createServer((req, res) => {
      if (req.url === "/bundle.js") { res.writeHead(200, { "content-type": "text/javascript" }); res.end(clientJs); }
      else if (req.url === "/favicon.ico") { res.writeHead(204); res.end(); }
      else { res.writeHead(200, { "content-type": "text/html" }); res.end(page_html); }
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const origin = `http://127.0.0.1:${server.address().port}`;

    console.log("[phase:launch]");
    browser = await chromium.launch({ headless: true });
    const problems = [];
    const track = (page) => {
      page.on("pageerror", (error) => { problems.push(`pageerror: ${error.message}`); console.error("[pageerror]", error.message); });
      page.on("console", (message) => { if (message.type() === "error") { problems.push(`console.error: ${message.text()}`); console.error("[console.error]", message.text()); } });
    };
    const newPage = async (context) => { const page = await context.newPage(); track(page); return page; };
    const countingContext = async () => {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      await context.addInitScript(() => {
        window.__setItemCalls = [];
        const original = Storage.prototype.setItem;
        Storage.prototype.setItem = function (key, value) { window.__setItemCalls.push([key, String(value)]); return original.call(this, key, value); };
      });
      return context;
    };

    const until = async (check, label) => {
      const limit = Date.now() + 4000;
      let last;
      while (Date.now() < limit) { last = await check(); if (last.ok) return; await new Promise((resolve) => setTimeout(resolve, 50)); }
      assert.fail(`${label}: ${JSON.stringify(last.actual)} != ${JSON.stringify(last.expected)}`);
    };
    const hydrated = (page) => page.waitForFunction(() => {
      const button = document.querySelector("section button");
      return Boolean(button) && Object.keys(button).some((key) => key.startsWith("__reactFiber"));
    });
    const open = async (page) => { await page.goto(origin); await hydrated(page); };
    const tableTitles = (page) => page.evaluate(() => [...document.querySelectorAll("tbody tr")].map((row) => row.querySelector("td:nth-child(2) button").textContent.trim()));
    const kanbanColumns = (page) => page.evaluate(() => Object.fromEntries([...document.querySelectorAll("section")]
      .filter((section) => section.querySelector(":scope > header"))
      .map((section) => [section.querySelector(":scope > header > span").textContent.trim(), [...section.querySelectorAll("button[draggable]")].map((card) => card.querySelector("p").textContent.trim())])));
    const expectTable = (page, expected, label) => until(async () => { const actual = await tableTitles(page); return { ok: JSON.stringify(actual) === JSON.stringify(expected), actual, expected }; }, label);
    const expectKanban = (page, expected, label) => until(async () => { const actual = await kanbanColumns(page); return { ok: JSON.stringify(actual) === JSON.stringify(expected), actual, expected }; }, label);
    const footer = (page) => page.locator("footer").innerText();
    const expectFooter = (page, pattern, label) => until(async () => { const actual = await footer(page); return { ok: pattern.test(actual), actual, expected: String(pattern) }; }, label);
    const pressedView = (page) => page.evaluate(() => [...document.querySelectorAll('button[aria-pressed="true"]')].map((button) => button.textContent.trim()).filter((text) => text === "Tabla" || text === "Kanban"));
    const expectView = (page, name, label) => until(async () => { const actual = await pressedView(page); return { ok: actual.length === 1 && actual[0] === name, actual, expected: [name] }; }, label);
    const chooseFilter = async (page, label, option) => {
      await page.locator("section").first().getByRole("button", { name: new RegExp(`^${label}`) }).click();
      const dialog = page.getByRole("dialog");
      await dialog.getByRole("button", { name: option, exact: true }).click();
      await dialog.waitFor({ state: "detached" });
    };
    const viewKeyWrites = (page) => page.evaluate((key) => window.__setItemCalls.filter(([name]) => name === key), VIEW_KEY);
    const stored = (page) => page.evaluate((key) => window.localStorage.getItem(key), VIEW_KEY);
    const shots = process.env.SCRIPTS_HARNESS_SCREENSHOTS;
    const shot = async (page, name) => { if (shots) { fs.mkdirSync(shots, { recursive: true }); await page.waitForTimeout(300); await page.screenshot({ path: path.join(shots, `${name}.png`) }); } };

    const context = await countingContext();
    const page = await newPage(context);

    console.log("[phase:ssr-default]");
    const raw = await (await fetch(origin)).text();
    assert.match(raw, /<table/, "el HTML del servidor debe partir en Tabla");
    assert.doesNotMatch(raw, /draggable/, "el HTML del servidor no debe traer Kanban");
    await open(page);
    assert.deepEqual(await page.evaluate(() => window.recoverableErrors), [], "sin errores de hidratación");
    await expectView(page, "Tabla", "Tabla por defecto");
    await expectTable(page, ALL, "todos los guiones");
    assert.equal(await stored(page), null, "el montaje no debe guardar nada");
    assert.deepEqual(await viewKeyWrites(page), [], "el montaje no debe escribir la preferencia");

    console.log("[phase:filter-ui]");
    const chips = await page.locator("section").first().evaluate((section) => [...section.querySelectorAll("button")].map((button) => button.querySelector("span")?.textContent).filter(Boolean));
    assert.deepEqual(chips, ["Estado", "Formato", "Red social", "Cuenta", "Orden"], "Red social va junto a los filtros existentes");
    await page.locator("section").first().getByRole("button", { name: /^Red social/ }).click();
    const options = await page.getByRole("dialog").getByRole("button").allInnerTexts();
    assert.deepEqual(options.map((text) => text.trim()), ["Todas", "Instagram", "TikTok", "YouTube", "LinkedIn", "Sin red"]);
    assert.equal(await page.getByRole("dialog").getByRole("button", { name: "Todas", exact: true }).getAttribute("aria-pressed"), "true");
    await shot(page, "table-red-social-open");
    await page.keyboard.press("Escape");
    await page.getByRole("dialog").waitFor({ state: "detached" });

    console.log("[phase:filter-table]");
    await chooseFilter(page, "Red social", "Instagram");
    await expectTable(page, ["Reel de lanzamiento", "Idea multired"], "Instagram incluye multired");
    await expectFooter(page, /^2 guiones en vista/, "contador Instagram");
    await chooseFilter(page, "Red social", "TikTok");
    await expectTable(page, ["Idea multired", "Baile corto"], "TikTok incluye multired");
    await chooseFilter(page, "Red social", "YouTube");
    await expectTable(page, ["Tutorial largo"], "YouTube");
    await chooseFilter(page, "Red social", "LinkedIn");
    await expectTable(page, ["Idea multired", "Post de LinkedIn"], "LinkedIn incluye multired");
    await chooseFilter(page, "Red social", "Sin red");
    await expectTable(page, ["Sin destino"], "Sin red");
    await chooseFilter(page, "Red social", "Todas");
    await expectTable(page, ALL, "Todas restaura la lista");
    await chooseFilter(page, "Red social", "Instagram");
    await page.getByPlaceholder("Buscar guiones").fill("multired");
    await expectTable(page, ["Idea multired"], "Instagram + búsqueda");
    await page.getByPlaceholder("Buscar guiones").fill("");
    await chooseFilter(page, "Estado", "Listo");
    await chooseFilter(page, "Formato", "Reel");
    await expectTable(page, ["Reel de lanzamiento", "Idea multired"], "Instagram + estado + formato");
    await chooseFilter(page, "Cuenta", "marca_tt");
    await expectTable(page, ["Idea multired"], "Instagram + estado + formato + cuenta");
    await chooseFilter(page, "Red social", "YouTube");
    await expectTable(page, [], "combinación sin resultados");
    assert.equal(await page.getByText("No hay guiones para estos filtros.").count(), 1);
    await chooseFilter(page, "Estado", "Todas");
    await chooseFilter(page, "Formato", "Todos");
    await chooseFilter(page, "Cuenta", "Todas");
    await chooseFilter(page, "Red social", "Todas");
    await expectTable(page, ALL, "filtros limpios");

    console.log("[phase:filter-kanban]");
    await page.getByRole("button", { name: "Kanban" }).click();
    await expectView(page, "Kanban", "cambio a Kanban");
    assert.deepEqual(await viewKeyWrites(page), [[VIEW_KEY, "kanban"]], "elegir Kanban guarda la preferencia");
    assert.equal(await stored(page), "kanban");
    await expectKanban(page, { Ideas: ["Baile corto", "Tutorial largo", "Post de LinkedIn", "Sin destino"], Listo: ["Reel de lanzamiento", "Idea multired"], Publicado: [] }, "Kanban sin filtros");
    await chooseFilter(page, "Red social", "Instagram");
    await expectKanban(page, { Ideas: [], Listo: ["Reel de lanzamiento", "Idea multired"], Publicado: [] }, "Kanban Instagram");
    await chooseFilter(page, "Red social", "LinkedIn");
    await expectKanban(page, { Ideas: ["Post de LinkedIn"], Listo: ["Idea multired"], Publicado: [] }, "Kanban LinkedIn incluye multired");
    await page.getByPlaceholder("Buscar guiones").fill("multired");
    await expectKanban(page, { Ideas: [], Listo: ["Idea multired"], Publicado: [] }, "Kanban LinkedIn + búsqueda");
    await page.getByPlaceholder("Buscar guiones").fill("");
    await chooseFilter(page, "Red social", "TikTok");
    await chooseFilter(page, "Estado", "Ideas");
    await expectKanban(page, { Ideas: ["Baile corto"], Listo: [], Publicado: [] }, "Kanban TikTok + estado");
    await chooseFilter(page, "Estado", "Todas");
    await chooseFilter(page, "Cuenta", "marca_tt");
    await chooseFilter(page, "Formato", "Reel");
    await expectKanban(page, { Ideas: ["Baile corto"], Listo: ["Idea multired"], Publicado: [] }, "Kanban TikTok + formato + cuenta");
    await chooseFilter(page, "Cuenta", "Todas");
    await chooseFilter(page, "Formato", "Todos");
    await chooseFilter(page, "Red social", "Sin red");
    await expectKanban(page, { Ideas: ["Sin destino"], Listo: [], Publicado: [] }, "Kanban Sin red");
    await shot(page, "kanban-sin-red");
    await chooseFilter(page, "Red social", "Todas");

    console.log("[phase:persist-reload]");
    await open(page);
    await expectView(page, "Kanban", "Kanban tras recargar");
    assert.deepEqual(await page.evaluate(() => window.recoverableErrors), [], "sin errores de hidratación con Kanban guardado");
    assert.deepEqual(await viewKeyWrites(page), [], "recargar no debe sobrescribir la preferencia");
    assert.equal(await stored(page), "kanban");
    await expectKanban(page, { Ideas: ["Baile corto", "Tutorial largo", "Post de LinkedIn", "Sin destino"], Listo: ["Reel de lanzamiento", "Idea multired"], Publicado: [] }, "contenido Kanban tras recargar");
    await page.evaluate((key) => window.localStorage.setItem(key, "grid"), VIEW_KEY);
    await open(page);
    await expectView(page, "Tabla", "valor guardado inválido cae a Tabla");
    assert.deepEqual(await viewKeyWrites(page), [], "un valor inválido tampoco se sobrescribe al montar");
    assert.equal(await stored(page), "grid");
    await page.evaluate((key) => window.localStorage.setItem(key, "kanban"), VIEW_KEY);

    console.log("[phase:reopen]");
    await open(page);
    await expectView(page, "Kanban", "Kanban antes de reabrir");
    const remount = await page.evaluate(async () => {
      const inserted = new Set();
      const observer = new MutationObserver((records) => records.forEach((record) => record.addedNodes.forEach((node) => {
        if (node.nodeType !== 1) return;
        if (node.matches("table") || node.querySelector("table")) inserted.add("table");
        if (node.matches("button[draggable]") || node.querySelector("button[draggable]")) inserted.add("kanban");
      })));
      observer.observe(document.body, { childList: true, subtree: true });
      const nav = (text) => [...document.querySelectorAll("nav button")].find((button) => button.textContent.includes(text));
      const settle = () => new Promise((resolve) => setTimeout(resolve, 150));
      nav("Dashboard").click();
      await settle();
      const away = Boolean(document.querySelector("table, button[draggable]"));
      nav("Guiones").click();
      await settle();
      observer.disconnect();
      return { away, insertedTable: inserted.has("table"), insertedKanban: inserted.has("kanban"), cards: document.querySelectorAll("button[draggable]").length };
    });
    assert.deepEqual(remount, { away: false, insertedTable: false, insertedKanban: true, cards: 6 }, "al reabrir Guiones nunca se monta la tabla: el primer render ya es Kanban");
    await page.getByRole("button", { name: "Tabla" }).click();
    await expectView(page, "Tabla", "cambio a Tabla");
    assert.equal(await stored(page), "table");
    await page.getByRole("button", { name: "Ir al Dashboard" }).click();
    await page.getByRole("button", { name: "Volver a Guiones" }).click();
    await expectView(page, "Tabla", "Tabla tras reabrir");
    await open(page);
    await expectView(page, "Tabla", "Tabla tras recargar");
    await page.evaluate((key) => {
      window.localStorage.setItem(key, "kanban");
      window.dispatchEvent(new StorageEvent("storage", { key, newValue: "kanban" }));
    }, VIEW_KEY);
    await expectView(page, "Kanban", "otra pestaña cambia la preferencia");
    await page.getByRole("button", { name: "Tabla" }).click();

    console.log("[phase:selection-bulk]");
    await open(page);
    await expectView(page, "Tabla", "Tabla para seleccionar");
    await page.getByRole("checkbox", { name: "Seleccionar Idea multired" }).check();
    await page.getByRole("checkbox", { name: "Seleccionar Tutorial largo" }).check();
    await expectFooter(page, /^2 seleccionados/, "dos seleccionados");
    await chooseFilter(page, "Red social", "Instagram");
    await expectFooter(page, /^1 seleccionados/, "solo cuenta lo visible");
    assert.equal(await page.getByRole("checkbox", { name: "Seleccionar todos los guiones visibles" }).isChecked(), false);
    await page.getByRole("button", { name: "Kanban" }).click();
    await expectView(page, "Kanban", "Kanban con selección previa");
    await expectFooter(page, /^2 guiones en vista/, "Kanban no muestra la barra masiva");
    assert.doesNotMatch(await footer(page), /seleccionados/);
    await page.getByRole("button", { name: "Tabla" }).click();
    await expectFooter(page, /^1 seleccionados/, "la selección visible vuelve en Tabla");
    await page.locator("footer").getByRole("button", { name: "Eliminar", exact: true }).click();
    const dialog = page.getByRole("alertdialog");
    assert.match(await dialog.innerText(), /¿Eliminar 1 guiones\?/);
    await dialog.getByRole("button", { name: "Eliminar", exact: true }).click();
    await dialog.waitFor({ state: "detached" });
    const bulk = await page.evaluate(() => window.requests.filter((request) => request.url === "/api/scripts/bulk"));
    assert.equal(bulk.length, 1);
    assert.deepEqual(bulk[0].body, { action: "delete", ids: ["multi"] }, "solo se elimina lo visible y seleccionado");
    await chooseFilter(page, "Red social", "Todas");
    await expectTable(page, ["Reel de lanzamiento", "Baile corto", "Tutorial largo", "Post de LinkedIn", "Sin destino"], "el guion oculto seleccionado sigue existiendo");
    await page.getByRole("button", { name: "Kanban" }).click();
    await expectView(page, "Kanban", "Kanban guardado al terminar");

    console.log("[phase:responsive]");
    await page.setViewportSize({ width: 390, height: 800 });
    await page.getByRole("button", { name: "Tabla" }).click();
    await page.evaluate(() => window.scrollTo(0, 0));
    const chip = page.locator("section").first().getByRole("button", { name: /^Red social/ });
    await chip.waitFor();
    const box = await chip.boundingBox();
    assert.ok(box && box.x >= 0 && box.x + box.width <= 390, `chip dentro del viewport móvil: ${JSON.stringify(box)}`);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "sin desborde horizontal de la página");
    await chip.click();
    const popover = await page.getByRole("dialog").boundingBox();
    assert.ok(popover && popover.x >= 0 && popover.x + popover.width <= 390, `popover dentro del viewport móvil: ${JSON.stringify(popover)}`);
    await shot(page, "mobile-red-social-open");
    await page.keyboard.press("Escape");
    await context.close();

    console.log("[phase:restricted-storage]");
    const blocked = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await blocked.addInitScript(() => {
      Object.defineProperty(window, "localStorage", { configurable: true, get() { throw new DOMException("denied", "SecurityError"); } });
    });
    const blockedPage = await newPage(blocked);
    await open(blockedPage);
    assert.deepEqual(await blockedPage.evaluate(() => window.recoverableErrors), []);
    await expectView(blockedPage, "Tabla", "Tabla con storage bloqueado");
    await expectTable(blockedPage, ALL, "lista con storage bloqueado");
    await blockedPage.getByRole("button", { name: "Kanban" }).click();
    await expectView(blockedPage, "Kanban", "Kanban con storage bloqueado");
    await chooseFilter(blockedPage, "Red social", "TikTok");
    await expectKanban(blockedPage, { Ideas: ["Baile corto"], Listo: ["Idea multired"], Publicado: [] }, "filtro con storage bloqueado");
    await blockedPage.getByRole("button", { name: "Ir al Dashboard" }).click();
    await blockedPage.getByRole("button", { name: "Volver a Guiones" }).click();
    await expectView(blockedPage, "Kanban", "la elección sobrevive a reabrir en memoria");
    await blockedPage.getByRole("button", { name: "Ocultar columna Listo" }).click();
    await expectKanban(blockedPage, { Ideas: ["Baile corto", "Tutorial largo", "Post de LinkedIn", "Sin destino"], Publicado: [] }, "ocultar columna con storage bloqueado");
    await blocked.close();

    assert.deepEqual(problems, [], "sin errores de página ni de consola");
    console.log("[phase:done]");
  } catch (error) {
    console.error("[phase:failed]", error);
    process.exitCode = 1;
  } finally {
    clearTimeout(deadline);
    if (browser) await browser.close();
    if (server) await new Promise((resolve) => server.close(resolve));
  }
})();
