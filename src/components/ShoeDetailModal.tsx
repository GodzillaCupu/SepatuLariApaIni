"use client";

import React from "react";
import Link from "next/link";
import { RunningShoe } from "@/types";
import { CATEGORIES_META } from "@/constants/categories";
import { ShoeImage } from "@/components/ShoeImage";
import { FitBadges } from "@/components/FitBadges";
import {
  X,
  ExternalLink,
  CheckCircle2,
  AlertCircle,
  Gauge,
  Layers,
  Sparkles,
  GitCompareArrows,
} from "lucide-react";

interface Props {
  shoe: RunningShoe | null;
  onClose: () => void;
  compared?: boolean;
  compareIds?: string[];
  maxCompare?: number;
  onToggleCompare?: (shoe: RunningShoe) => void;
}

export function ShoeDetailModal({
  shoe,
  onClose,
  compared = false,
  compareIds = [],
  maxCompare = 3,
  onToggleCompare,
}: Props) {
  if (!shoe) return null;

  const meta = CATEGORIES_META[shoe.category] || {
    label: shoe.category,
    badgeColor: "text-slate-700 dark:text-slate-300",
    badgeBg: "bg-slate-100 dark:bg-slate-800",
    badgeBorder: "border-slate-200 dark:border-slate-700",
    description: "",
  };

  const categoriesRecord = CATEGORIES_META as Record<string, typeof meta | undefined>;
  const subMeta = shoe.subCategory ? categoriesRecord[shoe.subCategory] : null;
  const terrainMeta = shoe.terrain ? categoriesRecord[shoe.terrain] : null;

  const compareLimitReached = !compared && compareIds.length >= maxCompare;
  const directCompareIds = compared
    ? compareIds
    : compareIds.length < maxCompare
    ? [...compareIds, shoe.id]
    : compareIds;
  const canJumpToCompare = directCompareIds.length >= 2 && directCompareIds.includes(shoe.id);

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-900/60 dark:bg-slate-950/75 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="bg-white dark:bg-slate-900 w-full max-w-lg rounded-t-3xl sm:rounded-3xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden border border-slate-100 dark:border-slate-800">
        {/* Modal Header */}
        <div className="p-4 sm:p-6 border-b border-slate-100 dark:border-slate-800 flex items-start justify-between gap-3 bg-slate-50/50 dark:bg-slate-800/40">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5 mb-1">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
                {shoe.brand}
              </span>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-200/70 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                {shoe.surface}
              </span>
              <span
                className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full border ${meta.badgeBg} ${meta.badgeColor} ${meta.badgeBorder}`}
              >
                {meta.label}
              </span>
              {subMeta && (
                <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                  {subMeta.label}
                </span>
              )}
              {terrainMeta && (
                <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/30">
                  {terrainMeta.label}
                </span>
              )}
            </div>
            <h2 className="text-xl font-extrabold text-slate-900 dark:text-slate-100 leading-tight">
              {shoe.model}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{meta.description}</p>
          </div>

          <button
            onClick={onClose}
            aria-label="Tutup detail sepatu"
            className="w-8 h-8 rounded-full bg-slate-200/70 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 flex items-center justify-center text-slate-600 dark:text-slate-300 transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="p-4 sm:p-6 space-y-5 overflow-y-auto">
          <ShoeImage
            src={shoe.imageUrl}
            alt={`${shoe.brand} ${shoe.model}`}
            sizes="(max-width: 512px) 100vw, 512px"
            priority
            className="w-full h-48 rounded-2xl border border-slate-100 dark:border-slate-800"
          />

          {/* Direct Compare Action Bar */}
          {onToggleCompare && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                aria-pressed={compared}
                disabled={compareLimitReached}
                onClick={() => onToggleCompare(shoe)}
                className={`flex-1 min-w-[150px] inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-2xl text-xs font-bold border transition-all disabled:opacity-45 disabled:cursor-not-allowed ${
                  compared
                    ? "bg-emerald-600 text-white border-emerald-600 shadow-sm"
                    : "bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-emerald-400 hover:bg-emerald-50/40 dark:hover:bg-emerald-500/10"
                }`}
              >
                <GitCompareArrows className="w-4 h-4" />
                {compared
                  ? `Dipilih untuk Bandingkan (${compareIds.length}/${maxCompare})`
                  : compareLimitReached
                  ? `Batas ${maxCompare} Sepatu Tercapai`
                  : "Bandingkan"}
              </button>

              {canJumpToCompare && (
                <Link
                  href={`/bandingkan?ids=${directCompareIds.join(",")}`}
                  onClick={onClose}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-2xl text-xs font-bold bg-slate-900 dark:bg-slate-100 hover:bg-slate-800 dark:hover:bg-white text-white dark:text-slate-900 shadow-sm"
                >
                  <span>Buka Perbandingan ({directCompareIds.length}) →</span>
                </Link>
              )}
            </div>
          )}

          {/* Target Pace Banner */}
          <div className="bg-gradient-to-r from-emerald-500/10 via-teal-500/10 to-transparent dark:from-emerald-500/20 dark:via-teal-500/10 p-3.5 rounded-2xl border border-emerald-200/50 dark:border-emerald-500/30 flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-500 text-white flex items-center justify-center shrink-0 shadow-sm">
              <Gauge className="w-5 h-5" />
            </div>
            <div>
              <p className="text-[11px] font-semibold text-emerald-800 dark:text-emerald-300 uppercase tracking-wide">
                Target Pace Lari
              </p>
              <p className="text-base font-bold text-slate-900 dark:text-slate-100">
                {shoe.targetPaceRange}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">{shoe.primaryUse}</p>
            </div>
          </div>

          <FitBadges shoe={shoe} />
          {shoe.upperMaterial && (
            <p className="text-[11px] text-slate-500 dark:text-slate-400 -mt-3">Bahan upper: {shoe.upperMaterial}</p>
          )}

          {/* Lab Metrics Grid */}
          <div>
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-2.5 flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
              <span>Spesifikasi Uji Lab</span>
            </h4>
            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div className="bg-slate-50 dark:bg-slate-800/60 p-3 rounded-xl border border-slate-100 dark:border-slate-800">
                <span className="text-slate-400">Berat (Weight)</span>
                <p className="font-bold text-slate-900 dark:text-slate-100 text-sm">{shoe.specs?.weightGrams ?? "-"} gram</p>
              </div>

              <div className="bg-slate-50 dark:bg-slate-800/60 p-3 rounded-xl border border-slate-100 dark:border-slate-800">
                <span className="text-slate-400">Heel-to-Toe Drop</span>
                <p className="font-bold text-slate-900 dark:text-slate-100 text-sm">{shoe.specs?.dropMm ?? "-"} mm</p>
              </div>

              <div className="bg-slate-50 dark:bg-slate-800/60 p-3 rounded-xl border border-slate-100 dark:border-slate-800">
                <span className="text-slate-400">Heel / Forefoot Stack</span>
                <p className="font-bold text-slate-900 dark:text-slate-100 text-sm">
                  {shoe.specs?.heelStackMm ?? "-"} / {shoe.specs?.forefootStackMm ?? "-"} mm
                </p>
              </div>

              <div className="bg-slate-50 dark:bg-slate-800/60 p-3 rounded-xl border border-slate-100 dark:border-slate-800">
                <span className="text-slate-400">Pelat (Plate)</span>
                <p className="font-bold text-slate-900 dark:text-slate-100 text-sm">{shoe.specs?.plateType ?? "-"}</p>
              </div>

              <div className="bg-slate-50 dark:bg-slate-800/60 p-3 rounded-xl border border-slate-100 dark:border-slate-800 col-span-2">
                <span className="text-slate-400">Busa Sol (Midsole Foam)</span>
                <p className="font-bold text-slate-900 dark:text-slate-100 text-sm">{shoe.specs?.foamType ?? "-"}</p>
              </div>
            </div>
          </div>

          {/* Verdict Summary */}
          <div className="bg-slate-50 dark:bg-slate-800/60 p-3.5 rounded-2xl border border-slate-100 dark:border-slate-800">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-1 flex items-center gap-1">
              <Sparkles className="w-3.5 h-3.5 text-amber-500" />
              <span>Verdict Singkat</span>
            </h4>
            <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed font-medium">
              {shoe.verdict?.summary ?? "-"}
            </p>
          </div>

          {/* Pros & Cons */}
          <div className="grid sm:grid-cols-2 gap-3">
            <div className="bg-emerald-50/50 dark:bg-emerald-500/10 p-3.5 rounded-2xl border border-emerald-100 dark:border-emerald-500/25">
              <h5 className="text-xs font-bold text-emerald-800 dark:text-emerald-300 mb-2 flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>Kelebihan (Pros)</span>
              </h5>
              <ul className="space-y-1.5 text-xs text-slate-700 dark:text-slate-300">
                {(shoe.verdict?.pros || []).map((pro, i) => (
                  <li key={i} className="flex items-start gap-1.5">
                    <span className="text-emerald-500 font-bold">•</span>
                    <span>{pro}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="bg-rose-50/50 dark:bg-rose-500/10 p-3.5 rounded-2xl border border-rose-100 dark:border-rose-500/25">
              <h5 className="text-xs font-bold text-rose-800 dark:text-rose-300 mb-2 flex items-center gap-1.5">
                <AlertCircle className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
                <span>Kekurangan (Cons)</span>
              </h5>
              <ul className="space-y-1.5 text-xs text-slate-700 dark:text-slate-300">
                {(shoe.verdict?.cons || []).map((con, i) => (
                  <li key={i} className="flex items-start gap-1.5">
                    <span className="text-rose-500 font-bold">•</span>
                    <span>{con}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          {/* Source Attribution */}
          {shoe.sourceUrl && (
            <div className="pt-2 text-center">
              <a
                href={shoe.sourceUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 underline"
              >
                <span>Lihat Data Lab Lengkap di RunRepeat</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
