"use client";

import { Moon, Sun } from "lucide-react";
import { useEffect, useState } from "react";

const STORAGE_KEY = "content-os-theme";
type ThemeMode = "dark" | "light";

function readStoredTheme(): ThemeMode {
  if (typeof window === "undefined") return "dark";
  return window.localStorage.getItem(STORAGE_KEY) === "light" ? "light" : "dark";
}

function applyTheme(theme: ThemeMode) {
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
  window.localStorage.setItem(STORAGE_KEY, theme);
}

export function ThemeToggle() {
  const [theme, setTheme] = useState<ThemeMode>(readStoredTheme);
  useEffect(() => { applyTheme(theme); }, [theme]);

  return (
    <button type="button" onClick={() => setTheme((current) => (current === "dark" ? "light" : "dark"))} className="flex w-full items-center justify-between rounded-[var(--r-sm)] border border-line px-3 py-2.5 text-left text-[13px] font-medium text-muted transition hover:border-line-strong hover:text-foreground">
      <span>{theme === "dark" ? "Modo claro" : "Modo oscuro"}</span>
      {theme === "dark" ? <Sun className="size-4" /> : <Moon className="size-4" />}
    </button>
  );
}
