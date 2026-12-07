"use client";

import React, { useState } from "react";
import Image from "next/image";
import { Footprints } from "lucide-react";

interface Props {
  src?: string | null;
  alt: string;
  sizes: string;
  priority?: boolean;
  className?: string;
  /** Padding gambar di dalam container (default "p-2"; gunakan "p-1" untuk thumbnail kecil). */
  imageClassName?: string;
}

/** Foto sepatu dengan fallback ikon bila URL kosong / gagal dimuat. */
export function ShoeImage({
  src,
  alt,
  sizes,
  priority,
  className = "",
  imageClassName = "p-2",
}: Props) {
  const normalizedSrc = src?.trim() || null;
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  if (failedSrc !== null && failedSrc !== normalizedSrc) {
    setFailedSrc(null);
  }

  const failed = normalizedSrc !== null && failedSrc === normalizedSrc;

  return (
    <div className={`relative overflow-hidden bg-slate-50 ${className}`}>
      {normalizedSrc && !failed ? (
        <Image
          key={normalizedSrc}
          src={normalizedSrc}
          alt={alt}
          fill
          sizes={sizes}
          priority={priority}
          unoptimized
          referrerPolicy="no-referrer"
          onError={() => setFailedSrc(normalizedSrc)}
          className={`object-contain ${imageClassName}`}
        />
      ) : (
        <div
          data-testid="shoe-image-fallback"
          className="absolute inset-0 flex items-center justify-center text-slate-300"
        >
          <Footprints className="w-8 h-8 max-w-[60%] max-h-[60%]" />
        </div>
      )}
    </div>
  );
}
