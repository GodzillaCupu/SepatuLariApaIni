# LariYuk — Panduan & Patokan Proyek (Project Scope & Architecture)

> **Catatan Penting:** Proyek ini dikembangkan dengan asistensi agent yang wajib selalu menggunakan mode/skill **caveman** di percakapan chat (komunikasi ringkas, langsung ke inti teknis, tanpa basa-basi).

---

## 1. Status Implementasi Terkini

Seluruh pilar MVP, ekspansi katalog skala penuh, komparasi sepatu, dan **100% On-Device Vision Scan** sudah aktif tanpa ketergantungan API key pihak ketiga.

Status komponen utama:
1. [x] **Database & ORM**: Drizzle ORM + `@libsql/client` universal (SQLite lokal `file:./data/shoes.db` untuk dev/scraping & Turso Serverless SQLite `libsql://...` untuk production). Skema mencakup tabel `shoes` (32 kolom) dan `shoe_images`.
2. [x] **Katalog 643 Sepatu & Staged Scraper**: `scripts/scrape-staged.ts` + `scripts/scrape-bg.ts` menyelesaikan pemetaan katalog Road & Trail RunRepeat (**643 sepatu** lolos validasi Zod, **28.306 baris `shoe_images`**).
3. [x] **Sinkronisasi & Backup Turso**: `scripts/sync-turso.ts` (`npm run db:sync`) menyinkronkan `shoes` + `shoe_images` ke Turso Cloud via incremental batch `UPSERT` tanpa `DROP TABLE` (`--dry-run` tersedia), dilengkapi `scripts/backup-turso-prod.ts` (`npm run db:backup:prod`).
4. [x] **Resilience Layer**: Fallback dataset statis (`src/data/fallback-shoes.ts`) di `shoe.service.ts` serta guard `resolveInitialShoes` (`src/lib/load-initial-shoes.ts`) di Server Component menjamin aplikasi tetap berjalan bila DB tidak terjangkau.
5. [x] **REST API & SSR Katalog**: Halaman utama `src/app/page.tsx` dirender sebagai Server Component (`revalidate = 3600`) yang menyuplai data awal ke `ShoeCatalogClient.tsx`. Endpoint REST `GET /api/shoes`, `GET /api/shoes/[id]`, dan `GET /api/shoes/categories` aktif.
6. [x] **Filter, Paginasi & Komparasi UI**: Filter segmented **Road vs Trail**, dropdown + chip **Brand** (`src/lib/shoe-filter.ts`), 13 chip **Kategori Rotasi**, panel **Fit & Breathability**, **Pagination** (20 sepatu/halaman), halaman `/panduan`, dan komparasi berdampingan `/bandingkan?ids=a,b` (2–3 sepatu).
7. [x] **100% On-Device Vision Scan (`ADR-002`)**: `ScanShoeSheet.tsx` menjalankan model **SigLIP** (`Xenova/siglip-base-patch16-224` q8 WASM via `@huggingface/transformers`) langsung di browser terhadap indeks Int8 `public/vision/index-siglip-v1.bin` + `manifest-siglip-v1.json` (21.424 vektor, 643 sepatu). Jalur BYOK Gemini (`ADR-001`, `/api/detect-shoe`) telah dihapus sepenuhnya.
8. [x] **PWA & Offline Caching**: `@ducanh2912/next-pwa` (Workbox) meng-cache shell aplikasi, respons API katalog, indeks `/vision/*`, serta bobot model HuggingFace & runtime ONNX WASM setelah unduhan pertama (~100 MB dengan konfirmasi pengguna).
9. [x] **Footer, Donasi & Feedback**: `SiteFooter.tsx`, `DonationModal.tsx` (QR Saweria), dan `FeedbackModal.tsx` (Lapor Bug & Request Fitur via Web3Forms, konfigurasi di `src/constants/site.ts`).
10. [ ] **Backlog Berikutnya**: normalisasi `brand` ke tabel relasional, melengkapi `release_year = 0` pada model lama, memperbanyak foto uji lapangan di `data/eval/`, dan evaluasi transisi sumber data sesuai kajian di `docs/Legal document/`.

---

## 2. Struktur Data & Schema

### 2.1 Sumber Data & Kontrak
- **Database**: tabel `shoes` dan `shoe_images` (`src/db/schema.ts`, Drizzle) di SQLite lokal `data/shoes.db` / Turso Cloud.
- **Validator**: `src/schemas/shoe.schema.ts` (`RunningShoeSchema`, Zod) — dipakai oleh scraper dan `npm run db:audit`.
- **Kontrak Tipe**: `src/types/index.ts`.
- **Fallback Statis**: `src/data/fallback-shoes.ts` (6 sepatu ikonik cadangan).
- **Pipeline Data**: `scripts/` (lihat [`../scripts/README.md`](../scripts/README.md) dan [`DEVELOPER.md`](DEVELOPER.md)).

### 2.2 Kategori, Medan & Brand
- **30 Kategori** di `ShoeCategoryEnum` (Road: `super_shoes`, `super_trainer`, `race_short`, `race_long`, `speed_tempo`, `daily_trainer`, `long_run`, `max_cushion`, `recovery`, `stability`, `minimalist`; Trail by session & terrain: `trail_*`, `soft_ground`, `firm_ground`, `multi_ground`, `technical_trail`, `mountain_alpine`, `desert_dry`; Specialty: `track_spikes`, `cross_training`). Metadata label/warna: `src/constants/categories.ts`; panduan lengkap: [`running-shoe-categories-guide.md`](running-shoe-categories-guide.md).
- **Filter Medan & Brand**: `src/lib/shoe-filter.ts` memetakan sepatu ke `road` / `trail` (sepatu `All-Terrain` tampil di keduanya) dan mengelompokkan daftar brand unik beserta jumlah modelnya. Brand kanonik dikelola di `scripts/lib/brands.ts`.

