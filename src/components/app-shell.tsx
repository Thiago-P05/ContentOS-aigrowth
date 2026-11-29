"use client";

import {
  CalendarDays,
  FolderKanban,
  FileText,
  LayoutDashboard,
  Moon,
  type LucideIcon,
  PanelRightClose,
  PanelRightOpen,
  Puzzle,
  Settings,
  Sun,
  Users2,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useSyncExternalStore, type ComponentProps, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { useTheme } from "@/lib/theme";
import { AccountMenu } from "@/components/account-menu";
import { AccountProfileProvider } from "@/components/account-profile";
import { useAppShellWorkspaces } from "@/components/workspaces/use-app-shell-workspaces";
import { WorkspaceNavItems, WorkspaceMobileShortcuts, sidebarItemClass } from "@/components/workspaces/workspace-nav-links";
import { LEGACY_SETTINGS_HREF, NATIVE_SETTINGS_HREF, isWorkspaceFlowPath, offersLegacyNavigation } from "@/components/workspaces/workspace-navigation";
import { WorkspaceSwitcher } from "@/components/workspaces/workspace-switcher";

export { isWorkspaceFlowPath };

type NavItem = { href: string; label: string; icon: LucideIcon; isActive: (pathname: string) => boolean };
type NavSection = {
  title: string;
  /** Adds the workspace destinations, without prefetching them. */
  workspaceLinks?: boolean;
  items: NavItem[];
};

const NAV_SECTIONS: NavSection[] = [
  {
    title: "Platform",
    items: [
      {
        href: "/dashboard",
        label: "Dashboard",
        icon: LayoutDashboard,
        isActive: (p: string) => p.startsWith("/dashboard"),
      },
      {
        href: "/content",
        label: "Biblioteca",
        icon: FolderKanban,
        isActive: (p: string) => p.startsWith("/content"),
      },
      {
        href: "/calendar",
        label: "Calendario",
        icon: CalendarDays,
        isActive: (p: string) => p.startsWith("/calendar") || p.startsWith("/workbench/calendar"),
      },
      {
        href: "/scripts",
        label: "Guiones",
        icon: FileText,
        isActive: (p: string) => p.startsWith("/scripts") || p.startsWith("/workbench/scripts"),
      },
      {
        href: "/audience",
        label: "Público",
        icon: Users2,
        isActive: (p: string) => p.startsWith("/audience"),
      },
    ],
  },
  {
    title: "Content",
    items: [
      {
        href: "/agents",
        label: "Agentes",
        icon: Puzzle,
        isActive: (p: string) => p.startsWith("/agents"),
      },
    ],
  },
  {
    title: "System",
    workspaceLinks: true,
    items: [
      {
        href: LEGACY_SETTINGS_HREF,
        label: "Settings",
        icon: Settings,
        isActive: (p: string) => p === LEGACY_SETTINGS_HREF || p.startsWith(`${LEGACY_SETTINGS_HREF}/`),
      },
    ],
  },
];

const SIDEBAR_STORAGE_KEY = "content-os.sidebar-hidden";
const WORKSPACE_LINKS = ["workspaces", "credentials"] as const;
const ALL_LEGACY_ITEMS = NAV_SECTIONS.flatMap((section) => section.items);
const sidebarListeners = new Set<() => void>();
let sidebarFallback = false;

function subscribeSidebar(listener: () => void) {
  sidebarListeners.add(listener);
  return () => { sidebarListeners.delete(listener); };
}

// The two route surfaces mount the same chrome independently. Read the persisted preference
// after hydration without a mount-time write that could reset the other surface's state.
function getSidebarHidden() {
  try {
    return window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === "true";
  } catch {
    return sidebarFallback;
  }
}

function setSidebarHidden(hidden: boolean) {
  sidebarFallback = hidden;
  try {
    window.localStorage.setItem(SIDEBAR_STORAGE_KEY, String(hidden));
  } catch {}
  sidebarListeners.forEach((listener) => listener());
}

const getServerSidebarHidden = () => false;

/** Brand mark: ring traced from the logo (256px ring, 33px stroke). */
export function BrandRing({ className }: { className: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" role="img" aria-label="AI Growth">
      <circle cx="12" cy="12" r="8.7" stroke="var(--brand)" strokeWidth="2.6" />
    </svg>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();

  if (pathname === "/login") {
    return (
      <main className="min-h-screen bg-background">
        {children}
      </main>
    );
  }

  // Public landing: no app chrome, so none of its session-bound reads or prefetches.
  if (pathname === "/about") return <>{children}</>;

  // Those pages bring their server-loaded workspace data to AppChrome themselves.
  if (isWorkspaceFlowPath(pathname)) return <>{children}</>;

  return <LegacyAppShell pathname={pathname}>{children}</LegacyAppShell>;
}

function LegacyAppShell({ pathname, children }: { pathname: string; children: ReactNode }) {
  const workspaces = useAppShellWorkspaces(pathname, true);
  const navigation = workspaces.phase === "ready" ? workspaces.navigation : null;
  // The server already admitted this legacy page. Only a known binding can narrow its navigation.
  const showLegacyNavigation =
    !navigation ||
    navigation.legacyWorkspaceId === null ||
    offersLegacyNavigation(navigation.workspaces, navigation.activeWorkspaceId, navigation.legacyWorkspaceId);
  const switcher =
    navigation && navigation.workspaces.length > 0
      ? {
          workspaces: navigation.workspaces,
          activeWorkspaceId: navigation.activeWorkspaceId,
          isSwitching: workspaces.switching,
          onSelectWorkspace: workspaces.select,
          onCreateWorkspace: workspaces.create,
        }
      : null;

  return (
    <AppChrome
      pathname={pathname}
      switcher={switcher}
      showLegacyNavigation={showLegacyNavigation}
      prefetchLegacy
      notice={workspaces.error}
      onDismissNotice={workspaces.dismissError}
    >
      {children}
    </AppChrome>
  );
}

type AppChromeProps = {
  pathname: string;
  switcher: ComponentProps<typeof WorkspaceSwitcher> | null;
  /** Computed by the caller from its server-backed navigation data. */
  showLegacyNavigation: boolean;
  /** Keep legacy prefetch on the legacy surfaces, not on the server-backed workspace flow. */
  prefetchLegacy?: boolean;
  notice?: string | null;
  onDismissNotice?: () => void;
  children: ReactNode;
};

export function AppChrome({
  pathname,
  switcher,
  showLegacyNavigation,
  prefetchLegacy = false,
  notice,
  onDismissNotice,
  children,
}: AppChromeProps) {
  const router = useRouter();
  const { theme, toggle } = useTheme();
  const sidebarHidden = useSyncExternalStore(subscribeSidebar, getSidebarHidden, getServerSidebarHidden);
  const settingsHref = showLegacyNavigation ? LEGACY_SETTINGS_HREF : NATIVE_SETTINGS_HREF;
  const canPrefetchLegacy = showLegacyNavigation && prefetchLegacy;

  useEffect(() => {
    if (!canPrefetchLegacy) return;
    for (const item of ALL_LEGACY_ITEMS) router.prefetch(item.href);
  }, [router, canPrefetchLegacy]);

  return (
    <AccountProfileProvider>
    <div className="flex h-dvh w-full overflow-hidden bg-background text-foreground">

      {/* ── Sidebar ── */}
      <aside
        // A collapsed sidebar must not stay reachable by keyboard.
        inert={sidebarHidden || undefined}
        className={cn(
          "hidden shrink-0 flex-col bg-sidebar lg:flex",
          "border-r border-sidebar-border transition-[width] duration-[220ms] ease-[cubic-bezier(0.32,0,0.16,1)]",
          sidebarHidden ? "w-0 overflow-hidden opacity-0" : "w-[200px]",
        )}
      >
        {/* Workspace switcher; the brand while it is not available */}
        {switcher ? (
          <div className="px-2 py-3">
            <WorkspaceSwitcher {...switcher} />
          </div>
        ) : (
          <div data-slot="brand" className="flex items-center gap-2 px-4 py-4">
            <div className="flex size-7 items-center justify-center">
              <BrandRing className="size-5" />
            </div>
            <span className="font-semibold text-foreground">AI Growth</span>
          </div>
        )}

        {/* Nav */}
        <nav aria-label="Navegación principal" className="flex-1 overflow-y-auto px-2 py-4">
          {NAV_SECTIONS.filter((section) => showLegacyNavigation || section.workspaceLinks).map((section) => (
            <div key={section.title} className="mb-4">
              <div className="mb-2 px-3 text-label font-medium uppercase tracking-wider text-muted-foreground">
                {section.title}
              </div>
              <ul className="space-y-0">
                {section.workspaceLinks ? (
                  <WorkspaceNavItems pathname={pathname} settingsHref={settingsHref} ids={showLegacyNavigation ? WORKSPACE_LINKS : undefined} />
                ) : null}
                {showLegacyNavigation && section.items.map((item) => {
                  const Icon = item.icon;
                  const active = item.isActive(pathname);
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        prefetch={canPrefetchLegacy}
                        onMouseEnter={canPrefetchLegacy ? () => router.prefetch(item.href) : undefined}
                        aria-current={active ? "page" : undefined}
                        className={sidebarItemClass(active)}
                      >
                        <Icon className="size-4 shrink-0" />
                        <span>{item.label}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>

        {/* Bottom */}
        <div className="border-t border-sidebar-border px-2 py-3">
          <AccountMenu variant="sidebar" />
        </div>
      </aside>

      {/* ── Main column ── */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Top header */}
        <header className="flex h-14 shrink-0 items-center gap-1 border-b border-border bg-background px-3 lg:px-4">
          {sidebarHidden ? (
            <button
              type="button"
              onClick={() => setSidebarHidden(false)}
              className="hidden lg:flex size-8 items-center justify-center text-muted-foreground transition hover:text-foreground"
              aria-label="Mostrar navegación"
            >
              <PanelRightOpen className="size-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setSidebarHidden(true)}
              className="hidden lg:flex size-8 items-center justify-center text-muted-foreground transition hover:text-foreground"
              aria-label="Ocultar navegación"
            >
              <PanelRightClose className="size-4" />
            </button>
          )}
          {/* Below lg the sidebar is gone, and with it collapsed it is gone at any width: the switcher moves here. */}
          <div data-slot="header-workspace" className={cn("min-w-0 shrink-0", sidebarHidden ? "" : "lg:hidden")}>
            {switcher ? (
              <WorkspaceSwitcher {...switcher} compact />
            ) : (
              // Controlled fallback while the workspaces load (or if they cannot): the brand. The direct links to
              // where workspaces are managed are the shortcuts right next to it, which never wait for the read.
              <span data-slot="header-brand" className="flex size-10 items-center justify-center">
                <BrandRing className="size-5" />
              </span>
            )}
          </div>
          {/* With the legacy tabs, Settings is already in the bottom bar. */}
          <WorkspaceMobileShortcuts pathname={pathname} settingsHref={settingsHref} ids={showLegacyNavigation ? WORKSPACE_LINKS : undefined} />
          <button
            type="button"
            onClick={toggle}
            className="ml-auto flex size-8 items-center justify-center text-muted-foreground transition hover:text-foreground"
            aria-label={theme === "dark" ? "Cambiar a modo claro" : "Cambiar a modo oscuro"}
          >
            {theme === "dark" ? <Sun className="size-4" /> : <Moon className="size-4" />}
          </button>
          <div className="ml-1 lg:hidden">
            <AccountMenu variant="compact" />
          </div>
        </header>

        {notice ? (
          <div
            role="alert"
            data-slot="workspace-switch-error"
            className="flex shrink-0 items-start gap-3 bg-danger-bg px-4 py-2 text-sm text-destructive"
          >
            <p className="min-w-0 flex-1">{notice}</p>
            <button
              type="button"
              onClick={onDismissNotice}
              aria-label="Cerrar aviso"
              className="-m-1.5 flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition hover:text-foreground"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>
        ) : null}

        {/* Page content */}
        <main className={cn("flex-1 overflow-y-auto px-4 py-5 sm:px-6 sm:py-6 xl:px-8 xl:py-8", showLegacyNavigation && "max-lg:pb-20")}>
          {children}
        </main>
      </div>

      {/* ── Mobile bottom nav ── */}
      {showLegacyNavigation ? (
      <nav className="fixed bottom-0 left-0 right-0 z-50 grid grid-cols-7 border-t border-sidebar-border bg-sidebar lg:hidden" aria-label="Navegación móvil">
        {ALL_LEGACY_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = item.isActive(pathname);
          return (
            <Link
              key={item.href}
              href={item.href}
              prefetch={canPrefetchLegacy}
              onMouseEnter={canPrefetchLegacy ? () => router.prefetch(item.href) : undefined}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex min-h-[62px] flex-col items-center justify-center gap-1 px-1 text-center transition",
                active ? "bg-surface-elevated text-foreground" : "text-muted-foreground",
              )}
            >
              <Icon className="size-[18px]" />
              <span className="max-w-full truncate font-mono text-micro uppercase tracking-label">
                {item.label}
              </span>
            </Link>
          );
        })}
      </nav>
      ) : null}
    </div>
    </AccountProfileProvider>
  );
}
