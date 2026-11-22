import { describe, expect, it, vi } from "vitest";
import { registerAccount, validateSignupPassword } from "./register";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

describe("validateSignupPassword", () => {
  it("requires at least 8 characters", () => {
    expect(validateSignupPassword("1234567")).toMatch(/al menos 8 caracteres/);
    expect(validateSignupPassword("")).not.toBeNull();
    expect(validateSignupPassword("12345678")).toBeNull();
  });
});

describe("registerAccount", () => {
  it("posts the trimmed email and the password as same-origin JSON", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(json({ status: "confirmation_required", next: "/workspaces" }));
    await registerAccount({ email: "  ana@example.com ", password: "12345678" }, fetchImpl);

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe("/api/auth/register");
    expect(init.method).toBe("POST");
    expect(init.credentials).toBe("same-origin");
    expect(init.headers).toEqual({ "Content-Type": "application/json" });
    expect(JSON.parse(init.body)).toEqual({ email: "ana@example.com", password: "12345678" });
  });

  it("maps both documented statuses", async () => {
    expect(await registerAccount({ email: "a@b.co", password: "12345678" }, async () => json({ status: "signed_in", next: "/workspaces" }))).toEqual({ kind: "signed_in" });
    expect(await registerAccount({ email: "a@b.co", password: "12345678" }, async () => json({ status: "confirmation_required", next: "/workspaces" }))).toEqual({ kind: "confirmation_required" });
  });

  it.each([
    [400, /al menos 8 caracteres/],
    [403, /no está disponible/],
    [429, /demasiados intentos/],
    [503, /Probá de nuevo/],
    [500, /Probá de nuevo/],
  ])("reports HTTP %i as an error in Spanish", async (status, message) => {
    const outcome = await registerAccount({ email: "a@b.co", password: "12345678" }, async () => json({ error: "x" }, status));
    expect(outcome).toMatchObject({ kind: "error", message: expect.stringMatching(message) });
  });

  it("never reports success for an unexpected or unreadable 200", async () => {
    expect(await registerAccount({ email: "a@b.co", password: "12345678" }, async () => json({ status: "weird" }))).toMatchObject({ kind: "error" });
    expect(await registerAccount({ email: "a@b.co", password: "12345678" }, async () => new Response("<html>", { status: 200 }))).toMatchObject({ kind: "error" });
    expect(await registerAccount({ email: "a@b.co", password: "12345678" }, async () => json(null))).toMatchObject({ kind: "error" });
  });

  it("turns a network failure into an error instead of throwing", async () => {
    const outcome = await registerAccount({ email: "a@b.co", password: "12345678" }, async () => {
      throw new TypeError("Failed to fetch");
    });
    expect(outcome).toMatchObject({ kind: "error", message: expect.stringMatching(/conectar/) });
  });
});
