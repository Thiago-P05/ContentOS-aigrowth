import { format } from "date-fns";

export type CalendarDayValue = string | Date | null | undefined;

export function calendarDayKey(value: CalendarDayValue): string | null {
  if (value === null || value === undefined) return null;

  const date = value instanceof Date ? new Date(value.getTime()) : new Date(value);
  if (Number.isNaN(date.getTime())) return null;

  return format(date, "yyyy-MM-dd");
}

export function indexByCalendarDay<T>(
  values: readonly T[],
  getScheduledAt: (value: T) => CalendarDayValue
): Map<string, T[]> {
  const valuesByDay = new Map<string, T[]>();

  for (const value of values) {
    const dayKey = calendarDayKey(getScheduledAt(value));
    if (!dayKey) continue;

    const existingValues = valuesByDay.get(dayKey);
    if (existingValues) {
      existingValues.push(value);
    } else {
      valuesByDay.set(dayKey, [value]);
    }
  }

  return valuesByDay;
}
