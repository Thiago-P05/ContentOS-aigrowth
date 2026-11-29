"use client";

import Link from "next/link";
import type { WorkspaceSummary } from "@/components/workspaces/workspace-model";
import { CREDENTIALS_PAGE_HREF, settingsHref } from "@/components/workspaces/workspace-navigation";
import { WorkspaceCredentials } from "./workspace-credentials";
import { WorkspaceFrame, useWorkspaceFrame } from "./workspace-frame";
import { WorkspaceList } from "./workspace-list";
import { WorkspaceOpenRouterModels } from "./workspace-openrouter-models";
import { executesModelsHere } from "./workspace-openrouter-models-model";

export type CredentialsAppProps = {
  workspaces: WorkspaceSummary[];
  activeWorkspaceId: string | null;
  /** The workspace the server linked to the existing history. */
  legacyWorkspaceId?: string | null;
};

const TEXT_LINK = "font-medium text-foreground underline underline-offset-4 outline-none focus-visible:rounded-sm focus-visible:ring-3 focus-visible:ring-ring/30";

const noop = () => {};

/**
 * Client half of `/credentials`: the credentials form of the ACTIVE workspace and nothing
 * else (no logo, no list of accounts). Without an active workspace it asks to choose or create one
 * instead of showing a form.
 *
 * The form is keyed by the active workspace id: switching remounts it, so typed values, a pending
 * request or an earlier success message are never carried over to another workspace. Below it sits
 * the «Modelos de OpenRouter» section, independent of the secrets (own read, own save, same key rule).
 */
export function CredentialsApp({ workspaces, activeWorkspaceId, legacyWorkspaceId = null }: CredentialsAppProps) {
  return (
    <WorkspaceFrame
      workspaces={workspaces}
      activeWorkspaceId={activeWorkspaceId}
      legacyWorkspaceId={legacyWorkspaceId}
      pathname={CREDENTIALS_PAGE_HREF}
    >
      <CredentialsBody workspaces={workspaces} activeWorkspaceId={activeWorkspaceId} legacyWorkspaceId={legacyWorkspaceId} />
    </WorkspaceFrame>
  );
}

function CredentialsBody({
  workspaces,
  activeWorkspaceId,
  legacyWorkspaceId,
}: {
  workspaces: WorkspaceSummary[];
  activeWorkspaceId: string | null;
  legacyWorkspaceId: string | null;
}) {
  const { busy, pendingId, select, openDialog, refresh, headingRef } = useWorkspaceFrame();
  const active = workspaces.find((workspace) => workspace.id === activeWorkspaceId) ?? null;

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-8">
      <header className="flex flex-col gap-1.5">
        <h1 ref={headingRef} tabIndex={-1} className="text-2xl font-semibold break-words outline-none">
          {active ? active.name : "Elegí un espacio de trabajo"}
        </h1>
        {active ? (
          <p data-slot="credentials-intro" className="text-sm text-muted-foreground">
            Las credenciales de este espacio de trabajo. Para conectar cuentas con ellas, andá a{" "}
            <Link href={settingsHref(active.id, legacyWorkspaceId)} prefetch={false} className={TEXT_LINK}>
              Settings
            </Link>
            .
          </p>
        ) : (
          <p data-slot="credentials-hint" className="text-sm text-muted-foreground">
            Las credenciales se cargan dentro de cada espacio de trabajo. Entrá a uno de la lista, o creá uno nuevo, para cargarlas.
          </p>
        )}
      </header>

      {active ? (
        <>
          {/* key: credentials belong to the active workspace; switching must remount, never reuse, this state. */}
          <WorkspaceCredentials
            key={`credentials:${active.id}`}
            workspaceId={active.id}
            workspaceName={active.name}
            onStale={refresh}
            onSaved={noop}
          />
          {/*
            The models are their own section with their own read and save: if they fail (e.g. the settings
            are not available yet) only this block says so, the credentials above are unaffected. Same key
            rule: nothing picked, searched or reported survives a change of workspace.
          */}
          <WorkspaceOpenRouterModels
            key={`openrouter-models:${active.id}`}
            workspaceId={active.id}
            executesHere={executesModelsHere(active.id, legacyWorkspaceId)}
            onStale={refresh}
          />
        </>
      ) : (
        <WorkspaceList
          workspaces={workspaces}
          activeWorkspaceId={activeWorkspaceId}
          busy={busy}
          pendingId={pendingId}
          onSelect={select}
          onCreate={openDialog}
        />
      )}
    </div>
  );
}
