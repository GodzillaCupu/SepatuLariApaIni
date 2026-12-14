import type { Sizing, Breathability } from "@/types";

/** Label & warna badge. Definisi aturannya: scripts/lib/classify-fit.ts. */
export const SIZING_META: Record<Sizing, { label: string; hint: string; cls: string }> = {
  true_to_size: {
    label: "True to size",
    hint: "Panjang pas, lebar standar",
    cls: "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30",
  },
  narrow: {
    label: "Sempit",
    hint: "Lebar sempit — pertimbangkan varian wide",
    cls: "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30",
  },
  wide: {
    label: "Lebar",
    hint: "Ruang jari lega",
    cls: "bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/30",
  },
  runs_small: {
    label: "Ukuran kecil",
    hint: "Pertimbangkan naik ½–1 size",
    cls: "bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-500/15 dark:text-orange-300 dark:border-orange-500/30",
  },
  runs_large: {
    label: "Ukuran besar",
    hint: "Pertimbangkan turun ½–1 size",
    cls: "bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-500/15 dark:text-violet-300 dark:border-violet-500/30",
  },
  unknown: {
    label: "Fit belum ada data",
    hint: "",
    cls: "bg-slate-50 text-slate-500 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700",
  },
};

export const BREATHABILITY_META: Record<Breathability, { label: string; hint: string; cls: string }> = {
  cool: {
    label: "Adem",
    hint: "Upper terbuka, sirkulasi udara baik",
    cls: "bg-cyan-50 text-cyan-700 border-cyan-200 dark:bg-cyan-500/15 dark:text-cyan-300 dark:border-cyan-500/30",
  },
  moderate: {
    label: "Sedang",
    hint: "Sirkulasi udara cukup",
    cls: "bg-slate-50 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700",
  },
  warm: {
    label: "Panas",
    hint: "Upper rapat / membran, cenderung hangat",
    cls: "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30",
  },
  unknown: {
    label: "Adem/panas belum ada data",
    hint: "",
    cls: "bg-slate-50 text-slate-500 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700",
  },
};
