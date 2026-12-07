/**
 * embed-catalog.ts — bangun indeks embedding katalog untuk prediktor on-device.
 *
 *   npm run vision:embed                       # model siglip (default production), semua sepatu
 *   npm run vision:embed -- --model clip       # model lain (siglip | clip | dinov2)
 *   npm run vision:embed -- --only asics-novablast-4,hoka-speedgoat-5
 *   npm run vision:embed -- --accept 0.70 --max-candidates 30 --no-flip
 *
 * Alur per sepatu:
 *   seeds      = foto shoe_images.usable=1 (sepatu utuh)   → disaring keepInliers
 *   candidates = foto detail/lab (label nama file tidak bisa dipercaya)
 *                → diterima bila cosine ke centroid seed ≥ --accept
 *   + vektor cermin (flip horizontal) tiap foto terpilih (sepatu kiri/kanan)
 * Output: public/vision/index-<model>-v1.bin (Int8, L2-norm × 127) + manifest-<model>-v1.json
 * Hanya vektor yang keluar; foto & cache vektor disimpan di .cache/vision/ (gitignore).
 */
import * as fs from "fs";
import * as path from "path";
import * as crypto from "crypto";
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import sharp from "sharp";
import { shoeImages } from "../src/db/schema";
import { quantizeInt8, selectReferenceVectors } from "../src/lib/vision/ondevice/vector";
import { DEFAULT_MODEL } from "../src/lib/vision/ondevice/index-store";
import { loadEmbedder } from "./lib/vision-embed";

try {
  process.loadEnvFile(".env");
} catch {}
try {
  process.loadEnvFile(".env.local");
} catch {}

const CACHE_DIR = path.resolve(process.cwd(), ".cache/vision/images");
const VEC_CACHE_ROOT = path.resolve(process.cwd(), ".cache/vision/vecs");
const OUT_DIR = path.resolve(process.cwd(), "public/vision");
const INDEX_VERSION = 1;
const USER_AGENT = "Mozilla/5.0 (LariYuk vision-embed; personal project)";

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(name);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}
const has = (name: string) => process.argv.includes(name);

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const sha1 = (s: string) => crypto.createHash("sha1").update(s).digest("hex");

const inflight = new Map<string, Promise<string | null>>();
let remoteAttempts = 0;
let remoteFailures = 0;
let lastHttpStatus = 0;

/** Unduh sekali ke cache (nama = hash URL), deduplikasi request paralel & retry ringan. */
function fetchToCache(url: string): Promise<string | null> {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  const file = path.join(CACHE_DIR, sha1(url) + ".jpg");
  if (fs.existsSync(file) && fs.statSync(file).size > 0) return Promise.resolve(file);
  const existing = inflight.get(url);
  if (existing) return existing;

  const p = (async () => {
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const res = await fetch(url, { headers: { "User-Agent": USER_AGENT } });
        lastHttpStatus = res.status;
        if (res.ok) {
          const tmp = `${file}.tmp-${process.pid}`;
          fs.writeFileSync(tmp, Buffer.from(await res.arrayBuffer()));
          fs.renameSync(tmp, file);
          remoteAttempts++;
          return file;
        }
        if (res.status !== 429 && res.status < 500) break;
      } catch {}
      if (attempt < 2) await sleep(400 * attempt);
    }
    remoteAttempts++;
    remoteFailures++;
    return null;
  })().finally(() => {
    inflight.delete(url);
  });

  inflight.set(url, p);
  return p;
}

/** Prefetch URL yang belum ada di cache secara konkuren di latar belakang saat ONNX bekerja. */
function startPrefetch(urls: string[], concurrency: number): Promise<void> {
  const queue = urls.filter((u) => {
    const f = path.join(CACHE_DIR, sha1(u) + ".jpg");
    return !(fs.existsSync(f) && fs.statSync(f).size > 0);
  });
  let idx = 0;
  const worker = async () => {
    while (idx < queue.length) {
      const u = queue[idx++];
      await fetchToCache(u);
      await sleep(30);
    }
  };
  return Promise.all(Array.from({ length: Math.max(1, concurrency) }, () => worker())).then(() => undefined);
}

