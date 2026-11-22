import type { User } from "@supabase/supabase-js";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function avatarRevision(user: User): string | null {
  const revision = user.user_metadata?.contentos_avatar_revision;
  return uuid.test(user.id ?? "") && typeof revision === "string" && uuid.test(revision) ? revision : null;
}

export function validDisplayName(value: unknown): string | null {
  if (typeof value !== "string" || /[\u0000-\u001f\u007f-\u009f]/.test(value)) return null;
  const name = value.trim();
  return name.length >= 2 && name.length <= 60 ? name : null;
}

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
    avatarUrl: avatarRevision(user) ? `/api/auth/profile/avatar?v=${avatarRevision(user)}` :
      avatar(metadata.avatar_url) ?? avatar(metadata.picture),
  };
}
