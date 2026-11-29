/**
 * Pure model for `/workspaces/settings`: when the page must not render and where it sends the user.
 * No React, no network, no `server-only`.
 *
 * Settings of the workspace that owns the existing history is `/account`, which already shows its three
 * real connections. This page never lists (or mounts an empty list of) that workspace's accounts and
 * never moves tokens. The one exception is an OAuth return that names ANOTHER workspace of the user
 * while the history one is active: the page keeps the notice, with its explicit «Activar» action.
 */

import { LEGACY_SETTINGS_HREF } from "@/components/workspaces/workspace-navigation";
import { describeCallback, type OAuthCallback } from "./connections-model";
import { isLegacyWorkspaceActive } from "./legacy-history-model";
import type { WorkspacesPageData } from "./workspaces-types";

/**
 * Where to redirect on the server, or `null` to render the page. Decided from the loader's data
 * (the user's own list and the cookie that was already checked against it), never from the URL: the URL
 * only says what an OAuth return left behind and can never change which workspace is active.
 *
 *  - Not the legacy workspace (or no active one): render.
 *  - Legacy active and the return names another of the user's workspaces: render, to show the notice
 *    with the explicit activation.
 *  - Legacy active otherwise: `/account`, keeping a generic failure as the same `?error=oauth` that
 *    page already understands, so it is not lost on the way.
 */
export function settingsRedirect(data: WorkspacesPageData, callback: OAuthCallback | null): string | null {
  if (data.status !== "ready") return null;
  const active = data.workspaces.find((workspace) => workspace.id === data.activeWorkspaceId) ?? null;
  if (!active || !isLegacyWorkspaceActive(active.id, data.legacyWorkspaceId)) return null;

  if (describeCallback(callback, data.workspaces, data.activeWorkspaceId)?.activate) return null;
  return callback?.kind === "error" ? `${LEGACY_SETTINGS_HREF}?error=oauth` : LEGACY_SETTINGS_HREF;
}
