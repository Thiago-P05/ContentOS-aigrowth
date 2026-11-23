"use client";

import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { AppChrome } from "@/components/app-shell";
import { WorkspaceOnboarding, type WorkspaceOnboardingValues } from "@/components/workspaces/workspace-onboarding";
import type { WorkspaceSummary } from "@/components/workspaces/workspace-model";
import { offersLegacyNavigation, switchDestination } from "@/components/workspaces/workspace-navigation";
import { NewWorkspaceDialog } from "./new-workspace-dialog";
import { activateWorkspaceRequest, createWorkspaceRequest } from "./workspaces-api";
import { WorkspaceOnboardingFrame } from "./workspace-shell";

export type WorkspaceFrameContext = {
  /** A request or refresh is in flight: every action is blocked. */
  busy: boolean;
  /** Workspace being activated, to label that row. */
  pendingId: string | null;
  /** Activates a workspace of the user's list (the same action as the switcher). */
  select: (workspaceId: string) => void;
  /** `opener`: the control that stays on screen and should get focus back; null when it will unmount (menu item). */
  openDialog: (opener: HTMLElement | null) => void;
  /** Re-reads the server data of this page. */
  refresh: () => void;
  /** Attach it to the page's h1 (`ref={headingRef}`): it takes focus when the first workspace is created. */
  headingRef: (element: HTMLHeadingElement | null) => void;
};

const FrameContext = createContext<WorkspaceFrameContext | null>(null);

/** What the frame offers to the screen it wraps. Only callable from inside a `WorkspaceFrame`. */
export function useWorkspaceFrame(): WorkspaceFrameContext {
  const context = useContext(FrameContext);
  if (!context) throw new Error("useWorkspaceFrame must be used inside a WorkspaceFrame");
  return context;
}

export type WorkspaceFrameProps = {
  workspaces: WorkspaceSummary[];
  activeWorkspaceId: string | null;
  /** The workspace the server linked to the existing history. */
  legacyWorkspaceId?: string | null;
  /** Fixed path of the page (never read from the URL): marks the current link and decides where a switch lands. */
  pathname: string;
  /** Runs once a workspace was activated or created, before the page moves or refreshes (to drop page-level notices). */
  onWorkspaceChanged?: () => void;
  /** The screen's body; it reads the frame through `useWorkspaceFrame()`. Not rendered for the first-workspace onboarding. */
  children: ReactNode;
};

/**
 * What every screen of the workspace flow shares: the shell with the switcher, the «new workspace»
 * dialog, the first-workspace onboarding and the way a switch happens. Screens only provide their body.
 *
 * All data comes from the server component as props; every mutation is "POST, then move or
 * `router.refresh()`", so the list, the switcher and the logo revision (`?v=`) are always re-read from
 * one place. Switching never trusts the URL: the cookie the server just set is what counts.
 */
