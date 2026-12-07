import { rankShoes, type Prediction } from "./vector";
import { loadIndex, type LoadedIndex } from "./index-store";
import { getEmbedder, type Embedder, type EmbedProgress } from "./embedder";

export type Confidence = "kuat" | "sedang" | "lemah";

export interface PredictResult {
  top: Prediction[];
  /** Seluruh kandidat terurut (sebelum dipotong topK), dipakai untuk re-filter instan di UI tanpa embed ulang. */
  all: Prediction[];
  confidence: Confidence;
  timings: { modelMs: number; embedMs: number; rankMs: number; vectors: number };
}

/**
 * Keyakinan kasar dari skor (cosine) dan jarak #1–#2. Ambang awal; kalibrasi ulang dengan
 * hasil `npm run vision:eval`. Sengaja tidak ditampilkan sebagai persen.
 */
export function confidenceLabel(top: Prediction[]): Confidence {
  if (top.length === 0) return "lemah";
  const s1 = top[0].score;
  const gap = s1 - (top[1]?.score ?? 0);
  if (s1 >= 0.85 && gap >= 0.03) return "kuat";
  if (s1 >= 0.75) return "sedang";
  return "lemah";
}

/** Saring ulang daftar kandidat terurut berdasarkan himpunan ID sepatu (Brand / Road-Trail) tanpa menghitung ulang embedding. */
export function filterPredictions(
  all: Prediction[],
  opts: { allowedShoeIds?: ReadonlySet<string> | null; topK?: number } = {}
): { top: Prediction[]; confidence: Confidence } {
  const { allowedShoeIds, topK = 5 } = opts;
  const pool = allowedShoeIds ? all.filter((p) => allowedShoeIds.has(p.shoeId)) : all;
  const top = pool.slice(0, topK);
  return { top, confidence: confidenceLabel(top) };
}

export interface PredictDeps {
  embedder?: Embedder;
  index?: LoadedIndex;
  onProgress?: (p: EmbedProgress) => void;
  topK?: number;
  /** Opsional: batasi kandidat top-K pada ID sepatu tertentu (mis. filter Brand / Road-Trail). */
  allowedShoeIds?: ReadonlySet<string> | null;
}

/** Foto (URL/data-URL) → top-K sepatu. Semua lokal; embedder & indeks bisa di-inject untuk tes. */
export async function predictShoes(imageUrl: string, deps: PredictDeps = {}): Promise<PredictResult> {
  const t0 = performance.now();
  const [embedder, index] = await Promise.all([
    deps.embedder ?? getEmbedder(deps.onProgress),
    deps.index ?? loadIndex(),
  ]);
  const t1 = performance.now();
  const q = await embedder.embed(imageUrl);
  const t2 = performance.now();
  const all = rankShoes(q, index.rows, { topK: Number.POSITIVE_INFINITY });
  const { top, confidence } = filterPredictions(all, {
    allowedShoeIds: deps.allowedShoeIds,
    topK: deps.topK ?? 5,
  });
  const t3 = performance.now();
  return {
    top,
    all,
    confidence,
    timings: {
      modelMs: Math.round(t1 - t0),
      embedMs: Math.round(t2 - t1),
      rankMs: Math.round(t3 - t2),
      vectors: index.rows.length,
    },
  };
}
