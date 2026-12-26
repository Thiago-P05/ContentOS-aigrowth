import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { POST as brief } from "./[id]/brief/route";
import { POST as disconnect } from "./[id]/disconnect/route";

const mocks = vi.hoisted(() => ({ secure: vi.fn(), brief: vi.fn(), list: vi.fn(), credentials: vi.fn(), disconnect: vi.fn() }));
vi.mock("@/lib/request-security", () => ({ enforceApiRouteSecurity: mocks.secure, logRouteError: vi.fn() }));
vi.mock("@/lib/supabase/repository", () => ({
  upsertPlatformConnectionBrief: mocks.brief,
  listPlatformConnections: mocks.list,
  getPlatformConnectionCredentials: mocks.credentials,
  disconnectPlatformConnection: mocks.disconnect,
}));
vi.mock("@/lib/oauth", () => ({ revokeTikTokToken: vi.fn(), revokeYouTubeToken: vi.fn() }));
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("APP_URL", "https://app.example.com");
  mocks.secure.mockResolvedValue(undefined);
  mocks.list.mockResolvedValue([]);
  mocks.credentials.mockResolvedValue(null);
});
afterEach(() => vi.unstubAllEnvs());
it("keeps account form redirects canonical and query-encodes the id", async () => {
  const request = () => new Request("http://0.0.0.0:3000/api/account/connections/id/brief", {
    method: "POST", headers: { host: "app.example.com", "x-forwarded-host": "evil.test" },
    body: new URLSearchParams({ offer: "test" }),
  });
  const params = { params: Promise.resolve({ id: "id&injected=1" }) };
  const saved = await brief(request(), params);
  expect(saved.status).toBe(303);
  expect(saved.headers.get("location")).toBe("https://app.example.com/account?briefSaved=id%26injected%3D1");
  const disconnected = await disconnect(request(), params);
  expect(disconnected.status).toBe(303);
  expect(disconnected.headers.get("location")).toBe("https://app.example.com/account?disconnected=1");
});
