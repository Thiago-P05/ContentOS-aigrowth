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

/** The one relative URL the client accepts: the signed-in user's own private avatar, with its canonical revision token. */
const OWN_AVATAR_URL = /^\/api\/auth\/profile\/avatar\?v=[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * Plain HTTPS images without credentials (never SVG), plus the exact own-avatar route
 * `/api/auth/profile/avatar?v=<uuid>`. Anything else (protocol-relative, extra query or hash, other
 * paths) falls back to initials.
 */
export function safeAvatarUrl(value: unknown): string | null {
  // Matched on the raw string on purpose: nothing is trimmed, normalized or appended for the relative route.
  if (typeof value === "string" && OWN_AVATAR_URL.test(value)) return value;
  const candidate = cleanText(value, 2048);
  if (!candidate) return null;
  try {
    const url = new URL(candidate);
    if (url.protocol !== "https:" || url.username || url.password) return null;
    if (/\.svg(?:$|[?#])/i.test(decodeURIComponent(url.pathname) + url.search + url.hash)) return null;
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

export type AccountProfileContextValue = AccountProfileState & {
  reload: () => void;
  /** Publishes a profile the server just returned (e.g. after changing the photo): every consumer updates at once. */
  replaceProfile: (profile: AccountProfile) => void;
};

const AccountProfileContext = createContext<AccountProfileContextValue | null>(null);

/**
 * Loads the profile of the current session once and shares it between the desktop and mobile menus
 * and the profile dialog. State lives in the provider (per mounted shell); nothing is cached globally
 * or persisted. `replaceProfile` lets the dialog push a fresh profile without reloading the page.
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

  const replaceProfile = useCallback((profile: AccountProfile) => {
    // Callers only have a profile to publish once the state is `ready`, so no GET is in flight to overwrite it.
    setState({ status: "ready", profile });
  }, []);

  const value = useMemo<AccountProfileContextValue>(() => ({ ...state, reload, replaceProfile }), [state, reload, replaceProfile]);
  return <AccountProfileContext.Provider value={value}>{children}</AccountProfileContext.Provider>;
}

export function useAccountProfile() {
  const context = useContext(AccountProfileContext);
  if (!context) throw new Error("useAccountProfile must be used inside <AccountProfileProvider>.");
  return context;
}
