/**
 * Browser side of `POST /api/auth/register`. Pure (no React, no `server-only`)
 * so it is easy to test with a fake `fetch`.
 */

export const MIN_PASSWORD_LENGTH = 8;
/** The username is the visible account name (not a login): spaces and accents are fine. */
export const MIN_USERNAME_LENGTH = 2;
export const MAX_USERNAME_LENGTH = 60;

export type RegisterOutcome =
  | { kind: "signed_in" }
  | { kind: "confirmation_required" }
  | { kind: "error"; message: string };

const GENERIC_MESSAGE = "No pudimos crear la cuenta por ahora. Probá de nuevo en unos minutos.";

const STATUS_MESSAGES: Record<number, string> = {
  400: "No pudimos crear la cuenta. Revisá el nombre de usuario y el email, y usá una contraseña de al menos 8 caracteres.",
  403: "El registro no está disponible en este momento.",
  429: "Hiciste demasiados intentos. Esperá unos minutos y probá de nuevo.",
};

/** Client-side pre-check; the server validates again. Length counts UTF-16 units, like the endpoint. */
export function validateSignupPassword(password: string): string | null {
  return password.length < MIN_PASSWORD_LENGTH
    ? `La contraseña debe tener al menos ${MIN_PASSWORD_LENGTH} caracteres.`
    : null;
}

/**
 * Client-side pre-check of the visible name; the server validates again. Same rule as the endpoint:
 * trimmed, 2 to 60 UTF-16 units, no control characters. Returns a message or null.
 */
export function validateSignupUsername(username: string): string | null {
  const name = username.trim();
  if (/[\u0000-\u001f\u007f-\u009f]/.test(name)) return "El nombre de usuario no puede tener caracteres de control.";
  if (name.length < MIN_USERNAME_LENGTH) return `El nombre de usuario debe tener al menos ${MIN_USERNAME_LENGTH} caracteres.`;
  if (name.length > MAX_USERNAME_LENGTH) return `El nombre de usuario puede tener hasta ${MAX_USERNAME_LENGTH} caracteres.`;
  return null;
}

export async function registerAccount(
  credentials: { username: string; email: string; password: string },
  fetchImpl: typeof fetch = fetch,
): Promise<RegisterOutcome> {
  let response: Response;
  try {
    response = await fetchImpl("/api/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({
        username: credentials.username.trim(),
        email: credentials.email.trim(),
        password: credentials.password,
      }),
    });
  } catch {
    return { kind: "error", message: "No pudimos conectar con el servidor. Revisá tu conexión e intentá de nuevo." };
  }

  if (!response.ok) {
    // Release the connection cleanly; the body is not needed.
    await response.arrayBuffer().catch(() => undefined);
    return { kind: "error", message: STATUS_MESSAGES[response.status] ?? GENERIC_MESSAGE };
  }

  const body: unknown = await response.json().catch(() => null);
  const status = typeof body === "object" && body !== null ? (body as { status?: unknown }).status : undefined;
  if (status === "signed_in") return { kind: "signed_in" };
  if (status === "confirmation_required") return { kind: "confirmation_required" };
  return { kind: "error", message: GENERIC_MESSAGE };
}
