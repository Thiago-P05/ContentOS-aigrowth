"use client";

import { FormEvent, useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Eye, EyeOff, LoaderCircle } from "lucide-react";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LoginMedia } from "./login-media";
import { MIN_PASSWORD_LENGTH, registerAccount, validateSignupPassword } from "./register";
import styles from "./login.module.css";

type LoginFormProps = {
  next: string;
  initialError: string | null;
  setupMissing: string[];
  /** Decided on the server (see `isSignupEnabled`). When false the form never offers sign-up. */
  signupEnabled?: boolean;
};

type Mode = "signin" | "signup";

function formatAuthError(message: string) {
  if (/invalid login credentials/i.test(message)) return "Email o contrasena invalidos.";
  return message;
}

export function LoginForm({ next, initialError, setupMissing, signupEnabled = false }: LoginFormProps) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(initialError);
  const [passwordInvalid, setPasswordInvalid] = useState(false);
  // Shown after sign-up when the account still needs email confirmation.
  const [awaitingConfirmation, setAwaitingConfirmation] = useState(false);
  const setupMessage = setupMissing.length ? `Faltan ${setupMissing.join(", ")} en .env.local para activar Supabase Auth.` : null;
  const isSignup = signupEnabled && mode === "signup";

  const uid = useId();
  const titleId = `${uid}-title`;
  const emailId = `${uid}-email`;
  const passwordId = `${uid}-password`;
  const hintId = `${uid}-hint`;
  const errorId = `${uid}-error`;
  const describedBy = errorMessage ? errorId : undefined;
  const passwordDescribedBy = [isSignup ? hintId : null, errorMessage ? errorId : null].filter(Boolean).join(" ") || undefined;
  const titleRef = useRef<HTMLHeadingElement>(null);

  // The form disappears when the confirmation notice appears: move focus to the new heading.
  useEffect(() => {
    if (awaitingConfirmation) titleRef.current?.focus();
  }, [awaitingConfirmation]);

  function switchMode(nextMode: Mode) {
    setMode(nextMode);
    setAwaitingConfirmation(false);
    setErrorMessage(null);
    setPasswordInvalid(false);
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
    const lengthError = validateSignupPassword(password);
    if (lengthError) {
      setPasswordInvalid(true);
      setErrorMessage(lengthError);
      return;
    }
    setPasswordInvalid(false);
    setIsSubmitting(true);
    setErrorMessage(null);
    try {
      const outcome = await registerAccount({ email, password });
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
      ? `Elegí tu email y una contraseña de al menos ${MIN_PASSWORD_LENGTH} caracteres.`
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
              <form onSubmit={handleSubmit} className={styles.form} aria-busy={isSubmitting}>
                <div className={styles.fields}>
                  <div className={styles.field}>
                    <Label htmlFor={emailId} className={styles.label}>Email</Label>
                    <div className={styles.inputWrap}>
                      <Input
                        id={emailId}
                        name="email"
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
                        name="password"
                        value={password}
                        onChange={(event) => {
                          setPassword(event.target.value);
                          setPasswordInvalid(false);
                        }}
                        type={showPassword ? "text" : "password"}
                        autoComplete={isSignup ? "new-password" : "current-password"}
                        className={`${styles.input} ${styles.inputWithAction}`}
                        placeholder={isSignup ? `Al menos ${MIN_PASSWORD_LENGTH} caracteres` : "Tu contraseña"}
                        disabled={isSubmitting}
                        aria-describedby={passwordDescribedBy}
                        aria-invalid={passwordInvalid || undefined}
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
