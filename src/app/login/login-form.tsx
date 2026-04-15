"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";

type LoginFormProps = { next: string; initialError: string | null; setupMissing: string[]; };
type Mode = "signin" | "signup";

function formatAuthError(message: string) {
  if (/invalid login credentials/i.test(message)) return "Email o contrasena invalidos.";
  if (/user already registered/i.test(message)) return "Ese email ya tiene una cuenta creada.";
  return message;
}

export function LoginForm({ next, initialError, setupMissing }: LoginFormProps) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [passwordConfirm, setPasswordConfirm] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(initialError);
  const [notice, setNotice] = useState<string | null>(null);
  const setupMessage = setupMissing.length ? `Faltan ${setupMissing.join(", ")} en .env.local para activar Supabase Auth.` : null;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (setupMessage) { setErrorMessage(setupMessage); return; }
    if (mode === "signup" && password.length < 8) { setErrorMessage("La contrasena debe tener al menos 8 caracteres."); return; }
    if (mode === "signup" && password !== passwordConfirm) { setErrorMessage("Las contrasenas no coinciden."); return; }
    setIsSubmitting(true);
    setErrorMessage(null);
    setNotice(null);
    try {
      const supabase = createSupabaseBrowserClient();
      if (mode === "signin") {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) { setErrorMessage(formatAuthError(error.message)); return; }
        router.replace(next);
        router.refresh();
        return;
      }
      const emailRedirectTo = `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}`;
      const { data, error } = await supabase.auth.signUp({ email, password, options: { emailRedirectTo } });
      if (error) { setErrorMessage(formatAuthError(error.message)); return; }
      if (data.session) {
        router.replace(next);
        router.refresh();
        return;
      }
      setNotice("Cuenta creada. Revisa tu email para verificar la cuenta y despues inicia sesion.");
      setMode("signin");
      setPassword("");
      setPasswordConfirm("");
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "No se pudo completar la autenticacion.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center px-4 py-10">
      <div className="glass-panel animate-in w-full max-w-[460px] rounded-[28px] px-7 py-8 sm:px-9">
        <div className="space-y-3">
          <p className="font-mono text-[10px] uppercase tracking-[0.32em] text-muted">Acceso</p>
          <h1 className="font-display text-4xl leading-none text-foreground sm:text-[3.2rem]">Seguridad real</h1>
          <p className="max-w-[38ch] text-sm leading-6 text-muted">Inicia sesion con tu cuenta o crea una nueva usando email y contrasena.</p>
        </div>
        <div className="mt-8 grid grid-cols-2 gap-2 rounded-[16px] border border-line bg-white/[0.02] p-1">
          <button type="button" onClick={() => { setMode("signin"); setErrorMessage(null); setNotice(null); }} className={mode === "signin" ? "rounded-[12px] bg-foreground px-4 py-2.5 text-sm font-medium text-background" : "rounded-[12px] px-4 py-2.5 text-sm font-medium text-muted"}>
            Iniciar sesion
          </button>
          <button type="button" onClick={() => { setMode("signup"); setErrorMessage(null); setNotice(null); }} className={mode === "signup" ? "rounded-[12px] bg-foreground px-4 py-2.5 text-sm font-medium text-background" : "rounded-[12px] px-4 py-2.5 text-sm font-medium text-muted"}>
            Crear cuenta
          </button>
        </div>
        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <label className="block space-y-2">
            <span className="font-mono text-[10px] uppercase tracking-[0.24em] text-muted">Email</span>
            <input value={email} onChange={(event) => setEmail(event.target.value)} type="email" autoComplete="email" className="w-full rounded-[14px] border border-line bg-white/[0.02] px-4 py-3 text-sm text-foreground outline-none transition focus:border-line-strong focus:bg-white/[0.03]" placeholder="tu@email.com" disabled={isSubmitting} required />
          </label>
          <label className="block space-y-2">
            <span className="font-mono text-[10px] uppercase tracking-[0.24em] text-muted">Contrasena</span>
            <input value={password} onChange={(event) => setPassword(event.target.value)} type="password" autoComplete={mode === "signin" ? "current-password" : "new-password"} className="w-full rounded-[14px] border border-line bg-white/[0.02] px-4 py-3 text-sm text-foreground outline-none transition focus:border-line-strong focus:bg-white/[0.03]" placeholder="Minimo 8 caracteres" disabled={isSubmitting} required />
          </label>
          {mode === "signup" ? (
            <label className="block space-y-2">
              <span className="font-mono text-[10px] uppercase tracking-[0.24em] text-muted">Repetir contrasena</span>
              <input value={passwordConfirm} onChange={(event) => setPasswordConfirm(event.target.value)} type="password" autoComplete="new-password" className="w-full rounded-[14px] border border-line bg-white/[0.02] px-4 py-3 text-sm text-foreground outline-none transition focus:border-line-strong focus:bg-white/[0.03]" placeholder="Repite la contrasena" disabled={isSubmitting} required />
            </label>
          ) : null}
          {errorMessage ? <p className="rounded-[14px] border border-[rgba(213,133,125,0.22)] bg-[rgba(213,133,125,0.08)] px-4 py-3 text-sm text-danger">{errorMessage}</p> : null}
          {notice ? <p className="rounded-[14px] border border-line bg-white/[0.02] px-4 py-3 text-sm text-muted">{notice}</p> : null}
          {setupMessage ? <p className="rounded-[14px] border border-line bg-white/[0.02] px-4 py-3 text-sm text-muted">{setupMessage}</p> : null}
          <button type="submit" disabled={isSubmitting || Boolean(setupMessage)} className="w-full rounded-[14px] border border-line bg-foreground px-4 py-3 text-sm font-medium text-background transition hover:opacity-92 disabled:cursor-not-allowed disabled:border-line disabled:bg-white/[0.03] disabled:text-muted">
            {isSubmitting ? "Procesando..." : mode === "signin" ? "Entrar" : "Crear cuenta"}
          </button>
        </form>
      </div>
    </div>
  );
}

