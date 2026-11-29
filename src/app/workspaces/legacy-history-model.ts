/**
 * Pure model for the «historial existente» access of `/workspaces`: when it applies and where it goes.
 * No React, no network, no `server-only`.
 *
 * Rules:
 *  - It applies only to the ACTIVE workspace, and only when its id is exactly the one the server marked
 *    as the user's legacy workspace (`legacyWorkspaceId`, resolved from the authenticated owner and the
 *    environment, never from the URL). No normalization: a different spelling is a different workspace.
 *  - It is access, not data: nothing here knows or says what the history contains.
 */

export const LEGACY_HEADING_ID = "workspace-legacy-heading";
export const LEGACY_ACCOUNTS_HREF = "/account";

export type LegacyDestinationId = "dashboard" | "content" | "scripts" | "calendar" | "accounts";

export type LegacyDestination = { id: LegacyDestinationId; label: string; href: string };

/**
 * Fixed list, in the order the sections are used. «Settings» is `/account`: the connections of the
 * existing history stay managed there, the workspace page does not list or repeat them.
 */
export const LEGACY_DESTINATIONS: readonly LegacyDestination[] = [
  { id: "dashboard", label: "Dashboard", href: "/dashboard" },
  { id: "content", label: "Biblioteca", href: "/content" },
  { id: "scripts", label: "Guiones", href: "/scripts" },
  { id: "calendar", label: "Calendario", href: "/calendar" },
  { id: "accounts", label: "Settings", href: LEGACY_ACCOUNTS_HREF },
];

/** Secondary, shown as a compact sentence so the section stays light. */
export const LEGACY_SECONDARY_DESTINATIONS: readonly { label: string; href: string }[] = [
  { label: "Público", href: "/audience" },
  { label: "Agentes", href: "/agents" },
];

/** `true` only for a non-empty active id that is exactly the legacy one. Anything else (null, undefined, empty) is `false`. */
export function isLegacyWorkspaceActive(
  activeWorkspaceId: string | null | undefined,
  legacyWorkspaceId: string | null | undefined,
): boolean {
  return (
    typeof activeWorkspaceId === "string" &&
    activeWorkspaceId !== "" &&
    typeof legacyWorkspaceId === "string" &&
    activeWorkspaceId === legacyWorkspaceId
  );
}
