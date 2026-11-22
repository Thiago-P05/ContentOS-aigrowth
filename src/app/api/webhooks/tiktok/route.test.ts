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

  function request(valid: boolean) {
    const body = JSON.stringify({ event: "authorization.removed", user: { open_id: "open-id" } });
    const timestamp = Math.floor(Date.now() / 1000).toString();
    const signature = valid ? createHmac("sha256", "test-secret").update(`${timestamp}.${body}`).digest("hex") : "invalid";
    return new Request("https://app.test/api/webhooks/tiktok", { method: "POST", body, headers: { "TikTok-Signature": `t=${timestamp},s=${signature}` } });
  }

  it("revokes the legacy and workspace identity after signature verification", async () => {
    expect((await POST(request(true))).status).toBe(200);
    expect(mocks.legacy).toHaveBeenCalledWith("open-id");
    expect(mocks.workspace).toHaveBeenCalledWith("open-id");
  });
  it("rejects an invalid signature before either update", async () => {
    expect((await POST(request(false))).status).toBe(401);
    expect(mocks.legacy).not.toHaveBeenCalled();
    expect(mocks.workspace).not.toHaveBeenCalled();
  });
  it("propagates a workspace update failure so delivery is not acknowledged", async () => {
    mocks.workspace.mockRejectedValue(new Error("database unavailable"));
    await expect(POST(request(true))).rejects.toThrow("database unavailable");
  });
});
