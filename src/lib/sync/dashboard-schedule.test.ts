import { beforeEach, describe, expect, it, vi } from "vitest";
import { claimDashboardSchedule, getDashboardSchedule, isDashboardScheduleEligible, parseDashboardSchedule, updateDashboardSchedule } from "./dashboard-schedule";

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), single: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({
  getSupabaseAdmin: () => ({
    rpc: mocks.rpc,
    from: () => ({ select: () => ({ eq: () => ({ single: mocks.single }) }) }),
  }),
}));
const schedule = { enabled: true, time: "06:00", timeZone: "America/Argentina/Buenos_Aires" };

describe("dashboard schedule storage", () => {
  beforeEach(() => { vi.resetAllMocks(); });
  it("reads persisted schedule and validates the time zone at runtime", async () => {
    mocks.single.mockResolvedValue({ data: { enabled: true, local_time: "06:00:00", time_zone: schedule.timeZone }, error: null });
    await expect(getDashboardSchedule()).resolves.toEqual(schedule);
    expect(parseDashboardSchedule({ ...schedule, timeZone: "UTC" }).timeZone).toBe("UTC");
    expect(() => parseDashboardSchedule({ ...schedule, timeZone: "Not/AZone" })).toThrow();
  });
  it("fails closed with a safe 503 when tables or claim function are missing", async () => {
    mocks.single.mockResolvedValue({ data: null, error: { code: "42P01", message: "secret table details" } });
    mocks.rpc.mockResolvedValue({ data: null, error: { code: "PGRST202", message: "secret function details" } });
    for (const operation of [getDashboardSchedule(), isDashboardScheduleEligible(), claimDashboardSchedule(), updateDashboardSchedule(schedule)]) {
      await expect(operation).rejects.toMatchObject({ status: 503, publicMessage: "Programación no disponible. Verifica la instalación de la migración." });
    }
  });
  it("maps timezone disagreement with PostgreSQL to validation error", async () => {
    mocks.rpc.mockResolvedValue({ error: { code: "22023" } });
    await expect(updateDashboardSchedule(schedule)).rejects.toMatchObject({ status: 400 });
  });
});
