import "server-only";

/** `process.env`, or any plain object with the same shape (tests). Only three keys are read. */
type SignupEnv = Readonly<Record<string, string | undefined>>;

/**
 * Whether the sign-up option is offered on the login screen.
 *
 * Mirrors the gate in `POST /api/auth/register`: open when
 * no legacy allowlist is configured, or when signup is explicitly enabled
 * and a canonical lowercase UUID identifies the legacy owner. It only runs on
 * the server; the browser receives the resulting boolean and never the environment values. The endpoint re-checks on its own,
 * so this only decides what to show.
 */
export function isSignupEnabled(env: SignupEnv = process.env): boolean {
  const id = env.ALLOWED_USER_ID?.trim();
  if (!id && !env.ALLOWED_USER_EMAIL?.trim()) return true;
  return env.CONTENTOS_ENABLE_SIGNUP === "true" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id ?? "");
}
