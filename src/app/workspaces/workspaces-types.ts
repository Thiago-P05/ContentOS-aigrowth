import type { WorkspaceSummary } from "@/components/workspaces/workspace-model";

/** What the server hands to the browser for `/workspaces`. Never includes bucket paths or other users' data. */
export type WorkspacesPageData =
  | { status: "ready"; workspaces: WorkspaceSummary[]; activeWorkspaceId: string | null; legacyWorkspaceId?: string | null }
  /** The session could not be verified. Bounded fallback instead of a redirect, so it cannot loop with the proxy. */
  | { status: "unauthenticated" }
  | { status: "unavailable" };
