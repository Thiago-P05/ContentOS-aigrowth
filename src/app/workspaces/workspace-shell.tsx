"use client";

import { KeyRound, LayoutGrid, LogOut, Moon, Sun } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { AccountMenu } from "@/components/account-menu";
import { AccountProfileProvider } from "@/components/account-profile";
import { WorkspaceSwitcher } from "@/components/workspaces/workspace-switcher";
import type { WorkspaceSummary } from "@/components/workspaces/workspace-model";
import { useTheme } from "@/lib/theme";
import { CREDENTIALS_HREF } from "./credentials-model";

/**
 * Chrome for the workspace flow. It is deliberately not the legacy AppShell:
 * that one links to dashboard, library, scripts… which workspace users cannot
 * open. `AppShell` renders nothing around `/workspaces`, so there is a single shell.
 */

const ACTION_BUTTON =
  "flex size-10 items-center justify-center rounded-md text-muted-foreground transition hover:text-foreground lg:size-8";

/**
 * Theme toggle plus the way out. `"logout"`: icon-only logout (onboarding, no profile needed).
 * `"account"`: compact account menu for the mobile header; it needs an `AccountProfileProvider` above.
 */
export function WorkspaceHeaderActions({ exit }: { exit: "logout" | "account" }) {
  const { theme, toggle } = useTheme();
  return (
    <div className="ml-auto flex items-center gap-1">
      <button
        type="button"
        onClick={toggle}
        className={ACTION_BUTTON}
        aria-label={theme === "dark" ? "Cambiar a modo claro" : "Cambiar a modo oscuro"}
      >
        {theme === "dark" ? <Sun className="size-4" /> : <Moon className="size-4" />}
      </button>
      {exit === "account" ? (
        <div className="lg:hidden">
          <AccountMenu variant="compact" />
        </div>
      ) : (
        <form action="/api/auth/logout" method="post">
          <button type="submit" className={ACTION_BUTTON} aria-label="Salir">
            <LogOut className="size-4" />
          </button>
        </form>
      )}
    </div>
  );
}

/** Full-screen frame for users with no workspace yet: no navigation, just the way out. */
export function WorkspaceOnboardingFrame({ children }: { children: ReactNode }) {
  return (
    <main className="flex min-h-dvh flex-col bg-background text-foreground">
      <div className="flex h-14 shrink-0 items-center px-4">
        <WorkspaceHeaderActions exit="logout" />
      </div>
      <div className="flex flex-1 items-start justify-center px-4 pt-[12vh] pb-16 sm:items-center sm:pt-0">{children}</div>
    </main>
  );
}

export type WorkspaceShellProps = {
  workspaces: readonly WorkspaceSummary[];
  activeWorkspaceId: string | null;
  isSwitching: boolean;
  onSelectWorkspace: (workspaceId: string) => void;
  onCreateWorkspace: () => void;
  children: ReactNode;
};

export function WorkspaceShell({
  workspaces,
  activeWorkspaceId,
  isSwitching,
  onSelectWorkspace,
  onCreateWorkspace,
  children,
}: WorkspaceShellProps) {
  const switcher = { workspaces, activeWorkspaceId, isSwitching, onSelectWorkspace, onCreateWorkspace };
  const activeName = workspaces.find((workspace) => workspace.id === activeWorkspaceId)?.name;

  return (
    <AccountProfileProvider>
    <div className="flex h-dvh w-full overflow-hidden bg-background text-foreground">
      <aside className="hidden w-[200px] shrink-0 flex-col border-r border-sidebar-border bg-sidebar lg:flex">
        <div className="px-2 py-3">
          <WorkspaceSwitcher {...switcher} />
        </div>

        <nav aria-label="Espacio de trabajo" className="flex-1 overflow-y-auto px-2 py-4">
          <div className="mb-2 px-3 text-label font-medium uppercase tracking-wider text-muted-foreground">Espacio</div>
          <ul>
            <li>
              <Link
                href="/workspaces"
                aria-current="page"
                className="flex items-center gap-3 rounded-md bg-surface-elevated px-3 py-2 text-sm text-foreground"
              >
                <LayoutGrid className="size-4 shrink-0" />
                <span>Espacios de trabajo</span>
              </Link>
            </li>
            {activeName ? (
              // Same page, in-page target (it takes focus): a plain anchor, no router, no prefetch. Only with an
              // active workspace: there is nothing to show credentials of otherwise.
              <li>
                <a
                  href={CREDENTIALS_HREF}
                  data-slot="credentials-nav-link"
                  className="flex items-center gap-3 rounded-md px-3 py-2 text-sm text-muted-foreground transition hover:bg-surface-elevated hover:text-foreground"
                >
                  <KeyRound className="size-4 shrink-0" />
                  <span>Credenciales</span>
                </a>
              </li>
            ) : null}
          </ul>
        </nav>

        <div className="border-t border-sidebar-border px-2 py-3">
          <AccountMenu variant="sidebar" />
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <header className="flex h-14 shrink-0 items-center gap-2 border-b border-border bg-background px-3 lg:px-4">
          <div className="lg:hidden">
            <WorkspaceSwitcher {...switcher} compact />
          </div>
          <WorkspaceHeaderActions exit="account" />
        </header>

        <main className="flex-1 overflow-y-auto px-4 py-5 sm:px-6 sm:py-6 xl:px-8 xl:py-8">
          {/* Announces the change of active workspace; the switcher label alone is not read out. */}
          <p role="status" className="sr-only">
            {activeName ? `Espacio de trabajo activo: ${activeName}` : ""}
          </p>
          {children}
        </main>
      </div>
    </div>
    </AccountProfileProvider>
  );
}
