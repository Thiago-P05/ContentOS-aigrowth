"use client";

import { Moon, Sun } from "lucide-react";
import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

type Theme = "dark" | "light";

const THEME_STORAGE_KEY = "content-os.theme";

function applyTheme(theme: Theme) {
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.style.colorScheme = theme;
}

function getInitialTheme(): Theme {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return "dark";
  }

  try {
    const storedTheme = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (storedTheme === "light" || storedTheme === "dark") {
      return storedTheme;
    }
  } catch {}

  return document.documentElement.dataset.theme === "light" ? "light" : "dark";
}

export function ThemeToggle({ className }: { className?: string }) {
  const [theme, setTheme] = useState<Theme>(getInitialTheme);

  useEffect(() => {
    applyTheme(theme);

    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {}
  }, [theme]);

  return (
    <div
      suppressHydrationWarning
      className={cn(
        "inline-flex items-center gap-1 rounded-full border border-line bg-surface/90 p-1 shadow-[0_14px_32px_rgba(0,0,0,0.16)] backdrop-blur-md",
        className,
      )}
      role="group"
      aria-label="Selector de tema"
    >
      <button
        suppressHydrationWarning
        type="button"
        onClick={() => setTheme("dark")}
        aria-pressed={theme === "dark"}
        className={cn(
          "inline-flex items-center gap-1.5 rounded-full px-3 py-2 text-[11px] font-medium transition",
          theme === "dark"
            ? "bg-foreground text-background"
            : "text-secondary hover:bg-surface-elevated hover:text-foreground",
        )}
      >
        <Moon className="size-3.5" />
        <span>Dark</span>
      </button>
      <button
        suppressHydrationWarning
        type="button"
        onClick={() => setTheme("light")}
        aria-pressed={theme === "light"}
        className={cn(
          "inline-flex items-center gap-1.5 rounded-full px-3 py-2 text-[11px] font-medium transition",
          theme === "light"
            ? "bg-foreground text-background"
            : "text-secondary hover:bg-surface-elevated hover:text-foreground",
        )}
      >
        <Sun className="size-3.5" />
        <span>Light</span>
      </button>
    </div>
  );
}
