# Dokumentasi Arsitektur & Kode Sistem

Dokumen ini menjelaskan arsitektur teknis, struktur direktori, serta bagaimana setiap komponen teknologi berkomunikasi satu sama lain di dalam proyek **LariYuk (SepatuLariApaIni)**.

---

## 1. Diagram Komunikasi Antar Teknologi

```mermaid
flowchart TD
    subgraph ClientDevice["1. Client Device (Smartphone / Desktop)"]
        Browser["PWA UI (ShoeCatalogClient + Bandingkan + Panduan)"]
        VisionWASM["On-Device Vision (SigLIP WASM + Int8 Index /vision/*)"]
        ServiceWorker["Service Worker (Workbox Runtime Cache)"]
        Browser <-->|"Intercept / Offline Cache"| ServiceWorker
        Browser -->|"Scan Foto Lokal"| VisionWASM
        VisionWASM <-->|"CacheFirst Model & Index"| ServiceWorker
    end

    subgraph ServerlessEdge["2. Vercel Serverless / Next.js App Router"]
        HomePage["SSR Catalog Page (page.tsx, revalidate=3600)"]
        APIRoute["REST API Route Handlers (/api/shoes/*)"]
        ShoeService["Business Logic & Fallback (shoe.service.ts)"]

        HomePage -->|"resolveInitialShoes"| ShoeService
        HomePage -->|"Hydrate initialShoes"| Browser
        Browser -.->|"REST / External Client"| APIRoute
        APIRoute -->|"Invoke"| ShoeService
    end

    subgraph DatabaseLayer["3. Database & ORM Layer"]
        Drizzle["Drizzle ORM (shoes & shoe_images)"]
        LibSqlClient["@libsql/client (Universal Driver)"]

        ShoeService -->|"Query Builder"| Drizzle
        Drizzle -->|"Execute SQL"| LibSqlClient
    end

    subgraph DataStorage["4. Storage Target"]
        TursoCloud[("Turso Cloud (libsql://) - Production")]
        LocalSQLite[("Local SQLite (file:./data/shoes.db) - Dev")]

        LibSqlClient -->|"Remote TLS"| TursoCloud
        LibSqlClient -->|"Direct FS I/O"| LocalSQLite
    end

    subgraph ToolingCLI["5. Standalone CLI Tooling (scripts/)"]
        Staged["scrape-bg.ts / scrape-staged.ts / scrape-bulk.ts"]
        Scraper["scrape-runrepeat.ts + scripts/lib/* + Zod"]
        EmbedCLI["embed-catalog.ts & eval-vision.ts"]
        SyncCLI["sync-turso.ts & backup-turso-prod.ts"]
        RunRepeatWeb["RunRepeat Web"]

        Staged --> Scraper
        Scraper -->|"HTTP GET"| RunRepeatWeb
        Scraper -->|"Upsert shoes & shoe_images"| Drizzle
        LocalSQLite -->|"Read usable shoe_images"| EmbedCLI
        EmbedCLI -->|"Write Int8 Vectors"| VisionWASM
        LocalSQLite -->|"Incremental Batch UPSERT"| SyncCLI
        SyncCLI -->|"Sync / Backup"| TursoCloud
    end
```

---

## 2. Struktur Direktori Proyek

