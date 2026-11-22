"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { WorkspaceOnboarding, type WorkspaceOnboardingValues } from "@/components/workspaces/workspace-onboarding";
import type { WorkspaceSummary } from "@/components/workspaces/workspace-model";
import type { CredentialKey } from "@/lib/workspace-credential-types";
import { CallbackNotice } from "./callback-notice";
import { OAUTH_CALLBACK_PARAMS, describeCallback, type OAuthCallback } from "./connections-model";
import { CREDENTIALS_HEADING_ID, affectsConnectionProviders, shouldFocusCredentialsAfterActivation } from "./credentials-model";
import { NewWorkspaceDialog } from "./new-workspace-dialog";
import { activateWorkspaceRequest, createWorkspaceRequest, uploadWorkspaceLogoRequest } from "./workspaces-api";
import { WorkspaceOnboardingFrame, WorkspaceShell } from "./workspace-shell";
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
  /** What the OAuth return left in the URL, already parsed on the server. Untrusted: see `describeCallback`. */
  callback?: OAuthCallback | null;
};

/**
 * Client half of `/workspaces`. All data comes from the server component as
 * props; every mutation is "POST, then `router.refresh()`", so the list, the
 * switcher and the logo revision (`?v=`) are always re-read from one place.
 */
export function WorkspacesApp({
  workspaces,
  activeWorkspaceId,
  legacyWorkspaceId = null,
  callback: initialCallback = null,
}: WorkspacesAppProps) {
  const router = useRouter();
  // Captured once: the URL is cleaned right after mount, and a later refresh must not bring it back or drop it.
  const [callback, setCallback] = useState<OAuthCallback | null>(initialCallback);
  const [isRefreshing, startTransition] = useTransition();
  const [submitting, setSubmitting] = useState(false);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // Bumped after credentials that can change which providers are available were saved: the social
  // accounts section re-reads its own list (it never infers the result).
  const [connectionsRevision, setConnectionsRevision] = useState(0);
  const openerRef = useRef<HTMLElement | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const previousCount = useRef(workspaces.length);
  const previousActiveId = useRef(activeWorkspaceId);

  // `submitting` covers the POSTs, `isRefreshing` the re-render that follows: the UI
  // never goes idle between them, which is what prevents a double create.
  const busy = submitting || isRefreshing;

  const refresh = useCallback(() => startTransition(() => router.refresh()), [router]);

  // Arriving from onboarding replaces the whole screen: put focus on the new page's heading.
  useEffect(() => {
    if (previousCount.current === 0 && workspaces.length > 0) headingRef.current?.focus();
    previousCount.current = workspaces.length;
  }, [workspaces.length]);

  // Arrived through «Credenciales» (legacy dashboard) without an active workspace: the section did not
  // exist, so the hash had no target. Once the user creates or enters one, follow them to it. Declared
  // after the effect above so, when both apply (first workspace), this focus is the one that stays.
  useEffect(() => {
    const previous = previousActiveId.current;
    previousActiveId.current = activeWorkspaceId;
    if (shouldFocusCredentialsAfterActivation(previous, activeWorkspaceId, window.location.hash)) {
      document.getElementById(CREDENTIALS_HEADING_ID)?.focus();
    }
  }, [activeWorkspaceId]);

  // The OAuth return parameters are consumed once: strip them so a reload, a refresh or the back
  // button can never replay the notice. The native History API is integrated with the Next router.
  useEffect(() => {
    const url = new URL(window.location.href);
    let changed = false;
    for (const name of OAUTH_CALLBACK_PARAMS) {
      if (url.searchParams.has(name)) {
        url.searchParams.delete(name);
        changed = true;
      }
    }
    if (changed) window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
  }, []);

  const handleSelect = useCallback(async (workspaceId: string) => {
    if (busy) return;
    setNotice(null);
    setPendingId(workspaceId);
    setSubmitting(true);
    try {
      const result = await activateWorkspaceRequest(workspaceId);
      if (!result.ok) setNotice(result.message);
      // The OAuth return notice described the workspace that was active (or named) back then.
      else setCallback(null);
      // Even on failure: a 401/404 means the server-rendered data is stale.
      if (result.ok || result.status === 401 || result.status === 404) refresh();
    } finally {
      setSubmitting(false);
    }
  }, [busy, refresh]);

  const handleCreate = useCallback(async ({ name }: WorkspaceOnboardingValues) => {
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
      setCallback(null);
      setDialogOpen(false);
      refresh();
    } finally {
      setSubmitting(false);
    }
  }, [busy, refresh]);

  const handleUploadLogo = useCallback(async (file: File) => {
    const target = workspaces.find((workspace) => workspace.id === activeWorkspaceId);
    if (!target) throw new Error("No active workspace");
    const result = await uploadWorkspaceLogoRequest(target.id, file);
    if (!result.ok) {
      if (result.status === 401) refresh();
      throw new Error(result.message);
    }
    // The row's new `updated_at` becomes the new `?v=` for the switcher and this page alike.
    refresh();
  }, [workspaces, activeWorkspaceId, refresh]);

  const handleCredentialsSaved = useCallback((keys: readonly CredentialKey[]) => {
    if (affectsConnectionProviders(keys)) setConnectionsRevision((revision) => revision + 1);
  }, []);

  /** `opener`: the control that stays on screen and should get focus back; null when it will unmount (menu item). */
  function openDialog(opener: HTMLElement | null) {
    openerRef.current = opener;
    setCreateError(null);
    setDialogOpen(true);
  }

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

  const callbackNotice = describeCallback(callback, workspaces, activeWorkspaceId);

  if (workspaces.length === 0) {
    return (
      <WorkspaceOnboardingFrame>
        <div className="flex w-full max-w-sm flex-col gap-4">
          <WorkspaceOnboarding mode="first" onSubmit={handleCreate} isSubmitting={busy} errorMessage={createError} />
          {/* Credentials live inside a workspace: say so here, where the «Credenciales» link from the dashboard lands. */}
          <p data-slot="credentials-hint" className="text-sm text-muted-foreground">
            Las credenciales se cargan dentro de cada espacio de trabajo. Cuando crees el primero, la sección va a aparecer en esta página.
          </p>
        </div>
      </WorkspaceOnboardingFrame>
    );
  }

  return (
    <>
      <WorkspaceShell
        workspaces={workspaces}
        activeWorkspaceId={activeWorkspaceId}
        isSwitching={busy}
        onSelectWorkspace={handleSelect}
        onCreateWorkspace={() => openDialog(null)}
      >
        {callbackNotice ? (
          <CallbackNotice notice={callbackNotice} busy={busy} onDismiss={() => setCallback(null)} onActivate={handleSelect} />
        ) : null}
        {notice ? (
          <p role="alert" className="mx-auto mb-6 w-full max-w-2xl rounded-md bg-danger-bg px-3 py-2 text-sm text-destructive">
            {notice}
          </p>
        ) : null}
        <WorkspacesOverview
          workspaces={workspaces}
          activeWorkspaceId={activeWorkspaceId}
          legacyWorkspaceId={legacyWorkspaceId}
          busy={busy}
          pendingId={pendingId}
          headingRef={headingRef}
          onSelect={handleSelect}
          onCreate={openDialog}
          onUploadLogo={handleUploadLogo}
          onConnectionsStale={refresh}
          connectionsRevision={connectionsRevision}
          onCredentialsStale={refresh}
          onCredentialsSaved={handleCredentialsSaved}
        />
      </WorkspaceShell>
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
