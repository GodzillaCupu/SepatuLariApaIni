# Dokumentasi Script Database & Scraper (`scripts/`)

Tool otomasi untuk mengelola data spesifikasi lab **LariYuk (SepatuLariApaIni)** di **SQLite lokal** (`data/shoes.db`) atau **Turso Cloud**. Target DB ditentukan `TURSO_DATABASE_URL` di `.env` / `.env.local` (kosong → file lokal).

---

## 1. Daftar Script

| Script | Perintah | Fungsi |
|---|---|---|
| `test-db-connection.ts` | `npm run db:check` | Ping DB aktif (`TURSO_DATABASE_URL`), tampilkan tipe koneksi & jumlah baris `shoes` |
| `seed-initial.ts` | `npm run db:seed` | Isi 6 sepatu awal pada DB kosong |
| `backup-turso-prod.ts` | `npm run db:backup:prod` | Buat dump SQL read-only dari Turso Cloud ke `data/turso-prod-backup-*.sql` & `data/turso-prod-backup.sql` |
| `sync-turso.ts` | `npm run db:sync` | Sinkronisasi incremental `shoes` + `shoe_images` dari SQLite lokal ke Turso Cloud (`--dry-run` tersedia) |
| `scrape-runrepeat.ts` | `npm run scrape <url>` | Scrape **satu** halaman review RunRepeat → validasi Zod → upsert `shoes` & `shoe_images` |
| `scrape-bulk.ts` | `npm run scrape:bulk ...` | Scrape batch URL (argumen, `--file`, `--catalog`, `--from-db`, `--images-only`) |
| `scrape-staged.ts` | `npm run scrape:stage` | Scraper bertahap *resumable* seluruh katalog Road + Trail dengan checkpoint `data/scrape-queue.json` & circuit breaker |
| `scrape-bg.ts` | `npm run scrape:bg -- <cmd>` | Runner & controller background untuk `scrape-staged.ts` (`discover`, `start`, `status`, `logs`, `retry`, `stop`) |
| `audit-data.ts` | `npm run db:audit` | Audit kualitas tabel `shoes` terhadap `RunningShoeSchema` (read-only, exit `1` bila ada pelanggaran) |
| `audit-images.ts` | `npm run images:audit` | Audit kelengkapan foto referensi di `shoe_images` (`-- --sheet` membuat `scripts/report/contact-sheet.html`) |
| `embed-catalog.ts` | `npm run vision:embed` | Bangun indeks vektor Int8 model visual (`siglip` default) ke `public/vision/` |
| `eval-vision.ts` | `npm run vision:eval` | Evaluasi akurasi Top-1/3/5 pada foto uji eksternal & *leave-one-out* (`-- --write` menulis ke `docs/vision-eval.md`) |
| `lib/*` | — | Modul murni parser HTML, brand, galeri foto, klasifikasi kategori/fit, & embedding (lihat §3) |
| `__tests__/`, `__fixtures__/` | `npm test` | Unit test Vitest + HTML fixture nyata RunRepeat |

### Staged & Background Scraper (Direkomendasikan untuk Katalog Penuh)

Untuk memanen ratusan sepatu dari katalog Road (`running-shoes`) & Trail (`trail-running-shoes`) RunRepeat secara aman tanpa memicu blokir WAF/Cloudflare, gunakan `scrape-staged.ts` bersama pengontrol background `scrape-bg.ts`:

```bash
# 1. Petakan seluruh URL unik katalog Road + Trail ke data/scrape-queue.json (skip URL yang sudah ada di DB)
npm run scrape:discover

# 2. Jalankan 1 batch (default 180 sepatu, delay 3500 ms + jitter, concurrency 2) di background
npm run scrape:bg -- start
npm run scrape:bg -- start --all                 # proses seluruh sisa antrean
npm run scrape:bg -- start --batch-size 100 --delay 4000 --concurrency 2

# 3. Pantau status worker, ringkasan antrean, dan log terbaru
npm run scrape:status                            # alias: npm run scrape:bg -- status
npm run scrape:bg -- logs                        # 40 baris terakhir dari data/logs/scrape-*.log

# 4. Ulang item berstatus 'failed' atau hentikan worker secara aman (checkpoint terjaga)
npm run scrape:bg -- retry
npm run scrape:bg -- stop

# Eksekusi langsung di foreground (opsional):
npx tsx scripts/scrape-staged.ts run --batch-size 50 --dry-run
npx tsx scripts/scrape-staged.ts reset-failed
```

