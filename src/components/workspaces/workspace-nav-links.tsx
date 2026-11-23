import { KeyRound, LayoutGrid, Settings, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { isCurrentPath, workspaceNavLinks, type WorkspaceNavId } from "./workspace-navigation";

/**
 * The three separate destinations (Espacios de trabajo, Credenciales, Settings) as the two navigations
 * show them. Plain anchors on purpose, never `next/link`: every destination reads the user's own
 * workspaces and renders its own chrome, so it is a full navigation, not a prefetch of data that depends
 * on who is asking. `aria-current="page"` only on the exact current path.
 */

const ICONS: Record<WorkspaceNavId, LucideIcon> = {
  workspaces: LayoutGrid,
  credentials: KeyRound,
  settings: Settings,
};

const ALL: readonly WorkspaceNavId[] = ["workspaces", "credentials", "settings"];

type CommonProps = {
  /** Where the user is now. */
  pathname: string;
  /** `/account` for the legacy workspace, `/workspaces/settings` for the rest (see `settingsHref`). */
  settingsHref: string;
  /** Subset to render (the legacy chrome already has its own Settings entry). */
  ids?: readonly WorkspaceNavId[];
};

function visibleLinks({ settingsHref, ids = ALL }: Pick<CommonProps, "settingsHref" | "ids">) {
  return workspaceNavLinks(settingsHref).filter((link) => ids.includes(link.id));
}

/** `<li>` entries for a sidebar list. */
export function WorkspaceNavItems(props: CommonProps) {
  return (
    <>
      {visibleLinks(props).map((link) => {
        const Icon = ICONS[link.id];
        const current = isCurrentPath(props.pathname, link.href);
        return (
          <li key={link.id}>
            <a
              href={link.href}
              data-slot="workspace-nav-link"
              data-nav={link.id}
              aria-current={current ? "page" : undefined}
              className={cn(
                "flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors",
                current
                  ? "bg-surface-elevated text-foreground"
                  : "text-muted-foreground hover:bg-surface-elevated hover:text-foreground",
              )}
            >
              <Icon className="size-4 shrink-0" aria-hidden="true" />
              <span>{link.label}</span>
            </a>
          </li>
        );
      })}
    </>
  );
}

/**
 * Icon-only shortcuts for the mobile header (below `lg`, where the sidebar is gone). They live in the
 * header so the bottom tab bar of the legacy chrome keeps its seven tabs. Each one keeps its accessible
 * name and a 40px target.
 */
export function WorkspaceMobileShortcuts(props: CommonProps) {
  return (
    <nav aria-label="Accesos rápidos" data-slot="workspace-shortcuts" className="flex shrink-0 items-center lg:hidden">
      {visibleLinks(props).map((link) => {
        const Icon = ICONS[link.id];
        const current = isCurrentPath(props.pathname, link.href);
        return (
          <a
            key={link.id}
            href={link.href}
            data-slot="workspace-shortcut"
            data-nav={link.id}
            aria-label={link.label}
            title={link.label}
            aria-current={current ? "page" : undefined}
            className={cn(
              "flex size-10 items-center justify-center rounded-md transition-colors",
              current ? "bg-surface-elevated text-foreground" : "text-muted-foreground hover:bg-surface-elevated hover:text-foreground",
            )}
          >
            <Icon className="size-4" aria-hidden="true" />
          </a>
        );
      })}
    </nav>
  );
}
