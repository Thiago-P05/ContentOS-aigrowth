"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect } from "react";
import type { WorkspaceSummary } from "@/components/workspaces/workspace-model";
import {
  CREDENTIALS_PAGE_HREF,
  WORKSPACES_HREF,
  isOldCredentialsHash,
} from "@/components/workspaces/workspace-navigation";
import { uploadWorkspaceLogoRequest } from "./workspaces-api";
import { WorkspaceFrame, useWorkspaceFrame } from "./workspace-frame";
import { WorkspacesOverview } from "./workspaces-overview";

export type WorkspacesAppProps = {
  workspaces: WorkspaceSummary[];
  activeWorkspaceId: string | null;
  /**
   * The user's workspace that the server linked to the history that already existed (resolved there from
   * the authenticated owner, never from the URL). Only compared with the active one: the access to that
   * history is shown when, and only when, both are the same id.
   */
  legacyWorkspaceId?: string | null;
};

/**
 * Client half of `/workspaces`: managing the active workspace (logo, access to its history) and the
 * list. Credentials and social accounts are separate pages (`/workspaces/credentials`,
 * `/workspaces/settings`) and are not mounted here.
 */
export function WorkspacesApp({ workspaces, activeWorkspaceId, legacyWorkspaceId = null }: WorkspacesAppProps) {
  const router = useRouter();

  // Links to `/workspaces#workspace-credentials-heading` predate the credentials page. Only that exact
  // hash is forwarded, and by replacing the entry so the back button does not bounce.
  useEffect(() => {
    if (isOldCredentialsHash(window.location.hash)) router.replace(CREDENTIALS_PAGE_HREF);
  }, [router]);

  return (
    <WorkspaceFrame
      workspaces={workspaces}
      activeWorkspaceId={activeWorkspaceId}
      legacyWorkspaceId={legacyWorkspaceId}
      pathname={WORKSPACES_HREF}
    >
      <OverviewBody workspaces={workspaces} activeWorkspaceId={activeWorkspaceId} legacyWorkspaceId={legacyWorkspaceId} />
    </WorkspaceFrame>
  );
}

function OverviewBody({
  workspaces,
  activeWorkspaceId,
  legacyWorkspaceId,
}: {
  workspaces: WorkspaceSummary[];
  activeWorkspaceId: string | null;
  legacyWorkspaceId: string | null;
}) {
  const { busy, pendingId, select, openDialog, refresh, headingRef } = useWorkspaceFrame();

  const handleUploadLogo = useCallback(
    async (file: File) => {
      const target = workspaces.find((workspace) => workspace.id === activeWorkspaceId);
      if (!target) throw new Error("No active workspace");
      const result = await uploadWorkspaceLogoRequest(target.id, file);
      if (!result.ok) {
        if (result.status === 401) refresh();
        throw new Error(result.message);
      }
      // The row's new `updated_at` becomes the new `?v=` for the switcher and this page alike.
      refresh();
    },
    [workspaces, activeWorkspaceId, refresh],
  );

  return (
    <WorkspacesOverview
      workspaces={workspaces}
      activeWorkspaceId={activeWorkspaceId}
      legacyWorkspaceId={legacyWorkspaceId}
      busy={busy}
      pendingId={pendingId}
      headingRef={headingRef}
      onSelect={select}
      onCreate={openDialog}
      onUploadLogo={handleUploadLogo}
    />
  );
}
