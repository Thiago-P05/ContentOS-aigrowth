import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

type VercelConfig = {
  crons?: Array<{ path: string; schedule: string }>;
};

function readVercelConfig(): VercelConfig {
  return JSON.parse(readFileSync(resolve(process.cwd(), "vercel.json"), "utf8")) as VercelConfig;
}

describe("Vercel native cron config", () => {
  it("invokes only the authenticated dashboard sync once a day at 09:00 UTC", () => {
    const config = readVercelConfig();

    expect(config.crons).toEqual([
      { path: "/api/sync/cron", schedule: "0 9 * * *" },
    ]);

    const schedule = config.crons?.[0]?.schedule ?? "";
    const [minute, hour, dayOfMonth, month, dayOfWeek] = schedule.split(" ");
    expect([minute, hour, dayOfMonth, month, dayOfWeek]).toEqual(["0", "9", "*", "*", "*"]);

    // 09:00 UTC es 06:00 en America/Argentina/Buenos_Aires, default del scheduler.
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: "America/Argentina/Buenos_Aires",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(new Date("2026-01-15T09:00:00.000Z"));
    const localTime = parts
      .filter((part) => part.type === "hour" || part.type === "minute")
      .map((part) => part.value)
      .join(":");
    expect(localTime).toBe("06:00");
  });
});
