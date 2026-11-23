import type { OAuthCallback } from "./connections-model";
import { CredentialsApp } from "./credentials-app";
import { SettingsApp } from "./settings-app";
import { WorkspacesApp } from "./workspaces-app";
import { WorkspacesUnavailable } from "./workspaces-unavailable";
import type { WorkspacesPageData } from "./workspaces-types";

/** The three screens of the workspace flow. Each one is its own route and mounts only its own sections. */
export type WorkspacesScreen = "overview" | "credentials" | "settings";

/** Picks the screen for what the loader returned. No hooks, so the page can render it on the server. */
export function WorkspacesView({
  data,
  callback = null,
  screen = "overview",
}: {
  data: WorkspacesPageData;
  /** Only read by `settings`: it is where an OAuth return lands. */
  callback?: OAuthCallback | null;
  screen?: WorkspacesScreen;
}) {
  if (data.status === "ready") {
    const common = {
      workspaces: data.workspaces,
      activeWorkspaceId: data.activeWorkspaceId,
      legacyWorkspaceId: data.legacyWorkspaceId ?? null,
    };
    if (screen === "credentials") return <CredentialsApp {...common} />;
    if (screen === "settings") return <SettingsApp {...common} callback={callback} />;
    return <WorkspacesApp {...common} />;
  }
  return <WorkspacesUnavailable reason={data.status === "unauthenticated" ? "session" : "service"} />;
}
