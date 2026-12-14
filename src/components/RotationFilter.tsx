"use client";

import React from "react";
import type { BrandOption, TrackFilter } from "@/lib/shoe-filter";

export interface RotationCategoryChip {
  key: string;
  label: string;
  emoji: string;
  desc: string;
  track?: "road" | "trail";
}

interface Props {
  selected: string;
  onSelect: (category: string) => void;
  selectedTrack?: TrackFilter;
  onSelectTrack?: (track: TrackFilter) => void;
  trackCounts?: { all: number; road: number; trail: number };
  selectedBrand?: string;
  onSelectBrand?: (brand: string) => void;
  brands?: BrandOption[];
}

export const CATEGORIES: RotationCategoryChip[] = [
  { key: "", label: "Semua", emoji: "👟", desc: "Semua kategori rotasi sepatu." },
  // Road categories
  {
    key: "daily_trainer",
    label: "Daily / Easy",
    emoji: "🟢",
    desc: "Sepatu harian untuk easy run & jarak menengah; empuk, awet, nyaman.",
    track: "road",
  },
  {
    key: "super_shoes",
    label: "Super Shoes",
    emoji: "🏆",
    desc: "Sepatu race berpelat karbon + busa super responsif untuk target PB.",
    track: "road",
  },
  {
    key: "super_trainer",
    label: "Super Trainer",
    emoji: "⚡",
    desc: "Busa & pelat gaya race tapi lebih awet; untuk long run dan sesi cepat harian.",
    track: "road",
  },
  {
    key: "speed_tempo",
    label: "Speed / Tempo",
    emoji: "⏱️",
    desc: "Ringan dan responsif untuk interval, tempo, dan lari cepat.",
    track: "road",
  },
  {
    key: "long_run",
    label: "Long Run",
    emoji: "🛣️",
    desc: "Bantalan nyaman tahan lama untuk lari jauh 18 km+ melawan kelelahan akhir.",
    track: "road",
  },
  {
    key: "max_cushion",
    label: "Max Cushion",
    emoji: "🛡️",
    desc: "Stack tinggi dan bantalan maksimal; ideal untuk long run dan recovery.",
    track: "road",
  },
  {
    key: "stability",
    label: "Stability",
    emoji: "⚖️",
    desc: "Dukungan ekstra untuk pelari overpronasi agar langkah lebih stabil.",
    track: "road",
  },
  // Trail categories
  {
    key: "trail_daily",
    label: "Trail Daily",
    emoji: "🌲",
    desc: "Sepatu trail harian dengan grip kuat untuk jalur tanah, gravel, dan campuran.",
    track: "trail",
  },
  {
    key: "trail_super_shoes",
    label: "Trail Super",
    emoji: "🚀",
    desc: "Pelat karbon/nilon + busa responsif dan lug agresif untuk race trail cepat.",
    track: "trail",
  },
  {
    key: "trail_race_long",
    label: "Trail Ultra",
    emoji: "⛰️",
    desc: "Trail jarak jauh/ultra; grip, proteksi batu, dan kenyamanan tahan lama.",
    track: "trail",
  },
  {
    key: "technical_trail",
    label: "Technical Trail",
    emoji: "🪨",
    desc: "Cengkeraman agresif dan proteksi kaki maksimal untuk medan berbatu terjal & akar.",
    track: "trail",
  },
  {
    key: "multi_ground",
    label: "Multi Ground",
    emoji: "🌿",
    desc: "Sol serbaguna (lug 3–5 mm) adaptif untuk kombinasi jalur basah maupun kering.",
    track: "trail",
  },
];

const TOP_BRAND_CHIPS = 8;

