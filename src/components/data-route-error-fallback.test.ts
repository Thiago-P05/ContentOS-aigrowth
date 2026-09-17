import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("data route error boundaries", () => {
  it("keeps client signatures and never renders internal error details", () => {
    const files = [
      "src/components/data-route-error-fallback.tsx",
      "src/app/dashboard/error.tsx",
      "src/app/content/error.tsx",
      "src/app/workbench/error.tsx",
    ];

    for (const file of files) {
      const source = readFileSync(file, "utf8");
      expect(source.startsWith("\"use client\";")).toBe(true);
      expect(source).not.toMatch(/\{error\.message\}/);
      expect(source).not.toMatch(/\{error\.stack\}/);
      expect(source).not.toMatch(/\{error\.digest\}/);
    }
  });
});