```
SepatuLariApaIni/
├── README.md                 # Panduan pengguna akhir / pelari
├── CHANGELOG.md              # Riwayat perubahan & roadmap proyek
├── package.json              # Dependensi runtime & dev scripts
├── tsconfig.json             # Konfigurasi TypeScript & path alias (@/*)
├── next.config.mjs           # Next.js config + Workbox runtime caching + SkipPreMinifiedOrtMjs + remotePatterns
├── tailwind.config.ts        # Styling tokens & warna tema rotasi
├── drizzle.config.ts         # Konfigurasi Drizzle Kit untuk push skema DB
├── LICENSE                   # Lisensi kode sumber (MIT)
├── .env.example              # Template variabel lingkungan (lokal & sync Turso)
│
├── public/                   # Aset Statis & PWA
│   ├── manifest.json         # PWA Manifest (nama, ikon any + maskable, theme #10b981)
│   ├── saweriaQR.png         # Gambar QR donasi Saweria
│   ├── sw.js, workbox-*.js   # Dihasilkan otomatis saat build (di-gitignore)
│   ├── icons/                # icon-192x192.png, icon-512x512.png, icon.svg
│   ├── dev-samples/          # Foto uji cepat dev server (di-gitignore)
│   └── vision/               # Indeks vektor Int8 katalog (manifest-siglip-v1.json, index-siglip-v1.bin)
│
├── data/                     # Database lokal & state scraper (di-gitignore)
│   ├── shoes.db              # File SQLite lokal (shoes + shoe_images)
│   ├── scrape-queue.json     # Checkpoint antrean staged scraper
│   └── logs/                 # Log eksekusi background scraper
│
├── scripts/                  # Tool CLI Otomasi
│   ├── scrape-runrepeat.ts   # Scraper satu halaman RunRepeat (+ --dry-run)
│   ├── scrape-bulk.ts        # Scraper bulk: URL / --file / --catalog / --from-db / --images-only
│   ├── scrape-staged.ts      # Staged scraper resumable + checkpoint + circuit breaker
│   ├── scrape-bg.ts          # Background runner & controller untuk scrape-staged.ts
│   ├── sync-turso.ts         # Sinkronisasi inkremental shoes & shoe_images ke Turso (+ --dry-run)
│   ├── backup-turso-prod.ts  # Backup SQL read-only dari Turso Cloud ke data/turso-prod-backup-*.sql
│   ├── audit-data.ts         # Audit kualitas tabel shoes terhadap RunningShoeSchema (read-only)
│   ├── audit-images.ts       # Audit kelengkapan foto shoe_images (+ --sheet HTML preview)
│   ├── embed-catalog.ts      # Pembuat indeks vektor Int8 model visual ke public/vision/
│   ├── eval-vision.ts        # Evaluasi akurasi Top-1/3/5 foto eksternal & Leave-One-Out
│   ├── seed-initial.ts       # Seeder 6 sepatu ikonik awal
│   ├── test-db-connection.ts # Script diagnostik koneksi & hitung tabel DB
│   ├── urls.json             # Contoh daftar URL untuk --file
│   ├── lib/
│   │   ├── runrepeat-parser.ts # Parser HTML murni
│   │   ├── brands.ts           # Daftar brand kanonik + splitBrandModel
│   │   ├── gallery-images.ts   # Parser galeri foto RunRepeat (product/detail/lab) → tabel shoe_images
│   │   ├── vision-embed.ts     # Pembungkus model embedding (transformers.js, Node) untuk script
│   │   ├── classify-fit.ts     # Definisi sizing & breathability
│   │   └── classify-shoe.ts    # Klasifikasi kategori (30 kategori)
│   ├── __tests__/            # Unit test vitest untuk scraper, fit/brand, galeri, & sync Turso
│   ├── __fixtures__/         # HTML fixture RunRepeat
│   └── README.md             # Panduan lengkap CLI scraper, definisi data, vision, & sync
│
├── docs/                     # Dokumentasi Teknis & Kepatuhan
│   ├── DEVELOPER.md          # Panduan setup lokal, referensi perintah, & SOP rilis
│   ├── ARCHITECTURE.md       # (Dokumen ini)
│   ├── PROJECT_NOTES.md      # Kontrak data, spesifikasi API, & ringkasan status
│   ├── DB-SYNC-TURSO.md      # Sinkronisasi SQLite lokal → Turso (db:sync, backup, replace, rollback)
│   ├── VERCEL-DEPLOY.md      # Panduan deployment Production ke Vercel (branch production)
│   ├── vision-eval.md        # Hasil benchmark model visual on-device (CLIP vs DINOv2 vs SigLIP)
│   ├── running-shoe-categories-guide.md # Taksonomi 26+ kategori & sub-kategori sepatu lari
│   ├── PRD.md                # Dokumen visi produk awal (arsip historis)
│   ├── adr/
│   │   ├── ADR-001-ai-vision-scan.md          # AI Vision BYOK Gemini (Superseded by ADR-002)
│   │   └── ADR-002-on-device-shoe-predictor.md # Prediktor on-device SigLIP + multi-foto (Accepted)
│   └── Legal document/       # Kajian risiko HKI sumber data & panduan operasional migrasi data
│
└── src/
    ├── types/                # Kontrak Tipe Data TypeScript
    │   └── index.ts          # RunningShoe, ShoeCategory, Specs, Verdict, Sizing, Breathability
    │
    ├── data/                 # Static Fallback Dataset
    │   └── fallback-shoes.ts # Dataset cadangan (6 sepatu) jika DB offline/unreachable
    │
    ├── schemas/              # Validasi Runtime (Zod)
    │   └── shoe.schema.ts    # RunningShoeSchema sebelum masuk DB / audit
    │
    ├── db/                   # Konfigurasi & Skema Database
    │   ├── schema.ts         # Definisi tabel Drizzle: shoes & shoe_images
    │   └── index.ts          # Inisialisasi client @libsql universal
    │
    ├── services/             # Lapisan Bisnis & Database Query
    │   └── shoe.service.ts   # getAllShoes(), getShoeById(), fallback logic
    │
    ├── constants/
    │   ├── site.ts           # Konfigurasi developer, QR donasi Saweria, & endpoint Web3Forms
    │   ├── categories.ts     # Metadata 30 kategori (label, warna, deskripsi)
    │   ├── fit.ts            # Label & warna badge sizing / breathability
    │   └── guide.ts          # Konten halaman /panduan (rotasi, fit, breathability)
    │
    ├── lib/                  # Logika Murni & Utilitas Teruji
    │   ├── text.ts           # normalizeName (dipakai scraper & pencarian)
    │   ├── compare.ts        # Util banding sepatu (leader, bar, diff, parse ids)
    │   ├── shoe-filter.ts    # Filter medan Road/Trail & pengelompokan Brand
    │   ├── load-initial-shoes.ts # Guard SSR resolveInitialShoes dengan fallback statis
    │   ├── __tests__/        # Unit test vitest untuk utilitas katalog & komparasi
    │   └── vision/           # On-Device Vision Scan (tanpa server / API key)
    │       ├── client.ts     # prepareImage (resize & konversi foto di browser)
    │       ├── __tests__/    # Unit test vitest untuk vector & predict
    │       └── ondevice/
    │           ├── embedder.ts    # SigLIP WASM (Xenova/siglip-base-patch16-224 via @huggingface/transformers)
    │           ├── index-store.ts # Pemuat & parser manifest + indeks vektor Int8 (/vision/*)
    │           ├── predict.ts     # Orkestrasi prediksi on-device & filter kandidat
    │           └── vector.ts      # Dekuantisasi Int8 & cosine similarity rankShoes
    │
    ├── components/           # Komponen UI React (Client Components)
    │   ├── ShoeCatalogClient.tsx # Shell interaktif katalog: search, filter, paginasi, compare bar, modal
    │   ├── Navbar.tsx        # Header dengan indikator status online/offline
    │   ├── RotationFilter.tsx# Filter Medan (Road/Trail), Brand (dropdown + top chips), & 13 chip rotasi
    │   ├── Pagination.tsx    # Navigasi halaman katalog (20 sepatu per halaman)
    │   ├── ShoeCard.tsx      # Kartu ringkasan spesifikasi lab + thumbnail + tombol Bandingkan
    │   ├── ShoeImage.tsx     # next/image dengan fallback ikon (+ __tests__)
    │   ├── FitBadges.tsx     # Badge fit & adem/panas
    │   ├── ScanShoeSheet.tsx # Bottom sheet Scan on-device (konfirmasi model, panduan framing, filter kandidat)
    │   ├── ShoeDetailModal.tsx # Bottom sheet detail specs, pros/cons & tombol Bandingkan
    │   ├── SiteFooter.tsx    # Footer atribusi dengan pemicu Lapor Bug, Request Fitur, & Donasi
    │   ├── FeedbackModal.tsx # Modal kirim laporan bug / usul fitur via Web3Forms
    │   └── DonationModal.tsx # Modal QR dukungan donasi Saweria
    │
    └── app/                  # Next.js App Router Layer
        ├── layout.tsx        # Root HTML layout, metadata, viewport, manifest
        ├── icon.svg, favicon.ico, apple-icon.png  # Ikon app (konvensi Next.js)
        ├── globals.css       # Directives Tailwind CSS
        ├── page.tsx          # Async Server Component (revalidate=3600) → merender ShoeCatalogClient
        ├── panduan/
        │   └── page.tsx      # Halaman Panduan Filter (3 tab: Kategori Rotasi, Fit, Breathability)
        ├── bandingkan/
        │   └── page.tsx      # Halaman komparasi berdampingan 2–3 sepatu (?ids=a,b)
        │
        └── api/              # REST API Endpoints
            └── shoes/
                ├── route.ts         # GET /api/shoes (list & filter query)
                ├── [id]/
                │   └── route.ts     # GET /api/shoes/:id (detail)
                └── categories/
                    └── route.ts     # GET /api/shoes/categories (metadata)
```