export function RotationFilter({
  selected,
  onSelect,
  selectedTrack = "",
  onSelectTrack,
  trackCounts,
  selectedBrand = "",
  onSelectBrand,
  brands = [],
}: Props) {
  const visibleCategories = CATEGORIES.filter(
    (cat) => !cat.track || !selectedTrack || cat.track === selectedTrack
  );

  return (
    <div className="space-y-3">
      {/* 1. Segmented Filter: Road vs Trail */}
      {onSelectTrack && (
        <div className="space-y-1.5">
          <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
            Medan Lari (Road vs Trail)
          </p>
          <div
            role="group"
            aria-label="Filter Road vs Trail"
            className="grid grid-cols-3 gap-1.5 bg-white dark:bg-slate-900 p-1 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-sm"
          >
            {(
              [
                { key: "" as TrackFilter, label: "Semua", emoji: "👟", count: trackCounts?.all },
                { key: "road" as TrackFilter, label: "Road", emoji: "🛣️", count: trackCounts?.road },
                { key: "trail" as TrackFilter, label: "Trail", emoji: "⛰️", count: trackCounts?.trail },
              ] as const
            ).map((item) => {
              const active = selectedTrack === item.key;
              return (
                <button
                  key={item.key || "all"}
                  type="button"
                  onClick={() => onSelectTrack(item.key)}
                  className={`py-2 px-2.5 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 ${
                    active
                      ? "bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 shadow-sm"
                      : "text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                  }`}
                >
                  <span>{item.emoji}</span>
                  <span>{item.label}</span>
                  {typeof item.count === "number" && (
                    <span
                      className={`text-[10px] font-semibold px-1.5 py-0.2 rounded-full ${
                        active
                          ? "bg-white/20 dark:bg-slate-900/15 text-white dark:text-slate-900"
                          : "bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400"
                      }`}
                    >
                      {item.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* 2. Brand Filter (Dropdown semua brand + chip brand terpopuler untuk katalog ~683 sepatu) */}
      {onSelectBrand && brands.length > 0 && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
              Brand ({brands.length})
            </p>
            <select
              aria-label="Pilih Brand Sepatu"
              value={selectedBrand}
              onChange={(e) => onSelectBrand(e.target.value)}
              className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-xl px-2.5 py-1 text-xs font-semibold text-slate-700 dark:text-slate-200 focus:outline-none focus:border-emerald-500 shadow-sm max-w-[210px]"
            >
              <option value="">Semua Brand</option>
              {brands.map((b) => (
                <option key={b.brand} value={b.brand}>
                  {b.brand} ({b.count})
                </option>
              ))}
            </select>
          </div>

          <div className="flex gap-1.5 overflow-x-auto no-scrollbar py-0.5">
            <button
              type="button"
              onClick={() => onSelectBrand("")}
              className={`whitespace-nowrap px-3 py-1 rounded-full text-xs font-semibold transition-all shrink-0 ${
                selectedBrand === ""
                  ? "bg-emerald-600 text-white shadow-sm"
                  : "bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200/80 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800"
              }`}
            >
              Semua Brand
            </button>
            {brands.slice(0, TOP_BRAND_CHIPS).map((b) => {
              const active = selectedBrand.toLowerCase() === b.brand.toLowerCase();
              return (
                <button
                  key={b.brand}
                  type="button"
                  onClick={() => onSelectBrand(active ? "" : b.brand)}
                  className={`whitespace-nowrap px-3 py-1 rounded-full text-xs font-semibold transition-all shrink-0 flex items-center gap-1 ${
                    active
                      ? "bg-emerald-600 text-white shadow-sm"
                      : "bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200/80 dark:border-slate-800 hover:border-emerald-300 dark:hover:border-emerald-500/60"
                  }`}
                >
                  <span>{b.brand}</span>
                  <span className={`text-[10px] ${active ? "text-emerald-100" : "text-slate-400"}`}>
                    {b.count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* 3. Horizontal Rotation Category Chips */}
      <div className="space-y-1.5">
        <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
          Kategori Rotasi
        </p>
        <div className="flex gap-2 overflow-x-auto no-scrollbar py-1">
          {visibleCategories.map((cat) => {
            const isActive = selected === cat.key;
            return (
              <button
                key={cat.key}
                type="button"
                onClick={() => onSelect(cat.key)}
                className={`whitespace-nowrap px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all shrink-0 flex items-center gap-1.5 ${
                  isActive
                    ? "bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 shadow-sm"
                    : "bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200/80 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800"
                }`}
              >
                <span>{cat.emoji}</span>
                <span>{cat.label}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
