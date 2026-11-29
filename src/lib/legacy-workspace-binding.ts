import "server-only";

// Configuration must use canonical lowercase UUIDs, as required by legacy auth.
const canonicalUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Resolve only against a list already filtered by the authenticated owner. */
export function resolveLegacyWorkspaceId(
  ownerId: string,
  workspaces: readonly { id: string }[],
  allowedUserId: string | undefined,
  configuredWorkspaceId: string | undefined,
): string | null {
  if (!allowedUserId || !configuredWorkspaceId ||
      !canonicalUuid.test(allowedUserId) || !canonicalUuid.test(configuredWorkspaceId) ||
      ownerId !== allowedUserId) return null;

  return workspaces.find((workspace) => workspace.id === configuredWorkspaceId)?.id ?? null;
}
