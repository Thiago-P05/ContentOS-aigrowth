"use client";

import { KeyRound, LoaderCircle, Plus } from "lucide-react";
import type { Ref } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { WorkspaceLogo } from "@/components/workspaces/workspace-logo";
import { WorkspaceLogoUploader } from "@/components/workspaces/workspace-logo-uploader";
import type { WorkspaceSummary } from "@/components/workspaces/workspace-model";
import type { CredentialKey } from "@/lib/workspace-credential-types";
import { CREDENTIALS_HREF } from "./credentials-model";
import { isLegacyWorkspaceActive } from "./legacy-history-model";
import { WorkspaceConnections } from "./workspace-connections";
import { WorkspaceCredentials } from "./workspace-credentials";
import { WorkspaceLegacyAccountsNote, WorkspaceLegacyHistory } from "./workspace-legacy-history";

export type WorkspacesOverviewProps = {
  workspaces: readonly WorkspaceSummary[];
  activeWorkspaceId: string | null;
  /** The workspace the server linked to the existing history. Compared with the active one, nothing else. */
  legacyWorkspaceId?: string | null;
  /** A request or refresh is in flight: every action is blocked. */
  busy: boolean;
  /** Workspace being activated, to label that row. */
  pendingId: string | null;
  headingRef?: Ref<HTMLHeadingElement>;
  onSelect: (workspaceId: string) => void;
  /** Receives the button, so the caller can give it focus back when the dialog closes. */
  onCreate: (opener: HTMLElement) => void;
  /** Resolves on success, rejects on failure (the uploader shows its own accessible state). */
  onUploadLogo: (file: File) => Promise<void>;
  /** The social accounts' request found the session or the workspace gone: re-read the server data. */
  onConnectionsStale: () => void;
  /** Bumped when the social accounts section must re-read its list and provider availability. */
  connectionsRevision: number;
  /** The credentials request found the session or the workspace gone: re-read the server data. */
  onCredentialsStale: () => void;
  /** A credentials save was confirmed for the active workspace. Keys only, never values. */
  onCredentialsSaved: (keys: readonly CredentialKey[]) => void;
};

export function WorkspacesOverview({
  workspaces,
  activeWorkspaceId,
  legacyWorkspaceId = null,
  busy,
  pendingId,
  headingRef,
  onSelect,
  onCreate,
  onUploadLogo,
  onConnectionsStale,
  connectionsRevision,
  onCredentialsStale,
  onCredentialsSaved,
}: WorkspacesOverviewProps) {
  const active = workspaces.find((workspace) => workspace.id === activeWorkspaceId) ?? null;
  // Decided from the workspace that is really active (it is in the user's list), never from the URL.
  const legacy = active !== null && isLegacyWorkspaceActive(active.id, legacyWorkspaceId);
  const connections = active ? (
    // key: the accounts belong to the active workspace; switching must remount, never reuse, this state.
    <WorkspaceConnections
      key={active.id}
      workspaceId={active.id}
      workspaceName={active.name}
      onStale={onConnectionsStale}
      revision={connectionsRevision}
    />
  ) : null;

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-8">
      <header className="flex flex-col gap-1.5">
        <h1 ref={headingRef} tabIndex={-1} className="text-2xl font-semibold break-words outline-none">
          {active ? active.name : "Elegí un espacio de trabajo"}
        </h1>
        <p className="text-sm text-muted-foreground">
          {active ? "Este es tu espacio de trabajo activo." : "Elegí con cuál querés trabajar ahora."}
        </p>
        {active ? null : (
          // Nothing is chosen for the user: credentials belong to a workspace, so say how to get to them.
          <p data-slot="credentials-hint" className="text-sm text-muted-foreground">
            Las credenciales se cargan dentro de cada espacio de trabajo. Entrá a uno de la lista y la sección va a aparecer en esta página.
          </p>
        )}
        {active ? (
          // The sidebar (with its «Credenciales» link) only exists from `lg`: on smaller screens this is the way in.
          <div className="mt-2 lg:hidden">
            <Button asChild variant="outline" size="lg">
              <a href={CREDENTIALS_HREF} data-slot="credentials-shortcut">
                <KeyRound data-icon="inline-start" aria-hidden="true" />
                Credenciales
              </a>
            </Button>
          </div>
        ) : null}
      </header>

      {active && legacy ? <WorkspaceLegacyHistory workspaceName={active.name} /> : null}

      {active ? (
        <section aria-labelledby="workspace-logo-heading" className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <h2 id="workspace-logo-heading" className="text-base font-semibold">Logo</h2>
            <p className="text-sm text-muted-foreground">Se muestra junto al nombre en el selector de espacios de trabajo.</p>
          </div>
          {/* key: switching workspace must not carry an in-flight upload or preview over. */}
          <WorkspaceLogoUploader
            key={active.id}
            workspaceName={active.name}
            logoUrl={active.logoUrl}
            onUpload={onUploadLogo}
          />
        </section>
      ) : null}

      {active && legacy ? (
        // Prefixed key: the wrapper replaces the section as the sibling to remount per workspace.
        <div key={`legacy-accounts:${active.id}`} className="flex flex-col gap-4">
          <WorkspaceLegacyAccountsNote />
          {connections}
        </div>
      ) : (
        connections
      )}

      {active ? (
        // key: credentials belong to the active workspace; switching must remount, never reuse, this state
        // (typed values, a pending request, an earlier success message). Prefixed because the accounts section
        // above is a sibling keyed by the same id, and sibling keys must differ.
        <WorkspaceCredentials
          key={`credentials:${active.id}`}
          workspaceId={active.id}
          workspaceName={active.name}
          onStale={onCredentialsStale}
          onSaved={onCredentialsSaved}
        />
      ) : null}

      <section aria-labelledby="workspace-list-heading" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <h2 id="workspace-list-heading" className="text-base font-semibold">Tus espacios de trabajo</h2>
          <Button type="button" variant="outline" size="sm" onClick={(event) => onCreate(event.currentTarget)} disabled={busy}>
            <Plus data-icon="inline-start" aria-hidden="true" />
            Nuevo espacio de trabajo
          </Button>
        </div>

        <ul className="divide-y divide-border rounded-lg border border-border">
          {workspaces.map((workspace) => {
            const isActive = workspace.id === activeWorkspaceId;
            const isPending = busy && pendingId === workspace.id;
            return (
              <li key={workspace.id} className="flex min-h-14 items-center gap-3 px-3 py-2">
                <WorkspaceLogo name={workspace.name} logoUrl={workspace.logoUrl} size="sm" />
                <span className="min-w-0 flex-1 truncate text-sm font-medium" title={workspace.name}>
                  {workspace.name}
                </span>
                {isActive ? (
                  <Badge variant="secondary">Activo</Badge>
                ) : (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    aria-label={`${active ? "Activar" : "Entrar a"} ${workspace.name}`}
                    onClick={() => onSelect(workspace.id)}
                  >
                    {isPending ? <LoaderCircle data-icon="inline-start" className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : null}
                    {isPending ? "Activando…" : active ? "Activar" : "Entrar"}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
