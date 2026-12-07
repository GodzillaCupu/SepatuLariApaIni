# Dokumentasi Arsitektur & Kode Sistem

Dokumen ini menjelaskan arsitektur teknis, struktur direktori, serta bagaimana setiap komponen teknologi berkomunikasi satu sama lain di dalam proyek **LariYuk (SepatuLariApaIni)**.

---

## 1. Diagram Komunikasi Antar Teknologi

```mermaid
flowchart TD
    subgraph ClientDevice["1. Client Device (Smartphone / Desktop)"]
        Browser["Mobile Web / PWA Shell"]
        ServiceWorker["Service Worker (Workbox / Cache API)"]
        Browser <-->|"Intercept Request / Cache First"| ServiceWorker
    end

    subgraph ServerlessEdge["2. Vercel Serverless / Next.js Edge"]
        NextApp["Next.js App Router (React Server / Client Components)"]
        APIRoute["REST API Route Handlers (/api/shoes)"]
        ShoeService["Business Logic Layer (shoe.service.ts)"]
        
        NextApp -->|"Fetch Data"| APIRoute
        APIRoute -->|"Invoke"| ShoeService
    end

    subgraph DatabaseLayer["3. Database & ORM Layer"]
        Drizzle["Drizzle ORM (Type-Safe Query Builder)"]
        LibSqlClient["@libsql/client (Universal Driver)"]
        
        ShoeService -->|"Query Builder"| Drizzle
        Drizzle -->|"Execute SQL"| LibSqlClient
    end

    subgraph DataStorage["4. Storage Target"]
        TursoCloud[("Turso Cloud (libsql://) - Production")]
        LocalSQLite[("Local File (file:./data/shoes.db) - Dev")]
        
        LibSqlClient -->|"Remote TLS"| TursoCloud
        LibSqlClient -->|"Direct FS I/O"| LocalSQLite
    end

    subgraph ScraperCLI["5. Standalone CLI Tool"]
        Bulk["scripts/scrape-bulk.ts (URL / file / katalog / from-db)"]
        Scraper["scripts/scrape-runrepeat.ts"]
        Parser["scripts/lib: runrepeat-parser, brands, classify-fit, classify-shoe"]
        ZodValidator["Zod Schema Validator"]
        RunRepeatWeb["RunRepeat Web"]
        
        Bulk --> Scraper
        Scraper -->|"HTTP GET"| RunRepeatWeb
        Scraper -->|"Parse HTML"| Parser
        Parser -->|"Validate"| ZodValidator
        ZodValidator -->|"Upsert (kecuali --dry-run)"| Drizzle
    end
```

---

## 2. Struktur Direktori Proyek

