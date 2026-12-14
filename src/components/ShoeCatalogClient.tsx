"use client";

import React, { useState, useEffect, useMemo } from "react";
import Link from "next/link";
import { Navbar } from "@/components/Navbar";
import { RotationFilter, CATEGORIES } from "@/components/RotationFilter";
import { SiteFooter } from "@/components/SiteFooter";
import { Pagination } from "@/components/Pagination";
import { ShoeCard } from "@/components/ShoeCard";
import { ShoeDetailModal } from "@/components/ShoeDetailModal";
import { ScanShoeSheet } from "@/components/ScanShoeSheet";
import { RunningShoe, Sizing, Breathability } from "@/types";
import { BREATHABILITY_META } from "@/constants/fit";
import {
  collectBrandOptions,
  matchesBrandFilter,
  matchesTrackFilter,
  type TrackFilter,
} from "@/lib/shoe-filter";
import {
  Search,
  Sparkles,
  SlidersHorizontal,
  ChevronDown,
  BookOpen,
  GitCompareArrows,
  X,
  Camera,
} from "lucide-react";

const MAX_COMPARE = 3;

const PAGE_SIZE = 20;

type FitFilter = "true_to_size" | "narrow" | "wide";

/** Filter Fit: ukuran kecil digabung ke Sempit, ukuran besar digabung ke Lebar. */
const FIT_GROUPS: Record<FitFilter, Sizing[]> = {
  true_to_size: ["true_to_size"],
  narrow: ["narrow", "runs_small"],
  wide: ["wide", "runs_large"],
};
const FIT_OPTIONS: string[][] = [
  ["true_to_size", "True to size", "Panjang pas, lebar standar"],
  [
    "narrow",
    "Sempit / Kecil",
    "Kaki terasa sempit atau ukuran jatuh kecil — pertimbangkan varian wide atau naik ½–1 size",
  ],
  [
    "wide",
    "Lebar / Besar",
    "Ruang lega atau ukuran jatuh besar — pertimbangkan turun ½–1 size bila longgar",
  ],
];

