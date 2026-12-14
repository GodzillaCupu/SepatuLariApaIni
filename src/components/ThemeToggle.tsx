"use client";

import React, { useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";
import {
  applyThemeToDom,
  readStoredTheme,
  resolveTheme,
  THEME_CHANGE_EVENT,
  THEME_STORAGE_KEY,
  writeStoredTheme,
  type Theme,
} from "@/lib/theme";

export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme | null>(null);

  useEffect(() => {
    const mql = window.matchMedia("(prefers-color-scheme: dark)");

    const syncFromEnv = () => {
      const next = resolveTheme(readStoredTheme(), mql.matches);
      applyThemeToDom(next);
      setTheme(next);
    };

    syncFromEnv();

    const onSystemChange = (e: MediaQueryListEvent) => {
      if (readStoredTheme() === null) {
        const next: Theme = e.matches ? "dark" : "light";
        applyThemeToDom(next);
        setTheme(next);
      }
    };

    const onStorage = (e: StorageEvent) => {
      if (e.key === null || e.key === THEME_STORAGE_KEY) {
        syncFromEnv();
      }
    };

    const onCustomChange = (e: Event) => {
      const detail = (e as CustomEvent<Theme>).detail;
      if (detail === "dark" || detail === "light") {
        setTheme(detail);
      }
    };

    mql.addEventListener("change", onSystemChange);
    window.addEventListener("storage", onStorage);
    window.addEventListener(THEME_CHANGE_EVENT, onCustomChange);

    return () => {
      mql.removeEventListener("change", onSystemChange);
      window.removeEventListener("storage", onStorage);
      window.removeEventListener(THEME_CHANGE_EVENT, onCustomChange);
    };
  }, []);

  const toggleTheme = () => {
    const isCurrentlyDark =
      theme !== null
        ? theme === "dark"
        : document.documentElement.classList.contains("dark");
    const next: Theme = isCurrentlyDark ? "light" : "dark";
    applyThemeToDom(next);
    writeStoredTheme(next);
    setTheme(next);
    window.dispatchEvent(new CustomEvent<Theme>(THEME_CHANGE_EVENT, { detail: next }));
  };

  const label =
    theme === "dark"
      ? "Aktifkan mode terang"
      : theme === "light"
      ? "Aktifkan mode gelap"
      : "Ganti tema tampilan";

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={label}
      title={label}
      aria-pressed={theme === "dark" ? true : theme === "light" ? false : undefined}
      className="w-8 h-8 rounded-full border border-slate-200/80 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-amber-300 hover:border-emerald-300 dark:hover:border-emerald-500/60 flex items-center justify-center transition-colors active:scale-95 shrink-0"
    >
      <Sun className="w-4 h-4 hidden dark:block" />
      <Moon className="w-4 h-4 block dark:hidden" />
    </button>
  );
}
