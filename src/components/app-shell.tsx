"use client";

import {
  CalendarDays,
  ChartNoAxesColumn,
  FolderKanban,
  LogOut,
  MessageSquareText,
  PanelRightClose,
  PanelRightOpen,
  Settings2,
  Users2,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { ThemeToggle } from "@/components/theme-toggle";
import { cn } from "@/lib/utils";

const navigation = [
  {
    href: "/dashboard",
    label: "Dashboard",
    icon: ChartNoAxesColumn,
    isActive: (pathname: string) => pathname.startsWith("/dashboard"),
  },
  {
    href: "/content",
    label: "Biblioteca",
    icon: FolderKanban,
    isActive: (pathname: string) => pathname.startsWith("/content"),
  },
  {
    href: "/calendar",
    label: "Calendario",
    icon: CalendarDays,
    isActive: (pathname: string) => pathname.startsWith("/calendar"),
  },
  {
    href: "/audience",
    label: "Publico",
    icon: Users2,
    isActive: (pathname: string) => pathname.startsWith("/audience"),
  },
  {
    href: "/ask-ai",
    label: "Ask AI",
    icon: MessageSquareText,
    isActive: (pathname: string) => pathname.startsWith("/ask-ai"),
  },
  {
    href: "/account",
    label: "Account",
    icon: Settings2,
    isActive: (pathname: string) => pathname.startsWith("/account"),
  },
];

const SIDEBAR_STORAGE_KEY = "content-os.sidebar-hidden";

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [sidebarHidden, setSidebarHidden] = useState(() => {
    if (typeof window === "undefined") {
      return false;
    }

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
        <div className="fixed right-4 top-4 z-[80] sm:right-6 sm:top-6">
          <ThemeToggle />
        </div>
        {children}
      </main>
    );
  }

  return (
    <>
      <div className="fixed right-4 top-4 z-[80] sm:right-6 sm:top-6">
        <ThemeToggle />
      </div>

      {sidebarHidden ? (
        <button
          type="button"
          onClick={() => setSidebarHidden(false)}
          className="fixed left-4 top-4 z-[80] hidden lg:flex size-10 items-center justify-center rounded-full border border-line bg-surface text-secondary shadow-[var(--shadow-ring-light)] transition hover:border-line-strong hover:text-foreground"
          aria-label="Mostrar navegación"
        >
          <PanelRightOpen className="size-4" />
        </button>
      ) : null}

      <div className="flex min-h-screen w-full bg-background text-foreground">
        <aside
          className={cn(
            "hidden shrink-0 bg-surface lg:flex lg:min-h-screen lg:flex-col",
            "shadow-[var(--shadow-border)] transition-[width] duration-[220ms] ease-[cubic-bezier(0.32,0,0.16,1)]",
            sidebarHidden ? "w-0 overflow-hidden opacity-0 border-r-0" : "w-[196px]",
          )}
        >
          <div className="flex h-[60px] shrink-0 items-center gap-2 px-3 shadow-[var(--shadow-border)]">
            <div className="flex min-w-0 flex-1 items-center gap-3 overflow-hidden">
              <div className="flex size-9 shrink-0 items-center justify-center rounded-[8px] bg-surface shadow-[var(--shadow-ring-light)]">
                <ChartNoAxesColumn className="size-4 text-foreground" />
              </div>
              <div className="min-w-0 transition-all w-auto opacity-100">
                <p className="truncate text-[14px] font-semibold tracking-[-0.02em] text-foreground">
                  AI Growth
                </p>
                <p className="mt-0.5 truncate font-mono text-[10px] uppercase tracking-[0.12em] text-muted">
                  Content OS
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSidebarHidden(true)}
              className="flex size-7 shrink-0 items-center justify-center rounded-md text-secondary transition hover:bg-surface-elevated hover:text-foreground"
              aria-label="Ocultar navegación"
            >
              <PanelRightClose className="size-4" />
            </button>
          </div>

          <nav className="flex-1 space-y-1 px-2 py-3">
            {navigation.map((item, index) => {
              const Icon = item.icon;
              const active = item.isActive(pathname);
              const showSeparator = index === navigation.length - 1;

              return (
                <div key={item.href}>
                  {showSeparator ? <div className="my-3 h-px bg-line" /> : null}
                  <Link
                    href={item.href}
                    className={cn(
                      "flex min-h-10 items-center gap-3 overflow-hidden rounded-[6px] px-3 text-[14px] font-medium transition",
                      active
                        ? "bg-surface-elevated text-foreground shadow-[var(--shadow-ring-light)]"
                        : "text-secondary hover:bg-surface-elevated hover:text-foreground",
                    )}
                  >
                    <Icon className="size-4 shrink-0" />
                    <span className="truncate transition-opacity opacity-100">
                      {item.label}
                    </span>
                  </Link>
                </div>
              );
            })}
          </nav>

          <div className="space-y-1 px-2 pb-4">
            <div className="mb-3 h-px bg-line" />
            <form action="/api/auth/logout" method="post">
              <button
                type="submit"
                className="flex min-h-10 w-full items-center gap-3 overflow-hidden rounded-[6px] px-3 text-left text-[14px] font-medium text-secondary transition hover:bg-surface-elevated hover:text-foreground"
              >
                <LogOut className="size-4 shrink-0" />
                <span className="truncate transition-opacity opacity-100">
                  Salir
                </span>
              </button>
            </form>
          </div>
        </aside>

        <div className="flex min-h-screen min-w-0 flex-1 flex-col px-4 py-5 pb-24 sm:px-6 sm:py-6 sm:pb-24 xl:px-8 xl:py-8 xl:pb-8">
          <main className="ds-page min-w-0 flex-1">{children}</main>
        </div>

        <nav className="fixed bottom-0 left-0 right-0 z-50 grid grid-cols-6 bg-surface shadow-[var(--shadow-border)] lg:hidden">
          {navigation.map((item) => {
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
    </>
  );
}
