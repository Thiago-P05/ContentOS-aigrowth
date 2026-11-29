/**
 * Pure model for the navigation of the one app chrome (`AppChrome`, in `app-shell.tsx`), which the root
 * `AppShell` and the workspace pages both render: where each destination lives, how the answer of
 * `GET /api/workspaces/navigation` is validated, and where a workspace switch should land.
 * No React, no DOM and no `server-only`, so it is safe to import from anywhere and easy to test.
 *
 * Rules that run through everything here:
 *  - The answer is untrusted until parsed: ids must be UUIDs, the active and legacy ids must belong
 *    to the user's own list, and only `id`, `name` and `logoUrl` of each workspace are kept.
 *  - Nothing here reads the URL to decide which workspace is active. That is the server cookie.
 *  - Nothing here derives a permission from the pathname either: whether the historical sections are
 *    offered (`offersLegacyNavigation`) is decided from the server's own data, never from where the user is.
 */

import type { WorkspaceSummary } from "./workspace-model";

export const WORKSPACES_HREF = "/workspaces";
/** Canonical credentials page: top level, not inside `/workspaces`. */
export const CREDENTIALS_PAGE_HREF = "/credentials";
/** Where credentials used to live. Still answered, but only to forward to `CREDENTIALS_PAGE_HREF`. */
export const OLD_CREDENTIALS_PAGE_HREF = "/workspaces/credentials";
/** Settings of a workspace created in the app. */
export const NATIVE_SETTINGS_HREF = "/workspaces/settings";
/** Settings of the workspace that owns the pre-existing history (its three real connections live here). */
export const LEGACY_SETTINGS_HREF = "/account";
export const NAVIGATION_ENDPOINT = "/api/workspaces/navigation";

/** Old in-page anchor of the credentials section. Links in the wild may still carry it. */
export const OLD_CREDENTIALS_HASH = "#workspace-credentials-heading";

/** Exactly the old anchor: nothing else (another hash, a different case, a prefix) is ever forwarded. */
export function isOldCredentialsHash(hash: string) {
  return hash === OLD_CREDENTIALS_HASH;
}

/**
 * The workspace flow (`/workspaces`, `/workspaces/*` and `/credentials`) renders its own chrome from each
 * page: only the page knows, server side, which workspace is active and whether it owns the history, so
 * the root `AppShell` lets these paths through untouched. Same match as the proxy (`/credentials` exactly).
 */
export function isWorkspaceFlowPath(pathname: string) {
  return pathname === WORKSPACES_HREF || pathname.startsWith(`${WORKSPACES_HREF}/`) || pathname === CREDENTIALS_PAGE_HREF;
}

// ---------------------------------------------------------------------------
// Where things are
// ---------------------------------------------------------------------------

export type WorkspaceNavId = "workspaces" | "credentials" | "settings";

export type WorkspaceNavLink = { id: WorkspaceNavId; href: string; label: string };

/** `true` only for a non-empty active id that is exactly the legacy one. */
function isLegacyId(activeWorkspaceId: string | null | undefined, legacyWorkspaceId: string | null | undefined) {
  return (
    typeof activeWorkspaceId === "string" &&
    activeWorkspaceId !== "" &&
    typeof legacyWorkspaceId === "string" &&
    activeWorkspaceId === legacyWorkspaceId
  );
}

/**
 * Whether the chrome offers the historical sections (Dashboard, Biblioteca, … and `/account`): only when
 * the ACTIVE workspace is in the user's own list and is exactly the one the server linked to the history.
 * Any other workspace, no active one, or no link at all gets the same chrome without those routes.
 * The inputs are the server's own data (list, cookie checked against the list, owner binding); the
 * pathname, the query and any client flag play no part.
 */
export function offersLegacyNavigation(
  workspaces: readonly { id: string }[],
  activeWorkspaceId: string | null | undefined,
  legacyWorkspaceId: string | null | undefined,
) {
  const active = workspaces.find((workspace) => workspace.id === activeWorkspaceId);
  return active !== undefined && isLegacyId(active.id, legacyWorkspaceId);
}

/** Settings for the active workspace: the existing page for the legacy one, the new page for the rest. */
export function settingsHref(activeWorkspaceId: string | null | undefined, legacyWorkspaceId: string | null | undefined) {
  return isLegacyId(activeWorkspaceId, legacyWorkspaceId) ? LEGACY_SETTINGS_HREF : NATIVE_SETTINGS_HREF;
}

/** The three separate destinations, in the order both navigations show them. */
export function workspaceNavLinks(settings: string): readonly WorkspaceNavLink[] {
  return [
    { id: "workspaces", href: WORKSPACES_HREF, label: "Espacios de trabajo" },
    { id: "credentials", href: CREDENTIALS_PAGE_HREF, label: "Credenciales" },
    { id: "settings", href: settings, label: "Settings" },
  ];
}

