"use client";

import React, { useEffect } from "react";
import { X } from "lucide-react";
import { SITE } from "@/constants/site";

interface Props {
  open: boolean;
  onClose: () => void;
}

export function DonationModal({ open, onClose }: Props) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 dark:bg-slate-950/75 backdrop-blur-sm"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Donasi via QRIS Saweria"
    >
      <div
        className="bg-white dark:bg-slate-900 w-full max-w-xs rounded-3xl shadow-2xl border border-slate-100 dark:border-slate-800 p-5 space-y-3 text-center relative"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          onClick={onClose}
          aria-label="Tutup"
          className="absolute top-3 right-3 w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 flex items-center justify-center text-slate-600 dark:text-slate-300"
        >
          <X className="w-4 h-4" />
        </button>
        <div className="space-y-1 pt-1">
          <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">☕ Dukung Lari Yuk ☕</h3>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
            Scan QRIS, Untuk Membelikan Developer Kopi.
          </p>
        </div>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={SITE.donation.qrImage}
          alt="QR code donasi Saweria"
          className="w-full aspect-square object-contain rounded-2xl border border-slate-100 dark:border-slate-700 bg-white p-2"
        />
        <p className="text-[10px] text-slate-400">Terima kasih sudah mendukung 💚</p>
      </div>
    </div>
  );
}
