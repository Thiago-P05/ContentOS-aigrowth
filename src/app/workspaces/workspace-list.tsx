"use client";

import { LoaderCircle, Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { WorkspaceLogo } from "@/components/workspaces/workspace-logo";
import type { WorkspaceSummary } from "@/components/workspaces/workspace-model";

export type WorkspaceListProps = {
  workspaces: readonly WorkspaceSummary[];
  activeWorkspaceId: string | null;
  /** A request or refresh is in flight: every action is blocked. */
  busy: boolean;
  /** Workspace being activated, to label that row. */
  pendingId: string | null;
  onSelect: (workspaceId: string) => void;
  /** Receives the button, so the caller can give it focus back when the dialog closes. */
  onCreate: (opener: HTMLElement) => void;
};

/**
 * The user's workspaces with «Activar» / «Entrar» and the way to create one. It is the picker every screen
 * of the workspace flow falls back to when there is no active workspace, and the list of the overview.
 */
export function WorkspaceList({ workspaces, activeWorkspaceId, busy, pendingId, onSelect, onCreate }: WorkspaceListProps) {
  const hasActive = workspaces.some((workspace) => workspace.id === activeWorkspaceId);
  return (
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
                  aria-label={`${hasActive ? "Activar" : "Entrar a"} ${workspace.name}`}
                  onClick={() => onSelect(workspace.id)}
                >
                  {isPending ? <LoaderCircle data-icon="inline-start" className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : null}
                  {isPending ? "Activando…" : hasActive ? "Activar" : "Entrar"}
                </Button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
