import { FALLBACK_SHOES } from "../data/fallback-shoes";
import type { RunningShoe } from "../types";

export type ShoeFetcher = () => Promise<RunningShoe[]>;

/**
 * Memuat daftar sepatu awal di server dengan guard defensif ke FALLBACK_SHOES
 * apabila fetcher gagal (throw) atau mengembalikan array kosong.
 */
export async function resolveInitialShoes(
  fetcher: ShoeFetcher
): Promise<RunningShoe[]> {
  try {
    const shoes = await fetcher();
    if (Array.isArray(shoes) && shoes.length > 0) {
      return shoes;
    }
  } catch (err) {
    console.warn(
      "[HomePage] Failed to load shoes from service, using FALLBACK_SHOES:",
      err
    );
  }
  return FALLBACK_SHOES;
}
