import { describe, expect, it } from "vitest";
import {
  WORKSPACE_LOGO_ACCEPT,
  WORKSPACE_LOGO_MAX_BYTES,
  WORKSPACE_NAME_MAX_LENGTH,
  getWorkspaceInitials,
  isSafeLogoUrl,
  validateWorkspaceLogoFile,
  validateWorkspaceName,
} from "./workspace-model";

describe("validateWorkspaceName", () => {
  it("accepts 1 to 80 characters and returns the trimmed name", () => {
    expect(validateWorkspaceName("  Mi marca  ")).toEqual({ ok: true, name: "Mi marca" });
    expect(validateWorkspaceName("a")).toEqual({ ok: true, name: "a" });
    expect(validateWorkspaceName("a".repeat(WORKSPACE_NAME_MAX_LENGTH))).toMatchObject({ ok: true });
  });

  it("rejects empty and whitespace-only names", () => {
    expect(validateWorkspaceName("")).toMatchObject({ ok: false });
    expect(validateWorkspaceName("   \t ")).toMatchObject({ ok: false });
  });

  it("rejects names longer than 80 after trimming, but not because of padding", () => {
    expect(validateWorkspaceName("a".repeat(WORKSPACE_NAME_MAX_LENGTH + 1))).toEqual({
      ok: false,
      message: "Usá 80 caracteres como máximo.",
    });
    expect(validateWorkspaceName(` ${"a".repeat(WORKSPACE_NAME_MAX_LENGTH)} `)).toMatchObject({ ok: true });
  });
});

describe("validateWorkspaceLogoFile", () => {
  const file = (name: string, type: string, size = 1024) => ({ name, type, size });

  it.each([
    ["logo.png", "image/png"],
    ["logo.jpg", "image/jpeg"],
    ["logo.jpeg", "image/jpeg"],
    ["logo.webp", "image/webp"],
  ])("accepts %s", (name, type) => {
    expect(validateWorkspaceLogoFile(file(name, type))).toEqual({ ok: true });
  });

  it("accepts exactly 2 MB and rejects one byte more", () => {
    expect(validateWorkspaceLogoFile(file("a.png", "image/png", WORKSPACE_LOGO_MAX_BYTES))).toEqual({ ok: true });
    expect(validateWorkspaceLogoFile(file("a.png", "image/png", WORKSPACE_LOGO_MAX_BYTES + 1))).toMatchObject({
      ok: false,
      message: expect.stringContaining("2 MB"),
    });
  });

  it("rejects SVG by MIME type or extension, even if the type claims otherwise", () => {
    expect(validateWorkspaceLogoFile(file("logo.svg", "image/svg+xml"))).toMatchObject({
      ok: false,
      message: expect.stringContaining("SVG"),
    });
    expect(validateWorkspaceLogoFile(file("logo.svg", "image/png"))).toMatchObject({ ok: false });
    expect(validateWorkspaceLogoFile(file("logo.svgz", ""))).toMatchObject({ ok: false });
  });

  it("rejects other formats and empty files", () => {
    expect(validateWorkspaceLogoFile(file("a.gif", "image/gif"))).toMatchObject({ ok: false });
    expect(validateWorkspaceLogoFile(file("a.pdf", "application/pdf"))).toMatchObject({ ok: false });
    expect(validateWorkspaceLogoFile(file("a", ""))).toMatchObject({ ok: false });
    expect(validateWorkspaceLogoFile(file("a.png", "image/png", 0))).toMatchObject({ ok: false });
  });

  it("falls back to the extension only when the browser reports no MIME type", () => {
    expect(validateWorkspaceLogoFile(file("a.webp", ""))).toEqual({ ok: true });
    expect(validateWorkspaceLogoFile(file("a.gif", ""))).toMatchObject({ ok: false });
  });

  it("does not advertise SVG in the accept attribute", () => {
    expect(WORKSPACE_LOGO_ACCEPT).toBe("image/png,image/jpeg,image/webp");
  });
});

describe("isSafeLogoUrl", () => {
  it.each([
    "https://cdn.example.com/logo.png",
    "https://cdn.example.com/a/b.webp?v=2#x",
    "/api/workspaces/abc/logo",
    "/logo.png?v=3",
    "  /logo.png  ",
  ])("accepts %s", (url) => {
    expect(isSafeLogoUrl(url)).toBe(true);
  });

  it.each([
    "",
    "   ",
    "javascript:alert(1)",
    "JaVaScRiPt:alert(1)",
    "data:image/png;base64,AAAA",
    "data:image/svg+xml;base64,AAAA",
    "http://cdn.example.com/logo.png",
    "file:///etc/passwd",
    "//evil.example.com/logo.png",
    "/\\evil.example.com/logo.png",
    "logo.png",
    "../logo.png",
    "https://user:pass@cdn.example.com/logo.png",
    "https://cdn.example.com/logo.svg",
    "https://cdn.example.com/LOGO.SVG?x=1",
    "/uploads/logo.svg",
    "/uploads/logo.svg?x=1",
    "https://cdn.example.com/a b.png",
    "https://cdn.example.com/\u0000.png",
    `https://cdn.example.com/${"a".repeat(2100)}.png`,
  ])("rejects %j", (url) => {
    expect(isSafeLogoUrl(url)).toBe(false);
  });

  it("rejects null and undefined", () => {
    expect(isSafeLogoUrl(null)).toBe(false);
    expect(isSafeLogoUrl(undefined)).toBe(false);
  });

  it("only accepts blob: URLs when explicitly allowed", () => {
    expect(isSafeLogoUrl("blob:https://app.example.com/1234")).toBe(false);
    expect(isSafeLogoUrl("blob:https://app.example.com/1234", { allowBlob: true })).toBe(true);
    expect(isSafeLogoUrl("javascript:alert(1)", { allowBlob: true })).toBe(false);
  });
});

describe("getWorkspaceInitials", () => {
  it.each([
    ["AI Growth", "AG"],
    ["  mi   marca  ", "MM"],
    ["Marketing", "MA"],
    ["X", "X"],
    ["Marca de Ana Lopez", "MD"],
    ["#1 Marca", "1M"],
    ["Ñandú Studio", "ÑS"],
    ["🚀", "🚀"],
    ["", "?"],
    ["   ", "?"],
  ])("%j → %s", (name, initials) => {
    expect(getWorkspaceInitials(name)).toBe(initials);
  });
});
