import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET, PATCH } from "./route";
import { SecurityError } from "@/lib/security-error";

const mocks = vi.hoisted(() => ({ user: vi.fn(), read: vi.fn(), write: vi.fn(), env: { APP_URL: "https://example.test" } }));
vi.mock("@/lib/env", () => ({ env: mocks.env }));
vi.mock("@/lib/server-auth", () => ({ requireAllowedUser: mocks.user }));
vi.mock("@/lib/supabase/admin", () => ({ getSupabaseAdmin: vi.fn() }));
vi.mock("@/lib/sync/dashboard-schedule", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/sync/dashboard-schedule")>()),
  getDashboardSchedule: mocks.read, updateDashboardSchedule: mocks.write,
}));
const schedule = { enabled: true, time: "06:00", timeZone: "America/Argentina/Buenos_Aires" };
function request(body: unknown, origin = "https://example.test") {
  return new Request("https://example.test/api/sync/schedule", {
    method: "PATCH", headers: { origin, "content-type": "application/json" }, body: JSON.stringify(body),
  });
}
describe("dashboard schedule API", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.user.mockResolvedValue({ id: "owner" });
    mocks.read.mockResolvedValue(schedule);
    mocks.write.mockImplementation(async (input) => input);
  });
  it("requires the allowed user and sends no-store on errors", async () => {
    mocks.user.mockRejectedValue(new SecurityError(401, "Unauthorized"));
    for (const response of [await GET(), await PATCH(request(schedule))]) {
      expect(response.status).toBe(401);
      expect(response.headers.get("cache-control")).toContain("no-store");
    }
    expect(mocks.read).not.toHaveBeenCalled();
    expect(mocks.write).not.toHaveBeenCalled();
  });
  it("reads and updates the complete schedule only from the configured origin", async () => {
    expect(await (await GET()).json()).toEqual(schedule);
    expect((await PATCH(request(schedule, "https://attacker.test"))).status).toBe(403);
    expect((await PATCH(request(schedule, "https://example.test.attacker.test"))).status).toBe(403);
    expect((await PATCH(request(schedule, "https://example.test:8443"))).status).toBe(403);
    const response = await PATCH(request({ ...schedule, enabled: false }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ...schedule, enabled: false });
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(mocks.write).toHaveBeenCalledTimes(1);
  });
  it("rejects missing origin, malformed JSON and invalid time, timezone, type or fields", async () => {
    const noOrigin = new Request("https://example.test/api/sync/schedule", { method: "PATCH", body: JSON.stringify(schedule) });
    expect((await PATCH(noOrigin)).status).toBe(403);
    const malformed = new Request("https://example.test/api/sync/schedule", { method: "PATCH", headers: { origin: "https://example.test" }, body: "{" });
    expect((await PATCH(malformed)).status).toBe(400);
    for (const value of [
      { ...schedule, time: "6:00" }, { ...schedule, time: "24:00" },
      { ...schedule, timeZone: "Mars/Olympus" }, { ...schedule, timeZone: "+01:00" },
      { ...schedule, enabled: "true" }, { ...schedule, extra: 1 }, null,
    ]) expect((await PATCH(request(value))).status).toBe(400);
    expect(mocks.write).not.toHaveBeenCalled();
  });
  it("exposes safe 503 if schema is unavailable", async () => {
    mocks.read.mockRejectedValue(new SecurityError(503, "Programación no disponible. Verifica la instalación de la migración."));
    const response = await GET();
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "Programación no disponible. Verifica la instalación de la migración." });
  });
  it("bounds PATCH bodies both with and without a content-length header", async () => {
    const large = "x".repeat(5000);
    const headers = { origin: "https://example.test" };
    for (const declared of [false, true]) {
      const requestHeaders = new Headers(headers);
      if (declared) requestHeaders.set("content-length", "5000");
      const response = await PATCH(new Request("https://example.test/api/sync/schedule", {
        method: "PATCH", headers: requestHeaders, body: large,
      }));
      expect(response.status).toBe(413);
      expect(response.headers.get("cache-control")).toContain("no-store");
    }
    expect(mocks.write).not.toHaveBeenCalled();
  });
});