Fitur pengaman `scrape-staged.ts`:
- **Checkpoint atomik** per sepatu ke `data/scrape-queue.json` (menulis via `.tmp` lalu `rename`) sehingga aman dihentikan (`SIGINT`/`SIGTERM`) kapan saja.
- **Circuit Breaker**: menjeda batch otomatis apabila menerima respons berturut-turut `429`/`403`/`503` agar IP tidak diblokir permanen.
- **PID Guard**: `data/scrape-bg.pid` mencegah dua worker background berjalan bersamaan.

### Scraper satu sepatu

```bash
npm run scrape https://runrepeat.com/asics-novablast-4
npx tsx scripts/scrape-runrepeat.ts <url> --dry-run     # fetch + parse + validasi, TANPA tulis DB
```

### Scraper bulk

```bash
# a. Beberapa URL langsung
npx tsx scripts/scrape-bulk.ts https://runrepeat.com/asics-novablast-4 https://runrepeat.com/hoka-speedgoat-5

# b. Dari file JSON (array string URL, atau objek { url, idOverride?, categoryOverride?, subCategoryOverride? })
npm run scrape:bulk:file                  # = --file scripts/urls.json

# c. Dari halaman katalog RunRepeat
npm run scrape:catalog                    # katalog road, limit default 20
npx tsx scripts/scrape-bulk.ts --catalog https://runrepeat.com/catalog/trail-running-shoes --limit 15

# d. Re-scrape semua baris yang sudah ada di DB (pakai source_url & id lama → id stabil)
npm run scrape:fix -- --dry-run --report scripts/report.json   # uji dulu
npm run scrape:fix -- --report scripts/report-fix.json         # tulis ke DB
```

| Opsi | Default | Keterangan |
|---|---|---|
| `--file <path>` | — | File JSON daftar URL |
| `--catalog <url>` | — | Ekstrak link sepatu dari halaman katalog |
| `--limit <n>` | `20` | Maks sepatu dari katalog |
| `--from-db` | off | Muat semua `source_url` dari tabel `shoes` (ikut `TURSO_DATABASE_URL`) |
| `--concurrency <n>` | `2` | Worker paralel |
| `--delay <ms>` | `3000` | Jeda tiap worker antar request (hindari rate-limit) |
| `--dry-run` | off | Fetch + parse + validasi penuh, **tidak menulis DB** |
| `--report <file>` | — | Tulis hasil per URL (`success` / `needs_review` / `failed`) ke JSON; folder dibuat otomatis |

Exit code `1` hanya bila **semua** job gagal. Sepatu `needs_review` tidak membuat exit code 1 — periksa ringkasan / report.

**Selalu `cp data/shoes.db data/shoes.db.bak` (atau snapshot Turso) sebelum menulis ke DB.**

Setelah scraping ke DB lokal, salin hasilnya ke Turso production dengan panduan [`../docs/DB-SYNC-TURSO.md`](../docs/DB-SYNC-TURSO.md).

---

## 2. Alur Scraper

```
URL RunRepeat
  │ 1. fetchHtml          fetch + User-Agent browser, timeout 30 dtk, retry 3x (404 tidak di-retry)
  ▼
  │ 2. parseRunRepeatHtml (lib/runrepeat-parser.ts)   — murni, tanpa network/DB
  │      · brand/model    → lib/brands.ts (splitBrandModel)
  │      · spec lab       → kolom PERTAMA tabel perbandingan (bukan sepatu mirip)
  │      · fakta          → blok .rr_facts__name (terrain, release date, material, …)
  │      · plat, busa     → deteksi per kalimat / per brand
  │      · fit, breathability → lib/classify-fit.ts
  ▼
  │ 3. buildShoeFromPage  — spec wajib kosong → NeedsReviewError (tanpa default diam-diam)
  │      · classifyShoe (lib/classify-shoe.ts) → category, subCategory, terrain, pace
  ▼
  │ 4. RunningShoeSchema (Zod, src/schemas/shoe.schema.ts) — gagal → NeedsReviewError
  ▼
  │ 5. upsert Drizzle ke tabel shoes (onConflictDoUpdate target shoes.id)
  │    + saveGalleryImages ke tabel shoe_images (lib/gallery-images.ts) — kecuali --dry-run
```

