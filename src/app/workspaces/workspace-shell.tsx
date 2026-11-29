"use client";

import { LogOut, Moon, Sun } from "lucide-react";
import type { ReactNode } from "react";
import { useTheme } from "@/lib/theme";

const ACTION_BUTTON =
  "flex size-10 items-center justify-center rounded-md text-muted-foreground transition hover:text-foreground lg:size-8";

function OnboardingActions() {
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
      <form action="/api/auth/logout" method="post">
        <button type="submit" className={ACTION_BUTTON} aria-label="Salir">
          <LogOut className="size-4" />
        </button>
      </form>
    </div>
  );
}

/** Full-screen frame for users with no workspace yet: no navigation, just the way out. */
export function WorkspaceOnboardingFrame({ children }: { children: ReactNode }) {
  return (
    <main className="flex min-h-dvh flex-col bg-background text-foreground">
      <div className="flex h-14 shrink-0 items-center px-4">
        <OnboardingActions />
      </div>
      <div className="flex flex-1 items-start justify-center px-4 pt-[12vh] pb-16 sm:items-center sm:pt-0">{children}</div>
    </main>
  );
}
