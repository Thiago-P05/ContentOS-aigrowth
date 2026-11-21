"use client";

import { FormEvent, useId, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Eye, EyeOff, LoaderCircle } from "lucide-react";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LoginMedia } from "./login-media";
import styles from "./login.module.css";

type LoginFormProps = { next: string; initialError: string | null; setupMissing: string[]; };

function formatAuthError(message: string) {
  if (/invalid login credentials/i.test(message)) return "Email o contrasena invalidos.";
  return message;
}

export function LoginForm({ next, initialError, setupMissing }: LoginFormProps) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(initialError);
  const setupMessage = setupMissing.length ? `Faltan ${setupMissing.join(", ")} en .env.local para activar Supabase Auth.` : null;

  const uid = useId();
  const titleId = `${uid}-title`;
  const emailId = `${uid}-email`;
  const passwordId = `${uid}-password`;
  const errorId = `${uid}-error`;
  const describedBy = errorMessage ? errorId : undefined;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (setupMessage) { setErrorMessage(setupMessage); return; }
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

  return (
    <div className={styles.page}>
      <div className={styles.shell}>
        <LoginMedia />

        <section className={styles.panel} aria-labelledby={titleId}>
          <header>
            <h1 id={titleId} className={styles.title}>Iniciar sesión</h1>
            <p className={styles.lede}>Ingresá con tu cuenta autorizada usando email y contraseña.</p>
          </header>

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
                    onChange={(event) => setPassword(event.target.value)}
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    className={`${styles.input} ${styles.inputWithAction}`}
                    placeholder="Tu contraseña"
                    disabled={isSubmitting}
                    aria-describedby={describedBy}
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
                <span className="sr-only">{isSubmitting ? "Procesando..." : "Entrar"}</span>
              </Button>
            </div>
          </form>
        </section>
      </div>
    </div>
  );
}
