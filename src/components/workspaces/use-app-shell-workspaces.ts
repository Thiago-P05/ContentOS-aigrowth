"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { activateWorkspaceRequest } from "@/app/workspaces/workspaces-api";
import {
  WORKSPACES_HREF,
  fetchWorkspaceNavigation,
  switchDestination,
  type WorkspaceNavigation,
} from "./workspace-navigation";

export type AppShellWorkspacesPhase = "idle" | "loading" | "ready" | "error";

/**
 * Workspace data for the legacy chrome (`AppShell`), which has no server props to take it from.
 *
 *  - ONE read of `/api/workspaces/navigation` when `enabled` turns true (aborted if it goes away first;
 *    a late answer is ignored). Never on `/login` or inside the workspace flow, which brings its own data.
 *  - The cookie stays the source of truth: switching is the existing POST, and only after the server
 *    confirmed it does the page move. Moving is a full navigation to a fixed path (no stale panel data
 *    flashes under the new workspace); staying means «re-read this page» (`router.refresh()`).
 *  - Nothing is logged and the URL never selects a workspace.
 */
export function useAppShellWorkspaces(pathname: string, enabled: boolean) {
  const router = useRouter();
  const [state, setState] = useState<{ phase: AppShellWorkspacesPhase; navigation: WorkspaceNavigation | null }>({
    phase: "loading",
    navigation: null,
  });
  const [reloadToken, setReloadToken] = useState(0);
  const [switching, setSwitching] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    void fetchWorkspaceNavigation(controller.signal).then((result) => {
      if (controller.signal.aborted) return;
      setState(result.ok ? { phase: "ready", navigation: result.navigation } : { phase: "error", navigation: null });
    });
    return () => controller.abort();
  }, [enabled, reloadToken]);

  const navigation = state.navigation;
  const legacyWorkspaceId = navigation?.legacyWorkspaceId ?? null;

  const select = useCallback(
    async (workspaceId: string) => {
      if (switching) return;
      setError(null);
      setSwitching(true);
      const result = await activateWorkspaceRequest(workspaceId);
      if (!result.ok) {
        setSwitching(false);
        setError(result.message);
        // The list is stale (the workspace is gone, or the session): read it again.
        if (result.status === 401 || result.status === 404) setReloadToken((token) => token + 1);
        return;
      }
      const destination = switchDestination({ pathname, targetId: workspaceId, legacyWorkspaceId });
      if (destination) {
        // Stay busy until the browser leaves: nothing of this page is interactive in between.
        window.location.assign(destination);
        return;
      }
      setState((previous) =>
        previous.navigation ? { ...previous, navigation: { ...previous.navigation, activeWorkspaceId: workspaceId } } : previous,
      );
      setSwitching(false);
      router.refresh();
    },
    [switching, pathname, legacyWorkspaceId, router],
  );

  /** Creating happens in the workspace flow, where the form lives: a direct link, not a second dialog here. */
  const create = useCallback(() => {
    window.location.assign(WORKSPACES_HREF);
  }, []);

  const dismissError = useCallback(() => setError(null), []);

  return {
    phase: enabled ? state.phase : ("idle" as const),
    navigation,
    switching,
    error,
    select,
    create,
    dismissError,
  };
}
