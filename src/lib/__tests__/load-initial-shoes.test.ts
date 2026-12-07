import { describe, it, expect, vi } from "vitest";
import { resolveInitialShoes } from "../load-initial-shoes";
import { FALLBACK_SHOES } from "../../data/fallback-shoes";
import type { RunningShoe } from "../../types";

describe("resolveInitialShoes", () => {
  it("mengembalikan data dari fetcher saat hasil tidak kosong", async () => {
    const sample: RunningShoe[] = [FALLBACK_SHOES[0]];
    const fetcher = vi.fn().mockResolvedValue(sample);

    const result = await resolveInitialShoes(fetcher);

    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(result).toBe(sample);
  });

  it("fallback ke FALLBACK_SHOES saat fetcher mengembalikan array kosong", async () => {
    const fetcher = vi.fn().mockResolvedValue([]);

    const result = await resolveInitialShoes(fetcher);

    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(result).toBe(FALLBACK_SHOES);
    expect(result.length).toBeGreaterThan(0);
  });

  it("fallback ke FALLBACK_SHOES saat fetcher throw error", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const fetcher = vi.fn().mockRejectedValue(new Error("SQLite unavailable"));

    const result = await resolveInitialShoes(fetcher);

    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(result).toBe(FALLBACK_SHOES);
    expect(warnSpy).toHaveBeenCalledTimes(1);

    warnSpy.mockRestore();
  });
});
