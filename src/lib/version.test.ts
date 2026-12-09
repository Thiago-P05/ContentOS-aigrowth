import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CONTENTOS_VERSION } from "@/lib/version";

describe("application version", () => {
  it("matches package.json", () => {
    const packageJson = JSON.parse(
      readFileSync(new URL("../../package.json", import.meta.url), "utf8"),
    ) as { version?: unknown };

    expect(packageJson.version).toBe(CONTENTOS_VERSION);
  });
});
