import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { AccountAvatar as AvatarFromFile } from "./account-avatar";
import { AccountAvatar, AccountMenu } from "./account-menu";
import { MIN_PASSWORD_LENGTH, submitPasswordChange, validatePasswordValues } from "./account-password-dialog";
import {
  AVATAR_EMPTY_ERROR,
  AVATAR_SIZE_ERROR,
  AVATAR_TYPE_ERROR,
  AccountPhotoField,
  AccountProfileDetails,
  MAX_AVATAR_BYTES,
  PROFILE_LOAD_ERROR,
  PROFILE_NO_EMAIL,
  sniffAvatarMime,
  uploadAccountAvatar,
  validateAvatarFile,
} from "./account-profile-dialog";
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

describe("safeAvatarUrl: the user's own avatar route", () => {
  const token = "abcdef01-2345-4678-89ab-cdef01234567";
  const own = `/api/auth/profile/avatar?v=${token}`;

  it("accepts exactly the relative route with a canonical revision token, untouched", () => {
    expect(safeAvatarUrl(own)).toBe(own);
    expect(parseAccountProfile({ profile: { name: "Ana", email: null, avatarUrl: own } })?.avatarUrl).toBe(own);
  });

  it.each([
    ["no token", "/api/auth/profile/avatar"],
    ["empty token", "/api/auth/profile/avatar?v="],
    ["uppercase token", `/api/auth/profile/avatar?v=${token.toUpperCase()}`],
    ["short token", "/api/auth/profile/avatar?v=1111"],
    ["path traversal token", "/api/auth/profile/avatar?v=../another/logo"],
    ["extra query", `${own}&x=1`],
    ["extra query before", `/api/auth/profile/avatar?x=1&v=${token}`],
    ["hash", `${own}#x`],
    ["trailing slash", `/api/auth/profile/avatar/?v=${token}`],
    ["trailing space", `${own} `],
    ["leading space", ` ${own}`],
    ["trailing newline", `${own}\n`],
    ["other path", `/api/auth/profile?v=${token}`],
    ["another api path", `/api/workspaces/avatar?v=${token}`],
    ["svg", `/api/auth/profile/avatar.svg?v=${token}`],
    ["protocol-relative", `//example.com/api/auth/profile/avatar?v=${token}`],
    ["http origin", `http://app.test${own}`],
    ["backslash", `\\api\\auth\\profile\\avatar?v=${token}`],
  ])("rejects %s", (_label, value) => {
    expect(safeAvatarUrl(value)).toBeNull();
  });

  it("keeps rejecting SVG images over https, and anything that is not a string", () => {
    expect(safeAvatarUrl("https://cdn.example.com/a.svg")).toBeNull();
    expect(safeAvatarUrl("https://cdn.example.com/a.SVG?x=1")).toBeNull();
    expect(safeAvatarUrl("https://cdn.example.com/a%2Esvg")).toBeNull();
    expect(safeAvatarUrl("https://cdn.example.com/a.png?format=svg")).not.toBeNull();
    for (const bad of [undefined, null, 5, {}, [own]]) expect(safeAvatarUrl(bad)).toBeNull();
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

describe("AccountPhotoField (SSR)", () => {
  const field = (status: React.ComponentProps<typeof AccountPhotoField>["status"], hasPhoto = false) =>
    renderToStaticMarkup(<AccountPhotoField status={status} hasPhoto={hasPhoto} onFile={() => {}} />);

  it("offers a real button and a hidden native picker limited to PNG, JPG and WebP", () => {
    const html = field({ kind: "idle" });
    expect(html).toMatch(/<button[^>]*\stype="button"[^>]*>.*Subir foto<\/button>/);
    expect(html).toMatch(/<input[^>]*type="file"[^>]*hidden=""|<input[^>]*hidden=""[^>]*type="file"/);
    expect(html).toContain('accept="image/png,image/jpeg,image/webp"');
    expect(html).not.toContain("svg+xml");
    expect(html).not.toContain("capture");
    expect(html).toContain("PNG, JPG o WebP. Hasta 2 MB.");
    expect(html).not.toContain('aria-disabled="true"');
    expect(html).not.toContain('role="alert"');
  });

  it("says «Cambiar foto» once there is a photo", () => {
    expect(field({ kind: "idle" }, true)).toContain("Cambiar foto");
    expect(field({ kind: "idle" }, true)).not.toContain("Subir foto");
  });

  it("announces the upload politely and keeps the button focusable (aria-disabled, not disabled)", () => {
    const html = field({ kind: "uploading" }, true);
    expect(html).toContain("Subiendo tu foto…");
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-disabled="true"');
    expect(html).not.toMatch(/<button[^>]*\sdisabled=""/);
    expect(html).toContain("animate-spin");
  });

  it("confirms success in the live region", () => {
    const html = field({ kind: "success" }, true);
    expect(html).toContain("Tu foto se actualizó.");
    expect(html).toContain('role="status"');
    expect(html).not.toContain('role="alert"');
  });

  it("reports an error as an alert tied to the button", () => {
    const html = field({ kind: "error", message: AVATAR_SIZE_ERROR });
    expect(html).toMatch(/<p id="([^"]+)" role="alert"[^>]*>La imagen pesa más de 2 MB\./);
    const errorId = /<p id="([^"]+)" role="alert"/.exec(html)?.[1];
    expect(html).toMatch(new RegExp(`<button[^>]*aria-describedby="[^"]*${errorId}[^"]*"`));
    expect(html).not.toContain('aria-disabled="true"');
  });

  it("is not part of the read-only details unless the dialog passes it", () => {
    const state = { status: "ready", profile: { name: "Ana", email: null, avatarUrl: null } } as const;
    const withPhoto = renderToStaticMarkup(
      <AccountProfileDetails state={state} onRetry={() => {}} photo={<AccountPhotoField status={{ kind: "idle" }} hasPhoto={false} onFile={() => {}} />} />,
    );
    expect(withPhoto).toContain('data-slot="account-photo"');
    // Never in the loading and error states, even if a photo control is supplied.
    for (const blocked of [{ status: "loading", profile: null }, { status: "error", profile: null }] as const) {
      const html = renderToStaticMarkup(<AccountProfileDetails state={blocked} onRetry={() => {}} photo={<p>photo</p>} />);
      expect(html).not.toContain("photo");
    }
  });
});

describe("validateAvatarFile", () => {
  it("accepts PNG, JPEG and WebP up to 2 MiB", () => {
    for (const type of ["image/png", "image/jpeg", "image/webp"]) expect(validateAvatarFile({ type, size: 1024 })).toBeNull();
    expect(validateAvatarFile({ type: "image/png", size: MAX_AVATAR_BYTES })).toBeNull();
  });

  it("rejects other types, SVG included, with a clear message", () => {
    for (const type of ["image/svg+xml", "image/gif", "image/avif", "application/pdf", "text/html", ""]) {
      expect(validateAvatarFile({ type, size: 1024 })).toBe(AVATAR_TYPE_ERROR);
    }
  });

  it("rejects empty and oversized files", () => {
    expect(validateAvatarFile({ type: "image/png", size: 0 })).toBe(AVATAR_EMPTY_ERROR);
    expect(validateAvatarFile({ type: "image/png", size: MAX_AVATAR_BYTES + 1 })).toBe(AVATAR_SIZE_ERROR);
  });
});

describe("sniffAvatarMime", () => {
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  const jpeg = [0xff, 0xd8, 0xff, 0xe0];
  const webp = [0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50];

  it("recognises the three allowed containers from their signature", () => {
    expect(sniffAvatarMime(new Uint8Array(png))).toBe("image/png");
    expect(sniffAvatarMime(new Uint8Array(jpeg))).toBe("image/jpeg");
    expect(sniffAvatarMime(new Uint8Array(webp))).toBe("image/webp");
  });

  it("rejects anything else, including SVG text and truncated signatures", () => {
    expect(sniffAvatarMime(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBeNull();
    expect(sniffAvatarMime(new TextEncoder().encode("GIF89a......."))).toBeNull();
    expect(sniffAvatarMime(new Uint8Array(png.slice(0, 4)))).toBeNull();
    expect(sniffAvatarMime(new Uint8Array(webp.slice(0, 8)))).toBeNull();
    expect(sniffAvatarMime(new Uint8Array())).toBeNull();
  });
});

describe("uploadAccountAvatar", () => {
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
  const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]);
  const fileOf = (bytes: Uint8Array, type = "image/png", name = "foto.png") => new File([new Uint8Array(bytes)], name, { type });
  const ownUrl = "/api/auth/profile/avatar?v=11111111-2222-4333-8444-555555555555";
  const profileBody = { profile: { name: "Ana Pérez", email: "ana@example.com", avatarUrl: ownUrl } };
  const reply = (body: unknown, status = 200) =>
    vi.fn(async () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status })) as unknown as typeof fetch;

  it("POSTs the file itself (no FormData) with its real type, same-origin, no cache and no redirects", async () => {
    const fetchImpl = reply(profileBody);
    const file = fileOf(PNG);
    await expect(uploadAccountAvatar(file, undefined, fetchImpl)).resolves.toEqual({
      ok: true,
      profile: { name: "Ana Pérez", email: "ana@example.com", avatarUrl: ownUrl },
    });
    const [url, init] = vi.mocked(fetchImpl).mock.calls[0];
    expect(url).toBe("/api/auth/profile/avatar");
    expect(init?.method).toBe("POST");
    expect(init?.body).toBe(file);
    expect(init?.body).not.toBeInstanceOf(FormData);
    expect(init?.headers).toEqual({ "Content-Type": "image/png" });
    expect(init?.credentials).toBe("same-origin");
    expect(init?.cache).toBe("no-store");
    expect(init?.redirect).toBe("error");
  });

  it("sends the type the bytes really have when the browser guessed another one", async () => {
    const fetchImpl = reply(profileBody);
    await uploadAccountAvatar(fileOf(JPEG, "image/png", "foto.png"), undefined, fetchImpl);
    expect(vi.mocked(fetchImpl).mock.calls[0][1]?.headers).toEqual({ "Content-Type": "image/jpeg" });
  });

  it("never calls the network for a file that fails the checks", async () => {
    const fetchImpl = reply(profileBody);
    const svg = fileOf(new TextEncoder().encode("<svg/>"), "image/svg+xml", "a.svg");
    const fake = fileOf(new TextEncoder().encode("not an image at all"), "image/png", "a.png");
    const big = fileOf(new Uint8Array(MAX_AVATAR_BYTES + 1), "image/png", "big.png");
    const empty = fileOf(new Uint8Array(), "image/png", "empty.png");
    expect(await uploadAccountAvatar(svg, undefined, fetchImpl)).toEqual({ ok: false, message: AVATAR_TYPE_ERROR });
    expect(await uploadAccountAvatar(fake, undefined, fetchImpl)).toEqual({ ok: false, message: AVATAR_TYPE_ERROR });
    expect(await uploadAccountAvatar(big, undefined, fetchImpl)).toEqual({ ok: false, message: AVATAR_SIZE_ERROR });
    expect(await uploadAccountAvatar(empty, undefined, fetchImpl)).toEqual({ ok: false, message: AVATAR_EMPTY_ERROR });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("is a success only for a 2xx carrying a profile with a usable photo", async () => {
    for (const fetchImpl of [
      reply({}, 200),
      reply("no json", 200),
      reply({ profile: { name: "Ana", email: null, avatarUrl: null } }, 200),
      reply({ profile: { name: "Ana", email: null, avatarUrl: "/api/auth/profile/avatar?v=nope" } }, 200),
      reply({ profile: { name: "Ana", email: null, avatarUrl: "http://x.test/a.png" } }, 200),
    ]) {
      expect((await uploadAccountAvatar(fileOf(PNG), undefined, fetchImpl)).ok).toBe(false);
    }
  });

  it("explains each documented failure in Spanish and falls back to a generic message", async () => {
    const message = async (status: number) => {
      const result = await uploadAccountAvatar(fileOf(PNG), undefined, reply({ error: "x" }, status));
      return result.ok ? null : result.message;
    };
    expect(await message(400)).toMatch(/No pudimos leer esa imagen/);
    expect(await message(401)).toMatch(/sesión venció/);
    expect(await message(403)).toMatch(/Recargá la página/);
    expect(await message(413)).toBe(AVATAR_SIZE_ERROR);
    expect(await message(503)).toMatch(/Probá de nuevo/);
    expect(await message(500)).toMatch(/Probá de nuevo/);
  });

  it("turns a network failure or a redirect into an error instead of throwing", async () => {
    const failing = vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    }) as unknown as typeof fetch;
    expect(await uploadAccountAvatar(fileOf(PNG), undefined, failing)).toMatchObject({ ok: false, message: expect.stringMatching(/conexión/) });
  });

  it("does not leak the file name or bytes into the result messages", async () => {
    const secret = fileOf(PNG, "image/png", "dni-secreto.png");
    const result = await uploadAccountAvatar(secret, undefined, reply({ error: "dni-secreto.png" }, 400));
    expect(JSON.stringify(result)).not.toContain("dni-secreto");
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
