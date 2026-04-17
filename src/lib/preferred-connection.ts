import type { PlatformConnection } from "@/lib/types";

export const DEFAULT_INSTAGRAM_USERNAME = "thiagoperez.ia";

export function resolvePreferredConnectionId(
  availableConnections: PlatformConnection[],
  requestedConnectionId?: string | null,
  preferredUsername = DEFAULT_INSTAGRAM_USERNAME,
) {
  if (requestedConnectionId === "all") {
    return "all";
  }

  if (
    requestedConnectionId &&
    availableConnections.some((connection) => connection.id === requestedConnectionId)
  ) {
    return requestedConnectionId;
  }

  const normalizedPreferred = preferredUsername.trim().toLowerCase();
  const preferredConnection = availableConnections.find(
    (connection) =>
      typeof connection.accountUsername === "string" &&
      connection.accountUsername.trim().toLowerCase() === normalizedPreferred,
  );

  if (preferredConnection) {
    return preferredConnection.id;
  }

  return availableConnections[0]?.id ?? null;
}
