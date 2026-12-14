"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  X,
  Camera,
  ImagePlus,
  Loader2,
  AlertCircle,
  Cpu,
  Download,
  SlidersHorizontal,
  SearchX,
} from "lucide-react";
import type { RunningShoe } from "@/types";
import {
  prepareImage,
  ScanError,
  hasModelDownloadConsent,
  setModelDownloadConsent,
} from "@/lib/vision/client";
import { ShoeImage } from "@/components/ShoeImage";
import {
  predictShoes,
  filterPredictions,
  type PredictResult,
  type Confidence,
} from "@/lib/vision/ondevice/predict";
import { IndexError } from "@/lib/vision/ondevice/index-store";
import {
  collectBrandOptions,
  matchesBrandFilter,
  matchesTrackFilter,
  type TrackFilter,
} from "@/lib/shoe-filter";

/** Foto contoh untuk uji cepat di dev server (file ada di public/dev-samples/, tidak ikut production). */
const DEV_SAMPLES = [
  { file: "Superblast-testImage.jpg", label: "Superblast 3" },
  { file: "NB-SCRebel-testImage.jpg", label: "NB SC Rebel" },
];

const CONFIDENCE_UI: Record<Confidence, { label: string; cls: string }> = {
  kuat: { label: "Cukup yakin", cls: "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30" },
  sedang: { label: "Perkiraan", cls: "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30" },
  lemah: { label: "Kurang yakin", cls: "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30" },
};

const TRACK_OPTIONS: { key: TrackFilter; label: string }[] = [
  { key: "", label: "Semua Medan" },
  { key: "road", label: "Road" },
  { key: "trail", label: "Trail" },
];

interface Props {
  open: boolean;
  shoes: RunningShoe[];
  onClose: () => void;
  onSelectShoe: (shoe: RunningShoe) => void;
}

type State =
  | { phase: "idle" }
  | { phase: "camera" }
  | { phase: "confirm-download"; preview: string }
  | { phase: "loading"; preview: string; fraction: number | null }
  | { phase: "local"; preview: string; result: PredictResult }
  | { phase: "error"; preview?: string; code: string; message: string };

