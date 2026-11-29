import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: () => {}, refresh: () => {} }),
}));
vi.mock("@/lib/supabase/browser", () => ({
  createSupabaseBrowserClient: () => ({}),
}));
vi.mock("./login-media", () => ({ LoginMedia: () => null }));

import { LoginForm } from "./login-form";

function render(props: Partial<React.ComponentProps<typeof LoginForm>> = {}) {
  return renderToStaticMarkup(<LoginForm next="/" initialError={null} setupMissing={[]} {...props} />);
}

describe("LoginForm without sign-up", () => {
  const html = render();

  it("keeps the existing sign-in screen untouched", () => {
    expect(html).toContain("Iniciar sesión");
    expect(html).toContain("Ingresá con tu cuenta autorizada usando email y contraseña.");
    expect(html).toContain('autoComplete="current-password"');
    expect(html).toContain(">Entrar<");
  });

  it("offers no way to sign up", () => {
    expect(html).not.toContain("Crear cuenta");
    expect(html).not.toContain("¿No tenés cuenta?");
    expect(html).not.toContain("Mínimo 8 caracteres");
  });

  it("defaults to no sign-up when the prop is omitted", () => {
    expect(render({ signupEnabled: undefined })).not.toContain("Crear cuenta");
  });
});

describe("LoginForm with sign-up enabled by the server", () => {
  const html = render({ signupEnabled: true });

  it("starts in sign-in mode and offers the switch as a real button", () => {
    expect(html).toContain("Iniciar sesión");
    expect(html).toContain("¿No tenés cuenta?");
    expect(html).toMatch(/<button type="button" class="[^"]*">Crear cuenta<\/button>/);
    expect(html).toContain(">Entrar<");
    expect(html).toContain("Ingresá con tu email y contraseña.");
  });

  it("does not show sign-up-only guidance until the user switches", () => {
    expect(html).not.toContain("Mínimo 8 caracteres");
    expect(html).not.toContain('autoComplete="new-password"');
  });

  it("keeps exactly the email and password fields", () => {
    expect((html.match(/<input/g) ?? []).length).toBe(2);
  });
});

