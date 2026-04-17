"use client";

import {
  CalendarDays,
  ChartNoAxesColumn,
  FolderKanban,
  GitCompareArrows,
  LogOut,
  MessageSquareText,
  Search,
  Settings2,
  Users2,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { ThemeToggle } from "@/components/theme-toggle";
import { cn } from "@/lib/utils";

const navigation = [
  {
    href: "/",
    label: "Dashboard",
    icon: ChartNoAxesColumn,
    isActive: (pathname: string) => pathname === "/",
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
    href: "/compare",
    label: "Comparativa",
    icon: GitCompareArrows,
    isActive: (pathname: string) => pathname.startsWith("/compare"),
  },
  {
    href: "/competition",
    label: "Competencia",
    icon: Search,
    isActive: (pathname: string) => pathname.startsWith("/competition"),
  },
  {
    href: "/agents",
    label: "AI Agents",
    icon: MessageSquareText,
    isActive: (pathname: string) =>
      pathname.startsWith("/agents") || pathname.startsWith("/spark"),
  },
  {
    href: "/account",
    label: "Account",
    icon: Settings2,
    isActive: (pathname: string) => pathname.startsWith("/account"),
  },
];

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();

  if (pathname === "/login") {
    return <main className="min-h-screen">{children}</main>;
  }

  return (
    <div className="flex min-h-screen w-full bg-background">
      {/* ── Collapsible Sidebar ── */}
      <aside
        className={cn(
          // base
          "group/sidebar",
          // sizing & collapse
          "hidden w-[54px] shrink-0 overflow-hidden",
          "transition-[width] duration-[240ms] ease-[cubic-bezier(0.32,0,0.16,1)]",
          "hover:w-[210px]",
          // layout
          "border-r border-line bg-surface lg:flex lg:min-h-screen lg:flex-col",
        )}
      >
        {/* Logo */}
        <div className="flex h-[52px] shrink-0 items-center gap-[10px] overflow-hidden border-b border-line px-[15px]">
          {/* Mark — always visible */}
          <div className="flex size-[22px] shrink-0 items-center justify-center rounded-[5px] border border-line bg-surface-elevated">
            <ChartNoAxesColumn size={11} style={{ color: "#3DD68C" }} />
          </div>
          {/* Text — fades in on hover */}
          <div
            className={cn(
              "whitespace-nowrap",
              "opacity-0 transition-opacity duration-[180ms] delay-[60ms]",
              "group-hover/sidebar:opacity-100",
            )}
          >
            <p className="text-[12.5px] font-semibold leading-tight tracking-[-0.015em] text-foreground">
              AI Growth
            </p>
            <p className="mt-0.5 text-[9px] uppercase leading-tight text-secondary" style={{ letterSpacing: "0.12em" }}>
              Content OS
            </p>
          </div>
        </div>

        {/* Nav */}
        <nav className="flex-1 space-y-[1px] px-[7px] py-2">
          {navigation.map((item, index) => {
            const Icon = item.icon;
            const active = item.isActive(pathname);
            const showSeparator = index === navigation.length - 1;

            return (
              <div key={item.href}>
                {showSeparator ? (
                  <div className="my-2 border-t border-line" />
                ) : null}
                <Link
                  href={item.href}
                  className={cn(
                    "relative flex items-center gap-[10px] overflow-hidden whitespace-nowrap",
                    "rounded-[7px] px-[9px] py-[7px]",
                    "text-[12.5px] font-medium",
                    "transition-[background,color] duration-[140ms]",
                    active ? "text-foreground" : "text-secondary hover:text-foreground hover:bg-surface-elevated",
                  )}
                  style={{
                    background: active ? "rgba(61,214,140,0.07)" : undefined,
                  }}
                >
                  {/* Active indicator */}
                  <span
                    className="absolute left-0 top-1/2 w-[2px] -translate-y-1/2 rounded-r-full transition-all duration-200"
                    style={{
                      height: active ? "12px" : "0px",
                      opacity: active ? 1 : 0,
                      backgroundColor: "#3DD68C",
                    }}
                  />

                  {/* Icon — always visible */}
                  <Icon
                    className="size-[15px] shrink-0"
                    style={{ color: active ? "#3DD68C" : "inherit" }}
                  />

                  {/* Label — fades in when sidebar expands */}
                  <span
                    className={cn(
                      "opacity-0 transition-opacity duration-[180ms] delay-[60ms]",
                      "group-hover/sidebar:opacity-100",
                    )}
                  >
                    {item.label}
                  </span>
                </Link>
              </div>
            );
          })}
        </nav>

        {/* Footer */}
        <div className="space-y-[1px] px-[7px] pb-4">
          <div className="mb-2 border-t border-line" />
          <ThemeToggle />
          <form action="/api/auth/logout" method="post">
            <button
              type="submit"
              className={cn(
                "relative flex w-full items-center gap-[10px] overflow-hidden whitespace-nowrap",
                "rounded-[7px] px-[9px] py-[7px]",
                "text-left text-[12.5px] font-medium text-secondary",
                "transition-[background,color] duration-[140ms]",
                "hover:text-foreground hover:bg-surface-elevated",
              )}
            >
              <LogOut className="size-[15px] shrink-0" />
              <span
                className={cn(
                  "opacity-0 transition-opacity duration-[180ms] delay-[60ms]",
                  "group-hover/sidebar:opacity-100",
                )}
              >
                Salir
              </span>
            </button>
          </form>
        </div>
      </aside>

      {/* ── Main content ── */}
      <div className="flex min-h-screen min-w-0 flex-1 flex-col px-6 py-6 xl:px-8 xl:py-7">
        <main className="min-w-0 flex-1">{children}</main>
      </div>

      {/* ── Mobile bottom nav ── */}
      <nav className="fixed bottom-0 left-0 right-0 z-50 flex border-t border-line bg-background/90 backdrop-blur-xl lg:hidden">
        {navigation.map((item) => {
          const Icon = item.icon;
          const active = item.isActive(pathname);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                "flex flex-1 flex-col items-center gap-1.5 py-3.5 transition",
                active ? "text-foreground" : "text-muted",
              )}
            >
              <Icon className="size-5" />
              <span className="font-mono text-[9px] uppercase tracking-[0.2em]">
                {item.label}
              </span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
