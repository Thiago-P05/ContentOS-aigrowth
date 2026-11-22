/** Shared by proxy, server guards and their OAuth/MCP consumers. */
export function isLegacyUserAllowed(
  user: { id: string; email?: string | null } | null | undefined,
  config: { allowedId?: string; allowedEmail?: string; signupEnabled: boolean },
) {
  if (!user) return false;
  const id = config.allowedId?.trim();
  if (id && user.id === id) return true;
  if (config.signupEnabled) return false;
  const email = config.allowedEmail?.trim().toLowerCase();
  return Boolean(email && user.email?.trim().toLowerCase() === email);
}
