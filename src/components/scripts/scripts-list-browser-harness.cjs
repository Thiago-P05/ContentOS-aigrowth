/* Standalone local fixture: node scripts-list-browser-harness.cjs. No application server or credentials. */
/* Renders the real ScriptsLinearPreview on the server (SSR), hydrates it in Chromium and drives the real UI. */
/* The "backend" is an ephemeral in-memory fake living in this process: it dies with the harness and never touches the network or Supabase. */
/* Set SCRIPTS_HARNESS_SCREENSHOTS=<dir> to also write screenshots. */
/* Set SCRIPTS_HARNESS_ONLY_STATES=1 to skip the already-green list/filter phases and run only the workflow-state phases (faster iteration). */
/* eslint-disable @typescript-eslint/no-require-imports */
const { build } = require("esbuild");
const { chromium } = require("playwright");
const http = require("node:http");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const VIEW_KEY = "content-os:scripts-view:v1";
const HIDDEN_KEY = "content-os:script-kanban-hidden-columns:v1";
const NO_STATE = "Sin estado";
const KEEPS_SCRIPTS = "Los guiones de este estado no se eliminan: pasarán a «Sin estado».";
const src = path.resolve(__dirname, "../../");
const shared = { bundle: true, write: false, alias: { "@": src }, define: { "process.env.NODE_ENV": '"development"' } };
const ALL = ["Reel de lanzamiento", "Idea multired", "Baile corto", "Tutorial largo", "Sin destino"];
const TEN = Array.from({ length: 10 }, (_, index) => `Guion ${String(index + 1).padStart(2, "0")}`);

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

/** Backend efímero: estado por escenario, registro de peticiones y fallas/esperas inyectables. */
function createBackend(serverModule) {
  const stores = {};
  const log = [];
  const control = { failNext: null, gate: null, patchGate: null };
  let sequence = 0;
  const scriptLinkIds = (script) => Array.isArray(script.sourceContentItemIds)
    ? script.sourceContentItemIds
    : script.sourceContentItemId ? [script.sourceContentItemId] : [];
  const rebuildLinks = (scripts) => {
    const links = new Map();
    for (const script of scripts) for (const id of scriptLinkIds(script)) links.set(id, script.id);
    return links;
  };
  const applyLinksToScripts = (scripts, links) => {
    for (const script of scripts) {
      const ids = [...links.entries()].filter(([, scriptId]) => scriptId === script.id).map(([contentItemId]) => contentItemId);
      script.sourceContentItemIds = ids;
      script.sourceContentItemId = ids.length === 1 ? ids[0] : null;
    }
  };
  const reset = (scenario) => {
    const store = serverModule.exports.createFixtureState(scenario);
    store.links = rebuildLinks(store.scripts);
    stores[scenario] = store;
    return store;
  };
  const storeFor = (scenario) => stores[scenario] ?? reset(scenario);
  const failNext = (method, match, status, error) => { control.failNext = { method, match, status, error }; };
  /** La próxima eliminación de un estado queda retenida hasta llamar a la función devuelta. */
  const holdNextColumnDelete = () => {
    let release;
    const promise = new Promise((resolve) => { release = resolve; });
    control.gate = { promise };
    return () => { control.gate = null; release(); };
  };
  /** Los PATCH de guiones quedan retenidos (con el cuerpo ya registrado) hasta llamar a la función devuelta. */
  const holdScriptPatches = () => {
    let release;
    const promise = new Promise((resolve) => { release = resolve; });
    control.patchGate = { promise };
    return () => { control.patchGate = null; release(); };
  };
  const readBody = (req) => new Promise((resolve) => {
    let data = "";
    req.on("data", (chunk) => { data += chunk; });
    req.on("end", () => resolve(data ? JSON.parse(data) : null));
  });
  const send = (res, status, body) => {
    if (body === undefined) { res.writeHead(status); res.end(); return; }
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
  };
  const summary = (script) => { const copy = { ...script }; delete copy.document; return copy; };
  const columnExists = (store, id) => id === null || store.columns.some((item) => item.id === id);

  async function handle(req, res) {
    const url = new URL(req.url, "http://fixture");
    const scenario = req.headers["x-fixture-scenario"] ?? "default";
    const store = storeFor(scenario);
    const body = await readBody(req);
    log.push({ scenario, method: req.method, path: url.pathname, body });
    const failure = control.failNext;
    if (failure && failure.method === req.method && failure.match.test(url.pathname)) {
      control.failNext = null;
      return send(res, failure.status, { error: failure.error });
    }

    if (req.method === "POST" && url.pathname === "/api/script-workflow-columns") {
      const name = String(body?.name ?? "").trim();
      if (!name || name.length > 80 || /^sin\s+estado$/iu.test(name)) return send(res, 400, { error: "El nombre de la columna debe tener entre 1 y 80 caracteres." });
      const created = {
        id: `wf-new-${++sequence}`, name, position: Math.max(0, ...store.columns.map((item) => item.position)) + 100, lifecycle: "active",
        isDefault: false, legacyStatus: null, createdAt: "2026-11-23T10:00:00.000Z", updatedAt: "2026-11-23T10:00:00.000Z",
      };
      store.columns.push(created);
      return send(res, 201, created);
    }

    const columnMatch = /^\/api\/script-workflow-columns\/([^/]+)$/.exec(url.pathname);
    if (columnMatch) {
      const target = store.columns.find((item) => item.id === columnMatch[1]);
      if (req.method === "PATCH") {
        const name = String(body?.name ?? "").trim();
        if (!name || name.length > 80 || /^sin\s+estado$/iu.test(name)) return send(res, 400, { error: "El nombre de la columna debe tener entre 1 y 80 caracteres." });
        if (!target) return send(res, 404, { error: "Columna no encontrada." });
        target.name = name;
        return send(res, 200, target);
      }
      if (req.method === "DELETE") {
        if (control.gate) await control.gate.promise;
        if (!target) return send(res, 404, { error: "Columna no encontrada." });
        // Igual que la FK de PostgreSQL: los guiones se conservan y quedan con workflowColumnId = null; no cambia nada más.
        store.columns = store.columns.filter((item) => item.id !== target.id);
        store.scripts.forEach((script) => { if (script.workflowColumnId === target.id) script.workflowColumnId = null; });
        return send(res, 204);
      }
    }

    if (req.method === "POST" && url.pathname === "/api/scripts") {
      const requested = body?.workflowColumnId;
      const defaultColumn = store.columns.find((item) => item.isDefault) ?? store.columns[0];
      const workflowColumnId = requested === undefined ? defaultColumn?.id ?? null : requested;
      if (!columnExists(store, workflowColumnId)) return send(res, 400, { error: "La columna del guion no esta disponible." });
      const created = {
        id: `new-${++sequence}`, title: "Sin titulo", status: "idea", workflowColumnId, format: null, scheduledAt: null, sourceContentItemId: null,
        targetPlatforms: [], targetConnectionIds: [], creatorKind: "manual", creatorName: null, creatorAgentId: null,
        createdAt: "2026-12-01T00:00:00.000Z", updatedAt: "2026-12-01T00:00:00.000Z",
        document: { blocks: [{ id: `new-${sequence}-block`, type: "paragraph", content: "" }], images: [] },
      };
      store.scripts.unshift(created);
      return send(res, 201, created);
    }

    if (req.method === "POST" && url.pathname === "/api/scripts/bulk") {
      const results = body.ids.map((id) => {
        const target = store.scripts.find((script) => script.id === id);
        if (!target) return { id, outcome: "not_found" };
        if (body.action === "delete") {
          store.scripts = store.scripts.filter((script) => script.id !== id);
          return { id, outcome: "deleted", assetCleanup: "not_needed" };
        }
        if (body.action === "set_workflow_column") {
          if (!columnExists(store, body.workflowColumnId)) return { id, outcome: "failed", code: "invalid_column", message: "La columna del guion no esta disponible." };
          target.workflowColumnId = body.workflowColumnId;
          return { id, outcome: "updated", script: summary(target) };
        }
        return { id, outcome: "failed", code: "unsupported", message: "Acción no implementada en la fixture." };
      });
      return send(res, 200, { results });
    }

    const associationMatch = /^\/api\/content\/([^/]+)\/script-association$/.exec(url.pathname);
    if (associationMatch && req.method === "PUT") {
      const contentItemId = associationMatch[1];
      const current = store.links.get(contentItemId) ?? null;
      if (current !== body?.expectedCurrentScriptId) return send(res, 409, { error: "La asociación cambió. Recargá la página." });
      if (body.scriptId !== null && !store.scripts.some((script) => script.id === body.scriptId)) {
        return send(res, 404, { error: "Guion no encontrado." });
      }
      const changedIds = new Set([current, body.scriptId].filter(Boolean));
      if (body.scriptId) store.links.set(contentItemId, body.scriptId);
      else store.links.delete(contentItemId);
      applyLinksToScripts(store.scripts, store.links);
      return send(res, 200, { scripts: store.scripts.filter((script) => changedIds.has(script.id)) });
    }

    const scriptMatch = /^\/api\/scripts\/([^/]+)$/.exec(url.pathname);
    if (scriptMatch && req.method === "PATCH") {
      if (control.patchGate) await control.patchGate.promise;
      const target = store.scripts.find((script) => script.id === scriptMatch[1]);
      if (!target) return send(res, 404, { error: "Guion no encontrado." });
      if (!body || !Object.keys(body).length) return send(res, 400, { error: "Los cambios del guion no son validos." });
      if ("workflowColumnId" in body && !columnExists(store, body.workflowColumnId)) return send(res, 400, { error: "La columna del guion no esta disponible." });
      Object.assign(target, body);
      return send(res, 200, target);
    }

    return send(res, 404, { error: "No implementado en la fixture." });
  }

  return { reset, storeFor, log, failNext, holdNextColumnDelete, holdScriptPatches, handle };
}

