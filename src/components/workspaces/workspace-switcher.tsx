"use client";

import { useId } from "react";
import { ChevronDown, LoaderCircle, Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./workspace-menu";
import { WorkspaceLogo } from "./workspace-logo";
import type { WorkspaceSummary } from "./workspace-model";

export type WorkspaceSwitcherProps = {
  /** The signed-in user's own workspaces. */
  workspaces: readonly WorkspaceSummary[];
  /** Id of the active workspace. If it is not in `workspaces`, a neutral placeholder is shown. */
  activeWorkspaceId: string | null;
  /** Called only when a workspace other than the active one is chosen. */
  onSelectWorkspace: (workspaceId: string) => void;
  /** Called when "Nuevo espacio de trabajo" is chosen. Open the create flow here. */
  onCreateWorkspace: () => void;
  /** Logo + arrow only (no name). Meant for the mobile header. */
  compact?: boolean;
  disabled?: boolean;
  /** Shows a spinner in place of the arrow and blocks the menu while the switch is in flight. */
  isSwitching?: boolean;
  /** Menu alignment relative to the trigger. Defaults to "start". */
  align?: "start" | "center" | "end";
  className?: string;
};

const NO_ACTIVE_LABEL = "Elegí un espacio de trabajo";

/**
 * Workspace switcher meant to replace the brand block at the top of the
 * sidebar: active workspace (logo or initials + name), a discreet arrow, and a
 * Radix menu listing the user's workspaces plus a "new workspace" action.
 */
export function WorkspaceSwitcher({
  workspaces,
  activeWorkspaceId,
  onSelectWorkspace,
  onCreateWorkspace,
  compact = false,
  disabled = false,
  isSwitching = false,
  align = "start",
  className,
}: WorkspaceSwitcherProps) {
  const labelId = useId();
  const active = workspaces.find((workspace) => workspace.id === activeWorkspaceId) ?? null;
  const activeName = active?.name ?? NO_ACTIVE_LABEL;
  const triggerLabel = active ? `Espacio de trabajo: ${active.name}` : NO_ACTIVE_LABEL;

  const arrow = isSwitching ? (
    <LoaderCircle aria-hidden="true" className="size-3.5 shrink-0 animate-spin text-muted-foreground motion-reduce:animate-none" />
  ) : (
    <ChevronDown
      aria-hidden="true"
      data-slot="workspace-switcher-arrow"
      className={cn(
        "size-3.5 shrink-0 text-muted-foreground transition-transform duration-150 motion-reduce:transition-none",
        "group-aria-expanded/switcher:rotate-180",
      )}
    />
  );

  return (
    // modal={false}: the "new workspace" action usually opens a dialog right after
    // the menu closes. A modal menu can leave the page non-interactive in that handoff.
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild disabled={disabled || isSwitching}>
        <button
          type="button"
          data-slot="workspace-switcher"
          data-compact={compact || undefined}
          aria-label={triggerLabel}
          aria-busy={isSwitching || undefined}
          title={compact ? activeName : undefined}
          className={cn(
            "group/switcher flex min-w-0 items-center rounded-md text-left text-sm transition-colors hover:bg-surface-elevated aria-expanded:bg-surface-elevated disabled:pointer-events-none disabled:opacity-60",
            compact ? "h-10 shrink-0 gap-1 px-1.5" : "h-9 w-full gap-2 px-2",
            className,
          )}
        >
          <WorkspaceLogo name={active?.name ?? ""} logoUrl={active?.logoUrl} size={compact ? "md" : "sm"} />
          {compact ? null : (
            <span className="min-w-0 flex-1 truncate font-semibold text-foreground" title={activeName}>
              {activeName}
            </span>
          )}
          {arrow}
        </button>
      </DropdownMenuTrigger>

      <DropdownMenuContent align={align}>
        <DropdownMenuLabel id={labelId}>Espacios de trabajo</DropdownMenuLabel>
        <div className="max-h-64 overflow-y-auto">
          <DropdownMenuRadioGroup
            aria-labelledby={labelId}
            value={active?.id ?? ""}
            onValueChange={(workspaceId) => {
              if (workspaceId !== active?.id) onSelectWorkspace(workspaceId);
            }}
          >
            {workspaces.map((workspace) => (
              <DropdownMenuRadioItem key={workspace.id} value={workspace.id} title={workspace.name}>
                <WorkspaceLogo name={workspace.name} logoUrl={workspace.logoUrl} size="xs" />
                <span className="min-w-0 flex-1 truncate">{workspace.name}</span>
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuItem onSelect={() => onCreateWorkspace()}>
            <span aria-hidden="true" className="flex size-5 shrink-0 items-center justify-center text-muted-foreground">
              <Plus className="size-4" />
            </span>
            <span className="min-w-0 flex-1 truncate">Nuevo espacio de trabajo</span>
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
