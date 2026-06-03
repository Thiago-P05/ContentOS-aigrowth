"use client";

import {
  BarChart3,
  Bell,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  FolderKanban,
  LayoutDashboard,
  LogOut,
  PanelRightClose,
  PanelRightOpen,
  Puzzle,
  Settings,
  Users2,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

const NAV_SECTIONS = [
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
        hasSubmenu: true,
      },
      {
        href: "/calendar",
        label: "Calendario",
        icon: CalendarDays,
        isActive: (p: string) => p.startsWith("/calendar"),
        hasSubmenu: true,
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
        href: "/ask-ai",
        label: "Ask AI",
        icon: BarChart3,
        isActive: (p: string) => p.startsWith("/ask-ai"),
        hasSubmenu: true,
      },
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
    items: [
      {
        href: "/account",
        label: "Settings",
        icon: Settings,
        isActive: (p: string) => p.startsWith("/account"),
        hasSubmenu: true,
      },
    ],
  },
];

const SIDEBAR_STORAGE_KEY = "content-os.sidebar-hidden";

function getPageLabel(pathname: string): string {
  const all = NAV_SECTIONS.flatMap((s) => s.items);
  return all.find((item) => item.isActive(pathname))?.label ?? "Dashboard";
}

function getPageIcon(pathname: string) {
  const all = NAV_SECTIONS.flatMap((s) => s.items);
  const match = all.find((item) => item.isActive(pathname));
  return match?.icon ?? LayoutDashboard;
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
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

  if (pathname === "/login") {
    return (
      <main className="min-h-screen bg-background">
        {children}
      </main>
    );
  }

  const PageIcon = getPageIcon(pathname);
  const pageLabel = getPageLabel(pathname);
  const allNavItems = NAV_SECTIONS.flatMap((s) => s.items);

  return (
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
            <svg viewBox="0 0 24 24" className="size-5 text-foreground" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M12 2L2 7l10 5 10-5-10-5z" />
              <path d="M2 17l10 5 10-5" />
              <path d="M2 12l10 5 10-5" />
            </svg>
          </div>
          <span className="font-semibold text-foreground">AI Growth</span>
          <ChevronDown className="ml-auto size-4 text-muted" />
        </div>

        {/* Workspace */}
        <div className="flex items-center gap-2 px-4 py-2">
          <div className="size-2 bg-green-500" />
          <span className="text-sm text-foreground">Content OS</span>
          <ChevronDown className="ml-auto size-3 text-muted" />
        </div>

        {/* Nav */}
        <nav className="flex-1 overflow-y-auto px-2 py-4">
          {NAV_SECTIONS.map((section) => (
            <div key={section.title} className="mb-4">
              <div className="mb-2 px-3 text-[10px] font-medium uppercase tracking-wider text-muted">
                {section.title}
              </div>
              <ul className="space-y-0">
                {section.items.map((item) => {
                  const Icon = item.icon;
                  const active = item.isActive(pathname);
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        className={cn(
                          "flex items-center gap-3 px-3 py-2 text-sm transition-colors",
                          active
                            ? "bg-surface-elevated text-foreground"
                            : "text-muted hover:bg-surface-elevated hover:text-foreground",
                        )}
                      >
                        <Icon className="size-4 shrink-0" />
                        <span>{item.label}</span>
                        {"hasSubmenu" in item && item.hasSubmenu ? (
                          <ChevronRight className="ml-auto size-4" />
                        ) : null}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>

        {/* Bottom */}
        <div className="border-t border-sidebar-border px-3 py-4">
          <form action="/api/auth/logout" method="post">
            <button
              type="submit"
              className="flex w-full items-center gap-2 px-2 py-1.5 text-sm text-muted transition-colors hover:bg-surface-elevated hover:text-foreground"
            >
              <LogOut className="size-4 shrink-0" />
              <span>Salir</span>
            </button>
          </form>
        </div>
      </aside>

      {/* ── Main column ── */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Top header */}
        <header className="flex h-14 shrink-0 items-center justify-between border-b border-border bg-background px-4">
          {/* Left: toggle + breadcrumb */}
          <div className="flex items-center gap-4">
            {sidebarHidden ? (
              <button
                type="button"
                onClick={() => setSidebarHidden(false)}
                className="hidden lg:flex size-8 items-center justify-center text-muted transition hover:text-foreground"
                aria-label="Mostrar navegación"
              >
                <PanelRightOpen className="size-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setSidebarHidden(true)}
                className="hidden lg:flex size-8 items-center justify-center text-muted transition hover:text-foreground"
                aria-label="Ocultar navegación"
              >
                <PanelRightClose className="size-4" />
              </button>
            )}

            {/* Breadcrumb */}
            <div className="flex items-center gap-2 text-sm">
              <div className="flex size-6 items-center justify-center border border-border">
                <svg viewBox="0 0 16 16" className="size-3.5 text-muted" fill="currentColor">
                  <rect x="2" y="2" width="5" height="5" />
                  <rect x="9" y="2" width="5" height="5" />
                  <rect x="2" y="9" width="5" height="5" />
                  <rect x="9" y="9" width="5" height="5" />
                </svg>
              </div>
              <div className="flex items-center gap-2">
                <PageIcon className="size-4 text-muted" />
                <span className="text-foreground">{pageLabel}</span>
              </div>
            </div>
          </div>

          {/* Right */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="flex size-8 items-center justify-center text-muted transition hover:text-foreground"
            >
              <Bell className="size-4" />
            </button>
            <div className="flex size-8 items-center justify-center bg-gradient-to-br from-purple-500 to-pink-500 text-xs font-semibold text-white">
              U
            </div>
          </div>
        </header>

        {/* Page content */}
        <main className="flex-1 overflow-y-auto px-4 py-5 sm:px-6 sm:py-6 xl:px-8 xl:py-8">
          <div className="ds-page">{children}</div>
        </main>
      </div>

      {/* ── Mobile bottom nav ── */}
      <nav className="fixed bottom-0 left-0 right-0 z-50 grid grid-cols-6 border-t border-sidebar-border bg-sidebar lg:hidden">
        {allNavItems.map((item) => {
          const Icon = item.icon;
          const active = item.isActive(pathname);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                "flex min-h-[62px] flex-col items-center justify-center gap-1 px-1 text-center transition",
                active ? "bg-surface-elevated text-foreground" : "text-muted",
              )}
            >
              <Icon className="size-[18px]" />
              <span className="max-w-full truncate font-mono text-[8.5px] uppercase tracking-[0.08em]">
                {item.label}
              </span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
