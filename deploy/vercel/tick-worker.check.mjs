import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import worker from "./tick-worker.mjs";

const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; });
const env = { APP_ORIGIN: "https://app.example.test", CRON_SECRET: "fake-test-secret" };

test("sends one GET with manual redirects, bearer and abort signal", async () => {
  let calls = 0;
  let cancelled = false;
  const timeout = AbortSignal.timeout;
  AbortSignal.timeout = (ms) => { assert.equal(ms, 310_000); return timeout(ms); };
  globalThis.fetch = async (url, options) => {
    calls++;
    assert.equal(url.href, "https://app.example.test/api/sync/cron");
    assert.equal(options.method, "GET");
    assert.equal(options.redirect, "manual");
    assert.equal(options.headers.Authorization, "Bearer fake-test-secret");
    assert.ok(options.signal instanceof AbortSignal);
    return new Response(new ReadableStream({ cancel() { cancelled = true; } }), { status: 200 });
  };
  try { await worker.scheduled({}, env); } finally { AbortSignal.timeout = timeout; }
  assert.equal(calls, 1);
  assert.equal(cancelled, true);
});

test("rejects bad configuration before making a request", async () => {
  globalThis.fetch = async () => assert.fail("must not fetch");
  for (const patch of [
    { APP_ORIGIN: "http://app.example.test" },
    { APP_ORIGIN: "https://user@app.example.test" },
    { APP_ORIGIN: "https://app.example.test:444" },
    { APP_ORIGIN: "https://app.example.test/path" },
    { APP_ORIGIN: "https://app.example.test?token=x" },
    { CRON_SECRET: "" }, { CRON_SECRET: "x\ny" },
  ]) await assert.rejects(worker.scheduled({}, { ...env, ...patch }), /invalid configuration/);
});

test("rejects redirects, auth errors and upstream errors without leaking details", async () => {
  for (const status of [302, 401, 500]) {
    globalThis.fetch = async () => new Response("sensitive", { status });
    await assert.rejects(worker.scheduled({}, env), { message: "tick: request failed or returned non-2xx" });
  }
  globalThis.fetch = async () => { throw new Error("sensitive upstream exception"); };
  await assert.rejects(worker.scheduled({}, env), { message: "tick: request failed or returned non-2xx" });
});
