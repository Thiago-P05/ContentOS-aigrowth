import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { AccountAvatar as AvatarFromFile } from "./account-avatar";
import { AccountAvatar, AccountMenu } from "./account-menu";
import { MIN_PASSWORD_LENGTH, submitPasswordChange, validatePasswordValues } from "./account-password-dialog";
import { AccountProfileDetails, PROFILE_LOAD_ERROR, PROFILE_NO_EMAIL } from "./account-profile-dialog";
import { AccountProfileProvider, accountInitials, parseAccountProfile, safeAvatarUrl } from "./account-profile";

describe("parseAccountProfile", () => {
  it("accepts the documented shape", () => {
    expect(parseAccountProfile({ profile: { name: "Ana Pérez", email: "ana@example.com", avatarUrl: "https://cdn.example.com/a.png" } })).toEqual({
      name: "Ana Pérez",
      email: "ana@example.com",
      avatarUrl: "https://cdn.example.com/a.png",
    });
    expect(parseAccountProfile({ profile: { name: "Ana", email: null, avatarUrl: null } })).toEqual({ name: "Ana", email: null, avatarUrl: null });
  });

  it("rejects bodies without a profile object", () => {
    for (const body of [null, undefined, "x", 3, {}, { profile: null }, { profile: "x" }, { error: "Unauthorized" }]) {
      expect(parseAccountProfile(body)).toBeNull();
    }
  });

  it("falls back to a neutral name and drops unusable fields", () => {
    expect(parseAccountProfile({ profile: { name: 42, email: "a\nb", avatarUrl: "http://x.test/a.png" } })).toEqual({
      name: "Mi cuenta",
      email: null,
      avatarUrl: null,
    });
  });
});

describe("safeAvatarUrl", () => {
  it("allows only plain HTTPS URLs", () => {
    expect(safeAvatarUrl("https://cdn.example.com/a.png")).toBe("https://cdn.example.com/a.png");
    for (const bad of ["http://cdn.example.com/a.png", "javascript:alert(1)", "data:image/png;base64,AAAA", "https://user:pw@cdn.example.com/a.png", "//cdn.example.com/a.png", "", null, 5]) {
      expect(safeAvatarUrl(bad)).toBeNull();
    }
  });
});

describe("accountInitials", () => {
  it("uses first and last word, or two letters of a single word", () => {
    expect(accountInitials("Ana Pérez")).toBe("AP");
    expect(accountInitials("ana maría de la cruz")).toBe("AC");
    expect(accountInitials("thiago")).toBe("TH");
    expect(accountInitials("  ")).toBe("?");
    expect(accountInitials(null)).toBe("?");
  });
});

describe("AccountAvatar (SSR)", () => {
  it("renders initials until an image loads (also the fallback for a broken image) and never hides them from layout", () => {
    const html = renderToStaticMarkup(<AccountAvatar name="Ana Pérez" avatarUrl="https://cdn.example.com/a.png" />);
    expect(html).toContain(">AP<");
    expect(html).not.toContain("<img");
  });

  it("shows «?» without a profile", () => {
    expect(renderToStaticMarkup(<AccountAvatar name={null} avatarUrl={null} />)).toContain(">?<");
  });

  it("is still exported by the menu, now living in its own file", () => {
    expect(AccountAvatar).toBe(AvatarFromFile);
  });
});

describe("AccountProfileDetails (SSR)", () => {
  const ready = (profile: { name: string; email: string | null; avatarUrl: string | null }) =>
    renderToStaticMarkup(<AccountProfileDetails state={{ status: "ready", profile }} onRetry={() => {}} />);

  it("shows initials, name and email as labelled terms, read-only", () => {
    const html = ready({ name: "Ana Pérez", email: "ana@example.com", avatarUrl: null });
    expect(html).toContain('data-slot="account-profile-details"');
    expect(html).toContain(">AP<");
    expect(html).toMatch(/<dt[^>]*>Nombre<\/dt><dd[^>]*>Ana Pérez<\/dd>/);
    expect(html).toMatch(/<dt[^>]*>Correo electrónico<\/dt><dd[^>]*>ana@example\.com<\/dd>/);
    for (const control of ["<input", "<textarea", "<button", 'type="file"', "<form"]) expect(html).not.toContain(control);
  });

  it("says so when the account has no email, instead of leaving a blank", () => {
    const html = ready({ name: "Ana", email: null, avatarUrl: null });
    expect(html).toContain(PROFILE_NO_EMAIL);
    expect(html).not.toContain("null");
  });

  it("keeps the initials in the markup even with a photo URL (the image only replaces them once loaded)", () => {
    const html = ready({ name: "Ana Pérez", email: null, avatarUrl: "https://cdn.example.com/a.png" });
    expect(html).toContain(">AP<");
    expect(html).not.toContain("<img");
  });

  it("announces loading politely and offers nothing to click", () => {
    const html = renderToStaticMarkup(<AccountProfileDetails state={{ status: "loading", profile: null }} onRetry={() => {}} />);
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain("Cargando tu perfil…");
    expect(html).not.toContain("<button");
  });

  it("reports a failure as an alert with a retry, never as an empty profile", () => {
    const html = renderToStaticMarkup(<AccountProfileDetails state={{ status: "error", profile: null }} onRetry={() => {}} />);
    expect(html).toContain('role="alert"');
    expect(html).toContain(PROFILE_LOAD_ERROR);
    expect(html).toContain(">Reintentar</button>");
    expect(html).not.toContain("<dl");
    expect(html).not.toContain("Mi cuenta");
  });
});

