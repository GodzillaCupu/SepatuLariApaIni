# ADR-002: Prediktor sepatu on-device + multi-foto per sepatu

**Status:** Accepted
**Date:** 2026-10-23
**Deciders:** Pemilik proyek (LariYuk)
**Relasi:** Menggantikan (supersedes) [ADR-001](ADR-001-ai-vision-scan.md)

## Context
ADR-001 membuat Scan bergantung pada Gemini lewat API key pengguna (BYOK): ada friksi, foto keluar dari perangkat, dan tidak jalan offline. Pemilik proyek ingin pengenalan sendiri tanpa AI pihak ketiga, dengan hasil berupa **prediksi 3–5 kemungkinan** (bukan satu jawaban pasti), serta **banyak foto per sepatu** yang dikumpulkan saat scraping.

Temuan dari halaman RunRepeat (fixture `scripts/__fixtures__`): galeri per sepatu 30–50 gambar (`cdn.runrepeat.com/storage/gallery/product_content/<id>/<slug>-<deskriptor>-<imageId>-<ukuran>.jpg`) + foto studio `product_primary`. Sebagian besar adalah foto on-foot sepatu asli (cocok untuk pengenalan), tetapi banyak juga frame video/gambar uji lab. Nama file hanya petunjuk awal (mis. `outsole` = frame video gerinda, `stack` = foto lari) sehingga penyaringan akhir harus berbasis embedding.

## Decision
1. **100% prediktor on-device**: foto → embedding menggunakan **SigLIP** (`Xenova/siglip-base-patch16-224` via `@huggingface/transformers` WASM di browser, `src/lib/vision/ondevice/`) → cosine similarity terhadap indeks vektor katalog terkuantisasi Int8 → top-5 sepatu. UI menyebut hasil sebagai "perkiraan" (skor mentah tidak ditampilkan), dilengkapi overlay panduan framing tampak samping serta filter kandidat opsional **Brand** dan **Road vs Trail**.
2. **Penghapusan jalur BYOK Gemini**: pada rancangan awal ADR-002, BYOK Gemini sempat dipertahankan sebagai fallback opsional. Setelah prediktor on-device SigLIP stabil, jalur BYOK Gemini (`POST /api/detect-shoe`, `AiSettingsModal.tsx`, `GEMINI_API_KEY`, dan modul Gemini ADR-001) **dihapus sepenuhnya** agar Scan Sepatu bebas friksi API key, nol biaya server, dan foto tidak pernah keluar dari perangkat. Pemakaian pertama meminta konfirmasi unduh model (~100 MB, disimpan di `localStorage`) dan aset model + `/vision/*` di-cache lewat Workbox runtime caching untuk pemakaian berikutnya maupun mode offline.
3. **Multi-foto**: tabel baru `shoe_images` (`shoe_id`, `url`, `kind` product|detail|lab, `label`, `usable`, `source`; unik per shoe+url). Scraper menyimpan semua foto galeri (`scripts/lib/gallery-images.ts`). `shoes.image_url` tetap untuk thumbnail.
4. **Embedding dihitung saat build** (`scripts/embed-catalog.ts`) → `public/vision/index-siglip-v1.bin` + `public/vision/manifest-siglip-v1.json` (kuantisasi Int8). Skor sepatu = max/top-2-mean similarity atas semua foto `usable`; foto outlier terhadap centroid sepatu dibuang otomatis.
5. **Hanya URL dan vektor yang disimpan**; gambar mentah tidak masuk repo maupun klien.
6. **Pilihan model ditentukan oleh evaluasi** (CLIP ViT-B/32 q8 vs DINOv2-small vs SigLIP-base) pada set uji: top-1/3/5, ukuran unduhan, latensi di HP menengah. SigLIP (`Xenova/siglip-base-patch16-224`) dipilih sebagai model produksi.
7. **Video tidak dipakai di v1**; bila nanti dipakai, ekstrak 1–3 frame saat build dan perlakukan sebagai foto biasa.

## Options Considered
| Opsi | Biaya | Privasi | Akurasi | Kompleksitas |
|---|---|---|---|---|
| A. Gemini BYOK saja (ADR-001) | $0 dev, friksi user | Foto ke pihak ketiga | Tinggi | Rendah |
| B. Hybrid on-device + BYOK opsional | $0 | Default privat, offline | Sedang (top-5), tinggi via BYOK | Menengah (dua jalur kode) |
| **C. On-device saja (dipilih final)** | $0 | Terbaik (foto tak pernah keluar perangkat) | Baik dengan SigLIP + panduan framing + filter Brand/Road-Trail | Menengah (satu jalur bersih) |
| D. Fine-tune classifier sendiri | Tinggi | Baik | Berpotensi tinggi | Tinggi; butuh dataset berlabel |

## Trade-off
- On-device menukar akurasi model multimodal cloud dengan privasi penuh, mode offline, tanpa API key, dan biaya $0. Kemiripan antar versi sepatu (mis. Superblast 2 vs 3) dimitigasi lewat hasil **top-5 kandidat**, panduan framing tampak samping, serta filter kandidat **Brand** dan **Road/Trail**.
- Banyak foto per sepatu menambah ketahanan sudut/warna, tetapi foto produk ≠ foto toko (domain gap) dan menambah risiko kontaminasi → filter `kind/usable` + pembuangan outlier.
- Model SigLIP (~100 MB) meminta konfirmasi pengguna pada unduhan pertama lalu disimpan oleh Workbox runtime caching di Service Worker sehingga tidak diunduh ulang.

## Consequences
- Lebih mudah: scan offline, tanpa API key, foto tak keluar HP.
- Lebih sulit: build pipeline embedding, pemeliharaan indeks tiap katalog berubah (versi indeks), pengujian di iOS Safari (memori).
- Ditinjau ulang: pemakaian foto RunRepeat (ToS/hak cipta) — hanya URL + vektor yang disimpan; periksa ToS sebelum backfill massal atau menambah sumber lain.

## Action Items
1. [x] Skema `shoe_images` (`src/db/schema.ts`) + parser galeri + penyimpanan di scraper + tes.
2. [x] Tabel `shoe_images` + backfill `npm run scrape:images` pada DB lokal, ditambah script sinkronisasi inkremental `npm run db:sync` (`scripts/sync-turso.ts`, mendukung `--dry-run`) ke Turso (lihat `docs/DB-SYNC-TURSO.md`).
3. [x] `scripts/audit-images.ts` (+ `--sheet`).
4. [x] `scripts/embed-catalog.ts` + `scripts/eval-vision.ts`; SigLIP (`Xenova/siglip-base-patch16-224`) dipilih dengan artefak indeks Int8 di `public/vision/` (`manifest-siglip-v1.json` & `index-siglip-v1.bin`). Foto referensi sendiri tetap **ON HOLD**.
5. [x] Klien `src/lib/vision/ondevice/` + UI `ScanShoeSheet.tsx` murni on-device (konfirmasi unduh ~100 MB, overlay panduan framing tampak samping, filter kandidat Brand & Road/Trail, Workbox runtime caching untuk `/vision/*` & model HuggingFace) serta penghapusan penuh jalur BYOK Gemini.
6. [x] Update `docs/ARCHITECTURE.md`, `docs/VERCEL-DEPLOY.md`, `README.md`, dan tandai `ADR-001` sebagai **Superseded by ADR-002**.