export function WorkspaceFrame({
  workspaces,
  activeWorkspaceId,
  legacyWorkspaceId = null,
  pathname,
  onWorkspaceChanged,
  children,
}: WorkspaceFrameProps) {
  const router = useRouter();
  const [isRefreshing, startTransition] = useTransition();
  const [submitting, setSubmitting] = useState(false);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const headingElement = useRef<HTMLHeadingElement | null>(null);
  // A callback ref: pages attach it to their h1 without the frame ever reading it while rendering.
  const headingRef = useCallback((element: HTMLHeadingElement | null) => {
    headingElement.current = element;
  }, []);
  const previousCount = useRef(workspaces.length);
  const changedRef = useRef(onWorkspaceChanged);

  useEffect(() => {
    changedRef.current = onWorkspaceChanged;
  });

  // `submitting` covers the POSTs, `isRefreshing` the re-render that follows: the UI
  // never goes idle between them, which is what prevents a double create.
  const busy = submitting || isRefreshing;

  const refresh = useCallback(() => startTransition(() => router.refresh()), [router]);

  // Arriving from onboarding replaces the whole screen: put focus on the new page's heading.
  useEffect(() => {
    if (previousCount.current === 0 && workspaces.length > 0) headingElement.current?.focus();
    previousCount.current = workspaces.length;
  }, [workspaces.length]);

  const handleSelect = useCallback(
    async (workspaceId: string) => {
      if (busy) return;
      setNotice(null);
      setPendingId(workspaceId);
      setSubmitting(true);
      let leaving = false;
      try {
        const result = await activateWorkspaceRequest(workspaceId);
        if (!result.ok) {
          setNotice(result.message);
          // Even on failure: a 401/404 means the server-rendered data is stale.
          if (result.status === 401 || result.status === 404) refresh();
          return;
        }
        changedRef.current?.();
        const destination = switchDestination({ pathname, targetId: workspaceId, legacyWorkspaceId });
        if (destination) {
          // The cookie is set: go straight to the new workspace's page. Staying busy until the browser
          // leaves keeps the old workspace's data from being usable (or flashing) in between.
          leaving = true;
          window.location.assign(destination);
          return;
        }
        refresh();
      } finally {
        if (!leaving) setSubmitting(false);
      }
    },
    [busy, refresh, pathname, legacyWorkspaceId],
  );

  const handleCreate = useCallback(
    async ({ name }: WorkspaceOnboardingValues) => {
      if (busy) return;
      setCreateError(null);
      setNotice(null);
      setSubmitting(true);
      try {
        const created = await createWorkspaceRequest(name);
        if (!created.ok) {
          setCreateError(created.message);
          if (created.status === 401) refresh();
          return;
        }
        setPendingId(created.workspace.id);
        const activated = await activateWorkspaceRequest(created.workspace.id);
        if (!activated.ok) {
          // It exists and is listed after the refresh; the user can enter it from there.
          setNotice("Creamos el espacio de trabajo, pero no pudimos activarlo. Elegilo de la lista para entrar.");
        }
        changedRef.current?.();
        setDialogOpen(false);
        refresh();
      } finally {
        setSubmitting(false);
      }
    },
    [busy, refresh],
  );

  const openDialog = useCallback((opener: HTMLElement | null) => {
    openerRef.current = opener;
    setCreateError(null);
    setDialogOpen(true);
  }, []);

  // Radix returns focus to a `Dialog.Trigger`, which this dialog does not have, and cancels its own
  // default otherwise: without this, closing would leave focus on <body>.
  function restoreFocus(event: Event) {
    event.preventDefault();
    const opener = openerRef.current;
    if (opener?.isConnected) {
      opener.focus();
      return;
    }
    // Opened from the switcher's menu item (gone by now): back to the switcher that is actually visible.
    for (const trigger of document.querySelectorAll<HTMLElement>('[data-slot="workspace-switcher"]')) {
      if (trigger.getClientRects().length > 0) {
        trigger.focus();
        return;
      }
    }
  }

  if (workspaces.length === 0) {
    return (
      <WorkspaceOnboardingFrame>
        <div className="flex w-full max-w-sm flex-col gap-4">
          <WorkspaceOnboarding mode="first" onSubmit={handleCreate} isSubmitting={busy} errorMessage={createError} />
          {/* Credentials and accounts live inside a workspace: say so here, where the links from any chrome land. */}
          <p data-slot="credentials-hint" className="text-sm text-muted-foreground">
            Las credenciales y las cuentas conectadas se cargan dentro de cada espacio de trabajo. Cuando crees el primero, vas a encontrarlas en «Credenciales» y en «Settings».
          </p>
        </div>
      </WorkspaceOnboardingFrame>
    );
  }

  const context: WorkspaceFrameContext = { busy, pendingId, select: handleSelect, openDialog, refresh, headingRef };
  const active = workspaces.find((workspace) => workspace.id === activeWorkspaceId);

  return (
    <>
      <AppChrome
        pathname={pathname}
        showLegacyNavigation={offersLegacyNavigation(workspaces, activeWorkspaceId, legacyWorkspaceId)}
        switcher={{
          workspaces,
          activeWorkspaceId,
          isSwitching: busy,
          onSelectWorkspace: handleSelect,
          onCreateWorkspace: () => openDialog(null),
        }}
        notice={notice}
        onDismissNotice={() => setNotice(null)}
      >
        <p role="status" className="sr-only">
          {active ? `Espacio de trabajo activo: ${active.name}` : ""}
        </p>
        <FrameContext.Provider value={context}>{children}</FrameContext.Provider>
      </AppChrome>
      <NewWorkspaceDialog
        open={dialogOpen}
        onOpenChange={(next) => {
          setDialogOpen(next);
          if (!next) setCreateError(null);
        }}
        isSubmitting={busy}
        errorMessage={createError}
        onSubmit={handleCreate}
        onCloseAutoFocus={restoreFocus}
      />
    </>
  );
}