```
SepatuLariApaIni/
├── package.json              # Dependensi runtime & dev scripts
├── tsconfig.json             # Konfigurasi TypeScript & path alias (@/*)
├── next.config.mjs           # Next.js config + PWA Workbox runtime caching + remotePatterns gambar
├── tailwind.config.ts        # Styling tokens & warna tema rotasi
├── drizzle.config.ts         # Konfigurasi Drizzle Kit untuk migrasi DB
├── LICENSE                   # Lisensi kode sumber (MIT)
├── .env.example              # Template variabel lingkungan
│
├── public/                   # Aset Statis & PWA
│   ├── manifest.json         # PWA Manifest (nama, ikon any + maskable, theme #10b981)
│   ├── sw.js, workbox-*.js   # Dihasilkan otomatis saat build (di-gitignore)
│   ├── icons/                # icon-192x192.png, icon-512x512.png, icon.svg
│   └── vision/               # Indeks vektor Int8 katalog (manifest-siglip-v1.json, index-siglip-v1.bin)
│
├── data/                     # Database lokal (SQLite)
│   └── shoes.db              # File SQLite lokal; *.bak / *.sql = artefak lokal, di-gitignore
│
├── scripts/                  # Tool CLI Otomasi
│   ├── scrape-runrepeat.ts   # Scraper satu halaman RunRepeat (+ --dry-run)
│   ├── scrape-bulk.ts        # Scraper bulk: URL / --file / --catalog / --from-db
│   ├── sync-turso.ts         # Sinkronisasi inkremental shoes & shoe_images ke Turso (+ --dry-run)
│   ├── audit-data.ts         # Audit kualitas tabel shoes (read-only)
│   ├── seed-initial.ts       # Seeder 6 sepatu ikonik awal
│   ├── test-db-connection.ts # Script diagnostik koneksi & hitung tabel DB
│   ├── audit-images.ts, embed-catalog.ts, eval-vision.ts  # Audit foto → indeks embedding → evaluasi top-K
│   ├── urls.json             # Contoh daftar URL untuk --file
│   ├── lib/
│   │   ├── runrepeat-parser.ts # Parser HTML murni
│   │   ├── brands.ts           # Daftar brand kanonik + splitBrandModel
│   │   ├── gallery-images.ts   # Parser galeri foto RunRepeat (product/detail/lab) → tabel shoe_images
│   │   ├── vision-embed.ts     # Pembungkus model embedding (transformers.js, Node) untuk script
│   │   ├── classify-fit.ts     # Definisi sizing & breathability
│   │   └── classify-shoe.ts    # Klasifikasi kategori (30 kategori)
│   ├── __tests__/            # Unit test vitest
│   ├── __fixtures__/         # HTML fixture RunRepeat
│   └── README.md             # Panduan scraper, definisi data, bulk mode
│
├── docs/                     # Dokumentasi
│   ├── ARCHITECTURE.md       # (Dokumen ini)
│   ├── DB-SYNC-TURSO.md      # Sinkronisasi SQLite lokal → Turso (db:sync, backup, replace, rollback)
│   ├── VERCEL-DEPLOY.md      # Panduan deployment Production ke Vercel
│   ├── PRD.md                # Visi produk awal (sebagian belum dikerjakan)
│   ├── adr/ADR-001-ai-vision-scan.md # AI Vision BYOK Gemini (Superseded by ADR-002)
│   ├── adr/ADR-002-on-device-shoe-predictor.md # Prediktor on-device SigLIP + multi-foto (Accepted)
│   ├── PROJECT_NOTES.md      # Status & patokan pengerjaan
│   └── running-shoe-categories-guide.md # Panduan kategori sepatu
│
└── src/
    ├── types/                # Kontrak Tipe Data TypeScript
    │   └── index.ts          # RunningShoe, ShoeCategory, Specs, Verdict
    │
    ├── data/                 # Static Fallback Dataset
    │   └── fallback-shoes.ts # Dataset cadangan jika DB offline/unreachable
    │
    ├── schemas/              # Validasi Runtime (Zod)
    │   └── shoe.schema.ts    # Validasi skema sebelum masuk DB / API
    │
    ├── db/                   # Konfigurasi & Skema Database
    │   ├── schema.ts         # Definisi tabel SQLite Drizzle
    │   └── index.ts          # Inisialisasi client @libsql universal
    │
    ├── services/             # Lapisan Bisnis & Database Query
    │   └── shoe.service.ts   # getShoes(), getShoeById(), fallback logic
    │
    ├── constants/
    │   ├── categories.ts     # Metadata kategori (label, warna, deskripsi)
    │   ├── fit.ts            # Label & warna badge sizing / breathability
    │   └── guide.ts          # Konten halaman /panduan (rotasi, fit, breathability)
    │
    ├── lib/                  # Logika murni (mudah dites, tanpa alias @/)
    │   ├── text.ts           # normalizeName (dipakai scraper & util teks)
    │   ├── compare.ts        # Util banding sepatu (leader, bar, diff, parse ids)
    │   └── vision/           # On-Device Vision Scan (tanpa server / API key)
    │       ├── client.ts     # prepareImage (resize & konversi foto di browser)
    │       └── ondevice/
    │           ├── embedder.ts    # SigLIP WASM (Xenova/siglip-base-patch16-224 via @huggingface/transformers)
    │           ├── index-store.ts # Pemuat & parser manifest + indeks vektor Int8 (/vision/*)
    │           ├── predict.ts     # Orkestrasi prediksi on-device & filter kandidat
    │           └── vector.ts      # Dekuantisasi Int8 & cosine similarity rankShoes
    │
    ├── components/           # Komponen UI React (Client Components)
    │   ├── Navbar.tsx        # Header dengan indikator status online/offline
    │   ├── RotationFilter.tsx# Tombol filter kategori scrollable
    │   ├── ShoeCard.tsx      # Kartu ringkasan spesifikasi lab + thumbnail
    │   ├── ShoeImage.tsx     # next/image dengan fallback ikon
    │   ├── FitBadges.tsx     # Badge fit & adem/panas
    │   ├── ScanShoeSheet.tsx # Bottom sheet Scan on-device (konfirmasi model, panduan framing, filter kandidat)
    │   └── ShoeDetailModal.tsx # Bottom sheet detail specs, pros/cons & tombol Bandingkan
    │
    └── app/                  # Next.js App Router Layer
        ├── layout.tsx        # Root HTML layout, metadata, viewport, manifest
        ├── icon.svg, favicon.ico, apple-icon.png  # Ikon app (konvensi Next.js)
        ├── globals.css       # Directives Tailwind CSS
        ├── page.tsx          # Halaman katalog: search, filter Road/Trail, Brand, kategori, Fit & Breathability
        ├── panduan/
        │   └── page.tsx      # Halaman Panduan Filter (3 tab)
        ├── bandingkan/
        │   └── page.tsx      # Banding 2–3 sepatu (?ids=a,b)
        │
        └── api/              # REST API Endpoints
            └── shoes/
                ├── route.ts         # GET /api/shoes (list & search)
                ├── [id]/
                │   └── route.ts     # GET /api/shoes/:id (detail)
                └── categories/
                    └── route.ts     # GET /api/shoes/categories (metadata)
```

---

## 3. Cara Setiap Teknologi Berkomunikasi

### A. Next.js App Router & REST API
- `src/app/page.tsx` bertindak sebagai *Client Component* (`"use client"`).
- Pada saat komponen dimuat pertama kali (`useEffect`), aplikasi memanggil `fetch('/api/shoes')`.
- Pemfilteran di UI dilakukan **client-side** atas seluruh hasil `/api/shoes` (pencarian, medan Road vs Trail, Brand, kategori cocok ke `category` atau `subCategory`, Fit, Breathability); query param API tetap tersedia untuk klien lain.
- API endpoint (`src/app/api/shoes/route.ts`) berjalan di lingkungan serverless. Endpoint ini menerima query parameter (seperti `?category=daily_trainer`, `?search=novablast`, `?sizing=true_to_size`, `?breathability=cool`) dan mendelegasikannya ke `shoe.service.ts`.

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

