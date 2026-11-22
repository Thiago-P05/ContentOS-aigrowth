/**
 * Pure model for the social accounts of a workspace: the shape the API may
 * return, the OAuth return parameters, and the copy decisions that depend on
 * them. No React, no network, no `server-only`.
 *
 * Two rules run through everything here:
 *  - The API list is the only source of truth for which accounts exist. The
 *    URL (`?connected=…`) never proves a connection and never selects a workspace.
 *  - Anything that is interpolated into a URL has been validated first.
 */

import type { WorkspaceSummary } from "@/components/workspaces/workspace-model";
import { PLATFORM_LABELS } from "@/lib/platforms";

export const OAUTH_PLATFORMS = ["instagram", "tiktok", "youtube"] as const;
export type OAuthPlatform = (typeof OAUTH_PLATFORMS)[number];

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_PATTERN.test(value);
}

export function isOAuthPlatform(value: unknown): value is OAuthPlatform {
  return typeof value === "string" && (OAUTH_PLATFORMS as readonly string[]).includes(value);
}

export function platformName(platform: OAuthPlatform): string {
  return PLATFORM_LABELS[platform];
}

// ---------------------------------------------------------------------------
// API payload: GET /api/workspaces/{id}/connections
// ---------------------------------------------------------------------------

export type ConnectionStatus = "active" | "disconnected";

export type WorkspaceConnection = {
  id: string;
  platform: OAuthPlatform;
  accountUsername: string | null;
  displayName: string | null;
  status: ConnectionStatus;
};

export type ConnectionProviders = Record<OAuthPlatform, boolean>;

export type ConnectionsPayload = {
  connections: WorkspaceConnection[];
  providers: ConnectionProviders;
};

const MAX_TEXT_LENGTH = 200;

