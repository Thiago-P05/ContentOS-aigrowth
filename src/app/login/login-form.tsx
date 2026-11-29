"use client";

import { FormEvent, useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Eye, EyeOff, LoaderCircle } from "lucide-react";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LoginMedia } from "./login-media";
import {
  MAX_USERNAME_LENGTH,
  MIN_PASSWORD_LENGTH,
  MIN_USERNAME_LENGTH,
  registerAccount,
  validateSignupPassword,
  validateSignupUsername,
} from "./register";
import styles from "./login.module.css";

type LoginFormProps = {
  next: string;
  initialError: string | null;
  setupMissing: string[];
  /** Decided on the server (see `isSignupEnabled`). When false the form never offers sign-up. */
  signupEnabled?: boolean;
  /** Mode the form opens in. «signup» only applies when `signupEnabled` is true; it never enables sign-up by itself. */
  initialMode?: Mode;
};

type Mode = "signin" | "signup";

/** A problem found by the client-side checks, shown right under the field that caused it. */
type FieldError = { field: "username" | "password"; message: string };

function formatAuthError(message: string) {
  if (/invalid login credentials/i.test(message)) return "Email o contrasena invalidos.";
  return message;
}

export function LoginForm({ next, initialError, setupMissing, signupEnabled = false, initialMode = "signin" }: LoginFormProps) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>(initialMode);
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(initialError);
  const [fieldError, setFieldError] = useState<FieldError | null>(null);
  // Shown after sign-up when the account still needs email confirmation.
  const [awaitingConfirmation, setAwaitingConfirmation] = useState(false);
  const setupMessage = setupMissing.length ? `Faltan ${setupMissing.join(", ")} en .env.local para activar Supabase Auth.` : null;
  const isSignup = signupEnabled && mode === "signup";

  const uid = useId();
  const titleId = `${uid}-title`;
  const usernameId = `${uid}-username`;
  const emailId = `${uid}-email`;
  const passwordId = `${uid}-password`;
  const usernameHintId = `${uid}-username-hint`;
  const usernameErrorId = `${uid}-username-error`;
  const hintId = `${uid}-hint`;
  const passwordErrorId = `${uid}-password-error`;
  const errorId = `${uid}-error`;
  const usernameError = isSignup && fieldError?.field === "username" ? fieldError.message : null;
  const passwordError = isSignup && fieldError?.field === "password" ? fieldError.message : null;
  const describedBy = errorMessage ? errorId : undefined;
  const usernameDescribedBy = [usernameHintId, usernameError ? usernameErrorId : null, errorMessage ? errorId : null].filter(Boolean).join(" ");
  const passwordDescribedBy =
    [isSignup ? hintId : null, passwordError ? passwordErrorId : null, errorMessage ? errorId : null].filter(Boolean).join(" ") || undefined;
  const titleRef = useRef<HTMLHeadingElement>(null);
  const usernameRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  // The form disappears when the confirmation notice appears: move focus to the new heading.
  useEffect(() => {
    if (awaitingConfirmation) titleRef.current?.focus();
  }, [awaitingConfirmation]);

  function switchMode(nextMode: Mode) {
    setMode(nextMode);
    setAwaitingConfirmation(false);
    setErrorMessage(null);
    setFieldError(null);
    setPassword("");
    setShowPassword(false);
  }

  async function signIn() {
    setIsSubmitting(true);
    setErrorMessage(null);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) { setErrorMessage(formatAuthError(error.message)); return; }
      router.replace(next);
      router.refresh();
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "No se pudo completar la autenticacion.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function signUp() {
    // Checked in field order; focus goes to the first field that needs attention.
    const usernameProblem = validateSignupUsername(username);
    const passwordProblem = validateSignupPassword(password);
    const problem: FieldError | null = usernameProblem
      ? { field: "username", message: usernameProblem }
      : passwordProblem
        ? { field: "password", message: passwordProblem }
        : null;
    if (problem) {
      setFieldError(problem);
      setErrorMessage(null);
      (problem.field === "username" ? usernameRef : passwordRef).current?.focus();
      return;
    }
    setFieldError(null);
    setIsSubmitting(true);
    setErrorMessage(null);
    try {
      const outcome = await registerAccount({ username, email, password });
      if (outcome.kind === "signed_in") {
        // The new account has no legacy access: its home is the workspace flow.
        router.replace("/workspaces");
        router.refresh();
      } else if (outcome.kind === "confirmation_required") {
        setPassword("");
        setAwaitingConfirmation(true);
      } else {
        setErrorMessage(outcome.message);
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (setupMessage) { setErrorMessage(setupMessage); return; }
    if (isSignup) await signUp();
    else await signIn();
  }

  const title = awaitingConfirmation ? "Revisá tu email" : isSignup ? "Crear cuenta" : "Iniciar sesión";
  const lede = awaitingConfirmation
    ? "Si esa dirección puede registrarse, vas a recibir un enlace para confirmar la cuenta. Revisá también la carpeta de spam y después iniciá sesión."
    : isSignup
      ? `Elegí tu nombre de usuario, tu email y una contraseña de al menos ${MIN_PASSWORD_LENGTH} caracteres.`
      : signupEnabled
        ? "Ingresá con tu email y contraseña."
        : "Ingresá con tu cuenta autorizada usando email y contraseña.";

  return (
    <div className={styles.page}>
      <div className={styles.shell}>
        <LoginMedia />

        <section className={styles.panel} aria-labelledby={titleId}>
          <header>
            <h1 id={titleId} ref={titleRef} tabIndex={-1} className={styles.title}>{title}</h1>
            <p className={styles.lede} aria-live="polite">{lede}</p>
          </header>

          {awaitingConfirmation ? (
            <div className={styles.switchRow}>
              <button type="button" className={styles.switchButton} onClick={() => switchMode("signin")}>
                Volver a iniciar sesión
              </button>
            </div>
          ) : (
            <>
              {/*
                Native-submit safety net. React handles the submit (state + fetch/Supabase), but before hydration
                finishes, or if the script fails to load, the browser submits the form itself. Without `method` that is
                a GET: every named control would be serialized into the URL (history, logs, Referer). So the form is
                `post`, and the inputs carry NO `name`: an unnamed control is never part of a native submission, so no
                credential can end up in a URL or a body. Labels, ids and `autoComplete` still drive autofill.
              */}
              <form onSubmit={handleSubmit} method="post" className={styles.form} aria-busy={isSubmitting}>
                <div className={styles.fields}>
                  {isSignup ? (
                    // Its own row: the visible name is a full-width field, so email and password below keep one shared row.
                    <div className={`${styles.field} ${styles.fieldFull}`}>
                      <Label htmlFor={usernameId} className={styles.label}>Nombre de usuario</Label>
                      <div className={styles.inputWrap}>
                        <Input
                          id={usernameId}
                          ref={usernameRef}
                          value={username}
                          onChange={(event) => {
                            setUsername(event.target.value);
                            setFieldError((current) => (current?.field === "username" ? null : current));
                          }}
                          type="text"
                          autoComplete="name"
                          autoCapitalize="words"
                          spellCheck={false}
                          className={styles.input}
                          placeholder="Ej.: Ana Pérez"
                          disabled={isSubmitting}
                          aria-describedby={usernameDescribedBy}
                          aria-invalid={usernameError ? true : undefined}
                          required
                        />
                      </div>
                      <p id={usernameHintId} className={styles.hint}>
                        Es el nombre que se muestra en tu cuenta, entre {MIN_USERNAME_LENGTH} y {MAX_USERNAME_LENGTH} caracteres. Podés usar espacios y acentos.
                      </p>
                      {usernameError ? <p id={usernameErrorId} role="alert" className={styles.fieldError}>{usernameError}</p> : null}
                    </div>
                  ) : null}

                  <div className={styles.field}>
                    <Label htmlFor={emailId} className={styles.label}>Email</Label>
                    <div className={styles.inputWrap}>
                      <Input
                        id={emailId}
                        value={email}
                        onChange={(event) => setEmail(event.target.value)}
                        type="email"
                        autoComplete="email"
                        className={styles.input}
                        placeholder="tu@email.com"
                        disabled={isSubmitting}
                        aria-describedby={describedBy}
                        required
                      />
                    </div>
                  </div>

                  <div className={styles.field}>
                    <Label htmlFor={passwordId} className={styles.label}>Contraseña</Label>
                    <div className={styles.inputWrap}>
                      <Input
                        id={passwordId}
                        ref={passwordRef}
                        value={password}
                        onChange={(event) => {
                          setPassword(event.target.value);
                          setFieldError((current) => (current?.field === "password" ? null : current));
                        }}
                        type={showPassword ? "text" : "password"}
                        autoComplete={isSignup ? "new-password" : "current-password"}
                        className={`${styles.input} ${styles.inputWithAction}`}
                        placeholder={isSignup ? `Al menos ${MIN_PASSWORD_LENGTH} caracteres` : "Tu contraseña"}
                        disabled={isSubmitting}
                        aria-describedby={passwordDescribedBy}
                        aria-invalid={passwordError ? true : undefined}
                        required
                      />
                      <button
                        type="button"
                        className={styles.reveal}
                        onClick={() => setShowPassword((visible) => !visible)}
                        aria-label="Mostrar contraseña"
                        aria-pressed={showPassword}
                        aria-controls={passwordId}
                        disabled={isSubmitting}
                      >
                        {showPassword ? (
                          <EyeOff className={styles.revealIcon} aria-hidden="true" />
                        ) : (
                          <Eye className={styles.revealIcon} aria-hidden="true" />
                        )}
                      </button>
                    </div>
                    {isSignup ? (
                      <p id={hintId} className={styles.hint}>Mínimo {MIN_PASSWORD_LENGTH} caracteres.</p>
                    ) : null}
                    {passwordError ? <p id={passwordErrorId} role="alert" className={styles.fieldError}>{passwordError}</p> : null}
                  </div>
                </div>

                {errorMessage ? <p id={errorId} role="alert" className={styles.alert}>{errorMessage}</p> : null}
                {setupMessage ? <p role="status" className={styles.notice}>{setupMessage}</p> : null}

                <div className={styles.footer}>
                  <p role="status" className={styles.status}>{isSubmitting ? "Procesando..." : ""}</p>
                  <Button type="submit" disabled={isSubmitting || Boolean(setupMessage)} className={styles.submit}>
                    {isSubmitting ? (
                      <LoaderCircle className={styles.submitIcon} aria-hidden="true" />
                    ) : (
                      <ArrowRight className={styles.submitIcon} aria-hidden="true" />
                    )}
                    <span className="sr-only">{isSubmitting ? "Procesando..." : isSignup ? "Crear cuenta" : "Entrar"}</span>
                  </Button>
                </div>
              </form>

              {signupEnabled ? (
                <div className={styles.switchRow}>
                  <span>{isSignup ? "¿Ya tenés cuenta?" : "¿No tenés cuenta?"}</span>
                  <button
                    type="button"
                    className={styles.switchButton}
                    onClick={() => switchMode(isSignup ? "signin" : "signup")}
                    disabled={isSubmitting}
                  >
                    {isSignup ? "Iniciar sesión" : "Crear cuenta"}
                  </button>
                </div>
              ) : null}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
