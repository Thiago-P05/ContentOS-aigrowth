import "server-only";

import { cookies } from "next/headers";
import type { WorkspaceSummary } from "@/components/workspaces/workspace-model";
import { resolveLegacyWorkspaceId } from "@/lib/legacy-workspace-binding";
import { SecurityError } from "@/lib/security-error";
import { workspaceLogoPath } from "@/lib/workspace-logo";
import { ACTIVE_WORKSPACE_COOKIE, listWorkspacesForUser, workspaceIdPattern } from "@/lib/workspaces";
import type { WorkspacesPageData } from "./workspaces-types";

/**
 * Canonical private logo URL, only when the stored path is exactly `<id>/logo`.
 * The bucket path itself never reaches the browser. `updated_at` changes on
 * every upload, so it doubles as the revision that makes the same URL reload;
 * sidebar and settings read it from the same row, so they cannot disagree.
 */
function logoUrlFor(id: string, logoPath: unknown, updatedAt: unknown): string | null {
  if (logoPath !== workspaceLogoPath(id)) return null;
  const url = `/api/workspaces/${id}/logo`;
  return typeof updatedAt === "string" && updatedAt.length > 0 && updatedAt.length <= 64
    ? `${url}?v=${encodeURIComponent(updatedAt)}`
    : url;
}

/** Maps owner-filtered rows (snake_case) to what the UI needs. Malformed rows are dropped. */
export function toWorkspaceSummaries(rows: readonly unknown[]): WorkspaceSummary[] {
  const summaries: WorkspaceSummary[] = [];
  for (const row of rows) {
    if (typeof row !== "object" || row === null) continue;
    const { id, name, logo_path: logoPath, updated_at: updatedAt } = row as Record<string, unknown>;
    if (typeof id !== "string" || !workspaceIdPattern.test(id) || typeof name !== "string") continue;
    summaries.push({ id, name, logoUrl: logoUrlFor(id, logoPath, updatedAt) });
  }
  return summaries;
}

/**
 * The active workspace is the cookie value, but only if it is one of the
 * caller's own workspaces. Matching against the already-loaded list is the
 * ownership check; no second query or session read is needed.
 */
export function pickActiveWorkspaceId(workspaces: readonly WorkspaceSummary[], cookieValue: string | undefined): string | null {
  if (!cookieValue) return null;
  const wanted = cookieValue.toLowerCase();
  return workspaces.find((workspace) => workspace.id.toLowerCase() === wanted)?.id ?? null;
}

/**
 * Loads everything `/workspaces` needs: one authenticated read of the user's
 * own workspaces plus the active cookie. It reads no legacy/global data.
 *
 * Depends on the shared `SecurityError` (from `@/lib/security-error`, thrown by
 * `requireWorkspaceUser`): status 401 means "no valid session", anything else
 * is reported as unavailable. Both are values, not exceptions, so the page can
 * render a bounded state.
 */
export async function loadWorkspacesPage(): Promise<WorkspacesPageData> {
  try {
    const { ownerId, workspaces: rows } = await listWorkspacesForUser();
    const workspaces = toWorkspaceSummaries(rows ?? []);
    const legacyWorkspaceId = resolveLegacyWorkspaceId(
      ownerId, workspaces, process.env.ALLOWED_USER_ID, process.env.CONTENTOS_LEGACY_WORKSPACE_ID,
    );
    const cookieValue = (await cookies()).get(ACTIVE_WORKSPACE_COOKIE)?.value;
    return {
      status: "ready",
      workspaces,
      activeWorkspaceId: pickActiveWorkspaceId(workspaces, cookieValue) ?? legacyWorkspaceId,
      ...(legacyWorkspaceId ? { legacyWorkspaceId } : {}),
    };
  } catch (error) {
    if (error instanceof SecurityError && error.status === 401) return { status: "unauthenticated" };
    console.error("[workspaces] page load failed:", error instanceof Error ? error.name : typeof error);
    return { status: "unavailable" };
  }
}