describe("AccountMenu (SSR)", () => {
  const render = (variant?: "sidebar" | "compact") =>
    renderToStaticMarkup(
      <AccountProfileProvider>
        <AccountMenu variant={variant} />
      </AccountProfileProvider>,
    );

  it("renders a labelled menu trigger with the neutral name while the profile is loading", () => {
    const html = render("sidebar");
    expect(html).toContain('aria-label="Cuenta: Mi cuenta"');
    expect(html).toContain('aria-haspopup="menu"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain("aria-busy");
    expect(html).toContain(">Mi cuenta<");
    expect(html).not.toContain("lucide-chevron");
  });

  it("the compact variant shows the avatar only", () => {
    const html = render("compact");
    expect(html).toContain('data-compact="true"');
    expect(html).not.toContain(">Mi cuenta<");
    expect(html).toContain('title="Mi cuenta"');
  });

  it("keeps the menu closed and both dialogs unmounted", () => {
    const html = render();
    expect(html).not.toContain('role="menu"');
    expect(html).not.toContain('role="dialog"');
    expect(html).not.toContain("Cambiar contraseña");
    expect(html).not.toContain("Ver perfil");
    expect(html).not.toContain("Tu perfil");
  });

  it("requires its provider", () => {
    expect(() => renderToStaticMarkup(<AccountMenu />)).toThrow(/AccountProfileProvider/);
  });
});

describe("validatePasswordValues", () => {
  const ok = { currentPassword: "old-secret", newPassword: "x".repeat(MIN_PASSWORD_LENGTH), confirmPassword: "" };

  it("accepts a valid change, with or without confirmation", () => {
    expect(validatePasswordValues(ok)).toBeNull();
    expect(validatePasswordValues({ ...ok, confirmPassword: ok.newPassword })).toBeNull();
  });

  it("requires the current password, a long enough new one and a matching confirmation when given", () => {
    expect(validatePasswordValues({ ...ok, currentPassword: "" })).toMatch(/actual/);
    expect(validatePasswordValues({ ...ok, newPassword: "short" })).toMatch(/8 caracteres/);
    expect(validatePasswordValues({ ...ok, confirmPassword: "otra-cosa" })).toMatch(/no coincide/);
  });
});

describe("submitPasswordChange", () => {
  const values = { currentPassword: "old-secret", newPassword: "new-secret-1" };
  const reply = (body: unknown, status: number) =>
    vi.fn(async () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status })) as unknown as typeof fetch;

  it("POSTs exactly {currentPassword,newPassword} as JSON to /api/auth/password", async () => {
    const fetchImpl = reply({ status: "updated" }, 200);
    await expect(submitPasswordChange(values, undefined, fetchImpl)).resolves.toEqual({ ok: true });
    const [url, init] = vi.mocked(fetchImpl).mock.calls[0];
    expect(url).toBe("/api/auth/password");
    expect(init?.method).toBe("POST");
    expect(JSON.parse(String(init?.body))).toEqual(values);
    expect(Object.keys(JSON.parse(String(init?.body))).sort()).toEqual(["currentPassword", "newPassword"]);
    expect(init?.credentials).toBe("same-origin");
  });

  it("is a success only for a correct response", async () => {
    for (const fetchImpl of [reply({ status: "updated" }, 500), reply({}, 200), reply({ status: "other" }, 200), reply("no json", 200)]) {
      expect((await submitPasswordChange(values, undefined, fetchImpl)).ok).toBe(false);
    }
  });

  it("shows the server's Spanish error, flags reauth on 403 and falls back otherwise", async () => {
    expect(await submitPasswordChange(values, undefined, reply({ error: "No se pudo verificar la contraseña actual." }, 401))).toEqual({
      ok: false,
      message: "No se pudo verificar la contraseña actual.",
      reauth: false,
    });
    expect(await submitPasswordChange(values, undefined, reply({ error: "Volvé a iniciar sesión." }, 403))).toMatchObject({ reauth: true });
    expect(await submitPasswordChange(values, undefined, reply("<html>", 502))).toMatchObject({ ok: false, message: expect.stringContaining("No se pudo actualizar") });
    const failing = vi.fn(async () => {
      throw new TypeError("network");
    }) as unknown as typeof fetch;
    expect(await submitPasswordChange(values, undefined, failing)).toMatchObject({ ok: false, reauth: false });
  });
});
