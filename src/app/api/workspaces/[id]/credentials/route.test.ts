import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET, PATCH } from "./route";
import { SecurityError } from "@/lib/security-error";
import { CREDENTIAL_KEYS } from "@/lib/workspace-credential-types";

const mocks = vi.hoisted(() => ({ status: vi.fn(), save: vi.fn() }));
vi.mock("@/lib/workspace-credentials", () => ({ getWorkspaceCredentialStatus: mocks.status, saveWorkspaceCredentials: mocks.save }));
const context = { params: Promise.resolve({ id: "11111111-1111-4111-8111-111111111111" }) };
function patch(body: string, origin = "https://app.test") {
  return new Request("https://app.test", { method: "PATCH", headers: { origin, "content-type": "application/json" }, body });
}
describe("credentials API", () => {
  beforeEach(() => vi.resetAllMocks());
  it("returns only the status shape, with no-store", async () => {
    const status = Object.fromEntries(CREDENTIAL_KEYS.map((key) => [key, { configured: key === "INSTAGRAM_CLIENT_SECRET" }]));
    mocks.status.mockResolvedValue(status);
    const result = await GET(new Request("https://app.test"), context);
    expect(result.headers.get("cache-control")).toContain("no-store");
    expect(await result.json()).toEqual({ credentials: status });
  });
  it("rejects CSRF, unknown fields, invalid values and excessive streaming bodies", async () => {
    expect((await PATCH(patch("{}", "https://evil.test"), context)).status).toBe(403);
    for (const body of ['{"credentials":{"APP_URL":"x"}}', '{"credentials":{"OPENROUTER_API_KEY_ANALYSIS":1}}', '{"credentials":{},"extra":1}', '{"credentials":[]}', '{"credentials":{"OPENROUTER_API_KEY_ANALYSIS":"' + "x".repeat(4097) + '"}}']) {
      const result = await PATCH(patch(body), context);
      expect(result.status).toBe(400);
      expect(result.headers.get("cache-control")).toContain("no-store");
    }
    expect((await PATCH(patch("x".repeat(65537)), context)).status).toBe(413);
    expect(mocks.save).not.toHaveBeenCalled();
  });
  it("saves only nonempty values and returns 204 without leaking values", async () => {
    const result = await PATCH(patch('{"credentials":{"INSTAGRAM_CLIENT_SECRET":"secret","YOUTUBE_CLIENT_ID":"  "}}'), context);
    expect(result.status).toBe(204);
    expect(result.headers.get("cache-control")).toContain("no-store");
    expect(await result.text()).toBe("");
    expect(mocks.save).toHaveBeenCalledWith((await context.params).id, { INSTAGRAM_CLIENT_SECRET: "secret" });
  });
  it("rejects nonblank control characters and still omits blank strings", async () => {
    for (const value of ["valid\u0000invalid", "valid\ninvalid", "valid\u007finvalid", "valid\u009finvalid"]) {
      const result = await PATCH(patch(JSON.stringify({ credentials: { INSTAGRAM_CLIENT_ID: value } })), context);
      expect(result.status).toBe(400);
      expect(result.headers.get("cache-control")).toContain("no-store");
    }
    expect(mocks.save).not.toHaveBeenCalled();
    const result = await PATCH(patch(JSON.stringify({ credentials: { INSTAGRAM_CLIENT_ID: " \n\t" } })), context);
    expect(result.status).toBe(204);
    expect(mocks.save).toHaveBeenCalledWith((await context.params).id, {});
  });
  it("returns no-store for missing session and foreign workspace", async () => {
    for (const status of [401, 404]) {
      mocks.status.mockRejectedValue(new SecurityError(status, "error"));
      const result = await GET(new Request("https://app.test"), context);
      expect(result.status).toBe(status);
      expect(result.headers.get("cache-control")).toContain("no-store");
      mocks.save.mockRejectedValue(new SecurityError(status, "error"));
      const write = await PATCH(patch('{"credentials":{"OPENROUTER_API_KEY_ANALYSIS":"hidden"}}'), context);
      expect(write.status).toBe(status);
      expect(write.headers.get("cache-control")).toContain("no-store");
      expect(await write.text()).not.toContain("hidden");
    }
  });
});
