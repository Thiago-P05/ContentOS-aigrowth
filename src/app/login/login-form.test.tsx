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
