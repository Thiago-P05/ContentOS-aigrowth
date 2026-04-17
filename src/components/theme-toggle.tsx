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
    <button
      type="button"
      onClick={() => setTheme((current) => (current === "dark" ? "light" : "dark"))}
      className="flex w-full items-center justify-center rounded-[7px] p-[7px] text-[#6b6b6b] transition hover:bg-[#18181b] hover:text-white"
    >
      {theme === "dark" ? <Sun className="size-[15px]" /> : <Moon className="size-[15px]" />}
    </button>
  );
}