---

## 3. Cara Setiap Teknologi Berkomunikasi

### A. Next.js App Router (Server Component + Client Shell) & REST API
- `src/app/page.tsx` adalah **async React Server Component** dengan ISR `export const revalidate = 3600`. Saat dirender di server, halaman memanggil `resolveInitialShoes(() => getAllShoes())` (`src/lib/load-initial-shoes.ts`) langsung ke lapisan service tanpa round-trip HTTP ekstra, lalu meneruskan `initialShoes` ke `<ShoeCatalogClient />`.
- `src/components/ShoeCatalogClient.tsx` (`"use client"`) menangani seluruh interaksi secara instan di memori browser: pencarian teks, filter medan **Road vs Trail** & **Brand** (`src/lib/shoe-filter.ts`), 13 chip kategori rotasi yang cocok ke `category` **atau** `subCategory`, filter **Fit & Breathability**, paginasi 20 item per halaman (`Pagination.tsx`), keranjang komparasi (maks 3 sepatu), serta modal detail & lembar Scan Sepatu.
- Endpoint REST API (`src/app/api/shoes/route.ts`, `[id]/route.ts`, `categories/route.ts`) tetap aktif di lingkungan serverless untuk akses terprogram atau klien lain, menerima query parameter (`?category=`, `?brand=`, `?sizing=`, `?breathability=`, `?search=`, `?limit=`) dan mendelegasikannya ke `shoe.service.ts`.

