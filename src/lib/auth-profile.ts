import type { User } from "@supabase/supabase-js";

function text(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const result = value.trim();
  return result && result.length <= 254 && !/[\u0000-\u001f\u007f-\u009f]/.test(result) ? result : null;
}

function avatar(value: unknown): string | null {
  const candidate = text(value);
  if (!candidate) return null;
  try {
    const url = new URL(candidate);
    if (url.protocol !== "https:" || url.username || url.password ||
        /\.svg(?:$|[?#])/i.test(decodeURIComponent(url.pathname) + url.search + url.hash)) return null;
    return url.toString();
  } catch {
    return null;
  }
}

export function toAuthProfile(user: User) {
  const metadata = user.user_metadata ?? {};
  const email = text(user.email);
  const localPart = email?.includes("@") ? text(email.split("@")[0]) : null;
  return {
    name: text(metadata.full_name) ?? text(metadata.name) ?? text(metadata.display_name) ??
      text(metadata.username) ?? localPart ?? "Mi cuenta",
    email,
    avatarUrl: avatar(metadata.avatar_url) ?? avatar(metadata.picture),
  };
}
