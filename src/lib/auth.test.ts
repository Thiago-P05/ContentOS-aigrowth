import { describe, expect, it } from "vitest";
import { normalizeRedirectPath } from "@/lib/auth";

describe("normalizeRedirectPath", () => {
  it.each([
    "/",
    "/workspaces",
    "/scripts/abc?tab=edit&sort=recent#section",
    "/a/../b?next=%2F%2Fexample.com#details",
    "/ruta con espacios?texto=hola mundo",
  ])("preserva rutas internas legítimas: %s", (value) => {
    expect(normalizeRedirectPath(value)).toBe(value);
  });

  it.each([
    null,
    undefined,
    "",
    "workspaces",
    "https://example.com/path",
    "//example.com/path",
    "/\\example.com",
    "/path\\segment",
    "/\t/example.com",
    "/\n/example.com",
    "/\r/example.com",
    "/path?query=\u0000",
    "/path#fragment\u007f",
    "/path\u0085",
  ])("rechaza destinos externos o con controles: %s", (value) => {
    expect(normalizeRedirectPath(value)).toBe("/");
  });

  it("rechaza todos los caracteres de control C0 y C1 en cualquier posición", () => {
    for (let code = 0; code <= 0x9f; code++) {
      if (code > 0x1f && code < 0x7f) continue;
      for (const value of [`/${String.fromCharCode(code)}/example.com`, `/path?q=${String.fromCharCode(code)}`]) {
        expect(normalizeRedirectPath(value)).toBe("/");
      }
    }
  });
});
