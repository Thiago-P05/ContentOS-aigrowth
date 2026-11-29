import { afterEach, describe, expect, it, vi } from "vitest";
import { enforceWorkspaceRouteSecurity } from "./request-security";

vi.mock("@/lib/env", () => ({ env: { get APP_URL() { return process.env.APP_URL; }, UPSTASH_REDIS_REST_URL: "", UPSTASH_REDIS_REST_TOKEN: "" } }));
vi.mock("@/lib/workspace-auth", () => ({ requireWorkspaceUser: async () => ({ id: "workspace-user" }) }));
vi.mock("@/lib/server-auth", () => ({ requireAllowedUser: vi.fn() }));

describe("workspace route CSRF", () => {
  afterEach(() => vi.unstubAllEnvs());
  it("accepts the canonical origin and rejects cross-origin requests", async () => {
    vi.stubEnv("APP_URL", "http://localhost");
    const request = (origin: string) => new Request("http://localhost/api/auth/logout", { method: "POST", headers: { origin } });
    await expect(enforceWorkspaceRouteSecurity(request("http://localhost"), { bucket: "test" })).resolves.toBeUndefined();
    await expect(enforceWorkspaceRouteSecurity(request("https://evil.test"), { bucket: "test" })).rejects.toMatchObject({ status: 403 });
  });
  it("accepts internal URL only with canonical Host and Origin, ignoring forwarded headers", async () => {
    vi.stubEnv("APP_URL", "https://app.example.com");
    const request = (host: string, origin: string) => new Request("http://0.0.0.0:3000/api/auth/logout", {
      method: "POST", headers: { host, origin, "x-forwarded-host": "evil.test", "x-forwarded-proto": "http" },
    });
    await expect(enforceWorkspaceRouteSecurity(request("app.example.com", "https://app.example.com"), { bucket: "test" })).resolves.toBeUndefined();
    await expect(enforceWorkspaceRouteSecurity(request("evil.test", "https://app.example.com"), { bucket: "test" })).rejects.toMatchObject({ status: 403 });
    await expect(enforceWorkspaceRouteSecurity(request("app.example.com", "https://evil.test"), { bucket: "test" })).rejects.toMatchObject({ status: 403 });
    await expect(enforceWorkspaceRouteSecurity(request("app.example.com", "https://app.example.com/evil"), { bucket: "test" })).rejects.toMatchObject({ status: 403 });
  });
});
