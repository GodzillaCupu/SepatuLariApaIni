export type Theme = "light" | "dark";

export const THEME_STORAGE_KEY = "sepatulariapaini-theme";
export const THEME_CHANGE_EVENT = "sepatulariapaini-theme-change";

export function resolveTheme(
  stored: string | null | undefined,
  prefersDark: boolean
): Theme {
  if (stored === "dark" || stored === "light") {
    return stored;
  }
  return prefersDark ? "dark" : "light";
}

export function readStoredTheme(
  storage?: Pick<Storage, "getItem"> | null
): Theme | null {
  try {
    const target =
      storage ?? (typeof window !== "undefined" ? window.localStorage : null);
    if (!target) return null;
    const raw = target.getItem(THEME_STORAGE_KEY);
    return raw === "dark" || raw === "light" ? raw : null;
  } catch {
    return null;
  }
}

export function writeStoredTheme(
  theme: Theme,
  storage?: Pick<Storage, "setItem"> | null
): void {
  try {
    const target =
      storage ?? (typeof window !== "undefined" ? window.localStorage : null);
    target?.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Abaikan error storage pada mode privat / webview terbatas
  }
}

export function applyThemeToDom(
  theme: Theme,
  root?: Pick<HTMLElement, "classList" | "style"> | null
): void {
  const el =
    root ??
    (typeof document !== "undefined" ? document.documentElement : null);
  if (!el) return;
  el.classList.toggle("dark", theme === "dark");
  el.style.colorScheme = theme;
}

/** Inline script di <head> untuk mencegah flash tema terang sebelum React hydrate. */
export const THEME_INIT_SCRIPT = `(function(){try{var s=localStorage.getItem(${JSON.stringify(
  THEME_STORAGE_KEY
)});var d=s==="dark"||(s!=="light"&&window.matchMedia("(prefers-color-scheme: dark)").matches);var r=document.documentElement;r.classList.toggle("dark",d);r.style.colorScheme=d?"dark":"light";}catch(e){}})();`;