### B. Business Service & Drizzle ORM
- `shoe.service.ts` tidak menulis query string mentah, melainkan menggunakan Drizzle query builder:
  ```typescript
  db.select().from(shoes).where(and(...conditions)).orderBy(desc(shoes.releaseYear));
  ```
- Drizzle menjamin *type safety* penuh: jika nama kolom tabel diubah di `schema.ts`, TypeScript langsung mendeteksi error pada saat build sebelum aplikasi dijalankan.
- **Resilience Fallback**: Jika database belum dimigrasikan atau terjadi gangguan jaringan sementara ke Turso Cloud, `shoe.service.ts` menangkap error dan mengalihkan pembacaan ke `FALLBACK_SHOES` (`src/data/fallback-shoes.ts`), menjamin UI tidak pernah crash (*zero downtime*).

### C. Driver Database Universal (`@libsql/client`) & Turso Cloud
- Koneksi diatur di `src/db/index.ts`.
- Driver membaca konfigurasi dari `.env` / `.env.local`:
  - **Turso Cloud (Remote)**: URL berformat `libsql://...` dipasangkan dengan `TURSO_AUTH_TOKEN`. Driver membuka koneksi HTTPS/WebSocket aman ke Turso Cloud di AWS edge.
  - **SQLite Lokal (Offline)**: URL berformat `file:./data/shoes.db`, driver secara otomatis melakukan I/O langsung ke file lokal tanpa memerlukan internet.
- Skema tabel disinkronkan ke cloud atau lokal menggunakan `npm run db:push`, dan diverifikasi statusnya via `npm run db:check`. Untuk menyinkronkan **data** (`shoes` dan `shoe_images`) dari SQLite lokal ke Turso secara inkremental, gunakan `npm run db:sync` (`scripts/sync-turso.ts`, mendukung `--dry-run`); detail prosedur lengkap ada di `docs/DB-SYNC-TURSO.md`.