### 2.3 Fit & Breathability
- `sizing`: `true_to_size | narrow | wide | runs_small | runs_large | unknown`
- `breathability`: `cool (adem) | moderate | warm (panas) | unknown`
- Aturan klasifikasi: `scripts/lib/classify-fit.ts`; metadata badge UI: `src/constants/fit.ts`.

### 2.4 Kontrak Data Sepatu (`RunningShoe`)
```typescript
interface RunningShoe {
  id: string; // Slug kebab-case (e.g. "asics-novablast-4")
  brand: string;
  model: string;
  releaseYear: number; // 0 jika tahun rilis tidak diketahui
  category: ShoeCategory; // 30 nilai di src/types/index.ts
  primaryUse: string;
  secondaryUse?: string;
  targetPaceRange: string; // Format: "5:00 - 7:00 min/km"
  runnerType: "Neutral" | "Mild Stability" | "Stability";
  surface: "Road" | "Trail" | "All-Terrain";
  subCategory?: string | null;
  terrain?: string | null;
  sizing?: "true_to_size" | "narrow" | "wide" | "runs_small" | "runs_large" | "unknown";
  lengthFit?: "runs_small" | "true_to_size" | "runs_large" | "unknown";
  widthFit?: "narrow" | "standard" | "wide" | "unknown";
  fitVotes?: number | null;
  breathability?: "cool" | "moderate" | "warm" | "unknown";
  upperMaterial?: string | null;
  specs: {
    weightGrams: number;
    dropMm: number;
    heelStackMm: number;
    forefootStackMm: number;
    foamType: string;
    plateType: "None" | "Nylon" | "Carbon Fiber" | "TPU";
    cushionFeel: "Plush" | "Balanced" | "Firm";
  };
  verdict: {
    summary: string;
    pros: string[];
    cons: string[];
  };
  imageUrl?: string | null;
  sourceUrl: string;
}
```

### 2.5 Tabel Galeri Foto Referensi (`shoe_images`)
Digunakan oleh pipeline indeks visual on-device (`scripts/embed-catalog.ts`):
- Kolom: `id`, `shoe_id` (FK cascade ke `shoes.id`), `url`, `kind` (`product` | `detail` | `lab`), `label`, `usable` (boolean), `source` (`runrepeat`), `created_at`.
- Unique index: `(shoe_id, url)`.

---

## 3. Spesifikasi REST API

Base URL: `/api`

| Method | Endpoint | Deskripsi | Query Parameters |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/shoes` | Daftar sepatu dengan filter & pencarian | `category`, `brand` (case-insensitive), `sizing`, `breathability`, `search`, `limit` |
| `GET` | `/api/shoes/:id` | Detail spesifikasi sepatu berdasarkan slug ID | — |
| `GET` | `/api/shoes/categories` | Daftar metadata kategori rotasi & deskripsi | — |

> **Catatan:** Fitur Scan Sepatu berjalan 100% di sisi klien (`src/lib/vision/ondevice/`) memakai aset statis `/vision/manifest-siglip-v1.json` dan `/vision/index-siglip-v1.bin` tanpa endpoint API server.

Caching Headers:
- `/api/shoes`: `Cache-Control: public, s-maxage=3600, stale-while-revalidate=86400`
- `/api/shoes/:id`: `Cache-Control: public, s-maxage=86400`

---

## 4. Arsitektur, Pengujian & PWA

- **Framework**: Next.js 14 (App Router), React 18, TypeScript 5, Tailwind CSS.
- **PWA Module**: `@ducanh2912/next-pwa` (aktif di production; nonaktif saat `NODE_ENV=development`).
- **Rute Halaman**:
  - `/` — Katalog utama (Server Component `revalidate = 3600` + `ShoeCatalogClient`).
  - `/panduan` — Kamus istilah Kategori Rotasi, Fit, dan Breathability.
  - `/bandingkan` — Tabel komparasi visual 2–3 sepatu (`?ids=slug1,slug2`).
- **Testing**: Vitest (`npm test`, **10 file test / 107 test lulus**: scraper parser, fit & brand, gallery images, sync Turso, compare, shoe filter, load initial shoes, ShoeImage, on-device vector & predict).

---

## 5. Deployment & Target Biaya ($0 / Bulan)

- **Hosting**: Vercel Hobby Tier ($0/bulan), hanya men-deploy branch `production` (lihat [`VERCEL-DEPLOY.md`](VERCEL-DEPLOY.md)).
- **Database Cloud**: Turso Free/Starter Tier ($0/bulan).
- **AI Vision**: 100% On-Device WebAssembly di browser pengguna ($0 biaya inferensi server, tanpa API key).
- **Feedback Form**: Web3Forms Free Tier ($0/bulan).

---

## 6. SOP Singkat Developer

1. Kerja harian, scraping (`npm run scrape:discover`, `npm run scrape:bg -- start`), dan pengujian dilakukan di branch `main` terhadap SQLite lokal (`TURSO_DATABASE_URL=file:./data/shoes.db`).
2. Setelah perubahan katalog: jalankan `npm run db:audit` → `npm run images:audit` → `npm run vision:embed` → `npm run vision:eval`.
3. Sinkronkan ke Turso Cloud: `npm run db:backup:prod` → `npm run db:sync -- --dry-run` → `npm run db:sync` (lihat [`DB-SYNC-TURSO.md`](DB-SYNC-TURSO.md)).
4. Pastikan `npx tsc --noEmit`, `npm test`, dan `npm run build` lulus sebelum merge `main` → `production` (lihat [`DEVELOPER.md`](DEVELOPER.md)).
