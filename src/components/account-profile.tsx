"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

/** Profile of the signed-in user, as returned by `GET /api/auth/profile`. */
export type AccountProfile = {
  name: string;
  email: string | null;
  avatarUrl: string | null;
};

export type AccountProfileState =
  | { status: "loading"; profile: null }
  | { status: "ready"; profile: AccountProfile }
  | { status: "error"; profile: null };

export const FALLBACK_ACCOUNT_NAME = "Mi cuenta";

function cleanText(value: unknown, max = 254): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  return text && text.length <= max && !/[\u0000-\u001f\u007f-\u009f]/.test(text) ? text : null;
}

/** Only plain HTTPS images without credentials; anything else falls back to initials. */
export function safeAvatarUrl(value: unknown): string | null {
  const candidate = cleanText(value, 2048);
  if (!candidate) return null;
  try {
    const url = new URL(candidate);
    if (url.protocol !== "https:" || url.username || url.password) return null;
    return url.toString();
  } catch {
    return null;
  }
}

/** Validates the response body defensively: the client never trusts shapes it did not check. */
export function parseAccountProfile(body: unknown): AccountProfile | null {
  if (!body || typeof body !== "object") return null;
  const raw = (body as { profile?: unknown }).profile;
  if (!raw || typeof raw !== "object") return null;
  const { name, email, avatarUrl } = raw as Record<string, unknown>;
  return {
    name: cleanText(name) ?? FALLBACK_ACCOUNT_NAME,
    email: cleanText(email),
    avatarUrl: safeAvatarUrl(avatarUrl),
  };
}

/** One or two uppercase letters from the name; «?» when there is nothing to use. */
export function accountInitials(name: string | null | undefined): string {
  const words = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  const letters = words.length === 1 ? Array.from(words[0]).slice(0, 2) : [Array.from(words[0])[0], Array.from(words[words.length - 1])[0]];
  return letters.join("").toLocaleUpperCase("es");
}

const AccountProfileContext = createContext<(AccountProfileState & { reload: () => void }) | null>(null);

/**
 * Loads the profile of the current session once and shares it between the desktop and mobile menus.
 * State lives in the provider (per mounted shell); nothing is cached globally or persisted.
 */
export function AccountProfileProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AccountProfileState>({ status: "loading", profile: null });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/auth/profile", { cache: "no-store", credentials: "same-origin", signal: controller.signal })
      .then(async (response) => {
        const profile = response.ok ? parseAccountProfile(await response.json().catch(() => null)) : null;
        if (!controller.signal.aborted) setState(profile ? { status: "ready", profile } : { status: "error", profile: null });
      })
      .catch(() => {
        if (!controller.signal.aborted) setState({ status: "error", profile: null });
      });
    return () => controller.abort();
  }, [attempt]);

  const reload = useCallback(() => {
    setState({ status: "loading", profile: null });
    setAttempt((value) => value + 1);
  }, []);

  const value = useMemo(() => ({ ...state, reload }), [state, reload]);
  return <AccountProfileContext.Provider value={value}>{children}</AccountProfileContext.Provider>;
}

export function useAccountProfile() {
  const context = useContext(AccountProfileContext);
  if (!context) throw new Error("useAccountProfile must be used inside <AccountProfileProvider>.");
  return context;
}