describe("LoginForm sign-up mode", () => {
  const html = render({ signupEnabled: true, initialMode: "signup" });

  it("opens as the sign-up form", () => {
    expect(html).toContain("Crear cuenta");
    expect(html).toContain("¿Ya tenés cuenta?");
    expect(html).toContain('autoComplete="new-password"');
    expect(html).toContain("Mínimo 8 caracteres");
  });

  it("asks for a visible «Nombre de usuario» with a clear hint, before email and password", () => {
    expect(html).toMatch(/<label[^>]*for="[^"]*-username"[^>]*>Nombre de usuario<\/label>/);
    expect(html).toContain('autoComplete="name"');
    expect(html).toMatch(/aria-describedby="[^"]*-username-hint[^"]*"/);
    expect(html).toContain("Es el nombre que se muestra en tu cuenta, entre 2 y 60 caracteres. Podés usar espacios y acentos.");
    const at = (field: string) => html.search(new RegExp(`<input[^>]*id="[^"]*-${field}"`));
    expect(at("username")).toBeGreaterThan(-1);
    expect(at("username")).toBeLessThan(at("email"));
    expect(at("email")).toBeLessThan(at("password"));
    expect((html.match(/<input/g) ?? []).length).toBe(3);
  });

  it("gives the name a row of its own so email and password share the next one", () => {
    expect(html).toMatch(/<div class="[^"]*field[^"]*fieldFull[^"]*"><label[^>]*>Nombre de usuario/);
    const emailField = html.slice(html.indexOf(">Email</label>") - 200, html.indexOf(">Email</label>"));
    expect(emailField).not.toContain("fieldFull");
    expect(html.match(/fieldFull/g)?.length).toBe(1);
  });

  it("mentions the name in the lede", () => {
    expect(html).toContain("Elegí tu nombre de usuario, tu email y una contraseña de al menos 8 caracteres.");
  });

  it("never offers sign-up when the server did not enable it, whatever the initial mode", () => {
    const disabled = render({ signupEnabled: false, initialMode: "signup" });
    expect(disabled).not.toMatch(/-username"/);
    expect(disabled).not.toContain("Crear cuenta");
    expect(disabled).toContain(">Entrar<");
  });
});

/**
 * If the browser submits the form itself (before hydration, or if the script never loads), a form without
 * `method` is a GET that puts every NAMED control into the URL. The server markup must make that impossible:
 * `post`, and no control with a name, so nothing (above all the password) is serialized.
 */
describe("LoginForm native submit safety (server markup, before hydration)", () => {
  const markup = {
    "sign-in": render({ signupEnabled: true }),
    "sign-in without sign-up": render(),
    "sign-up": render({ signupEnabled: true, initialMode: "signup" }),
    "sign-in with an initial error": render({ initialError: "No se pudo iniciar sesion." }),
    "sign-in with the setup missing": render({ setupMissing: ["NEXT_PUBLIC_SUPABASE_URL"] }),
  };

  it.each(Object.entries(markup))("%s: the form is a POST, never a GET, and has no action", (_label, html) => {
    const forms = html.match(/<form\b[^>]*>/g) ?? [];
    expect(forms).toHaveLength(1);
    expect(forms[0]).toContain('method="post"');
    expect(forms[0]).not.toMatch(/method="get"/i);
    expect(forms[0]).not.toMatch(/\saction=/);
  });

  it.each(Object.entries(markup))("%s: no input, select or textarea has a name, so none is serialized", (_label, html) => {
    const controls = html.match(/<(?:input|select|textarea)\b[^>]*>/g) ?? [];
    expect(controls.length).toBeGreaterThanOrEqual(2);
    for (const control of controls) expect(control).not.toMatch(/\sname=/);
  });

  it.each(Object.entries(markup))("%s: the password field in particular is unnamed", (_label, html) => {
    expect(html).not.toContain('name="password"');
    const password = (html.match(/<input\b[^>]*type="password"[^>]*>/) ?? [])[0];
    expect(password).toBeDefined();
    expect(password).not.toMatch(/\sname=/);
  });

  it("no button other than the submit one can submit, and the toggle is not a submit button", () => {
    const html = markup["sign-up"];
    const buttons = html.match(/<button\b[^>]*>/g) ?? [];
    expect(buttons.filter((button) => /type="submit"/.test(button))).toHaveLength(1);
    expect(buttons.filter((button) => /type="button"/.test(button)).length).toBeGreaterThanOrEqual(2);
    expect(buttons.some((button) => /\sname=/.test(button))).toBe(false);
  });

  it("autofill still has what it needs: labels bound by id and autocomplete tokens on every field", () => {
    const html = markup["sign-up"];
    for (const [field, token] of [["username", "name"], ["email", "email"], ["password", "new-password"]]) {
      const id = new RegExp(`<input[^>]*id="([^"]*-${field})"`).exec(html)?.[1];
      expect(id, field).toBeDefined();
      expect(html).toContain(`for="${id}"`);
      expect(html).toMatch(new RegExp(`<input[^>]*id="${id}"[^>]*autoComplete="${token}"|<input[^>]*autoComplete="${token}"[^>]*id="${id}"`));
    }
    expect(markup["sign-in"]).toContain('autoComplete="current-password"');
  });
});

describe("LoginForm states", () => {
  it("shows an initial error accessibly", () => {
    const html = render({ initialError: "No se pudo iniciar sesion." });
    expect(html).toContain('role="alert"');
    expect(html).toContain("No se pudo iniciar sesion.");
    expect(html).toMatch(/aria-describedby="[^"]+"/);
  });

  it("blocks submitting when the auth setup is missing", () => {
    const html = render({ setupMissing: ["NEXT_PUBLIC_SUPABASE_URL"] });
    expect(html).toContain("Faltan NEXT_PUBLIC_SUPABASE_URL");
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*type="submit"|<button[^>]*type="submit"[^>]*disabled=""/);
  });
});
