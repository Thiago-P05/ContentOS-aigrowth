/* Standalone local fixture: node publication-browser-harness.cjs. No application server, Supabase, credentials or real social network. */
/* Renders the real ScriptsLinearPreview (SSR), hydrates it in Chromium and drives the «Publicar» panel end to end. */
/* Two ephemeral servers live in this process: the "app" (/api/scripts/:id/publications…) and a separate-origin "storage" that receives the signed PUT. */
/* Set PUBLICATION_HARNESS_SCREENSHOTS=<dir> to also write screenshots. */
/* eslint-disable @typescript-eslint/no-require-imports */
const { build } = require("esbuild");
const { chromium } = require("playwright");
const http = require("node:http");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const src = path.resolve(__dirname, "../../");
const shared = { bundle: true, write: false, alias: { "@": src }, define: { "process.env.NODE_ENV": '"development"' } };
const FIFTY_MIB = 50 * 1024 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SCRIPT_ID = "ig-reel";
const SCRIPT_TITLE = "Reel de lanzamiento";
const PLAN = { instagram: ["publishing", "published"], tiktok: ["sent_to_tiktok"] };

/** MP4 mínimo: una caja `ftyp` real seguida de `free` y `mdat`. No hace falta que se reproduzca. */
function tinyMp4(label = "ContentOS") {
  const box = (type, payload) => Buffer.concat([Buffer.from([0, 0, 0, 8 + payload.length]), Buffer.from(type), payload]);
  return Buffer.concat([box("ftyp", Buffer.from("isom\0\0\x02\0isomiso2")), box("free", Buffer.alloc(0)), box("mdat", Buffer.from(label))]);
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

const pick = (headers, names) => Object.fromEntries(names.map((name) => [name, headers[name] ?? null]));
const readBytes = (req) => new Promise((resolve) => { const chunks = []; req.on("data", (chunk) => chunks.push(chunk)); req.on("end", () => resolve(Buffer.concat(chunks))); });
const sendJson = (res, status, body) => { res.writeHead(status, { "content-type": "application/json", "cache-control": "private, no-store" }); res.end(JSON.stringify(body)); };

/** Backend efímero: imita el contrato de `/api/scripts/:id/publications` (GET, upload, POST, refresh) y registra todo lo que llega. */
function createBackends(fixtureConnections) {
  const appLog = [];
  const storageLog = [];
  const state = { jobs: [], uploads: new Map(), origin: "", storageOrigin: "" };
  const control = {};
  const resetControl = () => Object.assign(control, {
    tiktokTransfer: true, listFail: false, storageMode: "ok", storageGate: null, startQueue: [], refreshGate: null, refreshFail: 0,
    listGate: null, startGate: null,
  });
  resetControl();
  const reset = () => { appLog.length = 0; storageLog.length = 0; state.jobs.length = 0; state.uploads.clear(); resetControl(); };
  const publicJob = (job) => Object.fromEntries(["id", "connectionId", "platform", "caption", "status", "remotePostId", "errorCode", "updatedAt", "createdAt", "version"].map((key) => [key, job[key]]));
  const hold = () => { let release; const promise = new Promise((resolve) => { release = resolve; }); return { promise, release }; };

  async function app(req, res) {
    const url = new URL(req.url, "http://fixture");
    const raw = await readBytes(req);
    let body = null;
    try { body = raw.length ? JSON.parse(raw.toString("utf8")) : null; } catch { body = "invalid-json"; }
    const entry = { method: req.method, path: url.pathname, body, headers: pick(req.headers, ["origin", "cookie", "content-type", "authorization"]) };
    appLog.push(entry);

    const match = /^\/api\/scripts\/([^/]+)\/publications(?:\/(upload)|\/([^/]+)\/refresh)?$/.exec(url.pathname);
    if (!match) return sendJson(res, 404, { error: "No implementado en la fixture." });
    const [, scriptId, upload, jobId] = match;
    // Igual que `requireOrigin` del backend real: toda escritura debe traer el Origin del propio sitio.
    if (req.method === "POST" && req.headers.origin !== state.origin) return sendJson(res, 403, { error: "Origen no permitido." });
    if (scriptId !== SCRIPT_ID && !state.jobs.some((job) => job.scriptId === scriptId) && !fixtureScripts.has(scriptId)) return sendJson(res, 404, { error: "Guion no encontrado." });

    if (req.method === "GET" && !upload && !jobId) {
      if (control.listFail) return sendJson(res, 503, { error: "La publicación no está disponible en este momento." });
      const snapshot = { jobs: state.jobs.filter((job) => job.scriptId === scriptId).map(publicJob), tiktokTransferEnabled: control.tiktokTransfer };
      if (control.listGate) await control.listGate.promise;
      return sendJson(res, 200, snapshot);
    }

    if (req.method === "POST" && upload) {
      if (!body || typeof body !== "object" || body.mime !== "video/mp4" || !Number.isInteger(body.size) || body.size <= 0 || body.size > FIFTY_MIB) return sendJson(res, 400, { error: "Los datos de la publicación no son válidos." });
      const uploadId = crypto.randomUUID();
      state.uploads.set(uploadId, { scriptId, size: body.size, bytes: null });
      return sendJson(res, 200, { uploadId, signedUrl: `${state.storageOrigin}/object/upload/sign/private/${scriptId}/${uploadId}.mp4?token=FAKE-SIGNED-TOKEN` });
    }

    if (req.method === "POST" && !upload && !jobId) {
      const keys = body && typeof body === "object" ? Object.keys(body).sort().join() : "";
      const valid = keys === "caption,confirmed,connectionId,uploadId" && body.confirmed === true && UUID.test(body.uploadId) && typeof body.caption === "string" && Array.from(body.caption).length <= 2200;
      if (!valid) return sendJson(res, 400, { error: "Los datos de la publicación no son válidos." });
      const behaviour = control.startQueue.shift();
      if (behaviour === "hold_before_reserve") await control.startGate.promise;
      const existing = state.jobs.find((job) => job.scriptId === scriptId && job.connectionId === body.connectionId && job.uploadId === body.uploadId);
      if (existing) {
        entry.outcome = "existing";
        return sendJson(res, 200, { job: publicJob(existing) });
      }
      if (behaviour === "error_409") return sendJson(res, 409, { error: "Reconecta la cuenta para publicar o consultar el estado." });
      if (behaviour === "error_503_before_create") return sendJson(res, 503, { error: "La publicación no está disponible en este momento." });
      const account = fixtureConnections.find((item) => item.id === body.connectionId);
      const scope = account?.platform === "instagram" ? "instagram_business_content_publish" : "video.upload";
      if (!account || account.status !== "active" || !account.scopes.includes(scope)) return sendJson(res, 409, { error: "Reconecta la cuenta para publicar o consultar el estado." });
      if (account.platform === "tiktok" && !control.tiktokTransfer) return sendJson(res, 503, { error: "La transferencia a TikTok no está disponible." });
      const stored = state.uploads.get(body.uploadId);
      if (!stored || stored.bytes === null) return sendJson(res, 409, { error: "Subí un video MP4 válido antes de publicar." });
      const stamp = new Date().toISOString();
      const job = {
        id: crypto.randomUUID(), scriptId, connectionId: account.id, platform: account.platform, uploadId: body.uploadId, caption: body.caption,
        status: "processing", remotePostId: null, errorCode: null, createdAt: stamp, updatedAt: stamp, version: 2, step: 0,
      };
      state.jobs.unshift(job);
      entry.outcome = "created";
      // El trabajo YA existe; la respuesta se pierde: el cliente no puede saber si se creó.
      if (behaviour === "drop_after_create") { req.socket.destroy(); return undefined; }
      if (behaviour === "hang_after_create") { await control.hangGate.promise; return sendJson(res, 202, { job: publicJob(job) }); }
      return sendJson(res, 202, { job: publicJob(job) });
    }

    if (req.method === "POST" && jobId) {
      if (control.refreshGate) await control.refreshGate.promise;
      if (control.refreshFail > 0) { control.refreshFail -= 1; return sendJson(res, 503, { error: "La publicación no está disponible en este momento." }); }
      const job = state.jobs.find((item) => item.id === jobId && item.scriptId === scriptId);
      if (!job) return sendJson(res, 404, { error: "Publicación no encontrada." });
      const next = PLAN[job.platform][job.step];
      if (job.status !== "published" && job.status !== "failed" && next) {
        job.status = next;
        job.step += 1;
        job.version += 1;
        job.updatedAt = new Date().toISOString();
        if (next === "published") job.remotePostId = `ig-media-${job.id.slice(0, 6)}`;
      }
      return sendJson(res, 200, { job: publicJob(job) });
    }
    return sendJson(res, 405, { error: "Método no permitido." });
  }

  /** Storage en OTRO origen: recibe el PUT firmado. Registra cabeceras para probar que no viajan cookies ni credenciales. */
  async function storage(req, res) {
    const url = new URL(req.url, "http://storage");
    const cors = { "access-control-allow-origin": state.origin, "access-control-allow-methods": "PUT", "access-control-allow-headers": "content-type", "access-control-max-age": "0" };
    if (req.method === "OPTIONS") { res.writeHead(204, cors); res.end(); return; }
    const bytes = await readBytes(req);
    storageLog.push({ method: req.method, path: url.pathname, query: url.search, size: bytes.length, sha: crypto.createHash("sha256").update(bytes).digest("hex"), headers: pick(req.headers, ["content-type", "cookie", "authorization", "referer", "origin"]) });
    const match = /^\/object\/upload\/sign\/private\/([^/]+)\/([^/.]+)\.mp4$/.exec(url.pathname);
    if (!match || req.method !== "PUT") { res.writeHead(404, cors); res.end(); return; }
    if (control.storageGate) await control.storageGate.promise;
    if (control.storageMode === "forbidden") { res.writeHead(403, cors); res.end("denied"); return; }
    if (control.storageMode === "redirect") { res.writeHead(307, { ...cors, location: `${state.storageOrigin}/redirected/${match[2]}.mp4` }); res.end(); return; }
    const stored = state.uploads.get(match[2]);
    if (!stored) { res.writeHead(404, cors); res.end(); return; }
    stored.bytes = bytes;
    res.writeHead(200, cors); res.end("{}");
  }

  const fixtureScripts = new Set();
  return { app, storage, appLog, storageLog, state, control, reset, hold, fixtureScripts };
}

(async () => {
  let browser, appServer, storageServer;
  const deadline = setTimeout(() => { console.error("[phase:timeout]"); process.exit(1); }, 240000);
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "publication-harness-"));
  try {
    console.log("[phase:bundle]");
    const client = await build({ ...shared, entryPoints: [path.join(__dirname, "publication-browser-client.tsx")], platform: "browser", format: "iife", outfile: path.join(__dirname, "publication-client.js") });
    const serverBundle = await build({ ...shared, entryPoints: [path.join(__dirname, "publication-browser-server.tsx")], platform: "node", format: "cjs", outfile: path.join(__dirname, "publication-server.js") });
    const clientJs = client.outputFiles.find((file) => file.path.endsWith(".js")).text;
    const serverModule = { exports: {} };
    new Function("module", "exports", "require", serverBundle.outputFiles[0].text)(serverModule, serverModule.exports, require);
    const fixtureState = serverModule.exports.createPublicationFixtureState();
    const backend = createBackends(fixtureState.connections);
    fixtureState.scripts.forEach((script) => backend.fixtureScripts.add(script.id));
    const css = await compileCss();
    const pageHtml = () => {
      const ssrHtml = serverModule.exports.renderFixtureHtml(fixtureState);
      const stateJson = JSON.stringify(fixtureState).replace(/</g, "\\u003c");
      return `<!doctype html><html lang="es" data-theme="light"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style></head><body class="bg-background text-foreground"><div id="app">${ssrHtml}</div><script id="fixture-state" type="application/json">${stateJson}</script><script src="/bundle.js"></script></body></html>`;
    };
    appServer = http.createServer((req, res) => {
      const url = new URL(req.url, "http://fixture");
      if (url.pathname === "/bundle.js") { res.writeHead(200, { "content-type": "text/javascript" }); res.end(clientJs); }
      else if (url.pathname === "/favicon.ico") { res.writeHead(204); res.end(); }
      else if (url.pathname.startsWith("/api/")) { backend.app(req, res).catch((error) => { console.error("[fixture-api]", error); if (!res.headersSent) res.writeHead(500); res.end(); }); }
      else if (url.pathname === "/account") { res.writeHead(200, { "content-type": "text/html" }); res.end("<!doctype html><title>Configuración</title><h1>Configuración</h1>"); }
      else { res.writeHead(200, { "content-type": "text/html" }); res.end(pageHtml()); }
    });
    storageServer = http.createServer((req, res) => { backend.storage(req, res).catch((error) => { console.error("[fixture-storage]", error); if (!res.headersSent) res.writeHead(500); res.end(); }); });
    await Promise.all([appServer, storageServer].map((server) => new Promise((resolve) => server.listen(0, "127.0.0.1", resolve))));
    const origin = `http://127.0.0.1:${appServer.address().port}`;
    backend.state.origin = origin;
    backend.state.storageOrigin = `http://127.0.0.1:${storageServer.address().port}`;

    console.log("[phase:launch]");
    browser = await chromium.launch({ headless: true });
    const problems = [];
    const track = (page) => {
      page.on("pageerror", (error) => { problems.push(`pageerror: ${error.message}`); console.error("[pageerror]", error.message); });
      page.on("console", (message) => {
        if (message.type() !== "error") return;
        // Las fallas HTTP o de red inyectadas a propósito dejan un «Failed to load resource» del navegador: no son errores de la UI.
        if (/^Failed to load resource/.test(message.text())) return;
        if (/Access to fetch|net::ERR_/.test(message.text())) return;
        problems.push(`console.error: ${message.text()}`);
        console.error("[console.error]", message.text());
      });
    };
    const newContext = async (options = {}) => {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, permissions: ["clipboard-read", "clipboard-write"], ...options });
      await context.addCookies([{ name: "contentos_session", value: "FAKE-SESSION-COOKIE", url: origin }]);
      await context.addInitScript(() => {
        window.__objectUrls = { created: [], revoked: [] };
        const create = URL.createObjectURL.bind(URL);
        const revoke = URL.revokeObjectURL.bind(URL);
        URL.createObjectURL = (blob) => { const url = create(blob); window.__objectUrls.created.push(url); return url; };
        URL.revokeObjectURL = (url) => { window.__objectUrls.revoked.push(url); return revoke(url); };
      });
      return context;
    };
    const newPage = async (context) => { const page = await context.newPage(); track(page); return page; };

    const until = async (check, label, limit = 5000) => {
      const end = Date.now() + limit;
      let last;
      while (Date.now() < end) { last = await check(); if (last.ok) return; await new Promise((resolve) => setTimeout(resolve, 50)); }
      assert.fail(`${label}: ${JSON.stringify(last.actual)} != ${JSON.stringify(last.expected)}`);
    };
    const hydrated = (page) => page.waitForFunction(() => {
      const button = document.querySelector("section button");
      return Boolean(button) && Object.keys(button).some((key) => key.startsWith("__reactFiber"));
    });
    const open = async (page) => { backend.reset(); await page.goto(origin); await hydrated(page); };
    const shots = process.env.PUBLICATION_HARNESS_SCREENSHOTS;
    const shot = async (page, name) => { if (shots) { fs.mkdirSync(shots, { recursive: true }); await page.waitForTimeout(300); await page.screenshot({ path: path.join(shots, `${name}.png`) }); } };

    // Lo que de verdad llegó a cada servidor (sin las preflight CORS, que no son peticiones de la UI).
    const appRequests = () => backend.appLog.map((entry) => `${entry.method} ${entry.path.replace(/^\/api\/scripts\/[^/]+\/publications/, "").replace(/\/[0-9a-f-]{36}\/refresh$/, "/:job/refresh") || "/"}`);
    const storageRequests = () => backend.storageLog.map((entry) => `${entry.method} ${entry.path.replace(/\/[0-9a-f-]{36}\.mp4$/, "/:upload.mp4")}`);
    const publishingWrites = () => backend.appLog.filter((entry) => entry.method === "POST");

    const dialog = (page) => page.getByRole("dialog", { name: /^Publicar «/ });
    const drawer = (page) => page.getByRole("dialog", { name: "Editor de guion" });
    const rowPublish = (page, title = SCRIPT_TITLE) => page.getByRole("button", { name: `Publicar ${title}`, exact: true });
    const historyIdle = (page) => page.waitForFunction(() => !document.body.textContent.includes("Cargando el historial"));
    const openPublish = async (page, title = SCRIPT_TITLE) => {
      await rowPublish(page, title).click();
      const panel = dialog(page);
      await panel.waitFor();
      await historyIdle(page);
      return panel;
    };
    const closePanel = async (page) => { await page.keyboard.press("Escape"); await dialog(page).waitFor({ state: "detached" }); };
    const fileInput = (panel) => panel.locator('input[type="file"]');
    const attach = (panel, name, buffer, mimeType = "video/mp4") => fileInput(panel).setInputFiles({ name, mimeType, buffer });
    const attachValid = async (panel, name = "reel.mp4", label = "ContentOS") => { await attach(panel, name, tinyMp4(label)); await panel.locator("video").waitFor(); };
    const account = (panel, name) => panel.getByRole("radio", { name: new RegExp(name) });
    const choose = (panel, name) => account(panel, name).check();
    const primary = (panel, label) => panel.getByRole("button", { name: label, exact: true });
    const caption = (panel) => panel.getByRole("textbox", { name: "Texto de la publicación" });
    const jobRows = (panel) => panel.locator("li[data-job-id]");
    const lastJob = (panel) => jobRows(panel).first();
    const objectUrls = (page) => page.evaluate(() => window.__objectUrls);
    const panelText = async (panel) => (await panel.innerText()).replace(/\s+/g, " ");

    /** Un flujo completo hasta que el trabajo aparece en el historial (confirma y espera). */
    const publish = async (page, panel, accountName, label, confirmLabel, text = "Texto de prueba") => {
      await attachValid(panel);
      await choose(panel, accountName);
      await caption(panel).fill(text);
      await primary(panel, label).click();
      await primary(panel, confirmLabel).click();
      await until(async () => { const actual = await jobRows(panel).count(); return { ok: actual === 1, actual, expected: 1 }; }, "el trabajo aparece en el historial");
    };

    const context = await newContext();
    const page = await newPage(context);

    // ------------------------------------------------------------------------------------------------------------
    console.log("[phase:entry-and-accounts]");
    await open(page);
    assert.deepEqual(await page.evaluate(() => window.recoverableErrors), [], "sin errores de hidratación");
    assert.equal(await rowPublish(page).count(), 1, "cada fila tiene su acción «Publicar»");
    assert.deepEqual(appRequests(), [], "abrir Guiones no toca la API de publicaciones");
    let panel = await openPublish(page);
    assert.deepEqual(appRequests(), ["GET /"], "abrir el panel solo consulta el historial");
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("type")), "file", "el foco inicial queda en el selector de video");
    assert.equal(await panel.getAttribute("aria-describedby") !== null, true, "el diálogo tiene descripción accesible");
    assert.equal(await panel.getByRole("radio").count(), 4, "solo Instagram y TikTok activos, nunca YouTube");
    assert.equal(await panel.getByRole("radio", { checked: true }).count(), 0, "ninguna cuenta viene preseleccionada");
    assert.match(await panelText(panel), /Este guion todavía no se publicó ni se envió a ninguna red/);
    assert.equal(await account(panel, "marca_ig").isEnabled(), true);
    assert.equal(await account(panel, "solo_lectura_ig").isDisabled(), true, "Instagram sin permiso no se puede elegir");
    assert.equal(await account(panel, "marca_tt").isEnabled(), true);
    assert.equal(await account(panel, "solo_lectura_tt").isEnabled(), true, "TikTok sin permiso sigue eligiéndose para el camino manual");
    assert.equal(await panel.locator("label", { hasText: "marca_ig" }).first().locator("text=Destino del guion").count(), 1, "la cuenta destino del guion se marca");
    const accountLabels = await panel.locator("fieldset").nth(1).locator("label").allInnerTexts();
    assert.ok(/marca_ig/.test(accountLabels[0]), `las cuentas del guion van primero: ${accountLabels[0]}`);
    const readIg = await panel.locator("label", { hasText: "solo_lectura_ig" }).innerText();
    assert.match(readIg, /todavía no autorizó la publicación de Reels/);
    assert.equal(await panel.locator("label", { hasText: "solo_lectura_ig" }).getByRole("link", { name: "Ir a Configuración" }).getAttribute("href"), "/account", "falta de permiso → enlace a Configuración");
    assert.equal(await primary(panel, "Publicar Reel").isDisabled(), true, "sin video ni cuenta no hay acción");
    assert.match(await panelText(panel), /Elegí un video MP4/);
    await shot(page, "panel-initial");
    await closePanel(page);
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), `Publicar ${SCRIPT_TITLE}`, "al cerrar, el foco vuelve a la fila que abrió el panel");
    assert.deepEqual(appRequests(), ["GET /"], "cerrar sin hacer nada no genera peticiones");

    // ------------------------------------------------------------------------------------------------------------
    console.log("[phase:video-and-preview]");
    backend.reset();
    panel = await openPublish(page);
    await attach(panel, "notas.txt", Buffer.from("hola"), "text/plain");
    await panel.getByText("El archivo no es un MP4 válido").waitFor();
    assert.equal(await panel.locator("video").count(), 0, "un archivo inválido no genera vista previa");
    await attach(panel, "falso.mp4", Buffer.from("esto no es un video mp4"), "video/mp4");
    await panel.getByText("El archivo no es un MP4 válido").waitFor();
    assert.equal(await panel.locator("video").count(), 0, "un MP4 sin cabecera real se rechaza");
    await attach(panel, "vacio.mp4", Buffer.alloc(0), "video/mp4");
    await panel.getByText("El archivo está vacío").waitFor();
    const big = path.join(tempDir, "grande.mp4");
    fs.closeSync(fs.openSync(big, "w"));
    fs.truncateSync(big, FIFTY_MIB + 1);
    await fileInput(panel).setInputFiles(big);
    await panel.getByText("El video pesa más de 50 MB").waitFor();
    assert.equal(await panel.locator("video").count(), 0, "uno más de 50 MiB se rechaza");
    const exact = path.join(tempDir, "exacto.mp4");
    fs.writeFileSync(exact, Buffer.concat([tinyMp4(), Buffer.alloc(FIFTY_MIB - tinyMp4().length)]));
    await fileInput(panel).setInputFiles(exact);
    await panel.locator("video").waitFor();
    assert.equal(fs.statSync(exact).size, FIFTY_MIB, "el archivo de prueba mide exactamente 50 MiB");
    assert.equal(await panel.getByText("pesa más de 50 MB").count(), 0, "exactamente 50 MiB se acepta");
    let urls = await objectUrls(page);
    assert.equal(urls.created.length, 1, "un solo preview creado hasta ahora");
    await attachValid(panel, "otro.mp4", "otro");
    urls = await objectUrls(page);
    assert.equal(urls.created.length, 2, "elegir otro video crea otro preview");
    assert.deepEqual(urls.revoked, [urls.created[0]], "y revoca el anterior");
    assert.ok(urls.created.every((url) => url.startsWith("blob:")));
    assert.equal(await panel.locator("video").getAttribute("src"), urls.created[1], "la vista previa usa el objectURL actual");
    await panel.getByRole("button", { name: "Quitar video" }).click();
    await until(async () => { const actual = (await objectUrls(page)).revoked.length; return { ok: actual === 2, actual, expected: 2 }; }, "quitar el video revoca su objectURL");
    assert.equal(await panel.locator("video").count(), 0);
    await until(async () => { const actual = await page.evaluate(() => document.activeElement?.getAttribute("type")); return { ok: actual === "file", actual, expected: "file" }; }, "tras quitar el video el foco vuelve al selector");
    await attachValid(panel, "ultimo.mp4", "ultimo");
    await closePanel(page);
    await until(async () => { const urls = await objectUrls(page); return { ok: urls.revoked.length === urls.created.length, actual: urls, expected: "todos revocados" }; }, "cerrar el panel revoca el preview vigente");
    assert.deepEqual(appRequests(), ["GET /"], "elegir y descartar videos nunca sube nada");
    assert.deepEqual(backend.storageLog, [], "ningún byte salió hacia Storage");

    // ------------------------------------------------------------------------------------------------------------
    console.log("[phase:caption]");
    panel = await openPublish(page);
    await attachValid(panel);
    await choose(panel, "marca_ig");
    await caption(panel).fill("a".repeat(2200));
    assert.match(await panelText(panel), /2\.200 \/ 2\.200/);
    assert.equal(await primary(panel, "Publicar Reel").isEnabled(), true, "2200 caracteres exactos se aceptan");
    await caption(panel).fill("a".repeat(2201));
    assert.match(await panelText(panel), /2\.201 \/ 2\.200/);
    assert.match(await panelText(panel), /El texto supera los 2\.200 caracteres/);
    assert.equal(await primary(panel, "Publicar Reel").isDisabled(), true, "un texto largo no se puede enviar");
    await caption(panel).fill("😀".repeat(2200));
    assert.equal(await primary(panel, "Publicar Reel").isEnabled(), true, "el conteo es por caracteres, no por unidades UTF-16");
    await caption(panel).fill("");
    assert.equal(await primary(panel, "Publicar Reel").isEnabled(), true, "un texto vacío es válido");
    assert.equal(await caption(panel).inputValue(), "", "el texto no se completa solo con el guion");
    await closePanel(page);

    // ------------------------------------------------------------------------------------------------------------
    console.log("[phase:instagram-confirm-cancel]");
    backend.reset();
    panel = await openPublish(page);
    await attachValid(panel, "reel-ig.mp4");
    await choose(panel, "marca_ig");
    await caption(panel).fill("Hola Reel #lanzamiento");
    assert.equal(await primary(panel, "Publicar Reel").isEnabled(), true);
    await primary(panel, "Publicar Reel").click();
    assert.match(await panelText(panel), /Revisá antes de confirmar/);
    const confirmText = await panelText(panel);
    for (const expected of [/Instagram/, /@marca_ig/, /reel-ig\.mp4/, /Hola Reel #lanzamiento/, /Todavía no se subió ni se publicó nada/, /no se puede deshacer/]) assert.match(confirmText, expected);
    assert.equal(await page.evaluate(() => document.activeElement?.textContent?.trim()), "Volver", "el foco cae en la acción segura");
    assert.deepEqual(appRequests(), ["GET /"], "la pantalla de confirmación no hace ninguna petición");
    await shot(page, "panel-confirm");
    await primary(panel, "Volver").click();
    assert.equal(await caption(panel).inputValue(), "Hola Reel #lanzamiento", "volver conserva el texto");
    assert.equal(await account(panel, "marca_ig").isChecked(), true, "volver conserva la cuenta");
    assert.equal(await panel.locator("video").count(), 1, "volver conserva el video");
    await primary(panel, "Publicar Reel").click();
    await page.keyboard.press("Escape");
    await primary(panel, "Publicar Reel").waitFor();
    assert.equal(await dialog(page).count(), 1, "Escape en la confirmación vuelve al formulario sin cerrar el panel");
    await primary(panel, "Publicar Reel").click();
    await page.keyboard.press("Tab");
    assert.ok(await panel.evaluate((element) => element.contains(document.activeElement)), "el foco queda atrapado dentro del diálogo");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await dialog(page).waitFor({ state: "detached" });
    assert.deepEqual(appRequests(), ["GET /"], "cancelar la confirmación no publica ni sube nada");
    assert.deepEqual(backend.storageLog, []);
    assert.equal(backend.state.jobs.length, 0);

    // ------------------------------------------------------------------------------------------------------------
    console.log("[phase:instagram-publish]");
    backend.reset();
    panel = await openPublish(page);
    await attachValid(panel, "reel-ig.mp4", "bytes-del-reel");
    await choose(panel, "marca_ig");
    await caption(panel).fill("Hola Reel #lanzamiento");
    await primary(panel, "Publicar Reel").click();
    await primary(panel, "Confirmar y publicar en Instagram").dblclick();
    await until(async () => { const actual = await jobRows(panel).count(); return { ok: actual === 1, actual, expected: 1 }; }, "aparece el trabajo");
    // El segundo clic del doble clic puede caer sobre «Actualizar historial» (la pantalla cambia de alto): un GET inocuo.
    assert.deepEqual(appRequests().filter((request) => request !== "GET /"), ["POST /upload", "POST /"], "secuencia de escrituras: firma de carga → inicio, una sola vez pese al doble clic");
    assert.equal(appRequests()[0], "GET /", "y antes de todo, la consulta del historial");
    assert.deepEqual(storageRequests(), ["PUT /object/upload/sign/private/ig-reel/:upload.mp4"], "una sola subida directa a Storage");
    const [uploadCall, startCall] = [backend.appLog.find((entry) => /upload$/.test(entry.path)), backend.appLog.find((entry) => entry.method === "POST" && !/upload|refresh/.test(entry.path))];
    assert.deepEqual(uploadCall.body, { size: tinyMp4("bytes-del-reel").length, mime: "video/mp4" });
    assert.deepEqual(Object.keys(startCall.body).sort(), ["caption", "confirmed", "connectionId", "uploadId"], "el inicio lleva exactamente los campos del contrato");
    assert.equal(startCall.body.confirmed, true);
    assert.equal(startCall.body.connectionId, "ig-pub");
    assert.equal(startCall.body.caption, "Hola Reel #lanzamiento");
    assert.match(startCall.body.uploadId, UUID);
    assert.equal(startCall.headers.origin, origin, "las escrituras llevan el Origin del sitio");
    assert.match(startCall.headers.cookie ?? "", /contentos_session=FAKE-SESSION-COOKIE/, "la API propia recibe la sesión");
    const put = backend.storageLog[0];
    assert.equal(put.headers["content-type"], "video/mp4");
    assert.equal(put.headers.cookie, null, "Storage no recibe cookies");
    assert.equal(put.headers.authorization, null, "ni Authorization");
    assert.equal(put.headers.referer, null, "ni referrer");
    assert.equal(put.sha, crypto.createHash("sha256").update(tinyMp4("bytes-del-reel")).digest("hex"), "Storage recibe exactamente los bytes del video");
    assert.ok(put.path.endsWith(`${startCall.body.uploadId}.mp4`), "se sube con el uploadId que luego se inicia");
    assert.equal(backend.state.jobs.length, 1, "un solo trabajo creado");
    const afterPublish = await panelText(panel);
    assert.match(afterPublish, /Pedido recibido para Instagram · @marca_ig/);
    assert.match(afterPublish, /Procesando en Instagram/);
    assert.match(afterPublish, /mantené esta ventana abierta o volvé a abrirla/);
    assert.doesNotMatch(afterPublish, /\bPublicado\b/, "todavía no hay resultado final");
    assert.equal(await panel.locator("video").count(), 0, "tras iniciar, el formulario vuelve a vacío");
    assert.equal(await panel.getByRole("radio", { checked: true }).count(), 0, "y la cuenta hay que elegirla otra vez");
    assert.equal(await caption(panel).inputValue(), "");
    assert.ok(!JSON.stringify(backend.appLog).includes("FAKE-SIGNED-TOKEN"), "la URL firmada nunca viaja a la API propia");
    const storageText = await page.evaluate(() => JSON.stringify({ local: { ...localStorage }, session: { ...sessionStorage }, html: document.documentElement.outerHTML.includes("FAKE-SIGNED-TOKEN") }));
    assert.ok(!storageText.includes("FAKE-SIGNED-TOKEN"), "la URL firmada no queda en storage ni en el DOM");
    await shot(page, "panel-instagram-processing");

    console.log("[phase:instagram-refresh]");
    assert.equal(await panel.getByRole("button", { name: /Actualizar estado de la publicación en Instagram/ }).count(), 1);
    await panel.getByRole("button", { name: /Actualizar estado de la publicación en Instagram/ }).click();
    await until(async () => { const actual = await panelText(lastJob(panel)); return { ok: /Publicando/.test(actual), actual, expected: "Publicando" }; }, "el refresh manual muestra «Publicando»");
    assert.deepEqual(appRequests().filter((request) => /refresh/.test(request)), ["POST /:job/refresh"], "el refresh manual es una sola petición sin body");
    assert.equal(backend.appLog.at(-1).body, null);
    assert.doesNotMatch(await panelText(lastJob(panel)), /\bPublicado\b/, "«Publicando» no es «Publicado»");
    await page.waitForTimeout(5200);
    await panel.getByRole("button", { name: /Actualizar estado de la publicación en Instagram/ }).click();
    await until(async () => { const actual = await panelText(lastJob(panel)); return { ok: /Publicado Instagram confirmó la publicación/.test(actual), actual, expected: "Publicado" }; }, "el segundo refresh confirma la publicación");
    assert.equal(await lastJob(panel).getByRole("button", { name: /Actualizar estado/ }).count(), 0, "un trabajo final ya no se actualiza");
    await closePanel(page);

    // ------------------------------------------------------------------------------------------------------------
    console.log("[phase:auto-refresh-clock]");
    // El reloj falso (saltos de tiempo) vive en un contexto propio por escenario: así no contamina el resto de las fases.
    const refreshCount = () => backend.appLog.filter((entry) => /\/refresh$/.test(entry.path)).length;
    const withClock = async (scenario) => {
      const clockContext = await newContext();
      const clockPage = await newPage(clockContext);
      await clockPage.clock.install();
      await open(clockPage);
      try { await scenario(clockPage); } finally { await clockContext.close(); }
    };

    await withClock(async (clockPage) => {
      const clockPanel = await openPublish(clockPage);
      await publish(clockPage, clockPanel, "marca_ig", "Publicar Reel", "Confirmar y publicar en Instagram");
      assert.equal(refreshCount(), 0);
      await clockPage.clock.fastForward(40_000);
      await clockPage.waitForTimeout(200);
      assert.equal(refreshCount(), 0, "antes de 60 s no se consulta");
      await clockPage.clock.fastForward(30_000);
      await until(async () => { const actual = refreshCount(); return { ok: actual === 1, actual, expected: 1 }; }, "a los ~62 s se consulta una vez");
      await until(async () => { const actual = await panelText(lastJob(clockPanel)); return { ok: /Publicando/.test(actual), actual, expected: "Publicando" }; }, "la consulta automática actualiza el estado");
      await clockPage.clock.fastForward(30_000);
      await clockPage.waitForTimeout(200);
      assert.equal(refreshCount(), 1, "no hay otra consulta antes de otros 60 s");

      // Pestaña oculta: no se consulta; al volver, una sola consulta y luego el ritmo normal.
      const setVisibility = (value) => clockPage.evaluate((state) => {
        Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state });
        document.dispatchEvent(new Event("visibilitychange"));
      }, value);
      await setVisibility("hidden");
      await clockPage.clock.fastForward(10 * 60_000);
      await clockPage.waitForTimeout(300);
      assert.equal(refreshCount(), 1, "con la pestaña oculta no se consulta aunque pasen 10 minutos");
      await setVisibility("visible");
      await until(async () => { const actual = refreshCount(); return { ok: actual === 2, actual, expected: 2 }; }, "al volver a estar visible se consulta una vez", 7000);
      await until(async () => { const actual = await panelText(lastJob(clockPanel)); return { ok: /Publicado Instagram confirmó/.test(actual), actual, expected: "Publicado" }; }, "se llega al resultado final");
      await clockPage.clock.fastForward(10 * 60_000);
      await clockPage.waitForTimeout(300);
      assert.equal(refreshCount(), 2, "un trabajo final no se vuelve a consultar");
    });

    // Un envío a TikTok queda en «Enviado a TikTok»: ya no avanza solo, así que tampoco se consulta solo.
    await withClock(async (clockPage) => {
      const clockPanel = await openPublish(clockPage, "Baile corto");
      await publish(clockPage, clockPanel, "marca_tt", "Enviar a TikTok", "Confirmar y enviar a TikTok");
      await clockPage.clock.fastForward(70_000);
      await until(async () => { const actual = await panelText(lastJob(clockPanel)); return { ok: /Enviado a TikTok/.test(actual), actual, expected: "Enviado a TikTok" }; }, "la consulta automática lo deja «Enviado a TikTok»");
      assert.equal(refreshCount(), 1);
      await clockPage.clock.fastForward(30 * 60_000);
      await clockPage.waitForTimeout(300);
      assert.equal(refreshCount(), 1, "«Enviado a TikTok» no se consulta de forma automática");
    });

    // Cerrar el panel cancela los timers y la consulta en vuelo.
    await withClock(async (clockPage) => {
      const clockPanel = await openPublish(clockPage);
      await publish(clockPage, clockPanel, "marca_ig", "Publicar Reel", "Confirmar y publicar en Instagram");
      const gate = backend.hold();
      backend.control.refreshGate = gate;
      await clockPage.clock.fastForward(70_000);
      await until(async () => { const actual = refreshCount(); return { ok: actual === 1, actual, expected: 1 }; }, "una consulta queda en vuelo");
      await closePanel(clockPage);
      gate.release();
      backend.control.refreshGate = null;
      await clockPage.clock.fastForward(30 * 60_000);
      await clockPage.waitForTimeout(400);
      assert.equal(refreshCount(), 1, "tras cerrar no hay más consultas, ni siquiera pasados 30 minutos");
      const reopened = await openPublish(clockPage);
      assert.match(await panelText(reopened), /Instagram · @marca_ig/, "al reabrir el historial vuelve a cargarse");
      await closePanel(clockPage);
    });

    // ------------------------------------------------------------------------------------------------------------
    console.log("[phase:no-duplicates]");
    backend.reset();
    await page.reload();
    await hydrated(page);
    panel = await openPublish(page);
    await publish(page, panel, "marca_ig", "Publicar Reel", "Confirmar y publicar en Instagram");
    await attachValid(panel, "segundo.mp4");
    await choose(panel, "marca_ig");
    assert.equal(await primary(panel, "Publicar Reel").isDisabled(), true, "con una publicación en curso en esa cuenta no se puede publicar otra");
    assert.match(await panelText(panel), /ya tiene una publicación en curso o sin confirmar/);
    assert.equal(publishingWrites().length, 2, "solo la primera publicación escribió (firma + inicio)");
    await closePanel(page);

    // ------------------------------------------------------------------------------------------------------------
    console.log("[phase:tiktok-send]");
    backend.reset();
    await page.reload();
    await hydrated(page);
    panel = await openPublish(page, "Baile corto");
    await attachValid(panel, "baile.mp4", "baile");
    await choose(panel, "marca_tt");
    const fullTikTokCaption = `Texto para copiar\n${"No recortar este texto. ".repeat(12)}😀 fin`;
    // El portapapeles nativo de Windows representa LF como CRLF; el payload y textarea se prueban sin normalizar.
    const clipboardText = () => page.evaluate(async () => (await navigator.clipboard.readText()).replaceAll("\r\n", "\n"));
    await caption(panel).fill(fullTikTokCaption);
    assert.equal(await primary(panel, "Enviar a TikTok").isEnabled(), true);
    assert.equal(await primary(panel, "Publicar Reel").count(), 0, "en TikTok nunca se ofrece «Publicar Reel»");
    const tiktokText = await panelText(panel);
    assert.match(tiktokText, /TikTok no recibe este texto/);
    assert.match(tiktokText, /Subida manual a TikTok/);
    const download = panel.getByRole("link", { name: "Descargar video" });
    assert.equal(await download.getAttribute("download"), "baile.mp4");
    assert.match(await download.getAttribute("href"), /^blob:/);
    await panel.getByRole("button", { name: "Copiar texto" }).click();
    await panel.getByText("Texto copiado.").waitFor();
    assert.equal(await clipboardText(), fullTikTokCaption, "Copiar texto copia el texto escrito");
    assert.deepEqual(appRequests(), ["GET /"], "los botones manuales no generan peticiones");
    await primary(panel, "Enviar a TikTok").click();
    const tiktokConfirm = await panelText(panel);
    assert.match(tiktokConfirm, /@marca_tt/);
    assert.match(tiktokConfirm, /Este texto no se envía a TikTok/);
    assert.match(tiktokConfirm, /El texto no viaja/);
    assert.match(tiktokConfirm, /ContentOS no publica en TikTok/);
    assert.doesNotMatch(tiktokConfirm, /Direct Post/i, "nunca se ofrece Direct Post");
    await primary(panel, "Confirmar y enviar a TikTok").click();
    await until(async () => { const actual = await jobRows(panel).count(); return { ok: actual === 1, actual, expected: 1 }; }, "aparece el trabajo de TikTok");
    assert.deepEqual(appRequests(), ["GET /", "POST /upload", "POST /"]);
    assert.equal(backend.state.jobs[0].platform, "tiktok");
    await panel.getByRole("button", { name: /Actualizar estado de la publicación en TikTok/ }).click();
    await until(async () => { const actual = await panelText(lastJob(panel)); return { ok: /Enviado a TikTok/.test(actual), actual, expected: "Enviado a TikTok" }; }, "TikTok queda «Enviado a TikTok»");
    const sentRow = await panelText(lastJob(panel));
    assert.doesNotMatch(sentRow, /\bPublicado\b/, "enviado a la bandeja ≠ publicado");
    assert.match(sentRow, /Abrí la app de TikTok/);
    assert.match(sentRow, /ContentOS no publica en TikTok ni confirma/);
    const receipt = panel.locator("[data-publication-receipt]");
    assert.match(await receipt.innerText(), /^Enviado a TikTok/);
    assert.doesNotMatch(await receipt.innerText(), /Pedido recibido|todavía no hay un resultado final/);
    await lastJob(panel).getByRole("button", { name: "Copiar texto" }).click();
    await lastJob(panel).getByText("Texto copiado.").waitFor();
    assert.equal(await clipboardText(), fullTikTokCaption, "el historial copia más de 160 caracteres");
    await shot(page, "panel-tiktok-sent");
    await closePanel(page);
    panel = await openPublish(page, "Baile corto");
    await lastJob(panel).getByRole("button", { name: "Copiar texto" }).click();
    await lastJob(panel).getByText("Texto copiado.").waitFor();
    assert.equal(await clipboardText(), fullTikTokCaption, "disponible al reabrir");
    await page.evaluate(() => {
      navigator.clipboard.writeText = async () => { throw new Error("Clipboard no disponible en la fixture"); };
    });
    await lastJob(panel).getByRole("button", { name: "Copiar texto" }).click();
    const manualText = lastJob(panel).getByRole("textbox", { name: "Texto completo para TikTok" });
    assert.equal(await manualText.inputValue(), fullTikTokCaption);
    assert.equal(await manualText.evaluate((element) => element === document.activeElement && element.selectionStart === 0 && element.selectionEnd === element.value.length), true);
    await page.evaluate(() => { delete navigator.clipboard.writeText; });
    await closePanel(page);

    console.log("[phase:tiktok-manual-fallback]");
    // Sin permiso video.upload: la cuenta se puede elegir, no hay envío, pero el camino manual funciona.
    backend.reset();
    panel = await openPublish(page, "Baile corto");
    await attachValid(panel, "manual.mp4");
    await choose(panel, "solo_lectura_tt");
    await caption(panel).fill("Sin permiso");
    assert.equal(await primary(panel, "Enviar a TikTok").isDisabled(), true);
    const scopeText = await panelText(panel);
    assert.match(scopeText, /todavía no autorizó el envío de videos a TikTok/);
    assert.equal(await panel.locator("label", { hasText: "solo_lectura_tt" }).getByRole("link", { name: "Ir a Configuración" }).count(), 1, "falta de permiso → enlace a Configuración");
    assert.equal(await panel.getByRole("link", { name: "Descargar video" }).count(), 1, "el camino manual existe sin permisos");
    await panel.getByRole("button", { name: "Copiar texto" }).click();
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), "Sin permiso");
    // Envío deshabilitado por configuración del servidor: se distingue del permiso y no ofrece Configuración.
    await closePanel(page);
    backend.control.tiktokTransfer = false;
    panel = await openPublish(page, "Baile corto");
    await attachValid(panel, "manual.mp4");
    await choose(panel, "marca_tt");
    assert.equal(await primary(panel, "Enviar a TikTok").isDisabled(), true);
    const configText = await panelText(panel);
    assert.match(configText, /El envío a TikTok no está habilitado en este entorno/);
    assert.equal(await panel.locator("label", { hasText: "marca_tt" }).getByRole("link").count(), 0, "falta de configuración ≠ falta de permiso: sin enlace a Configuración");
    assert.equal(await panel.getByRole("link", { name: "Descargar video" }).count(), 1, "con el envío deshabilitado el camino manual sigue");
    // Migración o servicio caído: el historial no carga, no se publica nada, pero sigue el camino manual.
    await closePanel(page);
    backend.reset();
    backend.control.listFail = true;
    panel = await openPublish(page, "Baile corto");
    await attachValid(panel, "manual.mp4");
    await choose(panel, "marca_tt");
    await caption(panel).fill("Texto manual");
    assert.match(await panelText(panel), /No pudimos cargar el historial|La publicación no está disponible en este momento/);
    assert.match(await panelText(panel), /no se puede publicar desde acá/);
    assert.equal(await primary(panel, "Enviar a TikTok").isDisabled(), true, "sin historial no se envía");
    assert.equal(await panel.getByRole("link", { name: "Descargar video" }).count(), 1, "pero el video se puede descargar");
    await panel.getByRole("button", { name: "Copiar texto" }).click();
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), "Texto manual");
    assert.deepEqual(appRequests(), ["GET /"], "con la migración caída no se hace ninguna otra petición");
    backend.control.listFail = false;
    await panel.getByRole("button", { name: "Actualizar historial" }).click();
    await until(async () => { const actual = await primary(panel, "Enviar a TikTok").isEnabled(); return { ok: actual === true, actual, expected: true }; }, "al recuperarse el historial se puede enviar");
    await closePanel(page);

    // ------------------------------------------------------------------------------------------------------------
    console.log("[phase:ambiguous-start]");
    // 1a) El servidor crea el trabajo pero corta la conexión sin responder. Chromium puede reenviar por su cuenta el POST
    //     (el servidor lo deduplica por uploadId) o se recupera con un replay manual: hay UN trabajo y UNA carga.
    backend.reset();
    backend.control.startQueue = ["drop_after_create"];
    panel = await openPublish(page);
    await attachValid(panel);
    await choose(panel, "marca_ig");
    await primary(panel, "Publicar Reel").click();
    await primary(panel, "Confirmar y publicar en Instagram").click();
    await until(async () => { const actual = await jobRows(panel).count(); return { ok: actual === 1, actual, expected: 1 }; }, "se recupera el trabajo creado aunque se cortó la conexión");
    const replayButton = (target) => target.getByRole("button", { name: "Reintentar con el mismo video" });
    if (await replayButton(panel).count()) await replayButton(panel).click();
    await panel.getByText(/Pedido recibido para Instagram/).waitFor();
    assert.equal(backend.state.jobs.length, 1, "un solo trabajo");
    assert.equal(backend.appLog.filter((entry) => /\/upload$/.test(entry.path)).length, 1, "una sola firma de carga");
    assert.equal(backend.storageLog.length, 1, "el video se subió una sola vez");
    const dropStarts = backend.appLog.filter((entry) => entry.method === "POST" && !/upload|refresh/.test(entry.path));
    assert.ok(dropStarts.length >= 1 && dropStarts.every((entry) => entry.body.uploadId === dropStarts[0].body.uploadId), "todo reenvío usa el mismo uploadId");
    await closePanel(page);

    // 1b) La respuesta nunca llega: el tiempo de espera vence (reloj controlado), se declara incierto y el historial muestra el trabajo.
    await withClock(async (clockPage) => {
      backend.control.startQueue = ["hang_after_create"];
      const hang = backend.hold();
      backend.control.hangGate = hang;
      const clockPanel = await openPublish(clockPage);
      await attachValid(clockPanel);
      await choose(clockPanel, "marca_ig");
      await primary(clockPanel, "Publicar Reel").click();
      await primary(clockPanel, "Confirmar y publicar en Instagram").click();
      await clockPanel.getByText("Enviando el pedido…").waitFor();
      await clockPanel.getByText(/Referencia de carga: [0-9a-f]{8}/).waitFor();
      await clockPage.clock.fastForward(59_000);
      await clockPage.waitForTimeout(200);
      assert.match(await panelText(clockPanel), /Enviando el pedido…/, "antes del tiempo de espera sigue esperando");
      await clockPage.clock.fastForward(2_000);
      await until(async () => { const actual = await jobRows(clockPanel).count(); return { ok: actual === 1, actual, expected: 1 }; }, "tras el tiempo de espera el historial muestra el trabajo creado");
      await clockPanel.getByText("Hay un pedido sin confirmar").waitFor();
      assert.equal(await clockPanel.locator("[data-publication-receipt]").count(), 0, "el GET no confirma el intento");
      assert.equal(backend.state.jobs.length, 1);
      assert.equal(backend.appLog.filter((entry) => entry.method === "POST" && !/upload|refresh/.test(entry.path)).length, 1, "no hubo reenvío");
      await replayButton(clockPanel).click();
      await clockPanel.getByText(/Pedido recibido para Instagram/).waitFor();
      hang.release();
    });

    // 2) El inicio falla de forma ambigua sin crear nada: se reintenta con el MISMO uploadId, sin volver a cargar el video.
    backend.reset();
    backend.control.startQueue = ["error_503_before_create"];
    panel = await openPublish(page);
    await attachValid(panel);
    await choose(panel, "marca_ig");
    await caption(panel).fill("Reintento");
    await primary(panel, "Publicar Reel").click();
    await primary(panel, "Confirmar y publicar en Instagram").click();
    await panel.getByText("Hay un pedido sin confirmar").waitFor();
    const retryText = await panelText(panel);
    assert.match(retryText, /reintentá solo este mismo pedido/);
    assert.match(retryText, /usa la misma carga, cuenta y texto/);
    assert.doesNotMatch(retryText, /cargá otro|subí otro|elegí otro video/i, "nunca se sugiere cargar otro video");
    assert.equal(await panel.getByRole("button", { name: "Publicar Reel", exact: true }).count(), 0, "mientras hay un reintento pendiente no se ofrece publicar de cero");
    await shot(page, "panel-retry");
    await panel.getByRole("button", { name: "Reintentar con el mismo video" }).click();
    await until(async () => { const actual = backend.state.jobs.length; return { ok: actual === 1, actual, expected: 1 }; }, "el reintento crea el trabajo");
    const starts = backend.appLog.filter((entry) => entry.method === "POST" && !/upload|refresh/.test(entry.path));
    assert.equal(starts.length, 2, "dos intentos de inicio");
    assert.equal(starts[0].body.uploadId, starts[1].body.uploadId, "mismo uploadId en el reintento");
    assert.equal(starts[0].body.caption, starts[1].body.caption);
    assert.equal(backend.appLog.filter((entry) => /\/upload$/.test(entry.path)).length, 1, "una sola firma de carga");
    assert.equal(backend.storageLog.length, 1, "el video se subió una sola vez");
    await panel.getByText(/Pedido recibido para Instagram/).waitFor();
    await closePanel(page);

    // 3) Un 409 puede ocurrir después de la reserva: no se libera la carga.
    backend.reset();
    backend.control.startQueue = ["error_409"];
    panel = await openPublish(page);
    await attachValid(panel);
    await choose(panel, "marca_ig");
    await primary(panel, "Publicar Reel").click();
    await primary(panel, "Confirmar y publicar en Instagram").click();
    await panel.getByText("Hay un pedido sin confirmar").waitFor();
    assert.match(await panelText(panel), /Reconecta la cuenta para publicar o consultar el estado/);
    await replayButton(panel).click();
    await panel.getByText(/Pedido recibido para Instagram/).waitFor();
    await closePanel(page);

    console.log("[phase:resume-after-close]");
    backend.reset();
    backend.control.startGate = backend.hold();
    backend.control.startQueue = ["hold_before_reserve"];
    const exactCaption = "  Texto que confirmé\n\n😀 con espacios  ";
    panel = await openPublish(page);
    await attachValid(panel, "intento.mp4");
    await choose(panel, "marca_ig");
    await caption(panel).fill(exactCaption);
    await primary(panel, "Publicar Reel").click();
    await primary(panel, "Confirmar y publicar en Instagram").click();
    await until(async () => { const actual = publishingWrites().length; return { ok: actual === 2, actual, expected: 2 }; }, "POST recibido, antes de reservar");
    await closePanel(page);
    panel = await openPublish(page, "Idea multired");
    assert.equal(await replayButton(panel).count(), 0, "otro guion no hereda el intento");
    await closePanel(page);
    panel = await openPublish(page);
    await replayButton(panel).waitFor();
    assert.equal(await fileInput(panel).count(), 0, "GET vacío no desbloquea otra carga");
    const stamp = new Date().toISOString();
    backend.state.jobs.push({
      id: crypto.randomUUID(), scriptId: SCRIPT_ID, connectionId: "ig-pub", platform: "instagram",
      uploadId: crypto.randomUUID(), caption: exactCaption, status: "published", remotePostId: "otra-publicacion",
      errorCode: null, updatedAt: stamp, createdAt: stamp, version: 5,
    });
    await primary(panel, "Actualizar historial").click();
    await lastJob(panel).waitFor();
    assert.equal(await fileInput(panel).count(), 0, "otro job de misma cuenta y caption no desbloquea");
    assert.equal(await panel.locator("[data-publication-receipt]").count(), 0);
    assert.equal(publishingWrites().length, 2, "no hay replay automático");
    await replayButton(panel).click();
    await panel.getByText(/Pedido recibido para Instagram/).waitFor();
    const sameStarts = publishingWrites().filter((entry) => entry.path.endsWith("/publications"));
    assert.equal(sameStarts.length, 2);
    assert.deepEqual(sameStarts[0].body, sameStarts[1].body);
    assert.equal(sameStarts[1].body.caption, exactCaption);
    assert.equal(backend.storageLog.length, 1);
    backend.control.startGate.release();
    await until(async () => { const actual = sameStarts[0].outcome; return { ok: actual === "existing", actual, expected: "existing" }; }, "el POST original ve el trabajo creado por replay");
    assert.equal(backend.state.jobs.filter((item) => item.uploadId === sameStarts[0].body.uploadId).length, 1);
    await closePanel(page);

    console.log("[phase:late-history]");
    backend.reset();
    backend.control.startGate = backend.hold();
    backend.control.startQueue = ["hold_before_reserve"];
    panel = await openPublish(page);
    await attachValid(panel);
    await choose(panel, "marca_ig");
    await primary(panel, "Publicar Reel").click();
    await primary(panel, "Confirmar y publicar en Instagram").click();
    await until(async () => { const actual = publishingWrites().length; return { ok: actual === 2, actual, expected: 2 }; }, "inicio en vuelo");
    const oldList = backend.hold();
    backend.control.listGate = oldList;
    await primary(panel, "Actualizar historial").click();
    await until(async () => { const actual = appRequests().filter((item) => item === "GET /").length; return { ok: actual === 2, actual, expected: 2 }; }, "GET capturó un historial vacío");
    backend.control.startGate.release();
    await panel.getByText(/Pedido recibido para Instagram/).waitFor();
    oldList.release();
    await historyIdle(page);
    await until(async () => { const actual = await primary(panel, "Actualizar historial").isEnabled(); return { ok: actual, actual, expected: true }; }, "terminó el GET viejo");
    assert.equal(await jobRows(panel).count(), 1, "el GET tardío no borra el resultado de inicio");
    await closePanel(page);

    // ------------------------------------------------------------------------------------------------------------
    console.log("[phase:upload-failures]");
    backend.reset();
    backend.control.storageMode = "forbidden";
    panel = await openPublish(page);
    await attachValid(panel);
    await choose(panel, "marca_ig");
    await primary(panel, "Publicar Reel").click();
    await primary(panel, "Confirmar y publicar en Instagram").click();
    await panel.getByText("No se pudo subir el video").waitFor();
    assert.equal(publishingWrites().filter((entry) => !/upload/.test(entry.path)).length, 0, "si la subida falla no se inicia nada");
    assert.ok(!(await panelText(panel)).includes("FAKE-SIGNED-TOKEN") && !(await panelText(panel)).includes("127.0.0.1:" + backend.state.storageOrigin.split(":").pop()), "el error no muestra la URL firmada");
    assert.equal(await primary(panel, "Publicar Reel").isEnabled(), true, "el formulario sigue completo para reintentar");
    backend.control.storageMode = "ok";
    await primary(panel, "Publicar Reel").click();
    await primary(panel, "Confirmar y publicar en Instagram").click();
    await until(async () => { const actual = await jobRows(panel).count(); return { ok: actual === 1, actual, expected: 1 }; }, "tras corregir, se publica");
    assert.equal(backend.appLog.filter((entry) => /\/upload$/.test(entry.path)).length, 2, "tras una subida fallida se pide una carga nueva (no había trabajo asociado)");
    await closePanel(page);

    backend.reset();
    backend.control.storageMode = "redirect";
    panel = await openPublish(page);
    await attachValid(panel);
    await choose(panel, "marca_ig");
    await primary(panel, "Publicar Reel").click();
    await primary(panel, "Confirmar y publicar en Instagram").click();
    await panel.getByText("No se pudo subir el video").waitFor();
    assert.equal(backend.storageLog.filter((entry) => entry.path.startsWith("/redirected/")).length, 0, "la redirección no se sigue: el video no se reenvía a otro destino");
    assert.equal(backend.state.jobs.length, 0);
    await closePanel(page);

    // ------------------------------------------------------------------------------------------------------------
    console.log("[phase:cancel-in-flight]");
    backend.reset();
    const storageGate = backend.hold();
    backend.control.storageGate = storageGate;
    panel = await openPublish(page);
    await attachValid(panel);
    await choose(panel, "marca_ig");
    await primary(panel, "Publicar Reel").click();
    await primary(panel, "Confirmar y publicar en Instagram").click();
    await panel.getByText("Subiendo el video…").waitFor();
    assert.match(await panelText(panel), /Todavía no se publicó nada/);
    assert.match(await panelText(panel), /Referencia de carga: [0-9a-f]{8}/);
    await shot(page, "panel-uploading");
    await closePanel(page);
    storageGate.release();
    backend.control.storageGate = null;
    await page.waitForTimeout(500);
    assert.equal(backend.appLog.filter((entry) => entry.method === "POST" && !/upload/.test(entry.path)).length, 0, "cerrar durante la subida cancela: nunca se inicia la publicación");
    assert.equal(backend.state.jobs.length, 0);

    // ------------------------------------------------------------------------------------------------------------
    console.log("[phase:previous-behaviour]");
    backend.reset();
    await page.reload();
    await hydrated(page);
    await page.getByRole("button", { name: SCRIPT_TITLE, exact: true }).click();
    await drawer(page).waitFor();
    assert.equal(await drawer(page).getByRole("combobox", { name: "Estado", exact: true }).count(), 1, "el selector Estado del editor sigue siendo el Select del sistema");
    assert.equal(await drawer(page).locator('[data-slot="select-trigger"]').count(), 1);
    assert.equal(await drawer(page).locator('select[aria-label="Estado"]').count(), 0, "y no volvió a ser nativo");
    assert.equal(await drawer(page).getByRole("button", { name: /^Publicar/ }).count(), 0, "el drawer no se modificó: «Publicar» vive en la fila");
    await page.keyboard.press("Escape");
    await drawer(page).waitFor({ state: "detached" });
    assert.deepEqual(appRequests(), [], "abrir el editor no consulta publicaciones");
    await page.getByRole("button", { name: "Kanban", exact: true }).click();
    assert.equal(await page.locator("button[draggable]").count() > 0, true);
    assert.equal(await page.getByRole("button", { name: /^Publicar / }).count(), 0, "Kanban no cambia");
    await page.getByRole("button", { name: "Tabla", exact: true }).click();
    assert.deepEqual(await page.evaluate(() => window.recoverableErrors), []);

    // ------------------------------------------------------------------------------------------------------------
    console.log("[phase:responsive-dark]");
    const mobileContext = await newContext({ viewport: { width: 390, height: 800 } });
    const mobile = await newPage(mobileContext);
    await open(mobile);
    panel = await openPublish(mobile);
    await attachValid(panel);
    await choose(panel, "marca_tt");
    await caption(panel).fill("Texto largo ".repeat(40));
    const metrics = await panel.evaluate((element) => {
      const box = element.getBoundingClientRect();
      const body = element.querySelector(".overflow-y-auto");
      return { left: box.left, right: box.right, width: window.innerWidth, pageOverflow: document.documentElement.scrollWidth > window.innerWidth, bodyOverflowX: body.scrollWidth > body.clientWidth + 1 };
    });
    assert.ok(metrics.left >= 0 && metrics.right <= metrics.width, `el panel cabe en 390 px: ${JSON.stringify(metrics)}`);
    assert.ok(!metrics.pageOverflow && !metrics.bodyOverflowX, `sin desborde horizontal en móvil: ${JSON.stringify(metrics)}`);
    for (const name of ["Enviar a TikTok", "Descargar video", "Copiar texto"]) {
      const target = name === "Descargar video" ? panel.getByRole("link", { name }) : panel.getByRole("button", { name });
      await target.scrollIntoViewIfNeeded();
      const box = await target.boundingBox();
      assert.ok(box && box.x >= 0 && box.x + box.width <= 390 && box.height >= 28, `«${name}» entra y se puede tocar: ${JSON.stringify(box)}`);
    }
    await shot(mobile, "panel-mobile");
    // Luminancia (0-1) de un color computado: el canvas normaliza cualquier sintaxis CSS (oklch, oklab, color()…).
    const luminanceOf = (target, property) => target.evaluate((element, name) => {
      const colorOf = getComputedStyle(element)[name];
      const context = document.createElement("canvas").getContext("2d");
      context.fillStyle = "rgb(1, 2, 3)";
      context.fillStyle = colorOf;
      context.fillRect(0, 0, 1, 1);
      const [red, green, blue] = context.getImageData(0, 0, 1, 1).data;
      if (red === 1 && green === 2 && blue === 3) throw new Error(`color no interpretable: ${colorOf}`);
      return (0.2126 * red + 0.7152 * green + 0.0722 * blue) / 255;
    }, property);
    const lightColors = { background: await luminanceOf(panel, "backgroundColor"), text: await luminanceOf(panel, "color") };
    assert.ok(lightColors.background > 0.8 && lightColors.text < 0.4, `tema claro: fondo claro y texto oscuro ${JSON.stringify(lightColors)}`);
    await mobile.evaluate(() => { document.documentElement.dataset.theme = "dark"; });
    await mobile.waitForTimeout(250);
    const darkColors = { background: await luminanceOf(panel, "backgroundColor"), text: await luminanceOf(panel, "color"), field: await luminanceOf(caption(panel), "backgroundColor") };
    assert.ok(darkColors.background < 0.35 && darkColors.text > 0.6, `tema oscuro: fondo oscuro y texto claro ${JSON.stringify(darkColors)}`);
    assert.ok(darkColors.field < 0.5, `tema oscuro: el campo de texto no queda blanco ${JSON.stringify(darkColors)}`);
    await shot(mobile, "panel-dark");
    await mobile.keyboard.press("Escape");
    await mobileContext.close();

    assert.deepEqual(problems, [], "sin errores de página ni de consola");
    console.log("[phase:done]");
  } finally {
    clearTimeout(deadline);
    await browser?.close();
    appServer?.close();
    storageServer?.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
})().catch((error) => { console.error(error); process.exit(1); });
