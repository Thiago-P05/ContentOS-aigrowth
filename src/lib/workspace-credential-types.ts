export const CREDENTIAL_KEYS = [
  "INSTAGRAM_CLIENT_ID", "INSTAGRAM_CLIENT_SECRET", "INSTAGRAM_ACCESS_TOKEN", "INSTAGRAM_USER_ID",
  "TIKTOK_CLIENT_KEY", "TIKTOK_CLIENT_SECRET",
  "YOUTUBE_CLIENT_ID", "YOUTUBE_CLIENT_SECRET",
  "OPENROUTER_API_KEY_ANALYSIS", "OPENROUTER_API_KEY_TRANSCRIPTION",
  "OPENROUTER_API_KEY_ANALYSIS_COMPETENCIA", "OPENROUTER_API_KEY",
] as const;

export type CredentialKey = (typeof CREDENTIAL_KEYS)[number];
export type CredentialStatus = Record<CredentialKey, { configured: boolean }>;
export type CredentialValues = Partial<Record<CredentialKey, string>>;

export function isCredentialKey(key: string): key is CredentialKey {
  return (CREDENTIAL_KEYS as readonly string[]).includes(key);
}

/** Nonblank credential values must fit the encrypted envelope and contain no controls. */
export function isValidCredentialValue(value: string): boolean {
  return value.trim().length > 0 &&
    !Array.from(value).some((char) => {
      const code = char.charCodeAt(0);
      return code <= 31 || (code >= 127 && code <= 159);
    }) &&
    new TextEncoder().encode(value).byteLength <= 4096;
}
