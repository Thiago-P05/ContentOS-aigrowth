import "server-only";

/** `process.env`, or any plain object with the same shape (tests). Only three keys are read. */
type SignupEnv = Readonly<Record<string, string | undefined>>;

/**
 * Whether the sign-up option is offered on the login screen.
 *
 * Mirrors the gate in `POST /api/auth/register`: open when
 * `CONTENTOS_ENABLE_SIGNUP === "true"`, or when no legacy allowlist is
 * configured. It only runs on the server; the browser receives the resulting
 * boolean and never the environment values. The endpoint re-checks on its own,
 * so this only decides what to show.
 */
export function isSignupEnabled(env: SignupEnv = process.env): boolean {
  if (env.CONTENTOS_ENABLE_SIGNUP === "true") return true;
  return !env.ALLOWED_USER_ID?.trim() && !env.ALLOWED_USER_EMAIL?.trim();
}
