import { describe, expect, it } from "vitest";
import { isLegacyUserAllowed } from "./legacy-allowlist";

describe("legacy allowlist", () => {
  it("uses only owner UUID when signup is enabled", () => {
    const config = { allowedId: "owner", allowedEmail: "owner@example.com", signupEnabled: true };
    expect(isLegacyUserAllowed({ id: "other", email: "owner@example.com" }, config)).toBe(false);
    expect(isLegacyUserAllowed({ id: "owner", email: "other@example.com" }, config)).toBe(true);
  });
  it("preserves legacy email matching while signup is disabled", () => {
    expect(isLegacyUserAllowed({ id: "other", email: " Owner@Example.com " },
      { allowedEmail: "owner@example.com", signupEnabled: false })).toBe(true);
  });
});
