import { describe, expect, it, vi } from "vitest";
import { enforceWorkspaceRouteSecurity } from "./request-security";

vi.mock("@/lib/env", () => ({ env: { APP_URL: "http://localhost", UPSTASH_REDIS_REST_URL: "", UPSTASH_REDIS_REST_TOKEN: "" } }));
vi.mock("@/lib/workspace-auth", () => ({ requireWorkspaceUser: async () => ({ id: "workspace-user" }) }));
vi.mock("@/lib/server-auth", () => ({ requireAllowedUser: vi.fn() }));

describe("workspace route CSRF", () => {
  it("accepts the canonical origin and rejects cross-origin requests", async () => {
    const request = (origin: string) => new Request("http://localhost/api/auth/logout", { method: "POST", headers: { origin } });
    await expect(enforceWorkspaceRouteSecurity(request("http://localhost"), { bucket: "test" })).resolves.toBeUndefined();
    await expect(enforceWorkspaceRouteSecurity(request("https://evil.test"), { bucket: "test" })).rejects.toMatchObject({ status: 403 });
  });
});