**Sepatu yang sudah ada di DB ditimpa** (upsert pada `id`, tanpa skip) sehingga data baru ikut masuk; tidak ada pre-check. Catatan: `id` = `slugify(judul halaman)`, bukan `source_url`, jadi judul yang berubah dapat membuat baris baru.

`id` = `slugify(judul halaman)`. Re-scrape lewat `--from-db` meneruskan `idOverride` sehingga id tidak berubah.

### Status hasil
- **success** — tersimpan (atau lolos validasi bila dry-run).
- **needs_review** — halaman terambil tapi data tidak lengkap/tak masuk akal: brand tak dikenal, berat/drop/stack tidak ketemu, atau di luar `SPEC_LIMITS`. **Tidak masuk DB.**
- **failed** — gagal jaringan / HTTP (mis. 404).

---

## 3. Definisi Data Sendiri

### 3.1 Brand vs model (`lib/brands.ts`)
Daftar brand kanonik + alias (`BRANDS`). Judul dipecah dengan **awalan terpanjang** yang cocok, sehingga brand 2+ kata utuh:

| Judul | brand | model |
|---|---|---|
| New Balance Fresh Foam X 1080v13 | `New Balance` | `Fresh Foam X 1080v13` |
| Under Armour Velociti Elite 2 | `Under Armour` | `Velociti Elite 2` |
| Hoka One One Clifton 8 | `HOKA` | `Clifton 8` |

Urutan fallback: daftar brand → fakta "Brand:" di halaman (bila judul diawali nama itu) → **`needs_review`** (tidak pernah menebak kata pertama). **Brand baru → tambahkan ke `BRANDS`.** Nama kanonik disimpan konsisten (`ASICS`, `HOKA`, `New Balance`).

### 3.2 Sizing (`lib/classify-fit.ts`)
Dua sumbu, lalu digabung ke satu nilai `sizing`:

- **`lengthFit`** (panjang) — voting pembeli RunRepeat. Teks voting ("fits true to size / slightly small / …") dipakai lebih dulu, posisi bar `.this-shoe` sebagai cadangan. Voting `< MIN_FIT_VOTES` (20) → `unknown`. "Slightly small/large" dihitung `runs_small` / `runs_large`.
- **`widthFit`** (lebar) — baris lab "Width / fit" (utama), lalu "Toebox width": `narrow` / `standard` (Medium/Normal) / `wide`.
- **`sizing`** (prioritas): length menyimpang → `runs_small`/`runs_large`; else width `narrow`/`wide`; else length pas → `true_to_size`; else `unknown`. Jadi `true_to_size` = panjang pas **dan** lebar standar.

### 3.3 Breathability — adem/panas (`lib/classify-fit.ts`)
Konteks: sirkulasi udara bahan upper. Prioritas bukti: **label lab** ("Breathable"/"Moderate"/"Warm") → **skor lama 1–5** (≥4 cool, 3 moderate, ≤2 warm) → **kata kunci upper** (Gore-Tex/waterproof/membrane → `warm`; mesh/knit/perforated → `cool`). Hasil: `cool` (adem), `moderate`, `warm` (panas), `unknown`. Bahan upper dari fakta "Material" disimpan di `upperMaterial`.

Semua ambang & aturan ada di satu file (`classify-fit.ts`) — ubah di sana, lalu re-scrape (`npm run scrape:fix`).

### 3.4 Kategori (`lib/classify-shoe.ts`)
Skor ke semua kategori di `ShoeCategoryEnum` (30 kategori; panduan di `docs/running-shoe-categories-guide.md`) memakai sinyal terstruktur (terrain, pace, type), spesifikasi (plat, stack, bobot) dan teks verdict. Skor tertinggi = `category`, kedua = `subCategory` (bila skor > 15).

---

