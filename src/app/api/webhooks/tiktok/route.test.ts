import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";

const mocks = vi.hoisted(() => ({ legacy: vi.fn(), workspace: vi.fn() }));
vi.mock("@/lib/supabase/repository", () => ({ disconnectTikTokConnectionByExternalId: mocks.legacy }));
vi.mock("@/lib/workspace-connections", () => ({ revokeTikTokWorkspaceConnections: mocks.workspace }));

describe("TikTok revocation webhook", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv("TIKTOK_CLIENT_SECRET", "test-secret");
  });
  afterEach(() => vi.unstubAllEnvs());

  function request(valid: boolean, body = JSON.stringify({ event: "authorization.removed", user: { open_id: "open-id" } })) {
    const timestamp = Math.floor(Date.now() / 1000).toString();
    const signature = valid ? createHmac("sha256", "test-secret").update(`${timestamp}.${body}`).digest("hex") : "invalid";
    return new Request("https://app.test/api/webhooks/tiktok", { method: "POST", body, headers: { "TikTok-Signature": `t=${timestamp},s=${signature}` } });
  }

  it("revokes the legacy and workspace identity after signature verification", async () => {
    const response = await POST(request(true));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(mocks.legacy).toHaveBeenCalledWith("open-id");
    expect(mocks.workspace).toHaveBeenCalledWith("open-id");
    expect(mocks.legacy.mock.invocationCallOrder[0]).toBeLessThan(mocks.workspace.mock.invocationCallOrder[0]);
  });
  it("rejects an invalid signature before either update", async () => {
    const response = await POST(request(false));
    expect(response.status).toBe(401);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(mocks.legacy).not.toHaveBeenCalled();
    expect(mocks.workspace).not.toHaveBeenCalled();
  });
  it("returns a non-cacheable failure when a workspace update fails, without acknowledging it", async () => {
    mocks.workspace.mockRejectedValue(new Error("database unavailable"));
    const response = await POST(request(true));
    expect(response.status).toBe(500);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ error: "Unable to process webhook" });
  });
  it("does not read an unsigned stream", async () => {
    const req = new Request("https://app.test/api/webhooks/tiktok", { method: "POST", body: "test" });
    const getReader = vi.spyOn(req.body!, "getReader");
    const response = await POST(req);
    expect(response.status).toBe(401);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(getReader).not.toHaveBeenCalled();
    expect(mocks.legacy).not.toHaveBeenCalled();
  });
  it("accepts a signed 64KiB UTF-8 body and rejects a larger body regardless of Content-Length", async () => {
    const prefix = '{"event":"other","text":"';
    const suffix = '"}';
    const body = prefix + "é" + "x".repeat(65536 - Buffer.byteLength(prefix + "é" + suffix)) + suffix;
    expect(Buffer.byteLength(body)).toBe(65536);
    expect((await POST(request(true, body))).status).toBe(200);
    const large = request(true, body + "x");
    large.headers.set("content-length", "1");
    const response = await POST(large);
    expect(response.status).toBe(413);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(mocks.legacy).not.toHaveBeenCalled();
    expect(mocks.workspace).not.toHaveBeenCalled();
  });
  it("counts streaming bytes across chunks, aborting oversized delivery before authentication", async () => {
    const cancel = vi.fn();
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(40000));
        controller.enqueue(new Uint8Array(30000));
      },
      cancel,
    });
    const req = new Request("https://app.test/api/webhooks/tiktok", {
      method: "POST", headers: { "TikTok-Signature": "invalid" }, body, duplex: "half",
    } as RequestInit);
    const response = await POST(req);
    expect(response.status).toBe(413);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(cancel).toHaveBeenCalledOnce();
    expect(mocks.legacy).not.toHaveBeenCalled();
  });
  it("rejects malformed JSON and read failures without updating connections", async () => {
    const invalid = await POST(request(true, "{"));
    const body = new ReadableStream({ pull(controller) { controller.error(new Error("broken stream")); } });
    const broken = new Request("https://app.test/api/webhooks/tiktok", {
      method: "POST", headers: { "TikTok-Signature": "test" }, body, duplex: "half",
    } as RequestInit);
    const failedRead = await POST(broken);
    expect([invalid.status, failedRead.status]).toEqual([400, 400]);
    expect(invalid.headers.get("cache-control")).toBe("private, no-store");
    expect(failedRead.headers.get("cache-control")).toBe("private, no-store");
    expect(mocks.legacy).not.toHaveBeenCalled();
    expect(mocks.workspace).not.toHaveBeenCalled();
  });
  it("stops after a failed legacy revocation", async () => {
    mocks.legacy.mockRejectedValue(new Error("database unavailable"));
    expect((await POST(request(true))).status).toBe(500);
    expect(mocks.workspace).not.toHaveBeenCalled();
  });
});
