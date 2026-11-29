export function normalizeRedirectPath(value: string | null | undefined) {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) {
    return "/";
  }

  for (const character of value) {
    const code = character.charCodeAt(0);
    if (code <= 0x1f || (code >= 0x7f && code <= 0x9f)) {
      return "/";
    }
  }

  try {
    const origin = "https://redirect.invalid";
    return new URL(value, origin).origin === origin ? value : "/";
  } catch {
    return "/";
  }
}
