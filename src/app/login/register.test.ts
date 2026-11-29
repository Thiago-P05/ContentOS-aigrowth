import { describe, expect, it, vi } from "vitest";
import { registerAccount, validateSignupPassword, validateSignupUsername } from "./register";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const account = { username: "Ana Pérez", email: "a@b.co", password: "12345678" };

describe("validateSignupPassword", () => {
  it("requires at least 8 characters", () => {
    expect(validateSignupPassword("1234567")).toMatch(/al menos 8 caracteres/);
    expect(validateSignupPassword("")).not.toBeNull();
    expect(validateSignupPassword("12345678")).toBeNull();
  });
});

describe("validateSignupUsername", () => {
  it("accepts a visible name of 2 to 60 characters, spaces and accents included", () => {
    expect(validateSignupUsername("Ana")).toBeNull();
    expect(validateSignupUsername("  María José Núñez  ")).toBeNull();
    expect(validateSignupUsername("Ál")).toBeNull();
    expect(validateSignupUsername("a".repeat(60))).toBeNull();
  });

  it("measures the trimmed value, like the endpoint", () => {
    expect(validateSignupUsername("")).toMatch(/al menos 2 caracteres/);
    expect(validateSignupUsername("   ")).toMatch(/al menos 2 caracteres/);
    expect(validateSignupUsername(" a ")).toMatch(/al menos 2 caracteres/);
    expect(validateSignupUsername("a".repeat(61))).toMatch(/hasta 60 caracteres/);
    expect(validateSignupUsername(` ${"a".repeat(60)} `)).toBeNull();
  });

  it("rejects control characters", () => {
    expect(validateSignupUsername("Ana\nPérez")).toMatch(/control/);
    expect(validateSignupUsername("Ana\u0000")).toMatch(/control/);
  });
});

describe("registerAccount", () => {
  it("posts the trimmed username and email and the password as same-origin JSON", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(json({ status: "confirmation_required", next: "/workspaces" }));
    await registerAccount({ username: "  Ana Pérez ", email: "  ana@example.com ", password: "12345678" }, fetchImpl);

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe("/api/auth/register");
    expect(init.method).toBe("POST");
    expect(init.credentials).toBe("same-origin");
    expect(init.headers).toEqual({ "Content-Type": "application/json" });
    expect(JSON.parse(init.body)).toEqual({ username: "Ana Pérez", email: "ana@example.com", password: "12345678" });
    expect(Object.keys(JSON.parse(init.body)).sort()).toEqual(["email", "password", "username"]);
  });

  it("maps both documented statuses", async () => {
    expect(await registerAccount(account, async () => json({ status: "signed_in", next: "/workspaces" }))).toEqual({ kind: "signed_in" });
    expect(await registerAccount(account, async () => json({ status: "confirmation_required", next: "/workspaces" }))).toEqual({ kind: "confirmation_required" });
  });

  it.each([
    [400, /nombre de usuario/],
    [400, /al menos 8 caracteres/],
    [403, /no está disponible/],
    [429, /demasiados intentos/],
    [503, /Probá de nuevo/],
    [500, /Probá de nuevo/],
  ])("reports HTTP %i as an error in Spanish", async (status, message) => {
    const outcome = await registerAccount(account, async () => json({ error: "x" }, status));
    expect(outcome).toMatchObject({ kind: "error", message: expect.stringMatching(message) });
  });

  it("never reports success for an unexpected or unreadable 200", async () => {
    expect(await registerAccount(account, async () => json({ status: "weird" }))).toMatchObject({ kind: "error" });
    expect(await registerAccount(account, async () => new Response("<html>", { status: 200 }))).toMatchObject({ kind: "error" });
    expect(await registerAccount(account, async () => json(null))).toMatchObject({ kind: "error" });
  });

  it("turns a network failure into an error instead of throwing", async () => {
    const outcome = await registerAccount(account, async () => {
      throw new TypeError("Failed to fetch");
    });
    expect(outcome).toMatchObject({ kind: "error", message: expect.stringMatching(/conectar/) });
  });
});