(async () => {
  let browser, server;
  const deadline = setTimeout(() => { console.error("[phase:timeout]"); process.exit(1); }, 240000);
  try {
    console.log("[phase:bundle]");
    const client = await build({ ...shared, entryPoints: [path.join(__dirname, "scripts-list-browser-client.tsx")], platform: "browser", format: "iife", outfile: path.join(__dirname, "client.js") });
    const serverBundle = await build({ ...shared, entryPoints: [path.join(__dirname, "scripts-list-browser-server.tsx")], platform: "node", format: "cjs", outfile: path.join(__dirname, "server.js") });
    const clientJs = client.outputFiles.find((file) => file.path.endsWith(".js")).text;
    const serverModule = { exports: {} };
    new Function("module", "exports", "require", serverBundle.outputFiles[0].text)(serverModule, serverModule.exports, require);
    const backend = createBackend(serverModule);
    const css = await compileCss();
    const pageHtml = (scenario) => {
      const state = backend.storeFor(scenario);
      const ssrHtml = serverModule.exports.renderFixtureHtml(state);
      const stateJson = JSON.stringify(state).replace(/</g, "\\u003c");
      return `<!doctype html><html lang="es" data-theme="light"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style></head><body class="bg-background text-foreground"><div id="app">${ssrHtml}</div><script id="fixture-state" type="application/json">${stateJson}</script><script src="/bundle.js"></script></body></html>`;
    };
    server = http.createServer((req, res) => {
      const url = new URL(req.url, "http://fixture");
      if (url.pathname === "/bundle.js") { res.writeHead(200, { "content-type": "text/javascript" }); res.end(clientJs); }
      else if (url.pathname === "/favicon.ico") { res.writeHead(204); res.end(); }
      else if (url.pathname.startsWith("/api/")) { backend.handle(req, res).catch((error) => { console.error("[fixture-api]", error); res.writeHead(500); res.end(); }); }
      else { res.writeHead(200, { "content-type": "text/html" }); res.end(pageHtml(url.searchParams.get("scenario") ?? "default")); }
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const origin = `http://127.0.0.1:${server.address().port}`;

    console.log("[phase:launch]");
    browser = await chromium.launch({ headless: true });
    const problems = [];
    const track = (page) => {
      page.on("pageerror", (error) => { problems.push(`pageerror: ${error.message}`); console.error("[pageerror]", error.message); });
      page.on("console", (message) => {
        if (message.type() !== "error") return;
        // Las fallas HTTP inyectadas a propósito (500/400 de la fixture) dejan un "Failed to load resource" del navegador: no son errores de la UI.
        if (/^Failed to load resource/.test(message.text()) && (message.location().url ?? "").includes("/api/")) return;
        problems.push(`console.error: ${message.text()}`);
        console.error("[console.error]", message.text());
      });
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
    const open = async (page, scenario = "default") => { await page.goto(scenario === "default" ? origin : `${origin}/?scenario=${scenario}`); await hydrated(page); };
    const tableTitles = (page) => page.evaluate(() => [...document.querySelectorAll("tbody tr")].map((row) => row.querySelector("td:nth-child(2) button").textContent.trim()));
    const tableStates = (page) => page.evaluate(() => [...document.querySelectorAll("tbody tr")].map((row) => row.querySelector("td:nth-child(3)").textContent.trim()));
    // Todo lo que muestra una fila salvo la columna Estado (3.ª celda): debe ser idéntico antes y después de borrar un estado.
    const tableRowsWithoutState = (page) => page.evaluate(() => [...document.querySelectorAll("tbody tr")].map((row) => [...row.querySelectorAll("td")].filter((_, index) => index !== 2).map((cell) => cell.textContent.trim())));
    const kanbanColumns = (page) => page.evaluate(() => Object.fromEntries([...document.querySelectorAll("section")]
      .filter((section) => section.querySelector(":scope > header"))
      .map((section) => [section.querySelector(":scope > header > span").textContent.trim(), [...section.querySelectorAll("button[draggable]")].map((card) => card.querySelector("p").textContent.trim())])));
    const expectTable = (page, expected, label) => until(async () => { const actual = await tableTitles(page); return { ok: JSON.stringify(actual) === JSON.stringify(expected), actual, expected }; }, label);
    // «Sin estado» siempre es la primera columna del tablero, esté vacía o no.
    const expectKanban = (page, expected, label) => until(async () => {
      const actual = await kanbanColumns(page);
      const wanted = { [NO_STATE]: [], ...expected };
      return { ok: JSON.stringify(actual) === JSON.stringify(wanted), actual, expected: wanted };
    }, label);
    const expectStates = (page, expected, label) => until(async () => { const actual = await tableStates(page); return { ok: JSON.stringify(actual) === JSON.stringify(expected), actual, expected }; }, label);
    const footer = (page) => page.locator("footer").innerText();
    const expectFooter = (page, pattern, label) => until(async () => { const actual = await footer(page); return { ok: pattern.test(actual), actual, expected: String(pattern) }; }, label);
    const pressedView = (page) => page.evaluate(() => [...document.querySelectorAll('button[aria-pressed="true"]')].map((button) => button.textContent.trim()).filter((text) => text === "Tabla" || text === "Kanban"));
    const expectView = (page, name, label) => until(async () => { const actual = await pressedView(page); return { ok: actual.length === 1 && actual[0] === name, actual, expected: [name] }; }, label);
    const filterChip = (page, label) => page.locator("section").first().getByRole("button", { name: new RegExp(`^${label}\\b`) });
    const chooseFilter = async (page, label, option) => {
      await filterChip(page, label).click();
      const dialog = page.getByRole("dialog");
      await dialog.getByRole("button", { name: option, exact: true }).click();
      await dialog.waitFor({ state: "detached" });
    };
    const filterOptions = async (page, label) => {
      await filterChip(page, label).click();
      const options = (await page.getByRole("dialog").getByRole("button").allInnerTexts()).map((text) => text.trim());
      await page.keyboard.press("Escape");
      await page.getByRole("dialog").waitFor({ state: "detached" });
      return options;
    };
    const viewKeyWrites = (page) => page.evaluate((key) => window.__setItemCalls.filter(([name]) => name === key), VIEW_KEY);
    const stored = (page) => page.evaluate((key) => window.localStorage.getItem(key), VIEW_KEY);
    const storedHidden = (page) => page.evaluate((key) => JSON.parse(window.localStorage.getItem(key) ?? "[]"), HIDDEN_KEY);
    const requestsMatching = (page, method, pattern) => page.evaluate(([wantedMethod, source]) => window.requests.filter((request) => request.method === wantedMethod && new RegExp(source).test(request.url)), [method, pattern.source]);
    const activeText = (page) => page.evaluate(() => document.activeElement?.textContent?.trim() ?? "");
    const shots = process.env.SCRIPTS_HARNESS_SCREENSHOTS;
    const shot = async (page, name) => { if (shots) { fs.mkdirSync(shots, { recursive: true }); await page.waitForTimeout(300); await page.screenshot({ path: path.join(shots, `${name}.png`) }); } };

    // Gestor de estados (popover) y menús auxiliares.
    const managerTrigger = (page) => page.getByRole("button", { name: "Estados", exact: true });
    const managerPanel = (page) => page.getByRole("dialog", { name: "Configurar estados de los guiones" });
    const openManager = async (page) => { await managerTrigger(page).click(); const panel = managerPanel(page); await panel.waitFor(); return panel; };
    const closeManager = async (page) => { await page.keyboard.press("Escape"); await managerPanel(page).waitFor({ state: "detached" }); };
    const managerNames = (panel) => panel.locator("label").allInnerTexts().then((names) => names.map((name) => name.trim()));
    const deleteDialog = (page) => page.getByRole("alertdialog");
    const kanbanSection = (page, id) => page.locator(`section[data-workflow-state="${id}"]`);
    const dropTargets = (page) => page.evaluate(() => [...document.querySelectorAll("[data-drop-target]")].map((section) => section.getAttribute("data-workflow-state")));
    const cardIn = (page, id, title) => kanbanSection(page, id).locator("button[draggable]", { hasText: title });
    const drawer = (page) => page.getByRole("dialog", { name: "Editor de guion" });
    const openDrawer = async (page, title) => { await page.getByRole("button", { name: title, exact: true }).click(); await drawer(page).waitFor(); };
    const closeDrawer = async (page) => { await page.keyboard.press("Escape"); await drawer(page).waitFor({ state: "detached" }); };
    // El selector Estado del panel es un Select de Radix (no nativo): trigger `combobox` + lista `listbox` con items `option`.
    const stateTrigger = (page) => drawer(page).getByRole("combobox", { name: "Estado", exact: true });
    const stateListbox = (page) => page.getByRole("listbox");
    const openStateMenu = async (page) => { await stateTrigger(page).click(); const listbox = stateListbox(page); await listbox.waitFor(); return listbox; };
    const closeStateMenu = async (page) => { await page.keyboard.press("Escape"); await stateListbox(page).waitFor({ state: "detached" }); };
    const listedStates = async (listbox) => (await listbox.getByRole("option").allInnerTexts()).map((text) => text.trim());
    // Con el menú abierto: nombre de la opción marcada (Radix la marca con data-state="checked").
    const checkedState = async (listbox) => (await listbox.locator('[role="option"][data-state="checked"]').allInnerTexts()).map((text) => text.trim());
    const chooseState = async (page, name) => { const listbox = await openStateMenu(page); await listbox.getByRole("option", { name, exact: true }).click(); await listbox.waitFor({ state: "detached" }); };
    const shownState = async (page) => (await stateTrigger(page).innerText()).trim();
    // Abre el menú, devuelve opciones y marcada, y lo cierra con Escape (que además prueba que Escape solo cierra la lista).
    const inspectStateMenu = async (page) => {
      const listbox = await openStateMenu(page);
      const result = { options: await listedStates(listbox), checked: await checkedState(listbox) };
      await closeStateMenu(page);
      return result;
    };
    // Las piezas vinculadas viven en una lista con acción de desvincular; las libres, en checkboxes.
    const linkedPieces = (page) => drawer(page).getByRole("list", { name: "Piezas vinculadas" });
    const pieceCheckbox = (page, title) => drawer(page).getByRole("checkbox", { name: new RegExp(title) });
    const bulkMenuOptions = async (page) => {
      await page.locator("footer").getByRole("button", { name: "Estado", exact: true }).click();
      const options = (await page.getByRole("dialog").getByRole("button").allInnerTexts()).map((text) => text.trim());
      return options;
    };
    const scriptsOf = (scenario) => backend.storeFor(scenario).scripts;

    if (process.env.SCRIPTS_HARNESS_ONLY_STATES !== "1") {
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
    assert.equal(await managerTrigger(page).count(), 1, "el gestor de estados está disponible también en Tabla");
    await page.locator("section").first().getByRole("button", { name: /^Red social/ }).click();
    const options = await page.getByRole("dialog").getByRole("button").allInnerTexts();
    assert.deepEqual(options.map((text) => text.trim()), ["Todas", "Instagram", "TikTok", "YouTube", "Sin red"]);
    assert.equal(await page.getByRole("dialog").getByRole("button", { name: "Todas", exact: true }).getAttribute("aria-pressed"), "true");
    await shot(page, "table-red-social-open");
    await page.keyboard.press("Escape");
    await page.getByRole("dialog").waitFor({ state: "detached" });
    assert.deepEqual(await filterOptions(page, "Estado"), ["Todas", NO_STATE, "Ideas", "Listo", "Publicado"], "el filtro Estado ofrece «Sin estado» y solo los nombres configurados");

    console.log("[phase:filter-table]");
    await chooseFilter(page, "Red social", "Instagram");
    await expectTable(page, ["Reel de lanzamiento", "Idea multired"], "Instagram incluye multired");
    await expectFooter(page, /^2 guiones en vista/, "contador Instagram");
    await chooseFilter(page, "Red social", "TikTok");
    await expectTable(page, ["Idea multired", "Baile corto"], "TikTok incluye multired");
    await chooseFilter(page, "Red social", "YouTube");
    await expectTable(page, ["Tutorial largo"], "YouTube");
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
    await chooseFilter(page, "Estado", NO_STATE);
    await expectTable(page, [], "ningún guion de la fixture está sin estado");
    await chooseFilter(page, "Estado", "Todas");
    await expectTable(page, ALL, "Todas vuelve a mostrar todo");

    console.log("[phase:filter-kanban]");
    await page.getByRole("button", { name: "Kanban" }).click();
    await expectView(page, "Kanban", "cambio a Kanban");
    assert.deepEqual(await viewKeyWrites(page), [[VIEW_KEY, "kanban"]], "elegir Kanban guarda la preferencia");
    assert.equal(await stored(page), "kanban");
    await expectKanban(page, { Ideas: ["Baile corto", "Tutorial largo", "Sin destino"], Listo: ["Reel de lanzamiento", "Idea multired"], Publicado: [] }, "Kanban sin filtros");
    assert.equal(await kanbanSection(page, "none").getByRole("button", { name: /Ocultar columna/ }).count(), 0, "«Sin estado» no se puede ocultar");
    await chooseFilter(page, "Red social", "Instagram");
    await expectKanban(page, { Ideas: [], Listo: ["Reel de lanzamiento", "Idea multired"], Publicado: [] }, "Kanban Instagram");
    await chooseFilter(page, "Red social", "YouTube");
    await expectKanban(page, { Ideas: ["Tutorial largo"], Listo: [], Publicado: [] }, "Kanban YouTube");
    await chooseFilter(page, "Red social", "Instagram");
    await page.getByPlaceholder("Buscar guiones").fill("multired");
    await expectKanban(page, { Ideas: [], Listo: ["Idea multired"], Publicado: [] }, "Kanban Instagram + búsqueda");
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
    await expectKanban(page, { Ideas: ["Baile corto", "Tutorial largo", "Sin destino"], Listo: ["Reel de lanzamiento", "Idea multired"], Publicado: [] }, "contenido Kanban tras recargar");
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
    assert.deepEqual(remount, { away: false, insertedTable: false, insertedKanban: true, cards: 5 }, "al reabrir Guiones nunca se monta la tabla: el primer render ya es Kanban");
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
    await expectTable(page, ["Reel de lanzamiento", "Baile corto", "Tutorial largo", "Sin destino"], "el guion oculto seleccionado sigue existiendo");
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
    backend.reset("default");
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
    await expectKanban(blockedPage, { Ideas: ["Baile corto", "Tutorial largo", "Sin destino"], Publicado: [] }, "ocultar columna con storage bloqueado");
    await blocked.close();
    }

    // ─── Estados de los guiones: crear / renombrar / borrar desde Guiones ───────────────────────────────────────────
    const wfContext = await countingContext();
    const wf = await newPage(wfContext);

    console.log("[phase:states-initial]");
    backend.reset("workflow");
    await open(wf, "workflow");
    assert.deepEqual(await wf.evaluate(() => window.recoverableErrors), [], "sin errores de hidratación (escenario con 10 guiones)");
    await expectTable(wf, TEN, "10 guiones simulados");
    await expectStates(wf, Array(10).fill("Ideas"), "los 10 guiones están en un solo estado");
    await expectFooter(wf, /^10 guiones en vista/, "contador inicial");
    const rowsBefore = await tableRowsWithoutState(wf);
    const serverScriptsBefore = JSON.parse(JSON.stringify(scriptsOf("workflow")));

    console.log("[phase:states-manager]");
    let panel = await openManager(wf);
    assert.deepEqual(await managerNames(panel), ["Ideas", "Listo", "Publicado"], "el gestor lista las columnas configuradas");
    const fixedRow = panel.locator("[data-fixed-state]");
    assert.equal(await fixedRow.count(), 1);
    assert.match(await fixedRow.innerText(), /Sin estado/);
    assert.equal(await fixedRow.locator("button, input").count(), 0, "«Sin estado» es una fila fija: sin renombrar, eliminar ni ocultar");
    assert.equal(await panel.getByRole("button", { name: /Sin estado/ }).count(), 0, "no hay acciones sobre «Sin estado»");
    for (const name of ["Ideas", "Listo", "Publicado"]) {
      assert.equal(await panel.getByRole("button", { name: `Renombrar ${name}` }).count(), 1);
      assert.equal(await panel.getByRole("button", { name: `Eliminar ${name}` }).count(), 1);
    }
    await shot(wf, "states-manager-table");

    console.log("[phase:states-create]");
    await panel.getByLabel("Nombre del nuevo estado").fill("  sin   ESTADO ");
    await panel.getByRole("button", { name: "Crear estado" }).click();
    assert.match(await panel.getByRole("alert").innerText(), /reservado/, "«Sin estado» está reservado");
    assert.equal((await requestsMatching(wf, "POST", /\/api\/script-workflow-columns$/)).length, 0, "un nombre reservado no llega al servidor");
    backend.failNext("POST", /\/api\/script-workflow-columns$/, 500, "No se pudo crear el estado (simulado).");
    await panel.getByLabel("Nombre del nuevo estado").fill("Revisión");
    await panel.getByRole("button", { name: "Crear estado" }).click();
    await until(async () => { const actual = await panel.getByRole("alert").allInnerTexts(); return { ok: actual.some((text) => text.includes("(simulado)")), actual, expected: "(simulado)" }; }, "falla de creación visible");
    assert.deepEqual(await managerNames(panel), ["Ideas", "Listo", "Publicado"], "una creación fallida no agrega columnas");
    assert.equal(await panel.getByLabel("Nombre del nuevo estado").inputValue(), "Revisión", "el nombre escrito se conserva para reintentar");
    await panel.getByRole("button", { name: "Crear estado" }).click();
    await until(async () => { const actual = await managerNames(panel); return { ok: actual.includes("Revisión"), actual, expected: "incluye Revisión" }; }, "estado creado");
    assert.deepEqual(await managerNames(panel), ["Ideas", "Listo", "Publicado", "Revisión"]);
    assert.equal(await panel.getByLabel("Nombre del nuevo estado").inputValue(), "", "al crear se limpia el campo");
    const created = await requestsMatching(wf, "POST", /\/api\/script-workflow-columns$/);
    assert.deepEqual(created.map((request) => request.body), [{ name: "Revisión" }, { name: "Revisión" }], "falló una vez y se reintentó");
    await closeManager(wf);
    assert.deepEqual(await filterOptions(wf, "Estado"), ["Todas", NO_STATE, "Ideas", "Listo", "Publicado", "Revisión"], "el estado nuevo aparece en el filtro");

    console.log("[phase:states-rename]");
    panel = await openManager(wf);
    await panel.getByRole("button", { name: "Renombrar Revisión" }).click();
    await panel.getByLabel("Nuevo nombre para Revisión").fill("En revisión");
    await wf.keyboard.press("Escape");
    assert.equal(await managerPanel(wf).count(), 1, "Escape cancela el renombrado sin cerrar el panel");
    assert.equal(await panel.getByLabel("Nuevo nombre para Revisión").count(), 0);
    assert.deepEqual(await managerNames(panel), ["Ideas", "Listo", "Publicado", "Revisión"], "cancelar no cambia el nombre");
    assert.equal((await requestsMatching(wf, "PATCH", /\/api\/script-workflow-columns\//)).length, 0);
    await panel.getByRole("button", { name: "Renombrar Revisión" }).click();
    await panel.getByLabel("Nuevo nombre para Revisión").fill("sin estado");
    await wf.keyboard.press("Enter");
    assert.match(await panel.getByRole("alert").innerText(), /reservado/);
    backend.failNext("PATCH", /\/api\/script-workflow-columns\//, 500, "No se pudo renombrar el estado (simulado).");
    await panel.getByLabel("Nuevo nombre para Revisión").fill("En revisión");
    await wf.keyboard.press("Enter");
    await until(async () => { const actual = await panel.getByRole("alert").allInnerTexts(); return { ok: actual.some((text) => text.includes("(simulado)")), actual, expected: "(simulado)" }; }, "falla de renombrado visible");
    // La fila sigue en edición (muestra el input, no el label): conserva lo escrito y el nombre guardado no cambió.
    assert.deepEqual(await managerNames(panel), ["Ideas", "Listo", "Publicado"], "la fila en edición no se cuenta como label");
    assert.equal(await panel.getByLabel("Nuevo nombre para Revisión").inputValue(), "En revisión", "un renombrado fallido conserva lo escrito para reintentar");
    assert.equal(backend.storeFor("workflow").columns.find((column) => column.id.startsWith("wf-new-")).name, "Revisión", "el servidor conserva el nombre anterior");
    await wf.keyboard.press("Enter");
    await until(async () => { const actual = await managerNames(panel); return { ok: actual.includes("En revisión"), actual, expected: "incluye En revisión" }; }, "estado renombrado");
    const renamed = await requestsMatching(wf, "PATCH", /\/api\/script-workflow-columns\//);
    assert.equal(renamed.at(-1).body.name, "En revisión");
    await closeManager(wf);
    assert.deepEqual(await filterOptions(wf, "Estado"), ["Todas", NO_STATE, "Ideas", "Listo", "Publicado", "En revisión"], "el filtro usa el nombre actual");
    const newColumnId = backend.storeFor("workflow").columns.find((column) => column.name === "En revisión").id;

    console.log("[phase:states-selectors]");
    await wf.getByRole("checkbox", { name: "Seleccionar Guion 01" }).check();
    assert.deepEqual(await bulkMenuOptions(wf), [NO_STATE, "Ideas", "Listo", "Publicado", "En revisión"], "el menú masivo ofrece «Sin estado» y los nombres configurados");
    await wf.keyboard.press("Escape");
    await wf.getByRole("dialog").waitFor({ state: "detached" });
    await wf.getByRole("button", { name: "Limpiar selección" }).click();
    await openDrawer(wf, "Guion 01");
    const drawerStates = await inspectStateMenu(wf);
    assert.deepEqual(drawerStates.options, [NO_STATE, "Ideas", "Listo", "Publicado", "En revisión"], "el panel del guion usa las mismas opciones");
    assert.deepEqual(drawerStates.checked, ["Ideas"], "el panel marca el estado actual del guion");
    assert.equal(await shownState(wf), "Ideas");
    assert.equal(await drawer(wf).isVisible(), true, "Escape con el menú abierto cierra solo la lista");
    await closeDrawer(wf);
    await openDrawer(wf, "Guion 03");
    assert.match(await linkedPieces(wf).innerText(), /Pieza publicada de prueba/, "la pieza vinculada se lista con su título");
    assert.match(await linkedPieces(wf).innerText(), /Sin detalle en el catálogo · post-missing/, "un vínculo fuera del catálogo se muestra con un fallback");
    assert.equal(await drawer(wf).getByRole("button", { name: "Desvincular Pieza fuera del catálogo" }).count(), 1, "el vínculo sin detalle sigue siendo desvinculable");
    assert.equal(await pieceCheckbox(wf, "Pieza libre").count(), 1, "una pieza libre puede agregarse por selección");
    assert.equal(await pieceCheckbox(wf, "Pieza de otro guion").count(), 0, "una pieza de otro guion no se ofrece en silencio");
    await closeDrawer(wf);
    assert.equal((await requestsMatching(wf, "PATCH", /\/api\/scripts\//)).length, 0, "abrir y cerrar un guion sin cambios no guarda nada");

    console.log("[phase:states-kanban-hidden]");
    await chooseFilter(wf, "Estado", "Ideas");
    await expectTable(wf, TEN, "filtro Ideas muestra los 10");
    await wf.getByRole("button", { name: "Kanban" }).click();
    await expectView(wf, "Kanban", "Kanban para borrar");
    await expectKanban(wf, { Ideas: TEN, Listo: [], Publicado: [], "En revisión": [] }, "Kanban con los 10 en Ideas");
    assert.equal(await kanbanSection(wf, "none").getByRole("button", { name: /Ocultar columna/ }).count(), 0);
    for (const name of ["Publicado", "En revisión", "Ideas"]) await wf.getByRole("button", { name: `Ocultar columna ${name}` }).click();
    assert.deepEqual((await storedHidden(wf)).sort(), ["wf-done", "wf-ideas", newColumnId].sort());
    await wf.getByRole("button", { name: /^Mostrar 3 columnas/ }).click();
    assert.deepEqual((await wf.getByRole("dialog").getByRole("button").allInnerTexts()).map((text) => text.trim()), ["Ideas", "Publicado", "En revisión"], "las ocultas se listan con el nombre configurado actual");
    await wf.keyboard.press("Escape");
    await wf.getByRole("dialog").waitFor({ state: "detached" });
    await expectKanban(wf, { Listo: [] }, "solo quedan «Sin estado» y Listo");

    console.log("[phase:states-delete-cancel]");
    await shot(wf, "kanban-before-delete");
    panel = await openManager(wf);
    await panel.getByRole("button", { name: "Eliminar Ideas" }).click();
    const alertDialog = deleteDialog(wf);
    await alertDialog.waitFor();
    await managerPanel(wf).waitFor({ state: "detached" });
    const dialogText = await alertDialog.innerText();
    assert.match(dialogText, /¿Eliminar el estado «Ideas»\?/);
    assert.ok(dialogText.includes(KEEPS_SCRIPTS), `el diálogo dice que los guiones no se borran y pasan a «Sin estado»: ${dialogText}`);
    assert.match(dialogText, /Ahora hay 10 guiones en «Ideas»/);
    await until(async () => { const actual = await activeText(wf); return { ok: actual === "Cancelar", actual, expected: "Cancelar" }; }, "el foco inicial va a la acción segura");
    assert.equal((await requestsMatching(wf, "DELETE", /script-workflow-columns/)).length, 0, "abrir el diálogo no borra nada");
    await shot(wf, "delete-dialog");
    await wf.keyboard.press("Escape");
    await alertDialog.waitFor({ state: "detached" });
    await until(async () => { const actual = await activeText(wf); return { ok: actual === "Estados", actual, expected: "Estados" }; }, "Escape devuelve el foco al gestor");
    assert.equal((await requestsMatching(wf, "DELETE", /script-workflow-columns/)).length, 0, "Escape no borra");
    panel = await openManager(wf);
    assert.deepEqual(await managerNames(panel), ["Ideas", "Listo", "Publicado", "En revisión"], "tras Escape siguen todas las columnas");
    await panel.getByRole("button", { name: "Eliminar Ideas" }).click();
    await alertDialog.waitFor();
    await alertDialog.getByRole("button", { name: "Cancelar" }).click();
    await alertDialog.waitFor({ state: "detached" });
    assert.equal((await requestsMatching(wf, "DELETE", /script-workflow-columns/)).length, 0, "Cancelar no borra");
    assert.equal(backend.storeFor("workflow").columns.length, 4, "el servidor conserva las 4 columnas");

    console.log("[phase:states-delete-failure-pending]");
    panel = await openManager(wf);
    await panel.getByRole("button", { name: "Eliminar Ideas" }).click();
    await alertDialog.waitFor();
    backend.failNext("DELETE", /\/api\/script-workflow-columns\//, 500, "No se pudo eliminar el estado (simulado).");
    await alertDialog.getByRole("button", { name: "Eliminar estado" }).click();
    await until(async () => { const actual = await alertDialog.getByRole("alert").allInnerTexts(); return { ok: actual.some((text) => text.includes("(simulado)")), actual, expected: "(simulado)" }; }, "la falla se muestra dentro del diálogo");
    assert.equal(await alertDialog.count(), 1, "una falla deja el diálogo abierto");
    assert.equal(await alertDialog.getByRole("button", { name: "Reintentar" }).count(), 1, "se puede reintentar");
    assert.equal(await alertDialog.getByRole("button", { name: "Cancelar" }).isDisabled(), false);
    assert.equal(backend.storeFor("workflow").columns.length, 4, "tras la falla el servidor sigue con las 4 columnas");
    assert.ok(scriptsOf("workflow").every((script) => script.workflowColumnId === "wf-ideas"), "tras la falla ningún guion cambió de estado");
    const releaseDelete = backend.holdNextColumnDelete();
    await alertDialog.getByRole("button", { name: "Reintentar" }).click();
    await alertDialog.getByRole("button", { name: "Eliminando…" }).waitFor();
    assert.equal(await alertDialog.getByRole("button", { name: "Cancelar" }).isDisabled(), true, "mientras borra no se puede cancelar");
    assert.equal(await alertDialog.getAttribute("aria-busy"), "true");
    await wf.keyboard.press("Escape");
    assert.equal(await alertDialog.count(), 1, "Escape no cierra mientras hay una petición en curso");
    assert.equal(await wf.locator("button", { hasText: "Nuevo guion" }).isDisabled(), true, "no se puede crear un guion durante el borrado");
    await alertDialog.getByRole("button", { name: "Eliminando…" }).dispatchEvent("click");
    assert.equal((await requestsMatching(wf, "DELETE", /script-workflow-columns/)).length, 2, "un segundo clic durante el borrado no envía otra petición");
    assert.equal(backend.storeFor("workflow").columns.length, 4, "mientras la petición está en curso el cliente y el servidor no cambian");
    assert.deepEqual(await kanbanColumns(wf), { [NO_STATE]: [], Listo: [] }, "el tablero local tampoco cambia hasta la respuesta 204");

    console.log("[phase:states-delete-success]");
    releaseDelete();
    await alertDialog.waitFor({ state: "detached" });
    await until(async () => { const actual = await activeText(wf); return { ok: actual === "Estados", actual, expected: "Estados" }; }, "tras borrar el foco vuelve al gestor");
    const deletes = await requestsMatching(wf, "DELETE", /script-workflow-columns/);
    assert.equal(deletes.length, 2);
    assert.ok(deletes.every((request) => request.url === "/api/script-workflow-columns/wf-ideas"));
    await expectKanban(wf, { [NO_STATE]: TEN, Listo: [] }, "los 10 guiones pasan a «Sin estado» en el tablero");
    await shot(wf, "kanban-after-delete");
    assert.match(await wf.getByRole("status").first().innerText(), /Estado «Ideas» eliminado\. 10 guiones pasaron a «Sin estado»\./);
    assert.match(await filterChip(wf, "Estado").innerText(), /Todas/, "el filtro que apuntaba al estado borrado vuelve a «Todas»");
    assert.deepEqual((await storedHidden(wf)).sort(), ["wf-done", newColumnId].sort(), "las ocultas guardadas no conservan el id borrado");
    await wf.getByRole("button", { name: /^Mostrar 2 columnas/ }).click();
    assert.deepEqual((await wf.getByRole("dialog").getByRole("button").allInnerTexts()).map((text) => text.trim()), ["Publicado", "En revisión"]);
    await wf.keyboard.press("Escape");
    await wf.getByRole("dialog").waitFor({ state: "detached" });
    panel = await openManager(wf);
    assert.deepEqual(await managerNames(panel), ["Listo", "Publicado", "En revisión"], "el estado borrado desaparece del gestor");
    assert.equal(await panel.locator("[data-fixed-state]").count(), 1, "«Sin estado» sigue como fila fija");
    await closeManager(wf);
    assert.deepEqual(await filterOptions(wf, "Estado"), ["Todas", NO_STATE, "Listo", "Publicado", "En revisión"], "los selectores ya no ofrecen el estado borrado");
    const serverAfter = backend.storeFor("workflow");
    assert.deepEqual(serverAfter.scripts.map((script) => script.workflowColumnId), Array(10).fill(null), "el servidor deja los 10 guiones en null");
    assert.deepEqual(serverAfter.scripts, serverScriptsBefore.map((script) => ({ ...script, workflowColumnId: null })), "el borrado no tocó texto, asociación, fechas ni nada más que el estado");
    assert.equal(backend.log.filter((entry) => entry.method === "DELETE" && entry.path.startsWith("/api/scripts")).length, 0, "ningún guion se borró");
    await wf.getByRole("button", { name: "Tabla" }).click();
    await expectView(wf, "Tabla", "Tabla tras borrar");
    await expectTable(wf, TEN, "los 10 guiones siguen en la tabla");
    await expectStates(wf, Array(10).fill(NO_STATE), "pill «Sin estado» en la tabla");
    assert.deepEqual(await tableRowsWithoutState(wf), rowsBefore, "el cliente conserva título, formato, cuentas, autor y fechas de cada fila");
    await chooseFilter(wf, "Estado", NO_STATE);
    await expectTable(wf, TEN, "el filtro «Sin estado» los muestra");
    await expectFooter(wf, /^10 guiones en vista/, "contador con «Sin estado»");
    await chooseFilter(wf, "Estado", "Todas");
    await openDrawer(wf, "Guion 03");
    assert.equal(await shownState(wf), NO_STATE, "el panel del guion muestra «Sin estado»");
    const afterDeleteStates = await inspectStateMenu(wf);
    assert.deepEqual(afterDeleteStates.checked, [NO_STATE]);
    assert.deepEqual(afterDeleteStates.options, [NO_STATE, "Listo", "Publicado", "En revisión"]);
    assert.match(await linkedPieces(wf).innerText(), /Pieza publicada de prueba/, "la asociación a la pieza se conserva en el cliente");
    await shot(wf, "drawer-content-links");

    // Vínculos múltiples: agregar no reemplaza hermanos y quitar afecta solo la pieza elegida.
    await pieceCheckbox(wf, "Pieza libre").check();
    await drawer(wf).getByRole("button", { name: "Agregar 1 pieza" }).click();
    await until(async () => {
      const ids = scriptsOf("workflow").find((script) => script.id === "g03").sourceContentItemIds;
      return { ok: ids.includes("post-2") && ids.includes("post-1") && ids.includes("post-missing"), actual: ids, expected: "post-1, post-missing y post-2" };
    }, "el guion recibe la segunda pieza sin perder las hermanas");
    await until(async () => {
      const text = await linkedPieces(wf).innerText();
      return { ok: /Pieza libre/.test(text), actual: text, expected: "Pieza libre" };
    }, "la pieza agregada aparece en la lista vinculada");
    assert.equal(await pieceCheckbox(wf, "Pieza libre").count(), 0, "la pieza agregada deja de ofrecerse como libre");
    const addAssociation = (await requestsMatching(wf, "PUT", /\/api\/content\/post-2\/script-association$/)).at(-1);
    assert.deepEqual(addAssociation.body, { scriptId: "g03", expectedCurrentScriptId: null }, "agregar desde Guiones espera que la pieza esté libre");

    // Evidencia de recarga: el servidor fake conserva la pieza agregada junto a las hermanas.
    await open(wf, "workflow");
    await openDrawer(wf, "Guion 03");
    assert.deepEqual(scriptsOf("workflow").find((script) => script.id === "g03").sourceContentItemIds, ["post-1", "post-missing", "post-2"]);
    const afterAddReload = await linkedPieces(wf).innerText();
    assert.match(afterAddReload, /Pieza publicada de prueba/);
    assert.match(afterAddReload, /Sin detalle en el catálogo · post-missing/);
    assert.match(afterAddReload, /Pieza libre/);

    await drawer(wf).getByRole("button", { name: "Desvincular Pieza libre" }).click();
    await until(async () => {
      const ids = scriptsOf("workflow").find((script) => script.id === "g03").sourceContentItemIds;
      return { ok: !ids.includes("post-2") && ids.includes("post-1") && ids.includes("post-missing"), actual: ids, expected: "post-1 y post-missing" };
    }, "quitar una pieza conserva las demás");
    await until(async () => {
      const text = await linkedPieces(wf).innerText();
      return { ok: !/Pieza libre/.test(text), actual: text, expected: "sin Pieza libre" };
    }, "la pieza desvinculada sale de la lista vinculada");
    assert.equal(await pieceCheckbox(wf, "Pieza libre").count(), 1, "la pieza vuelve a quedar disponible");
    const removeAssociation = (await requestsMatching(wf, "PUT", /\/api\/content\/post-2\/script-association$/)).at(-1);
    assert.deepEqual(removeAssociation.body, { scriptId: null, expectedCurrentScriptId: "g03" }, "quitar exige que el vínculo siga siendo este guion");

    // Tras recargar, la pieza quitada no vuelve y las hermanas siguen vinculadas.
    await open(wf, "workflow");
    await openDrawer(wf, "Guion 03");
    assert.deepEqual(scriptsOf("workflow").find((script) => script.id === "g03").sourceContentItemIds, ["post-1", "post-missing"]);
    const afterRemoveReload = await linkedPieces(wf).innerText();
    assert.doesNotMatch(afterRemoveReload, /Pieza libre/);
    assert.match(afterRemoveReload, /Pieza publicada de prueba/);
    assert.match(afterRemoveReload, /Sin detalle en el catálogo · post-missing/);

    await closeDrawer(wf);
    assert.equal((await requestsMatching(wf, "PATCH", /\/api\/scripts\//)).length, 0, "el cliente no guardó guiones por su cuenta al borrar el estado");

    console.log("[phase:states-reassign-persist]");
    await wf.getByRole("button", { name: "Kanban" }).click();
    await expectView(wf, "Kanban", "Kanban para reasignar");
    // Se apunta a un punto del destino que ya está en pantalla: si Playwright tuviera que desplazar la página entre el mousedown y el
    // dragstart (la columna ocupa todo el alto), Chromium resolvería la fuente del arrastre en la posición ya desplazada y movería otro guion.
    await cardIn(wf, "none", "Guion 01").dragTo(kanbanSection(wf, "wf-ready"), { targetPosition: { x: 120, y: 120 } });
    await expectKanban(wf, { [NO_STATE]: TEN.slice(1), Listo: ["Guion 01"] }, "arrastre a Listo");
    const move1 = await requestsMatching(wf, "PATCH", /\/api\/scripts\/g01$/);
    assert.equal(move1.length, 1);
    assert.deepEqual(move1[0].body, { workflowColumnId: "wf-ready" }, "el arrastre envía solo el estado");
    assert.equal(scriptsOf("workflow").find((script) => script.id === "g01").workflowColumnId, "wf-ready");
    assert.equal(scriptsOf("workflow").find((script) => script.id === "g01").document.blocks[0].content, "Texto original del guion 01", "el arrastre no pisa el texto");
    await open(wf, "workflow");
    await expectView(wf, "Kanban", "Kanban tras recargar");
    await expectKanban(wf, { [NO_STATE]: TEN.slice(1), Listo: ["Guion 01"] }, "la reasignación persiste tras recargar");

    // Arrastre con el mouse: el hover sobre «Sin estado» (columnId null) no se confunde con «sin hover».
    const source = cardIn(wf, "wf-ready", "Guion 01");
    const sourceBox = await source.boundingBox();
    await wf.mouse.move(sourceBox.x + sourceBox.width / 2, sourceBox.y + sourceBox.height / 2);
    await wf.mouse.down();
    await wf.mouse.move(sourceBox.x + sourceBox.width / 2 + 6, sourceBox.y + sourceBox.height / 2 + 6, { steps: 4 });
    await until(async () => { const actual = await dropTargets(wf); return { ok: JSON.stringify(actual) === JSON.stringify(["wf-ready"]), actual, expected: ["wf-ready"] }; }, "al arrastrar solo resalta la columna sobre la que está");
    const noneBox = await kanbanSection(wf, "none").boundingBox();
    await wf.mouse.move(noneBox.x + noneBox.width / 2, noneBox.y + 120, { steps: 8 });
    await until(async () => { const actual = await dropTargets(wf); return { ok: JSON.stringify(actual) === JSON.stringify(["none"]), actual, expected: ["none"] }; }, "«Sin estado» se resalta como destino");
    await wf.mouse.up();
    await expectKanban(wf, { [NO_STATE]: TEN, Listo: [] }, "arrastre de Listo a «Sin estado»");
    assert.deepEqual(await dropTargets(wf), [], "al soltar no queda ningún destino resaltado");
    const move2 = await requestsMatching(wf, "PATCH", /\/api\/scripts\/g01$/);
    assert.deepEqual(move2.at(-1).body, { workflowColumnId: null }, "mover a «Sin estado» envía null y solo el estado");
    assert.equal(scriptsOf("workflow").find((script) => script.id === "g01").workflowColumnId, null);
    await open(wf, "workflow");
    await expectKanban(wf, { [NO_STATE]: TEN, Listo: [] }, "«Sin estado» persiste tras recargar");

    // Tabla: acción masiva hacia un estado y de vuelta a «Sin estado».
    await wf.getByRole("button", { name: "Tabla" }).click();
    await wf.getByRole("checkbox", { name: "Seleccionar Guion 04" }).check();
    await wf.getByRole("checkbox", { name: "Seleccionar Guion 05" }).check();
    await wf.locator("footer").getByRole("button", { name: "Estado", exact: true }).click();
    await wf.getByRole("dialog").getByRole("button", { name: "Publicado", exact: true }).click();
    await until(async () => { const actual = await tableStates(wf); return { ok: actual[3] === "Publicado" && actual[4] === "Publicado", actual, expected: "Guion 04/05 Publicado" }; }, "bulk a Publicado");
    const bulkSet = await requestsMatching(wf, "POST", /\/api\/scripts\/bulk$/);
    assert.deepEqual({ ...bulkSet.at(-1).body, ids: [...bulkSet.at(-1).body.ids].sort() }, { action: "set_workflow_column", ids: ["g04", "g05"], workflowColumnId: "wf-done" });
    await open(wf, "workflow");
    await expectStates(wf, TEN.map((_, index) => (index === 3 || index === 4 ? "Publicado" : NO_STATE)), "el bulk persiste tras recargar");
    await wf.getByRole("checkbox", { name: "Seleccionar Guion 04" }).check();
    await wf.getByRole("checkbox", { name: "Seleccionar Guion 05" }).check();
    await wf.locator("footer").getByRole("button", { name: "Estado", exact: true }).click();
    await wf.getByRole("dialog").getByRole("button", { name: NO_STATE, exact: true }).click();
    await expectStates(wf, Array(10).fill(NO_STATE), "bulk de vuelta a «Sin estado»");
    const bulkNull = await requestsMatching(wf, "POST", /\/api\/scripts\/bulk$/);
    assert.equal(bulkNull.at(-1).body.workflowColumnId, null, "el bulk a «Sin estado» envía null");
    assert.ok(scriptsOf("workflow").every((script) => script.workflowColumnId === null));

    // Panel del guion: cambiar a un estado y volver a «Sin estado» guarda lo elegido.
    await openDrawer(wf, "Guion 06");
    await chooseState(wf, "Listo");
    await until(async () => { const actual = scriptsOf("workflow").find((script) => script.id === "g06").workflowColumnId; return { ok: actual === "wf-ready", actual, expected: "wf-ready" }; }, "el panel guarda Listo");
    await chooseState(wf, NO_STATE);
    await until(async () => { const actual = scriptsOf("workflow").find((script) => script.id === "g06").workflowColumnId; return { ok: actual === null, actual, expected: null }; }, "el panel guarda «Sin estado» (null)");
    await closeDrawer(wf);
    await open(wf, "workflow");
    await expectStates(wf, Array(10).fill(NO_STATE), "el panel persiste tras recargar");
    assert.deepEqual(await wf.evaluate(() => window.recoverableErrors), []);

    console.log("[phase:states-select-ui]");
    // El Estado del panel es el Select del sistema (Radix): ni nativo, ni detrás del drawer, ni cierra/guarda el drawer con Escape.
    const STATE_SENTINEL = "__no-workflow-state__";
    const patchesTo = (scriptId) => requestsMatching(wf, "PATCH", new RegExp(`/api/scripts/${scriptId}$`));
    await open(wf, "workflow");
    await openDrawer(wf, "Guion 08");
    assert.equal(await drawer(wf).locator("label", { hasText: /^Estado$/ }).count(), 1, "la etiqueta visible «Estado» se mantiene");
    assert.equal(await drawer(wf).locator('[data-slot="select-trigger"]').count(), 1, "el Estado usa el SelectTrigger del sistema");
    assert.equal(await drawer(wf).locator('select[aria-label="Estado"]').count(), 0, "ya no hay un select nativo de Estado");
    assert.equal(await drawer(wf).locator("select").count(), 1, "solo «Creado por» sigue siendo un select nativo");
    assert.equal(await wf.getByRole("combobox", { name: "Estado", exact: true }).count(), 1, "nombre accesible «Estado»");
    assert.equal(await shownState(wf), NO_STATE);

    // Apilado: la lista queda por encima del drawer (z-60) y es clicable; no hay desborde horizontal.
    let listbox = await openStateMenu(wf);
    const stacking = await listbox.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + Math.min(rect.height / 2, 40));
      return { inside: Boolean(hit && hit.closest('[role="listbox"]')), left: rect.left, right: rect.right, innerWidth: window.innerWidth, pageOverflow: document.documentElement.scrollWidth > window.innerWidth };
    });
    assert.equal(stacking.inside, true, "la lista está por encima del drawer y recibe los clics");
    assert.ok(stacking.left >= 0 && stacking.right <= stacking.innerWidth && !stacking.pageOverflow, `la lista cabe en el viewport: ${JSON.stringify(stacking)}`);
    await shot(wf, "estado-select-open");

    // Escape: cierra solo la lista, devuelve el foco al trigger y no guarda ni cierra el drawer; el siguiente Escape sí cierra el drawer.
    const patchesBeforeEscape = (await patchesTo("g08")).length;
    await wf.keyboard.press("Escape");
    await listbox.waitFor({ state: "detached" });
    assert.equal(await drawer(wf).isVisible(), true, "Escape con la lista abierta no cierra el drawer");
    await until(async () => { const actual = await wf.evaluate(() => ({ role: document.activeElement?.getAttribute("role"), slot: document.activeElement?.getAttribute("data-slot") })); return { ok: actual.role === "combobox" && actual.slot === "select-trigger", actual, expected: "foco en el trigger" }; }, "el foco vuelve al trigger del Estado");
    await wf.waitForTimeout(900);
    assert.equal((await patchesTo("g08")).length, patchesBeforeEscape, "Escape con la lista abierta no guarda nada (ni por autosave)");
    assert.equal(await shownState(wf), NO_STATE, "cerrar con Escape no cambia el valor");
    await wf.keyboard.press("Escape");
    await drawer(wf).waitFor({ state: "detached" });
    assert.equal((await patchesTo("g08")).length, patchesBeforeEscape, "el segundo Escape cierra el drawer sin cambios que guardar");

    // Selección: estado personalizado activo y vuelta a «Sin estado»; el centinela de UI nunca se guarda.
    await openDrawer(wf, "Guion 08");
    await chooseState(wf, "En revisión");
    await until(async () => { const actual = scriptsOf("workflow").find((script) => script.id === "g08").workflowColumnId; return { ok: actual === newColumnId, actual, expected: newColumnId }; }, "se guarda el id del estado personalizado");
    assert.equal(await shownState(wf), "En revisión");
    assert.deepEqual((await patchesTo("g08")).at(-1).body.workflowColumnId, newColumnId, "el cuerpo lleva el id de la columna, no el nombre");
    listbox = await openStateMenu(wf);
    assert.deepEqual(await checkedState(listbox), ["En revisión"]);
    await closeStateMenu(wf);
    await chooseState(wf, NO_STATE);
    await until(async () => { const actual = scriptsOf("workflow").find((script) => script.id === "g08").workflowColumnId; return { ok: actual === null, actual, expected: null }; }, "«Sin estado» se guarda como null");
    assert.equal((await patchesTo("g08")).at(-1).body.workflowColumnId, null, "el cuerpo lleva null, no el centinela");

    // Teclado: Enter abre, flechas mueven, Enter elige; Ctrl+S guarda una sola vez (sin duplicar con el autosave).
    await stateTrigger(wf).focus();
    await wf.keyboard.press("Enter");
    await stateListbox(wf).waitFor();
    // Radix enfoca la opción seleccionada de forma asíncrona (al terminar de posicionar la lista): hay que esperarlo antes de navegar.
    const focusedOption = () => wf.evaluate(() => (document.activeElement?.getAttribute("role") === "option" ? document.activeElement.textContent.trim() : null));
    await until(async () => { const actual = await focusedOption(); return { ok: actual === NO_STATE, actual, expected: NO_STATE }; }, "al abrir con el teclado el foco cae en la opción actual");
    await wf.keyboard.press("ArrowDown");
    await until(async () => { const actual = await focusedOption(); return { ok: actual === "Listo", actual, expected: "Listo" }; }, "ArrowDown mueve el foco a la opción siguiente");
    await wf.keyboard.press("Enter");
    await stateListbox(wf).waitFor({ state: "detached" });
    assert.equal(await shownState(wf), "Listo", "el teclado elige la opción siguiente");
    const patchesBeforeShortcut = (await patchesTo("g08")).length;
    await wf.keyboard.press("Control+S");
    await until(async () => { const actual = (await patchesTo("g08")).length; return { ok: actual === patchesBeforeShortcut + 1, actual, expected: patchesBeforeShortcut + 1 }; }, "Ctrl+S guarda el cambio");
    await wf.waitForTimeout(1000);
    assert.equal((await patchesTo("g08")).length, patchesBeforeShortcut + 1, "el autosave no vuelve a guardar lo ya guardado por Ctrl+S");
    assert.equal(scriptsOf("workflow").find((script) => script.id === "g08").workflowColumnId, "wf-ready");

    // Deshabilitado al cerrar: mientras el drawer guarda para cerrarse el selector no se puede usar.
    const releasePatches = backend.holdScriptPatches();
    await chooseState(wf, "Publicado");
    await wf.keyboard.press("Escape");
    await until(async () => { const actual = await stateTrigger(wf).isDisabled(); return { ok: actual === true, actual, expected: true }; }, "el selector se deshabilita mientras el drawer se cierra");
    await stateTrigger(wf).click({ force: true, timeout: 1000 }).catch(() => undefined);
    assert.equal(await stateListbox(wf).count(), 0, "un selector deshabilitado no abre la lista");
    releasePatches();
    await drawer(wf).waitFor({ state: "detached" });
    assert.equal(scriptsOf("workflow").find((script) => script.id === "g08").workflowColumnId, "wf-done", "al cerrar se guardó el último cambio");
    const stateUpdates = backend.log.filter((entry) => entry.method === "PATCH" && entry.path.startsWith("/api/scripts/") && entry.body && "workflowColumnId" in entry.body);
    assert.ok(stateUpdates.length > 0 && stateUpdates.every((entry) => entry.body.workflowColumnId === null || /^wf-/.test(entry.body.workflowColumnId)), "los PATCH solo llevan null o un id de columna");
    assert.ok(!JSON.stringify(backend.log).includes(STATE_SENTINEL), "el centinela de UI nunca llega al servidor");
    assert.deepEqual(await wf.evaluate(() => window.recoverableErrors), []);

    console.log("[phase:states-empty]");
    backend.reset("empty");
    await open(wf, "empty");
    await expectTable(wf, ["Guion libre A", "Guion libre B"], "escenario sin columnas");
    await expectStates(wf, [NO_STATE, NO_STATE], "sin columnas todo está en «Sin estado»");
    assert.deepEqual(await filterOptions(wf, "Estado"), ["Todas", NO_STATE]);
    panel = await openManager(wf);
    assert.deepEqual(await managerNames(panel), []);
    assert.equal(await panel.locator("[data-fixed-state]").count(), 1);
    assert.match(await panel.innerText(), /Todavía no hay estados propios/);
    await closeManager(wf);
    await wf.getByRole("button", { name: "Nuevo guion" }).click();
    await drawer(wf).waitFor();
    const createdNull = await requestsMatching(wf, "POST", /^\/api\/scripts$/);
    assert.deepEqual(createdNull.map((request) => request.body), [{ workflowColumnId: null }], "sin columnas «Nuevo guion» crea con workflowColumnId null");
    const emptyStates = await inspectStateMenu(wf);
    assert.deepEqual(emptyStates.options, [NO_STATE]);
    assert.deepEqual(emptyStates.checked, [NO_STATE]);
    assert.equal(await shownState(wf), NO_STATE);
    await closeDrawer(wf);
    await expectTable(wf, ["Sin titulo", "Guion libre A", "Guion libre B"], "el guion nuevo aparece");
    await expectStates(wf, [NO_STATE, NO_STATE, NO_STATE], "el nuevo guion está sin estado");
    await wf.getByRole("button", { name: "Kanban" }).click();
    await expectKanban(wf, { [NO_STATE]: ["Sin titulo", "Guion libre A", "Guion libre B"] }, "el tablero solo tiene «Sin estado»");
    panel = await openManager(wf);
    await panel.getByLabel("Nombre del nuevo estado").fill("Primero");
    await panel.getByRole("button", { name: "Crear estado" }).click();
    await until(async () => { const actual = await managerNames(panel); return { ok: actual.length === 1 && actual[0] === "Primero", actual, expected: ["Primero"] }; }, "primer estado creado");
    await closeManager(wf);
    await expectKanban(wf, { [NO_STATE]: ["Sin titulo", "Guion libre A", "Guion libre B"], Primero: [] }, "la columna nueva aparece junto a «Sin estado»");
    await wf.getByRole("button", { name: "Nuevo guion" }).click();
    await drawer(wf).waitFor();
    const afterFirst = await requestsMatching(wf, "POST", /^\/api\/scripts$/);
    assert.equal(afterFirst.at(-1).body.workflowColumnId, backend.storeFor("empty").columns[0].id, "con estados, «Nuevo guion» usa el primero");
    await closeDrawer(wf);
    await wfContext.close();

    console.log("[phase:states-mobile]");
    backend.reset("workflow");
    const mobileContext = await browser.newContext({ viewport: { width: 390, height: 800 } });
    const mobile = await newPage(mobileContext);
    await open(mobile, "workflow");
    await expectTable(mobile, TEN, "móvil: lista");
    const trigger = managerTrigger(mobile);
    await trigger.waitFor();
    const triggerBox = await trigger.boundingBox();
    assert.ok(triggerBox && triggerBox.x >= 0 && triggerBox.x + triggerBox.width <= 390, `el botón de estados cabe en el móvil: ${JSON.stringify(triggerBox)}`);
    panel = await openManager(mobile);
    const panelBox = await panel.boundingBox();
    assert.ok(panelBox && panelBox.x >= 0 && panelBox.x + panelBox.width <= 390, `el panel de estados cabe en el móvil: ${JSON.stringify(panelBox)}`);
    await shot(mobile, "mobile-states-manager");
    await panel.getByRole("button", { name: "Eliminar Ideas" }).click();
    await deleteDialog(mobile).waitFor();
    const dialogBox = await deleteDialog(mobile).boundingBox();
    assert.ok(dialogBox && dialogBox.x >= 0 && dialogBox.x + dialogBox.width <= 390 && dialogBox.y >= 0 && dialogBox.y + dialogBox.height <= 800, `el diálogo cabe en el móvil: ${JSON.stringify(dialogBox)}`);
    await shot(mobile, "mobile-delete-dialog");
    await deleteDialog(mobile).getByRole("button", { name: "Cancelar" }).click();
    await deleteDialog(mobile).waitFor({ state: "detached" });
    assert.ok(await mobile.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "móvil: sin desborde horizontal de la página");

    // Selector Estado del panel en móvil con nombres muy largos (uno con espacios y otro de una sola palabra).
    const longName = "Revisión legal y de marca con aprobación final de dirección y cumplimiento";
    const unbrokenName = "Superlargosinespaciosparaverificarquenodesbordeelmenudelselector";
    const extraColumn = (id, name, position) => ({ id, name, position, lifecycle: "active", isDefault: false, legacyStatus: null, createdAt: "2026-11-23T10:00:00.000Z", updatedAt: "2026-11-23T10:00:00.000Z" });
    backend.storeFor("workflow").columns.push(extraColumn("wf-long", longName, 500), extraColumn("wf-unbroken", unbrokenName, 600));
    await open(mobile, "workflow");
    await openDrawer(mobile, "Guion 01");
    const mobileTriggerBox = await stateTrigger(mobile).boundingBox();
    assert.ok(mobileTriggerBox && mobileTriggerBox.x >= 0 && mobileTriggerBox.x + mobileTriggerBox.width <= 390, `el selector Estado cabe en el móvil: ${JSON.stringify(mobileTriggerBox)}`);
    const drawerScrolls = () => drawer(mobile).locator("div.overflow-y-auto").first().evaluate((element) => element.scrollWidth <= element.clientWidth);
    for (const [name, id] of [[unbrokenName, "wf-unbroken"], [longName, "wf-long"]]) {
      const menu = await openStateMenu(mobile);
      assert.ok((await listedStates(menu)).includes(name), "el nombre completo aparece en la lista");
      const metrics = await menu.evaluate((element) => {
        const rect = element.getBoundingClientRect();
        const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + Math.min(rect.height / 2, 40));
        return { inside: Boolean(hit && hit.closest('[role="listbox"]')), left: rect.left, right: rect.right, clipped: element.scrollWidth > element.clientWidth + 1, pageOverflow: document.documentElement.scrollWidth > window.innerWidth };
      });
      assert.equal(metrics.inside, true, "móvil: la lista queda por encima del drawer");
      assert.ok(metrics.left >= 0 && metrics.right <= 390 && !metrics.clipped && !metrics.pageOverflow, `móvil: la lista cabe sin desborde horizontal con «${name.slice(0, 20)}…»: ${JSON.stringify(metrics)}`);
      if (id === "wf-unbroken") await shot(mobile, "mobile-estado-select-open");
      await menu.getByRole("option", { name, exact: true }).click();
      await menu.waitFor({ state: "detached" });
      await until(async () => { const actual = scriptsOf("workflow").find((script) => script.id === "g01").workflowColumnId; return { ok: actual === id, actual, expected: id }; }, `móvil: se guarda ${id}`);
      const chosenBox = await stateTrigger(mobile).boundingBox();
      assert.ok(chosenBox && chosenBox.x >= 0 && chosenBox.x + chosenBox.width <= 390, `móvil: el selector con un nombre largo sigue dentro del viewport: ${JSON.stringify(chosenBox)}`);
      assert.ok(await drawerScrolls(), "móvil: el drawer no scrollea en horizontal");
      assert.ok(await mobile.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "móvil: sin desborde horizontal de la página");
    }
    // Tema oscuro: la lista usa los tokens del sistema (fondo oscuro, texto claro), no un menú nativo claro.
    // Luminancia (0–1) de un color computado: el canvas normaliza cualquier sintaxis CSS (oklch, color(), rgb…).
    const luminanceOf = (page, selector, property) => page.evaluate(([target, name]) => {
      const colorOf = getComputedStyle(document.querySelector(target))[name];
      const context = document.createElement("canvas").getContext("2d");
      context.fillStyle = "rgb(1, 2, 3)";
      context.fillStyle = colorOf;
      context.fillRect(0, 0, 1, 1);
      const [red, green, blue] = context.getImageData(0, 0, 1, 1).data;
      if (red === 1 && green === 2 && blue === 3) throw new Error(`color no interpretable: ${colorOf}`);
      return (0.2126 * red + 0.7152 * green + 0.0722 * blue) / 255;
    }, [selector, property]);
    const menuColors = async (page) => ({
      background: await luminanceOf(page, '[role="listbox"]', "backgroundColor"),
      text: await luminanceOf(page, '[role="listbox"] [role="option"]', "color"),
    });
    await openStateMenu(mobile);
    const lightColors = await menuColors(mobile);
    await closeStateMenu(mobile);
    assert.ok(lightColors.background > 0.8 && lightColors.text < 0.4, `tema claro: fondo claro y texto oscuro ${JSON.stringify(lightColors)}`);
    await mobile.evaluate(() => { document.documentElement.dataset.theme = "dark"; });
    await openStateMenu(mobile);
    const darkColors = await menuColors(mobile);
    await shot(mobile, "mobile-estado-select-dark");
    await closeStateMenu(mobile);
    assert.ok(darkColors.background < 0.35 && darkColors.text > 0.6, `tema oscuro: fondo oscuro y texto claro ${JSON.stringify(darkColors)}`);
    await mobile.evaluate(() => { document.documentElement.dataset.theme = "light"; });
    await closeDrawer(mobile);
    assert.deepEqual(await mobile.evaluate(() => window.recoverableErrors), []);
    await mobileContext.close();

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
