"use client";

import { KeyRound, LayoutGrid, Settings, type LucideIcon } from "lucide-react";
import Link, { useLinkStatus } from "next/link";
import { cn } from "@/lib/utils";
import { isCurrentPath, workspaceNavLinks, type WorkspaceNavId } from "./workspace-navigation";

/**
 * The three separate destinations (Espacios de trabajo, Credenciales, Settings) as the one app chrome
 * shows them. `next/link` with `prefetch={false}`: moving between them is a client-side navigation, so
 * the sidebar is not reloaded, but nothing is requested ahead of time because every destination reads the
 * user's own workspaces (data that depends on who is asking). `aria-current="page"` only on the exact path.
 */

const ICONS: Record<WorkspaceNavId, LucideIcon> = {
  workspaces: LayoutGrid,
  credentials: KeyRound,
  settings: Settings,
};

const ALL: readonly WorkspaceNavId[] = ["workspaces", "credentials", "settings"];

/** Classes of one sidebar entry: also what the legacy sections of the chrome use, so both always match. */
export function sidebarItemClass(current: boolean) {
  return cn(
    "flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors",
    current ? "bg-surface-elevated text-foreground" : "text-muted-foreground hover:bg-surface-elevated hover:text-foreground",
  );
}

type CommonProps = {
  /** Where the user is now. */
  pathname: string;
  /** `/account` for the workspace that owns the history, `/workspaces/settings` for the rest (see `settingsHref`). */
  settingsHref: string;
  /** Subset to render (the mobile header leaves Settings to the bottom bar when that one is shown). */
  ids?: readonly WorkspaceNavId[];
};

function visibleLinks({ settingsHref, ids = ALL }: Pick<CommonProps, "settingsHref" | "ids">) {
  return workspaceNavLinks(settingsHref).filter((link) => ids.includes(link.id));
}

/**
 * The icon of a link, which also says the click is being served. It has to be a descendant of the `Link`
 * for `useLinkStatus` to see it; the pulse keeps the icon's size, so nothing moves while it runs.
 */
function LinkIcon({ icon: Icon, className }: { icon: LucideIcon; className: string }) {
  const { pending } = useLinkStatus();
  return <Icon aria-hidden="true" className={cn(className, pending && "animate-pulse motion-reduce:animate-none")} />;
}

/** `<li>` entries for a sidebar list. */
export function WorkspaceNavItems(props: CommonProps) {
  return (
    <>
      {visibleLinks(props).map((link) => {
        const current = isCurrentPath(props.pathname, link.href);
        return (
          <li key={link.id}>
            <Link
              href={link.href}
              prefetch={false}
              data-slot="workspace-nav-link"
              data-nav={link.id}
              aria-current={current ? "page" : undefined}
              className={sidebarItemClass(current)}
            >
              <LinkIcon icon={ICONS[link.id]} className="size-4 shrink-0" />
              <span>{link.label}</span>
            </Link>
          </li>
        );
      })}
    </>
  );
}

/**
 * Icon-only shortcuts for the mobile header (below `lg`, where the sidebar is gone). They live in the
 * header so the bottom tab bar keeps its seven tabs. Each one keeps its accessible name and a 40px target.
 */
export function WorkspaceMobileShortcuts(props: CommonProps) {
  return (
    <nav aria-label="Accesos rápidos" data-slot="workspace-shortcuts" className="flex shrink-0 items-center lg:hidden">
      {visibleLinks(props).map((link) => {
        const current = isCurrentPath(props.pathname, link.href);
        return (
          <Link
            key={link.id}
            href={link.href}
            prefetch={false}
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
            <LinkIcon icon={ICONS[link.id]} className="size-4" />
          </Link>
        );
      })}
    </nav>
  );
}
