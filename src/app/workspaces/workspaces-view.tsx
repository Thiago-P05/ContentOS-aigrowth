import type { OAuthCallback } from "./connections-model";
import { WorkspacesApp } from "./workspaces-app";
import { WorkspacesUnavailable } from "./workspaces-unavailable";
import type { WorkspacesPageData } from "./workspaces-types";

/** Picks the screen for what the loader returned. No hooks, so the page can render it on the server. */
export function WorkspacesView({ data, callback = null }: { data: WorkspacesPageData; callback?: OAuthCallback | null }) {
  if (data.status === "ready") {
    return (
      <WorkspacesApp
        workspaces={data.workspaces}
        activeWorkspaceId={data.activeWorkspaceId}
        legacyWorkspaceId={data.legacyWorkspaceId ?? null}
        callback={callback}
      />
    );
  }
  return <WorkspacesUnavailable reason={data.status === "unauthenticated" ? "session" : "service"} />;
}