/** Overlay panduan framing siluet sepatu tampak samping agar konsisten dengan foto katalog. */
function SideProfileFramingOverlay({ live = false }: { live?: boolean }) {
  return (
    <div
      className={`pointer-events-none select-none flex flex-col items-center justify-between ${
        live
          ? "absolute inset-0 p-3.5 bg-gradient-to-b from-slate-950/45 via-transparent to-slate-950/55"
          : "relative rounded-2xl border border-dashed border-emerald-300/90 dark:border-emerald-500/40 bg-gradient-to-br from-emerald-50/70 via-white to-slate-50 dark:from-emerald-950/40 dark:via-slate-900 dark:to-slate-800/80 p-3.5"
      }`}
    >
      <div className="w-full flex items-center justify-center">
        <span
          className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full ${
            live
              ? "bg-slate-900/80 text-emerald-300 border border-emerald-400/40"
              : "bg-emerald-100/80 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300"
          }`}
        >
          Panduan Framing: Tampak Samping Penuh
        </span>
      </div>

      {/* Bingkai sudut + siluet sepatu tampak samping */}
      <div className="relative w-full max-w-[260px] aspect-[16/9] my-1.5 flex items-center justify-center">
        {/* Corner brackets */}
        <span
          className={`absolute top-0 left-0 w-4 h-4 border-t-2 border-l-2 rounded-tl-md ${
            live ? "border-emerald-400" : "border-emerald-500"
          }`}
        />
        <span
          className={`absolute top-0 right-0 w-4 h-4 border-t-2 border-r-2 rounded-tr-md ${
            live ? "border-emerald-400" : "border-emerald-500"
          }`}
        />
        <span
          className={`absolute bottom-0 left-0 w-4 h-4 border-b-2 border-l-2 rounded-bl-md ${
            live ? "border-emerald-400" : "border-emerald-500"
          }`}
        />
        <span
          className={`absolute bottom-0 right-0 w-4 h-4 border-b-2 border-r-2 rounded-br-md ${
            live ? "border-emerald-400" : "border-emerald-500"
          }`}
        />

        {/* SVG siluet sepatu lari tampak samping */}
        <svg
          viewBox="0 0 240 110"
          className={`w-4/5 h-4/5 ${live ? "text-emerald-300/85" : "text-emerald-600/75 dark:text-emerald-400/80"}`}
          fill="none"
          aria-hidden="true"
        >
          {/* Midsole + outsole */}
          <path
            d="M22 76 C22 88, 38 92, 68 92 L182 92 C205 92, 220 84, 222 74 C214 70, 198 69, 178 70 L56 70 C38 70, 26 72, 22 76 Z"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeDasharray="5 3"
          />
          {/* Upper tampak samping */}
          <path
            d="M30 70 C28 54, 32 36, 42 28 C50 35, 62 39, 76 36 L98 24 C106 20, 114 23, 122 32 L156 50 C174 58, 196 61, 214 68"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeDasharray="5 3"
            strokeLinecap="round"
          />
          {/* Detail tali & garis logo samping */}
          <path
            d="M106 31 L116 37 M118 37 L128 43 M130 43 L140 49"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
          <path
            d="M68 56 C92 50, 118 52, 146 61"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeDasharray="3 3"
            strokeLinecap="round"
          />
        </svg>
      </div>

      <p
        className={`text-[10px] text-center leading-snug ${
          live ? "text-slate-100 font-medium" : "text-slate-500 dark:text-slate-400"
        }`}
      >
        Sejajarkan 1 sepatu dari samping (tumit hingga ujung jari), cahaya terang &amp; logo terlihat jelas.
      </p>
    </div>
  );
}

export function ScanShoeSheet({ open, shoes, onClose, onSelectShoe }: Props) {
  const [state, setState] = useState<State>({ phase: "idle" });
  const [trackFilter, setTrackFilter] = useState<TrackFilter>("");
  const [brandFilter, setBrandFilter] = useState<string>("");

  const cameraRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (!open) {
      stopCamera();
    }
    return () => stopCamera();
  }, [open, stopCamera]);

  const brandOptions = useMemo(() => {
    const scoped = trackFilter
      ? shoes.filter((s) => matchesTrackFilter(s, trackFilter))
      : shoes;
    return collectBrandOptions(scoped);
  }, [shoes, trackFilter]);

  const allowedShoeIds = useMemo(() => {
    if (!trackFilter && !brandFilter) return null;
    const ids = new Set<string>();
    for (const s of shoes) {
      if (matchesTrackFilter(s, trackFilter) && matchesBrandFilter(s, brandFilter)) {
        ids.add(s.id);
      }
    }
    return ids;
  }, [shoes, trackFilter, brandFilter]);

  const displayedPrediction = useMemo(() => {
    if (state.phase !== "local") return null;
    return filterPredictions(state.result.all, {
      allowedShoeIds,
      topK: 5,
    });
  }, [state, allowedShoeIds]);

  if (!open) return null;

  const close = () => {
    stopCamera();
    setState({ phase: "idle" });
    onClose();
  };

  const isDev = process.env.NODE_ENV !== "production";

  const runPrediction = async (preview: string) => {
    try {
      setState({ phase: "loading", preview, fraction: null });
      const result = await predictShoes(preview, {
        allowedShoeIds,
        onProgress: (p) =>
          setState((cur) =>
            cur.phase === "loading" ? { ...cur, fraction: p.fraction } : cur
          ),
      });
      setState({ phase: "local", preview, result });
    } catch (err) {
      const message =
        err instanceof ScanError || err instanceof IndexError
          ? err.message
          : typeof navigator !== "undefined" && !navigator.onLine
          ? "Model belum terunduh dan perangkat offline. Hubungkan internet sekali untuk mengunduh model AI."
          : "Gagal memproses foto di perangkat. Coba lagi dengan foto tampak samping yang lebih terang.";
      const code = err instanceof ScanError || err instanceof IndexError ? err.code : "LOCAL";
      setState({ phase: "error", preview, code, message });
    }
  };

  /** Jalur utama: cek persetujuan unduh model (~100 MB) pertama kali, lalu prediksi on-device. */
  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    stopCamera();
    let preview: string | undefined;
    try {
      const img = await prepareImage(file);
      preview = img.previewUrl;
      if (!hasModelDownloadConsent()) {
        setState({ phase: "confirm-download", preview });
        return;
      }
      await runPrediction(preview);
    } catch (err) {
      const message =
        err instanceof ScanError ? err.message : "Foto tidak bisa diproses. Coba foto lain.";
      const code = err instanceof ScanError ? err.code : "BAD_IMAGE";
      setState({ phase: "error", preview, code, message });
    }
  };

  const confirmDownloadAndScan = async () => {
    if (state.phase !== "confirm-download") return;
    const { preview } = state;
    setModelDownloadConsent(true);
    await runPrediction(preview);
  };

  const startLiveCamera = async () => {
    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== "function"
    ) {
      cameraRef.current?.click();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: "environment" },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      });
      streamRef.current = stream;
      setState({ phase: "camera" });
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      });
    } catch {
      // Izin kamera web ditolak / tidak tersedia → fallback ke input kamera native OS
      cameraRef.current?.click();
    }
  };

  const captureFromLiveCamera = async () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    stopCamera();
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.9)
    );
    if (!blob) return;
    await handleFile(new File([blob], "camera-capture.jpg", { type: "image/jpeg" }));
  };

  const loadSample = async (file: string) => {
    const res = await fetch(`/dev-samples/${file}`);
    const blob = await res.blob();
    await handleFile(new File([blob], file, { type: blob.type || "image/jpeg" }));
  };

  const byId = (id: string) => shoes.find((s) => s.id === id);
  const reset = () => {
    stopCamera();
    setState({ phase: "idle" });
  };

  const candidateFilterPanel = (
    <div className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-3 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] font-bold text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
          <SlidersHorizontal className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
          Filter Kandidat (Opsional)
        </p>
        {(trackFilter || brandFilter) && (
          <button
            type="button"
            onClick={() => {
              setTrackFilter("");
              setBrandFilter("");
            }}
            className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 hover:underline"
          >
            Reset
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {/* Segmented Road / Trail */}
        <div className="grid grid-cols-3 bg-white dark:bg-slate-900 p-0.5 rounded-xl border border-slate-200 dark:border-slate-700">
          {TRACK_OPTIONS.map((opt) => (
            <button
              key={opt.key}
              type="button"
              onClick={() => {
                setTrackFilter(opt.key);
              }}
              className={`py-1.5 px-2 rounded-lg text-[11px] font-semibold transition-colors ${
                trackFilter === opt.key
                  ? "bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900"
                  : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {/* Brand Select */}
        <select
          aria-label="Filter brand kandidat scan"
          value={brandFilter}
          onChange={(e) => setBrandFilter(e.target.value)}
          className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 focus:outline-none focus:border-emerald-500"
        >
          <option value="">Semua Brand ({brandOptions.length})</option>
          {brandOptions.map((b) => (
            <option key={b.brand} value={b.brand}>
              {b.brand} ({b.count})
            </option>
          ))}
        </select>
      </div>
    </div>
  );

  const localCandidates =
    state.phase === "local" && displayedPrediction
      ? displayedPrediction.top
          .map((p) => byId(p.shoeId))
          .filter((s): s is RunningShoe => !!s)
      : [];

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/60 dark:bg-slate-950/75 backdrop-blur-sm">
      <div className="bg-white dark:bg-slate-900 w-full max-w-lg rounded-t-3xl sm:rounded-3xl max-h-[90vh] overflow-y-auto p-5 space-y-4 shadow-2xl border border-transparent dark:border-slate-800">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="text-base font-extrabold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Camera className="w-4 h-4 text-emerald-600 dark:text-emerald-400" /> Scan Sepatu (On-Device AI)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Dikenali langsung di perangkatmu tanpa API key — foto tidak pernah dikirim ke server.
            </p>
          </div>
          <button
            onClick={close}
            aria-label="Tutup"
            className="w-8 h-8 rounded-full bg-slate-200/70 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 flex items-center justify-center text-slate-600 dark:text-slate-300 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <input
          ref={cameraRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={(e) => {
            handleFile(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        <input
          ref={galleryRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            handleFile(e.target.files?.[0]);
            e.target.value = "";
          }}
        />

        {state.phase === "idle" && (
          <>
            <SideProfileFramingOverlay />

            {candidateFilterPanel}

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={startLiveCamera}
                className="flex flex-col items-center gap-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-2xl py-4 text-xs font-bold shadow-sm"
              >
                <Camera className="w-6 h-6" /> Ambil foto
              </button>
              <button
                type="button"
                onClick={() => galleryRef.current?.click()}
                className="flex flex-col items-center gap-1.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-emerald-300 dark:hover:border-emerald-500/60 text-slate-700 dark:text-slate-200 rounded-2xl py-4 text-xs font-bold"
              >
                <ImagePlus className="w-6 h-6" /> Dari galeri
              </button>
            </div>
          </>
        )}

        {state.phase === "camera" && (
          <div className="space-y-3">
            <div className="relative w-full aspect-[4/3] rounded-2xl overflow-hidden bg-slate-950 border border-slate-800">
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className="w-full h-full object-cover"
              />
              <SideProfileFramingOverlay live />
            </div>
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={reset}
                className="px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={captureFromLiveCamera}
                className="flex-1 py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-sm"
              >
                <Camera className="w-4 h-4" /> Jepret Foto
              </button>
              <button
                type="button"
                onClick={() => {
                  stopCamera();
                  setState({ phase: "idle" });
                  cameraRef.current?.click();
                }}
                className="px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                Kamera HP
              </button>
            </div>
          </div>
        )}

        {state.phase === "idle" && isDev && (
          <div className="text-[11px] bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 rounded-xl p-2.5 text-amber-900 dark:text-amber-200 space-y-1.5">
            <p className="font-bold">Uji cepat (dev)</p>
            <div className="flex flex-wrap gap-1.5">
              {DEV_SAMPLES.map((d) => (
                <button
                  key={d.file}
                  data-testid={`sample-${d.file}`}
                  onClick={() => loadSample(d.file)}
                  className="px-2.5 py-1 rounded-full bg-white dark:bg-slate-800 border border-amber-300 dark:border-amber-500/40 font-semibold hover:bg-amber-100 dark:hover:bg-amber-500/20"
                >
                  {d.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {state.phase !== "idle" &&
          state.phase !== "camera" &&
          "preview" in state &&
          state.preview && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={state.preview}
              alt="Foto yang dipindai"
              className="w-full max-h-52 object-contain rounded-2xl border border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/80"
            />
          )}

        {state.phase === "confirm-download" && (
          <div
            data-testid="model-download-confirm"
            className="bg-emerald-50/80 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 rounded-2xl p-4 space-y-3"
          >
            <div className="flex items-start gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0 mt-0.5">
                <Download className="w-4 h-4" />
              </div>
              <div className="space-y-1">
                <h3 className="text-xs font-extrabold text-slate-900 dark:text-slate-100">
                  Unduh Model Pengenal AI (~100 MB)?
                </h3>
                <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                  Untuk pertama kali memakai Scan Sepatu, aplikasi perlu mengunduh model AI visual
                  (~100 MB) ke perangkatmu. Unduhan ini <strong>hanya sekali</strong> dan disimpan
                  otomatis di cache PWA agar pemakaian berikutnya instan (termasuk saat offline).
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={reset}
                className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={confirmDownloadAndScan}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm"
              >
                <Download className="w-3.5 h-3.5" /> Unduh &amp; Lanjutkan
              </button>
            </div>
          </div>
        )}

        {state.phase === "loading" && (
          <div className="space-y-2 py-2">
            <div className="flex items-center justify-center gap-2 text-xs text-slate-600 dark:text-slate-300">
              <Loader2 className="w-4 h-4 animate-spin text-emerald-500" />
              {state.fraction !== null && state.fraction < 1
                ? `Mengunduh model pengenal (sekali saja) ${Math.round(state.fraction * 100)}%`
                : "Mengenali sepatu di perangkat..."}
            </div>
            {state.fraction !== null && state.fraction < 1 && (
              <div className="w-full h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                <div
                  className="h-full bg-emerald-500 transition-all"
                  style={{ width: `${Math.max(4, Math.round(state.fraction * 100))}%` }}
                />
              </div>
            )}
          </div>
        )}

        {state.phase === "error" && (
          <div className="bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/30 text-rose-800 dark:text-rose-200 rounded-2xl p-3.5 text-xs space-y-2">
            <p className="flex items-center gap-1.5 font-bold">
              <AlertCircle className="w-4 h-4 shrink-0" /> {state.message}
            </p>
            <div className="flex gap-3">
              <button onClick={reset} className="font-semibold underline">
                Coba lagi
              </button>
            </div>
          </div>
        )}

        {state.phase === "local" && displayedPrediction && (
          <div className="space-y-3" data-testid="local-result">
            {candidateFilterPanel}

            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1">
                <Cpu className="w-3.5 h-3.5" /> Kandidat Terdekat
              </p>
              <span
                className={`text-[10px] font-bold border rounded-full px-2 py-0.5 ${
                  CONFIDENCE_UI[displayedPrediction.confidence].cls
                }`}
              >
                {CONFIDENCE_UI[displayedPrediction.confidence].label}
              </span>
            </div>

            {displayedPrediction.confidence === "lemah" && localCandidates.length > 0 && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Kemiripan masih rendah. Coba foto ulang dari tampak samping dengan pencahayaan terang,
                atau persempit dengan filter Brand / Medan di atas.
              </p>
            )}

            {localCandidates.length === 0 ? (
              <div className="flex items-start gap-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-3.5 text-xs text-slate-600 dark:text-slate-300">
                <SearchX className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                <p>
                  Tidak ada kandidat di indeks yang cocok dengan filter Brand/Medan saat ini. Coba
                  reset filter kandidat di atas.
                </p>
              </div>
            ) : (
              <div className="space-y-1.5">
                {localCandidates.map((s, i) => (
                  <button
                    key={s.id}
                    data-testid="local-candidate"
                    onClick={() => {
                      onSelectShoe(s);
                      close();
                    }}
                    className={`w-full text-left flex items-center gap-3 rounded-xl p-2.5 border transition-colors ${
                      i === 0
                        ? "bg-emerald-50 dark:bg-emerald-500/15 border-emerald-200 dark:border-emerald-500/30"
                        : "bg-white dark:bg-slate-800/60 border-slate-200 dark:border-slate-800 hover:border-emerald-300 dark:hover:border-emerald-500/60"
                    }`}
                  >
                    <span className="w-5 text-center text-[11px] font-extrabold text-slate-400">
                      {i + 1}
                    </span>
                    <ShoeImage
                      src={s.imageUrl}
                      alt={`${s.brand} ${s.model}`}
                      sizes="48px"
                      className="w-12 h-12 rounded-lg border border-slate-100 dark:border-slate-800 shrink-0"
                      imageClassName="p-1"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                        {s.brand} {s.model}
                      </p>
                      <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                        {s.surface} · {s.primaryUse}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            )}

            {isDev && (
              <details
                open
                className="text-[11px] bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 rounded-xl p-2.5 text-amber-900 dark:text-amber-200"
              >
                <summary className="font-bold cursor-pointer">Debug on-device (dev)</summary>
                <pre className="mt-1.5 whitespace-pre-wrap break-words font-mono">
                  {JSON.stringify(
                    {
                      timings: state.result.timings,
                      confidence: displayedPrediction.confidence,
                      filters: { track: trackFilter || "all", brand: brandFilter || "all" },
                      top: displayedPrediction.top.map((p) => ({
                        id: p.shoeId,
                        score: +p.score.toFixed(3),
                      })),
                    },
                    null,
                    2
                  )}
                </pre>
              </details>
            )}

            <div className="flex items-center justify-end pt-1">
              <button
                type="button"
                onClick={reset}
                className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 hover:underline"
              >
                Scan foto lain
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
