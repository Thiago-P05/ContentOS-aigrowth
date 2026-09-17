import { format } from "date-fns";
import { describe, expect, it } from "vitest";
import { calendarDayKey, indexByCalendarDay } from "./calendar-day-index";

describe("calendar day index", () => {
  it("retains source order for scripts and content on the same local day", () => {
    const day = new Date(2026, 2, 15, 9);
    const dayKey = format(day, "yyyy-MM-dd");
    const scripts = [
      { id: "script-first", scheduledAt: new Date(2026, 2, 15, 9).toISOString() },
      { id: "script-second", scheduledAt: new Date(2026, 2, 15, 13).toISOString() },
    ];
    const content = [
      { id: "content-first", publishedAt: new Date(2026, 2, 15, 10).toISOString() },
      { id: "content-second", publishedAt: new Date(2026, 2, 15, 14).toISOString() },
    ];

    const scriptsByDay = indexByCalendarDay(scripts, (script) => script.scheduledAt);
    const contentByDay = indexByCalendarDay(content, (item) => item.publishedAt);

    expect(scriptsByDay.get(dayKey)?.map((script) => script.id)).toEqual(["script-first", "script-second"]);
    expect(contentByDay.get(dayKey)?.map((item) => item.id)).toEqual(["content-first", "content-second"]);
  });

  it("excludes null and invalid scheduled dates without throwing", () => {
    const scripts = [
      { id: "missing", scheduledAt: null },
      { id: "invalid", scheduledAt: "not-a-date" },
      { id: "scheduled", scheduledAt: new Date(2026, 2, 15, 9).toISOString() },
    ];

    expect(() => indexByCalendarDay(scripts, (script) => script.scheduledAt)).not.toThrow();
    expect(calendarDayKey(null)).toBeNull();
    expect(calendarDayKey("not-a-date")).toBeNull();
    expect([...indexByCalendarDay(scripts, (script) => script.scheduledAt).values()].flat().map((script) => script.id)).toEqual(["scheduled"]);
  });

  it("matches the previous local-date boundary behavior", () => {
    const visibleDay = new Date(2026, 2, 15);
    const firstMinute = new Date(2026, 2, 15, 0, 1).toISOString();
    const previousMinute = new Date(2026, 2, 14, 23, 59).toISOString();
    const visibleDayKey = format(visibleDay, "yyyy-MM-dd");

    expect(new Date(firstMinute).toDateString()).toBe(visibleDay.toDateString());
    expect(calendarDayKey(firstMinute)).toBe(visibleDayKey);
    expect(new Date(previousMinute).toDateString()).not.toBe(visibleDay.toDateString());
    expect(calendarDayKey(previousMinute)).not.toBe(visibleDayKey);
  });

  it("indexes noon-UTC scheduled scripts on the expected day in this runtime", () => {
    const day = new Date(2026, 2, 15);
    const dayKey = format(day, "yyyy-MM-dd");
    const scheduledAt = `${dayKey}T12:00:00.000Z`;
    const scripts = [{ id: "noon-utc", scheduledAt }];

    expect(new Date(scheduledAt).toDateString()).toBe(day.toDateString());
    expect(calendarDayKey(scheduledAt)).toBe(dayKey);
    expect(indexByCalendarDay(scripts, (script) => script.scheduledAt).get(dayKey)).toEqual(scripts);
  });
});
