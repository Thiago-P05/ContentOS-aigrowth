import { describe, expect, it } from "vitest";
import {
  getDashboardComparisonTone,
  getDashboardMetricGoodDirection,
  isDashboardMetricIncreaseGood,
} from "@/lib/dashboard-metrics";

describe("dashboard metric comparison polarity", () => {
  it("marks rising lost subscribers as bad, not green", () => {
    expect(getDashboardComparisonTone("subscribersLost", 160)).toBe("danger");
    expect(getDashboardComparisonTone("subscribersLost", -20)).toBe("success");
    expect(getDashboardComparisonTone("subscribersLost", 0)).toBe("neutral");
    expect(isDashboardMetricIncreaseGood("subscribersLost")).toBe(false);
    expect(getDashboardMetricGoodDirection("subscribersLost")).toBe("down");
  });

  it("applies the same polarity to skip rate and keeps regular metrics normal", () => {
    expect(getDashboardComparisonTone("skipRate", 12)).toBe("danger");
    expect(getDashboardComparisonTone("skipRate", -5)).toBe("success");
    expect(getDashboardComparisonTone("views", 10)).toBe("success");
    expect(getDashboardComparisonTone("views", -10)).toBe("danger");
    expect(getDashboardComparisonTone("engagementRate", null)).toBe("neutral");
    expect(getDashboardMetricGoodDirection("views")).toBe("up");
  });
});