/** `undefined` means "not a string or null": the payload is malformed. */
function cleanText(value: unknown): string | null | undefined {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") return undefined;
  const text = Array.from(value.trim()).slice(0, MAX_TEXT_LENGTH).join("");
  return text || null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Strict parser. Any violation of the contract (unknown status or platform,
 * bad id, duplicate id, provider flag that is not a real boolean) invalidates
 * the whole payload: showing a partial or reinterpreted list would be worse
 * than saying it could not be read.
 */
export function parseConnectionsPayload(value: unknown): ConnectionsPayload | null {
  if (!isRecord(value) || !Array.isArray(value.connections) || !isRecord(value.providers)) return null;

  const providers = {} as ConnectionProviders;
  for (const platform of OAUTH_PLATFORMS) {
    const flag = value.providers[platform];
    if (typeof flag !== "boolean") return null;
    providers[platform] = flag;
  }

  const seen = new Set<string>();
  const connections: WorkspaceConnection[] = [];
  for (const row of value.connections) {
    if (!isRecord(row)) return null;
    const { id, platform, status } = row;
    if (!isUuid(id) || !isOAuthPlatform(platform) || (status !== "active" && status !== "disconnected")) return null;
    const accountUsername = cleanText(row.accountUsername);
    const displayName = cleanText(row.displayName);
    if (accountUsername === undefined || displayName === undefined) return null;
    const key = id.toLowerCase();
    if (seen.has(key)) return null;
    seen.add(key);
    connections.push({ id, platform, accountUsername, displayName, status });
  }
  return { connections, providers };
}

function asHandle(username: string) {
  return username.startsWith("@") ? username : `@${username}`;
}

/** Main line for an account row. */
export function connectionLabel(connection: Pick<WorkspaceConnection, "displayName" | "accountUsername">): string {
  if (connection.displayName) return connection.displayName;
  if (connection.accountUsername) return asHandle(connection.accountUsername);
  return "Cuenta sin nombre";
}

/** Secondary line (`@username`), only when it adds something to the label. */
export function connectionHandle(connection: Pick<WorkspaceConnection, "displayName" | "accountUsername">): string | null {
  if (!connection.displayName || !connection.accountUsername) return null;
  const handle = asHandle(connection.accountUsername);
  return handle.toLowerCase() === connection.displayName.toLowerCase() ? null : handle;
}

export function groupByPlatform(connections: readonly WorkspaceConnection[]): Record<OAuthPlatform, WorkspaceConnection[]> {
  const groups: Record<OAuthPlatform, WorkspaceConnection[]> = { instagram: [], tiktok: [], youtube: [] };
  for (const connection of connections) groups[connection.platform].push(connection);
  return groups;
}

// ---------------------------------------------------------------------------
// Starting OAuth: GET /api/oauth/{platform}/start?workspaceId={id}
// ---------------------------------------------------------------------------

/**
 * Same-origin URL that starts the provider authorization. It is a real
 * navigation (render it in an `<a>`, never in `next/link` or `fetch`), so both
 * parts are validated before being interpolated; `null` if either is not valid.
 */
export function buildOAuthStartHref(platform: unknown, workspaceId: unknown): string | null {
  if (!isOAuthPlatform(platform) || !isUuid(workspaceId)) return null;
  return `/api/oauth/${platform}/start?workspaceId=${encodeURIComponent(workspaceId)}`;
}

// ---------------------------------------------------------------------------
// Returning from OAuth: /workspaces?connected=…&workspaceId=… | ?error=oauth
// ---------------------------------------------------------------------------

export type OAuthCallback =
  | { kind: "connected"; platform: OAuthPlatform; workspaceId: string | null }
  | { kind: "error"; workspaceId: string | null };

export const OAUTH_CALLBACK_PARAMS = ["connected", "error", "workspaceId"] as const;

type SearchParams = Record<string, string | string[] | undefined>;

/**
 * Reads what the OAuth callback left in the URL. It is untrusted input: only
 * exact, single, well-formed values are accepted. `error` wins over `connected`
 * so a mixed URL can never read as a success.
 */
export function parseOAuthCallback(params: SearchParams): OAuthCallback | null {
  const { connected, error, workspaceId } = params;
  const workspace = isUuid(workspaceId) ? workspaceId : null;
  if (error === "oauth") return { kind: "error", workspaceId: workspace };
  if (typeof connected === "string" && isOAuthPlatform(connected)) {
    return { kind: "connected", platform: connected, workspaceId: workspace };
  }
  return null;
}

export type CallbackNotice = {
  tone: "info" | "error";
  message: string;
  /** Offered only as an explicit action; nothing is activated automatically. */
  activate?: { id: string; name: string };
};

/**
 * What to tell the user about the return from a provider.
 *
 * - A success is only mentioned when the URL names the *active* workspace; if it names another
 *   one of the user's workspaces the notice says so and offers to activate it, never attributes
 *   the result to the current one.
 * - A success without a verifiable workspace (absent, malformed or not the user's) is dropped.
 * - The wording never states that an account exists: the list below the notice does that.
 */
export function describeCallback(
  callback: OAuthCallback | null,
  workspaces: readonly WorkspaceSummary[],
  activeWorkspaceId: string | null,
): CallbackNotice | null {
  if (!callback) return null;

  const target = callback.workspaceId
    ? workspaces.find((workspace) => workspace.id.toLowerCase() === callback.workspaceId?.toLowerCase()) ?? null
    : null;
  const isActive = Boolean(target && activeWorkspaceId && target.id === activeWorkspaceId);

  if (callback.kind === "connected") {
    if (!target) return null;
    const provider = platformName(callback.platform);
    if (isActive) {
      return { tone: "info", message: `Volviste de ${provider}. La lista de abajo muestra las cuentas de este espacio de trabajo.` };
    }
    return {
      tone: "info",
      message: `Volviste de ${provider} para «${target.name}», que no es el espacio de trabajo activo. Activalo para ver sus cuentas.`,
      activate: { id: target.id, name: target.name },
    };
  }

  if (target && !isActive) {
    return {
      tone: "error",
      message: `No pudimos completar la conexión para «${target.name}». Activalo y probá de nuevo.`,
      activate: { id: target.id, name: target.name },
    };
  }
  return { tone: "error", message: "No pudimos conectar la cuenta. Probá de nuevo." };
}