async function main() {
  const modelName = arg("--model", DEFAULT_MODEL);
  const accept = parseFloat(arg("--accept", "0.72"));
  const maxCandidates = parseInt(arg("--max-candidates", "30"), 10);
  const fetchConcurrency = parseInt(arg("--fetch-concurrency", "8"), 10);
  const only = arg("--only", "").split(",").filter(Boolean);
  const flip = !has("--no-flip");

  const vecCacheDir = path.join(VEC_CACHE_ROOT, modelName);
  fs.mkdirSync(vecCacheDir, { recursive: true });

  const url = process.env.TURSO_DATABASE_URL || "file:./data/shoes.db";
  const db = drizzle(createClient({ url, authToken: process.env.TURSO_AUTH_TOKEN || undefined }));
  const all = await db.select().from(shoeImages);
  const byShoe = new Map<string, typeof all>();
  for (const r of all) {
    if (only.length && !only.includes(r.shoeId)) continue;
    byShoe.set(r.shoeId, [...(byShoe.get(r.shoeId) ?? []), r]);
  }
  console.log(
    `DB ${url} | ${byShoe.size} sepatu | model ${modelName} | accept ${accept} | flip ${flip} | prefetch ${fetchConcurrency}`
  );

  // Kumpulkan daftar gambar per sepatu & mulai prefetch CDN di latar belakang
  const shoePlans = Array.from(byShoe.entries()).map(([shoeId, imgs]) => {
    const seedsImgs = imgs.filter((i) => i.usable);
    const candImgs = imgs
      .filter((i) => !i.usable && i.source !== "own")
      .sort((a, b) => Number(a.kind === "lab") - Number(b.kind === "lab"))
      .slice(0, maxCandidates);
    return { shoeId, seedsImgs, candImgs };
  });
  const allUrls: string[] = [];
  for (const p of shoePlans) {
    for (const i of p.seedsImgs) allUrls.push(i.url);
    for (const i of p.candImgs) allUrls.push(i.url);
  }
  const uncachedUrls = allUrls.filter((u) => {
    const f = path.join(CACHE_DIR, sha1(u) + ".jpg");
    return !(fs.existsSync(f) && fs.statSync(f).size > 0);
  });
  if (uncachedUrls.length > 0) {
    // Uji konektivitas cepat (3 sampel) agar tidak diam-diam menghasilkan indeks parsial jika jaringan diblokir/offline
    const probes = await Promise.all(uncachedUrls.slice(0, 3).map((u) => fetchToCache(u)));
    if (probes.every((p) => !p)) {
      throw new Error(
        `Gagal mengunduh sampel foto baru dari CDN (HTTP status terakhir: ${lastHttpStatus || "network/DNS error"}) sementara ada ${uncachedUrls.length} foto belum ter-cache. Pastikan akses internet aktif.`
      );
    }
  }
  const prefetchPromise = startPrefetch(allUrls, fetchConcurrency);

  const embedder = await loadEmbedder(modelName);
  const rows: { shoeId: string; photo: number; source: string; kind: string; label: string; mirrored: boolean }[] = [];
  let photoSeq = 0;
  const vectors: Int8Array[] = [];
  const report: { shoeId: string; seeds: number; accepted: number; rejected: number }[] = [];

  async function embedFile(file: string, mirrored: boolean): Promise<Float32Array> {
    const baseKey = path.basename(file, ".jpg") + (mirrored ? ".flip" : "") + ".f32";
    const vecFile = path.join(vecCacheDir, baseKey);
    if (fs.existsSync(vecFile)) {
      const buf = fs.readFileSync(vecFile);
      if (buf.byteLength > 0 && buf.byteLength % 4 === 0) {
        const copy = new Uint8Array(buf.byteLength);
        copy.set(buf);
        return new Float32Array(copy.buffer);
      }
    }
    const vec = !mirrored
      ? await embedder.embed(file)
      : await embedder.embed(new Blob([await sharp(file).flop().jpeg({ quality: 92 }).toBuffer()], { type: "image/jpeg" }));
    fs.writeFileSync(vecFile, Buffer.from(vec.buffer, vec.byteOffset, vec.byteLength));
    return vec;
  }

  let n = 0;
  for (const { shoeId, seedsImgs, candImgs } of shoePlans) {
    n++;

    const load = async (list: typeof seedsImgs) => {
      const out: { img: (typeof list)[number]; file: string; vec: Float32Array }[] = [];
      for (const img of list) {
        const file = await fetchToCache(img.url);
        if (!file) continue;
        try {
          out.push({ img, file, vec: await embedFile(file, false) });
        } catch (err) {
          console.warn(`  ⚠️ ${shoeId}: gagal embed ${img.url.split("/").pop()}: ${(err as Error).message}`);
        }
      }
      return out;
    };
    const seeds = await load(seedsImgs);
    const cands = await load(candImgs);
    const sel = selectReferenceVectors(
      seeds.map((s) => s.vec),
      cands.map((c) => c.vec),
      { accept }
    );
    const chosen = [...sel.seeds.map((i) => seeds[i]), ...sel.candidates.map((i) => cands[i])];

    for (const c of chosen) {
      const photo = photoSeq++;
      rows.push({ shoeId, photo, source: c.img.source, kind: c.img.kind, label: c.img.label, mirrored: false });
      vectors.push(quantizeInt8(c.vec));
      if (flip) {
        rows.push({ shoeId, photo, source: c.img.source, kind: c.img.kind, label: c.img.label, mirrored: true });
        vectors.push(quantizeInt8(await embedFile(c.file, true)));
      }
    }
    report.push({ shoeId, seeds: sel.seeds.length, accepted: sel.candidates.length, rejected: cands.length - sel.candidates.length });
    console.log(
      `[${n}/${byShoe.size}] ${shoeId}: seed ${sel.seeds.length}/${seeds.length}, kandidat diterima ${sel.candidates.length}/${cands.length}${
        chosen.length < 3 ? "  ⚠️ <3 foto" : ""
      }`
    );
  }

  await prefetchPromise;
  const dim = vectors[0]?.length || embedder.dim;
  if (!dim) throw new Error("Tidak ada vektor yang berhasil dibangun.");
  const buf = Buffer.alloc(vectors.length * dim);
  vectors.forEach((q, i) => buf.set(Buffer.from(q.buffer, q.byteOffset, q.byteLength), i * dim));
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const base = `${modelName}-v${INDEX_VERSION}`;
  fs.writeFileSync(path.join(OUT_DIR, `index-${base}.bin`), buf);
  fs.writeFileSync(
    path.join(OUT_DIR, `manifest-${base}.json`),
    JSON.stringify(
      {
        version: INDEX_VERSION,
        model: embedder.spec,
        dim,
        dtype: "int8",
        scale: 127,
        count: vectors.length,
        shoes: report.length,
        builtAt: new Date().toISOString(),
        rows,
      },
      null,
      0
    )
  );
  const low = report.filter((r) => r.seeds + r.accepted < 3);
  console.log(`\n✅ ${vectors.length} vektor × ${dim} dim → public/vision/index-${base}.bin (${(buf.length / 1024).toFixed(0)} KB)`);
  console.log(`   Sepatu dengan <3 foto terpakai: ${low.length}${low.length ? " → " + low.map((r) => r.shoeId).join(", ") : ""}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
