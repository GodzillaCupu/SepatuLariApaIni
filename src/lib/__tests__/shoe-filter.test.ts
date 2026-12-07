import { describe, it, expect } from "vitest";
import {
  isTrailCategory,
  isTrailShoe,
  matchesTrackFilter,
  matchesBrandFilter,
  collectBrandOptions,
} from "../shoe-filter";

describe("shoe-filter", () => {
  const roadShoe = {
    brand: "ASICS",
    surface: "Road" as const,
    terrain: "road",
    category: "daily_trainer" as const,
    subCategory: "long_run",
  };

  const trailShoe = {
    brand: "HOKA",
    surface: "Trail" as const,
    terrain: "multi_ground",
    category: "trail_daily" as const,
    subCategory: "trail_race_long",
  };

  const allTerrainShoe = {
    brand: "Nike",
    surface: "All-Terrain" as const,
    terrain: "multi_ground",
    category: "trail_daily" as const,
    subCategory: null,
  };

  it("mengenali kategori Road vs Trail", () => {
    expect(isTrailCategory("daily_trainer")).toBe(false);
    expect(isTrailCategory("trail_daily")).toBe(true);
    expect(isTrailCategory("technical_trail")).toBe(true);
    expect(isTrailShoe(roadShoe)).toBe(false);
    expect(isTrailShoe(trailShoe)).toBe(true);
  });

  it("menyaring berdasarkan TrackFilter (Semua / Road / Trail)", () => {
    expect(matchesTrackFilter(roadShoe, "")).toBe(true);
    expect(matchesTrackFilter(roadShoe, "road")).toBe(true);
    expect(matchesTrackFilter(roadShoe, "trail")).toBe(false);

    expect(matchesTrackFilter(trailShoe, "trail")).toBe(true);
    expect(matchesTrackFilter(trailShoe, "road")).toBe(false);

    expect(matchesTrackFilter(allTerrainShoe, "road")).toBe(true);
    expect(matchesTrackFilter(allTerrainShoe, "trail")).toBe(true);
  });

  it("menyaring brand secara case-insensitive dan mengurutkan jumlah brand", () => {
    expect(matchesBrandFilter(roadShoe, "")).toBe(true);
    expect(matchesBrandFilter(roadShoe, "asics")).toBe(true);
    expect(matchesBrandFilter(roadShoe, "Nike")).toBe(false);

    const opts = collectBrandOptions([
      { brand: "Nike" },
      { brand: "ASICS" },
      { brand: "Nike" },
      { brand: "HOKA" },
    ]);
    expect(opts).toEqual([
      { brand: "Nike", count: 2 },
      { brand: "ASICS", count: 1 },
      { brand: "HOKA", count: 1 },
    ]);
  });
});
