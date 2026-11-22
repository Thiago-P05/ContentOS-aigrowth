import { describe, expect, it } from "vitest";
import { isSignupEnabled } from "./signup-enabled";

describe("isSignupEnabled", () => {
  it("is open when no legacy allowlist is configured", () => {
    expect(isSignupEnabled({})).toBe(true);
    expect(isSignupEnabled({ ALLOWED_USER_ID: "", ALLOWED_USER_EMAIL: "" })).toBe(true);
    expect(isSignupEnabled({ ALLOWED_USER_ID: "  ", ALLOWED_USER_EMAIL: "  " })).toBe(true);
  });

  it("is closed as soon as an allowlist exists, unless signup is explicitly enabled", () => {
    expect(isSignupEnabled({ ALLOWED_USER_ID: "abc" })).toBe(false);
    expect(isSignupEnabled({ ALLOWED_USER_EMAIL: "dueña@example.com" })).toBe(false);
    expect(isSignupEnabled({ ALLOWED_USER_ID: "abc", CONTENTOS_ENABLE_SIGNUP: "false" })).toBe(false);
    expect(isSignupEnabled({ ALLOWED_USER_ID: "abc", CONTENTOS_ENABLE_SIGNUP: "TRUE" })).toBe(false);
  });

  it("is open when explicitly enabled, even with an allowlist", () => {
    expect(isSignupEnabled({ ALLOWED_USER_ID: "abc", CONTENTOS_ENABLE_SIGNUP: "true" })).toBe(true);
    expect(isSignupEnabled({ ALLOWED_USER_EMAIL: "a@b.co", CONTENTOS_ENABLE_SIGNUP: "true" })).toBe(true);
  });

  it("reads process.env by default", () => {
    expect(typeof isSignupEnabled()).toBe("boolean");
  });
});