## 4. Skema Kolom Terkait Scraper

Selain spesifikasi lab, tabel `shoes` memiliki: `sizing`, `length_fit`, `width_fit`, `fit_votes`, `breathability`, `upper_material`. **Setelah menarik kode ini, jalankan `npm run db:push` sebelum aplikasi/scraper dipakai pada DB lama** — tanpa kolom baru, query `select *` Drizzle gagal dan `shoe.service.ts` diam-diam memakai dataset fallback statis. Baris lama memiliki nilai `unknown` sampai di-re-scrape (`npm run scrape:fix`).

`releaseYear` kosong disimpan `0` (kolom NOT NULL; `0` = tidak diketahui).

---

## 5. Audit & Test

```bash
npm run db:audit        # validasi tiap baris DB dengan RunningShoeSchema yang sama dengan scraper
npm test                # vitest: 10 file test / 107 test (parser, brand, fit, galeri, sync Turso, filter, vision)
```

Fixture ada di `scripts/__fixtures__/` (ASICS Novablast 4, HOKA Speedgoat 5). Untuk kasus baru (mis. brand 2 kata, sepatu waterproof) simpan HTML halaman sebagai fixture baru dan tambah assert di `__tests__/`.

---

## 6. Hal yang Perlu Diperhatikan

1. **Rate limit / Cloudflare**: pertahankan `--delay` ≥ 2000 ms dan `--concurrency` kecil.
2. **Perubahan DOM RunRepeat**: bila banyak `needs_review` mendadak, periksa selector di `lib/runrepeat-parser.ts` (`readComparisonRows`, `readFacts`, `readFitVote`) dengan menjalankan `npm run test` terhadap fixture baru.
3. **Target DB & Prioritas Env**: `TURSO_DATABASE_URL` terisi → menulis ke target tersebut; kosong → `file:./data/shoes.db`. `process.loadEnvFile` memuat `.env` lebih dulu lalu `.env.local` **tanpa** menimpa kunci yang sudah diset (jadi variabel di shell atau `.env` menang atas `.env.local`). Untuk sinkronisasi ke Turso Cloud tanpa mengubah `TURSO_DATABASE_URL` lokal, gunakan `TURSO_SYNC_URL` dan `TURSO_SYNC_AUTH_TOKEN`.
4. **Skema DB tanpa migrasi**: proyek memakai `drizzle-kit push` (folder `drizzle/` tidak ada). Backup DB sebelum push.

---

## Foto referensi & indeks visual (prediktor on-device)

Alur: **scrape galeri → audit → embed → eval**. Lihat `docs/adr/ADR-002-on-device-shoe-predictor.md`.

| Perintah | Fungsi |
|---|---|
| `npm run db:push` | Buat tabel `shoe_images` (sekali). Cek dulu `TURSO_DATABASE_URL` — `.env` mengalahkan `.env.local`; untuk DB lokal beri `TURSO_DATABASE_URL=file:./data/shoes.db` di depan perintah. |
| `npm run scrape:images` | Isi `shoe_images` untuk semua sepatu di DB (`--from-db --images-only`). Tabel `shoes` **tidak** diubah. |
| `npm run images:audit [-- --sheet]` | Hitung foto usable/detail/lab per sepatu; `--sheet` → `scripts/report/contact-sheet.html`. |
| `npm run vision:embed [-- --model siglip\|clip\|dinov2 --accept 0.72 --only id1,id2 --no-flip]` | Unduh foto ke `.cache/vision/images/`, embed (default: `siglip`), simpan `public/vision/index-<model>-v1.bin` + `manifest-<model>-v1.json`. |
| `npm run vision:eval [-- --model siglip --write]` | Top-1/3/5 pada foto uji eksternal (`data/eval/<shoeId>/*.jpg` + foto uji manual) dan *leave-one-out*; `--write` menambah baris ke `docs/vision-eval.md`. |

Catatan: label di nama file galeri hanya petunjuk (mis. `stack` bisa foto lari, `outsole` bisa frame video). `embed-catalog` memakai foto `usable` sebagai *seed*, lalu menerima foto lain bila cosine ke centroid seed ≥ `--accept`. Hanya vektor yang di-commit; foto tidak.
