# Panduan Developer — LariYuk (`SepatuLariApaIni`) 🛠️

Dokumen ini ditujukan bagi pengembang dan kontributor teknis yang ingin menjalankan proyek di lokal, mengelola database & scraper katalog, membangun ulang indeks AI visual *on-device*, atau men-deploy aplikasi ke production.

> Untuk panduan penggunaan aplikasi dari sudut pandang pelari/pengguna akhir, lihat [`../README.md`](../README.md).

[![Next.js](https://img.shields.io/badge/Next.js-14_App_Router-black?logo=next.js)](https://nextjs.org/)
[![PWA Ready](https://img.shields.io/badge/PWA-Offline_Ready-emerald?logo=pwa)](https://web.dev/progressive-web-apps/)
[![Database](https://img.shields.io/badge/Database-SQLite_%2F_Turso-blue?logo=sqlite)](https://turso.tech/)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](../LICENSE)

---

## 1. Ikhtisar Teknis & Tech Stack

- **Framework & UI:** Next.js 14 (App Router), React 18, TypeScript 5, Tailwind CSS, Lucide Icons.
- **PWA & Offline Caching:** `@ducanh2912/next-pwa` (Workbox Service Worker) — menyimpan aset aplikasi, respons katalog, dan bobot model AI setelah diunduh pertama kali.
- **Database & ORM:** Drizzle ORM + `@libsql/client` (mendukung file SQLite lokal `file:./data/shoes.db` untuk development/scraping dan **Turso Serverless SQLite** `libsql://...` untuk production), divalidasi dengan skema **Zod** (`src/schemas/shoe.schema.ts`).
- **On-Device AI Visual Scanner:** `@huggingface/transformers` (WebAssembly) menjalankan model **SigLIP** (`Xenova/siglip-base-patch16-224`, `q8`) langsung di browser tanpa API key. Vektor foto pengguna dicocokkan terhadap indeks katalog terkuantisasi Int8 di `public/vision/index-siglip-v1.bin` + `manifest-siglip-v1.json`.
- **Testing:** Vitest (`npm test`).

---

## 2. Prasyarat & Instalasi Lokal

### Prasyarat
- **Node.js v20+** (wajib mendukung `process.loadEnvFile`)
- `npm` dan `sqlite3` CLI (opsional, untuk inspeksi cepat/backup manual)

### Langkah Setup
```bash
# 1. Masuk ke folder proyek
cd SepatuLariApaIni

# 2. Pasang dependensi
npm install

# 3. Salin template environment
cp .env.example .env
```

### Konfigurasi Environment (`.env` / `.env.local`)

Untuk pengembangan harian dan scraping lokal, arahkan `TURSO_DATABASE_URL` ke SQLite lokal, dan pisahkan kredensial Turso Cloud di `TURSO_SYNC_URL` agar skrip sinkronisasi (`npm run db:sync`) punya target remote yang eksplisit:

```dotenv
# Database utama saat development lokal
TURSO_DATABASE_URL=file:./data/shoes.db
TURSO_AUTH_TOKEN=

# Target Turso Cloud Production (khusus npm run db:sync & db:backup:prod)
TURSO_SYNC_URL=libsql://database-sepatulariapaini-<org>.turso.io
TURSO_SYNC_AUTH_TOKEN=<turso-auth-token>
```

Jalankan server pengembangan:
```bash
npm run dev
```
Buka `http://localhost:3000` di browser.

---

## 3. Referensi Perintah (`package.json`)

### Pengembangan, Typecheck & Pengujian
| Perintah | Fungsi |
| :--- | :--- |
| `npm run dev` | Menjalankan Next.js dev server di `localhost:3000` |
| `npm run lint` | Menjalankan pemeriksaan ESLint Next.js |
| `npx tsc --noEmit` | Verifikasi tipe TypeScript di seluruh `src/` dan `scripts/` |
| `npm test` | Menjalankan seluruh unit test Vitest (10 file test / 107 test) |
| `npm run build` | Membangun bundle production Next.js + Service Worker PWA |

### Database & Audit Kualitas Data
| Perintah | Fungsi |
| :--- | :--- |
| `npm run db:check` | Memeriksa koneksi aktif (`TURSO_DATABASE_URL`) dan jumlah baris tabel `shoes` |
| `npm run db:push` | Menyelaraskan skema `src/db/schema.ts` ke database aktif via `drizzle-kit` |
| `npm run db:seed` | Mengisi data awal contoh (6 sepatu) pada DB kosong |
| `npm run db:audit` | Audit read-only seluruh baris `shoes` terhadap `RunningShoeSchema` (exit `1` bila ada anomali) |
| `npm run images:audit` | Audit read-only kelengkapan foto referensi di tabel `shoe_images` (`--sheet` untuk HTML preview) |

### Scraper Katalog RunRepeat (Staged & Background)
| Perintah | Fungsi |
| :--- | :--- |
| `npm run scrape:discover` | Menemukan URL sepatu dari katalog Road & Trail RunRepeat ke `data/scrape-queue.json` |
| `npm run scrape:bg -- start` | Menjalankan worker scraper bertahap di latar belakang (`--all` untuk seluruh antrean, `--batch-size <n>`) |
| `npm run scrape:status` | Memeriksa status worker background & ringkasan progres `data/scrape-queue.json` |
| `npm run scrape:bg -- logs` | Menampilkan 40 baris terakhir dari file log worker terbaru di `data/logs/` |
| `npm run scrape:bg -- retry` | Mengulang item berstatus `failed` di latar belakang |
| `npm run scrape:bg -- stop` | Menghentikan worker background secara aman (`SIGTERM`, checkpoint tersimpan) |
| `npm run scrape:stage` | Menjalankan 1 batch staged scraper di foreground (`scripts/scrape-staged.ts run`) |
| `npm run scrape:images` | Mengambil/memperbarui galeri foto (`shoe_images`) untuk sepatu yang sudah ada di DB |
| `npm run scrape:fix` | Memperbarui ulang spesifikasi sepatu dari URL sumber yang tercatat di DB |

### Indeks AI Visual Scanner (`public/vision/`)
| Perintah | Fungsi |
| :--- | :--- |
| `npm run vision:embed` | Membangun indeks vektor Int8 model default production (`siglip`) dari `shoe_images` ke `public/vision/` |
| `npm run vision:eval` | Mengukur akurasi Top-1/3/5 pada foto uji eksternal & matriks *Leave-One-Out* (`-- --write` untuk menulis ke `docs/vision-eval.md`) |

> **Catatan:** Model yang dimuat klien browser dikunci di `src/lib/vision/ondevice/index-store.ts` (`DEFAULT_MODEL = "siglip"`). Cache unduhan foto dan vektor lokal disimpan di `.cache/vision/` (sudah masuk `.gitignore`), sedangkan hasil akhir `public/vision/index-siglip-v1.bin` dan `public/vision/manifest-siglip-v1.json` di-commit ke Git agar ikut ter-deploy sebagai aset statis PWA.

### Backup & Sinkronisasi ke Turso Cloud
| Perintah | Fungsi |
| :--- | :--- |
| `npm run db:backup:prod` | Membuat dump SQL read-only dari Turso Cloud ke `data/turso-prod-backup-*.sql` |
| `npm run db:sync -- --dry-run` | Simulasi sinkronisasi: membandingkan jumlah baris `shoes` & `shoe_images` lokal vs Turso tanpa menulis |
| `npm run db:sync` | Menyinkronkan `shoes` + `shoe_images` lokal ke Turso Cloud via batch `UPSERT` tanpa `DROP TABLE` |

---

## 4. SOP Pasca-Scraping (Sebelum Rilis)

Setiap kali selesai menambah atau memperbarui katalog sepatu lewat scraper, jalankan urutan standar berikut di branch `main`:

1. **Verifikasi Scraper:** pastikan `npm run scrape:status` menunjukkan worker `IDLE` dan `failed: 0`.
2. **Audit Data & Foto:** jalankan `npm run db:audit` dan `npm run images:audit`.
3. **Rebuild Indeks Vision:** jalankan `npm run vision:embed` lalu cek akurasi dengan `npm run vision:eval`.
4. **Backup & Sync Turso:**
   - Backup DB lokal: `sqlite3 data/shoes.db ".backup 'data/shoes.db.pre-sync-YYYYMMDD.bak'"`
   - Backup Turso prod & cek diff: `npm run db:backup:prod` dan `npm run db:sync -- --dry-run`
   - Push ke Turso prod: `npm run db:sync`
5. **Gate Verifikasi Akhir:** pastikan `npx tsc --noEmit`, `npm test`, dan `npm run build` lulus seluruhnya sebelum merge `main` → `production`.

---

## 5. Deployment ke Vercel

Proyek ini memisahkan branch kerja harian (`main`) dan branch rilis live (`production`):
- **`main`**: pengembangan, scraping, audit, dan pengujian lokal (dilewati oleh Vercel *Ignored Build Step*).
- **`production`**: satu-satunya branch yang men-trigger deployment Production di Vercel.

Environment Variables yang wajib diset di Vercel (**Scope: Production saja**):
- `TURSO_DATABASE_URL`: `libsql://...`
- `TURSO_AUTH_TOKEN`: token baca/tulis Turso

Panduan langkah demi langkah konfigurasi branch & verifikasi pasca-deploy tersedia di [`VERCEL-DEPLOY.md`](VERCEL-DEPLOY.md).

---

## 6. Peta Dokumentasi Proyek

| Dokumen | Isi |
| :--- | :--- |
| [`ARCHITECTURE.md`](ARCHITECTURE.md) | Diagram arsitektur sistem, struktur folder, resilience fallback, dan alur data |
| [`PROJECT_NOTES.md`](PROJECT_NOTES.md) | Kontrak data, spesifikasi endpoint API, dan catatan status implementasi |
| [`DB-SYNC-TURSO.md`](DB-SYNC-TURSO.md) | Panduan lengkap sinkronisasi incremental (`db:sync`), full-replace manual, dan rollback Turso |
| [`VERCEL-DEPLOY.md`](VERCEL-DEPLOY.md) | Strategi branch `main` → `production`, konfigurasi Vercel, dan cek pasca-rilis |
| [`vision-eval.md`](vision-eval.md) | Hasil benchmark pemilihan model visual on-device (CLIP vs DINOv2 vs SigLIP) |
| [`running-shoe-categories-guide.md`](running-shoe-categories-guide.md) | Taksonomi lengkap ~30 kategori & sub-kategori sepatu lari |
| [`../scripts/README.md`](../scripts/README.md) | Detail arsitektur scraper, aturan klasifikasi *fit/breathability*, dan opsi CLI skrip |
| [`adr/ADR-002-on-device-shoe-predictor.md`](adr/ADR-002-on-device-shoe-predictor.md) | Keputusan arsitektur prediktor sepatu 100% on-device SigLIP + multi-foto (*Accepted*) |
| [`adr/ADR-001-ai-vision-scan.md`](adr/ADR-001-ai-vision-scan.md) | Arsip keputusan awal AI Vision BYOK Gemini (*Superseded by ADR-002*) |
| [`Legal document/LEGAL-PANDUAN-OPERASIONAL-DATA.md`](Legal%20document/LEGAL-PANDUAN-OPERASIONAL-DATA.md) | Panduan operasional kepatuhan data, audit sumber RunRepeat, & kajian migrasi sumber data |
| [`PRD.md`](PRD.md) | Dokumen visi produk awal (referensi historis) |
| [`../CHANGELOG.md`](../CHANGELOG.md) | Riwayat perubahan versi & roadmap pengembangan |
