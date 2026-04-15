"use client";

import {
  CalendarDays,
  ChartNoAxesColumn,
  FolderKanban,
  GitCompareArrows,
  Lightbulb,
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
    href: "/patterns",
    label: "Hooks e ideas",
    icon: Lightbulb,
    isActive: (pathname: string) => pathname.startsWith("/patterns"),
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
      <aside
        className="hidden w-[220px] shrink-0 border-r lg:flex lg:min-h-screen lg:flex-col"
        style={{ background: "#141515", borderColor: "#222323" }}
      >
        <div className="px-5 pb-5 pt-6" style={{ borderBottom: "1px solid #222323" }}>
          <div className="flex items-center">
            <div>
              <p className="text-[13px] font-bold leading-tight tracking-tight text-white">
                AI Growth
              </p>
              <p
                className="mt-0.5 text-[9px] uppercase leading-tight"
                style={{ color: "#52525B", letterSpacing: "0.18em" }}
              >
                Content OS
              </p>
            </div>
          </div>
        </div>

        <nav className="flex-1 space-y-[2px] px-2 py-4">
          {navigation.map((item, index) => {
            const Icon = item.icon;
            const active = item.isActive(pathname);
            const showSeparator = index === navigation.length - 1;

            return (
              <div key={item.href}>
                {showSeparator ? (
                  <div className="my-3" style={{ borderTop: "1px solid #222323" }} />
                ) : null}
                <Link
                  href={item.href}
                  className={cn(
                    "group relative flex items-center gap-2.5 rounded-[8px] px-3 py-[9px] text-[13px] font-medium transition-all duration-150",
                    active ? "text-white" : "hover:text-white",
                  )}
                  style={{
                    background: active ? "rgba(32, 232, 200, 0.08)" : "transparent",
                    color: active ? "#fff" : "#71717A",
                  }}
                  onMouseEnter={(event) => {
                    if (!active) {
                      event.currentTarget.style.background = "#1E1F1F";
                    }
                  }}
                  onMouseLeave={(event) => {
                    if (!active) {
                      event.currentTarget.style.background = "transparent";
                    }
                  }}
                >
                  <span
                    className="absolute left-0 top-1/2 w-[2.5px] -translate-y-1/2 rounded-r-full transition-all duration-200"
                    style={{
                      height: active ? "20px" : "0px",
                      opacity: active ? 1 : 0,
                      backgroundColor: "#20E8C8",
                    }}
                  />

                  <Icon
                    className="size-[15px] shrink-0 transition-colors"
                    style={{ color: active ? "#20E8C8" : "inherit" }}
                  />
                  <span>{item.label}</span>
                </Link>
              </div>
            );
          })}
        </nav>

        <div className="space-y-[2px] px-2 pb-5">
          <ThemeToggle />
          <form action="/api/auth/logout" method="post">
            <button
              type="submit"
              className="flex w-full items-center gap-2.5 rounded-[8px] px-3 py-[9px] text-left text-[13px] font-medium transition-all duration-150"
              style={{ color: "#71717A" }}
              onMouseEnter={(event) => {
                event.currentTarget.style.background = "#1E1F1F";
                event.currentTarget.style.color = "#fff";
              }}
              onMouseLeave={(event) => {
                event.currentTarget.style.background = "transparent";
                event.currentTarget.style.color = "#71717A";
              }}
            >
              <LogOut className="size-[15px]" />
              Salir
            </button>
          </form>
        </div>
      </aside>

      <div className="flex min-h-screen min-w-0 flex-1 flex-col px-6 py-6 xl:px-8 xl:py-7">
        <main className="min-w-0 flex-1">{children}</main>
      </div>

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
