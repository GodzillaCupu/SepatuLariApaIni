import type { RunningShoe } from "@/types";

export type TrackFilter = "" | "road" | "trail";

const TRAIL_TERRAIN_SLUGS = new Set([
  "soft_ground",
  "firm_ground",
  "multi_ground",
  "technical_trail",
  "mountain_alpine",
  "desert_dry",
]);

export function isTrailCategory(cat?: string | null): boolean {
  if (!cat) return false;
  return cat === "trail" || cat.startsWith("trail_") || TRAIL_TERRAIN_SLUGS.has(cat);
}

export function isTrailShoe(
  shoe: Pick<RunningShoe, "surface" | "terrain" | "category" | "subCategory">
): boolean {
  if (shoe.surface === "Trail") return true;
  if (isTrailCategory(shoe.category)) return true;
  if (shoe.terrain && shoe.terrain !== "road") return true;
  return false;
}

export function matchesTrackFilter(
  shoe: Pick<RunningShoe, "surface" | "terrain" | "category" | "subCategory">,
  track: TrackFilter
): boolean {
  if (!track) return true;
  if (shoe.surface === "All-Terrain") return true;
  const trail = isTrailShoe(shoe);
  return track === "trail" ? trail : !trail;
}

export function matchesBrandFilter(
  shoe: Pick<RunningShoe, "brand">,
  brand: string
): boolean {
  if (!brand) return true;
  return shoe.brand.trim().toLowerCase() === brand.trim().toLowerCase();
}

export interface BrandOption {
  brand: string;
  count: number;
}

/** Kumpulkan daftar brand unik beserta jumlah sepatunya (diurutkan terbanyak → alfabetis). */
export function collectBrandOptions(shoes: Pick<RunningShoe, "brand">[]): BrandOption[] {
  const map = new Map<string, { brand: string; count: number }>();
  for (const s of shoes) {
    const clean = s.brand.trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    const existing = map.get(key);
    if (existing) {
      existing.count += 1;
    } else {
      map.set(key, { brand: clean, count: 1 });
    }
  }
  return Array.from(map.values()).sort(
    (a, b) => b.count - a.count || a.brand.localeCompare(b.brand)
  );
}
