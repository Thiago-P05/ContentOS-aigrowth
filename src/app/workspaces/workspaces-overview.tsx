"use client";

import type { Ref } from "react";
import { WorkspaceLogoUploader } from "@/components/workspaces/workspace-logo-uploader";
import type { WorkspaceSummary } from "@/components/workspaces/workspace-model";
import { isLegacyWorkspaceActive } from "./legacy-history-model";
import { WorkspaceLegacyHistory } from "./workspace-legacy-history";
import { WorkspaceList } from "./workspace-list";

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
};

/**
 * `/workspaces`: managing the workspace itself (name, logo, the access to its history) and the list of
 * the user's workspaces. Social accounts live in Settings and credentials in Credenciales: they are
 * separate pages, so neither is mounted here.
 */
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
}: WorkspacesOverviewProps) {
  const active = workspaces.find((workspace) => workspace.id === activeWorkspaceId) ?? null;
  // Decided from the workspace that is really active (it is in the user's list), never from the URL.
  const legacy = active !== null && isLegacyWorkspaceActive(active.id, legacyWorkspaceId);

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-8">
      <header className="flex flex-col gap-1.5">
        <h1 ref={headingRef} tabIndex={-1} className="text-2xl font-semibold break-words outline-none">
          {active ? active.name : "Elegí un espacio de trabajo"}
        </h1>
        <p className="text-sm text-muted-foreground">
          {active ? "Este es tu espacio de trabajo activo." : "Elegí con cuál querés trabajar ahora."}
        </p>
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

      <WorkspaceList
        workspaces={workspaces}
        activeWorkspaceId={activeWorkspaceId}
        busy={busy}
        pendingId={pendingId}
        onSelect={onSelect}
        onCreate={onCreate}
      />
    </div>
  );
}