/** Exact match on the path (never a prefix, never the query or the hash): `aria-current` is only true for the page being shown. */
export function isCurrentPath(pathname: string, href: string) {
  return pathname === href;
}

// ---------------------------------------------------------------------------
// GET /api/workspaces/navigation
// ---------------------------------------------------------------------------

export type WorkspaceNavigation = {
  workspaces: WorkspaceSummary[];
  activeWorkspaceId: string | null;
  legacyWorkspaceId: string | null;
};

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_NAME_LENGTH = 200;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Strict parser. Any malformed workspace invalidates the whole answer: a partial switcher would hide
 * workspaces the user owns. Unknown properties are dropped, never read.
 */
export function parseWorkspaceNavigation(body: unknown): WorkspaceNavigation | null {
  if (!isRecord(body) || !Array.isArray(body.workspaces)) return null;

  const seen = new Set<string>();
  const workspaces: WorkspaceSummary[] = [];
  for (const row of body.workspaces) {
    if (!isRecord(row)) return null;
    const { id, name, logoUrl } = row;
    if (typeof id !== "string" || !UUID_PATTERN.test(id) || typeof name !== "string" || name.length > MAX_NAME_LENGTH) return null;
    if (logoUrl !== undefined && logoUrl !== null && typeof logoUrl !== "string") return null;
    if (seen.has(id)) return null;
    seen.add(id);
    workspaces.push({ id, name, logoUrl: typeof logoUrl === "string" ? logoUrl : null });
  }

  const { activeWorkspaceId, legacyWorkspaceId } = body;
  if (activeWorkspaceId !== undefined && activeWorkspaceId !== null && typeof activeWorkspaceId !== "string") return null;
  if (legacyWorkspaceId !== undefined && legacyWorkspaceId !== null && typeof legacyWorkspaceId !== "string") return null;

  return {
    workspaces,
    activeWorkspaceId: typeof activeWorkspaceId === "string" && seen.has(activeWorkspaceId) ? activeWorkspaceId : null,
    legacyWorkspaceId: typeof legacyWorkspaceId === "string" && seen.has(legacyWorkspaceId) ? legacyWorkspaceId : null,
  };
}

export type NavigationResult =
  | { ok: true; navigation: WorkspaceNavigation }
  | { ok: false; aborted: boolean; status: number };

/**
 * One GET with the session cookie. Failures are values; `aborted` tells a cancelled request (unmount)
 * apart from a real failure. It never logs and never reads the error.
 */
export async function fetchWorkspaceNavigation(signal: AbortSignal, fetchImpl: typeof fetch = fetch): Promise<NavigationResult> {
  let response: Response;
  try {
    response = await fetchImpl(NAVIGATION_ENDPOINT, { method: "GET", credentials: "same-origin", cache: "no-store", signal });
  } catch {
    return { ok: false, aborted: signal.aborted, status: 0 };
  }
  if (!response.ok) {
    await response.arrayBuffer().catch(() => undefined);
    return { ok: false, aborted: false, status: response.status };
  }
  const body: unknown = await response.json().catch(() => null);
  const navigation = parseWorkspaceNavigation(body);
  return navigation ? { ok: true, navigation } : { ok: false, aborted: signal.aborted, status: response.status };
}

// ---------------------------------------------------------------------------
// Switching
// ---------------------------------------------------------------------------

function isLegacyAccountPath(pathname: string) {
  return pathname === LEGACY_SETTINGS_HREF || pathname.startsWith(`${LEGACY_SETTINGS_HREF}/`);
}

/**
 * Where to go once the server confirmed the new active workspace. `null` means «stay on this page and
 * re-read it» (the page is the same for any workspace).
 *
 *  - Settings keeps being Settings: `/account` for the legacy workspace, `/workspaces/settings` for any other.
 *  - From the legacy panel, another workspace means the workspace flow, so `/workspaces`; choosing the
 *    legacy workspace again changes nothing there.
 *  - Inside the workspace flow every other page is the same page for any workspace.
 *
 * Always a fixed path, never built from the URL, the id or anything the server sent.
 */
export function switchDestination(input: {
  pathname: string;
  targetId: string;
  legacyWorkspaceId: string | null | undefined;
}): string | null {
  const { pathname, targetId, legacyWorkspaceId } = input;
  const toLegacy = isLegacyId(targetId, legacyWorkspaceId);

  if (isLegacyAccountPath(pathname)) return toLegacy ? null : NATIVE_SETTINGS_HREF;
  if (pathname === NATIVE_SETTINGS_HREF) return toLegacy ? LEGACY_SETTINGS_HREF : null;
  if (isWorkspaceFlowPath(pathname)) return null;
  return toLegacy ? null : WORKSPACES_HREF;
}
