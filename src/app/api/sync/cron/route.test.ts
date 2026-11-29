import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET, HEAD } from "./route";
import { SecurityError } from "@/lib/security-error";

const mocks = vi.hoisted(() => ({
  env: { CRON_SECRET: "secret" as string | undefined },
  scheduled: vi.fn(), full: vi.fn(),
}));
vi.mock("@/lib/env", () => ({ env: mocks.env }));
vi.mock("@/lib/sync/run-full-sync", () => ({ runScheduledDashboardSync: mocks.scheduled, runFullSync: mocks.full }));

function request(token?: string) {
  return new Request("https://example.test/api/sync/cron", { headers: token ? { authorization: token } : {} });
}

describe("dashboard cron", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.env.CRON_SECRET = "secret";
  });
  afterEach(() => vi.restoreAllMocks());

  it("rejects absent, wrong, unconfigured and byte-length mismatched secrets without side effects", async () => {
    for (const [secret, token] of [["secret", undefined], ["secret", "Bearer wrong"], ["", "Bearer "], ["é", "Bearer aa"]] as const) {
      mocks.env.CRON_SECRET = secret;
      const response = await GET(request(token));
      expect(response.status).toBe(401);
      expect(response.headers.get("cache-control")).toContain("no-store");
    }
    expect(mocks.scheduled).not.toHaveBeenCalled();
  });

  it("returns only a count even if the result includes sensitive warnings", async () => {
    const marker = "SENSITIVE-provider-id-token";
    mocks.scheduled.mockResolvedValue({ status: "completed", warningCount: 2, warnings: [marker], payload: marker });
    const response = await GET(request("Bearer secret"));
    const body = await response.text();
    expect(JSON.parse(body)).toEqual({ status: "completed", warningCount: 2 });
    expect(body).not.toContain(marker);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(mocks.full).not.toHaveBeenCalled();
  });

  it("logs only a structured fixed event and returns a fixed error for provider and SecurityError messages", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    for (const error of [new Error("SENSITIVE-provider-token"), new SecurityError(502, "SENSITIVE-account-id")]) {
      mocks.scheduled.mockRejectedValueOnce(error);
      const response = await GET(request("Bearer secret"));
      expect(response.status).toBe(500);
      expect(await response.json()).toEqual({ error: "No se pudo ejecutar el sync." });
      expect(response.headers.get("cache-control")).toContain("no-store");
    }
    expect(log.mock.calls).toEqual([
      [{ event: "scheduled_dashboard_sync", phase: "failed" }],
      [{ event: "scheduled_dashboard_sync", phase: "failed" }],
    ]);
    expect(JSON.stringify(log.mock.calls)).not.toContain("SENSITIVE");
  });

  it("skips without exposing other fields and does not synthesize a side-effecting HEAD", async () => {
    mocks.scheduled.mockResolvedValue({ status: "skipped", payload: "SENSITIVE" });
    expect(await (await GET(request("Bearer secret"))).json()).toEqual({ status: "skipped" });
    expect(HEAD().status).toBe(405);
    expect(mocks.scheduled).toHaveBeenCalledTimes(1);
  });
});
