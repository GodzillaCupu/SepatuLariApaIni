"use client";

import React, { useState, useEffect } from "react";
import Image from "next/image";
import { WifiOff, Sparkles } from "lucide-react";
import { ThemeToggle } from "@/components/ThemeToggle";

export function Navbar() {
  const [isOnline, setIsOnline] = useState(true);

  useEffect(() => {
    setIsOnline(navigator.onLine);
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  return (
    <header className="sticky top-0 z-40 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md border-b border-slate-100 dark:border-slate-800 shadow-sm transition-colors">
      <div className="max-w-2xl mx-auto px-4 h-14 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <Image
            src="/icons/icon-192x192.png"
            alt="Logo LariYuk"
            width={36}
            height={36}
            priority
            unoptimized
            className="w-9 h-9 rounded-xl shadow-sm object-cover shrink-0"
          />
          <div>
            <h1 className="text-base font-bold tracking-tight text-slate-900 dark:text-slate-100 leading-none">
              Sepatu Lari Apa Ini
            </h1>
            <p className="text-[10px] text-slate-500 dark:text-slate-400 font-medium">Lab Specs & Rotasi Sepatu</p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {!isOnline && (
            <div className="flex items-center gap-1 bg-amber-50 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300 text-xs px-2.5 py-1 rounded-full border border-amber-200 dark:border-amber-500/30">
              <WifiOff className="w-3 h-3" />
              <span>Offline Mode</span>
            </div>
          )}
          <span className="text-[11px] font-semibold bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 px-2.5 py-1 rounded-full border border-emerald-200/60 dark:border-emerald-500/30 flex items-center gap-1">
            <Sparkles className="w-3 h-3" />
            <span>PWA v1.0</span>
          </span>
          <ThemeToggle />
        </div>
      </div>
    </header>
  );
}
