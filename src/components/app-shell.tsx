"use client";

import {
  CalendarDays,
  FolderKanban,
  FileText,
  KeyRound,
  LayoutDashboard,
  Moon,
  type LucideIcon,
  PanelRightClose,
  PanelRightOpen,
  Puzzle,
  Settings,
  Sun,
  Users2,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { useTheme } from "@/lib/theme";
import { AccountMenu } from "@/components/account-menu";
import { AccountProfileProvider } from "@/components/account-profile";
import { Button } from "@/components/ui/button";

type NavItem = { href: string; label: string; icon: LucideIcon; isActive: (pathname: string) => boolean };
type NavSection = {
  title: string;
  /** Adds the «Credenciales» entry (a link to the workspace flow, not a legacy section) ahead of the items. */
  credentialsLink?: boolean;
  items: NavItem[];
};

/**
 * Credentials belong to a workspace and are loaded in the workspace flow, which the legacy dashboard
 * never reaches by itself. The anchor is the heading of that section (`CREDENTIALS_HREF` in
 * `app/workspaces/credentials-model.ts`; a test keeps both in sync). It is a plain anchor on purpose:
 * `/workspaces` renders its own chrome, so this is a full page load that lands on the heading, and
 * the route is not prefetched (it reads the user's workspaces).
 */
export const CREDENTIALS_LINK_HREF = "/workspaces#workspace-credentials-heading";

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
    credentialsLink: true,
    items: [
      {
        href: "/account",
        label: "Settings",
        icon: Settings,
        isActive: (p: string) => p.startsWith("/account"),
      },
    ],
  },
];

const SIDEBAR_STORAGE_KEY = "content-os.sidebar-hidden";

/**
 * The workspace flow (`/workspaces`) renders its own scoped chrome from the page,
 * because users there cannot open the legacy sections listed above. Same match as the proxy.
 */
export function isWorkspaceFlowPath(pathname: string) {
  return pathname === "/workspaces" || pathname.startsWith("/workspaces/");
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const inWorkspaceFlow = isWorkspaceFlowPath(pathname);
  const router = useRouter();
  const { theme, toggle } = useTheme();
  const [sidebarHidden, setSidebarHidden] = useState(() => {
    if (typeof window === "undefined") return false;
    try {
      return window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === "true";
    } catch {
      return false;
    }
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(SIDEBAR_STORAGE_KEY, String(sidebarHidden));
    } catch {}
  }, [sidebarHidden]);

  useEffect(() => {
    // Workspace users cannot open these pages; prefetching them would only fire
    // legacy-guarded requests on their session.
    if (inWorkspaceFlow) return;
    for (const item of NAV_SECTIONS.flatMap((section) => section.items)) {
      router.prefetch(item.href);
    }
  }, [router, inWorkspaceFlow]);

  if (pathname === "/login") {
    return (
      <main className="min-h-screen bg-background">
        {children}
      </main>
    );
  }

  // No second shell: the page brings its own, landmarks included.
  if (inWorkspaceFlow) {
    return <>{children}</>;
  }

  const allNavItems = NAV_SECTIONS.flatMap((section) => section.items);

  return (
    <AccountProfileProvider>
    <div className="flex h-screen w-full overflow-hidden bg-background text-foreground">

      {/* ── Sidebar ── */}
      <aside
        className={cn(
          "hidden shrink-0 flex-col bg-sidebar lg:flex",
          "border-r border-sidebar-border transition-[width] duration-[220ms] ease-[cubic-bezier(0.32,0,0.16,1)]",
          sidebarHidden ? "w-0 overflow-hidden opacity-0" : "w-[200px]",
        )}
      >
        {/* Logo */}
        <div className="flex items-center gap-2 px-4 py-4">
          <div className="flex size-7 items-center justify-center">
            {/* Brand mark: ring traced from the logo (256px ring, 33px stroke). */}
            <svg
              viewBox="0 0 24 24"
              className="size-5"
              fill="none"
              role="img"
              aria-label="AI Growth"
            >
              <circle
                cx="12"
                cy="12"
                r="8.7"
                stroke="var(--brand)"
                strokeWidth="2.6"
              />
            </svg>
          </div>
          <span className="font-semibold text-foreground">AI Growth</span>
        </div>

        {/* Nav */}
        <nav className="flex-1 overflow-y-auto px-2 py-4">
          {NAV_SECTIONS.map((section) => (
            <div key={section.title} className="mb-4">
              <div className="mb-2 px-3 text-label font-medium uppercase tracking-wider text-muted-foreground">
                {section.title}
              </div>
              <ul className="space-y-0">
                {section.credentialsLink ? (
                  <li>
                    <a
                      href={CREDENTIALS_LINK_HREF}
                      data-slot="legacy-credentials-link"
                      className="flex items-center gap-3 rounded-md px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-surface-elevated hover:text-foreground"
                    >
                      <KeyRound className="size-4 shrink-0" aria-hidden="true" />
                      <span>Credenciales</span>
                    </a>
                  </li>
                ) : null}
                {section.items.map((item) => {
                  const Icon = item.icon;
                  const active = item.isActive(pathname);
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        prefetch
                        onMouseEnter={() => router.prefetch(item.href)}
                        className={cn(
                          "flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors",
                          active
                            ? "bg-surface-elevated text-foreground"
                            : "text-muted-foreground hover:bg-surface-elevated hover:text-foreground",
                        )}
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
        <header className="flex h-14 shrink-0 items-center border-b border-border bg-background px-4">
          {/* Below lg the sidebar is gone and the bottom bar is full: this is the way in to the credentials. */}
          <Button asChild variant="outline" size="lg" className="h-10 lg:hidden">
            <a href={CREDENTIALS_LINK_HREF} data-slot="legacy-credentials-mobile-link">
              <KeyRound data-icon="inline-start" aria-hidden="true" />
              Credenciales
            </a>
          </Button>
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

        {/* Page content */}
        <main className="flex-1 overflow-y-auto px-4 py-5 sm:px-6 sm:py-6 xl:px-8 xl:py-8">
          {children}
        </main>
      </div>

      {/* ── Mobile bottom nav ── */}
      <nav className="fixed bottom-0 left-0 right-0 z-50 grid grid-cols-7 border-t border-sidebar-border bg-sidebar lg:hidden">
        {allNavItems.map((item) => {
          const Icon = item.icon;
          const active = item.isActive(pathname);
          return (
            <Link
              key={item.href}
              href={item.href}
              prefetch
              onMouseEnter={() => router.prefetch(item.href)}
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
    </div>
    </AccountProfileProvider>
  );
}
