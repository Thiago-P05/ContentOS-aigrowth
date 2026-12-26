import { describe, expect, it } from "vitest";
import { formatMilliseconds, formatSeconds } from "@/lib/format";

describe("dashboard duration formatting", () => {
  it("never emits 60 seconds after rounding", () => {
    expect(formatSeconds(119.6)).toBe("2 m 00 s");
    expect(formatSeconds(179.6)).toBe("3 m 00 s");
    expect(formatSeconds(59.6)).toBe("1 m 00 s");
    expect(formatMilliseconds(119_999)).toBe("2 m 00 s");
    expect(formatMilliseconds(59_999)).toBe("1 m 00 s");
  });

  it("rolls minutes into hours and keeps small values readable", () => {
    expect(formatSeconds(3599.6)).toBe("1 h 00 m");
    expect(formatSeconds(3660)).toBe("1 h 01 m");
    expect(formatSeconds(9.5)).toBe("9.5 s");
    expect(formatSeconds(10.4)).toBe("10 s");
    expect(formatMilliseconds(999)).toBe("999 ms");
    expect(formatMilliseconds(12_400)).toBe("12 s");
    expect(formatSeconds(null)).toBe("\u2014");
    expect(formatMilliseconds(null)).toBe("\u2014");
  });
});
