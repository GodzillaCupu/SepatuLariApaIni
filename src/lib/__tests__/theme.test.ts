import { describe, expect, it } from "vitest";
import {
  applyThemeToDom,
  readStoredTheme,
  resolveTheme,
  THEME_INIT_SCRIPT,
  THEME_STORAGE_KEY,
  writeStoredTheme,
} from "../theme";

describe("theme helpers", () => {
  it("resolveTheme mengutamakan pilihan tersimpan di atas preferensi sistem", () => {
    expect(resolveTheme("dark", false)).toBe("dark");
    expect(resolveTheme("light", true)).toBe("light");
  });

  it("resolveTheme fallback ke prefers-color-scheme bila storage kosong atau tidak valid", () => {
    expect(resolveTheme(null, true)).toBe("dark");
    expect(resolveTheme(null, false)).toBe("light");
    expect(resolveTheme("invalid", true)).toBe("dark");
    expect(resolveTheme(undefined, false)).toBe("light");
  });

  it("readStoredTheme dan writeStoredTheme bekerja aman termasuk saat storage error", () => {
    const store = new Map<string, string>();
    const mockStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
    };

    expect(readStoredTheme(mockStorage)).toBeNull();
    writeStoredTheme("dark", mockStorage);
    expect(store.get(THEME_STORAGE_KEY)).toBe("dark");
    expect(readStoredTheme(mockStorage)).toBe("dark");

    store.set(THEME_STORAGE_KEY, "corrupt");
    expect(readStoredTheme(mockStorage)).toBeNull();

    const throwingStorage = {
      getItem: (): string | null => {
        throw new Error("QuotaExceeded");
      },
      setItem: () => {
        throw new Error("QuotaExceeded");
      },
    };
    expect(readStoredTheme(throwingStorage)).toBeNull();
    expect(() => writeStoredTheme("light", throwingStorage)).not.toThrow();
  });

  it("applyThemeToDom menyetel class dark dan style.colorScheme secara sinkron", () => {
    const classes = new Set<string>();
    const root = {
      classList: {
        toggle: (cls: string, force?: boolean) => {
          const next = force ?? !classes.has(cls);
          if (next) classes.add(cls);
          else classes.delete(cls);
          return next;
        },
      } as DOMTokenList,
      style: { colorScheme: "" } as CSSStyleDeclaration,
    };

    applyThemeToDom("dark", root);
    expect(classes.has("dark")).toBe(true);
    expect(root.style.colorScheme).toBe("dark");

    applyThemeToDom("light", root);
    expect(classes.has("dark")).toBe(false);
    expect(root.style.colorScheme).toBe("light");
  });

  it("THEME_INIT_SCRIPT menyertakan key storage aktif dan fallback prefers-color-scheme", () => {
    expect(THEME_INIT_SCRIPT).toContain(THEME_STORAGE_KEY);
    expect(THEME_INIT_SCRIPT).toContain("prefers-color-scheme: dark");
    expect(THEME_INIT_SCRIPT).toContain('classList.toggle("dark"');
  });
});