### D. Scraper & Definisi Data
- Parser (`scripts/lib/runrepeat-parser.ts`) bersifat murni (HTML → objek) sehingga dapat dites dengan fixture. Brand/model dipisah oleh `brands.ts`; sizing & breathability oleh `classify-fit.ts`; kategori oleh `classify-shoe.ts`.
- Data yang tidak lengkap atau tidak lolos Zod → `NeedsReviewError` (tidak masuk DB). Detail: `scripts/README.md`.
- Penambahan kolom di `src/db/schema.ts` diterapkan dengan `npm run db:push` (tidak ada folder migrasi). Kode yang membaca kolom baru pada DB lama akan jatuh ke dataset fallback sampai skema di-push.

### E. Gambar Produk
- `ShoeImage.tsx` memakai `next/image` (`fill`, `object-contain`) dengan `imageUrl` dari RunRepeat. Hostname harus terdaftar di `images.remotePatterns` (`next.config.mjs`). Bila URL kosong atau `onError`, tampil ikon `Footprints`.

### F. On-Device Vision Scan (SigLIP WASM)
```
ScanShoeSheet.tsx (konfirmasi unduh model ~100 MB + panduan framing tampak samping + filter Brand / Road-Trail)
   └─ prepareImage (src/lib/vision/client.ts)
        └─ predictShoes (src/lib/vision/ondevice/predict.ts)
             ├─ embedImage (ondevice/embedder.ts)
             │    └─ SigLIP Xenova/siglip-base-patch16-224 (@huggingface/transformers WASM)
             ├─ loadCatalogIndex (ondevice/index-store.ts)
             │    └─ /vision/manifest-siglip-v1.json & /vision/index-siglip-v1.bin (vektor Int8)
             └─ rankShoes (ondevice/vector.ts)
                  └─ cosine similarity (+ filter opsional Brand & Road/Trail) → top-K kandidat sepatu
```
- Seluruh alur berjalan **100% di sisi klien (browser)** tanpa endpoint server, tanpa API key, dan foto pengguna tidak pernah meninggalkan perangkat.
- Pada penggunaan pertama, `ScanShoeSheet.tsx` meminta persetujuan pengguna untuk mengunduh model (~100 MB) dan mencatat persetujuan tersebut di `localStorage`.
- Keputusan arsitektur, evaluasi model, dan pipeline indeks multi-foto dijelaskan di `docs/adr/ADR-002-on-device-shoe-predictor.md` (menggantikan `ADR-001`).

### G. PWA & Service Worker (`@ducanh2912/next-pwa`)
- Konfigurasi diatur dalam `next.config.mjs`.
- Saat build (`npm run build`), Workbox mengompilasi `public/sw.js`.
- Service worker memotong (*intercept*) request jaringan:
  - File HTML, JS, CSS, dan icon disimpan di **Cache API**.
  - Respons API `/api/shoes` disimpan dengan strategi *stale-while-revalidate* / *network-first*.
  - **Runtime caching aset AI Vision**: `next.config.mjs` mendaftarkan aturan Workbox untuk meng-cache indeks katalog statis `/vision/*` serta bobot model HuggingFace (`huggingface.co` / CDN terkait) sehingga model SigLIP ~100 MB tidak perlu diunduh ulang pada scan berikutnya dan tetap berfungsi saat offline.
  - Ketika browser kehilangan koneksi internet (offline), Service Worker melayani data katalog dan aset model dari cache, dan komponen `Navbar.tsx` secara otomatis menampilkan lencana **"Offline Mode"**.

### H. Footer, Masukan Pengguna & Dukungan Donasi
- Konfigurasi atribusi pengembang, path QR Saweria (`/saweriaQR.png`), dan endpoint pengiriman masukan dikelola terpusat di `src/constants/site.ts`.
- `SiteFooter.tsx` menyediakan akses cepat ke `FeedbackModal.tsx` (mengirim laporan **Lapor Bug** atau **Request Fitur** langsung dari klien ke `https://api.web3forms.com/submit` tanpa backend tambahan) dan `DonationModal.tsx`.