function FilterChips({
  title,
  desc,
  value,
  onChange,
  options,
}: {
  title: string;
  desc: string;
  value: string;
  onChange: (v: string) => void;
  options: string[][];
}) {
  const active = options.find(([key]) => key === value);
  return (
    <div className="space-y-1.5">
      <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
        {title}
      </p>
      <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">{desc}</p>
      <div className="flex flex-wrap gap-1.5">
        {options.map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => onChange(value === key ? "" : key)}
            className={`text-[11px] font-semibold px-3 py-1 rounded-full border transition-colors ${
              value === key
                ? "bg-emerald-600 text-white border-emerald-600"
                : "bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-emerald-300 dark:hover:border-emerald-500/60"
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      {active && active[2] && (
        <p className="text-[11px] text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-500/15 rounded-lg px-2.5 py-1.5">
          <span className="font-semibold">{active[1]}:</span> {active[2]}
        </p>
      )}
    </div>
  );
}

export function ShoeCatalogClient({
  initialShoes,
}: {
  initialShoes: RunningShoe[];
}) {
  const [selectedTrack, setSelectedTrack] = useState<TrackFilter>("");
  const [selectedBrand, setSelectedBrand] = useState<string>("");
  const [selectedCategory, setSelectedCategory] = useState<string>("");
  const [sizingFilter, setSizingFilter] = useState<FitFilter | "">("");
  const [breathFilter, setBreathFilter] = useState<Breathability | "">("");
  const [page, setPage] = useState(1);
  const [showFilter, setShowFilter] = useState(false);
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [selectedShoe, setSelectedShoe] = useState<RunningShoe | null>(null);
  const [scanOpen, setScanOpen] = useState(false);
  const [compareIds, setCompareIds] = useState<string[]>([]);

  const toggleCompare = (id: string) =>
    setCompareIds((prev) =>
      prev.includes(id)
        ? prev.filter((x) => x !== id)
        : prev.length >= MAX_COMPARE
        ? prev
        : [...prev, id]
    );

  const handleTrackChange = (track: TrackFilter) => {
    setSelectedTrack(track);
    if (track && selectedCategory) {
      const chip = CATEGORIES.find((c) => c.key === selectedCategory);
      if (chip?.track && chip.track !== track) {
        setSelectedCategory("");
      }
    }
  };

  const trackCounts = useMemo(() => {
    let road = 0;
    let trail = 0;
    for (const s of initialShoes) {
      if (matchesTrackFilter(s, "road")) road += 1;
      if (matchesTrackFilter(s, "trail")) trail += 1;
    }
    return { all: initialShoes.length, road, trail };
  }, [initialShoes]);

  const brandOptions = useMemo(() => {
    const scoped = selectedTrack
      ? initialShoes.filter((s) => matchesTrackFilter(s, selectedTrack))
      : initialShoes;
    return collectBrandOptions(scoped);
  }, [initialShoes, selectedTrack]);

  // Filter client-side untuk pencarian instan 0ms (~683 sepatu)
  const filteredShoes = useMemo(() => {
    return initialShoes.filter((s) => {
      if (!matchesTrackFilter(s, selectedTrack)) return false;
      if (!matchesBrandFilter(s, selectedBrand)) return false;

      const matchCategory = selectedCategory
        ? s.category === selectedCategory || s.subCategory === selectedCategory
        : true;
      const q = searchQuery.toLowerCase().trim();
      const matchSearch = q
        ? s.brand.toLowerCase().includes(q) ||
          s.model.toLowerCase().includes(q) ||
          s.primaryUse.toLowerCase().includes(q)
        : true;
      const matchSizing = sizingFilter
        ? (FIT_GROUPS[sizingFilter] as Sizing[]).includes(s.sizing as Sizing)
        : true;
      const matchBreath = breathFilter ? s.breathability === breathFilter : true;
      return matchCategory && matchSearch && matchSizing && matchBreath;
    });
  }, [
    initialShoes,
    selectedTrack,
    selectedBrand,
    selectedCategory,
    searchQuery,
    sizingFilter,
    breathFilter,
  ]);

  const totalPages = Math.max(1, Math.ceil(filteredShoes.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pagedShoes = filteredShoes.slice(
    (currentPage - 1) * PAGE_SIZE,
    currentPage * PAGE_SIZE
  );
  const rangeStart =
    filteredShoes.length === 0 ? 0 : (currentPage - 1) * PAGE_SIZE + 1;
  const rangeEnd = Math.min(currentPage * PAGE_SIZE, filteredShoes.length);

  // Filter berubah → balik ke halaman 1
  useEffect(() => {
    setPage(1);
  }, [
    selectedTrack,
    selectedBrand,
    selectedCategory,
    searchQuery,
    sizingFilter,
    breathFilter,
  ]);

  const goToPage = (p: number) => {
    setPage(p);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const hasActiveCatalogFilters = Boolean(
    selectedTrack ||
      selectedBrand ||
      selectedCategory ||
      sizingFilter ||
      breathFilter ||
      searchQuery.trim()
  );

  const resetAllFilters = () => {
    setSelectedTrack("");
    setSelectedBrand("");
    setSelectedCategory("");
    setSizingFilter("");
    setBreathFilter("");
    setSearchQuery("");
  };

  return (
    <main
      className={`min-h-screen flex flex-col ${
        compareIds.length > 0 ? "pb-20" : ""
      }`}
    >
      <Navbar />

      <div className="flex-1 w-full max-w-2xl mx-auto px-4 pt-4 space-y-4">
        {/* Hero Section */}
        <div className="bg-gradient-to-br from-slate-900 to-slate-800 dark:from-slate-900 dark:to-emerald-950/60 dark:border dark:border-slate-800 text-white p-5 rounded-3xl shadow-sm space-y-2">
          <div className="flex items-center gap-1.5 text-emerald-400 text-xs font-semibold">
            <Sparkles className="w-3.5 h-3.5" />
            <span>Katalog Rotasi Sepatu Lari</span>
          </div>
          <h2 className="text-xl font-extrabold tracking-tight">
            Kenali Sepatu, Sesuaikan Pace
          </h2>
          <p className="text-xs text-slate-300 leading-relaxed">
            Data spesifikasi lab asli (drop, stack height, busa, &amp; pelat)
            untuk membantu Anda memilih sepatu yang tepat di setiap sesi lari.
          </p>
          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => setScanOpen(true)}
              className="inline-flex items-center gap-1.5 text-xs font-bold bg-emerald-500 hover:bg-emerald-400 text-white px-3.5 py-2 rounded-full transition-colors"
            >
              <Camera className="w-4 h-4" /> Scan sepatu
            </button>
          </div>
        </div>

        {/* Search Bar */}
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Cari model sepatu (contoh: Novablast, Pegasus, Vaporfly)..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full bg-white dark:bg-slate-900 pl-10 pr-4 py-2.5 rounded-2xl border border-slate-200/80 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition-all shadow-sm"
          />
        </div>

        {/* Road vs Trail + Brand + Rotation Category Filter */}
        <RotationFilter
          selected={selectedCategory}
          onSelect={(cat) => setSelectedCategory(cat)}
          selectedTrack={selectedTrack}
          onSelectTrack={handleTrackChange}
          trackCounts={trackCounts}
          selectedBrand={selectedBrand}
          onSelectBrand={setSelectedBrand}
          brands={brandOptions}
        />

        <Link
          href="/panduan"
          className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 hover:underline"
        >
          <BookOpen className="w-3.5 h-3.5" /> Lihat panduan arti kategori &amp;
          filter
        </Link>

        {/* Arti kategori terpilih */}
        {selectedCategory && (
          <p className="text-[11px] text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-xl px-3 py-2 leading-snug">
            <span className="font-semibold">
              {CATEGORIES.find((c) => c.key === selectedCategory)?.label}:
            </span>{" "}
            {CATEGORIES.find((c) => c.key === selectedCategory)?.desc}
          </p>
        )}

        {/* Fit & Breathability Filter (1 tombol) */}
        <div className="space-y-2">
          <button
            type="button"
            onClick={() => setShowFilter((v) => !v)}
            className="w-full flex items-center justify-between bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl px-3.5 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 shadow-sm"
          >
            <span className="flex items-center gap-2">
              <SlidersHorizontal className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              Fit &amp; Breathability
              {(sizingFilter || breathFilter) && (
                <span className="bg-emerald-600 text-white text-[10px] rounded-full px-1.5 py-0.5">
                  {(sizingFilter ? 1 : 0) + (breathFilter ? 1 : 0)}
                </span>
              )}
            </span>
            <ChevronDown
              className={`w-4 h-4 text-slate-400 transition-transform ${
                showFilter ? "rotate-180" : ""
              }`}
            />
          </button>
          {showFilter && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-3.5 space-y-4 shadow-sm">
              <FilterChips
                title="Fit"
                desc="Kecocokan ukuran sepatu di kaki (panjang & lebar) berdasarkan ulasan pelari."
                value={sizingFilter}
                onChange={(v) => setSizingFilter(v as FitFilter | "")}
                options={FIT_OPTIONS}
              />
              <FilterChips
                title="Breathability"
                desc="Seberapa adem atau panas sepatu saat dipakai lari, tergantung bahan upper."
                value={breathFilter}
                onChange={(v) => setBreathFilter(v as Breathability | "")}
                options={(["cool", "moderate", "warm"] as Breathability[]).map(
                  (k) => [k, BREATHABILITY_META[k].label, BREATHABILITY_META[k].hint]
                )}
              />
              {(sizingFilter || breathFilter) && (
                <button
                  type="button"
                  onClick={() => {
                    setSizingFilter("");
                    setBreathFilter("");
                  }}
                  className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 hover:underline"
                >
                  Hapus filter Fit &amp; Breathability
                </button>
              )}
            </div>
          )}
        </div>

        {/* Shoe List Grid */}
        <div className="pt-2">
          <div className="flex items-center justify-between mb-3">
            <p className="text-xs font-bold text-slate-700 dark:text-slate-200">
              Daftar Sepatu ({filteredShoes.length})
              {filteredShoes.length > PAGE_SIZE && (
                <span className="font-medium text-slate-400">
                  {" "}
                  · Menampilkan {rangeStart}–{rangeEnd}
                </span>
              )}
            </p>
            {hasActiveCatalogFilters && (
              <button
                type="button"
                onClick={resetAllFilters}
                className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 hover:underline"
              >
                Reset Filter
              </button>
            )}
          </div>

          {filteredShoes.length === 0 ? (
            <div className="text-center py-16 bg-white dark:bg-slate-900 rounded-2xl border border-dashed border-slate-200 dark:border-slate-800 p-6 space-y-2">
              <p className="text-2xl">👟</p>
              <h4 className="text-sm font-bold text-slate-800 dark:text-slate-200">
                Sepatu Tidak Ditemukan
              </h4>
              <p className="text-xs text-slate-400 max-w-xs mx-auto">
                Coba gunakan kata kunci brand lain atau tekan &quot;Reset Filter&quot;.
              </p>
            </div>
          ) : (
            <div className="grid gap-3">
              {pagedShoes.map((shoe) => (
                <ShoeCard
                  key={shoe.id}
                  shoe={shoe}
                  onClick={() => setSelectedShoe(shoe)}
                  compared={compareIds.includes(shoe.id)}
                  onToggleCompare={() => toggleCompare(shoe.id)}
                  compareDisabled={compareIds.length >= MAX_COMPARE}
                />
              ))}
            </div>
          )}

          <Pagination
            page={currentPage}
            totalPages={totalPages}
            onChange={goToPage}
          />
        </div>
      </div>

      {/* Bar Bandingkan (melayang tipis di bawah layar saat aktif, tidak terhalang footer flow normal) */}
      {compareIds.length > 0 && (
        <div className="fixed bottom-[max(1rem,env(safe-area-inset-bottom))] inset-x-0 z-30 px-3 pointer-events-none">
          <div className="max-w-2xl mx-auto bg-slate-900 dark:bg-slate-800 dark:border dark:border-slate-700 text-white rounded-2xl shadow-lg px-3.5 py-2.5 flex items-center gap-3 pointer-events-auto">
            <GitCompareArrows className="w-4 h-4 text-emerald-400 shrink-0" />
            <p className="text-xs flex-1 min-w-0 truncate">
              {compareIds.length} sepatu dipilih
              <span className="text-slate-400"> (maks {MAX_COMPARE})</span>
            </p>
            <button
              type="button"
              onClick={() => setCompareIds([])}
              aria-label="Kosongkan pilihan"
              className="text-slate-400 hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
            {compareIds.length >= 2 ? (
              <Link
                href={`/bandingkan?ids=${compareIds.join(",")}`}
                className="text-xs font-bold bg-emerald-500 hover:bg-emerald-400 text-white px-3 py-1.5 rounded-full"
              >
                Bandingkan
              </Link>
            ) : (
              <span className="text-[11px] text-slate-400">pilih 1 lagi</span>
            )}
          </div>
        </div>
      )}

      <ScanShoeSheet
        open={scanOpen}
        shoes={initialShoes}
        onClose={() => setScanOpen(false)}
        onSelectShoe={setSelectedShoe}
      />

      <SiteFooter />

      {/* Detail Modal */}
      <ShoeDetailModal
        shoe={selectedShoe}
        onClose={() => setSelectedShoe(null)}
        compared={selectedShoe ? compareIds.includes(selectedShoe.id) : false}
        compareIds={compareIds}
        maxCompare={MAX_COMPARE}
        onToggleCompare={(shoe) => toggleCompare(shoe.id)}
      />
    </main>
  );
}
