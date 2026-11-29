/* Standalone local fixture: node script-editor-browser-harness.cjs. No application server or credentials. */
/* eslint-disable @typescript-eslint/no-require-imports */
const { build } = require("esbuild");
const { chromium } = require("playwright");
const http = require("node:http");
const assert = require("node:assert/strict");
const path = require("node:path");

(async () => {
  let browser, server;
  const deadline = setTimeout(() => { console.error("[phase:timeout]"); process.exit(1); }, 90000);
  try {
    console.log("[phase:bundle]");
    const result = await build({
      entryPoints: [path.join(__dirname, "script-editor-browser-fixture.tsx")],
      bundle: true, write: false, platform: "browser", format: "iife", outfile: path.join(__dirname, "fixture.js"),
      alias: { "@": path.resolve(__dirname, "../../") },
      loader: { ".css": "css" }, define: { "process.env.NODE_ENV": '"development"' },
    });
    const js = result.outputFiles.find((file) => file.path.endsWith(".js")).text;
    const css = result.outputFiles.find((file) => file.path.endsWith(".css"))?.text ?? "";
    server = http.createServer((req, res) => {
      if (req.url === "/bundle.js") { res.writeHead(200, { "content-type": "text/javascript" }); res.end(js); }
      else { res.writeHead(200, { "content-type": "text/html" }); res.end(`<!doctype html><meta charset="utf-8"><style>${css}</style><div id="app"></div><script src="/bundle.js"></script>`); }
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const origin = `http://127.0.0.1:${server.address().port}`;
    console.log("[phase:launch]");
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage();
    const pageErrors = [];
    page.on("pageerror", (error) => { pageErrors.push(error.message); console.error("[pageerror]", error.message); });
    const open = async (content = "", uploads = true) => {
      await page.goto(`${origin}/?content=${encodeURIComponent(content)}&uploads=${uploads ? "yes" : "no"}`);
      const editor = page.getByRole("textbox", { name: "Contenido del guion" });
      await editor.waitFor();
      return editor;
    };
    const saves = () => page.evaluate(() => window.saves);
    console.log("[phase:existing]");
    let editor = await open("## HOLA\n\n**Texto**");
    assert.equal(await editor.locator("h2").textContent(), "HOLA");
    assert.equal(await editor.locator("strong").textContent(), "Texto");
    await editor.click();
    await page.keyboard.press("ArrowLeft");
    await page.waitForTimeout(800);
    assert.equal((await saves()).length, 0);
    editor = await open("* uno\n* dos");
    await editor.click();
    await page.getByRole("button", { name: "Cerrar editor" }).click();
    assert.equal(await page.evaluate(() => window.closeCount), 1);
    assert.equal((await saves()).length, 0);
    console.log("[phase:no-help]");
    editor = await open();
    assert.equal(await page.getByText("sin formato HTML externo", { exact: false }).count(), 0);
    assert.equal(await editor.getAttribute("aria-describedby"), null);
    console.log("[phase:panel-expand]");
    editor = await open();
    await editor.click();
    await page.keyboard.type("persiste");
    const editorNode = await editor.elementHandle();
    const toggle = page.getByRole("button", { name: "Expandir panel" });
    assert.equal(await toggle.getAttribute("aria-expanded"), "false");
    assert.equal(await toggle.getAttribute("aria-controls"), await page.getByRole("dialog", { name: "Editor de guion" }).getAttribute("id"));
    await toggle.focus();
    await page.keyboard.press("Enter");
    const collapse = page.getByRole("button", { name: "Contraer panel" });
    assert.equal(await collapse.getAttribute("aria-expanded"), "true");
    await page.keyboard.press("Space");
    assert.equal(await toggle.getAttribute("aria-expanded"), "false");
    assert.equal(await toggle.evaluate((node) => node === document.activeElement), true);
    assert.equal(await editorNode.evaluate((node) => node.isConnected), true);
    assert.equal(await editor.textContent(), "persiste");
    await page.waitForFunction(() => window.saves.some((save) => save.document.blocks[0].content === "persiste"), null, { timeout: 5000 });
    console.log("[phase:heading-enter-undo]");
    editor = await open();
    await editor.click();
    await page.keyboard.press("Enter");
    await page.waitForTimeout(800);
    assert.equal((await saves()).length, 0);
    editor = await open();
    await editor.click();
    await page.keyboard.type("# Titulo");
    assert.equal(await editor.locator("h1").textContent(), "Titulo");
    editor = await open();
    await editor.click();
    await page.keyboard.type("## Hola");
    assert.equal(await editor.locator("h2").textContent(), "Hola");
    await page.keyboard.press("Enter");
    await page.keyboard.type("Mundo");
    await page.keyboard.press("Control+s");
    await page.waitForFunction(() => window.saves.length > 0);
    const last = (await saves()).at(-1).document.blocks[0].content;
    assert.equal(last, "## Hola\n\nMundo");
    await page.keyboard.press("Control+z");
    await page.waitForTimeout(100);
    assert.notEqual(await editor.textContent(), "HolaMundo");
    editor = await open(last);
    assert.equal(await editor.locator("h2").textContent(), "Hola");
    assert.equal(await editor.locator("p").first().textContent(), "Mundo");
    await editor.locator("h2").click();
    await page.keyboard.press("End");
    await page.keyboard.type(" editado");
    await page.waitForFunction(() => window.saves.some((save) => save.document.blocks[0].content === "## Hola editado\n\nMundo"), null, { timeout: 5000 });
    const edited = (await saves()).at(-1).document.blocks[0].content;
    assert.equal(edited, "## Hola editado\n\nMundo");
    editor = await open(edited);
    assert.equal(await editor.locator("h2").textContent(), "Hola editado");
    console.log("[phase:paste]");
    editor = await open();
    await editor.click();
    await page.evaluate(() => {
      const data = new DataTransfer();
      data.setData("text/plain", "## Pegado\n\n- uno\n- dos");
      document.querySelector(".ProseMirror").dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: data }));
    });
    assert.equal(await editor.locator("h2").textContent(), "Pegado");
    assert.equal(await editor.locator("li").count(), 2);
    console.log("[phase:remote-safety]");
    let externalRequests = 0;
    await page.route("**/*", (route) => {
      if (!route.request().url().startsWith(origin)) { externalRequests++; console.log("[external-request]", route.request().url()); return route.abort(); }
      return route.continue();
    });
    editor = await open("![remota](https://example.invalid/imagen.png)");
    assert.equal(await editor.locator('img[src^="http"], img[src^="//"]').count(), 0);
    await editor.click();
    await page.evaluate(() => {
      const data = new DataTransfer();
      data.setData("text/plain", "Copiado");
      data.setData("text/html", '<p><strong>Copiado</strong><img src="https://example.invalid/otra.png"></p>');
      document.querySelector(".ProseMirror").dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: data }));
    });
    await page.waitForTimeout(200);
    assert.equal(externalRequests, 0);
    console.log("[phase:list-enter]");
    editor = await open();
    await editor.click();
    await page.keyboard.type("- uno");
    await page.keyboard.press("Enter");
    await page.keyboard.type("dos");
    assert.equal(await editor.locator("li").count(), 2);
    assert.equal(await page.getByRole("alert").count(), 0);
    await page.keyboard.press("Control+s");
    await page.waitForFunction(() => window.saves.length > 0);
    assert.match((await saves()).at(-1).document.blocks[0].content, /uno[\s\S]*dos/);
    console.log("[phase:serialization-guard]");
    editor = await open();
    await editor.click();
    await page.keyboard.type("x");
    await page.keyboard.press("Control+b");
    await page.keyboard.press("Shift+Enter");
    await page.getByText("No se puede guardar este formato", { exact: false }).waitFor({ timeout: 3000 });
    assert.equal(await page.getByRole("button", { name: "Guardar ahora" }).isDisabled(), true);
    assert.equal(await editor.getAttribute("aria-describedby"), "script-editor-error");
    await page.keyboard.press("Control+s");
    await page.getByRole("button", { name: "Cerrar editor" }).click();
    await page.keyboard.press("Escape");
    await page.waitForTimeout(800);
    assert.equal((await saves()).length, 0);
    assert.equal(await page.evaluate(() => window.closeCount), 0);
    await editor.click();
    await page.keyboard.press("Control+z");
    await page.getByText("No se puede guardar este formato", { exact: false }).waitFor({ state: "hidden", timeout: 3000 });
    assert.equal(await page.getByRole("button", { name: "Guardar ahora" }).isEnabled(), true);
    assert.equal(await editor.getAttribute("aria-describedby"), null);
    console.log("[phase:pending-save-guard]");
    editor = await open();
    await page.evaluate(() => { window.holdSave = true; });
    await editor.click();
    await page.keyboard.type("x");
    await page.keyboard.press("Control+s");
    await page.waitForFunction(() => typeof window.releaseSave === "function");
    await page.keyboard.press("Control+b");
    await page.keyboard.press("Shift+Enter");
    await page.getByText("No se puede guardar este formato", { exact: false }).waitFor({ timeout: 3000 });
    await page.getByRole("button", { name: "Cerrar editor" }).click();
    await page.evaluate(() => { window.holdSave = false; window.releaseSave(); });
    await page.waitForTimeout(200);
    assert.equal(await page.evaluate(() => window.closeCount), 0);
    await editor.click();
    await page.keyboard.press("Control+z");
    await page.getByText("No se puede guardar este formato", { exact: false }).waitFor({ state: "hidden", timeout: 3000 });
    console.log("[phase:attachment]");
    editor = await open();
    await editor.click();
    await page.keyboard.type("antes");
    await page.locator('input[type="file"]').setInputFiles({ name: "a.png", mimeType: "image/png", buffer: Buffer.from("test") });
    await page.waitForFunction(() => typeof window.resolveUpload === "function");
    await editor.click();
    await page.keyboard.type(" después");
    await page.getByRole("button", { name: "Cerrar editor" }).click();
    assert.equal(await page.evaluate(() => window.closeCount), 0);
    await page.evaluate(() => window.resolveUpload());
    await page.getByLabel("Eliminar Adjunto").waitFor();
    await page.keyboard.press("Control+s");
    await page.waitForFunction(() => window.saves.some((s) => s.document.images.length));
    const attachmentSave = (await saves()).at(-1).document;
    assert.equal(attachmentSave.blocks[0].content, "antes después");
    assert.equal(attachmentSave.images.length, 1);
    editor = await open("", false);
    assert.equal(await page.getByRole("button", { name: "Agregar imagen" }).count(), 0);
    await editor.click();
    await page.evaluate(() => {
      const data = new DataTransfer();
      data.items.add(new File(["x"], "a.png", { type: "image/png" }));
      document.querySelector(".ProseMirror").dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: data }));
    });
    assert.equal(await page.evaluate(() => typeof window.resolveUpload), "undefined");
    assert.deepEqual(pageErrors, []);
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
